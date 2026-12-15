// Plan 160 Phase 1: the FR5 desk cell in simulation. One FAIRINO FR5 on a
// pedestal, a cold table, a deck oven and a low cooling rack, composed at
// runtime (`persistent-composed/1`). The layout is the one to copy to the
// office desk before the arm arrives.
//
// a. A bake cycle on each of the four oven shelves of a bake run, in one
//    persistent cell: a person puts a tray on the table, the arm loads it
//    onto the shelf and unloads it onto the cooling rack, and a person takes
//    it away. Each move completes, and the journey records its seconds and
//    its limit margins.
// b. The placement tolerance: each fixture moved 20 mm along each floor
//    axis still gives a completed load and unload.
//
// The artifact `fr5-desk-cell.json` holds the layout, the fixture points
// relative to the robot base, the seconds of each move and the tolerance
// results; `recording.json.gz` holds the joints and the tray of part a at
// 10 Hz.
//
//   node scripts/production-simulation/verify-fr5-desk-cell-journey.mjs NEW_OUTPUT_DIRECTORY
import assert from "node:assert/strict";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import { componentPack } from "../../packages/bakery-model/src/bakery-workcell-layout.ts";
import { NativeHost, cellRequest, expectReply } from "./engine-hosts.mjs";

const root = fileURLToPath(new URL("../../", import.meta.url));
const binary = resolve(
  process.env.BAKERY_NATIVE_BINARY ??
    join(root, "crates/bakery-native/target/release/bakery-native"),
);
const output = process.argv[2] === undefined ? null : resolve(process.argv[2]);
assert.ok(
  output !== null && !existsSync(output),
  "Provide a fresh output directory",
);
mkdirSync(output, { recursive: true });

/** The oven shelves of a bake run (`OVEN_SHELVES` of `run-start.ts`). */
const SHELVES = [1, 2, 3, 4];
/** A composed cell steps at 2 ms. */
const TIMESTEP_S = 0.002;
/** The placement tolerance that part b proves, in metres. */
const TOLERANCE_M = 0.02;
/** The move times that a bake run plans with today (FR10, `run-start.ts`). */
const FR10_MOVE_SECONDS = { load: 38.5, unload: 40 };
/** The recording keeps one sample in this many steps (10 Hz). */
const RECORDING_EVERY_STEPS = 50;

function skills() {
  const table = {};
  for (const shelf of SHELVES) {
    table[`load-shelf-${shelf}`] = [
      { kind: "pick_from_site", site: "table" },
      { kind: "place_at_site", site: `oven/${shelf}` },
    ];
    table[`unload-shelf-${shelf}`] = [
      { kind: "pick_from_site", site: `oven/${shelf}` },
      { kind: "place_at_site", site: "rack/1" },
    ];
  }
  return table;
}

/**
 * The desk cell, in the cell frame: the robot base at the origin, +x the
 * direction in which the forks enter a tray. The cold table and the oven
 * stand 1.15 m in front of the arm, the table to the right and the oven to
 * the left. The cooling rack stands low (rails at 0.50 m) between the arm
 * and the oven mouth: a tray leaves the oven above it.
 */
function deskLayout({
  table = [1.15, -0.5],
  oven = [1.15, 0.275],
  rack = [0.3, 0.5],
} = {}) {
  return {
    schema: "workcell_layout.v1",
    kind: "transfer",
    robot: { pack: componentPack("robot/fairino-fr5"), base: [0, 0] },
    gripper: { pack: componentPack("gripper/fork-clamp") },
    fixture: { pack: componentPack("fixture/steel-table-rack") },
    table: { position: table },
    rack: { position: rack, railHeightM: 0.5 },
    oven: {
      pack: componentPack("appliance/maruzen-mbco-5e"),
      position: oven,
      door: { kind: "fixed", angleDeg: 100 },
    },
    carrier: { pack: componentPack("carrier/mbco-tray") },
    carrierSlots: 1,
    obstacles: [],
    skills: skills(),
  };
}

async function define(host, cell, layout) {
  return expectReply(
    host,
    { op: "define", definition: { fixture: "composed", cell, layout } },
    "defined",
  );
}

/** The cycles of `shelves` in one new cell: admit, load, unload, remove. */
async function cycles(host, cell, layout, shelves, record) {
  const defined = await define(host, cell, layout);
  const actions = shelves.flatMap((shelf) => {
    const carrier = `tray-${shelf}`;
    return [
      { kind: "admit", carrier },
      ...["load", "unload"].flatMap((move) => [
        {
          kind: "start",
          attemptId: `${cell}-${move}-${shelf}`,
          intents: layout.skills[`${move}-shelf-${shelf}`],
        },
        { kind: "finish" },
      ]),
      { kind: "remove", carrier },
    ];
  });
  const reply = await cellRequest(host, {
    initial: { kind: "create", definition: defined.definition },
    actions,
    record,
  });
  const refused = reply.results.filter((result) => result.kind === "refused");
  return {
    defined,
    refused,
    terminals: reply.results.filter((r) => r.kind === "terminal"),
  };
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

function move(terminal) {
  const { outcome } = terminal;
  return {
    outcome: outcome.kind,
    ...(outcome.reason === undefined ? {} : { reason: outcome.reason }),
    seconds: Number((outcome.step * TIMESTEP_S).toFixed(3)),
    warnings: (outcome.margins?.warnings ?? []).map((warning) => warning.kind),
    peakJointSpeedShare: Number(peakSpeedShare(outcome).toFixed(3)),
  };
}

/** A site of the presentation as a point relative to the robot base. */
function relative(presentation, site) {
  const [bx, by, bz] = presentation.robotBase;
  const [x, y, z] = presentation.sites[site];
  return [x - bx, y - by, z - bz].map((value) => Number(value.toFixed(4)));
}

const host = new NativeHost(root, binary, output);
try {
  // a. A bake cycle on each shelf of a bake run, in one cell.
  const layout = deskLayout();
  const run = await cycles(host, "fr5-desk", layout, SHELVES, true);
  assert.deepEqual(run.refused, [], JSON.stringify(run.refused));
  assert.equal(run.terminals.length, SHELVES.length * 2);
  const moves = SHELVES.map((shelf, index) => {
    const [load, unload] = run.terminals.slice(index * 2, index * 2 + 2);
    for (const terminal of [load, unload])
      assert.equal(
        terminal.outcome.kind,
        "completed",
        `${terminal.attemptId}: ${JSON.stringify(terminal.outcome).slice(0, 400)}`,
      );
    return { shelf, load: move(load), unload: move(unload) };
  });
  // A bake run plans with one load and one unload time; the slowest shelf
  // gives the time that holds for each shelf.
  const nominal = {
    load: Math.max(...moves.map((entry) => entry.load.seconds)),
    unload: Math.max(...moves.map((entry) => entry.unload.seconds)),
  };
  for (const entry of moves)
    for (const kind of ["load", "unload"])
      assert.ok(
        entry[kind].peakJointSpeedShare < 1,
        `Shelf ${entry.shelf} ${kind}: a joint above its rated speed`,
      );

  // b. Each fixture moved by the tolerance along each floor axis.
  const tolerance = [];
  for (const fixture of ["table", "oven", "rack"])
    for (const axis of [0, 1])
      for (const sign of [-1, 1]) {
        const moved = [...layout[fixture].position];
        moved[axis] = Number((moved[axis] + sign * TOLERANCE_M).toFixed(3));
        const shifted = deskLayout({
          table: layout.table.position,
          oven: layout.oven.position,
          rack: layout.rack.position,
          [fixture]: moved,
        });
        const cell = `tolerance-${fixture}-${"xy"[axis]}-${sign < 0 ? "minus" : "plus"}`;
        const tried = await cycles(host, cell, shifted, [3], false);
        const result = {
          fixture,
          axis: "xy"[axis],
          offsetMm: sign * TOLERANCE_M * 1000,
          refused: tried.refused.map(
            (entry) => entry.outcome.reason ?? entry.outcome.kind,
          ),
          moves: tried.terminals.map(move),
        };
        tolerance.push(result);
        assert.deepEqual(
          result.refused,
          [],
          `${cell}: ${JSON.stringify(result)}`,
        );
        assert.deepEqual(
          result.moves.map((entry) => entry.outcome),
          ["completed", "completed"],
          `${cell}: ${JSON.stringify(result)}`,
        );
      }

  const { presentation, definition } = run.defined;
  const artifact = {
    schema: "plan-160-fr5-desk-cell.v1",
    robot: definition.robot,
    modelHash: definition.modelHash,
    execution: definition.execution,
    payload: {
      ingredientsKg: definition.ingredients.massKg,
      clampForceN: definition.clampForceN,
    },
    layout,
    robotBaseHeightM: presentation.robotBase[2],
    // Where each tray rests, relative to the robot base: copy these to the
    // desk fixtures and teach them as the places of the bridge.
    placesFromRobotBaseM: {
      coldTable: relative(presentation, "table"),
      ...Object.fromEntries(
        SHELVES.map((shelf) => [
          `ovenShelf${shelf}`,
          relative(presentation, `oven/${shelf}`),
        ]),
      ),
      coolingRack: relative(presentation, "rack/1"),
    },
    moves,
    nominalSeconds: nominal,
    fr10PlannedSeconds: FR10_MOVE_SECONDS,
    toleranceMm: TOLERANCE_M * 1000,
    tolerance,
  };
  writeFileSync(
    join(output, "fr5-desk-cell.json"),
    `${JSON.stringify(artifact, null, 2)}\n`,
  );
  // The joints and the carrier at 10 Hz: enough to replay the cycles, and
  // small enough to keep (the full segments are about 230 MB).
  writeFileSync(
    join(output, "recording.json.gz"),
    gzipSync(
      JSON.stringify({
        definition,
        presentation,
        operations: run.terminals.map((terminal) => ({
          attemptId: terminal.attemptId,
          outcome: terminal.outcome,
          samples: terminal.segments.flatMap((segment) =>
            segment.samples
              .filter((sample) => sample.step % RECORDING_EVERY_STEPS === 0)
              .map(({ step, joints, tray }) => ({ step, joints, tray })),
          ),
        })),
      }),
    ),
  );
  console.log(
    JSON.stringify(
      {
        moves: moves.map((entry) => ({
          shelf: entry.shelf,
          load: `${entry.load.seconds} s ${entry.load.warnings.join(",")}`,
          unload: `${entry.unload.seconds} s ${entry.unload.warnings.join(",")}`,
        })),
        nominalSeconds: nominal,
        tolerance: `${tolerance.length} shifted layouts completed`,
        placesFromRobotBaseM: artifact.placesFromRobotBaseM,
      },
      null,
      2,
    ),
  );
} finally {
  await host.close();
}
