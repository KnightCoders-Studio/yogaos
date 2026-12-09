import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from 'vitest';
import { ExecutionContext, HttpException, HttpStatus } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Redis } from 'ioredis';
import * as crypto from 'crypto';
import { getEnv } from '@yogaos/config';
import { RateLimitGuard } from '../src/common/guards/rate-limit.guard.js';

function createMockHttpContext(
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

describe('RateLimitGuard Real Redis Integration Tests (Lua Sliding Window)', () => {
  let env: ReturnType<typeof getEnv>;
  let redisClient: Redis | null = null;
  let redisReachable = false;
  const runSuffix = crypto.randomUUID();
  const keysToClean = new Set<string>();

  beforeAll(async () => {
    env = getEnv();
    const probe = new Redis({
      host: env.REDIS_HOST,
      port: env.REDIS_PORT,
      password: env.REDIS_PASSWORD || undefined,
      maxRetriesPerRequest: 1,
      enableReadyCheck: false,
      enableOfflineQueue: false,
      lazyConnect: true,
      connectTimeout: 800,
    });

    try {
      probe.on('error', () => undefined);
      await probe.connect();
      const pong = await probe.ping();
      if (pong === 'PONG') {
        redisReachable = true;
        redisClient = probe;
      } else {
        await probe.quit().catch(() => probe.disconnect());
      }
    } catch {
      redisReachable = false;
      probe.disconnect();
    }
  });

  afterEach(async () => {
    if (redisReachable && redisClient && keysToClean.size > 0) {
      await redisClient.del(...Array.from(keysToClean)).catch(() => undefined);
      keysToClean.clear();
    }
  });

  afterAll(async () => {
    if (redisClient) {
      await redisClient.quit().catch(() => redisClient?.disconnect());
      redisClient = null;
    }
  });

  it('enforces limit, sets Retry-After header, and rejects overflow with HTTP 429 against real Redis', async (ctx) => {
    if (!redisReachable || !redisClient) {
      ctx.skip('Docker Redis is not reachable; skipping real-Redis Lua integration test');
      return;
    }

    const route = `/v1/__test-rl-limit-${runSuffix}`;
    const ip = '198.51.100.10';
    keysToClean.add(`yogaos:rl:${ip}:${route}`);

    const reflector = new Reflector();
    reflector.getAllAndOverride = () => ({ limit: 2, ttlSeconds: 30 });
    const guard = new RateLimitGuard(reflector, redisClient);
    const headers: Record<string, string> = {};
    const execCtx = createMockHttpContext(ip, route, headers);

    await expect(guard.canActivate(execCtx)).resolves.toBe(true);
    await expect(guard.canActivate(execCtx)).resolves.toBe(true);

    try {
      await guard.canActivate(execCtx);
      expect.unreachable('3rd request must exceed Redis sliding-window limit');
    } catch (err) {
      expect(err).toBeInstanceOf(HttpException);
      expect((err as HttpException).getStatus()).toBe(HttpStatus.TOO_MANY_REQUESTS);
      const retryAfter = Number(headers['Retry-After']);
      expect(Number.isFinite(retryAfter)).toBe(true);
      expect(retryAfter).toBeGreaterThanOrEqual(1);
      expect(retryAfter).toBeLessThanOrEqual(30);
    }
  });

  it('isolates sliding-window keys across distinct client IPs', async (ctx) => {
    if (!redisReachable || !redisClient) {
      ctx.skip('Docker Redis is not reachable; skipping real-Redis IP isolation test');
      return;
    }

    const route = `/v1/__test-rl-isolation-${runSuffix}`;
    const ipA = '198.51.100.21';
    const ipB = '198.51.100.22';
    keysToClean.add(`yogaos:rl:${ipA}:${route}`);
    keysToClean.add(`yogaos:rl:${ipB}:${route}`);

    const reflector = new Reflector();
    reflector.getAllAndOverride = () => ({ limit: 1, ttlSeconds: 30 });
    const guard = new RateLimitGuard(reflector, redisClient);

    const headersA: Record<string, string> = {};
    const headersB: Record<string, string> = {};
    const ctxA = createMockHttpContext(ipA, route, headersA);
    const ctxB = createMockHttpContext(ipB, route, headersB);

    await expect(guard.canActivate(ctxA)).resolves.toBe(true);
    await expect(guard.canActivate(ctxA)).rejects.toThrow(HttpException);
    // Different client IP must not be affected by ipA's exhausted bucket
    await expect(guard.canActivate(ctxB)).resolves.toBe(true);
  });

  it('expires the Redis sliding window after ttlSeconds so subsequent requests succeed', async (ctx) => {
    if (!redisReachable || !redisClient) {
      ctx.skip('Docker Redis is not reachable; skipping real-Redis TTL expiry test');
      return;
    }

    const route = `/v1/__test-rl-expiry-${runSuffix}`;
    const ip = '198.51.100.31';
    keysToClean.add(`yogaos:rl:${ip}:${route}`);

    const reflector = new Reflector();
    reflector.getAllAndOverride = () => ({ limit: 2, ttlSeconds: 1 });
    const guard = new RateLimitGuard(reflector, redisClient);
    const headers: Record<string, string> = {};
    const execCtx = createMockHttpContext(ip, route, headers);

    await expect(guard.canActivate(execCtx)).resolves.toBe(true);
    await expect(guard.canActivate(execCtx)).resolves.toBe(true);
    await expect(guard.canActivate(execCtx)).rejects.toThrow(HttpException);

    // Wait just past the 1000ms window
    await new Promise((resolve) => setTimeout(resolve, 1150));

    await expect(guard.canActivate(execCtx)).resolves.toBe(true);
  });

  it('handles concurrent initial requests cleanly with internal lazyConnect Redis client (no fallback warnings)', async (ctx) => {
    if (!redisReachable || !redisClient) {
      ctx.skip('Docker Redis is not reachable; skipping real-Redis concurrency test');
      return;
    }

    const route = `/v1/__test-rl-concurrent-${runSuffix}`;
    const ip = '198.51.100.41';
    keysToClean.add(`yogaos:rl:${ip}:${route}`);

    const prevUseRedis = process.env.RATE_LIMIT_USE_REDIS;
    const prevUseInMemory = process.env.RATE_LIMIT_USE_IN_MEMORY;
    process.env.RATE_LIMIT_USE_REDIS = 'true';
    process.env.RATE_LIMIT_USE_IN_MEMORY = 'false';

    const reflector = new Reflector();
    reflector.getAllAndOverride = () => ({ limit: 3, ttlSeconds: 30 });
    const guard = new RateLimitGuard(reflector);
    const warnSpy = vi.spyOn(
      (guard as unknown as { logger: { warn: (...args: unknown[]) => void } }).logger,
      'warn'
    );

    try {
      const headers: Record<string, string> = {};
      const execCtx = createMockHttpContext(ip, route, headers);

      const results = await Promise.allSettled([
        guard.canActivate(execCtx),
        guard.canActivate(execCtx),
        guard.canActivate(execCtx),
        guard.canActivate(execCtx),
        guard.canActivate(execCtx),
      ]);

      expect(warnSpy).not.toHaveBeenCalled();
      expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(3);
      expect(results.filter((r) => r.status === 'rejected')).toHaveLength(2);
    } finally {
      await guard.onModuleDestroy();
      if (prevUseRedis === undefined) {
        delete process.env.RATE_LIMIT_USE_REDIS;
      } else {
        process.env.RATE_LIMIT_USE_REDIS = prevUseRedis;
      }
      if (prevUseInMemory === undefined) {
        delete process.env.RATE_LIMIT_USE_IN_MEMORY;
      } else {
        process.env.RATE_LIMIT_USE_IN_MEMORY = prevUseInMemory;
      }
    }
  });
});
