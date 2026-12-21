import {
  guest,
  rearZ,
  workEdge,
  hobStart,
  hobWidth,
  back,
} from "./geometry.mjs";
import { GLTFLoader } from "../../../apps/portal/node_modules/three/examples/jsm/loaders/GLTFLoader.js";
import { Vector3 } from "../../../apps/portal/node_modules/three/build/three.module.js";
import { readFileSync } from "node:fs";
globalThis.self = globalThis;
globalThis.createImageBitmap = async () => ({ width: 1, height: 1 });
const file = new URL(
  "../../../assets/bakery-mujoco/maruzen-mbco-4me/maruzen-mbco-4me.glb",
  import.meta.url,
);
const data = readFileSync(file);
const { scene } = await new GLTFLoader().parseAsync(
  data.buffer.slice(data.byteOffset, data.byteOffset + data.length),
  "",
);
const door =
  scene.getObjectByName("mbco4_door") ?? scene.getObjectByName("mbco_door");
const handle =
  scene.getObjectByName("mbco4_handle") ?? scene.getObjectByName("mbco_handle");
const read = (name) => JSON.parse(readFileSync(new URL(name, import.meta.url)));
const d = read("inspection.json");
const [x, z, yaw] = d.bake;
const c = Math.cos(yaw),
  s = Math.sin(yaw);
function local(u, v) {
  return [x + c * u + s * v, z - s * u + c * v];
}
const stand = [
  local(-0.42, -0.4),
  local(0.42, -0.4),
  local(0.42, 0.4),
  local(-0.42, 0.4),
];
function footprint(id, width, depth) {
  const { center, yaw } = d[id];
  const [cx, , cz] = center;
  const a = Math.cos(yaw),
    b = Math.sin(yaw);
  return [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
    [-1, -1],
  ].map(([i, j]) => [
    cx + (i * width * a + j * depth * b) / 2,
    cz + (-i * width * b + j * depth * a) / 2,
  ]);
}
const sink = footprint("prep-sink", 1.2, 0.6);
const basin = footprint("hand-basin", 0.35, 0.3);
const wallAt = (z) =>
  1.4 + ((3.6 - z) * 0.74) / 3.15 - 0.094 * Math.hypot(1, 0.74 / 3.15);
const wall = [-1.18, 0.45, 3.6].map((z) => [wallAt(z), z]);
function aisleGap(poly) {
  return [wall, basin, sink]
    .map((edge) => gap(poly, edge))
    .sort((a, b) => a.mm - b.mm)[0];
}
const mm = (n) => Math.round(n * 1000);
function nearest(p, a, b) {
  const dx = b[0] - a[0],
    dz = b[1] - a[1];
  const t = Math.min(
    1,
    Math.max(
      0,
      ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / (dx * dx + dz * dz),
    ),
  );
  return [a[0] + t * dx, a[1] + t * dz];
}
function gap(a, b) {
  let best = Infinity,
    ends;
  for (let flip = 0; flip < 2; flip++) {
    for (const p of a)
      for (let i = 1; i < b.length; i++) {
        const q = nearest(p, b[i - 1], b[i]);
        const dist = Math.hypot(p[0] - q[0], p[1] - q[1]);
        if (dist < best) {
          best = dist;
          ends = flip ? [q, p] : [p, q];
        }
      }
    [a, b] = [b, a];
  }
  return { mm: mm(best), ends };
}
function cross(a, b, o) {
  return (b[0] - a[0]) * (o[1] - a[1]) - (b[1] - a[1]) * (o[0] - a[0]);
}
function chain(list) {
  const out = [];
  for (const p of list) {
    while (out.length > 1 && cross(out.at(-2), out.at(-1), p) <= 0) out.pop();
    out.push(p);
  }
  out.pop();
  return out;
}
function hull(list) {
  list.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const shape = [...chain(list), ...chain(list.reverse())];
  return [...shape, shape[0]];
}
scene.position.set(x, 0.85, z);
scene.rotation.y = yaw;
const v = new Vector3();
const surfaces = [];
door.traverse((mesh) => {
  if (mesh.isMesh) surfaces.push(mesh);
});
const polygons = surfaces.map((mesh) => {
  const points = new Map(),
    pos = mesh.geometry.attributes.position;
  mesh.updateWorldMatrix(true, false);
  const im = door.matrixWorld.clone().invert().multiply(mesh.matrixWorld);
  for (let k = 0; k < pos.count; k++) {
    v.fromBufferAttribute(pos, k).applyMatrix4(im);
    points.set(v.x + "," + v.z, [v.x, v.z, v.y, k]);
  }
  return { mesh, indices: hull([...points.values()]).map((p) => p[3]) };
});
const standGap = aisleGap([...stand, stand[0]]);
function sweep(mirror) {
  scene.scale.x = mirror;
  const results = [];
  for (let n = 0; n <= 400; n++) {
    const angle = n / 4;
    door.rotation.y = (-angle * Math.PI) / 180;
    handle.rotation.z = 0.35 * Math.sin((Math.PI * angle) / 100);
    scene.updateMatrixWorld(true);
    const cloud = [];
    for (const { mesh, indices } of polygons) {
      const pos = mesh.geometry.attributes.position;
      const picks =
        angle > 0 && angle < 100 && handle.getObjectById(mesh.id)
          ? Array.from({ length: pos.count }, (_, i) => i)
          : indices;
      for (const k of picks) {
        v.fromBufferAttribute(pos, k).applyMatrix4(mesh.matrixWorld);
        cloud.push([v.x, v.z]);
      }
    }
    const leaf = hull(cloud);
    const doorGap = aisleGap(leaf);
    const pass = doorGap;
    const hobMm = gap(leaf, [
      [-0.1, hobStart + hobWidth],
      [workEdge, hobStart + hobWidth],
    ]).mm;
    const pierMm = gap(leaf, [
      [-0.16, 3.16],
      [0.56, 3.16],
      [0.56, 3.72],
    ]).mm;
    results.push({ angle, pass, hobMm, pierMm, leaf });
  }
  return results;
}
function summary(data) {
  return {
    closed: data[0],
    rightAngle: data[360],
    open: data[400],
    minPier: Math.min(...data.map((x) => x.pierMm)),
    minimum: data.reduce((a, b) => (a.pass.mm < b.pass.mm ? a : b)),
    minHob: Math.min(...data.map((x) => x.hobMm)),
  };
}
const primary = sweep(1);
const r = summary(primary);
const millimetres = primary
  .filter((x) => x.angle % 1 === 0)
  .map((x) => x.pass.mm);
if (JSON.stringify(millimetres) !== JSON.stringify(read("gap-series.json")))
  throw Error("Preview oven distances differ from the model");
// Table clearances run across the circulation aisle at each table,
// excluding the short end of the booth against the wall.
function edgeX(edge, z) {
  for (let i = 1; i < edge.length; i++) {
    const [x0, z0] = edge[i - 1],
      [x1, z1] = edge[i];
    if (z > z0 || z1 > z || z0 === z1) continue;
    return x0 + ((x1 - x0) * (z - z0)) / (z1 - z0);
  }
  return edge[0][0];
}
const tables = d.tableCorners.map((cs) => {
  const z = Math.min(...cs.map((p) => p[1]));
  const left = Math.max(...cs.map((p) => p[0]));
  const right = edgeX(guest, z) - 0.011;
  return {
    mm: mm(right - left),
    ends: [
      [left, z],
      [right, z],
    ],
  };
});
const caseGap = gap(back, sink);
const out = {
  basinGap: gap(sink, basin),
  caseGap,
  stand,
  standGap,
  oven: r,
  customer: Math.min(...tables.map((t) => t.mm)),
  coffee: mm(rearZ + 2.23),
  tables,
  windowEndMm: mm(wallAt(3.16) - workEdge),
};

console.log(
  JSON.stringify(out, (k, v) =>
    ["leaf", "stand"].includes(k) ? undefined : v,
  ),
);
if (
  r.minPier <= 0 ||
  r.minHob <= 0 ||
  out.customer < 900 ||
  d.tables.length !== 3 ||
  d.chairs !== 3
)
  throw Error("Check fit");
