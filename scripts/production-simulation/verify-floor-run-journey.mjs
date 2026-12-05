// The floor shift on the engine, compared with the schedule planner
// (Refactor 18, step 22).
//
// The floor run is an engine run: the engine decides each start, each baker
// and each bake cycle. `floorRun` shows that run in the shape that the floor
// views read. This journey runs the same input through the planner and through
// the engine, and it requires equal runs: the same tasks, bakers, routes,
// waits with their parts and reasons, oven cycles, completions, clock steps
// and end. It covers the cases of the `financier` journey, the authored manual
// rules, a third baker, the settings of a procedure and two edited floor
// plans. On an edited floor plan the planner chooses a baker by zone and
// distance; the engine gets that choice as the scenario option `preference`.
//
// The vitrine reads the floor run of the engine and takes its demand as a
// parameter (step 15): two calls with the same run and the same demand give
// equal shift reports, and another demand gives another report.
//
// It also proves that the view fails closed: a view of an engine run with the
// input of another shift is an error, not a run.
//
// Usage: tsx scripts/production-simulation/verify-floor-run-journey.mjs <fresh output dir>
import assert from "node:assert/strict";
import { existsSync, mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { canonicalJson, sha256Hex } from "../../packages/std/src/index.ts";
import {
  parseSettings,
  sampleSettings,
} from "../../packages/bakery-model/src/bakery.ts";
import {
  admitScenario,
  advanceRun,
  startRun,
} from "../../packages/production-simulation/src/index.ts";
import { compileFinancier } from "../../packages/production-simulation/src/recipes/bakery/financier.ts";
import {
  floorRun,
  floorView,
} from "../../packages/production-simulation/src/recipes/bakery/floor-run.ts";
import {
  resolveAuthoredFinancierRun,
  simulateSteps,
} from "../../packages/production-simulation/src/recipes/bakery/schedule.ts";
import { stations } from "../../packages/production-simulation/src/recipes/bakery/schedule-layout.ts";
import { summarizeVitrineShiftService } from "../../packages/production-simulation/src/recipes/bakery/shift-report.ts";
import { presetVitrineDemand } from "../../packages/production-simulation/src/recipes/bakery/vitrine-demand.ts";
import { evidenceWriter, value } from "./execution-journey.mjs";

assert.equal(process.argv.length, 3, "Provide a fresh output directory");
const output = resolve(process.argv[2]);
assert.equal(existsSync(output), false, "Choose a fresh output directory");
mkdirSync(output, { recursive: true });
const save = evidenceWriter(output);

function handoffs(transform) {
  const result = {};
  for (const item of stations)
    result[item.id] = transform(item.id, item.handoff);
  return result;
}
// The edited floor plans of the `schedule-layout` journey. "moved" moves the
// oven and the rack, starts the bakers at other points and walks around an
// obstacle. "wide" spreads the stations.
const PLANS = {
  "built-in": null,
  moved: {
    handoffs: handoffs((id, [x, y]) =>
      id === "bake" || id === "cool" ? [x + 1.6, y + 0.9] : [x, y],
    ),
    workerStarts: [
      [-5, 1.2],
      [-4.4, 1.2],
      [-3.8, 1.2],
    ],
    routeBetween: (from, to) =>
      from[0] === to[0] && from[1] === to[1]
        ? [from, to]
        : [from, [from[0], 1.8], [to[0], 1.8], to],
  },
  wide: { handoffs: handoffs((_id, [x, y]) => [x * 1.7, y]) },
};

const authoredRules = [
  {
    bakeryTaskId: "batch:A:process:stage",
    workerId: "human-2",
    earliestStartSeconds: 600,
    dependsOn: ["batch:C:process:portion"],
  },
  {
    bakeryTaskId: "batch:B:process:stage",
    workerId: "human-1",
    earliestStartSeconds: 3000,
    dependsOn: ["batch:A:transfer:stage:portion"],
  },
  {
    bakeryTaskId: "batch:C:process:pack",
    workerId: "human-1",
    earliestStartSeconds: 0,
    dependsOn: ["batch:B:process:stage"],
  },
];
const authored = { workerCount: 2, rackTrays: 6, horizonMinutes: 240 };

// name, settings, variant, manual rules. The first eight are the cases of the
// `financier` journey.
const SHIFTS = [
  ["normal", {}, "normal", []],
  ["outage", { horizonMinutes: 240 }, "outage", []],
  ["shift-limit", { horizonMinutes: 30, outageEnd: 20 }, "normal", []],
  [
    "blocked-cooling",
    { batchCount: 6, rackTrays: 2, horizonMinutes: 240, loadWindow: 10 },
    "normal",
    [],
  ],
  [
    "whole-batch-slots",
    { batchCount: 4, ovenTrays: 3, rackTrays: 3, horizonMinutes: 240 },
    "outage",
    [],
  ],
  [
    "zero-window",
    { batchCount: 4, loadWindow: 0, workerCount: 1, horizonMinutes: 240 },
    "normal",
    [],
  ],
  ["authored-normal", authored, "normal", authoredRules],
  ["authored-outage", authored, "outage", authoredRules],
  [
    "three-bakers",
    { workerCount: 3, batchCount: 6, horizonMinutes: 240 },
    "normal",
    [],
  ],
  // A procedure gives the floor run its settings (`runProcedure`): each
  // operation has the duration of its procedure record.
  [
    "procedure",
    {
      stage: 3,
      portion: 7,
      bake: 14,
      cool: 6,
      demould: 4,
      finishCooling: 18,
      pack: 5,
      horizonMinutes: 240,
    },
    "normal",
    [],
  ],
];

function settings(overrides) {
  const parsed = parseSettings({ ...sampleSettings(), ...overrides });
  assert.equal(parsed.kind, "valid", JSON.stringify(parsed));
  return parsed.settings;
}

function plannerRun(input) {
  const execution = simulateSteps(input);
  const steps = [];
  let step = execution.next();
  while (!step.done) {
    steps.push(step.value);
    step = execution.next();
  }
  return { run: step.value, steps };
}

// A run as plain data, as a view and a saved file read it.
function plain(data) {
  return JSON.parse(canonicalJson(data));
}

function bakers(run) {
  const result = {};
  for (const item of run.intervals)
    if (item.kind !== "wait" && item.attended)
      result[item.executor] = (result[item.executor] ?? 0) + 1;
  return result;
}

const rows = [];
for (const [plan, layout] of Object.entries(PLANS)) {
  for (const [shift, overrides, variant, rules] of SHIFTS) {
    const name = `${shift}@${plan}`;
    const input = value(
      resolveAuthoredFinancierRun(settings(overrides), variant, rules, layout),
    );
    const expected = plain(plannerRun(input));
    const started = performance.now();
    const actual = plain(value(await floorRun(input)));
    const milliseconds = performance.now() - started;
    assert.deepEqual(actual.run, expected.run, `${name}: the run`);
    assert.deepEqual(actual.steps, expected.steps, `${name}: the clock steps`);
    const scenario = await compileFinancier(input);
    let preferences = 0;
    for (const workflow of scenario.workflows)
      for (const task of workflow.tasks)
        if (task.executor.kind === "attended" && task.executor.preference)
          preferences += 1;
    // Only an edited floor plan with a choice of bakers asks for the option,
    // so no other engine scenario changes.
    assert.equal(
      preferences > 0,
      layout !== null && input.resources.length > 1,
      `${name}: the baker choice option`,
    );
    save(`${name}.json`, actual.run);
    rows.push({
      case: name,
      result: actual.run.kind,
      end: actual.run.end,
      tasks: actual.run.intervals.filter((item) => item.kind !== "wait").length,
      waits: actual.run.intervals.filter((item) => item.kind === "wait").length,
      ovenCycles: actual.run.cycles.length,
      bakers: bakers(actual.run),
      tasksWithBakerChoice: preferences,
      engineAndViewMilliseconds: Math.round(milliseconds),
      runDigest: await sha256Hex(canonicalJson(actual.run)),
    });
  }
}

// The baker choice changes a run: on the "moved" plan the bakers do other
// tasks than on the built-in plan.
const bakerSplit = (name) => rows.find((row) => row.case === name).bakers;
assert.notDeepEqual(
  bakerSplit("three-bakers@moved"),
  bakerSplit("three-bakers@built-in"),
);

// Fail closed. The engine runs one shift; the view gets the input of another.
async function engineRun(input) {
  const admitted = value(await admitScenario(await compileFinancier(input)));
  const run = value(
    startRun(
      admitted,
      {
        runId: "floor-run-journey",
        executionId: "other-shift",
        hostSession: "journey",
        bundle: null,
        parent: null,
      },
      [],
    ),
  );
  return advanceRun(run, admitted.scenario.limits.horizon);
}
// The engine has a rack for six trays; the view reads a rack for two.
const crowded = { batchCount: 6, horizonMinutes: 240, loadWindow: 10 };
const largeRack = value(
  resolveAuthoredFinancierRun(
    settings({ ...crowded, rackTrays: 6 }),
    "normal",
    [],
    null,
  ),
);
const smallRack = value(
  resolveAuthoredFinancierRun(
    settings({ ...crowded, rackTrays: 2 }),
    "normal",
    [],
    null,
  ),
);
const refused = floorView(smallRack, await engineRun(largeRack));
assert.equal(refused.ok, false, "A view of another shift is refused");
assert.equal(refused.error.code, "view_mismatch");

// The vitrine demand is a parameter. The simulation package keeps no demand,
// so a report depends on the run and the demand only.
const served = value(
  await floorRun(
    value(resolveAuthoredFinancierRun(settings({}), "normal", [], null)),
  ),
).run;
const normalDemand = presetVitrineDemand("normal");
const first = summarizeVitrineShiftService(served, served.end, normalDemand);
const second = summarizeVitrineShiftService(
  served,
  served.end,
  presetVitrineDemand("normal"),
);
assert.deepEqual(second, first, "Equal demand gives an equal shift report");
const largerDemand = {
  ...normalDemand,
  added: [
    {
      id: "ORD-109",
      channel: "counter",
      channelLabel: "Counter POS",
      label: "One more order",
      orderedAt: 40 * 60,
      loosePieces: 12,
      ballotinBoxes: 2,
    },
  ],
};
const larger = summarizeVitrineShiftService(served, served.end, largerDemand);
assert.equal(larger.totalOrders, first.totalOrders + 1);
const rush = summarizeVitrineShiftService(
  served,
  served.end,
  presetVitrineDemand("weekend-rush"),
);
assert.notDeepEqual(rush, first);
// The other demands changed nothing that the first demand reads.
assert.deepEqual(
  summarizeVitrineShiftService(served, served.end, normalDemand),
  first,
);
save("shift-reports.json", { normal: first, oneMoreOrder: larger, rush });

const summary = {
  journey: "floor-run",
  cases: rows.length,
  equalToPlanner: rows.length,
  refusedView: refused.error,
  shiftReports: {
    equalFromTwoCalls: true,
    orders: {
      normal: first.totalOrders,
      oneMoreOrder: larger.totalOrders,
      rush: rush.totalOrders,
    },
    fulfilled: {
      normal: first.fulfilledOrders,
      oneMoreOrder: larger.fulfilledOrders,
      rush: rush.fulfilledOrders,
    },
  },
  rows,
};
save("summary.json", summary);
console.log(
  `floor-run: ${rows.length} cases equal to the planner; a view of another shift is refused (${refused.error.detail})`,
);
