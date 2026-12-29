import * as THREE from "three";
import {
  block,
  finish,
  slab,
} from "../../../areas/kitchen/ui/features/workflow-simulator/spatial/furniture-parts.ts";
import { properties } from "./properties.mjs";
import {
  backsplash,
  stoneFloor,
} from "../../../areas/kitchen/ui/features/production-run/overhead/finishes.mjs";
import { makePie } from "../../../areas/kitchen/ui/features/production-run/overhead/pie.mjs";

const ink = finish(0x233743, 0.35, 0.44),
  porcelain = finish(0xf6efdc),
  oak = finish(0xc69563),
  brass = finish(0xb38244, 0.55, 0.32),
  steel = finish(0xacb8bb, 0.6, 0.28);
const tile = finish(0x1c384e, 0.13, 0.33),
  stone = finish(0xb5b3ad),
  white = finish(0xf4f0e7),
  coal = finish(0x293237);
const glass = new THREE.MeshPhysicalMaterial({
  color: 0x98c3c8,
  opacity: 0.19,
  transparent: true,
  depthWrite: false,
  roughness: 0.16,
  side: THREE.DoubleSide,
});
const glow = new THREE.MeshBasicMaterial({ color: 0xffebc4 });

function group(parent, name, x = 0, z = 0, yaw = 0) {
  const item = new THREE.Group();
  item.name = name;
  item.position.set(x, 0, z);
  item.rotation.y = yaw;
  parent.add(item);
  return item;
}
function cylinder(parent, mat, r, h, x, y, z) {
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(r, r, h, 32), mat);
  mesh.position.set(x, y, z);
  parent.add(mesh);
  return mesh;
}
function wallBox(parent, mat, length, h, d, x, y, z) {
  return block(parent, mat, length, h, d, x, y, z, 0);
}
function surface(pattern) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 1024;
  const ctx = canvas.getContext("2d");
  const brick = pattern === "brick";
  ctx.fillStyle = brick ? "#6c5144" : "#957d66";
  ctx.fillRect(0, 0, 1024, 1024);
  const colors = brick
    ? ["#9d5541", "#a35c47", "#914b38", "#944e39"]
    : ["#d6b190", "#d1aa84", "#d6b695", "#cfa987", "#dcbc9d"];
  const h = brick ? 48 : 62,
    w = brick ? 166 : 510;
  for (let i = 0; i < 1024 / h; i++) {
    for (let j = -1; j < 1024 / w; j++) {
      const x = j * w + ((i % 2) * w) / 2;
      ctx.fillStyle = colors[(i * 7 + j + 2) % colors.length];
      ctx.fillRect(x, i * h, w - (brick ? 5 : 2), h - (brick ? 5 : 2));
      if (!brick)
        for (let k = 0; k < 12; k++) {
          ctx.fillStyle = "rgba(111,69,29,.05)";
          ctx.fillRect(
            x + ((i * k * 23) % 300),
            i * h + ((k * 17 + i) % 59),
            100 + k * 9,
            1.5,
          );
        }
    }
  }
  const map = new THREE.CanvasTexture(canvas);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.colorSpace = THREE.SRGBColorSpace;
  map.repeat.set(brick ? 1 / 1.4 : 1 / 2.6, brick ? 1 / 1.4 : 1 / 2.6);
  map.anisotropy = 8;
  return new THREE.MeshStandardMaterial({ map, roughness: 0.72 });
}
function clad(parent, mat, w, h, d, x, y, z) {
  const mesh = wallBox(parent, mat, w, h, d, x, y, z);
  const { position, uv } = mesh.geometry.attributes;
  for (let i = 0; i < position.count; i++)
    uv.setXY(i, position.getX(i), position.getY(i));
}
function windowBay(parent, x, w, h, kind, site, fit) {
  const door = kind !== "window";
  const sill = door ? 0 : site === properties.seki ? 0.68 : 0.2;
  const top = site === properties.seki ? 2.27 : 2.46;
  wallBox(parent, white, w, h - top, 0.12, x, (h + top) / 2, 0);

  if (kind === "shutter") {
    wallBox(parent, coal, w + 0.14, 0.27, 0.28, x, top - 0.025, 0);
    for (let i = 0; i < 6; i++)
      wallBox(parent, steel, w, 0.023, 0.024, x, top - 0.16 - i * 0.029, 0.024);
    const curtain = group(parent, "Roller shutter");
    for (let i = 0; i < 37; i++)
      block(
        curtain,
        steel,
        w,
        0.062,
        0.043,
        x,
        0.033 + i * 0.063,
        -0.064,
        0.004,
      );
  }
  const frame = kind === "shutter" ? fit : parent.parent;
  const { x: ax, z: az } = parent.position;
  const bay =
    kind === "shutter"
      ? group(frame, "Proposed glass frontage", ax, az, parent.rotation.y)
      : group(
          frame,
          kind === "window" ? "Window" : "Door",
          ax,
          az,
          parent.rotation.y,
        );
  if (sill) wallBox(bay, white, w, sill, 0.12, x, sill / 2, 0);
  const mat = kind === "entry" ? oak : ink;
  const count =
    kind === "entry" || kind === "shutter" ? 2 : Math.ceil(w / 1.12);
  for (let i = 0; i <= count; i++)
    wallBox(
      bay,
      mat,
      0.05,
      top - sill,
      0.087,
      x - w / 2 + (i * w) / count,
      (top + sill) / 2,
      0,
    );
  for (const y of [sill + 0.024, top - 0.026])
    wallBox(bay, mat, w, 0.052, 0.09, x, y, 0);
  if (kind === "window") {
    wallBox(
      bay,
      finish(0x53bdcf, 0.12, 0.23),
      w - 0.05,
      0.012,
      0.074,
      x,
      top + 0.009,
      0,
    );
    for (let i = 0; i <= count; i++)
      wallBox(
        bay,
        ink,
        0.046,
        0.02,
        0.089,
        x - w / 2 + (i * w) / count,
        top + 0.01,
        0,
      );
  }
  wallBox(
    bay,
    kind === "service" ? stone : glass,
    w - 0.04,
    top - sill - 0.05,
    0.018,
    x,
    (top + sill) / 2,
    0,
  );
  if (door) {
    for (const sign of count === 1 ? [1] : [-1, 1])
      block(
        bay,
        brass,
        0.024,
        0.43,
        0.056,
        x + (count === 1 ? w / 2 - 0.12 : sign * 0.085),
        1,
        0.06,
      );
    if (kind === "entry")
      for (const y of [0.34, 1.88]) wallBox(bay, oak, w, 0.055, 0.075, x, y, 0);
  }
}
function markOpening(parent, start, width, kind) {
  const isWindow = kind === "window";
  const isShutter = kind === "shutter";
  const material = isWindow || isShutter ? finish(0x65b7c7) : brass;
  wallBox(parent, material, width, 0.058, 0.142, start + width / 2, 0.03, 0);
  if (isWindow || isShutter) {
    const widthOfPane = width / Math.ceil(width / 1.12);
    for (let i = 0; i < Math.ceil(width / 1.12); i++) {
      wallBox(
        parent,
        ink,
        widthOfPane,
        0.014,
        0.021,
        start + (i + 0.5) * widthOfPane,
        0.07,
        0.06,
      );
      wallBox(
        parent,
        ink,
        widthOfPane,
        0.014,
        0.021,
        start + (i + 0.5) * widthOfPane,
        0.07,
        -0.06,
      );
    }
    return;
  }
  const count = kind === "entry" ? 2 : 1;
  const r = width / count;
  for (let i = 0; i < count; i++) {
    const hinge = start + (i === 0 ? 0 : width);
    const sign = i === 0 ? 1 : -1;
    const points = [];
    for (let j = 0; j <= 24; j++) {
      const angle = (j * Math.PI) / 48;
      points.push(
        new THREE.Vector3(
          hinge + sign * r * Math.cos(angle),
          0.015,
          -r * Math.sin(angle),
        ),
      );
    }
    parent.add(
      new THREE.Line(
        new THREE.BufferGeometry().setFromPoints(points),
        new THREE.LineBasicMaterial({ color: 0x806b49 }),
      ),
    );
    wallBox(parent, brass, 0.027, 0.028, r, hinge, 0.017, -r / 2);
  }
}
function makeWalls(room, site, fit) {
  const walls = [];
  for (const [i, [x, z]] of site.outline.entries()) {
    const [x2, z2] = site.outline[(i + 1) % site.outline.length];
    const length = Math.hypot(x2 - x, z2 - z);
    const yaw = Math.atan2(z - z2, x2 - x);
    const edge = group(room, "Wall " + i, x, z, yaw);
    const marks = group(room, "Floor plan openings", x, z, yaw);
    const h = site.height;
    let cursor = 0;
    for (const [start, width, kind] of site.openings[i] ?? []) {
      if (start > cursor)
        wallBox(
          edge,
          white,
          start - cursor + 0.01,
          h,
          0.12,
          (start + cursor) / 2,
          h / 2,
          0,
        );
      markOpening(marks, start, width, kind);
      windowBay(edge, start + width / 2, width, h, kind, site, fit);
      cursor = start + width;
    }
    if (cursor < length - 0.001)
      wallBox(
        edge,
        white,
        length - cursor + 0.012,
        h,
        0.12,
        (length + cursor) / 2,
        h / 2,
        0,
      );
    wallBox(edge, ink, length + 0.08, 0.042, 0.144, length / 2, h, 0.0);
    wallBox(
      room,
      ink,
      length + 0.042,
      0.044,
      0.13,
      (x + x2) / 2,
      0.022,
      (z + z2) / 2,
    ).rotation.y = yaw;
    walls.push({ edge, marks, nx: (z2 - z) / length, nz: (x - x2) / length });
  }
  return walls;
}

function sekiAccess(room) {
  const access = group(room, "Raised passage and stair");
  const shell = group(access, "Street enclosure");
  const pavement = finish(0x9c958a);
  const joints = finish(0x756f66);
  const brick = surface("brick");
  wallBox(access, pavement, 8.96, 0.15, 1.586, 6.28, -0.076, 4.133);
  for (let i = 0; i <= 30; i++)
    wallBox(access, joints, 0.008, 0.004, 1.58, 1.8 + i * 0.2984, 0, 4.133);
  for (let i = 0; i <= 5; i++)
    wallBox(access, joints, 8.96, 0.004, 0.008, 6.28, 0, 3.34 + i * 0.317);
  wallBox(access, ink, 8.96, 0.12, 0.09, 6.28, 0.06, 4.92);

  for (let i = 0; i < 7; i++) {
    const y = -0.16 * (i + 1);
    wallBox(
      access,
      stone,
      0.29,
      1.28 + y,
      1.586,
      10.905 + i * 0.29,
      (y - 1.28) / 2,
      4.133,
    );
    wallBox(access, ink, 0.024, 0.006, 1.55, 11.015 + i * 0.29, y, 4.133);
  }
  for (let i = 0; i < 8; i++)
    block(
      access,
      ink,
      0.034,
      0.91,
      0.034,
      10.76 + i * 0.29,
      0.455 - 0.16 * i,
      3.37,
    );
  block(access, ink, 2.36, 0.046, 0.046, 11.775, 0.91 - 0.56, 3.37).rotation.z =
    -Math.atan2(0.16, 0.29);
  clad(shell, brick, 2.6, 4.25, 0.19, 12.05, 0.845, 4.99);
  clad(shell, brick, 2.6, 4.25, 0.19, 12.05, 0.845, -0.12);
  wallBox(shell, coal, 2.78, 0.12, 5.28, 11.98, 3.03, 2.43);
  wallBox(shell, ink, 2.82, 0.07, 5.33, 11.98, 2.96, 2.43);
  wallBox(access, coal, 0.44, 0.17, 3.32, 11.28, -0.13, 1.65);
  for (const z of [0.55, 1.69, 2.83, 4.13])
    cylinder(shell, glow, 0.065, 0.02, 12.49, 2.91, z);
  wallBox(shell, stone, 4.92, 0.09, 5.84, 12.6, -1.19, 2.55);
  wallBox(access, coal, 0.14, 1.19, 3.27, 11.01, -0.64, 1.65);
  wallBox(shell, coal, 8.96, 3.15, 0.11, 6.28, 1.575, 4.95);
  wallBox(shell, stone, 0.12, 3, 1.58, 1.8, 1.5, 4.14);
  wallBox(shell, white, 8.96, 0.085, 1.58, 6.28, 2.93, 4.14);
  for (let i = 0; i < 2; i++)
    wallBox(
      shell,
      porcelain,
      0.074,
      0.009,
      2.93,
      12.15,
      -1.136,
      0.34 + i * 2.61,
    ).rotation.y = Math.PI / 2;

  return access;
}
function averuFront(room) {
  const shell = group(room, "Charcoal exterior");
  wallBox(shell, coal, 10.1, 0.54, 0.18, 5.05, 2.765, -0.068);
  wallBox(shell, coal, 0.2, 0.54, 3.94, -0.045, 2.765, 1.86);
  let last = 0;
  for (const [start, width] of properties.averu.openings[0]) {
    wallBox(
      shell,
      coal,
      start - last,
      2.51,
      0.09,
      (last + start) / 2,
      1.25,
      -0.09,
    );
    last = start + width;
  }
  wallBox(shell, coal, 9.21 - last, 2.51, 0.09, (last + 9.21) / 2, 1.25, -0.09);
  for (const z of [0.345, 3.375])
    wallBox(shell, coal, 0.12, 2.55, 0.81, -0.09, 1.27, z);
  for (const x of [1.09, 4.92, 8.95])
    for (const z of [0.125, 3.58]) {
      if (x > 8 && z < 1) continue;
      wallBox(room, stone, 0.26, 3, 0.27, x, 1.5, z).name = "Column";
    }
  for (const [x, z, w, d] of [
    [1.3, 3.424, 0.85, 0.52],
    [8.81, 0.4, 0.8, 0.8],
    [9.94, 3.56, 0.32, 0.32],
  ])
    wallBox(room, stone, w, 3, d, x, 1.5, z).name = "Column";
  for (const x of [9.06, 9.2, 9.34])
    cylinder(room, steel, 0.029, 0.25, x, 0.125, 3.39);
  wallBox(shell, stone, 12.4, 0.14, 5.36, 4.22, -0.144, 1.15);
  return shell;
}

function cafeCounter(parent, site) {
  const seki = site === properties.seki;
  const unit = group(
    parent,
    "Proposed counter",
    site.counter,
    seki ? 1.23 : 2.45,
    seki ? Math.PI / 2 : -Math.PI / 2,
  );
  block(unit, tile, 2.29, 0.84, 0.69, 0, 0.43, 0, 0.025);
  for (let i = 0; i < 32; i++)
    block(
      unit,
      tile,
      0.068,
      0.78,
      0.019,
      i * 0.0715 - 1.105,
      0.45,
      0.35,
      0.005,
    );
  block(unit, brass, 2.28, 0.025, 0.71, 0, 0.081, 0);
  block(unit, porcelain, 2.35, 0.055, 0.746, 0, 0.877, 0, 0.021);
  block(unit, ink, 1.26, 0.039, 0.56, 0.411, 0.922, 0.025);
  for (const y of [0.95, 1.142]) {
    block(unit, oak, 1.22, 0.019, 0.47, 0.41, y, 0.02);
    for (let i = 0; i < 7; i++)
      for (let j = 0; j < 2; j++) {
        const pie = makePie(true);
        pie.rotation.x = -Math.PI / 2;
        pie.position.set(-0.1 + i * 0.17, y + 0.012, 0.116 - j * 0.192);
        unit.add(pie);
      }
  }
  for (const x of [-0.2, 1.02]) {
    block(unit, glass, 0.012, 0.408, 0.51, x, 1.132, 0.022);
    block(unit, brass, 0.015, 0.415, 0.015, x, 1.132, 0.27);
  }
  block(unit, glass, 1.23, 0.412, 0.012, 0.41, 1.135, 0.275);
  block(unit, glass, 1.24, 0.016, 0.52, 0.41, 1.342, 0.02);
}
function seats(parent, site) {
  const seki = site === properties.seki;
  const row = group(
    parent,
    "Window seating",
    seki ? 8.57 : 3.17,
    seki ? 0.39 : 0.558,
  );
  block(row, tile, 2.01, 0.382, 0.5, 0, 0.207, 0, 0.025);
  block(row, porcelain, 1.99, 0.099, 0.49, 0, 0.44, 0.01, 0.032);
  block(row, porcelain, 1.99, 0.391, 0.099, 0, 0.61, -0.2, 0.028);
  for (const x of [-0.49, 0.49]) {
    cylinder(row, ink, 0.185, 0.03, x, 0.017, 0.482);
    cylinder(row, ink, 0.033, 0.716, x, 0.37, 0.482);
    block(row, oak, 0.645, 0.047, 0.552, x, 0.731, 0.482, 0.042);
    cylinder(row, porcelain, 0.079, 0.015, x - 0.099, 0.764, 0.46);
    cylinder(row, white, 0.044, 0.082, x - 0.099, 0.81, 0.46);
    cylinder(row, ink, 0.04, 0.005, x - 0.099, 0.852, 0.46);
    for (const side of [-1, 1])
      for (const end of [-1, 1])
        cylinder(
          row,
          oak,
          0.019,
          0.432,
          x + 0.17 * side,
          0.22,
          1.05 + 0.154 * end,
        );
    block(row, ink, 0.423, 0.087, 0.4, x, 0.456, 1.05, 0.035);
    block(row, oak, 0.427, 0.399, 0.05, x, 0.628, 1.242, 0.022);
    block(row, tile, 0.386, 0.23, 0.045, x, 0.696, 1.206, 0.019);
    cylinder(
      row,
      ink,
      0.007,
      site.height - 2.12,
      x,
      (site.height + 2.12) / 2,
      0.47,
    );
    cylinder(row, brass, 0.087, 0.12, x, 2.12, 0.47);
    cylinder(row, glow, 0.075, 0.018, x, 2.052, 0.47);
  }
}
function sink(parent, site) {
  const seki = site === properties.seki;
  const bench = group(
    parent,
    "Wash station",
    seki ? 4.64 : 7.54,
    seki ? 2.93 : 0.51,
    seki ? Math.PI : 0,
  );
  block(bench, steel, 1.38, 0.29, 0.62, 0, 0.7, 0);
  for (const x of [-0.653, 0.653])
    for (const z of [-0.26, 0.26])
      cylinder(bench, steel, 0.023, 0.57, x, 0.285, z);
  for (const x of [-0.334, 0.334]) {
    block(bench, ink, 0.577, 0.032, 0.463, x, 0.853, 0.02, 0.016);
    block(bench, stone, 0.54, 0.028, 0.424, x, 0.856, 0.02, 0.02);
    cylinder(bench, ink, 0.04, 0.005, x, 0.872, 0.02);
    cylinder(bench, steel, 0.018, 0.305, x, 1.01, -0.241);
    block(bench, steel, 0.035, 0.034, 0.225, x, 1.164, -0.136);
    block(bench, ink, 0.541, 0.027, 0.03, x, 0.737, 0.312);
  }
}

function planFloor(room, site) {
  const floor = slab(room, site.outline, -0.1, 0, surface("wood"));
  const { position, uv } = floor.geometry.attributes;
  for (let i = 0; i < position.count; i++)
    uv.setXY(i, position.getX(i), position.getZ(i));
  return floor;
}

function fascia(parent, width, height, x, y, z, yaw, text) {
  const canvas = document.createElement("canvas");
  canvas.width = 1536;
  canvas.height = Math.round((1536 * height) / width);
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#182f40";
  ctx.fillRect(0, 0, 1536, canvas.height);
  ctx.fillStyle = "#ffedc7";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.font = Math.round(canvas.height * 0.66) + "px Georgia";
  ctx.fillText(text, 768, canvas.height * 0.48, 1370);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  const board = new THREE.Mesh(
    new THREE.PlaneGeometry(width, height),
    new THREE.MeshBasicMaterial({ map }),
  );
  board.position.set(x, y, z);
  board.rotation.y = yaw;
  parent.add(board);
}
function branding(fit, site) {
  const seki = site === properties.seki;
  const front = group(fit, "Exterior lettering");
  if (seki) {
    fascia(
      front,
      3.21,
      0.43,
      11.172,
      2.584,
      1.66,
      Math.PI / 2,
      "Kiji   /   焼きたてパイと珈琲",
    );
    fascia(front, 1.8, 0.35, 8.65, 2.55, 3.24, 0, "Kiji  Bakery");
  } else {
    fascia(
      front,
      2.45,
      0.44,
      -0.156,
      2.749,
      1.86,
      -Math.PI / 2,
      "Kiji  Bakery",
    );
    fascia(
      front,
      4.05,
      0.41,
      3.02,
      2.743,
      -0.17,
      Math.PI,
      "Kiji     焼きたてパイと珈琲",
    );
  }
  const panel = group(
    fit,
    "Counter sign",
    site.counter,
    seki ? 1.23 : 2.45,
    seki ? Math.PI / 2 : -Math.PI / 2,
  );
  fascia(panel, 0.68, 0.259, 0, 0.485, 0.363, 0, "Kiji");
}
function planters(fit, site) {
  const seki = site === properties.seki;
  const leaf = finish(0x557347);
  const dark = finish(0x345442);
  const pos = seki
    ? [
        [10.54, 0.47],
        [6.74, 0.43],
      ]
    : [
        [0.268, 0.38],
        [3.8, 3.3],
      ];
  for (const [x, z] of pos) {
    const pot = group(fit, "Plant", x, z);
    cylinder(pot, porcelain, 0.139, 0.255, 0, 0.129, 0);
    cylinder(pot, ink, 0.126, 0.014, 0, 0.261, 0);
    for (let i = 0; i < 17; i++) {
      const angle = i * 2.4;
      const r = 0.045 + 0.008 * i;
      const blade = new THREE.Mesh(
        new THREE.SphereGeometry(1, 10, 6),
        i % 2 ? leaf : dark,
      );
      blade.scale.set(0.052, 0.245 - i * 0.004, 0.021);
      blade.rotation.order = "YXZ";
      blade.rotation.y = angle;
      blade.rotation.x = 0.2 + i * 0.052;
      blade.position.set(
        Math.sin(angle) * r,
        0.484 - 0.006 * i,
        Math.cos(angle) * r,
      );
      pot.add(blade);
    }
  }
}

export function buildRoom(parent, site) {
  const room = group(parent, site.name, -site.width / 2, -site.depth / 2);
  const fit = group(room, "Proposed bakery");
  const seki = site === properties.seki;
  const floor = planFloor(room, site);
  const walls = makeWalls(room, site, fit);
  const frontage = seki ? sekiAccess(room) : averuFront(room);
  const roof = slab(
    room,
    site.outline,
    site.height,
    site.height + 0.075,
    white,
  );
  const kitchen = seki
    ? [
        [1.8, 0.06],
        [5.98, 0.06],
        [5.98, 3.28],
        [1.8, 3.28],
      ]
    : [
        [4.46, 0.06],
        [9.14, 0.06],
        [9.14, 3.66],
        [4.46, 3.66],
      ];
  slab(fit, kitchen, 0.001, 0.004, stoneFloor());
  // Match the tiled wall behind the oven in the Cycles interior.
  const [left, right] = seki ? [2.09, 5.84] : [4.65, 8.78];
  const tiles = backsplash(right - left);
  tiles.position.set((left + right) / 2, 0, seki ? 0.09 : site.depth - 0.09);
  tiles.rotation.y = site.yaw;
  fit.add(tiles);
  cafeCounter(fit, site);
  seats(fit, site);
  sink(fit, site);
  branding(fit, site);
  planters(fit, site);
  const posts = [];
  for (const part of [...room.children])
    if (part.name === "Column") {
      const base = group(room, "Post");
      base.add(part);
      posts.push(base);
    }
  room.traverse(shadows);
  return {
    room,
    fit,
    walls,
    posts,
    frontage,
    roof,
    floor,
    tiles,
    planks: floor.material.map,
  };
}
function shadows(node) {
  if (node.isMesh) {
    node.receiveShadow = true;
    node.castShadow = node.material !== glass;
  }
}

export function roomView(site, view, aspect) {
  const seki = site === properties.seki;
  const scale = Math.max(1, 1.67 / aspect);
  const center = new THREE.Vector3(seki ? 0.68 : 0, 0.88, seki ? 0.38 : 0);
  let eye;
  switch (view) {
    case "entry":
      return {
        eye: new THREE.Vector3(...site.entry).add(
          new THREE.Vector3(-site.width / 2, 0, -site.depth / 2),
        ),
        center: new THREE.Vector3(...site.look).add(
          new THREE.Vector3(-site.width / 2, 0, -site.depth / 2),
        ),
      };
    case "street":
      center.set(seki ? 6.4 : -4.2, seki ? 0.89 : 1.04, seki ? 0.76 : -0.4);
      eye = seki
        ? new THREE.Vector3(14.88, 1.2, 1.8)
        : new THREE.Vector3(-10.9, 2.56, -6.76);
      break;
    case "overhead":
      center.set(seki ? 0.67 : 0, 0, seki ? 0.75 : 0);
      eye = new THREE.Vector3(center.x, seki ? 14.8 : 12.1, center.z + 0.015);
      break;
    default:
      eye = seki
        ? new THREE.Vector3(4.65, 10.14, 12.88)
        : new THREE.Vector3(-4.8, 8.64, -10.97);
  }
  return { eye: eye.sub(center).multiplyScalar(scale).add(center), center };
}

export function displayRoom(model, site, view, empty) {
  const { roof, walls, frontage, fit, floor } = model;
  const inside = view === "entry" || view === "street";
  const seki = site === properties.seki;
  fit.visible = !empty;
  model.tiles.visible = view === "kitchen" || view === "entry";
  floor.material.color.set(empty ? 0xb4b0a8 : 0xffffff);
  floor.material.map = empty ? null : model.planks;
  floor.material.needsUpdate = true;
  roof.visible = inside;
  fit.getObjectByName("Exterior lettering").visible = view === "street";
  frontage.visible = seki ? view !== "kitchen" : view === "street";
  if (seki) frontage.getObjectByName("Street enclosure").visible = inside;
  const shutter = model.room.getObjectByName("Roller shutter");
  if (shutter) shutter.visible = empty;
  const proposed = fit.getObjectByName("Proposed glass frontage");
  if (proposed) proposed.visible = true;
  for (const panel of model.room.children) {
    if (panel.name === "Door") panel.visible = inside || view === "overhead";
    if (panel.name === "Window") panel.visible = view !== "kitchen";
  }
  for (const post of model.posts)
    post.scale.y = view === "overhead" ? 0.025 : 1;

  for (const { edge, marks, nx, nz } of walls) {
    marks.visible = view === "overhead" || view === "overview";
    edge.visible =
      inside ||
      (view !== "overhead" &&
        (seki ? nz < -0.1 || nx < -0.9 : nz > 0.1 || nx > 0.9));
  }
}
