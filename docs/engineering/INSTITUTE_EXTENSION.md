# YogaOS Institute Management — extension and implementation audit

## Release status
Development source candidate, not a certified production release. Existing studio, membership, billing, attendance, conductor, media and CRM functionality is retained. This extension adds 18 relational models, 5 new web routes, new permissions, a migration, shared form definitions, APIs, source tests and demo catalog. No dependency version or lockfile change was made. The uploaded `.git` directory, local `.env` / `.env.local`, dependency directories and caches were omitted from the delivery. Restore your own local environment values; rotate any original credentials that have been shared outside your control.

## Requirements coverage
| Requirement | Original | Extension / remaining work |
| --- | --- | --- |
| 1 Design and responsive UI | Existing Tailwind, dark mode, staff navigation | Responsive institute workspace, academy, teaching, public site and certificate UI; browser/device testing still needed. |
| 2 Auth and roles | Existing sessions, OWNER/MANAGER/INSTRUCTOR/ACCOUNTANT/RECEPTIONIST, custom roles, separate student session, superadmin flag | Nine institute permission keys. No new platform-wide superadmin console; existing flag is not a complete platform console. |
| 3 Dashboard | Existing studio dashboard | Link to institute management, public site and summary reports. New enrollment/revenue trend charts not built. |
| 4 Courses | Existing COURSE_PACKAGE memberships | Dedicated categories, courses, training hours, fees, duration, capacity, instructor, syllabus/material URL, image URL and admission status; demo catalog. Course-specific schedule uses linked existing class batch on enrollment; no separate schedule builder. |
| 5 YTTC | No dedicated model | Enrollment, assignment, submission, exams, results, teaching practice, verified progress, attendance percentage and gated issuance. Training minutes/attendance are manual verified inputs, not automatically calculated from actual class attendance. |
| 6 Student | Existing CRM and portal | Academy enrollment, training, results, certificate and feedback linked to existing student. Dedicated secure student document upload/profile photo workflow remains. |
| 7 Teacher | Existing instructor directory, payroll, class hub | Assigned academy course access, assignment creation, study material links, exam scoring and progress review. Formal teacher attendance and performance analytics still needed. |
| 8 Classes and batches | Existing scheduling, bookings and calendar | Existing module retained; course enrollment can reference batch. No automatic provisioning of class bookings. |
| 9 Attendance | Existing check-in/out ledger | Existing class attendance remains; training attendance recorded as verified input. Teacher attendance and all requested monthly exports remain incomplete. |
| 10 Certificates | Missing | Eligibility rules, unique random verification token, publicly verifiable certificate, QR code, real browser-generated downloadable raster PDF, recorded authorized name. No digital signature or revocation flow; obtain consent before publishing a student name. |
| 11 Finance | Existing invoices, payment and refund gateway-related modules, teacher payroll | Expenses, staff salary records, optional link from admissions/program booking to existing billing invoice, store sales ledger. Create invoice in Billing then select it. No automatic course/retreat checkout or accounting-grade consolidated P&L. No external gateway tested. |
| 12 Retreats | Missing dedicated management | Program records support location/dates, schedule, instructor, accommodation, meal plan, image URL, price, capacity, bookings. Single image URL rather than multi-image gallery; feedback general, not tied to a specific retreat. |
| 13 Workshops/events | Existing fixed workshop class schedule | Dedicated retreat/workshop/event/corporate/camp type, participant booking, capacity checks, invoice linkage and aggregate reporting. |
| 14 Yoga store | Missing | Products, categories, immutable stock movement ledger, single-product recorded sales with quantity and price snapshots, low-stock report. No multi-item cart, shipping, return or online checkout workflow. |
| 15 Student portal | Existing profile, class history, bookings, fee views | Academy courses, syllabus/material link, progress, submissions, results, PDF certificates, program booking and feedback. |
| 16 Teacher portal | Existing instructor hub | Assigned course, student list within branch scope, materials URL, assignments, scoring, progress. Secure binary uploads and formal class report workflow remain. |
| 17 Website | Existing public booking/inquiry page | Tenant public landing page renders published CMS sections for home/about/teachers/gallery/testimonials/blog/contact/FAQ/admission, open course and program lists; existing inquiry link. CMS uses one text/image entry per section, not full multi-post blog or gallery CMS. |
| 18 Notifications | Existing billing reminder / auth infrastructure | Retained; dedicated admission/course/certificate/event notification triggers, production email and authorized WhatsApp provider delivery remain unimplemented in this extension. |
| 19 Reports | Existing reporting/dashboard | New institute counts, stock/low stock, recorded sales, expenses and staff salary totals, current page CSV and report CSV. No new XLSX/PDF report exports or all detailed requested breakdowns. |
| 20 Stack | Next.js + NestJS + PostgreSQL + Prisma | Preserved, with no dependency changes; HTTPS links for materials and images, not a secure cloud file storage implementation. |
| 21 Database | Existing 40+ models | 18 new relational models with tenant composite foreign keys, unique constraints and migration CHECK constraints. Migration has not been executed on a live PostgreSQL instance. |
| 22 Security/quality | Existing RBAC, auth, audits, branch scopes | New explicit permissions, tenant validation, all-branch staff operations, assigned teacher scope, session-scoped student APIs, rate-limited public routes, serialized capacity/stock transactions and transactional audits. Full security review, real cross-tenant integration tests and backup/restore exercise still needed. |
| 23 Delivery | Existing monorepo | Extension source, migration, seed, setup, route/permission tests and input-validation tests. Full dependency installation/build/live E2E blocked in delivery environment. |

## Run locally (Windows PowerShell)
Use the project root, Node 20+ (Node 22 recommended), Docker Desktop and the pnpm version declared in package.json. Start on a **new local database**, not a production database. Back up an existing database first and review the migration on staging.

```powershell
cd yogaos
Copy-Item .env.example .env
# Review .env. Use local-only values; never commit credentials.
# Example for unchanged local Docker DB defaults:
$env:DATABASE_URL = 'postgresql://yogaos:yogaos_secret@localhost:5432/yogaos_dev?schema=public'
$env:NODE_ENV = 'development'
# If your DB settings differ, use the real matching local DATABASE_URL instead.
corepack enable
pnpm install --frozen-lockfile
pnpm docker:up
# Wait for PostgreSQL and Redis containers to report healthy.
pnpm --filter @yogaos/database exec prisma validate
pnpm --filter @yogaos/database exec prisma migrate deploy
pnpm db:generate
# Next reads env files from its own app folder; ensure the API URL matches API_PORT in .env.
Set-Content apps/web/.env.local "NEXT_PUBLIC_API_URL=http://localhost:4000/v1`nNEXT_PUBLIC_APP_URL=http://localhost:3000"
pnpm build
pnpm db:seed
pnpm dev
```

If using an existing repository, do not overwrite your current `.env`; merge code changes, update database on staging and regenerate Prisma client. Never use `migrate reset` on a database containing data. Demo seeding is intentionally blocked when NODE_ENV is production. The original demo accounts are development-only.

Web: http://localhost:3000 | API: http://localhost:4000/v1 | Health: http://localhost:4000/v1/health

Demo owner: `owner@pranayoga.in` / `YogaOS@2026`. Demo teacher: `vikram@pranayoga.in` / `YogaOS@2026`. Demo front desk: `desk@pranayoga.in` / `YogaOS@2026`. The academy sample courses are drafts by design; open admissions after editing the sample syllabus. These are illustrative demo records and do not represent real accreditation.

## Routes
- `/institute`: staff management workspace; API provides permitted resources according to actual effective permissions. Institute-wide operations require all-branch scope.
- `/teaching`: assigned course instructor workspace. Course-wide materials and assignments require all-branch scope; progress and scoring restricted to assigned course and permitted student branches.
- `/academy`: student portal extension; requires existing student portal session.
- `/site/[slug]`: public CMS landing page (e.g. `/site/prana-yoga-shala`). Open courses/programs and published pages only; uses existing inquiry route.
- `/certificate/[number]`: public verification and download. QR supports URLs up to 134 UTF-8 bytes; short production origins recommended. PDF is a canvas-rendered landscape A4 page. Institute-issued only, not third-party accreditation or digital signature.
- REST: `/v1/institute/resources`, `/v1/institute/:key`, `/v1/institute/:key/options/:field`, `/v1/institute/reports`, `/v1/institute/teaching`, `/v1/public/institute/site/:slug`, `/v1/public/institute/certificate/:number`, `/v1/public/institute/student` with submission, booking and feedback endpoints.

## Suggested acceptance checks (run after dependency installation)
1. `pnpm --filter @yogaos/database exec prisma validate`, migration on empty and backup-restored databases, `pnpm build`, `pnpm typecheck`, `pnpm test`.
2. Owner creates a course, assigns teacher, opens admissions, enrolls student and links a valid billing invoice. Receptionist must not update verified academic progress or issue certificates. Cross-tenant references must fail at API and FK layer.
3. Teacher sees assigned students only; create assignment, submit from student portal, grade, record theory/practical results and teaching practice. Issue certificate only after verified hours, attendance, completion and all requirements. Scan QR with a physical phone and open downloaded PDF.
4. Create a retreat with capacity one. Two concurrent bookings should never overbook; conflict response should prompt retry. Check that a student cannot access another student's academy records.
5. Create product, enter stock of two, sell one, attempt to sell two more; reject negative inventory. Check transactional ledger and low-stock report. Try concurrent sales from separate clients.
6. Link a valid invoice to an enrollment. Reject invoice from another student/tenant or invoice already linked to another course/program. Existing billing gateway flow needs separate sandbox credentials and test.
7. Publish CMS content; ensure draft pages are excluded. Test all new responsive pages, dark theme, forms, pagination, empty states, navigation, CSV exports, and run existing studio/conductor regression suite.

## Verification performed in delivery environment
- Source transpilation syntax check: 241 TypeScript/TSX files, zero syntax errors. Not a full semantic project build.
- Standalone strict TypeScript typecheck for shared institute definitions, permissions, QR and browser PDF helpers: passed.
- Permission unit test suite: 8 passed. Web route structural smoke suite: 2 passed.
- Input validation: 9 assertions against actual validator with framework/DB dependency stubs, passed. Added Vitest source tests for normal dependency-installed environment.
- QR matrix: one representative verification URL tested against independent Python QR implementation, version 6-L byte mode mask 0, all 1681 cells matched.
- Blocker: npm registry DNS inaccessible and pnpm/dependencies/PostgreSQL runtime not installed in this sandbox. Full Next/Nest build, Prisma validation and migration execution, real database integration, browser PDF rendering and browser end-to-end tests were not run. Do not mark production-ready until acceptance checks pass.
