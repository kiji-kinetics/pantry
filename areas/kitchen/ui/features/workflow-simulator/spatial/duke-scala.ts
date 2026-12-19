import { dukeDiningLayout } from "@kiji-kinetics/production-simulation/floor/duke-scala";
import { buildContactShadowPad } from "./floor-plan-fixtures";
import { nextPseudoUnit } from "./duke-scala-exterior";
import type { FloorPlanTextures } from "./floor-plan-materials";
import { dukeDisplay, counterOutline } from "./duke-display";
import * as THREE from "three";
import type { AppliancePose } from "@kiji-kinetics/production-simulation/floor/appliance-catalogue";
import type { BakeryFloorPlanSpec } from "@kiji-kinetics/production-simulation/floor/bakery-room";
import {
  batchStaticBoxes,
  warmLightWash,
  block,
  finish,
  slab,
  tiledFront,
  cylinder,
} from "./furniture-parts";

export function dukeOak(textures: FloorPlanTextures) {
  return new THREE.MeshPhysicalMaterial({
    color: 0xf4eadc,
    map: textures.create("duke-oak", 1, 1, 1, paintOak),
    roughness: 0.43,
    clearcoat: 0.2,
    clearcoatRoughness: 0.24,
  });
}

function verticalGrain(geometry: THREE.BufferGeometry) {
  const uv = geometry.getAttribute("uv");
  for (let i = 0; i < uv.count; i++) {
    uv.setXY(i, uv.getY(i), 0.28 * uv.getX(i));
  }
}

function counterStool(oak: THREE.Material) {
  const height = 0.5;
  const seat = new THREE.Group();
  const blue = finish(0x28517e, 0, 0.62);
  block(
    seat,
    blue,
    0.373,
    0.032,
    0.332,
    0,
    height + 0.009,
    -0.017,
    0.015,
  ).name = "duke-seat-pad";
  block(seat, oak, 0.4, 0.028, 0.39, 0, height - 0.02, 0, 0.013);
  const legHeight = height - 0.025;
  const legShape = new THREE.CylinderGeometry(0.022, 0.014, legHeight, 16);
  verticalGrain(legShape);
  const footShadow = buildContactShadowPad(0.085, 0.085, 0.8);
  for (const side of [-1, 1]) {
    for (const end of [-1, 1]) {
      const leg = new THREE.Mesh(legShape, oak);
      leg.position.set(side * 0.165, legHeight / 2, end * 0.16);
      leg.rotation.z = (side * 0.024) / legHeight;
      leg.rotation.x = (-end * 0.024) / legHeight;
      const shadow = footShadow.clone();
      shadow.position.x = side * 0.177;
      shadow.position.z = end * 0.172;
      seat.add(leg, shadow);
    }
    const post = block(
      seat,
      oak,
      0.032,
      0.34,
      0.031,
      side * 0.153,
      height + 0.15,
      0.161,
      0.009,
    );
    verticalGrain(post.geometry);
    block(seat, oak, 0.022, 0.026, 0.325, side * 0.168, 0.17, 0, 0.008);
  }
  block(seat, oak, 0.34, 0.027, 0.026, 0, 0.17, -0.163, 0.008);
  block(seat, oak, 0.38, 0.107, 0.04, 0, height + 0.31, 0.168, 0.017);
  for (const side of [-1, 1]) {
    block(
      seat,
      blue,
      0.344,
      0.023,
      0.006,
      0,
      height + 0.31,
      0.168 + side * 0.019,
      0.003,
    );
  }
  batchStaticBoxes(seat);
  seat.add(buildContactShadowPad(0.37, 0.36, 0.42));
  return seat;
}

function coffeeSetting() {
  const setting = new THREE.Group();
  setting.name = "duke-coffee";
  const china = finish(0xfff8e9, 0, 0.24);
  const saucer = new THREE.Mesh(
    new THREE.CylinderGeometry(0.081, 0.068, 0.012, 32),
    china,
  );
  saucer.position.y = 0.006;
  const profile = [
    new THREE.Vector2(0.023, 0.012),
    new THREE.Vector2(0.031, 0.018),
    new THREE.Vector2(0.039, 0.035),
    new THREE.Vector2(0.044, 0.076),
    new THREE.Vector2(0.042, 0.078),
    new THREE.Vector2(0.04, 0.076),
    new THREE.Vector2(0.039, 0.066),
  ];
  const cup = new THREE.Mesh(new THREE.LatheGeometry(profile, 32), china);
  const handle = new THREE.Mesh(
    new THREE.TorusGeometry(0.018, 0.004, 8, 24),
    china,
  );
  handle.position.set(0.052, 0.048, 0);
  setting.add(saucer, cup, handle);
  cylinder(setting, finish(0x713c20, 0, 0.21), 0.0395, 0.004, 0, 0.069, 0);
  return setting;
}

// Revolve the rim so the oak catches a thin highlight on both edges.
function roundOakTop(oak: THREE.Material, radius: number, thickness: number) {
  const bevel = 0.006;
  const profile = [
    new THREE.Vector2(0, 0),
    new THREE.Vector2(radius - bevel, 0),
    new THREE.Vector2(radius, bevel),
    new THREE.Vector2(radius, thickness - bevel),
    new THREE.Vector2(radius - bevel, thickness),
    new THREE.Vector2(0, thickness),
  ];
  const surface = new THREE.LatheGeometry(profile, 48);
  // The grain runs across a board, independent of the circular rim.
  const position = surface.getAttribute("position");
  const uv = surface.getAttribute("uv");
  for (let i = 0; i < position.count; i++) {
    uv.setXY(i, position.getX(i) + 0.5, position.getZ(i) + 0.5);
  }
  return new THREE.Mesh(surface, oak);
}

function diningPair(oak: THREE.Material) {
  const pair = new THREE.Group();
  const brass = finish(0xb89559, 0.68, 0.34);
  const metal = finish(0x243646, 0.42, 0.38);
  const tableZ = 0.045;
  const top = roundOakTop(oak, 0.275, 0.036);
  top.position.set(0, 0.704, tableZ);
  pair.add(top);
  cylinder(pair, metal, 0.182, 0.022, 0, 0.016, tableZ);
  cylinder(pair, brass, 0.033, 0.68, 0, 0.365, tableZ);
  for (const y of [0.042, 0.689])
    cylinder(pair, brass, 0.049, 0.03, 0, y, tableZ);

  const stoolZ = 0.48;
  const stool = roundOakTop(oak, 0.17, 0.036);
  stool.position.set(0, 0.419, stoolZ);
  pair.add(stool);
  const leg = new THREE.CylinderGeometry(0.019, 0.013, 0.419, 12);
  verticalGrain(leg);
  for (const side of [-1, 1]) {
    for (const end of [-1, 1]) {
      const support = new THREE.Mesh(leg, oak);
      support.position.set(side * 0.105, 0.214, stoolZ + end * 0.105);
      support.rotation.x = -end * 0.072;
      support.rotation.z = side * 0.072;
      pair.add(support);
    }
    block(pair, oak, 0.217, 0.021, 0.02, 0, 0.17, stoolZ + side * 0.108, 0.006);
    block(pair, oak, 0.02, 0.021, 0.217, side * 0.108, 0.17, stoolZ, 0.006);
  }
  const shade = buildContactShadowPad(0.34, 0.34, 0.48);
  shade.position.z = stoolZ;
  pair.add(shade);
  batchStaticBoxes(pair);
  return pair;
}

export function dukeDining(pose: AppliancePose, oak: THREE.Material) {
  const group = new THREE.Group();
  group.name = "decor:decor-bench";
  group.userData.decorId = pose.id;
  group.position.set(pose.x, 0, pose.z);
  group.rotation.y = pose.rotY;
  const { length, seatZ, tableOffsets } = dukeDiningLayout;
  const pitch = length / tableOffsets.length;
  const leather = finish(0x203e60, 0, 0.52);
  const upholstery = new THREE.MeshPhysicalMaterial({
    color: 0x294869,
    roughness: 0.84,
    sheen: 0.38,
    sheenColor: 0x647fa1,
  });
  block(group, oak, length, 0.065, 0.505, 0, 0.3575, -0.403, 0.01);
  block(group, oak, length, 0.31, 0.409, 0, 0.17, -0.45, 0.006);
  block(group, oak, length, 0.57, 0.04, 0, 0.61, -0.638, 0.009);
  const pair = diningPair(oak);
  const coffee = coffeeSetting();
  for (const x of tableOffsets) {
    block(group, leather, pitch - 0.006, 0.08, 0.436, x, 0.43, seatZ, 0.03);
    for (const y of [0.55, 0.677, 0.804]) {
      block(
        group,
        upholstery,
        pitch - 0.006,
        0.126,
        0.097,
        x,
        y,
        -0.575,
        0.045,
      );
    }
    const table = pair.clone();
    table.position.x = x;
    group.add(table);
    for (const side of [-1, 1]) {
      const setting = coffee.clone();
      setting.position.set(x + side * 0.077, 0.74, 0.045 + side * 0.129);
      setting.rotation.y = side > 0 ? 0.3 : Math.PI + 0.3;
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
  const [first, ...outline] = counterOutline(x, z, 0, left, back);
  shape.moveTo(first![0], -first![1]);
  for (const [px, pz] of outline) shape.lineTo(px, -pz);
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

// Translate the whole worktop curve to keep its shape and the knee recess.
// Only the thin layers within the base use a normal offset.
const faceSetback = 0.281;
const plinthInset = 0.024;

// Follow the same radius as the tiles, including the return by the stools.
function counterBaseLight(
  group: THREE.Group,
  x: number,
  z: number,
  left: number,
  back: number,
  tileBase: number,
) {
  const strip = counterOutline(x, z, 0.008, left, back);
  const plinth = counterOutline(x, z, plinthInset, left, back);
  const diffuser = new THREE.MeshStandardMaterial({
    color: 0xffefd9,
    emissive: 0xffce8f,
    emissiveIntensity: 2.5,
  });
  slab(
    group,
    [...strip, ...plinth.reverse()],
    tileBase - 0.012,
    tileBase,
    diffuser,
  ).name = "duke-plinth-light";

  // Fade across the floor and up the recessed face without point-light hotspots.
  const face = plinthInset - 0.001;
  const profile = [
    [face, tileBase - 0.012, 0.94],
    [face, 0.006, 0.6],
    [-0.025, 0.006, 0.23],
    [-0.065, 0.006, 0.105],
    [-0.125, 0.006, 0.025],
    [-0.205, 0.006, 0],
  ] as const;
  const wash = new THREE.PlaneGeometry(
    1,
    1,
    strip.length - 1,
    profile.length - 1,
  );
  const positions = wash.getAttribute("position");
  const colors = [];
  let index = 0;
  for (const [inset, height, intensity] of profile) {
    for (const [px, pz] of counterOutline(x, z, inset, left, back)) {
      positions.setXYZ(index++, px, height, pz);
      colors.push(1, 0.67, 0.33, intensity);
    }
  }
  group.add(warmLightWash(wash, colors));
}

function paintOak(ctx: CanvasRenderingContext2D, size: number) {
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
  oak: THREE.Material,
) {
  const group = new THREE.Group();
  group.name = "duke-counter";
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
  const baseX = x - faceSetback;
  const baseZ = z - faceSetback;
  const edge = counterOutline(baseX, baseZ, 0, left, back);
  const inside = counterOutline(
    innerX - 0.22,
    z - end.thickness / 2 - 0.22,
    0,
    left,
    back,
  ).reverse();
  const grout = counterOutline(baseX, baseZ, 0.001, left, back);
  const recess = counterOutline(baseX, baseZ, plinthInset, left, back);
  const tileBase = 0.066;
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
    tileBase,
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
  tiledFront(group, path, tileBase, tileTop - tileBase, 12, "indigo");
  counterBaseLight(group, baseX, baseZ, left, back, tileBase);
  const light = new THREE.MeshStandardMaterial({
    color: 0xffd78c,
    emissive: 0xffa340,
    emissiveIntensity: 3.1,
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
    const stool = counterStool(oak);
    stool.rotation.y = Math.PI / 2;
    const coffee = coffeeSetting();
    // Keep each 400 mm seat within the straight part of the recess.
    for (const offset of [0.42, 1.11, 1.8, 2.49]) {
      const depth = back + offset;
      const seat = stool.clone();
      seat.position.set(x + 0.41, 0, depth);
      const setting = coffee.clone();
      setting.position.set(-0.19, run.height, depth);
      setting.rotation.y = 1.1 + offset * 0.25;
      group.add(seat, setting);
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
  block(group, glass, 3.94, 0.38, 0.022, -0.52, 2.37, z);
  for (const x of [-2.49, -0.855, 0.63, 1.45])
    block(group, wood, 0.065, 0.43, 0.08, x, 2.37, z);
  for (const y of [2.16, 2.58]) block(group, wood, 4, 0.07, 0.09, -0.52, y, z);
  return group;
}

type RoomWall = BakeryFloorPlanSpec["walls"][number];

// The side door and WC door each interrupt a straight wall along Z.
export function dukeDoorHeaders(
  root: THREE.Group,
  spec: BakeryFloorPlanSpec,
  exterior: THREE.Material,
  interior: THREE.Material,
) {
  for (const [doorId, rearId, frontId] of [
    ["door-service", "wall-west", "wall-west-front"],
    ["door-toilet", "wall-toilet-west", "wall-toilet-jamb"],
  ] as const) {
    const door = spec.doors.find((item) => item.id === doorId);
    const rear = spec.walls.find((item) => item.id === rearId);
    const front = spec.walls.find((item) => item.id === frontId);
    if (!door || !rear || !front) throw new Error("Missing Duke Scala doorway");
    const bottom = door.height + 0.016; // Top of the 32 mm door frame.
    const header = new THREE.Mesh(
      new THREE.BoxGeometry(
        rear.thickness,
        spec.ceilingHeight - bottom,
        front.z0 - rear.z1,
      ),
      rear.exterior ? exterior : interior,
    );
    header.position.set(
      rear.x0,
      (bottom + spec.ceilingHeight) / 2,
      (rear.z1 + front.z0) / 2,
    );
    header.castShadow = true;
    header.receiveShadow = true;
    root.add(header);
  }
}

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
