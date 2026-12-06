# Refactor 18 — Step 19 evidence

Date: 2026-12-06.
Branch: `refactor-18`, after step 21. The change is in the Kitchen server (a
domain module and the two route files), the shapes of
`@kiji-kinetics/kitchen-control-api`, the Portal reader of saved runs and the
R2 purge catalogue. No D1 table, no bundle and no engine file changed.

## 1. The fault (F31, F44)

- The two route files held the domain: the agent approval with its 15-minute
  limit, the publication rule, the artifact reads and the R2 keys
  (`bakery-runs.ts` 370 lines, `bakery-run-artifacts.ts` 452 lines).
- The state of a save was the presence of R2 keys, with no type. A published
  run read its artifacts under the person who saved it, and a save that a
  person abandoned kept its staged objects.
- `packages/kitchen-control-api` had no shape for a saved run. The Portal read
  each reply by hand.

## 2. The change

- `areas/kitchen/server/bakery/saved-run.ts` is the domain module. Its
  functions (`prepareSavedRun`, `readPreparedRun`, `stageRunArtifact`,
  `readStagedArtifact`, `readPublishedArtifact`, `saveRun`, `readSavedRun`,
  `listSavedRuns`) return a `Result` and know no HTTP. A route gives a
  `recheck` callback, so that a function checks the request again before it
  writes or replies, as the routes did.
- `SavedRunState` is `expired`, `prepared`, `staged` or `published`.
  `readSavedRunState` reads it from the R2 keys, and `savedRunMove` names each
  move: prepare, stage, publish and expire. Only a prepared or staged run
  takes artifacts, and only a staged run is published; a save whose reply was
  lost finds the published run.
- D4: publication copies each artifact from the staging of the person to the
  new prefix of the run, `bakery-run-published/<organisation>/<run>/`, and then
  removes the staging in one R2 call. A copy of 512 artifacts needs about
  1,030 R2 calls; a Worker request on the Paid plan may make 10,000. A run
  published before this step has no copies: its artifacts stay readable in
  the staging of the person who saved it.
- The agent approval and its 15-minute limit moved to `agent-run-save.ts`.
- `kitchen-control-api/saved-runs.ts` holds the run kinds, the size limit and
  the TypeBox shapes of the summary, the page and the four replies. The bakery
  model reads the kinds and the limit from it, and the Portal reads each reply
  with it.
- The two route files parse the request, check authorization, call one
  domain function and map its result: 129 and 184 lines.
- The purge catalogue names the new prefix.

## 3. Results

- `bakery-run-artifacts.test.ts` abandons a save after it stages both
  artifacts, and publishes another. Its artifact
  (`output/refactor-18/saved-run-objects.json`) records where the objects are:

  | Save      | Prepared run | Staged artifacts | Copies under the run | Published |
  | --------- | ------------ | ---------------- | -------------------- | --------- |
  | Published | gone         | 0 (2 before)     | 2                    | yes       |
  | Abandoned | kept         | 2                | 0                    | no        |

  A save whose reply was lost still gets 200. A run published before this
  step, with its artifacts only in the staging, still gives both artifacts
  (200, 200).

- `kitchen-files-erasure.test.ts` erases the new prefix with the
  Organisation: the purged Organisation had objects under all four run
  prefixes, and none after the purge.
- E2E: 10 files and 15 tests passed in 158 s: the saved-run files
  (`bakery-run-artifacts`, `bakery-runs`, `kitchen-files-erasure`,
  `bakery-agent-canvas`, `bakery-appliance-runs`, `canvas-chat-signals`) and
  the latte files of 16B (`bakery-workflow-draft`,
  `custom-scenario-floor-sweep`, `kitchen-schedule-slack`,
  `bakery-workflow-agent`).
- Checks: the types of the four packages, the Platform and the Portal;
  `lint:source` (the purge catalogue, the database handles, no new export
  without an importer); the Portal node tests. The E2E type check has the
  same three errors (TS6142 in two Simulator files) with and without this
  step.

## 4. Release

- Step 19 runs in production since the Platform release of 2026-12-06
  (`dev` at `568874eba`).
- D4's lifecycle rule is on the archive bucket `pantry-archive-apac` since
  the same release: `refactor-18-d4-prepared` and `refactor-18-d4-artifacts`
  expire each object under `bakery-run-prepared/` and
  `bakery-run-artifacts/` 7 days after its upload. Just before the rule, a
  read-only listing found no object under `bakery-runs/`,
  `bakery-run-prepared/`, `bakery-run-artifacts/` or
  `bakery-run-published/`, so no published run read its artifacts from the
  staging.
- D7: production has no save to measure. Measure the artifact size of ten
  real saves when they exist. If a save is above 100 MB, D7 stores each
  artifact one time by its digest instead of the copy.
