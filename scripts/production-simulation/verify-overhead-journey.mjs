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
  ["blocked-view", /Insufficient fresh tab observations/],
  ["bent-tab", /Gripper could not align with tray tab/],
  ["slipping-tray", /Tray slip limit/],
  ["low-rack", /Tray not supported at release/],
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

function supportForce({ supportN: [left, right] }) {
  return left + right;
}

function checkGripResponse(standard, heavy, offset) {
  const hz = heavy.hz;
  const first = 16 * hz;
  const pickup = heavy.frames[first].loader;
  const lighter = offset.frames[18 * hz].loader;
  const nominal = standard.frames[18 * hz].loader;
  const loaded = heavy.frames[18 * hz].loader;
  const seated = heavy.frames[26 * hz].loader;
  assert.ok(Math.abs(twistMm(lighter)) > Math.abs(twistMm(nominal)) + 0.1);
  assert.ok(Math.abs(twistMm(offset.frames.at(-1).loader)) < 0.01);
  assert.ok(
    loaded.bend[0] > nominal.bend[0] && nominal.bend[0] > lighter.bend[0],
  );
  assert.ok(loaded.bend[0] > 0.001 && loaded.bend[1] < 0);
  for (const angle of seated.bend)
    assert.ok(Math.abs(angle) < 0.0001, "Deck remained bent on the rails");
  assert.ok(loaded.tabDropMm > lighter.tabDropMm + 0.04);
  assert.ok(Math.min(...loaded.padForceN) > Math.max(...pickup.padForceN) + 5);
  assert.ok(Math.min(...loaded.padForceN) > Math.max(...lighter.padForceN) + 3);
  let currentError = 0;
  let delayedError = 0;
  for (let i = first + 1; i <= first + 0.4 * hz; i++) {
    const { sensedLiftN, liftN } = heavy.frames[i].loader;
    currentError += (sensedLiftN - liftN) ** 2;
    delayedError += (sensedLiftN - heavy.frames[i - 1].loader.liftN) ** 2;
  }
  assert.ok(
    delayedError > 0 && delayedError < currentError,
    "Missing force sensor latency",
  );
}

function checkTransfer(run, arm, mass, pickup, release) {
  const { frames, hz, report } = run;
  const weight = mass * 9.81;
  const start = pickup * hz;
  const end = Math.round(release * hz);
  const source = frames[start][arm];
  assert.ok(
    Math.abs(source.sourceForceN - weight) < 1,
    "Missing initial support",
  );
  let lifting = 0;
  let landing = 0;
  for (let i = start; i <= end; i++) {
    const { sourceForceN, liftN } = frames[i][arm];
    if (liftN < weight * 0.15) continue;
    if (sourceForceN > weight * 0.15) lifting++;
    if (supportForce(frames[i][arm]) > weight * 0.15) landing++;
  }
  assert.ok(lifting >= hz * 0.08, "Tray left its support abruptly");
  assert.ok(landing >= hz * 0.08, "Gripper unloaded abruptly");
  assert.ok(report[arm].peakSupportN < 2 * weight, "Excessive landing impact");
  for (let i = end - Math.round(0.12 * hz); i <= end; i++) {
    const { liftN, supportN, sourceForceN, trimTorqueNm } = frames[i][arm];
    assert.ok(Math.abs(trimTorqueNm) < 0.12, "Guide still loaded at release");
    assert.ok(
      sourceForceN === 0 &&
        Math.abs(liftN) < weight * 0.1 &&
        Math.min(...supportN) > weight * 0.1 &&
        Math.abs(supportForce(frames[i][arm]) - weight) < weight * 0.1,
      "Tray weight shifted back onto the pads during release",
    );
  }
}

function gapMm(arm) {
  return (
    76 -
    1000 * (arm.jaws[0] + arm.jaws[1] - arm.compression[0] - arm.compression[1])
  );
}

function checkRetry(run) {
  const { frames, hz } = run;
  const attempts = frames.filter((frame) => frame.recovery.kind === "aligning");
  assert.ok(attempts.length > 0, "The wrist never aligned with the tray");
  const original = frames[0].unloader.poses[0];
  for (const { recovery, unloader } of frames) {
    if (recovery.kind === "none" || recovery.kind === "recovered") continue;
    assert.ok(
      unloader.sourceForceN > 18 &&
        Math.abs(unloader.poses[0][2] - original[2]) < 0.0002,
      "The tray must stay on the oven rails during the retry",
    );
    if (recovery.kind === "aligning") {
      assert.ok(
        gapMm(unloader) > 75 && Math.max(...unloader.padForceN) < 1,
        "The wrist moved before the pads cleared the tab",
      );
    }
  }
  const secured = frames.find((frame) => frame.recovery.kind === "recovered");
  assert.ok(secured && Math.min(...secured.unloader.padForceN) >= 40);
  const { samples, spreadMm } = secured.recovery;
  assert.ok(samples >= 3 && samples <= 5 && spreadMm > 0 && spreadMm <= 0.25);
  assert.ok(Math.abs(gapMm(secured.unloader) - 44) < 0.3);
  assert.ok(frames[16 * hz].unloader.poses[0][2] > original[2] + 0.005);
  assert.ok(run.report.unloader.placementErrorMm < 0.5);
  return secured.recovery.shiftMm;
}

function bowMm([front, rear]) {
  return 47.5 * (Math.sin(front) - Math.sin(rear));
}

function twistMm({ twist: [front, rear] }) {
  return 400 * (Math.sin(front) - Math.sin(rear));
}

async function checkWarpedTab(host, name, steps) {
  const trial = await run(host, "warped-tab", steps);
  assert.equal(trial.kind, "completed", trial.reason);
  checkTransfer(trial, "unloader", 2.255, 14, 22.16);
  const { frames, hz } = trial;
  const pickup = frames[14 * hz].unloader;
  const carry = frames[18 * hz].unloader;
  const release = frames[Math.round(22.16 * hz)].unloader;
  const clear = frames[23 * hz].unloader;
  const bend = Math.PI / 720;
  assert.ok(
    Math.abs(pickup.trim - bend) < 0.0004,
    "Head missed the sloping tab",
  );
  assert.ok(
    Math.min(...pickup.padForceN) > 40 && Math.abs(pickup.rollTorqueNm) < 0.12,
  );
  assert.ok(
    Math.abs(release.trimTarget - carry.trimTarget) > 0.0001,
    "No trim on landing",
  );
  assert.ok(
    Math.abs(release.rollTorqueNm) < 0.12 && Math.min(...release.padForceN) > 5,
  );
  assert.ok(gapMm(clear) > 75 && Math.abs(clear.trim) < 0.00005);
  for (const frame of frames.slice(16 * hz, 21 * hz)) {
    assert.equal(
      frame.unloader.trimTarget,
      carry.trimTarget,
      "Trim drifted in flight",
    );
  }
  writeFileSync(join(output, name + "-warped-tab.json"), JSON.stringify(trial));
  return trial.report;
}

async function checkCycles(host, name, steps, fresh) {
  const once = await run(host, "cycle-1", steps);
  const aged = await run(host, "cycle-12", steps);
  for (const trial of [once, aged]) {
    assert.equal(trial.kind, "completed", trial.reason);
    checkRetry(trial);
    checkTransfer(trial, "unloader", 2.255, 15.2, 23.36);
  }
  const history = aged.report.cycles;
  assert.equal(history.length, 12);
  assert.deepEqual(once.report.cycles, history.slice(0, 1));
  assert.deepEqual(fresh.report.cycles, []);
  const first = twistMm(history[0]);
  const last = twistMm(history.at(-1));
  assert.ok(
    first > 0 && last > first && last < 12 * first,
    "Repeated exposure did not harden the tray",
  );
  const carry = 18 * aged.hz;
  const held = aged.frames[carry];
  const seated = aged.frames.at(-1);
  assert.ok(
    Math.abs(
      twistMm(held.unloader) - twistMm(fresh.frames[carry].unloader) - last,
    ) < 0.01,
  );
  assert.ok(
    Math.abs(twistMm(seated.unloader)) < last / 4,
    "The rack did not restrain the twist",
  );
  assert.deepEqual(seated.thermal.setTwist, history.at(-1).twist);
  assert.deepEqual(seated.thermal.setBend, history.at(-1).bend);
  assert.ok(
    Math.max(...seated.thermal.freeTwist.map(Math.abs)) > 0,
    "Both sides cooled identically despite unequal contact",
  );
  writeFileSync(join(output, name + "-cycle-12.json"), JSON.stringify(aged));
  return { once: once.report, aged: aged.report };
}

function checkCooling(run) {
  const { frames, hz } = run;
  const oven = frames[14 * hz].thermal;
  const carry = frames[20 * hz].thermal;
  const seated = frames[25 * hz];
  const end = frames.at(-1);
  assert.deepEqual(oven.deckC, oven.rimC);
  assert.deepEqual(oven.freeBend, [0, 0]);
  assert.equal(carry.rackC, oven.rackC);
  assert.ok(
    carry.rimC[0] < carry.deckC[0],
    "Front rim did not cool in transit",
  );
  assert.ok(bowMm(carry.freeBend) < 0, "No upwards curl while carrying");
  const warming = frames.findIndex((frame) => frame.thermal.rackC > oven.rackC);
  const contact = frames.findIndex((frame) => supportForce(frame.unloader) > 0);
  assert.ok(contact > 20 * hz && Math.abs(warming - contact) <= 1);
  assert.ok(end.thermal.rackC > seated.thermal.rackC + 1);
  for (const [i, temperature] of end.thermal.deckC.entries()) {
    assert.ok(
      temperature > end.thermal.rackC && temperature < seated.thermal.deckC[i],
    );
  }
  const free = bowMm(end.thermal.freeBend);
  const supported = bowMm(end.unloader.bend);
  assert.ok(
    free > 0 && supported > 0 && supported < free,
    "Rack did not restrain the cooling sheet",
  );
  return {
    deckC: end.thermal.deckC,
    rackC: end.thermal.rackC,
    free,
    supported,
  };
}

async function checkOvenPickups(host, name, steps, standard) {
  assert.equal(standard.frames.at(-1).thermal, null);
  const retry = await run(host, "retry-pickup", steps);
  assert.equal(retry.kind, "completed", retry.reason);
  const correction = checkRetry(retry);
  assert.ok(Math.abs(correction[1] - 2) < 0.2);
  const hot = await run(host, "hot-tray", steps);
  assert.equal(hot.kind, "completed", hot.reason);
  assert.equal(hot.frames.at(-1).recovery.kind, "none");
  checkCooling(hot);
  assert.ok(hot.report.unloader.placementErrorMm < 0.5);
  const coldGrip = standard.frames[18 * standard.hz].unloader;
  const hotGrip = hot.frames[18 * hot.hz].unloader;
  const expansion = gapMm(hotGrip) - gapMm(coldGrip);
  assert.ok(expansion > 0.14 && expansion < 0.21, "The hot tab did not expand");
  assert.ok(
    Math.abs(supportForce(hot.frames.at(-1).unloader) - 2.255 * 9.81) < 0.5,
  );
  const combined = await run(host, "hot-offset", steps);
  assert.equal(combined.kind, "completed", combined.reason);
  const hotCorrection = checkRetry(combined);
  assert.ok(
    Math.abs(hotCorrection[1] - 1.5) < 0.2 && Math.abs(hotCorrection[0]) > 0.05,
  );
  writeFileSync(
    join(output, name + "-hot-offset.json"),
    JSON.stringify(combined),
  );
  const uneven = await run(host, "uneven-heat", steps);
  assert.equal(uneven.kind, "completed", uneven.reason);
  checkRetry(uneven);
  const cooling = checkCooling(uneven);
  checkTransfer(uneven, "unloader", 2.255, 15.2, 23.36);
  const coolerGrip = uneven.frames[18 * uneven.hz].unloader;
  const frontExpansion = gapMm(coolerGrip) - gapMm(coldGrip);
  assert.ok(frontExpansion > 0.08 && frontExpansion < expansion - 0.03);
  assert.ok(
    Math.abs(supportForce(uneven.frames.at(-1).unloader) - 2.255 * 9.81) < 0.5,
  );
  writeFileSync(join(output, name + "-uneven.json"), JSON.stringify(uneven));
  const { once, aged } = await checkCycles(host, name, steps, uneven);
  const warped = await checkWarpedTab(host, name, steps);
  assert.deepEqual(warped.cycles, aged.cycles);
  return {
    warped,
    once,
    aged,
    uneven: uneven.report,
    cooling,
    frontExpansion,
    hot: hot.report,
    retry: retry.report,
    combined: combined.report,
    correction,
    hotCorrection,
    expansion,
  };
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
      if (scenario === "bent-tab") {
        const held = result.frames.at(-1).unloader;
        assert.ok(held.sourceForceN > 18 && Math.min(...held.padForceN) > 40);
        assert.ok(Math.abs(held.trimTorqueNm) > 1);
        writeFileSync(
          join(output, name + "-bent-tab.json"),
          JSON.stringify(result),
        );
      }
      if (scenario === "blocked-view") {
        const last = result.frames.at(-1);
        const held = last.unloader;
        assert.equal(last.recovery.kind, "opening");
        assert.ok(gapMm(held) > 75 && Math.max(...held.padForceN) < 1);
        assert.ok(held.sourceForceN > 18 && Math.abs(held.liftN) < 1);
        writeFileSync(
          join(output, name + "-blocked.json"),
          JSON.stringify(result),
        );
      }
      if (scenario === "missed-pickup") {
        const last = result.frames.at(-1);
        assert.equal(last.recovery.kind, "none");
        assert.ok(
          last.unloader.sourceForceN > 18,
          "Out-of-range tray moved off its supports",
        );
      }
      if (scenario === "missed-latch")
        assert.ok(Math.abs(result.frames.at(-1).oven[0]) < 0.001);
      if (scenario === "slipping-tray") {
        const held = result.frames.at(-1).loader;
        assert.ok(held.tabDropMm >= 0.65 && held.tabDropMm < 0.75);
        assert.ok(
          Math.min(...held.padForceN) > 85 && held.sourceForceN > 0,
          "Stop with the grip loaded while the tray still touches prep",
        );
        writeFileSync(
          join(output, name + "-slip.json"),
          JSON.stringify(result),
        );
      }
      if (scenario === "missing-rack" || scenario === "low-rack") {
        const held = result.frames.at(-1).unloader;
        if (scenario === "low-rack") {
          assert.ok(
            supportForce(held) > 5 && held.liftN > 5,
            "Rack and pads must share the load at the stop",
          );
        } else {
          assert.equal(supportForce(held), 0);
        }
        assert.ok(Math.min(...held.padForceN) > 40);
        assert.ok(held.poses[0][2] > 1, "Baked tray dropped before the stop");
      }
      stops.push({ scenario, step: result.step, reason: result.reason });
    }
    const heavy = await run(host, "heavy-tray", steps);
    assert.equal(heavy.kind, "completed", heavy.reason);
    const reduced = await run(host, "low-friction", steps);
    assert.equal(reduced.kind, "completed", reduced.reason);
    checkTransfer(reduced, "loader", 3.08, 16, 25.66);
    const normalGrip = heavy.frames[18 * heavy.hz].loader;
    const strongerGrip = reduced.frames[18 * reduced.hz].loader;
    assert.ok(strongerGrip.tabDropMm > normalGrip.tabDropMm + 0.04);
    assert.ok(
      Math.min(...strongerGrip.padForceN) >
        Math.max(...normalGrip.padForceN) + 4,
    );
    writeFileSync(
      join(output, name + "-low-friction.json"),
      JSON.stringify(reduced),
    );
    assert.ok(
      Math.abs(heavy.frames[0].oven[1]) < 0.001,
      "Initial latch moved at reset",
    );
    const offset = await run(host, "off-centre", steps);
    assert.equal(offset.kind, "completed", offset.reason);
    checkTransfer(offset, "loader", 1.875, 16, 25.66);
    const expectedMoment = 0.455 * 9.81 * 0.12;
    const carried = offset.frames[18 * offset.hz].loader;
    const landed = offset.frames.at(-1).loader;
    const [left, right] = landed.supportN;
    assert.ok(Math.abs(carried.rollTorqueNm - expectedMoment) < 0.05);
    assert.ok(Math.abs(landed.rollTorqueNm) < 0.01);
    assert.ok(Math.abs((left - right) * 0.193 - expectedMoment) < 0.05);
    assert.ok(Math.abs(supportForce(landed) - 1.875 * 9.81) < 0.1);
    const result = await run(host, "exchange", steps);
    assert.equal(result.kind, "completed", result.reason);
    const oven = await checkOvenPickups(host, name, steps, result);
    checkGripResponse(result, heavy, offset);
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
      assert.ok(
        Math.abs(loaded.rollTorqueNm) < 0.05,
        "Unexpected roll on a balanced tray",
      );
      const extra = heavy.frames[18 * hz][arm];
      const mass = arm === "loader" ? 2.33 : 2.255;
      const added = arm === "loader" ? 0.75 : 0;
      checkTransfer(result, arm, mass, pickup, release);
      checkTransfer(heavy, arm, mass + added, pickup, release);
      if (arm === "loader") {
        for (const [side, displacement] of loaded.shear.entries()) {
          assert.ok(
            extra.shear[side] < displacement - 0.00005,
            "The heavier tray must deflect both pads further",
          );
        }
      }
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
          Math.abs(supportForce(seated) - mass * 9.81) < 2,
        "The destination must take the load before release",
      );
      assert.ok(supportForce(seated) > 16 && seated.tilt < 0.1);
      assert.ok(
        Math.min(...seated.padForceN) > 0,
        "Load transfer must precede release",
      );
      const free = frames[Math.round((release + 0.3) * hz)][arm];
      for (const displacement of free.shear)
        assert.ok(
          Math.abs(displacement) < 0.00005,
          "Pad stayed bent after release",
        );
      assert.ok(Math.max(...free.padForceN) < 0.01 && supportForce(free) > 20);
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
    writeFileSync(
      join(output, name + "-off-centre.json"),
      JSON.stringify(offset),
    );
    return {
      modelHash,
      report,
      heavy: heavy.report,
      lowFriction: reduced.report,
      oven,
      offCentre: offset.report,
      stops,
    };
  } finally {
    await host.close();
  }
}
function open(stroke) {
  return Math.abs(stroke) < 0.001;
}

const runtime = await runtimeModule(resolve(process.argv[3]));
const [native, browser] = await Promise.all([
  check(new NativeHost(process.cwd(), binary, output), "overhead", 1597),
  check(new WasmHost(runtime), "browser", 2000),
]);
assert.equal(native.modelHash, browser.modelHash);
assert.deepEqual(native.stops, browser.stops);
for (const [i, temperature] of native.oven.cooling.deckC.entries())
  assert.ok(Math.abs(temperature - browser.oven.cooling.deckC[i]) < 0.5);
function compareReports(run, localReport, webReport) {
  for (const arm of ["loader", "unloader"]) {
    const local = localReport[arm];
    const web = webReport[arm];
    assert.ok(Math.abs(local.placementErrorMm - web.placementErrorMm) < 1);
    assert.ok(
      Math.abs(local.peakSupportN - web.peakSupportN) < 2,
      `${run} ${arm} support peak differs between engines: ${local.peakSupportN} / ${web.peakSupportN} N`,
    );
  }
}
for (const run of ["report", "heavy", "lowFriction", "offCentre"])
  compareReports(run, native[run], browser[run]);
for (const run of [
  "retry",
  "hot",
  "combined",
  "uneven",
  "once",
  "aged",
  "warped",
])
  compareReports(run, native.oven[run], browser.oven[run]);
writeFileSync(
  join(output, "report.json"),
  JSON.stringify({ native, browser }, null, 2) + "\n",
);
console.log(
  "Passed eleven tray exchanges, an interrupted run and ten fault cases on both targets.",
);
