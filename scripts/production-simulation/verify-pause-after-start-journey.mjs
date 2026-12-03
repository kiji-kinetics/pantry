import { collectingExecutionHost } from "./collecting-execution-host.mjs";
// Two real MuJoCo cells. A person pauses right after an arm starts an
// operation, as the Portal pause loop does (Refactor 18, F2): pause, and on
// `boundary_unsettled` drive one turn and pause again. The save must open in a
// new host and drive on. Before Refactor 18 step 1 the engine accepted the
// pause between the start and the first segment, and the save then failed with
// `checkpoint_differs`.
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { canonicalJson } from "../../packages/std/src/index.ts";
import { BAKERY_BROWSER_BUNDLE } from "../../packages/production-simulation/src/simulator/browser-physics-asset.ts";
import {
  buildExecutionBundle,
  prepareCell,
  runtimeModule,
} from "./build-execution-bundle.mjs";
import { twoCellScenarios } from "./two-cell-scenario.mjs";

assert.equal(process.argv.length, 3, "Provide an artifact directory");
const output = resolve(process.argv[2]);
mkdirSync(output, { recursive: true });
const runtime = resolve(
  `apps/portal/public/bakery-physics/bundles/${BAKERY_BROWSER_BUNDLE.id}`,
);
const built = await buildExecutionBundle(runtime, join(output, "executions"));
const E = await import(
  pathToFileURL(join(built.directory, "production-engine.mjs")).href
);
const bundle = built.manifest.bundle;
const cells = [
  await prepareCell(runtime, "cold-cell-1"),
  await prepareCell(runtime, "cold-cell-2"),
];
function value(result) {
  assert.ok(result.ok, JSON.stringify(result.error));
  return result.value;
}
const { scenario } = await twoCellScenarios(
  value(E.parseNativeCell(cells[0])),
  value(E.parseNativeCell(cells[1])),
);
const encoder = new TextEncoder();
const decoder = new TextDecoder();
const codec = {
  encode: encoder.encode.bind(encoder),
  decode: decoder.decode.bind(decoder),
};

// The last controller command of each host, to find the turn after a start.
let lastOp = null;
async function host() {
  const transport = E.wasmTransport(await runtimeModule(runtime), codec);
  return collectingExecutionHost(E, {
    ...transport,
    async send(command) {
      lastOp = command.op;
      return transport.send(command);
    },
  });
}
function identity(leg, parent) {
  return {
    runId: "pause-after-start",
    executionId: `execution-${leg}`,
    hostSession: `host-${leg}`,
    parent,
  };
}

/** The Portal loop of `pauseExecution` in oven-workspace.tsx. */
async function pauseLikeThePortal(engine, label) {
  const refusals = [];
  for (let attempt = 0; attempt < 64; attempt++) {
    const paused = await engine.handle({
      kind: "pause",
      commandId: `${label}-${attempt}`,
    });
    assert.equal(paused.kind, "commanded", JSON.stringify(paused));
    if (paused.receipt.status === "accepted") return refusals;
    assert.equal(paused.receipt.reason, "boundary_unsettled");
    refusals.push(paused.receipt.reason);
    const drove = await engine.handle({
      kind: "drive",
      turns: 1,
      until: 600_000_000,
    });
    assert.equal(drove.kind, "drove", JSON.stringify(drove));
  }
  assert.fail("The pause never settled");
}

const cases = [];
// The first three starts of the scenario: both cells, and a cell that starts
// while the other one runs.
for (const start of [1, 2, 3]) {
  const engine = await host();
  const began = await engine.handle({
    kind: "begin",
    bundle,
    cells,
    identity: identity(`${start}a`, null),
    origin: { kind: "scenario", scenario },
  });
  assert.equal(began.kind, "began", JSON.stringify(began));
  let starts = 0;
  let view = null;
  for (let turn = 0; turn < 20_000; turn++) {
    const drove = await engine.handle({
      kind: "drive",
      turns: 1,
      until: 600_000_000,
    });
    assert.equal(drove.kind, "drove", JSON.stringify(drove));
    assert.notEqual(drove.view.status.kind, "completed", "a start came first");
    if (lastOp === "start" && ++starts === start) {
      view = drove.view;
      break;
    }
  }
  assert.ok(view !== null, `start ${start} happened`);
  const startedAt = view.time;
  const refusals = await pauseLikeThePortal(engine, `pause-${start}`);
  assert.ok(
    refusals.length > 0,
    "the pause waits for the first segment of the started operation",
  );
  const saved = await engine.handle({ kind: "save" });
  assert.equal(saved.kind, "saved", JSON.stringify(saved));
  writeFileSync(
    join(output, `save-${start}.json`),
    `${canonicalJson(saved.document)}\n`,
  );
  await engine.handle({ kind: "dispose" });

  const second = await host();
  const opened = await second.handle({
    kind: "begin",
    bundle,
    cells,
    identity: identity(`${start}b`, {
      snapshot: saved.document.snapshot,
      execution: saved.document.state.identity.executionId,
    }),
    origin: {
      kind: "snapshot",
      document: saved.document,
      checkpoints: saved.artifacts,
    },
  });
  assert.equal(opened.kind, "began", JSON.stringify(opened));
  // A new execution continues at the saved boundary with no resume command.
  const drove = await second.handle({
    kind: "drive",
    turns: 8,
    until: 600_000_000,
  });
  assert.equal(drove.kind, "drove", JSON.stringify(drove));
  assert.ok(drove.view.time >= saved.document.state.position.time);
  await second.handle({ kind: "dispose" });
  cases.push({
    start,
    startedAt,
    pauseRefusals: refusals.length,
    pausedAt: saved.document.state.position.time,
    reopenedAndDrove: true,
  });
}

writeFileSync(
  join(output, "report.json"),
  `${canonicalJson({ result: "passed", bundle: bundle.id, cases })}\n`,
);
console.log(`Pause after start passed: ${cases.length} cases; ${output}`);
