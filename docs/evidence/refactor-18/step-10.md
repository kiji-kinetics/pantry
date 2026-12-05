# Refactor 18 — Step 10 evidence

Date: 2026-12-06.
Branch: `refactor-18`, after step 14, rebased on `dev`. The change is in the
Portal only. No engine file, no bundle and no contract changed. The wire
values of the agent surface did not change.

All runs were on one Mac. No time in this file is a reference measurement.

## 10a. The agent executor and one floor-plan command function (F18)

### The fault that step 22 added

Step 22 moved the floor shift to the engine. Since then, a floor-plan change
starts an engine job, and the job moves the surface epoch when the state
receives the new run. The route still answered the agent's floor-plan command
as soon as the store changed, before the job ended.

The server accepts the receipt of `rotate_equipment`, `set_equipment_angle`,
`move_equipment`, `toggle_opening`, `select_floor_plan` and `reset_floor_plan`
only when its surface shows the epoch of the command plus one. The early
receipt showed the old epoch. The server answered `409 Conflict`
(`surface_effect_receipt_invalid`) to each post of the receipt, and after the
deadline (20 s) the chat showed "Kitchen delivery began, but its final browser
outcome is unknown."

The Plan 81 chat journey shows it at "The chat shows the three actions with
receipts". On `dev` the journey fails there, and the Worker log has one
`409 Conflict` for each post of the rotate receipt.

### The change

- `floor-plan-commands.ts` is new. `applyFloorPlanCommand` is the one function
  that changes the floor plan for the person and for the agent: rotate, angle,
  move, opening, select, interior and reset. It answers after the store
  changed, or refuses and leaves the store unchanged.
  `runFloorPlanSurfaceCommand` first checks that the plan the agent read is
  still the open plan.
- The reducer no longer answers for a floor-plan command. The seven
  floor-plan cases left `bakery-surface-commit.ts`.
- `surface-executor.ts` is new. The agent executor left `route.tsx`. The route
  gives the executor a host object: the state, an update, the notices, the
  engine jobs and the scene hooks.
- A floor-plan command that changes the routes of the shift answers after the
  engine job ran and the state has the new run. The receipt shows the one new
  epoch. If the engine job fails, the answer is `simulation_failed` and says
  that the floor plan changed.
- The scene view and the interior control call `applyFloorPlanCommand`.
- Every refusal in the executor uses `rejectedCommand`.

| `route.tsx` | Before | After |
| ----------- | ------ | ----- |
| Lines       | 2,986  | 2,117 |

### Journeys

| Journey                       | 10a    | Before 10a (after step 14) |
| ----------------------------- | ------ | -------------------------- |
| Plan 81 chat (38 checks)      | passes | fails at the rotate        |
| `simulator-undo-redo-browser` | passes | passes                     |
| `floor-plan-geometry-browser` | passes | passes                     |
| `store-layout-browser`        | passes | passes                     |
| `tray-layout-drag-browser`    | passes | passes                     |
| `session-activity-browser`    | passes | passes                     |
| `chat-production-browser`     | passes | passes                     |
| `chat-scheduled-browser`      | passes | passes                     |
| `persistent-chat-browser`     | passes | passes                     |

The Plan 81 run before 10a (and on `dev`) shows one `409 Conflict` in the Worker log for each
post of the rotate receipt. The run with 10a shows none, and the chat shows the
receipts of the rotate, the floor plan, the interior, the door, the move, the
angle, the undo and the reset.

The Plan 81 member check was out of date. It expected
`organisation_role_insufficient` when an operator reads
`GET /chat/surface-effects`, but FND-05 gives that route to operators, and the
route reads only the effects of the person's own browser. The check now asserts
the outcome: the member's refused request left no effect for the member or the
owner, and the room stays Asakusabashi.

A first run of the chat journeys failed in 10 s with "Cannot read properties
of null (reading 'capture')". The dev server had served a hot-updated copy of
the surface registry, so the journey and the route held two registries. A new
dev server fixed it; no code changed.

## Not done

- 10b to 10e: undo entries as data (F17), the room states in the package
  (F48), one view state (F16) and the forwarders of the production workspace
  (F43).
- The run of every browser journey waits for the end of step 10.
