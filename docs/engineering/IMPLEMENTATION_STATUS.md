# YogaOS — Implementation Status & Milestone Tracker

**Document Reference:** `docs/engineering/IMPLEMENTATION_STATUS.md`  
**Version:** 1.15.0 (Phase 8 Complete: `P25a-1`, `P25a-2`, `P25c` Verified; `P25b` Blocked on EmailProvider)  
**Current Engineering Phase:** Phase 8 Complete — Ready for **P28 (YTTC Cohorts)** / **P26**  

---

## 1. Executive Implementation Dashboard

```
Overall Progress: [████████████████████] V1–V1.5 + P25a-1 + P25a-2 + P25c Verified (`P25b` pending EmailProvider)
Phases Completed: 8 / 8 + P25a-1 + P25a-2 + P25c
Quality Gates Passed: 12 / 12 (Gates 1–9 + P25a-1 + P25a-2 + P25c)
Prisma Migrations: 21 (P07 through P25c)
```

| Phase | Phase Name | Prompts | Status | Quality Gate Status |
| :---: | :--- | :---: | :---: | :---: |
| **Phase 1** | Foundation, Monorepo & Core Packages | P01–P06 | **COMPLETED (P06)** | **Gate 1: PASSED** |
| **Phase 2** | Global Identity, Auth & Multi-Tenancy | P07 | **COMPLETED (P07)** | **Gate 2: PASSED** |
| **Phase 3** | Studio Core: Branches, Staff & Student Privacy | P08 | **COMPLETED (P08)** | **Gate 3: PASSED** |
| **Phase 4** | Classes, Schedules, Bookings & Attendance | P09, P10 | **COMPLETED (P09, P10)** | **Gate 3: PASSED** |
| **Phase 5** | Memberships, Passes, Billing & Configurable GST | P11, P12, P13 | **COMPLETED (P11, P12, P13)** | **Gate 4: PASSED** |
| **Phase 6** | Asana Library & Versioned Sequence Builder | P14, P15 | **COMPLETED (P14, P15)** | **Gate 5: PASSED** |
| **Phase 7** | Offline-First Automated Class Conductor | P16, P17, P18 | **COMPLETED (P16, P17, P18)** | **Gate 6: PASSED** |
| **Phase 8** | Dashboard, Release Hardening, Portal, Payroll & P24 Baseline Audit | P19–P24 | **COMPLETED (P24)** | **Gates 7–9: PASSED** |

---

## 2. Monorepo Foundation & Shared Packages Status

| Application / Package | Directory | Role & Boundary | Build Status | Typecheck |
| :--- | :--- | :--- | :---: | :---: |
| **`@yogaos/web`** | `apps/web` | Next.js 15 App Router web portal & Conductor shell | **PASSED** | **PASSED** |
| **`@yogaos/api`** | `apps/api` | NestJS Fastify HTTP REST API (`/v1`) | **PASSED** | **PASSED** |
| **`@yogaos/workers`** | `apps/workers` | BullMQ Redis background worker daemon | **PASSED** | **PASSED** |
| **`@yogaos/contracts`** | `packages/contracts` | Zod DTOs, API contracts, health schemas | **PASSED** | **PASSED** |
| **`@yogaos/database`** | `packages/database` | Prisma Client factory, schema & migrations | **PASSED** | **PASSED** |
| **`@yogaos/ui`** | `packages/ui` | Tailwind + Radix / shadcn design system | **PASSED** | **PASSED** |
| **`@yogaos/logger`** | `packages/logger` | Structured Pino logger with OpenTelemetry | **PASSED** | **PASSED** |
| **`@yogaos/config`** | `packages/config` | Zod-validated environment configurations | **PASSED** | **PASSED** |
| **`@yogaos/permissions`**| `packages/permissions`| RBAC roles, permission matrix & guards | **PASSED** | **PASSED** |
| **`@yogaos/api-client`** | `packages/api-client` | Typed API client library | **PASSED** | **PASSED** |
| **Docker Compose** | `infrastructure/docker`| PostgreSQL 16 + Redis 7 local services | **CONFIG VERIFIED** | N/A |

---

## 3. Quality Gate Audit Checklist

* **Gate 1: Foundation Readiness** — Status: **PASSED (Certified in P06)**
  - [x] Monorepo workspace initialized with Turborepo & pnpm.
  - [x] All 3 applications (`web`, `api`, `workers`) initialized with clean build targets.
  - [x] All 7 shared packages (`contracts`, `database`, `ui`, `logger`, `config`, `permissions`, `api-client`) configured and compiling.
  - [x] TypeScript base config and strict checks operational.
  - [x] Docker Compose configured for PostgreSQL 16 and Redis 7 with healthchecks.
  - [x] Git repository initialized with comprehensive `.gitignore` and `.env.example`.
* **Gate 2: Multi-Tenant Security & Identity** — Status: **PASSED (Certified in P07)**
  - [x] Global User identity detached from organization memberships (one account, multi-studio).
  - [x] Independent `OrganizationMember` records with role-based access (`OWNER`, `MANAGER`, `INSTRUCTOR`, `RECEPTIONIST`).
  - [x] Password hashing with bcrypt (12 rounds) and SHA-256 session token generation.
  - [x] Dual-layer tenant isolation: `TenantContextService` via `AsyncLocalStorage` and `AuthGuard`/`RolesGuard`.
  - [x] Studio switching API (`/v1/auth/switch-tenant`) validating active memberships.
  - [x] Structured audit logging (`AuditLog` Prisma model & `AuditService`).
  - [x] Web frontend authentication, studio switcher dropdown, and protected routing.
  - [x] Automated unit and tenant isolation test suites verified (18/18 passing).
* **Gate 3: Core Operations, Privacy, Scheduling & Attendance** — Status: **PASSED (Certified in P08, P09 & P10)**
  - [x] Studio profile & settings management (legal entity, GSTIN, PAN, timezone, currency).
  - [x] Branch creation, updating, and soft deletion with GST 2-digit state code validation.
  - [x] Room management with strict capacity validation (min 1) and cross-tenant branch validation.
  - [x] Student registration with immutable UUID primary key, mutable phone/email, and duplicate checking.
  - [x] Student health disclaimer field-level encryption at rest using AES-256-GCM.
  - [x] Strict front-desk privacy: RECEPTIONIST sees only non-clinical caution badge, raw health notes stripped.
  - [x] Sensitive health access logged in audit trails without logging raw clinical narratives.
  - [x] Student affirmative consent ledger (liability waiver, general terms) with timestamp and IP tracking.
  - [x] Lead & enquiry pipeline tracking (NEW, CONTACTED, TRIAL_BOOKED, CONVERTED, LOST).
  - [x] Transactional lead-to-student conversion preventing duplicate student profiles.
  - [x] Student activity timeline foundation (`StudentActivity`) with staff notes.
  - [x] Class Types & Programs (tenant-scoped, level, duration, capacity, search/filter).
  - [x] Batches & Class Groups (recurring weekly, fixed series, automatic 30-day session generation, room capacity validation).
  - [x] Deterministic session instances with IANA timezone boundaries (`parseLocalTimeToUtc`, `getUtcSessionDate`).
  - [x] Overlapping room conflict prevention within the studio.
  - [x] Cross-studio instructor conflict prevention across any studio affiliations without leaking external studio data.
  - [x] Individual session instance cancellation and substitution without mutating master recurrence rule series.
  - [x] Interactive calendar schedule (`/classes/schedule`), class & batch catalog (`/classes`), and batch detail (`/classes/batches/[id]`).
  - [x] Student booking engine with transactional capacity enforcement, duplicate prevention, and concurrency safety.
  - [x] FIFO Waitlist queue with deterministic priority ordering and automatic promotion upon spot cancellation (FR-BKG-03).
  - [x] Front Desk rapid check-in roster (`/bookings/roster/[id]`) with 1-click attendance marking and caution flags.
  - [x] Attendance states (`ATTENDED`, `NO_SHOW`, `LATE_CANCEL`, `BOOKED`) and audit trail for staff corrections.
  - [x] Studio-wide booking management directory (`/bookings`) and student booking history tab.
  - [x] Automated tests verified: 82 total (74 real PostgreSQL database integration tests + 8 pure unit tests).
* **Gate 4: Commercial, Entitlements & Billing Accuracy** — Status: **COMPLETED (P11, P12 & P13)**
  - [x] Tenant-scoped membership plans (`TIME_UNLIMITED`, `CLASS_PACK`, `SINGLE_DROP_IN`) with pricing, validity, GST rate, SAC code, freeze limits, and multi-branch configuration.
  - [x] Student membership assignment with historical snapshot preservation (`planNameSnapshot`, `priceSnapshot`, `planTypeSnapshot`, `isMultiBranchSnapshot`).
  - [x] Double-entry entitlement credit ledger (`MembershipCreditLedger`) tracking `INITIAL_ALLOCATION`, `REDEMPTION`, `REFUND_RESTORE`, `MANUAL_ADJUSTMENT`, and `EXPIRATION`.
  - [x] Freeze and unfreeze mechanics enforcing `maxFreezesAllowed` & `maxFreezeDays`, pausing membership, and extending expiration dates by exact frozen calendar days.
  - [x] Booking eligibility resolution automatically linking active memberships/passes to session bookings.
  - [x] Concurrency-safe credit deduction on check-in (`ATTENDED`) and automatic credit restoration on booking cancellation.
  - [x] Overspend prevention under zero credit balance (rejected with 400).
  - [x] Multi-branch vs home-branch restriction enforcement.
  - [x] Multi-mode revenue recording (`CASH`, `UPI`, `CARD`, `BANK_TRANSFER`, `ONLINE`) with lifecycle states (`PENDING`, `COMPLETED`, `FAILED`, `REFUNDED`, `PARTIALLY_REFUNDED`), idempotency keys, and receipt numbering (`REC/YYYY-YY/XXXXX`).
  - [x] Configurable Indian GST & tax engine per studio (GSTIN, legal entity, PAN, state code, default tax rate, default SAC `9992`).
  - [x] Place-of-supply tax calculations: Intra-state (50% CGST + 50% SGST), Inter-state (100% IGST), Unregistered studios (0% tax), and non-floating-point arithmetic precision.
  - [x] Sequential tax invoice generation (`INV/YYYY-YY/XXXXX`), financial year resets, line items with SAC codes, customer/supplier snapshots, and balance due tracking.
  - [x] Financial audit trails: unpaid invoice voiding with audit log; immutability of paid invoices.
  - [x] Refund & adjustments engine: refund records (`REF/YYYY-YY/XXXXX`), credit notes (`CN/YYYY-YY/XXXXX`), balance due reduction, idempotency, and transactional membership credit restoration.
  - [x] Membership renewal workflows: upcoming expiries identification (7d, 3d, today, expired), staff-assisted renewal with snapshot preservation, credit allocation, invoice generation, and duplicate renewal prevention.
  - [x] Multi-channel billing reminders & alerts (`EMAIL`, `SMS`, `WHATSAPP`) with sandbox delivery status tracking (`PENDING`, `SENT`, `DELIVERED`, `FAILED`), 24h deduplication, and automated batch scanning.
  - [x] Payment gateway integrations (Razorpay for India/UPI, Stripe for International) with raw body HMAC-SHA256 signature verification, 300s replay attack window, and idempotent event processing.
  - [x] Online checkout initiation creating order sessions and pending transactions.
  - [x] Gateway transaction reconciliation tracking (`MATCHED`, `DISCREPANCY`, `MANUALLY_RECONCILED`) and operational dashboard.
  - [x] Background worker daemon integration for recurring renewal checks and queued reminder dispatching.
  - [x] Full UI workflows: Billing operations, daily collections reconciliation, renewals, reminders, gateway configuration, and discrepancies dashboard (`/billing`), tax invoices directory (`/billing/invoices`), printable GST tax invoice view (`/billing/invoices/[id]`), and student detail billing history tab.
  - [x] Automated tests verified: 152 total (126 real PostgreSQL database integration tests + 26 unit tests).
* **Gate 5: Asana Library & Instructor Sequence Builder** — Status: **PASSED (Certified in P14 & P15)**
  - [x] Tenant-aware Yoga Asana catalog supporting Sanskrit names (Devanagari script & IAST transliteration), English names, common/vernacular names, descriptions, and step-by-step instructions.
  - [x] Structured taxonomy: categories (`STANDING`, `SEATED`, `PRONE`, `SUPINE`, `INVERSION`, `BACKBEND`, `FORWARD_BEND`, `TWIST`, `ARM_BALANCE`, `RESTORATIVE`, `PRANAYAMA`, `MEDITATION`), difficulty levels (`BEGINNER`, `INTERMEDIATE`, `ADVANCED`), and lifecycle states (`DRAFT`, `PUBLISHED`, `ARCHIVED`).
  - [x] Comprehensive anatomical and safety metadata: anatomical focus array, therapeutic benefits, contraindications, cautions & disclaimers, prep poses, follow-up poses, variations, and searchable tags.
  - [x] YogaOS shared reference catalog (`isSharedReference: true`, `tenantId: null`) pre-seeded with 10 foundational classical postures (Adho Mukha Svanasana, Trikonasana, Virabhadrasana I & II, Vrikshasana, Paschimottanasana, Bhujangasana, Savasana, Setu Bandhasana, Balasana) accessible to all studios with idempotency protection.
  - [x] Studio custom posture creation and editing with strict multi-tenant isolation (Tenant B cannot read, modify, or archive Tenant A custom poses).
  - [x] Immutability protection for shared reference catalog against tenant tampering or archival.
  - [x] Media asset registry supporting instructional videos, audio guidance files, alignment photographs, and reference PDF documents.
  - [x] Strict MIME type enforcement and file size ceilings (10MB image, 50MB audio, 150MB video, 20MB document) with duration seconds, SHA-256 integrity hash, and storage key tracking.
  - [x] Non-destructive file replacement and soft-archival without breaking historical posture references.
  - [x] Multi-media posture binding (`AsanaMedia`) supporting ordered attachments, featured media flags, and teacher captions.
  - [x] Cross-tenant media protection: tenants are strictly forbidden from associating another studio's media assets with their postures.
  - [x] Sequence creation and lifecycle management (`Sequence`, `SequenceVersion`, `SequenceStep`) with status transitions (`DRAFT`, `PUBLISHED`, `ARCHIVED`).
  - [x] Step-based sequence composition: execution modes (`TIME_HOLD`, `BREATH_COUNT`, `REPETITION`), duration, bilateral symmetry holds (symmetrical hold doubling), rest intervals, and teacher notes/cues.
  - [x] Historical snapshot preservation: steps capture `asanaNameSnapshot` and `sanskritNameSnapshot` protecting class execution logs from library changes.
  - [x] Immutability and version forking: editing a `PUBLISHED` sequence automatically forks into a new `DRAFT` version (`v2.0`), keeping historical version snapshots permanently intact.
  - [x] Sequence duplication workflow: deep-cloning posture steps into a new draft sequence.
  - [x] Collision-free transactional step reordering avoiding unique constraint collisions.
  - [x] Offline media manifest generation: publishing compiles an asset manifest (`assetId`, `url`, `sha256Hash`, `fileSize`) for Conductor offline caching.
  - [x] Responsive web interface:
    - `/asana-library`: Posture catalog with dual Sanskrit/English display, category/difficulty/scope filters, text search, and custom posture modal.
    - `/asana-library/[id]`: Detailed posture view with alignment cues, step-by-step instructions, contraindications disclaimer, and instructional media players (accessible HTML5 video/audio controls with NO autoplay).
    - `/media-library`: Media directory with filterable grid, media viewer/player modal, and safe registration workflow.
    - `/sequences`: Sequence directory with level/status filters, search, and duplicate controls.
    - `/sequences/new`: Interactive sequence builder with step reordering, bilateral toggling, media attachment, and real-time runtime calculator.
    - `/sequences/[id]`: Detailed class sequence preview with ordered progression timeline and accessible media demonstration players.
  - [x] Automated tests verified: 198 total (150 real PostgreSQL database integration tests + 48 unit tests).
* **Gate 6: Automated Class Conductor: Runtime Engine, Offline Media, Recovery & Sync** — Status: **PASSED (Certified in P16, P17 & P18)**
  - [x] Deterministic Conductor State Machine (`READY`, `OFFLINE_READY`, `RUNNING`, `PAUSED`, `COMPLETED`, `INTERRUPTED`, `INTERRUPTED_ABANDONED`) with strictly validated transitions and terminal state enforcement.
  - [x] Crucial Invariant: Paused, interrupted, or abandoned sessions are strictly never marked `COMPLETED` automatically.
  - [x] Step execution engine supporting `TIME_HOLD`, `BREATH_COUNT`, and `REPETITION` modes.
  - [x] Bilateral posture progression: automatic symmetrical hold splitting (`BILATERAL_SIDE_A` / `BILATERAL_SIDE_B`), side tracking, rest intervals (`REST_INTERVAL`), and transition notes.
  - [x] Instructor live transport controls: Start, Pause, Resume, Next, Previous, Skip, +30s / -30s time adjustment, and End Session with confirmation.
  - [x] Duplicate advancement prevention: monotonic step indices preventing double-tap skips.
  - [x] Anti-drift wall-clock epoch timing engine (`requestAnimationFrame` / 250ms tick) with automatic drift correction on tab visibility change (`visibilitychange`).
  - [x] Heartbeat monitoring (25s interval) and stale session reconciliation (> 30m timeout transitioning stale sessions safely to `INTERRUPTED_ABANDONED`).
  - [x] Audit stream and database persistence: `ConductorSession` and `ConductorExecutionEvent` with client event UUID deduplication and idempotency keys.
  - [x] Strict tenant isolation and instructor authorization: assigned instructors or studio owners/managers only (Teacher B is denied from launching/controlling Teacher A's session).
  - [x] Offline media preparation workflow for scheduled sessions resolving assets from immutable sequence versions and manifests.
  - [x] Browser storage strategy using Cache API for media blobs and IndexedDB for durable execution event tracking.
  - [x] Cryptographic SHA-256 and byte-size integrity verification engine with corrupted/missing asset detection and retry.
  - [x] State transition to `OFFLINE_READY` strictly only when 100% of required assets are locally verified.
  - [x] Pre-flight revalidation before session start preventing silent remote network dependency.
  - [x] Local media playback supporting 4 content modes (`VIDEO`, `IMAGE`, `AUDIO_ONLY`, `IMAGE_WITH_VOICE`) via local blob URLs without remote network requests.
  - [x] Storage quota management with `navigator.storage.estimate()` and unreferenced media cleanup protecting active/upcoming sessions.
  - [x] Durable local event queue in IndexedDB (`yogaos_conductor_events_db`) tracking lifecycle (`QUEUED`, `SYNCING`, `SYNCED`, `FAILED`), surviving browser refresh, tab closure, and network interruption.
  - [x] Idempotent batch synchronization (`/conductor/sessions/:sessionInstanceId/events/sync`): acknowledges accepted events, skips duplicate deliveries safely, strips sensitive student clinical health data, and records `isOfflineSync: true`.
  - [x] Recovery diagnostic engine (`/conductor/sessions/:sessionInstanceId/recovery`) detecting unfinished, paused, or interrupted sessions with monotonic progression reconciliation and explicit instructor action (`RESUME` or `ABANDON`).
  - [x] Instructor session history directory (`/conductor/history`) and execution events audit timeline (`/conductor/history/[sessionId]`), distinguishing server confirmed vs offline synced vs browser queued events.
  - [x] Tablet workspace (`/conductor/[sessionId]`) with offline preparation modal, per-asset verification status, progress bars, retry controls, sync status pill, unsynced count badge, and online/offline status indicator (zero Three.js, WebGL, 3D avatars, or animated human models).
  - [x] Automated tests verified: 271 total (195 real PostgreSQL database integration tests + 76 unit tests across 23 test files).
* **Gate 7: Operational Dashboard, E2E Verification & Release Readiness** — Status: **PASSED (Certified in P19)**
  - [x] Operational Dashboard backend (`DashboardModule`, `DashboardService`, `DashboardController`):
    - [x] Today's scheduled class sessions, bookings count, capacity utilization %, waitlist overview.
    - [x] Live attendance summaries: Attended, No-Show, Late-Cancel counts, attendance rate %.
    - [x] Membership health & expiration pipeline: active memberships, expiring in 7d, 3d, today, and expired unrenewed count.
    - [x] Financial overview (strictly restricted to OWNER and MANAGER): today's collections, monthly collections, overdue balance, and pending invoices count.
    - [x] Lead / enquiry pipeline overview: New, Contacted, Trial Booked, Converted, Lost, and Conversion Rate %.
    - [x] Conductor alerts: active/unfinished sessions list with step progression and offline-ready counts.
    - [x] Integrations health & notification hub: gateway connection readiness (Razorpay & Stripe in `SANDBOX_CONFIGURED` / `LIVE_CONFIGURED` / `UNCONFIGURED`), failed webhook exception tracking, multi-channel notification status (Pending, Sent, Delivered, Failed), and 1-click notification retry mechanism (`POST /billing/reminders/:id/retry`).
    - [x] Branch and date boundary filtering without N+1 query patterns.
  - [x] Responsive operational web frontend (`/dashboard`):
    - [x] Studio header with active tenant role badge and refresh control.
    - [x] Filter bar: branch selector, date picker, today shortcut.
    - [x] Real-time KPI summary cards.
    - [x] Lead pipeline funnel visual grid.
    - [x] Today's class schedule table with real-time booking rosters, conductor status badges, and direct conductor launch controls.
    - [x] Integrations & notifications operational hub with actionable delivery failures list and 1-click retry.
    - [x] Membership renewal alerts roster table.
    - [x] Strict role-based views (Owner/Manager full financial access, Receptionist schedule/check-in access with financial metrics stripped, Instructor assigned class scoping).
  - [x] Comprehensive end-to-end testing across 13 critical business journeys:
    - [x] Journey 1: User registration, login, multi-studio membership and context switching.
    - [x] Journey 2: Branch, room, and student profile management with emergency contacts.
    - [x] Journey 3: Class template, batch, and session scheduling.
    - [x] Journey 4: Student booking, capacity fill, waitlist promotion, and attendance marking.
    - [x] Journey 5: Membership plan, student membership assignment, freeze and credit deduction.
    - [x] Journey 6: GST invoice generation, payment transaction, and refund execution.
    - [x] Journey 7: Membership renewal notification scheduling and 1-click retry dispatch.
    - [x] Journey 8: Asana creation, media asset upload with SHA-256 integrity hash, and pose association.
    - [x] Journey 9: Sequence composition, publishing, and immutable version preservation.
    - [x] Journey 10: Conductor engine: session initialization, deterministic state transitions (`READY` -> `RUNNING` -> `PAUSED` -> `COMPLETED`).
    - [x] Journey 11: Offline media preparation and offline-ready playback manifest verification.
    - [x] Journey 12: Offline event queuing, session recovery, and idempotent batch synchronization.
    - [x] Journey 13: Strict multi-tenant isolation and role-based access boundary enforcement.
  - [x] Automated tests verified: 293 total tests passing (217 real PostgreSQL database integration tests + 76 unit tests across 25 test files). Zero skipped, zero failed.
* **Gate 8: Release Hardening, Production Safeguards & Operational Runbooks** — Status: **PASSED (Certified in P20 — Final Release Baseline)**
  - [x] Security Hardening & Secret Protection:
    - [x] Production fallback dev secret rejection in `CryptoService` (`ENCRYPTION_KEY` / `JWT_SECRET` mandatory in production).
    - [x] Production synthetic webhook mock signature rejection in `GatewaysService`.
    - [x] Production HTTP 500 error sanitization in `HttpExceptionFilter` preventing internal error and stack trace leakage.
    - [x] Defense-in-depth HTTP security headers (`nosniff`, `DENY`, `strict-origin-when-cross-origin`, `Strict-Transport-Security`, `Permissions-Policy`).
    - [x] Production CORS origin whitelisting (`CORS_ALLOWED_ORIGINS`).
    - [x] Sliding-window auth rate limiting on `/auth/login`, `/auth/register`, and `/auth/switch-tenant` (`RateLimitGuard`).
  - [x] Database & Disaster Recovery:
    - [x] All 12 Prisma migrations verified synchronized and reproducible.
    - [x] Backup and restore procedures validated on PostgreSQL 16 container (`yogaos-postgres`), confirming full preservation of all 43 tables, indexes, constraints, and audit history.
    - [x] Documented RPO (≤ 1 hour) and RTO (≤ 15 minutes) objectives in `BACKUP_AND_RECOVERY_GUIDE.md`.
  - [x] Conductor & Financial Hardening:
    - [x] Explicit documentation distinguishing automated simulated offline tests from physical tablet hardware testing.
    - [x] GST tax compliance and Indian Chartered Accountant review points documented.
  - [x] Operations Documentation Suite:
    - [x] `docs/operations/SECURITY_AUDIT_REPORT.md`
    - [x] `docs/operations/BACKUP_AND_RECOVERY_GUIDE.md`
    - [x] `docs/operations/PRODUCTION_DEPLOYMENT_GUIDE.md`
    - [x] `docs/operations/RELEASE_READINESS_REPORT.md`
    - [x] `docs/operations/KNOWN_LIMITATIONS.md`
  - [x] Automated tests verified: 297 total tests passing (208 real PostgreSQL database integration tests + 13 E2E business journey tests + 76 unit tests across 26 test files). Zero skipped, zero failed.
* **Gate 9: Operational Expansion (`P19–P23`) & Baseline Audit (`P24`)** — Status: **PASSED (Certified in P24)**
  - [x] **P19 — Online Classrooms & Public Join Links:** `Booking` online `joinToken` support (`20261207040500_p19_booking_join_tokens_online`), public `/join/[token]` & live classroom routes (`/live/[sessionId]`), online delivery mode support.
  - [x] **P20 — Student OTP Portal:** OTP login & student portal sessions (`20261207043000_p20_student_portal_otp_sessions`), self-service student portal (`/portal`) for schedule viewing, booking, cancellation, credit wallet, and streaks.
  - [x] **P21 — Teacher Profiles & Payroll:** Teacher rates, pay models & payouts (`20261207050000_p21_teacher_payroll_and_rates`), `InstructorProfile` + `/teachers` directory, `/payroll` backend module & UI.
  - [x] **P22 — Online/Offline Hybrid Attendance & Pricing:** Dual online/offline check-in/check-out tracking (`20261207153000_p22_online_offline_checkin_checkout_pricing`).
  - [x] **P23 — Wallet & Plan Purchase:** Student Credits Wallet, header quick-wallet access, plan purchase checkout (`20261207170000_p23_wallet_plan_purchase`).
  - [x] **P24 — Course Packages Migration Sync & Security/Tooling Hardening (`20261209000000_p24_course_packages_baseline_sync`):**
    - [x] Formalized `COURSE_PACKAGE` enum value, `MembershipPlan` course package metadata (`batchId`, `autoEnrollClasses`, `yogaStyle`, `imageUrl`, `includedYogaTopics`), `StudentMembership` snapshot fields (`batchIdSnapshot`, `autoEnrollSnapshot`), and synced `TaxInvoice` index `[tenantId, membershipPlanId]` (total 18 migrations `P07–P24`, `prisma migrate diff` empty against shadow DB and clean `migrate deploy` verified).
    - [x] Upgraded `RateLimitGuard` (`apps/api/src/common/guards/rate-limit.guard.ts`) to Redis sliding-window Lua rate limiting via `ioredis` with shared `connectPromise` + `OnModuleInit` warm-up, 300ms connect timeout, 15s circuit breaker (1 warn on open, 1 info on close) to in-memory fallback, default `TRUST_PROXY=false` in `apps/api/src/main.ts` (`req.ip` only), `@Optional()/@Inject()` DI metadata, unit specs (`apps/api/test/rate-limit.guard.spec.ts` `9/9`), and real-Redis integration specs (`apps/api/test/rate-limit.redis.integration.spec.ts` `4/4`).
    - [x] Standardized `bcryptjs` password hashing to 12 salt rounds across `CryptoService` (`saltRounds = 12`) and `apps/api/src/scripts/seed.ts` (`12`), paired with 32-byte random opaque session tokens hashed with SHA-256 (`AuthService`).
    - [x] Configured ESLint (`eslint` + `typescript-eslint`) minimal ruleset (`eslint.config.mjs`) and `lint` + `test` scripts across all 10 workspaces, fixing `turbo.json` `"test"` dependency graph (`dependsOn: ["build"]`). Verified `pnpm build` (10/10), `pnpm typecheck` (10/10), and `pnpm lint` (17/17 tasks, 0 errors). Note: `apps/web`, `apps/workers`, and `packages/*` `.test.mjs` scripts are structural/export **smoke tests** only and are not counted as domain test coverage.
    - [x] Synchronized `IMPLEMENTATION_STATUS.md`, `DEVELOPMENT_ROADMAP.md`, `FEATURE_CATALOG.md`, and `KNOWN_LIMITATIONS.md` with actual codebase state.
    - [x] Automated API suite verified: **28 test files passed, 311 tests passed** (0 failed, 0 skipped; real PostgreSQL + live Redis + unit + E2E suites) plus 9 workspace smoke test suites passing.
* **Gate 10: RBAC Expansion & Custom Tenant Roles (`P25a-1`)** — Status: **PASSED (Verified on `p25a-1`)**
  - [x] **Schema & Migration (`20261210000000_p25a1_roles_custom_roles`):** Expanded `UserRole` enum with `THERAPIST` and `ACCOUNTANT` (keeping `STUDENT` strictly on `StudentPortalSession` and `SUPER_ADMIN` off `UserRole`/`OrganizationMember` via `User.isSuperAdmin`), created `TenantRole` model, and added `customRoleId` to `OrganizationMember` and `Invitation`.
  - [x] **Permissions & Contracts:** Added `ROLES_MANAGE`, `SECURITY_MFA_POLICY_MANAGE`, `AUDIT_VIEW`, `STUDENT_VIEW_BILLING_ONLY`, `PAYROLL_VIEW`, `PAYROLL_MANAGE`, `BILLING_EXPORT_REPORTS`, `THERAPY_*`, separated `StudentPortalPermissions`, and added `resolveEffectivePermissions` (`@yogaos/permissions`).
  - [x] **Guards & Privacy Enforcement:** `AuthGuard` loads `customRole` per request (`0s` delay) and computes `effectivePermissions`; `RolesGuard` enforces `@RequireRoles`, `@RequirePermission`, and `@RequireAnyPermission`; `StudentsService` strips `hasHealthAlert`/`cautionBadge`/`healthDisclaimer` for `ACCOUNTANT`.
  - [x] **Custom Role Safety & Last-`OWNER` Protection:** `RolesService` + `MembershipsService` enforce privilege-escalation checks, `OWNER` immutability, serializable transactions preventing demoting/suspending/removing the last active `OWNER` (`409 Conflict`), and tenant isolation.
  - [x] **Minimal UI:** Settings (`apps/web/src/app/settings/page.tsx`) supports `THERAPIST` / `ACCOUNTANT` and Custom Role creation, permission editing, deletion, and member assignment.
  - [x] **Verified Tests:** `@yogaos/permissions` (`7/7` unit/smoke passing) + `@yogaos/api` (**29 test files passed, 318 tests passed**, 0 failed, 0 skipped, including real Postgres `test/p25a1-roles-custom-roles.spec.ts` `7/7`).
  - **How to Test P25a-1 Manually:**
    1. Apply migration `pnpm --filter @yogaos/database exec prisma migrate deploy` and run `pnpm db:generate`.
    2. Start API + Web and log in as Studio `OWNER`, navigate to `/settings` -> **Custom Roles** tab, create a custom role (e.g., `Billing Desk` based on `RECEPTIONIST` with `billing:view_financials`), and assign it to a staff member under **Team & Staff**.
    3. Sign in as that staff member in another browser/tab and verify immediate (`0s` delay) access/revocation on permission edits without logging out, and verify `ACCOUNTANT` cannot view health alerts/disclaimers (`403` on health endpoints, redacted student responses).
* **Gate 11: Branch Scoping & Worker Branch Context (`P25a-2`)** — Status: **PASSED (Verified on `p25a-2`)**
  - [x] **Schema & Legacy Backfill Migration (`20261210010000_p25a2_branch_scoping_and_audit_branch`):** Added `OrganizationMember.allBranches` (`@default(true)`), `OrganizationMemberBranch` join table, `Invitation.allBranches`/`allowedBranchIds`, `AuditLog.branchId`, and an idempotent SQL backfill migrating valid non-empty legacy `OrganizationMember.branchScope (Json?)` arrays into `OrganizationMemberBranch` while ignoring invalid/cross-tenant branch IDs (plus clean `prisma migrate diff` verification).
  - [x] **Core Guard, Context & Audit (`AuthGuard`, `BranchScopeGuard`, `TenantContextService`, `AuditService`):** `AuthGuard` loads `branchAccesses` per request and enforces `allBranches: true` for `OWNER`; `BranchScopeGuard` + `@RequireAllBranches()` reject disallowed `?branchId`/body/param branch selectors and restrict org-wide settings (`tax-settings`, `gateways`); `GET /v1/audit-logs` (`@RequirePermission(Permissions.AUDIT_VIEW)`) filters by `AuditLog.branchId` with non-`OWNER`/`allBranches` scope; `MembershipsService` validates branch ownership and prevents branch privilege escalation.
  - [x] **3-Batch Backend Module Scoping:**
    - **Batch 1:** `branches`, `rooms`, `students`, `leads`.
    - **Batch 2:** `classes` (`batches`, `sessions`), `bookings` (`bookings`, `waitlist`, `attendance`), `student-plans` (`plans`, `student-memberships`, `eligibility`, `credit-ledger`).
    - **Batch 3:** `billing` (`invoices`, `payments`, `refunds`, `creditNotes`, `collections-summary`, `reminders`, `renewals`, `tax-settings`, `gateways`), `payroll`, `dashboard`, `conductor`.
  - [x] **Worker Context Isolation (`apps/workers`):** Added `workerContext` (`AsyncLocalStorage`) + `buildWorkerBranchContext` in `apps/workers/src/worker-context.ts` and updated `BillingAutomationWorker` so pending reminders and expired membership sweeps execute per resolved `{ tenantId, branchId }` context without cross-tenant or cross-branch leakage.
  - [x] **Minimal UI & Client (`@yogaos/api-client`, `apps/web`):** Added branch-scope badge and **Branch Access** selector (`All Branches` vs branch checkboxes, disabled on `OWNER`) in `/settings` **Team & Staff Members**, plus **Add Teacher / Staff** and **Invite Staff** modals, and `getAuditLogs` in `@yogaos/api-client`.
  - [x] **Verified Tests & Build:** `pnpm build` (`10/10`), `pnpm typecheck` (`17/17`), `pnpm lint` (`17/17`), `prisma migrate status` (`20 migrations`, schema up to date), `@yogaos/workers` (`2/2`), `@yogaos/permissions` (`7/7`), `@yogaos/api` (**32 test files passed, 330 tests passed**, 0 failed, 0 skipped, including `p25a2-branch-scoping-batch1.spec.ts`, `p25a2-branch-scoping-batch2.spec.ts`, `p25a2-branch-scoping-batch3.spec.ts`).
  - **How to Test P25a-2 Manually:**
    1. Ensure Postgres (`5434`) and Redis (`6380`) are up (`docker compose --env-file .env -f infrastructure/docker/docker-compose.yml up -d`), run `pnpm --filter @yogaos/database exec prisma migrate deploy && pnpm db:generate`.
    2. Sign in as Studio `OWNER`, open `/settings` -> **Team & Staff Members**, click **Branches** on a non-`OWNER` staff account (`MANAGER` / `INSTRUCTOR` / `RECEPTIONIST` / `ACCOUNTANT`), uncheck **All Branches**, and select only Branch A.
    3. Sign in as that staff user in another browser/session and verify `/dashboard`, `/students`, `/classes`, `/bookings`, `/billing`, `/payroll`, and `/conductor` only display Branch A data and reject explicit `?branchId=<branchB>` requests (`403`).
* **Gate 12: Encryption Key Versioning, Login Hardening & Production Secret Guard (`P25c` Option B)** — Status: **PASSED (Verified on `p25c`)**
  - [x] **Schema & Migration (`20261212000000_p25c_key_version_login_hardening`):** Added `StudentHealthDisclaimer.keyVersion Int @default(1)` and `EmailLoginChallenge` (`tokenHash @unique`, `ipAddress`, `userAgent`, `expiresAt`, `consumedAt`) with indexes `[userId, expiresAt]` and `[tokenHash]`. Note: `TherapyCaseNote` / `TherapistAssignment` remain tracked in `P31/P32` per approved Option B.
  - [x] **Encryption `keyVersion` & Startup Secret Guard ([production-secret-guard.ts](file:///d:/setup/Projects/Yoga/yogaos/apps/api/src/common/security/production-secret-guard.ts), [crypto.service.ts](file:///d:/setup/Projects/Yoga/yogaos/apps/api/src/common/services/crypto.service.ts), [reencrypt-health-disclaimers.ts](file:///d:/setup/Projects/Yoga/yogaos/apps/api/src/scripts/reencrypt-health-disclaimers.ts)):** Preserved legacy SHA-256 derivation strictly for `keyVersion = 1` outside production, added 32-byte Base64 & HKDF key ring for `v2+`, enforced fail-fast startup rejection of `.env.example` `JWT_SECRET`, `ENCRYPTION_KEY`, `POSTGRES_PASSWORD`/`DATABASE_URL`, and `REDIS_PASSWORD` in production (`main.ts`), and added CLI script `pnpm --filter @yogaos/api health:reencrypt` (`v1 -> v2+`).
  - [x] **Anti-Victim-Lockout Login Hardening ([login-hardening.service.ts](file:///d:/setup/Projects/Yoga/yogaos/apps/api/src/modules/auth/login-hardening.service.ts), [auth.service.ts](file:///d:/setup/Projects/Yoga/yogaos/apps/api/src/modules/auth/auth.service.ts), [auth.controller.ts](file:///d:/setup/Projects/Yoga/yogaos/apps/api/src/modules/auth/auth.controller.ts)):** Added constant-time dummy bcrypt check on unknown emails (zero enumeration), per-`(account + IP)` temporary lockout (5 wrong tries in 15m -> `429` for that IP only), global spray tracking (15 wrong tries in 30m -> single-use `EmailLoginChallenge` step-up required only for unrecognized IPs while keeping trusted IP logins unaffected), and `POST /v1/auth/login/verify-challenge`.
  - [x] **Verified Tests & Build:** `pnpm build` (`10/10`), `pnpm typecheck` (`17/17`), `pnpm lint` (`17/17`), `prisma migrate status` (`21 migrations`, schema up to date), `@yogaos/api` (**33 test files passed, 333 tests passed**, 0 failed, 0 skipped, including `test/p25c-key-version-login-hardening.spec.ts` `3/3`).
  - **How to Test P25c Manually:**
    1. Start API in dev (`pnpm dev`) — `.env.example` dev secrets work outside production, while `NODE_ENV=production` rejects default `JWT_SECRET`, `ENCRYPTION_KEY`, `POSTGRES_PASSWORD`, `REDIS_PASSWORD`, or `CURRENT_ENCRYPTION_KEY_VERSION < 2`.
    2. Simulate 5 bad logins to `POST /v1/auth/login` from one IP (`429` returned on attempt 6 for that IP only) while signing in cleanly from another trusted IP.
    3. Trigger 15 global failures to see `EMAIL_STEP_UP_REQUIRED` + `challengeToken` returned on an unrecognized IP, consume it via `POST /v1/auth/login/verify-challenge`, and sign in cleanly.

---
*End of Implementation Status & Milestone Tracker — Synced at P25c.*
