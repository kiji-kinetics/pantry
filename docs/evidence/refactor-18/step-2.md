# Refactor 18 — Step 2 evidence

Date: 2026-12-04.
Branch: `refactor-18`, from `dev` at `250fb99e2`.
Runtime bundle (unchanged): `902a0c6ac8c09f91b51080fe96f6aaff594db6daa7e44dcbbdaa456875d74ced`.
Execution bundle: `8a927b1ee83c…` before, `0d7b611557dc…` after.

All runs were on one Mac. No time in this file is a reference measurement.

## 1. One cell phase (F1)

`CellState` held the phase of a cell in six fields: `hold`, `attempt` with its
`lifecycle`, `prepared`, `pending`, and the slot and checkpoint beside them. The
types allowed a settled hold with an attempt, and an unresolved hold with no
attempt. Now `CellState` is `id`, `slot`, `committed` and `phase`, and
`CellPhase` has seven phases:

| Phase        | Values                     | Stored `hold` | Stored `attempt.lifecycle` |
| ------------ | -------------------------- | ------------- | -------------------------- |
| `idle`       | prepared candidates        | `evolving`    | no attempt                 |
| `held`       | the hold, candidates       | `settled`     | no attempt                 |
| `dispatched` | the attempt                | `evolving`    | `dispatched`               |
| `started`    | the attempt                | `evolving`    | `running`                  |
| `running`    | the attempt                | `evolving`    | `running`                  |
| `ended`      | the attempt, its end       | `evolving`    | `completed` or `failed`    |
| `faulted`    | the attempt, failure, time | `unresolved`  | `failed`                   |

A save, an opened save, the host reply `state` and the host view keep the stored
shape (D3 (a)). `openSaved` reads each stored cell into its phase to check it,
refuses a stored cell that makes no phase, and returns the document as it was
hashed. The Portal sends an opened save to a worker again, and the worker hashes
it again, so an opened save cannot hold the phases. `runFromStored` gives the run
in memory. A stored running attempt reads as `running`: `started` exists only in
a live run.

The first journey run on this code showed that rule: `live-appliance-move` sent
an opened save to `begin` and got `snapshot_differs`, and two journeys failed in
`checkArtifactIndex` on a stored state. Both are fixed in the code, not in the
journeys. Two calls in `oven-financier` passed a stored state to `executionView`;
they now call `runFromStored` first.

### 1.1 The old write sites and their events

`cellStep(cell, event)` in `cell-phase.ts` is the one function that changes a
cell. The engine calls it through `stepCell`, which throws only for an engine
fault: the engine checks the evidence before it names an event.

| Old write site                                   | Old write                                      | Event and phase change                       |
| ------------------------------------------------ | ---------------------------------------------- | -------------------------------------------- |
| `engine.ts` `dispatchNative`                     | `attempt` with lifecycle `dispatched`          | `dispatched`: idle → dispatched              |
| `engine.ts` `settleTerminal`, completed          | `attempt` to null                              | `settled`: ended → idle                      |
| `engine.ts` `settleTerminal`, failed             | `hold` to `unresolved`                         | `settled`: ended → faulted                   |
| `engine-physics.ts` `acceptStart`                | lifecycle to `running`                         | `started`: dispatched → started or running   |
| `engine-physics.ts` `acceptSegment`              | `committed`, attempt steps and segments        | `segment`: started or running → running      |
| `engine-physics.ts` `acceptTerminal`             | lifecycle to `completed` or `failed`           | `terminal`: started or running → ended       |
| `engine-physics.ts` `acceptRest`                 | `committed`                                    | `rested`: idle → idle, faulted → faulted     |
| `engine-physics.ts` `acceptRest`, with a hold    | `committed` and `hold` to `settled`            | `rested` with a hold: idle → held            |
| `engine-physics.ts` `supplyBoundary`             | `prepared` to the candidate                    | `boundary-prepared`: idle or held            |
| `engine-physics.ts` `continueRun`                | `prepared` to empty, running to a continuation | `continued`: running → dispatched            |
| `engine-carriers.ts` `wake`                      | `hold` to `evolving`, boundary and held time   | `woke`: held → idle                          |
| `engine-carriers.ts` `commitBoundary`            | slot, checkpoint, `prepared` to empty          | `boundary-committed`: idle → idle            |
| `engine-recovery.ts` `beginRecovery`             | `hold` to `evolving`, a recovery attempt       | `dispatched`: faulted → dispatched           |
| `engine-recovery.ts` `removeRecoveredCarrier`    | slot to inactive                               | `carrier-removed`: started, running or ended |
| `engine-recovery.ts` `settleRecovery`, failed    | `hold` to `unresolved`                         | `settled`: ended → faulted                   |
| `engine-recovery.ts` `settleRecovery`, completed | `attempt` to null                              | `settled`: ended → idle                      |

`startRun` makes each cell `idle`. The save makes a copy of a started cell with
`loadedCell` (section 2); the live run keeps its cell.

## 2. The save after a start (F2, the rest)

Step 1 refused a save in the state between a `start` and the first segment, and a
run that stopped at its limit there could not be saved. The controller loads the
operation at `start`, and the first segment names the checkpoint from before the
start (`cell.rs`, `start_operation`). A restored cell names its restored
checkpoint as the predecessor of its next segment (`cell.rs`, `restore`).

So the save takes the controller's export of a `started` cell: the same step with
the operation loaded. The saved cell reads as `running` from that checkpoint. The
live run keeps the checkpoint from before the start, so its first segment still
matches. No extra export runs after each start, and no Rust file changed.

The journey `verify-pause-after-start-journey.mjs` (CI set `ci-1`) checks it:

| Case                                       | Result                                                     |
| ------------------------------------------ | ---------------------------------------------------------- |
| Pause right after start 1, at 14.0 s       | Taken at once; saved, opened, ended as the reference run   |
| Pause right after start 2, at 159.0 s      | Taken at once; saved, opened, ended as the reference run   |
| Pause right after start 3, at 334.0 s      | Taken at once; saved, opened, ended as the reference run   |
| Stop at the event limit 33, after start 1  | Saved; opened with the operation restored inside the world |
| Stop at the event limit 163, after start 2 | Saved; opened with the operation restored inside the world |

"Ended as the reference run" means equal event histories and equal final states,
cell checkpoints included, against a run with no pause (completed at 414.5 s).

On `dev` (step 1) the same journey fails at "a pause right after a start is taken
at once": step 1 refused that pause with `boundary_unsettled`.

## 3. The `reserved` states (F5, the rest)

Removed, because no code makes them: the task state `reserved`, the allocation
`reserved` and the event `task-reserved`, with their readers, the invariant
branches, a type fixture, the Portal labels in English and Japanese, the task span
phase and its two CSS rules.

The resource history keeps two numbers, always 0: `reservedUnitSeconds` and the
capacity bucket `reserved`. The Portal reads the views of older execution bundles
with its own reader, which checks the exact keys, and those bundles send them.

A related fault: a past observation looked for `task-reserved` to find when a
changeover task appeared. Nothing emits that event, so an observation never showed
a changeover. It now uses the changeover's `task-started` event, because a
changeover task exists from its start.

## 4. What stays

- The adapters keep their own attempt records: the native adapter mirrors the Rust
  controller, the recorded executor plays its summary, and the result cache counts
  computed advances. The engine checks each reply against the phase and refuses a
  reply that differs. Step 21 can pass the phase to the adapters.
- The stored shape of a cell, the digests of a save, the host protocol version,
  the checkpoint schema and the event kinds that code emits.
- D2: before the release, the read-only count of production saves also covers a
  task or an allocation `reserved` and a stored cell that makes no phase. No code
  writes them, so the expected count is zero.

## 5. Checks

- `tsrs --noEmit` passes for `packages/production-simulation` (both projects),
  `apps/portal` and `workers/platform`.
- `pnpm lint:source`, `pnpm lint:appliance-registry`, the journey index check and
  `git diff --check` pass.
- `build-execution-bundle.mjs --check` says the pinned execution bundle
  `0d7b611557dc…` is current. `check-physics-bundle` passes: the bundle went to R2
  with `node scripts/repo-binaries.mjs upload` on 2026-12-04.
- Two changed files fail Prettier on `dev` too
  (`recipe-workflow-graph.css`, `runs/oven-live-physics.ts`). The change keeps
  their lines as they are.

## 6. Journeys

All runs used the final step 2 code and the execution bundle `0d7b611557dc…`.
Each journey passed.

| Set                             | Journeys | Result |     Time |
| ------------------------------- | -------: | ------ | -------: |
| Wasm, native and engine         |       31 | passed | 21.8 min |
| Portal browser, on a dev server |        9 | passed |  5.2 min |

- Wasm, native and engine: `two-cell`, `batch-cycles`, `oven-wasm`,
  `spanner-oven-wasm`, `oven-engine`, `financier`, `schedule-layout`,
  `native-financier`, `oven-financier`, `recovery-wasm`, `bakery-shift`,
  `black-sesame`, `financier-cold-handling`, `ginger-tea`, `idle-contacts`,
  `live-appliance-move`, `playback-fidelity`, `recurring-logistics`,
  `artifact-handoff`, `retained-case`, `workflow-branch`, `workflow-findings`,
  `canvas-appliance-report`, `recorded-schedule-execution`, `engine-cell`,
  `recurring-recovery`, `recurring-recovery-reference`,
  `recurring-recovery-verify`, `host-programs`, `comparison-matches-run` and
  `pause-after-start`. The index records their times.
- Portal browser: `scene-host-browser`, `engine-cell-browser`,
  `financier-browser`, `financier-browser-artifact`, `oven-financier-browser`,
  `oven-engine-browser`, `oven-engine-browser-artifact`,
  `batch-recovery-browser` and `two-cell-workspace-browser`. The last one pauses
  a two-cell run with the Pause button, saves it, opens the save and continues it.
- The two-cell and fault journeys give the same results as before: `two-cell`
  compares a continued run with an uninterrupted one, and `engine-cell`,
  `recovery-wasm`, `recurring-recovery` and `oven-financier` refuse each changed
  save as before.

Changes to journeys: `engine-cell` reads cells in the stored shape and reads the
run of an opened save with `runFromStored`. Five fault journeys forge a changed
save from a stored state with `storedDocument`. `oven-financier` reads the run
with `runFromStored` before `executionView`. In these journeys no assertion
changed.

Not run: the journeys that need Python, the other browser journeys, the set
`kitchen-long`, and the Platform E2E suite. The change touches no Platform file.
