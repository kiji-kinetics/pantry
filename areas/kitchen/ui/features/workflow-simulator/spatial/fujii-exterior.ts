import { extrudeFloorPolygon } from "./floor-plan-geometry";
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import type { BakeryFloorPlanSpec } from "@kiji-kinetics/production-simulation/floor/bakery-room";
import { FloorPlanTextures } from "./floor-plan-materials";

function shopSign(
  width: number,
  height: number,
  background: string,
  lines: readonly (readonly [string, number, number, string])[],
  pie = false,
) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d")!;
  if (background) {
    ctx.fillStyle = background;
    ctx.fillRect(0, 0, width, height);
  }
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = pie ? "#202d42" : "#fff1ce";
  if (!background) {
    ctx.shadowColor = "#ffad50";
    ctx.shadowBlur = 22;
  }
  for (const [text, x, y, font] of lines) {
    ctx.font = font;
    ctx.fillText(text, x, y);
  }
  if (pie) {
    ctx.translate(0, height - width);
    ctx.scale(width / 400, width / 400);
    ctx.lineWidth = 10;
    ctx.strokeStyle = "#1b2e44";
    ctx.lineJoin = "round";
    ctx.lineCap = "round";
    ctx.stroke(
      new Path2D(
        "M90 200 Q95 177 120 180 Q160 138 200 155 Q240 138 280 180 Q305 177 310 200 Q310 218 287 214 L268 275 Q200 287 132 275 L113 214 Q90 218 90 200 M113 214 Q130 199 150 214 T190 214 T230 214 T270 214 L287 214 M165 125 C180 109 149 99 165 80 M200 122 C215 105 184 95 200 71 M235 125 C250 109 219 99 235 80",
      ),
    );
  }
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  return new THREE.MeshBasicMaterial({
    map,
    transparent: !background,
    toneMapped: false,
  });
}
function addKijiSigns(
  group: THREE.Group,
  roof: THREE.Group,
  brass: THREE.Material,
  frame: THREE.Material,
  edge: number,
) {
  const rodZ = edge - 0.39;
  addFacadeBox(roof, brass, [1.97, 0.026, 0.026], [-0.985, 2.414, rodZ]);
  for (const [x, label, font] of [
    [-1.46, "Kiji", "154px Georgia, serif"],
    [-0.51, "焼きたてパイと珈琲", "78px serif"],
  ] as const) {
    const ink = shopSign(1100, 320, "#18263b", [[label, 550, 165, font]]);
    addFacadeBox(roof, ink, [0.935, 0.32, 0.009], [x, 2.236, rodZ]);
    for (let i = -2; i <= 2; i++)
      addFacadeBox(
        roof,
        frame,
        [0.04, 0.068, 0.034],
        [x + i * 0.203, 2.402, rodZ],
      );
  }
  const menu = shopSign(
    400,
    720,
    "#ffeac1",
    [
      ["本日のパイ", 200, 89, "49px serif"],
      ["ビーフパイ　¥650", 200, 205, "38px serif"],
      ["チキンパイ　¥600", 200, 283, "38px serif"],
    ],
    true,
  );
  addFacadeBox(group, brass, [0.355, 0.627, 0.048], [0.175, 1.46, 3.745]);
  addFacadeBox(group, menu, [0.338, 0.61, 0.005], [0.175, 1.46, 3.772]);
  const badge = new THREE.Group();
  badge.position.set(0.44, 2.24, 4.07);
  badge.rotation.y = 0.48;
  addFacadeBox(group, frame, [0.055, 0.137, 0.35], [0.44, 2.24, 3.89]);
  const rim = new THREE.Mesh(
    new THREE.CylinderGeometry(0.233, 0.233, 0.094, 64),
    frame,
  );
  rim.rotation.x = Math.PI / 2;
  badge.add(rim);
  const emblem = shopSign(512, 512, "#ffeac1", [], true);
  for (const side of [-1, 1]) {
    const face = new THREE.Mesh(new THREE.CircleGeometry(0.217, 64), emblem);
    face.position.z = side * 0.048;
    if (side < 0) face.rotation.y = Math.PI;
    badge.add(face);
  }
  group.add(badge);
  const fascia = shopSign(2400, 340, "", [
    ["Kiji", 387, 154, "262px Georgia, serif"],
    ["焼きたてパイと珈琲", 1500, 165, "155px serif"],
  ]);
  const letters = new THREE.Mesh(new THREE.PlaneGeometry(2.86, 0.405), fascia);
  letters.rotation.y = Math.atan2(3.15, 0.74);
  letters.position.set(1.77 + 0.093, 2.4, 2.025 + 0.022);
  group.add(letters);
}

const FUJII_NAVY_DARK_HEX = 0x2a3542;

const WHITE_TILE_WALL_IDS: ReadonlySet<string> = new Set([
  "wall-entry-jamb",
  "wall-sw-notch-v",
  "wall-sw-notch-h",
]);

function noopRaycast(): void {
  /* Exterior context props never intercept interior pointer rays. */
}

function pointInPolygon(
  px: number,
  pz: number,
  polygon: readonly (readonly [number, number])[],
): boolean {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i, i += 1) {
    const a = polygon[i]!;
    const b = polygon[j]!;
    if (
      a[1] > pz !== b[1] > pz &&
      px < ((b[0] - a[0]) * (pz - a[1])) / (b[1] - a[1]) + a[0]
    ) {
      inside = !inside;
    }
  }
  return inside;
}

/**
 * Returns +1 if wall-local +Z points outside the room polygon, or -1 if -Z points outside.
 */
export function wallOutwardLocalZSign(
  x0: number,
  z0: number,
  x1: number,
  z1: number,
  polygon: readonly (readonly [number, number])[],
): 1 | -1 {
  const dx = x1 - x0;
  const dz = z1 - z0;
  const len = Math.hypot(dx, dz);
  if (len < 1e-4) return 1;
  // Wall group rotates around Y by -atan2(dz, dx), so local +Z maps to world (-dz/len, 0, +dx/len).
  const nx = -dz / len;
  const nz = dx / len;
  const mx = (x0 + x1) * 0.5;
  const mz = (z0 + z1) * 0.5;
  return pointInPolygon(mx + nx * 0.25, mz + nz * 0.25, polygon) ? -1 : 1;
}

export function isFujiiWhiteTileWall(wallId: string): boolean {
  return WHITE_TILE_WALL_IDS.has(wallId);
}

function drawWhiteGridTileAlbedo(
  ctx: CanvasRenderingContext2D,
  size: number,
): void {
  ctx.fillStyle = "#eef1f3";
  ctx.fillRect(0, 0, size, size);
  const cells = 8;
  const step = size / cells;
  const grout = Math.max(2, Math.round(size * 0.0085));

  for (let r = 0; r < cells; r += 1) {
    for (let c = 0; c < cells; c += 1) {
      const shade = 197 + ((r * 7 + c * 11) % 16);
      ctx.fillStyle = `rgb(${shade}, ${shade + 2}, ${shade + 4})`;
      ctx.fillRect(
        c * step + grout * 0.5,
        r * step + grout * 0.5,
        step - grout,
        step - grout,
      );
      // Subtle top-left ceramic edge highlight for crisp glazed tile depth
      ctx.fillStyle = "rgba(255, 255, 255, 0.26)";
      ctx.fillRect(
        c * step + grout * 0.5,
        r * step + grout * 0.5,
        step - grout,
        1.5,
      );
    }
  }
  ctx.fillStyle = "#454f5a";
  for (let i = 0; i <= cells; i += 1) {
    const pos = Math.round(i * step);
    ctx.fillRect(pos - grout * 0.5, 0, grout, size);
    ctx.fillRect(0, pos - grout * 0.5, size, grout);
  }
}

function drawWhiteGridTileHeight(
  ctx: CanvasRenderingContext2D,
  size: number,
): void {
  ctx.fillStyle = "rgb(230, 230, 230)";
  ctx.fillRect(0, 0, size, size);
  const cells = 8;
  const step = size / cells;
  const grout = Math.max(2, Math.round(size * 0.0095));
  ctx.fillStyle = "rgb(42, 42, 42)";
  for (let i = 0; i <= cells; i += 1) {
    const pos = Math.round(i * step);
    ctx.fillRect(pos - grout * 0.5, 0, grout, size);
    ctx.fillRect(0, pos - grout * 0.5, size, grout);
  }
}

function drawWhiteGridTileRoughness(
  ctx: CanvasRenderingContext2D,
  size: number,
): void {
  ctx.fillStyle = "rgb(60, 60, 60)";
  ctx.fillRect(0, 0, size, size);
  const cells = 8;
  const step = size / cells;
  const grout = Math.max(2, Math.round(size * 0.0095));
  ctx.fillStyle = "rgb(235, 235, 235)";
  for (let i = 0; i <= cells; i += 1) {
    const pos = Math.round(i * step);
    ctx.fillRect(pos - grout * 0.5, 0, grout, size);
    ctx.fillRect(0, pos - grout * 0.5, size, grout);
  }
}

/** A shared grain field keeps the aggregate in the colour and normal maps aligned. */
function paintAggregate(
  ctx: CanvasRenderingContext2D,
  size: number,
  base: readonly [number, number, number],
  variation: number,
): void {
  const random = mulberry32(102);
  const surface = ctx.createImageData(size, size);
  for (let offset = 0; offset < surface.data.length; offset += 4) {
    const grain = (random() + random() - 1) * variation;
    surface.data[offset] = base[0] + grain;
    surface.data[offset + 1] = base[1] + grain;
    surface.data[offset + 2] = base[2] + grain;
    surface.data[offset + 3] = 255;
  }
  ctx.putImageData(surface, 0, 0);
}

function drawNavyRcAlbedo(ctx: CanvasRenderingContext2D, size: number): void {
  paintAggregate(ctx, size, [59, 79, 103], 19);
}

function drawNavyRcHeight(ctx: CanvasRenderingContext2D, size: number): void {
  paintAggregate(ctx, size, [128, 128, 128], 50);
}

function drawNavyRcRoughness(
  ctx: CanvasRenderingContext2D,
  size: number,
): void {
  ctx.fillStyle = "rgb(206, 206, 206)";
  ctx.fillRect(0, 0, size, size);
  for (let i = 0; i < 650; i += 1) {
    const px = ((i * 211 + 17) % 997) * (size / 997);
    const py = ((i * 317 + 41) % 991) * (size / 991);
    ctx.fillStyle = i % 2 === 0 ? "rgb(186, 186, 186)" : "rgb(228, 228, 228)";
    ctx.fillRect(px, py, 3, 3);
  }
}

function drawPorchTileAlbedo(
  ctx: CanvasRenderingContext2D,
  size: number,
): void {
  ctx.fillStyle = "#4d555e";
  ctx.fillRect(0, 0, size, size);
  const cells = 6;
  const step = size / cells;
  const grout = Math.max(2, Math.round(size * 0.008));
  for (let r = 0; r < cells; r += 1) {
    for (let c = 0; c < cells; c += 1) {
      const shade = 74 + ((r * 5 + c * 9) % 10);
      ctx.fillStyle = `rgb(${shade}, ${shade + 7}, ${shade + 15})`;
      ctx.fillRect(
        c * step + grout * 0.5,
        r * step + grout * 0.5,
        step - grout,
        step - grout,
      );
    }
  }
  ctx.fillStyle = "#2b3138";
  for (let i = 0; i <= cells; i += 1) {
    const pos = Math.round(i * step);
    ctx.fillRect(pos - grout * 0.5, 0, grout, size);
    ctx.fillRect(0, pos - grout * 0.5, size, grout);
  }
}

function drawPorchTileHeight(
  ctx: CanvasRenderingContext2D,
  size: number,
): void {
  ctx.fillStyle = "rgb(218, 218, 218)";
  ctx.fillRect(0, 0, size, size);
  const cells = 6;
  const step = size / cells;
  const grout = Math.max(2, Math.round(size * 0.009));
  ctx.fillStyle = "rgb(60, 60, 60)";
  for (let i = 0; i <= cells; i += 1) {
    const pos = Math.round(i * step);
    ctx.fillRect(pos - grout * 0.5, 0, grout, size);
    ctx.fillRect(0, pos - grout * 0.5, size, grout);
  }
}

function drawPorchTileRoughness(
  ctx: CanvasRenderingContext2D,
  size: number,
): void {
  ctx.fillStyle = "rgb(168, 168, 168)";
  ctx.fillRect(0, 0, size, size);
  const cells = 6;
  const step = size / cells;
  const grout = Math.max(2, Math.round(size * 0.009));
  ctx.fillStyle = "rgb(232, 232, 232)";
  for (let i = 0; i <= cells; i += 1) {
    const pos = Math.round(i * step);
    ctx.fillRect(pos - grout * 0.5, 0, grout, size);
    ctx.fillRect(0, pos - grout * 0.5, size, grout);
  }
}

function drawAsphaltAlbedo(ctx: CanvasRenderingContext2D, size: number): void {
  paintAggregate(ctx, size, [41, 52, 68], 39);
}

function drawAsphaltHeight(ctx: CanvasRenderingContext2D, size: number): void {
  paintAggregate(ctx, size, [128, 128, 128], 80);
}

function drawAsphaltRoughness(
  ctx: CanvasRenderingContext2D,
  size: number,
): void {
  ctx.fillStyle = "rgb(222, 222, 222)";
  ctx.fillRect(0, 0, size, size);
  for (let i = 0; i < 1200; i += 1) {
    const px = ((i * 277 + 19) % 997) * (size / 997);
    const py = ((i * 383 + 53) % 991) * (size / 991);
    const v = 195 + ((i * 17) % 52);
    ctx.fillStyle = `rgb(${v}, ${v}, ${v})`;
    ctx.fillRect(px, py, 3, 3);
  }
}

export type FujiiExteriorMaterials = Readonly<{
  navyRcMat: THREE.MeshStandardMaterial;
  navyDarkMat: THREE.MeshStandardMaterial;
  whiteTileMat: THREE.MeshPhysicalMaterial;
  porchTileMat: THREE.MeshStandardMaterial;
  asphaltMat: THREE.MeshStandardMaterial;
}>;

// World coordinates keep the dirt line continuous around the angled facade.
// The overhang shades the porch. Exposed concrete catches more sky higher up.
function shadeStreetSurface(
  shader: THREE.WebGLProgramParametersWithUniforms,
): void {
  shader.fragmentShader = shader.fragmentShader
    .replace(
      "#include <common>",
      `#include <common>
    float streetNoise(vec2 p) {
      vec2 cell = floor(p);
      vec2 f = fract(p);
      f = f*f*(3.0-2.0*f);
      vec4 n = vec4(0.0,1.0,113.0,114.0) + dot(cell,vec2(1.0,113.0));
      vec4 value = fract(sin(n)*4375.37);
      return mix(mix(value.x,value.y,f.x),mix(value.z,value.w,f.x),f.y);
    }`,
    )
    .replace(
      "#include <opaque_fragment>",
      `
    vec3 streetPosition = cameraPosition - vViewPosition * mat3(viewMatrix);
    vec2 horizontal = streetPosition.xz;
    float h = streetPosition.y;
    float edge = horizontal.x + 0.235 * horizontal.y - 2.34;
    #ifdef FUJII_ROAD
      float wear = streetNoise(horizontal*1.5)*0.34 + streetNoise(horizontal*11.0)*0.20;
      float grit = streetNoise(horizontal*140.0);
      float apron = min(abs(edge),abs(horizontal.y-3.56));
      float curb = 1.0-smoothstep(0.02,0.42,apron);
      outgoingLight *= vec3(0.60,0.79,1.05) * (0.51 + wear + 0.39*grit - 0.28*curb);
    #else
      vec2 wall = vec2(horizontal.x-horizontal.y,h);
      float mottling = streetNoise(wall*1.8) + streetNoise(wall*6.2) + streetNoise(wall*85.0);
      float streak = streetNoise(wall*vec2(35.0,1.2));
      float splash = 1.0-smoothstep(0.02,0.24+0.15*streak,h);
      float sky = smoothstep(0.5,6.5,h);
      float recess = (1.0-smoothstep(3.03,3.77,horizontal.y))*(1.0-smoothstep(-0.19,0.15,horizontal.x));
      float porch = recess*(1.0-smoothstep(2.43,2.68,h))*smoothstep(1.8,2.52,horizontal.y);
      float stain = 1.0+0.082*(mottling-1.5)-0.074*streak-0.32*splash;
      float openingShade = 1.0-0.65*porch;
      outgoingLight *= mix(vec3(0.67,0.78,0.86),vec3(1.14,1.18,1.25),sky)*stain*openingShade;
    #endif
    #include <opaque_fragment>`,
    );
}

function shadeAsphalt(shader: THREE.WebGLProgramParametersWithUniforms): void {
  shader.fragmentShader = "#define FUJII_ROAD\n" + shader.fragmentShader;
  shadeStreetSurface(shader);
}

export function createFujiiExteriorMaterials(
  textures: FloorPlanTextures,
): FujiiExteriorMaterials {
  const navyPbr = textures.createPbr("fujii:navy-rc", 0.75, 2.4, 2.0, {
    drawAlbedo: drawNavyRcAlbedo,
    drawHeight: drawNavyRcHeight,
    drawRoughness: drawNavyRcRoughness,
    normalStrength: 0.9,
  });
  const tilePbr = textures.createPbr("fujii:white-grid-tile", 1.25, 1.0, 1.0, {
    drawAlbedo: drawWhiteGridTileAlbedo,
    drawHeight: drawWhiteGridTileHeight,
    drawRoughness: drawWhiteGridTileRoughness,
    normalStrength: 1.65,
  });
  const porchPbr = textures.createPbr("fujii:porch-tile", 1.15, 1.56, 1.1, {
    drawAlbedo: drawPorchTileAlbedo,
    drawHeight: drawPorchTileHeight,
    drawRoughness: drawPorchTileRoughness,
    normalStrength: 1.15,
  });
  const asphaltPbr = textures.createPbr("fujii:asphalt", 0.85, 2.5, 2.5, {
    drawAlbedo: drawAsphaltAlbedo,
    drawHeight: drawAsphaltHeight,
    drawRoughness: drawAsphaltRoughness,
    normalStrength: 1.35,
  });

  const finishes = {
    navyRcMat: new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: navyPbr.map,
      normalMap: navyPbr.normalMap,
      normalScale: new THREE.Vector2(0.62, 0.62),
      roughnessMap: navyPbr.roughnessMap,
      roughness: navyPbr.roughnessMap !== null ? 1.0 : 0.82,
      metalness: 0.04,
      envMapIntensity: 0.85,
    }),
    navyDarkMat: new THREE.MeshStandardMaterial({
      color: FUJII_NAVY_DARK_HEX,
      roughness: 0.74,
      metalness: 0.1,
      envMapIntensity: 0.95,
    }),
    whiteTileMat: new THREE.MeshPhysicalMaterial({
      color: 0xffffff,
      map: tilePbr.map,
      normalMap: tilePbr.normalMap,
      normalScale: new THREE.Vector2(0.72, 0.72),
      roughnessMap: tilePbr.roughnessMap,
      roughness: tilePbr.roughnessMap !== null ? 1.0 : 0.24,
      metalness: 0.02,
      clearcoat: 0.68,
      clearcoatRoughness: 0.14,
      envMapIntensity: 0.46,
    }),
    porchTileMat: new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: porchPbr.map,
      normalMap: porchPbr.normalMap,
      normalScale: new THREE.Vector2(0.58, 0.58),
      roughnessMap: porchPbr.roughnessMap,
      roughness: porchPbr.roughnessMap !== null ? 1.0 : 0.68,
      metalness: 0.05,
      envMapIntensity: 0.95,
    }),
    asphaltMat: new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: asphaltPbr.map,
      normalMap: asphaltPbr.normalMap,
      normalScale: new THREE.Vector2(0.7, 0.7),
      roughnessMap: asphaltPbr.roughnessMap,
      roughness: asphaltPbr.roughnessMap !== null ? 1.0 : 0.9,
      metalness: 0.02,
      envMapIntensity: 0.7,
    }),
  };
  for (const material of Object.values(finishes))
    if (material !== finishes.whiteTileMat)
      material.onBeforeCompile = shadeStreetSurface;
  finishes.asphaltMat.onBeforeCompile = shadeAsphalt;
  return finishes;
}

function segmentOutwardNormalXZ(
  p0: readonly [number, number],
  p1: readonly [number, number],
): readonly [number, number] {
  const dx = p1[0] - p0[0];
  const dz = p1[1] - p0[1];
  const len = Math.hypot(dx, dz);
  if (len < 1e-6) return [0, 1];
  return [-dz / len, dx / len];
}

function intersectLinesXZ(
  a0: readonly [number, number],
  a1: readonly [number, number],
  b0: readonly [number, number],
  b1: readonly [number, number],
): readonly [number, number] {
  const ax = a1[0] - a0[0];
  const az = a1[1] - a0[1];
  const bx = b1[0] - b0[0];
  const bz = b1[1] - b0[1];
  const det = ax * bz - az * bx;
  if (Math.abs(det) < 1e-8) return a1;
  const t = ((b0[0] - a0[0]) * bz - (b0[1] - a0[1]) * bx) / det;
  return [a0[0] + t * ax, a0[1] + t * az];
}

function offsetPolylineXZ(
  polyline: readonly (readonly [number, number])[],
  offset: number,
): readonly (readonly [number, number])[] {
  const segs: [readonly [number, number], readonly [number, number]][] = [];
  for (let i = 0; i < polyline.length - 1; i += 1) {
    const p0 = polyline[i]!;
    const p1 = polyline[i + 1]!;
    const [nx, nz] = segmentOutwardNormalXZ(p0, p1);
    segs.push([
      [p0[0] + offset * nx, p0[1] + offset * nz],
      [p1[0] + offset * nx, p1[1] + offset * nz],
    ]);
  }
  const out: (readonly [number, number])[] = [segs[0]![0]];
  for (let i = 0; i < segs.length - 1; i += 1) {
    out.push(
      intersectLinesXZ(
        segs[i]![0],
        segs[i]![1],
        segs[i + 1]![0],
        segs[i + 1]![1],
      ),
    );
  }
  out.push(segs[segs.length - 1]![1]);
  return out;
}

export function buildMiteredRibbonPolygon(
  polyline: readonly (readonly [number, number])[],
  dOut: number,
  dIn: number,
): readonly (readonly [number, number])[] {
  const inner = offsetPolylineXZ(polyline, dIn);
  const outer = offsetPolylineXZ(polyline, dOut);
  return [...inner, ...[...outer].reverse()];
}

export function buildTiledPolygonPrism(
  polygon: readonly (readonly [number, number])[],
  height: number,
  uvPerMeter: number,
): THREE.BufferGeometry {
  const geo = extrudeFloorPolygon(polygon, height);
  const pos = geo.attributes.position;
  const norm = geo.attributes.normal;
  const uv = geo.attributes.uv;
  if (pos !== undefined && norm !== undefined && uv !== undefined) {
    for (let i = 0; i < pos.count; i += 1) {
      const px = pos.getX(i);
      const py = pos.getY(i);
      const pz = pos.getZ(i);
      const nx = norm.getX(i);
      const ny = norm.getY(i);
      const nz = norm.getZ(i);
      if (Math.abs(ny) > 0.7) {
        uv.setXY(i, px * uvPerMeter, pz * uvPerMeter);
      } else {
        const tx = -nz;
        const tz = nx;
        const tLen = Math.hypot(tx, tz) || 1;
        uv.setXY(i, ((px * tx + pz * tz) / tLen) * uvPerMeter, py * uvPerMeter);
      }
    }
    uv.needsUpdate = true;
  }
  return geo;
}

/** Deterministic PRNG for repeatable botanical branching & leaf placement. */
function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Builds a curved 3D lanceolate olive leaf geometry (6 triangles, arched midrib). */
function createOliveLeafGeometry(): THREE.BufferGeometry {
  const positions = new Float32Array([
    0.0,
    0.0,
    0.0, // 0: stem base
    -0.011,
    0.0025,
    0.018, // 1: mid-left
    0.011,
    0.0025,
    0.018, // 2: mid-right
    -0.0085,
    0.001,
    0.04, // 3: upper-left
    0.0085,
    0.001,
    0.04, // 4: upper-right
    0.0,
    -0.0035,
    0.058, // 5: drooping leaf tip
  ]);
  const indices = [0, 2, 1, 1, 2, 4, 1, 4, 3, 3, 4, 5];
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/** Two plant crowns share one leaf mesh. Coordinates are relative to the tiled bed. */
function buildCornerShrubs(trunk: THREE.Material): THREE.Group {
  const shrubs = new THREE.Group();
  shrubs.name = "fujii-botanical-planter-flora";
  const random = mulberry32(1986102);
  const crowns = [
    {
      x: 0.41,
      y: 0.78,
      z: 3.96,
      width: 0.2,
      height: 0.13,
      depth: 0.15,
      color: 0x455d2b,
    },
    {
      x: 0.54,
      y: 1.055,
      z: 3.95,
      width: 0.29,
      height: 0.245,
      depth: 0.22,
      color: 0x576d2c,
    },
    {
      x: 0.8,
      y: 1.02,
      z: 3.98,
      width: 0.235,
      height: 0.215,
      depth: 0.2,
      color: 0x374e22,
    },
    {
      x: 1.075,
      y: 0.94,
      z: 3.92,
      width: 0.32,
      height: 0.235,
      depth: 0.255,
      color: 0x739333,
    },
    {
      x: 1.33,
      y: 0.88,
      z: 3.82,
      width: 0.2,
      height: 0.19,
      depth: 0.175,
      color: 0x61752c,
    },
  ];
  const count = 540;
  const leaves = new THREE.InstancedMesh(
    createOliveLeafGeometry(),
    new THREE.MeshStandardMaterial({ roughness: 0.63, side: THREE.DoubleSide }),
    count * crowns.length,
  );
  leaves.name = "fujii-planter-leaves";
  const leaf = new THREE.Object3D();
  const tint = new THREE.Color();
  let index = 0;
  for (const crown of crowns) {
    const stemHeight = crown.y - 0.615;
    const stem = new THREE.Mesh(
      new THREE.CylinderGeometry(0.009, 0.024, stemHeight, 8),
      trunk,
    );
    stem.position.set(crown.x, 0.615 + stemHeight / 2, crown.z);
    shrubs.add(stem);
    for (let i = 0; i < count; i += 1) {
      const azimuth = random() * Math.PI * 2;
      const up = random() * 2 - 1;
      const radius = Math.cbrt(random());
      const radial = radius * Math.sqrt(1 - up * up);
      leaf.position.set(
        crown.x + Math.sin(azimuth) * radial * crown.width,
        crown.y + up * radius * crown.height,
        crown.z + Math.cos(azimuth) * radial * crown.depth,
      );
      leaf.rotation.set(
        -up * 0.8 + random() - 0.5,
        azimuth,
        random() * Math.PI,
      );
      leaf.scale.set(1.5 + random() * 1.1, 1, 0.75 + random() * 0.85);
      leaf.updateMatrix();
      leaves.setMatrixAt(index, leaf.matrix);
      // The outer, upward-facing leaves receive more sky light.
      tint
        .setHex(crown.color)
        .multiplyScalar((0.4 + random() * 0.72) * (0.75 + up * 0.32));
      leaves.setColorAt(index, tint);
      index += 1;
    }
  }
  shrubs.add(leaves);
  return shrubs;
}

/** A cool sky with a bright horizon illuminates the static street reflection. */
function addDaylightSky(group: THREE.Group): void {
  const geometry = new THREE.SphereGeometry(34, 32, 24);
  const position = geometry.getAttribute("position");
  const color = new THREE.BufferAttribute(
    new Float32Array(position.count * 3),
    3,
  );
  const horizon = new THREE.Color(0xf5f8ff);
  const zenith = new THREE.Color(0x769fd5);
  const tint = new THREE.Color();
  for (let i = 0; i < position.count; i += 1) {
    const elevation = Math.max(0, position.getY(i) / 34);
    tint
      .lerpColors(horizon, zenith, Math.pow(elevation, 0.72))
      .multiplyScalar(1.65);
    color.setXYZ(i, tint.r, tint.g, tint.b);
  }
  geometry.setAttribute("color", color);
  const sky = new THREE.Mesh(
    geometry,
    new THREE.MeshBasicMaterial({
      side: THREE.BackSide,
      vertexColors: true,
      depthWrite: false,
    }),
  );
  sky.userData.excludeFromAo = true;
  sky.name = "fujii-daylight-sky";
  sky.renderOrder = -10;
  group.add(sky);
}

const streetProbe = new THREE.Vector3(1.75, 2.15, 3.92);

/** Project each reflected ray onto the opposite street walls. A single probe
 * can then serve panes at different positions and heights along both roads. */
function projectStreetReflection(
  shader: THREE.WebGLProgramParametersWithUniforms,
): void {
  shader.uniforms.streetProbe = { value: streetProbe };
  const reflection = THREE.ShaderChunk.envmap_physical_pars_fragment.replace(
    "reflectVec = inverseTransformDirection( reflectVec, viewMatrix );",
    `reflectVec = inverseTransformDirection( reflectVec, viewMatrix );
    vec3 origin = cameraPosition - vViewPosition * mat3(viewMatrix);
    vec3 farPlane = mix(vec3(-8.0,0.0,-9.0),vec3(12.45,14.0,10.7),step(vec3(0.0),reflectVec));
    vec3 distanceToWall = abs(farPlane-origin) / max(abs(reflectVec),vec3(0.00001));
    float travel = min(distanceToWall.x,min(distanceToWall.y,distanceToWall.z));
    reflectVec = normalize(origin + reflectVec * travel - streetProbe);`,
  );
  shader.fragmentShader = shader.fragmentShader.replace(
    "#include <envmap_physical_pars_fragment>",
    "uniform vec3 streetProbe;\n" + reflection,
  );
}

/** One reflection capture per room build. The camera can orbit without six extra renders per frame. */
export function captureFujiiStreet(
  root: THREE.Group,
  renderer: THREE.WebGLRenderer,
): THREE.WebGLCubeRenderTarget {
  const street = new THREE.Scene();
  const sky = new THREE.HemisphereLight(0xd4e6ff, 0x786756, 2.05);
  const daylight = new THREE.DirectionalLight(0xfff3da, 2.25);
  daylight.position.set(4, 8, 3);
  street.add(root, sky, daylight);
  const target = new THREE.WebGLCubeRenderTarget(256, {
    generateMipmaps: true,
    minFilter: THREE.LinearMipmapLinearFilter,
  });
  const camera = new THREE.CubeCamera(0.08, 50, target);
  camera.position.copy(streetProbe);
  const shadows = renderer.shadowMap.enabled;
  try {
    renderer.shadowMap.enabled = false;
    camera.update(renderer, street);
  } catch (error) {
    target.dispose();
    throw error;
  } finally {
    renderer.shadowMap.enabled = shadows;
    street.remove(root);
  }
  for (const node of root.getObjectsByProperty("isMesh", true)) {
    if (
      !(node instanceof THREE.Mesh) ||
      !(node.material instanceof THREE.MeshStandardMaterial)
    )
      continue;
    if (node.material.name !== "fujii-street-glass") continue;
    node.material.envMap = target.texture;
    node.material.onBeforeCompile = projectStreetReflection;
    node.material.needsUpdate = true;
  }
  return target;
}

const FUJII_CORNER = [
  [0.56, 3.33],
  [1.4, 3.6],
  [2.14, 0.45],
] as const;

/** Keep the tile grid square in world meters on every face of a box. */
export function setTileCoordinates(
  geometry: THREE.BoxGeometry,
  uvPerMeter = 1,
): void {
  const position = geometry.getAttribute("position");
  const normal = geometry.getAttribute("normal");
  const uv = geometry.getAttribute("uv");
  for (let i = 0; i < position.count; i += 1) {
    const u =
      Math.abs(normal.getX(i)) > 0.5 ? position.getZ(i) : position.getX(i);
    const v =
      Math.abs(normal.getY(i)) > 0.5 ? position.getZ(i) : position.getY(i);
    uv.setXY(i, u * uvPerMeter, v * uvPerMeter);
  }
  uv.needsUpdate = true;
}

function addFacadeBox(
  parent: THREE.Group,
  material: THREE.Material,
  size: readonly [number, number, number],
  center: readonly [number, number, number],
): THREE.Mesh<THREE.BoxGeometry> {
  const geometry = new THREE.BoxGeometry(...size);
  if (material instanceof THREE.MeshPhysicalMaterial && material.map !== null) {
    setTileCoordinates(geometry);
  }
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.set(...center);
  parent.add(mesh);
  return mesh;
}

function addExteriorStairs(
  parent: THREE.Group,
  mats: FujiiExteriorMaterials,
  rail: THREE.Material,
  x: number,
  z: number,
  yaw: number,
): void {
  const stairs = new THREE.Group();
  stairs.position.set(x, 0, z);
  stairs.rotation.y = yaw;
  parent.add(stairs);
  const front = yaw === 0;
  const run = front ? 2.4 : 3.84;
  const rise = 2.25;
  // Only the lower treads of the side stair are outside the unit. The
  // upper flight turns behind the screen, above the service entrance.
  const steps = front ? 10 : 7;
  const tread = 0.24;
  for (let step = 0; step < steps; step += 1) {
    const h = front ? (rise * (step + 1)) / steps : 0.167 * (step + 1);
    addFacadeBox(
      stairs,
      mats.navyRcMat,
      [tread, h, 0.84],
      [-(step + 0.5) * tread, h / 2, -0.44],
    );
  }
  const cheek = new THREE.Shape();
  const treadReveal = front ? 0.39 : 1.61;
  const lowerTop = front ? 0.84 + (rise * treadReveal) / run : 1.73;
  const upperTop = front ? 0.84 + rise : 3.45;
  const railRun = run - treadReveal;
  const railRise = upperTop - lowerTop;
  cheek.moveTo(-treadReveal, 0);
  cheek.lineTo(-treadReveal, lowerTop);
  cheek.lineTo(-run, upperTop);
  if (!front) cheek.lineTo(-run - 0.68, upperTop);
  cheek.lineTo(front ? -run : -run - 0.68, 0);
  cheek.closePath();
  const panel = new THREE.Mesh(
    new THREE.ExtrudeGeometry(cheek, { depth: 0.12, bevelEnabled: false }),
    mats.navyRcMat,
  );
  stairs.add(panel);
  if (front) {
    const ribbed = new THREE.MeshStandardMaterial({
      color: 0x334b61,
      roughness: 0.52,
      metalness: 0.35,
    });
    for (let i = 0; i < 48; i += 1) {
      const distance = 0.44 + i * 0.041;
      const height = 0.22 + (distance - 0.44) * 0.76;
      addFacadeBox(
        stairs,
        ribbed,
        [0.035, height, 0.022],
        [-distance, height / 2, 0.131],
      );
    }
    const hatch = addFacadeBox(
      stairs,
      mats.navyDarkMat,
      [0.99, 0.98, 0.04],
      [-1.84, 0.49, 0.159],
    );
    for (let i = 0; i < 23; i += 1) {
      addFacadeBox(
        stairs,
        mats.navyRcMat,
        [0.033, 0.94, 0.015],
        [-2.29 + i * 0.041, 0.49, 0.187],
      );
    }
    addFacadeBox(
      stairs,
      rail,
      [0.024, 0.12, 0.04],
      [hatch.position.x + 0.43, 0.5, 0.21],
    );
  } else {
    // The side flight turns away from the lane at the first landing.
    addFacadeBox(
      stairs,
      mats.navyRcMat,
      [0.15, 1.72, 1.39],
      [0.03, 0.86, -0.62],
    );
    addFacadeBox(
      stairs,
      mats.navyRcMat,
      [1.75, 1.72, 0.12],
      [-0.8, 0.86, -0.93],
    );
    const lowerRail = new THREE.Group();
    lowerRail.position.set(-0.8, 1.72, -0.93);
    stairs.add(lowerRail);
    addGuardRail(lowerRail, rail, 1.72, 0.16, 1);
    const landingRail = new THREE.Group();
    landingRail.position.set(-run - 0.34, upperTop, 0.055);
    stairs.add(landingRail);
    addGuardRail(landingRail, rail, 0.68, 0.16, 1);
  }
  const handrail = addFacadeBox(
    stairs,
    rail,
    [Math.hypot(railRun, railRise), 0.032, 0.034],
    [-(run + treadReveal) / 2, (lowerTop + upperTop) / 2 + 0.16, 0.06],
  );
  handrail.rotation.z = -Math.atan2(railRise, railRun);
  for (const t of [0.02, 0.5, 0.98]) {
    addFacadeBox(
      stairs,
      rail,
      [0.024, 0.2, 0.024],
      [-treadReveal - t * railRun, lowerTop + 0.08 + t * railRise, 0.06],
    );
  }
  batchStaticBoxes(stairs);
}

// The wings behind the two stairs belong to the building, outside the rented unit.
function addLanding(
  group: THREE.Group,
  mats: FujiiExteriorMaterials,
  rail: THREE.Material,
  x: number,
  z: number,
  yaw: number,
): void {
  const landing = new THREE.Group();
  landing.position.set(x, yaw === 0 ? 2.53 : 3.22, z);
  landing.rotation.y = yaw;
  group.add(landing);
  for (const [y, height, material] of [
    [0, 0.06, mats.navyDarkMat],
    [0.06, 0.88, mats.navyRcMat],
    [0.94, 0.025, rail],
  ] as const) {
    const arc = new THREE.Mesh(
      new THREE.CylinderGeometry(
        0.58,
        0.58,
        height,
        40,
        1,
        false,
        -Math.PI / 2,
        Math.PI,
      ),
      material,
    );
    arc.position.y = y + height / 2;
    landing.add(arc);
  }
  addFacadeBox(landing, mats.navyRcMat, [1.16, 0.94, 0.5], [0, 0.47, -0.248]);
  addFacadeBox(landing, mats.navyDarkMat, [1.16, 0.06, 0.5], [0, 0.03, -0.248]);
  const underside = new THREE.Mesh(
    new THREE.CircleGeometry(0.53, 32, 0, Math.PI),
    rail,
  );
  underside.rotation.x = Math.PI / 2;
  underside.position.y = -0.002;
  landing.add(underside);
  const top = new THREE.Mesh(
    new THREE.TorusGeometry(0.56, 0.018, 8, 32, Math.PI),
    rail,
  );
  top.rotation.x = Math.PI / 2;
  top.position.y = 1.12;
  landing.add(top);
  for (const x of [-0.52, 0, 0.52]) {
    addFacadeBox(
      landing,
      rail,
      [0.02, 0.17, 0.02],
      [x, 1.045, Math.sqrt(0.56 ** 2 - x ** 2)],
    );
  }
}

function addStreetWindow(
  wall: THREE.Group,
  frame: THREE.Material,
  pane: THREE.Material,
  x: number,
  y: number,
  width: number,
  height: number,
): void {
  addFacadeBox(wall, frame, [width, height, 0.095], [x, y, 0]);
  for (const side of [-1, 1]) {
    addFacadeBox(
      wall,
      pane,
      [width / 2 - 0.056, height - 0.09, 0.025],
      [x + side * (width / 4 - 0.008), y, 0.05],
    );
  }
}

/** A return wall faces the cross street, perpendicular to the main frontage. */
function addNeighborReturn(
  block: THREE.Group,
  width: number,
  height: number,
  side: number,
  frames: THREE.Material,
  pane: THREE.Material,
  trim: THREE.Material,
): void {
  const facade = new THREE.Group();
  facade.position.set((side * width) / 2, 0, -2.51);
  facade.rotation.y = (side * Math.PI) / 2;
  block.add(facade);
  const fascia = new THREE.MeshStandardMaterial({
    color: 0x657983,
    roughness: 0.66,
  });
  const screen = new THREE.MeshStandardMaterial({
    color: 0x363f42,
    roughness: 0.84,
  });
  addFacadeBox(facade, screen, [3.56, 2.22, 0.08], [0, 1.11, 0.025]);
  addStreetWindow(facade, frames, pane, 0.6, 1.18, 1.85, 1.96);
  addFacadeBox(facade, fascia, [4.12, 0.24, 0.59], [0, 2.42, 0.24]);
  addFacadeBox(facade, trim, [4.16, 0.032, 0.61], [0, 2.55, 0.24]);
  addFacadeBox(facade, frames, [0.07, height, 0.08], [-2.23, height / 2, 0.05]);
  for (let level = 3.14; level + 1.96 < height; level += 2.84) {
    addStreetWindow(facade, frames, pane, -0.78, level + 0.98, 1.9, 1.86);
    addStreetWindow(facade, frames, pane, 1.36, level + 1.05, 0.78, 1.03);
    addFacadeBox(facade, fascia, [2.75, 0.11, 0.68], [-0.78, level, 0.3]);
    addFacadeBox(
      facade,
      frames,
      [2.72, 0.04, 0.04],
      [-0.78, level + 0.94, 0.61],
    );
    addFacadeBox(facade, trim, [2.72, 0.55, 0.05], [-0.78, level + 0.32, 0.61]);
    for (const x of [-2.1, -0.78, 0.54])
      addFacadeBox(
        facade,
        frames,
        [0.032, 0.91, 0.032],
        [x, level + 0.47, 0.61],
      );
    // Condenser grille below the small window.
    addFacadeBox(facade, trim, [0.72, 0.46, 0.34], [1.4, level + 0.06, 0.19]);
    const fan = new THREE.Mesh(new THREE.CircleGeometry(0.18, 20), screen);
    fan.position.set(1.32, level + 0.06, 0.365);
    facade.add(fan);
  }
}

/** Keep each building independently cullable. Its window frames and balcony
 * rails need one draw per finish, including in the six reflection views. */
function batchStaticBoxes(block: THREE.Group): void {
  const batches = new Map<THREE.Material, THREE.BufferGeometry[]>();
  block.updateMatrixWorld(true);
  const inverse = block.matrixWorld.clone().invert();
  for (const node of block.getObjectsByProperty("isMesh", true)) {
    if (
      !(node instanceof THREE.Mesh) ||
      !(node.geometry instanceof THREE.BoxGeometry) ||
      !(node.material instanceof THREE.Material)
    )
      continue;
    const batch = batches.get(node.material) ?? [];
    node.geometry.applyMatrix4(
      new THREE.Matrix4().multiplyMatrices(inverse, node.matrixWorld),
    );
    batch.push(node.geometry);
    batches.set(node.material, batch);
    node.removeFromParent();
  }
  for (const [material, parts] of batches) {
    const geometry = mergeGeometries(parts);
    for (const part of parts) part.dispose();
    block.add(new THREE.Mesh(geometry, material));
  }
}

function verticalSign(
  text: readonly string[],
  paper: string,
  ink: string,
): THREE.CanvasTexture | null {
  if (typeof document === "undefined") return null;
  const canvas = document.createElement("canvas");
  canvas.width = 128;
  canvas.height = 128 * text.length;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.fillStyle = paper;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = ink;
  ctx.font = "bold 96px sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  for (const [i, character] of text.entries())
    ctx.fillText(character, 64, 64 + 128 * i, 116);
  const label = new THREE.CanvasTexture(canvas);
  label.colorSpace = THREE.SRGBColorSpace;
  return label;
}

// The exposed upper storey continues over the stairs. The narrow band of
// curtained windows below it stops at the edge of each stair opening.
// Estimated from the visible bay edges in photos 2–5. The listing
// describes the ground floor only. The middle bay turns 36° in plan.
const CORNER_BAYS = [
  [-2.482, 3.195],
  [-0.058, 3.997],
  [1.268, 3.584],
  [1.777, 1.421],
] as const;
const UPPER_FRONTAGE = [[-5.54, 3.38], ...CORNER_BAYS, [2.99, -4.03]] as const;
const PARAPET_HEIGHT = 7.98;

const BAY_PANES = [2, 1, 2] as const;
const WINDOW_SILL = 3.875;
const WINDOW_HEAD = 4.894;

function addCurtainedBay(
  bay: THREE.Group,
  length: number,
  paneCount: 1 | 2,
  frames: THREE.Material,
  glass: THREE.Material,
  cloth: THREE.Material,
): void {
  const height = WINDOW_HEAD - WINDOW_SILL;
  const curtain = new THREE.PlaneGeometry(
    length,
    height,
    Math.ceil(length * 60),
    5,
  );
  const vertices = curtain.getAttribute("position");
  for (let i = 0; i < vertices.count; i += 1) {
    const x = vertices.getX(i);
    const y = vertices.getY(i);
    const fold = x * 49 + 0.46 * Math.sin(x * 12 + y * 1.4) + y * 0.35;
    vertices.setZ(i, 0.006 * Math.sin(fold) + 0.0025 * Math.cos(x * 75 - y));
  }
  curtain.computeVertexNormals();
  const drape = new THREE.Mesh(curtain, cloth);
  drape.position.z = -0.067;
  bay.add(drape);
  for (const sign of [-1, 1]) {
    addFacadeBox(
      bay,
      frames,
      [length, 0.057, 0.114],
      [0, (sign * (height - 0.057)) / 2, -0.012],
    );
    addFacadeBox(
      bay,
      frames,
      [0.046, height, 0.1],
      [(sign * (length - 0.046)) / 2, 0, -0.012],
    );
  }
  if (paneCount === 2)
    addFacadeBox(bay, frames, [0.045, height - 0.1, 0.095], [0, 0, 0]);
  const width = length / paneCount;
  for (let i = 0; i < paneCount; i += 1) {
    const pane = new THREE.Mesh(
      new THREE.PlaneGeometry(width - 0.045, height - 0.1),
      glass,
    );
    pane.position.set((i + 0.5) * width - length / 2, 0, -0.024);
    pane.name = "fujii-curtained-pane";
    bay.add(pane);
  }
}

function addGuardRail(
  parent: THREE.Group,
  material: THREE.Material,
  length: number,
  height: number,
  bars: number,
): void {
  const posts = Math.max(1, Math.ceil(length / 1.12));
  for (let i = 0; i <= posts; i += 1) {
    addFacadeBox(
      parent,
      material,
      [0.024, height, 0.024],
      [(i / posts - 0.5) * length, height / 2, 0],
    );
  }
  for (let i = 1; i <= bars; i += 1) {
    const size = i === bars ? 0.033 : 0.014;
    addFacadeBox(
      parent,
      material,
      [length + 0.024, size, size],
      [0, (i * height) / bars, 0],
    );
  }
}

function addRoofTerrace(
  group: THREE.Group,
  mats: FujiiExteriorMaterials,
  frames: THREE.Material,
  rail: THREE.Material,
): void {
  const roof = new THREE.Group();
  roof.position.y = PARAPET_HEIGHT;
  group.add(roof);
  const slab = new THREE.Mesh(
    buildTiledPolygonPrism([...UPPER_FRONTAGE, [-5.54, -4.03]], 0.12, 0.6),
    mats.navyRcMat,
  );
  slab.position.y = -0.12;
  roof.add(slab);
  const pale = new THREE.MeshStandardMaterial({
    color: 0xc0c5c5,
    roughness: 0.78,
  });
  const glass = new THREE.MeshStandardMaterial({
    name: "fujii-street-glass",
    color: 0x486179,
    metalness: 0.55,
    roughness: 0.18,
  });
  addFacadeBox(roof, pale, [4.32, 1.39, 4.95], [-1.12, 0.695, -0.23]);
  addFacadeBox(roof, rail, [4.53, 0.12, 5.11], [-1.12, 1.4, -0.23]);
  const east = new THREE.Group();
  east.position.set(1.05, 0, -0.23);
  east.rotation.y = Math.PI / 2;
  roof.add(east);
  for (const x of [-1.32, 0.95]) {
    addStreetWindow(east, frames, glass, x, 0.79, 1.65, 0.93);
    addFacadeBox(east, pale, [0.66, 0.48, 0.36], [x - 0.37, 0.33, 0.25]);
  }
  const front = new THREE.Group();
  front.position.z = 2.25;
  roof.add(front);
  addStreetWindow(front, frames, glass, -1.48, 0.74, 2.49, 0.92);
  for (let i = 1; i < UPPER_FRONTAGE.length; i += 1) {
    const [x, z] = UPPER_FRONTAGE[i - 1]!;
    const [endX, endZ] = UPPER_FRONTAGE[i]!;
    const fence = new THREE.Group();
    fence.position.set((x + endX) / 2, 0, (z + endZ) / 2);
    fence.rotation.y = -Math.atan2(endZ - z, endX - x);
    addGuardRail(fence, rail, Math.hypot(endX - x, endZ - z), 0.65, 5);
    roof.add(fence);
  }
  batchStaticBoxes(roof);
}

type StreetPoint = readonly [number, number, number];

function streetTube(
  parent: THREE.Group,
  material: THREE.Material,
  points: readonly StreetPoint[],
  radius: number,
): void {
  const path: THREE.Vector3[] = [];
  for (const point of points) path.push(new THREE.Vector3(...point));
  const curve = new THREE.CatmullRomCurve3(path);
  parent.add(
    new THREE.Mesh(
      new THREE.TubeGeometry(curve, points.length === 2 ? 1 : 12, radius, 8),
      material,
    ),
  );
}

/** Parked parallel to the side window, as in the oblique street photograph. */
function addParkedBicycle(
  east: THREE.Group,
  metal: THREE.Material,
  black: THREE.Material,
): void {
  const bike = new THREE.Group();
  bike.name = "fujii-parked-bicycle";
  bike.position.set(1.66, -0.02, 0.37);
  bike.rotation.x = -0.095;
  east.add(bike);
  const enamel = new THREE.MeshStandardMaterial({
    color: 0x785642,
    metalness: 0.55,
    roughness: 0.32,
  });
  const spokes: THREE.Vector3[] = [];
  for (const x of [-0.51, 0.51]) {
    const tyre = new THREE.Mesh(
      new THREE.TorusGeometry(0.32, 0.021, 10, 48),
      black,
    );
    tyre.position.set(x, 0.341, 0);
    const rim = new THREE.Mesh(
      new THREE.TorusGeometry(0.297, 0.01, 6, 48),
      metal,
    );
    rim.position.copy(tyre.position);
    bike.add(tyre, rim);
    for (let i = 0; i < 28; i += 1) {
      const angle = (i * Math.PI) / 14;
      spokes.push(
        new THREE.Vector3(x, 0.341, 0),
        new THREE.Vector3(
          x + 0.297 * Math.cos(angle),
          0.341 + 0.297 * Math.sin(angle),
          0,
        ),
      );
    }
    streetTube(
      bike,
      metal,
      [
        [x, 0.341, -0.06],
        [x, 0.341, 0.06],
      ],
      0.023,
    );
  }
  const wheels = new THREE.LineSegments(
    new THREE.BufferGeometry().setFromPoints(spokes),
    new THREE.LineBasicMaterial({
      color: 0x889295,
      transparent: true,
      opacity: 0.57,
    }),
  );
  bike.add(wheels);
  const crank: StreetPoint = [-0.083, 0.29, 0];
  const seat: StreetPoint = [-0.235, 0.83, 0];
  const head: StreetPoint = [0.36, 0.78, 0];
  streetTube(bike, enamel, [crank, seat], 0.017);
  streetTube(bike, enamel, [crank, head], 0.019);
  streetTube(bike, enamel, [[-0.2, 0.705, 0], head], 0.015);
  for (const z of [-0.043, 0.043]) {
    const hub: StreetPoint = [-0.51, 0.341, z];
    streetTube(bike, metal, [hub, crank], 0.009);
    streetTube(bike, enamel, [hub, [-0.2, 0.705, 0]], 0.01);
    streetTube(bike, metal, [[0.51, 0.341, z], [0.44, 0.47, z], head], 0.013);
  }
  streetTube(bike, metal, [head, [0.337, 0.92, 0], [0.4, 0.975, 0]], 0.014);
  streetTube(
    bike,
    metal,
    [
      [0.29, 1, -0.25],
      [0.4, 0.975, 0],
      [0.29, 1, 0.25],
    ],
    0.012,
  );
  const sprocket = new THREE.Mesh(
    new THREE.TorusGeometry(0.094, 0.012, 6, 32),
    metal,
  );
  sprocket.position.set(crank[0], crank[1], 0.06);
  bike.add(sprocket);
  streetTube(
    bike,
    black,
    [
      [-0.51, 0.37, 0.063],
      [-0.083, 0.386, 0.063],
    ],
    0.006,
  );
  streetTube(
    bike,
    black,
    [
      [-0.51, 0.315, 0.063],
      [-0.083, 0.196, 0.063],
    ],
    0.006,
  );
  streetTube(
    bike,
    metal,
    [
      [-0.18, 0.15, 0.08],
      [0.015, 0.43, 0.08],
    ],
    0.01,
  );
  addFacadeBox(bike, black, [0.084, 0.026, 0.105], [-0.18, 0.15, 0.12]);
  const saddle = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 10), black);
  saddle.scale.set(0.119, 0.032, 0.077);
  saddle.position.set(...seat);
  bike.add(saddle);
}

function addJunctionTree(
  group: THREE.Group,
  curb: THREE.Material,
  soil: THREE.Material,
): void {
  const tree = new THREE.Group();
  tree.position.set(2.89, 0, 11.25);
  group.add(tree);
  addFacadeBox(tree, soil, [0.89, 0.04, 0.82], [0, 0, 0]);
  for (const sign of [-1, 1]) {
    addFacadeBox(tree, curb, [0.96, 0.08, 0.048], [0, 0.02, 0.42 * sign]);
    addFacadeBox(tree, curb, [0.048, 0.08, 0.82], [0.46 * sign, 0.02, 0]);
  }
  const bark = new THREE.MeshStandardMaterial({
    color: 0x624f3d,
    roughness: 0.94,
  });
  streetTube(
    tree,
    bark,
    [
      [0, 0, 0],
      [0.04, 0.61, 0],
      [-0.05, 1.07, 0],
      [0.02, 1.7, 0],
    ],
    0.025,
  );
  const random = mulberry32(105);
  const leaves = new THREE.InstancedMesh(
    createOliveLeafGeometry(),
    new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, roughness: 0.78 }),
    480,
  );
  const leaf = new THREE.Object3D();
  const tint = new THREE.Color();
  for (let i = 0; i < 12; i += 1) {
    const angle = i * 2.4;
    const y = 0.41 + i * 0.109;
    const length = 0.1 + random() * 0.23;
    const x = Math.cos(angle) * length;
    const z = Math.sin(angle) * length;
    streetTube(
      tree,
      bark,
      [
        [0, y, 0],
        [x, y + 0.31, z],
      ],
      0.007,
    );
    for (let j = 0; j < 40; j += 1) {
      leaf.position.set(
        x + 0.29 * (random() - 0.5),
        y + 0.31 + 0.29 * (random() - 0.5),
        z + 0.26 * (random() - 0.5),
      );
      leaf.rotation.set(random() * 3, random() * 6.28, random() * 3);
      leaf.scale.set(2, 1, 1.55);
      leaf.updateMatrix();
      leaves.setMatrixAt(40 * i + j, leaf.matrix);
      leaves.setColorAt(
        40 * i + j,
        tint.setHex(0x547333).multiplyScalar(0.42 + random()),
      );
    }
  }
  tree.add(leaves);
}

function addStreetContext(
  group: THREE.Group,
  mats: FujiiExteriorMaterials,
  frames: THREE.Material,
  rail: THREE.Material,
): void {
  const panes = new THREE.MeshStandardMaterial({
    color: 0x334754,
    roughness: 0.15,
    metalness: 0.65,
    envMapIntensity: 0.32,
  });
  const tile = mats.whiteTileMat.clone();
  tile.color.setHex(0xabb8c3);
  const brick = tile.clone();
  brick.color.setHex(0xb7a787);
  const stucco = new THREE.MeshStandardMaterial({
    color: 0x9daebd,
    roughness: 0.83,
    normalMap: mats.navyRcMat.normalMap,
  });
  stucco.onBeforeCompile = shadeStreetSurface;
  const concrete = stucco.clone();
  concrete.color.setHex(0x63717e);
  concrete.onBeforeCompile = shadeStreetSurface;
  const pavement = new THREE.Mesh(
    new THREE.PlaneGeometry(52, 52),
    mats.asphaltMat,
  );
  pavement.rotation.x = -Math.PI / 2;
  pavement.position.y = -0.029;
  pavement.name = "fujii-corner-road";
  const uv = pavement.geometry.getAttribute("uv");
  for (let i = 0; i < uv.count; i += 1)
    uv.setXY(i, uv.getX(i) * 23.4, uv.getY(i) * 23.4);
  group.add(pavement);

  // The clinic, adjacent houses and the near corner have different finishes.
  for (const [x, z, yaw, width, height, finish, returnSide] of [
    [-8.9, 2.82, 0, 5.9, 8.25, concrete, 1],
    [0.55, -9.15, 0, 4.2, 21.6, stucco, 1],
    [3.78, -6.99, Math.PI / 2, 5.4, 8.4, brick, -1],
    [5.01, -12.3, Math.PI / 2, 5.1, 12.2, stucco, -1],
    [5.2, -18, Math.PI / 2, 6.4, 9.45, concrete, -1],
    [9.7, -22.4, 0, 8, 11, stucco, 0],
    [12.45, 1.15, -Math.PI / 2, 8, 8.7, concrete, 1],
    [-13.2, 2.79, 0, 3.34, 9.6, brick, 0],
    [-2.6, 10.7, Math.PI, 6.75, 9.85, concrete, -1],
    [-8.9, 10.7, Math.PI, 5.7, 8.9, tile, 0],
    [4.25, 15.62, Math.PI / 2, 4.8, 10.6, tile, -1],
  ] as const) {
    const neighbor = new THREE.Group();
    neighbor.position.set(x, 0, z);
    neighbor.rotation.y = yaw;
    group.add(neighbor);
    addFacadeBox(neighbor, finish, [width, height, 5], [0, height / 2, -2.51]);
    addFacadeBox(
      neighbor,
      frames,
      [width + 0.11, 0.09, 5.1],
      [0, height, -2.51],
    );
    if (returnSide !== 0)
      addNeighborReturn(
        neighbor,
        width,
        height,
        returnSide,
        frames,
        panes,
        rail,
      );

    for (let floor = 1; floor + 1.62 < height; floor += 2.8) {
      for (const side of [-1, 1])
        addStreetWindow(
          neighbor,
          frames,
          panes,
          (side * width) / 4,
          floor + 0.45,
          1.48,
          1.27,
        );
      addFacadeBox(neighbor, rail, [width, 0.055, 0.16], [0, floor + 1.62, 0]);
    }
    addFacadeBox(neighbor, frames, [1.44, 2.34, 0.12], [0, 1.17, 0.015]);
    addFacadeBox(
      neighbor,
      rail,
      [0.055, height, 0.06],
      [width / 2 - 0.18, height / 2, 0.06],
    );
    // Narrow return balconies, utility risers and sills break up the long tile elevations.
    for (const x of [-width / 2 + 0.12, width / 2 - 0.39]) {
      addFacadeBox(
        neighbor,
        frames,
        [0.046, height, 0.075],
        [x, height / 2, 0.045],
      );
      for (let y = 0.45; y < height; y += 1.4)
        addFacadeBox(neighbor, rail, [0.086, 0.028, 0.084], [x, y, 0.05]);
    }
    if (finish === brick || finish === concrete) {
      const awning = addFacadeBox(
        neighbor,
        frames,
        [width * 0.82, 0.09, 0.62],
        [0, 2.28, 0.25],
      );
      awning.rotation.x = 0.14;
      for (let y = 3.25; y + 1.85 < height; y += 2.8) {
        const balcony = new THREE.Group();
        balcony.position.set(0, y, 0.61);
        neighbor.add(balcony);
        addFacadeBox(
          balcony,
          concrete,
          [width * 0.84, 0.14, 0.66],
          [0, 0, -0.3],
        );
        addGuardRail(balcony, frames, width * 0.84, 0.86, 4);
      }
    }
    batchStaticBoxes(neighbor);
  }

  // The narrow gap by the entrance is backed by a garden wall.
  addFacadeBox(group, concrete, [1.25, 2.3, 0.18], [-5.71, 1.15, 1.53]);
  const alleyPlants = buildCornerShrubs(frames);
  alleyPlants.position.set(-6.72, -0.44, -0.86);
  alleyPlants.scale.set(0.78, 0.94, 1);
  group.add(alleyPlants);
  addFacadeBox(group, concrete, [1.05, 0.21, 0.42], [-6, 0.08, 3.04]);
  const meter = new THREE.Group();
  meter.position.set(-5.45, 0.06, 2.73);
  group.add(meter);
  for (const x of [-0.13, 0.13]) {
    streetTube(
      meter,
      rail,
      [
        [x, 0, 0],
        [x, 0.34, -0.01],
        [x, 0.38, -0.16],
      ],
      0.025,
    );
    addFacadeBox(meter, concrete, [0.11, 0.11, 0.085], [x, 0.24, 0.005]);
  }
  const sidewalkPlants = buildCornerShrubs(frames);
  sidewalkPlants.position.set(2.9, -0.37, -8.1);
  sidewalkPlants.scale.set(0.6, 0.86, 0.8);
  group.add(sidewalkPlants);
  addFacadeBox(group, concrete, [1.0, 0.25, 0.42], [3.45, 0.105, -4.94]);
  addRoofTerrace(group, mats, frames, rail);
  const cable = new THREE.MeshStandardMaterial({
    color: 0x171d23,
    roughness: 0.8,
  });
  for (const [x, y, z, endX, endY, endZ] of [
    [-9, 9.8, 5.8, 8, 4.44, 5.3],
    [-9, 9.88, 5.8, 8, 4.56, 5.3],
    [-8, 7.25, 5.5, 5.5, 6.14, -7.1],
    [6.2, 5.9, 9, 5.4, 5.32, -13],
    [6.35, 6.3, 9, 5.5, 6.5, -13],
    [6.1, 6.2, 9, 5.6, 6.7, -13],
  ] as const) {
    const curve = new THREE.QuadraticBezierCurve3(
      new THREE.Vector3(x, y, z),
      new THREE.Vector3((x + endX) / 2, (y + endY) / 2 - 0.68, (z + endZ) / 2),
      new THREE.Vector3(endX, endY, endZ),
    );
    group.add(
      new THREE.Mesh(new THREE.TubeGeometry(curve, 16, 0.014, 5), cable),
    );
  }
  // Low gutter under the picture window, vent covers and a painted downpipe.
  const east = new THREE.Group();
  east.position.set(1.48, 0, 3.62);
  east.rotation.y = Math.atan2(3.15, 0.74);
  group.add(east);
  addParkedBicycle(east, rail, cable);
  addFacadeBox(east, rail, [3.41, 0.085, 0.14], [1.7, 0.037, 0.04]);
  addFacadeBox(east, mats.navyDarkMat, [3.41, 0.023, 0.18], [1.7, 0.085, 0.04]);
  addFacadeBox(east, frames, [0.024, 3.11, 0.025], [3.11, 1.55, 0.064]);
  for (const height of [0.012, 0.13])
    addFacadeBox(east, concrete, [3.4, 0.044, 0.19], [1.7, height, 0.057]);
  for (const x of [0.52, 2.82]) {
    const cap = new THREE.Mesh(
      new THREE.CylinderGeometry(0.061, 0.061, 0.045, 20),
      frames,
    );
    cap.rotation.x = Math.PI / 2;
    cap.position.set(x, 2.37, 0.021);
    east.add(cap);
    for (const y of [-0.03, 0, 0.03])
      addFacadeBox(east, rail, [0.097, 0.006, 0.009], [x, 2.37 + y, 0.047]);
  }
  const markings = new THREE.MeshStandardMaterial({
    color: 0x969fa8,
    roughness: 0.98,
  });
  addFacadeBox(
    group,
    markings,
    [3.76, 0.003, 0.085],
    [4.85, -0.023, 2.26],
  ).rotation.y = -0.23;
  addFacadeBox(
    group,
    markings,
    [0.088, 0.003, 11.34],
    [4.88, -0.023, -6.27],
  ).rotation.y = -0.23;
  const drains = new THREE.MeshStandardMaterial({
    color: 0x202630,
    roughness: 0.65,
  });
  for (const z of [-1.35, 2.2]) {
    const drain = addFacadeBox(
      group,
      drains,
      [0.36, 0.012, 0.49],
      [2.64 - z * 0.234, -0.022, z],
    );
    drain.rotation.y = -0.23;
    const bars = new THREE.Group();
    bars.position.copy(drain.position);
    bars.rotation.y = drain.rotation.y;
    group.add(bars);
    for (let i = 0; i < 10; i += 1)
      addFacadeBox(
        bars,
        concrete,
        [0.32, 0.004, 0.016],
        [0, 0.008, -0.2025 + i * 0.045],
      );
    batchStaticBoxes(bars);
  }
  addJunctionTree(group, rail, drains);
  const corner = new THREE.QuadraticBezierCurve3(
    new THREE.Vector3(0.4, -0.018, 9.84),
    new THREE.Vector3(3.56, -0.018, 9.85),
    new THREE.Vector3(3.86, -0.018, 11.9),
  );
  const curveLine = new THREE.Mesh(
    new THREE.TubeGeometry(corner, 36, 0.044, 8),
    markings,
  );
  curveLine.scale.y = 0.08;
  curveLine.position.y = -0.023;
  group.add(curveLine);
  // Utility pole on the near side of the junction.
  const nearPole = new THREE.Mesh(
    new THREE.CylinderGeometry(0.105, 0.155, 10.6, 18),
    concrete,
  );
  nearPole.position.set(5.44, 5.3, 2.09);
  group.add(nearPole);
  for (const height of [1.2, 4.5, 4.64, 5.72, 6.1]) {
    const band = new THREE.Mesh(
      new THREE.CylinderGeometry(0.15, 0.15, 0.046, 18),
      frames,
    );
    band.position.set(5.44, height, 2.09);
    group.add(band);
  }
  for (const h of [5.22, 5.81, 6.04]) {
    addFacadeBox(group, frames, [0.078, 0.063, 1.48], [5.44, h, 2.09]);
    for (const z of [1.46, 1.8, 2.36, 2.72]) {
      const insulator = new THREE.Mesh(
        new THREE.CylinderGeometry(0.038, 0.048, 0.135, 10),
        rail,
      );
      insulator.position.set(5.44, h + 0.08, z);
      group.add(insulator);
    }
  }
  streetTube(
    group,
    cable,
    [
      [5.44, 6.17, 1.46],
      [4.2, 5.47, 2.77],
      [2.38, 5.12, 1.31],
    ],
    0.012,
  );
  streetTube(
    group,
    cable,
    [
      [5.44, 5.95, 2.72],
      [4.75, 5.25, 3.44],
      [2.38, 5.12, 1.31],
    ],
    0.008,
  );
  const bracket = addFacadeBox(
    group,
    frames,
    [0.88, 0.048, 0.046],
    [5.07, 5.33, 2.09],
  );
  bracket.rotation.z = -0.14;
  addFacadeBox(group, rail, [0.35, 0.076, 0.17], [4.67, 5.4, 2.09]);
  const pole = new THREE.Mesh(
    new THREE.CylinderGeometry(0.102, 0.145, 11, 16),
    rail,
  );
  pole.position.set(5.5, 5.5, -7.1);
  group.add(pole);
  // Vertical clinic sign beside the lane.
  const sign = new THREE.Group();
  sign.position.set(4.13, 3.73, -4.9);
  sign.rotation.y = 0.21;
  for (const h of [-0.6, 0.6])
    addFacadeBox(sign, frames, [0.88, 0.043, 0.044], [-0.44, h, -0.07]);
  group.add(sign);
  addFacadeBox(sign, frames, [0.52, 1.82, 0.14], [0, 0, 0]);
  addFacadeBox(sign, tile, [0.48, 1.78, 0.08], [0, 0, 0.05]);
  const label = verticalSign([..."歯科医院"], "#d6d8d6", "#1e2932");
  if (label) {
    const face = new THREE.Mesh(
      new THREE.PlaneGeometry(0.48, 1.78),
      new THREE.MeshStandardMaterial({ map: label }),
    );
    face.position.z = 0.095;
    sign.add(face);
  }
  const front = new THREE.Group();
  front.position.set(-4.07, 0, 2.46);
  group.add(front);
  addFacadeBox(front, mats.navyDarkMat, [2.82, 7.98, 2.6], [0, 3.99, -1.34]);

  addStreetWindow(front, frames, panes, 0, 3.06, 1.04, 1.34);
  addLanding(group, mats, rail, -3.18, 2.93, 0);
  addFacadeBox(front, mats.navyDarkMat, [0.68, 2.18, 0.18], [0.69, 1.09, 0.09]);
  addFacadeBox(front, rail, [0.04, 2.55, 0.035], [-0.94, 1.275, 0.09]);
  const porchLamp = new THREE.MeshStandardMaterial({
    color: 0xffecd3,
    emissive: 0xffce88,
    emissiveIntensity: 2.2,
  });
  for (const y of [1.5, 1.74, 1.98]) {
    addFacadeBox(front, frames, [0.32, 0.22, 0.06], [0.53, y, 0.2]);
    addFacadeBox(front, rail, [0.21, 0.058, 0.02], [0.53, y, 0.239]);
  }
  addFacadeBox(front, porchLamp, [0.115, 0.095, 0.082], [0.84, 2.22, 0.04]);
  const lamp = new THREE.PointLight(0xffd8af, 0.27, 1.8);
  lamp.position.set(0.84, 2.22, 0.24);
  front.add(lamp);
  addFacadeBox(group, mats.navyDarkMat, [0.95, 2.1, 0.06], [-5.06, 1.05, 2.57]);
  const wing = new THREE.Group();
  wing.position.set(1.19, 0, -2.62);
  wing.rotation.y = Math.PI / 2;
  group.add(wing);
  addFacadeBox(
    wing,
    mats.navyDarkMat,
    [4.94, 5.33, 2.5],
    [-1.32, 5.315, -1.15],
  );
  addStreetWindow(wing, frames, panes, 0.72, 3.76, 0.9, 1.55);
  addLanding(group, mats, rail, 1.64, -2.32, Math.PI / 2);
  addFacadeBox(wing, frames, [0.046, 1.16, 0.046], [-0.32, 2.68, 0.28]);
  addFacadeBox(wing, rail, [0.045, 0.046, 0.64], [-0.32, 2.18, 0.54]);
  addFacadeBox(wing, mats.navyDarkMat, [0.46, 0.36, 0.12], [1.67, 3.99, 0.17]);
  for (const x of [1.57, 1.78])
    addFacadeBox(wing, rail, [0.14, 0.11, 0.05], [x, 3.99, 0.24]);
  addFacadeBox(wing, mats.navyRcMat, [0.23, 1.33, 1.31], [-1.51, 0.665, 0.74]);
  addFacadeBox(wing, porchLamp, [0.085, 0.19, 0.08], [1.56, 4.67, 0.38]);
  const light = new THREE.PointLight(0xffc179, 0.82, 2.05);
  light.position.set(1.56, 4.53, 0.54);
  wing.add(light);
  const frontUpper = new THREE.Group();
  frontUpper.position.set(-3.85, 0, 3.31);
  frontUpper.rotation.y = Math.atan2(
    3.38 - CORNER_BAYS[0][1],
    5.54 + CORNER_BAYS[0][0],
  );
  group.add(frontUpper);
  addStreetWindow(frontUpper, frames, panes, 0, 6.29, 1.93, 1.62);
  addFacadeBox(frontUpper, frames, [1.88, 0.048, 0.046], [0, 6.18, 0.08]);
  const railGroup = new THREE.Group();
  railGroup.position.set(0, 5.98, 0.17);
  frontUpper.add(railGroup);
  addGuardRail(railGroup, rail, 2.03, 0.4, 2);
  const sideUpper = new THREE.Group();
  sideUpper.position.set(2.49, 0, -1.69);
  sideUpper.rotation.y = Math.atan2(5.45, 2.99 - CORNER_BAYS[3][0]);
  group.add(sideUpper);
  addStreetWindow(sideUpper, frames, panes, 0, 6.37, 1.13, 1.12);
  for (let i = 0; i < 16; i += 1)
    addFacadeBox(
      sideUpper,
      rail,
      [0.48, 0.025, 0.045],
      [-0.265, 5.92 + i * 0.06, 0.083],
    );
  addFacadeBox(sideUpper, frames, [0.029, 2.91, 0.025], [-2.36, 6.51, 0.03]);
  const vent = new THREE.Mesh(
    new THREE.CylinderGeometry(0.084, 0.084, 0.04, 20),
    frames,
  );
  vent.rotation.x = Math.PI / 2;
  vent.position.set(-1.22, 7.25, 0.025);
  sideUpper.add(vent);
  batchStaticBoxes(sideUpper);
}

// The listing gives the ground plan. The upper windows and the stairs are
// visual context estimated from the two street elevations, outside the unit.
function addFujiiStreetElevation(
  group: THREE.Group,
  mats: FujiiExteriorMaterials,
): void {
  const frames = new THREE.MeshStandardMaterial({
    color: 0x202a35,
    metalness: 0.58,
    roughness: 0.29,
  });
  const rail = new THREE.MeshStandardMaterial({
    color: 0xadbcc8,
    metalness: 0.67,
    roughness: 0.28,
  });
  const glazing = new THREE.MeshStandardMaterial({
    color: 0x8295a4,
    roughness: 0.22,
    metalness: 0.38,
    envMapIntensity: 0.5,
  });
  const glass = new THREE.MeshStandardMaterial({
    name: "fujii-street-glass",
    color: 0x839bac,
    roughness: 0.105,
    metalness: 0.69,
    transparent: true,
    opacity: 0.3,
    depthWrite: false,
  });
  const line = CORNER_BAYS;
  const lower = buildMiteredRibbonPolygon(line, 0, -0.21);
  const upperWall = buildMiteredRibbonPolygon(UPPER_FRONTAGE, 0, -0.18);
  addFacadeBox(group, mats.navyRcMat, [0.16, 2.56, 1.02], [-2.52, 3.8, 2.75]);
  const jamb = addFacadeBox(
    group,
    mats.navyRcMat,
    [0.91, 2.46, 0.14],
    [1.34, 3.83, 1.41],
  );
  jamb.rotation.y = -0.2;
  for (const [bottom, top, finish] of [
    [2.65, 3.08, mats.navyRcMat],
    [3.08, 3.097, mats.navyDarkMat],
    [3.097, WINDOW_SILL, mats.navyRcMat],
    [WINDOW_HEAD, 5.05, mats.navyRcMat],
    [5.05, 5.43, mats.navyRcMat],
    [5.43, 5.45, mats.navyDarkMat],
    [5.45, 7.22, mats.navyRcMat],
    [7.22, 7.237, mats.navyDarkMat],
    [7.237, PARAPET_HEIGHT, mats.navyRcMat],
  ] as const) {
    const band = new THREE.Mesh(
      buildTiledPolygonPrism(
        bottom < 5.05 ? lower : upperWall,
        top - bottom,
        0.65,
      ),
      finish,
    );
    band.position.y = bottom;
    group.add(band);
  }
  const soffit = new THREE.Mesh(
    buildTiledPolygonPrism(
      [...offsetPolylineXZ(UPPER_FRONTAGE, -0.035), [-5.48, -4.0]],
      0.13,
      0.62,
    ),
    mats.navyDarkMat,
  );
  soffit.position.y = 4.92;
  group.add(soffit);
  const darkPane = new THREE.MeshStandardMaterial({
    name: "fujii-street-glass",
    color: 0x8299a7,
    roughness: 0.14,
    metalness: 0.74,
    envMapIntensity: 1.3,
  });
  for (let i = 1; i < line.length; i += 1) {
    const [x, z] = line[i - 1]!;
    const [endX, endZ] = line[i]!;
    const length = Math.hypot(endX - x, endZ - z);
    const bay = new THREE.Group();
    bay.name = `fujii-window-bay-${i}`;
    bay.position.set(
      (x + endX) / 2,
      (WINDOW_SILL + WINDOW_HEAD) / 2,
      (z + endZ) / 2,
    );
    bay.rotation.y = -Math.atan2(endZ - z, endX - x);
    group.add(bay);
    const upper = new THREE.Group();
    upper.position.y = 6.41 - (WINDOW_HEAD + WINDOW_SILL) / 2;
    bay.add(upper);
    const width = i === 1 ? 1.43 : length - 0.03;
    const center = (length - width) / 2;
    if (i === 2) {
      addFacadeBox(upper, frames, [width, 1.03, 0.087], [0, 0, 0]);
      addFacadeBox(
        upper,
        darkPane,
        [width - 0.078, 0.95, 0.016],
        [0, 0, 0.051],
      );
    } else {
      addStreetWindow(upper, frames, darkPane, center, 0, width, 1.03);
    }
    if (i === 3) {
      const guard = new THREE.Group();
      guard.position.set(0, -0.49, 0.155);
      upper.add(guard);
      addGuardRail(guard, rail, width + 0.09, 0.41, 2);
    }
    addCurtainedBay(bay, length, BAY_PANES[i - 1]!, frames, glass, glazing);
  }
  // The sill and head continue over the glazed corner.
  for (const [bottom, height] of [
    [0.1, 0.026],
    [0.86, 0.032],
    [2.165, 0.045],
  ] as const) {
    const trim = new THREE.Mesh(
      buildTiledPolygonPrism(
        buildMiteredRibbonPolygon(FUJII_CORNER, 0.1, 0.02),
        height,
        1,
      ),
      frames,
    );
    trim.position.y = bottom;
    group.add(trim);
  }
  const header = new THREE.Mesh(
    buildTiledPolygonPrism(
      buildMiteredRibbonPolygon(FUJII_CORNER, 0.084, -0.08),
      0.47,
      0.65,
    ),
    mats.navyRcMat,
  );
  header.position.y = 2.18;
  group.add(header);
  const canopy = new THREE.Mesh(
    buildTiledPolygonPrism(
      [...line, [2.28, -1.16], [1.18, 3.23], [-2.68, 2.42]],
      0.14,
      0.65,
    ),
    mats.navyRcMat,
  );
  canopy.position.y = 2.51;
  group.add(canopy);
  // A recessed return at the landing closes the exposed end of each stair.
  addFacadeBox(group, mats.navyRcMat, [0.17, 2.65, 1.01], [-5.1, 1.325, 2.99]);
  addFacadeBox(
    group,
    mats.navyRcMat,
    [2.47, 2.65, 0.12],
    [-3.845, 1.325, 2.49],
  );
  addFacadeBox(
    group,
    mats.navyDarkMat,
    [0.025, 0.37, 0.025],
    [1.44, 2.44, 3.68],
  );
  addFacadeBox(
    group,
    mats.whiteTileMat,
    [0.9, 0.36, 0.16],
    [-0.61, 2.33, 3.16],
  );

  addExteriorStairs(group, mats, rail, 3.04, -3.68, Math.atan2(3.15, 0.65));
  addStreetContext(group, mats, frames, rail);
}

/**
 * Builds ONE monolithic mitered L-shaped SE corner RC spandrel (replacing 2 colliding rectangular
 * wall slabs + corner filler box) so the angled corner joins seamlessly with zero vertical seams.
 */
export function buildFujiiMiteredCornerSpandrel(
  fujiiMats: FujiiExteriorMaterials,
  interiorWallMat: THREE.Material,
  plinthMat: THREE.Material,
): THREE.Group {
  const group = new THREE.Group();
  group.name = "wall:fujii-se-monolith";
  const extMesh = new THREE.Mesh(
    buildTiledPolygonPrism(
      buildMiteredRibbonPolygon(FUJII_CORNER, 0.084, 0),
      0.92,
      0.65,
    ),
    fujiiMats.navyRcMat,
  );
  extMesh.castShadow = true;
  extMesh.receiveShadow = true;

  const lining = [...FUJII_CORNER, [2.52, -1.18]] as const;
  const intMesh = new THREE.Mesh(
    buildTiledPolygonPrism(
      buildMiteredRibbonPolygon(lining, 0, -0.083),
      0.92,
      0.65,
    ),
    interiorWallMat,
  );
  intMesh.castShadow = true;
  intMesh.receiveShadow = true;

  const plinthMesh = new THREE.Mesh(
    buildTiledPolygonPrism(
      buildMiteredRibbonPolygon(FUJII_CORNER, -0.08, -0.094),
      0.08,
      1.0,
    ),
    plinthMat,
  );

  const capMesh = new THREE.Mesh(
    buildTiledPolygonPrism(
      buildMiteredRibbonPolygon(lining, 0.094, -0.094),
      0.024,
      1.0,
    ),
    fujiiMats.navyDarkMat,
  );
  capMesh.position.y = 0.92;

  group.add(extMesh, intMesh, plinthMesh, capMesh);
  return group;
}

/**
 * Builds the Fujii Bldg 102 street-level exterior context for Pantry's 3D cutaway view:
 * slate-navy RC left porch pier, PBR dark-tiled recessed entry porch, angled white-tiled
 * built-in corner planter box with instanced 3D olive/rosemary foliage, PBR Tokyo corner
 * asphalt road with white lane markings, curb ramp plates, drain grate, warm porch sconce,
 * blue address plate, KIJI corner plaque, and timber A-frame.
 */
export function buildFujiiCutawayExteriorContext(
  spec: BakeryFloorPlanSpec,
  fujiiMats: FujiiExteriorMaterials,
  brassMat: THREE.Material,
  wallHeightMode: "cutaway" | "smart-cutaway" | "full",
): THREE.Group {
  const group = new THREE.Group();

  group.name = "storefront-threshold";
  if (wallHeightMode !== "full") {
    const head = spec.windows.find(
      (win) => win.id === "window-east-storefront",
    )!.headHeight;
    const header = new THREE.Mesh(
      buildTiledPolygonPrism(
        buildMiteredRibbonPolygon(FUJII_CORNER, 0.084, -0.08),
        spec.ceilingHeight - head - 0.024,
        0.65,
      ),
      fujiiMats.navyRcMat,
    );
    header.name = "Window header";
    header.position.y = head;
    const cap = new THREE.Mesh(
      buildTiledPolygonPrism(
        buildMiteredRibbonPolygon(FUJII_CORNER, 0.094, -0.09),
        0.024,
        1,
      ),
      fujiiMats.navyDarkMat,
    );
    cap.position.y = spec.ceilingHeight - 0.024;
    group.add(header, cap);
  }

  const roadLineMat = new THREE.MeshStandardMaterial({
    color: 0xb5b9b9,
    roughness: 0.78,
  });
  const concreteCurbMat = new THREE.MeshStandardMaterial({
    color: 0x8e9195,
    roughness: 0.82,
    metalness: 0.04,
  });
  const grateMat = new THREE.MeshStandardMaterial({
    color: 0x626970,
    roughness: 0.44,
    metalness: 0.78,
  });
  const soilMat = new THREE.MeshStandardMaterial({
    color: 0x3b2c20,
    roughness: 0.94,
  });
  const trunkMat = new THREE.MeshStandardMaterial({
    color: 0x624933,
    roughness: 0.82,
  });
  const addrBlueMat = new THREE.MeshPhysicalMaterial({
    color: 0x1e5399,
    roughness: 0.32,
    clearcoat: 0.48,
  });
  const warmGlowMat = new THREE.MeshStandardMaterial({
    color: 0xfff0cc,
    emissive: 0xffc76e,
    emissiveIntensity: 2.2,
    roughness: 0.2,
  });

  const sRotY = -Math.atan2(0.27, 0.84);
  // 1. Unified L-shaped corner Tokyo asphalt road & white lane stripe (zero coplanar Z-fighting!)
  const roadPoly: readonly (readonly [number, number])[] = [
    [-5.32, 2.38],
    [-2.52, 2.38],
    [-1.05, 3.08],
    [1.36, 3.55],
    [2.48, -1.22],
    [1.15, -1.62],
    [1.15, -3.58],
    [4.45, -3.58],
    [2.42, 5.31],
    [-5.32, 5.31],
  ];
  const cornerRoad = new THREE.Mesh(
    buildTiledPolygonPrism(roadPoly, 0.068, 0.45),
    fujiiMats.asphaltMat,
  );
  cornerRoad.name = "fujii-corner-road";
  cornerRoad.position.y = -0.163;
  cornerRoad.receiveShadow = true;

  const roadLinePoly: readonly (readonly [number, number])[] = [
    [-3.23, 4.9],
    [1.94, 4.9],
    [2.16, 4.84],
    [3.52, -0.8],
    [3.61, -0.78],
    [2.23, 4.92],
    [1.95, 5.0],
    [-3.25, 5.0],
  ];
  const cornerRoadLine = new THREE.Mesh(
    buildTiledPolygonPrism(roadLinePoly, 0.005, 0.5),
    roadLineMat,
  );
  cornerRoadLine.name = "fujii-corner-road-line";
  cornerRoadLine.position.y = -0.095;
  group.add(cornerRoad, cornerRoadLine);

  // Site-photo estimate: about fourteen 100 mm courses from the door to the kerb.
  const door = spec.doors.find((item) => item.id === "door-front-entry")!;
  const edge = door.hingeZ + 1.4;
  const rear = 2.47 + 0.08;
  const floorY = 0.01;
  const left = -1.95;
  const right = 0.56;
  const outerPier = left;
  const faceZ = 3.72;
  const navy = fujiiMats.navyRcMat;
  const dark = fujiiMats.navyDarkMat;
  const white = fujiiMats.whiteTileMat;
  const floorPattern = document.createElement("canvas");
  floorPattern.width = floorPattern.height = 128;
  const paint = floorPattern.getContext("2d")!;
  paint.fillStyle = "#b0acaa";
  paint.fillRect(0, 0, 128, 128);
  paint.fillStyle = "#817f7f";
  paint.fillRect(1, 1, 126, 126);
  paint.fillStyle = "#737273";
  paint.fillRect(3, 3, 122, 122);
  const floorMap = new THREE.CanvasTexture(floorPattern);
  floorMap.colorSpace = THREE.SRGBColorSpace;
  floorMap.wrapS = floorMap.wrapT = THREE.RepeatWrapping;
  floorMap.anisotropy = 8;
  const pavers = new THREE.MeshStandardMaterial({
    map: floorMap,
    roughness: 0.84,
  });
  const landing = new THREE.Mesh(
    buildTiledPolygonPrism(
      [
        [left, rear],
        [-0.97, rear],
        [-0.97, door.hingeZ],
        [-0.16, door.hingeZ],
        [-0.16, faceZ],
        [right, faceZ],
        [right, edge],
        [-3.38, edge],
        [-3.38, 3.4],
        [left, 3.4],
      ],
      0.105,
      10,
    ),
    pavers,
  );
  landing.name = "fujii-sw-porch-floor";
  landing.position.y = floorY - 0.105;
  landing.receiveShadow = true;
  group.add(landing);
  const coping = addFacadeBox(
    group,
    pavers,
    [3.94, 0.105, 0.094],
    [-1.41, -0.042, edge + 0.047],
  );
  setTileCoordinates(coping.geometry, 10);
  for (let i = 0; i < 4; i++)
    addFacadeBox(
      group,
      concreteCurbMat,
      [3.94, 0.002, 0.004],
      [-1.41, 0.011, edge + 0.016 + i * 0.016],
    );
  // The second door faces across the alcove. Its use and exact opening are unconfirmed.
  addFacadeBox(
    group,
    navy,
    [0.28, spec.ceilingHeight, edge - rear - 0.08],
    [outerPier - 0.14, spec.ceilingHeight / 2, (edge + rear - 0.08) / 2],
  );
  const sideDoor = addFacadeBox(
    group,
    dark,
    [0.034, 1.91, 0.74],
    [left + 0.017, 0.965, rear + 0.39],
  );
  sideDoor.name = "Left alcove door";
  addFacadeBox(
    group,
    grateMat,
    [0.014, 1.855, 0.689],
    [left + 0.041, 0.964, rear + 0.39],
  );
  for (const y of [0.21, 0.96, 1.71]) {
    addFacadeBox(
      group,
      grateMat,
      [0.022, 0.087, 0.022],
      [left + 0.044, y, rear + 0.032],
    );
  }
  addFacadeBox(
    group,
    dark,
    [0.018, 0.13, 0.026],
    [left + 0.06, 0.94, rear + 0.69],
  );
  for (let i = 0; i < 6; i++) {
    const step = addFacadeBox(
      group,
      pavers,
      [1.14, 0.16 * (i + 1), 0.28],
      [-2.8, 0.08 * (i + 1), 4.24 - i * 0.28],
    );
    setTileCoordinates(step.geometry, 10);
  }
  const vent = new THREE.Mesh(
    new THREE.CylinderGeometry(0.085, 0.085, 0.019, 36),
    grateMat,
  );
  vent.rotation.x = Math.PI / 2;
  vent.position.set(-1.45, 0.315, rear + 0.013);
  group.add(vent);
  for (let i = -4; i <= 4; i++)
    addFacadeBox(
      group,
      dark,
      [2 * Math.sqrt(0.075 ** 2 - (i * 0.015) ** 2), 0.005, 0.007],
      [-1.45, 0.315 + i * 0.015, rear + 0.024],
    );
  addFacadeBox(group, grateMat, [0.21, 0.005, 0.21], [0.18, 0.014, 3.94]);
  const porchRoof = new THREE.Group();
  porchRoof.name = "Frontage canopy";
  group.add(porchRoof);
  const soffit = new THREE.MeshStandardMaterial({
    color: 0xe5e2da,
    roughness: 0.84,
  });
  addFacadeBox(porchRoof, white, [2.24, 0.44, 0.56], [-1.28, 2.43, 3.44]);
  addFacadeBox(porchRoof, white, [1.43, 0.44, 0.61], [-1.685, 2.43, 2.855]);
  addFacadeBox(
    porchRoof,
    navy,
    [2.79, 0.16, edge - faceZ],
    [-0.835, 2.57, (edge + faceZ) / 2],
  );
  addFacadeBox(
    porchRoof,
    soffit,
    [2.51, 0.018, edge - faceZ],
    [-0.695, 2.483, (edge + faceZ) / 2],
  );
  addFacadeBox(
    porchRoof,
    dark,
    [2.79, 0.048, 0.04],
    [-0.835, 2.483, edge - 0.016],
  );
  for (let i = 0; i < 71; i++)
    addFacadeBox(
      porchRoof,
      soffit,
      [0.013, 0.009, 0.804],
      [-1.92 + i * 0.035, 2.471, 4.13],
    );
  addFacadeBox(
    porchRoof,
    navy,
    [0.28, 0.25, 0.12],
    [outerPier - 0.14, 2.43, edge - 0.106],
  );
  for (const x of [-1.32, -0.07]) {
    const spot = new THREE.Mesh(
      new THREE.CylinderGeometry(0.062, 0.062, 0.018, 32),
      warmGlowMat,
    );
    spot.position.set(x, 2.463, edge - 0.23);
    porchRoof.add(spot);
    const downlight = new THREE.PointLight(0xffd7a1, 1.4, 2.6);
    downlight.position.set(x, 2.36, edge - 0.21);
    porchRoof.add(downlight);
  }
  const bulb = new THREE.Mesh(
    new THREE.SphereGeometry(0.052, 20, 14),
    warmGlowMat,
  );
  bulb.position.set(-1.42, 1.985, rear + 0.085);
  group.add(bulb);
  const porchLight = new THREE.PointLight(0xffce92, 1.9, 2.4);
  porchLight.position.set(-1.42, 1.985, rear + 0.17);
  group.add(porchLight);
  const planterPoly = [
    [0.49, faceZ],
    [0.61, faceZ],
    [1.43, 3.63],
    [1.56, 3.9],
    [0.84, edge + 0.094],
    [0.49, edge + 0.094],
  ] as const;
  const planter = new THREE.Mesh(
    buildTiledPolygonPrism(planterPoly, 0.65, 1),
    white,
  );
  planter.name = "fujii-white-tiled-planter";
  group.add(planter);
  const soil = new THREE.Mesh(
    buildTiledPolygonPrism(
      [
        [0.56, 3.78],
        [1.4, 3.69],
        [1.48, 3.89],
        [0.8, edge + 0.026],
        [0.56, edge + 0.026],
      ],
      0.018,
      1,
    ),
    soilMat,
  );
  soil.position.y = 0.64;
  group.add(soil);
  const shrubs = buildCornerShrubs(trunkMat);
  shrubs.scale.set(0.76, 1, 1.12);
  shrubs.position.set(0.29, 0, -0.36);
  group.add(shrubs);

  // 4. Blue Tokyo address plate flush on the mitered south corner spandrel
  const seOuterCorner = offsetPolylineXZ(FUJII_CORNER, 0.084)[1]!;
  const sTx = Math.cos(sRotY);
  const sTz = -Math.sin(sRotY);
  const sNx = -sTz;
  const sNz = sTx;
  const addrPlate = new THREE.Mesh(
    new THREE.BoxGeometry(0.104, 0.49, 0.016),
    addrBlueMat,
  );
  addrPlate.position.set(
    seOuterCorner[0] - 0.055 * sTx + 0.01 * sNx,
    wallHeightMode === "full" ? 2.47 : 0.62,
    seOuterCorner[1] - 0.055 * sTz + 0.01 * sNz,
  );
  addrPlate.rotation.y = sRotY;
  group.add(addrPlate);
  addrBlueMat.map = verticalSign([..."向島一丁目", "11"], "#1a518e", "#edf7ff");
  if (addrBlueMat.map) addrBlueMat.color.setHex(0xffffff);

  if (wallHeightMode === "full") {
    addDaylightSky(group);
    addFujiiStreetElevation(group, fujiiMats);
    if (spec.polygon !== undefined) {
      // Only the underside is visible. The roof still shades the room from above.
      const outline = new THREE.Shape();
      for (const [index, point] of spec.polygon.entries()) {
        if (index === 0) outline.moveTo(point[0], point[1]);
        else outline.lineTo(point[0], point[1]);
      }
      const ceiling = new THREE.Mesh(
        new THREE.ShapeGeometry(outline),
        new THREE.MeshStandardMaterial({
          color: 0xebe8df,
          roughness: 0.9,
          shadowSide: THREE.BackSide,
        }),
      );
      ceiling.rotation.x = Math.PI / 2;
      ceiling.position.y = spec.ceilingHeight;
      ceiling.name = "fujii-ceiling";
      group.add(ceiling);
    }
  }
  addKijiSigns(group, porchRoof, brassMat, dark, edge);
  for (const node of group.getObjectsByProperty("isObject3D", true)) {
    if (node instanceof THREE.Mesh) node.raycast = noopRaycast;
  }
  return group;
}
