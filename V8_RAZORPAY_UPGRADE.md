# YogaOS V8 — Razorpay test checkout and course catalog

Base: V7 Teacher Role Separation. Existing 27 migrations and pnpm lockfile preserved. New additive migration: `20261219000000_razorpay_checkout` (three nullable invoice fields and unique order ID index). No new npm packages. The source uses Razorpay Orders/Payments REST APIs and hosted Standard Checkout.

## Scope and safeguards

- Student: published GENERAL courses and membership plans, approved admission checkout, membership invoice checkout.
- Teacher Training: published YTTC courses and approved admission checkout only.
- Teacher Career: recruitment only, no payment or course checkout. Instructor/management remain on 3001.
- Course cards show category, duration, hours, trainer if assigned, branch/batch, delivery mode, application deadline, seats and base fee. Details page includes syllabus. Management course fee entry uses major units (₹ for INR); database and API still use integer minor units. Membership price storage is unchanged.
- Invoice balance in paise is authoritative. Browser cannot select amount or institute account. The single enabled merchant is explicitly bound to one tenant ID. Order ID and amount are stored before exposing checkout. Verify callback HMAC and fetch captured payment from Razorpay; require matching order, amount, INR and no refund. Webhook uses raw-body HMAC and fetches payment again. A captured payment is recorded via existing serializable payment service and idempotency key. Manual payment and void are blocked once the invoice is claimed. Membership activation reuses the existing invoice payment workflow; courses still require management CONFIRM after payment.
- Test mode ONLY: `rzp_test_` key, explicit enable flag, NODE_ENV development/test, and database named `yogaos_razorpay_test`. The test checkout is hidden on other databases. Live keys are rejected, including in production. Do not transfer test payment records into a real database. Single merchant only; no platform merchant routing or split settlements.
- If order creation is ambiguous (timeout or DB write failure), the invoice remains claimed; never clear the claim or manually record a second payment without checking Razorpay dashboard and reconciling the invoice. No operator recovery/release UI yet. Order status refresh can recover a captured payment for a persisted order. Webhook does not replace reconciliation of unknown orders, refunds or disputes.
- Live collection remains blocked: full seat reservation/expiry, cancellation/refunds/entitlement reversal, merchant onboarding, reconciliation operator workflow, membership plan snapshot/changes and complete real API testing must be implemented/verified first. No guarantee of seat after payment; test paid course awaits management confirmation. Existing V6/V7 limitations remain.

## A. Upgrade existing local project (keeps original database)

Stop dev servers. Back up database and current project. Extract this ZIP into a fresh folder; do not overwrite old routes. Copy root `.env`, both frontend `.env.local` files and private uploads from your local project. Keep existing secrets and ports. Leave RAZORPAY_TEST_ENABLED=false on original database. Run from project root PowerShell:

```powershell
$env:DATABASE_URL = "postgresql://yogaos:yogaos_secret@127.0.0.1:15433/yogaos_dev?schema=public"
$env:NODE_OPTIONS = "--max-old-space-size=4096"
pnpm install --frozen-lockfile
pnpm --filter @yogaos/database exec prisma validate
pnpm --filter @yogaos/database exec prisma migrate deploy
pnpm db:generate
pnpm --filter @yogaos/contracts exec tsc -b --force
pnpm --filter @yogaos/api-client exec tsc -b --force
pnpm --filter @yogaos/api build
pnpm build --concurrency=1
node --experimental-strip-types --test scripts/verify-*.mjs
```

Stop if any command fails. Do not seed or reset the existing database. Start `pnpm dev` after successful builds; no need to restart healthy Docker containers.

## B. Enable Razorpay on a separate disposable local test database

Use synthetic data only; stop servers before switching databases. Create the test database **once**, if it does not already exist:

```powershell
docker exec yogaos-postgres createdb -U yogaos yogaos_razorpay_test
```

In root `.env`, set DATABASE_URL to `postgresql://yogaos:yogaos_secret@127.0.0.1:15433/yogaos_razorpay_test?schema=public`; also set the PowerShell variable to this same value. Do not change POSTGRES_DB for existing Docker container or delete its volume. Apply migrations and seed only this fresh test DB:

```powershell
$env:DATABASE_URL = "postgresql://yogaos:yogaos_secret@127.0.0.1:15433/yogaos_razorpay_test?schema=public"
pnpm --filter @yogaos/database exec prisma migrate deploy
pnpm db:generate
pnpm db:seed
docker exec yogaos-postgres psql -U yogaos -d yogaos_razorpay_test -c 'SELECT id, name, slug FROM "Organization";'
```

Copy the ID of the intended test institute, not its slug. In Razorpay Dashboard select Test Mode, generate test API keys and configure automatic capture. Put these in root `.env` (not NEXT_PUBLIC_ variables, not frontend files). Never share keys or commit `.env`.

```dotenv
NODE_ENV=development
RAZORPAY_TEST_ENABLED=true
RAZORPAY_TENANT_ID=<test institute UUID>
RAZORPAY_KEY_ID=rzp_test_...
RAZORPAY_KEY_SECRET=<test key secret>
RAZORPAY_WEBHOOK_SECRET=<separate test webhook secret>
```

Webhook is optional for local interactive checkout, but required for full asynchronous testing. In Razorpay Test Mode use a publicly reachable HTTPS test endpoint ending `/v1/billing/webhooks/razorpay`, subscribe to `payment.captured` and set matching webhook secret. Localhost cannot receive external webhook calls. Do not expose the whole dev API publicly; use a controlled test reverse proxy forwarding only this route. Without webhook, use Check payment status on invoice. Keep `ALLOW_TEST_PAYMENT_SANDBOX=false` (old simulated gateway remains off). Start `pnpm dev`. When returning to original DB, stop all apps, restore both root .env DATABASE_URL and shell DATABASE_URL, disable RAZORPAY_TEST_ENABLED and sign in again.

## C. Publish courses and test flows

1. Management (3001): Institute Management → Categories → Courses. Create GENERAL or YTTC, enter course fee in rupees for INR (e.g. 35000), hours, syllabus, capacity, OPEN status. Create active batch and branch, then Admissions → Offerings → publish current opening/closing dates. No fake courses seeded by V8.
2. Student (3000/student) sees GENERAL only. YTTC (3000/training) sees YTTC only. Career (3000/careers) sees jobs only. Click course details, submit application, management approves, generate fee invoice, Pay with Razorpay (test), complete test checkout. Verify paid invoice, then management confirms admission. Refresh applicant dashboard, open learning portal.
3. Membership: management creates active regular plan. Student selects plan, generates invoice, goes to Fees & Receipts, opens test checkout. After verification the existing payment logic activates membership and credits. A plan that is not active cannot start new online checkout.
4. Check abandoned checkout, wrong amount/order/signature, duplicate callback/webhook, unauthorized cross-user requests, role isolation, and check payment status after callback loss. Verify receipts in management billing. Test data only.

## Verification performed here

60/60 targeted policy and source-wiring regression checks passed (53 previous + 7 new). 289 TS/TSX files parsed with TypeScript parser without syntax errors. All old migration files and lockfile byte-identical. Dependency install, Prisma generation/validation on new schema, live database migration, full TS build, browser checkout and Razorpay test API calls not verified in this environment: registry DNS failed and no merchant credentials or running test DB were supplied. Do not deploy to production based on these checks.

Official integration references: https://razorpay.com/security/checklist/ ; https://razorpay.com/docs/payments/payment-gateway/web-integration/standard/integration-steps/ ; https://razorpay.com/docs/webhooks/validate-test/ .
