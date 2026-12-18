import * as THREE from "three";
import type { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import {
  FUJII_SEATS,
  FUJII_SEAT_HEIGHT,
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
  await appliance(parent, loader, fridgeUrl, 0, 0, 0);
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
  block(parent, oak, 1.04, 0.03, 0.64, 0.654, 0.536, 0);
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
  const tile = finish(0x2d5057, 0, 0.25);
  const grout = finish(0x193638);
  const brass = finish(0xbd8c50, 0.53, 0.31);
  const stone = finish(0xeee3cb, 0, 0.25);
  const timber = finish(0x845336);
  block(parent, brass, 2.31, 0.088, 0.58, 0, 0.044, 0);
  block(parent, grout, 2.35, 0.45, 0.613, 0, 0.302, 0);
  block(parent, grout, 1.31, 0.335, 0.619, -0.52, 0.693, 0);
  for (const base of [0.08, 0.305])
    tiledFront(parent, 2.35, 0.218, 0, base, -0.314, tile);
  tiledFront(parent, 1.31, 0.32, -0.52, 0.532, -0.314, tile);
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
export function buildWindowBar(
  pose: AppliancePose,
  wood: THREE.Material,
  brass: THREE.Material,
  frame: THREE.Material,
) {
  const group = new THREE.Group();
  group.position.set(pose.x, 0, pose.z);
  group.rotation.y = pose.rotY;
  group.name = "decor:decor-bench";
  group.userData.decorId = pose.id;
  const leather = new THREE.MeshStandardMaterial({
    color: 0xb05c32,
    roughness: 0.55,
  });
  const porcelain = new THREE.MeshStandardMaterial({
    color: 0xfff7e4,
    roughness: 0.24,
  });
  const coffee = new THREE.MeshStandardMaterial({ color: 0x532712 });
  part(
    group,
    new RoundedBoxGeometry(2.4, 0.05, 0.45, 3, 0.009),
    wood,
    0,
    0.895,
    -0.2,
  );
  part(group, new THREE.BoxGeometry(2.39, 0.012, 0.434), brass, 0, 0.866, -0.2);
  for (const x of [-1.13, 1.13]) {
    part(
      group,
      new RoundedBoxGeometry(0.045, 0.86, 0.406, 2, 0.006),
      wood,
      x,
      0.43,
      -0.2,
    );
  }
  const rail = part(
    group,
    new THREE.CylinderGeometry(0.015, 0.015, 2.25, 20),
    brass,
    0,
    0.21,
    -0.04,
  );
  rail.rotation.z = Math.PI / 2;
  for (const x of FUJII_SEATS) {
    const stool = new THREE.Group();
    stool.name = "Window stool " + x;
    stool.position.set(x, 0, FUJII_SEAT_Z);
    group.add(stool);
    part(
      stool,
      new THREE.CylinderGeometry(0.16, 0.155, 0.055, 48),
      leather,
      0,
      FUJII_SEAT_HEIGHT - 0.0275,
      0,
    );
    part(
      stool,
      new THREE.CylinderGeometry(0.156, 0.146, 0.028, 48),
      wood,
      0,
      0.588,
      0,
    );
    part(
      stool,
      new THREE.CylinderGeometry(0.146, 0.146, 0.009, 48),
      brass,
      0,
      0.57,
      0,
    );
    for (const dx of [-1, 1])
      for (const dz of [-1, 1]) {
        const leg = part(
          stool,
          new THREE.CylinderGeometry(0.018, 0.013, 0.58, 14),
          frame,
          0.095 * dx,
          0.29,
          0.095 * dz,
        );
        leg.rotation.z = dx * 0.095;
        leg.rotation.x = -dz * 0.095;
      }
    part(
      stool,
      new THREE.TorusGeometry(0.15, 0.009, 12, 48),
      brass,
      0,
      0.195,
      0,
    ).rotation.x = Math.PI / 2;
    part(
      group,
      new THREE.CylinderGeometry(0.115, 0.085, 0.014, 48),
      porcelain,
      x,
      0.928,
      -0.174,
    );
    part(
      group,
      new THREE.CylinderGeometry(0.071, 0.058, 0.013, 36),
      porcelain,
      x + 0.208,
      0.928,
      -0.252,
    );
    part(
      group,
      new THREE.CylinderGeometry(0.045, 0.032, 0.069, 36),
      porcelain,
      x + 0.208,
      0.967,
      -0.252,
    );
    part(
      group,
      new THREE.CylinderGeometry(0.039, 0.039, 0.002, 36),
      coffee,
      x + 0.208,
      1.002,
      -0.252,
    );
    part(
      group,
      new THREE.TorusGeometry(0.021, 0.005, 10, 24),
      porcelain,
      x + 0.25,
      0.97,
      -0.252,
    );
  }
  return group;
}
