import * as THREE from "three";
import {
  BAKERY_FLOOR_PLANS,
  type BakeryFloorPlanId,
} from "@kiji-kinetics/production-simulation/floor/bakery-room";
import {
  computeFloorMeasurements,
  type DimensionKind,
  type DimensionLine,
  type MeasuredAppliance,
} from "./floor-measurements-data";
import type { ApplianceId } from "@kiji-kinetics/production-simulation/floor/appliance-catalogue";

export type FloorMeasurement3DInput = Readonly<{
  planId: BakeryFloorPlanId;
  appliances: readonly MeasuredAppliance[];
  selectedId?: ApplianceId | null;
}>;

function noopRaycast(): void {
  /* Measurement overlays never intercept pointer selection or drag rays. */
}

type StyleBucket = "architecture" | "furniture" | "clearance" | "selected";

const STYLE_COLORS: Readonly<Record<StyleBucket, number>> = {
  architecture: 0xc81e1e,
  furniture: 0xdc2626,
  clearance: 0xb91c1c,
  selected: 0xea580c,
};

const LABEL_CSS_COLORS: Readonly<Record<StyleBucket, string>> = {
  architecture: "#b91c1c",
  furniture: "#dc2626",
  clearance: "#991b1b",
  selected: "#c2410c",
};

const LABEL_BORDER_COLORS: Readonly<Record<StyleBucket, string>> = {
  architecture: "rgba(185, 28, 28, 0.34)",
  furniture: "rgba(220, 38, 38, 0.32)",
  clearance: "rgba(153, 27, 27, 0.3)",
  selected: "rgba(234, 88, 12, 0.62)",
};

const LABEL_BG_COLORS: Readonly<Record<StyleBucket, string>> = {
  architecture: "rgba(255, 252, 247, 0.92)",
  furniture: "rgba(255, 252, 247, 0.9)",
  clearance: "rgba(255, 250, 245, 0.88)",
  selected: "rgba(255, 247, 237, 0.96)",
};

function bucketFor(kind: DimensionKind): StyleBucket {
  switch (kind) {
    case "room":
    case "wall":
    case "opening":
      return "architecture";
    case "fixture":
    case "appliance":
      return "furniture";
    case "clearance":
      return "clearance";
    case "selected-gap":
      return "selected";
  }
}

function appendSegment(
  target: number[],
  x1: number,
  y1: number,
  z1: number,
  x2: number,
  y2: number,
  z2: number,
): void {
  target.push(x1, y1, z1, x2, y2, z2);
}

function appendDimensionGeometry(target: number[], dim: DimensionLine): void {
  const dx = dim.p2x - dim.p1x;
  const dz = dim.p2z - dim.p1z;
  const len = Math.hypot(dx, dz);
  if (len < 1e-4) return;
  const ux = dx / len;
  const uz = dz / len;
  const y = dim.y;

  // Main dimension line
  appendSegment(target, dim.p1x, y, dim.p1z, dim.p2x, y, dim.p2z);

  // Witness / extension lines with architectural overshoot
  const ext1 = Math.hypot(dim.p1x - dim.ax, dim.p1z - dim.az);
  const overshoot = 0.045;
  if (ext1 > 0.015) {
    const ex = (dim.p1x - dim.ax) / ext1;
    const ez = (dim.p1z - dim.az) / ext1;
    const gap = Math.min(0.025, ext1 * 0.25);
    appendSegment(
      target,
      dim.ax + ex * gap,
      y,
      dim.az + ez * gap,
      dim.p1x + ex * overshoot,
      y,
      dim.p1z + ez * overshoot,
    );
    appendSegment(
      target,
      dim.bx + ex * gap,
      y,
      dim.bz + ez * gap,
      dim.p2x + ex * overshoot,
      y,
      dim.p2z + ez * overshoot,
    );
  } else {
    // Endpoint perpendicular caps for direct clearance gaps (no offset)
    const cap = 0.055;
    const nx = -uz;
    const nz = ux;
    appendSegment(
      target,
      dim.p1x - nx * cap,
      y,
      dim.p1z - nz * cap,
      dim.p1x + nx * cap,
      y,
      dim.p1z + nz * cap,
    );
    appendSegment(
      target,
      dim.p2x - nx * cap,
      y,
      dim.p2z - nz * cap,
      dim.p2x + nx * cap,
      y,
      dim.p2z + nz * cap,
    );
  }

  // 45° architectural diagonal slash ticks at both ends
  const tick = dim.kind === "room" ? 0.068 : 0.052;
  const nx = -uz;
  const nz = ux;
  const tx = (ux + nx) * Math.SQRT1_2 * tick;
  const tz = (uz + nz) * Math.SQRT1_2 * tick;
  appendSegment(
    target,
    dim.p1x - tx,
    y,
    dim.p1z - tz,
    dim.p1x + tx,
    y,
    dim.p1z + tz,
  );
  appendSegment(
    target,
    dim.p2x - tx,
    y,
    dim.p2z - tz,
    dim.p2x + tx,
    y,
    dim.p2z + tz,
  );
}

type LabelTextureEntry = Readonly<{
  texture: THREE.CanvasTexture;
  aspect: number;
}>;

function createLabelTexture(
  text: string,
  bucket: StyleBucket,
): LabelTextureEntry | null {
  if (typeof document === "undefined") return null;
  const canvas = document.createElement("canvas");
  const height = 80;
  const ctx = canvas.getContext("2d");
  if (ctx === null) return null;

  const font =
    bucket === "selected"
      ? "700 42px ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace"
      : "700 38px ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace";
  ctx.font = font;
  const textWidth = Math.ceil(ctx.measureText(text).width);
  const padX = 20;
  const width = Math.max(96, textWidth + padX * 2);
  canvas.width = width;
  canvas.height = height;

  ctx.clearRect(0, 0, width, height);
  const radius = 14;
  const x = 3;
  const y = 6;
  const rw = width - 6;
  const rh = height - 12;

  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + rw - radius, y);
  ctx.quadraticCurveTo(x + rw, y, x + rw, y + radius);
  ctx.lineTo(x + rw, y + rh - radius);
  ctx.quadraticCurveTo(x + rw, y + rh, x + rw - radius, y + rh);
  ctx.lineTo(x + radius, y + rh);
  ctx.quadraticCurveTo(x, y + rh, x, y + rh - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();

  ctx.fillStyle = LABEL_BG_COLORS[bucket];
  ctx.fill();
  ctx.lineWidth = bucket === "selected" ? 3 : 2;
  ctx.strokeStyle = LABEL_BORDER_COLORS[bucket];
  ctx.stroke();

  ctx.font = font;
  ctx.fillStyle = LABEL_CSS_COLORS[bucket];
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(text, width * 0.5, height * 0.5 + 1);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.generateMipmaps = false;
  texture.needsUpdate = true;

  return { texture, aspect: width / height };
}

/**
 * Renders architectural CAD-style dimension lines and crisp `mm` sprites
 * inside a Three.js bakery scene. Reuses cached label textures across updates
 * so dragging or rotating furniture updates smoothly with zero allocations
 * for unchanged dimensions.
 */
export class FloorMeasurements3D {
  readonly root = new THREE.Group();
  private readonly textureCache = new Map<string, LabelTextureEntry>();
  private readonly materials: Record<StyleBucket, THREE.LineBasicMaterial>;
  private readonly lineObjects: THREE.LineSegments[] = [];
  private readonly spriteObjects: THREE.Sprite[] = [];
  private readonly cameraDir = new THREE.Vector3();
  private topDownMode = false;
  private lastKey = "";

  constructor() {
    this.root.name = "floor-measurements-3d";
    this.root.visible = false;
    this.root.userData.excludeFromAo = true;
    this.root.raycast = noopRaycast;

    this.materials = {
      architecture: new THREE.LineBasicMaterial({
        color: STYLE_COLORS.architecture,
        transparent: true,
        opacity: 0.92,
      }),
      furniture: new THREE.LineBasicMaterial({
        color: STYLE_COLORS.furniture,
        transparent: true,
        opacity: 0.9,
      }),
      clearance: new THREE.LineBasicMaterial({
        color: STYLE_COLORS.clearance,
        transparent: true,
        opacity: 0.78,
      }),
      selected: new THREE.LineBasicMaterial({
        color: STYLE_COLORS.selected,
        transparent: true,
        opacity: 1.0,
        depthTest: false,
      }),
    };
  }

  /**
   * Disables depth testing on labels when looking near straight top-down so
   * wall caps and counter overhangs never clip `mm` text, while restoring
   * depth occlusion during angled 3D orbit so rear labels stay behind walls.
   */
  syncCamera(camera: THREE.Camera): void {
    if (!this.root.visible) return;
    camera.getWorldDirection(this.cameraDir);
    const nextTopDown = Math.abs(this.cameraDir.y) > 0.86;
    if (nextTopDown === this.topDownMode) return;
    this.topDownMode = nextTopDown;
    for (const sprite of this.spriteObjects) {
      if (sprite.userData.alwaysOnTop === true) continue;
      sprite.material.depthTest = !nextTopDown;
    }
  }

  sync(input: FloorMeasurement3DInput, visible: boolean): void {
    this.root.visible = visible;
    if (!visible) return;

    const key = buildSyncKey(input);
    if (key === this.lastKey) return;
    this.lastKey = key;

    this.clearRenderables();
    const dimensions = computeFloorMeasurements({
      spec: BAKERY_FLOOR_PLANS[input.planId],
      appliances: input.appliances,
      selectedId: input.selectedId,
    });

    const buckets: Record<StyleBucket, number[]> = {
      architecture: [],
      furniture: [],
      clearance: [],
      selected: [],
    };

    for (const dim of dimensions) {
      const bucket = bucketFor(dim.kind);
      appendDimensionGeometry(buckets[bucket], dim);
      this.addLabelSprite(dim, bucket);
    }

    for (const bucket of [
      "architecture",
      "furniture",
      "clearance",
      "selected",
    ] as const) {
      const vertices = buckets[bucket];
      if (vertices.length === 0) continue;
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute(
        "position",
        new THREE.Float32BufferAttribute(vertices, 3),
      );
      const segments = new THREE.LineSegments(geometry, this.materials[bucket]);
      segments.name = `floor-measurements-lines:${bucket}`;
      segments.renderOrder = bucket === "selected" ? 28 : 24;
      segments.userData.excludeFromAo = true;
      segments.raycast = noopRaycast;
      this.root.add(segments);
      this.lineObjects.push(segments);
    }
  }

  private addLabelSprite(dim: DimensionLine, bucket: StyleBucket): void {
    const cacheKey = `${bucket}:${dim.label}`;
    let entry = this.textureCache.get(cacheKey);
    if (entry === undefined) {
      const created = createLabelTexture(dim.label, bucket);
      if (created === null) return;
      this.textureCache.set(cacheKey, created);
      entry = created;
    }

    const isSelected = dim.kind === "selected-gap";
    const material = new THREE.SpriteMaterial({
      map: entry.texture,
      transparent: true,
      depthTest: !isSelected && !this.topDownMode,
      depthWrite: false,
    });
    const sprite = new THREE.Sprite(material);
    sprite.userData.alwaysOnTop = isSelected;
    const midX = (dim.p1x + dim.p2x) * 0.5;
    const midZ = (dim.p1z + dim.p2z) * 0.5;
    const heightWorld =
      dim.kind === "room"
        ? 0.25
        : isSelected
          ? 0.24
          : 0.21;
    sprite.scale.set(heightWorld * entry.aspect, heightWorld, 1);
    sprite.position.set(midX, dim.y + heightWorld * 0.56, midZ);
    sprite.renderOrder = isSelected ? 32 : 26;
    sprite.userData.excludeFromAo = true;
    sprite.raycast = noopRaycast;
    this.root.add(sprite);
    this.spriteObjects.push(sprite);
  }

  private clearRenderables(): void {
    for (const line of this.lineObjects) {
      line.geometry.dispose();
      line.removeFromParent();
    }
    this.lineObjects.length = 0;
    for (const sprite of this.spriteObjects) {
      sprite.material.dispose();
      sprite.removeFromParent();
    }
    this.spriteObjects.length = 0;
  }

  dispose(): void {
    this.clearRenderables();
    for (const entry of this.textureCache.values()) {
      entry.texture.dispose();
    }
    this.textureCache.clear();
    for (const material of Object.values(this.materials)) {
      material.dispose();
    }
    this.root.removeFromParent();
    this.lastKey = "";
  }
}

function buildSyncKey(input: FloorMeasurement3DInput): string {
  const parts: string[] = [input.planId, input.selectedId ?? ""];
  for (const app of input.appliances) {
    parts.push(
      `${app.id}:${Math.round(app.x * 1000)},${Math.round(app.z * 1000)},${Math.round(app.rotY * 100)}`,
    );
  }
  return parts.join("|");
}
