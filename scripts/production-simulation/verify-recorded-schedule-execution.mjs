// Refactor 16, step 10: recorded schedule execution parity and fallback.
//
//   node scripts/production-simulation/verify-recorded-schedule-execution.mjs NEW_OUTPUT_DIRECTORY
//     [--runtime BUNDLE_DIRECTORY]
//
// 1. Runs a 1-load Financier scenario with the pinned FR10 cold-rack cell on
//    the real Wasm MuJoCo runtime (with auto-accepted operator inspections).
// 2. Extracts the Step 4 NativeOperationSummary records from the real RunState
//    via extractNativeOperationSummaries.
// 3. Re-runs the same scenario through runRecordedSchedule WITH those stored
//    summaries (no Wasm, pure TypeScript) and asserts exact timing and output
//    parity with the real Wasm run (completedAtSeconds, pickup/placement times,
//    packed outputs, verifiedNativeTasks === 1, unverifiedNativeTasks === 0).
// 4. Re-runs the same scenario through runRecordedSchedule with an EMPTY store
//    and asserts it falls back to the declared duration (10 s) and marks the
//    native task `not_verified`.
// 5. Runs the 60-financier ("Can we make 60 financiers by 9:00?") 8-load
//    scenario both WITH the stored summary (all 8 native tasks verified) and
//    WITHOUT it (all 8 native tasks marked `not_verified`).
import assert from "node:assert/strict";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { performance } from "node:perf_hooks";
import { fileURLToPath, pathToFileURL } from "node:url";
import { BAKERY_BROWSER_BUNDLE } from "../../packages/production-simulation/src/simulator/browser-physics-asset.ts";
import {
  compileFinancierRecipe,
  financierRecipeInput,
} from "../../packages/production-simulation/src/recipes/bakery/financier-production.ts";
import {
  extractNativeOperationSummaries,
  nativeOperationSummaryKey,
  parseNativeOperationSummary,
  runRecordedSchedule,
} from "../../packages/production-simulation/src/recorded-execution.ts";
import {
  buildExecutionBundle,
  prepareCell,
  runtimeModule,
} from "./build-execution-bundle.mjs";
import { collectingExecutionHost } from "./collecting-execution-host.mjs";

const root = fileURLToPath(new URL("../../", import.meta.url));
const args = process.argv.slice(2);
let runtime = join(
  root,
  "apps/portal/public/bakery-physics/bundles",
  BAKERY_BROWSER_BUNDLE.id,
);
let output = null;
for (let index = 0; index < args.length; index += 1) {
  if (args[index] === "--runtime") runtime = resolve(args[++index]);
  else if (output === null) output = resolve(args[index]);
  else throw new Error(`Unknown argument ${args[index]}`);
}
assert.ok(output !== null, "Provide a new output directory");
assert.ok(!existsSync(output), "Choose a new output directory");
mkdirSync(output, { recursive: true });

function requireOk(result, label) {
  assert.ok(result.ok, `${label}: ${JSON.stringify(result.error)}`);
  return result.value;
}

const startedTotal = performance.now();
const built = await buildExecutionBundle(runtime, join(output, "executions"));
const E = await import(
  pathToFileURL(join(built.directory, "production-engine.mjs")).href
);
const coldCell = await prepareCell(runtime, "cold-rack-cell");

// 1. Run 1-load Financier + FR10 cold-rack-cell on real Wasm MuJoCo.
const singleScenario = requireOk(
  await compileFinancierRecipe(financierRecipeInput(1, 2, 900), coldCell),
  "compile single-load financier",
);
const wasmStart = performance.now();
const module = await runtimeModule(runtime);
const encoder = new TextEncoder();
const decoder = new TextDecoder();
const transport = E.parsedTransport(
  E.wasmTextTransport(module, {
    encode: (value) => encoder.encode(value),
    decode: (bytes) => decoder.decode(bytes),
  }),
);
const host = collectingExecutionHost(E, transport);
const began = await host.handle({
  kind: "begin",
  bundle: built.manifest.bundle,
  cells: [coldCell],
  identity: {
    runId: "step-10-wasm-parity",
    executionId: "execution-1",
    hostSession: "host-1",
    parent: null,
  },
  origin: { kind: "scenario", scenario: singleScenario },
});
assert.equal(began.kind, "began", JSON.stringify(began));

let inspections = 0;
let lastView = began.view;
for (;;) {
  const reply = await host.handle({
    kind: "drive",
    turns: 512,
    until: singleScenario.limits.horizon,
  });
  assert.equal(reply.kind, "drove", JSON.stringify(reply).slice(0, 400));
  lastView = reply.view;
  if (lastView.status.kind === "completed") break;
  if (lastView.status.kind === "awaiting-inspection") {
    inspections += 1;
    const stateNow = await host.handle({ kind: "state" });
    assert.equal(stateNow.kind, "state");
    assert.equal(stateNow.run.status.kind, "awaiting-inspection");
    const task = stateNow.run.status.task;
    const lots =
      stateNow.run.definition.scenario.workflows
        .flatMap((wf) => wf.tasks)
        .find((t) => task.endsWith(`/${t.key}`))
        ?.releases.map(
          (lotKey) => `${task.slice(0, task.lastIndexOf("/"))}/${lotKey}`,
        ) ?? [];
    const inspected = await host.handle({
      kind: "inspect",
      commandId: `inspect-${inspections}`,
      expectedControlRevision: lastView.controlRevision,
      task,
      definition: stateNow.run.definition.digest,
      lots,
      outcome: "accept",
      note: "Auto-accepted in Step 10 parity verification",
    });
    assert.equal(inspected.kind, "commanded", JSON.stringify(inspected));
    lastView = inspected.view;
    continue;
  }
  assert.equal(
    lastView.status.kind,
    "awaiting-execution",
    JSON.stringify(lastView.status),
  );
}
const wasmStateReply = await host.handle({ kind: "state" });
assert.equal(wasmStateReply.kind, "state");
const realRun = wasmStateReply.run;
const wasmMs = Math.round((performance.now() - wasmStart) * 10) / 10;

// 2. Extract Step 4 NativeOperationSummary records from the real Wasm RunState.
const summaries = await extractNativeOperationSummaries(
  realRun,
  1_764_300_000_000,
);
assert.equal(
  summaries.length,
  1,
  `Expected 1 native summary, got ${summaries.length}`,
);
const summary = summaries[0];
const roundTripped = parseNativeOperationSummary(
  JSON.parse(JSON.stringify(summary)),
);
assert.ok(roundTripped !== null, "Summary must round-trip through parser");
assert.equal(
  await nativeOperationSummaryKey({
    modelHash: roundTripped.modelHash,
    controllerSourceHash: roundTripped.controllerSourceHash,
    skill: roundTripped.skill,
    parameters: roundTripped.parameters,
  }),
  roundTripped.key,
);
assert.equal(roundTripped.skill, "rack-transfer");
assert.equal(roundTripped.outcome.kind, "completed");
assert.ok(
  roundTripped.events.some((event) => event.kind === "pickup"),
  "Real Wasm summary must include a pickup event",
);
assert.ok(
  roundTripped.events.some((event) => event.kind === "placement"),
  "Real Wasm summary must include a placement event",
);

const summaryMap = new Map([[roundTripped.key, roundTripped]]);
const populatedStore = {
  get: async (key) => summaryMap.get(key) ?? null,
};

// 3. Re-run 1-load Financier through runRecordedSchedule WITH stored summary.
const recordedStart = performance.now();
const verifiedReport = requireOk(
  await runRecordedSchedule(singleScenario, { summaryStore: populatedStore }),
  "recorded verified 1-load run",
);
const recordedVerifiedMs =
  Math.round((performance.now() - recordedStart) * 10) / 10;

const realResults = E.runResults(realRun, {
  after: null,
  through: realRun.position.time,
});
assert.equal(verifiedReport.status, "completed");
assert.equal(verifiedReport.verification.verifiedNativeTasks, 1);
assert.equal(verifiedReport.verification.unverifiedNativeTasks, 0);
assert.deepEqual(verifiedReport.verification.summaryKeysUsed, [
  roundTripped.key,
]);
assert.equal(
  verifiedReport.completedAtSeconds,
  realRun.position.time / 1_000_000,
  "Recorded completion time must match real Wasm MuJoCo to the microsecond",
);
assert.equal(verifiedReport.ordersCompleted, realResults.ordersCompleted);
assert.deepEqual(
  verifiedReport.reported.map((r) => ({
    destination: r.destination,
    product: r.product,
    amount: r.amount,
  })),
  realResults.reported.map((r) => ({
    destination: r.destination,
    product: r.product,
    amount: r.amount,
  })),
);

// Verify native pickup/placement event timestamps match real Wasm identically.
const realNativeEvents = realRun.events
  .filter(
    (event) =>
      (event.kind === "carrier-picked-up" || event.kind === "carrier-placed") &&
      String(event.task).endsWith("/transfer-cold-carrier"),
  )
  .map((event) => ({ kind: event.kind, time: event.time }));
assert.equal(
  realNativeEvents.length,
  2,
  "Expected pickup + placement on real run",
);
const realTransferStart = realRun.events.find(
  (event) =>
    event.kind === "task-started" &&
    String(event.task).endsWith("/transfer-cold-carrier"),
);
assert.ok(realTransferStart !== undefined);
const pickupEvent = roundTripped.events.find(
  (event) => event.kind === "pickup",
);
const placementEvent = roundTripped.events.find(
  (event) => event.kind === "placement",
);
assert.equal(
  realTransferStart.time + pickupEvent.step * 2000,
  realNativeEvents[0].time,
);
assert.equal(
  realTransferStart.time + placementEvent.step * 2000,
  realNativeEvents[1].time,
);

// 4. Re-run 1-load Financier with EMPTY store -> declared fallback + not_verified.
const unverifiedReport = requireOk(
  await runRecordedSchedule(singleScenario),
  "recorded unverified 1-load run",
);
assert.equal(unverifiedReport.status, "completed");
assert.equal(unverifiedReport.verification.verifiedNativeTasks, 0);
assert.equal(unverifiedReport.verification.unverifiedNativeTasks, 1);
assert.equal(unverifiedReport.verification.tasks[0].status, "not_verified");
assert.equal(
  unverifiedReport.verification.tasks[0].reason,
  "no_stored_physics_summary",
);
assert.equal(unverifiedReport.verification.tasks[0].durationSeconds, 10);

// 5. "Can we make 60 financiers by 9:00?" (8 loads = 63 packed + 1 sample).
const sixtyScenario = requireOk(
  await compileFinancierRecipe(financierRecipeInput(8, 2, 900), coldCell),
  "compile 60-financier scenario",
);
const sixtyStart = performance.now();
const sixtyThreeHour = requireOk(
  await runRecordedSchedule(sixtyScenario, {
    summaryStore: populatedStore,
    deadlineSeconds: 10_800,
  }),
  "60 financiers 3h deadline",
);
const sixtyRecordedMs = Math.round((performance.now() - sixtyStart) * 10) / 10;
const sixtyGenerous = requireOk(
  await runRecordedSchedule(sixtyScenario, {
    summaryStore: populatedStore,
    deadlineSeconds: 21_600,
  }),
  "60 financiers 6h deadline",
);
const sixtyUnverified = requireOk(
  await runRecordedSchedule(sixtyScenario, { deadlineSeconds: 10_800 }),
  "60 financiers unverified",
);

const packedPieces = sixtyThreeHour.reported.find(
  (entry) => entry.destination === "packed-pieces",
);
assert.ok(packedPieces !== undefined && packedPieces.amount >= 60);
assert.equal(sixtyThreeHour.status, "completed");
assert.equal(sixtyThreeHour.meetsDeadline, false);
assert.equal(sixtyThreeHour.verification.verifiedNativeTasks, 8);
assert.equal(sixtyThreeHour.verification.unverifiedNativeTasks, 0);
assert.equal(sixtyGenerous.status, "completed");
assert.equal(sixtyGenerous.meetsDeadline, true);
assert.equal(sixtyUnverified.verification.verifiedNativeTasks, 0);
assert.equal(sixtyUnverified.verification.unverifiedNativeTasks, 8);

const report = {
  journey: "recorded-schedule-execution",
  totalMs: Math.round((performance.now() - startedTotal) * 10) / 10,
  singleLoadParity: {
    wasmMs,
    recordedVerifiedMs,
    realCompletedAtSeconds: realRun.position.time / 1_000_000,
    recordedCompletedAtSeconds: verifiedReport.completedAtSeconds,
    summaryKey: roundTripped.key,
    summarySteps: roundTripped.steps,
    summaryDurationSeconds: roundTripped.durationMicroseconds / 1_000_000,
    summaryEvents: roundTripped.events,
    unverifiedCompletedAtSeconds: unverifiedReport.completedAtSeconds,
    unverifiedDurationSeconds:
      unverifiedReport.verification.tasks[0].durationSeconds,
  },
  sixtyFinanciers: {
    recordedMs: sixtyRecordedMs,
    packedPieces: packedPieces.amount,
    completedAtSeconds: sixtyThreeHour.completedAtSeconds,
    meetsThreeHourDeadline: sixtyThreeHour.meetsDeadline,
    threeHourMarginSeconds: sixtyThreeHour.deadlineMarginSeconds,
    meetsSixHourDeadline: sixtyGenerous.meetsDeadline,
    sixHourMarginSeconds: sixtyGenerous.deadlineMarginSeconds,
    verifiedNativeTasks: sixtyThreeHour.verification.verifiedNativeTasks,
    unverifiedFallbackTasks: sixtyUnverified.verification.unverifiedNativeTasks,
    unverifiedCompletedAtSeconds: sixtyUnverified.completedAtSeconds,
    topBottleneck: sixtyThreeHour.bottlenecks[0] ?? null,
  },
};
writeFileSync(
  join(output, "report.json"),
  `${JSON.stringify(report, null, 2)}\n`,
);
console.log(JSON.stringify(report, null, 2));
