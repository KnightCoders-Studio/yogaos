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
