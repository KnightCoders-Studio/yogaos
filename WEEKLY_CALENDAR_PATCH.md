# V8 cumulative student weekly schedule and membership patch

Apply to the V8 Razorpay & Courses release (including earlier payment/membership/schedule patches). Stop dev servers. Back up affected files; copy the ZIP's root folders into the existing project. It includes earlier tracking patches plus the new weekly calendar changes. No migration, seed or dependency changes. Preserve .env files and data.

## Run

In the project root PowerShell terminal, keep your working database and Redis configuration. In this installation DATABASE_URL uses localhost:15433 and Redis uses port 16380.

```powershell
$env:NODE_OPTIONS = "--max-old-space-size=4096"
pnpm --filter @yogaos/api build
pnpm --filter @yogaos/academy exec eslint src --quiet
pnpm --filter @yogaos/academy exec tsc --noEmit
pnpm build --concurrency=1
node --experimental-strip-types --test scripts/verify-*.mjs
pnpm dev
```

## Verify

1. As student visit `/student`. Weekly calendar is above payment history, not hidden inside pricing. Current and next week use institute-local dates, Monday to Sunday. Refresh to see management changes. The student portal `/portal?section=classes` also has a confirmed-bookings week view.
2. On management `Classes & Batches`, ensure purchased package links to active recurring batch, e.g. Monday–Saturday 08:00–09:00. Generate sessions covering the next two weeks. A timetable-only entry is not a published session or a confirmed booking; the calendar does not generate sessions or reserve seats. If no batch snapshot is linked to the paid membership, staff must reconcile it rather than silently changing paid records. Flexible passes show eligible published sessions; they do not reserve a seat automatically.
3. Confirm green Booked entries, full/cancelled statuses, and correct local dates; open the relevant studio class list to attend or book. Actual joining still requires a valid booking/pass. Confirm cancelled sessions are not replaced with a planned entry. Current/next week API is capped at 250 sessions per membership and studio list at 250; large timetables may require pagination in a later release.
4. New plans and invoices are time-based only (COURSE_PACKAGE or TIME_UNLIMITED); new manual assignments of legacy credit plans also blocked. Student wallet UI/navigation removed. Existing credit balances, ledger, existing outstanding legacy invoices and entitlements remain intact. Management retains historical credit records and legacy controls for reconciliation; existing paid limited passes still follow their original limits. No silent conversion to unlimited access. New time-based bookings don't deduct numeric credits. A complete legacy-credit retirement requires a separately approved migration and financial reconciliation.
5. Test membership validity, branch/batch scope, capacity, expiry, cancellation, freeze, and direct API access. Test a separate YTTC account and career applicant for role isolation. No actual database, browser or payment integration tests were run here.

Source tests: 80 checks (includes source-wiring checks, not live integration). The old wallet-navigation assertion was updated to require the new calendar and absence of wallet link. Full dependency-resolved typecheck/build not run here; local build is required. This patch is based on last delivered source plus earlier patches, not unseen local changes.
