# YogaOS — Local Development & Environment Setup Guide

**Document Reference:** `docs/engineering/DEVELOPMENT_SETUP.md`  
**Version:** 1.0.0 (Engineering Baseline — Phase P06)  
**Status:** Approved for Local Engineering  

---

## 1. System Requirements

* **Operating System:** Windows 10/11, macOS (Apple Silicon or Intel), or Linux (Ubuntu 22.04+).
* **Node.js:** `>= 20.0.0` (LTS 20/22 or Node 24).
* **pnpm:** Use the version pinned in the root `package.json`.
* **Docker Desktop / Docker Engine:** Required for containerized PostgreSQL 16 and Redis 7.

---

## 2. Workspace Initialization

### Step 1: Environment Configuration
For a fresh installation, copy `.env.example` to `.env`. Preserve existing credentials and keys when upgrading.
```bash
cp .env.example .env
```
Docker Compose publishes PostgreSQL on port 15433 and Redis on port 16380 at loopback by default.

### Step 2: Install Monorepo Dependencies
```bash
pnpm install --frozen-lockfile
```
The workspace installs the shared packages, the Academy and Management frontends, the API, and the workers.

### Step 3: Start Local Backing Infrastructure
```bash
pnpm docker:up
```
This runs `docker compose -f infrastructure/docker/docker-compose.yml up -d` starting:
* `yogaos-postgres` runs PostgreSQL 16 on host port 15433.
* `yogaos-redis` runs Redis 7 on host port 16380.

To stop the containers:
```bash
pnpm docker:down
```

### Step 4: Apply migrations and generate Prisma Client

Set `DATABASE_URL` in the shell used for the Prisma CLI commands.

```bash
pnpm --filter @yogaos/database exec prisma validate
pnpm --filter @yogaos/database exec prisma migrate deploy
pnpm db:generate
```
Generates the typed `@prisma/client` from `packages/database/prisma/schema.prisma`.

---

## 3. Running Applications

### Start All Services Concurrently
```bash
pnpm dev --env-mode=loose
```
Turborepo orchestrates parallel execution:
* `apps/academy` serves Student, YTTC and Career at `http://localhost:3000`.
* `apps/management` serves authorized staff at `http://localhost:3001`.
* `apps/api`: NestJS Fastify API on `http://localhost:4000/v1`
* `apps/workers`: Background worker daemon on console

### Start Individual Workspaces
* Run API only: `pnpm --filter @yogaos/api dev`
* Run Academy only with `pnpm --filter @yogaos/academy dev`.
* Run Management only with `pnpm --filter @yogaos/management dev`.
* Run Workers only: `pnpm --filter @yogaos/workers dev`

---

## 4. Verification & Testing

### Workspace Health Checks
* **API Health Endpoint:**
  ```bash
  curl http://localhost:4000/v1/health
  ```
  Expected Response:
  ```json
  {
    "status": "ok",
    "version": "1.0.0",
    "services": {
      "database": "connected"
    }
  }
  ```

### Build & Linting Verification
* Type check all workspaces: `pnpm typecheck`
* Lint all workspaces: `pnpm lint`
* Production build: `pnpm build`
