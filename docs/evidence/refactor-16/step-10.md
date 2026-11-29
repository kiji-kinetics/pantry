# Refactor 16 — Step 10 Evidence (Headless Agent Schedule Runs, F26)

Date: 2026-11-29 (implemented 2026-11-28, rebased and re-verified 2026-11-29)
Branch: `refactor-16-step-10-headless-agent-runs` (from `origin/dev` at `27d379d1`)
Pinned runtime bundle: `468e95da77e3e1c4c1586f4c74b8a4a5b8cf8c3d5332ec65a52988db71f2a017`
Pinned execution bundle: `bc455d5608beb5b9b43e4828303eafd4549d21ca40533c4b00879ae233a19da3` (host protocol 6)

## 1. Summary of Changes

1. **Recorded executor and Step 4 summary extraction (`packages/production-simulation/src/recorded-execution.ts`):**
   - Pure TypeScript, DOM-free, zero-Wasm `ExecutionAdapter` (`runRecordedSchedule`) that drives the real production engine (`admitScenario`, `startRun`, `driveRun`, `submitCommand`, `runResults`, `executionView`) inside Cloudflare Workers.
   - `extractNativeOperationSummaries(run)` extracts content-addressed Step 4 operation summaries (`NativeOperationSummary`, keyed by SHA-256 of `{ schemaVersion, modelHash, controllerSourceHash, skill, parameters }`) carrying exact `steps`, `durationMicroseconds`, carrier events (`pickup`, `placement`, `carrier-removed`), `outcome`, `measurements`, and `sourceCheckpointDigest`.
   - When a stored summary matches an operation key, the native task replays its exact recorded duration, carrier events, and measurements and marks the task `verified`.
   - When no stored summary exists, the native task uses its declared fallback duration and marks the task `not_verified` (`reason: "no_stored_physics_summary"`).
   - Exported `@purin-labs/production-simulation/recipes/bakery/financier-production` directly so server code compiles financier schedules without pulling the `assets/bakery-mujoco/` JSON fixtures imported by `production-material.ts`.
2. **Immutable R2 summary store and operator upload route (`areas/kitchen/server/bakery/physics-summaries.ts`, `areas/kitchen/server/control/routes/bakery-physics-summaries.ts`):**
   - Stores each validated summary under `bakery-workflows/<org>/physics-summaries/<summaryKey>` using `onlyIf: { etagDoesNotMatch: "*" }` (reuses the existing `bakery-workflows` purge root; one small immutable write per new operation result, zero recurring server cost, zero Durable Object writes).
   - Control route `POST /v1/control/organisations/:organisationId/bakery/physics-summaries` requires `operator`+ role and CSRF verification (viewers receive fail-closed `404`).
   - Best-effort Portal upload helper (`areas/kitchen/ui/features/production-run/physics-summary-upload.ts`) uploads summaries once when a live browser run completes in a managed workspace.
3. **Headless Kitchen schedule agent tool (`kitchen_schedule_run`, capability `kitchen.schedule.run`):**
   - Registered `CAPABILITY_KEYS.kitchenScheduleRun` (`kitchen.schedule.run`, requestable read capability) and `kitchen_schedule_run` in `workers/platform/src/agent-tools/registry.ts`.
   - Runs applied Plan 84 workflows (`workflowId`) or built-in recipe presets (`financier`, `pie`, `ginger-black-tea`, `ginger-milk-tea`, `latte`, `bakery-shift`) with optional `pieces`, `deadlineSeconds`, `horizonSeconds`, and `includeNativeCell`.
   - Enforces live membership, capability grants, IFC labels (`recipe_workflow`), and Portal excluded-chip refusal (`KITCHEN_EXCLUDED`) while permitting Slack and headless turns (`browserContext.kind === "unavailable"`).

## 2. Real Wasm Parity and Fallback Journey (`recorded-schedule-execution`)

Command:

```bash
node scripts/production-simulation/verify-recorded-schedule-execution.mjs /tmp/r16-s10-recorded
```

Measured results (total `3.6 s`, registered in `scripts/production-simulation/journeys.json`):

| Check                                                        | Result                                                                                                                 |
| ------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------- |
| 1-load Financier + FR10 `cold-rack-cell` on real Wasm MuJoCo | `5,759.5 s` simulated (`1,942.1 ms` wall), `rack-transfer`: `14,750` steps (`29.5 s`)                                  |
| Extracted Step 4 summary key                                 | `9d2d0344018d172bc0df9d481f9dbc404646ef2b94531894361a2453d292f105`                                                     |
| Recorded events in summary                                   | `pickup` at step `4,032` (`8.064 s`), `placement` at step `14,750` (`29.5 s`)                                          |
| Recorded executor WITH stored summary (no Wasm)              | `5,759.5 s` simulated (`32.1 ms` wall, exact microsecond match; `1` verified, `0` unverified)                          |
| Recorded executor with EMPTY summary store                   | `5,740.0 s` simulated (`10 s` declared fallback; `0` verified, `1` `not_verified`)                                     |
| 60 financiers (8 loads = 63 packed + 1 QC sample), verified  | `18,018.0 s` (`521.1 ms` wall; `8` verified, `0` unverified; 3h deadline: `false`, 6h: `true`, top bottleneck: `oven`) |
| 60 financiers, empty summary store                           | `17,940.0 s` (`0` verified, `8` `not_verified`)                                                                        |

## 3. Headless Slack E2E Journey (`workers/platform/tests/e2e/kitchen-schedule-slack.test.ts`)

Command:

```bash
pnpm --filter @purin-labs/platform exec vitest run --config vitest.e2e.config.ts tests/e2e/kitchen-schedule-slack.test.ts
```

Passed in `2.56 s` inside real Cloudflare `workerd` with no open Portal browser page:

1. **Viewer refusal in Slack:** Linked viewer mention `"Can we make 60 financiers by 9:00?"` returns `durableMode: "rejected"`, delivers one private ephemeral refusal, and runs `0` model turns and `0` schedules.
2. **Viewer refusal on summary upload:** Viewer `POST /bakery/physics-summaries` returns fail-closed `404`.
3. **Permission gate:** Operator mention with no `kitchen.schedule.run` grant does not receive `kitchen_schedule_run` and stages a `request_permission` card (`"Sous Chef needs permission to run a Kitchen schedule"`).
4. **Unverified headless Slack run:** After owner approval, the continued Slack turn runs `kitchen_schedule_run` (`preset: "financier", pieces: 60, deadlineSeconds: 10800, includeNativeCell: true`) with an empty R2 summary store, returning `63` packed financiers, `meetsDeadline: false`, and all `8` native `transfer-cold-carrier` tasks marked `not_verified` (`reason: "no_stored_physics_summary"`, `assumedDurationSeconds: 10`), delivered directly to Slack.
5. **Verified summary reuse:** Owner `POST /bakery/physics-summaries` writes `{ stored: 1, existing: 0 }` (repeat write returns `{ stored: 0, existing: 1 }`). The next Slack turn reuses that summary (`12.5 s` recorded duration), reporting `verifiedNativeTasks: 8`, `unverifiedNativeTasks: 0`, `allNativeTasksVerified: true`, and `meetsDeadline: true` for a 6-hour deadline.
6. **Applied Plan 84 workflow from Slack:** Owner applies `latte-step-10` via `/bakery/workflows/latte-step-10/apply`; Slack runs it by `workflowId` with `status: "completed"` and `meetsDeadline: true`.
7. **Revoked permission refusal:** Owner revokes `kitchen.schedule.run` via Access Control API; the next Slack turn no longer receives `kitchen_schedule_run`.

## 4. Verification Gates

- `pnpm lint:static` (all source lints including `lint:purge-catalogue`, `lint:tool-effects`, `lint:kitchen-dom`, `lint:journey-index`, `lint:layers`, `lint:clones`, `lint:unused`, `lint:entry-exports`, `lint:physics-bundle`, `lint:appliance-registry`)
- `pnpm check:packages`
- `pnpm --filter @purin-labs/platform check:types` and `pnpm --filter @purin-labs/platform check:test-types`
- `pnpm portal:build`
- `workers/platform` E2E regression checks (`kitchen-schedule-slack.test.ts`, `bakery-workflow-agent.test.ts`, `kitchen-files-erasure.test.ts`)
- `node scripts/repo-binaries.mjs check`
