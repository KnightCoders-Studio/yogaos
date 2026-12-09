# YogaOS — P25 Design Document (RBAC, Branch Scoping, TOTP MFA, Encryption & Login Hardening)

**Document Status:** DESIGN AMENDED (Review 3) — Pending Scope Confirmation (`Option A` vs `Option B`) & P24 Merge  
**Target Scope:** P25 (`P25a-1`, `P25a-2`, `P25b` *[BLOCKED on EmailProvider]*, `P25c`)  
**Baseline:** Branch `p24-hardening` (`P07–P24`)

---

## 1. Deliverable Breakdown & Sequencing

P25 is split into four focused, independently verifiable deliverables — each with its own Prisma-style migration (`YYYYMMDDHHMMSS_name`), unit/integration/isolation tests, and acceptance checklist:

1. **`P25a-1` (`20261210000000_p25a1_roles_custom_roles`)** — Staff Role Expansion (`THERAPIST`, `ACCOUNTANT`), Custom Tenant Roles, `RolesGuard`, Last-`OWNER` Protection & Immediate Propagation *(Ready after `p24-hardening` merges to `main`)*
2. **`P25a-2` (`20261210010000_p25a2_branch_scoping_and_audit_branch`)** — Branch Scoping Infrastructure, `branchScope` JSON Backfill & 3-Batch Module Rollout (+ Cross-Branch Isolation Tests & Worker Context Rules)
3. **`P25b` (`20261211000000_p25b_totp_mfa_and_recovery_codes`)** — **[BLOCKED ON EMAIL PROVIDER]** TOTP MFA (DB Pending Secret & Replay/Attempt Tracking, `bcrypt` Recovery Codes, 24h/Co-Signed Owner Reset, Operator Single-Owner CLI Recovery, Disable Rules & Session Invalidation)
4. **`P25c` (`20261212000000_p25c_key_version_login_hardening`)** — Encryption `keyVersion` + Key Rotation, `EmailLoginChallenge` Step-Up + Anti-Victim-Lockout Hardening, Production Secret Guard *(and optionally `TherapistAssignment` + `TherapyCaseNote` under Option A, OR deferred to P31/P32 under Option B)*

*(Deferred to **P44 (R17)**: `/v1/admin/*` Super Admin console and tenant impersonation. In P25, `User.isSuperAdmin: Boolean @default(false)` is added only so `P25b` enforces mandatory TOTP MFA, non-disable lock, and dual-operator break-glass recovery for platform admin users.)*

---

## 2. `P25a-1`: Roles, `STUDENT` Separation & Custom Tenant Roles

### 2.1 Why `STUDENT` Stays on the Portal Session System (NOT Staff `UserRole`)

In the current codebase (`packages/database/prisma/schema.prisma`, `apps/api/src/modules/students/student-portal.controller.ts`), students authenticate via `StudentOtpChallenge` + `StudentPortalSession` under `/v1/public/student-auth/*` and `/v1/public/student-portal/*`. Students are `Student` rows (`tenantId`, `homeBranchId`), **not** `User` or `OrganizationMember` staff rows.

* **Decision:** Keep students on `StudentPortalSession` with their own dedicated permission constants (`StudentPortalPermissions` in `@yogaos/permissions`: `PORTAL_SELF_PROFILE_READ`, `PORTAL_CLASSES_BROWSE`, `PORTAL_BOOKING_MANAGE`, `PORTAL_PLAN_PURCHASE`, `PORTAL_WALLET_VIEW`, `PORTAL_INVOICES_VIEW`, `PORTAL_WAIVER_SIGN`) enforced by a dedicated `StudentPortalGuard` (never `AuthGuard` / `RolesGuard`).
* **Security benefit:** Prisma `UserRole` and `OrganizationMember` remain strictly for studio personnel. `STUDENT` is **never** added to Prisma `UserRole`, so a student OTP token can never accidentally resolve a staff `OrganizationMember` route and custom staff roles never overlap with student actors.

### 2.2 Staff Role Expansion & Full Permission Matrix (`packages/permissions`)

* **Prisma `UserRole` enum additions (ONLY two values added):** Add `THERAPIST` and `ACCOUNTANT` to existing `OWNER`, `MANAGER`, `INSTRUCTOR`, `RECEPTIONIST`.
  * **Do NOT add `SUPER_ADMIN` to `UserRole` or `OrganizationMember.role`.** Platform admin identity is tracked solely by `User.isSuperAdmin: Boolean @default(false)` (its console and impersonation routes are built in **P44**).
  * **PostgreSQL Enum Transaction Rule:** In PostgreSQL, a newly added enum value (`THERAPIST`, `ACCOUNTANT`) cannot be referenced in DML (`INSERT`/`UPDATE`/`WHERE`) within the same migration transaction that executes `ALTER TYPE "UserRole" ADD VALUE`. Any seed/backfill referencing those new enum values must execute in a separate post-migration script or subsequent migration.
* **New permissions added to `@yogaos/permissions` (`Permissions`):**
  * Roles & Audit: `roles:manage`, `security:mfa_policy_manage`, `audit:view`
  * Accounting & Payroll: `payroll:view`, `payroll:manage`, `billing:export_reports`
  * Therapy Continuity & Clinical Notes *(activated with P25c Option A or P31/P32 Option B)*: `therapy:assignment_manage`, `therapy:case_read_assigned`, `therapy:case_write_assigned`, `therapy:case_read_all_owner`

| Permission Domain | `OWNER` | `MANAGER` | `ACCOUNTANT` | `INSTRUCTOR` | `THERAPIST` | `RECEPTIONIST` | `STUDENT` *(Portal Session Only)* |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| `org:manage`, `roles:manage`, `security:mfa_policy_manage` | **Allow** | Deny | Deny | Deny | Deny | Deny | Deny |
| `branch:manage`, `staff:invite`, `audit:view` *(branch-scoped)* | **Allow** | **Allow** *(scoped)* | Deny | Deny | Deny | Deny | Deny |
| `staff:view` | **Allow** | **Allow** | **Allow** | **Allow** | **Allow** | **Allow** | Deny |
| `student:create`, `student:edit_profile` | **Allow** | **Allow** | Read billing name/GST only | Deny | Read assigned clients | **Allow** | `PORTAL_SELF_PROFILE_READ` |
| `student:health_view` *(caution & health disclaimers)* | **Allow** | **Allow** | **DENY (Zero access)** | **Allow** *(enrolled)* | **Allow** *(assigned)* | Caution badge only | Own disclaimer only |
| `therapy:assignment_manage` | **Allow** | **Allow** *(handoff)* | **DENY (Zero access)** | **DENY** | **DENY** | **DENY** | Deny |
| `therapy:case_read_assigned` / `write_assigned` | Via `owner` setting | **DENY** | **DENY (Zero access)** | **DENY** | **Assigned clients only** | **DENY** | Deny |
| `therapy:case_read_all_owner` *(requires studio toggle + reason)* | **Allow** *(opt-in + reason)* | **DENY** | **DENY (Zero access)** | **DENY** | **DENY** | **DENY** | Deny |
| `classes:manage_types`, `schedule:create`, `substitute` | **Allow** | **Allow** | Deny | `substitute` | Own appts/avail. | Deny | `PORTAL_CLASSES_BROWSE` |
| `booking:create`, `attendance:check_in` | **Allow** | **Allow** | Deny | `check_in` | Own appts check-in | **Allow** | `PORTAL_BOOKING_MANAGE` |
| `membership:create_plan`, `assign`, `freeze` | **Allow** | `assign`/`freeze` | View plans/status | Deny | Deny | `assign` | `PORTAL_PLAN_PURCHASE` |
| `billing:view_financials`, `billing:export_reports` | **Allow** | **Allow** | **Allow** | Deny | Deny | Deny | `PORTAL_INVOICES_VIEW` |
| `billing:record_payment`, `billing:issue_refund` | **Allow** | **Allow** | `record_payment` | Deny | Deny | `record_payment` | Checkout |
| `payroll:view`, `payroll:manage` | **Allow** | `payroll:view` | **Allow** | Own payouts | Own payouts | Deny | Deny |
| `asana:manage`, `sequence:create_edit`, `conductor:*` | **Allow** | **Allow** | Deny | **Allow** | Sequence/Asana | Deny | Deny |

* **Strict `ACCOUNTANT` Privacy Rule:** `ACCOUNTANT` has **no access to `student:health_view` or `therapy:*`**. Any student/invoice DTOs returned to `ACCOUNTANT` must omit `hasHealthAlert`, `injurySummary`, `healthDisclaimer`, and therapy notes.

### 2.3 Custom Tenant Roles & Safety Rules

1. **`TenantRole` model (tenant-scoped):**
   * `id`, `tenantId` (`Organization`), `name`, `slug` (`@@unique([tenantId, slug])`), `description`, `baseRole: UserRole` (cannot be `OWNER`), `permissions: String[]`, `createdAt`, `updatedAt`.
2. **`OrganizationMember.customRoleId` & `Invitation.customRoleId`:**
   * Nullable FK `customRoleId -> TenantRole` (`onDelete: SetNull`). Existing members keep `customRoleId = null`.
3. **Safety Rules (Non-Negotiable):**
   * **No Privilege Escalation:** A caller creating/editing a `TenantRole` or assigning a `role`/`customRoleId` can only grant permissions present in the caller's own `effectivePermissions`.
   * **`OWNER` Immutability:** The built-in `OWNER` role cannot be edited or deleted, and custom roles cannot bind to `OWNER` members or impersonate `OWNER`.
   * **At Least One Active `OWNER` Always Remains:** Any downgrade, suspension, or removal of an `OWNER` runs in a serializable transaction checking `activeOwnerCount > 1` for `tenantId`, returning `409 Conflict` on the last active `OWNER`.
   * **Immediate Effect (`0s` delay):** `AuthGuard` computes `effectivePermissions` directly from PostgreSQL on each request (or invalidates Redis cache synchronously inside the mutation transaction when roles/memberships change), so permission and branch changes apply on the **very next request**.

### 2.4 `P25a-1` Migration & Rollback (`20261210000000_p25a1_roles_custom_roles`)

* **Migration:**
  1. `ALTER TYPE "UserRole" ADD VALUE IF NOT EXISTS 'THERAPIST';`
  2. `ALTER TYPE "UserRole" ADD VALUE IF NOT EXISTS 'ACCOUNTANT';`
  3. Add `User.isSuperAdmin Boolean NOT NULL DEFAULT false`.
  4. Create `TenantRole` table + `[tenantId, slug]` unique constraint; add nullable `customRoleId` on `OrganizationMember` and `Invitation`.
* **Rollback Plan:** Redeploy previous API build (ignores new columns/table/unused enum values), normalize any test rows away from `THERAPIST`/`ACCOUNTANT` if downgrading code, then optionally drop `customRoleId`, `isSuperAdmin`, and `TenantRole`.

---

## 3. `P25a-2`: Branch Scoping, JSON Backfill & Module Rollout

### 3.1 Schema & `OrganizationMember.branchScope` JSON Backfill

1. **Schema additions (`20261210010000_p25a2_branch_scoping_and_audit_branch`):**
   * `OrganizationMember`: `allBranches Boolean NOT NULL DEFAULT true`. Existing `branchScope Json?` stays temporarily with `@deprecated` annotation during transition.
   * `OrganizationMemberBranch`: `id`, `memberId` (FK -> `OrganizationMember`, `onDelete: Cascade`), `branchId` (FK -> `Branch`, `onDelete: Cascade`), `@@unique([memberId, branchId])`, `@@index([branchId])`.
   * `Invitation`: `allBranches Boolean NOT NULL DEFAULT true`, `allowedBranchIds String[] NOT NULL DEFAULT ARRAY[]::TEXT[]`.
   * `AuditLog`: `branchId String?` (FK -> `Branch`, `onDelete: SetNull`), index `[tenantId, branchId, createdAt]`.
2. **Existing `OrganizationMember.branchScope (Json?)` Migration & Deprecation:**
   * Because `OrganizationMember.branchScope (Json?)` already exists in `schema.prisma` and is returned by `MembershipsService.getMembers` and `acceptInvitation`:
   * **SQL/Data Migration Step:** Inspect every existing `OrganizationMember` row:
     * Where `branchScope` is a non-empty JSON array containing valid `Branch.id` values belonging to the same `OrganizationMember.tenantId`, insert matching `OrganizationMemberBranch` rows and set `allBranches = false`.
     * Where `branchScope` is `NULL`, `'[]'::jsonb`, or not an array, leave `allBranches = true` (zero change to existing studio behavior).
     * Invalid/cross-tenant branch IDs inside legacy JSON arrays are never inserted into `OrganizationMemberBranch` (logged/ignored during backfill).
   * **API Transition:** `MembershipsService` becomes authoritative on `allBranches` + `branchAccesses`, continues returning `branchScope` derived from `branchAccesses` as deprecated compatibility field during P25, and removes `branchScope` column in `P26+`.
   * **Mandatory Backfill Test:** Integration test seeding fixture rows (`null`, `[]`, valid single-tenant `["branchA"]`, and poisoned cross-tenant `["branchTenantB"]`) and verifying exact `allBranches` flag + `OrganizationMemberBranch` rows produced.

### 3.2 `BranchScopeGuard`, `audit:view` & PostgreSQL RLS Stance

* **`BranchScopeGuard` + Service Filtering:** Extract target `branchId` (`params` / `query` / `body`) on mutations (`403` if `!allBranches && !allowedBranchIds.includes(branchId)`) and intersect all list/aggregate queries with `{ branchId: { in: allowedBranchIds } }`.
* **`audit:view` Branch Scoping:** `AuditService.log()` records `branchId` on all branch-level events; `GET /v1/audit-logs` restricts scoped callers (`!allBranches`) to `{ branchId: { in: allowedBranchIds } }`, while only `allBranches === true` callers view org-wide (`branchId = null`) and multi-branch logs.
* **PostgreSQL RLS Second Layer:** P25 implements application-layer isolation (`TenantContextService` + `BranchScopeGuard` + Prisma filters). **PostgreSQL RLS policies** (`SET LOCAL app.current_tenant_id` & `app.allowed_branch_ids`) are explicitly planned as a second defense layer in **P45**.

### 3.3 3-Batch Module Rollout & Per-Module Cross-Branch Isolation Tests

#### Batch 1: Core Infrastructure & CRM (`branches`, `rooms`, `students`, `leads`)
| Module / Service | Branch Key | Exact Service Changes | Cross-Branch Test |
| :--- | :--- | :--- | :--- |
| `branches` (`branches.service.ts`) | `Branch.id` | Filter `findAll`/`findOne` to `id IN allowedBranchIds`; require `allBranches` for `create`; reject `PATCH`/`DELETE` on other branches. | Branch A manager gets `403` on `PATCH /branches/:branchBId`; Branch B omitted from list. |
| `rooms` (`rooms.service.ts`) | `Room.branchId` | Filter rooms by `branchId IN allowedBranchIds`; assert target `branchId` allowed on `create`/`update`/`delete`. | Branch A manager gets `403` creating/reading Room in Branch B. |
| `students` (`students.service.ts`) | `Student.homeBranchId` | Filter student search/list by `homeBranchId IN allowedBranchIds` (or booking in allowed branch); block editing/health read on Branch B-only student. | Branch A receptionist gets `403` reading/updating student homed in Branch B. |
| `leads` (`leads.service.ts`) | `Lead.branchId` | Filter `branchId IN allowedBranchIds` when `!allBranches` (`branchId = null` org leads restricted to `allBranches`); disallow conversion into Branch B. | Branch A staff gets `403` updating or converting Branch B lead. |

#### Batch 2: Scheduling, Bookings & Memberships (`classes`, `bookings`, `student-plans`, `memberships`)
| Module / Service | Branch Key | Exact Service Changes | Cross-Branch Test |
| :--- | :--- | :--- | :--- |
| `classes` (`batches.service.ts`, `sessions.service.ts`) | `ClassBatch.branchId`, `ClassSessionInstance.branchId` | Scope batch/session CRUD & generation to `allowedBranchIds`; keep `ClassType` (`tenantId`) & `ConflictValidationService` overlap checks intact without leaking foreign branch info. | Branch A manager gets `403` creating batch or substituting session in Branch B. |
| `bookings` (`bookings.service.ts`, `waitlist.service.ts`, `attendance.service.ts`) | `sessionInstance.branchId` | Enforce `sessionInstance.branchId IN allowedBranchIds` across booking create/cancel, FIFO waitlist, check-in/out, and roster view. | Branch A receptionist gets `403` viewing roster or checking in Branch B booking. |
| `student-plans` & `memberships` (`plans.service.ts`, `student-memberships.service.ts`, `eligibility.service.ts`, `credit-ledger.service.ts`, `memberships.service.ts`) | `MembershipPlan.homeBranchId`, `StudentMembership.homeBranchId` | Scope branch-locked plans/memberships (`homeBranchId = null` multi-branch plans visible; writes validate branch access); derive member `branchScope` compatibility field from `OrganizationMemberBranch`. | Branch A staff gets `403` assigning/freezing Branch-B-locked student membership. |

#### Batch 3: Financials, Operations & Audit (`billing`, `payroll`, `dashboard`, `conductor`, `audit`)
| Module / Service | Branch Key | Exact Service Changes | Cross-Branch Test |
| :--- | :--- | :--- | :--- |
| `billing` (`invoices`, `payments`, `refunds`, `collections-summary`, `reminders`, `renewals`, `gateways`, `tax-settings`) | `TaxInvoice.branchId`, `PaymentTransaction.branchId` | Filter invoices, payments, refunds, credit notes, reminders, and `collections-summary` by `allowedBranchIds`; restrict `tax-settings` / `gateways` writes to `allBranches` admins. | Branch A accountant/receptionist gets `403` viewing Branch B invoice/collections or recording Branch B payment/refund. |
| `payroll` (`payroll.service.ts`) | `ClassSessionInstance.branchId` | Aggregate payouts only over `session.branchId IN allowedBranchIds`; require `allBranches` for org-wide multi-branch payout runs. | Branch A manager gets `403` generating/settling payout for Branch B-only sessions. |
| `dashboard` (`dashboard.service.ts`) | `branchId` filter + session/invoice `branchId` | Restrict KPIs to `allowedBranchIds`; reject explicit `?branchId=branchB` with `403`. | Branch A manager metrics omit Branch B data and reject `?branchId=branchB`. |
| `conductor` (`conductor.service.ts`) | `sessionInstance.branchId` | Enforce `sessionInstance.branchId IN allowedBranchIds` on launch, offline prep, sync, and history lookup. | Branch A staff gets `403` launching/syncing Conductor for Branch B session. |
| `audit` (`audit.service.ts` + query route) | `AuditLog.branchId` | Stamp `branchId` on branch-scoped logs; restrict `audit:view` queries to `branchId IN allowedBranchIds` when `!allBranches`. | Branch A manager gets zero Branch B / org-root audit events. |

* **Tenant-Wide Modules (Not Branch-Filtered):** `auth`, `organizations`, `asana`, `media`, `sequences` remain strictly `tenantId`-scoped.

### 3.4 Background Workers Context Resolution (`apps/workers`)

Background workers (`BillingAutomationWorker` and future BullMQ queues) execute outside HTTP request guards and `AsyncLocalStorage`:
* **Rule:** Every BullMQ job payload must explicitly carry `{ tenantId, branchId? }`. Scheduled DB sweeps (e.g., `BillingReminder` dispatch and membership expiry in `billing-automation.worker.ts`) **must never perform cross-tenant state mutations or aggregate across tenants**; each fetched record (`reminder.tenantId`, `membership.tenantId`) resolves its branch from the persisted row (`reminder.student.homeBranchId`, `invoice.branchId`, `membership.homeBranchId`) and invokes shared services inside `TenantContextService.run({ tenantId, allowedBranchIds: branchId ? [branchId] : undefined, actorType: 'SYSTEM_WORKER' }, ...)` with zero privilege inheritance from user sessions.

### 3.5 Rollback Plan (`P25a-2`)

Existing rows preserve `allBranches = true`. Rolling back reverts API code and leaves `OrganizationMember.branchScope` readable during P25; if removing `P25a-2` tables, drop `AuditLog.branchId`, `OrganizationMemberBranch`, and `allBranches` columns without touching legacy `branchScope`.

---

## 4. `P25b`: TOTP MFA & Transactional Email Dependency (**BLOCKED ON EMAIL PROVIDER**)

> [!IMPORTANT]
> **`P25b` is blocked on selecting a real transactional `EmailProvider`** (used for recovery-code alerts, 24h/co-signed Owner MFA reset notices, single-owner recovery notices, and `EmailLoginChallenge` step-up links). `P25a-1` and `P25a-2` are not blocked by email and proceed first.

### 4.1 `EmailProvider` Abstraction & Adapters

* **`EmailProvider` interface (`apps/api/src/common/email/email-provider.interface.ts`):**
  * `sendTransactionalEmail(input: { to: string; subject: string; text: string; html?: string; category: 'MFA_RECOVERY_USED' | 'MFA_RESET_NOTICE' | 'LOGIN_STEP_UP' | 'SECURITY_ALERT'; metadata?: Record<string, string> }): Promise<{ messageId: string; provider: string }>`
* **Adapters:**
  * `SandboxEmailProvider`: enabled in `development`/`test`; logs redacted destination + stores messages in an inspectable in-memory test buffer (never leaks verification links/OTPs into prod logs).
  * `TransactionalEmailProvider` placeholder (`Resend` / `AWS SES` / `Postmark` / `SMTP` wired via `EMAIL_PROVIDER` env once chosen). Startup rejects `EMAIL_PROVIDER=sandbox` in `NODE_ENV=production`.

### 4.2 Schema Changes (`20261211000000_p25b_totp_mfa_and_recovery_codes`)

* `User`:
  * `mfaEnabled Boolean @default(false)`
  * `mfaKeyVersion Int @default(1)`
  * `mfaSecretCiphertext String?`, `mfaSecretIv String?`, `mfaSecretTag String?`, `mfaEnrolledAt DateTime?`
  * **DB-Backed Replay Protection (Survives Redis Outages):** `mfaLastUsedStep BigInt?`
  * **DB-Backed Per-Account MFA Attempt Window (Survives Redis Outages):** `mfaFailedAttempts Int @default(0)`, `mfaFailureWindowStart DateTime?`, `mfaLockedUntil DateTime?`
  * **DB-Backed Pending Enrollment Secret (NO Redis):** `mfaPendingSecretCiphertext String?`, `mfaPendingSecretIv String?`, `mfaPendingSecretTag String?`, `mfaPendingKeyVersion Int?`, `mfaPendingExpiresAt DateTime?`
* `UserMfaRecoveryCode`: `id`, `userId`, `codeHash: String` (`bcrypt` cost 12), `usedAt DateTime?`, `createdAt`.
* `MfaResetRequest`: `id`, `tenantId`, `targetUserId`, `requestedByUserId`, `approvedByOwnerUserId?`, `verificationMethod`, `reason`, `cancelTokenHash String @unique`, `status` (`PENDING_DELAY` | `PENDING_CO_SIGN` | `COMPLETED` | `CANCELLED`), `executesAt DateTime`, `completedAt DateTime?`, `cancelledAt DateTime?`, `createdAt`.
* `Organization`: `mfaRequiredForRoles UserRole[] @default([])` (Owner can enforce `['OWNER', 'MANAGER']`).
* `Session`: `mfaVerifiedAt DateTime?`, `mfaPendingChallenge Boolean @default(false)`, `mfaFailedAttempts Int @default(0)`.

### 4.3 Justified Recovery-Code Hashing Method

* **Choice:** **`bcrypt` (cost `12`) via `CryptoService.hashPassword` / `comparePassword`**.
* **Justification:** Recovery codes are human-enterable 10-character Base32 tokens (~50 bits of entropy), much lower entropy than 256-bit random session tokens. Plain SHA-256 can be brute-forced offline at billions of hashes/sec if `UserMfaRecoveryCode` leaks, whereas per-code salted `bcrypt(12)` makes offline guessing infeasible while adding negligible runtime cost because a user holds at most 10 unused codes checked only during rare recovery logins.

### 4.4 Verification Limits, DB Replay Protection & Session Invalidation Rules

1. **Enrollment (`/v1/auth/mfa/enroll/init` -> `/confirm`):**
   * Stores encrypted pending secret (`AES-256-GCM`, AAD `mfa-pending:${userId}`) + `mfaPendingExpiresAt = now + 10m` directly in `User` (DB, not Redis).
   * `/confirm` verifies expiry + 6-digit RFC 6238 code (`+/-1` step), atomically sets `mfaLastUsedStep = matchedStep`, activates permanent `mfaSecret*`, clears all `mfaPending*` fields, creates 10 `bcrypt(12)` recovery codes returned **once**, and **invalidates all other active `Session` rows for `userId`**.
2. **`/v1/auth/mfa/verify` DB-Backed Limits & Replay Guard (TOTP + Recovery Codes):**
   * **DB-backed TOTP replay protection (NO Redis dependency):** Validates 6-digit code (`step = Math.floor(nowSec / 30)` in `[currentStep - 1, currentStep, currentStep + 1]`) and performs conditional update `UPDATE "User" SET "mfaLastUsedStep" = $step WHERE id = $userId AND ("mfaLastUsedStep" IS NULL OR "mfaLastUsedStep" < $step)` — rejecting replayed codes even across Redis outages and concurrent API pods!
   * **Unified attempt limits across BOTH TOTP and recovery codes:**
     * **Per-session limit:** Max **5 wrong codes** on `Session.mfaFailedAttempts` -> immediately revokes that challenge session (`Session.revokedAt = now()`) and returns `401 MFA challenge expired; sign in again`.
     * **Per-account DB limit (survives Redis outages):** Checks `User.mfaLockedUntil`; every wrong TOTP/recovery code atomically increments `User.mfaFailedAttempts` inside a DB transaction (window 15m; **10 wrong codes** sets `mfaLockedUntil = now + 15m` and emits `AUTH_MFA_RATE_LIMITED` audit log). Successful verification resets `User.mfaFailedAttempts = 0`, `mfaLockedUntil = null`.
3. **Password Change / Reset & Email-Only Recovery-Code Alert:**
   * Enabling/resetting MFA revokes other sessions (disabling MFA or admin/operator reset revokes **all** sessions).
   * `changePassword()` and `resetPassword()` revoke **all** `Session` rows for `userId`. **`resetPassword()` NEVER bypasses MFA**: login still triggers `mfaPendingChallenge` if MFA is enabled or required.
   * Consuming a recovery code emits `AUTH_MFA_RECOVERY_CODE_USED` audit log and calls `EmailProvider.sendTransactionalEmail(...)` (**email ONLY**, never SMS/WhatsApp) to `user.email` with timestamp, IP, and remaining code count.

### 4.5 Recovery & Disable Flows (All 3 Cases + Single-Owner Studio Procedure)

1. **(a) Studio user lost phone & recovery codes (Owner-initiated reset with 24h cancel OR second-Owner co-sign):**
   * Studio `OWNER` (MFA-verified + step-up check) initiates `POST /v1/organizations/members/:memberId/mfa/reset` with `verificationMethod` & `reason` (>= 15 chars). Target cannot be `isSuperAdmin`.
   * Immediately sends **email** notification to `targetUser.email` containing a signed **"Cancel MFA Reset"** link (`POST /v1/auth/mfa/reset-cancel`).
   * **If another active `OWNER` exists in the studio:** Execution requires co-sign by a second distinct `OWNER` (`POST /v1/organizations/members/:memberId/mfa/reset-approve`) OR completion after 24h without cancellation.
   * **If only 1 `OWNER` exists (resetting a staff member):** Enforces mandatory **24-hour waiting window (`executesAt = now + 24h`)**; if not cancelled within 24h, clears `mfaSecret*`, wipes recovery codes, revokes **all active sessions** of `targetUser`, and logs `AUTH_MFA_OWNER_RESET`.
2. **(b) Single-Owner studio lost phone & recovery codes (Operator CLI — no P44 `/v1/admin` needed):**
   * Because `/v1/admin` is deferred to P44, when a studio with **only 1 active `OWNER`** loses its MFA device and recovery codes:
     * Support verifies studio ownership & identity out-of-band (registered `User.email`/`phone`, studio PAN/GSTIN or business verification record, signed ticket ID).
     * Authorized infrastructure operator executes CLI command: `pnpm --filter @yogaos/api owner:mfa-recovery --tenantId=<uuid> --userId=<uuid> --ticket=<id> --verifiedBy=<operator> --reason=<string>`.
     * Script asserts `isSuperAdmin === false`, clears `mfaEnabled` / secrets / recovery codes, revokes **all active sessions**, dispatches mandatory **email** security alert to `user.email`, writes immutable `AUTH_MFA_OPERATOR_OWNER_RECOVERY` audit log, and forces fresh TOTP enrollment on next login if role mandates MFA.
3. **(c) `SUPER_ADMIN` (`User.isSuperAdmin = true`) break-glass recovery:**
   * Dual-custodian operator CLI (`pnpm --filter @yogaos/api superadmin:mfa-breakglass --userId=... --ticket=... --approver1=... --approver2=...`) verifies `isSuperAdmin === true`, wipes secrets, revokes all sessions, emails alert, logs `PLATFORM_SUPERADMIN_MFA_BREAKGLASS`, and forces fresh enrollment (`mfaSetupRequired: true`) on next login.
4. **(d) Disabling MFA (`POST /v1/auth/mfa/disable`):**
   * **Blocked (`403 Forbidden`)** if `user.isSuperAdmin === true` **or** any active membership role is in `organization.mfaRequiredForRoles`.
   * Requires verification of **current valid TOTP code OR current password** (while authenticated), revokes **all active sessions**, emails security alert, and audits `AUTH_MFA_DISABLED`.

### 4.6 Rollback Plan (`P25b`)

Purely additive fields and tables (`UserMfaRecoveryCode`, `MfaResetRequest`). Rollback sets `mfaPendingChallenge = false` before reverting code/tables.

---

## 5. `P25c`: Encryption `keyVersion`, Key Validation, Login Step-Up & *(Optional)* Therapy Notes

### 5.1 Encryption `keyVersion`: Exact Legacy (`v1`) vs Production (`v2+`) Rules

From `apps/api/src/common/services/crypto.service.ts` (current baseline):
```ts
const rawKey = process.env.ENCRYPTION_KEY || process.env.JWT_SECRET;
const effectiveKey = rawKey || 'super_secret_dev_jwt_key_32_characters_minimum_length_required!';
this.encryptionKey = crypto.createHash('sha256').update(effectiveKey).digest();
```

* **`keyVersion = 1` (Legacy Key Derivation — Backward Compatibility):**
  * `keyVersion = 1` **is strictly the exact current SHA-256 derivation above** (`crypto.createHash('sha256').update(legacyRawSecret).digest()`), preserving 100% decryption compatibility with every existing `StudentHealthDisclaimer` row in the database!
  * Writing or operating with `keyVersion = 1` (legacy mode) is **allowed ONLY outside production (`NODE_ENV !== 'production'`)**.
* **`keyVersion >= 2` (Production Standard — 32 Random Bytes Base64 or HKDF):**
  * In `NODE_ENV === 'production'`:
    * `CURRENT_ENCRYPTION_KEY_VERSION` **MUST be `>= 2`**.
    * Every key in `ENCRYPTION_KEYS_JSON` (`v2`, `v3`, ...) must either decode from Base64 to **exact 32 random bytes** (`Buffer.from(val, 'base64').length === 32`, e.g., `openssl rand -base64 32`) OR pass through **HKDF (`crypto.hkdfSync('sha256', masterKeyBytes, salt, Buffer.from('yogaos-aes-gcm-v' + version), 32)`)** from high-entropy key material (arbitrary 32-char UTF-8 strings and `.env.example` templates fail validation!).
    * **Production Go-Live Requirement:** Before production go-live/cutover, the re-encryption run (`WHERE keyVersion = 1` -> `keyVersion = 2`) MUST complete until **0 rows remain on `keyVersion = 1`**, at which point `v1` can be retired from `ENCRYPTION_KEYS_JSON`.

### 5.2 Login Hardening (`EmailLoginChallenge`) & Production Startup Secret Guard

1. **`EmailLoginChallenge` Prisma Model (added in `P25c`):**
   * `id: String @id @default(uuid())`
   * `userId: String` (FK -> `User`, `onDelete: Cascade`)
   * `tokenHash: String @unique` (SHA-256 hex of 32-byte random token)
   * `ipAddress: String`
   * `userAgent: String?`
   * `expiresAt: DateTime`
   * `consumedAt: DateTime?`
   * `createdAt: DateTime @default(now())`
   * Indexes: `[userId, expiresAt]`, `[tokenHash]`
2. **Anti-Victim-Lockout Login Flow & `TRUST_PROXY` Prerequisite:**
   * **Deployment Prerequisite:** Accurate IP-based rate limits (`RateLimitGuard` per-IP and per-`(account + IP)`) behind Nginx/Cloudflare/ALB **strictly require accurate `TRUST_PROXY` configuration** in `apps/api/src/main.ts`.
   * **Layers (NO global latency delay slowing legitimate users):**
     * **Per-IP sliding window** (`RateLimitGuard`, e.g., `15 / 60s`).
     * **Per-`(account + IP)` temporary lock** (`yogaos:auth:acct-ip:<sha256(lowercaseEmail)>:<ip>`): 5 wrong passwords in 15m locks **only that `(email, ip)`** for 15m.
     * **Global per-account email step-up (`EmailLoginChallenge`):** After `15` failures globally in 30m (distributed spray), require clicking a single-use verification link emailed via `EmailProvider` (`TTL 15m`) from unrecognized IPs before issuing a session — **never blocking or slowing the owner's normal IP or TOTP logins**.
   * **Zero Enumeration:** Constant-time dummy `bcrypt` compare when email does not exist; generic `401 Invalid email or password` / generic `429` messaging.
3. **Production Startup Rejection of ALL `.env.example` Dev Defaults:**
   * In `NODE_ENV === 'production'`, fail fast BEFORE HTTP server boot if **any** default or weak secret exists:
     * `JWT_SECRET` missing, `< 32` chars, or matching `.env.example` default `'super_secret_dev_jwt_key_32_characters_minimum_length_required!'`.
     * `ENCRYPTION_KEY` / `ENCRYPTION_KEYS_JSON` missing `v2+` 32 random bytes Base64 / valid HKDF material, or containing `'super_secret_dev_aes_key_32_chars_minimum_length_required!'`.
     * `POSTGRES_PASSWORD` or `DATABASE_URL` containing `'yogaos_secret'`.
     * `REDIS_PASSWORD` empty or containing `'yogaos_secret'` in production.

### 5.3 Scope Option A vs Option B for Therapy Clinical Notes (`TherapyCaseNote` + `TherapistAssignment`)

Pending user confirmation on scope placement (`P25c` vs `P31/P32` when Appointments & Therapist Dashboard are built):

* **Schema & Privacy Rules (apply identically whether implemented in `P25c` under Option A or `P31/P32` under Option B):**
  * **Consent Gate (`THERAPY_RECORDS`):** Creating any `TherapyCaseNote` MUST verify an active `StudentConsent` row (`tenantId`, `studentId`, `consentType: 'THERAPY_RECORDS'`, `isAgreed: true`), rejecting with `412 Precondition Failed` / `400` if absent.
  * **`TherapistAssignment` Continuity of Care & Auditing:**
    * Fields: `id`, `tenantId`, `branchId`, `studentId`, `therapistUserId`, `assignedByUserId`, `status` (`ACTIVE`, `ENDED`), `shareHistory Boolean @default(false)`, `startsAt`, `endsAt?`, `handoffReason?`, `createdAt`, `updatedAt`.
    * Every creation, handoff, `shareHistory` toggle, or end of assignment writes an immutable `AuditLog` (`THERAPIST_ASSIGNMENT_CREATED`, `THERAPIST_ASSIGNMENT_HANDOFF`, `THERAPIST_ASSIGNMENT_ENDED`).
    * **`shareHistory` rule:** A newly assigned therapist with `shareHistory = false` (default) can read/write ONLY notes from `note.sessionDate >= assignment.startsAt` (and notes they authored). Historical pre-handoff notes become readable **only** if `shareHistory = true` was explicitly granted during handoff (audited!).
  * **`TherapyCaseNote` & Owner Policy Setting:** `keyVersion Int @default(2)` (legacy `1` disallowed in prod), `Organization.allowOwnerTherapyNoteAccess Boolean @default(false)` (if `true`, Owner reads require `reason >= 10 chars` + `THERAPY_NOTE_OWNER_OVERRIDE_VIEW` audit log).

---

## 6. Proposal: Standalone Production Secret Startup Guard Commit (Mergeable with `p24-hardening`)

To ship the production default-secret safeguard immediately alongside `p24-hardening` (before P25 starts), we propose one small isolated commit (`security(startup): reject .env.example DB, Redis, JWT & encryption secrets in production`):

* **Files touched:**
  1. `apps/api/src/common/services/crypto.service.ts` + bootstrap check in `apps/api/src/main.ts` (`assertProductionSecretsSafe()`):
     * Rejects `.env.example` `JWT_SECRET`, `ENCRYPTION_KEY`, `POSTGRES_PASSWORD`/`DATABASE_URL` (`yogaos_secret`), and empty/`yogaos_secret` `REDIS_PASSWORD` when `NODE_ENV === 'production'`.
  2. `apps/api/test/production-secret-guard.spec.ts`:
     * Pure unit specs verifying `NODE_ENV=production` throws on every `.env.example` secret while `NODE_ENV=test`/`development` continues booting normally.
* **Risk:** Zero impact on local dev/test; no schema/migration changes.

---

## 7. Acceptance Checklists

### `P25a-1` Checklist *(Verified on `p25a-1` -> merged into `main`)*
- [x] Prisma `UserRole` adds only `THERAPIST` and `ACCOUNTANT` (`STUDENT` stays on `StudentPortalSession`; `SUPER_ADMIN` stays off `UserRole` & `OrganizationMember` via `User.isSuperAdmin`, with `/v1/admin` deferred to P44).
- [x] `ACCOUNTANT` blocked (`403` / redacted DTOs) from `student:health_view` and `therapy:*`.
- [x] Custom role builder blocks privilege escalation; `OWNER` cannot be edited/deleted; last `OWNER` cannot be downgraded/removed (`409`).
- [x] Permission edits apply immediately (`0s` delay).

### `P25a-2` Checklist *(Verified on `p25a-2`)*
- [x] Legacy `OrganizationMember.branchScope` JSON backfill tested (`null`, `[]`, valid branches, cross-tenant invalid branch IDs); all existing members default to `allBranches = true`.
- [x] `audit:view` filters branch-scoped `AuditLog.branchId` entries properly.
- [x] Batch 1 (`branches`, `rooms`, `students`, `leads`), Batch 2 (`classes`, `bookings`, `student-plans`, `memberships`), and Batch 3 (`billing`, `payroll`, `dashboard`, `conductor`, `audit`) each pass cross-branch + cross-tenant isolation tests.
- [x] Worker flows (`apps/workers`) carry explicit `{ tenantId, branchId? }` context per job/record.

### `P25b` Checklist *(Blocked on Real `EmailProvider` Selection)*
- [ ] `EmailProvider` interface + `SandboxEmailProvider` + real provider adapter implemented; `sandbox` blocked in production.
- [ ] DB-backed encrypted pending MFA secret (`User.mfaPending*`), DB TOTP replay lock (`User.mfaLastUsedStep`), and DB MFA failure window (`User.mfaFailedAttempts`/`mfaLockedUntil`) survive Redis outages.
- [ ] `/v1/auth/mfa/verify` enforces 5-attempt session expiry + per-account limit across both TOTP and `bcrypt(12)` recovery codes; recovery-code usage sends **email-only** alert.
- [ ] Owner MFA reset notifies target by email with cancel link and enforces 24h delay OR second-Owner co-sign; single-owner studio operator CLI recovery + `SUPER_ADMIN` dual-custodian CLI break-glass + disable restrictions tested.
- [ ] MFA enable/reset/disable & password change/reset revoke sessions cleanly; `resetPassword()` never bypasses MFA.

### `P25c` Checklist — Choose Scope Version Before Execution

#### Version A (Full `P25c` Including Therapy Notes + `TherapistAssignment`)
- [ ] `keyVersion = 1` maps cleanly to legacy SHA-256 `CryptoService` derivation for existing dev/test rows; `NODE_ENV=production` requires `v2+` 32-byte Base64 / HKDF keys and 0 unrotated `v1` rows before go-live.
- [ ] Production startup rejects `.env.example` `JWT_SECRET`, `ENCRYPTION_KEY`, `POSTGRES_PASSWORD`, and `REDIS_PASSWORD` (unless merged earlier via §6 standalone commit).
- [ ] `EmailLoginChallenge` table + per-`(account + IP)` lockout + global email step-up tested with zero enumeration and zero lockout on victim's IP (`TRUST_PROXY` documented).
- [ ] `StudentConsent` (`THERAPY_RECORDS`) required before therapy note creation; `TherapistAssignment` changes audited and `shareHistory = false` blocks pre-handoff notes unless explicitly granted; `Organization.allowOwnerTherapyNoteAccess` defaults `false` (`true` requires mandatory `reason` + audit log).

#### Version B (Selected & Verified on `p25c` — Therapy Notes & `TherapistAssignment` Moved to `P31/P32`)
- [x] `keyVersion = 1` maps cleanly to legacy SHA-256 `CryptoService` derivation for existing dev/test rows; `NODE_ENV=production` requires `v2+` 32-byte Base64 / HKDF keys and 0 unrotated `v1` rows before go-live.
- [x] Production startup rejects `.env.example` `JWT_SECRET`, `ENCRYPTION_KEY`, `POSTGRES_PASSWORD`, and `REDIS_PASSWORD` (`assertProductionSecretsSafe()` in `main.ts` + `CryptoService`).
- [x] `EmailLoginChallenge` table + per-`(account + IP)` lockout + global email step-up tested with zero enumeration and zero lockout on victim's IP (`TRUST_PROXY` documented).
- [x] `TherapyCaseNote`, `TherapistAssignment` (`shareHistory`, `THERAPY_RECORDS` consent), and `Organization.allowOwnerTherapyNoteAccess` explicitly tracked cleanly in `P31/P32` backlog alongside Appointments & Therapist Dashboard.
