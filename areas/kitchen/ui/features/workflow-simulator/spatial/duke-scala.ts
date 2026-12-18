import { nextPseudoUnit } from "./duke-scala-exterior";
import type { FloorPlanTextures } from "./floor-plan-materials";
import { dukeDisplay, counterOutline } from "./duke-display";
import * as THREE from "three";
import type { AppliancePose } from "@kiji-kinetics/production-simulation/floor/appliance-catalogue";
import type { BakeryFloorPlanSpec } from "@kiji-kinetics/production-simulation/floor/bakery-room";
import { block, finish, slab, tiledFront, cylinder } from "./furniture-parts";

const inkBlue = 0x203e60;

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

export function dukeDining(pose: AppliancePose) {
  const group = new THREE.Group();
  group.name = "decor:decor-bench";
  const metal = finish(0x1e3752, 0.35, 0.4);
  const ivory = finish(0xece1bf, 0, 0.31);
  const wood = finish(inkBlue, 0, 0.32);
  group.userData.decorId = pose.id;
  group.position.set(pose.x, 0, pose.z);
  group.rotation.y = pose.rotY;
  const china = finish(0xfff8e9, 0, 0.24);
  const coffee = finish(0x442416);
  const saucer = new THREE.CylinderGeometry(0.081, 0.068, 0.012, 24);
  const cup = new THREE.CylinderGeometry(0.043, 0.031, 0.066, 24);
  const drink = new THREE.CircleGeometry(0.037, 24);
  const handle = new THREE.TorusGeometry(0.021, 0.005, 8, 18);
  for (const x of [-0.87, 0.87]) {
    block(group, ivory, 0.84, 0.055, 0.78, x, 0.725, -0.08, 0.016);
    block(group, metal, 0.085, 0.69, 0.085, x, 0.35, -0.08);
    block(group, metal, 0.52, 0.04, 0.52, x, 0.025, -0.08, 0.014);
    for (const side of [-1, 1]) {
      chair(group, wood, x + side * 0.63, -0.08, (side * Math.PI) / 2, 0.44);
      const setting = new THREE.Group();
      setting.position.set(x + side * 0.24, 0.753, -0.08 + side * 0.12);
      const plate = new THREE.Mesh(saucer, china);
      plate.position.y = 0.006;
      const mug = new THREE.Mesh(cup, china);
      mug.position.y = 0.045;
      const loop = new THREE.Mesh(handle, china);
      loop.position.set(0.05, 0.048, 0);
      const espresso = new THREE.Mesh(drink, coffee);
      espresso.rotation.x = -Math.PI / 2;
      espresso.position.y = 0.079;
      setting.add(plate, mug, loop, espresso);
      group.add(setting);
    }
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
  height: number,
  innerX: number,
) {
  // Shape coordinates use -Z so the extrusion rises along the room's Y axis.
  const shape = new THREE.Shape();
  shape.moveTo(left, -z - 0.22);
  shape.lineTo(x - 0.13, -z - 0.22);
  shape.quadraticCurveTo(x + 0.22, -z - 0.22, x + 0.22, -z + 0.13);
  shape.lineTo(x + 0.22, -back);
  shape.lineTo(innerX, -back);
  shape.lineTo(innerX, -z + 0.22);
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
  top.name = "duke-oak-top";
  top.rotation.x = -Math.PI / 2;
  top.position.y = height - 0.074;
  group.add(top);
}

// Both straight runs share one setback. The fillet has the same centre
// for the tile, grout and plinth, so the layers remain parallel.
const faceSetback = 0.281;
function baseOutline(
  x: number,
  z: number,
  inset: number,
  left: number,
  back: number,
): [number, number][] {
  const radius = 0.17;
  const cx = x + 0.22 - faceSetback - radius;
  const cz = z + 0.22 - faceSetback - radius;
  const points: [number, number][] = [[left, cz + radius - inset]];
  for (let i = 0; i <= 32; i++) {
    const angle = (i * Math.PI) / 64;
    points.push([
      cx + (radius - inset) * Math.sin(angle),
      cz + (radius - inset) * Math.cos(angle),
    ]);
  }
  points.push([cx + radius - inset, back]);
  return points;
}

function paintLightOak(ctx: CanvasRenderingContext2D, size: number) {
  ctx.fillStyle = "#d7b687";
  ctx.fillRect(0, 0, size, size);
  const random = nextPseudoUnit.bind(null, { value: 44 });
  for (let i = 0; i < 3800; i++) {
    const x = random() * 1200 - 120;
    const y = random() * size;
    ctx.lineWidth = 0.2 + random() * 1.4;
    ctx.strokeStyle =
      random() > 0.5 ? "rgba(106,68,33,.086)" : "rgba(255,236,189,.23)";
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.bezierCurveTo(
      x + 80,
      y + 2,
      x + 165,
      y - 1,
      x + random() * 640,
      y + 1.5,
    );
    ctx.stroke();
  }
}

export function dukeCounter(
  spec: BakeryFloorPlanSpec,
  seats: boolean,
  textures: FloorPlanTextures,
) {
  const group = new THREE.Group();
  group.name = "duke-counter";
  const oak = new THREE.MeshPhysicalMaterial({
    color: 0xf4eadc,
    map: textures.create("duke-light-oak", 1, 1, 1, paintLightOak),
    roughness: 0.43,
    clearcoat: 0.2,
    clearcoatRoughness: 0.24,
  });

  const run = spec.walls.find((wall) => wall.id === "counter-long");
  const end = spec.walls.find((wall) => wall.id === "counter-return");
  if (!run || !end) throw new Error("Missing Duke Scala counter");
  const x = run.x0,
    z = end.z0,
    left = end.x0 - end.thickness / 2 + 0.07,
    back = run.z0 - run.thickness / 2;
  // Keep the customer overhang and clear the sink and rack on the staff side.
  const innerX = x - run.thickness / 2;
  curvedTop(group, oak, x, z, back, left, run.height, innerX);
  const edge = baseOutline(x, z, 0, left, back);
  const inside: [number, number][] = [
    [innerX, back],
    [innerX, z - end.thickness / 2],
    [left, z - end.thickness / 2],
  ];
  const grout = baseOutline(x, z, 0.001, left, back);
  const recess = baseOutline(x, z, 0.024, left, back);
  const tileTop = run.height - 0.082;
  slab(
    group,
    [...recess, ...inside],
    0.005,
    run.height - 0.066,
    finish(0x253949),
  );
  slab(
    group,
    [...grout, ...recess.slice().reverse()],
    0.066,
    tileTop,
    finish(0xd8ccb4),
  );
  const path = new THREE.CurvePath<THREE.Vector3>();
  const [startX, startZ] = edge[0]!;
  let previous = new THREE.Vector3(startX, 0, startZ);
  for (const [px, pz] of edge.slice(1)) {
    const next = new THREE.Vector3(px, 0, pz);
    path.add(new THREE.LineCurve3(previous, next));
    previous = next;
  }
  tiledFront(group, path, 0.066, tileTop - 0.066, 12, "indigo");
  const light = new THREE.MeshStandardMaterial({
    color: 0xffd78c,
    emissive: 0xffa340,
    emissiveIntensity: 1.05,
  });
  // One recessed diffuser follows the edge of the oak on both runs.
  const diffuser = counterOutline(x, z, 0.02, left, back);
  const channel = counterOutline(x, z, 0.045, left, back);
  slab(
    group,
    [...diffuser, ...channel.reverse()],
    run.height - 0.115,
    run.height - 0.074,
    light,
  ).name = "duke-inset-light";
  group.add(dukeDisplay(x, z, run.height));
  if (seats) {
    const painted = finish(inkBlue, 0, 0.32);
    const ceramic = finish(0xfff8e9, 0, 0.28);
    const espresso = finish(0x553122);
    // Keep each 400 mm seat within the straight part of the recess.
    for (const offset of [0.42, 1.11, 1.8, 2.49]) {
      const depth = back + offset;
      chair(group, painted, x + 0.41, depth, Math.PI / 2, 0.5);
      cylinder(group, ceramic, 0.081, 0.014, -0.19, run.height + 0.007, depth);
      cylinder(group, ceramic, 0.044, 0.078, -0.19, run.height + 0.053, depth);
      cylinder(group, espresso, 0.038, 0.005, -0.19, run.height + 0.093, depth);
    }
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
  const grout = finish(0x897e74);
  const frame = finish(0x284968, 0.32);
  const table = new THREE.Mesh(
    new THREE.CylinderGeometry(0.32, 0.32, 0.037, 40),
    frame,
  );
  table.position.set(-1.7, 0.67, z + 1.37);
  group.add(table);
  block(group, frame, 0.06, 0.66, 0.06, -1.7, 0.33, z + 1.37);
  block(group, frame, 0.44, 0.025, 0.44, -1.7, 0.017, z + 1.37);
  if (!full) return group;
  const plaster = finish(0xe7dfce);
  const strip = new THREE.MeshStandardMaterial({
    color: 0xffefcd,
    emissive: 0xffcb7d,
    emissiveIntensity: 0.65,
  });

  const lamp = new THREE.CylinderGeometry(0.06, 0.06, 0.015, 20);
  for (const depth of [-1.7, -0.3, 1.1]) {
    const light = new THREE.Mesh(lamp, strip);
    light.position.set(-0.55, 2.434, depth);
    group.add(light);
  }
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
