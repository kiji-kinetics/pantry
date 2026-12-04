# Refactor 18 — Step 5A evidence

Date: 2026-12-04.
Branch: `refactor-18`, from `dev` at `8c46b63b7`.
Runtime bundle (unchanged): `902a0c6ac8c09f91b51080fe96f6aaff594db6daa7e44dcbbdaa456875d74ced`.
Execution bundle (unchanged): `a6fc053f8735…`. The change is in the Portal only.

All runs were on one Mac. No time in this file is a reference measurement.

## 1. A worker that ends with its job (F21)

Before this step a job that ran past its 125-second limit sent `job-close` and
failed with a refusal, and a refusal kept the worker. A worker that did not
answer stayed the page's engine worker. The `job-close` request and the
`job-open` request of each later job waited behind the request with no answer,
so every later job also ran to its limit.

Now the job's worker ends at the limit:

| The job waits on                                   | At the limit                                                            |
| -------------------------------------------------- | ----------------------------------------------------------------------- |
| The engine worker                                  | The worker ends. The next job starts a new worker.                      |
| The start of the engine worker                     | The start stops: an abort ends the worker that it made, if it made one. |
| The worker of an older appliance bundle (Plan 70B) | That worker ends. The engine worker did no work for the job and stays.  |

Stop and the close of the page also end the worker of an older appliance
bundle. Before, it ran to its end after a Stop.

`openExecutionWorker` takes an `AbortSignal` for the start.

## 2. One owner of the active job

Before this step `EngineJobs.stop()` ended the active job of any view. The
route stopped "the browser physics" when a person closed the recording, opened
or closed the production page, or when its own production run stopped, and
each of these also ended the job of another view. The robot rehearsal of the
replay view did not end when the view started a new import (a file): the job
ran on with no reader and blocked each other job for up to 125 seconds.

Now each job names its owner: the browser production run, the replay view, the
robot comparison or the espresso page. `stop(owner)` ends only the job of that
owner. A view gives its job back when it closes, starts a new import, unmounts,
or when the production page replaces it. The route stops only its own
production run. When the page closes, `dispose` ends the job of any view.

Removed: `EngineJobs.start` (no caller) and the export of `BrowserPhysicsMode`
(no importer after that).

## 3. Two faults on the path of the journey

The journey `engine-jobs-browser` last passed on 2026-11-19. Two later changes
broke it before this step:

- The robot comparison got a "Workcell" dropdown before the robot dropdown.
  The journey chose a dropdown by its position, so it opened the workcell list
  and waited for a robot. It now chooses each dropdown by its label.
- Refactor 17 moved the Kitchen code to `areas/kitchen`. The Linea and Eagle
  pages named their script with a path above the Portal root. The build
  resolves that path, but the dev server answered 404, so the pages showed no
  controls. Each page now loads a Portal entry (`src/espresso/main.ts`), as
  `tv.html` does.

## 4. Journey

`verify-engine-jobs-browser.js` has a new last case. The page loads again with
a fake page clock. The page counts the engine workers that it starts and ends,
and it drops one `job-advance` request on its way to the worker. That stands
in only for a worker that does not answer; the page decides what follows.

| Check                             | Step 5A                                                 | Step 4                                      |
| --------------------------------- | ------------------------------------------------------- | ------------------------------------------- |
| A first job                       | Completes on worker 1                                   | Completes                                   |
| The job after the dropped request | Shows step 0; 10 s later it shows the same              | Shows step 0                                |
| 126 s later on the page clock     | "The browser simulation exceeded its 125-second limit." | The same                                    |
| Worker 1                          | Ended                                                   | No count: the run stopped before its report |
| The next job                      | Completes on worker 2                                   | No result in 125 s: the case fails here     |

The step 4 column comes from the same journey with the step 4 code of the eight
changed source files. The step 4 code keeps worker 1, and the next job waits
behind the request that worker 1 never answers.

## 5. Checks

- `tsrs --noEmit` passes for `apps/portal` and for
  `packages/production-simulation` (both projects).
- `pnpm lint:source`, the journey index check, the file size ratchet and
  `git diff --check` pass.
- `build-execution-bundle.mjs --check` says that the pinned execution bundle
  `a6fc053f8735…` is current.

- `pnpm portal:build` passes. The built Linea and Eagle pages load the new
  entry.
- The layers map gives `apps/portal/src/espresso/` to the Kitchen area: the
  entry is a Kitchen page. `docs/layers.md` was written again from the map.

## 6. Journeys

All runs used the final step 5A code. Each journey passed.

| Set                                     | Journeys | Result |     Time |
| --------------------------------------- | -------: | ------ | -------: |
| `engine-jobs-browser`                   |        1 | passed |   52.5 s |
| Browser journeys that start engine jobs |       23 | passed | 17.6 min |

- The 23 journeys: the 9 Portal browser journeys of step 4, the 10 browser
  journeys that run the robot comparison, the robot rehearsal, a production
  run in the browser or the chat agent's simulation, and 4 journeys that they
  need first (`authored-continuation`, `financier`, `oven-financier`,
  `oven-engine`). The index records their times.
- No assertion of an earlier journey changed, except the choice of a dropdown
  by its label (section 3).

## 7. Not checked

- No journey makes the start of a worker hang, so the abort of a start ran in
  no journey.
- No journey opens a save of an older appliance bundle, so the Stop and the
  limit of that worker ran in no journey.
- No journey opens a file in the replay view while its robot rehearsal runs.
- Not run: the other browser journeys, the other Wasm, native and engine
  journeys, and the Platform E2E suite. The change touches no engine file and
  no Platform file.
