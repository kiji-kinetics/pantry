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
) {
  await slidingFridge(parent, loader);
  const top = finish(0xe6d5bd, 0, 0.23);
  block(parent, top, 1.21, 0.05, 0.648, 0, 0.825, 0.009, 0.006);
}
export function trayStand(parent: THREE.Group) {
  const steel = finish(0xbcc6c7, 0.68, 0.27);
  const dark = finish(0x404949, 0.5);
  block(parent, steel, 0.83, 0.045, 0.81, 0, 0.8275, 0, 0.006);
  for (const x of [-0.37, 0.37]) {
    for (const z of [-0.34, 0.34]) {
      block(parent, steel, 0.04, 0.79, 0.04, x, 0.42, z);
      block(parent, dark, 0.047, 0.038, 0.047, x, 0.019, z);
    }
    for (let n = 0; n < 8; n++) {
      block(parent, steel, 0.086, 0.015, 0.68, x * 0.91, 0.14 + n * 0.082, 0);
    }
  }
  for (const y of [0.16, 0.242, 0.324, 0.652]) {
    block(parent, steel, 0.67, 0.022, 0.64, 0, y, 0, 0.006);
    block(parent, dark, 0.636, 0.004, 0.6, 0, y + 0.011, 0);
  }
}
function tiledFront(
  parent: THREE.Group,
  width: number,
  height: number,
  centerX: number,
  baseY: number,
  front: number,
  material: THREE.Material,
) {
  const count = Math.round(width / 0.048);
  const step = width / count;
  const tile = new THREE.InstancedMesh(
    new RoundedBoxGeometry(step - 0.0028, height, 0.021, 2, 0.004),
    material,
    count,
  );
  for (let i = 0; i < count; i++) {
    tile.setMatrixAt(
      i,
      new THREE.Matrix4().makeTranslation(
        centerX - width / 2 + step * (i + 0.5),
        baseY + height / 2,
        front,
      ),
    );
  }
  parent.add(tile);
}
// Two courses run continuously from the pastry shelf around the kitchen.
const shelfHeight = 0.551;
function tiledBase(parent: THREE.Group, width: number, depth: number) {
  const tile = finish(0x2d5057, 0, 0.25);
  const grout = finish(0x193638);
  const brass = finish(0xbd8c50, 0.53, 0.31);
  const front = -depth / 2 - 0.0075;
  block(parent, brass, width, 0.088, depth - 0.01, 0, 0.044, 0);
  block(parent, grout, width, 0.45, depth, 0, 0.302, 0);
  for (const base of [0.08, 0.305]) {
    tiledFront(parent, width, 0.218, 0, base, front, tile);
  }
  return { tile, grout, brass, front };
}

function pastryCase(parent: THREE.Group) {
  const glass = new THREE.MeshPhysicalMaterial({
    color: 0xcde8ed,
    transparent: true,
    opacity: 0.055,
    depthWrite: false,
    roughness: 0.07,
    side: THREE.DoubleSide,
  });
  const bronze = finish(0xb48858, 0.55, 0.27);
  const oak = finish(0x8b5031);
  const tray = finish(0x55372c);
  const pastry = [
    finish(0xd18537),
    finish(0x8b4221),
    finish(0xe3ab57),
  ] as const;
  const led = new THREE.MeshBasicMaterial({ color: 0xffe6af });
  block(parent, oak, 1.04, 0.03, 0.64, 0.654, shelfHeight - 0.015, 0);
  block(parent, glass, 1.04, 0.562, 0.009, 0.654, 0.831, -0.314);
  block(parent, glass, 1.04, 0.012, 0.643, 0.654, 1.116, 0);
  for (const x of [0.14, 1.166]) {
    block(parent, glass, 0.009, 0.56, 0.635, x, 0.831, 0);
    for (const z of [-0.314, 0.314])
      block(parent, bronze, 0.012, 0.567, 0.012, x, 0.831, z);
  }
  for (const y of [0.818, 1.104]) {
    block(parent, bronze, 1.04, 0.014, 0.014, 0.654, y, -0.313);
    block(parent, led, 1.01, 0.006, 0.009, 0.654, y - 0.008, -0.298);
    if (y < 1) block(parent, glass, 1.015, 0.01, 0.568, 0.654, y, 0);
  }
  const light = new THREE.PointLight(0xffe6ad, 0.32, 2.2, 2);
  light.name = "vitrine-display-light";
  light.position.set(0.65, 1.08, 0);
  parent.add(light);
  let pieceIndex = 0;
  for (const level of [0.565, 0.837]) {
    for (let t = 0; t < 3; t++) {
      const x = 0.325 + t * 0.324;
      block(parent, tray, 0.303, 0.018, 0.45, x, level, -0.035, 0.006);
      for (let row = 0; row < 4; row++) {
        for (const dx of [-0.068, 0.068]) {
          const piece = new THREE.Group();
          piece.userData.vitrineLooseIndex = pieceIndex++;
          parent.add(piece);
          const z = -0.196 + row * 0.106;
          const crust = pastry[(t + row) % 3]!;
          if (t === 1) {
            const cake = new THREE.Mesh(
              new THREE.CylinderGeometry(0.043, 0.035, 0.053, 14),
              crust,
            );
            cake.position.set(x + dx, level + 0.035, z);
            piece.add(cake);
            const cap = new THREE.Mesh(
              new THREE.SphereGeometry(0.04, 16, 10),
              pastry[1],
            );
            cap.scale.y = 0.6;
            cap.position.set(x + dx, level + 0.06, z);
            piece.add(cap);
          } else {
            block(
              piece,
              crust,
              0.112,
              0.032,
              0.075,
              x + dx,
              level + 0.026,
              z,
              0.012,
            );
            block(
              piece,
              pastry[t]!,
              0.096,
              0.017,
              0.058,
              x + dx,
              level + 0.043,
              z,
              0.008,
            );
          }
        }
      }
    }
  }
}
export async function serviceCounter(
  parent: THREE.Group,
  loader: GLTFLoader,
  df64Url: string,
  squareRegisterUrl: string,
) {
  const { tile, grout, brass, front } = tiledBase(parent, 2.35, 0.613);
  const stone = finish(0xeee3cb, 0, 0.25);
  const timber = finish(0x845336);
  block(parent, grout, 1.31, 0.335, 0.619, -0.52, 0.693, 0);
  tiledFront(parent, 1.31, 0.32, -0.52, 0.532, front, tile);
  block(parent, stone, 1.33, 0.045, 0.68, -0.53, 0.8775, 0, 0.009);
  for (const x of [-1.172, 1.172]) {
    const h = x < 0 ? 0.78 : 0.45;
    block(parent, timber, 0.022, h, 0.63, x, 0.08 + h / 2, 0);
  }
  for (const x of [-0.95, -0.53, -0.11, 0.38, 0.9]) {
    block(parent, timber, 0.39, 0.416, 0.018, x, 0.306, 0.313);
    block(parent, brass, 0.16, 0.012, 0.02, x, 0.475, 0.332);
  }
  const display = new THREE.Group();
  display.name = "decor:decor-vitrine";
  pastryCase(display);
  parent.add(display);
  await Promise.all([
    appliance(parent, loader, primaUrl, -0.645, 0.9, -0.041),
    appliance(parent, loader, df64Url, -1.004, 0.9, 0.025),
    appliance(parent, loader, squareRegisterUrl, -0.145, 0.9, -0.082),
  ]);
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
  block(group, walnut, 2.35, 0.095, 0.395, 0, 0.048, -0.239);
  block(group, oak, 2.39, 0.306, 0.464, 0, 0.232, -0.235, 0.012);
  block(group, walnut, 2.39, 0.475, 0.045, 0, 0.608, -0.459);
  block(group, brass, 2.385, 0.015, 0.032, 0, 0.5, -0.429);
  for (let i = 0; i < 6; i++) {
    const center = (i - 2.5) * 0.399;
    block(
      group,
      leather,
      0.396,
      0.32,
      0.072,
      center,
      0.69,
      -0.41,
      0.022,
    ).rotation.x = -0.07;
    block(group, welt, 0.395, 0.012, 0.058, center, 0.539, -0.398, 0.005);
    block(group, walnut, 0.01, 0.27, 0.009, center - 0.192, 0.233, -0.002);
  }
  for (const x of FUJII_SEATS) {
    block(group, leather, 0.792, 0.087, 0.442, x, 0.4305, FUJII_SEAT_Z, 0.022);
    block(group, welt, 0.777, 0.01, 0.434, x, 0.405, -0.191, 0.005);
    part(
      group,
      new THREE.CylinderGeometry(0.163, 0.175, 0.026, 40),
      frame,
      x,
      0.016,
      0.243,
    );
    part(
      group,
      new THREE.CylinderGeometry(0.031, 0.037, 0.68, 32),
      frame,
      x,
      0.359,
      0.243,
    );
    part(
      group,
      new THREE.CylinderGeometry(0.043, 0.043, 0.055, 32),
      brass,
      x,
      0.06,
      0.243,
    );
    block(group, walnut, 0.588, 0.038, 0.456, x, 0.711, 0.236, 0.015).name =
      "banquette-table";
    block(group, oak, 0.578, 0.007, 0.446, x, 0.693, 0.236, 0.003);
    part(
      group,
      new THREE.CylinderGeometry(0.104, 0.076, 0.014, 48),
      porcelain,
      x - 0.062,
      0.737,
      0.225,
    );
    part(
      group,
      new THREE.CylinderGeometry(0.063, 0.052, 0.012, 36),
      porcelain,
      x + 0.16,
      0.737,
      0.17,
    );
    part(
      group,
      new THREE.CylinderGeometry(0.041, 0.03, 0.068, 36),
      porcelain,
      x + 0.16,
      0.774,
      0.17,
    );
    part(
      group,
      new THREE.CylinderGeometry(0.036, 0.036, 0.002, 36),
      coffee,
      x + 0.16,
      0.809,
      0.17,
    );
    part(
      group,
      new THREE.TorusGeometry(0.02, 0.004, 10, 24),
      porcelain,
      x + 0.201,
      0.778,
      0.17,
    );
  }
  return group;
}

export function fitGlass(
  group: THREE.Group,
  length: number,
  height: number,
  frame: THREE.Material,
) {
  const { brass } = tiledBase(group, length, 0.042);
  block(
    group,
    finish(0x8b5031),
    length,
    0.03,
    0.076,
    0,
    shelfHeight - 0.015,
    -0.008,
  );
  const glazing = new THREE.MeshPhysicalMaterial({
    color: 0x8acbd2,
    transparent: true,
    opacity: 0.16,
    metalness: 0,
    roughness: 0.09,
    side: THREE.DoubleSide,
    depthWrite: false,
    reflectivity: 0.65,
  });
  const rise = height - shelfHeight;
  const centerY = shelfHeight + rise / 2;
  block(
    group,
    glazing,
    length - 0.018,
    rise - 0.024,
    0.012,
    0,
    centerY,
    0,
  ).name = "kitchen-glazing";
  for (const end of [-1, 1]) {
    const x = (end * (length - 0.018)) / 2;
    block(group, frame, 0.018, rise, 0.026, x, centerY, 0);
    block(group, brass, 0.018, shelfHeight, 0.079, x, shelfHeight / 2, -0.008);
  }
  block(group, brass, length, 0.016, 0.024, 0, shelfHeight + 0.008, 0);
  block(group, brass, length, 0.016, 0.024, 0, height - 0.008, 0);
  block(group, brass, length, 0.012, 0.013, 0, 1.09, 0);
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
