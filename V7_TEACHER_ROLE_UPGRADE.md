# YogaOS V7 — Teacher Career / YTTC separation

## Reviewed baseline
Based on the user's uploaded `yogaos(1).zip`, not the earlier V6 download. Preserves local invoice quantity default fix and corrected Academy auth context. No package dependency changes or new database migration. All 27 existing migrations are retained unchanged.

## Confirmed issues and corrections
- `academy-role.ts` treated both training and careers as eligible for YTTC courses. The new policy admits only `GENERAL` for Student, only `YTTC` for Training and no courses for Careers. These names match the actual course contract (`GENERAL`, `YTTC`), not a speculative `REGULAR` enum.
- Career used the learning dashboard and showed a YTTC package section, hours filter, attendance, pricing and learning applications. `/careers` now has a standalone vacancy/search/filter/application dashboard and `/applications` switches to recruitment tracking for Career. The public homepage still offers all three entry points.
- Authenticated Career catalog strips courses and plans; Career public discovery returns published vacancies only. Discovery selects institutes with jobs before applying the result cap (up to 100 institutes). Search/filter operates on the fetched listings, not unlimited pagination.
- Career cannot apply for courses, create course checkout invoices, open learning sessions, or obtain student/trainee access from old Career learning tokens. Student and Training cannot submit instructor applications. UI route guards are defense-in-depth; authenticated API enforcement is authoritative. Published public content remains public.
- Removed stale instructor, live teacher classroom, staff roster/booking, sequence, media and invite routes in Academy. Management retains their counterparts; student `/join`, `/portal`, and `/academy` remain available to authorized learning users. Removed unused staff-only onboarding/walk-in components from Academy.
- Existing teacher approval was checked: institute-wide owner/manager with `staff:invite` may approve a candidate and create an active INSTRUCTOR membership scoped to the vacancy branch plus an instructor profile, not OWNER. Approval now checks candidate account type too. Instructor signs in on 3001 with the same account, and assigned courses/branch checks remain in the teaching service. Branch-scoped instructors cannot edit course-wide materials/assignments unless granted all-branch access by existing rules; this is not changed. The full instructor API permission surface was not independently penetration-tested.
- Management approval/confirmation of old mismatched course applications is blocked until reconciled. Existing database rows are not deleted or automatically reclassified. Existing paid enrollment entitlements must be reconciled before deploying this policy; see preflight below.

## Required preflight (on your running local V6 database)
1. Back up project and database. Keep your `.env`, `.env.local` files, and any `apps/api/uploads` files privately; this ZIP deliberately excludes those, Git history, database dumps, generated builds and dependencies. Copy uploads to the new project if using local media storage. Do not expose secrets or backups publicly.
2. Extract V7 to a fresh folder, **not over the old tree**. With PostgreSQL running, from the new root use PowerShell:

```powershell
Get-Content .\scripts\check-career-legacy.sql -Raw | docker exec -i yogaos-postgres psql -v ON_ERROR_STOP=1 -U yogaos -d yogaos_dev
```

Both result sets should be empty (`0 rows`). If either returns records, stop before upgrading and have the institute reconcile the identity, admissions and payment records. Do not delete applications, issue ad hoc refunds or change a user role blindly. V7 deliberately denies old Career learning access; it does not implement account-splitting or a refund/reallocation workflow. Approved instructors with a legitimate Career account retain their staff membership.

## Local setup (Windows PowerShell)
Restore your original root `.env`, Academy/Management `.env.local`, and local uploads, keeping all existing secrets. Use the actual running database and Redis ports (previously 15433 / 16380). The following matches the previously confirmed development configuration:

```powershell
$env:POSTGRES_PORT = '15433'
$env:REDIS_HOST = '127.0.0.1'
$env:REDIS_PORT = '16380'
$env:DATABASE_URL = 'postgresql://yogaos:yogaos_secret@127.0.0.1:15433/yogaos_dev?schema=public'
$env:NODE_OPTIONS = '--max-old-space-size=4096'
pnpm install --frozen-lockfile
pnpm --filter @yogaos/database exec prisma migrate status
pnpm db:generate
pnpm --filter @yogaos/contracts exec tsc -b --force
pnpm --filter @yogaos/api-client exec tsc -b --force
pnpm --filter @yogaos/api build
pnpm --filter @yogaos/academy exec eslint src --quiet
pnpm build --concurrency=1
node --experimental-strip-types --test scripts/verify-*.mjs
pnpm dev
```

Run commands separately; stop at the first failure. Only run `prisma migrate deploy` if `migrate status` shows unapplied existing migrations, after backing up. Do not seed or reset the existing database. Sign out of both portals and sign in again. If you cannot run both Next dev servers due to memory pressure, run them individually and check physical RAM / Windows page file; no heap-size guarantee is implied.

## End-to-end acceptance checklist
- Student: 3000/student, general yoga courses/prices, regular membership, classes and attendance; direct /training or /careers redirects; course application for a YTTC offering fails; teacher application fails; management login fails unless separately authorized staff.
- Training: 3000/training, only published YTTC courses and fees, training progress and learning after confirmed admission; no regular membership or job application.
- Career: 3000/careers, only published jobs and job application records; no learning menus, packages, fees or training hours. Attempt direct /portal, /academy, /training and a course application/checkout/portal API; must fail or redirect. Empty job list when no jobs published. Test draft/closed vacancy exclusion, duplicate application rejection, approval and rejection status.
- Owner: 3001/admissions recruitment; publish a vacancy with title, description, employment type and active branch; career candidate sees it after load/refresh, submits application, owner reviews. Approval creates a branch-scoped INSTRUCTOR; no purchase or YTTC course prerequisite. Career applicant remains a career applicant on 3000.
- Approved instructor: 3001/login with same credentials; verify assigned classes/courses and attendance, no owner or financial capabilities. Before approval or after disabling membership, staff API access must fail. Check a different institute and a different assigned branch as negative tests.
- Regression: student class join, booking, attendance, streak, course invoices and verified payment workflows; training assignments, exams, certificates. Verify previous data and invoice links are intact.

## Verification performed
53/53 targeted checks passed under Node v22.16.0 (`node --experimental-strip-types --test scripts/verify-*.mjs`), including the 47 existing checks with expectations updated for the new role policy and formatting-tolerant checks, plus 6 new role/route/source-wiring checks. TypeScript parser check on source files: no syntax diagnostics. Pure policy modules typechecked with global TypeScript. ZIP integrity verified. These checks do not exercise a running database or actual browser/API calls.

Full dependency-resolved build, ESLint with installed project dependencies, live DB preflight and end-to-end tests were not run in this environment: registry.npmjs.org DNS lookup returned EAI_AGAIN; the Windows environment and its database are not accessible. Existing V6 production blockers (real gateway, refund reversal, MFA, email/OTP delivery, private document storage, meeting authorization, vulnerability audit) are still applicable. This is a targeted role/flow fix, not a guarantee of total security or production readiness.
