import {
  points,
  seatPitch,
  benchLength,
  benchEndSlope,
  fronts,
  backs,
  zones,
  fridge,
  counterPose,
  along,
  type Point,
} from "@kiji-kinetics/production-simulation/floor/fujii-layout";
import { BAKERY_FLOOR_PLANS } from "@kiji-kinetics/production-simulation/floor/bakery-room";
import { buildMiteredRibbonPolygon } from "./spatial/fujii-exterior";
import { extrudeFloorPolygon } from "./spatial/floor-plan-geometry";
import { disposeObject } from "../scene/dispose";
import { FUJII_FRIDGES } from "@kiji-kinetics/production-simulation/floor/openings";
import { floorPlanWorkspace } from "./floor-plan-workspace";
import * as THREE from "three";
import type { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import {
  FUJII_SEATS,
  FUJII_SEAT_Z,
  type AppliancePose,
} from "@kiji-kinetics/production-simulation/floor/appliance-catalogue";
import fridgeUrl from "../../../../../assets/bakery-mujoco/hoshizaki-rt-120snj/hoshizaki-rt-120snj.glb?url";
import primaUrl from "../../../../../assets/bakery-mujoco/victoria-arduino-e1-prima/victoria-arduino-e1-prima.glb?url";

function finish(color: number, metalness = 0, roughness = 0.48) {
  return new THREE.MeshStandardMaterial({ color, metalness, roughness });
}
function block(
  parent: THREE.Group,
  material: THREE.Material,
  w: number,
  h: number,
  d: number,
  x: number,
  y: number,
  z: number,
  r = 0.002,
) {
  const mesh = new THREE.Mesh(new RoundedBoxGeometry(w, h, d, 2, r), material);
  mesh.position.set(x, y, z);
  parent.add(mesh);
  return mesh;
}
async function appliance(
  parent: THREE.Group,
  loader: GLTFLoader,
  url: string,
  x: number,
  y: number,
  z: number,
) {
  const { scene } = await loader.loadAsync(url);
  scene.position.set(x, y, z);

  parent.add(scene);
}
export async function refrigeratedBench(
  parent: THREE.Group,
  loader: GLTFLoader,
  station: "stage" | "portion",
) {
  if (station === "portion") return slidingFridge(parent, loader);
  const cabinet = new THREE.Group();
  cabinet.position.x = 0.35;
  parent.add(cabinet);
  await slidingFridge(cabinet, loader);
  const top = finish(0xc4cdd1, 0.55, 0.36);
  block(cabinet, top, 1.21, 0.05, 0.648, 0, 0.825, 0.009, 0.006).name =
    "stainless-rolling-surface";
}
// Concept only. The oven deck spans the fridge with a ventilated gap.
export async function ovenBase(parent: THREE.Group, loader: GLTFLoader) {
  const cabinet = new THREE.Group();
  parent.add(deckRack());
  cabinet.position.z = -0.065;
  parent.add(cabinet);
  await slidingFridge(cabinet, loader);
  const steel = finish(0xbcc6c7, 0.68, 0.27);
  block(parent, steel, 1.21, 0.022, 0.81, 0, 0.839, 0, 0.006);
  for (const x of [-0.58, 0.58])
    block(parent, steel, 0.034, 0.028, 0.61, x, 0.814, -0.065);
}
// Half-bond glazed tiles. Equal arc-length spacing keeps the joints even
// around the curved divider. Alternate courses end with half tiles.
function tiledFront(
  parent: THREE.Group,
  edge: THREE.Curve<THREE.Vector3>,
  base: number,
  height: number,
  rows: number,
) {
  const width = edge.getLength();
  const count = Math.round(width / 0.1);
  const pitch = width / count;
  const rise = height / rows;
  const glaze = new THREE.MeshPhysicalMaterial({
    color: 0x1b344e,
    roughness: 0.3,
    clearcoat: 0.58,
    clearcoatRoughness: 0.19,
  });
  glaze.name = "Fujii glazed tile";
  const joint = 0.004;
  const tileWidth = pitch - joint;
  const tiles = new THREE.InstancedMesh(
    new RoundedBoxGeometry(tileWidth, rise - joint, 0.021, 2, 0.0025),
    glaze,
    count * rows + Math.floor(rows / 2),
  );
  const transform = new THREE.Matrix4();
  const shade = new THREE.Color();
  let index = 0;
  for (let row = 0; row < rows; row++) {
    const stagger = row % 2;
    for (let col = 0; col < count + stagger; col++) {
      const start = Math.max(0, col - stagger / 2);
      const end = Math.min(count, col + 1 - stagger / 2);
      const u = (start + end) / (2 * count);
      const tangent = edge.getTangentAt(u);
      const centre = edge.getPointAt(u);
      transform.makeRotationY(-Math.atan2(tangent.z, tangent.x));
      const span = (end - start) * pitch - joint;
      transform.scale(new THREE.Vector3(span / tileWidth, 1, 1));
      transform.setPosition(centre.x, base + rise * (row + 0.5), centre.z);
      tiles.setMatrixAt(index, transform);
      // A repeatable variation in the fired glaze.
      const tone = 0.94 + 0.1 * Math.sin(17.31 * index + row);
      tiles.setColorAt(index, shade.setRGB(tone, tone, tone));
      index++;
    }
  }
  parent.add(tiles);
}

const groutColor = 0xcabfae;
const { entry, base, shoulder, corner, knee, peak, back } = points;
const brass = finish(0xb08a52, 0.65, 0.29);
const limestone = finish(0xf0e3ca, 0, 0.28);
const walnut = finish(0x75482d, 0, 0.34);
const caseGlass = new THREE.MeshPhysicalMaterial({
  color: 0xb7e1e8,
  roughness: 0.06,
  transparent: true,
  opacity: 0.115,
  depthWrite: false,
  side: THREE.DoubleSide,
  clearcoat: 0.55,
});

function slab(
  parent: THREE.Group,
  poly: Point[],
  low: number,
  high: number,
  mat: THREE.Material,
) {
  const mesh = new THREE.Mesh(extrudeFloorPolygon(poly, high - low), mat);
  mesh.position.y = low;
  parent.add(mesh);
  return mesh;
}
function beam(
  group: THREE.Group,
  a: Point,
  b: Point,
  y: number,
  height: number,
  depth: number,
  mat: THREE.Material,
) {
  const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const [x, z] = along(a, b, 0.5);
  const beam = block(group, mat, length, height, depth, x, y, z, 0.0015);
  beam.rotation.y = -Math.atan2(b[1] - a[1], b[0] - a[0]);
  return beam;
}
function lineAt(path: Point[], y: number) {
  return path.map(([x, z]) => [x, y, z]);
}
function curvedFront(group: THREE.Group, path: Point[], y: number, h: number) {
  const edge = curveFrom(path);
  tiledFront(group, edge, y, h, Math.max(1, Math.round(h / 0.056)));
}
function caseBase(group: THREE.Group, index: 0 | 1, height: number) {
  const poly = zones[index + 1]!;
  slab(group, poly, 0.002, 0.078, brass);
  slab(group, poly, 0.075, height, finish(0xbaa993));
  curvedFront(group, fronts[index], 0.077, height - 0.077);
}
function glassCase(
  group: THREE.Group,
  index: 0 | 1,
  bottom: number,
  top: number,
) {
  const poly = zones[index + 1]!;
  const front = fronts[index];
  const rear = backs[index];
  const middle = (bottom + top) / 2;
  slab(group, poly, bottom, bottom + 0.019, index === 0 ? caseGlass : walnut);
  if (index === 0) slab(group, poly, top - 0.012, top, caseGlass);
  slab(group, poly, middle - 0.007, middle, caseGlass);
  for (const edge of [front, rear]) {
    ribbon(
      group,
      lineAt(edge, top),
      lineAt(edge, bottom),
      caseGlass,
      "curved-display-glass",
    );
  }
  for (const i of [0, -1]) {
    const a = front.at(i)!,
      b = rear.at(i)!;
    beam(group, a, b, middle, top - bottom, 0.007, caseGlass);
  }
  const [x, z] = front[Math.floor(front.length / 2)]!;
  const light = new THREE.PointLight(0xffdeaa, 0.29, 1.5, 2);
  light.position.set(x - 0.075, top - 0.057, z - 0.06);
  group.add(light);
}
function disc(
  parent: THREE.Group,
  mat: THREE.Material,
  r: number,
  h: number,
  y: number,
) {
  return part(parent, new THREE.CylinderGeometry(r, r, h, 40), mat, 0, y, 0);
}
const chocolate = finish(0x54261b);
const cream = finish(0xffead1);
const sponge = finish(0xe8a249);
const berry = finish(0xbb1b24, 0, 0.23);
const dish = finish(0xfff4de);
function cake(
  group: THREE.Group,
  x: number,
  y: number,
  z: number,
  r: number,
  style: number,
) {
  const stand = new THREE.Group();
  stand.position.set(x, y, z);
  group.add(stand);
  disc(stand, dish, r + 0.013, 0.007, 0.004);
  const icing = style === 0 ? cream : chocolate;
  disc(stand, icing, r, 0.083, 0.049);
  for (const band of [0.024, 0.056])
    disc(stand, sponge, r + 0.0008, 0.016, band);
  disc(stand, icing, r + 0.002, 0.008, 0.094);
  for (let i = 0; i < 8; i++) {
    const angle = (i * Math.PI) / 4;
    const fruit = part(
      stand,
      new THREE.SphereGeometry(0.014, 12, 9),
      i % 2 === 0 ? berry : cream,
      0.69 * r * Math.cos(angle),
      0.106,
      0.69 * r * Math.sin(angle),
    );
    fruit.scale.y = 1.22;
  }
}
function pastryTray(
  group: THREE.Group,
  a: Point,
  b: Point,
  level: number,
  style: number,
  count: number,
) {
  const centre = along(a, b, 0.5);
  const trayGroup = new THREE.Group();
  trayGroup.rotation.y = -Math.atan2(b[1] - a[1], b[0] - a[0]);
  trayGroup.position.set(centre[0], level, centre[1]);
  group.add(trayGroup);
  const width = Math.hypot(b[0] - a[0], b[1] - a[1]);
  block(trayGroup, walnut, width, 0.014, 0.185, 0, 0.008, 0, 0.006);
  for (let i = 0; i < count; i++) {
    const x = ((i + 0.5) / count - 0.5) * width;
    if (style === 0) {
      block(
        trayGroup,
        finish(0xa95823),
        0.066,
        0.029,
        0.124,
        x,
        0.031,
        0,
        0.008,
      );
      block(trayGroup, sponge, 0.054, 0.012, 0.105, x, 0.051, 0, 0.005);
    } else {
      const tart = new THREE.Group();
      trayGroup.add(tart);
      tart.position.set(x, 0.016, 0);
      disc(tart, sponge, 0.042, 0.024, 0.012);
      disc(tart, cream, 0.037, 0.007, 0.026);
      for (let k = 0; k < 5; k++) {
        const angle = (2 * Math.PI * k) / 5;
        part(
          tart,
          new THREE.SphereGeometry(0.011, 10, 8),
          berry,
          0.021 * Math.sin(angle),
          0.039,
          0.021 * Math.cos(angle),
        );
      }
    }
  }
}
function cakeDisplay(group: THREE.Group) {
  caseBase(group, 0, checkoutHeight);
  steppedBase(
    group,
    fronts[0],
    backs[0],
    checkoutHeight,
    5,
    cakeHeight + cap,
    "cake-step-glass",
  );
  ribbon(
    group,
    lineAt(backs[0], cakeHeight),
    lineAt(backs[0], checkoutHeight),
    caseGlass,
    "cake-step-back",
  );
  glassCase(group, 0, 0.588, 1.19);
  for (const [index, [x, z]] of (
    [
      [-0.795, 0.672],
      [-0.715, 0.448],
      [-0.635, 0.224],
    ] as const
  ).entries()) {
    cake(group, x, 0.608, z, 0.087, index % 2);
    cake(group, x, 0.89, z, 0.086, (index + 1) % 2);
  }
}
async function checkout(
  group: THREE.Group,
  loader: GLTFLoader,
  registerUrl: string,
) {
  caseBase(group, 1, checkoutHeight);
  glassCase(group, 1, checkoutHeight, 0.911);
  const a = along(corner, back, 0.34);
  const b = along(knee, peak, 0.34);
  pastryTray(
    group,
    along(a, b, 0.045),
    along(a, b, 0.95),
    checkoutHeight + 0.021,
    0,
    8,
  );
  pastryTray(
    group,
    along(a, b, 0.045),
    along(a, b, 0.95),
    (checkoutHeight + 0.911) / 2 + 0.001,
    1,
    7,
  );
  // Continue both shelves under the cups. Keep the first tray off the bend.
  const direction = Math.PI - fridge.rotY;
  const shelf = new THREE.Group();
  shelf.position.set(knee[0], 0, knee[1]);
  shelf.rotation.y = -direction;
  group.add(shelf);
  pastryTray(
    shelf,
    [0.09, -0.18],
    [0.432, -0.18],
    checkoutHeight + 0.021,
    0,
    4,
  );
  pastryTray(
    shelf,
    [0.09, -0.18],
    [0.432, -0.18],
    (checkoutHeight + 0.911) / 2 + 0.001,
    1,
    3,
  );
  const register = new THREE.Group();
  register.position.set(-0.008, 0.935, -0.217);
  register.rotation.y =
    -Math.PI + Math.atan2(corner[1] - knee[1], knee[0] - corner[0]);
  group.add(register);
  await appliance(register, loader, registerUrl, 0, 0, 0);
}
async function beverages(
  group: THREE.Group,
  loader: GLTFLoader,
  grinderUrl: string,
) {
  const edge = fronts[2];
  const under = finish(groutColor);
  under.side = THREE.DoubleSide;
  ribbon(
    group,
    lineAt(edge, 0.911),
    lineAt(edge, 0.074),
    under,
    "drinks-fascia",
  );
  curvedFront(group, edge, 0.078, 0.83);
  curvedBand(group, edge, brass, -0.018, 0.006, 0, 0.078);
  beam(group, edge[0]!, backs[2][0]!, 0.455, 0.91, 0.022, walnut);
  // One continuous worktop and edge trim from the register to the coffee bar.
  const top = [...fronts[1], ...edge.slice(1)];
  const rear = [...backs[1], ...backs[2].slice(1)];
  const surface = caseGlass.clone();
  surface.color.setHex(0xb6e3e4);
  surface.opacity = 0.19;
  surface.roughness = 0.055;

  // The machine deck sits below the same glass surface as the transparent case.
  slab(group, zones[3]!, 0.891, 0.911, limestone);
  const outline = [...top, ...rear.slice().reverse()];
  slab(group, outline, 0.911, 0.935, surface).name = "glass-worktop";
  ribbon(
    group,
    lineAt(top, 0.935),
    lineAt(top, 0.911),
    surface,
    "polished-glass-edge",
  );

  const station = new THREE.Group();
  station.position.set(fridge.x, 0.935, fridge.z);
  station.rotation.y = fridge.rotY;
  group.add(station);
  await Promise.all([
    appliance(station, loader, primaUrl, 0.08, 0, -0.015),
    appliance(station, loader, grinderUrl, -0.339, 0, 0.033),
  ]);
  const cup = finish(0xfff9ed, 0, 0.22);
  for (const x of [0.715, 0.825, 0.935])
    for (const z of [-0.13, -0.022]) {
      part(
        station,
        new THREE.CylinderGeometry(0.046, 0.032, 0.073, 28),
        cup,
        x,
        0.0365,
        z,
      );
      part(
        station,
        new THREE.CylinderGeometry(0.039, 0.039, 0.002, 28),
        finish(0xd9c5a7),
        x,
        0.073,
        z,
      );
    }
  block(station, walnut, 0.31, 0.026, 0.2, 0.825, 0.013, 0.165, 0.009);
}
export async function serviceCounter(
  parent: THREE.Group,
  loader: GLTFLoader,
  grinderUrl: string,
  registerUrl: string,
) {
  const group = new THREE.Group();
  // Transform the shared floor coordinates into the station frame.
  group.name = "fujii-counter";
  group.rotation.y = counterPose.rotY;
  group.position.set(counterPose.x, 0, counterPose.z);
  parent.add(group);
  steppedScreen(group);
  cakeDisplay(group);
  await Promise.all([
    checkout(group, loader, registerUrl),
    beverages(group, loader, grinderUrl),
  ]);
}

function ribbon(
  group: THREE.Group,
  a: number[][],
  b: number[][],
  material: THREE.Material,
  name: string,
) {
  const xyz: number[] = [],
    indices: number[] = [];
  for (let i = 0; i < a.length; i++) {
    xyz.push(...a[i]!, ...b[i]!);
    const j = 2 * i;
    if (i) indices.push(j - 2, j - 1, j, j, j - 1, j + 1);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(xyz, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  const sheet = new THREE.Mesh(geo, material);
  sheet.name = name;
  group.add(sheet);
}
// Both stepped fronts use the same horizontal bond, ledge and brass nosing.
const tileStart = 0.077;
const cakeHeight = 0.588;
const course = (cakeHeight - tileStart) / 9;
const checkoutHeight = tileStart + 4 * course;
const cap = 0.012;
function curveFrom(points: Point[]) {
  return new THREE.CatmullRomCurve3(
    points.map(([x, z]) => new THREE.Vector3(x, 0, z)),
  );
}
function at(edge: THREE.Curve<THREE.Vector3>, t: number): Point {
  const point = edge.getPointAt(t);
  return [point.x, point.z];
}
function sliceEdge(edge: THREE.Curve<THREE.Vector3>, from: number, to: number) {
  const count = Math.max(
    1,
    Math.ceil((edge.getLength() * (to - from)) / 0.018),
  );
  return Array.from({ length: count + 1 }, (_, i) =>
    at(edge, from + ((to - from) * i) / count),
  );
}
function steppedBase(
  group: THREE.Group,
  front: Point[],
  rear: Point[],
  low: number,
  steps: number,
  highGlass: number,
  name: string,
) {
  const face = curveFrom(front),
    backEdge = curveFrom(rear);
  const span = face.getLength();
  const bed = finish(groutColor);
  const glaze = new THREE.MeshPhysicalMaterial({
    color: 0x1b344e,
    roughness: 0.3,
    clearcoat: 0.58,
    clearcoatRoughness: 0.19,
  });
  const columns = Math.round(span / 0.1);
  const high = low + steps * course;
  const lower = [],
    upper = [];
  const breaks = [
    0,
    ...Array.from({ length: steps }, (_, i) => (i + 0.5) / steps),
    1,
  ];
  for (let row = 0; row < steps; row++) {
    const y = low + row * course;
    const length = breaks[steps - row]!;
    const path = sliceEdge(face, 0, length);
    const staff = sliceEdge(backEdge, 0, length);
    slab(group, [...path, ...staff.reverse()], y, y + course, bed);
    const stagger = (Math.round((low - tileStart) / course) + row) % 2;
    for (let j = 0; j < Math.ceil(length * columns + stagger / 2); j++) {
      const start = Math.max(0, (j - stagger / 2) / columns);
      const stop = Math.min(length, (j + 1 - stagger / 2) / columns);
      if ((stop - start) * span < 0.01) continue;
      const a = at(face, start),
        b = at(face, stop);
      const [x, z] = along(a, b, 0.5);
      const tile = block(
        group,
        glaze,
        Math.hypot(b[0] - a[0], b[1] - a[1]) - 0.004,
        course - 0.004,
        0.021,
        x,
        y + course / 2,
        z,
        0.0025,
      );
      tile.rotation.y = -Math.atan2(b[1] - a[1], b[0] - a[0]);
    }
  }
  for (let i = 0; i <= steps; i++) {
    const start = breaks[i]!,
      stop = breaks[i + 1]!;
    const path = sliceEdge(face, start, stop);
    const staff = sliceEdge(backEdge, start, stop);
    const height = high - i * course;
    slab(group, [...path, ...staff.reverse()], height, height + cap, walnut);

    for (const [x, z] of path) {
      lower.push([x, height + cap, z]);
      upper.push([x, highGlass, z]);
    }
  }
  const glazing = caseGlass.clone();
  glazing.opacity = 0.19;
  ribbon(group, upper, lower, glazing, name);
}
// Each tread widens toward the cake case. Leave the shallow end clear
// and keep the pastries behind the glass, clear of the next riser.
function displayOnSteps(group: THREE.Group, steps: number) {
  for (let step = 2; step < steps; step++) {
    const t = step / steps;
    const [frontX, z] = along(entry, shoulder, t);
    const [rearX] = along(points.rearStart, base, t);
    const width = frontX - rearX;
    const count = Math.floor((width - 0.04) / 0.092);
    const centre = (frontX + rearX) / 2;
    const half = count * 0.046;
    const y = cakeHeight + (steps - step) * course + cap;
    pastryTray(
      group,
      [centre - half, z],
      [centre + half, z],
      y,
      step % 2,
      count,
    );
  }
}
function steppedScreen(group: THREE.Group) {
  const bed = finish(groutColor);
  const top = BAKERY_FLOOR_PLANS["mukojima-fujii-102"].ceilingHeight;
  slab(group, zones[0]!, 0.002, tileStart, brass);
  slab(group, zones[0]!, tileStart, cakeHeight, bed);
  curvedFront(group, [entry, shoulder], tileStart, cakeHeight - tileStart);
  const steps = 8;
  displayOnSteps(group, steps);
  steppedBase(
    group,
    [entry, shoulder],
    [points.rearStart, base],
    cakeHeight,
    steps,
    top,
    "ceiling-glass",
  );
  // Only the exposed edge of the glass is visible from the case end.
  beam(
    group,
    [shoulder[0] - 0.005, shoulder[1]],
    [shoulder[0] + 0.005, shoulder[1]],
    (top + 1.19) / 2,
    top - 1.19,
    0.006,
    caseGlass,
  );
}

function part(
  parent: THREE.Group,
  shape: THREE.BufferGeometry,
  material: THREE.Material,
  x: number,
  y: number,
  z: number,
) {
  const mesh = new THREE.Mesh(shape, material);
  mesh.position.set(x, y, z);
  parent.add(mesh);
  return mesh;
}
// Scribe the base and final cushion to the wall without distorting the tables.
function fitBenchEnd(group: THREE.Group) {
  for (const panel of group.children) {
    if (
      !(panel instanceof THREE.Mesh) ||
      !(panel.geometry instanceof RoundedBoxGeometry)
    )
      continue;
    const vertices = panel.geometry.getAttribute("position");
    for (let i = 0; i < vertices.count; i++) {
      const x = vertices.getX(i);
      if (panel.position.x + x < benchLength / 2 - 0.09) continue;
      const depth =
        panel.position.z +
        vertices.getZ(i) * Math.cos(panel.rotation.x) +
        vertices.getY(i) * Math.sin(panel.rotation.x);
      vertices.setX(i, x + depth * benchEndSlope);
    }
    panel.geometry.computeVertexNormals();
  }
}

export function buildBanquette(
  pose: AppliancePose,
  brass: THREE.Material,
  frame: THREE.Material,
) {
  const group = new THREE.Group();
  group.name = "decor:decor-bench";
  group.userData.decorId = pose.id;
  group.position.set(pose.x, 0, pose.z);
  group.rotation.y = pose.rotY;
  const leather = finish(0x64242b, 0, 0.39);
  const welt = finish(0x38171b);
  const walnut = finish(0x553020, 0, 0.3);
  const oak = finish(0x906043);
  const porcelain = finish(0xfff7eb);
  const coffee = finish(0x442414);
  block(group, walnut, benchLength - 0.05, 0.095, 0.395, 0, 0.048, -0.239);
  block(group, oak, benchLength, 0.306, 0.464, 0, 0.232, -0.235, 0.012);
  block(group, walnut, benchLength, 0.475, 0.045, 0, 0.608, -0.459);
  block(group, brass, benchLength - 0.015, 0.015, 0.032, 0, 0.5, -0.429);
  for (const x of FUJII_SEATS) {
    block(
      group,
      leather,
      seatPitch - 0.008,
      0.32,
      0.072,
      x,
      0.69,
      -0.41,
      0.022,
    ).rotation.x = -0.07;
    block(
      group,
      welt,
      seatPitch - 0.013,
      0.012,
      0.058,
      x,
      0.539,
      -0.398,
      0.005,
    );
    block(
      group,
      walnut,
      0.01,
      0.27,
      0.009,
      x - seatPitch / 2 + 0.01,
      0.233,
      -0.002,
    );

    block(
      group,
      leather,
      seatPitch - 0.008,
      0.087,
      0.442,
      x,
      0.4305,
      FUJII_SEAT_Z,
      0.022,
    );
    block(group, welt, seatPitch - 0.023, 0.01, 0.434, x, 0.405, -0.191, 0.005);
    part(
      group,
      new THREE.CylinderGeometry(0.15, 0.165, 0.026, 40),
      frame,
      x,
      0.016,
      0.256,
    );
    part(
      group,
      new THREE.CylinderGeometry(0.031, 0.037, 0.68, 32),
      frame,
      x,
      0.359,
      0.256,
    );
    part(
      group,
      new THREE.CylinderGeometry(0.043, 0.043, 0.055, 32),
      brass,
      x,
      0.06,
      0.256,
    );
    block(group, walnut, 0.55, 0.038, 0.48, x, 0.711, 0.256, 0.015).name =
      "banquette-table";
    block(group, oak, 0.54, 0.007, 0.47, x, 0.693, 0.256, 0.003);
    part(
      group,
      new THREE.CylinderGeometry(0.104, 0.076, 0.014, 48),
      porcelain,
      x - 0.061,
      0.737,
      0.256,
    );
    part(
      group,
      new THREE.CylinderGeometry(0.063, 0.052, 0.012, 36),
      porcelain,
      x + 0.105,
      0.737,
      0.15,
    );
    part(
      group,
      new THREE.CylinderGeometry(0.041, 0.03, 0.068, 36),
      porcelain,
      x + 0.105,
      0.774,
      0.15,
    );
    part(
      group,
      new THREE.CylinderGeometry(0.036, 0.036, 0.002, 36),
      coffee,
      x + 0.105,
      0.809,
      0.15,
    );
    part(
      group,
      new THREE.TorusGeometry(0.02, 0.004, 10, 24),
      porcelain,
      x + 0.146,
      0.778,
      0.15,
    );
  }
  fitBenchEnd(group);
  return group;
}
function curvedBand(
  parent: THREE.Group,
  path: readonly (readonly [number, number])[],
  material: THREE.Material,
  inside: number,
  outside: number,
  base: number,
  height: number,
) {
  const polygon = buildMiteredRibbonPolygon(path, outside, inside);
  const mesh = new THREE.Mesh(extrudeFloorPolygon(polygon, height), material);
  mesh.position.y = base;
  parent.add(mesh);
}

// Two bypass tracks fit in the existing 93 mm between the jambs and counter edge.
async function slidingFridge(parent: THREE.Group, loader: GLTFLoader) {
  const { scene } = await loader.loadAsync(fridgeUrl);
  for (const id of ["rt_door_left", "rt_door_right"]) {
    const door = scene.getObjectByName(id);
    if (!door) throw new Error("Missing fridge front " + id);
    door.removeFromParent();
    door.traverse(disposeObject);
  }
  parent.add(scene);
  const steel = finish(0xb6c4c9, 0.54, 0.29);
  const edge = finish(0x52626a, 0.58, 0.35);
  const recess = finish(0x19272c, 0.16, 0.38);
  for (const y of [0.144, 0.739]) {
    block(parent, edge, 0.844, 0.022, 0.078, 0.131, y, 0.28, 0.003);
    for (const z of [0.26, 0.301]) {
      block(
        parent,
        steel,
        0.84,
        0.008,
        0.006,
        0.131,
        y < 0.4 ? y + 0.012 : y - 0.012,
        z,
      );
    }
  }
  for (const side of [-1, 1]) {
    const panel = new THREE.Group();
    panel.name = side < 0 ? "slider-left" : "slider-right";
    panel.position.set(0.131 + side * 0.202, 0.441, side < 0 ? 0.26 : 0.301);
    parent.add(panel);
    block(panel, edge, 0.43, 0.57, 0.033, 0, 0, 0, 0.005);
    block(panel, steel, 0.424, 0.562, 0.031, 0, 0, 0.003, 0.004);
    const x = side * 0.169;
    block(panel, edge, 0.038, 0.175, 0.003, x, 0.132, 0.019, 0.003);
    block(panel, recess, 0.026, 0.162, 0.002, x, 0.132, 0.021, 0.002);
    block(
      panel,
      steel,
      0.005,
      0.154,
      0.004,
      x + side * 0.01,
      0.132,
      0.021,
      0.002,
    );
  }
}

export function syncFridgeDoors(stations: ReadonlyMap<string, THREE.Group>) {
  for (const fridge of FUJII_FRIDGES) {
    const side = fridge.station === "stage" ? -1 : 1;
    const panel = stations
      .get(fridge.station)
      ?.getObjectByName(side < 0 ? "slider-left" : "slider-right");
    if (!panel) continue;
    const progress = floorPlanWorkspace.progress(fridge);
    panel.position.x = 0.131 + side * 0.202 * (1 - 2 * progress);
  }
}

export function prepLine(
  footprint: THREE.Group,
  parent: THREE.Group,
  scale: THREE.Group,
  hob: THREE.Group,
  pan: THREE.Group,
  mixer: THREE.Group,
  batter: THREE.Mesh,
) {
  const steel = new THREE.MeshStandardMaterial({
    color: 0xc1cbd0,
    roughness: 0.34,
    metalness: 0.58,
  });
  const edge = new THREE.MeshStandardMaterial({
    color: 0x64747d,
    roughness: 0.35,
    metalness: 0.52,
  });
  const bench = new THREE.Group();
  bench.name = "equipment-bench";
  footprint.add(bench);
  block(bench, steel, 0.69, 0.04, 0.648, -0.62, 0.83, 0.009);
  for (const x of [-0.925, -0.315]) {
    for (const z of [-0.258, 0.275]) {
      block(bench, steel, 0.032, 0.81, 0.032, x, 0.405, z);
      block(bench, edge, 0.04, 0.024, 0.04, x, 0.012, z);
    }
  }
  block(bench, steel, 0.63, 0.02, 0.55, -0.62, 0.16, 0.009);
  // Put the scale on an independent shelf over the sink end of the bench.
  const ledge = new THREE.Group();
  ledge.name = "scale-shelf";
  parent.add(ledge);
  block(ledge, steel, 0.37, 0.024, 0.36, 0.73, 1.228, -0.135);
  for (const x of [0.585, 0.875]) {
    block(ledge, edge, 0.02, 0.19, 0.018, x, 1.125, -0.308);
    block(ledge, edge, 0.018, 0.018, 0.294, x, 1.205, -0.165);
  }
  scale.name = "raised-scale";
  mixer.name = "prep-mixer";
  scale.position.set(0.73, 1.24, -0.135);
  mixer.position.set(-0.412, 0.85, 0.05);
  batter.position.set(-0.412, 0.938, 0.128);
  const heat = new THREE.Group();
  heat.name = "induction-station";
  heat.position.set(-0.715, 0, 0.045);
  heat.add(hob, pan);
  parent.add(scale, heat, mixer, batter);
}

function deckRack() {
  const rack = new THREE.Group();
  rack.name = "deck-tray-rack";
  const steel = finish(0xb7c6cc, 0.52, 0.32);
  const tray = finish(0x809096, 0.48, 0.38);
  const crumb = new THREE.MeshStandardMaterial({ color: 0xc27c39 });
  const crust = new THREE.MeshStandardMaterial({ color: 0xe2a955 });
  for (const x of [-0.167, 0.167]) {
    for (const z of [-0.216, 0.216])
      block(rack, steel, 0.016, 0.545, 0.018, x, 0.2725, z);
    for (const h of [0.044, 0.532])
      block(rack, steel, 0.015, 0.018, 0.45, x, h, 0);
  }
  for (const h of [0.044, 0.532])
    block(rack, steel, 0.35, 0.018, 0.016, 0, h, -0.216);
  for (let row = 0; row < 5; row++) {
    const h = 0.06 + row * 0.105;
    for (const side of [-1, 1])
      block(rack, steel, 0.029, 0.008, 0.423, side * 0.146, h, 0);
    if (row === 1 || row === 3) continue;
    block(rack, tray, 0.3, 0.01, 0.4, 0, h + 0.009, 0);
    for (const side of [-1, 1]) {
      block(rack, steel, 0.3, 0.015, 0.004, 0, h + 0.017, side * 0.198);
      block(rack, steel, 0.004, 0.015, 0.4, side * 0.148, h + 0.017, 0);
    }
    for (const x of [-0.09, 0, 0.09])
      for (const z of [-0.14, -0.045, 0.045, 0.14]) {
        block(rack, crumb, 0.069, 0.022, 0.043, x, h + 0.025, z);
        block(rack, crust, 0.058, 0.006, 0.035, x, h + 0.039, z);
      }
  }
  rack.position.y = 0.85;
  rack.position.z = 0.04;
  return rack;
}

export function buildFujiiTerrace() {
  const terrace = new THREE.Group();
  terrace.name = "fujii-terrace";
  // The local z axis follows the window. The local x axis faces the road.
  const angle = Math.atan2(0.74, 3.15);
  const offset = 0.46;
  const z = 1.87;
  terrace.rotation.y = -angle;
  terrace.position.set(
    2.14 - ((z - 0.45) * 0.74) / 3.15 + Math.cos(angle) * offset,
    -0.024,
    z + Math.sin(angle) * offset,
  );
  const navy = finish(0x18354e, 0, 0.36);
  const oak = finish(0x966040, 0, 0.54);
  const cream = finish(0xf4ebd8, 0, 0.34);
  const brass = new THREE.MeshStandardMaterial({
    color: 0xbb8755,
    metalness: 0.55,
  });
  const espresso = new THREE.MeshStandardMaterial({ color: 0x482617 });
  const tile = finish(0xe3d6bd, 0, 0.62);
  const table = new THREE.Group();
  terrace.add(table);
  terraceDisc(table, navy, 0.18, 0.022, 0, 0.011, 0);
  terraceDisc(table, navy, 0.029, 0.68, 0, 0.36, 0);
  terraceDisc(table, brass, 0.039, 0.038, 0, 0.055, 0);
  terraceDisc(table, navy, 0.271, 0.041, 0, 0.706, 0);
  terraceDisc(table, tile, 0.266, 0.012, 0, 0.731, 0);
  for (const side of [-1, 1]) {
    const chair = new THREE.Group();
    chair.position.z = side * 0.615;
    chair.rotation.y = side < 0 ? 0 : Math.PI;
    terrace.add(chair);
    for (const x of [-0.165, 0.165]) {
      for (const d of [-0.15, 0.15]) {
        terraceDisc(chair, navy, 0.014, 0.45, x, 0.225, d);
      }
      terraceDisc(chair, navy, 0.014, 0.385, x, 0.638, -0.18);
    }
    for (let i = -2; i <= 2; i++)
      block(chair, oak, 0.404, 0.035, 0.074, 0, 0.447, i * 0.081);
    for (let i = 0; i < 3; i++)
      block(chair, navy, 0.42, 0.055, 0.026, 0, 0.68 + i * 0.065, -0.19);
    terraceDisc(table, cream, 0.069, 0.009, side * 0.076, 0.742, side * 0.123);
    terraceDisc(table, cream, 0.044, 0.065, side * 0.076, 0.779, side * 0.123);
    terraceDisc(
      table,
      espresso,
      0.037,
      0.002,
      side * 0.076,
      0.812,
      side * 0.123,
    );
  }
  return terrace;
}
function terraceDisc(
  group: THREE.Group,
  material: THREE.Material,
  r: number,
  h: number,
  x: number,
  y: number,
  z: number,
) {
  part(group, new THREE.CylinderGeometry(r, r, h, 40), material, x, y, z);
}

export function syncFujiiOven(station: THREE.Group) {
  const oven = station.getObjectByName("sliding-deck-oven");
  const rack = station.getObjectByName("deck-tray-rack");
  if (!oven || !rack) return;
  const { offsetMm, showRack } = floorPlanWorkspace.getFujiiOptions();
  oven.position.x = offsetMm / 1000;
  const trays = station.getObjectByName("bake_preview_tray");
  if (trays) trays.position.x = oven.position.x;
  rack.position.x = offsetMm < 0 ? 0.4 : -0.4;
  rack.visible = showRack && Math.abs(offsetMm) >= 160;
}
