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

## 10b. Undo entries as data (F17)

### The fault

An undo entry of the Simulator page was a closure over the page. The entries
stayed in the history after the page unmounted, and each then did nothing. An
undo of a shown shift wrote the old `run` and `scenario` back whole, so the
draft revision went down. The agent uses that revision as a token, so a draft
that it read before could look current again. The undo also kept the surface
epoch.

### The change

- `page-history.ts` is new. A page entry is data: a label and two page actions
  (`variant`, `compareOutage`, `draft`, `draftDiscarded`, `floorInputs`,
  `shift`). `applyPageHistory` is the one function that applies them.
- The history store keeps two kinds of entry. A store entry (the floor plan, the
  vitrine demand) acts on a module store that lives as long as the page module,
  so it keeps its functions. A page entry is data, and the store applies it
  through the page that is attached.
- The route attaches its applier on mount. On unmount it detaches it, and the
  store drops the page entries.
- An undo of a shown shift is the reducer action `shiftRestored`. It restores
  the runs and the scenario, moves the draft revision on and moves the epoch.
- The undo of "Compare outage" now keeps the selection that the reducer gives
  for the restored run. Before, it wrote the old view back over it.

### Journey

`page-undo-browser` is new. It mounts the page with a workspace connection,
edits Batches, applies it, undoes the run, and then mounts the page again.

| Check                                     | 10b               | 10a                   |
| ----------------------------------------- | ----------------- | --------------------- |
| Draft revision: start, edit, Apply, undo  | 0, 1, 2, 3        | 0, 1, 2, 1            |
| Surface epoch after Apply, after the undo | 1, 2              | the undo keeps it     |
| Finish after the undo                     | ~07:42, as before | not reached           |
| Undo after the page mounts again          | disabled          | not reached           |
| The journey                               | passes            | fails at the revision |

On 10a the journey stops with "The undo moved the draft revision back: 2 to
1." `simulator-undo-redo-browser` and `store-layout-browser` pass with 10b.

## 10c. The room states in the package (F48, first part)

`customerRoomStatesAt` and `workerRoomStateAt` decide where each worker and
each customer stands at one time of a shift. They were 700 lines of
`scene.ts` and used no browser global.

- They moved to `packages/production-simulation/src/floor/room-occupants.ts`.
- They read the open floor plan through `RoomGeometry`: the walk, the hand-off
  points, the poses and the stand points. The page builds it with
  `roomGeometry(planId, obstacles)` from its floor-plan store.
- A customer has a `status` value, not a text. The page writes it in its
  language (`customerStatusText`).
- Three repeated walk blocks became `walkingState` and `benchWalk`; the clone
  baseline went down by two pairs.

`scene.ts` went from 2,943 to 2,211 lines. The scene journeys pass:
`scene-host-browser`, `spatial-events-browser`, `playback-render-browser`,
`scene-lighting-browser`, `morning-shift-browser`, `six-hour-shift-browser`,
`store-layout-browser` and `floor-plan-geometry-browser`. The chat journeys
pass as well.

## 10d. One view state (F16)

### The fault

The view of the page lived in five places: the replay, the workspace kind, the
prepared recipe of the shell, the recipe of the production workspace, and the
persistent-oven flag of the route. Each switch was a row of calls in a set
order, from four components. The shell copied the end of a recipe view back
into its own state after each update. Any recipe view, not only the oven, set
the flag, so the agent was refused there with the text "persistent oven".

### The change

- `page-view.ts` is new. `applySimulatorPageAction` is the one transition for
  each open and close: `recordingOpened`, `recordingClosed`,
  `productionOpened`, `productionClosed`, `recipeOpened`, `recipeClosed` and
  `recipeReleased`.
- The reducer holds the open recipe view (`view.recipe`, with the view it came
  from) and the Recipes section of a production (`view.catalogSection`). The
  shell, the recording viewer and the production workspace read them; none of
  them keeps a copy.
- The route has one `page` action. It stops the frame, pauses the playback and
  stops a browser run, and then applies the transition.
- "A recipe view is open" comes from the reducer (`recipeViewOpen`). The route
  registers the agent surface when it closes and removes it when it opens; the
  reducer moves the epoch in the same transition. The agent's refusal names the
  recipe view.
- A close of the production or of the recording viewer also closes the recipe
  view, so no other close can leave the agent refused.
- The agent's `production_start` uses `productionOpened`.

### Journeys

31 journeys pass, among them every journey that opens or closes a view:

- recording viewer: `recording-rehearsal-browser`, `robot-selection-browser`,
  `spanner-oven-browser`, `engine-jobs-browser`, `playback-render-browser`,
  `scene-host-browser`, `floor-plan-geometry-browser`;
- production and its Recipes list: `oven-workspace-browser`,
  `appliance-report-browser`, `oven-authoring-browser`,
  `shared-artifacts-browser`, `session-activity-browser`;
- rehearsal runs: `ur5e-rack-browser`, `rehearsal-faults-browser`,
  `tray-layout-drag-browser` and its fallback, `rehearsal-presets-browser`,
  `run-job-browser`;
- recipe views and Back: `factory-controls-browser`,
  `ginger-milk-tea-browser`, `two-cell-workspace-browser`,
  `black-sesame-browser`, `persistent-chat-browser`;
- the agent and the history: `chat-production-browser`,
  `chat-scheduled-browser`, `page-undo-browser`,
  `simulator-undo-redo-browser`.

## 10e. No forwarders in the production workspace (F43)

`production-workspace.tsx` had 85 methods that only forwarded to five mixin
objects with `.apply(this, args)`. A codemod with the TypeScript parser
(kept in the session notes, not in the repository) changed three things:

- Each mixin method became a module function that takes the workspace as its
  first parameter. The functions that only their own module calls are not
  exported.
- The 85 forwarders left the class.
- Each call names the module: `RecipeFiles.showRecipe(this, recipe)`, or a
  bound function where the page passes a callback.

| Lines                              | Before | After |
| ---------------------------------- | ------ | ----- |
| `production-workspace.tsx`         | 1,945  | 1,543 |
| The workspace and its four modules | 5,882  | 5,613 |

The functions still act on the component: they read its props and state and
call `setState`. They do not yet take a state and return actions, as the plan
asks; most of them render or run effects.

## F48, second part

- `nextEventTime` in the package's `playback-state.ts` finds the next event
  time. The page only chooses the events of the open view.
- `rushScaledSettings` and the type `RushCapacity` moved from the page to the
  package's `vitrine-demand.ts`, beside `recommendedCapacityForRushPreset`.

### Journeys

One run on the branch with 10e, the second part of F48 and step 16A
(`output/journeys/step10e`): 31 journeys passed, none failed, in 1,736 s. The
run took the 27 journeys of the production workspace, the oven and recipe
views, the rehearsal, the playback, the shift and the chat, with their
prerequisites.

## Not done

- The F43 functions take the workspace, not a state, and return no actions.
- The run of every browser journey waits for the end of step 10.
