# YogaOS V6 — Security hardening and business-flow audit

**Baseline:** `YogaOS_V5_Role_Based_Pricing.zip` (not the user's modified Windows working tree). Review is a source-code audit of the existing controllers, guards, selected services, Prisma schema, migrations and student/management portal paths. It is not a penetration test, external dependency vulnerability assessment or production certification. Do not deploy as production-ready yet.

## 1. Confirmed findings and changes

| ID | Priority | V5 finding (source evidence) | V6 disposition |
|---|---|---|---|
| S01 | P0 | `auth.guard.ts` accepted shared cookie fallback; browser ports on the same host do not isolate cookies. `main.ts` allowed arbitrary dev origins. | Bearer only (existing browser client already uses `credentials: omit`); cookie issuance removed, explicit CORS origins, loopback dev API default. |
| S02 | P0 | `student-portal.service.ts` exchanged any matching booking token for a 30-day full portal session, without restricting class status or role. | Full account exchange removed; class-pass link is only for its class. Legacy PIN/OTP not permitted for academy-linked or admission-linked learners. |
| S03 | P0 | Derived student tokens remained independently valid after Academy logout; both student endpoints and institute student endpoints trusted them. | New `parentSessionId` relationship; both services check active parent, journey and current account/enrollment ownership; existing student portal tokens revoked by additive migration. |
| S04 | P0 | `student-portal.service.ts` returned developer OTPs in non-production by default and public PIN/OTP routes lacked rate-limit guard. Password reset and step-up token checks were read-then-update. | Explicit local-only debug opt-in; rate limit guards and template-based keys; conditional OTP/reset/challenge consumption; reset revokes sessions and invalidates other reset tokens. Production SMS/reset delivery is **not implemented**. |
| S05 | P0 | `gateways.service.ts` generated simulated checkout URLs, accepted mock signatures in development and used a fallback webhook secret; multiple events could credit one payment repeatedly. | Simulator restricted to explicit isolated test mode, no default secret, configured test gateway required; raw request body required and pending payment claim. No real gateway enabled. |
| S06 | P0 | `payments.service.ts` could associate an invoice with another student in the same tenant, override branch or membership references, and use stale invoice balances during concurrent writes. | Student/invoice/membership/branch checks and serializable transaction with balance re-read. No claim of bank verification: authorized finance staff manually verify payments. |
| S07 | P0 | `invoices.service.ts` did not verify membership owner, plan tenant or quoted plan price. | Added tenant, student, branch and plan validation; plan base price must match configured price. Authorized discounts are still a separate finance policy. |
| S08 | P0 | `refunds.service.ts` adjusted payment and balance but could leave paid status and course/membership entitlement unchanged; concurrent refund used stale values. | Linked course/membership refunds blocked pending reversal implementation; standalone refunds recheck payment, update invoice status, use serializable transaction. |
| S09 | P0 | `bookings.service.ts` counted seats without serializable isolation, allowed elapsed scheduled classes, auto-promoted waitlisted users without pass check. | Capacity and time re-check inside serializable booking transaction; past class booking blocked; unsafe automatic promotion removed (staff reviews queue). Cancellation rechecks current state. |
| S10 | P0 | Public join could mark attendance outside class time, change requested attendance mode, and accrue full elapsed time from one heartbeat. | Active learner/booking/time checks; offline check-in by staff only; 15-minute join opening and checkout grace; heartbeat credit for intervals <=90 seconds, clipped to scheduled period. Online attendance remains connectivity evidence, not proof of actual participation. |
| S11 | P0 | Generic `InstituteService.rules` allowed paid direct enrollment or paid event confirmation without qualifying paid invoice. | New paid enrollments/events require matching paid INR invoice with sufficient net payment; generic batch capacity check; admission rejects using membership invoice as course payment. Paid events need staff checkout/confirmation until proper checkout is built. |
| S12 | P1 | `media.service.ts` allowed tenant users to create/write shared platform assets; `media-files.controller.ts` served documents publicly. | Shared assets read-only for tenant users, direct document uploads/public PDF downloads blocked. Existing public images/video remain public by design; no confidential media storage yet. |
| S13 | P1 | Public trial inquiry accepted a branch reference without validating tenant ownership, and lacked rate limiting. | Tenant/branch consistency checks and rate limiting. |
| S14 | P1 | Error filter returned raw URL (potential bearer-link leak) and treated schema/transaction conflicts as server errors. | Route templates in errors/logging; generic validation 400, concurrent/duplicate conflict 409; API no-store by default and no-referrer. |

## 2. Role and application flow

- Public Academy (:3000): unauthenticated portfolio and public published courses/jobs are discoverable by design. Public information is NOT a security boundary; authenticated actions are role-filtered on server. Regular student has regular course/membership access; training has YTTC; career has YTTC and job application access. Existing account journey is persisted; changing URL or localStorage cannot change authorization.
- Management (:3001): server requires MANAGEMENT audience and active organization membership (or narrowly scoped owner creation/invite acceptance). Approved instructor may sign in through management with instructor permissions, not owner powers. Students and applicants have no management permissions. Owner self-registration creates a new tenant only; it must not grant access to existing tenants.
- Course admission: owner creates/publishes course+batch -> correct journey applies -> staff reviews -> approved candidate receives quoted invoice -> authorized finance verifies actual payment -> authorized admission confirmation checks seat capacity and paid invoice -> active enrollment -> learning token derived from Academy session -> dashboard, classes, progress, certificate eligibility. No live PSP integration. Current seat-reservation gap remains below.
- Membership: published plan -> applicant enters contact/emergency information -> invoice request -> verified staff payment -> activation/credits -> booking eligibility. Manual staff assignment is a privileged override; paid and complimentary policy needs explicit workflow.
- Teacher career: published vacancy -> career account applies -> owner/manager reviews -> approved instructor membership + branch scope -> separate management login -> assigned teaching workflow. No automatic job rights from training completion.
- Class attendance: booked active student -> online class pass only within time window -> heartbeat intervals -> checkout -> history/streak. Staff handles offline attendance and corrections. Missed/no-class/cancelled distinctions are retained from V4/V5. Automatic YTTC verified hours are not implied by a heartbeat.
- Certificate: completion, hours, attendance threshold, exams, assignments and approved teaching practice checked before issue. Certificate QR verification remains public; ensure consent for public certificate fields. Accreditation must be independently verified.

## 3. Outstanding release blockers (P0)

These are NOT fixed by V6 and must be completed/validated before real students, payments or production hosting:

1. **Seat reservation & cancellation:** approvals do not reserve a time-limited seat; a candidate may pay and find the batch full. Build transactional hold/expiry, release on decline/timeout, waitlist and refund/rebooking path. Handle fee quote vs course updates. Automatic waitlist promotion is deliberately disabled until eligibility-safe promotion is built.
2. **Real online payments:** provider SDK checkout, server-owned amount/currency, provider order and settlement IDs, verified signature, deduplication, payment confirmation, partial installments, reconciliation, chargebacks and refunds. V6 blocks the simulator in normal environments. Manual verification still relies on finance staff.
3. **Entitlement reversal:** paid course/membership refunds are blocked. Implement refund approval, credit notes, wallet and access reversal, future booking cancellation, audit and accounting reconciliation. Review historic payments previously made using V5/sandbox; do not silently alter historic financial records.
4. **Identity and recovery:** production verified email, real OTP/SMS delivery, account recovery, MFA for management, invitation identity verification, per-account PIN throttling/lockout, credential rotation. Local debug OTP/reset must never be enabled on shared or deployed hosts. Existing legacy student linking requires verified identity, not a phone-only guess.
5. **Private storage & privacy:** signed or authorized document and private class media delivery, content validation/scanning, file-size controls, retention, consent, encryption and access logs. Public media is not tenant-private; do not upload documents or sensitive media. Gateway credentials currently stored in database fields; encrypt and rotate before implementing PSP. Browser bearer tokens still use localStorage: migrate to hardened per-origin HttpOnly sessions or equivalent CSP-backed security design.
6. **Authorization verification:** execute actual API adversarial tests across every staff role, custom permission, tenant, branch, instructor ownership and public token. Source-level tests do not prove every endpoint is secure. Super admin, custom roles and organization deletion need live coverage.
7. **Attendance and academies:** third-party meeting-room authorization, server/provider attendance evidence, missed-class finalization scheduler, concurrent credit/auto-enrollment checks, per-course attendance aggregation and verified training hours; browser heartbeat does not prove human presence. Test long gaps, rest days, re-entry and multi-institute users.
8. **Production operations:** dependency CVE audit, full build, migration on cloned DB, browser E2E tests, independent penetration test, HTTPS, private DB/Redis, backups and restore drill, monitoring, audit retention, key management. V5 startup OOM was environmental; test simultaneous Next.js apps with system RAM/pagefile and production build. No zero-gap guarantee.

Other product work: real email/WhatsApp, document verification and uploads, complete student/instructor UI review, live class infrastructure, payment/installment UX, full reporting exports, manual paid event checkout, platform-wide Super Admin, full store orders/returns and accessibility testing. Use the original 23-section requirements as acceptance baseline; this hardening pass is not completion of every module.

## 4. Evidence and tests

- 26 prior migration SQL files compared byte-for-byte to V5: unchanged. One additive migration, total 27.
- TypeScript transpilation syntax and relative import resolution check: 285 TS/TSX files, no errors. This does NOT resolve external package types, run Prisma generation, or replace a full `tsc` build.
- `node --experimental-strip-types --test scripts/verify-*.mjs`: 47 passed, 0 failed. Includes 30 previous checks and 17 new tests (5 direct pure-policy tests; 12 static source-wiring checks). These are not live API penetration/concurrency tests.
- npm registry connectivity check: `EAI_AGAIN registry.npmjs.org`; dependencies cannot be installed in this environment. No package vulnerability audit, full TypeScript build, live PostgreSQL migration, provider webhook, browser E2E or load test executed. Test output included in `docs/security-v6-test-output.txt`.

## 5. Windows upgrade (existing data)

1. Stop `pnpm dev`. Back up source and **database** first. Verify Docker container is the intended YogaOS instance. From PowerShell, create a dump inside the container and copy it to host (avoid PowerShell binary redirection):

```powershell
docker exec yogaos-postgres pg_dump -U yogaos -d yogaos_dev -Fc -f /tmp/yogaos-before-v6.dump
docker cp yogaos-postgres:/tmp/yogaos-before-v6.dump .\yogaos-before-v6.dump
```

Verify dump via `pg_restore -l` and restore on a separate test database before production upgrade. Protect backup; contains personal records. Do not seed or use `down -v`.

2. Extract V6 in a clean folder. Keep old `.env` (especially encryption keys), and `apps/academy/.env.local`, `apps/management/.env.local`. Merge your local edits deliberately; new ZIP does not contain them. Keep existing running Docker volumes; avoid starting duplicate Compose projects. Retain ports 15433 (Postgres), 16380 (Redis) if these are your working ports. Update existing `.env` values, not duplicate keys:

```env
NODE_ENV=development
API_BIND_HOST=127.0.0.1
ALLOW_LOCAL_AUTH_DEBUG=false
ALLOW_TEST_PAYMENT_SANDBOX=false
CORS_ALLOWED_ORIGINS=http://localhost:3000,http://localhost:3001,http://127.0.0.1:3000,http://127.0.0.1:3001
```

Optional `ALLOW_LOCAL_AUTH_DEBUG=true` ONLY on an isolated local loopback development machine using disposable test records, never on shared/public production environments. Without it, legacy OTP and password reset are unavailable until a real delivery provider is integrated. Existing email/password and legacy PIN users can still sign in according to policy. If existing account is linked to an Academy application, use Academy account login, not PIN or class token.

3. Set correct connection variables as in existing `.env`, then run each command individually and stop on any failure:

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

Use your actual local database credentials instead of the illustrative existing dev password if different. New migration `20261218000000_security_session_binding` adds `parentSessionId` and `heartbeatSeconds`, revokes old student portal sessions, preserves users and historical attendance minutes. Prefer upgrading a cloned test DB before applying to real records. Existing in-progress attendance heartbeat seconds begin at zero, so upgrade outside active classes. Old browser login sessions may require clearing local storage and fresh sign-in. If memory OOM recurs, run apps separately and check available RAM before setting `NODE_OPTIONS` (4 GB per process can be excessive on small RAM). Do not start a second copy of apps if ports already occupied.

4. With Node 22+ run `node --experimental-strip-types --test scripts/verify-*.mjs`. Run `pnpm audit --prod` with registry access and resolve advisories after verifying compatibility. Run project test suites and full build, including Prisma validation. No green source test substitutes for runtime acceptance.

## 6. Local acceptance checklist (all must be executed on test DB)

| Test | Expected result |
|---|---|
| Student login on Academy and direct management login/API | Student dashboard only; management denied; no teacher job/role mutations |
| Training login, direct student route and wrong-role apply | YTTC dashboard; wrong journey denied; public catalog is still public |
| Career application -> management approval -> management login | Instructor scope only after approval; no owner actions |
| Cross-tenant IDs, wrong branch and custom roles | 403/404; no other tenant data or unauthorized mutation |
| Academy logout, reset or membership withdrawal -> derived token use | Denied where parent/ownership/active enrollment no longer valid |
| Expired/cancelled/unpaid class access, early check-in, invalid mode | Denied; offline attendance only by staff |
| Duplicate OTP/reset/challenge | Second use denied; debug secrets absent without local opt-in |
| Two concurrent bookings for last seat | One succeeds, other conflict; no negative credit |
| Two concurrent payments and wrong student invoice | Correct balance; no duplicate activation; wrong references rejected |
| Paid course or event without verified payment | Not confirmed; unsupported online payment clearly blocked |
| Payment after seat exhausted | Known remaining issue: must not ship before holds/refund workflow implemented |
| Linked refund | Explicitly blocked until entitlement reversal implemented |
| Attendance interrupted >90 sec and rest/cancelled days | No disconnected credit; analytics do not treat rest/cancelled days as absence |
| Instructor assigned vs unassigned batch and grade actions | Only assigned courses/branch allowed; verify all endpoints |
| Public/private media + malicious/oversized file | Documents blocked, no shared asset writes; private storage remains blocker |
| Full course completion -> certificate | Eligibility gates enforced; public verification discloses approved fields only |
| Backup restore, production secrets, CORS, dependency audit | Restore works; no dev secrets or public DB/Redis; dependency report reviewed |

**Release decision: NOT production-ready.** The V6 candidate narrows confirmed risks but cannot be called secure or gap-free without the remaining implementation and live tests.
