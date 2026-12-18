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

export function dukeDining(
  pose: AppliancePose,
  metal: THREE.Material,
  wood: THREE.Material,
) {
  const group = new THREE.Group();
  group.name = "decor:decor-bench";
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
    block(group, wood, 0.84, 0.055, 0.78, x, 0.725, -0.08, 0.016);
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

export function dukeCounter(
  spec: BakeryFloorPlanSpec,
  seats: boolean,
  wood: THREE.Material,
) {
  const group = new THREE.Group();
  group.name = "duke-counter";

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
      chair(group, wood, x + 0.46, back + offset, Math.PI / 2, 0.67);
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
  const frame = finish(0x334d47, 0.32);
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
  const brass = finish(0xb68a50, 0.55, 0.32);
  const steel = finish(0xb5babb, 0.45, 0.38);
  block(group, steel, 0.024, 1.0, 2.56, -2.502, 1.32, -0.78);
  block(group, steel, 1.83, 1.3, 0.026, -1.5, 1.5, -3.175);
  for (let panel = 0; panel < 5; panel++) {
    const centre = -1.8 + 0.51 * panel;
    block(group, wood, 0.37, 0.62, 0.506, -2.31, 2.03, centre, 0.009);
    block(group, brass, 0.018, 0.024, 0.145, -2.115, 1.79, centre);
  }
  const strip = new THREE.MeshStandardMaterial({
    color: 0xffefcd,
    emissive: 0xffcb7d,
    emissiveIntensity: 0.65,
  });
  block(group, strip, 0.03, 0.014, 2.5, -2.16, 1.716, -0.78);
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
  block(group, plaster, 0.14, 0.25, 3.14, 2.575, 2.525, 0.53);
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
