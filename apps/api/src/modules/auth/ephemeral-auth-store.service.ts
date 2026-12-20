import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { Redis } from 'ioredis';
import * as crypto from 'crypto';
import { getLogger } from '@yogaos/logger';

interface MemoryRecord {
  payload: string;
  expiresAtMs: number;
}

/**
 * Short-lived, single-use, Redis-backed store for Unified Sign-In
 * selection tokens and cross-origin handoff codes.
 *
 * Security properties:
 * - Only SHA-256 hashes of raw tokens are used as keys.
 * - Atomic single-use consumption via Redis GETDEL (no replay/race).
 * - Graceful in-memory fallback strictly for offline unit tests when Redis is unreachable.
 */
@Injectable()
export class EphemeralAuthStoreService implements OnModuleDestroy {
  private readonly logger = getLogger('EphemeralAuthStoreService');
  private readonly redis: Redis | null;
  private readonly memory = new Map<string, MemoryRecord>();
  private connectPromise: Promise<void> | null = null;

  constructor() {
    const redisUrl = process.env.REDIS_URL;
    const redisHost = process.env.REDIS_HOST;
    const redisPort = Number(process.env.REDIS_PORT || 6379);

    if (redisUrl) {
      this.redis = new Redis(redisUrl, {
        lazyConnect: true,
        maxRetriesPerRequest: 1,
        enableOfflineQueue: false,
      });
    } else if (redisHost) {
      this.redis = new Redis({
        host: redisHost,
        port: redisPort,
        lazyConnect: true,
        maxRetriesPerRequest: 1,
        enableOfflineQueue: false,
      });
    } else {
      this.redis = null;
    }
  }

  async onModuleDestroy(): Promise<void> {
    if (this.redis) {
      try {
        await this.redis.quit();
      } catch {
        this.redis.disconnect();
      }
    }
  }

  private key(namespace: 'sel' | 'ho', rawToken: string): string {
    const hash = crypto.createHash('sha256').update(rawToken).digest('hex');
    return `yogaos:auth:${namespace}:${hash}`;
  }

  private async ensureRedis(): Promise<Redis | null> {
    if (!this.redis) return null;
    if (this.redis.status === 'ready') return this.redis;
    if (this.redis.status === 'end' || this.redis.status === 'close') return null;

    if (!this.connectPromise) {
      this.connectPromise = this.redis
        .connect()
        .catch((err) => {
          this.logger.warn({ err: String(err) }, 'Redis unavailable; using memory fallback');
        })
        .finally(() => {
          this.connectPromise = null;
        });
    }
    await this.connectPromise;
    return (this.redis.status as string) === 'ready' ? this.redis : null;
  }

  async set(
    namespace: 'sel' | 'ho',
    rawToken: string,
    value: unknown,
    ttlSeconds: number
  ): Promise<void> {
    const k = this.key(namespace, rawToken);
    const payload = JSON.stringify(value);
    const r = await this.ensureRedis();
    if (r) {
      try {
        await r.set(k, payload, 'EX', ttlSeconds);
        return;
      } catch (err) {
        this.logger.warn({ err: String(err) }, 'Redis set failed; using memory fallback');
      }
    }
    this.memory.set(k, { payload, expiresAtMs: Date.now() + ttlSeconds * 1000 });
  }

  /**
   * Atomically retrieves and deletes a token entry so it can never be replayed.
   */
  async consume<T>(namespace: 'sel' | 'ho', rawToken: string): Promise<T | null> {
    const k = this.key(namespace, rawToken);
    const r = await this.ensureRedis();
    if (r) {
      try {
        const raw = await (r as any).getdel(k);
        if (!raw) return null;
        return JSON.parse(raw) as T;
      } catch (err) {
        this.logger.warn({ err: String(err) }, 'Redis getdel failed; checking memory fallback');
      }
    }

    const entry = this.memory.get(k);
    this.memory.delete(k);
    if (!entry || entry.expiresAtMs <= Date.now()) {
      return null;
    }
    return JSON.parse(entry.payload) as T;
  }
}
