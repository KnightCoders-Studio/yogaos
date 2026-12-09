import { describe, it, expect, vi } from 'vitest';
import { ExecutionContext, HttpException, HttpStatus, Module } from '@nestjs/common';
import { NestFactory, Reflector } from '@nestjs/core';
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
    // Subsequent calls within the 15s circuit-breaker cooldown use synchronous memory fallback
    expect(guard.canActivate(ctx)).toBe(true);
    expect(() => guard.canActivate(ctx)).toThrow(HttpException);
    expect(headers['Retry-After']).toBeDefined();
  });

  it('does not allow spoofed x-forwarded-for headers to bypass limit when req.ip stays the TCP peer IP (trustProxy=false)', () => {
    const reflector = new Reflector();
    reflector.getAllAndOverride = () => ({ limit: 1, ttlSeconds: 60 });
    const guard = new RateLimitGuard(reflector, null);
    const headers: Record<string, string> = {};

    const makeSpoofedCtx = (spoofedXff: string): ExecutionContext =>
      ({
        getHandler: () => () => {},
        getClass: () => class MockController {},
        switchToHttp: () => ({
          getRequest: () => ({
            ip: '198.51.100.1',
            url: '/auth/login',
            headers: { 'x-forwarded-for': spoofedXff },
          }),
          getResponse: () => ({
            header: (k: string, v: string) => {
              headers[k] = v;
            },
          }),
        }),
      }) as unknown as ExecutionContext;

    expect(guard.canActivate(makeSpoofedCtx('203.0.113.10'))).toBe(true);
    expect(() => guard.canActivate(makeSpoofedCtx('203.0.113.11'))).toThrow(HttpException);
    expect(headers['Retry-After']).toBeDefined();
  });

  it('coalesces concurrent lazyConnect first requests onto one connect() call without triggering a false fallback warning', async () => {
    let connectCalls = 0;
    const zsets = new Map<string, Array<{ member: string; score: number }>>();

    const lazyClient: RateLimitRedisClient = {
      status: 'wait',
      connect: async () => {
        connectCalls += 1;
        if (lazyClient.status !== 'wait') {
          throw new Error('Redis is already connecting/connected');
        }
        lazyClient.status = 'connecting';
        await new Promise((resolve) => setTimeout(resolve, 25));
        lazyClient.status = 'ready';
      },
      eval: async (_script, _numkeys, ...args) => {
        if (lazyClient.status !== 'ready') {
          throw new Error("Stream isn't writeable and enableOfflineQueue options is false");
        }
        const key = String(args[0]);
        const now = Number(args[1]);
        const windowStart = Number(args[2]);
        const ttlMs = Number(args[3]);
        const limit = Number(args[4]);
        const member = String(args[5]);
        const current = (zsets.get(key) || []).filter((e) => e.score > windowStart);
        if (current.length >= limit) {
          return [0, Math.max(1000, current[0].score + ttlMs - now)];
        }
        current.push({ member, score: now });
        zsets.set(key, current);
        return [1, 0];
      },
    };

    const reflector = new Reflector();
    reflector.getAllAndOverride = () => ({ limit: 3, ttlSeconds: 60 });
    const guard = new RateLimitGuard(reflector, lazyClient);
    const warnSpy = vi.spyOn(
      (guard as unknown as { logger: { warn: (...args: unknown[]) => void } }).logger,
      'warn'
    );
    const headers: Record<string, string> = {};
    const ctx = createMockContext('198.51.100.55', '/auth/login', headers);

    const results = await Promise.allSettled([
      guard.canActivate(ctx),
      guard.canActivate(ctx),
      guard.canActivate(ctx),
      guard.canActivate(ctx),
    ]);

    expect(connectCalls).toBe(1);
    expect(warnSpy).not.toHaveBeenCalled();
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(3);
    expect(results.filter((r) => r.status === 'rejected')).toHaveLength(1);
  });

  it('times out ensureRedisConnected after ~300ms when Redis is stuck reconnecting and falls back', async () => {
    vi.useFakeTimers();
    try {
      const stuckClient: RateLimitRedisClient = {
        status: 'reconnecting',
        connect: async () => {},
        once: () => stuckClient,
        off: () => stuckClient,
        eval: async () => [1, 0],
      };

      const reflector = new Reflector();
      reflector.getAllAndOverride = () => ({ limit: 2, ttlSeconds: 60 });
      const guard = new RateLimitGuard(reflector, stuckClient);
      const warnSpy = vi.spyOn(
        (guard as unknown as { logger: { warn: (...args: unknown[]) => void } }).logger,
        'warn'
      );
      const headers: Record<string, string> = {};
      const ctx = createMockContext('198.51.100.77', '/auth/login', headers);

      const pending = guard.canActivate(ctx) as Promise<boolean>;
      await vi.advanceTimersByTimeAsync(310);

      await expect(pending).resolves.toBe(true);
      expect(warnSpy).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('opens circuit for 15s on Redis failure (1 warn), bypasses Redis during cooldown, and closes on recovery (1 info)', async () => {
    vi.useFakeTimers();
    try {
      let shouldFail = true;
      const evalSpy = vi.fn(async () => {
        if (shouldFail) {
          throw new Error('ECONNREFUSED');
        }
        return [1, 0];
      });

      const flakyRedis: RateLimitRedisClient = {
        eval: evalSpy,
      };

      const reflector = new Reflector();
      reflector.getAllAndOverride = () => ({ limit: 5, ttlSeconds: 60 });
      const guard = new RateLimitGuard(reflector, flakyRedis);
      const loggerRef = (
        guard as unknown as {
          logger: {
            warn: (...args: unknown[]) => void;
            info: (...args: unknown[]) => void;
          };
        }
      ).logger;
      const warnSpy = vi.spyOn(loggerRef, 'warn');
      const infoSpy = vi.spyOn(loggerRef, 'info');

      const headers: Record<string, string> = {};
      const ctx = createMockContext('198.51.100.88', '/auth/login', headers);

      // 1st call hits Redis -> fails -> opens circuit with 1 warn + uses memory fallback
      await expect(guard.canActivate(ctx)).resolves.toBe(true);
      expect(evalSpy).toHaveBeenCalledTimes(1);
      expect(warnSpy).toHaveBeenCalledTimes(1);
      expect(infoSpy).toHaveBeenCalledTimes(0);

      // 2nd call within 15s cooldown -> skips Redis completely (sync memory fallback)
      const secondResult = guard.canActivate(ctx);
      expect(secondResult).toBe(true);
      expect(evalSpy).toHaveBeenCalledTimes(1);
      expect(warnSpy).toHaveBeenCalledTimes(1);

      // Advance past 15s cooldown and mark Redis healthy again
      shouldFail = false;
      await vi.advanceTimersByTimeAsync(15_001);

      // 3rd call probes Redis -> succeeds -> closes circuit with 1 info log
      await expect(guard.canActivate(ctx)).resolves.toBe(true);
      expect(evalSpy).toHaveBeenCalledTimes(2);
      expect(infoSpy).toHaveBeenCalledTimes(1);

      // 4th call runs normally through Redis without extra info/warn logs
      await expect(guard.canActivate(ctx)).resolves.toBe(true);
      expect(evalSpy).toHaveBeenCalledTimes(3);
      expect(infoSpy).toHaveBeenCalledTimes(1);
      expect(warnSpy).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('resolves cleanly via NestJS DI container without manual redisClient token', async () => {
    class TestRateLimitModule {}
    Module({
      providers: [Reflector, RateLimitGuard],
    })(TestRateLimitModule);

    const appCtx = await NestFactory.createApplicationContext(TestRateLimitModule, {
      logger: false,
    });
    try {
      const guard = appCtx.get(RateLimitGuard);
      expect(guard).toBeInstanceOf(RateLimitGuard);
    } finally {
      await appCtx.close();
    }
  });
});
