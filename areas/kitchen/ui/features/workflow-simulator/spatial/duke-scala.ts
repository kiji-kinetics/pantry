import * as THREE from "three";
import type { AppliancePose } from "@kiji-kinetics/production-simulation/floor/appliance-catalogue";
import type { BakeryFloorPlanSpec } from "@kiji-kinetics/production-simulation/floor/bakery-room";
import { block, finish } from "./furniture-parts";

function chair(
  parent: THREE.Group,
  wood: THREE.Material,
  x: number,
  z: number,
  yaw: number,
  height: number,
) {
  const seat = new THREE.Group();
  seat.position.set(x, 0, z);
  seat.rotation.y = yaw;
  parent.add(seat);
  block(seat, wood, 0.4, 0.05, 0.39, 0, height, 0, 0.018);
  for (const side of [-0.165, 0.165]) {
    block(seat, wood, 0.036, height, 0.036, side, height / 2, -0.16);
    block(
      seat,
      wood,
      0.036,
      height + 0.36,
      0.036,
      side,
      (height + 0.36) / 2,
      0.16,
    );
    block(seat, wood, 0.022, 0.03, 0.32, side, 0.2, 0);
  }
  block(seat, wood, 0.375, 0.115, 0.036, 0, height + 0.31, 0.16, 0.012);
  block(seat, wood, 0.33, 0.026, 0.03, 0, 0.2, -0.16);
}

export function dukeDining(pose: AppliancePose, metal: THREE.Material) {
  const group = new THREE.Group();
  group.name = "decor:decor-bench";
  group.userData.decorId = pose.id;
  group.position.set(pose.x, 0, pose.z);
  group.rotation.y = pose.rotY;
  const wood = finish(0x75432d, 0, 0.32);
  for (const x of [-0.87, 0.87]) {
    block(group, wood, 0.84, 0.055, 0.78, x, 0.725, -0.08, 0.016);
    block(group, metal, 0.085, 0.69, 0.085, x, 0.35, -0.08);
    block(group, metal, 0.52, 0.04, 0.52, x, 0.025, -0.08, 0.014);
    for (const side of [-1, 1])
      chair(group, wood, x + side * 0.63, -0.08, (-side * Math.PI) / 2, 0.44);
  }
  return group;
}

function curvedTop(
  group: THREE.Group,
  wood: THREE.Material,
  x: number,
  z: number,
  back: number,
  left: number,
) {
  // Shape coordinates use -Z so the extrusion rises along the room's Y axis.
  const shape = new THREE.Shape();
  shape.moveTo(left, -z - 0.22);
  shape.lineTo(x - 0.13, -z - 0.22);
  shape.quadraticCurveTo(x + 0.22, -z - 0.22, x + 0.22, -z + 0.13);
  shape.lineTo(x + 0.22, -back);
  shape.lineTo(x - 0.22, -back);
  shape.lineTo(x - 0.22, -z + 0.22);
  shape.lineTo(left, -z + 0.22);
  shape.closePath();
  const top = new THREE.Mesh(
    new THREE.ExtrudeGeometry(shape, {
      depth: 0.065,
      bevelSize: 0.009,
      bevelThickness: 0.009,
      bevelSegments: 3,
    }),
    wood,
  );
  top.rotation.x = -Math.PI / 2;
  top.position.y = 0.99;
  group.add(top);
}

export function dukeCounter(spec: BakeryFloorPlanSpec, seats: boolean) {
  const group = new THREE.Group();
  group.name = "duke-counter";
  const wood = finish(0x79402a, 0, 0.29);
  const base = finish(0x4e291f);
  const run = spec.walls.find((wall) => wall.id === "counter-long");
  const end = spec.walls.find((wall) => wall.id === "counter-return");
  if (!run || !end) throw new Error("Missing Duke Scala counter");
  const x = run.x0,
    z = end.z0,
    left = end.x0 - end.thickness / 2,
    back = run.z0 - run.thickness / 2;
  block(group, base, run.thickness, 0.99, z - back, x, 0.495, (z + back) / 2);
  block(group, base, x - left, 0.99, end.thickness, (left + x) / 2, 0.495, z);
  curvedTop(group, wood, x, z, back, left);
  for (let pos = back + 0.07; pos < z - 0.12; pos += 0.105)
    block(group, wood, 0.012, 0.81, 0.022, x + run.thickness / 2, 0.53, pos);
  for (let pos = left + 0.08; pos < x - 0.11; pos += 0.105)
    block(group, wood, 0.022, 0.81, 0.012, pos, 0.53, z + end.thickness / 2);
  if (seats) {
    for (const offset of [0.4, 1.12, 1.84])
      chair(group, wood, left + offset, z + 0.46, 0, 0.67);
    for (const offset of [0.42, 1.23, 2.04, 2.85])
      chair(group, wood, x + 0.46, back + offset, -Math.PI / 2, 0.67);
  }
  return group;
}

export function dukeFront(
  spec: BakeryFloorPlanSpec,
  wood: THREE.Material,
  glass: THREE.Material,
  full: boolean,
) {
  const group = new THREE.Group();
  group.name = "duke-shopfront";
  const z = spec.depth / 2;
  const tile = finish(0xb8a698);
  const grout = finish(0x897e74);
  block(group, grout, 5.2, 0.08, 1.84, 0, -0.052, z + 0.92);
  const paving = new THREE.InstancedMesh(
    new THREE.BoxGeometry(0.301, 0.016, 0.301),
    tile,
    17 * 6,
  );
  for (let i = 0; i < 17; i++) {
    for (let j = 0; j < 6; j++) {
      paving.setMatrixAt(
        i * 6 + j,
        new THREE.Matrix4().makeTranslation(
          (i - 8) * 0.305,
          -0.009,
          z + 0.153 + j * 0.305,
        ),
      );
    }
  }
  group.add(paving);
  const frame = finish(0x334d47, 0.32);
  const pot = finish(0xba8950);
  const urn = new THREE.Mesh(
    new THREE.CylinderGeometry(0.215, 0.14, 0.42, 28),
    pot,
  );
  urn.position.set(1.16, 0.21, z + 1.35);
  group.add(urn);
  const table = new THREE.Mesh(
    new THREE.CylinderGeometry(0.32, 0.32, 0.037, 40),
    frame,
  );
  table.position.set(-1.7, 0.67, z + 1.37);
  group.add(table);
  block(group, frame, 0.06, 0.66, 0.06, -1.7, 0.33, z + 1.37);
  block(group, frame, 0.44, 0.025, 0.44, -1.7, 0.017, z + 1.37);
  const rim = new THREE.Mesh(new THREE.TorusGeometry(0.211, 0.014, 8, 32), pot);
  rim.rotation.x = Math.PI / 2;
  rim.position.set(1.16, 0.42, z + 1.35);
  group.add(rim);
  const soil = new THREE.Mesh(
    new THREE.CircleGeometry(0.201, 32),
    finish(0x544336),
  );
  soil.rotation.x = -Math.PI / 2;
  soil.position.set(1.16, 0.421, z + 1.35);
  group.add(soil);
  if (!full) return group;
  const plaster = finish(0xe7dfce);
  const ceiling = new THREE.Mesh(
    new THREE.PlaneGeometry(spec.width, spec.depth),
    plaster,
  );
  ceiling.rotation.x = Math.PI / 2;
  ceiling.position.y = spec.ceilingHeight;
  group.add(ceiling);
  block(group, plaster, 2.37, 0.16, 4.94, -1.39, 2.56, -0.74);
  block(group, wood, 2.37, 0.035, 4.94, -1.39, 2.47, -0.74);
  block(group, plaster, 2.32, 0.035, 4.89, -1.39, 2.46, -0.74);
  block(group, glass, 2.36, 0.44, 0.012, -1.39, 2.22, 1.72);
  block(group, glass, 0.012, 0.44, 4.9, -0.22, 2.22, -0.73);
  for (const depth of [-1.33, 1.89]) {
    block(group, plaster, 0.76, 0.056, 0.76, 0.88, 2.61, depth);
    for (let slat = -6; slat <= 6; slat++) {
      block(
        group,
        grout,
        0.51,
        0.009,
        0.019,
        0.88,
        2.577,
        depth + 0.035 * slat,
      );
    }
  }
  for (const depth of [0.84, 1.66])
    block(group, wood, 0.12, 2.1, 0.045, -2.575, 1.05, depth);
  block(group, plaster, 0.12, 0.55, 0.82, -2.575, 2.375, 1.25);
  block(group, plaster, 0.09, 0.6, 0.8, 0.975, 2.35, -2.35);
  block(group, glass, 3.94, 0.38, 0.022, -0.52, 2.37, z);
  for (const x of [-2.49, -0.855, 0.63, 1.45])
    block(group, wood, 0.065, 0.43, 0.08, x, 2.37, z);
  for (const y of [2.16, 2.58]) block(group, wood, 4, 0.07, 0.09, -0.52, y, z);
  block(group, tile, 0.19, 2.65, 1.1, -2.585, 1.325, z + 0.49);
  block(group, tile, 5.35, 0.58, 1.2, 0, 2.91, z + 0.48);
  const canopy = finish(0x35655b, 0, 0.79);
  block(group, canopy, 4.08, 0.06, 0.84, -0.53, 2.86, z + 1.46).rotation.x =
    0.18;
  block(group, canopy, 4.08, 0.16, 0.04, -0.53, 2.72, z + 1.86);
  for (const x of [-2.4, -0.54, 1.34]) {
    block(group, frame, 0.035, 0.04, 0.99, x, 2.78, z + 1.4).rotation.x = 0.18;
    block(group, frame, 0.03, 0.035, 0.86, x, 2.61, z + 1.41).rotation.x =
      -0.24;
  }
  return group;
}

type RoomWall = BakeryFloorPlanSpec["walls"][number];

// Duke Scala uses square butt joints. Each finish must reach the face of
// the matching finish on the next wall, including the wider cap and rail.
export function joinDukeWall(
  group: THREE.Group,
  wall: RoomWall,
  spec: BakeryFloorPlanSpec,
) {
  const length = Math.hypot(wall.x1 - wall.x0, wall.z1 - wall.z0);
  const outerWall = spec.walls.find((w) => w.exterior);
  if (!outerWall) return;
  for (const mesh of group.children) {
    if (
      !(mesh instanceof THREE.Mesh) ||
      !(mesh.geometry instanceof THREE.BoxGeometry)
    )
      continue;
    const { width, depth } = mesh.geometry.parameters;
    const half = depth / 2;
    const trim = (depth - wall.thickness) / 2;
    let start = (length - width) / 2;
    let end = length - start;
    switch (wall.id) {
      case "wall-north":
        start = -half;
        end = length - half;
        break;
      case "wall-west":
        start = half;
        break;
      case "wall-east":
        start = -half;
        end = length;
        break;
      case "wall-toilet-south":
        start = -half;
        end = length - outerWall.thickness / 2 - trim;
        break;
      case "wall-toilet-west":
        start = outerWall.thickness / 2 + trim;
        break;
      case "wall-toilet-jamb":
        end = length - half;
        break;
      default:
        return;
    }
    mesh.geometry.scale((end - start) / width, 1, 1);
    mesh.position.x = (start + end - length) / 2;
  }
}

// Keep one plaster and timber run below the high windows. The opening
// dimensions also locate the two returns and the header above the glass.
export function dukeWindowWall(
  group: THREE.Group,
  wall: RoomWall,
  window: BakeryFloorPlanSpec["windows"][number],
  height: number,
  plaster: THREE.Material,
  cap: THREE.Material,
) {
  const centre = (wall.z0 + wall.z1) / 2;
  const rear = wall.z0 - wall.thickness / 2;
  const rise = window.headHeight - window.sillHeight;
  for (const [from, to] of [
    [rear, window.z0],
    [window.z1, wall.z1],
  ] as const) {
    const x = (from + to) / 2 - centre;
    block(
      group,
      plaster,
      to - from,
      rise,
      wall.thickness,
      x,
      window.sillHeight + rise / 2,
      0,
      0,
    );
    if (height <= window.headHeight) {
      block(
        group,
        cap,
        to - from,
        0.022,
        wall.thickness + 0.018,
        x,
        window.headHeight + 0.011,
        0,
        0,
      );
    }
  }
  if (height > window.headHeight) {
    block(
      group,
      plaster,
      wall.z1 - rear,
      height - window.headHeight,
      wall.thickness,
      -wall.thickness / 4,
      (height + window.headHeight) / 2,
      0,
      0,
    );
  }
  block(
    group,
    cap,
    window.z1 - window.z0,
    0.022,
    wall.thickness + 0.018,
    (window.z0 + window.z1) / 2 - centre,
    window.sillHeight + 0.011,
    0,
    0,
  );
}
