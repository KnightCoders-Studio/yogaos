import { Controller, Get } from '@nestjs/common';
import { prisma } from '@yogaos/database';
import { HealthCheckResponse } from '@yogaos/contracts';
import { getEnv } from '@yogaos/config';
import { Redis } from 'ioredis';

@Controller('health')
export class HealthController {
  private async checkRedis(): Promise<'connected' | 'unreachable'> {
    const env = getEnv();
    const options = { connectTimeout: 1000, commandTimeout: 1000, maxRetriesPerRequest: 0, retryStrategy: () => null };
    const client = process.env.REDIS_URL
      ? new Redis(process.env.REDIS_URL, options)
      : new Redis({ ...options, host: env.REDIS_HOST, port: env.REDIS_PORT, password: env.REDIS_PASSWORD || undefined });
    client.on('error', () => {}); // The ping result reports connection failures.
    try {
      return await client.ping() === 'PONG' ? 'connected' : 'unreachable';
    } catch {
      return 'unreachable';
    } finally {
      client.disconnect();
    }
  }

  @Get()
  async check(): Promise<HealthCheckResponse> {
    let dbStatus: 'connected' | 'disconnected' | 'unreachable' = 'disconnected';

    try {
      await prisma.$queryRaw`SELECT 1`;
      dbStatus = 'connected';
    } catch {
      dbStatus = 'unreachable';
    }

    const redis = await this.checkRedis();
    return {
      status: dbStatus === 'connected' && redis === 'connected' ? 'ok' : 'degraded',
      version: '1.0.0',
      uptime: process.uptime(),
      timestamp: new Date().toISOString(),
      services: {
        database: dbStatus,
        redis,
      },
    };
  }
}
