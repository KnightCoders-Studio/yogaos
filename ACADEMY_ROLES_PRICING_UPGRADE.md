# YogaOS V5 — Academy roles, attendance and pricing

## What changed
- Academy account journeys (student, training, careers) are stored server-side. The signed-in menu and workspace routes are scoped to the selected account journey. Regular students do not receive training or career links. Management remains a separate staff-authorized portal.
- Student analytics and an attendance calendar are visible even for a new account. Zero activity is distinct from unavailable attendance data. Existing linked records populate attendance and streaks. A verified legacy mobile/PIN student account can still be used to access existing studio records; existing profiles are not merged by unverified email or phone.
- Published regular courses and active membership plans show pricing to regular students. Training and career users see eligible published YTTC programs; career users also see published vacancies. Career applicants do not receive staff permissions until approved.
- Membership checkout generates an invoice and does not claim payment was made. Approved course applications generate a linked invoice using the quoted fee and applicable tax. Staff must verify actual payment in Billing and confirm enrollment in Admissions. No new live payment gateway, automatic online payment capture, or installment checkout is supplied.
- Existing management, instructor and learning modules remain in place. The new migration adds fields, a relationship and constraints; previous 25 migration SQL files are unchanged. Academy and legacy student sessions are revoked by the migration; management sessions are not revoked. Existing users with applications are classified from recorded application history (career first, then YTTC, then regular); legacy accounts without applications select their journey on first successful Academy login. A mixed-history account may require an administrator-led correction after review. There is no self-service role switching.

## Upgrade on Windows
1. Stop running dev servers with Ctrl+C. Back up the existing project and PostgreSQL database. Do not overwrite the old source directory or remove the Docker volumes. Extract the ZIP into a clean folder. Copy your existing root `.env` and the `.env.local` files from `apps/academy` and `apps/management` to their corresponding locations. Keep existing encryption keys, credentials and Docker project/volume configuration. This package is based on the delivered V4 ZIP, not unshared local changes; review and merge any local customizations.
2. Ensure root `.env` uses `POSTGRES_PORT=15433`, `REDIS_PORT=16380`, `REDIS_HOST=127.0.0.1`, `CORS_ALLOWED_ORIGINS=http://localhost:3000,http://localhost:3001`. Both frontend env files should point at `NEXT_PUBLIC_API_URL=http://localhost:4000/v1`, with the Academy and Management URLs set to ports 3000 and 3001. Preserve all other required variables.
3. Open PowerShell in the new project's root. Run the following commands one at a time, stopping on error. The connection URL below is for the existing local demo database; if you changed credentials, use your actual URL. Keep already healthy Docker containers running; check with `docker ps`. If stopped, start the same existing project/volumes (check Compose project identity first).

```powershell
$env:POSTGRES_PORT = "15433"
$env:REDIS_PORT = "16380"
$env:REDIS_HOST = "127.0.0.1"
$env:DATABASE_URL = "postgresql://yogaos:yogaos_secret@127.0.0.1:15433/yogaos_dev?schema=public"
pnpm install --frozen-lockfile
pnpm --filter @yogaos/database exec prisma validate
pnpm --filter @yogaos/database exec prisma migrate deploy
pnpm db:generate
pnpm --filter @yogaos/contracts exec tsc -b --force
pnpm --filter @yogaos/api-client exec tsc -b --force
pnpm build
pnpm dev
```

The additional migration is `20261217000000_academy_roles_and_pricing`. Do not run `db:seed`, `migrate reset`, or `docker compose down -v` on your existing database. Clear only Academy site storage or sign out and sign in again after the upgrade.

## Acceptance checks
- Guest: visit http://localhost:3000; all three public journeys are discoverable.
- Regular student: register/sign in as Student; verify no YTTC or Teacher Career menu, `/training` and `/careers` redirect to `/student`; attempt Management login with student-only account and expect refusal. Verify dashboard metrics/calendar for an empty account and an enrolled student. Direct authenticated admission calls for the wrong journey must be rejected. Public catalog remains intentionally public for guests.
- Owner: on http://localhost:3001 create/activate regular membership plans in Memberships, create a course with fees, create a batch, publish an offering in Admissions with an active admission window; published listings should appear on the matching Academy journey after refresh. Link YTTC batches to YTTC offerings so the class filters can distinguish training from regular classes.
- Student: select a plan and generate an invoice; new account may need to complete a studio profile, or use verified mobile/PIN for an existing profile. Verify no credits activate until payment is verified. For a course apply, have staff approve it, generate the invoice, verify payment through Billing, then confirm enrollment through Admissions. Check assigned classes, attendance and streaks after actual attendance records are available.
- Training: sign in with a distinct training account; view available YTTC pricing, training progress, assignments, attendance and invoices; regular membership purchases and job applications must not be available to this account.
- Career: publish a vacancy in Management Admissions/Recruitment; career applicant sees the real vacancy and YTTC opportunities, can apply and see application status; no instructor/staff access before approval.
- Instructor: approved staff sign in on port 3001; verify existing instructor hub, live class conduct and assigned class controls.
- Verify direct API access checks, class join links, tenant separation and invoice/payment workflows with realistic accounts before production use.

## Verification and limitations
- 30 targeted Node tests passed (policy and analytics logic, structural checks); 282 TypeScript/TSX source files parsed without syntax errors.
- Complete dependency-resolved TypeScript build, Prisma validate/deploy, browser tests and end-to-end database/API tests were not executed here: npm registry DNS access is unavailable. Passing syntax checks is not proof of a successful build or comprehensive security testing.
- Real data is required for pricing and attendance. No dummy fees, vacancies, classes or streaks are inserted. If no course/plan is published, the catalog is empty. The authenticated UI/API filters rely on correct course/batch classification. Payment verification uses the existing staff-controlled billing workflow; no online gateway is configured by this release.
