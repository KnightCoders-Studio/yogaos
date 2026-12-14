# YogaOS dual-portal audit and acceptance

Verified on 13 December 2026. Academy uses port 3000, Management uses port 3001, and both use the NestJS API on port 4000 under `/v1`. The workspace contains Academy, Management, API and Workers. There is no `apps/web` workspace.

## Implementation audit

| Area | Status | Findings |
| --- | --- | --- |
| Portal separation | Implemented and API-tested | Removed Academy copies of instructor, roster, conductor, sequence, media and invite pages. Account type is resolved by the API. Academy bearer sessions are rejected by management endpoints, even after an applicant is hired. |
| Student workspace | Implemented and browser-tested | Signed-in students see their next class, today’s bookings, real attendance records, practice time, calendar, memberships and receipts. The overview handles a new account and can switch between linked studios. It displays records for the selected studio. |
| Membership purchase | Implemented and API-tested for manual collection | One invoice survives concurrent checkout. Partial payment leaves the balance open. Final payment uses invoice-time terms, issues a receipt, and creates the fixed-batch entitlement. Time-based bookings leave the legacy ledger untouched. |
| Class schedule and attendance | Implemented and API-tested | Uses the studio’s timezone. Active recurring batches publish through the next 30 days. Seats are filled against actual capacity and waitlist priority. Membership freezes release future uncharged reservations, and eligible fixed-batch reservations can be restored after unfreezing. No-show finalization uses a 15-minute grace period. |
| YTTC admissions | Implemented and tested for a free offering | Offering publication, application, approval, confirmation and access to the assigned training timetable were exercised. The separate dashboard was checked in Edge. Assignment submissions, examinations, paid seat reservations and certificate issuance need a separate acceptance run. |
| Recruitment | Implemented and tested | Published, unexpired vacancies appear in Career. Shortlisted and interview statuses are visible to the candidate. Hiring creates instructor access for the assigned branch. The instructor cannot read financial data or another instructor’s roster through the checked endpoints. Edge checks the recruitment-only dashboard. |
| Management operations | Partially verified | Class calendar, substitutions, class rosters, membership plans and recruitment are present. Bulk class completion uses recorded duration. Student, payroll, conductor, retreat, workshop, inventory, CRM, CMS and report modules require their own release acceptance. |
| Payment gateways and production identity | Production blockers | Razorpay remains test-mode gated. No live charge, refund or payout was verified. A real gateway test-mode transaction, provider-verified attendance, and production OTP, email challenge and reset delivery remain unverified. |
| Hosting and data operations | Unverified | Staging rollout, Redis live integration, monitoring, a backup restore drill, and reconciliation of historical Career records were outside the isolated acceptance environment. |

For attendance, a daily streak counts each completed studio-local calendar day once. A day without a completed class can break the calendar-day streak. Only booked no-shows or late cancellations can count as missed. Consecutive-class streaks follow settled bookings. Cancelled sessions and unbooked rest days contribute no absences. Class durations for online token check-ins reflect connected intervals. A connected browser cannot establish the participant’s presence.

Studio operations were compared with recurring class scheduling, capacity and roster workflows described by Mindbody and Momence. [Momence recurring classes](https://help.momence.com/en/articles/18787659-how-do-recurring-classes-schedule-themselves), [Mindbody class sign-in and rosters](https://support.mindbodyonline.com/s/article/203259423-Classes-Class-Sign-in-screen?language=en_US), [Momence waitlist behavior](https://help.momence.com/en/articles/12028307-waitlist-faqs-classes).

## Database changes

The migrations are additive and keep historical rows. Apply repository migrations in order. Some earlier migrations and Razorpay work were already present in the working copy.

| Migration | Change |
| --- | --- |
| `20261220000000_recurring_session_identity` | Adds a nullable original recurrence date with a uniqueness constraint per batch. A moved session retains its original occurrence. |
| `20261221000000_membership_invoice_terms` | Adds invoice-time membership terms. Existing invoices without the snapshot keep the invoiced price and use available plan terms for activation. Review old pending invoices whose terms have changed. |
| `20261222000000_recruitment_deadline_and_interview` | Adds optional vacancy deadlines and interview times. Existing vacancies retain their previous behavior until a deadline is configured. |
| `20261222001000_recruitment_statuses` | Updates the database constraint for shortlisted and interview-scheduled applications. |

The isolated PostgreSQL database applied all 32 repository migrations. Prisma status reported the schema up to date. The Institute relations now map their existing foreign-key names explicitly. A read-only schema diff reported no difference against the migrated database.

## Run and verify

Use the pinned pnpm version and the Node version supported by the workspace. Verification used Node 24, pnpm 12 and PostgreSQL 16. For an existing deployment, back up the database and apply the migrations in staging before the rollout. Keep the existing environment credentials and encryption keys.

```powershell
pnpm install --frozen-lockfile
pnpm docker:up
pnpm --filter @yogaos/database exec prisma validate
pnpm --filter @yogaos/database exec prisma migrate deploy
pnpm db:generate
pnpm dev --env-mode=loose
```

Set `DATABASE_URL` in the invoking shell for Prisma CLI commands. `.env.example` documents local ports and service configuration. `NEXT_PUBLIC_API_URL` points both frontends at the shared API. Set `NEXT_PUBLIC_ACADEMY_URL` and `NEXT_PUBLIC_MANAGEMENT_URL` to the respective frontends. `CORS_ALLOWED_ORIGINS` lists those frontend origins. Postgres and Redis should listen on private interfaces. Keep development auth debug and payment sandbox switches disabled in production. Deploy Academy and Management as separate HTTPS services and run the API and background workers against the same managed stores. [Production Deployment Guide](./PRODUCTION_DEPLOYMENT_GUIDE.md).

Use a disposable PostgreSQL database for regression tests. Passing `--env-mode=loose` lets Turbo forward the isolated connection.

```powershell
pnpm build --concurrency=1
pnpm lint
pnpm typecheck
pnpm test --env-mode=loose
node --experimental-strip-types --test scripts/verify-*.mjs
pnpm audit --prod
```

`scripts/live-portal-acceptance.mjs` exercises both portals against the running API on port 4000. Launch the API and the script with the same loopback `yogaos_acceptance` database. The test writes fixtures and intentionally manipulates test class dates. Set `YOGAOS_PLAYWRIGHT_ENTRY` to an installed Playwright Core entry file to also exercise ports 3000 and 3001 in Edge.

The final production build, lint and TypeScript checks passed across the workspace. Lint still reports existing warnings. All 80 repository verification-script checks passed. The live test passed against PostgreSQL and Edge, including the 390 px student layout, YTTC and Career sign-in, student denial on Management, and the owner’s studio-timezone schedule. An existing workspace database was not used for these tests.

The API regression suite reported 289 passed, 17 failed and 36 skipped. The remaining failures involve old credit-plan fixtures that attempt new credit sales or assignments, and a billing-scope assertion that expects a branch error from a gateway operation disabled in this runtime. Those failures and the billing suites whose setup stopped are still open. The live membership test independently verified time-based checkout, payment and attendance against PostgreSQL.

## Security and release checks

- Academy and Management use separate server-issued session audiences. The checked learning endpoints validate the account journey and the selected student record, while live roster access checks branch and instructor assignment.
- Invoice activation uses a serializable transaction. The concurrent checkout acceptance checks that a student receives a single invoice. Manual payment tests cover partial and full settlement. Run the real Razorpay sandbox matrix separately before enabling gateway access.
- Dependency audit originally reported five advisories. Zod was moved to the patched major version and the Next.js PostCSS dependency was overridden to a patched release. The follow-up production dependency audit reported zero known vulnerabilities. [Zod advisory](https://github.com/advisories/GHSA-mrhx-c7xc-m3w5), [PostCSS advisory](https://github.com/advisories/GHSA-fxqj-rqcc-2cmp).
- Before release, verify delivery and replay handling for OTP, password reset and email challenges, private document handling, secure media hosting, Redis availability, backups, and the production payment and refund workflows.
