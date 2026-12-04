# Refactor 18 — D8 sizing: the Simulator page and the schedule planner

Date: 2026-12-04.
Status: the owner chose option B on 2026-12-04. It is step 22 of
[Refactor 18](refactor-18.md). Read-only: no product code changed.

The measurement read `dev` at `38920b516`. Three reads of the code ran in
parallel, and each claim that this file uses was read again at its line. One
script timed the two planners on one Mac; no other code ran.

## Result

The Simulator page has two parts on the schedule planner, and they have very
different costs.

| Part                                   | What a person does                                                                                                                                   | Engine today                                                                                                                        | Cost of the move                         |
| -------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------- |
| The floor shift                        | Plans a financier shift with bakers, stations, the oven and the rack; compares it with an oven outage; edits the floor plan; reads the vitrine stock | Gives the same task times, bakers, tray moves and oven cycles in 8 cases (`financier` journey). Runs the sample shift in about 6 ms | About 9–14 days                          |
| The robot rehearsal (production pages) | Authors trays for robot cells, accepts recordings, adds faults and successors, runs the physics in the browser, reviews the run                      | Refuses most of it: one tray, no successor, no fault, no rehearsal procedure, nominal cases only (`financier-native.ts:22-50`)      | About 35–60 days, of which about 10 Rust |

Recommendation: move the floor shift to the engine, and keep the robot
rehearsal on the planner for now. Steps 5B and 6 then run on the rehearsal as
written, because a person meets F12 and F13 there today. The future of the
rehearsal (move, remove or keep) becomes its own decision with the cost above.

## 1. What runs on the planner

The planner is `recipes/bakery/schedule.ts` (`simulateSteps`, lines 554 to
1330). It returns a `Run` (`schedule-types.ts:427-447`). The Kitchen server
does not import it; its schedule tool runs the engine (`runRecordedSchedule`).

| Part                | Planner calls                                                                                                                                                                                                                                   | Files that read a planner run                                                                                                                                               | Lines  |
| ------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ |
| The floor shift     | `simulate` at `simulator-state.ts:685`, `709` (page mount, "Use local sample"), `786-787` (Run, a walk change, rush scaling, the agent's `run_shift`); `procedure.ts:24`; `demo.ts:129-130`; the agent preview `bakery-surface-prepare.ts:1519` | The scene, the timeline, the inspector, the equipment lanes, the results, the comparison, the measured-shift import, the vitrine inputs and the order arrivals (17 files)   | 10,784 |
| The robot rehearsal | `simulateProduction` at `simulator-state.ts:1448` (accept a recording), `1479` (commit a browser run), `1521` (reset it); `browser-production-run.ts:128` (each next step); `scheduled-rehearsal.ts:73`                                         | The production workspace, its author and surface views, its queries, the rehearsal authoring, the draft, the run review, the browser run, the production session (13 files) | 7,837  |
| Both                | —                                                                                                                                                                                                                                               | `route.tsx` (undo keeps the whole run, `1840-1862`), `simulator-state.ts`, the four `bakery-surface-*` modules of the agent                                                 | 9,343  |

Outside the page:

- Package: `simulator/` (demo, procedure, selection, equipment timeline, run
  comparison, production execution), `production-material.ts`,
  `shift-report.ts` (the vitrine service) and `vitrine-stock.ts` read a planner
  run. `financier.ts` uses only the `resolve*` builders to make engine input,
  and the compiled revision hashes that input: a move keeps the builders.
- Journeys: 15 scripts call the planner. The floor uses 3 (`financier`,
  `financier-browser`, a part of `schedule-layout`). The rehearsal uses 11: 7
  test a rehearsal feature (`authoring`, `material`, `authored-continuation`,
  `chat-scheduled-browser`, `chat-scheduled-artifacts`,
  `rehearsal-faults-artifacts`, `rehearsal-presets-artifacts`), and 4 use the
  planner only as a reference. `oven-financier` uses only a builder.
- Unit tests: `schedule`, `procedure`, `task-events` and `equipment-timeline`
  (`*.test.mjs`, 933 lines) read a planner run. Three Platform E2E files and
  one Platform test call `initialSimulatorState`, which runs the planner.
- Stored data: no D1 table holds a planner run. Saved rehearsal files in R2
  (`bakery-production-workcells` v3–9, `bakery-rehearsal-run` v1–4,
  `bakery-run-snapshot.ts:132`) hold planner input, and the Portal schedules
  them again with `simulateProduction` when it opens them. The production
  scenario entity stores the variant, the manual tasks, the dependencies and
  the route (`production-scenario.ts:149-306`). Nobody counted these files in
  production.

## 2. Each planner feature and the engine

Estimates come from the size of the code and are upper limits (steps 1 to 4
took less than their estimates). "Results change" means that a run of the same
input gives other times or outcomes after the move.

| Feature                                                                             | Part      | Engine today                                                                                                                                                                                     | Work                                                                                                                 | Days        |
| ----------------------------------------------------------------------------------- | --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------- | ----------- |
| Bakers, stations, oven cycles, rack places, release times, deadlines, manual tasks  | Floor     | Supported. `compileFinancier` gives equal task times, bakers, tray moves and oven cycles in 8 cases (`verify-financier-journey.mjs:105-157, 343-375`)                                            | None                                                                                                                 | 0           |
| The outage variant, the horizon and blocked ends                                    | Floor     | Supported (`completed`, `blocked`, `stopped-at-limit`)                                                                                                                                           | A map to `complete`, `horizon`, `blocked`                                                                            | in the view |
| Baker choice by zone and distance on an edited floor plan                           | Floor     | Absent. The engine order is fixed (`engine-workers.ts:20`). The planner scores zone, station and distance only when the floor plan has a layout (`schedule.ts:1393-1421`)                        | The same score as a scenario option, for a scenario with a layout                                                    | 1–2         |
| The `Run` view: intervals with waits, task events, cycles, completions, clock steps | Floor     | The data exists (events, scheduling history, `runResults`). No view gives the planner shape. The parity journey does not compare waits or task events                                            | A floor view from an engine run                                                                                      | 3–4         |
| Several trays in a batch                                                            | Rehearsal | Supported on the station route (default 2 trays). Refused on robot cells (`financier-native.ts:23`, `financier.ts:706`); recovery takes one carrier (`engine-recovery.ts:72`)                    | One carrier for each tray, and a lot split at the rack                                                               | 3–4         |
| Successors and continuations                                                        | Rehearsal | Refused (`financier-native.ts:24, 46`; `financier.ts:383, 525`)                                                                                                                                  | TS dispatch from the live cell; Rust: the case for each task, not for each cell (`cell.rs:76-79`). Recordings change | 5–7         |
| Injected faults: absent baker, cell outage, handling failure, assumed recovery      | Rehearsal | All refused on robot cells (`financier-native.ts:25`). An absent baker exists in the engine; a cell outage and an injected handling failure do not. The engine recovery is physical and can fail | Each fault as engine input. Results change: the recovery time comes from physics                                     | 7–11        |
| The rehearsal procedure                                                             | Rehearsal | Refused (`financier-native.ts:22`); no compiler takes only chain steps                                                                                                                           | TS compiler; Rust if one cell must take two skill sets (not confirmed)                                               | 2–8         |
| Slip, blocked, unreachable and closed-door cases; rack-translation layouts          | Rehearsal | Refused (`financier-native.ts:49-50`); the persistent cell is `Layout::Fixed` only                                                                                                               | Rust                                                                                                                 | 3–5         |
| Production material                                                                 | Rehearsal | The engine has a material history; the projection reads a planner run (`production-material.ts:261`)                                                                                             | The projection from the engine history                                                                               | 2           |
| Rehearsal views, browser run and production session on engine runs                  | Rehearsal | The oven workspace has these for one tray (`oven-workspace.tsx`, `OvenTaskViews`, `WaitExplanationView`)                                                                                         | Move the 13 files to engine views                                                                                    | 8–12        |
| Rehearsal journeys, saved rehearsal files, two engine releases and new recordings   | Rehearsal | —                                                                                                                                                                                                | 7 rewrites, 4 deletions; a converter or a refusal for old files; capture again                                       | 6–10        |

Two facts set the risk of the rehearsal move:

- The page plays back recordings that a person accepted. The engine runs MuJoCo
  for each task. The times and the outcomes of a rehearsal change, and an old
  rehearsal file keeps no evidence.
- The planner's faults are timed assumptions. The engine's are physical
  attempts that can fail. Exact parity is not possible, so the owner must
  accept the new behavior.

The timing of the floor shift (sample settings, built-in floor plan, three runs
each, after the first):

| Shift  | Planner | Engine (compile + run) | End, both |
| ------ | ------: | ---------------------: | --------: |
| Normal |  0.3 ms |                  ~7 ms |   6,198 s |
| Outage |  0.4 ms |                  ~6 ms |   7,200 s |

The engine is fast enough to run on each edit. It is asynchronous, so the page
gets the run as the result of a job, not inside the reducer.

## 3. Options

| Option                                                         | Days   | End state                                                                                                                                                                     |
| -------------------------------------------------------------- | ------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A. Keep the planner; run 5B, 6, 14, 15 and step 10 as written  | ~17    | Two planners for the whole page. A later move changes the same code again                                                                                                     |
| **B. Move the floor shift; keep the rehearsal on the planner** | ~18–25 | The floor, the oven route and the server tools run one engine. The planner has one user, the rehearsal. F12 and F13 are closed on the rehearsal                               |
| C. B, then move the rehearsal                                  | +35–60 | One planner. Two engine releases and new recordings. Rehearsal results change                                                                                                 |
| D. B, then remove the rehearsal from the page                  | +4–6   | One planner. The oven workspace is the only robot path. Lost: several trays on a robot cell, successors, injected faults, the slip and blocked cases, the rehearsal procedure |

Option B in days:

| Work                                                                                                       | Days |
| ---------------------------------------------------------------------------------------------------------- | ---- |
| The new step: the floor shift on the engine (section 4); it includes step 15 and the floor part of step 10 | 9–14 |
| Step 5B on the rehearsal, as written                                                                       | 3    |
| Step 6 on the rehearsal, as written                                                                        | 5–6  |
| Step 14, smaller: `schedule.ts` exports only what the rehearsal needs                                      | 1–2  |

Option D conflicts with current work: the Simulator UI session changed the
production pages on 2026-12-04 (`38920b516`). C and D need their own decision
after B.

## 4. The floor shift on the engine (option B, new step)

1. The baker choice by zone and distance becomes a scenario option. Only the
   floor shift asks for it, so no other engine result changes. 1–2 days.
2. A floor view from an engine run gives what the floor files read: intervals
   with waits, task events, oven cycles, completions, clock steps and the end.
   The planner's robot fields (holds, reservations, handling failures) are
   empty on the floor. 3–4 days.
3. The floor run is a job: the reducer keeps the inputs and receives the run.
   An undo entry keeps inputs, not a run (the floor part of F17). 2–3 days.
4. Each floor caller uses the engine: the page mount, the sample, a walk
   change, rush scaling, the procedure, the demo presets, the agent preview and
   `run_shift`. The vitrine takes its demand as a parameter (step 15, F27).
   2–3 days.
5. Journeys: before the switch, one journey compares the floor view with the
   planner for the 8 cases of `financier`, the authored rules, an edited floor
   plan and the procedure, and the evidence records it. After the switch,
   `financier` and `financier-browser` run the page on the engine. The four unit
   tests that read a planner run go. The Platform files that call
   `initialSimulatorState` follow its new form. 1–2 days.

Done when: the comparison journey passes before the switch, and after it no
floor file calls `simulate`, `runProcedure` or `simulateSteps`.

## 5. What this sizing did not check

- How often an edited floor plan gives another baker choice. Item 1 of section
  4 measures it.
- How well the engine's scheduling history gives the planner's wait intervals
  and task events. Item 2 measures it.
- If the rehearsal needs one robot cell with two skill sets (the Rust part of
  the rehearsal procedure).
- The count of saved rehearsal files in production. A read-only count is one
  hour, and it decides between a converter and a refusal in option C or D.
