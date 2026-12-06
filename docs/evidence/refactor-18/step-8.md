# Refactor 18 — Step 8 evidence

Date: 2026-12-05.
Branch: `refactor-18`, from `dev` at `868e6fbd7`.
The change is in the Portal only. No engine file and no contract changed.

All runs were on one Mac. No time in this file is a reference measurement.

## 1. One recipe run (F20)

`shared/recipe-run.ts` is new. `RecipeRunStatus` has the states review,
loading, running, paused, completed, blocked and failed. One reducer,
`stepRecipeRun`, takes a status and an event and returns the next status. The
events are start, pause, outcome, reset, load, loaded, fail and seek.

- `loading` is the one state that the plan did not list. The pastry bench
  solves its run in a worker before it plays it.
- `blocked`: the model ended with a failure of the recipe. `failed`: the run
  could not execute.
- A seek names whether the model can play on from the new time. The shared
  playback only steps on, so a seek pauses a running run and keeps an ended
  one. The café shift and the pastry bench can play on, so a seek shows the
  end, the start (review) or a paused run.

The four implementations now use it:

| View                                          | Before                                                       | Now                                                       |
| --------------------------------------------- | ------------------------------------------------------------ | --------------------------------------------------------- |
| Shared playback (`RecipePlayback`, 6 recipes) | Wrote the status at each change                              | Sends events                                              |
| Siphon                                        | Its own copy of the playback: engine, timer, frames, notices | Uses `RecipePlayback` with its own tick, step and notices |
| Café shift                                    | Its own status writes, with "ready"                          | Sends events; its engine keeps step and seek              |
| Pastry bench                                  | Its own status writes                                        | Sends events                                              |

The siphon copy of the playback is gone; the copy ratchet fell by 2 copies
(26 lines). `RecipePlayback` takes the options that the siphon needed: a
running and a paused notice, the steps of a tick, the tick time and the warp
step.

Run again is one path in each view: a reset event, then a start.

## 2. The typed status in the layout (F20)

`RecipeWorkspaceLayout` and `RecipeRunControl` take `RecipeRunStatus`. The run
bar takes `RunStatusWord`: the status of a recipe run, of the engine view or of
a run session. The siphon and the café shift showed "ready" before a start;
they now show "review", as the other recipe views do. In Japanese both words
are 準備完了.

## 3. A new recipe always starts a new run (F20)

The shared playback and the café shift already reset their run on a new
recipe; they now do it with the reset event. The pastry bench kept the last
run while it solved a new recipe. When that run failed, the page held the new
recipe with the old run, and the agent read the facts of the new recipe beside
the telemetry of the old run. Now a new recipe clears the run before the
worker starts.

## 4. The replay state (F25)

`replayView` in `saved-run-continuation.ts` returns `none`, `replaying` or
`attention` from data: the source, whether the run started, the replay report
and whether the person opened the banner. Before, the banner showed only while
the notice of the page was the text of the replay, so the next notice or
another language hid it. `isReady` and `replayAttention` are gone.

- Before a save of another build continues: `attention`.
- While its inputs run again: `replaying`.
- After the replay: `attention`, until the person opens the banner.
- The banner text comes from the replay report, in the language of the page.
  A fault of the run still comes first. The banner has `data-replay`.

## 5. Journeys

| Check                                                                                                      | Step 8                                                                                                  | Step 7                                                                                               |
| ---------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| `pastry-bench-browser`: the agent changes the recipe to beef-bourguignon, and the boot of its worker fails | The agent reads beef-bourguignon, "failed", the error, and 1 section                                    | The agent reads beef-bourguignon, "failed", and the 2 telemetry sections of the steak-and-pepper run |
| The same journey: the agent runs the new recipe again                                                      | beef-bourguignon, "completed", 3 sections                                                               | Not reached                                                                                          |
| `contact-inspection-browser`: the save notice replaces the replay notice                                   | The banner keeps "The saved inputs ran again on the present engine."; after a click it shows the notice | The banner shows "Saved run downloaded."; the replay result is gone                                  |

The step 7 column comes from the same journeys with the step 7 code of the
nine changed source files, on a new dev server. The page holds the boot
request of the worker and gives an error event, as a worker that cannot start
would.

## 6. Checks

- `tsrs --noEmit` passes for `apps/portal`.
- `pnpm lint:source`, the journey index check and `git diff --check` pass.
- The copy ratchet fell by 2 copies and 26 lines (the siphon copy).

## 7. Journeys

All runs used the final step 8 code, on a new dev server. Each journey passed.

| Set                                           | Journeys | Result |     Time |
| --------------------------------------------- | -------: | ------ | -------: |
| Recipe browser journeys and run page journeys |       25 | passed | 30.3 min |

- The 11 recipe journeys: `pastry-bench-browser`, `contact-inspection-browser`,
  `siphon-browser`, `cafe-shift-grinders-browser`, `black-sesame-browser`,
  `ginger-milk-tea-browser`, `pour-over-browser`, `recipe-split-browser`,
  `recipe-workflow-browser`, `playback-render-browser` and
  `workflow-branch-browser`.
- The 14 other journeys of the step 7 set ran again, because the run page
  changed for the replay banner. The runner also ran the 3 journeys that the
  set needs first (`black-sesame`, `ginger-milk-tea`, `oven-financier`). The
  index records their times.
- No assertion of an earlier journey changed.

## 8. Not checked

- No journey switches the language while the replay banner shows.
- No journey seeks in the café shift or the pastry bench and then resumes.
