# Refactor 18 — Step 22 evidence, part 1: the floor view and the comparison

Date: 2026-12-05.
Branch: `refactor-18-step-22`, from `dev` at `3486f17d2`.
This part changes the simulation package only. No Portal file changed, so
the page still runs the planner. Part 2 is the switch of the page.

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
