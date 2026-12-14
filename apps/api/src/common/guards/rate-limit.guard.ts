import {
  Injectable,
  Inject,
  Optional,
  CanActivate,
  ExecutionContext,
  HttpException,
  HttpStatus,
  OnModuleDestroy,
  OnModuleInit,
  SetMetadata,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { FastifyRequest, FastifyReply } from 'fastify';
import { Redis } from 'ioredis';
import * as crypto from 'crypto';
import { getLogger } from '@yogaos/logger';

export const RATE_LIMIT_KEY = 'RATE_LIMIT_CONFIG';
export const RATE_LIMIT_REDIS_CLIENT = 'RATE_LIMIT_REDIS_CLIENT';
const CONNECT_TIMEOUT_MS = 300;
const CIRCUIT_BREAKER_COOLDOWN_MS = 15_000;

export interface RateLimitConfig {
  limit: number;
  ttlSeconds: number;
}

export const RateLimit = (limit = 15, ttlSeconds = 60) =>
  SetMetadata(RATE_LIMIT_KEY, { limit, ttlSeconds });

export interface RateLimitRedisClient {
  status?: string;
  connect?: () => Promise<void>;
  once?: (event: string, listener: (...args: any[]) => void) => unknown;
  off?: (event: string, listener: (...args: any[]) => void) => unknown;
  eval(
    script: string,
    numkeys: number,
    ...args: Array<string | number>
  ): Promise<unknown>;
  quit?: () => Promise<unknown>;
  disconnect?: () => void;
}

interface ClientRecord {
  timestamps: number[];
}

const SLIDING_WINDOW_LUA = `
local key = KEYS[1]
local now = tonumber(ARGV[1])
local windowStart = tonumber(ARGV[2])
local ttlMs = tonumber(ARGV[3])
local limit = tonumber(ARGV[4])
local member = ARGV[5]

redis.call('ZREMRANGEBYSCORE', key, '-inf', windowStart)
local count = redis.call('ZCARD', key)
if count >= limit then
  local oldest = redis.call('ZRANGE', key, 0, 0, 'WITHSCORES')
  local retryMs = ttlMs
  if oldest[2] then
    retryMs = math.max(1000, (tonumber(oldest[2]) + ttlMs) - now)
  end
  return {0, retryMs}
end

redis.call('ZADD', key, now, member)
redis.call('PEXPIRE', key, ttlMs)
return {1, 0}
`;

@Injectable()
export class RateLimitGuard implements CanActivate, OnModuleInit, OnModuleDestroy {
  private readonly logger = getLogger('RateLimitGuard');
  private readonly clients = new Map<string, ClientRecord>();
  private readonly reflector: Reflector;
  private readonly injectedRedis?: RateLimitRedisClient | null;
  private ownedRedis: Redis | null = null;
  private connectPromise: Promise<void> | null = null;
  private circuitOpenUntil = 0;

  constructor(
    @Optional() reflector?: Reflector,
    @Optional() @Inject(RATE_LIMIT_REDIS_CLIENT) redisClient?: RateLimitRedisClient | null
  ) {
    this.reflector = reflector || new Reflector();
    this.injectedRedis = redisClient;
  }

  private getRedisClient(): RateLimitRedisClient | null {
    if (this.injectedRedis !== undefined) {
      return this.injectedRedis;
    }

    const useRedisInTest =
      process.env.NODE_ENV !== 'test' ||
      process.env.RATE_LIMIT_USE_REDIS === 'true' ||
      Boolean(process.env.REDIS_URL);

    if (!useRedisInTest || process.env.RATE_LIMIT_USE_IN_MEMORY === 'true') {
      return null;
    }

    if (!this.ownedRedis) {
      const redisUrl = process.env.REDIS_URL;
      const commonOptions = {
        maxRetriesPerRequest: 1,
        enableReadyCheck: false,
        enableOfflineQueue: false,
        lazyConnect: true,
        connectTimeout: 500,
      };

      this.ownedRedis = redisUrl
        ? new Redis(redisUrl, commonOptions)
        : new Redis({
            ...commonOptions,
            host: process.env.REDIS_HOST || 'localhost',
            port: Number(process.env.REDIS_PORT || 6379),
            password: process.env.REDIS_PASSWORD || undefined,
          });

      this.ownedRedis.on('error', (err) => {
        const nowMs = Date.now();
        if (nowMs >= this.circuitOpenUntil) {
          this.circuitOpenUntil = nowMs + CIRCUIT_BREAKER_COOLDOWN_MS;
          this.logger.warn(
            { err, cooldownMs: CIRCUIT_BREAKER_COOLDOWN_MS },
            'Redis rate-limit client error; circuit opened for 15s using in-memory fallback'
          );
        }
      });
    }

    return this.ownedRedis;
  }

  private resolveClientIp(req: FastifyRequest): string {
    if (req.ip && req.ip.trim().length > 0) {
      return req.ip.trim();
    }
    return req.socket?.remoteAddress || 'unknown-client';
  }

  onModuleInit(): void {
    const redis = this.getRedisClient();
    if (redis) {
      // Non-blocking warm-up shared through connectPromise so startup waits do not block boot.
      void this.ensureRedisConnected(redis).catch(() => undefined);
    }
  }

  async onModuleDestroy(): Promise<void> {
    this.connectPromise = null;
    if (this.ownedRedis) {
      const client = this.ownedRedis;
      this.ownedRedis = null;
      await client.quit().catch(() => client.disconnect());
    }
  }

  private async ensureRedisConnected(redis: RateLimitRedisClient): Promise<void> {
    if (!redis.connect || !redis.status || redis.status === 'ready') {
      return;
    }

    if (!this.connectPromise) {
      this.connectPromise = (async () => {
        let timer: ReturnType<typeof setTimeout> | undefined;
        try {
          if (redis.status === 'wait') {
            const timeoutPromise = new Promise<never>((_resolve, reject) => {
              timer = setTimeout(() => {
                reject(new Error(`Redis connect timeout after ${CONNECT_TIMEOUT_MS}ms`));
              }, CONNECT_TIMEOUT_MS);
            });
            await Promise.race([redis.connect!(), timeoutPromise]);
            return;
          }

          if (redis.status === 'connecting' || redis.status === 'reconnecting') {
            await new Promise<void>((resolve, reject) => {
              const cleanup = () => {
                if (timer) {
                  clearTimeout(timer);
                  timer = undefined;
                }
                redis.off?.('ready', onReady);
                redis.off?.('error', onError);
                redis.off?.('close', onClose);
              };
              const onReady = () => {
                cleanup();
                resolve();
              };
              const onError = (err: unknown) => {
                cleanup();
                reject(err instanceof Error ? err : new Error(String(err)));
              };
              const onClose = () => {
                cleanup();
                reject(new Error('Redis connection closed before ready'));
              };

              timer = setTimeout(() => {
                cleanup();
                reject(new Error(`Redis connect timeout after ${CONNECT_TIMEOUT_MS}ms`));
              }, CONNECT_TIMEOUT_MS);

              redis.once?.('ready', onReady);
              redis.once?.('error', onError);
              redis.once?.('close', onClose);
            });
          }
        } finally {
          if (timer) {
            clearTimeout(timer);
          }
          this.connectPromise = null;
        }
      })();
    }

    await this.connectPromise;
  }

  canActivate(context: ExecutionContext): boolean | Promise<boolean> {
    const config = this.reflector.getAllAndOverride<RateLimitConfig | undefined>(
      RATE_LIMIT_KEY,
      [context.getHandler(), context.getClass()]
    );

    // If no @RateLimit decorator present on route or controller, allow
    if (!config) {
      return true;
    }

    const http = context.switchToHttp();
    const req = http.getRequest<FastifyRequest>();
    const res = http.getResponse<FastifyReply>();

    const ip = this.resolveClientIp(req);
    const rawUrl = req.url || '/';
    const routePath = req.routeOptions?.url || rawUrl.split('?')[0] || '/';
    const clientKey = `${ip}:${routePath}`;

    const redis = this.getRedisClient();
    if (!redis || Date.now() < this.circuitOpenUntil) {
      return this.checkMemoryRateLimit(clientKey, config, res);
    }

    return this.checkRedisRateLimit(redis, clientKey, config, res);
  }

  private async checkRedisRateLimit(
    redis: RateLimitRedisClient,
    clientKey: string,
    config: RateLimitConfig,
    res: FastifyReply
  ): Promise<boolean> {
    const now = Date.now();
    const ttlMs = config.ttlSeconds * 1000;
    const windowStart = now - ttlMs;
    const member = `${now}-${crypto.randomUUID()}`;

    try {
      await this.ensureRedisConnected(redis);

      const result = (await redis.eval(
        SLIDING_WINDOW_LUA,
        1,
        `yogaos:rl:${clientKey}`,
        now,
        windowStart,
        ttlMs,
        config.limit,
        member
      )) as [number, number] | null;

      if (this.circuitOpenUntil > 0) {
        this.circuitOpenUntil = 0;
        this.logger.info('Redis rate-limit circuit closed; resumed distributed Redis rate limiting');
      }

      if (Array.isArray(result) && Number(result[0]) === 0) {
        const retryAfterSeconds = Math.max(1, Math.ceil(Number(result[1] || ttlMs) / 1000));
        this.throwTooManyRequests(res, retryAfterSeconds);
      }

      return true;
    } catch (err) {
      if (err instanceof HttpException) {
        throw err;
      }
      const nowMs = Date.now();
      const wasClosed = nowMs >= this.circuitOpenUntil;
      this.circuitOpenUntil = nowMs + CIRCUIT_BREAKER_COOLDOWN_MS;
      if (wasClosed) {
        this.logger.warn(
          { err, cooldownMs: CIRCUIT_BREAKER_COOLDOWN_MS },
          'Redis rate-limit check unavailable; circuit opened for 15s using in-memory fallback'
        );
      }
      return this.checkMemoryRateLimit(clientKey, config, res);
    }
  }

  private checkMemoryRateLimit(
    clientKey: string,
    config: RateLimitConfig,
    res: FastifyReply
  ): boolean {
    const now = Date.now();
    const windowStart = now - config.ttlSeconds * 1000;

    let record = this.clients.get(clientKey);
    if (!record) {
      record = { timestamps: [] };
      this.clients.set(clientKey, record);
    }

    // Filter out timestamps outside current sliding window
    record.timestamps = record.timestamps.filter((ts) => ts > windowStart);

    if (record.timestamps.length >= config.limit) {
      const oldest = record.timestamps[0];
      const retryAfterSeconds = Math.max(
        1,
        Math.ceil((oldest + config.ttlSeconds * 1000 - now) / 1000)
      );
      this.throwTooManyRequests(res, retryAfterSeconds);
    }

    record.timestamps.push(now);

    if (this.clients.size > 2000) {
      for (const [k, v] of this.clients.entries()) {
        v.timestamps = v.timestamps.filter((ts) => ts > windowStart);
        if (v.timestamps.length === 0) {
          this.clients.delete(k);
        }
      }
    }

    return true;
  }

  private throwTooManyRequests(res: FastifyReply, retryAfterSeconds: number): never {
    res.header('Retry-After', String(retryAfterSeconds));
    throw new HttpException(
      {
        statusCode: HttpStatus.TOO_MANY_REQUESTS,
        message: 'Too many authentication attempts. Please try again later.',
        retryAfter: retryAfterSeconds,
      },
      HttpStatus.TOO_MANY_REQUESTS
    );
  }
}
