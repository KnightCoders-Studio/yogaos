# YogaOS — Production Deployment & Operational Runbook

**Document Reference:** `docs/operations/PRODUCTION_DEPLOYMENT_GUIDE.md`  
**Version:** 1.0.0 (Release Hardening Baseline — Phase P20)  
**Status:** Staging runbook. See the [dual-portal acceptance report](./DUAL_PORTAL_ACCEPTANCE.md) for release blockers.

---

## 1. Architecture & Topography

Deploy Academy and Management as separate Next.js services behind the HTTPS reverse proxy. Both frontends use the same NestJS API. Keep PostgreSQL and Redis on the private network.

```
                      Internet Clients (Web / Tablet PWA)
                                      │
                                      ▼
                        Reverse Proxy (Nginx / Cloudflare)
                         SSL/TLS Termination (Port 443)
                                      │
             ┌────────────────┬──────────────────────────┐
             ▼                ▼                          ▼
         Academy          Management          API Server (NestJS / Fastify)
         Port 3000        Port 3001           Port 4000 / Internal Pod
                                                         │
                                  ┌──────────────────────┼──────────────────────┐
                                  ▼                      ▼                      ▼
                       PostgreSQL 16 Database      Redis 7 Daemon       Background Workers
                        Shared Multi-Tenant          Jobs & Cache      apps/workers (Billing)
```

---

## 2. Environment Configuration Matrix

All production secrets and runtime flags must be configured via environment variables or secret managers (AWS Secrets Manager, GCP Secret Manager, or Kubernetes Secrets).

| Variable Name | Required | Default / Example | Purpose |
| :--- | :---: | :--- | :--- |
| `NODE_ENV` | Yes | `production` | Enables production optimizations, secure cookies, and strict HMAC validation. |
| `API_PORT` | No | `4000` | Port for the NestJS/Fastify API service. |
| Frontend service ports | Yes | `3000` and `3001` | Academy and Management ports used by the workspace start commands. |
| `DATABASE_URL` | Yes | `postgresql://user:pass@host:5432/yogaos_prod?schema=public` | Production PostgreSQL 16 connection URI. |
| `REDIS_HOST` | Yes | `redis` | Redis server hostname. |
| `REDIS_PORT` | Yes | `6379` | Set the port of the managed Redis service. Local Docker publishes Redis on 16380. |
| `REDIS_PASSWORD`| No | `<secret>` | Redis auth password. |
| `JWT_SECRET` | Yes | `<secure_random_string_32_chars>` | Session token signing secret. |
| `ENCRYPTION_KEY`| Yes | `<secure_random_string_32_chars>` | AES-256-GCM medical health disclaimer encryption key. |
| `NEXT_PUBLIC_API_URL` | Yes | `https://api.yogaos.in/v1` | Publicly accessible API base URL. |
| `NEXT_PUBLIC_APP_URL` | Yes | `https://academy.yogaos.in` | Academy public base URL. |
| `NEXT_PUBLIC_ACADEMY_URL` | Yes | `https://academy.yogaos.in` | Academy URL used by Management links. |
| `NEXT_PUBLIC_MANAGEMENT_URL` | Yes | `https://management.yogaos.in` | Staff sign-in URL used by Academy links. |
| `CORS_ALLOWED_ORIGINS`| Yes | `https://academy.yogaos.in,https://management.yogaos.in` | Comma-separated list of allowed frontend origins. |
| `TRUST_PROXY` | No | `false` (e.g. `127.0.0.1,10.0.0.0/8` or `loopback,uniquelocal`) | Fastify 5 reverse-proxy trust setting. Defaults to `false` to prevent `X-Forwarded-For` spoofing (and Fastify 5 fails closed on raw hop counts); configure trusted proxy IP/CIDR ranges (`127.0.0.1,10.0.0.0/8`) or presets (`loopback,uniquelocal`) behind Nginx/Cloudflare/ALB so `req.ip` reflects the real client IP. |
| `LOG_LEVEL` | No | `info` | Logging verbosity (`fatal`, `error`, `warn`, `info`, `debug`). |

---

## 3. Deployment Procedure

### 3.1 Step 1: Database Migration Deployment
Always deploy database migrations before spinning up updated application containers:

```bash
# In CI/CD or bastion runner:
pnpm --filter @yogaos/database exec prisma migrate deploy
```

> [!IMPORTANT]
> Never run `prisma migrate dev` or `prisma db push` in production. `prisma migrate deploy` applies verified, committed migrations idempotently without resetting data.

### 3.2 Step 2: Build & Containerization

```bash
# Build monorepo packages
pnpm install --frozen-lockfile
pnpm db:generate
pnpm build --concurrency=1 --env-mode=loose
```

The repository’s Compose file starts local PostgreSQL and Redis. Run the following commands as separate services under the deployment platform’s process manager.

```bash
pnpm --filter @yogaos/api start
pnpm --filter @yogaos/academy start
pnpm --filter @yogaos/management start
```

### 3.3 Step 3: Background Worker Startup

```bash
# Start worker daemon
pnpm --filter @yogaos/workers start
```

---

## 4. Health Checks & Observability

### 4.1 Health Check Endpoints
- **API Health:** `GET /v1/health`
  - Returns the current database connection status and API uptime. Use the JSON body to distinguish `ok` and `degraded`.
  ```json
  {
    "status": "ok",
    "services": { "database": "connected", "redis": "unreachable" }
  }
  ```
- **Frontend health:** Request `GET /` on Academy and Management.
- **PostgreSQL Health:** `pg_isready -U yogaos -d yogaos_dev`
- **Redis Health:** Use `redis-cli ping` from the private network. The API health endpoint does not probe Redis.

### 4.2 Structured Logging & Auditing
- Logs are formatted in structured JSON via `@yogaos/logger` (Pino).
- Security events are stored synchronously in PostgreSQL `AuditLog`.

---

## 5. Rollback & Incident Response Runbook

### 5.1 Application Rollback
If a critical runtime defect is detected in a new release:
1. Revert container image tag to previous stable release tag in deployment configuration.
2. Trigger rolling restart: `docker compose restart api web`.
3. Confirm API `/v1/health` responds with `status: "ok"`.

### 5.2 Migration Rollback Guideline
- YogaOS migrations are additive and forward-compatible.
- If a migration must be reverted, author a compensating forward migration (e.g. `pnpm prisma migrate new`) rather than modifying applied historical migrations.
