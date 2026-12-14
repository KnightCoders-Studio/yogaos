# V8 membership timetable patch

Apply over V8 with the Membership Tracking Patch (the two changed existing source files include that patch's versions). Back up your local files first. Copy the contents into the project root, preserving paths. No database migration, dependency change, payment replay, or data rewrite is needed.

## Behavior
- Student > My Memberships now displays the linked active batch's recurring timetable and up to 60 actual class sessions over the next seven days within membership validity, in the institute timezone.
- Schedule queries use account-linked student and tenant records, membership snapshot batch and branch scope, active batch/branch status, and exclude YTTC batches. Frozen/expired/cancelled memberships do not show active sessions. No join tokens or meeting links are returned.
- Booked, Full, and Booking required are distinct. Scheduled sessions are not automatically reserved by this display; existing booking eligibility, credit and capacity checks still apply.
- Studio Unlimited plans with no fixed batch show upcoming general classes across the allowed branches. A fixed timetable requires a Monthly Course Package linked to a batch. Existing memberships use their saved batch snapshot; editing a plan does not retroactively assign a batch to paid memberships.
- Use My booked classes to attend; Browse & book classes opens the existing studio booking screen (which has its own list limit). No new auto-booking or retroactive entitlement changes are made.

## Admin setup
1. Management > Classes & Batches: create/activate the correct regular batch, choose days, start/end time, instructor, branch, room and delivery mode.
2. Open batch details and verify Generated Session Instances. Use Generate Next 30 Days when sessions are missing (respect existing scheduling conflicts).
3. For future fixed-time packages, Management > Membership Plans: choose Monthly Course Package (COURSE_PACKAGE), select the batch and configure validity/pricing. Existing auto-enrollment handles eligible generated sessions, subject to capacity; Studio Unlimited is a flexible pass. Do not collect fees a second time for an existing paid membership. If it has no batch snapshot and a fixed slot was promised, reconcile with management before any authorized membership reassignment.
4. Refresh the student's My Memberships section and check schedule/booking state. Never infer attendance from a schedule or a purchase.

## Verify
From PowerShell in project root, with existing environment settings:
```
pnpm --filter @yogaos/api build
pnpm --filter @yogaos/academy exec eslint src --quiet
pnpm --filter @yogaos/academy exec tsc --noEmit
pnpm build --concurrency=1
node --experimental-strip-types --test scripts/verify-*.mjs
pnpm dev
```
All 75 targeted checks (including 5 new checks) passed in the source environment; changed TypeScript files passed syntax/transpilation checks. Full dependency-resolved build, actual PostgreSQL query and browser tests have not been run. The patch is based on the delivered V8 membership patch, not unseen local modifications.
