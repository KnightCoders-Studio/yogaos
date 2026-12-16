# YogaOS Studio V3 Development Handoff

## Project and local environment

YogaOS is a multi-tenant yoga studio SaaS. Studio V3 development is on
`feature/yogaos-studio-v3`.

The intended local development database is `yogaos_dev` on PostgreSQL port
`5433`. A separate PostgreSQL instance listens on port `5432`; do not target it
for Studio V3 development or migration work. Keep database credentials and
connection strings in local environment files, never in this document.

## Studio V3 product direction

The Studio & Resources sidebar contains:

- Institute Management
- Asana Library
- Sequences
- Media Library
- Timeline Editor
- Studio Settings

An **Asana** is a reusable mini-sequence/timeline fragment. It may reuse the
existing Practice Activity storage internally and needs folders, thumbnails,
duration, search, duplication, timeline editing, and deep-copy import into
sequences.

The **Media Library** organizes Visuals, Audio / Voiceovers, Functional
Elements, and Supporting Audio in folders, with a unified Insert workflow.
Timeline library panels are Elements, Visuals, and Voiceovers. Timeline tracks
are Visuals, Voiceover, Functional Elements, and Supporting Audio.

The **Sequence Builder** has a Library on the left, Timeline + Preview in the
center, and Tools Inspector on the right. The workspace is resizable and
collapsible, and its layout should persist.

## Smart Auto-Track Placement

Canonical asset-to-track mapping:

| Asset category | Timeline track |
| --- | --- |
| Image / Video / Text | Visuals |
| Script / Voiceover / Generated Speech | Voiceover |
| Timer / Counting / Repetition Loop | Functional Elements |
| Background Music / SFX / Supporting Audio | Supporting Audio |

Assets may be dropped over any timeline row. Semantic category chooses the
canonical track while horizontal drop position preserves the intended time.
This feature has passed manual QA.

## Completed implementation

### Phase 1

- Studio V3 navigation and timeline workspace.
- Responsive/resizable preview and workspace, with canvas formats.
- Asana timeline and Sequence V2 integration.
- Legacy redirects and backward compatibility.

### Phase 2

- Advanced timeline engine with keyframes, transforms, transitions, text
  overlays, track rules, locks, undo/redo, and advanced inspectors.
- Waveform support and visual metadata.
- Advanced effects still need eventual shared rendering integration with
  Conductor V2.

### Phase 3

- Unified Insert workflow and Elements / Visuals / Voiceovers library panels.
- Media Library categories and media folders.
- Timers/counting, repetition loops, and spoken-cue architecture.
- Kokoro TTS and cache integration.
- Supporting-audio synchronization and ducking.
- Persistence work and Smart Auto-Track Placement.

## Database migrations

Relevant additive Studio V3 migrations include:

- `20261228000000_conductor_v2`
- `20261229000000_studio_v3_media_folders`

They were applied to the intended development database `yogaos_dev` on port
`5433`; Prisma migration status was reported up to date. Do not run destructive
database operations as part of this handoff.

## Current verification

Latest reported automated verification:

- Timeline Engine: 29/29 passed.
- Management tests: 6/6 passed.
- Focused API tests: 5/5 passed.
- Management typecheck: passed.
- Prisma schema validation: passed.
- `git diff --check`: passed.

The previous final API build was interrupted by an execution-environment
disconnect. Rerun it during the next development session.

## Manual QA and known Phase 3 bugs

**Passed:** Media folders/file organization, timeline visuals, Smart Auto-Track
Placement, normal audio synchronization, and other previously verified editor
functionality.

**Phase 3 is not complete.** These runtime issues remain:

1. Timer/countdown visuals work, but spoken countdown is silent in browser
   runtime.
2. Repetition/breathing-loop visuals work, but spoken Inhale/Exhale phase cues
   are silent in browser runtime.
3. Timeline Save fails in manual browser QA with
   `Cannot read properties of undefined (reading 'id')`.

Kokoro itself has successfully generated real WAV audio in integration and
direct worker tests. Unless further debugging establishes otherwise, the
remaining speech issue appears to be in the browser/runtime path from generated
or cached cue asset through its URL to HTML audio playback.

## Next immediate task

Before Phase 4, fix and manually verify timer audible speech, repetition-loop
audible speech, Save, and reload persistence. Do not consider Phase 3 complete
until all four pass manual browser QA.

## Later roadmap

**Phase 4:** Unified Asana/Sequence workflows, folders, Save As,
Draft/Published Sequence Library, and legacy cleanup.

**Phase 5:** Batch/day-wise assignment, Conductor integration, shared
advanced-effects rendering, and final verification.

## How to continue

1. Check out `feature/yogaos-studio-v3`.
2. Read this handoff.
3. Inspect the current code and tests rather than rebuilding completed
   features.
4. Fix the three remaining Phase 3 runtime issues first.
5. Manually verify them locally.
6. Only then continue to Phase 4.

## Current Checkpoint — Interrupted Workflow/UI Refactor

**Checkpoint date:** 2026-12-16
**Branch:** `feature/yogaos-studio-v3`
**Previous pushed baseline:** `0c2a607510d0b8c6374d51f5250711100d6fed26`
(`feat: checkpoint YogaOS Studio V3 phases 1-3`). No commits existed after
that baseline when this audit began. The working tree contained the changes
described below; the interrupted task was audited, not continued.

This checkpoint supersedes the older "Next immediate task" and Save status
above where they conflict. The Phase 1–3 history remains useful context.

### Interrupted-task feature audit

| Requested item | Status | Evidence / remaining work |
| --- | --- | --- |
| Compact Sequence editor header | COMPLETE | `SequenceV2Editor` has a compact sticky Back/name/folder/status toolbar, Details disclosure, Undo/Redo above the workspace, and Save / Save As / Publish controls. Preview and timeline are rendered directly below. |
| Remove Import/Export JSON controls | COMPLETE | The normal Sequence editor's timeline toolbar contains no Import JSON, Export JSON, or Reset Workspace controls. |
| Remove standalone Timeline Editor entry | COMPLETE | Navigation no longer links to `/timeline-editor`; that route redirects to `/sequences-v2`. The shared timeline components remain in use. |
| Sequence folder-first workflow | COMPLETE | The Sequences page opens folders before listing items, creates new sequences with the chosen `folderId`, and supports moving sequences. API create/update require a same-tenant `SEQUENCE` folder. |
| Improved New Folder UX | PARTIAL | Sequence and Asana folder creation use dialogs. The timeline library's `+ Folder` action still uses `window.prompt`; the requested UX is not consistent across the workflow. |
| Grouped Insert dropdown | PARTIAL | A compact Insert menu exists for visual assets, text, voiceover assets, timer/counting, repetition, and supporting audio. Image/video, voiceover/script-generated speech, and background music/SFX are not all exposed as the requested distinct grouped options. |
| Legacy Asana Library cleanup | COMPLETE | The old Asana detail/timeline routes redirect to `/asana-library`; the root route renders the new folder-oriented Asana library, and the standalone Timeline Editor navigation is gone. The existing Asana Library navigation now points to this replacement. |
| Save As Sequence | COMPLETE | Save As creates a new draft in a selected Sequence folder with copied timeline data; backend validation enforces the folder association. |
| Save As Asana | PARTIAL | Save As Asana saves an extracted timeline range to a selected Asana folder with name and optional description. Range selection is via numeric millisecond fields, with no explicit visual range selection or separate preview-metadata control. |
| Asana deep-copy import | COMPLETE | `instantiateActivityTimeline` clones the timeline structure with new item/group/keyframe IDs and applies the insertion offset; imported timeline content is not a wrapper around the original. Focused new tests were added but currently fail before exercising the helper because their import list omits the helper names (see verification below). |
| Timeline drag handles | COMPLETE | Timeline items now have explicit labeled drag grips; moving starts only from the grip while the bottom resize area remains separate. |
| Timer TTS/model wiring | PARTIAL | Spoken-cue settings expose language and Kokoro voice selection; API code generates/caches media assets and returns media URLs; editor code loads and schedules audio playback. Browser runtime was not verified for this checkpoint. |
| Timer audible speech | CANNOT VERIFY | Last known manual QA reported silence. The playback path changed, but there is no new browser evidence that countdown speech is audible. |
| Repetition TTS/model wiring | PARTIAL | Phase cue planning, voice settings, generated/cached audio assets, and playback scheduling are implemented. Browser runtime was not verified for this checkpoint. |
| Repetition audible speech | CANNOT VERIFY | Last known manual QA reported silent Inhale/Exhale cues. No new browser evidence confirms audible playback. |
| Save/reload persistence | VERIFIED PASS | The earlier `ApiClient` envelope-unwrapping fix is present in `packages/api-client/src/index.ts`; manual QA before this interrupted task confirmed save persisted after reload. No regression was identified in this audit. |

### Material changes in this checkpoint

- Sequence and Asana folder schema/migration, folder API, and sequence folder
  validation/persistence.
- Folder-first Sequence and Asana library screens, compact Sequence editor
  controls, Save As flows, and legacy-route redirects.
- Timeline range extraction, Asana import-copy behavior, drag grips, and
  spoken functional-cue UI/playback wiring.
- Focused API, route, and timeline-engine tests.
- `packages/api-client/src/index.ts` normalizes the V2 create/update response
  envelope so the editor reads the returned sequence ID consistently.

The new folder migration is named
`20261230000000_studio_v3_sequence_asana_folders`; its timestamp is later than
this checkpoint date and should be checked when ordering future migrations.
Its SQL backfills pre-existing Sequences into an "Imported Sequences" folder,
but does not assign existing PracticeActivity rows to Asana folders. The SQL
also adds `Sequence_tenantId_folderId_idx`, which is not declared in the
current Prisma `Sequence` model. The schema validates, but migration application
and migration-to-schema index parity were not verified in this checkpoint.
Do not assume this new migration has been applied to the development database.

### Verification performed

- Timeline Engine TypeScript build: passed.
- Timeline Engine tests: **30 passed, 2 failed**. The two new tests
  ("Asana range extraction deep-copies and rebases timeline content" and
  "Asana import creates independent item IDs and offsets content to drop
  time") throw `ReferenceError` because `extractTimelineRange` and
  `instantiateActivityTimeline` are not imported in
  `packages/timeline-engine/test/spoken-cues.test.mjs`. Both helpers are
  exported by the package barrel. This is a test-file issue; it was not fixed
  during the checkpoint task.
- Management tests: **7/7 passed**, including canonical route redirects.
- Management typecheck: passed.
- API build: passed.
- Focused API tests: **4/5 passed**. Sequence folder service tests passed.
  The new generated-cue test fails because its `@yogaos/database` mock omits
  the `MediaSourceKind` export used by `TtsService`; the other focused TTS test
  passed. The mock was not changed during the checkpoint task.
- Prisma schema validation: passed.
- `git diff --check`: passed (Git emitted only line-ending conversion warnings).
- No browser QA was run for editor layout, Save As, Asana import, timer speech,
  or repetition speech in this checkpoint.

### Recommended continuation point

1. Add the missing helper imports to `packages/timeline-engine/test/spoken-cues.test.mjs`
   and add `MediaSourceKind` to the focused TTS test mock; rerun the failing
   suites without changing production code unless a new failure demonstrates
   a production defect.
2. Apply/verify the folder migration only against the intended disposable
   YogaOS development database; confirm the timestamp and index parity first.
3. Manually verify Save As Sequence, Save As Asana and imported Asana editing.
   Then reproduce timer and repetition playback in a browser and trace the
   selected voice through generated asset URL to audible playback.
4. Finish the partial Insert menu and folder UX requirements. Treat audible
   speech as unresolved until browser evidence confirms it.
