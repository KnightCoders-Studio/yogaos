import { describe, it, expect, vi } from 'vitest';
import { ExecutionContext, HttpException, HttpStatus } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import {
  RateLimitGuard,
  type RateLimitRedisClient,
} from '../src/common/guards/rate-limit.guard.js';

function createMockContext(
  ip: string,
  url: string,
  headers: Record<string, string>
): ExecutionContext {
  const mockHandler = () => {};
  class MockController {}
  return {
    getHandler: () => mockHandler,
    getClass: () => MockController,
    switchToHttp: () => ({
      getRequest: () => ({
        ip,
        url,
        headers: {},
      }),
      getResponse: () => ({
        header: (key: string, value: string) => {
          headers[key] = value;
        },
      }),
    }),
  } as unknown as ExecutionContext;
}

class InMemoryRedisMock implements RateLimitRedisClient {
  private readonly zsets = new Map<string, Array<{ member: string; score: number }>>();

  async eval(
    _script: string,
    numkeys: number,
    ...args: Array<string | number>
  ): Promise<[number, number]> {
    if (numkeys !== 1) throw new Error('Expected single key');
    const key = String(args[0]);
    const now = Number(args[1]);
    const windowStart = Number(args[2]);
    const ttlMs = Number(args[3]);
    const limit = Number(args[4]);
    const member = String(args[5]);

    const current = (this.zsets.get(key) || []).filter((entry) => entry.score > windowStart);
    if (current.length >= limit) {
      const oldest = current[0];
      const retryMs = oldest ? Math.max(1000, oldest.score + ttlMs - now) : ttlMs;
      this.zsets.set(key, current);
      return [0, retryMs];
    }

    current.push({ member, score: now });
    this.zsets.set(key, current);
    return [1, 0];
  }
}

describe('RateLimitGuard (Redis sliding window + fallback)', () => {
  it('allows routes without @RateLimit decorator', () => {
    const reflector = new Reflector();
    reflector.getAllAndOverride = () => undefined;
    const guard = new RateLimitGuard(reflector, null);
    const headers: Record<string, string> = {};
    const ctx = createMockContext('127.0.0.1', '/health', headers);

    expect(guard.canActivate(ctx)).toBe(true);
  });

  it('normalizes query parameters so attackers cannot bypass limits with ?foo=', () => {
    const reflector = new Reflector();
    reflector.getAllAndOverride = () => ({ limit: 2, ttlSeconds: 60 });
    const guard = new RateLimitGuard(reflector, null);
    const headers: Record<string, string> = {};

    expect(guard.canActivate(createMockContext('10.0.0.1', '/auth/login?a=1', headers))).toBe(true);
    expect(guard.canActivate(createMockContext('10.0.0.1', '/auth/login?a=2', headers))).toBe(true);
    expect(() =>
      guard.canActivate(createMockContext('10.0.0.1', '/auth/login?a=3', headers))
    ).toThrow(HttpException);
    expect(headers['Retry-After']).toBeDefined();
  });

  it('shares sliding-window state across multiple API instances when using Redis', async () => {
    const sharedRedis = new InMemoryRedisMock();
    const reflectorA = new Reflector();
    reflectorA.getAllAndOverride = () => ({ limit: 2, ttlSeconds: 60 });
    const reflectorB = new Reflector();
    reflectorB.getAllAndOverride = () => ({ limit: 2, ttlSeconds: 60 });

    const guardInstanceA = new RateLimitGuard(reflectorA, sharedRedis);
    const guardInstanceB = new RateLimitGuard(reflectorB, sharedRedis);
    const headers: Record<string, string> = {};

    const ctx = createMockContext('203.0.113.5', '/auth/login', headers);
    await expect(guardInstanceA.canActivate(ctx)).resolves.toBe(true);
    await expect(guardInstanceB.canActivate(ctx)).resolves.toBe(true);

    try {
      await guardInstanceA.canActivate(ctx);
      expect.unreachable('3rd request across instances should be rejected');
    } catch (err: any) {
      expect(err).toBeInstanceOf(HttpException);
      expect(err.getStatus()).toBe(HttpStatus.TOO_MANY_REQUESTS);
      expect(Number(headers['Retry-After'])).toBeGreaterThanOrEqual(1);
    }
  });

  it('logs a warning and falls back to in-memory limiting when Redis throws an error', async () => {
    const failingRedis: RateLimitRedisClient = {
      eval: async () => {
        throw new Error('ECONNREFUSED');
      },
    };
    const reflector = new Reflector();
    reflector.getAllAndOverride = () => ({ limit: 2, ttlSeconds: 60 });
    const guard = new RateLimitGuard(reflector, failingRedis);
    const warnSpy = vi.spyOn((guard as unknown as { logger: { warn: (...args: unknown[]) => void } }).logger, 'warn');
    const headers: Record<string, string> = {};
    const ctx = createMockContext('198.51.100.7', '/auth/register', headers);

    await expect(guard.canActivate(ctx)).resolves.toBe(true);
    expect(warnSpy).toHaveBeenCalledTimes(1);
    await expect(guard.canActivate(ctx)).resolves.toBe(true);
    await expect(guard.canActivate(ctx)).rejects.toThrow(HttpException);
    expect(headers['Retry-After']).toBeDefined();
  });

  it('extracts first client IP from x-forwarded-for when req.ip is absent', () => {
    const reflector = new Reflector();
    reflector.getAllAndOverride = () => ({ limit: 1, ttlSeconds: 60 });
    const guard = new RateLimitGuard(reflector, null);
    const headers: Record<string, string> = {};
    const ctx = {
      getHandler: () => () => {},
      getClass: () => class MockController {},
      switchToHttp: () => ({
        getRequest: () => ({
          ip: '',
          url: '/auth/login',
          headers: { 'x-forwarded-for': '203.0.113.9, 10.0.0.1' },
        }),
        getResponse: () => ({
          header: (k: string, v: string) => {
            headers[k] = v;
          },
        }),
      }),
    } as unknown as ExecutionContext;

    expect(guard.canActivate(ctx)).toBe(true);
    expect(() => guard.canActivate(ctx)).toThrow(HttpException);
  });
});
