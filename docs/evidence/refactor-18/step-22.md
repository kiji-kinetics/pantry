# Refactor 18 — Step 22 evidence: the floor shift on the engine

Date: 2026-12-05.
Branch: `refactor-18-step-22`, from `dev` at `3486f17d2`.
Part 1 (sections 1 to 5) changes the simulation package only. Part 2
(section 6) is the switch of the page. The vitrine demand (step 15) is
part 3.

All runs were on one Mac. No time in this file is a reference measurement.

## 1. The floor run on the engine

`recipes/bakery/floor-run.ts` is new. `floorRun` compiles the floor shift,
admits it and runs it on the engine. The engine decides each start, each
baker and each bake cycle. `floorView` then shows the engine run in the shape
that the floor files read (`Run`): tasks with their routes, waits, task
events, oven cycles, completions, clock steps and the end. The robot fields
(holds, reservations, handling failures) are empty.

The engine does not record a wait reason in the words of the floor. Its
blockers and the planner's wait reasons do not map one to one. So the view
reads the wait reasons from the rules that the planner uses. Those rules are
now one module, `schedule-rules.ts`. The planner and the view both import it.
A rule there decides no start.

`floorRun` returns a `Result`. The errors are: the scenario is not admitted,
the engine refuses the run, or the engine run and the floor rules disagree
(`view_mismatch`). A mismatch gives no run.

## 2. The baker choice by zone and distance

On an edited floor plan the planner chooses a baker by a score: the zone of
the baker, a preferred station and the distance. The engine took the first
free baker of a fixed list. The attended executor of a scenario now has an
optional field, `preference`: a list of bakers at places, best first. The
first entry whose baker is free and waits at that place gets the task. The
engine measures no distance.

The financier compile fills the field from the same score function as the
planner (`bakerScore`), and only for an edited floor plan with two or more
bakers. A scenario without the field is the same document as before, so its
digest does not change. The admission refuses an entry whose baker is not a
candidate of the task (`invalid_worker`, reason `not_candidate`).

The engine source changed, so the pinned execution bundle changed:
`430379769b3d` to `a9cf6743be60`, on the same runtime bundle `d8164210eeba`.

## 3. The comparison journey

`node scripts/production-simulation/run-journeys.mjs --id floor-run`

The journey runs each case through the planner and through the engine, and it
requires equal runs as whole objects: each task, baker, route, wait part,
wait reason, oven cycle, completion, clock step and the end. The cases are
the 8 cases of `financier`, a third baker and the settings of a procedure,
each on the built-in floor plan and on 2 edited floor plans ("moved" walks
around an obstacle; "wide" spreads the stations). 30 cases; all are equal.

| Case                         | Result   | End (s) | Tasks | Wait parts | Oven cycles | Tasks of each baker | Tasks with the baker choice | Run digest     |
| ---------------------------- | -------- | ------- | ----- | ---------- | ----------- | ------------------- | --------------------------- | -------------- |
| `normal@built-in`            | complete | 6198    | 33    | 24         | 3           | 19 / 5              | 0                           | `4afad71421e5` |
| `outage@built-in`            | complete | 7359    | 33    | 30         | 3           | 19 / 5              | 0                           | `9e3649f8d79f` |
| `shift-limit@built-in`       | horizon  | 1800    | 14    | 20         | 1           | 7 / 5               | 0                           | `0c84c3cbe37f` |
| `blocked-cooling@built-in`   | complete | 13428   | 66    | 200        | 3           | 25 / 23             | 0                           | `416e30d18433` |
| `whole-batch-slots@built-in` | complete | 10538   | 44    | 76         | 4           | 18 / 14             | 0                           | `d84f0d8c0836` |
| `zero-window@built-in`       | complete | 7483    | 44    | 65         | 4           | 32                  | 0                           | `3d3b6d8ef815` |
| `authored-normal@built-in`   | complete | 6857    | 33    | 34         | 3           | 20 / 4              | 0                           | `8b10e80c34f2` |
| `authored-outage@built-in`   | complete | 7470    | 33    | 39         | 3           | 20 / 4              | 0                           | `399a181a4edf` |
| `three-bakers@built-in`      | complete | 9696    | 66    | 160        | 6           | 33 / 11 / 4         | 0                           | `19e8fb3b6657` |
| `procedure@built-in`         | complete | 5782    | 33    | 24         | 3           | 18 / 6              | 0                           | `2f0863ec696f` |
| `normal@moved`               | complete | 6218    | 33    | 24         | 3           | 7 / 17              | 24                          | `4732087be9b2` |
| `outage@moved`               | complete | 7373    | 33    | 30         | 3           | 7 / 17              | 24                          | `35e252ff79a7` |
| `shift-limit@moved`          | horizon  | 1800    | 14    | 19         | 1           | 7 / 5               | 24                          | `43afb7370a56` |
| `blocked-cooling@moved`      | complete | 13487   | 66    | 202        | 3           | 25 / 23             | 48                          | `c364f05eca33` |
| `whole-batch-slots@moved`    | complete | 10560   | 44    | 76         | 4           | 16 / 16             | 32                          | `41772ba3ed88` |
| `zero-window@moved`          | complete | 7528    | 44    | 65         | 4           | 32                  | 0                           | `61446e335eef` |
| `authored-normal@moved`      | complete | 6866    | 33    | 34         | 3           | 12 / 12             | 21                          | `da2624ae2e65` |
| `authored-outage@moved`      | complete | 7480    | 33    | 38         | 3           | 9 / 15              | 21                          | `940485f58d7a` |
| `three-bakers@moved`         | complete | 9722    | 66    | 160        | 6           | 13 / 18 / 17        | 48                          | `43af10045597` |
| `procedure@moved`            | complete | 5810    | 33    | 24         | 3           | 8 / 16              | 24                          | `8d0a1aeca847` |
| `normal@wide`                | complete | 6222    | 33    | 24         | 3           | 7 / 17              | 24                          | `537243847eca` |
| `outage@wide`                | complete | 7379    | 33    | 30         | 3           | 7 / 17              | 24                          | `c83fcd181b1b` |
| `shift-limit@wide`           | horizon  | 1800    | 14    | 20         | 1           | 7 / 5               | 24                          | `c83bcf7b7b52` |
| `blocked-cooling@wide`       | complete | 13476   | 66    | 202        | 3           | 25 / 23             | 48                          | `b967fff35afe` |
| `whole-batch-slots@wide`     | complete | 10560   | 44    | 76         | 4           | 16 / 16             | 32                          | `a07eaf31c6ad` |
| `zero-window@wide`           | complete | 7527    | 44    | 65         | 4           | 32                  | 0                           | `0f3de5297354` |
| `authored-normal@wide`       | complete | 6865    | 33    | 34         | 3           | 12 / 12             | 21                          | `a9b4d130423d` |
| `authored-outage@wide`       | complete | 7486    | 33    | 38         | 3           | 9 / 15              | 21                          | `fb68427a3146` |
| `three-bakers@wide`          | complete | 9728    | 66    | 160        | 6           | 13 / 19 / 16        | 48                          | `465858841e8c` |
| `procedure@wide`             | complete | 5806    | 33    | 24         | 3           | 8 / 16              | 24                          | `6896ea4307b1` |

The engine run and the view take 3 to 14 ms for one case.

The baker choice changes the run: with three bakers the split of the tasks
is 33 / 11 / 4 on the built-in plan and 13 / 18 / 17 on the "moved" plan.

The view fails closed. The journey gives the view an engine run with a rack
for six trays and an input with a rack for two. The answer is the error
`view_mismatch`, "The engine started past: Cooling full: batch A", at 1978 s.

A procedure gives the floor run its settings, and nothing else. The
`procedure` case uses other durations for each of the seven operations. The
journey does not read a procedure record.

## 4. Other checks

| Check                                                                                                                                                   | Result |
| ------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ |
| `check:types` of the simulation package                                                                                                                 | Passed |
| Journeys `financier`, `schedule-layout`, `oven-engine`, `batch-cycles`, `two-cell`, `host-session`                                                      | Passed |
| `lint:physics-bundle`, `lint:clones`, `lint:unused`, `lint:layers`, `lint:entry-exports`, `lint:file-size`, `lint:state-machines`, `lint:journey-index` | Passed |

## 5. Merged beyond the request

- The planner and the view share the wait rules, the baker score, the oven
  cycle start and the step bookkeeping (`schedule-rules.ts`). The planner
  file lost 181 lines.
- The planner gives the wait reason "outage" for a manual rule with no
  assigned baker, while no baker is absent. The label is "All workers are
  busy". The shared rule keeps this result, because a move changes no result.
  It is a fault to correct in its own change.

## 6. Part 2: the page on the engine

Each floor caller now asks the engine for its runs: the page mount, the
sample, a walk change, rush scaling, the procedure, the demo presets, the
agent preview and `run_shift`. No floor file calls `simulate`, `runProcedure`
or `simulateSteps`. `runProcedure` is gone; `procedureRun` replaces it and
returns a `Result`.

The floor run is a job. `floor-shift.ts` holds the jobs of the page in one
queue (`FloorJobs`): each job reads the state that the job before it left, so
no answer replaces a newer one. The reducer keeps the inputs and receives the
runs. A run carries its whole input (`floorRunInput`), and an undo entry keeps
these inputs (`FloorInputs`), not a run: an undo and a redo run the engine
again. If the engine refuses a shift, the page keeps its shift and shows the
reason. `run_shift` answers the agent with the same reason.

`simulate` stays an export of the planner for the `schedule-layout` journey.
`simulateSteps` and `simulateProduction` stay for the robot rehearsal.

Checks of the page in a browser (`workflow-preview.html`, Vite, this branch).
The end of the seek control is the end of the shown run in seconds.

| Action                              | End (s)    | Notice                                                |
| ----------------------------------- | ---------- | ----------------------------------------------------- |
| Page mount                          | 6147       | Shift ready                                           |
| Run with 5 batches                  | 7200       | Both scenarios recalculated                           |
| Undo, then redo                     | 6147, 7200 | Shift ready, then the notice of the run               |
| Demo "One worker"                   | 6319       | Demo ready                                            |
| Undo, then redo of the demo         | 6147, 6319 | Shift ready, then Demo ready                          |
| Demo "Oven breakdown"               | 7200       | Demo ready                                            |
| Rush "Quiet morning" (rush scaling) | 6152       | Scaled shift to 2 batches, 2 workers and 4 oven trays |

The console showed no error of the page.

| Check                                                                                                                                  | Result |
| -------------------------------------------------------------------------------------------------------------------------------------- | ------ |
| `check:types` of the simulation package and of the bakery model; the Portal types; the platform E2E types of the 3 changed files       | Passed |
| Journeys `floor-run`, `financier`, `schedule-layout`                                                                                   | Passed |
| `bakery-workspace-runs-panel` (7 cases) and the other Kitchen `node --test` files                                                      | Passed |
| `lint:file-size`, `lint:unused`, `lint:entry-exports`, `lint:clones`, `lint:kitchen-dom`, `lint:state-machines`, `lint:physics-bundle` | Passed |

Not run: the browser journeys (`financier-browser` reads
`production-run-preview.html`, not this page) and
`verify-ingredient-concurrency`, which needs the output of another browser
journey.

Removed with the switch: 4 unit test files that read a planner run
(`schedule`, `procedure`, `task-events`, `equipment-timeline`), and the
helpers that only they used (`workerAt`, `along`, `operationWait`,
`operationForRun`).

## 7. Part 3: the vitrine demand as a parameter (step 15)

The simulation package kept the customer demand in module variables and read
`localStorage`. Now it keeps the rules only: the rush presets, the order
templates, `recommendedCapacityForRushPreset` and the type `VitrineDemand` (a
rush preset with the edits of a person). The store is a file of the page,
`vitrine-demand-store.ts`: the active preset, the edited orders, the undo
events, the listeners and the browser storage. `vitrine-order-storage.ts` is
gone from the package.

Each query takes the demand as a parameter, with no default: `vitrineStockAt`,
`summarizeVitrineShiftService`, the two exports of the shift service and
`recommendedCapacityForRushPreset`. The page passes `vitrineDemand()`.

The `floor-run` journey has a new case. It reads the floor run of the engine
for the sample shift, and it asks for the shift report of the vitrine:

| Demand                            | Orders | Fulfilled |
| --------------------------------- | ------ | --------- |
| "Normal morning", two calls       | 8      | 8         |
| "Normal morning" and 1 more order | 9      | 8         |
| "Weekend rush"                    | 12     | 9         |

The two calls with the same run and the same demand give equal reports. A
call with another demand changes no later report of the first demand.

In the browser, after a new load of the page: "Weekend rush" scales the shift
to 5 batches, 3 workers and 6 oven trays (end 8462 s); an undo gives the
normal shift (6147 s) and a redo gives the rush shift again; "Quiet morning"
scales to 2 batches (4985 s). The console of that load showed no error.

| Check                                                                                                                                              | Result |
| -------------------------------------------------------------------------------------------------------------------------------------------------- | ------ |
| `lint:kitchen-dom` (232 files in 3 packages name no browser global)                                                                                | Passed |
| `check:types` of the simulation package; the Portal types                                                                                          | Passed |
| `lint:unused`, `lint:entry-exports`, `lint:clones`, `lint:file-size`, `lint:layers`, `lint:journey-index`, `lint:doc-links`, `lint:physics-bundle` | Passed |
| Platform E2E `chat-kitchen-observation` and `bakery-runs` (5 cases, on part 2)                                                                     | Passed |
