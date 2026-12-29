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
      stops.push({ scenario, step: result.step, reason: result.reason });
    }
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
      assert.ok(frames[17 * hz][arm].tilt > 0.5);
      assert.ok(frames.at(-1)[arm].jaws.every(open));
    }
    writeFileSync(
      join(output, name + ".json"),
      JSON.stringify({ frames, hz, modelHash, report }),
    );
    return { modelHash, report, stops };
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
  "Passed overhead exchange, interrupted run and five fault cases on both targets.",
);
