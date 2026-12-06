import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { MjcfKinematicsRig } from "../shared/mjcf-kinematics.ts";

const here = dirname(fileURLToPath(import.meta.url));
const kinematics = JSON.parse(
  readFileSync(join(here, "gantry-kinematics.generated.json"), "utf8"),
);

function approx(actual, expected, tol = 1e-6, label = "") {
  assert.ok(
    Math.abs(actual - expected) <= tol,
    `${label}: expected ${expected}, got ${actual} (diff ${Math.abs(actual - expected)})`,
  );
}

test("gantry-kinematics.generated.json evaluates exact FR10 and oven FK poses", () => {
  const rig = new MjcfKinematicsRig(kinematics.bodies);
  const railX = 0.69;
  const clampM = 0.032;
  const doorRad = Math.PI / 2;
  const tray = [0.49, 0.02, 1.0355, 1, 0, 0, 0];
  const tray2 = [0.49, 0.02, 1.1155, 1, 0, 0, 0];
  const tray3 = [0.49, 0.02, 1.1955, 1, 0, 0, 0];
  const tray4 = [0.49, 0.02, 1.2755, 1, 0, 0, 0];

  assert.equal(kinematics.bodies.length, 20);
  assert.equal(kinematics.ovenRailPositions.length, 4);
  assert.equal(kinematics.coolingSlotPositions.length, 4);

  rig.evaluate({
    scalars: {
      railX,
      j1: 0,
      j2: 0,
      j3: 0,
      j4: 0,
      j5: 0,
      j6: 0,
      clampM,
      doorRad,
      fanRad: 0.5,
      damperRad: 0.25,
    },
    poses: { tray, tray2, tray3, tray4 },
  });

  // Carriage translates along +X from [0, -0.84, 2.38].
  const carriage = rig.worldPose("gantry_carriage");
  approx(carriage[0], 0.69, 1e-6, "carriage x");
  approx(carriage[1], -0.84, 1e-6, "carriage y");
  approx(carriage[2], 2.38, 1e-6, "carriage z");

  // Inverted base_link rotates 180 deg around X: WXYZ = [0, 1, 0, 0].
  const base = rig.worldPose("arm__fairino-fr10__base_link");
  approx(base[0], 0.69, 1e-6, "base x");
  approx(base[3], 0, 1e-6, "base qw");
  approx(base[4], 1, 1e-6, "base qx");

  // Upperarm offset [0, 0, 0.18] in inverted base frame -> world z = 2.38 - 0.18 = 2.20.
  const upper = rig.worldPose("arm__fairino-fr10__upperarm_link");
  approx(upper[0], 0.69, 1e-6, "upper x");
  approx(upper[1], -0.84, 1e-6, "upper y");
  approx(upper[2], 2.2, 1e-6, "upper z");

  // Forearm offset [-0.7, 0, 0] -> world x = 0.69 - 0.7 = -0.01.
  const fore = rig.worldPose("arm__fairino-fr10__forearm_link");
  approx(fore[0], -0.01, 1e-6, "forearm x");
  approx(fore[2], 2.2, 1e-6, "forearm z");

  // Oven door opens 90 deg around -Z; handle swings from +X offset into -Y.
  const door = rig.worldPose("oven__mbco4_door");
  approx(door[0], 0.58 - 0.34, 1e-6, "door x");
  approx(door[1], 0.16 - 0.338, 1e-6, "door y");
  approx(door[2], 0.85 + 0.316, 1e-6, "door z");

  const handle = rig.worldPose("oven__mbco4_handle");
  approx(handle[0], 0.24 - 0.012, 1e-5, "open handle x");
  approx(handle[1], -0.178 - 0.486, 1e-5, "open handle y");

  // Freejoint tray passes world pose straight through and maps WXYZ -> Three.js XYZW.
  const applied = new Map();
  for (const body of kinematics.bodies) {
    const rec = { p: null, q: null };
    applied.set(body.node, {
      position: { set: (x, y, z) => (rec.p = [x, y, z]) },
      quaternion: { set: (x, y, z, w) => (rec.q = [x, y, z, w]) },
      rec,
    });
  }
  rig.applyTo(applied);
  assert.deepEqual(applied.get("tray__mbco4_tray").rec.p, [0.49, 0.02, 1.0355]);
  assert.deepEqual(applied.get("tray__mbco4_tray").rec.q, [0, 0, 0, 1]);
  assert.deepEqual(
    applied.get("tray2__mbco4_tray").rec.p,
    [0.49, 0.02, 1.1155],
  );
  assert.deepEqual(
    applied.get("tray3__mbco4_tray").rec.p,
    [0.49, 0.02, 1.1955],
  );
  assert.deepEqual(
    applied.get("tray4__mbco4_tray").rec.p,
    [0.49, 0.02, 1.2755],
  );
});
