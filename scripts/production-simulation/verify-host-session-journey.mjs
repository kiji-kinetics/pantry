// The session of one execution host, on two real MuJoCo cells (Refactor 18,
// F3). A host that fails is disposed, and no cell stays open in the
// controller. A refused begin leaves no cell open. Requests that arrive
// together run one at a time. Before step 3 a faulted host refused `dispose`,
// a refused begin left its cells open, and two requests shared the
// controller. The last case is a cell whose recordings compress badly: its
// pack is larger than the limit of the artifact queue. Before the fix of
// 2026-12-07 the host refused that pack on each drive and each save, with an
// empty queue, so the run could not move and could not be saved.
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
const cellIds = ["cold-cell-1", "cold-cell-2"];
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
const UNTIL = 600_000_000;

/**
 * One controller with a host over it. The transport only records and answers
 * calls: it counts the calls that are in flight, and a fault that a case
 * sets makes one call fail, as a controller that does not answer.
 */
async function controller() {
  const transport = E.wasmTransport(await runtimeModule(runtime), codec);
  const seen = {
    inFlight: 0,
    overlaps: 0,
    advances: 0,
    /** The advance that fails, counted from one. */
    failAdvance: 0,
    /** A cell that the controller does not close. */
    keepOpen: null,
    /** Lets the next request in before the call, if the host allows one. */
    slow: false,
    /** The characters that each segment gains: a recording that compresses badly. */
    dense: 0,
  };
  const watched = {
    ...transport,
    async send(command) {
      seen.inFlight += 1;
      if (seen.inFlight > 1) seen.overlaps += 1;
      try {
        if (seen.slow) await new Promise(setImmediate);
        if (command.op === "advance" && ++seen.advances === seen.failAdvance)
          throw new Error("The controller did not answer.");
        if (command.op === "dispose" && command.cell === seen.keepOpen)
          throw new Error("The controller did not answer.");
        const reply = await transport.send(command);
        if (seen.dense > 0 && command.op === "advance" && reply.segment)
          reply.segment = { ...reply.segment, dense: digits(seen.dense) };
        return reply;
      } finally {
        seen.inFlight -= 1;
      }
    },
  };
  /** The cells that the controller holds open, asked of the controller. */
  async function open() {
    const found = [];
    for (const cell of cellIds) {
      let reply;
      try {
        reply = await transport.send({ op: "observe", cell });
      } catch {
        continue;
      }
      if (reply.kind === "observed") found.push(cell);
    }
    return found;
  }
  return { host: E.createExecutionHost(watched), seen, open };
}

/** Digits that a pack halves at most: the samples of a dense recording. */
let digitState = 0x2545f491;
function digits(count) {
  let text = "";
  while (text.length < count) {
    digitState ^= digitState << 13;
    digitState ^= digitState >>> 17;
    digitState ^= digitState << 5;
    text += (digitState >>> 0).toString(16).padStart(8, "0");
  }
  return text.slice(0, count);
}

function identity(leg, parent) {
  return {
    runId: "host-session",
    executionId: `execution-${leg}`,
    hostSession: `host-${leg}`,
    parent,
  };
}
function begin(host, leg, input) {
  return host.handle({
    kind: "begin",
    bundle,
    cells,
    identity: identity(leg, null),
    origin: { kind: "scenario", scenario: input },
  });
}
/** Stores what the host offers, as a product host does between requests. */
async function drain(host, kept) {
  let acknowledged = null;
  for (;;) {
    const next = await host.handle({ kind: "artifact", acknowledged });
    assert.equal(next.kind, "artifact", JSON.stringify(next));
    if (next.artifact === null) return;
    kept.set(next.artifact.digest, next.artifact);
    acknowledged = next.artifact.digest;
  }
}
async function toEnd(host) {
  const kept = new Map();
  for (let turns = 0; turns < 20_000; turns++) {
    const drove = await host.handle({
      kind: "drive",
      turns: 128,
      until: UNTIL,
    });
    assert.equal(drove.kind, "drove", JSON.stringify(drove));
    await drain(host, kept);
    if (drove.view.status.kind === "completed") {
      const state = await host.handle({ kind: "state" });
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
function sameRun(run, reference, why) {
  assert.deepEqual(history(run.events), history(reference.events), why);
  assert.deepEqual(world(run), world(reference), why);
}
async function reasonOf(host, request) {
  const reply = await host.handle(request);
  assert.equal(reply.kind, "refused", JSON.stringify(reply));
  return reply.reason;
}

const report = { result: "passed", bundle: bundle.id };

// The run with no fault, which each later case must reproduce.
const reference = await controller();
assert.equal(
  (await begin(reference.host, "reference", scenario)).kind,
  "began",
);
const finished = await toEnd(reference.host);

// Dispose is valid in each state, and it closes each cell.
{
  const { host, open } = await controller();
  assert.deepEqual(await host.handle({ kind: "dispose" }), {
    kind: "disposed",
  });
  assert.deepEqual(
    await host.handle({ kind: "artifact", acknowledged: null }),
    {
      kind: "artifact",
      artifact: null,
    },
  );
  assert.equal(
    await reasonOf(host, { kind: "drive", turns: 1, until: UNTIL }),
    "not_begun",
  );
  assert.equal((await begin(host, "live", scenario)).kind, "began");
  assert.equal(await reasonOf(host, { kind: "begin" }), "already_begun");
  assert.deepEqual(await open(), cellIds);
  assert.deepEqual(await host.handle({ kind: "dispose" }), {
    kind: "disposed",
  });
  assert.deepEqual(await open(), [], "a disposed run leaves no cell open");
  assert.deepEqual(await host.handle({ kind: "dispose" }), {
    kind: "disposed",
  });
  report.disposeInEachState = true;
}

// The schema of each kind refuses a malformed request and names the field
// (Refactor 18, step 21). A refused request changes nothing: the run then
// ends as the reference does.
{
  const { host, open } = await controller();
  const refusalOf = async (request) => {
    const reply = await host.handle(request);
    assert.equal(reply.kind, "refused", JSON.stringify(reply));
    assert.equal(typeof reply.detail, "string", JSON.stringify(reply));
    return { reason: reply.reason, detail: reply.detail };
  };
  const { cells: _cells, ...withoutCells } = {
    kind: "begin",
    bundle,
    cells,
    identity: identity("malformed", null),
    origin: { kind: "scenario", scenario },
  };
  const refusals = {
    beginWithoutCells: await refusalOf(withoutCells),
    beginWithUnknownOrigin: await refusalOf({
      ...withoutCells,
      cells,
      origin: { kind: "forecast", scenario },
    }),
  };
  assert.deepEqual(await open(), [], "a malformed begin opens no cell");
  assert.equal((await begin(host, "malformed", scenario)).kind, "began");
  Object.assign(refusals, {
    driveWithNoTurns: await refusalOf({
      kind: "drive",
      turns: 0,
      until: UNTIL,
    }),
    pauseWithARunId: await refusalOf({
      kind: "pause",
      commandId: "pause-malformed",
      runId: "host-session",
    }),
    observeAtText: await refusalOf({ kind: "observe", at: "0" }),
    artifactWithNoAcknowledgement: await refusalOf({ kind: "artifact" }),
  });
  assert.deepEqual(
    Object.fromEntries(
      Object.entries(refusals).map(([name, { reason, detail }]) => [
        name,
        [reason, detail.split(":")[0]],
      ]),
    ),
    {
      beginWithoutCells: ["invalid_cells", "/"],
      beginWithUnknownOrigin: ["invalid_origin", "/origin/kind"],
      driveWithNoTurns: ["invalid_drive", "/turns"],
      pauseWithARunId: ["invalid_command", "/runId"],
      observeAtText: ["invalid_observation_time", "/at"],
      artifactWithNoAcknowledgement: ["invalid_artifact_acknowledgement", "/"],
    },
  );
  sameRun(await toEnd(host), finished, "a refused request changes nothing");
  await host.handle({ kind: "dispose" });
  report.malformedRequests = refusals;
}

// The engine refuses an operation that the cell cannot do. The host is
// faulted, a dispose closes its cells, and the same host runs again.
{
  const unsupported = structuredClone(scenario);
  unsupported.workflows[0].tasks.find(
    (task) => task.key === "finish",
  ).executor.operation.skill = "oven-loading";
  const { host, open } = await controller();
  assert.equal((await begin(host, "unsupported", unsupported)).kind, "began");
  let reply;
  for (let turns = 0; turns < 20_000; turns++) {
    reply = await host.handle({ kind: "drive", turns: 128, until: UNTIL });
    if (reply.kind === "refused") break;
    await drain(host, new Map());
  }
  assert.equal(reply.kind, "refused", "the unsupported operation is refused");
  assert.equal(reply.reason, "physics_fault");
  assert.equal(reply.detail.failure.code, "incompatible_start");
  // The run is lost: each request that needs it names the fault.
  for (const request of [
    { kind: "drive", turns: 1, until: UNTIL },
    { kind: "pause", commandId: "pause-after-fault" },
    { kind: "save" },
    { kind: "state" },
    { kind: "observe", at: 0 },
    { kind: "begin" },
  ]) {
    const refusal = await host.handle(request);
    assert.equal(refusal.reason, "host_faulted", request.kind);
    assert.equal(refusal.detail.reason, "physics_fault", request.kind);
  }
  assert.deepEqual(
    await host.handle({ kind: "artifact", acknowledged: null }),
    {
      kind: "artifact",
      artifact: null,
    },
  );
  const before = await open();
  assert.deepEqual(before, cellIds, "the fault left the cells open");
  assert.deepEqual(await host.handle({ kind: "dispose" }), {
    kind: "disposed",
  });
  assert.deepEqual(await open(), [], "no cell stays open after the dispose");
  assert.equal((await begin(host, "after-fault", scenario)).kind, "began");
  sameRun(await toEnd(host), finished, "the disposed host runs again");
  await host.handle({ kind: "dispose" });
  report.faultThenDispose = {
    fault: reply.detail.failure.code,
    openAfterFault: before,
    openAfterDispose: [],
    runsAgain: true,
  };
}

// The controller stops in the middle of an operation, and then it does not
// close one cell. The dispose names that cell, and a later dispose closes it.
{
  const { host, seen, open } = await controller();
  seen.failAdvance = 40;
  assert.equal((await begin(host, "silent", scenario)).kind, "began");
  let reply;
  for (let turns = 0; turns < 20_000; turns++) {
    reply = await host.handle({ kind: "drive", turns: 128, until: UNTIL });
    if (reply.kind === "refused") break;
    await drain(host, new Map());
  }
  assert.equal(reply.reason, "physics_fault");
  assert.equal(reply.detail.failure.code, "unresponsive");
  seen.keepOpen = "cold-cell-2";
  const kept = await host.handle({ kind: "dispose" });
  assert.equal(kept.reason, "cells_not_closed", JSON.stringify(kept));
  assert.deepEqual(
    kept.detail.map((entry) => entry.cell),
    ["cold-cell-2"],
  );
  assert.deepEqual(await open(), ["cold-cell-2"]);
  const still = await host.handle({ kind: "state" });
  assert.equal(still.reason, "host_faulted");
  assert.equal(still.detail.reason, "physics_fault", "the first fault stays");
  seen.keepOpen = null;
  assert.deepEqual(await host.handle({ kind: "dispose" }), {
    kind: "disposed",
  });
  assert.deepEqual(await open(), []);
  report.cellNotClosed = {
    named: ["cold-cell-2"],
    closedByTheNextDispose: true,
  };
}

// A begin that the engine refuses after it opened a cell leaves none open,
// and the same host begins again.
{
  const differs = structuredClone(scenario);
  differs.cells[1].modelHash = "0".repeat(64);
  differs.workflows[0].tasks.find(
    (task) => task.key === "finish",
  ).executor.operation.parameters = "0".repeat(64);
  const { host, open } = await controller();
  const refusedBegin = await begin(host, "model-differs", differs);
  assert.equal(
    refusedBegin.reason,
    "cell_not_opened",
    JSON.stringify(refusedBegin),
  );
  assert.deepEqual(await open(), [], "the refused begin closed the first cell");
  assert.equal((await begin(host, "model-agrees", scenario)).kind, "began");
  assert.deepEqual(await host.handle({ kind: "dispose" }), {
    kind: "disposed",
  });
  report.refusedScenarioBegin = { reason: refusedBegin.reason, open: [] };
}

// A save, to open with a checkpoint that is missing or changed.
const saved = await (async () => {
  const { host } = await controller();
  assert.equal((await begin(host, "save", scenario)).kind, "began");
  const kept = new Map();
  for (let turns = 0; turns < 40; turns++) {
    const drove = await host.handle({ kind: "drive", turns: 8, until: UNTIL });
    assert.equal(drove.kind, "drove", JSON.stringify(drove));
    await drain(host, kept);
  }
  const paused = await host.handle({ kind: "pause", commandId: "pause-1" });
  assert.equal(paused.kind, "commanded", JSON.stringify(paused));
  for (let turns = 0; turns < 20_000; turns++) {
    const state = await host.handle({ kind: "state" });
    if (state.view.status.kind === "paused") break;
    const drove = await host.handle({ kind: "drive", turns: 1, until: UNTIL });
    assert.equal(drove.kind, "drove", JSON.stringify(drove));
    await drain(host, kept);
  }
  const reply = await host.handle({ kind: "save" });
  assert.equal(reply.kind, "saved", JSON.stringify(reply));
  await drain(host, kept);
  await host.handle({ kind: "dispose" });
  return { document: reply.document, artifacts: [...kept.values()] };
})();
{
  const checkpoints = saved.artifacts.filter(
    (artifact) => artifact.role === "cell-checkpoint",
  );
  // The host restores the cells in the order of the save.
  const last = saved.document.state.cells[1].committed.checkpoint.digest;
  function snapshot(leg, contents) {
    return {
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
        checkpoints: contents,
      },
    };
  }
  const { host, open } = await controller();
  const missing = await host.handle(
    snapshot(
      "missing",
      checkpoints.filter((artifact) => artifact.digest !== last),
    ),
  );
  assert.equal(missing.reason, "checkpoint_missing", JSON.stringify(missing));
  assert.deepEqual(await open(), [], "the first restored cell is closed");
  const changed = await host.handle(
    snapshot(
      "changed",
      checkpoints.map((artifact) =>
        artifact.digest === last
          ? { ...artifact, content: artifact.content.replace("1", "2") }
          : artifact,
      ),
    ),
  );
  assert.equal(changed.reason, "cell_not_restored", JSON.stringify(changed));
  assert.deepEqual(await open(), []);
  // The same host opens the whole save. The run continues with no resume
  // command, and it ends as the run with no pause.
  const opened = await host.handle(snapshot("whole", checkpoints));
  assert.equal(opened.kind, "began", JSON.stringify(opened));
  sameRun(await toEnd(host), finished, "the opened save ends as the reference");
  await host.handle({ kind: "dispose" });
  report.refusedSnapshotBegin = {
    reasons: [missing.reason, changed.reason],
    open: [],
    sameHostOpensTheSave: true,
  };
}

// Requests that arrive together. The host runs them one at a time, in the
// order of their arrival, and the run ends as the reference.
{
  const { host, seen, open } = await controller();
  seen.slow = true;
  assert.equal((await begin(host, "together", scenario)).kind, "began");
  const kept = new Map();
  let rounds = 0;
  let status = "awaiting-execution";
  while (status === "awaiting-execution") {
    assert.ok(++rounds < 20_000, "the run completes");
    const order = [];
    const replies = await Promise.all(
      [
        { kind: "drive", turns: 64, until: UNTIL },
        { kind: "state" },
        { kind: "drive", turns: 64, until: UNTIL },
        { kind: "state" },
      ].map((request, index) =>
        host.handle(request).then((reply) => {
          order.push(index);
          return reply;
        }),
      ),
    );
    assert.deepEqual(order, [0, 1, 2, 3], "replies keep the request order");
    // Each state reply shows the run after the drive before it.
    for (const index of [0, 2]) {
      const drove = replies[index];
      if (drove.kind === "refused") {
        // The first drive made a recording pack, which the caller stores.
        assert.equal(drove.reason, "artifact_pending");
        continue;
      }
      assert.equal(replies[index + 1].view.events, drove.view.events);
      assert.equal(replies[index + 1].view.time, drove.view.time);
    }
    status = replies[3].view.status.kind;
    await drain(host, kept);
  }
  assert.equal(status, "completed");
  assert.equal(seen.overlaps, 0, "no two calls shared the controller");
  const state = await host.handle({ kind: "state" });
  sameRun(state.run, finished, "requests together end as requests in turn");
  assert.deepEqual(await host.handle({ kind: "dispose" }), {
    kind: "disposed",
  });
  assert.deepEqual(await open(), []);
  report.requestsTogether = { rounds, overlaps: seen.overlaps };
}

// A cell whose recordings compress badly. Its first pack holds 8 MiB of
// recordings and stays above the 4 MiB limit of the artifact queue. The
// caller stores each pack before the next drive, as the Portal does, so the
// queue is empty when the pack arrives. The run goes on, and a save names
// only packs that the caller holds.
{
  const QUEUE_LIMIT_BYTES = 4 * 1024 * 1024;
  const { host, seen, open } = await controller();
  seen.dense = 512 * 1024;
  assert.equal((await begin(host, "dense", scenario)).kind, "began");
  const kept = new Map();
  function packs() {
    return [...kept.values()].filter(
      (artifact) => artifact.role === "recording-segment",
    );
  }
  let drives = 0;
  while (packs().length < 2) {
    assert.ok(++drives < 2_000, "the run makes two recording packs");
    const drove = await host.handle({ kind: "drive", turns: 8, until: UNTIL });
    assert.equal(
      drove.kind,
      "drove",
      `the run goes on past a large pack: ${JSON.stringify(drove).slice(0, 200)}`,
    );
    await drain(host, kept);
  }
  const largest = Math.max(...packs().map((pack) => pack.byteLength));
  assert.ok(
    largest > QUEUE_LIMIT_BYTES,
    `the case needs a pack over the queue limit, not ${largest} bytes`,
  );
  for (const pack of packs())
    assert.ok(
      value(E.packedRecords(pack.content)).length > 0,
      "the caller can read each pack that it stored",
    );
  const paused = await host.handle({ kind: "pause", commandId: "pause-dense" });
  assert.equal(paused.kind, "commanded", JSON.stringify(paused));
  for (let turns = 0; turns < 20_000; turns++) {
    const state = await host.handle({ kind: "state" });
    if (state.view.status.kind === "paused") break;
    const drove = await host.handle({ kind: "drive", turns: 1, until: UNTIL });
    assert.equal(drove.kind, "drove", JSON.stringify(drove).slice(0, 200));
    await drain(host, kept);
  }
  const reply = await host.handle({ kind: "save" });
  assert.equal(reply.kind, "saved", JSON.stringify(reply).slice(0, 200));
  await drain(host, kept);
  const indexed = reply.document.artifacts.filter(
    (entry) => entry.role === "recording-segment",
  );
  assert.ok(indexed.length >= 2, "the save names the recording packs");
  for (const entry of indexed)
    assert.equal(
      kept.get(entry.digest)?.byteLength,
      entry.byteLength,
      "the caller holds each pack that the save names",
    );
  assert.deepEqual(await host.handle({ kind: "dispose" }), {
    kind: "disposed",
  });
  assert.deepEqual(await open(), []);
  report.packOverQueueLimit = {
    queueLimitBytes: QUEUE_LIMIT_BYTES,
    largestPackBytes: largest,
    packsInSave: indexed.length,
    savedAt: reply.document.state.position.time,
  };
}

await reference.host.handle({ kind: "dispose" });
writeFileSync(
  join(output, "report.json"),
  `${canonicalJson({
    ...report,
    reference: { completedAt: finished.position.time },
  })}\n`,
);
console.log(`Host session passed: ${output}`);
