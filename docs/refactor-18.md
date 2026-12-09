# Refactor 18 — Kitchen simulation: explicit state machines, one scene lifecycle, fewer copies

Date: 2026-12-03.
Status: implemented and released. The owner accepted the recommendation of
each decision (D1 to D6) on 2026-12-03. Every step is done and in production.
Production runs steps 1 to 4, 5A, 7, 8, 9, 15, 17 and 22 since the release of
2026-12-05 11:37 UTC (`dev` at `0bbb726b1`), and step 5B
([step 5B](evidence/refactor-18/step-5b.md)) since the release of 2026-12-05
15:03 UTC (`dev` at `27c797261`) ([step 9](evidence/refactor-18/step-9.md),
[step 17](evidence/refactor-18/step-17.md),
[step 22](evidence/refactor-18/step-22.md)). Steps 6, 10, 11 to 14, 16 and 18
to 21 run in production since the release of 2026-12-06 (`dev` at
`568874eba`, a Platform deploy with no D1 change)
([step 6](evidence/refactor-18/step-6.md),
[step 10](evidence/refactor-18/step-10.md),
[step 11](evidence/refactor-18/step-11.md),
[step 12](evidence/refactor-18/step-12.md),
[step 13](evidence/refactor-18/step-13.md),
[step 14](evidence/refactor-18/step-14.md),
[step 16](evidence/refactor-18/step-16.md),
[step 18](evidence/refactor-18/step-18.md),
[step 19](evidence/refactor-18/step-19.md),
[step 20](evidence/refactor-18/step-20.md),
[step 21](evidence/refactor-18/step-21.md)). The Rust steps 11 to 13 run in
the new browser runtime `68daa49e` and execution bundle `7f350ff5`, which are
in R2; the execution bundle `9341f01e` of step 21 was never needed. The
read-only production count of D2 is 0 (2026-12-06), and D7 has no save to
measure yet (the count was 0 again on 2026-12-09). The lifecycle rule of D4 is
on the archive bucket since the same release: R2 removes each object under `bakery-run-prepared/` and
`bakery-run-artifacts/` 7 days after its upload. The
[order](#order) of the
other steps was revised on 2026-12-04. The owner chose B for D8 on 2026-12-04
after the [D8 sizing](refactor-18-d8-sizing.md): the floor shift moves to the
engine (step 22), and the robot rehearsal stays on the planner. D7 is open;
step 19 keeps the copy of D4, which is its default.

The findings come from a read-only review of the simulation code on `dev` at
`357d76781`: the TypeScript engine, the Rust MuJoCo crate, the Simulator page, the
recipe views and the server side of a run. Five reviews read the code. Line numbers
are those of that commit.

- **Checked** means that the lines were read a second time for this plan.
- A finding with no mark was read by one review.
- No code ran, and no journey reproduced a fault. Each fault comes from a read of
  the code.

[Refactor 16](refactor-16.md) changed how the physics system is built, loaded and
run. This refactor follows it. It changes how the code holds state. It changes no
recipe, no schedule and no physics result, except in the places that
[Behavior changes](#behavior-changes) lists.

## The system today

| Folder                                         | Lines  | Role                                                          |
| ---------------------------------------------- | ------ | ------------------------------------------------------------- |
| `packages/bakery-model`                        | 12,700 | Contracts and parsers. It imports no engine code.             |
| `packages/production-simulation`               | 73,000 | The TypeScript engine. It plans a run as discrete events.     |
| `packages/bakery-workflow`                     | 1,900  | Converts a canvas workflow to an engine scenario and back.    |
| `crates/bakery-native`                         | 30,000 | Rust. It runs MuJoCo 4.0.0, as a native binary and as Wasm.   |
| `areas/kitchen/ui/features/workflow-simulator` | 68,000 | The Simulator page: floor plan, timeline and three.js bakery. |
| `areas/kitchen/ui/features/production-run`     | 62,000 | The recipe scenes, the engine run page and the worker client. |
| `areas/kitchen/server`                         | 37,000 | Saved runs, agent tools, server runs and surface commands.    |
| `scripts/bakery-mujoco`                        | 98,000 | Python model builders. Refactor 16 step 16 owns this folder.  |

One run goes through these steps:

1. A recipe compiler or the workflow canvas makes a `CompiledScenario`.
2. `admitScenario` checks it and gives it a digest (`admission.ts`).
3. `startRun` and `advanceRun` plan events until a cell needs physics, an
   `ExecutionNeed` (`engine.ts`, `physics.ts`).
4. `driveRun` sends the need to an adapter (`host.ts`). The adapter sends one JSON
   command to the Rust `Host` (`native/cell-adapter.ts`, `host.rs`).
5. Rust steps MuJoCo and answers with a recording segment and a checkpoint.
6. The engine accepts the evidence and continues. The views and the results are
   read-only projections of the run state.
7. The browser runs steps 3 to 6 in a Web Worker (`execution-worker.ts`). The server
   runs them for the agent (`schedule-run-handlers.ts`).
8. three.js plays the recording. Playback time is in a store outside React.

## The house pattern

The code already has a good pattern for state. This refactor applies it to the
places that do not use it.

- **A state is one union.** Each variant holds only the values that exist in that
  state. Examples: `TaskState`, `BatchState` and `ResourcePosition`
  (`state.ts:138-356`), `HoldState` and `CarrierSlot` (`physics.ts:230-248`),
  `PhysicsSceneLife` (`spatial/physics-scene-host.ts:28-58`), `WorkspaceRunSaveStatus`
  (`simulator-state.ts:151-218`).
- **One function owns the transitions.** It returns a `Result`, and a switch ends
  with `assertNever`. Examples: `activateSlot` and `admitSegment`
  (`physics.ts:446-503`), the playback session (`simulator/playback-state.ts:104-240`).
- **Rust uses an enum with data and one function that assigns it.** Examples:
  `Stage` and `conclude` (`program.rs:170-284`), the pour-over `Phase` with one
  assignment (`pour_over_control.rs:374-412, 967`), `OvenState`
  (`appliance_thermal.rs:11-19`).
- **A server record uses a machine definition.** Example:
  `areas/kitchen/server/bakes/bake-proposal.machine.ts`.

An implicit state machine is a lifecycle that the code holds in another form: some
booleans, some nullable fields, a string that many functions set, or a rule that
has several copies.

## Why

Each finding has a number, and each step names the findings that it closes.

**Engine (TypeScript)**

- **F1. The phase of a cell is spread over six fields.** Checked. `CellState` holds
  `slot`, `committed.boundary`, `pending`, `hold`, `attempt.lifecycle` and
  `prepared` (`state.ts:362-382`). Four files change them (`engine.ts`,
  `engine-physics.ts`, `engine-carriers.ts`, `engine-recovery.ts`). The types
  permit a settled hold with a running attempt, and an unresolved hold with no
  attempt. `state-invariants.ts:573-623` refuses neither. Three more modules keep
  their own copy of the attempt (`native/cell-adapter.ts:515-521`,
  `recorded-execution.ts:720-738`, `native/result-cache.ts:77-85`).
- **F2. The rule "each cell is at the run time" has three copies, and `save` uses
  none.** Checked. The copies are `engine-commands.ts:87-94`,
  `engine-recovery.ts:65-72` and `state-invariants.ts:582-587`. `save` checks only
  the run status (`execution-host.ts:717-727`). The review expected a save that
  `openSaved` refuses (`saved-run.ts:285`). A probe in step 1 did not find one.
  It found a different fault: no copy of the rule knows the state between a
  `start` and the first segment of an operation. The controller loads the
  operation at `start`, and the engine keeps the checkpoint from before it. A
  pause in that state was accepted, and the save after it failed with
  `checkpoint_differs`. The Portal pause loop drives one turn at a time, so it can
  stop in that state.
- **F3. The host session is two variables and a queue.** `live` and `faulted`
  (`execution-host.ts:441-442`) with `pending` and `acknowledged` (`:261-284`). A
  faulted host refuses `dispose`, because the fault test comes first (`:756`, then
  `:805`). Checked. A failed `begin` leaves its opened cells. Only the browser
  client makes the calls serial.
- **F4. `recovery-failed` has no exit.** Checked. `recoveryRefusal` accepts only
  `recovery-required` (`engine-recovery.ts:39`). The reservation, the held claim
  and the worker stay, and the run can only end blocked.
- **F5. The run status has writes in five files, and the unions hold states that
  nothing makes.** `pause-requested` (`state.ts:413`), the task and allocation
  state `reserved` with the event `task-reserved`, `CellState.pending` (always
  null), the attempt lifecycles `pause-requested`, `paused` and `aborted`, the
  `RunDocument` variant `evidence`, and the types `Preview` and `PhysicsOutput`.
  Step 1 removed all of them except `reserved` and `task-reserved`. Those reach six
  Portal files, a CSS phase, two view readers and a column of resource history, so
  step 2 removes them with the task phases.

**Engine (Rust)**

- **F6. The robot cell lifecycle is four fields.** Checked. `held`,
  `grip_disabled`, `resting` and `running` (`cell.rs:589-603`), with
  `Live.prepared` in the host. Two faults follow:
  - A refused `prepare` on a busy cell restores the cell with segment number 0
    (`host.rs:390-394`). The comment at `host.rs:444-446` says that a refused
    command leaves its cell unchanged.
  - `advance` takes the running operation out of the cell (`cell.rs:1149`). If
    `finish` fails after that (`cell.rs:1380-1449`), the operation is lost.
- **F7. A transfer selects behaviour by the name of its phase.** Checked. `Phase`
  has `name: &'static str` (`transfer.rs:530-536`). The control loop compares the
  name with `"lift"`, `"transfer"`, `"settled"`, `"recovery_settled"` and
  `"human_handling"` (`transfer.rs:1653-1802`). A renamed phase loses its rule with
  no compile error.
- **F8. The gantry cell derives its phase from elapsed time and from a label.**
  The oven receipt fires on `starts_with("Oven: Baking")` (`gantry_cell.rs:454`).
  Checked. `Advance` has no rollback, and a restore checks no agreement of its
  fields (`gantry_cell.rs:286-308`).
- **F9. The appliance lab has two hands.** `hand`, `held_part` and
  `attachment_holds` (`appliance_run.rs:351-360`) and a second hand in `Vessel`
  (`appliances.rs:523-526`). The types permit that both hold.
- **F10. The espresso cell has two tables of step thresholds.** `advance`
  (`espresso_cell.rs:271-312`) and `restore` (`:527-531`) each hold one. If they
  drift, a restore accepts another timeline.
- **F11. The pour-over controller keeps three fields beside its phase.**
  `carrying`, `grip` and `clock_zero` (`pour_over_control.rs:477-494`). `Drain`
  uses `clock_zero.unwrap_or(step)` (`:947`), so a missing clock never times out.

**Simulator page**

- **F12. The browser run job lives in five places.** `browserJob` in the reducer,
  two fields of the route (`route.tsx:278-279`), `BrowserProductionRun.active`,
  `EngineJobs.active`, and `importing` in the recording view. One fact needs five
  guards (`route.tsx:2384-2405`). After Run and before the first progress message,
  the job is idle in one place and running in another. Run then does nothing and no
  Stop shows.
- **F13. The production session is eight flags and nullable fields, changed by a
  partial patch.** Checked. `reading`, `openingDefinition`, `savingDefinition`,
  `pending`, `rehearsalReview`, `replacement`, `preview` and `layout`
  (`production-session.ts:91-115`). Each caller sends a
  `Partial<ProductionSession>` (`simulator-state.ts:249-252`). `reading` can stay
  true with no operation, and Run and navigation then refuse. The rule "the session
  is busy" has five copies.
- **F14. A scene update during the scene import is lost.** Checked. `mount` gives
  `attach` the frame of the mount (`scene-controller.ts:59`). An `update` during
  the import sets only `last` (`:73-77`). `attach` builds the scene from the old
  frame (`:107-114`), and the next equal `update` returns early.
- **F15. The scene status has four copies.** The controller, `sceneMounted` in the
  production workspace, `session.scene` and a copy in the recording view. After
  `disposeScene`, `session.scene` stays "ready".
- **F16. The view mode needs three calls in sequence.** `workspace.kind`, the shell
  state, the recipe and menu fields of the production workspace, and `ovenVisible`
  in the route.
- **F17. An undo entry is a closure.** The entries stay after the route unmounts
  (`simulator-history-store.ts:265-282`). An undo restores `run` and `scenario`
  raw, so `draftRevision` decreases, and the agent uses that number as a token.
- **F18. The reducer answers "applied" before a floor-plan command runs.** The
  change and a second check run later and can answer "rejected"
  (`bakery-surface-commit.ts:419-496`, `route.tsx:1090-1377`).

**Recipe views and the run page**

- **F19. A confirmed agent control can be dropped with no message.** Checked. The
  guard before the control reads the status of the engine view
  (`persistent-production-surface.ts:335-350`). The function that applies it reads
  the session of the page and returns if it is not `settled`
  (`oven-workspace.tsx:1459-1460, 1480`). `confirm` clears the proposal before it
  calls `apply` (`persistent-production-surface.ts:311-314`).
- **F20. The run status of a recipe has four implementations.** The shared
  `RecipePlayback` (`shared/playback-controller.ts`), siphon, café shift and pastry
  bench. The layout takes `status: string`. After a failure on the pastry bench,
  the page can hold a new recipe with the old run, and the agent then reads both.
- **F21. A job that times out keeps its worker.** Checked. `expired` passes a
  `JobFailed`, and `fail` ends the worker only for another error
  (`engine-jobs.ts:310-326`). A hung worker stays, and later jobs queue behind it.
- **F22. An agent proposal on the page has no expiry transition.** `closed`,
  `pending` and `preparing` (`persistent-production-surface.ts:64-70`). An expired
  proposal stays until a person discards it, and each new proposal is refused.
- **F23. An appliance fault is a record in React state.** A restore with no fault
  makes a record (`oven-workspace.tsx:709-740`). The engine did not confirm it.
- **F24. Eleven scenes each hold a lifecycle.** Some apply a frame only when
  ready, and some always. Some dispose the loaded models after a dispose during
  the load, and some do not.
- **F25. The replay state comes from the text of a notice**
  (`saved-run-continuation.ts:98-117`). Another notice or another language hides
  the banner.

**Recipes**

- **F26. Six recipe playback models have no end state.** Checked. Each model
  derives the phase from time limits at each call (`recipes/latte/model.ts:194-625`).
  `stepBatch` stops at an outcome but does not keep it (`:178-187`). A failed run
  that a caller steps again can report "completed". The same pattern is in
  `financier-bake`, `financier-batter`, `financier-pack`, `ginger-tea` and
  `black-sesame`. `recipes/cafe-shift/model.ts` already keeps its outcome.
- **F27. The vitrine demand is a module store in the engine package.** Checked.
  `activeVitrineRushPreset` and its maps are module variables
  (`recipes/bakery/vitrine-demand.ts:360-381`), and the module reads storage when
  it loads (`:451`). `vitrineStockAt` uses the store as a default parameter
  (`vitrine-stock.ts:26-33`), so one run can give two results. Refactor 16 step
  15A closed this class for the layout only.
- **F28. The appliance attempt chain is three parallel maps.** Checked.
  `continuations`, `checkpoints` and `checkpointDigests`
  (`appliance-execution.ts:1187-1194`). With `continueOnRejection`, a rejected
  attempt still goes to `finalizeApplianceAttempt` (`:1553-1573`), and later tasks
  continue from it.
- **F29. A production workcell permits an attempt and a handoff that do not
  agree.** Three runtime checks refuse it (`production-workcells.ts:706-709`,
  `schedule.ts:963-967`, `production-material.ts:362-367`).
- **F30. Four booleans act as the staffing mode of the bakery shift**
  (`bakery-shift.ts:412-422`).

**Server**

- **F31. The state of a saved run is the presence of R2 keys.** None, prepared,
  staged, published (`control/routes/bakery-run-artifacts.ts`). A save that a
  person abandons leaves its staged objects. A published run reads its artifacts
  under the person who saved it (`:294-313`). The 15-minute limit of an agent
  approval is in a route file.
- **F32. A surface effect changes state at six SQL sites.** One of them tests the
  value `'pending'`, which is not in the type (`actors/bakery-surface-effect.ts:74-75,
1277`). Checked.

**Structure**

- **F33. Two planners exist.** The schedule planner (`recipes/bakery/schedule.ts`)
  and the engine. The financier has three definitions. The Simulator page runs on
  the schedule planner. Refactor 16 deferred its removal, and this plan keeps that.
  A measurement on 2026-12-04 corrected its size. The engine route refuses a batch
  of more than one tray, a planned successor, a handling fault and the rehearsal
  procedure (`financier-native.ts:22-27`). On the Simulator page the engine runs
  only the oven recipe view. The shift workspace, the timeline, the inspector, the
  equipment lanes, the results, the vitrine, the robot rehearsal, the browser
  production run and the agent's run commands run only on the planner
  (`simulator-state.ts` calls it at seven places). So the removal is a port of
  these features, not a deletion. D8 decides it.
- **F34. `schedule.ts` is also a barrel.** 76 files import it: 50 in the UI, 11 in
  the package and 15 scripts. Of the 46 UI files that are not tests, 5 call the
  planner. The others need layout names, queries or types.
- **F35. The two UI features import each other.** 23 files of `workflow-simulator`
  import `production-run`, and 31 files go the other way. Three classes own a
  renderer: `BakeryScene` (`scene.ts:292`), `PhysicsSceneHost` and `SceneHost`.
- **F36. The Rust crate plans.** It holds waypoints and durations
  (`transfer.rs:252-682`), the espresso recipe (`espresso_cell.rs:295-332`), the
  pours (`pour_over_control.rs:17-22`) and the gantry bake cycle
  (`gantry_control.rs`). Refactor 16 says that the crate plans nothing.
- **F37. The gantry is a fourth engine with its own control code.** Its inverse
  kinematics (`native/gantry.rs:238-318`) and its servo (`:320-378`) repeat
  `ik.rs` and `servo.rs`. Its checkpoint is plain JSON outside the envelope.
  Steps 6B and 6D of Refactor 16 are open for the gantry.
- **F38. The three station cells repeat one shell and one grinder.** The command
  shell is in `espresso_cell.rs:402-705`, `pour_over_cell.rs:1172-1357` and
  `gantry_cell.rs:598-706`. The grinder is in two files.
- **F39. Checkpoints have ten shapes and three rules for the segment number.**
  Four are in the envelope (`checkpoint.rs:20-25`), and six are outside it.
- **F40. Validation is written by hand in many places.** Four `*-document.ts`
  readers (about 2,250 lines), the `define` request in the worker
  (`execution-worker.ts:422-497`), and three copies of the cell definition parser
  (`bakery-model/src/bakery-physics.ts:265-371`, `native/cell-adapter.ts:52-312`,
  `replay.ts:44-86`). `packages/kitchen-control-api` has no shape for a saved run.
- **F41. Six recipe views are scripted, and one says "Measured".** The models of
  F26 share no timing with the scenario compilers. `latte-physics-view.tsx:76`
  labels its readings "Measured". Checked.
- **F42. Recipe helpers have five copies.** The scenario helpers `mass`, `lot`,
  `input`, `move` and `task` (`tea-process.ts`, `black-sesame.ts`, `pie.ts`,
  `financier-preparation.ts`, `financier-production.ts`). `clamp`, `smoothstep`
  and `lerp` are in five model files.
- **F43. Large classes forward to mixins.** `production-workspace.tsx` forwards 83
  methods with `.apply(this, args)`. Checked. `oven-workspace.tsx` has 2,968 lines
  and `route.tsx` has 2,921. The limit is 3,000.
- **F44. Domain logic is in a route file.** `approveAgentRunSave` and
  `settleAgentRunSave` (`control/routes/bakery-runs.ts:233-352`). The root guide
  refuses that.
- **F45. Texture disposal has no single rule.** `disposePhysicsObject` disposes
  geometry and material only (`spatial/physics-model.ts:940-952`). The display
  texture of the espresso scene has no dispose (`linea/espresso-scene.ts:1003`).
- **F46. Some code has no product caller.** In Rust: `handoff::continue_loaded`,
  `rack::continue_returned` and `tray_parked`. `closed_loop.rs`, `door.rs` and
  `perception.rs` (2,931 lines) serve only `gauntlet/`, but they are part of the
  engine identity (`build.rs:142-144`). In TypeScript: `compileFinancier`,
  `compileProductionFinancier` and `readPourOverFrame`.
- **F47. `gantry_cell.rs:709-907` holds unit tests.** Checked. The testing policy
  refuses them.
- **F48. Engine logic lives in the UI.** `customerRoomStatesAt` and
  `workerRoomStateAt` (`scene.ts:2068-2787`), `nextPlaybackEvent`
  (`playback-actions.ts:115-137`) and `syncCustomerRushBatchScaling`
  (`route.tsx:475-545`) use no browser global.

## Rules for every step

- **Use the house pattern.** One union for the state, and one transition function
  that returns a `Result`. A switch ends with `assertNever`. Rust uses an enum with
  data.
- **A move changes no result.** The journeys give the same samples and the same
  results before and after. Where a step changes a result, it is in
  [Behavior changes](#behavior-changes).
- **Keep the wire values:** the host protocol version, the checkpoint schema
  versions that a step does not name, the appliance names and the event kinds.
- **A host view is a wire shape too.** The Portal reads the replies of older
  execution bundles with its own readers, and the readers check exact keys. A step
  does not remove a key from a view that an older bundle sends (step 2 kept two).
- **An opened save is the hashed document.** `openSaved` returns the stored
  shape, because the Portal sends an opened save to a worker again. Code that
  needs the run calls `runFromStored`.
- **A machine sits in a module with no React import.** A component renders the
  state and sends events. It owns no worker, no timer and no upload. The person
  and the chat agent then use one path. `SceneController` and `EngineJobs` already
  have this form; steps 5, 7, 9 and 10 give it to the run job, the run session,
  the scene and the agent executor.
- **One engine release for each Rust step, at most.** `build.rs` hashes every
  source file. Steps 11, 12 and 13 edit Rust. Steps 12 and 13 share one release,
  so phase 4 has two releases.
- **E2E journeys, no unit tests.** Each step leaves a text artifact in
  `docs/evidence/refactor-18/`. Do not add a test that only detects the change.
  A transition function refuses a wrong event at run time, and a type fixture
  refuses a wrong shape at compile time. For each new transition function, a
  fault journey drives each refusal that a person, the agent or an adapter can
  cause, and the evidence names the refusals that nothing can reach.
- **No recurring server cost.** No step adds a cron trigger, an alarm, a poll or a
  Durable Object write.
- **The agent keeps each tool.** A step that changes a page state also keeps the
  surface that the chat agent reads and commands.
- **Portal text goes through the language files** (Plan 101).
- **Stage explicit paths.** Another session edits the main checkout.
- **No push, deploy or merge** without the owner's word.

## Steps and status

The estimates come from the size of the code. They are not measured. The sum is
about 80 days. Steps 1 and 2 took about one day each, against estimates of 2 days
and 6 to 7 days, so read each estimate as an upper limit.

| Phase | Step | Scope                                                              | Closes                  | Estimate  | Waits for   | Status |
| ----- | ---- | ------------------------------------------------------------------ | ----------------------- | --------- | ----------- | ------ |
| 1     | 1    | Three small repairs                                                | F2, F14, F5             | 2 days    | D2          | Done   |
| 2     | 2    | One cell phase                                                     | F1, F5 (rest)           | 6–7 days  | D3          | Done   |
| 2     | 3    | One host session                                                   | F3                      | 2–3 days  | —           | Done   |
| 2     | 4    | An exit for a failed recovery                                      | F4                      | 1 day     | D1          | Done   |
| 3     | 5A   | A worker that ends with its job, and one owner of the active job   | F21                     | 2 days    | —           | Done   |
| 3     | 5B   | One run job for the browser production run                         | F12                     | 3 days    | Step 5A     | Done   |
| 3     | 6    | The production session as activity and review                      | F13                     | 5–6 days  | —           | Done   |
| 3     | 7    | One run session on the run page, with a refusal for the agent      | F19, F22, F23           | 5 days    | Step 3      | Done   |
| 3     | 8    | One recipe run for every recipe view                               | F20, F25                | 4 days    | —           | Done   |
| 3     | 9    | One scene lifecycle                                                | F15, F24, F35, F45      | 5–7 days  | Step 1      | Done   |
| 3     | 10   | One view state, undo as data, the agent executor in its own module | F16, F17, F18, F43, F48 | 7–9 days  | Steps 6, 22 | Done   |
| 4     | 11   | Rust, release 1: typed phases and removals                         | F7, F10, F11, F46, F47  | 3–4 days  | —           | Done   |
| 4     | 12   | Rust, release 2: the cell lifecycle and one station shell          | F6, F9, F38, F39        | 6–7 days  | Step 11     | Done   |
| 4     | 13   | Rust: the gantry on the shared control code                        | F8, F37                 | 3 days    | Step 12     | Done   |
| 5     | 14   | Split the `schedule.ts` barrel                                     | F34                     | 1–2 days  | Step 22     | Done   |
| 5     | 15   | The vitrine demand out of the engine package                       | F27                     | —         | —           | Done   |
| 5     | 16   | One playback kernel for the recipe models                          | F26, F41, F42           | 4–5 days  | D5          | Done   |
| 5     | 17   | One scenario builder module                                        | F42                     | 3 days    | —           | Done   |
| 5     | 18   | The appliance chain, the workcell type and the staffing mode       | F28, F29, F30           | 3–4 days  | —           | Done   |
| 5     | 19   | A saved-run module on the server                                   | F31, F44                | 3 days    | D4, D7      | Done   |
| 5     | 20   | A surface effect machine and one tool factory                      | F32                     | 2–3 days  | —           | Done   |
| 5     | 21   | One contract for the host protocol and the cell definition         | F40                     | 4 days    | Step 3      | Done   |
| 3     | 22   | The floor shift on the engine                                      | F33 (floor), F27, F17   | 9–14 days | —           | Done   |

### Step 1 — Three small repairs (F2, F14, F5)

- **The scene frame.** `mount` gives `attach` the last frame, not the frame of the
  mount (`scene-controller.ts`). This is a change of one line.
- **The settled rule.** Make one function, `settled(run)`, that returns a `Result`.
  Pause, recover, the invariant and `save` call it.
- **States that nothing makes.** Remove the variants of F5 with their reader, view
  and invariant branches, as D2 decides.

Done when: a browser journey changes a label during the scene import and the scene
shows it. A journey with two cells saves at an inspection and opens the save again.

Done on 2026-12-03 ([evidence](evidence/refactor-18/step-1.md)):

- `scene-controller.ts` builds the scene from the latest frame. A probe delays the
  scene import and changes the language during it. Before: the scene kept the old
  language. After: it shows the new one. The probe tests the controller with a
  delayed loader, not a browser, because the window is a few hundred
  milliseconds.
- `cell-settled.ts` holds the one rule: `cellSettledAt(cell, time)` and
  `unsettledCell(run)`. It returns a cell id, not a `Result`, because each caller
  maps it to its own refusal. Pause, recovery, the invariant and `save` use it.
  The rule also refuses the state between a `start` and the first segment (F2).
  A `save` in an unsettled state now refuses with `boundary_unsettled` and the
  cell id.
- The engine, the view reader and four Portal files lose the states of F5 that
  nothing makes, except `reserved` and `task-reserved` (see F5). `CellState.pending`
  is the type `null`: the key stays, so a saved run keeps its shape and its
  digest (D3).
- The engine change makes a new execution bundle. No Rust file changed, so the
  runtime bundle stays.

What step 1 did not fix: a run that stops at its event limit or its horizon right
after a `start` cannot be saved. Before, `save` refused it with
`checkpoint_differs`; now it refuses with `boundary_unsettled`. Step 2 fixes it:
the start becomes an explicit phase, and the engine commits the checkpoint that
the controller has after the start.

### Step 2 — One cell phase (F1)

- Make `CellPhase`: idle, held, dispatched, started, running, ended, faulted and
  recovering. Each variant holds only its values. `started` is the state between
  a `start` and the first segment. The engine records the checkpoint that the
  controller has after the start, so a run that stops there can be saved. The
  adapter can export it after the start, or the `started` reply can carry it (a
  Rust change for step 12). Take care: the first segment names the checkpoint
  from before the start as its predecessor (`cell.rs`, `start_operation`).
- Remove the task state `reserved`, the allocation `reserved` and the event
  `task-reserved` with their Portal labels, CSS phase and view readers.
- Make one function, `cellStep(cell, event)`. The four engine files call it and
  write no cell field.
- The adapters read the phase from the engine. They keep no copy of the attempt.
- D3 decides if the stored shape changes.

Done when: the two-cell journeys and the fault journeys give the same results. The
artifact lists each old write site and its event.

Done on 2026-12-04 ([evidence](evidence/refactor-18/step-2.md)):

- `CellPhase` in `state.ts` has seven phases: `idle`, `held`, `dispatched`,
  `started`, `running`, `ended` and `faulted`. Each phase holds only its own
  values. A recovery is no phase of its own: the cell runs the recovery attempt
  through the same phases, and the task records the recovery.
- `cellStep` in `cell-phase.ts` is the one function that changes a cell. The four
  engine files name an event (`stepCell`), and they write no cell field. The
  evidence lists the 16 old write sites and their events.
- D3 (a): a save, an opened save, the host reply `state` and the host view keep
  the stored shape of a cell. `openSaved` reads each stored cell into its phase to
  check it, and it returns the document as it was hashed: the Portal sends an
  opened save to a worker again. `runFromStored` gives the run in memory. A reader
  refuses a stored cell whose `hold` and `attempt` make no phase.
- The save of a `started` cell takes the controller's export: the same step with
  the operation loaded (`loadedCell`). It reads as `running` from that checkpoint,
  and the restored controller names it as the predecessor of the next segment. So a
  run that stops at its limit right after a start saves, and a pause there is taken
  at once. This needs no extra export after each start and no Rust change.
- The task state `reserved`, the allocation `reserved` and the event
  `task-reserved` are removed, with their Portal labels, the CSS phase and the view
  readers. The resource history keeps `reservedUnitSeconds` and the capacity
  bucket `reserved`, always 0, because the Portal reads the views of older
  execution bundles with its own reader, and those bundles send the keys.
- A past observation now shows a changeover task. It looked for `task-reserved`,
  which nothing emits, so it never found the start of a changeover.
- The adapters keep their own attempt records. Each one is the controller side, not
  a copy of the engine's phase: the native adapter mirrors the Rust controller, the
  recorded executor plays its summary, and the result cache counts computed
  advances. The engine checks each reply against the phase (address, sequence,
  predecessor and steps) and refuses a reply that differs. Step 21 can pass the
  phase to the adapters when it makes one contract for the host protocol.

### Step 3 — One host session (F3)

- Make `Session`: empty, busy, live and faulted. One function takes a session and
  a request.
- The host owns a queue, so two calls cannot run together on any transport.
- `dispose` is valid in each state. A failed `begin` closes the cells that it
  opened.
- A full artifact queue gets its own refusal, not `physics_fault`.
- Split `execution-host.ts` into the protocol, the recording packs and the replay
  driver.

Done when: a journey makes the host fail and then disposes it, and no cell stays
open.

As built (2026-12-04, [evidence](evidence/refactor-18/step-3.md)): `Session` has
three states, empty, live and faulted. "Busy" is the queue of the host, not a
state. The journey `host-session` covers each refusal that the session adds.

### Step 4 — An exit for a failed recovery (F4)

D1 decides the behaviour. The step also replaces the fixed attempt numbers 1 and 2
(`engine.ts:1348`, `engine-recovery.ts:165`) with a counter.

Done when: the recovery fault journey ends in the state that D1 names.

As built (2026-12-04, [evidence](evidence/refactor-18/step-4.md)): a failed
recovery releases what the recovery held (the human in place, a worker who has
not finished, the place on the destination). The failed task keeps its own held
claims, and the carrier stays in the cell. A new `recover` command then starts
the attempt after the failed one (`nextAttemptId`), and the Portal shows the
recovery form again. One case keeps no exit: a recovery that fails after the
human removed the carrier, while the empty arm returns. The controller has no
operation that returns an empty arm from a failure, so that needs a Rust step.
It is listed under Deferred.

### Step 5 — One run job, and a worker that ends with its job (F12, F21)

The step has two parts. 5A changes `EngineJobs`, which every engine job uses. 5B
changes the browser production run, which picks each next step with the schedule
planner (`browser-production-run.ts:128`). D8 (B) keeps the robot rehearsal on
the planner, so 5B runs as written. The job does not depend on the planner.

- 5A: the second and the third item below.
- 5B: the first and the fourth item.

- Make `RunJob`: idle, starting, running, reviewing, stopping and failed. Each
  variant after idle holds the run id. One function applies a job event. The job
  lives with `EngineJobs`, outside React; the reducer and the route read it and
  keep no copy.
- `EngineJobs` records which view owns the active job. A view that is replaced
  gives the job back.
- A job that times out always ends its worker. The retained appliance worker ends
  on stop and on timeout.
- A person cannot open a file candidate while a job runs. The page warns before a
  reload while a job runs.

Done when: a browser journey presses Run and sees Stop before the first progress
message. A journey with a hung worker starts the next job on a new worker.

As built for 5A (2026-12-04, [evidence](evidence/refactor-18/step-5a.md)): each
job names its owner, and `stop(owner)` ends only the job of that owner. A view
gives its job back when it closes, starts a new import, unmounts, or when the
production page replaces it. The route stops only its own production run. A job
past its limit ends the worker that it waits on: the engine worker, the start
of one, or the worker of an older appliance bundle. The journey
`engine-jobs-browser` makes a worker stop answering, and the next job runs on a
new worker.

As built for 5B (2026-12-05, [evidence](evidence/refactor-18/step-5b.md)):
`production-run/run-job.ts` holds `RunJob` and `stepRunJob`.
`BrowserProductionRun` keeps the job beside its engine jobs: Run makes it
"starting" at once, and the run's own loop ends it, also after a Stop
("stopping" until the loop leaves its step) and after an agent review. The
route has no run counter, and a result commits only while the job of its run
is starting or running. One difference from the plan: the page state still
holds the job, because the pure checks of the page read it; only the runner's
listener writes it. While a job holds the page, the file inputs refuse a file
and a reload asks first. The journey `run-job-browser` holds a rerun in its
reset: Stop shows at once, and the old code showed Run and no Stop there.

### Step 6 — The production session as activity and review (F13)

The session holds a run of the schedule planner (`production-session.ts:34-35`).
D8 (B) keeps the robot rehearsal on the planner, so the step runs as written.

- Make `activity`: idle, reading a file, opening a definition, saving a
  definition and preparing. Each busy variant holds a token.
- Make `review`: none, recording, run, rehearsal, replacement and layout.
- Replace the partial patch with typed actions. An action that settles an
  activity carries its token, so an old operation cannot clear a new one.
- One function answers "the session is busy". Remove its five copies and the
  `generation` field of the component.

Done when: the production authoring journeys pass. A journey edits the draft
during a file read, and Run works after the read ends.

As built for 6 (2026-12-06, [evidence](evidence/refactor-18/step-6.md)): three
commits. `production-activity.ts` holds the activity with its token, and
`productionBusy` is the one busy rule. `production-review.ts` holds the one
review; a rack layout review waits while another review waits. No component
sends a patch: the components send typed actions, and the reducer builds each
change from its own session, so a save outcome or a prepared run cannot use
props that lag behind the state. The journey `session-activity-browser` edits
the draft during a held file read; the old code fails it. The journey
`oven-authoring-browser` now also saves a scenario copy, edits the draft during
the held save, and opens the copy.

### Step 7 — One run session on the run page (F19, F22, F23)

- One `RunSession` in its own module, outside `oven-workspace.tsx`. Its variants
  hold the worker handle, and the module owns the worker, the save and the upload.
  One function takes a session and an event and returns the next session or a
  refusal. The component renders the session and sends events.
- `applyAgentControl` returns that result. The surface shows a refusal to the
  person and to the agent. `confirm` clears the proposal only after an accepted
  control.
- Make `Proposal`: none, preparing, pending and closed. Expiry is a transition.
- An appliance fault record changes only on an engine reply.

Done when: a chat journey confirms a control while the page saves, and the agent
gets the refusal. A person without the right stays refused.

As built for 7 (2026-12-05, [evidence](evidence/refactor-18/step-7.md)):
`run-session.ts` holds the session, one transition function and the owner of
the worker, the save and the upload. A control returns at once, refused or
started. A refusal keeps the proposal, and the agent reads it in the new
surface field `controlRefusal`. A proposal expires at its deadline. A fault
record changes after the reply to an engine `state` request, because the
engine has no fault command. The journey `persistent-chat-browser` confirms
during a held save and lets a proposal expire.

### Step 8 — One recipe run for every recipe view (F20, F25)

- Make `RecipeRun`: review, running, paused, completed, blocked and failed. One
  reducer owns it. `RecipePlayback` and the siphon, café shift and pastry bench
  views use it.
- The layout takes the typed status, not a string.
- A new recipe always starts a new run.
- The replay state is `none`, `replaying` or `attention`, not the text of a
  notice.

Done when: the recipe browser journeys pass. A journey fails a pastry bench run,
changes the recipe, and the agent reads one recipe with its own run.

As built for 8 (2026-12-05, [evidence](evidence/refactor-18/step-8.md)):
`shared/recipe-run.ts` holds `RecipeRunStatus` and its one reducer. The plan's
states and `loading`, because the pastry bench solves a run in a worker before
it plays it. The siphon now uses `RecipePlayback`; its copy of the playback is
gone. The pastry bench clears its run when a new recipe starts. `replayView`
gives the banner state from data. In `pastry-bench-browser` the agent changes
the recipe and the worker boot fails; the agent then reads the new recipe and
no run of the old one.

### Step 9 — One scene lifecycle (F15, F24, F35, F45)

- Make `SceneLife`: idle, loading, ready, unavailable and disposed. The
  production workspace, the session and the recording view derive their status
  from it.
- Make a `StationScene` base on `SceneHost`. It owns the lifecycle, the load
  guard, the batch play, a texture registry and the dispose. Move the 11 scenes
  to it one at a time.
- Move `BakeryScene` to `SceneHost`, so that one class owns a renderer.
- Use one dispose helper. It also disposes textures.
- Move the code that both UI features need to a shared folder, so that the import
  goes one way.

Done when: the scene journeys pass. A journey disposes a scene during its load,
and the count of live textures returns to its start.

As built for 9 (2026-12-05, [evidence](evidence/refactor-18/step-9.md)):
`areas/kitchen/ui/features/scene/` holds `SceneLife`, `StationScene`, the one
dispose rule and `SceneHost`, and the 12 station scenes extend `StationScene`.
`SceneController` reports each change of the life, so the production session
reads "disposed" after a dispose. `BakeryScene` draws through `SceneHost`, so
one class owns a renderer, and the host gives the WebGL context back on
dispose. In `station-scenes-browser` each station, disposed during its load
and after it is ready, returns to zero live textures; a glass scene keeps one
three.js transmission target until the context loss. The import direction is
partial: `lint:kitchen-ui-imports` refuses new imports from `production-run` to
`workflow-simulator`, and 28 imports in 15 files remain (see Deferred).

### Step 10 — One view state, undo as data, the agent executor in its own module (F16, F17, F18, F43, F48)

The undo entries and many agent commands hold runs of the schedule planner. Step
22 makes the floor part of the undo item (an entry keeps inputs, not a run), so
this item and the agent executor follow step 22. The view state, the 83
forwarders and the functions of F48 do not wait.

- One reducer owns the view: floor, recording, production and recipe. Open and
  close are one action each.
- An undo entry is data: a label, an undo action and a redo action. The draft
  revision only increases.
- The agent executor moves out of `route.tsx` (lines 580 to 1403) to a module.
  The person and the agent call one floor-plan command function, so "applied" is
  true when the reducer answers.
- Replace the 83 forwarders of `production-workspace.tsx` with modules that take
  the state and return actions.
- Move the functions of F48 to `packages/production-simulation`.

Done when: the undo journey, the floor plan journeys and the chat journeys pass.
`route.tsx` is below 2,200 lines, and the ratchet is updated.

As built for 10a (2026-12-06, [evidence](evidence/refactor-18/step-10.md)): the
agent executor is `surface-executor.ts`, and the route gives it a host object.
`floor-plan-commands.ts` is the one floor-plan command function for the person
and the agent; the reducer no longer answers for a floor-plan command.
`route.tsx` has 2,117 lines and no file is over 3,000, so the ratchet needs no
entry. The step also fixes a fault that step 22 added: a floor-plan command of
the agent answered before the engine job that moves the epoch, so the server
refused each receipt and the chat showed an unknown outcome after 20 s. The
executor now answers after the job.

As built for 10b and 10c (2026-12-06): a page undo entry is data
(`page-history.ts`). The store drops the entries of a page that unmounts, and
the undo of a shown shift moves the draft revision and the epoch on; the new
`page-undo-browser` journey fails on 10a and passes now. The room states of
the workers and the customers are in `floor/room-occupants.ts` of the package
and read the floor plan through `RoomGeometry`; `scene.ts` has 2,211 lines.

As built for 10d (2026-12-06): `page-view.ts` has one action for each open
and close of the floor, the recording viewer, a production and a recipe view.
The reducer holds the open recipe view and the Recipes section; the shell, the
viewer and the production workspace keep no copy, and the route's
persistent-oven flag is gone. 31 journeys that switch views pass.

As built for 10e and F48 (2026-12-06): the 85 forwarders of
`production-workspace.tsx` are gone (1,945 to 1,543 lines). The mixin methods
are module functions that take the workspace; they do not yet take a state and
return actions. `nextEventTime` and `rushScaledSettings` are in the package.

### Step 11 — Rust, release 1: typed phases and removals (F7, F10, F11, F46, F47)

This release changes no behaviour and no wire label. It repairs the control code
and does not rearrange the recipe content that F36 moves out of the crate later:
the waypoints, the espresso recipe and the pours stay where they are.

- `PhaseKind` and `Grip` enums in `transfer.rs`. The wire label of a phase comes
  from the enum.
- One step table for the espresso cell, read by `advance` and by `restore`.
- The pour-over phase holds its own data: `Drain { since }`, and the grip inside
  the carrying phases.
- A typed `Failed` reply with the same wire shape.
- Move `closed_loop.rs`, `door.rs` and `perception.rs` to `gauntlet/`, out of the
  engine identity. Delete the three functions with no caller.
- Replace the unit tests of `gantry_cell.rs` with a journey, or delete them if a
  journey already covers the outcome.

Done when: the sample comparison of each native journey is equal before and
after.

As built for 11 (2026-12-06, [evidence](evidence/refactor-18/step-11.md)):
`PhaseKind` and `Grip` in `transfer.rs`, one step table for the espresso cell,
the grip and the drain clock in the pour-over phases, `Reply::Failed`, the
three gauntlet modules in `gauntlet/`, and no function without a caller. The
journey `gantry-cell` replaces the unit tests of `gantry_cell.rs`.
`compare-journey-outputs.mjs` compares two runs with the engine identity
masked: 1,374 of 1,397 files are equal, and the other 23 differ only in
timings, sizes, paths and the place of the pour-over grip in its checkpoint.
The browser runtime is not rebuilt, so `browser-linkage` and
`lint:physics-bundle` fail on this branch until the rebuild.

### Step 12 — Rust, release 2: the cell lifecycle and one station shell (F6, F9, F38, F39)

- Make `Stage` for the robot cell: empty, idle, executing, held and recovering.
  One function takes a stage and an input.
- The cell checkpoint holds the segment number. A refused `prepare` restores
  nothing when the cell wrote nothing.
- `advance` does not take the operation out of the cell before `finish` is
  complete.
- One `Hand` enum for each appliance lab.
- One station shell for open, start, advance and export, and one grinder module.
- One rule for the segment number in every checkpoint.

Done when: a journey refuses a `prepare` on a busy cell, and the next segment
number follows the last one. The sample comparison is equal for the other
journeys.

As built for 12, part 1 (2026-12-06, [evidence](evidence/refactor-18/step-12.md)):
the oven journeys refuse a removal on each paused operation, and the next
segment follows the last one (12 refusals); the other journeys keep equal
samples. The station shell was already one `StationHost` (2026-12-04), and
`station_grinder.rs` is now the one grinder module.

As built for 12, part 2 (2026-12-06, same evidence): the robot cell has one
`Stage` (idle with its rest, executing, held, recovering) and one transition,
`Stage::next`; the checkpoint keeps its fields. `finish` puts the operation
and the values before it back when a step of the end fails; no journey makes
it fail yet. The 22 native journeys keep equal samples.

As built for 12, part 3 (2026-12-06, same evidence): one rule for the segment
number. The checkpoint of an operation holds the number of its next segment,
and a restore names the same number or is refused; the robot cell gained the
number, and the gantry checks it instead of writing over it.
`persistent-cell` refuses a restore with another number.

As built for 12, part 4 (2026-12-06, same evidence): the appliance lab has
one hand (F9). `Hand::Holding` holds its part and pose, and `Vessel` keeps
only its coupling. The native journey `appliance-hand` moves a vessel of
three labs, a dishwasher part, a mixer tool and a portafilter, and restores a
held vessel in a new process; its body poses are equal before and after. A
grasp while the hand holds a dishwasher part is now refused; before, the part
stayed in the air.

### Step 13 — Rust: the gantry on the shared control code (F8, F37)

- The gantry uses `ik.rs` and `servo.rs`.
- Its checkpoint goes into the envelope, with a digest and a version.
- Its phase is a typed id, and `Advance` has a rollback.

This step changes gantry motion. Capture its recordings again one time. It can
share the release of step 12.

Done when: the gantry bake journey passes with new recordings, and a restore in
the middle of a phase continues in that phase.

As built for 13, part 1 (2026-12-06, [evidence](evidence/refactor-18/step-13.md)):
the gantry phase is a plan index with a typed task, the oven receipt fires in
the bake phase and not on a label, the checkpoint is an envelope, a restore
checks that its fields agree, and a failed advance rolls back. The
`gantry-cell` journey exports a load inside a phase and proves that the
restored load equals the load with no export; its samples are equal before
and after part 1.

As built for 13, part 2 (2026-12-06, same evidence): the gantry arm is a
shared `Arm`; `ik::solve` solves the level grip and `servo::command` and
`servo::settle` run each step, with the gantry's own gains and the tray as the
payload. The motion changes by at most 0.37 mm in a tray position and 0.13°
of tray tilt; every outcome and receipt count is the same.

### Step 14 — Split the `schedule.ts` barrel (F34)

The step follows step 22. Then only the robot rehearsal calls the planner, and
`schedule.ts` exports what it needs.

- Point each importer at `schedule-layout`, `schedule-queries` or
  `schedule-types`.
- `schedule.ts` exports the planner only.

Done when: about 10 files import `schedule.ts`, and the financier journeys pass.

As built for 14 (2026-12-06, [evidence](evidence/refactor-18/step-14.md)): a
codemod pointed each import at the module that defines the name. `schedule.ts`
has no re-export and exports the planner only. `continuationPrefix` moved to
`production-workcells.ts`. 5 source files import `schedule.ts` (59 before), and
16 journey scripts that run the planner. The 8 financier journeys pass.

### Step 15 — The vitrine demand out of the engine package (F27)

Step 22 does this work (D8, B): the vitrine reads the floor run of the engine.

- The store moves to the UI. The engine package gets no module variable and reads
  no storage.
- Each query takes the demand as a parameter. `vitrineStockAt` has no default.

Done when: `pnpm lint:kitchen-dom` passes, and one journey gets equal shift
reports from two calls with the same run and the same demand.

### Step 16 — One playback kernel for the recipe models (F26, F41, F42)

- A model is a stage table as data and a kernel that advances it. A failed or
  completed run stays in that state.
- The six models share `clamp`, `smoothstep` and `lerp`.
- The scenario compiler and the model of one recipe read one timing table.
- D5 decides the label of a reading that a formula made.

Done when: the six recipe browser journeys give the same samples. A journey steps
a failed run again and still reads "failed".

As built for 16A (2026-12-06, [evidence](evidence/refactor-18/step-16.md)):
`recipes/recipe-playback.ts` advances the steps of each of the six models and
keeps the end, and it holds the one copy of `clamp`, `smoothstep`, `lerp` and
`lerpVec3`. The new `recipe-model-ends` journey gives equal sample digests
before and after for 20 runs, and no ended run changes in 3,000 more calls.
D5: four recipe views say "Modelled".

As built for 16B (2026-12-06): each of the six models reads its stages from a
stage table (`recipeStages`), and its view's timeline comes from the same
table; the samples of the 20 runs are equal before and after. The latte has
one table for the model and the scenario compiler (F41): the compiler now
gives the pitcher grasp 2.6 s and the steam stretch 7.8 s, as the model does.
The other five compilers take the authored lengths of a real batch, so their
models keep their own 60-second table.

### Step 17 — One scenario builder module (F42)

Start from `tea-process.ts`. The five recipe files import it.

Done when: the digest of each compiled scenario is equal before and after.

Done on 2026-12-05 ([evidence](evidence/refactor-18/step-17.md)):

- `packages/production-simulation/src/recipes/bakery/scenario-builder.ts` holds
  the shared quantity, duration, identifier, holder, material, carrier,
  executor, task, storage, stock and cold-cell helpers.
- The five F42 files (`tea-process.ts`, `black-sesame.ts`, `pie.ts`,
  `financier-preparation.ts`, `financier-production.ts`) and five sibling
  recipe files (`ginger-decoction.ts`, `latte.ts`, `siphon.ts`, `espresso.ts`,
  `pour-over.ts`) import it. `tea-process.ts` keeps `teaStrainTiming` and its
  existing tea wrappers and re-exports so no entry importer breaks.
- All 27 compiled scenarios match byte-for-byte before and after, the 9 Wasm
  and floor journeys pass, and `scripts/clones-ratchet.json` drops by 5 copies
  (116 lines).

### Step 18 — The appliance chain, the workcell type and the staffing mode (F28, F29, F30)

- Make `Chain`: fresh, ready and faulted. A rejected attempt cannot become the
  head.
- A production workcell is bound, completed or held. Each variant holds its kind
  of attempt, and the three runtime checks go.
- The staffing of the bakery shift is `shared` or `roles`.
- Delete `compileFinancier` and `compileProductionFinancier`.

Done when: the seven appliance reports are equal before and after. The appliance
fault journey continues from the last accepted checkpoint.

As built (2026-12-06, [evidence](evidence/refactor-18/step-18.md)): the chain
of an appliance is `fresh`, `ready` or `faulted`, and a rejected attempt never
becomes its head. A new check in `recipe-appliance-wasm` rejects a mixer task
and fails on the old code. A production workcell is `bound`, `completed` or
`held`, and the two `throw` checks are gone. `Staffing` is `solo`, `shared` or
`roles`. `compileProductionFinancier` and its three journeys are deleted.
`compileFinancier` stays: since step 22 the floor run compiles with it. The
seven appliance reports are equal before and after.

### Step 19 — A saved-run module on the server (F31, F44)

- Move the saved-run logic from the route files to a domain module. Its functions
  return a `Result` and know no HTTP.
- Make `SavedRunState` in that module: prepared, staged, published and expired,
  with one function that reads the state from the R2 keys and one that names each
  move. It is not a `*.machine.ts` file: `lint:state-machines` refuses a machine
  with no SQL store, and a saved run has no row.
- Put the shapes of a saved run and its artifacts in
  `packages/kitchen-control-api`.
- D4 decides how a staged object is removed. D7 decides where the artifacts of a
  published run are stored.

Done when: each of the two route files only parses the request, checks
authorization, calls one domain function and maps its result. A journey abandons a
save, and the artifact shows where its objects go.

As built (2026-12-06, [evidence](evidence/refactor-18/step-19.md)):
`bakery/saved-run.ts` holds the saved-run functions, `SavedRunState` and its
moves; the two route files parse, authorize, call one function and map its
result. Publication copies the artifacts to the run and removes the staging
(D4), and a run published before this step still reads its artifacts in the
staging. The shapes of a saved run are in `kitchen-control-api/saved-runs.ts`.
`bakery-run-artifacts.test.ts` abandons a save and records where its objects
are. The lifecycle rule of D4 is on the archive bucket since the release of
2026-12-06. D7 waits for ten real saves: production had none on 2026-12-09
(see [D7](#decisions)).

### Step 20 — A surface effect machine and one tool factory (F32)

- Write `bakery-surface-effect.machine.ts`. Each of the six SQL sites calls one
  guarded transition. The state is a JSON path in `actor_outbox`, which the
  machine store allows (`path`). No other machine names that table today.
- One `defineSurfaceTool` factory makes the 38 surface tools. Each tool keeps its
  name, its selection rule and its effect.

Done when: the chat journeys for the surface tools pass, and the tool list is
equal before and after.

As built (2026-12-06, [evidence](evidence/refactor-18/step-20.md)): the
machine `bakery_surface_effect` names the five states of a surface effect, and
each write of its state takes its target from the machine. Its store selects
its rows in the shared `actor_outbox` with the new `rows` field of a machine
store. `defineSurfaceTool` makes the 38 tools, and the tool list is equal
before and after.

### Step 21 — One contract for the host protocol and the cell definition (F40)

- The host requests and replies are TypeBox schemas in one module. The client and
  the worker both use them.
- The cell definition has one contract in `packages/bakery-model` and one fixture
  table. `cell-adapter.ts` and `replay.ts` use it.

Done when: the worker refuses a malformed `define` request through the schema,
and stored cell definitions parse to the same values.

As built (2026-12-06, [evidence](evidence/refactor-18/step-21.md)):
`bakery-cell-definition.ts` holds the fixture table and the schemas of the
stations and of a cell configuration; the bakery model, the cell adapter and
the replay read a cell with it. Each host request is a schema in
`host-protocol.ts`, and the worker's own requests are schemas in
`execution-protocol.ts`; a refusal names the path of the field. The replies
stay TypeScript types, because the Portal reads the replies of older bundles.
The readers agree on 20 of 23 stored definitions; the replay now refuses the
other 3, which the other two readers already refused.

### Step 22 — The floor shift on the engine (F33 for the floor, F27, F17)

D8 (B), 2026-12-04. The [sizing](refactor-18-d8-sizing.md#4-the-floor-shift-on-the-engine-option-b-new-step)
gives the reasons and the measurements. The robot rehearsal stays on the
planner.

- The baker choice by zone and distance becomes a scenario option. Only the
  floor shift asks for it, so no other engine result changes.
- A floor view from an engine run gives what the floor files read: intervals
  with waits, task events, oven cycles, completions, clock steps and the end.
- The floor run is a job: the reducer keeps the inputs and receives the run. An
  undo entry of the floor keeps inputs, not a run.
- Each floor caller uses the engine: the page mount, the sample, a walk change,
  rush scaling, the procedure, the demo presets, the agent preview and
  `run_shift`. The vitrine takes its demand as a parameter (step 15).
- Before the switch, one journey compares the floor view with the planner for
  the 8 cases of `financier`, the authored rules, an edited floor plan and the
  procedure. After it, `financier` and `financier-browser` run the page on the
  engine, and the unit tests that read a planner run go.

Done when: the comparison journey passes before the switch, and after it no
floor file calls `simulate`, `runProcedure` or `simulateSteps`.

## Deferred

| Item                                      | Reason                                                                                                                                                                                                                                                                                                                                                | Cost                                                                                                    |
| ----------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| The robot rehearsal on the engine (F33)   | The engine refuses several trays on a robot cell, successors, injected faults, the rehearsal procedure and the non-nominal cases. After step 22 the rehearsal is the only user of the planner. Its future is its own decision.                                                                                                                        | Move 35–60 days (about 10 Rust; results change) or remove 4–6 days ([sizing](refactor-18-d8-sizing.md)) |
| Recipes out of the Rust crate (F36)       | It changes the protocol and every recording. It needs its own plan.                                                                                                                                                                                                                                                                                   | Not estimated                                                                                           |
| The schedule worker and oven states       | They are in the planner, which the first row removes.                                                                                                                                                                                                                                                                                                 | —                                                                                                       |
| The device flags of `controller/sim.rs`   | Plan 24 owns the device simulator.                                                                                                                                                                                                                                                                                                                    | About 1 day                                                                                             |
| Autosave of accepted run results          | It is a feature, not a refactor. Step 5 adds only the warning before a reload.                                                                                                                                                                                                                                                                        | Not estimated                                                                                           |
| The cost of `advanceRun` for each event   | `advanceRun` freezes all collections at each timestamp (`engine.ts:347`). Nobody measured it.                                                                                                                                                                                                                                                         | Measure first                                                                                           |
| Real physics for the scripted recipes     | It changes run results, so it needs its own plan.                                                                                                                                                                                                                                                                                                     | Not estimated                                                                                           |
| A recovery that fails after the removal   | The empty arm failed to return after the human removed the carrier. The task stays `recovery-failed`: the controller has no operation that returns an empty arm from a failure. It needs a Rust step and an engine release.                                                                                                                           | About 2 days                                                                                            |
| The rest of the UI import direction (F35) | 28 imports in 15 files of `production-run` still import `workflow-simulator`: the floor-plan workspace and the factory view (the 3D floor world, about 45 files and 22,000 lines), the run panels and their APIs, the docks and the `simulator-state` types. The Simulator page is edited in another session. `lint:kitchen-ui-imports` stops growth. | About 1–2 days, when no other session edits the Simulator page                                          |
| Station and recipe definitions as data    | Each new recipe adds a compiler, a model, a scene, a form, a Rust cell and tools. Steps 9, 12, 16, 17 and 20 remove copies; a definition as data needs its own plan.                                                                                                                                                                                  | Not estimated                                                                                           |

## Order

Revised on 2026-12-04, after steps 1 and 2 and an outside review (see
[Review](#review-of-2026-12-04)). The rule: first the code that stays whatever
D8 decides, then the code that the schedule planner owns.

1. **The engine core:** steps 3 and 4. They finish phase 2.
2. **The sizing plan of D8:** done on 2026-12-04
   ([sizing](refactor-18-d8-sizing.md)). It runs before any step of group 5
   below.
3. **The page code that stays:** steps 5A, 7, 8 and 9, and from step 10 the view
   state, the forwarders and F48. They close the faults that a person or the agent
   can meet on the engine route.
4. **Rust:** steps 11, then 12 with 13. Two engine releases. They can run beside
   group 3, because they touch other files.
5. **The code of the schedule planner (D8, B):** step 22 (the floor shift on the
   engine, with step 15), steps 5B and 6 on the robot rehearsal, the smaller step
   14, and the rest of step 10.
6. **The independent steps:** 16 to 21, in any order, except where the table
   names a step.

## Decisions

The owner accepted the recommendation of each decision on 2026-12-03.

- **D1. A failed recovery (step 4).**
  - Recommendation: a person can start the recovery again. The task goes from
    `recovery-failed` to `recovering` with the next attempt number. Cost: 1 day.
  - The other choice: the failure releases the reservation and the worker, and the
    task fails.
  - Default with no answer: no change. The plan then records that the state is an
    end state on purpose.
- **D2. Stored values of the removed states (step 1).** A stored save that holds
  such a value does not open after the removal. Nobody read the count in
  production.
  - Recommendation: remove the states. Read the saved runs in production one time
    before the release, read-only, and count the saves that hold such a value.
  - Default with no answer: remove only the types that no reader accepts. The
    reader branches stay.
  - The same count covers what steps 2 and 4 refuse: a task or an allocation
    `reserved`, a stored cell that makes no phase, and a `recovery-failed` task
    that still holds its human or its shelf place. The expected count is zero.
  - Read on 2026-12-06, after steps 1, 2 and 4 were live: 0. Production R2
    (`pantry-archive-apac`) holds no object under `bakery-runs/`,
    `bakery-run-prepared/`, `bakery-run-artifacts/` or `bakery-run-published/`,
    and `bakery_agent_run_save` and `bakery_agent_scenario_save` have no row. A
    save that a browser keeps on its own device is not countable from the
    server.
- **D3. The stored shape of a cell (step 2).**
  - (a) Recommendation: the union is the form in memory. A writer keeps the stored
    shape, and a reader converts at the boundary. The digests do not change. Cost:
    5 to 6 days.
  - (b) The union is also the stored form. Cost: 4 to 5 days. The digests change,
    and an old save continues only by replay.
  - Default with no answer: (a).
- **D4. Staged objects of an abandoned save (step 19).**
  - Recommendation: publication copies the artifacts to the prefix of the run.
    Then an R2 lifecycle rule removes each object of the staging prefix after 7
    days. The rule runs no code and has no cost.
  - The other choice: the next `prepare` of the same person removes the old staged
    objects. It needs no bucket rule, but an object stays if the person does not
    return.
  - Default with no answer: the copy at publication only. Abandoned objects stay
    until the Organisation is removed.
  - 2026-12-06: the rule is on the archive bucket `pantry-archive-apac`
    (`refactor-18-d4-prepared` and `refactor-18-d4-artifacts`, 7 days). Before
    the rule, the bucket held no object under the four saved-run prefixes, so no
    published run read its artifacts from the staging.
- **D5. The label of a formula reading (step 16).**
  - Recommendation: a reading that a formula made says "Modelled", in each
    language. Cost: 0.5 day.
  - Default with no answer: the recommendation.
- **D6. The first part.**
  - Recommendation: phases 1 to 3, about 45 days. They close the faults that a
    person can meet.
  - Default with no answer: phase 1 only.
  - The revised [Order](#order) keeps this scope and holds back the steps that
    wait for D8.
- **D7. The artifacts of a published run (step 19).** Open. Today they stay under
  the person who saved the run. D4 copies them at publication: at most 512
  objects and 512 MB, each read and written again in one Worker request.
  - Recommendation: measure the artifact size of ten real saves at the start of
    step 19 (one hour). Keep the copy of D4 if a save is below 100 MB. Above
    that, store each artifact one time under an Organisation key by its digest,
    so that publication writes only the document.
  - Not recommended: a D1 row for each saved run. It makes the state a record
    and permits a `*.machine.ts` file, but it adds a second store that must agree
    with R2, a baseline change, a patch script and a purge entry.
  - Default with no answer: the recommendation.
  - 2026-12-06: production has no saved run (see D2), so there is nothing to
    measure. The copy of D4 stays. Measure when ten real saves exist.
  - 2026-12-09, 04:13 UTC: the count is still 0, so the measurement still
    waits. `bakery_agent_run_save` and `bakery_agent_scenario_save` have no
    row, and the archive bucket holds no object under the four saved-run
    prefixes. Production has one Organisation.
  - One real size exists, and it is not a save. The bucket holds one finished
    server job of 2026-12-07 under `bakery-sim-jobs-ephemeral/`: a run document
    of 32 kB and 10 artifacts of 15.8 MB in sum, the largest of 2.2 MB. "Save
    run" on a finished job stages exactly these artifacts
    (`saveKitchenSimulationRun`). Thus a save of this job holds 15.8 MB, which
    is below the 100 MB of the recommendation, and its copy needs about 30 of
    the 10,000 R2 calls that a request may make.
  - To reach ten, a person saves ten runs in production: "Save run" on a
    finished server job, or the save of a browser run. Ten saves of this size
    hold about 160 MB in R2, which costs less than 0.01 USD for each month. No
    agent makes a production save for this count without the owner's word.
  - Proposal: measure ten saved runs of different recipes on a local Worker,
    and read the artifact count and the bytes of each save. A local run uses
    the same runtime and execution bundles as production, so the size of its
    artifacts does not depend on the place. Cost: about 2 hours, and no
    production change. Then close D7 on that result. Default with no answer:
    D7 stays open and the copy of D4 stays, which costs nothing.
- **D8. The schedule planner (F33).** The owner chose B on 2026-12-04. Steps 5B, 6, 14 and 15 and a part of
  step 10 change state that exists because the Simulator page runs on the
  schedule planner. Their estimates sum to about 17 days. The
  [sizing](refactor-18-d8-sizing.md) of 2026-12-04 found two parts with very
  different costs: the floor shift (the engine already gives equal task times
  in 8 cases) and the robot rehearsal of the production pages (the engine
  refuses most of it).
  - Recommendation (B): move the floor shift to the engine in a new step (9–14
    days; it includes step 15 and the floor part of step 10). Keep the robot
    rehearsal on the planner, and run steps 5B and 6 on it as written, because a
    person meets F12 and F13 there today. Step 14 gets smaller. Total about 18
    to 25 days. The future of the rehearsal becomes its own decision: move it
    (35–60 days, about 10 of them Rust; results change) or remove it (4–6 days;
    features go).
  - The other choice (A): keep the planner and run the steps as written. About
    17 days; a later move changes the same code again.
  - Default with no answer: the steps of the planner wait. Steps 5A, 7, 8 and 9
    do not depend on D8.
  - Why B: A repairs floor state that a later move changes again; the floor
    move has a measured parity; the costly rehearsal move is not forced, and the
    run job and session of steps 5B and 6 do not depend on the planner.

## Review of 2026-12-04

An outside review read this plan after step 2. What it changed, and what it did
not:

- **Changed: the order.** The review said that several steps repair state of the
  schedule planner. A measurement confirmed it for steps 5B, 6, 14 and 15 and a
  part of step 10, and it found no such link for steps 8 and 16. These steps now
  wait for D8.
- **Corrected: the cost of F33.** The review took the 1.5 weeks of this plan and
  asked for the removal first. The measurement shows a port of most of the
  Simulator page, so the removal cannot go first. D8 asks for its size.
- **Changed: step 19.** A `saved-run.machine.ts` file cannot pass
  `lint:state-machines` without an SQL store. The step now uses a union in a
  domain module. D7 holds the question of a D1 row and of the copy.
- **Changed: where a machine lives.** The review asked for page code that only
  renders, over controllers with no React. It is now a rule for every step.
- **Not changed: unit tests.** The review asked for table tests of the transition
  functions. The repository policy refuses unit tests. The rule for journeys now
  names the refusals instead.
- **Not changed: the Rust releases.** Phase 4 already had two releases, not
  three. Step 11 now says that it leaves the recipe content of F36 in place.
- **Not changed: step 20.** The machine store permits a JSON path in a shared
  table, so the surface effect machine fits.

## Behavior changes

- **Step 1:** a change during the scene import shows. A save where a cell is not
  at the run time is refused with `boundary_unsettled`.
- **Step 2:** a pause right after a start is taken at once, and a run that stops at
  its limit right after a start saves. A past observation shows a changeover task.
- **Step 3:** a faulted host accepts `dispose` and closes its cells. A refused
  `begin` leaves no cell open. Requests that arrive together run one at a time. A
  full artifact queue is a refusal, not a physics fault.
- **Step 4:** a failed recovery gives back its human and its shelf place, and a
  person can start it again while the carrier is in the cell. A recovery that
  fails after the carrier left the cell still has no exit (see Deferred).
- **Step 5A:** a job past its limit ends its worker, and the next job starts on
  a new worker. A view stops only its own job. A new import in the replay view
  ends the robot rehearsal of that view. Stop also ends the worker of an older
  appliance bundle.
- **Step 5B:** Stop shows at once after Run. A file candidate cannot open during
  a run. The page warns before a reload during a run.
- **Step 6:** a draft edit during a file read no longer locks the page. A
  session shows one review: a rack layout review waits while a candidate, a
  saved run, a rehearsal change or a replacement waits, and a new review closes
  the layout review. A browser run result also waits for an open replacement.
- **Step 7:** a control that the page cannot apply gives a message. An expired
  proposal goes away.
- **Step 8:** a new recipe starts a new run in every recipe view.
- **Step 10:** an undo entry of a closed page is not offered.
- **Step 12:** a refused `prepare` leaves the cell unchanged. The cell checkpoint
  gets a new schema version.
- **Step 13:** gantry motion and its recordings change one time.
- **Step 16:** a failed recipe model stays failed. The label changes as D5
  decides.
- **Step 18:** with `continueOnRejection`, the task after a rejected attempt
  starts from the last accepted checkpoint.
- **Step 19:** as D4 decides.
- **Step 22:** the floor run comes from a job, so the page shows it when the job
  ends (about 6 ms for the sample shift). The run itself does not change.
- **Review of 2026-12-06:** a station step that its controller cannot complete
  ends the operation at that step as failed with `execution-error`, as a robot
  cell does; the station holds where it is for that step. Before, each advance
  failed at the same step and the page called the engine unresponsive (journey
  `station-step-fault`). A discard whose restore fails keeps the change
  prepared, and the run stops on that failure. A damaged Kitchen effect of a
  turn no longer stops the turn's recovery (journey in
  `durable-codemode-recovery.test.ts`).

Every other change is a move.

## Verification

| Step | Proof                                                                              |
| ---- | ---------------------------------------------------------------------------------- |
| 1    | A label change during the scene import; a two-cell save that opens again           |
| 2    | The two-cell and fault journeys; the list of old write sites with their events     |
| 3    | A host fault, then a dispose with no open cell                                     |
| 4    | The recovery fault journey                                                         |
| 5    | Stop before the first progress message; a new worker after a hung job              |
| 6    | A draft edit during a file read, then a run                                        |
| 7    | A chat journey with a refused control; a person without the right stays refused    |
| 8    | The recipe browser journeys; one recipe with its own run for the agent             |
| 9    | The scene journeys; the count of live textures after a dispose during the load     |
| 10   | The undo, floor plan and chat journeys; the line count of `route.tsx`              |
| 11   | Equal samples for each native journey                                              |
| 12   | The segment number after a refused `prepare`; equal samples for the other journeys |
| 13   | The gantry bake journey; a restore in the middle of a phase                        |
| 14   | The count of importers; the financier journeys                                     |
| 15   | The lint output; two equal shift reports                                           |
| 16   | Equal samples for six recipes; a failed run that stays failed                      |
| 17   | Equal scenario digests                                                             |
| 18   | Equal appliance reports; the appliance fault journey                               |
| 19   | The lint output; the objects of an abandoned save                                  |
| 20   | The chat journeys; an equal tool list                                              |
| 21   | A refused malformed request; equal parsed cell definitions                         |
| 22   | Equal floor views from the planner and the engine; no floor call of the planner    |

## Not checked

- No fault was reproduced. Each "Done when" names the journey that must show the
  fault before the fix.
- The estimates. See [Steps and status](#steps-and-status).
- The count of saved runs in production, and the values in them (D2).
- These Rust files were not read: `limits.rs`, `assets.rs`, `robot.rs`,
  `native/appliance.rs`, `appliance_espresso.rs`, `appliance_pastry.rs`,
  `pour_over_water.rs` and most of `gantry_control.rs`.
- `scripts/bakery-mujoco` was not reviewed.
- One commit landed on `dev` after the review (`c4037f21a`). It changed six
  Kitchen UI files, so some line numbers there moved.
- F12, F17 and F24 name faults that depend on timing. The review did not verify
  that a person can reach each one.

## Sound parts that stay

- TypeScript owns the plan and Rust owns the physics, with the exception of F36.
- The dependency direction: `bakery-model`, then `production-simulation`, then
  `bakery-workflow`, then the UI. The engine core imports no recipe and no browser
  global.
- The engine state as `StrictUnion` records, with invariant checkers for a loaded
  state.
- One engine for the Node journeys, the browser and the server.
- Content digests for scenarios, checkpoints, recordings and saved runs.
- `SceneHost` for the recipe scenes, and playback time outside React.
- The identity token in `BrowserProductionRun.advance`, and the reducer actions
  that carry the state that they came from.
