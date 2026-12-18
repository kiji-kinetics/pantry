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
          [0, "#9aacc1"],
          [0.075, "#f1f7ff"],
          [0.24, "#cbd7e2"],
          [0.32, "#aebac5"],
          [0.345, "#616d79"],
          [0.43, "#99a5af"],
          [0.6, "#b5c0c8"],
          [0.87, "#909ba4"],
          [1, "#58636e"],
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

export function dukeKitchen(textures: FloorPlanTextures, wood: THREE.Material) {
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
  const splashMap = textures.create(
    "duke-steel",
    1,
    1,
    1,
    paintFinish.bind(null, "steel"),
  );
  const cabinet = new THREE.MeshStandardMaterial({
    map: cabinetMap,
    roughness: 0.5,
    color: 0xf8f9f1,
  });
  const brushed = new THREE.MeshStandardMaterial({
    map: splashMap,
    color: 0xbac5ca,
    roughness: 0.38,
    metalness: 0.4,
    emissiveMap: splashMap,
    emissive: 0xbfdfff,
    emissiveIntensity: 0.14,
  });
  const inox = finish(0xa8b2b9, 0.66, 0.29),
    lip = finish(0xe0e6e8, 0.38, 0.22);
  const shadow = finish(0x544e3c),
    bracket = finish(0x485260, 0.52, 0.3);
  const porcelain = finish(0xfbf8ec, 0.03, 0.24),
    ivory = finish(0xfff7eb);
  const strip = new THREE.MeshStandardMaterial({
    color: 0xfffce6,
    emissive: 0xfff3d5,
    emissiveIntensity: 1.25,
  });
  const clear = new THREE.MeshPhysicalMaterial({
    color: 0xc9e8f9,
    transparent: true,
    opacity: 0.27,
    roughness: 0.11,
    metalness: 0.06,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  // Leave the canopy above the oven clear.
  const start = -2.06,
    end = 0.808,
    total = end - start,
    midZ = (start + end) / 2;
  fit(shadow, 0.339, 0.697, total, -2.337, 2.103, midZ).name =
    "duke-upper-cabinets";
  fit(brushed, 0.034, 1.05, total, -2.49, 1.235, midZ).name = "duke-backsplash";
  fit(brushed, 0.025, 1.15, 1.155, -2.495, 1.286, -2.636);
  fit(brushed, 2.65, 1.4, 0.024, -1.18, 1.36, -3.173);
  fit(inox, 0.035, 0.095, total, -2.452, 0.883, midZ);
  fit(lip, 0.045, 0.012, total, -2.45, 0.937, midZ);
  for (let i = 0; i < 5; i++) {
    const z = start + ((i + 0.5) * total) / 5;
    fit(
      cabinet,
      0.023,
      0.684,
      total / 5 - 0.004,
      -2.159,
      2.109,
      z,
      0.002,
    ).name = "duke-cabinet";
  }
  fit(cabinet, 0.342, 0.684, 0.023, -2.321, 2.109, end, 0.002);
  fit(inox, 0.357, 0.045, total, -2.326, 1.742, midZ);
  fit(lip, 0.012, 0.012, total, -2.145, 1.724, midZ);
  fit(strip, 0.026, 0.009, total - 0.015, -2.17, 1.716, midZ);
  fit(brushed, 1.03, 0.952, 0.029, -0.328, 1.27, -3.146);
  fit(shadow, 0.72, 0.704, 0.338, -0.345, 2.101, -3.0).name =
    "duke-rear-cabinets";
  for (const x of [-0.525, -0.165])
    fit(cabinet, 0.356, 0.684, 0.021, x, 2.109, -2.82, 0.002);
  fit(inox, 0.72, 0.045, 0.355, -0.345, 1.742, -2.99);
  fit(strip, 0.715, 0.009, 0.027, -0.345, 1.716, -2.836);
  for (const z of [-1.6, -0.56, 0.46]) {
    const glow = new THREE.PointLight(0xfff5e9, 0.105, 1.15, 1.7);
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
  fit(inox, 0.72, 0.026, 0.245, -0.345, 1.404, -3.006).name = "duke-rear-shelf";
  for (const x of [-0.646, -0.09]) {
    fit(bracket, 0.026, 0.22, 0.02, x, 1.275, -3.12);
    fit(bracket, 0.026, 0.021, 0.294, x, 1.284, -3.01).rotation.x = -0.72;
  }
  for (const x of [-0.57, -0.35, -0.13])
    plates(group, porcelain, x, -2.995, 4, 0.092);
  batchStaticBoxes(group);
  return group;
}
