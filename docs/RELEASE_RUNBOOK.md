# YogaOS — Release Readiness & Operations Runbook

> Generated in Phase 10. Do **not** deploy to production or enable live payments without completing the external configuration checklist below.

## 1. Architecture & Local Ports
- **Academy (Public Site & Student Portal):** `http://localhost:3000`
- **Management (Owner & Teacher Console):** `http://localhost:3001`
- **API (NestJS / Fastify):** `http://localhost:4000/v1`
- **Health Check:** `GET /v1/health` (verifies PostgreSQL + Redis connectivity)
- **PostgreSQL (Dev):** `127.0.0.1:15433/yogaos_dev` (**never touch port 5432**)
- **Redis (Dev):** `127.0.0.1:16380`
- **LiveKit (Dev):** `http://localhost:7880`

## 2. Required Environment Variables
| Variable | Purpose | Production Notes |
|---|---|---|
| `DATABASE_URL` | PostgreSQL connection string | Use managed Postgres + TLS (`?sslmode=require`) |
| `REDIS_HOST` / `REDIS_PORT` / `REDIS_URL` | Sessions, rate limits, queues | Use private VPC Redis |
| `JWT_SECRET` | Auth token signing | Strong random 32+ byte secret |
| `LIVEKIT_URL` / `LIVEKIT_API_KEY` / `LIVEKIT_API_SECRET` | Live online classes | Required for live rooms |
| `FACE_MODEL_DIR` / `FACE_PYTHON_BIN` | Camera (face) attendance | Optional; the Docker image sets it up. Elsewhere run `python face/setup.py` in `apps/api` once |
| `PUBLIC_PAYMENT_SANDBOX_ENABLED` | Local test checkout | **Set `false` in production** |
| `PUBLIC_PAYMENT_SANDBOX_SECRET` | HMAC-SHA256 webhook signing secret | Required if sandbox enabled outside local dev |
| `RAZORPAY_KEY_ID` / `RAZORPAY_KEY_SECRET` | Live Razorpay checkout | Point webhook to `/v1/billing/webhooks/razorpay` |
| `STRIPE_SECRET_KEY` | Live Stripe checkout (optional) | Point webhook to `/v1/billing/webhooks/stripe` |
| `SMTP_HOST` / `RESEND_API_KEY` | External email delivery | Optional; in-app alerts work without it |
| `SMS_API_KEY` / `WHATSAPP_API_TOKEN` | External SMS/WhatsApp | Optional |

## 3. Database Migration & Backup Runbook
- **Deploy migrations (never reset prod!):**
  ```bash
  pnpm --filter @yogaos/database exec prisma migrate deploy
  pnpm --filter @yogaos/database db:generate
  ```
- **Backup (`pg_dump`):**
  ```bash
  pg_dump "$DATABASE_URL" --format=custom --file="yogaos-backup-$(date +%Y%m%d).dump"
  ```
- **Restore (`pg_restore`):**
  ```bash
  pg_restore --clean --if-exists --dbname="$DATABASE_URL" yogaos-backup-YYYYMMDD.dump
  ```

## 4. Build & Verification Commands
```bash
pnpm --filter @yogaos/contracts build
pnpm --filter @yogaos/api-client build
pnpm --filter @yogaos/ui build
pnpm --filter @yogaos/api build
pnpm --filter @yogaos/management typecheck
pnpm --filter @yogaos/academy typecheck
pnpm --filter @yogaos/management test
pnpm --filter @yogaos/academy test
pnpm --filter @yogaos/api exec vitest run test/website-builder.spec.ts test/public-registration.spec.ts test/engagement.spec.ts test/finance.spec.ts test/reports.spec.ts
```

## 5. External Dependencies Pending Production Credentials
- Live payment gateway keys (Razorpay / Stripe) + live webhook URLs.
- LiveKit Egress + S3-compatible object storage for automated class recordings.
- Email / SMS / WhatsApp providers for outbound notifications.
- Production domain / TLS / reverse-proxy configuration (explicitly deferred).
