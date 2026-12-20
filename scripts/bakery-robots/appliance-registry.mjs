#!/usr/bin/env node
// Refactor 16 step 12 + Plan 107 Track B Phase 3: one signed appliance registry.
//
// assets/bakery-mujoco/appliances.json is the single source of truth for all
// engine appliances and their physical/control descriptors. Rust loads it
// directly from verified assets.json / models-core.pack with zero closed
// appliance enum or per-appliance match arms. This script writes from it:
//
// - ApplianceName and the cases of parseName in
//   packages/bakery-model/src/bakery-appliance-protocol.ts;
// - the appliance entries (and appliances.json itself) in
//   assets/bakery-mujoco/fr10-workcell/native/assets.json, and its SHA-256 in
//   PHYSICS_ASSETS_SHA256 of packages/bakery-model/src/bakery-physics.ts.
//   ASSESSED_ASSETS_SHA256 is not written: a person sets it after the UR5e
//   mass check (ur5e_mass_check.py).
//
// model-packs.mjs and retain-appliance-builds.mjs read the table through
// `applianceTable`. The script also checks every descriptor against its
// native.xml (bodies, joints, actuators, sites, geoms, payload, live panels,
// timestep, asset files, and safety bounds) and checks that each bundled
// example recording names a model of the pinned asset list.
//
//   node scripts/bakery-robots/appliance-registry.mjs           write the lists
//   node scripts/bakery-robots/appliance-registry.mjs --check   fail on a difference
//   ... --root <directory>                                      another checkout
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, posix } from "node:path";
import { fileURLToPath } from "node:url";
import { physicsCellOf } from "../../packages/bakery-model/src/bakery-physics.ts";

const TABLE = "assets/bakery-mujoco/appliances.json";
const ROBOTS_TABLE = "assets/bakery-robots/robots.json";
const MODELS = "assets/bakery-mujoco";
const ASSET_LIST = "assets/bakery-mujoco/fr10-workcell/native/assets.json";
const PROTOCOL = "packages/bakery-model/src/bakery-appliance-protocol.ts";
const CONTRACT = "packages/bakery-model/src/bakery-physics.ts";
// The bundled examples that the Portal opens as presets and as chat sources.
const RECORDINGS = "assets/bakery-mujoco/fr10-workcell/recordings";
// MuJoCo's timestep when a model names none.
const MUJOCO_TIMESTEP = 0.002;
const FAMILIES = new Set([
  "espresso",
  "hob",
  "refrigerator",
  "oven",
  "motor",
  "milk",
  "scale",
  "dishwasher",
  "ice-maker",
  "pastry",
  "fixture",
]);

/** The rows of the table, checked for shape. Throws on a bad table. */
export function applianceTable(root) {
  const table = JSON.parse(readFileSync(join(root, TABLE), "utf8"));
  const rows = table.appliances;
  const problems = [];
  if (table.schemaVersion !== 2)
    problems.push(`${TABLE}: schemaVersion must be 2.`);
  if (!Array.isArray(rows) || rows.length === 0)
    throw new Error(`${TABLE} has no appliances.`);
  const seen = new Set();
  for (const row of rows) {
    const label = row?.name ?? JSON.stringify(row);
    if (typeof row.name !== "string" || !/^[a-z0-9-]+$/u.test(row.name))
      problems.push(
        `${label}: name must be lower-case letters, digits and "-".`,
      );
    if (typeof row.family !== "string" || !FAMILIES.has(row.family))
      problems.push(
        `${label}: family "${row.family}" is not one of ${[...FAMILIES].join(", ")}.`,
      );
    if (typeof row.timestep !== "number" || !(row.timestep > 0))
      problems.push(`${label}: timestep must be a positive number.`);
    if (typeof row.hasPayload !== "boolean")
      problems.push(`${label}: hasPayload must be a boolean.`);
    if (
      !Array.isArray(row.assets) ||
      !row.assets.includes("native.xml") ||
      row.assets.some((file) => typeof file !== "string")
    )
      problems.push(
        `${label}: assets must list the files of the folder for assets.json, native.xml among them.`,
      );
    if (seen.has(row.name))
      problems.push(`${label}: another row has the same name.`);
    seen.add(row.name);
  }
  if (problems.length > 0) throw new Error(problems.join("\n"));
  return { rows };
}

/** Replaces the text between `start` and `end`; `end` is searched after `start`. */
function between(text, file, start, end, replacement) {
  const from = text.indexOf(start);
  if (from < 0 || text.indexOf(start, from + 1) >= 0)
    throw new Error(
      `${file}: cannot find one "${start.trim()}". Update ${TABLE}'s generator.`,
    );
  const open = from + start.length;
  const close = text.indexOf(end, open);
  if (close < 0)
    throw new Error(
      `${file}: cannot find "${end.trim()}" after "${start.trim()}".`,
    );
  return text.slice(0, open) + replacement + text.slice(close);
}

function protocolSource(text, table) {
  const union = table.rows.map((row) => `  | "${row.name}"`).join("\n");
  const cases = table.rows.map((row) => `    case "${row.name}":\n`).join("");
  text = between(text, PROTOCOL, "export type ApplianceName =\n", ";\n", union);
  return between(
    text,
    PROTOCOL,
    "function parseName(raw: unknown): ApplianceName {\n  switch (raw) {\n",
    "      return raw;\n",
    cases,
  );
}

/** The asset list with its appliance entries and descriptor table written from the table. */
function assetListSource(root, text, table) {
  const files = JSON.parse(text);
  // A folder with its own native.xml is an appliance. Its entries leave the
  // list here, also when its row left the table; the rows come back below.
  const folders = new Set(table.rows.map((row) => row.name));
  for (const path of Object.keys(files)) {
    const folder = /^assets\/bakery-mujoco\/([^/]+)\/native\.xml$/u.exec(
      path,
    )?.[1];
    if (folder !== undefined) folders.add(folder);
  }
  for (const path of Object.keys(files)) {
    const folder = /^assets\/bakery-mujoco\/([^/]+)\//u.exec(path)?.[1];
    if (folders.has(folder)) delete files[path];
  }
  for (const row of table.rows)
    for (const file of row.assets ?? []) {
      const path = `${MODELS}/${row.name}/${file}`;
      files[path] = createHash("sha256")
        .update(readFileSync(join(root, path)))
        .digest("hex");
    }
  files[TABLE] = createHash("sha256")
    .update(readFileSync(join(root, TABLE)))
    .digest("hex");
  // The order of build_native_assets.py: sorted paths, two-space indent.
  const sorted = Object.fromEntries(
    Object.entries(files).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
  );
  return `${JSON.stringify(sorted, null, 2)}\n`;
}

/**
 * A cleared example tray runs again with its recorded request, and the engine
 * refuses a model hash of another asset list. Returns the problems.
 */
async function checkRecordings(root, assetsSha256) {
  const problems = [];
  const folder = join(root, RECORDINGS);
  for (const file of readdirSync(folder).filter((name) =>
    name.endsWith(".json"),
  )) {
    const recording = JSON.parse(readFileSync(join(folder, file), "utf8"));
    const requests = [
      recording.request,
      recording.loading?.request,
      recording.unloading?.request,
      recording.racking?.request,
    ].filter((request) => request !== undefined);
    for (const request of requests)
      if ((await physicsCellOf(request, assetsSha256)) === null)
        problems.push(
          `${RECORDINGS}/${file} names a model of another asset list. Run it again with bakery-native (prepare, then run or cycle) and replace the file.`,
        );
  }
  return problems;
}

/** Extract named XML elements of given tags from a MuJoCo native.xml string. */
function xmlNames(xml) {
  const names = {
    body: new Set(),
    joint: new Set(),
    geom: new Set(),
    site: new Set(),
    actuator: new Set(),
    equality: new Set(),
  };
  for (const [, tag, attrs] of xml.matchAll(/<([a-z]+)\b([^>]*?)\/?>/gu)) {
    const nameMatch = /\bname="([^"]+)"/u.exec(attrs);
    if (!nameMatch) continue;
    const n = nameMatch[1];
    if (tag === "body") names.body.add(n);
    else if (tag === "joint") names.joint.add(n);
    else if (tag === "geom") names.geom.add(n);
    else if (tag === "site") names.site.add(n);
    else if (
      tag === "position" ||
      tag === "velocity" ||
      tag === "motor" ||
      tag === "general" ||
      tag === "intvelocity" ||
      tag === "damper"
    )
      names.actuator.add(n);
    else if (tag === "joint" || tag === "weld" || tag === "connect")
      names.equality.add(n);
  }
  return names;
}

function checkPositive(problems, label, field, value, max = 1e7) {
  if (
    typeof value !== "number" ||
    !Number.isFinite(value) ||
    value <= 0 ||
    value > max
  )
    problems.push(`${label}: ${field} (${value}) must be in (0, ${max}].`);
}

function checkRange(problems, label, field, value, min, max) {
  if (
    typeof value !== "number" ||
    !Number.isFinite(value) ||
    value < min ||
    value > max
  )
    problems.push(`${label}: ${field} (${value}) must be in [${min}, ${max}].`);
}

/** Facts of each row against native.xml, safety bounds, and robots.json. */
function checkRows(root, table) {
  const problems = [];
  // A model may name a file of another appliance's folder (the dishwasher
  // names Hobart meshes), so a named file must be in some row's assets.
  const listed = new Set(
    table.rows.flatMap((row) =>
      (row.assets ?? []).map((file) => `${MODELS}/${row.name}/${file}`),
    ),
  );
  for (const row of table.rows) {
    const model = `${MODELS}/${row.name}/native.xml`;
    if (!existsSync(join(root, model))) {
      problems.push(`${row.name}: ${model} is missing.`);
      continue;
    }
    const xml = readFileSync(join(root, model), "utf8");
    const named = /<option\b[^>]*\btimestep="([^"]+)"/u.exec(xml);
    const timestep = named === null ? MUJOCO_TIMESTEP : Number(named[1]);
    if (timestep !== row.timestep)
      problems.push(
        `${row.name}: ${model} has timestep ${timestep}, the table ${row.timestep}.`,
      );
    for (const file of row.assets ?? [])
      if (!existsSync(join(root, MODELS, row.name, file)))
        problems.push(`${row.name}: asset ${file} is missing.`);
    if (row.assets !== undefined) {
      for (const [, file] of xml.matchAll(/\bfile="([^"]+)"/gu))
        if (!listed.has(posix.normalize(posix.join(MODELS, row.name, file))))
          problems.push(
            `${row.name}: ${model} names ${file}, which no row's assets list.`,
          );
    }

    const ids = xmlNames(xml);
    const req = (kind, name, field) => {
      if (typeof name !== "string" || !ids[kind].has(name))
        problems.push(
          `${row.name}: ${field} references missing ${kind} "${name}" in ${model}.`,
        );
    };

    const xmlHasPayload =
      ids.body.has("ingredient_payload") && ids.geom.has("ingredient_surface");
    if (row.hasPayload !== xmlHasPayload)
      problems.push(
        `${row.name}: hasPayload=${row.hasPayload} disagrees with native.xml (${xmlHasPayload}).`,
      );
    if (row.port) {
      req("body", row.port.body, "port.body");
      checkPositive(problems, row.name, "port.radius", row.port.radius, 1.0);
      checkPositive(
        problems,
        row.name,
        "port.maximumL",
        row.port.maximumL,
        500.0,
      );
    }
    if (row.seatSite) req("site", row.seatSite, "seatSite");
    if (row.footGeom) req("geom", row.footGeom, "footGeom");
    if (row.door) req("actuator", row.door.actuator, "door.actuator");
    if (row.lid) req("actuator", row.lid.actuator, "lid.actuator");
    if (row.handlingGate) {
      req("joint", row.handlingGate.joint, "handlingGate.joint");
    }
    for (const disp of row.liveDisplays ?? []) {
      const target = disp.startsWith("live_") ? disp : `live_${disp}`;
      if (!ids.body.has(target) && !ids.geom.has(target))
        problems.push(
          `${row.name}: liveDisplays references missing body/geom "${target}".`,
        );
    }
    for (const lamp of row.liveLamps ?? []) {
      req("geom", lamp, "liveLamps");
    }

    if (row.family === "oven") {
      const o = row.oven;
      if (!o) problems.push(`${row.name}: oven descriptor missing.`);
      else {
        req("body", o.trayBody, "oven.trayBody");
        req("joint", o.doorHinge, "oven.doorHinge");
        req("actuator", o.doorDemoActuator, "oven.doorDemoActuator");
        if (o.handleActuator)
          req("actuator", o.handleActuator.name, "oven.handleActuator.name");
        checkPositive(problems, row.name, "oven.heaterW", o.heaterW, 50_000);
        checkPositive(
          problems,
          row.name,
          "oven.chamberCapacityJK",
          o.chamberCapacityJK,
          500_000,
        );
        checkPositive(
          problems,
          row.name,
          "oven.trayCapacityJK",
          o.trayCapacityJK,
          100_000,
        );
        checkRange(
          problems,
          row.name,
          "oven.tempRangeC[0]",
          o.tempRangeC?.[0],
          0,
          400,
        );
        checkRange(
          problems,
          row.name,
          "oven.tempRangeC[1]",
          o.tempRangeC?.[1],
          o.tempRangeC?.[0] ?? 0,
          400,
        );
        for (const slotSite of o.slots ?? []) {
          req("site", slotSite, `oven.slots.${slotSite}`);
        }
      }
    } else if (row.family === "refrigerator") {
      const r = row.refrigerator;
      if (!r) problems.push(`${row.name}: refrigerator descriptor missing.`);
      else {
        req("body", r.containerBody, "refrigerator.containerBody");
        if (r.containerContactGeom)
          req(
            "geom",
            r.containerContactGeom,
            "refrigerator.containerContactGeom",
          );
        checkPositive(
          problems,
          row.name,
          "refrigerator.electricW",
          r.electricW,
          10_000,
        );
        checkPositive(problems, row.name, "refrigerator.cop", r.cop, 10);
        checkRange(
          problems,
          row.name,
          "refrigerator.setpointLowC",
          r.setpointLowC,
          -40,
          25,
        );
        checkRange(
          problems,
          row.name,
          "refrigerator.setpointHighC",
          r.setpointHighC,
          r.setpointLowC,
          25,
        );
        for (const [idx, d] of (r.doors ?? []).entries()) {
          req("joint", d.joint, `refrigerator.doors[${idx}].joint`);
          req("actuator", d.actuator, `refrigerator.doors[${idx}].actuator`);
          if (d.contactGeom)
            req("geom", d.contactGeom, `refrigerator.doors[${idx}].contactGeom`);
        }
        for (const [idx, s] of (r.storageSlots ?? []).entries()) {
          req("site", s.site, `refrigerator.storageSlots[${idx}].site`);
        }
      }
    } else if (row.family === "hob") {
      const h = row.hob;
      if (!h) problems.push(`${row.name}: hob descriptor missing.`);
      else {
        req("body", h.panBody, "hob.panBody");
        req("geom", h.panBaseGeom, "hob.panBaseGeom");
        req("geom", h.plateGeom, "hob.plateGeom");
        req("site", h.panBottomSite, "hob.panBottomSite");
        req("site", h.zoneSite, "hob.zoneSite");
        checkPositive(problems, row.name, "hob.ratedW", h.ratedW, 20_000);
        checkRange(problems, row.name, "hob.efficiency", h.efficiency, 0.1, 1.0);
        checkRange(problems, row.name, "hob.maxPanC", h.maxPanC, 50, 400);
      }
    } else if (row.family === "ice-maker") {
      const im = row.iceMaker;
      if (!im) problems.push(`${row.name}: iceMaker descriptor missing.`);
      else {
        req("body", im.scoopBody, "iceMaker.scoopBody");
        req("joint", im.doorHinge, "iceMaker.doorHinge");
        req("actuator", im.doorActuator, "iceMaker.doorActuator");
        if (im.waterPlateActuator)
          req("actuator", im.waterPlateActuator, "iceMaker.waterPlateActuator");
        if (im.powerSwitchActuator)
          req(
            "actuator",
            im.powerSwitchActuator,
            "iceMaker.powerSwitchActuator",
          );
        checkPositive(problems, row.name, "iceMaker.coolingW", im.coolingW, 5_000);
        checkPositive(problems, row.name, "iceMaker.binMaxKg", im.binMaxKg, 500);
      }
    } else if (row.family === "motor") {
      const m = row.motor;
      if (!m) problems.push(`${row.name}: motor descriptor missing.`);
      else {
        req("joint", m.shaftJoint, "motor.shaftJoint");
        req("actuator", m.driveActuator, "motor.driveActuator");
        if (m.orbitJoint) req("joint", m.orbitJoint, "motor.orbitJoint");
        if (m.orbitActuator)
          req("actuator", m.orbitActuator, "motor.orbitActuator");
        if (m.liftControl)
          req("actuator", m.liftControl.actuator, "motor.liftControl.actuator");
        if (m.guardControl)
          req(
            "actuator",
            m.guardControl.actuator,
            "motor.guardControl.actuator",
          );
        if (m.powerButton)
          req("actuator", m.powerButton.actuator, "motor.powerButton.actuator");
        for (const g of m.gates ?? []) {
          if (g.joint) req("joint", g.joint, `motor.gates.${g.kind}.joint`);
        }
        checkPositive(problems, row.name, "motor.rampRpmS", m.rampRpmS, 100_000);
        checkPositive(problems, row.name, "motor.gain", m.gain, 100_000);
        if (m.grinder) {
          if (m.grinder.dialActuator)
            req(
              "actuator",
              m.grinder.dialActuator,
              "motor.grinder.dialActuator",
            );
          if (m.grinder.purgeActuator)
            req(
              "actuator",
              m.grinder.purgeActuator,
              "motor.grinder.purgeActuator",
            );
          if (m.mode?.kind !== "grind")
            problems.push(`${row.name}: motor.grinder requires mode.kind="grind".`);
          else checkPositive(problems, row.name, "motor.mode.rpm", m.mode.rpm, 50_000);
        }
      }
    } else if (row.family === "espresso") {
      const e = row.espresso;
      if (!e) problems.push(`${row.name}: espresso descriptor missing.`);
      else {
        checkPositive(problems, row.name, "espresso.maximumW", e.maximumW, 20_000);
        checkPositive(
          problems,
          row.name,
          "espresso.coffeeCapacityJK",
          e.coffeeCapacityJK,
          500_000,
        );
        checkPositive(
          problems,
          row.name,
          "espresso.steamCapacityJK",
          e.steamCapacityJK,
          500_000,
        );
        if (e.hotWaterActuator)
          req("actuator", e.hotWaterActuator, "espresso.hotWaterActuator");
        for (const [k, v] of Object.entries(e.steamActuators ?? {}))
          req("actuator", v, `espresso.steamActuators.${k}`);
        for (const [k, v] of Object.entries(e.wandActuators ?? {}))
          req("actuator", v, `espresso.wandActuators.${k}`);
        if (e.freePortafilter) {
          req("body", e.freePortafilter.body, "espresso.freePortafilter.body");
          req(
            "site",
            e.freePortafilter.seatSite,
            "espresso.freePortafilter.seatSite",
          );
        }
        if (e.dripTrayActuator)
          req("actuator", e.dripTrayActuator.name, "espresso.dripTrayActuator");
        if (e.coffeePressureActuator)
          req(
            "actuator",
            e.coffeePressureActuator.name,
            "espresso.coffeePressureActuator",
          );
        if (e.steamPressureActuator)
          req(
            "actuator",
            e.steamPressureActuator.name,
            "espresso.steamPressureActuator",
          );
      }
    } else if (row.family === "fixture") {
      const f = row.fixture;
      if (!f) problems.push(`${row.name}: fixture descriptor missing.`);
      else {
        checkRange(problems, row.name, "fixture.standbyW", f.standbyW, 0, 10_000);
        for (const a of f.actuators ?? []) {
          req("actuator", a.name, `fixture.actuators.${a.name}`);
          if (a.joint) req("joint", a.joint, `fixture.actuators.${a.name}.joint`);
          if (
            typeof a.min !== "number" ||
            typeof a.max !== "number" ||
            a.min > a.max
          )
            problems.push(
              `${row.name}: fixture actuator "${a.name}" has invalid range [${a.min}, ${a.max}].`,
            );
        }
      }
    }
  }

  // Verify robots.json catalog entries exist on disk.
  if (!existsSync(join(root, ROBOTS_TABLE))) {
    problems.push(`${ROBOTS_TABLE} is missing.`);
  } else {
    const robots = JSON.parse(readFileSync(join(root, ROBOTS_TABLE), "utf8"));
    if (!Array.isArray(robots.robots) || robots.robots.length === 0) {
      problems.push(`${ROBOTS_TABLE}: robots list is empty.`);
    } else {
      for (const r of robots.robots) {
        if (!existsSync(join(root, r.jointsFile)))
          problems.push(`${ROBOTS_TABLE}: ${r.slug} missing ${r.jointsFile}.`);
        if (!existsSync(join(root, r.glbFile)))
          problems.push(`${ROBOTS_TABLE}: ${r.slug} missing ${r.glbFile}.`);
      }
    }
  }
  return problems;
}

/** Writes or checks each generated file. Returns the problems. */
export async function applianceRegistry(root, { check }) {
  const table = applianceTable(root);
  const problems = checkRows(root, table);
  const assetList = assetListSource(
    root,
    readFileSync(join(root, ASSET_LIST), "utf8"),
    table,
  );
  const assetsSha256 = createHash("sha256").update(assetList).digest("hex");
  problems.push(...(await checkRecordings(root, assetsSha256)));
  for (const [file, generate] of [
    [PROTOCOL, (text) => protocolSource(text, table)],
    [ASSET_LIST, () => assetList],
    // The engine hashes the asset list into each model hash; a request with
    // another PHYSICS_ASSETS_SHA256 names models that the engine does not run.
    [
      CONTRACT,
      (text) =>
        between(
          text,
          CONTRACT,
          'export const PHYSICS_ASSETS_SHA256 =\n  "',
          '";\n',
          assetsSha256,
        ),
    ],
  ]) {
    const current = readFileSync(join(root, file), "utf8");
    const generated = generate(current);
    if (generated === current) continue;
    if (check)
      problems.push(
        `${file} differs from ${TABLE}. Edit the table, not the list, and run node scripts/bakery-robots/appliance-registry.mjs.`,
      );
    else {
      writeFileSync(join(root, file), generated);
      console.log(`appliance registry: wrote ${file}`);
    }
  }
  return problems;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const rootFlag = args.indexOf("--root");
  const root =
    rootFlag >= 0
      ? args[rootFlag + 1]
      : join(dirname(fileURLToPath(import.meta.url)), "../..");
  const check = args.includes("--check");
  let problems;
  try {
    problems = await applianceRegistry(root, { check });
  } catch (error) {
    problems = [error.message];
  }
  if (problems.length > 0) {
    for (const problem of problems)
      console.error(`appliance registry: ${problem}`);
    process.exit(1);
  }
  console.log(
    `appliance registry: ${applianceTable(root).rows.length} appliances; the generated lists equal ${TABLE}.`,
  );
}
