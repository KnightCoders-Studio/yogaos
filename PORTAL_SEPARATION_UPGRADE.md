# YogaOS — Academy & Staff Portal Separation

## Scope

This revision is based on `YogaOS_Dual_Portal_Admissions.zip`. It preserves the existing database, class conductor, original student portal, admissions and institute management modules. It changes the portal split as requested.

| Website | Local URL | Audience |
|---|---|---|
| Academy | http://localhost:3000 | Public visitors, regular students, YTTC trainees and teacher career applicants |
| Management | http://localhost:3001 | Approved instructors, therapists and authorized institute management staff |
| API | http://localhost:4000/v1 | Shared NestJS API with independent portal authorization |

### Academy paths
- `/student`: regular student dashboard and published GENERAL course discovery.
- `/training`: YTTC application dashboard, live published YTTC catalog, hours filter, status, academic and class links.
- `/careers`: teacher vacancy dashboard, recruitment status, open YTTC courses for further qualification.
- `/portal`: restored original student workspace (class booking, schedule, join/check-in, attendance, wallet, plans, fees, receipts). Student sessions are created via mobile OTP/PIN or confirmed admission. A single confirmed matching regular course opens this portal directly after email login; multiple admissions remain selectable in the journey dashboard.
- `/academy`: enrolled courses, training hours, attendance progress, syllabus, material, assignments, exam results, certificates, retreats and feedback.
- `/applications`: all of the signed-in applicant's applications.
- `/join/[token]`: existing student classroom and check-in/check-out; online video uses the configured meeting provider (existing Jitsi fallback). It does not implement a new video conferencing server.
- `/site/[slug]`: published institute catalog and application links.

There are no instructor operations or management pages in the Academy app. Its navigation has no management link. Teacher career applicants do not get staff permissions upon registration or course completion. After actual approval, the institute shares the separate staff sign-in with the approved instructor.

### Staff paths
- `/instructor`: existing instructor hub, assigned sessions, personal profile and payroll summary.
- `/teaching`: assigned academic courses, material, assignments, grading and student progress (existing backend scope restrictions apply).
- `/live/[sessionId]`, `/bookings/roster/[id]`, `/conductor/...`, `/sequences`, `/asana-library`, `/media-library`: operational teaching workflows.
- `/dashboard`, `/admissions`, `/institute`, `/students`, `/teachers`, `/billing`, `/payroll`, `/settings`, and other existing management pages: authorized management roles only. The instructor navigation does not show general management modules; server-side RBAC and branch restrictions continue to apply.
- Staff invitation links now point to port 3001; student joining and public application links point to port 3000.

## Security changes

- New server-issued session audience (`ACADEMY` or `MANAGEMENT`); separate browser storage keys. Changing the browser URL or tenant header cannot promote an Academy session to staff access.
- Academy sessions have no active staff tenant and can access only their own admissions endpoints and account profile/logout among the AuthGuard-protected routes. Student portal sessions remain separate and are checked against the student and institute.
- Management login requires active staff membership, owner-registration eligibility or a current staff invitation. Without active membership, staff operations are forbidden. A new owner may intentionally register via Management; an existing Academy account cannot self-promote to owner using the same email.
- The `canCreateStudio` flag is set only during explicit owner registration or backfilled for existing active owners. Existing legacy accounts with no active membership are not silently granted owner eligibility; existing unfinished studio owners may need an authorized database administrator to verify ownership before enabling this flag. Do not enable it for students or applicants.
- Invitation acceptance requires the registered account email to match the invitation email.
- Existing database sessions are marked LEGACY by the new column default and require a fresh login. This does not delete user, student, membership or academic records. Existing student portal sessions are not migrated.
- The original tenant RBAC and branch-scope mechanisms are retained. Academy staff route blocking is enforced on the server, not just in frontend menus.
- Active course enrollment grants class booking in its own exact batch and tenant without consuming wallet credits. Other sessions retain existing plan/credit checks. Class capacity and booking logic are retained; if the user has no active enrollment or pass, booking fails. The student must book an available class before joining it; the release does not auto-create all future bookings.

## Windows upgrade steps (existing local database)

1. Stop the old `pnpm dev` terminal with Ctrl+C. Keep Docker volumes and all existing data. Back up the old source folder and your original `.env` with encryption keys. Prefer extracting the new ZIP into a clean folder rather than overwriting files in place: otherwise old deleted Academy staff routes will remain. Open the extracted `yogaos` root. Copy the old `.env` into it. Never copy an old `apps/web` or stale Academy page folders. The new lockfile has Academy and Management importers.
2. Back up your PostgreSQL database using your normal backup procedure before migrations. If Docker is already running and you need a local dump, use `docker exec yogaos-postgres pg_dump -U yogaos -d yogaos_dev -Fc -f /tmp/yogaos_pre_portal.dump` followed by `docker cp yogaos-postgres:/tmp/yogaos_pre_portal.dump .\yogaos_pre_portal.dump`. Verify the backup before continuing.
3. Update only matching values in `.env` (preserve secret/encryption configuration). The following assumes your previously working PostgreSQL port 15433 and alternate Redis port 16380. If you have Redis working at a different port, use that port consistently in both .env and your PowerShell session.

```env
DATABASE_URL=postgresql://yogaos:yogaos_secret@127.0.0.1:15433/yogaos_dev?schema=public
POSTGRES_PORT=15433
REDIS_HOST=127.0.0.1
REDIS_PORT=16380
API_PORT=4000
NEXT_PUBLIC_API_URL=http://localhost:4000/v1
NEXT_PUBLIC_ACADEMY_URL=http://localhost:3000
NEXT_PUBLIC_MANAGEMENT_URL=http://localhost:3001
CORS_ALLOWED_ORIGINS=http://localhost:3000,http://localhost:3001
```

4. In the new project root, run in PowerShell:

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
pnpm docker:up
docker ps
```

Wait for both YogaOS containers to be healthy. Do not remove unrelated SalonGo containers. If the selected ports are in use, inspect the owners and use the already working database/Redis settings; do not delete a volume to fix a port conflict.

```powershell
pnpm --filter @yogaos/database exec prisma validate
pnpm --filter @yogaos/database exec prisma migrate deploy
pnpm db:generate
pnpm build
pnpm dev
```

The additive `20261215000000_portal_isolation` migration is the new 24th migration (the preceding 23 are preserved). If the previous admissions migration has not been applied, it will apply first. Stop if any command fails. **Do not run `db:seed`, `migrate reset`, or `docker compose down -v` on the existing database.** Log in again on the appropriate website. Browser local storage keys have changed, so old staff tokens are not restored.

## Manual acceptance test on the actual machine

1. Management 3001: sign in with existing institute owner. Create an open GENERAL course and a YTTC course, create active batches, publish offerings with a current admission window. Publish teacher vacancy.
2. Academy 3000: open `/training`, `/careers`, `/student`. Check real offerings by type, hours and search; no mock cards. Register an applicant account. Confirm login routes to selected journey.
3. Apply to a YTTC and regular course and a teacher vacancy. Check applications on both portals. On Management approve course, verify a paid invoice if required, then confirm. On Academy open enrollment, check actual syllabus and assigned classes.
4. In the student workspace, book a class in the enrolled batch without credits, join using the booking link, check in/out; verify the record from Management. Try an unrelated class without credits: the API should reject it. Online provider availability and meeting access must be tested separately.
5. Approve the teacher application. Sign in at 3001 as that user; verify instructor hub, assigned courses, roster and conductor. At 3000, the same user may still access personal applications with an Academy session; no instructor controls appear.
6. Attempt 3001 login with a student/applicant without a staff membership or invitation: expect 403. Visit a protected 3001 route directly without a staff session: sign-in/restriction screen. Copy an Academy bearer token into a staff API request: expect 403. Try changing X-Tenant-ID with an Academy session: no staff access. Try a staff user requesting another tenant: existing tenant authorization should deny it.
7. Check teacher invitation links on 3001 and student join links on 3000; confirm responsive layout and both themes.

## Verification and limits

- 13 targeted dependency-free checks passed (pure portal/admission policies and route/source assertions). These are not a full integration suite.
- 275 TypeScript/TSX source files passed syntax parsing; Academy/Management relative imports resolved. This is not semantic type checking or a full production build.
- The dependency tree is not installed in the editing environment. Full pnpm build, Prisma database migration, live NestJS startup, browser workflows and integration/security testing have not been executed here. Do them locally before production. Existing gaps in online payments, cloud uploads, notifications, and broader reports are not closed by this portal revision.
- The public discovery endpoint returns the first 30 institutes with published opportunities (sorted by institute name); the existing public institute directory and per-institute page remain available. No new pagination UI was added for the discovery dashboard.
- The supplied source ZIP is based on the prior delivered archive, not the user's current unuploaded local modifications. Keep a backup and reapply custom local edits if needed.
