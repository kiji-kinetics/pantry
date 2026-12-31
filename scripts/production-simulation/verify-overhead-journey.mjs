// Run the same physical controls with different batch sizes on both Rust targets.
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { NativeHost, WasmHost } from "./engine-hosts.mjs";
import { runtimeModule } from "./build-execution-bundle.mjs";

const output = resolve(process.argv[2]);
mkdirSync(output, { recursive: true });
const binary = resolve(
  process.env.BAKERY_NATIVE_BINARY ??
    "crates/bakery-native/target/release/bakery-native",
);
const faults = [
  ["wrist-conflict", /Collision.*loader_wrist.*unloader_wrist/],
  ["carriage-conflict", /Collision.*loader_carriage.*unloader_carriage/],
  ["close-carriages", /clearance/],
  ["missed-latch", /Missed latch/],
  ["missed-pickup", /Missed tray/],
  ["missing-rack", /Tray not supported at release/],
];

async function send(host, command) {
  const message = await host.send({ op: "overhead", command });
  assert.equal(message.kind, "overhead", message.message);
  return message.reply;
}

async function run(host, scenario, steps) {
  const start = await send(host, { op: "start", scenario });
  assert.equal(start.kind, "started");
  const frames = [];
  for (let previous = 0; previous < start.totalSteps;) {
    const next = await send(host, { op: "advance", steps });
    frames.push(...next.frames);
    if (next.kind !== "running")
      return { ...next, frames, hz: start.hz, modelHash: start.modelHash };
    assert.ok(next.step > previous && next.step <= previous + steps);
    previous = next.step;
  }
  throw Error("No terminal result");
}

async function check(host, name, steps) {
  try {
    await send(host, { op: "start", scenario: "exchange" });
    const partial = await send(host, { op: "advance", steps });
    assert.equal(partial.kind, "running");
    await send(host, { op: "close" });
    const stops = [];
    for (const [scenario, reason] of faults) {
      const result = await run(host, scenario, steps);
      assert.equal(result.kind, "stopped");
      assert.match(result.reason, reason);
      if (scenario === "missed-latch")
        assert.ok(Math.abs(result.frames.at(-1).oven[0]) < 0.001);
      if (scenario === "missing-rack") {
        const held = result.frames.at(-1).unloader;
        assert.ok(held.supportForceN === 0 && Math.min(...held.padForceN) > 40);
        assert.ok(held.poses[0][2] > 1, "Baked tray dropped before the stop");
      }
      stops.push({ scenario, step: result.step, reason: result.reason });
    }
    const heavy = await run(host, "heavy-tray", steps);
    assert.equal(heavy.kind, "completed", heavy.reason);
    assert.ok(
      Math.abs(heavy.frames[0].oven[1]) < 0.001,
      "Initial latch moved at reset",
    );
    const result = await run(host, "exchange", steps);
    assert.equal(result.kind, "completed", result.reason);
    const { report, frames, hz, modelHash } = result;
    assert.equal(frames.length, 39.5 * hz + 1);
    assert.ok(report.minArmDistanceMm >= 15);
    assert.ok(report.peakDoorDeg > 99 && Math.abs(report.closedDoorDeg) < 1);
    for (const arm of ["loader", "unloader"]) {
      assert.ok(
        report[arm].placementErrorMm < 10 && report[arm].peakTiltDeg < 2,
      );
      const pickup = arm === "loader" ? 16 : 14;
      const release = arm === "loader" ? 25.66 : 22.16;
      const lift = frames[pickup * hz][arm];
      assert.ok(
        Math.min(...lift.padForceN) >= 40,
        "Both pads must bear on the tab",
      );
      assert.ok(
        Math.abs(lift.assistN) < 2,
        "Compensation began before the pickup",
      );
      for (const travel of lift.compression)
        assert.ok(
          travel > 0.0001 && travel < 0.0007,
          "Pad did not compress under load",
        );
      const loaded = frames[18 * hz][arm];
      const extra = heavy.frames[18 * hz][arm];
      const mass = arm === "loader" ? 2.33 : 2.255;
      const added = arm === "loader" ? 0.75 : 0;
      assert.ok(
        Math.abs(loaded.liftN - mass * 9.81) < 2,
        "Measured tray weight",
      );
      assert.ok(
        Math.abs(extra.assistN - loaded.assistN - added * 9.81) < 1,
        "Each arm must compensate only its own extra weight",
      );
      const seated = frames[Math.round(release * hz)][arm];
      assert.ok(
        Math.abs(seated.liftN) < 2 &&
          Math.abs(seated.supportForceN - mass * 9.81) < 2,
        "The destination must take the load before release",
      );
      assert.ok(seated.supportForceN > 16 && seated.tilt < 0.1);
      assert.ok(
        Math.min(...seated.padForceN) > 0,
        "Load transfer must precede release",
      );
      const free = frames[Math.round((release + 0.3) * hz)][arm];
      assert.ok(Math.max(...free.padForceN) < 0.01 && free.supportForceN > 20);
      assert.ok(
        Math.abs(free.poses[0][2] - seated.poses[0][2]) < 0.0001,
        "Tray dropped during release",
      );
      assert.ok(frames[17 * hz][arm].poses[0][2] > 1.08);
      assert.ok(frames.at(-1)[arm].jaws.every(open));
      assert.ok(
        Math.abs(free.assistN) < 0.1,
        "Assist remained after the release",
      );
    }
    writeFileSync(
      join(output, name + ".json"),
      JSON.stringify({ frames, hz, modelHash, report }),
    );
    assert.ok(
      heavy.report.loader.peakEffortRatio > report.loader.peakEffortRatio,
    );
    writeFileSync(join(output, name + "-heavy.json"), JSON.stringify(heavy));
    return { modelHash, report, heavy: heavy.report, stops };
  } finally {
    await host.close();
  }
}
function open(stroke) {
  return Math.abs(stroke) < 0.001;
}

const native = await check(
  new NativeHost(process.cwd(), binary, output),
  "overhead",
  1597,
);
const browser = await check(
  new WasmHost(await runtimeModule(resolve(process.argv[3]))),
  "browser",
  2000,
);
assert.equal(native.modelHash, browser.modelHash);
assert.deepEqual(native.stops, browser.stops);
for (const arm of ["loader", "unloader"]) {
  assert.ok(
    Math.abs(
      native.report[arm].placementErrorMm -
        browser.report[arm].placementErrorMm,
    ) < 1,
  );
}
writeFileSync(
  join(output, "report.json"),
  JSON.stringify({ native, browser }, null, 2) + "\n",
);
console.log(
  "Passed nominal and heavy tray exchanges, interrupted run and six fault cases on both targets.",
);
