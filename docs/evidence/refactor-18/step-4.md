# Refactor 18 — Step 4 evidence

Date: 2026-12-04.
Branch: `refactor-18`, from `dev` at `792c7edc2`.
Runtime bundle (unchanged): `902a0c6ac8c09f91b51080fe96f6aaff594db6daa7e44dcbbdaa456875d74ced`.
Execution bundle: `9591472b76e4…` before, `a6fc053f8735…` after.

All runs were on one Mac. No time in this file is a reference measurement.

## 1. An exit for a failed recovery (F4, D1)

Before this step a failed recovery was an end state. `recoveryRefusal` accepted
only `recovery-required`, and the failed recovery kept the human in place (a
`held` claim), a worker who had not finished and its place on the destination.
The run could only end blocked.

The owner accepted D1 on 2026-12-03: a person can start the recovery again.

| Situation after the failure      | What the recovery held     | What happens now                                            |
| -------------------------------- | -------------------------- | ----------------------------------------------------------- |
| The carrier is still in the cell | Human, worker, shelf place | All released. A new `recover` starts the next attempt.      |
| The human removed the carrier    | Human in place             | Released. The task stays `recovery-failed` (see section 3). |

The failed workflow task keeps its own held claims and its reservation (the
place on the rack of the transfer that failed). They end when a recovery
completes, as before.

- `failedAttempt` names the attempt that a recovery starts from: the task's own
  attempt, or the recovery attempt that failed with the carrier in the cell.
- A worker who has not arrived goes back to where it came from; a worker who
  arrived stays at the recovery location (`cancelWorker`). `cancelWorker` and
  `finishWorker` share one `releaseWorker`.
- The attempt numbers count (`firstAttemptId`, `nextAttemptId` in
  `identity.ts`): the transfer is `@1`, the first recovery `@2` and the retry
  `@3`. The fixed numbers 1 and 2 are gone.
- The invariants say that a `recovery-failed` task holds no human and no shelf
  place.
- The host view gives a `recovery-failed` task the `contents` of its carrier,
  when a person can start it again. The Portal recovery form shows for it, with
  the line "The recovery of … failed before the carrier left the cell. Start the
  recovery again." in English and in Japanese. A view of an older bundle has no
  `contents`, and the Portal reads that as no retry.

The Portal chat agent has no recovery tool. The agent run commands go through
the schedule planner, which D8 owns.

## 2. Journey

`verify-recovery-journey.mjs` (`recovery-wasm` and `recovery-native`, CI set
`ci-2`) has a new last case. The controller transport answers the
first `recover` command as a controller that cannot plan the return from the
failed pose. It only stands in for the controller's reply; the engine decides
what the refusal does.

| Check                               | Step 4                                                   | Step 3                          |
| ----------------------------------- | -------------------------------------------------------- | ------------------------------- |
| The task after the refused recovery | `recovery-failed`, phase `handling`, attempt `@2`        | The same                        |
| The baker                           | Free                                                     | Still held: the case fails here |
| The place on the reject shelf       | Free                                                     | Still reserved                  |
| The host view                       | `recovery-failed` with `contents` available              | No `contents`                   |
| A save of that state                | Opens                                                    | —                               |
| The same command id again           | The old receipt; no second recovery                      | —                               |
| A new command to a full shelf       | `recovery_destination_full`                              | —                               |
| A new command                       | Accepted; attempt `@3`                                   | —                               |
| The end of the run                  | Completed at 86.198 s, 2 completed and 1 failed recovery | —                               |

The retried run ends with the same instances, carriers, lots, storages, status
and run results as the reference run of the same journey.

## 3. What stays open

A recovery can also fail after the human removed the carrier, while the empty arm
returns. Then the carrier is on the shelf and its contents are reported, but the
arm did not reach its pose. The controller has no operation that returns an
empty arm from a failure, so the task stays `recovery-failed`. No journey reaches
this case. The plan lists it under Deferred: it needs a Rust step and an engine
release.

D2's read-only count before the release also covers a `recovery-failed` task
that still holds its human or its shelf place. Such a save no longer opens. The
expected count is zero.

## 4. Checks

- `tsrs --noEmit` passes for `packages/production-simulation` (both projects),
  `apps/portal` and `workers/platform`.
- `pnpm lint:source`, the journey index check, the file size ratchet and
  `git diff --check` pass. The first `lint:source` run found that
  `cancelWorker` repeated ten lines of `finishWorker`; they now share
  `releaseWorker`, and every journey ran again after that change.
- `build-execution-bundle.mjs --check` says that the pinned execution bundle
  `a6fc053f8735…` is current. `check-physics-bundle` passes: the bundle went to
  R2 with `node scripts/repo-binaries.mjs upload` on 2026-12-04.

## 5. Journeys

All runs used the final step 4 code. Each journey passed.

| Set                             | Journeys | Result |     Time |
| ------------------------------- | -------: | ------ | -------: |
| Wasm, native and engine         |       33 | passed | 23.9 min |
| Portal browser, on a dev server |        9 | passed |  5.6 min |

- Wasm, native and engine: the 32 journeys of step 3 and `recovery-native`.
  The index records their times.
- Portal browser: the 9 journeys of step 3. `batch-recovery-browser` uses the
  recovery controls of the run preview (`production-run-preview.ts`). That
  preview said "The cell and resources remain held" for a failed recovery; it
  now offers the retry while the tray is in the cell, and the journey ran
  again. No browser journey makes a recovery fail, so the form for a failed
  recovery was not checked in a browser.
- On the step 3 engine the new recovery case fails at "the baker is free
  again".

Not run: the journeys that need Python, the other browser journeys, the set
`kitchen-long`, and the Platform E2E suite. The change touches no Platform file.
