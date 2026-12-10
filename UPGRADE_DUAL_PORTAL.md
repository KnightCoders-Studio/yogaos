# YogaOS — dual-portal release / local upgrade

This release splits the previous `apps/web` into independent Next.js applications. It is a development candidate, not a certified production release. Use the same PostgreSQL database and preserve its volume. The 22 prior migration SQL files are byte-identical to the previous archive; the 23rd migration adds the four admissions/recruitment models and indexes.

## Local URLs

- Academy (public, student, YTTC candidate, instructor): http://localhost:3000
- Management (owner, manager, accountant, receptionist): http://localhost:3001
- API: http://localhost:4000/v1/health
- PostgreSQL: 127.0.0.1:15433 (existing YogaOS database)
- Redis: 127.0.0.1:6380

## Upgrade an existing Windows installation

1. Stop the OLD `pnpm dev` using Ctrl+C. Keep Docker Desktop running. Back up the old source folder and `.env`, and make a PostgreSQL backup. For a binary backup use these commands (the dump remains in the container until copied):

   ```powershell
   docker exec yogaos-postgres pg_dump -U yogaos -d yogaos_dev -Fc -f /tmp/yogaos-before-dual.dump
   docker cp yogaos-postgres:/tmp/yogaos-before-dual.dump .\yogaos-before-dual.dump
   ```

2. Extract the new ZIP into a NEW directory, not over the old `yogaos` folder. This avoids accidentally retaining `apps/web` as a third workspace. Copy the previous root `.env` into the new project. Keep the existing secret/encryption settings. For a fresh local installation only, copy `.env.example` instead.
3. Set/update the following keys in the new root `.env` (keep all other keys):

   ```dotenv
   NODE_ENV=development
   API_PORT=4000
   DATABASE_URL=postgresql://yogaos:yogaos_secret@127.0.0.1:15433/yogaos_dev?schema=public
   POSTGRES_USER=yogaos
   POSTGRES_PASSWORD=yogaos_secret
   POSTGRES_DB=yogaos_dev
   POSTGRES_PORT=15433
   REDIS_HOST=127.0.0.1
   REDIS_PORT=6380
   NEXT_PUBLIC_API_URL=http://localhost:4000/v1
   NEXT_PUBLIC_APP_URL=http://localhost:3000
   CORS_ALLOWED_ORIGINS=http://localhost:3000,http://localhost:3001
   NEXT_PUBLIC_ACADEMY_URL=http://localhost:3000
   NEXT_PUBLIC_MANAGEMENT_URL=http://localhost:3001
   ```

   Replace the sample local password if your database uses a different one. Existing encryption key(s) must not change.
4. Open a PowerShell terminal in the new project root. Configure both frontend environment files:

   ```powershell
   $envText = "NEXT_PUBLIC_API_URL=http://localhost:4000/v1`nNEXT_PUBLIC_ACADEMY_URL=http://localhost:3000`nNEXT_PUBLIC_MANAGEMENT_URL=http://localhost:3001"
   Set-Content apps/academy/.env.local $envText
   Set-Content apps/management/.env.local $envText
   $env:POSTGRES_PORT = "15433"
   $env:REDIS_PORT = "6380"
   $env:DATABASE_URL = "postgresql://yogaos:yogaos_secret@127.0.0.1:15433/yogaos_dev?schema=public"
   pnpm install --frozen-lockfile
   pnpm docker:up
   pnpm --filter @yogaos/database exec prisma validate
   pnpm --filter @yogaos/database exec prisma migrate deploy
   pnpm db:generate
   pnpm build
   pnpm dev
   ```

   Run commands one by one and stop at any error. Expected migration: `20261214000000_academy_admissions`. No `migrate reset`, `db push --force-reset`, `docker compose down -v`, or reseeding on an existing database. If Docker reports a container-name conflict, verify you are using the original YogaOS Compose project; do not delete volumes or touch SalonGo containers. The new Compose default bindings are loopback-only for local development.
5. If installing against a genuinely empty local database, run `pnpm db:seed` after `pnpm build` and before `pnpm dev`. Do not seed an existing database. The previously seeded owner account is `owner@pranayoga.in` / `YogaOS@2026` if unchanged. Use your existing account instead if available. Sign in separately on each origin; do not transfer browser tokens between sites.

## Test the complete new flow

### YTTC / regular course admission

1. On Management, create/select an institute, branch, instructor, class type, room, ACTIVE batch, and OPEN InstituteCourse (YTTC or another supported course kind). An offering uses an existing course and batch; the course capacity is shared across offerings and the batch capacity across course enrollments.
2. Open `/admissions` → Course admissions. Select course + batch + admission window, set PUBLISHED and save. Open/copy the public application link. The Academy catalog shows only published opportunities currently within their admission window, with remaining seats.
3. On Academy, open the institute link and select Apply for admission. Sign in or register, complete the form, and submit. Registration returns to the selected application. View it under `/applications`. No tenant membership is required to apply. Duplicate applications per offering/account are rejected.
4. On Management, review, waitlist, approve or reject. Approval creates a new lead student record or reuses a student already linked to the same applicant account. It does not grant Academy enrollment. Existing student records matched by phone/email alone are deliberately not auto-linked, to prevent account takeover. Use existing student management for verified legacy student enrollments.
5. For paid courses, use Billing → Invoices to create the course invoice for the approved student and record actual payment. Return to Admissions, select the fully paid invoice, and confirm. Free courses do not require an invoice. Confirmation checks capacity, branch, invoice ownership, quoted fee, paid state and reuse, then atomically creates enrollment and activates the student. Approval alone does not reserve a seat. For regular course admissions, this creates an institute course enrollment, not an automatically purchased membership or per-class booking; existing membership/class-booking flows remain available separately.
6. On Academy, sign into the applicant account and open My applications → Open student academy. The server issues a student session only for that account's confirmed enrollment. Existing student OTP/PIN login also remains available.

### Teacher recruitment

1. Management → Admissions → Teacher recruitment. Publish a branch-specific vacancy with eligibility details.
2. Academy → Institute → Teaching careers → Apply to teach. Sign in or register, enter experience, qualifications, availability and submit. This does not grant instructor permissions.
3. Management owner/manager reviews the application. Approval creates the existing `INSTRUCTOR` membership and instructor profile and grants only the selected branch; conflicting existing roles/suspended memberships require manual review. Assign actual batches/courses through existing management screens. Candidate can open Teacher hub from My applications; if role context was stale, sign out/in or switch institute.

## Verification and limitations

Verified in this environment: TypeScript/TSX transpilation syntax and relative import paths (283 source files), 2 route-boundary smoke tests, 3 pure admission-policy tests (capacity, lifecycle, paid invoice), YAML lockfile importer equality, and byte-for-byte preservation of the 22 old SQL migrations. Run `node --experimental-strip-types --test scripts/verify-admissions.mjs` on Node 22+ for the dependency-free policy checks.

Not verified here: dependency installation (npm registry unavailable), full `pnpm build` / semantic TypeScript type checking, Prisma schema engine validation, the new migration on PostgreSQL, NestJS startup, and browser/API end-to-end workflows. Run the local validation/build steps before relying on this release. Existing management and teacher modules retain prior limitations. Live online payment checkout/instalments, document upload and identity verification workflow, email/WhatsApp delivery, platform-wide Super Admin console, automated attendance/training-hours synchronization, automated membership purchase for regular admissions, and all previously documented production gaps are not completed by this release. Staff verify qualifications and identity manually. Public catalog currently treats published offerings/vacancies as consent for directory visibility. Existing historical architecture documents may refer to `apps/web`; this file supersedes those frontend references.
