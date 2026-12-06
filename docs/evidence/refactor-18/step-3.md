# Refactor 18 — Step 3 evidence

Date: 2026-12-04.
Branch: `refactor-18`, from `dev` at `794db858e`.
Runtime bundle (unchanged): `902a0c6ac8c09f91b51080fe96f6aaff594db6daa7e44dcbbdaa456875d74ced`.
Execution bundle: `0d7b611557dc…` before, `9591472b76e4…` after.

All runs were on one Mac. No time in this file is a reference measurement.

## 1. One host session (F3)

The host held its session in two variables, `live` and `faulted`, and the
artifact queue in two more. Now `host-session.ts` holds one `Session` union:

| State     | Holds                                | `dispose`        | `artifact`        |
| --------- | ------------------------------------ | ---------------- | ----------------- |
| `empty`   | nothing; no cell is open             | `disposed`       | no artifact       |
| `live`    | the run, its adapter, its cells      | closes each cell | the next artifact |
| `faulted` | the fault, the adapter and its cells | closes each cell | no artifact       |

`sessionStep(transport, session, request)` is the one function that takes a
session and a request. It does not throw: code that throws for a programmer
error becomes the fault `host_fault`, and a live run that it changed in part is
not used again.

The "busy" state of the plan is not a session state. The host owns a queue
(`execution-host.ts`): each request starts when the reply to the one before it is
ready. So no request can see a session in the middle of a change.

Other changes in the same module:

- A faulted host refuses each request except `dispose` and `artifact` with
  `host_faulted`, and the detail is the fault. Before, the detail was null.
- `ExecutionAdapter.dispose` returns a `Result`. A cell that the controller does
  not close stays named: the session stays `faulted` with
  `cells_not_closed`, and a later `dispose` tries again.
- A refused `begin` closes each cell that it opened. Before, a scenario whose
  second cell failed to open left the first one open, and the next `begin` on
  that controller failed with "The cell is already open".
- A recording pack that the artifact queue cannot take is no longer a physics
  fault. The recordings stay open, the drive hands the run back, and the next
  drive or save refuses with `recording_queue_limit` until the caller stores the
  queue. With real recordings the queue limit is not reached: a pack closes at
  8 MiB of recordings and compresses well below the 4 MiB limit. No journey
  reaches it.
- A save exports every checkpoint before it queues anything. A refused save
  queues nothing.

`execution-host.ts` is split into the protocol types (`host-protocol.ts`), the
recordings and the artifact queue (`host-recordings.ts`), the replay driver
(`host-replay.ts`), the `begin` request (`host-begin.ts`) and the session
(`host-session.ts`). `execution-host.ts` keeps the queue and re-exports the
protocol, so no importer changed.

Two copies of the session state outside the host are gone:

- The Portal worker client kept `admission` ("empty" or "begun") to know when to
  ask for artifacts. The host now answers `artifact` in each state, so the client
  asks after each request except `boot`.
- The file host of the scripts kept `#began` for the same reason.

The client keeps its own queue: it also orders the jobs of the worker, which do
not go through the host.

## 2. Journey

`verify-host-session-journey.mjs` (CI set `ci-1`, Wasm, two real MuJoCo cells).
The controller transport records the calls and can make one call fail, as a
controller that does not answer. A second connection to the same controller
asks which cells are open.

| Case                                                     | Result on step 3                                                                                                      | Result on step 2                                                                             |
| -------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| `dispose` before `begin` and twice after it              | `disposed` each time; no cell open                                                                                    | `not_begun` before `begin`                                                                   |
| The engine refuses an unsupported operation              | `physics_fault`; each request names it; `dispose` closes both                                                         | `dispose` refused (`host_faulted`); both cells open                                          |
| The same host after that `dispose`                       | Runs the scenario to the end, equal to the reference run                                                              | Not possible                                                                                 |
| The controller stops answering, then keeps one cell open | `cells_not_closed` names `cold-cell-2`; the next `dispose` closes it                                                  | Not possible                                                                                 |
| A `begin` whose second cell has another model            | `cell_not_opened`; no cell open; the next `begin` works                                                               | `cold-cell-1` stays open; the next `begin` fails                                             |
| A save with a missing or a changed checkpoint            | `checkpoint_missing`, `cell_not_restored`; no cell open; the same host opens the whole save and ends as the reference | Not run                                                                                      |
| Four requests at the same time, 50 rounds                | Replies in order; no two calls overlap; the run equals the reference                                                  | Two calls overlap; `physics_fault` ("A cell recording differs from its world or checkpoint") |

"Equal to the reference run" means equal event histories and equal final states,
cell checkpoints included, against a run with no fault (completed at 414.5 s).
The step 2 column comes from the same cases on the step 2 engine
(`0d7b611557dc…`).

## 3. Checks

- `tsrs --noEmit` passes for `packages/production-simulation` (both projects),
  `apps/portal` and `workers/platform`.
- `pnpm lint:source`, the journey index check, the file size ratchet and
  `git diff --check` pass.
- `build-execution-bundle.mjs --install-portal` pins the execution bundle
  `9591472b76e4…`, the same bundle that the journey builds from the source.
  `check-physics-bundle` passes: the bundle went to R2 with
  `node scripts/repo-binaries.mjs upload` on 2026-12-04.

## 4. Journeys

All runs used the final step 3 code. Each journey passed.

| Set                             | Journeys | Result |     Time |
| ------------------------------- | -------: | ------ | -------: |
| Wasm, native and engine         |       32 | passed | 22.7 min |
| Portal browser, on a dev server |        9 | passed |  5.2 min |

- Wasm, native and engine: the 31 journeys of step 2 and `host-session`. The
  index records their times.
- Portal browser: `scene-host-browser`, `engine-cell-browser`,
  `financier-browser`, `financier-browser-artifact`, `oven-financier-browser`,
  `oven-engine-browser`, `oven-engine-browser-artifact`,
  `batch-recovery-browser` and `two-cell-workspace-browser`. They use the Portal
  worker client, which no longer keeps its own copy of the session.
- No assertion of an earlier journey changed.

Not run: the journeys that need Python, the other browser journeys, the set
`kitchen-long`, and the Platform E2E suite. The change touches no Platform file.
