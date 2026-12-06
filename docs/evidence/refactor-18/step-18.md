# Refactor 18 — Step 18 evidence

Date: 2026-12-06.
Branch: `refactor-18`, after steps 10 and 16A. The change is in the package
`@kiji-kinetics/production-simulation`. No engine file, no bundle, no contract
and no Portal file changed.

All runs were on one Mac. No time in this file is a reference measurement.

## 1. The faults

- F28: the attempt chain of an appliance was three parallel maps
  (`continuations`, `checkpoints` and `checkpointDigests`). With
  `continueOnRejection`, which the Portal appliance report uses, a rejected
  attempt became the head: the next task on the same appliance resumed from
  the rejected state.
- F29: a production workcell held any attempt and any handoff. Two `throw`
  checks in the schedule and in the material view refused the combinations
  that the type permitted.
- F30: the worker pool of the bakery shift read four values in a row: the
  worker count, `stationRoles`, the demand and `baristaHelpsProduction`.
- F46: `compileProductionFinancier` had no product caller.

## 2. The change

- `appliance-execution.ts`: one `ApplianceChain` for each appliance, with the
  states `fresh`, `ready` and `faulted`. A rejected attempt makes the chain
  `faulted`, and the chain resumes from the state before it. The report keeps
  its shape: `continuations` and `checkpointDigests` come from the chains.
- `production-workcells.ts`: a production workcell is `bound` (a waiting
  attempt), `completed` (a completed attempt and its handoff) or `held` (an
  attempt that needs recovery). Only a completed workcell can hold a handoff.
  `SettledProductionWorkcell` is the operation of a native task.
  - The schedule branches on the state. Its `throw` for an unsettled attempt
    is gone.
  - The material view uses `settledAttemptAt`, which gives only the running,
    completed and recovery states. Its `throw` is gone.
  - The refusal of a loading-only result stays. It checks input from a
    person, and the type now makes the state after it impossible.
  - The two copies of the successor binding are one function, `bindPlanned`.
- `bakery-shift.ts`: `Staffing` is `solo`, `shared` or `roles` (with or
  without a barista who helps production). The compiler reads the input one
  time, and the worker pool is a switch on the staffing.
- `compileProductionFinancier`, `bindFinancierCells` and
  `financier-native.ts` are deleted. D8 keeps production on the planner, so
  nothing compiles an authored production for the engine. The three
  `native-financier` journeys tested only that path and are deleted with it.
- `compileFinancier` stays: since step 22 the floor run compiles with it.

## 3. Journeys

### The seven appliance reports

`recipe-appliance-wasm` ran before the change (branch at step 10d) and after
it. The six recipe reports and `report.json` are byte-equal or equal as JSON:
`financier`, `black-sesame`, `ginger-black-tea`, `ginger-milk-tea`,
`morning-shift`, `morning-shift-fault-restore` and the report.

### The rejected attempt (F28)

The new part of `recipe-appliance-wasm` takes the nine tasks of the morning
shift's mixer (`hobart-hl200`) and makes the second one reject: the guard opens
during the mix, and the run continues (`continueOnRejection`, as the Portal
report runs).

| Code   | The next mixer task resumed from                           | Result |
| ------ | ---------------------------------------------------------- | ------ |
| Before | the rejected attempt's checkpoint (`74bc801b…`)            | fails  |
| After  | the last accepted checkpoint (`50514724…`, the shortcrust) | passes |

### Other journeys

- In a second worktree: 20 fast journeys passed, among them `two-cell`,
  `batch-cycles`, `financier`, `floor-run`, `recovery-wasm`, `bakery-shift`,
  `morning-shift`, `six-hour-shift`, `recurring-logistics`,
  `recurring-recovery`, `live-appliance-move` and `canvas-appliance-report`.
  Seven native journeys failed there at start, because that worktree had no
  robot model files.
- On the branch after the merge: 30 journeys passed, none failed, in 1,494 s
  (`output/journeys/step18-20`). They are the seven native journeys of the
  second worktree, and the browser journeys of the production run, the
  rehearsal, the recovery, the two-cell workspace, the oven, the shift and the
  appliance report, with their prerequisites.

## 4. Not done

- The shift input keeps its three staffing fields: they are stored and
  edited values. Only the compiler reads them as one mode.
