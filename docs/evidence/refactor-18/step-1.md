# Refactor 18 — Step 1 evidence

Date: 2026-12-03.
Branch: `refactor-18`, from `dev` at `b3d9624ce`.
Runtime bundle (unchanged): `902a0c6ac8c09f91b51080fe96f6aaff594db6daa7e44dcbbdaa456875d74ced`.
Execution bundle: `d73db1380c4f…` before, `8a927b1ee83c…` after.

The owner accepted the recommendation of each decision (D1 to D6) on 2026-12-03.
All runs were on one Mac. No time in this file is a reference measurement.

## 1. The scene frame (F14)

A Node probe makes a `SceneController` with a loader that waits. It mounts the
scene with the language `en`, sends an update with `ja` before the loader
resolves, releases the loader, and sends the same `ja` frame again, as the next
React update does.

| Code   | Frame of the build | Updates after the build | The scene shows |
| ------ | ------------------ | ----------------------- | --------------- |
| `dev`  | `en`               | none                    | `en` (wrong)    |
| Step 1 | `ja`               | none                    | `ja`            |

On `dev`, the second update is equal to the last frame, so the controller drops
it, and the scene keeps the frame of the mount. The probe is not a committed
test: it tests one class with a fake loader.

In the Portal preview (`workflow-preview.html`), the scene loads with no console
error, and a change of the label detail reaches the loaded scene.

## 2. The settled rule (F2)

### 2.1 What the review expected, and what a probe found

The review expected a run that stops with a cell ahead of the run time, and a save
of it that does not open. A probe stopped the two-cell scenario at six event
limits (40, 80, 120, 160, 200 and 260 events), saved it and opened the save in a
new host.

| Event limit | Cells at the run time | Save on `dev`        | Opens |
| ----------- | --------------------- | -------------------- | ----- |
| 40          | 1 of 2, 1 behind      | saved                | yes   |
| 80          | 2 of 2                | `checkpoint_differs` | —     |
| 120         | 0 of 2, 2 behind      | saved                | yes   |
| 160         | 2 of 2                | `checkpoint_differs` | —     |
| 200         | 0 of 2, 2 behind      | saved                | yes   |
| 260         | 1 of 2, 1 behind      | saved                | yes   |

No cell was ahead, and each save that was written opened. The expected fault did
not occur. A cell behind the run time has a settled hold, which the rule allows.

The two refusals have one cause. A log of the cell commands at the limit of 80
shows a `start` to `cold-cell-1` as the last command before the stop. The
controller loads the operation at `start`, so its checkpoint changes. The engine
keeps the checkpoint from before the start, because the first segment of an
operation names that checkpoint as its predecessor (`cell.rs`, `start_operation`).
Between a `start` and the first segment, the engine has no checkpoint of the real
state, and `save` finds that the export differs.

### 2.2 The same state through a pause

The Portal pause loop (`pauseExecution` in `oven-workspace.tsx`) drives one turn,
pauses, and drives one more turn when the pause is refused. A second probe drove
the two-cell scenario one turn at a time, paused right after the first, the
second and the third `start`, saved and opened the save.

| Start | `dev`: pause     | `dev`: save          | Step 1: pause            | Step 1: save and open        |
| ----- | ---------------- | -------------------- | ------------------------ | ---------------------------- |
| 1     | accepted at once | `checkpoint_differs` | refused once, then taken | saved, opened, drove 8 turns |
| 2     | accepted at once | `checkpoint_differs` | refused once, then taken | saved, opened, drove 8 turns |
| 3     | accepted at once | `checkpoint_differs` | refused once, then taken | saved, opened, drove 8 turns |

### 2.3 The change

`packages/production-simulation/src/cell-settled.ts` holds the one rule. A cell is
settled at a time when no boundary change is prepared, when it is at that time or a
settled hold keeps one state through it, and when an operation that started has
an accepted segment. A continuation is settled at its start, because it starts
inside a restored world. Pause, recovery, the invariant of a loaded state and
`save` use the rule. A `save` in an unsettled state refuses with
`boundary_unsettled` and the cell id.

The new journey `verify-pause-after-start-journey.mjs` (CI set `ci-1`) pauses
right after three starts as the Portal does, saves, opens the save in a new host
and drives on. On `dev` it fails at "the pause waits for the first segment of the
started operation". On step 1 it passes.

### 2.4 What stays

A run that stops at its event limit or its horizon right after a `start` cannot
be saved. The probe at the limits of 80 and 160 now refuses with
`boundary_unsettled` and the cell id, in place of `checkpoint_differs`. Step 2
makes the start an explicit cell phase with its own checkpoint.

## 3. States that nothing makes (F5)

Removed, with their readers, view branches and type fixtures:

- the run status `pause-requested`, and its branches in four Portal files, in
  English and Japanese;
- the attempt states `pause-requested`, `paused` and `aborted`;
- the run document `evidence`;
- the types `Preview`, `PhysicsOutput` and `PendingProgress`, and the artifact role
  `pending-checkpoint`.

`CellState.pending` is the type `null`. The key stays, so that a saved run keeps
its shape and its digest (D3).

Kept for step 2: the task state `reserved`, the allocation `reserved` and the event
`task-reserved`. Nothing makes them either, but six Portal files, a CSS phase, two
view readers and a column of resource history read them.

Before the release, D2 asks for one read-only count of the saved runs in
production that hold a removed value. No code makes these values, and a save
with a `pending-checkpoint` or an attempt in a removed state could not be
written, so the expected count is zero. The count is not read yet.

## 4. Checks

- `tsrs --noEmit` passes for `packages/production-simulation` (both projects),
  `apps/portal` and `workers/platform`.
- `pnpm lint:source`, `pnpm lint:appliance-registry` and the journey index check
  pass.
- `node scripts/check-physics-bundle.mjs` needs the new execution bundle in R2.
  It passes when the bundle is uploaded with `node scripts/repo-binaries.mjs
upload`.
- The journeys of section 5 ran on the step 1 code with the new execution bundle.

## 5. Journeys

All runs used the step 1 code and the new execution bundle. Each journey passed.

| Set                             | Journeys | Result |     Time |
| ------------------------------- | -------: | ------ | -------: |
| Wasm and engine only            |       24 | passed | 18.1 min |
| Native and Wasm engines         |        7 | passed |  3.4 min |
| Portal browser, on a dev server |        3 | passed |  3.5 min |

- Wasm and engine only: `two-cell`, `batch-cycles`, `oven-wasm`,
  `spanner-oven-wasm`, `oven-engine`, `financier`, `schedule-layout`,
  `native-financier`, `oven-financier`, `recovery-wasm`, `bakery-shift`,
  `black-sesame`, `financier-cold-handling`, `ginger-tea`, `idle-contacts`,
  `live-appliance-move`, `playback-fidelity`, `artifact-handoff`, `retained-case`,
  `workflow-branch`, `workflow-findings`, `canvas-appliance-report`,
  `recorded-schedule-execution`, and the slow stress journey
  `recurring-logistics` (538 s), which the runner ran as a prerequisite.
- Native and Wasm engines: `engine-cell`, `recurring-recovery`,
  `recurring-recovery-reference`, `recurring-recovery-verify`, `host-programs`,
  `comparison-matches-run`, `pause-after-start`. The index records their times.
- Portal browser: `engine-cell-browser`, `scene-host-browser` and
  `two-cell-workspace-browser`. The last one pauses a two-cell run with the Pause
  button, saves it, opens the save and continues it.

Not run: the journeys that need Python, the other browser journeys of the CI sets,
the set `kitchen-long`, and the Platform E2E suite. The change touches no Platform
file.
