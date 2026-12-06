// The coupled two-arm FR10 + MBCO-4ME bake cell on the native engine (Plan 24).
// Verifies overlapped pipelined swap, sequential baseline throughput gain,
// interlock-off negative collision control, and mid-run checkpoint restore.
import assert from "node:assert/strict";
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
const cell = "two-arm-cell";
const STEPS = 64;
const MAX_ADVANCES = 1_500;

function open(name) {
  const directory = join(output, name);
  mkdirSync(directory);
  return new NativeHost(root, binary, directory);
}

async function twoArm(host, command) {
  const reply = await host.send({
    op: "two-arm",
    command: { cell, ...command },
  });
  assert.equal(reply.kind, "two-arm", JSON.stringify(reply).slice(0, 400));
  return reply.reply;
}

async function runMode(name, mode) {
  const host = open(name);
  try {
    const defined = await host.send({
      op: "define",
      definition: { fixture: "two-arm", cell, mode },
    });
    assert.equal(defined.kind, "defined", JSON.stringify(defined));
    const opened = await twoArm(host, {
      op: "open",
      opening: { kind: "create", definition: defined.definition },
    });
    assert.equal(opened.kind, "opened", JSON.stringify(opened));
    const started = await twoArm(host, {
      op: "start",
      attemptId: `attempt-${name}`,
      task: "two-arm-swap",
    });
    assert.equal(started.kind, "started", JSON.stringify(started));
    let lastReport = null;
    for (let adv = 0; adv < MAX_ADVANCES; adv += 1) {
      const reply = await twoArm(host, { op: "advance", steps: STEPS });
      assert.equal(reply.kind, "advanced", JSON.stringify(reply).slice(0, 400));
      for (const s of reply.segment.samples) {
        if (s.report) lastReport = s.report;
      }
      if (reply.outcome !== null) {
        return {
          outcome: reply.outcome,
          measurements: lastReport?.measurements ?? reply.outcome.measurements,
          advances: adv + 1,
        };
      }
    }
    throw new Error(`Two-arm mode ${mode} did not reach an outcome`);
  } finally {
    await host.close();
  }
}

async function runCheckpointRestore() {
  const hostA = open("restore-part-a");
  let exported;
  try {
    const defined = await hostA.send({
      op: "define",
      definition: { fixture: "two-arm", cell, mode: "overlapped" },
    });
    assert.equal(defined.kind, "defined");
    await twoArm(hostA, {
      op: "open",
      opening: { kind: "create", definition: defined.definition },
    });
    await twoArm(hostA, {
      op: "start",
      attemptId: "attempt-restore",
      task: "two-arm-swap",
    });
    for (let i = 0; i < 40; i += 1) {
      const r = await twoArm(hostA, { op: "advance", steps: STEPS });
      assert.equal(r.kind, "advanced");
      assert.equal(r.outcome, null);
    }
    exported = await twoArm(hostA, { op: "export" });
    assert.equal(exported.kind, "exported");
  } finally {
    await hostA.close();
  }

  const hostB = open("restore-part-b");
  try {
    const opened = await twoArm(hostB, {
      op: "open",
      opening: {
        kind: "restore",
        content: exported.content,
        digest: exported.checkpoint.digest,
        sequence: exported.sequence,
      },
    });
    assert.equal(opened.kind, "opened");
    for (let adv = 0; adv < MAX_ADVANCES; adv += 1) {
      const reply = await twoArm(hostB, { op: "advance", steps: STEPS });
      assert.equal(reply.kind, "advanced");
      if (reply.outcome !== null) {
        return reply.outcome;
      }
    }
    throw new Error("Restored two-arm cell did not reach an outcome");
  } finally {
    await hostB.close();
  }
}

const overlapped = await runMode("overlapped", "overlapped");
const sequential = await runMode("sequential", "sequential");
const conflict = await runMode("conflict", "conflict");
const restoredOutcome = await runCheckpointRestore();

const ov = overlapped.measurements;
const sq = sequential.measurements;
const cf = conflict.measurements;
const savedS = Number((sq.cycleSeconds - ov.cycleSeconds).toFixed(2));
const speedupPct = Number(((100 * savedS) / sq.cycleSeconds).toFixed(1));

assert.equal(overlapped.outcome.kind, "completed", JSON.stringify(overlapped));
assert.equal(ov.armToArmContacts, 0, JSON.stringify(ov));
assert.equal(ov.trayToTrayContacts, 0, JSON.stringify(ov));
assert.equal(ov.doorContacts, 0, JSON.stringify(ov));
assert.ok(
  ov.minArmToArmMm >= 20,
  `Arm clearance too small: ${ov.minArmToArmMm}`,
);
assert.ok(
  ov.minCobot2ToDoorMm >= 15,
  `Door clearance too small: ${ov.minCobot2ToDoorMm}`,
);
assert.ok(ov.trayBakedAtRack.posErrMm < 10, JSON.stringify(ov.trayBakedAtRack));
assert.ok(
  ov.trayFreshAtRail2.posErrMm < 10,
  JSON.stringify(ov.trayFreshAtRail2),
);

assert.equal(sequential.outcome.kind, "completed", JSON.stringify(sequential));
assert.ok(savedS > 8.0, `Expected >8 s saved, got ${savedS} s`);

assert.equal(conflict.outcome.kind, "failed", JSON.stringify(conflict));
assert.equal(
  conflict.outcome.reason,
  "inter-arm-collision",
  JSON.stringify(conflict),
);
assert.ok(
  cf.armToArmContacts + cf.trayToTrayContacts > 0,
  `Expected collision contacts in conflict mode: ${JSON.stringify(cf)}`,
);

assert.equal(
  restoredOutcome.kind,
  "completed",
  JSON.stringify(restoredOutcome),
);
assert.equal(
  restoredOutcome.measurements.cycleSeconds,
  ov.cycleSeconds,
  "Restored run must match continuous cycleSeconds",
);

const report = {
  overlapped: ov,
  sequential: sq,
  conflict: cf,
  cycleTimeSavedS: savedS,
  throughputGainPct: speedupPct,
  restoredCycleSeconds: restoredOutcome.measurements.cycleSeconds,
};
writeFileSync(
  join(output, "report.json"),
  `${JSON.stringify(report, null, 2)}\n`,
);
console.log(
  `two-arm cell journey PASSED: overlapped=${ov.cycleSeconds}s vs sequential=${sq.cycleSeconds}s (saved ${savedS}s / ${speedupPct}%), min_arm=${ov.minArmToArmMm}mm, conflict_contacts=${cf.armToArmContacts + cf.trayToTrayContacts}`,
);
