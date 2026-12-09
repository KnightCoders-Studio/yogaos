import { Injectable, Inject, Optional, OnModuleDestroy } from '@nestjs/common';
import { Redis } from 'ioredis';
import * as crypto from 'crypto';
import { getLogger } from '@yogaos/logger';

export const LOGIN_HARDENING_REDIS_CLIENT = 'LOGIN_HARDENING_REDIS_CLIENT';

export const ACCT_IP_FAILURE_LIMIT = 5;
export const ACCT_IP_WINDOW_SECONDS = 15 * 60; // 15 minutes
export const GLOBAL_SPRAY_FAILURE_LIMIT = 15;
export const GLOBAL_SPRAY_WINDOW_SECONDS = 30 * 60; // 30 minutes

const CONNECT_TIMEOUT_MS = 300;
const CIRCUIT_BREAKER_COOLDOWN_MS = 15_000;

interface CounterEntry {
  count: number;
  expiresAtMs: number;
}

@Injectable()
export class LoginHardeningService implements OnModuleDestroy {
  private readonly logger = getLogger('LoginHardeningService');
  private readonly memoryCounters = new Map<string, CounterEntry>();
  private readonly redisClient: Redis | null;
  private readonly ownsRedisClient: boolean;
  private connectPromise: Promise<void> | null = null;
  private circuitOpenedAt: number | null = null;

  constructor(
    @Optional() @Inject(LOGIN_HARDENING_REDIS_CLIENT) injectedRedis?: Redis | null
  ) {
    if (injectedRedis !== undefined) {
      this.redisClient = injectedRedis;
      this.ownsRedisClient = false;
    } else if (process.env.NODE_ENV !== 'test' && process.env.REDIS_URL) {
      this.redisClient = new Redis(process.env.REDIS_URL, {
        lazyConnect: true,
        maxRetriesPerRequest: 1,
        enableOfflineQueue: false,
      });
      this.ownsRedisClient = true;
    } else {
      this.redisClient = null;
      this.ownsRedisClient = false;
    }
  }

  async onModuleDestroy(): Promise<void> {
    if (this.ownsRedisClient && this.redisClient) {
      try {
        await this.redisClient.quit();
      } catch {
        this.redisClient.disconnect();
      }
    }
  }

  private hashEmail(email: string): string {
    return crypto.createHash('sha256').update(email.trim().toLowerCase()).digest('hex');
  }

  private acctIpKey(email: string, ip: string): string {
    return `yogaos:auth:acct-ip:${this.hashEmail(email)}:${ip || 'unknown'}`;
  }

  private globalAcctKey(email: string): string {
    return `yogaos:auth:acct-global:${this.hashEmail(email)}`;
  }

  private isCircuitOpen(): boolean {
    if (this.circuitOpenedAt === null) {
      return false;
    }
    if (Date.now() - this.circuitOpenedAt >= CIRCUIT_BREAKER_COOLDOWN_MS) {
      this.circuitOpenedAt = null;
      return false;
    }
    return true;
  }

  private openCircuit(err: unknown): void {
    if (this.circuitOpenedAt === null) {
      this.logger.warn(
        { err },
        'Redis login-hardening unavailable; using in-memory fallback for 15s'
      );
    }
    this.circuitOpenedAt = Date.now();
  }

  private async getRedisIfReady(): Promise<Redis | null> {
    if (!this.redisClient || this.isCircuitOpen()) {
      return null;
    }

    if (this.redisClient.status === 'ready') {
      return this.redisClient;
    }

    if (!this.connectPromise) {
      this.connectPromise = Promise.race([
        this.redisClient.connect().catch(() => {}),
        new Promise<void>((resolve) => setTimeout(resolve, CONNECT_TIMEOUT_MS)),
      ]).finally(() => {
        this.connectPromise = null;
      });
    }

    await this.connectPromise;
    return (this.redisClient.status as string) === 'ready' ? this.redisClient : null;
  }

  private getMemoryCount(key: string): number {
    const now = Date.now();
    const existing = this.memoryCounters.get(key);
    if (!existing) {
      return 0;
    }
    if (existing.expiresAtMs <= now) {
      this.memoryCounters.delete(key);
      return 0;
    }
    return existing.count;
  }

  private incrementMemory(key: string, ttlSeconds: number): number {
    const now = Date.now();
    const existing = this.memoryCounters.get(key);
    if (!existing || existing.expiresAtMs <= now) {
      this.memoryCounters.set(key, { count: 1, expiresAtMs: now + ttlSeconds * 1000 });
      return 1;
    }
    existing.count += 1;
    return existing.count;
  }

  private async getCount(key: string): Promise<number> {
    const redis = await this.getRedisIfReady();
    if (redis) {
      try {
        const val = await redis.get(key);
        return val ? Number(val) : 0;
      } catch (err) {
        this.openCircuit(err);
      }
    }
    return this.getMemoryCount(key);
  }

  private async incrementCounter(key: string, ttlSeconds: number): Promise<number> {
    const redis = await this.getRedisIfReady();
    if (redis) {
      try {
        const count = await redis.incr(key);
        if (count === 1) {
          await redis.expire(key, ttlSeconds);
        }
        return count;
      } catch (err) {
        this.openCircuit(err);
      }
    }
    return this.incrementMemory(key, ttlSeconds);
  }

  private async deleteCounter(key: string): Promise<void> {
    this.memoryCounters.delete(key);
    const redis = await this.getRedisIfReady();
    if (redis) {
      try {
        await redis.del(key);
      } catch (err) {
        this.openCircuit(err);
      }
    }
  }

  async checkAcctIpBlocked(email: string, ip: string): Promise<boolean> {
    const count = await this.getCount(this.acctIpKey(email, ip));
    return count >= ACCT_IP_FAILURE_LIMIT;
  }

  async isGlobalSprayActive(email: string): Promise<boolean> {
    const count = await this.getCount(this.globalAcctKey(email));
    return count >= GLOBAL_SPRAY_FAILURE_LIMIT;
  }

  async recordFailedAttempt(email: string, ip: string): Promise<void> {
    await Promise.all([
      this.incrementCounter(this.acctIpKey(email, ip), ACCT_IP_WINDOW_SECONDS),
      this.incrementCounter(this.globalAcctKey(email), GLOBAL_SPRAY_WINDOW_SECONDS),
    ]);
  }

  async clearAcctIpFailures(email: string, ip: string): Promise<void> {
    await this.deleteCounter(this.acctIpKey(email, ip));
  }
}
