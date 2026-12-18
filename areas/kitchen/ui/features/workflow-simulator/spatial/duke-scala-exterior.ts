import * as THREE from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import type { BakeryFloorPlanSpec } from "@kiji-kinetics/production-simulation/floor/bakery-room";
import type { WallHeightMode } from "../store-interior-design";
import { FloorPlanTextures } from "./floor-plan-materials";
import { setTileCoordinates } from "./fujii-exterior";

function ignoreExteriorRaycast(): void {
  /* Exterior facade geometry never intercepts interior opening or appliance picks. */
}

function paintStoneGraniteGrid(
  ctx: CanvasRenderingContext2D,
  size: number,
  mode: "albedo" | "height" | "roughness",
): void {
  const cells = 4;
  const step = size / cells;
  const joint = Math.max(3, Math.round(size * 0.011));
  ctx.fillStyle =
    mode === "albedo"
      ? "#3d3430"
      : mode === "height"
        ? "rgb(48, 48, 48)"
        : "rgb(236, 236, 236)";
  ctx.fillRect(0, 0, size, size);

  for (let row = 0; row < cells; row += 1) {
    for (let col = 0; col < cells; col += 1) {
      const seed = row * 17 + col * 31 + 7;
      const x = col * step + joint * 0.5;
      const y = row * step + joint * 0.5;
      const w = step - joint;
      const h = step - joint;

      if (mode === "albedo") {
        const delta = ((seed * 13) % 19) - 9;
        const r = 132 + delta;
        const g = 115 + Math.round(delta * 0.9);
        const b = 107 + Math.round(delta * 0.85);
        ctx.fillStyle = `rgb(${r}, ${g}, ${b})`;
        ctx.fillRect(x, y, w, h);

        // Subtle honed granite top-edge highlight & mineral crystals
        ctx.fillStyle = "rgba(255, 246, 238, 0.14)";
        ctx.fillRect(x, y, w, 2);
        ctx.fillStyle = "rgba(38, 30, 26, 0.16)";
        ctx.fillRect(x, y + h - 2, w, 2);
        for (let s = 0; s < 140; s += 1) {
          const sx = x + ((seed * 97 + s * 173) % 991) * (w / 991);
          const sy = y + ((seed * 53 + s * 227) % 983) * (h / 983);
          const light = (s + seed) % 3 === 0;
          ctx.fillStyle = light
            ? "rgba(226, 214, 206, 0.22)"
            : "rgba(56, 44, 39, 0.24)";
          ctx.fillRect(sx, sy, 2, 2);
        }
      } else if (mode === "height") {
        const face = 208 + ((seed * 7) % 18);
        ctx.fillStyle = `rgb(${face}, ${face}, ${face})`;
        ctx.fillRect(x, y, w, h);
        for (let s = 0; s < 65; s += 1) {
          const sx = x + ((seed * 97 + s * 173) % 991) * (w / 991);
          const sy = y + ((seed * 53 + s * 227) % 983) * (h / 983);
          const v = 188 + ((s * 19) % 38);
          ctx.fillStyle = `rgb(${v}, ${v}, ${v})`;
          ctx.fillRect(sx, sy, 2, 2);
        }
      } else {
        const rough = 136 + ((seed * 11) % 26);
        ctx.fillStyle = `rgb(${rough}, ${rough}, ${rough})`;
        ctx.fillRect(x, y, w, h);
      }
    }
  }
}

function paintBrickForecourt(
  ctx: CanvasRenderingContext2D,
  size: number,
  mode: "albedo" | "height" | "roughness",
): void {
  const rows = 12;
  const cols = 6;
  const rowH = size / rows;
  const colW = size / cols;
  const joint = Math.max(2, Math.round(size * 0.007));

  ctx.fillStyle =
    mode === "albedo"
      ? "#4a433d"
      : mode === "height"
        ? "rgb(54, 54, 54)"
        : "rgb(238, 238, 238)";
  ctx.fillRect(0, 0, size, size);

  for (let row = 0; row < rows; row += 1) {
    const offset = row % 2 === 0 ? 0 : colW * 0.5;
    for (let col = -1; col <= cols; col += 1) {
      const x = col * colW + offset + joint * 0.5;
      const y = row * rowH + joint * 0.5;
      const w = colW - joint;
      const h = rowH - joint;
      const hash = Math.abs(row * 29 + col * 43 + 11);

      if (mode === "albedo") {
        const tone = ((hash * 17) % 24) - 12;
        ctx.fillStyle = `rgb(${124 + tone}, ${112 + Math.round(tone * 0.9)}, ${102 + Math.round(tone * 0.85)})`;
        ctx.fillRect(x, y, w, h);
      } else if (mode === "height") {
        const v = 198 + ((hash * 13) % 24);
        ctx.fillStyle = `rgb(${v}, ${v}, ${v})`;
        ctx.fillRect(x, y, w, h);
      } else {
        const v = 178 + ((hash * 19) % 30);
        ctx.fillStyle = `rgb(${v}, ${v}, ${v})`;
        ctx.fillRect(x, y, w, h);
      }
    }
  }
}

function paintCheckerSidewalk(
  ctx: CanvasRenderingContext2D,
  size: number,
  mode: "albedo" | "height" | "roughness",
): void {
  const rows = 8;
  const cols = 4;
  const rowH = size / rows;
  const colW = size / cols;
  const joint = Math.max(2, Math.round(size * 0.008));

  ctx.fillStyle =
    mode === "albedo"
      ? "#3d4044"
      : mode === "height"
        ? "rgb(45, 45, 45)"
        : "rgb(235, 235, 235)";
  ctx.fillRect(0, 0, size, size);

  for (let row = 0; row < rows; row += 1) {
    const stagger = (row % 2) * (colW * 0.5);
    for (let col = -1; col <= cols; col += 1) {
      const isLight = (row + col + 8) % 2 === 0;
      const hash = Math.abs(row * 19 + col * 37);
      const x = col * colW + stagger + joint * 0.5;
      const y = row * rowH + joint * 0.5;
      const w = colW - joint;
      const h = rowH - joint;

      if (mode === "albedo") {
        const jitter = ((hash * 11) % 12) - 6;
        const base = isLight ? 168 + jitter : 92 + jitter;
        ctx.fillStyle = `rgb(${base}, ${base + 2}, ${base + 5})`;
        ctx.fillRect(x, y, w, h);
      } else if (mode === "height") {
        const v = isLight ? 216 : 204;
        ctx.fillStyle = `rgb(${v}, ${v}, ${v})`;
        ctx.fillRect(x, y, w, h);
      } else {
        const v = isLight ? 172 : 196;
        ctx.fillStyle = `rgb(${v}, ${v}, ${v})`;
        ctx.fillRect(x, y, w, h);
      }
    }
  }
}

function paintMahoganyGrain(
  ctx: CanvasRenderingContext2D,
  size: number,
  mode: "albedo" | "height" | "roughness",
): void {
  ctx.fillStyle =
    mode === "albedo"
      ? "#4f2517"
      : mode === "height"
        ? "rgb(142, 142, 142)"
        : "rgb(96, 96, 96)";
  ctx.fillRect(0, 0, size, size);

  const bands = 96;
  const bandW = size / bands;
  for (let i = 0; i < bands; i += 1) {
    const wave = Math.sin(i * 0.55) * 0.5 + Math.cos(i * 1.37) * 0.5;
    if (mode === "albedo") {
      const r = Math.round(78 + wave * 16);
      const g = Math.round(37 + wave * 9);
      const b = Math.round(23 + wave * 6);
      ctx.fillStyle = `rgb(${r}, ${g}, ${b})`;
    } else if (mode === "height") {
      const v = Math.round(136 + wave * 28);
      ctx.fillStyle = `rgb(${v}, ${v}, ${v})`;
    } else {
      const v = Math.round(98 - wave * 18);
      ctx.fillStyle = `rgb(${v}, ${v}, ${v})`;
    }
    ctx.fillRect(i * bandW, 0, bandW + 1, size);
  }
}

function paintCanvasAwning(
  ctx: CanvasRenderingContext2D,
  size: number,
  mode: "albedo" | "height" | "roughness",
): void {
  ctx.fillStyle =
    mode === "albedo"
      ? "#324c43"
      : mode === "height"
        ? "rgb(138, 138, 138)"
        : "rgb(218, 218, 218)";
  ctx.fillRect(0, 0, size, size);

  const panels = 5;
  const panelW = size / panels;
  for (let i = 0; i < panels; i += 1) {
    const x = i * panelW;
    if (mode === "albedo") {
      // Sun-aged verdigris canvas patina along sewn seams
      ctx.fillStyle = i % 2 === 0 ? "#365349" : "#2f4940";
      ctx.fillRect(x, 0, panelW, size);
      ctx.fillStyle = "rgba(18, 29, 25, 0.38)";
      ctx.fillRect(x, 0, Math.max(2, size * 0.008), size);
    } else if (mode === "height") {
      ctx.fillStyle = "rgb(185, 185, 185)";
      ctx.fillRect(x, 0, Math.max(2, size * 0.008), size);
    } else {
      ctx.fillStyle = "rgb(228, 228, 228)";
      ctx.fillRect(x, 0, Math.max(2, size * 0.008), size);
    }
  }
}

function drawValanceLabel(ctx: CanvasRenderingContext2D, size: number): void {
  ctx.fillStyle = "#344e45";
  ctx.fillRect(0, 0, size, size);
  ctx.fillStyle = "#293e37";
  ctx.fillRect(0, size * 0.86, size, size * 0.14);
  ctx.fillStyle = "rgba(244, 239, 226, 0.88)";
  ctx.font = `italic 600 ${Math.round(size * 0.32)}px Georgia, serif`;
  ctx.textAlign = "right";
  ctx.textBaseline = "middle";
  ctx.fillText("Kiji", size * 0.9, size * 0.46);
}

function drawConcretePlaster(
  ctx: CanvasRenderingContext2D,
  size: number,
  mode: "albedo" | "height" | "roughness",
): void {
  ctx.fillStyle =
    mode === "albedo"
      ? "#b5b4a7"
      : mode === "height"
        ? "rgb(134, 134, 134)"
        : "rgb(196, 196, 196)";
  ctx.fillRect(0, 0, size, size);
  for (let i = 0; i < 650; i += 1) {
    const px = ((i * 293 + 17) % 997) * (size / 997);
    const py = ((i * 419 + 41) % 991) * (size / 991);
    const w = 3 + (i % 5);
    if (mode === "albedo") {
      const shade = 174 + ((i * 13) % 16);
      ctx.fillStyle = `rgba(${shade}, ${shade - 1}, ${shade - 12}, 0.25)`;
    } else if (mode === "height") {
      const v = 122 + ((i * 19) % 26);
      ctx.fillStyle = `rgb(${v}, ${v}, ${v})`;
    } else {
      const v = 182 + ((i * 17) % 28);
      ctx.fillStyle = `rgb(${v}, ${v}, ${v})`;
    }
    ctx.fillRect(px, py, w, w);
  }
}

export type DukeScalaExteriorMaterials = Readonly<{
  stoneTileMat: THREE.MeshPhysicalMaterial;
  stoneDarkMat: THREE.MeshStandardMaterial;
  lintelMat: THREE.MeshStandardMaterial;
  mahoganyMat: THREE.MeshPhysicalMaterial;
  serviceDoorMat: THREE.MeshStandardMaterial;
  awningMat: THREE.MeshStandardMaterial;
  valanceMat: THREE.MeshStandardMaterial;
  forecourtMat: THREE.MeshStandardMaterial;
  sidewalkMat: THREE.MeshStandardMaterial;
  curbMat: THREE.MeshStandardMaterial;
  terracottaMat: THREE.MeshStandardMaterial;
  ironMat: THREE.MeshStandardMaterial;
}>;

export function createDukeScalaExteriorMaterials(
  textures: FloorPlanTextures,
): DukeScalaExteriorMaterials {
  const stonePbr = textures.createPbr("duke-stone-ashlar", 1, 1, 1, {
    drawAlbedo: (ctx, size) => paintStoneGraniteGrid(ctx, size, "albedo"),
    drawHeight: (ctx, size) => paintStoneGraniteGrid(ctx, size, "height"),
    drawRoughness: (ctx, size) => paintStoneGraniteGrid(ctx, size, "roughness"),
    normalStrength: 1.75,
  });
  const lintelPbr = textures.createPbr("duke-lintel-concrete", 1, 2, 1, {
    drawAlbedo: (ctx, size) => drawConcretePlaster(ctx, size, "albedo"),
    drawHeight: (ctx, size) => drawConcretePlaster(ctx, size, "height"),
    drawRoughness: (ctx, size) => drawConcretePlaster(ctx, size, "roughness"),
    normalStrength: 0.75,
  });
  const mahoganyPbr = textures.createPbr("duke-mahogany-wood", 1, 1, 1, {
    drawAlbedo: (ctx, size) => paintMahoganyGrain(ctx, size, "albedo"),
    drawHeight: (ctx, size) => paintMahoganyGrain(ctx, size, "height"),
    drawRoughness: (ctx, size) => paintMahoganyGrain(ctx, size, "roughness"),
    normalStrength: 0.9,
  });
  const awningPbr = textures.createPbr("duke-verdigris-awning", 1, 1, 1, {
    drawAlbedo: (ctx, size) => paintCanvasAwning(ctx, size, "albedo"),
    drawHeight: (ctx, size) => paintCanvasAwning(ctx, size, "height"),
    drawRoughness: (ctx, size) => paintCanvasAwning(ctx, size, "roughness"),
    normalStrength: 1.0,
  });
  const forecourtPbr = textures.createPbr("duke-forecourt-brick", 1, 1, 1, {
    drawAlbedo: (ctx, size) => paintBrickForecourt(ctx, size, "albedo"),
    drawHeight: (ctx, size) => paintBrickForecourt(ctx, size, "height"),
    drawRoughness: (ctx, size) => paintBrickForecourt(ctx, size, "roughness"),
    normalStrength: 1.35,
  });
  const sidewalkPbr = textures.createPbr("duke-checker-sidewalk", 1, 1, 1, {
    drawAlbedo: (ctx, size) => paintCheckerSidewalk(ctx, size, "albedo"),
    drawHeight: (ctx, size) => paintCheckerSidewalk(ctx, size, "height"),
    drawRoughness: (ctx, size) => paintCheckerSidewalk(ctx, size, "roughness"),
    normalStrength: 1.4,
  });
  const valanceMap = textures.create(
    "duke-awning-valance",
    1,
    1,
    1,
    drawValanceLabel,
  );

  return {
    stoneTileMat: new THREE.MeshPhysicalMaterial({
      color: 0xffffff,
      map: stonePbr.map,
      normalMap: stonePbr.normalMap,
      normalScale: new THREE.Vector2(0.75, 0.75),
      roughnessMap: stonePbr.roughnessMap,
      roughness: stonePbr.roughnessMap !== null ? 1.0 : 0.62,
      metalness: 0.05,
      clearcoat: 0.14,
      clearcoatRoughness: 0.46,
      envMapIntensity: 0.95,
    }),
    stoneDarkMat: new THREE.MeshStandardMaterial({
      color: 0x3f3632,
      roughness: 0.62,
      metalness: 0.12,
    }),
    lintelMat: new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: lintelPbr.map,
      normalMap: lintelPbr.normalMap,
      normalScale: new THREE.Vector2(0.35, 0.35),
      roughnessMap: lintelPbr.roughnessMap,
      roughness: lintelPbr.roughnessMap !== null ? 1.0 : 0.76,
      metalness: 0.02,
    }),
    mahoganyMat: new THREE.MeshPhysicalMaterial({
      color: 0xffffff,
      map: mahoganyPbr.map,
      normalMap: mahoganyPbr.normalMap,
      normalScale: new THREE.Vector2(0.42, 0.42),
      roughnessMap: mahoganyPbr.roughnessMap,
      roughness: mahoganyPbr.roughnessMap !== null ? 1.0 : 0.38,
      metalness: 0.06,
      clearcoat: 0.36,
      clearcoatRoughness: 0.24,
      envMapIntensity: 1.05,
    }),
    serviceDoorMat: new THREE.MeshStandardMaterial({
      color: 0xeae8e0,
      roughness: 0.5,
      metalness: 0.06,
    }),
    awningMat: new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: awningPbr.map,
      normalMap: awningPbr.normalMap,
      normalScale: new THREE.Vector2(0.5, 0.5),
      roughnessMap: awningPbr.roughnessMap,
      roughness: awningPbr.roughnessMap !== null ? 1.0 : 0.86,
      metalness: 0.02,
      side: THREE.DoubleSide,
    }),
    valanceMat: new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: valanceMap,
      roughness: 0.88,
      metalness: 0.02,
      side: THREE.DoubleSide,
    }),
    forecourtMat: new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: forecourtPbr.map,
      normalMap: forecourtPbr.normalMap,
      normalScale: new THREE.Vector2(0.55, 0.55),
      roughnessMap: forecourtPbr.roughnessMap,
      roughness: forecourtPbr.roughnessMap !== null ? 1.0 : 0.78,
      metalness: 0.03,
    }),
    sidewalkMat: new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: sidewalkPbr.map,
      normalMap: sidewalkPbr.normalMap,
      normalScale: new THREE.Vector2(0.62, 0.62),
      roughnessMap: sidewalkPbr.roughnessMap,
      roughness: sidewalkPbr.roughnessMap !== null ? 1.0 : 0.8,
      metalness: 0.03,
    }),
    curbMat: new THREE.MeshStandardMaterial({
      color: 0x9f9d96,
      roughness: 0.74,
      metalness: 0.05,
    }),
    terracottaMat: new THREE.MeshStandardMaterial({
      color: 0xa95b3f,
      roughness: 0.8,
      metalness: 0.03,
    }),
    ironMat: new THREE.MeshStandardMaterial({
      color: 0x262a2d,
      roughness: 0.44,
      metalness: 0.68,
    }),
  };
}

/** Keeps square granite mortar courses aligned continuously across abutting exterior faces. */
function addStoneBox(
  parent: THREE.Group,
  mats: DukeScalaExteriorMaterials,
  size: readonly [number, number, number],
  center: readonly [number, number, number],
  name?: string,
): THREE.Mesh {
  const geo = new THREE.BoxGeometry(size[0], size[1], size[2]);
  setTileCoordinates(geo, 0.5);
  const pos = geo.getAttribute("position");
  const norm = geo.getAttribute("normal");
  const uv = geo.getAttribute("uv");
  for (let i = 0; i < pos.count; i += 1) {
    const uShift = Math.abs(norm.getX(i)) > 0.5 ? center[2] : center[0];
    const vShift = Math.abs(norm.getY(i)) > 0.5 ? center[2] : center[1];
    uv.setXY(i, uv.getX(i) + uShift * 0.5, uv.getY(i) + vShift * 0.5);
  }
  uv.needsUpdate = true;
  const mesh = new THREE.Mesh(geo, mats.stoneTileMat);
  mesh.position.set(center[0], center[1], center[2]);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  if (name !== undefined) mesh.name = name;
  parent.add(mesh);
  return mesh;
}

function addPavedBox(
  parent: THREE.Group,
  material: THREE.Material,
  size: readonly [number, number, number],
  center: readonly [number, number, number],
  uvPerMeter: number,
  name?: string,
): THREE.Mesh {
  const geo = new THREE.BoxGeometry(size[0], size[1], size[2]);
  setTileCoordinates(geo, uvPerMeter);
  const mesh = new THREE.Mesh(geo, material);
  mesh.position.set(center[0], center[1], center[2]);
  mesh.receiveShadow = true;
  if (name !== undefined) mesh.name = name;
  parent.add(mesh);
  return mesh;
}

function createBotanicalLeafBlade(): THREE.BufferGeometry {
  const verts = new Float32Array([
    0, 0, 0, -0.028, 0.008, 0.032, 0.028, 0.008, 0.032, 0, -0.005, 0.078,
  ]);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(verts, 3));
  geo.setIndex([0, 2, 1, 1, 2, 3]);
  geo.computeVertexNormals();
  return geo;
}

function nextPseudoUnit(state: { value: number }): number {
  state.value = (state.value * 1664525 + 1013904223) >>> 0;
  return state.value / 4294967296;
}

const LEAF_PALETTE = [
  new THREE.Color(0x3a5d2e),
  new THREE.Color(0x4b7438),
  new THREE.Color(0x2d4b24),
  new THREE.Color(0x5c8442),
  new THREE.Color(0x35532a),
] as const;

function addInstancedLeaves(
  parent: THREE.Group,
  leafGeo: THREE.BufferGeometry,
  leafMat: THREE.Material,
  count: number,
  seed: number,
  placeLeaf: (
    rng: { value: number },
    dummy: THREE.Object3D,
    index: number,
  ) => void,
): void {
  const mesh = new THREE.InstancedMesh(leafGeo, leafMat, count);
  const rng = { value: seed >>> 0 };
  const dummy = new THREE.Object3D();
  for (let i = 0; i < count; i += 1) {
    placeLeaf(rng, dummy, i);
    dummy.updateMatrix();
    mesh.setMatrixAt(i, dummy.matrix);
    mesh.setColorAt(i, LEAF_PALETTE[i % LEAF_PALETTE.length]!);
  }
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor !== null) mesh.instanceColor.needsUpdate = true;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  parent.add(mesh);
}

/** Instanced botanical leaves arranged in organic spray clusters (no smooth spherical blobs). */
function addLeafSprayCloud(
  parent: THREE.Group,
  leafGeo: THREE.BufferGeometry,
  leafMat: THREE.Material,
  origin: readonly [number, number, number],
  radii: readonly [number, number, number],
  count: number,
  leafScale: number,
  seed: number,
): void {
  addInstancedLeaves(parent, leafGeo, leafMat, count, seed, (rng, dummy) => {
    const theta = nextPseudoUnit(rng) * Math.PI * 2;
    const phi = Math.acos(2 * nextPseudoUnit(rng) - 1);
    const shell = 0.35 + Math.pow(nextPseudoUnit(rng), 0.55) * 0.65;
    dummy.position.set(
      origin[0] + Math.sin(phi) * Math.cos(theta) * radii[0] * shell,
      origin[1] + Math.cos(phi) * radii[1] * shell,
      origin[2] + Math.sin(phi) * Math.sin(theta) * radii[2] * shell,
    );
    dummy.rotation.set(
      (nextPseudoUnit(rng) - 0.5) * 1.4,
      theta + (nextPseudoUnit(rng) - 0.5) * 1.1,
      (nextPseudoUnit(rng) - 0.5) * 1.0,
    );
    const s = leafScale * (0.72 + nextPseudoUnit(rng) * 0.62);
    dummy.scale.set(s, s, s);
  });
}

function buildPottedShrub(
  mats: DukeScalaExteriorMaterials,
  soilMat: THREE.Material,
  barkMat: THREE.Material,
  leafGeo: THREE.BufferGeometry,
  leafMat: THREE.Material,
  potRadius: number,
  potHeight: number,
  crownScale: number,
  seed: number,
): THREE.Group {
  const group = new THREE.Group();
  const pot = new THREE.Mesh(
    new THREE.CylinderGeometry(potRadius, potRadius * 0.72, potHeight, 16),
    mats.terracottaMat,
  );
  pot.position.y = potHeight * 0.5;
  pot.castShadow = true;
  pot.receiveShadow = true;

  const rim = new THREE.Mesh(
    new THREE.CylinderGeometry(
      potRadius * 1.07,
      potRadius * 1.03,
      potHeight * 0.16,
      16,
    ),
    mats.terracottaMat,
  );
  rim.position.y = potHeight - potHeight * 0.08;

  const soil = new THREE.Mesh(
    new THREE.CylinderGeometry(potRadius * 0.9, potRadius * 0.9, 0.02, 14),
    soilMat,
  );
  soil.position.y = potHeight - 0.015;
  group.add(pot, rim, soil);

  // Slender woody stems rising out of the pot into layered leaf sprays
  for (let b = 0; b < 4; b += 1) {
    const angle = b * 1.57 + seed * 0.4;
    const h = (0.38 + (b % 2) * 0.16) * crownScale;
    const stem = new THREE.Mesh(
      new THREE.CylinderGeometry(0.008, 0.015, h, 6),
      barkMat,
    );
    stem.position.set(
      Math.cos(angle) * 0.045 * crownScale,
      potHeight + h * 0.45,
      Math.sin(angle) * 0.045 * crownScale,
    );
    stem.rotation.z = Math.cos(angle) * 0.18;
    stem.rotation.x = Math.sin(angle) * 0.18;
    group.add(stem);
  }

  addLeafSprayCloud(
    group,
    leafGeo,
    leafMat,
    [0, potHeight + 0.34 * crownScale, 0],
    [0.29 * crownScale, 0.36 * crownScale, 0.29 * crownScale],
    Math.round(240 * crownScale),
    1.15,
    seed * 73 + 19,
  );
  return group;
}

function buildGardenHedgeStrip(
  mats: DukeScalaExteriorMaterials,
  soilMat: THREE.Material,
  leafGeo: THREE.BufferGeometry,
  leafMat: THREE.Material,
  hedgeCoreMat: THREE.Material,
  width: number,
  depth: number,
  hedgeHeight: number,
  withIronFence: boolean,
  seed: number,
): THREE.Group {
  const group = new THREE.Group();
  const curbH = 0.2;
  const curb = new THREE.Mesh(
    new RoundedBoxGeometry(width, curbH, depth, 2, 0.012),
    mats.curbMat,
  );
  curb.position.y = curbH * 0.5;
  curb.castShadow = true;
  curb.receiveShadow = true;

  const soil = new THREE.Mesh(
    new THREE.BoxGeometry(width - 0.1, 0.03, depth - 0.1),
    soilMat,
  );
  soil.position.y = curbH - 0.005;
  group.add(curb, soil);

  // Shaded inner hedge mass wrapped in crisp instanced boxwood foliage leaves
  const coreH = Math.max(0.24, hedgeHeight - 0.18);
  const core = new THREE.Mesh(
    new RoundedBoxGeometry(width - 0.24, coreH, depth - 0.24, 2, 0.06),
    hedgeCoreMat,
  );
  core.position.y = curbH + coreH * 0.5 - 0.02;
  core.castShadow = true;
  core.receiveShadow = true;
  group.add(core);

  const leafCount = Math.min(620, Math.round(width * depth * 280));
  addInstancedLeaves(
    group,
    leafGeo,
    leafMat,
    leafCount,
    seed * 97 + 13,
    (rng, dummy) => {
      const lx = (nextPseudoUnit(rng) - 0.5) * (width - 0.12);
      const lz = (nextPseudoUnit(rng) - 0.5) * (depth - 0.12);
      const arch =
        1 -
        0.22 *
          ((lx / (width * 0.5)) ** 2 * 0.4 + (lz / (depth * 0.5)) ** 2 * 0.6);
      const ly =
        curbH + 0.08 + nextPseudoUnit(rng) * (hedgeHeight - 0.16) * arch;
      dummy.position.set(lx, ly, lz);
      dummy.rotation.set(
        (nextPseudoUnit(rng) - 0.5) * 1.4,
        nextPseudoUnit(rng) * Math.PI * 2,
        (nextPseudoUnit(rng) - 0.5) * 1.2,
      );
      const s = 0.95 + nextPseudoUnit(rng) * 0.65;
      dummy.scale.set(s, s, s);
    },
  );

  if (withIronFence) {
    const railH = 0.56;
    const frontZ = depth * 0.5 - 0.03;
    for (const ry of [curbH + 0.1, curbH + railH]) {
      const bar = new THREE.Mesh(
        new THREE.BoxGeometry(width - 0.06, 0.022, 0.022),
        mats.ironMat,
      );
      bar.position.set(0, ry, frontZ);
      group.add(bar);
    }
    const pickets = Math.max(4, Math.round(width / 0.16));
    for (let p = 0; p <= pickets; p += 1) {
      const px = -width * 0.46 + (width * 0.92 * p) / pickets;
      const picket = new THREE.Mesh(
        new THREE.BoxGeometry(0.016, railH + 0.04, 0.016),
        mats.ironMat,
      );
      picket.position.set(px, curbH + railH * 0.5, frontZ);
      group.add(picket);
    }
  }

  return group;
}

function buildDukeScalaAwning(
  mats: DukeScalaExteriorMaterials,
  warmBulbMat: THREE.Material,
): THREE.Group {
  const awning = new THREE.Group();
  awning.name = "duke-scala-awning";

  const rollerMat = new THREE.MeshStandardMaterial({
    color: 0xe6e4dc,
    roughness: 0.36,
    metalness: 0.28,
  });

  // White/cream cassette bar above the green canvas (exact Street View detail)
  const cassette = new THREE.Mesh(
    new RoundedBoxGeometry(4.06, 0.085, 0.11, 2, 0.012),
    rollerMat,
  );
  cassette.position.set(-0.52, 2.46, 3.89);
  cassette.castShadow = true;
  awning.add(cassette);

  // Sloped aged verdigris green canvas canopy
  const slopeLen = 0.66;
  const slopeAngle = 0.26;
  const canopy = new THREE.Mesh(
    new THREE.BoxGeometry(3.98, 0.018, slopeLen),
    mats.awningMat,
  );
  canopy.position.set(-0.52, 2.36, 4.18);
  canopy.rotation.x = slopeAngle;
  canopy.castShadow = true;
  canopy.receiveShadow = true;
  awning.add(canopy);

  // Front roller hem bar & vertical drop valance with subtle "Kiji" lettering
  const frontBar = new THREE.Mesh(
    new THREE.CylinderGeometry(0.018, 0.018, 4.0, 12),
    mats.ironMat,
  );
  frontBar.rotation.z = Math.PI * 0.5;
  frontBar.position.set(-0.52, 2.275, 4.49);

  const valance = new THREE.Mesh(
    new THREE.PlaneGeometry(3.98, 0.11),
    mats.valanceMat,
  );
  valance.position.set(-0.52, 2.22, 4.505);
  awning.add(frontBar, valance);

  // Twin side folding support arms & compact dark spotlights beneath the awning
  for (const ax of [-2.42, 1.38]) {
    const arm = new THREE.Mesh(
      new THREE.BoxGeometry(0.026, 0.026, 0.56),
      mats.ironMat,
    );
    arm.position.set(ax, 2.33, 4.18);
    arm.rotation.x = slopeAngle;
    awning.add(arm);
  }
  for (const sx of [-2.22, 1.16]) {
    const hood = new THREE.Mesh(
      new THREE.CylinderGeometry(0.032, 0.048, 0.09, 12),
      mats.ironMat,
    );
    hood.position.set(sx, 2.3, 3.74);
    hood.rotation.x = 0.25;
    const bulb = new THREE.Mesh(
      new THREE.SphereGeometry(0.024, 10, 8),
      warmBulbMat,
    );
    bulb.position.set(sx, 2.26, 3.755);
    awning.add(hood, bulb);
  }

  return awning;
}

function addDukeScalaFullElevation(
  parent: THREE.Group,
  spec: BakeryFloorPlanSpec,
  mats: DukeScalaExteriorMaterials,
  barkMat: THREE.Material,
  leafGeo: THREE.BufferGeometry,
  leafMat: THREE.Material,
): void {
  const upper = new THREE.Group();
  upper.name = "duke-scala-2f-facade";

  const lintelBotY = 2.46;
  const lintelTopY = 3.22;
  const lintelH = lintelTopY - lintelBotY;
  const facadeTopY = 6.18;
  const facadeH = facadeTopY - lintelTopY;

  // 1. Covered piloti dark ceiling soffit & rear recessed enclosure wall
  const soffitMat = new THREE.MeshStandardMaterial({
    color: 0x3b3936,
    roughness: 0.9,
  });
  const pilotiSoffit = new THREE.Mesh(
    new THREE.BoxGeometry(2.42, 0.08, 7.22),
    soffitMat,
  );
  pilotiSoffit.position.set(-3.84, lintelBotY + 0.02, 0.26);
  const pilotiRear = new THREE.Mesh(
    new THREE.BoxGeometry(2.44, lintelBotY, 0.16),
    soffitMat,
  );
  pilotiRear.position.set(-3.84, lintelBotY * 0.5, -3.275);
  upper.add(pilotiSoffit, pilotiRear);

  // 2. Continuous smooth sage-taupe precast concrete lintel flush with x = 2.64 east plane
  const lintel = new THREE.Mesh(
    new THREE.BoxGeometry(7.71, lintelH, 0.8),
    mats.lintelMat,
  );
  lintel.position.set(-1.215, lintelBotY + lintelH * 0.5, 3.48);
  lintel.castShadow = true;
  lintel.receiveShadow = true;
  upper.add(lintel);

  // 3. 2F stone-tiled front wall segmented around 3 tall recessed vertical windows
  const winXs = [-4.05, -1.78, 0.48] as const;
  const winW = 0.94;
  const winBotY = 3.3;
  const winTopY = 5.48;
  const winH = winTopY - winBotY;
  const spanEdges = [
    [-5.07, winXs[0] - winW * 0.5],
    [winXs[0] + winW * 0.5, winXs[1] - winW * 0.5],
    [winXs[1] + winW * 0.5, winXs[2] - winW * 0.5],
    [winXs[2] + winW * 0.5, 2.64],
  ] as const;

  for (const [x0, x1] of spanEdges) {
    addStoneBox(
      upper,
      mats,
      [x1 - x0, facadeH, 0.42],
      [(x0 + x1) * 0.5, lintelTopY + facadeH * 0.5, 3.67],
    );
  }

  const spandrelMat = new THREE.MeshStandardMaterial({
    color: 0xd0d1cb,
    roughness: 0.7,
    metalness: 0.04,
  });
  const curtainMat = new THREE.MeshStandardMaterial({
    color: 0xe3e4d8,
    roughness: 0.92,
  });
  const upperGlassMat = new THREE.MeshPhysicalMaterial({
    color: 0x8da0a8,
    transparent: true,
    opacity: 0.42,
    roughness: 0.08,
    metalness: 0.25,
    reflectivity: 0.82,
    depthWrite: false,
  });
  const sashMat = new THREE.MeshStandardMaterial({
    color: 0x5c5852,
    roughness: 0.46,
    metalness: 0.5,
  });
  const railMat = new THREE.MeshStandardMaterial({
    color: 0xb4b6b0,
    roughness: 0.34,
    metalness: 0.65,
  });

  for (const wx of winXs) {
    // Low stone sill under window & smooth pale concrete spandrel panel above window
    addStoneBox(
      upper,
      mats,
      [winW + 0.02, winBotY - lintelTopY, 0.42],
      [wx, (lintelTopY + winBotY) * 0.5, 3.67],
    );
    const spandrelH = facadeTopY - winTopY;
    const spandrel = new THREE.Mesh(
      new THREE.BoxGeometry(winW, spandrelH, 0.28),
      spandrelMat,
    );
    spandrel.position.set(wx, winTopY + spandrelH * 0.5, 3.68);
    upper.add(spandrel);

    // Recessed window backing curtain, aluminum jambs/transom, guard rails & reflective glass
    const curtain = new THREE.Mesh(
      new THREE.BoxGeometry(winW - 0.08, winH - 0.06, 0.04),
      curtainMat,
    );
    curtain.position.set(wx, winBotY + winH * 0.5, 3.55);
    const glass = new THREE.Mesh(
      new THREE.BoxGeometry(winW - 0.08, winH - 0.06, 0.016),
      upperGlassMat,
    );
    glass.position.set(wx, winBotY + winH * 0.5, 3.62);
    const transom = new THREE.Mesh(
      new THREE.BoxGeometry(winW, 0.06, 0.14),
      sashMat,
    );
    transom.position.set(wx, winBotY + winH * 0.36, 3.66);
    const sillBar = new THREE.Mesh(
      new THREE.BoxGeometry(winW + 0.04, 0.045, 0.18),
      sashMat,
    );
    sillBar.position.set(wx, winBotY + 0.02, 3.74);
    const headBar = new THREE.Mesh(
      new THREE.BoxGeometry(winW + 0.04, 0.045, 0.18),
      sashMat,
    );
    headBar.position.set(wx, winTopY - 0.02, 3.74);
    upper.add(curtain, glass, transom, sillBar, headBar);

    for (const side of [-1, 1]) {
      const jamb = new THREE.Mesh(
        new THREE.BoxGeometry(0.045, winH, 0.16),
        sashMat,
      );
      jamb.position.set(
        wx + side * (winW * 0.5 - 0.02),
        winBotY + winH * 0.5,
        3.68,
      );
      upper.add(jamb);
    }
    for (const guardOff of [0.1, 0.2]) {
      const guard = new THREE.Mesh(
        new THREE.CylinderGeometry(0.008, 0.008, winW - 0.08, 8),
        railMat,
      );
      guard.rotation.z = Math.PI * 0.5;
      guard.position.set(wx, winBotY + winH * 0.36 + guardOff, 3.69);
      upper.add(guard);
    }
  }

  // 4. Molded cornice band & razor-flush upper side/rear stone returns (outer east plane x = 2.64)
  const cornice = new THREE.Mesh(
    new THREE.BoxGeometry(7.82, 0.18, 0.9),
    mats.stoneDarkMat,
  );
  cornice.position.set(-1.215, facadeTopY + 0.09, 3.48);
  upper.add(cornice);

  const upperReturnH = facadeTopY - spec.ceilingHeight;
  addStoneBox(
    upper,
    mats,
    [0.2, upperReturnH, 7.22],
    [2.54, spec.ceilingHeight + upperReturnH * 0.5, 0.26],
  );
  addStoneBox(
    upper,
    mats,
    [0.24, facadeTopY - lintelBotY, 7.22],
    [-4.95, lintelBotY + (facadeTopY - lintelBotY) * 0.5, 0.26],
  );
  addStoneBox(
    upper,
    mats,
    [7.71, upperReturnH, 0.2],
    [-1.215, spec.ceilingHeight + upperReturnH * 0.5, -3.275],
  );

  // 5. Interior ceiling plane (visible from below, transparent from above)
  const ceiling = new THREE.Mesh(
    new THREE.PlaneGeometry(spec.width, spec.depth),
    new THREE.MeshStandardMaterial({
      color: 0xebe8df,
      roughness: 0.9,
      shadowSide: THREE.BackSide,
    }),
  );
  ceiling.rotation.x = Math.PI * 0.5;
  ceiling.position.set(0, spec.ceilingHeight, 0);
  ceiling.name = "duke-scala-ceiling";
  upper.add(ceiling);

  // 6. Airy right-side street zelkova tree with branching limbs & instanced foliage
  const trunk = new THREE.Mesh(
    new THREE.CylinderGeometry(0.065, 0.11, 2.6, 10),
    barkMat,
  );
  trunk.position.set(3.72, 1.45, 4.18);
  trunk.rotation.z = 0.07;
  trunk.castShadow = true;
  upper.add(trunk);

  const branches: readonly (readonly [
    number,
    number,
    number,
    number,
    number,
  ])[] = [
    [3.42, 3.05, 4.12, 0.52, -0.1],
    [3.98, 3.12, 3.92, -0.45, 0.18],
    [3.65, 3.32, 4.46, 0.12, 0.42],
  ];
  for (const [bx, by, bz, rz, rx] of branches) {
    const limb = new THREE.Mesh(
      new THREE.CylinderGeometry(0.025, 0.048, 1.15, 7),
      barkMat,
    );
    limb.position.set(bx, by, bz);
    limb.rotation.set(rx, 0, rz);
    limb.castShadow = true;
    upper.add(limb);
  }
  addLeafSprayCloud(
    upper,
    leafGeo,
    leafMat,
    [3.66, 3.68, 4.16],
    [1.08, 0.92, 0.98],
    780,
    1.55,
    4421,
  );

  parent.add(upper);
}

export function buildDukeScalaExteriorContext(
  spec: BakeryFloorPlanSpec,
  mats: DukeScalaExteriorMaterials,
  brassMat: THREE.Material,
  wainscotMat: THREE.Material,
  ceramicMat: THREE.Material,
  wallHeightMode: WallHeightMode,
): THREE.Group {
  const group = new THREE.Group();
  group.name = "storefront-threshold";

  const isFull = wallHeightMode === "full";
  const portalH = isFull ? 2.46 : 2.25;
  const pilotiWallH = isFull ? 2.46 : 1.28;

  const soilMat = new THREE.MeshStandardMaterial({
    color: 0x3b2d23,
    roughness: 0.95,
  });
  const barkMat = new THREE.MeshStandardMaterial({
    color: 0x5a483a,
    roughness: 0.9,
  });
  const warmBulbMat = new THREE.MeshStandardMaterial({
    color: 0xfff3d4,
    emissive: 0xffc668,
    emissiveIntensity: 1.25,
    roughness: 0.2,
  });
  const hedgeCoreMat = new THREE.MeshStandardMaterial({
    color: 0x263f20,
    roughness: 0.92,
  });
  const leafMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.72,
    metalness: 0.02,
    side: THREE.DoubleSide,
  });
  const leafGeo = createBotanicalLeafBlade();

  // 1. Brick-paver forecourt & covered left piloti passage + Nihonbashi checkerboard sidewalk
  addPavedBox(
    group,
    mats.forecourtMat,
    [9.4, 0.056, 1.72],
    [-0.45, -0.044, 4.13],
    0.85,
    "duke-scala-forecourt",
  );
  addPavedBox(
    group,
    mats.forecourtMat,
    [2.52, 0.056, 6.66],
    [-3.88, -0.044, -0.02],
    0.85,
    "duke-scala-piloti-floor",
  );
  addPavedBox(
    group,
    mats.sidewalkMat,
    [9.68, 0.058, 1.28],
    [-0.45, -0.046, 5.62],
    0.8,
    "storefront-sidewalk-apron",
  );

  // Inner granite divider & outer street curb
  const innerDivider = new THREE.Mesh(
    new THREE.BoxGeometry(9.68, 0.06, 0.09),
    mats.curbMat,
  );
  innerDivider.position.set(-0.45, -0.044, 4.98);
  innerDivider.receiveShadow = true;

  const outerCurb = new THREE.Mesh(
    new RoundedBoxGeometry(9.68, 0.072, 0.14, 2, 0.012),
    mats.curbMat,
  );
  outerCurb.name = "storefront-street-curb";
  outerCurb.position.set(-0.45, -0.04, 6.32);
  outerCurb.receiveShadow = true;
  group.add(innerDivider, outerCurb);

  // 2. Architectural stone piers framing the storefront recess & left piloti passage
  // SW stone cheek pier (wing wall stub clear of door-front-west at x >= -2.48)
  addStoneBox(
    group,
    mats,
    [0.24, portalH, 0.62],
    [-2.63, portalH * 0.5, 3.58],
    "duke-scala-sw-cheek-pier",
  );
  // SE stone pier forward return flush with wall-east outer face (x = 2.64) and clear of door-front-entry (x <= 1.41)
  addStoneBox(
    group,
    mats,
    [1.18, portalH, 0.615],
    [2.05, portalH * 0.5, 3.582],
    "duke-scala-se-pier-return",
  );
  // Left piloti outer structural stone pier & left lane boundary wall
  addStoneBox(
    group,
    mats,
    [0.54, pilotiWallH, 0.78],
    [-4.8, pilotiWallH * 0.5, 3.49],
    "duke-scala-piloti-left-pier",
  );
  addStoneBox(
    group,
    mats,
    [0.24, pilotiWallH, 6.46],
    [-4.95, pilotiWallH * 0.5, -0.12],
    "duke-scala-piloti-west-wall",
  );

  // Cutaway stone coping caps & compact storefront precast fascia header in cutaway mode
  if (!isFull) {
    const leftPierCap = new THREE.Mesh(
      new THREE.BoxGeometry(0.56, 0.024, 0.8),
      mats.stoneDarkMat,
    );
    leftPierCap.position.set(-4.8, pilotiWallH + 0.012, 3.49);
    const leftWallCap = new THREE.Mesh(
      new THREE.BoxGeometry(0.26, 0.024, 6.48),
      mats.stoneDarkMat,
    );
    leftWallCap.position.set(-4.95, pilotiWallH + 0.012, -0.12);

    // Compact smooth concrete header beam uniting SW pier, storefront head, SE pier, and awning
    const cutawayHeader = new THREE.Mesh(
      new THREE.BoxGeometry(5.4, 0.3, 0.64),
      mats.lintelMat,
    );
    cutawayHeader.name = "duke-scala-storefront-lintel";
    cutawayHeader.position.set(-0.05, portalH + 0.15, 3.57);
    cutawayHeader.castShadow = true;
    cutawayHeader.receiveShadow = true;

    const headerCap = new THREE.Mesh(
      new THREE.BoxGeometry(5.42, 0.024, 0.66),
      mats.stoneDarkMat,
    );
    headerCap.position.set(-0.05, portalH + 0.312, 3.57);
    group.add(leftPierCap, leftWallCap, cutawayHeader, headerCap);
  }

  // 3. Verdigris green sloped storefront awning & warm piloti passage sconce
  group.add(buildDukeScalaAwning(mats, warmBulbMat));

  const pilotiSconceY = isFull ? 1.98 : 1.12;
  const sconceGlobe = new THREE.Mesh(
    new THREE.SphereGeometry(0.042, 12, 10),
    warmBulbMat,
  );
  sconceGlobe.position.set(-2.67, pilotiSconceY, 2.02);
  const pilotiLight = new THREE.PointLight(0xffbd72, 1.35, 3.2, 2.0);
  pilotiLight.name = "duke-scala-piloti-light";
  pilotiLight.position.set(-2.95, pilotiSconceY - 0.08, 1.85);
  group.add(sconceGlobe, pilotiLight);

  // 4. Welcome mat in front of door-front-entry & timber/cream A-frame menu board
  const welcomeMat = new THREE.Group();
  welcomeMat.name = "storefront-welcome-mat";
  welcomeMat.position.set(0.99, -0.012, 3.62);
  const matRim = new THREE.Mesh(
    new THREE.BoxGeometry(0.8, 0.006, 0.36),
    brassMat,
  );
  const matCore = new THREE.Mesh(
    new THREE.BoxGeometry(0.76, 0.008, 0.32),
    mats.stoneDarkMat,
  );
  matCore.position.y = 0.002;
  welcomeMat.add(matRim, matCore);
  group.add(welcomeMat);

  const menuBoard = new THREE.Group();
  menuBoard.name = "storefront-menu-board";
  menuBoard.position.set(1.94, -0.014, 4.44);
  menuBoard.rotation.y = -0.24;
  for (const zSign of [-1, 1]) {
    const board = new THREE.Mesh(
      new RoundedBoxGeometry(0.38, 0.58, 0.022, 2, 0.004),
      wainscotMat,
    );
    board.position.set(0, 0.3, zSign * 0.09);
    board.rotation.x = zSign * -0.18;
    board.castShadow = true;
    const poster = new THREE.Mesh(
      new THREE.BoxGeometry(0.3, 0.42, 0.006),
      ceramicMat,
    );
    poster.position.set(0, 0.31, zSign * 0.104);
    poster.rotation.x = zSign * -0.18;
    menuBoard.add(board, poster);
  }
  group.add(menuBoard);

  // 5. Lush terracotta potted foliage & Tokyo garden hedges (tucked along facade, clear of door swings)
  const leftShrub = buildPottedShrub(
    mats,
    soilMat,
    barkMat,
    leafGeo,
    leafMat,
    0.22,
    0.34,
    1.15,
    3,
  );
  leftShrub.position.set(-2.86, -0.014, 4.12);
  const rightPotA = buildPottedShrub(
    mats,
    soilMat,
    barkMat,
    leafGeo,
    leafMat,
    0.17,
    0.28,
    0.88,
    19,
  );
  rightPotA.position.set(1.74, -0.014, 4.02);
  const rightPotB = buildPottedShrub(
    mats,
    soilMat,
    barkMat,
    leafGeo,
    leafMat,
    0.15,
    0.24,
    0.72,
    27,
  );
  rightPotB.position.set(2.3, -0.014, 4.04);
  group.add(leftShrub, rightPotA, rightPotB);

  const eastGardenHedge = buildGardenHedgeStrip(
    mats,
    soilMat,
    leafGeo,
    leafMat,
    hedgeCoreMat,
    1.46,
    1.56,
    0.74,
    true,
    41,
  );
  eastGardenHedge.position.set(3.48, -0.014, 3.88);
  const leftStreetHedge = buildGardenHedgeStrip(
    mats,
    soilMat,
    leafGeo,
    leafMat,
    hedgeCoreMat,
    1.58,
    0.66,
    0.58,
    false,
    53,
  );
  leftStreetHedge.position.set(-4.35, -0.016, 5.76);
  const rightStreetHedge = buildGardenHedgeStrip(
    mats,
    soilMat,
    leafGeo,
    leafMat,
    hedgeCoreMat,
    1.42,
    0.66,
    0.58,
    false,
    67,
  );
  rightStreetHedge.position.set(3.55, -0.016, 5.76);
  group.add(eastGardenHedge, leftStreetHedge, rightStreetHedge);

  // 6. Full-height 2F stone facade, 3 vertical windows, piloti soffit & garden tree
  if (isFull) {
    addDukeScalaFullElevation(group, spec, mats, barkMat, leafGeo, leafMat);
  }

  for (const node of group.getObjectsByProperty("isObject3D", true)) {
    if (node instanceof THREE.Mesh) node.raycast = ignoreExteriorRaycast;
  }
  return group;
}
