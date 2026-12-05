// The gantry bake cell on the native engine (Plan 24; Refactor 18, step 11).
// Each run defines the cell through the host, advances it to its outcome and
// records the receipts: the nominal shift with 1 and 4 trays, a 4-tray unload,
// the three declared faults, and a restore after the engine process is lost.
// The journey replaces the unit tests that `gantry_cell.rs` held.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { NativeHost } from "./engine-hosts.mjs";

const output = resolve(process.argv[2]);
mkdirSync(output, { recursive: false });
const root = process.cwd();
const binary = resolve(
  process.env.BAKERY_NATIVE_BINARY ??
    "crates/bakery-native/target/release/bakery-native",
);
const cell = "gantry-cell";
const STEPS = 32;
const MAX_ADVANCES = 8_000;

function open(name) {
  const directory = join(output, name);
  mkdirSync(directory);
  return new NativeHost(root, binary, directory);
}

async function gantry(host, command) {
  const reply = await host.send({
    op: "gantry",
    command: { cell, ...command },
  });
  assert.equal(reply.kind, "gantry", JSON.stringify(reply).slice(0, 400));
  return reply.reply;
}

async function start(host, station, attemptId) {
  const defined = await host.send({
    op: "define",
    definition: { fixture: "gantry", cell, ...station },
  });
  assert.equal(defined.kind, "defined", JSON.stringify(defined));
  const opened = await gantry(host, {
    op: "open",
    opening: { kind: "create", definition: defined.definition },
  });
  assert.equal(opened.kind, "opened", JSON.stringify(opened));
  const started = await gantry(host, {
    op: "start",
    attemptId,
    task: "gantry-bake",
  });
  assert.equal(started.kind, "started", JSON.stringify(started));
  return started.plan;
}

/**
 * Advances the cell to its outcome. Each segment is ASCII JSON. The digest of
 * all segments, with each SHA-256 digest in them left out (the checkpoints
 * name the engine identity), lets two engine builds compare their samples.
 */
async function finish(host) {
  const samples = createHash("sha256");
  for (let advance = 0; advance < MAX_ADVANCES; advance += 1) {
    const reply = await gantry(host, { op: "advance", steps: STEPS });
    assert.equal(reply.kind, "advanced", JSON.stringify(reply).slice(0, 400));
    const segment = JSON.stringify(reply.segment);
    assert.match(segment, /^[\x20-\x7e]*$/);
    samples.update(segment.replaceAll(/[0-9a-f]{64}/g, ""));
    if (reply.outcome !== null)
      return {
        outcome: reply.outcome,
        advances: advance + 1,
        samples: samples.digest("hex"),
      };
  }
  throw new Error("The gantry cell did not reach an outcome");
}

function receipts(outcome) {
  assert.equal(outcome.kind, "completed", JSON.stringify(outcome));
  const { measurements } = outcome;
  assert.equal(measurements.unexpectedArmContacts, 0);
  const oven = measurements.ovenReceipts ?? [];
  const rack = measurements.rackReceipts ?? [];
  for (const receipt of [...oven, ...rack])
    assert.ok(receipt.passed, JSON.stringify(receipt));
  return {
    oven: oven.length,
    rack: rack.length,
    elapsedS: measurements.elapsedS,
  };
}

const runs = [
  {
    name: "one-tray-shift",
    station: {
      mount: "option-a1",
      mode: "full-bake-cycle",
      fault: "none",
      trayCount: 1,
    },
    expect: { oven: 1, rack: 1 },
  },
  {
    name: "four-tray-unload",
    station: {
      mount: "option-a1",
      mode: "unload-to-rack",
      fault: "none",
      trayCount: 4,
    },
    expect: { oven: 0, rack: 4 },
  },
  {
    name: "four-tray-shift",
    station: {
      mount: "option-a1",
      mode: "full-bake-cycle",
      fault: "none",
      trayCount: 4,
    },
    expect: { oven: 4, rack: 4 },
  },
  {
    name: "closed-door",
    station: {
      mount: "option-a1",
      mode: "load-oven",
      fault: "closed-door",
      trayCount: 1,
    },
    expect: { reason: "oven-door-closed", disposition: "gripped" },
  },
  {
    name: "blocked-rack",
    station: {
      mount: "option-a2",
      mode: "unload-to-rack",
      fault: "blocked-rack",
      trayCount: 1,
    },
    expect: { reason: "rack-slot-blocked", disposition: "gripped" },
  },
  {
    name: "lost-grip",
    station: {
      mount: "option-a1",
      mode: "load-oven",
      fault: "lost-grip",
      trayCount: 1,
    },
    expect: { reason: "tray-dropped", disposition: "unknown" },
  },
];

const results = [];
for (const run of runs) {
  const host = open(run.name);
  const plan = await start(host, run.station, `attempt-${run.name}`);
  const { outcome, advances, samples } = await finish(host);
  await host.close();
  if ("reason" in run.expect) {
    assert.deepEqual(
      {
        kind: outcome.kind,
        reason: outcome.reason,
        disposition: outcome.disposition,
      },
      { kind: "failed", ...run.expect },
    );
    results.push({
      name: run.name,
      plan,
      advances,
      samples,
      outcome: run.expect,
    });
  } else {
    const counted = receipts(outcome);
    assert.deepEqual({ oven: counted.oven, rack: counted.rack }, run.expect);
    results.push({
      name: run.name,
      plan,
      advances,
      samples,
      outcome: { kind: "completed", ...counted },
    });
  }
  console.log(`gantry: ${run.name} ${JSON.stringify(results.at(-1).outcome)}`);
}

// A load is exported, its engine process ends, and a new process restores the
// checkpoint and completes the load.
const loadOven = {
  mount: "option-a1",
  mode: "load-oven",
  fault: "none",
  trayCount: 1,
};
const first = open("restore-before");
await start(first, loadOven, "attempt-restore");
for (let advance = 0; advance < 80; advance += 1) {
  const reply = await gantry(first, { op: "advance", steps: STEPS });
  assert.equal(reply.outcome, null, "The load ended before its export");
}
const exported = await gantry(first, { op: "export" });
assert.equal(exported.kind, "exported", JSON.stringify(exported).slice(0, 400));
await first.close();
const second = open("restore-after");
const restored = await gantry(second, {
  op: "open",
  opening: {
    kind: "restore",
    content: exported.content,
    digest: exported.checkpoint.digest,
    sequence: exported.sequence,
  },
});
assert.equal(restored.kind, "opened", JSON.stringify(restored).slice(0, 400));
assert.notEqual(
  restored.operation,
  null,
  "The restored cell lost its operation",
);
const resumed = await finish(second);
await second.close();
assert.equal(
  resumed.outcome.kind,
  "completed",
  JSON.stringify(resumed.outcome),
);
results.push({
  name: "restore-after-process-loss",
  exportedAtStep: 80 * STEPS,
  sequence: exported.sequence,
  advancesAfterRestore: resumed.advances,
  samples: resumed.samples,
  outcome: { kind: "completed", ...receipts(resumed.outcome) },
});

writeFileSync(
  join(output, "gantry-cell.json"),
  `${JSON.stringify(results, null, 2)}\n`,
);
console.log(`Gantry cell journey passed: ${output}`);
