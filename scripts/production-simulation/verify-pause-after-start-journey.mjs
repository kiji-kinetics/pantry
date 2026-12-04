import { collectingExecutionHost } from "./collecting-execution-host.mjs";
// Two real MuJoCo cells. A person pauses right after an arm starts an
// operation, as the Portal pause loop does (Refactor 18, F2). The pause is
// taken there, the save opens in a new host, and the continued run ends as a
// run with no pause. A run that stops at its event limit right after a start
// also saves and opens. Before Refactor 18 step 1 these saves failed with
// `checkpoint_differs`; step 1 refused them with `boundary_unsettled`, and
// step 2 saves the state that the controller has after the start.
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
async function begin(engine, leg, input) {
  const began = await engine.handle({
    kind: "begin",
    bundle,
    cells,
    identity: identity(leg, null),
    origin: { kind: "scenario", scenario: input },
  });
  assert.equal(began.kind, "began", JSON.stringify(began));
}
async function open(saved, leg) {
  const engine = await host();
  const opened = await engine.handle({
    kind: "begin",
    bundle,
    cells,
    identity: identity(leg, {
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
  return engine;
}
async function turn(engine) {
  const drove = await engine.handle({
    kind: "drive",
    turns: 1,
    until: 600_000_000,
  });
  assert.equal(drove.kind, "drove", JSON.stringify(drove));
  return drove;
}
/** Drives one turn at a time to the `count`th start; returns the events seen. */
async function toStart(engine, count) {
  let starts = 0;
  let events = 0;
  for (let turns = 0; turns < 20_000; turns++) {
    const drove = await turn(engine);
    events += drove.events.length;
    assert.notEqual(drove.view.status.kind, "completed", "a start came first");
    if (lastOp === "start" && ++starts === count)
      return { view: drove.view, events };
  }
  assert.fail(`start ${count} did not happen`);
}
async function toEnd(engine) {
  for (let turns = 0; turns < 20_000; turns++) {
    const drove = await engine.handle({
      kind: "drive",
      turns: 128,
      until: 600_000_000,
    });
    assert.equal(drove.kind, "drove", JSON.stringify(drove));
    if (drove.view.status.kind === "completed") {
      const state = await engine.handle({ kind: "state" });
      await engine.handle({ kind: "dispose" });
      return state.run;
    }
    assert.equal(drove.view.status.kind, "awaiting-execution");
  }
  assert.fail("The run did not complete");
}
function history(events) {
  const result = [];
  for (const { sequence: _sequence, execution: _execution, ...event } of events)
    if (event.kind !== "command-admitted") result.push(event);
  return result;
}
function world(run) {
  const {
    identity: _identity,
    commands: _commands,
    events: _events,
    position,
    ...state
  } = run;
  return { ...state, time: position.time };
}
/** The saved cell that started an operation and has no segment yet. */
function startedCell(document) {
  const started = document.state.cells.filter(
    (cell) =>
      cell.attempt?.lifecycle.kind === "running" &&
      cell.attempt.segments.length === 0 &&
      cell.attempt.origin.kind === "original",
  );
  assert.equal(started.length, 1, "one cell is saved right after its start");
  const cell = started[0];
  // The save holds the state with the operation loaded, at the same step.
  assert.notEqual(
    cell.committed.checkpoint.digest,
    cell.attempt.startingCheckpoint,
  );
  return cell;
}

const reference = await host();
await begin(reference, "reference", scenario);
const finished = await toEnd(reference);

const pauses = [];
// The first three starts: both cells, and a cell that starts while the other
// one runs.
for (const start of [1, 2, 3]) {
  const engine = await host();
  await begin(engine, `${start}a`, scenario);
  const { view } = await toStart(engine, start);
  const paused = await engine.handle({
    kind: "pause",
    commandId: `pause-${start}`,
  });
  assert.equal(paused.kind, "commanded", JSON.stringify(paused));
  assert.equal(
    paused.receipt.status,
    "accepted",
    "a pause right after a start is taken at once",
  );
  const saved = await engine.handle({ kind: "save" });
  assert.equal(saved.kind, "saved", JSON.stringify(saved));
  const cell = startedCell(saved.document);
  writeFileSync(
    join(output, `pause-${start}.json`),
    `${canonicalJson(saved.document)}\n`,
  );
  await engine.handle({ kind: "dispose" });
  // A new execution continues at the saved boundary with no resume command.
  const continued = await toEnd(await open(saved, `${start}b`));
  assert.deepEqual(history(continued.events), history(finished.events));
  assert.deepEqual(world(continued), world(finished));
  pauses.push({
    start,
    startedAt: view.time,
    cell: cell.id,
    pausedAt: saved.document.state.position.time,
    endsAsTheReference: true,
  });
}

const limits = [];
// A run that stops at its event limit right after a start, where nobody can
// drive one more turn.
for (const start of [1, 2]) {
  const probe = await host();
  await begin(probe, `limit-${start}-probe`, scenario);
  const { events } = await toStart(probe, start);
  await probe.handle({ kind: "dispose" });
  const capped = {
    ...scenario,
    limits: { ...scenario.limits, eventCap: events },
  };
  const engine = await host();
  await begin(engine, `limit-${start}a`, capped);
  let status = "awaiting-execution";
  for (let drives = 0; status === "awaiting-execution"; drives++) {
    assert.ok(drives < 20_000, "the capped run stops");
    const drove = await engine.handle({
      kind: "drive",
      turns: 128,
      until: 600_000_000,
    });
    assert.equal(drove.kind, "drove", JSON.stringify(drove));
    status = drove.view.status.kind;
  }
  assert.equal(status, "stopped-at-limit");
  assert.equal(lastOp, "start", "the run stops right after a start");
  const saved = await engine.handle({ kind: "save" });
  assert.equal(saved.kind, "saved", JSON.stringify(saved));
  const cell = startedCell(saved.document);
  writeFileSync(
    join(output, `limit-${start}.json`),
    `${canonicalJson(saved.document)}\n`,
  );
  await engine.handle({ kind: "dispose" });
  // The controller restores the operation inside the saved world.
  const reopened = await open(saved, `limit-${start}b`);
  const state = await reopened.handle({ kind: "state" });
  const restored = state.run.cells.find((entry) => entry.id === cell.id);
  assert.equal(restored.attempt.lifecycle.kind, "dispatched");
  assert.equal(restored.attempt.origin.kind, "continuation");
  assert.deepEqual(
    restored.attempt.origin.resumeFrom,
    cell.committed.checkpoint,
  );
  const again = await reopened.handle({
    kind: "drive",
    turns: 8,
    until: 600_000_000,
  });
  assert.equal(again.kind, "drove", JSON.stringify(again));
  assert.equal(again.view.status.kind, "stopped-at-limit");
  await reopened.handle({ kind: "dispose" });
  limits.push({ start, eventCap: events, cell: cell.id, opened: true });
}

writeFileSync(
  join(output, "report.json"),
  `${canonicalJson({
    result: "passed",
    bundle: bundle.id,
    reference: { completedAt: finished.position.time },
    pauses,
    limits,
  })}\n`,
);
console.log(
  `Pause after start passed: ${pauses.length} pauses, ${limits.length} limits; ${output}`,
);
