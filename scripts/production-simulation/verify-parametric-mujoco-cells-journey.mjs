// Plan 107 Track B Phase 3 (plus Track A bundle items): parametric & data-driven
// MuJoCo cells, oven shelf selection, custom pour-over/espresso recipes, all 13
// newly wired native.xml appliances, runtime robot limits, and Native vs WASM
// parity.
//
//   node scripts/production-simulation/verify-parametric-mujoco-cells-journey.mjs
//     NEW_OUTPUT_DIRECTORY [--runtime BUNDLE_DIRECTORY]
import assert from "node:assert/strict";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  HOST_PROTOCOL_VERSION,
  MAX_EVENT_CAP,
} from "../../packages/production-simulation/src/index.ts";
import { parseNativeCell } from "../../packages/production-simulation/src/native/cell-adapter.ts";
import { storedCellConfiguration } from "../../packages/bakery-model/src/bakery-cell-definition.ts";
import { parsePersistentCell } from "../../packages/bakery-model/src/bakery-physics.ts";
import { BAKERY_BROWSER_BUNDLE } from "../../packages/production-simulation/src/simulator/browser-physics-asset.ts";
import { runtimeModule } from "./build-execution-bundle.mjs";
import { NativeHost, WasmHost } from "./engine-hosts.mjs";

const root = fileURLToPath(new URL("../../", import.meta.url));
const binary = resolve(
  process.env.BAKERY_NATIVE_BINARY ??
    join(root, "crates/bakery-native/target/release/bakery-native"),
);
const args = process.argv.slice(2);
let runtime = join(
  root,
  "apps/portal/public/bakery-physics/bundles",
  BAKERY_BROWSER_BUNDLE.id,
);
let output = null;
for (let index = 0; index < args.length; index += 1) {
  if (args[index] === "--runtime") runtime = resolve(args[++index]);
  else if (output === null) output = resolve(args[index]);
  else throw new Error(`Unknown argument ${args[index]}`);
}
assert.ok(
  output !== null && !existsSync(output),
  "Provide a fresh output directory",
);
mkdirSync(output, { recursive: true });

// Protocol v7 + Plan 107 Track A event cap check.
assert.equal(HOST_PROTOCOL_VERSION, 7, "Host protocol must be v7");
assert.equal(MAX_EVENT_CAP, 50_000, "Event cap must be raised to 50_000");

const NEW_APPLIANCES = [
  {
    name: "maruzen-mbco-4me",
    actions: [
      { kind: "door", open: false, right: false },
      { kind: "start", program: { kind: "preheat", target_c: 180 } },
      { kind: "advance", seconds: 2 },
    ],
  },
  {
    name: "hoshizaki-im-25p",
    actions: [
      { kind: "start", program: { kind: "make-ice" } },
      { kind: "advance", seconds: 2 },
    ],
  },
  {
    name: "hitachi-r-hws47xl",
    actions: [
      { kind: "door", open: true, right: false },
      { kind: "advance", seconds: 0.5 },
      { kind: "door", open: false, right: false },
      { kind: "start", program: { kind: "refrigerate" } },
      { kind: "advance", seconds: 1 },
    ],
  },
  {
    name: "wpm-kd-330x",
    actions: [
      { kind: "lid", open: true },
      { kind: "advance", seconds: 0.5 },
      { kind: "lid", open: false },
      {
        kind: "start",
        program: { kind: "espresso-warmup", coffee_c: 93, steam_c: 125 },
      },
      { kind: "advance", seconds: 1 },
    ],
  },
  {
    name: "wpm-zd-17od",
    actions: [
      { kind: "grind-dial", radians: 0.8 },
      {
        kind: "set-contents",
        contents: {
          kind: "loaded",
          batch: {
            identity: "zd17-beans",
            mass_kg: 0.018,
            temperature_c: 20,
            specific_heat: 1500,
            density_kg_l: 0.5,
            resistance: 0.2,
          },
        },
      },
      { kind: "start", program: { kind: "grind", duration_s: 2 } },
      { kind: "advance", seconds: 2.4 },
      { kind: "remove-contents" },
    ],
  },
  {
    name: "aicohsha-kpl9000s",
    actions: [
      { kind: "guard", open: false },
      { kind: "bowl-lift", raised: true },
      {
        kind: "set-contents",
        contents: {
          kind: "loaded",
          batch: {
            identity: "kpl-batter",
            mass_kg: 0.5,
            temperature_c: 20,
            specific_heat: 2500,
            density_kg_l: 1,
            resistance: 1,
          },
        },
      },
      {
        kind: "start",
        program: { kind: "planetary", setting: 1, duration_s: 2 },
      },
      { kind: "advance", seconds: 2.2 },
    ],
  },
  {
    name: "maruzen-bps30-12b",
    actions: [
      { kind: "set-actuator", name: "bps_bracket_left_actuator", target: 0.1 },
      { kind: "advance", seconds: 0.4 },
    ],
  },
  {
    name: "maruzen-bs2-126n",
    actions: [
      { kind: "set-actuator", name: "bs2_plug_left_actuator", target: 0.05 },
      { kind: "lid", open: true },
      { kind: "advance", seconds: 0.4 },
    ],
  },
  {
    name: "maruzen-hmhs-054",
    actions: [
      { kind: "set-actuator", name: "hmhs_faucet_valve_actuator", target: 1 },
      { kind: "lid", open: true },
      { kind: "advance", seconds: 0.4 },
    ],
  },
  {
    name: "sugico-to-600n",
    actions: [
      { kind: "set-actuator", name: "to600_hot_valve_actuator", target: 0.8 },
      { kind: "advance", seconds: 0.4 },
    ],
  },
  {
    name: "square-register-2g",
    actions: [
      { kind: "set-actuator", name: "sqreg_screen_tilt_actuator", target: 0.2 },
      { kind: "door", open: true, right: false },
      { kind: "advance", seconds: 0.4 },
    ],
  },
  {
    name: "star-mcp31lb",
    actions: [
      { kind: "lid", open: true },
      { kind: "advance", seconds: 0.4 },
      { kind: "lid", open: false },
      { kind: "advance", seconds: 0.4 },
    ],
  },
  {
    name: "star-mjd36m",
    actions: [
      { kind: "door", open: true, right: false },
      { kind: "advance", seconds: 0.4 },
      { kind: "door", open: false, right: false },
      { kind: "advance", seconds: 0.4 },
    ],
  },
];

async function runShelfCycle(host, cell, fixture, robot, ovenShelf) {
  const def = await host.send({
    op: "define",
    definition: { fixture, cell, robot, ovenShelf },
  });
  assert.equal(def.kind, "defined", `${cell} define: ${JSON.stringify(def)}`);
  assert.equal(def.definition.ovenShelf, ovenShelf);
  // Verify TypeScript contract round-trips parametric definitions.
  const persistent = parsePersistentCell(def.definition);
  assert.notEqual(persistent, null, `${cell} must parse in bakery-model`);
  assert.equal(persistent.ovenShelf, ovenShelf);
  const native = parseNativeCell(def.definition);
  assert.equal(native.ok, true, `${cell} must parse in production-simulation`);
  const config = storedCellConfiguration(def.definition);
  assert.equal(config.ok, true, `${cell} storedCellConfiguration must succeed`);
  assert.equal(config.value.ovenShelf, ovenShelf);

  const open = await host.send({
    op: "open",
    cell,
    opening: { kind: "create", definition: def.definition },
  });
  if (open.kind !== "opened") {
    return {
      shelf: ovenShelf,
      opened: false,
      message: open.message ?? "open failed",
    };
  }
  const prep = await host.send({
    op: "prepare",
    cell,
    boundary: "b-admit",
    change: { kind: "admission", carrier: "c1" },
  });
  assert.equal(prep.kind, "prepared", JSON.stringify(prep));
  const commit = await host.send({
    op: "commit",
    cell,
    boundary: "b-admit",
  });
  assert.equal(commit.kind, "committed", JSON.stringify(commit));

  const runTask = async (attemptId, task) => {
    const start = await host.send({ op: "start", cell, attemptId, task });
    assert.equal(start.kind, "started", JSON.stringify(start));
    for (;;) {
      const adv = await host.send({ op: "advance", cell, steps: 200 });
      assert.equal(adv.kind, "advanced", JSON.stringify(adv));
      if (adv.stop === "terminal") return adv.outcome;
    }
  };

  const load = await runTask("load-1", "table-to-oven");
  assert.equal(
    load.kind,
    "completed",
    `${cell} load failed: ${JSON.stringify(load)}`,
  );
  assert.equal(
    load.margins?.ratingSource,
    `assets/bakery-robots/${robot}/joints.json`,
    `${cell} load margins must name runtime joints.json`,
  );
  const unload = await runTask("unload-1", "oven-to-table");
  assert.equal(
    unload.kind,
    "completed",
    `${cell} unload failed: ${JSON.stringify(unload)}`,
  );
  await host.send({ op: "dispose", cell });
  return {
    shelf: ovenShelf,
    opened: true,
    loadErrorM: Number(load.evidence.positionErrorM.toFixed(6)),
    unloadErrorM: Number(unload.evidence.positionErrorM.toFixed(6)),
    ratingSource: load.margins.ratingSource,
  };
}

async function runBackend(name, host) {
  const result = {
    shelvesMbco5e: [],
    shelvesMbco4me: [],
    refusals: {},
    parametricRobot: {},
    multiRobotDefinitions: [],
    customEspresso: null,
    customPourOver: null,
    appliances: [],
  };

  // 1. Oven shelf selection: MBCO-5E shelves 1 and 5 (load + unload).
  for (const shelf of [1, 5]) {
    const res = await runShelfCycle(
      host,
      `mbco5-s${shelf}`,
      "oven-rack",
      "universal-robots-ur5e",
      shelf,
    );
    assert.equal(res.opened, true, `MBCO-5E shelf ${shelf} must open`);
    result.shelvesMbco5e.push(res);
  }

  // 2. Oven shelf selection: MBCO-4ME shelves 1 & 3 (load + unload) + physical
  // roof collision on shelf 4 (72.5 mm spanner beam vs 65 mm roof gap).
  for (const shelf of [1, 3, 4]) {
    const res = await runShelfCycle(
      host,
      `mbco4-s${shelf}`,
      "spanner-oven-rack",
      "fairino-fr10",
      shelf,
    );
    if (shelf === 4) {
      assert.equal(
        res.opened,
        false,
        "MBCO-4ME shelf 4 must refuse on roof collision",
      );
      assert.match(res.message, /Collision/u);
    } else {
      assert.equal(res.opened, true, `MBCO-4ME shelf ${shelf} must open`);
    }
    result.shelvesMbco4me.push(res);
  }

  // Out-of-range shelf refusals.
  const badMbco5 = await host.send({
    op: "define",
    definition: {
      fixture: "oven-rack",
      cell: "bad-mbco5",
      robot: "universal-robots-ur5e",
      ovenShelf: 6,
    },
  });
  assert.equal(badMbco5.kind, "failed", "MBCO-5E shelf 6 must be refused");
  const badMbco4 = await host.send({
    op: "define",
    definition: {
      fixture: "spanner-oven-rack",
      cell: "bad-mbco4",
      robot: "fairino-fr10",
      ovenShelf: 5,
    },
  });
  assert.equal(badMbco4.kind, "failed", "MBCO-4ME shelf 5 must be refused");
  result.refusals.mbco5Shelf6 = badMbco5.message;
  result.refusals.mbco4Shelf5 = badMbco4.message;

  // 3. Parametric robot cell: custom ingredients, clampForceN, rackXMm/rackYMm
  // on combined oven-rack, and 1 ms timestep.
  const customRobotDef = await host.send({
    op: "define",
    definition: {
      fixture: "oven-rack",
      cell: "param-combined",
      robot: "universal-robots-ur5e",
      ingredients: { massKg: 1.5, forwardMm: 10, lateralMm: -10 },
      clampForceN: 80,
      rackXMm: 40,
      rackYMm: 20,
      timestep: 0.001,
    },
  });
  assert.equal(customRobotDef.kind, "defined", JSON.stringify(customRobotDef));
  const parsedCustom = parsePersistentCell(customRobotDef.definition);
  assert.notEqual(parsedCustom, null, "Parametric combined cell must parse");
  assert.equal(parsedCustom.timestep, 0.001);
  assert.equal(parsedCustom.clampForceN, 80);
  assert.deepEqual(parsedCustom.layout, {
    kind: "rack-translation",
    xMm: 40,
    yMm: 20,
  });
  const roundTripped = storedCellConfiguration(customRobotDef.definition);
  assert.equal(roundTripped.ok, true);
  assert.equal(roundTripped.value.rackXMm, 40);
  assert.equal(roundTripped.value.rackYMm, 20);
  assert.equal(roundTripped.value.timestep, 0.001);
  const customOpen = await host.send({
    op: "open",
    cell: "param-combined",
    opening: { kind: "create", definition: customRobotDef.definition },
  });
  assert.equal(customOpen.kind, "opened", JSON.stringify(customOpen));
  await host.send({ op: "dispose", cell: "param-combined" });
  result.parametricRobot = {
    timestep: customRobotDef.definition.timestep,
    clampForceN: customRobotDef.definition.clampForceN,
    layout: customRobotDef.definition.layout,
    ingredients: customRobotDef.definition.ingredients,
  };

  // 4. Multi-robot pan-staging and pour-over definitions across all 4 non-FR10 robots.
  for (const robot of [
    "dobot-cr10",
    "universal-robots-ur5e",
    "fanuc-crx10ial",
    "fairino-fr5",
  ]) {
    const ps = await host.send({
      op: "define",
      definition: { fixture: "pan-staging", cell: `ps-${robot}`, robot },
    });
    assert.equal(
      ps.kind,
      "defined",
      `pan-staging ${robot}: ${JSON.stringify(ps)}`,
    );
    assert.notEqual(parsePersistentCell(ps.definition), null);
    const po = await host.send({
      op: "define",
      definition: {
        fixture: "pour-over",
        cell: `po-${robot}`,
        robot,
        kettleWaterG: 450,
        drainage: "nominal",
        fault: "none",
        grinder: "wpm-zd-17od",
      },
    });
    assert.equal(
      po.kind,
      "defined",
      `pour-over ${robot}: ${JSON.stringify(po)}`,
    );
    assert.notEqual(parsePersistentCell(po.definition), null);
    result.multiRobotDefinitions.push(robot);
  }

  // 5. Custom espresso recipe (right group, 20 g dose, 10 s @ 2.5 g/s = 25 g) + wpm-zd-17od.
  const espDef = await host.send({
    op: "define",
    definition: {
      fixture: "espresso",
      cell: "esp-right",
      appliance: "linea",
      grinder: "wpm-zd-17od",
      recipe: {
        group: "right",
        doseG: 20,
        shotDurationS: 10,
        coffeeC: 94,
        steamC: 126,
        placeCupS: 5,
        removeCupS: 5,
        grindDurationS: 4,
        flowRateGS: 2.5,
      },
    },
  });
  assert.equal(espDef.kind, "defined", JSON.stringify(espDef));
  assert.notEqual(parsePersistentCell(espDef.definition), null);
  assert.equal(parseNativeCell(espDef.definition).ok, true);
  const espOpen = await host.send({
    op: "espresso",
    command: {
      op: "open",
      cell: "esp-right",
      opening: { kind: "create", definition: espDef.definition },
    },
  });
  assert.equal(espOpen.kind, "espresso", JSON.stringify(espOpen));
  const espStart = await host.send({
    op: "espresso",
    command: {
      op: "start",
      cell: "esp-right",
      attemptId: "shot-right",
      task: "espresso-cycle",
    },
  });
  assert.equal(espStart.kind, "espresso", JSON.stringify(espStart));
  let espOutcome = null;
  let espSteps = 0;
  for (;;) {
    const adv = await host.send({
      op: "espresso",
      command: { op: "advance", cell: "esp-right", steps: 32 },
    });
    assert.equal(adv.kind, "espresso", JSON.stringify(adv));
    espSteps = adv.reply.segment.endStep;
    if (adv.reply.stop === "terminal") {
      espOutcome = adv.reply.outcome;
      break;
    }
  }
  assert.equal(espOutcome.kind, "completed");
  assert.equal(
    espSteps,
    10_000,
    "5 s place + 10 s brew + 5 s remove = 10_000 steps",
  );
  const espObs = await host.send({
    op: "espresso",
    command: { op: "observe", cell: "esp-right" },
  });
  assert.equal(espObs.kind, "espresso");
  const servedG = espObs.reply.sample.controller.espresso.served_g;
  assert.ok(
    Math.abs(servedG - 25) < 1e-4,
    `Right-group shot must serve 25 g, got ${servedG}`,
  );
  await host.send({
    op: "espresso",
    command: { op: "dispose", cell: "esp-right" },
  });
  result.customEspresso = {
    steps: espSteps,
    servedG: Number(servedG.toFixed(4)),
  };

  // Out-of-bounds espresso recipe refusal (shotDurationS * flowRateGS > 120 g).
  const badEsp = await host.send({
    op: "define",
    definition: {
      fixture: "espresso",
      cell: "esp-bad",
      appliance: "linea",
      recipe: { shotDurationS: 40, flowRateGS: 4 },
    },
  });
  assert.equal(
    badEsp.kind,
    "failed",
    "Over-capacity espresso shot must be refused",
  );
  result.refusals.espressoOverCapacity = badEsp.message;

  // 6. Custom 2-pour pour-over on universal-robots-ur5e + wpm-zd-17od.
  const poDef = await host.send({
    op: "define",
    definition: {
      fixture: "pour-over",
      cell: "po-ur5e",
      robot: "universal-robots-ur5e",
      kettleWaterG: 300,
      kettleWaterC: 91,
      coffeeG: 18,
      drainage: "nominal",
      fault: "none",
      grinder: "wpm-zd-17od",
      recipe: {
        pours: [
          { startS: 0, targetG: 40, laps: 2 },
          { startS: 25, targetG: 140, laps: 3 },
        ],
        pourSeconds: 8,
        regulateS: 7,
        brewWindowS: [50, 120],
        drainageTimeoutS: 180,
        grindDurationS: 4.5,
      },
    },
  });
  assert.equal(poDef.kind, "defined", JSON.stringify(poDef));
  assert.notEqual(parsePersistentCell(poDef.definition), null);
  assert.equal(parseNativeCell(poDef.definition).ok, true);
  const poCfg = storedCellConfiguration(poDef.definition);
  assert.equal(poCfg.ok, true);
  assert.equal(poCfg.value.robot, "universal-robots-ur5e");
  assert.equal(poCfg.value.coffeeG, 18);
  const poOpen = await host.send({
    op: "pour-over",
    command: {
      op: "open",
      cell: "po-ur5e",
      opening: { kind: "create", definition: poDef.definition },
    },
  });
  assert.equal(poOpen.kind, "pour-over", JSON.stringify(poOpen));
  const poStart = await host.send({
    op: "pour-over",
    command: {
      op: "start",
      cell: "po-ur5e",
      attemptId: "brew-custom",
      task: "pour-over-brew",
    },
  });
  assert.equal(poStart.kind, "pour-over", JSON.stringify(poStart));
  assert.deepEqual(poStart.reply.plan, [
    "pickup",
    "pour-1",
    "pour-2",
    "return",
    "drainage",
  ]);
  let poOutcome = null;
  let poSteps = 0;
  for (;;) {
    const adv = await host.send({
      op: "pour-over",
      command: { op: "advance", cell: "po-ur5e", steps: 32 },
    });
    assert.equal(adv.kind, "pour-over", JSON.stringify(adv));
    poSteps = adv.reply.segment.endStep;
    if (adv.reply.stop === "terminal") {
      poOutcome = adv.reply.outcome;
      break;
    }
  }
  assert.equal(poOutcome.kind, "completed", JSON.stringify(poOutcome));
  await host.send({
    op: "pour-over",
    command: { op: "dispose", cell: "po-ur5e" },
  });
  result.customPourOver = {
    robot: "universal-robots-ur5e",
    plan: poStart.reply.plan,
    steps: poSteps,
    outcome: poOutcome.kind,
  };

  // Out-of-bounds pour-over recipe refusal (targetG > kettleWaterG).
  const badPo = await host.send({
    op: "define",
    definition: {
      fixture: "pour-over",
      cell: "po-bad",
      kettleWaterG: 250,
      drainage: "nominal",
      fault: "none",
      recipe: { pours: [{ startS: 0, targetG: 300, laps: 2 }] },
    },
  });
  assert.equal(
    badPo.kind,
    "failed",
    "Pour target > kettle water must be refused",
  );
  result.refusals.pourOverOverKettle = badPo.message;

  // 7. All 13 newly wired appliances + SetContents refusal on !hasPayload fixture.
  for (const app of NEW_APPLIANCES) {
    const rep = await host.send({
      op: "appliance",
      request: {
        schema_version: 1,
        run_id: `phase3-${name}`,
        attempt_id: "a1",
        initial: {
          kind: "fresh",
          appliance: app.name,
          contents: { kind: "empty" },
        },
        actions: app.actions,
      },
    });
    assert.equal(rep.kind, "appliance", `${app.name}: ${JSON.stringify(rep)}`);
    const rec = JSON.parse(rep.file);
    assert.equal(
      rec.outcome.kind,
      "completed",
      `${app.name} rejected: ${JSON.stringify(rec.outcome)}`,
    );
    result.appliances.push({ name: app.name, samples: rec.samples.length });
  }
  const refuseFixture = await host.send({
    op: "appliance",
    request: {
      schema_version: 1,
      run_id: `phase3-${name}`,
      attempt_id: "a2",
      initial: {
        kind: "fresh",
        appliance: "star-mjd36m",
        contents: { kind: "empty" },
      },
      actions: [
        {
          kind: "set-contents",
          contents: {
            kind: "loaded",
            batch: {
              identity: "invalid",
              mass_kg: 0.1,
              temperature_c: 20,
              specific_heat: 1000,
              density_kg_l: 1,
              resistance: 0,
            },
          },
        },
      ],
    },
  });
  assert.equal(refuseFixture.kind, "appliance");
  const refuseRec = JSON.parse(refuseFixture.file);
  assert.equal(refuseRec.outcome.kind, "rejected");
  result.refusals.fixtureSetContents = refuseRec.outcome.message;

  return result;
}

const nativeDir = join(output, "native");
mkdirSync(nativeDir);
const nativeHost = new NativeHost(root, binary, nativeDir);
let nativeResult;
try {
  nativeResult = await runBackend("native", nativeHost);
} finally {
  await nativeHost.close();
}

const wasmHost = new WasmHost(await runtimeModule(runtime));
let wasmResult;
try {
  wasmResult = await runBackend("wasm", wasmHost);
} finally {
  await wasmHost.close();
}

// Native and WASM must agree identically on every discrete outcome, step count,
// refusal, plan, served mass, and appliance result, and agree within 0.1 mm on
// continuous tray placement errors (arm64 native vs wasm32 FP rounding).
const stripShelfErrors = (shelves) =>
  shelves.map(({ loadErrorM: _l, unloadErrorM: _u, ...rest }) => rest);
assert.deepEqual(
  {
    ...wasmResult,
    shelvesMbco5e: stripShelfErrors(wasmResult.shelvesMbco5e),
    shelvesMbco4me: stripShelfErrors(wasmResult.shelvesMbco4me),
  },
  {
    ...nativeResult,
    shelvesMbco5e: stripShelfErrors(nativeResult.shelvesMbco5e),
    shelvesMbco4me: stripShelfErrors(nativeResult.shelvesMbco4me),
  },
  "Native and WASM parametric MuJoCo cell discrete results must match",
);
for (const key of ["shelvesMbco5e", "shelvesMbco4me"]) {
  for (let i = 0; i < nativeResult[key].length; i += 1) {
    const n = nativeResult[key][i];
    const w = wasmResult[key][i];
    if (!n.opened) continue;
    assert.ok(
      Math.abs(w.loadErrorM - n.loadErrorM) <= 1e-4,
      `${key}[${i}] loadErrorM drift > 0.1 mm: native=${n.loadErrorM} wasm=${w.loadErrorM}`,
    );
    assert.ok(
      Math.abs(w.unloadErrorM - n.unloadErrorM) <= 1e-4,
      `${key}[${i}] unloadErrorM drift > 0.1 mm: native=${n.unloadErrorM} wasm=${w.unloadErrorM}`,
    );
  }
}

const report = {
  protocolVersion: HOST_PROTOCOL_VERSION,
  maxEventCap: MAX_EVENT_CAP,
  runtimeBundleId: BAKERY_BROWSER_BUNDLE.id,
  native: nativeResult,
  wasm: wasmResult,
};
writeFileSync(
  join(output, "report.json"),
  `${JSON.stringify(report, null, 2)}\n`,
);
console.log(
  `parametric-mujoco-cells: Native and WASM matched across ${nativeResult.appliances.length} newly wired appliances, 5 oven shelf cases, ${nativeResult.multiRobotDefinitions.length} non-FR10 robots, custom right-group espresso, and custom UR5e 2-pour pour-over.`,
);
