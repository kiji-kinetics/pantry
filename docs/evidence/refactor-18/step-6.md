# Refactor 18 — Step 6 evidence

Date: 2026-12-06.
Branch: `refactor-18`, from `dev` at `27c797261`.
The change is in the Portal only. No engine file, no bundle and no contract
changed. The wire values of the agent surface did not change.

All runs were on one Mac. No time in this file is a reference measurement.

## 1. The fault (F13)

Before this step the production session had eight flags and nullable fields:
`reading`, `openingDefinition`, `savingDefinition`, `pending`,
`rehearsalReview`, `replacement`, `preview` and `layout`. Each component sent
a `Partial<ProductionSession>` through the action `productionSessionChanged`.
The workspace component kept a `generation` counter, and the rule "the session
is busy" had five copies.

A draft edit during a file read moved `generation`. The read then never
cleared `reading`, so Run, the file input and navigation stayed refused until
the page was opened again.

## 2. One activity (6A)

`production-activity.ts` is new. `ProductionActivity` is idle, reading (a
file), opening (a saved definition or a shared run), saving (a definition) or
preparing (a compile, a preview, a review or an acceptance). Each busy variant
holds a token. `productionBusy` is the one answer to "the session is busy".

- `productionActivityStarted` starts an activity and returns nothing to wait
  for. `productionActivitySettled` names its token: the reducer ends the
  activity only while the token is current, and then applies the result. An
  older operation cannot end or change a newer one.
- The end comes before the result, because the guards of a result (for
  example `canReplaceProduction`) refuse a busy session.
- The reducer decides by the token, not the route. A start made after an
  `await` is not in the route's `this.state` yet, so a check there missed it.
- A draft edit, an applied preview, a resolved saved run and a discarded
  candidate cancel only a preparation. The component has no `generation`.

## 3. One review (6B)

`production-review.ts` is new. `ProductionReview` is none, recording (a
candidate), run (a saved run), rehearsal (a change), replacement (a
production replacement) or layout (a rack translation). It replaces `pending`,
`rehearsalReview`, `replacement` and `layout`.

- A session shows one review. Opening a review closes the one before it.
- A rack layout review waits while another review waits for a decision: the
  page hides the layout editor, the agent is not offered `prepare_layout`, and
  the reducer refuses it. Before, a layout review could stay hidden under a
  rehearsal change and come back after a discard.
- A run start and a run result refuse when a review waits (`reviewBlocks`).
  Before, the result check missed an open replacement.
- One merge rule (`currentReview`): a stale replacement or saved run closes; a
  new plan closes a rehearsal change and a layout review, unless the change
  opens the layout review.
- The agent epoch moves when the candidate or the saved run changes, and no
  longer when an empty review is written again.

## 4. Typed actions (6C)

No component sends a patch now. `productionSessionChanged` is gone; the
reducer has one internal function, `changeProduction`. The components send
typed actions: a notice, the scene status, the financier preset, the manual
task, a prepared production or rehearsal, a failed preparation, an opened
definition, a verified save, any other save outcome, a started conversion, and
the opening and closing of a review.

- The reducer builds each change from the session that it changes. Before, a
  component built the patch from its props after an `await`, and the props
  can lag behind the state: a save outcome could set the identity of an older
  draft, and a prepared run could take an old operation.
- A verified save that also attaches the run is one transition. Before, it
  was two patches.

## 5. Journeys

`session-activity-browser` is new. It opens a prepared production, holds the
browser's file read (`Blob.prototype.text`), opens "not-a-run.json", edits the
draft during the read ("Use Robot cold transfer"), and releases the read.

| Check, after the read ends | Step 6 | `dev` at `27c797261` |
| -------------------------- | ------ | -------------------- |
| Run in browser enabled     | yes    | no                   |
| The file input enabled     | yes    | no                   |
| The journey                | passes | fails here           |

The old code shows "Scenario draft changed…" and keeps Run and the file input
disabled. With the step 6 code, Run then starts a browser run, and Stop ends
it.

No journey saved or opened a production scenario copy, and 6C changes that
code. `oven-authoring-browser` now does it after its oven route, on its fixture
store:

- It loads the saved procedure, names the copy, unchecks the robot transfer of
  tray A1, previews and saves. It holds the save request.
- During the save, "Saving…" shows and "Preview scenario" is disabled. The
  journey then changes the robot transfer of tray B1.
- After the save: "Saved and verified … Current draft has newer changes." The
  edit of tray B1 stays in the draft.
- After a reload it opens the copy: tray A1 is unchecked, tray B1 has the
  default, the name is the saved name, and "Save scenario copy" is disabled.
  The fixture store has exactly one copy.

## 6. Checks

- `tsrs --noEmit` passes for `apps/portal`, with the type fixtures of the
  review.
- `pnpm lint:source`, the journey index check, `git diff --check` and the 6
  Portal node tests pass.
- The page journeys of the production session ran after each commit, on a new
  dev server:

| Commit | Journeys                       | Result              | Time     |
| ------ | ------------------------------ | ------------------- | -------- |
| 6A     | 16 asked and their inputs (18) | 16 passed, 1 failed | 17.4 min |
| 6B     | 17 asked and their inputs (18) | 18 passed           | 16.1 min |
| 6C     | 17 asked and their inputs (18) | 18 passed           | 15.9 min |

The one failure of 6A was `authored-continuation`: the new worktree had no
release build of `crates/bakery-native`, so `ur5e-rack-browser` was skipped.
After `cargo build --release` in that crate, both passed in 6B and 6C.

The journeys cover the rehearsal faults, presets, robot selection, the tray
layout drag (both modes), the recording rehearsal, the UR5e rack, the oven
workspace and authoring, the shared artifacts, the ingredient concurrency, the
run job, the persistent chat, and the agent production and scheduled
simulations (`chat-production-browser`, `chat-scheduled-browser`).

## 7. Not done and not checked

- `preview` stays a field of the session. It is the compiled draft, not a
  review, and the replacement and run reviews compare against it.
- The route keeps its own copy of the side effects of an action (pause the
  playback, stop the robot run, end a replaced run). Step 10 moves the agent
  executor and the view state.
- A rack layout draft that waited under another review is gone after that
  review closes. The person drags the rack again.
