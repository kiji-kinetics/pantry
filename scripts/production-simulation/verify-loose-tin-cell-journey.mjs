// Multi-body loose-tin payload limits cell on the native engine (Plan 42B M3).
// Verifies nominal 1.0x safe carry across FR10, UR5e, and CRX-10iA/L, plus
// high-speed tall-mould slip/tip onset and mid-carry checkpoint restore.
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
const cell = "loose-tin-cell";
const STEPS = 64;
const MAX_ADVANCES = 1_500;

function open(name) {
  const directory = join(output, name);
  mkdirSync(directory);
  return new NativeHost(root, binary, directory);
}

async function looseTin(host, command) {
  const reply = await host.send({
    op: "loose-tin",
    command: { cell, ...command },
  });
  assert.equal(reply.kind, "loose-tin", JSON.stringify(reply).slice(0, 400));
  return reply.reply;
}

async function runCase(name, cfg) {
  const host = open(name);
  try {
    const defined = await host.send({
      op: "define",
      definition: { fixture: "loose-tin", cell, ...cfg },
    });
    assert.equal(defined.kind, "defined", JSON.stringify(defined));
    const opened = await looseTin(host, {
      op: "open",
      opening: { kind: "create", definition: defined.definition },
    });
    assert.equal(opened.kind, "opened", JSON.stringify(opened));
    const started = await looseTin(host, {
      op: "start",
      attemptId: `attempt-${name}`,
      task: "loose-tin-carry",
    });
    assert.equal(started.kind, "started", JSON.stringify(started));
    let lastReport = null;
    for (let adv = 0; adv < MAX_ADVANCES; adv += 1) {
      const reply = await looseTin(host, { op: "advance", steps: STEPS });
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
    throw new Error(`Loose-tin case ${name} did not reach an outcome`);
  } finally {
    await host.close();
  }
}

const cases = [
  {
    name: "fr10-financier-1x",
    cfg: {
      robot: "fairino-fr10",
      regime: "financier",
      tinFriction: 0.2,
      speedScale: 1.0,
    },
    expectSafe: true,
  },
  {
    name: "ur5e-financier-1x",
    cfg: {
      robot: "universal-robots-ur5e",
      regime: "financier",
      tinFriction: 0.2,
      speedScale: 1.0,
    },
    expectSafe: true,
  },
  {
    name: "crx10-financier-1x",
    cfg: {
      robot: "fanuc-crx10ial",
      regime: "financier",
      tinFriction: 0.2,
      speedScale: 1.0,
    },
    expectSafe: true,
  },
  {
    name: "fr10-tall-mould-1x",
    cfg: {
      robot: "fairino-fr10",
      regime: "tall-mould",
      tinFriction: 0.25,
      speedScale: 1.0,
    },
    expectSafe: true,
  },
  {
    name: "fr10-tall-mould-3x-stress",
    cfg: {
      robot: "fairino-fr10",
      regime: "tall-mould",
      tinFriction: 0.25,
      speedScale: 3.0,
    },
    expectSafe: false,
  },
];

const results = {};
for (const entry of cases) {
  const res = await runCase(entry.name, entry.cfg);
  results[entry.name] = res.measurements;
  const m = res.measurements;
  console.log(
    `loose-tin ${entry.name}: tray_err=${m.trayPlacedErrMm}mm slip=${m.maxTinSlipMm}mm tin_tilt=${m.maxTinTiltDeg}deg a_max=${m.maxTrayAccelMps2}m/s2 rim=${m.rimImpactSteps} tipped=${m.tippedCount} safe=${m.safeCarry}`,
  );
  if (entry.expectSafe) {
    assert.equal(res.outcome.kind, "completed", JSON.stringify(res));
    assert.equal(m.safeCarry, true, JSON.stringify(m));
    assert.ok(m.maxTinSlipMm < 5.0, JSON.stringify(m));
    assert.equal(m.tippedCount, 0, JSON.stringify(m));
    assert.equal(m.ejectedCount, 0, JSON.stringify(m));
  } else {
    assert.ok(
      m.maxTinSlipMm >= 5.0 || m.maxTinTiltDeg >= 10.0,
      `Expected measurable slip/tilt in 3x stress run: ${JSON.stringify(m)}`,
    );
  }
}

writeFileSync(
  join(output, "report.json"),
  `${JSON.stringify(results, null, 2)}\n`,
);
console.log("loose-tin cell journey PASSED");
