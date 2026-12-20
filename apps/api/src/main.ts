import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, NestFastifyApplication } from '@nestjs/platform-fastify';
import { ValidationPipe, VersioningType } from '@nestjs/common';
import fastifyCors from '@fastify/cors';
import fastifyCookie from '@fastify/cookie';
import fastifyMultipart from '@fastify/multipart';
import { getEnv } from '@yogaos/config';
import { getLogger } from '@yogaos/logger';
import { AppModule } from './app.module.js';
import { HttpExceptionFilter } from './common/filters/http-exception.filter.js';
import { assertProductionSecretsSafe } from './common/security/production-secret-guard.js';

const logger = getLogger('Bootstrap');

export function resolveTrustProxy(raw?: string): boolean | string | string[] {
  if (!raw) {
    return false;
  }
  const trimmed = raw.trim();
  if (trimmed === '' || trimmed.toLowerCase() === 'false') {
    return false;
  }
  if (trimmed.toLowerCase() === 'true') {
    return true;
  }
  if (trimmed.includes(',')) {
    return trimmed
      .split(',')
      .map((entry) => entry.trim())
      .filter((entry) => entry.length > 0);
  }
  return trimmed;
}

async function bootstrap() {
  const env = getEnv();
  assertProductionSecretsSafe(process.env);

  const app = await NestFactory.create<NestFastifyApplication>(
    AppModule,
    new FastifyAdapter({
      logger: false, // We use structured @yogaos/logger
      trustProxy: resolveTrustProxy(process.env.TRUST_PROXY),
      bodyLimit: 30 * 1024 * 1024, // 30MB for local media uploads
    }),
    { rawBody: true }
  );

  // Security & HTTP Middleware
  const isProduction = env.NODE_ENV === 'production';
  const allowedOrigins = process.env.CORS_ALLOWED_ORIGINS
    ? process.env.CORS_ALLOWED_ORIGINS.split(',').map((o) => o.trim())
    : isProduction
      ? [] // assertProductionSecretsSafe requires CORS_ALLOWED_ORIGINS in production
      : [env.NEXT_PUBLIC_APP_URL, 'http://localhost:3000', 'http://127.0.0.1:3000', 'http://localhost:3001', 'http://127.0.0.1:3001'];

  await app.register(fastifyCors, {
    origin: (origin, callback) => {
          if (!origin || allowedOrigins.includes(origin)) {
            callback(null, true);
          } else {
            callback(new Error('CORS origin unauthorized by policy'), false);
          }
        },
    credentials: false,
  });

  await app.register(fastifyCookie);
  await app.register(fastifyMultipart, {
    limits: {
      fileSize: 150 * 1024 * 1024, // 150MB max video upload
      files: 1,
    },
  });

  // Security Headers Hook (Defense-in-Depth)
  const fastifyInstance = app.getHttpAdapter().getInstance();
  fastifyInstance.addHook('onSend', async (request: any, reply: any) => {
    reply.header('X-Content-Type-Options', 'nosniff');
    reply.header('X-Frame-Options', 'DENY');
    reply.header('X-XSS-Protection', '0');
    reply.header('Referrer-Policy', 'no-referrer');
    if(!reply.hasHeader('Cache-Control'))reply.header('Cache-Control','no-store');
    reply.header('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    reply.header('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  });

  // Global Exception Filter
  app.useGlobalFilters(new HttpExceptionFilter());

  // Global Validation
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    })
  );

  // API Versioning under /v1
  app.enableVersioning({
    type: VersioningType.URI,
    defaultVersion: '1',
  });

  const port = env.API_PORT || 4000;
  const host = process.env.API_BIND_HOST || (isProduction ? '0.0.0.0' : '127.0.0.1');
  if(!isProduction && process.env.ALLOW_LOCAL_AUTH_DEBUG==='true' && !['127.0.0.1','::1','localhost'].includes(host))throw new Error('Local auth debug requires loopback binding');
  await app.listen(port, host);

  logger.info(`YogaOS API Server running on http://localhost:${port}/v1`);
  logger.info(`Health check available at http://localhost:${port}/v1/health`);
}

bootstrap().catch((err) => {
  logger.error({ err }, 'Fatal error during API bootstrap');
  process.exit(1);
});
