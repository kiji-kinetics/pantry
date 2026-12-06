# Refactor 18 — Step 5B evidence

Date: 2026-12-05.
Branch: `refactor-18`, from `dev` at `0bbb726b1`, then rebased on `dev` at
`436eb5ece` (Plan 107) and at `1a0f01faa` (the import fix below).
The change is in the Portal only. No engine file, no bundle and no contract
changed.

All runs were on one Mac. No time in this file is a reference measurement.

## 1. The fault (F12)

Before this step the job of the browser production run lived in five places:
`browserJob` in the page state, the run counter of the route
(`browserRunGeneration`), `BrowserProductionRun.active`, `EngineJobs.active`
and the progress of the recording view. The page state changed only when the
engine sent its first progress message. A rerun first clears the old results
and computes a new fingerprint, and no engine job runs in that time. So after
Run the runner was busy, but the page state was still idle: Run stayed on the
page, a second Run did nothing, and no Stop showed.

## 2. One run job

`production-run/run-job.ts` is new. `RunJob` has the states idle, starting,
running, reviewing, stopping and failed. Each state after idle names its run.
One function, `stepRunJob`, takes a job and an event (start, progress, review,
stop, end, fail, clear) and returns the next job. An event of another run
changes nothing, and the first fault of a run stays its cause.

- `BrowserProductionRun` keeps the job beside its engine jobs and moves it.
  Run makes the job "starting" at once. The engine progress moves it to
  "running" with its step. The run's own loop ends it: at the end of the run,
  after a fault, or after a Stop when the loop leaves its last step.
- Stop makes the job "stopping". The Stop button is then disabled, and the
  status says "Stopping the browser run after its current step." Run returns
  when the loop has left the run, so an old loop and a new run never overlap.
- An agent simulation (`simulate_workcell`) hands its result back for review.
  The job is "reviewing" until the page shows the result. Each way out of the
  review now ends the job. Before, a review that found the run changed left
  the page state "running" until the next change of the run.
- When workspace access ends during a run, the page fails the job with that
  message. Before, a later "the run changed" message replaced it.
- The route has no run counter now. Its commit check reads the runner's job:
  a result commits only while the job of its run is starting or running, so a
  stopped run commits nothing.
- The agent surface names a running simulation with the run id. The wire keeps
  the field name `generation`.

The plan said that the reducer and the route keep no copy of the job. The page
state still holds the job, because the pure checks of the page (can a person
save, edit or review the run) read it from the state. Only the route writes
it, in the one listener of the runner, so it cannot differ from the runner's
job. Every guard that tested "loading or running" now calls `runJobActive`.

## 3. No file and no reload during a run

- The "Open production run or native recording" input is disabled while a job
  holds the page. If a file arrives anyway, the page refuses it with "Stop the
  browser run before you open a file." The recording view refuses its file
  input and its examples in the same way.
- While a job holds the page, a reload or a close asks the browser to confirm.
  The page listens for `beforeunload` only while a job holds it.

## 4. Journey

`run-job-browser` is new. It opens the "Table to rack" rehearsal with its
recorded result and saves the run. It then holds the browser digest, so that
the rerun waits in its reset before any engine step, and presses Run.

| Check, while the rerun waits in its reset | Step 5B  | `dev` at `0bbb726b1` |
| ----------------------------------------- | -------- | -------------------- |
| Job                                       | starting | (no job state)       |
| Stop shows                                | yes      | no                   |
| Run shows                                 | no       | yes                  |
| A reload asks first                       | yes      | no                   |
| The journey                               | passes   | fails here           |

The old code ran the same journey on a new dev server with the old files of
`areas/kitchen/ui`.

With the step 5B code the journey then checks:

- The file input is disabled during the run.
- Stop makes the job "stopping" and disables Stop. When the digest is
  released, the job becomes idle, Run returns, the reload does not ask, and
  the file input is enabled again.
- The run that stopped in its reset saves the same file as before Run.
- A second Run shows "Running MuJoCo in this browser: step 0 of about
  14,750", completes, and frees the page.

The 5A journey `engine-jobs-browser` covers the second half of the "done when":
a hung worker, and the next job on a new worker.

## 5. Checks

- `tsrs --noEmit` passes for `apps/portal`.
- `pnpm lint:source`, the journey index check and `git diff --check` pass.
- The pure checks of the page (save, edit, review, prepare, the agent
  commands) and the run panel read `runJobActive`; the type fixtures of the
  session take the run id.

## 6. Journeys

All runs used the step 5B code on a new dev server.

| Run                                                 | Journeys              | Result              | Time     |
| --------------------------------------------------- | --------------------- | ------------------- | -------- |
| `run-job-browser` alone                             | 1                     | passed              | 0.2 min  |
| Every browser journey and its inputs                | 82                    | 79 passed, 3 failed | 63.0 min |
| The 3 failed journeys and their inputs              | 6 (3 asked, 3 inputs) | 6 passed            | 11.8 min |
| Rebased on `436eb5ece`: the production run journeys | 10                    | 10 passed           | 8.2 min  |

The 3 failures of the full run, and what changed:

- `shared-artifacts-browser` and `large-shared-archive-browser`: the fixture
  Worker needs the built `async-control` package, and this new worktree did
  not have it. After `pnpm async-control:build` both passed.
- `appliance-report-browser` (Refactor 16) failed once with "Financier run
  stopped unexpectedly: advancing" and passed on the rerun. The journey has a
  race: after it accepts an inspection, the next turn can still see the old
  status "awaiting-inspection", and then reads "advancing". The step 5B change
  does not touch that page (the run page). The journey is not fixed here.

The Portal node tests (`node --test` in `apps/portal`) failed on `dev` from
step 9 to `1a0f01faa`: `physics-model.ts` imported `scene/dispose` with no
`.ts`. Another session fixed it. On the final rebase the 6 node tests pass.

The rebased run covered the run journeys of Plans 42E, 42F and 70D, the agent
simulations (`chat-production-browser`, `chat-scheduled-browser`), the 5A
journey `engine-jobs-browser` and `run-job-browser`.

## 7. Not done and not checked

- The progress of the recording view (`importing`) stays. It shows the file
  read or the robot run of that view, and 5A gave that job its own owner.
- The page shows "Stopping" for at most the time of one step boundary, or of
  one workspace access check (5 s limit), when an agent runs the simulation.
- The browser confirm dialog of a reload was not seen by eye; the journey
  checks that the page cancels the `beforeunload` event.
