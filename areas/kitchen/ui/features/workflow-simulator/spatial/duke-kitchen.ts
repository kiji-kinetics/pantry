import {
  APPLIANCE_FOOTPRINTS,
  DEFAULT_ROOM_APPLIANCE_LAYOUTS,
} from "@kiji-kinetics/production-simulation/floor/appliance-catalogue";
import * as THREE from "three";
import { batchStaticBoxes, block, cylinder, finish } from "./furniture-parts";
import type { FloorPlanTextures } from "./floor-plan-materials";

function paintFinish(
  kind: "wood" | "steel",
  ctx: CanvasRenderingContext2D,
  size: number,
) {
  const width = size,
    height = size;
  const grad = ctx.createLinearGradient(0, 0, 0, height);
  const stops: [number, string][] =
    kind === "wood"
      ? [
          [0, "#857764"],
          [0.048, "#bbab91"],
          [0.39, "#d9ceb2"],
          [0.92, "#c9bda6"],
          [1, "#a49a82"],
        ]
      : [
          [0, "#d6d9da"],
          [0.23, "#f2f3f3"],
          [0.65, "#e4e7e8"],
          [1, "#cdd1d3"],
        ];
  for (const [p, c] of stops) grad.addColorStop(p, c);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, width, height);
  for (let i = 0; i < 4500; i++) {
    ctx.fillStyle =
      Math.sin(i * 7.13) > 0 ? "rgba(56,20,3,.039)" : "rgba(255,227,200,.04)";
    if (kind === "wood")
      ctx.fillRect(
        (i * 211) % width,
        ((i * 673) % height) - 230,
        1 + (i % 4) * 0.21,
        50 + ((i * 17) % 760),
      );
    else
      ctx.fillRect(
        ((i * 211) % width) - width * 0.35,
        (i * 673) % height,
        width * 0.48,
        0.57,
      );
  }
  if (kind === "wood") {
    for (let j = 0; j < 38; j++)
      for (let i = 0; i < 38; i++) {
        const x = ((i + 0.5) * width) / 38,
          y = ((j + 0.5) * height) / 38;
        ctx.fillStyle = "rgba(255,214,164,.26)";
        ctx.beginPath();
        ctx.arc(x, y + 1.15, 1.79, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = "rgba(41,15,4,.64)";
        ctx.beginPath();
        ctx.arc(x, y, 1.85, 0, Math.PI * 2);
        ctx.fill();
      }
  }
}
function vessel(
  group: THREE.Group,
  x: number,
  y: number,
  z: number,
  top: number,
  bottom: number,
  height: number,
  material: THREE.Material,
) {
  const cup = new THREE.Mesh(
    new THREE.CylinderGeometry(top, bottom, height, 28, 1, true),
    material,
  );
  cup.position.set(x, y + height / 2, z);
  group.add(cup);
  const rim = new THREE.Mesh(
    new THREE.TorusGeometry(top, 0.0024, 6, 28),
    material,
  );
  rim.rotation.x = Math.PI / 2;
  rim.position.set(x, y + height, z);
  group.add(rim);
}

function plates(
  group: THREE.Group,
  material: THREE.Material,
  x: number,
  z: number,
  count: number,
  radius: number,
) {
  for (let i = 0; i < count; i++) {
    const y = 1.412 + 0.018 * i;
    vessel(group, x, y, z, radius, radius * 0.73, 0.018, material);
    cylinder(group, material, radius * 0.91, 0.005, x, y + 0.014, z);
  }
}

const oven = DEFAULT_ROOM_APPLIANCE_LAYOUTS["nihonbashi-duke-scala"].bake;
const hoodWidth = 2 * APPLIANCE_FOOTPRINTS.bake.halfWidth;
const cabinetGap = 0.004;
const cabinetTop = 2.451;
const railCentre = 1.742;
const railHeight = 0.045;
const railBottom = railCentre - railHeight / 2;
const infillTop = 2.12;
const hoodBottom = railBottom + 0.18;

export function dukeSteel(textures: FloorPlanTextures) {
  const splashMap = textures.create(
    "duke-steel",
    1,
    1,
    1,
    paintFinish.bind(null, "steel"),
  );
  return new THREE.MeshStandardMaterial({
    map: splashMap,
    color: 0xc4cacc,
    roughness: 0.46,
    metalness: 0.4,
  });
}

function warmStrip() {
  return new THREE.MeshStandardMaterial({
    color: 0xffedce,
    emissive: 0xffc478,
    emissiveIntensity: 1.8,
  });
}

// A soft wash on the steel keeps the strip continuous between task lights.
function wallWash(
  group: THREE.Group,
  length: number,
  x: number,
  z: number,
  yaw: number,
) {
  const geometry = new THREE.PlaneGeometry(length, 0.24, 1, 4);
  const colors = [];
  for (const opacity of [0.42, 0.2, 0.075, 0.02, 0]) {
    for (let i = 0; i < 2; i++) colors.push(1, 0.46, 0.11, opacity);
  }
  geometry.setAttribute("color", new THREE.Float32BufferAttribute(colors, 4));
  const wash = new THREE.Mesh(
    geometry,
    new THREE.MeshBasicMaterial({
      transparent: true,
      depthWrite: false,
      vertexColors: true,
      blending: THREE.AdditiveBlending,
    }),
  );
  wash.name = "duke-led-wash";
  wash.position.set(x, railBottom - 0.12, z);
  wash.rotation.y = yaw;
  group.add(wash);
}

export function fitDukeHood(
  hood: THREE.Group,
  ceiling: number,
  steel: THREE.Material,
) {
  const top = cabinetTop - hood.position.y;
  const bottom = hoodBottom - hood.position.y;
  const dark = finish(0x354049, 0.45);
  const fit = block.bind(null, hood);
  // Keep the filter bank above the oven envelope. Only the fascia and
  // the two side returns descend below the filters.
  const faceHeight = top - bottom;
  const centre = (top + bottom) / 2;
  const returnWidth = 0.036;
  const filterWidth = hoodWidth - 0.18;
  fit(steel, hoodWidth - 2 * returnWidth, top, 0.953, 0, top / 2, -0.0125);
  fit(steel, hoodWidth, faceHeight, 0.072, 0, centre, 0.5, 0.005).name =
    "duke-hood-face";
  for (const side of [-1, 1]) {
    fit(
      steel,
      returnWidth,
      faceHeight,
      0.953,
      (side * (hoodWidth - returnWidth)) / 2,
      centre,
      -0.0125,
    );
  }
  fit(steel, hoodWidth, railHeight, 0.009, 0, bottom + railHeight / 2, 0.54);
  fit(dark, filterWidth, 0.008, 0.62, 0, -0.004, -0.08);
  for (let i = -6; i <= 6; i++) {
    fit(steel, filterWidth - 0.02, 0.01, 0.028, 0, -0.012, -0.08 + i * 0.046);
  }
  fit(warmStrip(), hoodWidth - 0.06, 0.008, 0.026, 0, bottom, 0.486);
  const task = new THREE.PointLight(0xffefcd, 0.26, 1.6, 2);
  task.name = "hood-task-light";
  task.position.set(0, bottom - 0.03, 0.47);
  hood.add(task);
  const rise = ceiling - cabinetTop;
  cylinder(hood, steel, 0.18, rise, 0, top + rise / 2, -0.16);
  for (const y of [top + 0.009, top + rise - 0.009]) {
    cylinder(hood, dark, 0.19, 0.018, 0, y, -0.16);
  }
  batchStaticBoxes(hood);
}

export function dukeKitchen(
  textures: FloorPlanTextures,
  wood: THREE.Material,
  brushed: THREE.Material,
) {
  const group = new THREE.Group();
  group.name = "duke-kitchen";
  const fit = block.bind(null, group);
  const round = cylinder.bind(null, group);
  const cabinetMap = textures.create(
    "duke-ivory",
    1,
    1,
    1,
    paintFinish.bind(null, "wood"),
  );
  const cabinet = new THREE.MeshStandardMaterial({
    map: cabinetMap,
    roughness: 0.5,
    color: 0xf8f9f1,
  });
  const inox = finish(0xa8b2b9, 0.66, 0.29),
    lip = finish(0xe0e6e8, 0.38, 0.22);
  const shadow = finish(0x544e3c),
    bracket = finish(0x485260, 0.52, 0.3);
  const porcelain = finish(0xfbf8ec, 0.03, 0.24),
    ivory = finish(0xfff7eb);
  const strip = warmStrip();
  const clear = new THREE.MeshPhysicalMaterial({
    color: 0xc9e8f9,
    transparent: true,
    opacity: 0.27,
    roughness: 0.11,
    metalness: 0.06,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  // The fixed cupboards flank the hood at the default oven position.
  const cornerZ = -3.169;
  const cornerX = -2.473;
  const rearEnd = 0.015;
  const leftEdge = oven.x - hoodWidth / 2 - cabinetGap;
  const rearCabinetStart = oven.x + hoodWidth / 2 + cabinetGap;
  const rearWidth = rearEnd - rearCabinetStart;
  const rearCentre = (rearCabinetStart + rearEnd) / 2;
  const start = -2.06,
    end = 0.808,
    total = end - start,
    midZ = (start + end) / 2;
  const sideLength = end - cornerZ;
  const sideZ = (cornerZ + end) / 2;
  const sideDepth = leftEdge - cornerX;
  const sideX = (leftEdge + cornerX) / 2;
  const doorThickness = 0.023;
  const doorX = leftEdge - doorThickness / 2;
  fit(
    shadow,
    sideDepth - doorThickness,
    0.697,
    sideLength,
    sideX - doorThickness / 2,
    cabinetTop - 0.697 / 2,
    sideZ,
  ).name = "duke-upper-cabinets";
  // Both sheets meet at the same inside corner and share one grain height.
  const splashBottom = 0.71;
  const splashHeight = railBottom - splashBottom;
  const splashY = splashBottom + splashHeight / 2;
  fit(
    brushed,
    0.034,
    splashHeight,
    end - cornerZ,
    cornerX - 0.017,
    splashY,
    (cornerZ + end) / 2,
  ).name = "duke-backsplash";
  fit(
    brushed,
    rearEnd - cornerX,
    splashHeight,
    0.024,
    (rearEnd + cornerX) / 2,
    splashY,
    cornerZ - 0.012,
  ).name = "duke-rear-backsplash";
  // Continue the backsplash behind the higher canopy up to the filters.
  fit(
    brushed,
    rearCabinetStart - leftEdge,
    infillTop - railBottom,
    0.024,
    (leftEdge + rearCabinetStart) / 2,
    (infillTop + railBottom) / 2,
    cornerZ - 0.012,
  );
  // A fixed end panel closes the blind corner beside the hood.
  fit(
    cabinet,
    doorThickness,
    0.684,
    start - cornerZ,
    doorX,
    cabinetTop - 0.684 / 2,
    (start + cornerZ) / 2,
  ).name = "duke-corner-panel";
  fit(inox, 0.035, 0.095, total, -2.452, 0.883, midZ);
  fit(lip, 0.045, 0.012, total, -2.45, 0.937, midZ);
  for (let i = 0; i < 5; i++) {
    const z = start + ((i + 0.5) * total) / 5;
    fit(
      cabinet,
      doorThickness,
      0.684,
      total / 5 - cabinetGap,
      doorX,
      cabinetTop - 0.684 / 2,
      z,
      0.002,
    ).name = "duke-cabinet";
  }
  fit(
    cabinet,
    sideDepth,
    0.684,
    doorThickness,
    sideX,
    cabinetTop - 0.684 / 2,
    end + doorThickness / 2,
    0.002,
  );
  fit(inox, sideDepth, railHeight, sideLength, sideX, railCentre, sideZ);
  fit(lip, 0.012, 0.012, sideLength, leftEdge - 0.006, 1.724, sideZ);
  // The shallow channel turns the corner behind the hood and continues
  // below both cabinet runs without projecting over the oven.
  const rearLength = rearEnd - cornerX;
  const rearX = (cornerX + rearEnd) / 2;
  fit(
    inox,
    0.046,
    0.024,
    sideLength,
    cornerX + 0.023,
    railBottom + 0.012,
    sideZ,
  );
  fit(
    inox,
    rearLength - 0.046,
    0.024,
    0.046,
    rearX + 0.023,
    railBottom + 0.012,
    cornerZ + 0.023,
  );
  fit(
    strip,
    0.024,
    0.008,
    sideLength,
    cornerX + 0.018,
    railBottom - 0.004,
    sideZ,
  );
  fit(
    strip,
    rearLength - 0.03,
    0.008,
    0.024,
    rearX + 0.015,
    railBottom - 0.004,
    cornerZ + 0.018,
  );
  wallWash(group, sideLength, cornerX + 0.001, sideZ, Math.PI / 2);
  wallWash(group, rearLength, rearX, cornerZ + 0.001, 0);
  fit(
    shadow,
    rearWidth - 0.012,
    0.697,
    0.338,
    rearCentre + 0.006,
    cabinetTop - 0.697 / 2,
    -3.0,
  ).name = "duke-rear-cabinets";
  fit(
    cabinet,
    0.012,
    0.684,
    0.337,
    rearCabinetStart + 0.006,
    cabinetTop - 0.684 / 2,
    -3.0,
  );
  const doorWidth = rearWidth / 3;
  for (let i = 0; i < 3; i++) {
    const x = rearCabinetStart + (i + 0.5) * doorWidth;
    fit(
      cabinet,
      doorWidth - cabinetGap,
      0.684,
      0.021,
      x,
      cabinetTop - 0.684 / 2,
      -2.82,
    );
  }
  fit(inox, rearWidth, railHeight, 0.355, rearCentre, railCentre, -2.99);

  for (const z of [-1.6, -0.56, 0.46]) {
    const glow = new THREE.PointLight(0xffda9e, 0.105, 1.15, 1.7);
    glow.position.set(-2.244, 1.679, z);
    group.add(glow);
  }
  // Folded steel shelf with triangular supports.
  const shelfHeight = 1.412;
  fit(inox, 0.263, 0.022, total - 0.045, -2.343, 1.401, midZ).name =
    "duke-shelf";
  fit(lip, 0.011, 0.024, total - 0.04, -2.21, 1.406, midZ);
  fit(bracket, 0.011, 0.009, total - 0.04, -2.212, 1.389, midZ);
  for (const z of [-1.92, -1.17, -0.405, 0.34, 0.717]) {
    fit(bracket, 0.027, 0.202, 0.026, -2.45, 1.293, z);
    fit(bracket, 0.237, 0.021, 0.026, -2.35, 1.379, z);
    fit(bracket, 0.259, 0.021, 0.026, -2.35, 1.292, z).rotation.z = 0.72;
  }
  for (const z of [-1.56, -0.13, 0.561]) {
    fit(lip, 0.019, 0.105, 0.08, -2.449, 1.081, z);
    for (const y of [1.061, 1.101])
      for (const dz of [-0.01, 0.01])
        fit(bracket, 0.004, 0.015, 0.005, -2.438, y, z + dz);
  }
  for (const [z, count, radius] of [
    [-1.91, 8, 0.097],
    [-1.68, 5, 0.093],
    [-0.54, 7, 0.103],
    [-0.29, 4, 0.097],
    [0.65, 6, 0.097],
  ] as const) {
    plates(group, porcelain, -2.341, z, count, radius);
  }
  for (const z of [-1.385, -1.28, -1.175, -1.07, -0.965, -0.86]) {
    for (const x of [-2.388, -2.281]) {
      vessel(group, x, shelfHeight, z, 0.032, 0.041, 0.122, clear);
      round(clear, 0.032, 0.009, x, shelfHeight + 0.12, z);
    }
  }
  for (const z of [0.0, 0.15, 0.3, 0.45]) {
    round(porcelain, 0.061, 0.115, -2.34, 1.47, z);
    round(wood, 0.063, 0.012, -2.34, 1.533, z);
    fit(ivory, 0.005, 0.037, 0.059, -2.278, 1.475, z);
    fit(bracket, 0.005, 0.006, 0.037, -2.275, 1.475, z);
  }
  fit(inox, 0.023, 0.073, 2.6, -2.438, 1.707, -0.585);
  fit(inox, rearWidth, 0.026, 0.285, rearCentre, 1.404, -3.026).name =
    "duke-rear-shelf";
  for (const x of [rearCabinetStart + 0.08, rearEnd - 0.08]) {
    fit(bracket, 0.026, 0.22, 0.02, x, 1.275, cornerZ + 0.01);
    fit(bracket, 0.026, 0.021, 0.294, x, 1.284, -3.047).rotation.x = -0.72;
  }
  for (let i = 0; i < 4; i++) {
    const x = rearCabinetStart + ((i + 0.5) * rearWidth) / 4;
    plates(group, porcelain, x, -2.995, 4, 0.092);
  }
  batchStaticBoxes(group);
  return group;
}
