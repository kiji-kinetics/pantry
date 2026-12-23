// Offline coordination study. No commands go to physical devices.
import assert from "node:assert/strict";
import { timeFromSeconds } from "../../../packages/production-simulation/src/time.ts";
import {
  admitScenario,
  advanceRun,
  startRun,
} from "../../../packages/production-simulation/src/index.ts";
import {
  compilePieRecipe,
  pieRecipeInput,
} from "../../../packages/production-simulation/src/recipes/bakery/pie.ts";

function value(result) {
  if (!result.ok) throw Error(JSON.stringify(result.error));
  return result.value;
}

function isBaker(resource) {
  return resource.id === "baker";
}

function assemblyArm(key) {
  if (key.startsWith("prepare-pie-tray-") || key.startsWith("line-tins-"))
    return "arm-a";
  if (
    key.startsWith("fill-pies-") ||
    key.startsWith("lid-pies-") ||
    key.startsWith("egg-wash-pies-")
  )
    return "arm-b";
  throw Error("No arm assignment for " + key);
}

// Use the recipe's own steps, stock, tray carriers, scale and durations.
// Only the second tray's start may be independent. Both must finish before load.
async function study(mode, fillingSeconds) {
  const recipe = pieRecipeInput({
    stage: "assembly",
    pies: ["steak-and-pepper"],
    piesPerType: 6,
  });
  const scenario = value(await compilePieRecipe(recipe));
  const [workflow] = scenario.workflows;
  const baker = scenario.resources.find(isBaker);
  for (const id of ["arm-a", "arm-b"])
    scenario.resources.push({ ...baker, id });
  const ready = [];
  for (const task of workflow.tasks) {
    if (task.key === "load-pie-oven") {
      task.prerequisites = ready;
      break;
    }
    if (task.key === "prepare-pie-tray-b" && mode === "overlap") {
      assert.deepEqual(task.prerequisites, ["egg-wash-pies-a"]);
      task.prerequisites = [];
    }
    if (task.key.startsWith("fill-pies-"))
      task.releaseAfter = value(timeFromSeconds(fillingSeconds));
    if (task.key.startsWith("egg-wash-pies-")) ready.push(task.key);
    task.executor.workers = [assemblyArm(task.key)];
  }
  const admitted = value(await admitScenario(scenario));
  const run = value(
    startRun(
      admitted,
      {
        runId: "pie-assembly",
        executionId: mode,
        hostSession: "gantry",
        bundle: null,
        parent: null,
      },
      [],
    ),
  );
  const result = advanceRun(run, scenario.limits.horizon);
  return report(result, workflow, mode, fillingSeconds);
}

function report(run, workflow, mode, fillingSeconds) {
  assert.equal(run.status.kind, "awaiting-inspection");
  const byKey = new Map();
  for (const task of workflow.tasks) byKey.set(task.key, task);
  const workers = new Map();
  const carriers = new Map();
  for (const event of run.events) {
    if (event.kind === "carrier-acquired")
      carriers.set(event.role, event.carrier);
    if (event.kind === "worker-assigned") workers.set(event.task, event.worker);
  }
  const timeline = [];
  const trays = [];
  let ovenLoad;
  for (const lot of run.lots) {
    if (lot.product === "baked-pies")
      trays.push({ tray: lot.holder.carrier, pies: lot.remaining.amount });
  }
  for (const task of run.tasks) {
    const key = task.subject.key;
    if (key === "load-pie-oven") ovenLoad = task.startedAt / 1e6;
    const worker = workers.get(task.id);
    if (!worker || worker === "baker") continue;
    const definition = byKey.get(key);
    const carrier = carriers.get("pie-tray-" + key.slice(-1));
    assert.ok(carrier);
    const resources = [worker, carrier];
    for (const claim of definition.claims) resources.push(claim.resource);
    timeline.push({
      step: key,
      resources,
      start: task.startedAt / 1e6,
      end: task.completedAt / 1e6,
    });
  }
  timeline.sort(byStart);
  const available = new Map();
  for (const step of timeline) {
    if (step.step.startsWith("fill-pies-"))
      assert.ok(step.start >= fillingSeconds);
    for (const resource of step.resources) {
      assert.ok(
        step.start >= (available.get(resource) ?? 0),
        "Double booking: " + resource,
      );
      available.set(resource, step.end);
    }
  }
  assert.equal(timeline.length, 10);
  for (const tray of trays) assert.ok(ovenLoad >= available.get(tray.tray));
  assert.equal(trays.length, 2);
  assert.notEqual(trays[0].tray, trays[1].tray);
  for (const tray of trays) assert.equal(tray.pies, 3);
  return {
    mode,
    fillingSeconds,
    ovenLoadSeconds: ovenLoad,
    traysAtInspection: trays,
    timeline,
  };
}

function byStart(a, b) {
  return a.start - b.start;
}

const sequential = await study("sequential", 0);
const overlap = await study("overlap", 0);
const delayed = await study("overlap", 360);
assert.ok(overlap.ovenLoadSeconds < sequential.ovenLoadSeconds);
assert.ok(delayed.ovenLoadSeconds > overlap.ovenLoadSeconds);
console.log(
  JSON.stringify(
    {
      evidence: "Assumed recipe times, no arm motion",
      sequential,
      overlap,
      delayed,
    },
    null,
    2,
  ),
);
