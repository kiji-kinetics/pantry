import * as THREE from "three";
import {
  batchStaticBoxes,
  block,
  cylinder,
  finish,
  slab,
} from "./furniture-parts";
import { mountRegister } from "./floor-plan-fixtures";

type Point = [number, number];
const left = -2.46;
const split = -1.48;
const join = -0.74;
const depth = 0.36;
// Two low rows keep the register within reach on its independent support.
const caseHeight = 0.37;
const shelfHeight = 0.19;

// Follow the quadratic bend in the oak top. Offset each point along its
// normal so that the frame stays 40 mm inside the curve, including the turn.
export function counterOutline(
  x: number,
  z: number,
  inset: number,
  start: number,
  stop = z - depth / 2,
): Point[] {
  const points: Point[] = [[start, z + 0.22 - inset]];
  for (let i = 0; i <= 40; i++) {
    const t = i / 40;
    const normal = Math.hypot(t, 1 - t);
    points.push([
      x - 0.13 + 0.35 * (2 * t - t * t) - (inset * t) / normal,
      z + 0.22 - 0.35 * t * t - (inset * (1 - t)) / normal,
    ]);
  }
  points.push([x + 0.22 - inset, stop]);
  return points;
}

function casePanel(
  group: THREE.Group,
  material: THREE.Material,
  x: number,
  z: number,
  inset: number,
  y: number,
  thickness: number,
) {
  const edge = counterOutline(x, z, inset, left);
  edge.push([left, z - depth / 2]);
  slab(group, edge, y, y + thickness, material);
}

function caseBand(
  group: THREE.Group,
  material: THREE.Material,
  x: number,
  z: number,
  inset: number,
  y: number,
  width: number,
  height: number,
) {
  const outside = counterOutline(x, z, inset, left);
  const inside = counterOutline(x, z, inset + width, left);
  slab(group, [...outside, ...inside.reverse()], y, y + height, material);
}

function pastries(
  group: THREE.Group,
  x: number,
  z: number,
  dark: THREE.Material,
  stone: THREE.Material,
  brass: THREE.Material,
  level: "lower" | "upper",
) {
  const sponge = finish(0xd58b35);
  const chocolate = finish(0x51291c);
  const cream = finish(0xfff3d9);
  const berry = finish(0xb52340, 0, 0.28);
  const fruit = new THREE.SphereGeometry(0.012, 12, 8);
  const upper = level === "upper";
  const shelf = upper ? shelfHeight + 0.017 : 0.036;
  const pistachio = finish(0x9caf60);
  for (const centre of [-2.22, -1.735, -1.3, -0.925, -0.43]) {
    const rounded = centre > join;
    const width = centre > split && !rounded ? 0.33 : 0.427;
    if (rounded) {
      const tray = counterOutline(x, z, 0.084, join + 0.04);
      tray.pop();
      tray.push([x + 0.136, z - 0.14], [join + 0.04, z - 0.14]);
      slab(group, tray, shelf - 0.0075, shelf + 0.0075, dark);
    } else block(group, dark, width, 0.015, 0.279, centre, shelf, z);
    for (const offset of [-0.064, 0.064]) {
      const last = rounded && offset < 0 ? 2 : 1;
      for (let col = -1; col <= last; col++) {
        const cx = rounded ? -0.47 + col * 0.134 : centre + col * width * 0.307;
        const cz = z + offset;
        if (upper || centre < split) {
          const pastryWidth = width < 0.4 ? 0.088 : 0.107;
          block(
            group,
            upper && centre > join ? chocolate : sponge,
            pastryWidth,
            0.044,
            0.081,
            cx,
            shelf + 0.03,
            cz,
            0.012,
          );
          block(
            group,
            upper ? pistachio : chocolate,
            0.078,
            0.008,
            0.034,
            cx,
            shelf + 0.053,
            cz,
            0.003,
          );
        } else {
          cylinder(group, sponge, 0.045, 0.012, cx, shelf + 0.014, cz);
          cylinder(
            group,
            centre < -1.1 ? cream : chocolate,
            0.043,
            0.054,
            cx,
            shelf + 0.046,
            cz,
          );
          cylinder(
            group,
            rounded ? sponge : cream,
            0.042,
            0.009,
            cx,
            shelf + 0.078,
            cz,
          );
          for (const side of [-1, 1]) {
            const raspberry = new THREE.Mesh(fruit, berry);
            raspberry.position.set(
              cx + side * 0.011,
              shelf + 0.092,
              cz + side * 0.005,
            );
            raspberry.scale.y = 1.18;
            group.add(raspberry);
          }
          const leaf = block(
            group,
            pistachio,
            0.025,
            0.003,
            0.012,
            cx,
            shelf + 0.099,
            cz - 0.014,
          );
          leaf.rotation.z = 0.6;
        }
      }
    }
    block(group, stone, 0.094, 0.031, 0.004, centre, shelf + 0.017, z + 0.152);
    block(group, brass, 0.062, 0.004, 0.002, centre, shelf + 0.018, z + 0.155);
  }
}

export function dukeDisplay(x: number, z: number, height: number) {
  const group = new THREE.Group();
  group.name = "duke-display";
  group.position.y = height;
  const brass = finish(0xa98751, 0.52, 0.29);
  const stone = finish(0xf3eadb, 0, 0.32);
  const dark = finish(0x302b27);
  const glass = new THREE.MeshPhysicalMaterial({
    color: 0xc8ebed,
    transparent: true,
    opacity: 0.065,
    roughness: 0.03,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const light = new THREE.MeshStandardMaterial({
    color: 0xfff5df,
    emissive: 0xffd687,
    emissiveIntensity: 1.4,
  });
  const near = z - depth / 2;
  const far = z + depth / 2;
  casePanel(group, dark, x, z, 0.054, 0, 0.006);
  casePanel(group, brass, x, z, 0.04, 0.006, 0.012);
  casePanel(group, stone, x, z, 0.048, 0.018, 0.009);
  caseBand(group, glass, x, z, 0.042, 0.027, 0.007, caseHeight - 0.039);
  casePanel(group, glass, x, z, 0.052, shelfHeight, 0.009);
  caseBand(group, brass, x, z, 0.048, shelfHeight, 0.007, 0.009);
  caseBand(group, light, x, z, 0.055, shelfHeight - 0.004, 0.005, 0.004);
  casePanel(group, glass, x, z, 0.047, caseHeight - 0.013, 0.008);
  caseBand(group, brass, x, z, 0.04, caseHeight - 0.012, 0.012, 0.012);
  caseBand(group, light, x, z, 0.048, caseHeight - 0.016, 0.005, 0.004);
  const right = x + 0.174;
  block(
    group,
    brass,
    right - left,
    0.012,
    0.012,
    (right + left) / 2,
    caseHeight - 0.006,
    near + 0.006,
  );
  const postHeight = caseHeight - 0.015;
  const postY = caseHeight - postHeight / 2;
  block(group, brass, 0.012, postHeight, 0.012, right, postY, near + 0.006);
  for (const post of [left + 0.005, split, join]) {
    block(
      group,
      glass,
      0.006,
      caseHeight - 0.039,
      depth - 0.014,
      post,
      postY,
      z,
    );
    for (const side of [near + 0.006, far - 0.006])
      block(group, brass, 0.011, postHeight, 0.012, post, postY, side);
    block(group, brass, 0.012, 0.012, depth, post, caseHeight - 0.006, z);
  }
  pastries(group, x, z, dark, stone, brass, "lower");
  pastries(group, x, z, dark, stone, brass, "upper");
  // Two rails carry the POS between the uprights above the glass.
  const registerX = (split + join) / 2;
  for (const side of [near + 0.031, far - 0.031]) {
    block(
      group,
      brass,
      join - split + 0.012,
      0.015,
      0.038,
      registerX,
      caseHeight + 0.0075,
      side,
    );
  }
  block(group, dark, 0.364, 0.01, 0.334, registerX, caseHeight + 0.02, z);
  batchStaticBoxes(group);
  const stand = new THREE.Group();
  stand.position.set(registerX, caseHeight + 0.025, z);
  stand.rotation.y = Math.PI;
  group.add(stand);
  mountRegister(stand);
  return group;
}
