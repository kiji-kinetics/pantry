// Plan 107 Phase 5: a workcell composed at runtime from curated component
// packs (mjSpec), with collision-aware motion. The same journey runs on the
// native engine and on the Wasm build of a runtime bundle.
//
// a. The composed default layout (the `combined` cell of workcell.py) gives
//    the outcomes and the placements of the baked oven-and-rack cell.
// b. A workcell derived from a floor layout: a moved table and rack, a
//    column that blocks the direct carry to the oven, an articulated oven
//    door and two carriers. The door opens, carrier 1 goes into the oven and
//    carrier 2 onto the rack; the blocked moves get a searched path.
// c. A layout outside the pinned manifest or the bounds is refused and
//    changes nothing; a target behind obstacles ends `unreachable`.
// d. A cell exported inside an operation continues in a new process with
//    the same samples and outcome.
// e. A composed pour-over station at a moved robot base brews a custom
//    pour curve.
// f. `workcellPresentation` gives the poses that MuJoCo reports, and the
//    production engine runs a scenario on a composed cell.
// g. A Wasm host that holds the core model pack only defines the composed
//    cell: it mounts the pack of each file that the engine names as missing.
//
//   node scripts/production-simulation/verify-runtime-mjspec-workcell-journey.mjs
//     NEW_OUTPUT_DIRECTORY [--runtime BUNDLE_DIRECTORY] [--backend native|wasm]
//
// With one backend, the journey proves that build alone and compares
// nothing between the two.
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { canonicalJson, sha256Hex } from "../../packages/std/src/index.ts";
import {
  CELL_CHECKPOINT_SCHEMA_VERSION,
  HOST_PROTOCOL_VERSION,
} from "../../packages/production-simulation/src/index.ts";
import { createExecutionHost } from "../../packages/production-simulation/src/execution-host.ts";
import { parseNativeCell } from "../../packages/production-simulation/src/native/cell-adapter.ts";
import {
  MODEL_INDEX_FILE,
  mountPack,
  packOf,
  parseModelIndex,
  withModelPacks,
} from "../../packages/production-simulation/src/native/model-packs.ts";
import { wasmTextTransport } from "../../packages/production-simulation/src/native/wasm-transport.ts";
import {
  coldCellJourneyAdapter,
  coldCellJourneySnapshot,
} from "../../packages/production-simulation/src/recipes/cold-cell-journey.ts";
import {
  parseCellConfiguration,
  storedCellConfiguration,
} from "../../packages/bakery-model/src/bakery-cell-definition.ts";
import { parseFloorLayoutDocument } from "../../packages/bakery-model/src/bakery-floor-layout.ts";
import {
  parsePersistentCell,
  parsePersistentPhysicsMotion,
  parsePersistentPhysicsScene,
} from "../../packages/bakery-model/src/bakery-physics.ts";
import { ROBOTS } from "../../packages/bakery-model/src/bakery-robots.ts";
import {
  componentPack,
  parseWorkcellLayout,
  workcellLayoutFromFloorLayout,
  workcellPresentation,
} from "../../packages/bakery-model/src/bakery-workcell-layout.ts";
import { BAKERY_BROWSER_BUNDLE } from "../../packages/production-simulation/src/simulator/browser-physics-asset.ts";
import { runtimeModule } from "./build-execution-bundle.mjs";
import { NativeHost, WasmHost, expectReply } from "./engine-hosts.mjs";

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
let only = null;
for (let index = 0; index < args.length; index += 1) {
  if (args[index] === "--runtime") runtime = resolve(args[++index]);
  else if (args[index] === "--backend") only = args[++index];
  else if (output === null) output = resolve(args[index]);
  else throw new Error(`Unknown argument ${args[index]}`);
}
assert.ok(
  output !== null && !existsSync(output),
  "Provide a fresh output directory",
);
mkdirSync(output, { recursive: true });

/** The placement of two runs agrees within this, in metres. */
const PARITY_BOUND_M = 5e-4;
/** A presentation pose and the pose that MuJoCo reports agree within this. */
const POSE_BOUND_M = 1e-6;
const TRANSFER_SKILLS = {
  "oven-loading": [
    { kind: "pick_from_site", site: "table" },
    { kind: "place_at_site", site: "oven/3" },
  ],
  "oven-retrieval": [
    { kind: "pick_from_site", site: "oven/3" },
    { kind: "place_at_site", site: "table" },
  ],
  "rack-transfer": [
    { kind: "pick_from_site", site: "table" },
    { kind: "place_at_site", site: "rack/1" },
  ],
};

/** The `combined` cell of workcell.py for the UR5e, as a layout. */
function defaultLayout() {
  return {
    schema: "workcell_layout.v1",
    kind: "transfer",
    robot: {
      pack: componentPack("robot/universal-robots-ur5e"),
      base: [0, 0.15],
    },
    gripper: { pack: componentPack("gripper/ur5e-fork-clamp") },
    fixture: { pack: componentPack("fixture/steel-table-rack") },
    table: { position: [1.31, -0.35] },
    rack: { position: [0.5, -0.45], railHeightM: 0.59 },
    oven: {
      pack: componentPack("appliance/maruzen-mbco-5e"),
      position: [1.35, 0.35],
      door: { kind: "fixed", angleDeg: 100 },
    },
    carrier: { pack: componentPack("carrier/mbco-tray") },
    carrierSlots: 1,
    obstacles: [],
    skills: TRANSFER_SKILLS,
  };
}

/**
 * A floor with a robot cell turned a quarter, a stage, a cooling rack, an
 * oven and a storage column. The column stands in the corridor that the
 * carried tray crosses on its way to the oven.
 */
function customFloor() {
  const quarter = Math.PI / 2;
  const item = (instanceId, modelId, x, z, halfWidth, halfDepth) => ({
    instanceId,
    modelId,
    label: instanceId,
    x,
    z,
    rotY: quarter,
    halfWidth,
    halfDepth,
    handoffOffset: [0, 0],
    capacity: 1,
    ratedKw: 0,
  });
  return {
    schema: "floor_layout.v1",
    layoutId: "phase-5-custom-workcell",
    locationId: "journey",
    title: "Custom workcell",
    templateRoomId: null,
    widthMeters: 8,
    depthMeters: 6,
    ceilingHeightMeters: 2.8,
    polygon: null,
    zones: [],
    walls: [],
    doors: [],
    windows: [],
    equipment: [
      item("arm", "robot-cell", 2, 1, 0.2, 0.2),
      item("prep-table", "stage", 2.25, -0.2, 0.32, 0.26),
      item("cooling-rack", "station-cooling-rack", 2.75, 0.05, 0.34, 0.24),
      item("deck-oven", "station-oven", 1.5, -0.2, 0.45, 0.45),
      item("storage-column", "storage-column", 1.9, 0.4, 0.1, 0.1),
    ],
  };
}

const CUSTOM_SKILLS = {
  "open-oven-door": [{ kind: "open_door", angleDeg: 100 }],
  "oven-loading": TRANSFER_SKILLS["oven-loading"],
  "rack-transfer": TRANSFER_SKILLS["rack-transfer"],
};

function customLayout(withColumn) {
  const floor = parseFloorLayoutDocument(customFloor());
  assert.ok(floor.ok, JSON.stringify(floor));
  const derived = workcellLayoutFromFloorLayout(floor.value, {
    robot: "robot/fairino-fr10",
    gripper: "gripper/fork-clamp",
    door: { kind: "articulated", angleDeg: 0 },
    carrierSlots: 2,
    railHeightM: 0.74,
    obstacleHeightM: 1.4,
    skills: CUSTOM_SKILLS,
  });
  assert.ok(derived.ok, JSON.stringify(derived));
  return withColumn ? derived.value : { ...derived.value, obstacles: [] };
}

async function defineCell(host, definition) {
  return expectReply(host, { op: "define", definition }, "defined");
}

async function openCell(host, defined) {
  const cell = defined.definition.cellId;
  await expectReply(
    host,
    {
      op: "open",
      cell,
      opening: { kind: "create", definition: defined.definition },
    },
    "opened",
  );
  return cell;
}

async function admit(host, cell, carrier) {
  const boundary = `admit-${carrier}`;
  const prepared = await expectReply(
    host,
    { op: "prepare", cell, boundary, change: { kind: "admission", carrier } },
    "prepared",
  );
  await expectReply(host, { op: "commit", cell, boundary }, "committed");
  return prepared;
}

/** Runs a started operation to its end. Gives its segments and outcome. */
async function finish(host, cell, segments = []) {
  for (;;) {
    const advanced = await expectReply(
      host,
      { op: "advance", cell, steps: 2000 },
      "advanced",
    );
    segments.push(advanced.segment);
    if (advanced.stop === "terminal")
      return { segments, outcome: advanced.outcome };
  }
}

async function operate(host, cell, attemptId, start) {
  const started = await host.send({ op: "start", cell, attemptId, ...start });
  if (started.kind !== "started") return { started };
  return { started, ...(await finish(host, cell)) };
}

async function observe(host, cell) {
  return (await expectReply(host, { op: "observe", cell }, "observed"))
    .observation;
}

function distance(first, second) {
  return Math.hypot(...[0, 1, 2].map((axis) => first[axis] - second[axis]));
}

/** What an operator sees of an operation, apart from continuous values. */
function summary(run) {
  const { outcome } = run;
  return {
    outcome: outcome.kind,
    ...(outcome.reason === undefined ? {} : { reason: outcome.reason }),
    steps: outcome.step,
    warnings: (outcome.margins?.warnings ?? []).map((warning) => warning.kind),
  };
}

/**
 * The summary of an operation with a searched path. A floating-point
 * difference between two builds can move a collision check at its margin,
 * so the two builds can find other paths: its length is no discrete result.
 */
function searched(run) {
  const { steps: _steps, ...rest } = summary(run);
  return rest;
}

function peakSpeedShare(outcome) {
  return Math.max(
    ...outcome.margins.joints.map((joint) =>
      joint.ratedSpeed.kind === "rated"
        ? joint.peakSpeedRadS / joint.ratedSpeed.value
        : 0,
    ),
  );
}

/** Each geometry in contact with an obstacle in the recorded samples. */
function obstacleContacts(segments) {
  const touching = new Set();
  for (const segment of segments)
    for (const observation of segment.contacts.observations)
      for (const pair of observation.pairs)
        for (const [box, other] of [
          [pair.first, pair.second],
          [pair.second, pair.first],
        ])
          if (box.geometry.startsWith("obstacle_"))
            touching.add(other.geometry);
  return [...touching].sort();
}

async function runBackend(name, makeHost) {
  const discrete = {};
  const continuous = {};
  const hosts = [];
  const host = await makeHost();
  hosts.push(host);
  try {
    // a. Default parity against the baked oven-and-rack cell of the UR5e.
    {
      const cycle = async (cell, definition, starts) => {
        const defined = await defineCell(host, definition);
        await openCell(host, defined);
        await admit(host, cell, "tray-1");
        const runs = [];
        for (const [index, start] of starts.entries()) {
          const run = await operate(host, cell, `${cell}-${index}`, start);
          assert.equal(
            run.started.kind,
            "started",
            JSON.stringify(run.started),
          );
          const seen = await observe(host, cell);
          runs.push({ ...run, tray: seen.tray, arm: seen.arm });
        }
        await expectReply(host, { op: "dispose", cell }, "disposed");
        return { defined, runs };
      };
      const layout = defaultLayout();
      const composed = await cycle(
        "default-composed",
        { fixture: "composed", cell: "default-composed", layout },
        ["oven-loading", "oven-retrieval", "rack-transfer"].map((skill) => ({
          intents: layout.skills[skill],
        })),
      );
      const baked = await cycle(
        "default-baked",
        {
          fixture: "oven-rack",
          cell: "default-baked",
          robot: "universal-robots-ur5e",
        },
        ["table-to-oven", "oven-to-table", "table-to-rack"].map((task) => ({
          task,
        })),
      );
      discrete.defaultParity = composed.runs.map((run, index) => {
        const other = baked.runs[index];
        assert.equal(
          run.outcome.kind,
          "completed",
          JSON.stringify(run.outcome),
        );
        assert.deepEqual(summary(run), summary(other), "The outcomes differ");
        assert.deepEqual(run.started.plan, other.started.plan);
        assert.deepEqual(run.started.planning.searches, []);
        return { ...summary(run), plan: run.started.plan };
      });
      continuous.defaultParityM = composed.runs.map((run, index) =>
        distance(run.tray, baked.runs[index].tray),
      );
      for (const apart of continuous.defaultParityM)
        assert.ok(apart <= PARITY_BOUND_M, `Placement differs by ${apart} m`);
      // The presentation of the composed cell is the baked scene's setup.
      const shown = composed.defined.presentation;
      const cell = parsePersistentCell(composed.defined.definition);
      assert.notEqual(cell, null, "The bakery model reads the definition");
      const scene = parsePersistentPhysicsScene(
        cell,
        shown,
        ROBOTS[cell.robot].glbSha256,
      );
      const motion = parsePersistentPhysicsMotion(
        scene,
        composed.runs[0].segments[0].samples.slice(0, 16),
      );
      assert.equal(motion.samples[0].carriers.length, 1);
      discrete.defaultScene = {
        fixture: scene.fixture.kind,
        geometry: scene.geometry.length,
      };
    }

    // b. The custom workcell of the floor layout.
    const layout = customLayout(true);
    const custom = await defineCell(host, {
      fixture: "composed",
      cell: "custom",
      layout,
    });
    {
      assert.equal(layout.obstacles.length, 1);
      assert.deepEqual(layout.table.position, [1.2, -0.25]);
      assert.deepEqual(layout.rack.position, [0.95, -0.75]);
      assert.deepEqual(layout.oven.position, [1.2, 0.5]);
      const cell = await openCell(host, custom);
      await admit(host, cell, "tray-1");
      const door = await operate(host, cell, "door-1", {
        intents: layout.skills["open-oven-door"],
      });
      const load = await operate(host, cell, "load-1", {
        intents: layout.skills["oven-loading"],
      });
      await admit(host, cell, "tray-2");
      const rack = await operate(host, cell, "rack-1", {
        intents: layout.skills["rack-transfer"],
      });
      for (const run of [door, load, rack]) {
        assert.equal(run.started.kind, "started", JSON.stringify(run.started));
        assert.equal(
          run.outcome.kind,
          "completed",
          JSON.stringify(run.outcome),
        );
        // No joint passed its rated speed, and no margin warns.
        assert.deepEqual(summary(run).warnings, []);
        assert.ok(peakSpeedShare(run.outcome) < 1);
        assert.deepEqual(obstacleContacts(run.segments), []);
      }
      // The column blocks the direct carry to the oven: the planner
      // searched a path for it.
      const carry = load.started.planning.searches;
      assert.deepEqual(
        carry.map((search) => search.blocked),
        ["carry"],
      );
      assert.ok(carry[0].nodes > 2 && carry[0].nodes <= 4000);
      assert.ok(carry[0].shortcutTries <= 200 && carry[0].parts >= 2);
      assert.ok(load.started.plan.includes("via"));
      // Without the column, the same carry is the direct move.
      const open = customLayout(false);
      const twin = await defineCell(host, {
        fixture: "composed",
        cell: "custom-open",
        layout: open,
      });
      assert.notEqual(twin.definition.modelHash, custom.definition.modelHash);
      const twinCell = await openCell(host, twin);
      await admit(host, twinCell, "tray-1");
      await operate(host, twinCell, "door-1", {
        intents: open.skills["open-oven-door"],
      });
      const direct = await operate(host, twinCell, "load-1", {
        intents: open.skills["oven-loading"],
      });
      assert.equal(direct.outcome.kind, "completed");
      assert.deepEqual(direct.started.planning.searches, []);
      await expectReply(host, { op: "dispose", cell: twinCell }, "disposed");

      // The fixture of the Portal journey: the cell, what it shows and the
      // samples of its three operations, as the bakery model reads them.
      if (name === "native") {
        const shownCell = parsePersistentCell(custom.definition);
        assert.notEqual(shownCell, null, "The bakery model reads the cell");
        const robotGlbSha256 = ROBOTS[shownCell.robot].glbSha256;
        const scene = parsePersistentPhysicsScene(
          shownCell,
          custom.presentation,
          robotGlbSha256,
        );
        const operations = [
          ["door", door],
          ["load", load],
          ["rack", rack],
        ].map(([operation, run]) => {
          // Two segments share the sample of the step between them. The
          // scene needs each 16th step and the last one: the file stays small.
          const all = [];
          for (const segment of run.segments)
            for (const sample of segment.samples)
              if (all.at(-1)?.step !== sample.step) all.push(sample);
          const first = all[0].step;
          const samples = all.filter(
            (sample, index) =>
              (sample.step - first) % 16 === 0 || index === all.length - 1,
          );
          const motion = parsePersistentPhysicsMotion(scene, samples);
          assert.equal(motion.samples.length, samples.length);
          for (const sample of motion.samples) {
            assert.equal(sample.carriers.length, 2);
            assert.equal(typeof sample.door, "number");
          }
          return { name: operation, samples };
        });
        mkdirSync(join(output, "portal"));
        writeFileSync(
          join(output, "portal", "custom-cell.json"),
          `${JSON.stringify({
            definition: custom.definition,
            presentation: custom.presentation,
            robotGlbSha256,
            operations,
          })}\n`,
        );
      }

      // A person takes carrier 2 from the rack, and the arm returns to its
      // ready pose: the recovery of a composed cell plans with its probe.
      const sealed = await expectReply(
        host,
        { op: "export", cell },
        "exported",
      );
      await expectReply(
        host,
        {
          op: "recover",
          cell,
          attemptId: "recover-1",
          carrier: "tray-2",
          handlingSteps: 500,
          predecessor: sealed.checkpoint.digest,
        },
        "started",
      );
      const recovered = await finish(host, cell);
      assert.equal(recovered.outcome.kind, "recovered");
      assert.equal(
        (await observe(host, cell)).carriers[1].slot.kind,
        "inactive",
      );
      await admit(host, cell, "tray-2");
      const again = await operate(host, cell, "rack-2", {
        intents: layout.skills["rack-transfer"],
      });
      assert.equal(
        again.outcome.kind,
        "completed",
        JSON.stringify(again.outcome),
      );

      const seen = await observe(host, cell);
      const sites = custom.presentation.sites;
      discrete.custom = {
        door: summary(door),
        load: searched(load),
        rack: searched(rack),
        carriers: seen.carriers.map((carrier) => ({
          carrier: carrier.slot.carrier,
          location: carrier.slot.location,
          supports: carrier.contacts,
        })),
        rackSearches: rack.started.planning.searches.map(
          (search) => search.blocked,
        ),
        recovery: recovered.outcome.kind,
        afterRecovery: summary(again).outcome,
      };
      assert.deepEqual(discrete.custom.carriers, [
        {
          carrier: "tray-1",
          location: "site:oven/3",
          supports: ["mbco_rail_3_left", "mbco_rail_3_right"],
        },
        {
          carrier: "tray-2",
          location: "site:rack/1",
          supports: ["rack_rail_left", "rack_rail_right"],
        },
      ]);
      continuous.custom = {
        placementM: [
          distance(seen.carriers[0].pose, sites["oven/3"]),
          distance(seen.carriers[1].pose, sites["rack/1"]),
        ],
        doorRad: seen.door.angleRad,
        peakSpeedShare: [door, load, rack].map((run) =>
          peakSpeedShare(run.outcome),
        ),
        steps: { load: load.outcome.step, rack: rack.outcome.step },
        planner: {
          load: load.started.planning,
          rack: rack.started.planning,
        },
      };
      for (const apart of continuous.custom.placementM)
        assert.ok(apart < 0.01, `A carrier rests ${apart} m from its site`);
      assert.ok(Math.abs(seen.door.angleRad - (100 * Math.PI) / 180) < 0.02);

      // f. The presentation of the layout is what MuJoCo reports.
      const shown = workcellPresentation(layout);
      const reported = custom.presentation;
      const apart = [distance(shown.robotBase, reported.robotBase)];
      assert.equal(shown.fixture.kind, reported.fixture.kind);
      assert.equal(shown.fixture.glbSha256, reported.fixture.glbSha256);
      apart.push(distance(shown.fixture.pose, reported.fixture.pose));
      for (const [site, pose] of Object.entries(reported.sites))
        apart.push(distance(shown.sites[site], pose));
      assert.equal(shown.geometry.length, reported.geometry.length);
      for (const part of reported.geometry) {
        const mine = shown.geometry.find((other) => other.name === part.name);
        assert.ok(mine !== undefined, `No presentation of ${part.name}`);
        assert.equal(mine.body, part.body);
        assert.equal(mine.shape, part.shape);
        apart.push(distance(mine.pose, part.pose));
        // A quaternion and its negative are one rotation.
        const turn = (sign) =>
          Math.hypot(
            ...[3, 4, 5, 6].map((at) => mine.pose[at] - sign * part.pose[at]),
          );
        apart.push(Math.min(turn(1), turn(-1)));
        apart.push(distance(mine.size, part.size));
      }
      continuous.presentationM = Math.max(...apart);
      assert.ok(continuous.presentationM <= POSE_BOUND_M);
      // The carriers rest where the presentation puts their sites.
      discrete.presentation = {
        geometry: reported.geometry.length,
        sites: Object.keys(reported.sites),
      };

      // The stored definition gives its configuration back.
      const stored = storedCellConfiguration(custom.definition);
      assert.ok(stored.ok, JSON.stringify(stored));
      assert.deepEqual(stored.value.layout, layout);
      await expectReply(host, { op: "dispose", cell }, "disposed");
    }

    // c. Refusals that change nothing.
    {
      const refusals = {
        unpinnedPack: (bad) => {
          bad.robot.pack = {
            id: "robot/acme-arm",
            digest: bad.robot.pack.digest,
          };
        },
        wrongDigest: (bad) => {
          bad.gripper.pack.digest = "0".repeat(64);
        },
        rawXml: (bad) => {
          bad.oven.xml = "<mujoco/>";
        },
        meshPath: (bad) => {
          bad.obstacles[0].mesh = "assets/any.stl";
        },
        sevenCarriers: (bad) => {
          bad.carrierSlots = 7;
        },
        obstacleOutside: (bad) => {
          bad.obstacles[0].center = [2.45, 0, 0.7];
        },
      };
      const cell = await openCell(host, custom);
      const before = await expectReply(
        host,
        { op: "export", cell },
        "exported",
      );
      discrete.refusals = {};
      for (const [name, change] of Object.entries(refusals)) {
        const bad = structuredClone(layout);
        change(bad);
        // The TypeScript contract refuses what it can see; the engine
        // refuses each of them.
        const typed = parseWorkcellLayout(bad);
        assert.ok(
          typed.ok ||
            !parseCellConfiguration({
              fixture: "composed",
              cell: "refused",
              layout: bad,
            }).ok ||
            name === "unpinnedPack" ||
            name === "wrongDigest",
          "The cell configuration takes what the layout contract takes",
        );
        const answer = await expectReply(
          host,
          {
            op: "define",
            definition: { fixture: "composed", cell: "refused", layout: bad },
          },
          "failed",
        );
        discrete.refusals[name] = {
          engine: answer.message.split(":")[0].slice(0, 80),
          contract: typed.ok,
        };
      }
      assert.equal(
        Object.values(discrete.refusals).filter((entry) => entry.contract)
          .length,
        1,
        "Only the position of an obstacle needs the engine's bounds",
      );
      // A start that is no skill of the cell, and a task of a baked cell.
      for (const start of [
        { intents: [{ kind: "open_door", angleDeg: 20 }] },
        { task: "table-to-rack" },
      ])
        await expectReply(
          host,
          { op: "start", cell, attemptId: "refused", ...start },
          "failed",
        );
      const after = await expectReply(host, { op: "export", cell }, "exported");
      assert.equal(after.checkpoint.digest, before.checkpoint.digest);
      await expectReply(host, { op: "dispose", cell }, "disposed");

      // A rack behind obstacles: the arm has no clear pose at it.
      const enclosed = customLayout(false);
      enclosed.obstacles = [
        { id: "front", center: [0.45, -0.75, 0.9], halfSize: [0.15, 0.2, 0.3] },
        { id: "top", center: [0.95, -0.75, 1.2], halfSize: [0.4, 0.25, 0.1] },
      ];
      const caged = await defineCell(host, {
        fixture: "composed",
        cell: "caged",
        layout: enclosed,
      });
      const cagedCell = await openCell(host, caged);
      await admit(host, cagedCell, "tray-1");
      const stuck = await expectReply(
        host,
        {
          op: "start",
          cell: cagedCell,
          attemptId: "rack-1",
          intents: enclosed.skills["rack-transfer"],
        },
        "refused",
      );
      assert.equal(stuck.outcome.reason, "unreachable");
      const still = await observe(host, cagedCell);
      assert.equal(still.carriers[0].slot.location, "site:table");
      discrete.enclosed = stuck.outcome.reason;
      await expectReply(host, { op: "dispose", cell: cagedCell }, "disposed");
    }

    // d. Export inside an operation, dispose, restore in a new process.
    {
      const prelude = async (target) => {
        const defined = await defineCell(target, {
          fixture: "composed",
          cell: "resumed",
          layout,
        });
        const cell = await openCell(target, defined);
        await admit(target, cell, "tray-1");
        await operate(target, cell, "door-1", {
          intents: layout.skills["open-oven-door"],
        });
        const started = await expectReply(
          target,
          {
            op: "start",
            cell,
            attemptId: "load-1",
            intents: layout.skills["oven-loading"],
          },
          "started",
        );
        return { cell, started };
      };
      const whole = await prelude(host);
      const reference = await finish(host, whole.cell);
      await expectReply(host, { op: "dispose", cell: whole.cell }, "disposed");

      const first = await makeHost();
      hosts.push(first);
      const paused = await prelude(first);
      const parts = [];
      // Stop inside the operation, between two phase boundaries.
      for (const steps of [2000, 2000, 2000, 337]) {
        const advanced = await expectReply(
          first,
          { op: "advance", cell: paused.cell, steps },
          "advanced",
        );
        parts.push(advanced.segment);
      }
      const exported = await expectReply(
        first,
        { op: "export", cell: paused.cell },
        "exported",
      );
      await expectReply(
        first,
        { op: "dispose", cell: paused.cell },
        "disposed",
      );
      hosts.splice(hosts.indexOf(first), 1);
      await first.close();
      const second = await makeHost();
      hosts.push(second);
      const restored = await expectReply(
        second,
        {
          op: "open",
          cell: paused.cell,
          opening: {
            kind: "restore",
            content: exported.content,
            digest: exported.checkpoint.digest,
            sequence: exported.sequence,
          },
        },
        "opened",
      );
      assert.equal(restored.operation.attemptId, "load-1");
      const resumed = await finish(second, paused.cell, parts);
      const samples = (segments) =>
        new Map(
          segments.flatMap((segment) =>
            segment.samples.map((sample) => [
              sample.step,
              canonicalJson(sample),
            ]),
          ),
        );
      const expected = samples(reference.segments);
      const found = samples(resumed.segments);
      assert.equal(found.size, expected.size);
      for (const [step, sample] of found)
        assert.equal(sample, expected.get(step), `Sample ${step} differs`);
      assert.deepEqual(resumed.outcome, reference.outcome);
      assert.deepEqual(paused.started.plan, whole.started.plan);
      discrete.resume = { outcome: resumed.outcome.kind };
      continuous.resume = {
        exportedAtStep: restored.operation.step,
        samples: found.size,
      };
    }

    // e. A composed pour-over station at a moved robot base.
    {
      const recipe = {
        pours: [
          { startS: 0, targetG: 40, laps: 2 },
          { startS: 25, targetG: 140, laps: 3 },
        ],
        pourSeconds: 8,
        regulateS: 7,
        brewWindowS: [50, 120],
        drainageTimeoutS: 180,
      };
      const station = parseWorkcellLayout({
        schema: "workcell_layout.v1",
        kind: "pour-over",
        robot: {
          pack: componentPack("robot/fairino-fr10"),
          base: [0.05, 0.06],
        },
        gripper: { pack: componentPack("gripper/kettle-fingers") },
        station: { pack: componentPack("station/pour-over") },
        skills: { "pour-over-brew": [{ kind: "pour_curve", recipe }] },
      });
      assert.ok(station.ok, JSON.stringify(station));
      const defined = await defineCell(host, {
        fixture: "pour-over",
        cell: "moved-station",
        kettleWaterG: 300,
        kettleWaterC: 91,
        coffeeG: 18,
        drainage: "nominal",
        fault: "none",
        layout: station.value,
      });
      assert.deepEqual(
        defined.presentation.robotBase.slice(0, 2),
        [0.05, 0.06],
      );
      const native = parseNativeCell(defined.definition);
      assert.ok(native.ok, JSON.stringify(native));
      const send = async (command, kind) => {
        const answer = await expectReply(
          host,
          { op: "pour-over", command },
          "pour-over",
        );
        assert.equal(answer.reply.kind, kind, JSON.stringify(answer.reply));
        return answer.reply;
      };
      const cell = "moved-station";
      await send(
        {
          op: "open",
          cell,
          opening: { kind: "create", definition: defined.definition },
        },
        "opened",
      );
      // A baked station's task name is no start of a composed station.
      await expectReply(
        host,
        {
          op: "pour-over",
          command: {
            op: "start",
            cell,
            attemptId: "brew-0",
            task: "pour-over-brew",
          },
        },
        "failed",
      );
      const started = await send(
        {
          op: "start",
          cell,
          attemptId: "brew-1",
          task: { intents: station.value.skills["pour-over-brew"] },
        },
        "started",
      );
      let last;
      let outcome;
      for (;;) {
        const advanced = await send(
          { op: "advance", cell, steps: 32 },
          "advanced",
        );
        last = advanced.segment.samples.at(-1);
        if (advanced.stop === "terminal") {
          outcome = advanced.outcome;
          break;
        }
      }
      assert.equal(outcome.kind, "completed", JSON.stringify(outcome));
      // The scale reading at the end of each pour follows the curve.
      const pours = last.report.pours.map((pour) => ({
        targetG: pour.targetG,
        finalG: pour.finalG,
      }));
      for (const pour of pours)
        assert.ok(
          Math.abs(pour.finalG - pour.targetG) <= 1,
          `A pour ended at ${pour.finalG} g for ${pour.targetG} g`,
        );
      await send({ op: "dispose", cell }, "disposed");
      discrete.pourOver = { plan: started.plan, outcome: outcome.kind };
      continuous.pourOver = { pours, steps: last.step };
    }

    // f. One scenario on a composed cell through the production engine.
    {
      const defined = await defineCell(host, {
        fixture: "composed",
        cell: "engine-cell",
        layout: defaultLayout(),
      });
      const native = parseNativeCell(defined.definition);
      assert.ok(native.ok, JSON.stringify(native));
      const cell = native.value;
      const scenario = coldCellJourneyAdapter.compile(
        await coldCellJourneySnapshot(
          {
            horizonSeconds: 600,
            orders: 1,
            trays: ["tray-a"],
            cell: {
              id: cell.cellId,
              modelHash: cell.modelHash,
              controllerSourceHash: cell.controllerSourceHash,
              timestepSeconds: 0.002,
              // A composed cell offers no settled hold: it steps while idle.
              holdModel: null,
            },
            load: {
              pickupSeconds: 4,
              placementSeconds: 12,
              durationSeconds: 14,
            },
            unload: {
              pickupSeconds: 4,
              placementSeconds: 12,
              durationSeconds: 14,
            },
          },
          1,
        ),
      );
      assert.ok(scenario.ok, JSON.stringify(scenario));
      const execution = defined.definition.execution;
      const content = {
        backend: execution.backend === "native" ? "headless" : "browser",
        protocolVersion: HOST_PROTOCOL_VERSION,
        checkpointSchemaVersion: CELL_CHECKPOINT_SCHEMA_VERSION,
        engineHash: await sha256Hex("runtime-mjspec-workcell-journey"),
        controllerSourceHash: execution.controllerSourceHash,
        controllerHash: execution.controllerHash,
        runtimeHash: execution.runtimeHash,
      };
      const bundle = {
        id: await sha256Hex(canonicalJson(content)),
        ...content,
      };
      const engine = createExecutionHost({ send: host.send.bind(host) });
      const began = await engine.handle({
        kind: "begin",
        bundle,
        cells: [defined.definition],
        identity: {
          runId: "phase-5-engine",
          executionId: `execution-${name}`,
          hostSession: `host-${name}`,
          parent: null,
        },
        origin: { kind: "scenario", scenario: scenario.value },
      });
      assert.equal(began.kind, "began", JSON.stringify(began));
      let status = null;
      for (let turn = 0; turn < 20_000 && status !== "completed"; turn += 1) {
        const drove = await engine.handle({
          kind: "drive",
          turns: 128,
          until: 600_000_000,
        });
        assert.equal(drove.kind, "drove", JSON.stringify(drove));
        let acknowledged = null;
        for (;;) {
          const next = await engine.handle({ kind: "artifact", acknowledged });
          assert.equal(next.kind, "artifact", JSON.stringify(next));
          if (next.artifact === null) break;
          acknowledged = next.artifact.digest;
        }
        status = drove.view.status.kind;
        assert.ok(
          status === "completed" || status === "awaiting-execution",
          `The run is ${status}`,
        );
      }
      assert.equal(status, "completed");
      const state = await engine.handle({ kind: "state" });
      discrete.engine = {
        status,
        events: state.run.events
          .map((event) => event.kind)
          .filter((kind) => kind !== "command-admitted"),
      };
      assert.ok(discrete.engine.events.length > 0);
      assert.deepEqual(await engine.handle({ kind: "dispose" }), {
        kind: "disposed",
      });
    }
  } finally {
    for (const open of hosts) await open.close();
  }
  return { discrete, continuous };
}

assert.ok(only === null || only === "native" || only === "wasm");
let processes = 0;
const native =
  only === "wasm"
    ? null
    : await runBackend("native", async () => {
        const directory = join(output, `native-${++processes}`);
        mkdirSync(directory);
        return new NativeHost(root, binary, directory);
      });
// Each Wasm host is a new instance of the module, as a new worker is.
const wasm =
  only === "native"
    ? null
    : await runBackend(
        "wasm",
        async () => new WasmHost(await runtimeModule(runtime)),
      );

if (wasm !== null) {
  // g. One module with the core pack only, as a browser worker starts it.
  const descriptor = join(runtime, "bakery-native.js");
  const { default: createModule } = await import(
    pathToFileURL(descriptor).href
  );
  const module = await createModule({
    locateFile: (file) => join(runtime, file),
  });
  const index = parseModelIndex(
    readFileSync(join(runtime, MODEL_INDEX_FILE), "utf8"),
  );
  assert.notEqual(index, null, "The runtime bundle has a model index");
  const mounted = [];
  const mount = (name) => {
    const pack = index.packs.find((entry) => entry.name === name);
    mountPack(module.FS, readFileSync(join(runtime, pack.file)));
    mounted.push(name);
  };
  mount(index.core);
  const encoder = new TextEncoder();
  const decoder = new TextDecoder();
  const transport = withModelPacks(
    wasmTextTransport(module, {
      encode: encoder.encode.bind(encoder),
      decode: decoder.decode.bind(decoder),
    }),
    async (path) => {
      const pack = packOf(index, path);
      if (pack === null || mounted.includes(pack.name)) return false;
      mount(pack.name);
      return true;
    },
  );
  const defined = JSON.parse(
    await transport.exchange(
      JSON.stringify({
        op: "define",
        definition: {
          fixture: "composed",
          cell: "on-demand",
          layout: customLayout(true),
        },
      }),
    ),
  );
  assert.equal(defined.kind, "defined", JSON.stringify(defined));
  assert.deepEqual(mounted, [index.core, "fairino-fr10"]);
  wasm.onDemandPacks = mounted;
}

if (native !== null && wasm !== null) {
  // The two builds agree on each discrete result, and on each placement
  // within 0.1 mm.
  assert.deepEqual(wasm.discrete, native.discrete);
  const pairs = [
    ...native.continuous.defaultParityM.map((value, index) => [
      value,
      wasm.continuous.defaultParityM[index],
    ]),
    ...native.continuous.custom.placementM.map((value, index) => [
      value,
      wasm.continuous.custom.placementM[index],
    ]),
  ];
  for (const [first, second] of pairs)
    assert.ok(
      Math.abs(first - second) <= 1e-4,
      `Native and Wasm differ by more than 0.1 mm: ${first} and ${second}`,
    );
}

writeFileSync(
  join(output, "report.json"),
  `${JSON.stringify(
    {
      result: "passed",
      protocolVersion: HOST_PROTOCOL_VERSION,
      runtime: wasm === null ? null : runtime,
      bounds: { parityM: PARITY_BOUND_M, presentationM: POSE_BOUND_M },
      native,
      wasm,
    },
    null,
    2,
  )}\n`,
);
const proven = native ?? wasm;
const planner = proven.continuous.custom.planner.load.searches[0];
console.log(
  `runtime-mjspec-workcell: ${native !== null && wasm !== null ? "native and Wasm agree" : `${only} passed`}. Default parity within ${Math.max(...proven.continuous.defaultParityM).toExponential(2)} m; the blocked carry took ${planner.nodes} nodes and ${planner.shortcuts} shortcuts; presentation within ${proven.continuous.presentationM.toExponential(1)} m. Artifact: ${join(output, "report.json")}`,
);
