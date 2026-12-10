# YogaOS V4 — Public academy, personal dashboards and teaching careers

## Architecture retained
- **3000 / Academy**: public marketing home, Student, YTTC Training and Teacher Career journeys; existing personal class portal and learner workspace.
- **3001 / Management**: institute administration, approved instructors, management recruitment and admissions.
- **4000 / API**: existing NestJS API with separate server-issued Academy and Management session audiences. Student portal uses its existing personal session.
- PostgreSQL `15433`, Redis `16380` (local development defaults carried forward from V3).
- Based on `YogaOS_Strict_Portal_Separation.zip`, not any unshared local changes. Do not overwrite a customized working folder without reviewing a diff.

## What changed
- Public portfolio-style landing page at `/`: responsive sage/cream styling, custom vector illustration, three journeys, sign-in and registration paths, live course and job previews, institute directory and empty/error states.
- `/student`: email and mobile/PIN sign-in land on the personal dashboard. Attendance day calendar, completed/missed/partial outcomes, current and best day streak, original consecutive-class streak, booked classes, class passes, course progress, membership history, wallet, fees and published regular courses. Existing `/portal`, `/join/[token]`, `/academy` and certificate routes remain functional entry points.
- `/training`: YTTC batch filters, admission states, confirmed enrollment activation, training hours, course-level attendance, assignments, theory/practical results, teaching practice records and certificate links. Uses the active student's verified records, not fabricated analytics. Training minutes and course attendance are maintained by the institute in the existing academic workflow; they are not inferred from regular class attendance.
- `/careers`: real published teaching vacancies, job type, institute, branch, full description, application and status tracking, YTTC opportunities. An approved instructor uses the separate management login; applying does not grant staff rights.
- Management `/admissions` -> Teacher recruitment: set full-time, part-time, contract, freelance, visiting faculty or unspecified when creating a vacancy, and update the type of existing vacancies. Published vacancies appear in Academy on load/refresh (and the journey catalog refetches on window focus). Closed/draft roles are not shown.
- Portal fees totals now use aggregate queries across recorded non-void invoices/completed payments instead of summing only the recent twenty entries. Receipt/invoice detail lists still show the existing recent history window. Membership data includes all existing memberships.
- `turbo.json` dev tasks now depend on shared package builds (`^build`) to avoid outdated generated contracts (`portal`, `canCreateStudio`). Both fields are already present in source contracts.

## Attendance rules
The 28-day heatmap groups settled bookings by studio-local session date. Multiple classes on one day count once for day metrics. Completed > partial > missed > no settled class on a mixed day. A daily streak counts consecutive calendar days with at least one completed class, ending if no class is completed on a prior date. Today is allowed to remain open until the day ends. Days with only missed booked classes count as missed; no-booking, cancelled, upcoming and ongoing classes do not. A rest day may interrupt a **daily** streak, but does not count as absence; original consecutive-booked-class streak is shown separately. Class-level attendance uses completed / (completed + missed + left early), from the existing tracking API. Practice minutes sum recorded settled class minutes. Charts cover the selected studio only; multi-studio users can activate another confirmed admission. No attendance or training progress is invented.

## Database upgrade (Windows PowerShell)
Stop the old application with Ctrl+C. Back up the old project, keep its `.env` and encryption keys, and take a PostgreSQL backup before migration. Extract this ZIP to a clean folder; do not overlay it on an older app folder. Copy your existing root `.env` and relevant frontend `.env.local` files. Keep the same PostgreSQL volume and Compose project name if you intend to reuse the database. Never delete volumes or reseed the existing database.

From the new `yogaos` root:

```powershell
$env:POSTGRES_PORT = '15433'
$env:REDIS_PORT = '16380'
$env:REDIS_HOST = '127.0.0.1'
$env:DATABASE_URL = 'postgresql://yogaos:yogaos_secret@127.0.0.1:15433/yogaos_dev?schema=public'
$env:CORS_ALLOWED_ORIGINS = 'http://localhost:3000,http://localhost:3001'
$envText = "NEXT_PUBLIC_API_URL=http://localhost:4000/v1`nNEXT_PUBLIC_ACADEMY_URL=http://localhost:3000`nNEXT_PUBLIC_MANAGEMENT_URL=http://localhost:3001"
Set-Content apps/academy/.env.local $envText
Set-Content apps/management/.env.local $envText
pnpm install --frozen-lockfile
```
Use your actual database credentials instead if changed. Keep these values in `.env` as well. If PostgreSQL and Redis are already healthy on these ports, reuse them; otherwise `pnpm docker:up` and `docker ps`. Do not start a second copy of the same containers. Before running migrations, confirm the target database is the expected one. For example, make a binary PostgreSQL dump **inside** the existing container then copy it out:

```powershell
docker exec yogaos-postgres pg_dump -U yogaos -d yogaos_dev -Fc -f /tmp/yogaos-before-v4.dump
docker cp yogaos-postgres:/tmp/yogaos-before-v4.dump ./yogaos-before-v4.dump
```

Then run each step individually, proceeding only after success:

```powershell
pnpm --filter @yogaos/database exec prisma validate
pnpm --filter @yogaos/database exec prisma migrate deploy
pnpm db:generate
pnpm --filter @yogaos/contracts exec tsc -b --force
pnpm --filter @yogaos/api-client exec tsc -b --force
pnpm build
pnpm dev
```

Migration `20261216000000_teacher_employment_type` adds nullable `TeacherVacancy.employmentType` and a database check constraint. Existing vacancies remain valid and show “Employment type not specified”. The previous 24 migrations are byte-for-byte preserved. If the V3 portal migration wasn't applied yet, `migrate deploy` applies it too. No destructive migration or seed is required.

## Manual integration acceptance checks
1. Visit `http://localhost:3000/` signed out. Browse all three paths and live published listings, open the correct login/register page.
2. Sign in as an existing student (mobile/PIN or Academy email). Check `/student`, real class history, memberships, recorded payment data, and direct class passes. An email applicant without a confirmed admission sees application progress and open courses, not fabricated personal progress. Multiple confirmed enrollments may require selecting the active studio via the confirmed admission.
3. Login via YTTC Training, apply for published batch, approve/verify actual payment in management, confirm admission, then activate its learning workspace. Compare training hours, assignments, marks, teaching practice and certificate with management data.
4. Log in on `http://localhost:3001/admissions` as authorized owner/manager, create a teacher vacancy with branch and employment type, publish it. Refresh Academy `/careers`, search/filter, apply, review the application in management and verify its status. Close the vacancy and ensure it disappears from public listings.
5. Test a student-only account against management login and staff APIs. Expect refusal, not management access. Approved instructors use a separate management session.
6. Confirm `http://localhost:4000/v1/health` responds and both frontends work after restart.

## Verification performed in this environment
- TypeScript/TSX source transpilation diagnostics: 277 files, no syntax errors (not a dependency-resolved type check).
- Strict standalone TypeScript type check of practice analytics: passed.
- 20 targeted Node tests passed: daily streak and timezone logic, public dashboard routing, source-level job/admission wiring, original capacity/payment rules, portal isolation policy, and route boundaries. Run `node --experimental-strip-types --test scripts/verify-academy-experience.mjs scripts/verify-admissions.mjs scripts/verify-portal-isolation.mjs apps/academy/test/web-routes.test.mjs` on Node 22.
- Existing migrations checked against previous ZIP; archive integrity checked.
- npm registry DNS failed (`EAI_AGAIN`), so dependency installation, full Next/Nest build, Prisma validation/migration against a live database, actual browser layout and real API/login/class/payment integration have **not** been executed here. Complete the acceptance checks locally. No guarantee of error-free runtime or production readiness. Payment confirmation remains the institute's existing paid-invoice workflow; no new payment gateway is supplied. Public catalog still has the previous API's listing caps. Training-hour totals reflect institute-entered records.
