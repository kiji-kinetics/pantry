import assert from "node:assert/strict";
import test from "node:test";
import { admitScenario } from "@kiji-kinetics/production-simulation";
import { compileTeaLatteRecipe } from "@kiji-kinetics/production-simulation/recipes/bakery/tea-latte";
import {
  applyApplianceFeedbackToScenario,
  applyApplianceFeedbackToSource,
} from "@kiji-kinetics/production-simulation/recipes/bakery/appliance-schedule-feedback";

function mockRecord({
  workflowId,
  taskKey,
  appliance = "maruzen-mbco-5e",
  simulatedSeconds = 10,
  recoveryDelaySeconds = 0,
  cascadeShiftedByUs = 0,
  atRisk = false,
  rejected = false,
}) {
  return {
    index: 0,
    taskId: `${workflowId}#0/${taskKey}`,
    instanceId: `${workflowId}#0`,
    workflowId,
    taskKey,
    startedAtUs: 0,
    completedAtUs: simulatedSeconds * 1_000_000,
    cascadeShiftedByUs,
    category: "oven",
    appliance,
    label: taskKey,
    resumedFromCheckpointDigest: null,
    request: { file: "{}" },
    result: {
      outcome: rejected
        ? { kind: "rejected", reason: "thermal-fault" }
        : { kind: "completed" },
      samples: [],
      file: "{}",
    },
    recordingDigest: "a".repeat(64),
    checkpointDigest: "b".repeat(64),
    sampleCount: 10,
    simulatedSeconds,
    inputBatch: null,
    transferred: [],
    finalController: null,
    finalDisplays: [],
    coupledPhysics: {
      entryTemperatureC: 20,
      exitTemperatureC: atRisk ? 98 : 80,
      inspectionDecision: {
        recommendedOutcome: atRisk ? "reject" : "accept",
        gateKind: "thermal-nominal-gate",
        targetSpecRange: "75–85 °C",
        measuredValue: atRisk ? 98 : 80,
        unit: "°C",
        rationale: atRisk ? "Overheated beyond target band" : "Within target",
      },
    },
    ...(recoveryDelaySeconds > 0
      ? {
          faultRestore: {
            faultSimulatedSeconds: recoveryDelaySeconds / 2,
            restoredSimulatedSeconds: recoveryDelaySeconds / 2,
          },
        }
      : {}),
  };
}

function mockReport(records) {
  return {
    records,
    taskCount: records.length,
    applianceCount: 1,
  };
}

test("extends task duration from MuJoCo simulated floor, fault recovery delay, and at-risk rework allowance", async () => {
  const compiled = await compileTeaLatteRecipe({
    revision: 1,
    variety: "matcha",
    orders: 1,
    milkG: 200,
    whiskSeconds: 35,
  });
  assert.equal(compiled.ok, true);
  const scenario = compiled.value;
  const wf = scenario.workflows[0];
  const timedTasks = wf.tasks.filter(
    (t) => t.executor.kind === "declared" || t.executor.kind === "attended",
  );
  assert.ok(timedTasks.length >= 2);
  const first = timedTasks[0];
  const second = timedTasks[1];
  const firstDeclaredS = Math.round(first.executor.duration / 1_000_000);
  const secondDeclaredS = Math.round(second.executor.duration / 1_000_000);

  const feedback = applyApplianceFeedbackToScenario(
    scenario,
    mockReport([
      mockRecord({
        workflowId: wf.id,
        taskKey: first.key,
        simulatedSeconds: firstDeclaredS + 14,
        recoveryDelaySeconds: 12,
      }),
      mockRecord({
        workflowId: wf.id,
        taskKey: second.key,
        simulatedSeconds: 6,
        atRisk: true,
      }),
    ]),
  );

  assert.equal(feedback.changed, true);
  assert.equal(feedback.adjustments.length, 2);
  assert.equal(feedback.atRiskCount, 1);

  const updatedFirst = feedback.scenario.workflows[0].tasks.find(
    (t) => t.key === first.key,
  );
  assert.equal(
    Math.round(updatedFirst.executor.duration / 1_000_000),
    firstDeclaredS + 26,
  );
  assert.equal(updatedFirst.executor.evidence, "model");

  const updatedSecond = feedback.scenario.workflows[0].tasks.find(
    (t) => t.key === second.key,
  );
  assert.ok(
    Math.round(updatedSecond.executor.duration / 1_000_000) >=
      secondDeclaredS + 30,
  );
  assert.equal(updatedSecond.executor.evidence, "model");

  const admitted = await admitScenario(feedback.scenario);
  assert.equal(admitted.ok, true);

  // Re-applying passing checks within updated durations is a clean no-op.
  const secondPass = applyApplianceFeedbackToScenario(
    feedback.scenario,
    mockReport([
      mockRecord({
        workflowId: wf.id,
        taskKey: first.key,
        simulatedSeconds: 5,
      }),
    ]),
  );
  assert.equal(secondPass.changed, false);
  assert.equal(secondPass.totalDeltaSeconds, 0);
});

test("applyApplianceFeedbackToSource updates recipe sources and skips snapshots", async () => {
  const compiled = await compileTeaLatteRecipe({
    revision: 1,
    variety: "houjicha",
    orders: 1,
    milkG: 200,
    whiskSeconds: 25,
  });
  assert.equal(compiled.ok, true);
  const scenario = compiled.value;
  const wf = scenario.workflows[0];
  const task = wf.tasks.find(
    (t) => t.executor.kind === "declared" || t.executor.kind === "attended",
  );
  const applied = applyApplianceFeedbackToSource(
    { kind: "recipe", name: "Houjicha", scenario },
    mockReport([
      mockRecord({
        workflowId: wf.id,
        taskKey: task.key,
        simulatedSeconds: 4,
      }),
    ]),
  );
  assert.notEqual(applied, null);
  assert.equal(applied.feedback.changed, true);
  assert.equal(applied.feedback.calibratedTaskCount, 1);
  assert.equal(applied.feedback.totalDeltaSeconds, 0);
  assert.equal(
    applyApplianceFeedbackToSource(
      { kind: "snapshot", name: "Saved", save: {}, cells: [] },
      mockReport([]),
    ),
    null,
  );
});
