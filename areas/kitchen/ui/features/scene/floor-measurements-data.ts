import type { BakeryFloorPlanSpec } from "@kiji-kinetics/production-simulation/floor/bakery-room";
import {
  applianceFootprint,
  type ApplianceId,
} from "@kiji-kinetics/production-simulation/floor/appliance-catalogue";
import {
  getApplianceBox,
  type Box2D,
} from "@kiji-kinetics/production-simulation/floor/collisions";

const MEASUREMENTS_STORAGE_KEY = "pantry:floor-measurements:v1";

let showFloorMeasurements = loadInitialMeasurementsState();
const measurementListeners = new Set<() => void>();

function loadInitialMeasurementsState(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.localStorage.getItem(MEASUREMENTS_STORAGE_KEY) === "true";
  } catch {
    return false;
  }
}

export function getShowFloorMeasurements(): boolean {
  return showFloorMeasurements;
}

export function setShowFloorMeasurements(next: boolean): void {
  if (showFloorMeasurements === next) return;
  showFloorMeasurements = next;
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(MEASUREMENTS_STORAGE_KEY, String(next));
    } catch {
      // Ignore storage write failures in restricted environments.
    }
  }
  for (const listener of measurementListeners) listener();
}

export function toggleShowFloorMeasurements(): boolean {
  const next = !showFloorMeasurements;
  setShowFloorMeasurements(next);
  return next;
}

export function subscribeShowFloorMeasurements(
  listener: () => void,
): () => void {
  measurementListeners.add(listener);
  return () => {
    measurementListeners.delete(listener);
  };
}

export type DimensionKind =
  | "room"
  | "wall"
  | "opening"
  | "fixture"
  | "appliance"
  | "clearance"
  | "selected-gap";

export type DimensionLine = Readonly<{
  id: string;
  kind: DimensionKind;
  /** Baseline endpoints on the measured edge (metres). */
  ax: number;
  az: number;
  bx: number;
  bz: number;
  /** Offset endpoints of the dimension line (metres). */
  p1x: number;
  p1z: number;
  p2x: number;
  p2z: number;
  /** Elevation for 3D rendering (metres). */
  y: number;
  /** Measured span in millimetres. */
  mm: number;
  /** Formatted architectural label, e.g. "1200mm". */
  label: string;
}>;

export type MeasuredAppliance = Readonly<{
  id: ApplianceId;
  x: number;
  z: number;
  rotY: number;
  selected?: boolean;
}>;

export type FloorMeasurementInput = Readonly<{
  spec: BakeryFloorPlanSpec;
  appliances: readonly MeasuredAppliance[];
  selectedId?: ApplianceId | null;
}>;

const DIMENSION_Y = 0.045;
const SELECTED_GAP_Y = 0.055;
const MIN_WALL_LENGTH_M = 0.38;
const MIN_OPENING_WIDTH_M = 0.45;
const MIN_FIXTURE_SIDE_M = 0.32;
const MIN_AISLE_GAP_M = 0.38;
const MAX_AISLE_GAP_M = 1.85;
const MIN_SELECTED_GAP_M = 0.06;
const MAX_SELECTED_GAP_M = 2.6;

function rectBox(
  x0: number,
  z0: number,
  x1: number,
  z1: number,
  pad = 0,
): Box2D {
  return {
    x0: Math.min(x0, x1) - pad,
    z0: Math.min(z0, z1) - pad,
    x1: Math.max(x0, x1) + pad,
    z1: Math.max(z0, z1) + pad,
  };
}

function makeDimension(
  id: string,
  kind: DimensionKind,
  ax: number,
  az: number,
  bx: number,
  bz: number,
  nx: number,
  nz: number,
  offset: number,
  y = DIMENSION_Y,
): DimensionLine | null {
  const length = Math.hypot(bx - ax, bz - az);
  if (!Number.isFinite(length) || length < 0.01) return null;
  const mm = Math.round(length * 1000);
  if (mm < 10) return null;
  return {
    id,
    kind,
    ax,
    az,
    bx,
    bz,
    p1x: ax + nx * offset,
    p1z: az + nz * offset,
    p2x: bx + nx * offset,
    p2z: bz + nz * offset,
    y,
    mm,
    label: `${mm}mm`,
  };
}

function pointInPolygon(
  x: number,
  z: number,
  polygon: readonly (readonly [number, number])[],
): boolean {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const pi = polygon[i];
    const pj = polygon[j];
    if (pi === undefined || pj === undefined) continue;
    const xi = pi[0];
    const zi = pi[1];
    const xj = pj[0];
    const zj = pj[1];
    const intersects =
      zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi + 1e-12) + xi;
    if (intersects) inside = !inside;
  }
  return inside;
}

function isInsideRoomFloor(
  spec: BakeryFloorPlanSpec,
  x: number,
  z: number,
): boolean {
  if (spec.polygon !== undefined && spec.polygon.length >= 3) {
    return pointInPolygon(x, z, spec.polygon);
  }
  for (const zone of spec.zones) {
    const minX = Math.min(zone.x0, zone.x1);
    const maxX = Math.max(zone.x0, zone.x1);
    const minZ = Math.min(zone.z0, zone.z1);
    const maxZ = Math.max(zone.z0, zone.z1);
    if (x >= minX && x <= maxX && z >= minZ && z <= maxZ) {
      if (zone.polygon !== undefined && zone.polygon.length >= 3) {
        if (pointInPolygon(x, z, zone.polygon)) return true;
      } else {
        return true;
      }
    }
  }
  return false;
}

function isInsideMainZone(
  spec: BakeryFloorPlanSpec,
  x: number,
  z: number,
): boolean {
  for (const zone of spec.zones) {
    if (zone.kind !== "main") continue;
    const minX = Math.min(zone.x0, zone.x1);
    const maxX = Math.max(zone.x0, zone.x1);
    const minZ = Math.min(zone.z0, zone.z1);
    const maxZ = Math.max(zone.z0, zone.z1);
    if (x >= minX && x <= maxX && z >= minZ && z <= maxZ) return true;
  }
  return false;
}

function distanceToBox(x: number, z: number, box: Box2D): number {
  const dx = Math.max(box.x0 - x, 0, x - box.x1);
  const dz = Math.max(box.z0 - z, 0, z - box.z1);
  return Math.hypot(dx, dz);
}

function wallBoundingBox(wall: BakeryFloorPlanSpec["walls"][number]): Box2D {
  return rectBox(wall.x0, wall.z0, wall.x1, wall.z1, wall.thickness * 0.5);
}

function scoreOpenPoint(
  spec: BakeryFloorPlanSpec,
  x: number,
  z: number,
  obstacles: readonly Box2D[],
): number {
  let score = isInsideRoomFloor(spec, x, z) ? 1.5 : -2.0;
  if (isInsideMainZone(spec, x, z)) score += 0.6;
  let minClearance = 3.0;
  for (const box of obstacles) {
    const d = distanceToBox(x, z, box);
    if (d < minClearance) minClearance = d;
  }
  return score + Math.min(minClearance, 1.5);
}

function rotatedCorner(
  cx: number,
  cz: number,
  rotY: number,
  localX: number,
  localZ: number,
): readonly [number, number] {
  const cos = Math.cos(rotY);
  const sin = Math.sin(rotY);
  return [cx + localX * cos + localZ * sin, cz - localX * sin + localZ * cos];
}

function segmentOverlap(
  a0: number,
  a1: number,
  b0: number,
  b1: number,
): readonly [number, number] | null {
  const lo = Math.max(Math.min(a0, a1), Math.min(b0, b1));
  const hi = Math.min(Math.max(a0, a1), Math.max(b0, b1));
  return hi > lo ? [lo, hi] : null;
}

function buildObstacleBoxes(
  spec: BakeryFloorPlanSpec,
  appliances: readonly MeasuredAppliance[],
  excludeId?: string,
): readonly Readonly<{
  id: string;
  box: Box2D;
  kind: "wall" | "fixture" | "appliance";
}>[] {
  const list: {
    id: string;
    box: Box2D;
    kind: "wall" | "fixture" | "appliance";
  }[] = [];
  for (const wall of spec.walls) {
    if (wall.height < 0.3) continue;
    list.push({
      id: `wall:${wall.id}`,
      box: wallBoundingBox(wall),
      kind: "wall",
    });
  }
  for (const col of spec.columns) {
    list.push({
      id: `col:${col.id}`,
      box: rectBox(col.x0, col.z0, col.x1, col.z1),
      kind: "wall",
    });
  }
  for (const fixture of spec.fixtures) {
    if (fixture.kind === "toilet") continue;
    list.push({
      id: `fixture:${fixture.id}`,
      box: rectBox(fixture.x0, fixture.z0, fixture.x1, fixture.z1),
      kind: "fixture",
    });
  }
  for (const app of appliances) {
    if (app.id === excludeId) continue;
    if (app.id === "decor-planter" && app.selected !== true) continue;
    list.push({
      id: `appliance:${app.id}`,
      box: getApplianceBox(spec.id, app.id, app.x, app.z, app.rotY),
      kind: "appliance",
    });
  }
  return list;
}

function computeSelectedGaps(
  spec: BakeryFloorPlanSpec,
  selected: MeasuredAppliance,
  appliances: readonly MeasuredAppliance[],
): readonly DimensionLine[] {
  const box = getApplianceBox(
    spec.id,
    selected.id,
    selected.x,
    selected.z,
    selected.rotY,
  );
  const obstacles = buildObstacleBoxes(spec, appliances, selected.id);
  const lines: DimensionLine[] = [];

  // Probe -X (west), +X (east), -Z (north), +Z (south)
  const directions = [
    { key: "west", axis: "x" as const, sign: -1 as const },
    { key: "east", axis: "x" as const, sign: 1 as const },
    { key: "north", axis: "z" as const, sign: -1 as const },
    { key: "south", axis: "z" as const, sign: 1 as const },
  ];

  for (const dir of directions) {
    let bestGap = Number.POSITIVE_INFINITY;
    let bestLine: DimensionLine | null = null;
    for (const obs of obstacles) {
      if (dir.axis === "x") {
        const overlap = segmentOverlap(box.z0, box.z1, obs.box.z0, obs.box.z1);
        if (overlap === null || overlap[1] - overlap[0] < 0.08) continue;
        const gap = dir.sign < 0 ? box.x0 - obs.box.x1 : obs.box.x0 - box.x1;
        if (
          gap < MIN_SELECTED_GAP_M ||
          gap > MAX_SELECTED_GAP_M ||
          gap >= bestGap
        )
          continue;
        const midZ = (overlap[0] + overlap[1]) * 0.5;
        const xStart = dir.sign < 0 ? obs.box.x1 : box.x1;
        const xEnd = dir.sign < 0 ? box.x0 : obs.box.x0;
        if (!isInsideRoomFloor(spec, (xStart + xEnd) * 0.5, midZ)) continue;
        bestGap = gap;
        bestLine = makeDimension(
          `selected-gap:${selected.id}:${dir.key}`,
          "selected-gap",
          xStart,
          midZ,
          xEnd,
          midZ,
          0,
          1,
          0,
          SELECTED_GAP_Y,
        );
      } else {
        const overlap = segmentOverlap(box.x0, box.x1, obs.box.x0, obs.box.x1);
        if (overlap === null || overlap[1] - overlap[0] < 0.08) continue;
        const gap = dir.sign < 0 ? box.z0 - obs.box.z1 : obs.box.z0 - box.z1;
        if (
          gap < MIN_SELECTED_GAP_M ||
          gap > MAX_SELECTED_GAP_M ||
          gap >= bestGap
        )
          continue;
        const midX = (overlap[0] + overlap[1]) * 0.5;
        const zStart = dir.sign < 0 ? obs.box.z1 : box.z1;
        const zEnd = dir.sign < 0 ? box.z0 : obs.box.z0;
        if (!isInsideRoomFloor(spec, midX, (zStart + zEnd) * 0.5)) continue;
        bestGap = gap;
        bestLine = makeDimension(
          `selected-gap:${selected.id}:${dir.key}`,
          "selected-gap",
          midX,
          zStart,
          midX,
          zEnd,
          1,
          0,
          0,
          SELECTED_GAP_Y,
        );
      }
    }
    if (bestLine !== null) lines.push(bestLine);
  }

  return lines;
}

function isGapObstructed(
  axis: "x" | "z",
  start: number,
  end: number,
  fixedCoord: number,
  allBoxes: readonly Box2D[],
  ignoreA: Box2D,
  ignoreB: Box2D,
): boolean {
  const lo = Math.min(start, end) + 0.03;
  const hi = Math.max(start, end) - 0.03;
  if (hi <= lo) return false;
  for (const box of allBoxes) {
    if (box === ignoreA || box === ignoreB) continue;
    if (axis === "x") {
      if (
        fixedCoord >= box.z0 - 0.05 &&
        fixedCoord <= box.z1 + 0.05 &&
        box.x1 > lo &&
        box.x0 < hi
      ) {
        return true;
      }
    } else {
      if (
        fixedCoord >= box.x0 - 0.05 &&
        fixedCoord <= box.x1 + 0.05 &&
        box.z1 > lo &&
        box.z0 < hi
      ) {
        return true;
      }
    }
  }
  return false;
}

function computeAisleClearances(
  spec: BakeryFloorPlanSpec,
  appliances: readonly MeasuredAppliance[],
  selectedId: ApplianceId | null,
): readonly DimensionLine[] {
  const obstacles = buildObstacleBoxes(spec, appliances);
  const allBoxes = obstacles.map((o) => o.box);
  const furniture = obstacles.filter((o) => o.kind !== "wall");

  type Candidate = Readonly<{
    line: DimensionLine;
    axis: "x" | "z";
    midX: number;
    midZ: number;
    priority: number;
  }>;
  const candidates: Candidate[] = [];

  for (let i = 0; i < furniture.length; i += 1) {
    const a = furniture[i];
    if (a === undefined) continue;
    if (selectedId !== null && a.id === `appliance:${selectedId}`) continue;
    for (let j = i + 1; j < obstacles.length; j += 1) {
      const b = obstacles[j];
      if (b === undefined) continue;
      if (selectedId !== null && b.id === `appliance:${selectedId}`) continue;

      // Horizontal aisle (along X)
      const zOverlap = segmentOverlap(a.box.z0, a.box.z1, b.box.z0, b.box.z1);
      if (zOverlap !== null && zOverlap[1] - zOverlap[0] >= 0.34) {
        const gap =
          a.box.x1 <= b.box.x0
            ? b.box.x0 - a.box.x1
            : b.box.x1 <= a.box.x0
              ? a.box.x0 - b.box.x1
              : -1;
        if (gap >= MIN_AISLE_GAP_M && gap <= MAX_AISLE_GAP_M) {
          const xStart = a.box.x1 <= b.box.x0 ? a.box.x1 : b.box.x1;
          const xEnd = a.box.x1 <= b.box.x0 ? b.box.x0 : a.box.x0;
          const midX = (xStart + xEnd) * 0.5;
          const midZ = (zOverlap[0] + zOverlap[1]) * 0.5;
          if (
            isInsideMainZone(spec, midX, midZ) &&
            !isGapObstructed("x", xStart, xEnd, midZ, allBoxes, a.box, b.box)
          ) {
            const line = makeDimension(
              `aisle:x:${a.id}:${b.id}`,
              "clearance",
              xStart,
              midZ,
              xEnd,
              midZ,
              0,
              1,
              0,
              DIMENSION_Y,
            );
            if (line !== null) {
              const priority =
                (b.kind === "appliance" ? 2 : 1) +
                (zOverlap[1] - zOverlap[0]) -
                gap * 0.35;
              candidates.push({ line, axis: "x", midX, midZ, priority });
            }
          }
        }
      }

      // Vertical aisle (along Z)
      const xOverlap = segmentOverlap(a.box.x0, a.box.x1, b.box.x0, b.box.x1);
      if (xOverlap !== null && xOverlap[1] - xOverlap[0] >= 0.34) {
        const gap =
          a.box.z1 <= b.box.z0
            ? b.box.z0 - a.box.z1
            : b.box.z1 <= a.box.z0
              ? a.box.z0 - b.box.z1
              : -1;
        if (gap >= MIN_AISLE_GAP_M && gap <= MAX_AISLE_GAP_M) {
          const zStart = a.box.z1 <= b.box.z0 ? a.box.z1 : b.box.z1;
          const zEnd = a.box.z1 <= b.box.z0 ? b.box.z0 : a.box.z0;
          const midX = (xOverlap[0] + xOverlap[1]) * 0.5;
          const midZ = (zStart + zEnd) * 0.5;
          if (
            isInsideMainZone(spec, midX, midZ) &&
            !isGapObstructed("z", zStart, zEnd, midX, allBoxes, a.box, b.box)
          ) {
            const line = makeDimension(
              `aisle:z:${a.id}:${b.id}`,
              "clearance",
              midX,
              zStart,
              midX,
              zEnd,
              1,
              0,
              0,
              DIMENSION_Y,
            );
            if (line !== null) {
              const priority =
                (b.kind === "appliance" ? 2 : 1) +
                (xOverlap[1] - xOverlap[0]) -
                gap * 0.35;
              candidates.push({ line, axis: "z", midX, midZ, priority });
            }
          }
        }
      }
    }
  }

  candidates.sort((a, b) => b.priority - a.priority);
  const accepted: Candidate[] = [];
  for (const candidate of candidates) {
    if (accepted.length >= 6) break;
    const tooClose = accepted.some(
      (existing) =>
        Math.hypot(
          existing.midX - candidate.midX,
          existing.midZ - candidate.midZ,
        ) < 0.72,
    );
    if (!tooClose) accepted.push(candidate);
  }
  return accepted.map((c) => c.line);
}

/**
 * Computes CAD-style architectural dimension lines for walls, doorways,
 * built-in sinks/chases, placed benches/appliances/furnishings, and key
 * walkway clearances. Pure and deterministic for both 3D WebGL and 2D SVG.
 */
export function computeFloorMeasurements(
  input: FloorMeasurementInput,
): readonly DimensionLine[] {
  const spec = input.spec;
  const lines: DimensionLine[] = [];
  const halfW = spec.width * 0.5;
  const halfD = spec.depth * 0.5;

  const allSceneObstacles = buildObstacleBoxes(spec, input.appliances);
  const allWallAndFurnitureBoxes = allSceneObstacles.map((o) => o.box);

  // 1. Exterior walls & interior partitions
  let hasFullNorthWall = false;
  let hasFullWestWall = false;

  for (const wall of spec.walls) {
    // Skip very low glazing sills — storefront windows carry their own span.
    if (wall.height < 0.35) continue;
    const dx = wall.x1 - wall.x0;
    const dz = wall.z1 - wall.z0;
    const length = Math.hypot(dx, dz);
    if (length < MIN_WALL_LENGTH_M) continue;

    // Check if an exterior wall already covers the exact outer room span.
    const isHorizontal = Math.abs(dz) < 0.04;
    const isVertical = Math.abs(dx) < 0.04;
    if (
      wall.exterior &&
      isHorizontal &&
      Math.abs(wall.z0 - -halfD) < 0.08 &&
      Math.abs(length - spec.width) < 0.08
    ) {
      hasFullNorthWall = true;
    }
    if (
      wall.exterior &&
      isVertical &&
      Math.abs(wall.x0 - -halfW) < 0.08 &&
      Math.abs(length - spec.depth) < 0.08
    ) {
      hasFullWestWall = true;
    }

    const ux = dx / length;
    const uz = dz / length;
    const leftNx = -uz;
    const leftNz = ux;
    const midX = (wall.x0 + wall.x1) * 0.5;
    const midZ = (wall.z0 + wall.z1) * 0.5;

    let nx = leftNx;
    let nz = leftNz;
    let offset = 0.24;

    if (wall.exterior) {
      const leftInside = isInsideRoomFloor(
        spec,
        midX + leftNx * 0.28,
        midZ + leftNz * 0.28,
      );
      const rightInside = isInsideRoomFloor(
        spec,
        midX - leftNx * 0.28,
        midZ - leftNz * 0.28,
      );
      if (leftInside && !rightInside) {
        nx = -leftNx;
        nz = -leftNz;
      } else if (!leftInside && !rightInside) {
        // Fallback: push outward from room center
        const dot = midX * leftNx + midZ * leftNz;
        if (dot < 0) {
          nx = -leftNx;
          nz = -leftNz;
        }
      }
      offset = wall.thickness * 0.5 + 0.32;
    } else {
      const leftScore = scoreOpenPoint(
        spec,
        midX + leftNx * 0.34,
        midZ + leftNz * 0.34,
        allWallAndFurnitureBoxes,
      );
      const rightScore = scoreOpenPoint(
        spec,
        midX - leftNx * 0.34,
        midZ - leftNz * 0.34,
        allWallAndFurnitureBoxes,
      );
      if (rightScore > leftScore) {
        nx = -leftNx;
        nz = -leftNz;
      }
      offset = wall.thickness * 0.5 + 0.14;
    }

    const dim = makeDimension(
      `wall:${wall.id}`,
      "wall",
      wall.x0,
      wall.z0,
      wall.x1,
      wall.z1,
      nx,
      nz,
      offset,
    );
    if (dim !== null) lines.push(dim);
  }

  // 2. Overall room bounding width & depth (outer chain, deduplicated if full wall exists)
  if (!hasFullNorthWall) {
    const northRoom = makeDimension(
      `room:${spec.id}:width`,
      "room",
      -halfW,
      -halfD,
      halfW,
      -halfD,
      0,
      -1,
      0.62,
    );
    if (northRoom !== null) lines.push(northRoom);
  }
  if (!hasFullWestWall) {
    const westRoom = makeDimension(
      `room:${spec.id}:depth`,
      "room",
      -halfW,
      -halfD,
      -halfW,
      halfD,
      -1,
      0,
      0.62,
    );
    if (westRoom !== null) lines.push(westRoom);
  }

  // 3. Doorway & storefront window openings
  for (const door of spec.doors) {
    if (door.width < MIN_OPENING_WIDTH_M) continue;
    const closedAngle =
      Math.atan2(door.leafZ - door.hingeZ, door.leafX - door.hingeX) +
      door.swingRad;
    const x1 = door.hingeX + Math.cos(closedAngle) * door.width;
    const z1 = door.hingeZ + Math.sin(closedAngle) * door.width;
    const dx = x1 - door.hingeX;
    const dz = z1 - door.hingeZ;
    const len = Math.hypot(dx, dz);
    if (len < MIN_OPENING_WIDTH_M) continue;
    const leftNx = -dz / len;
    const leftNz = dx / len;
    const midX = (door.hingeX + x1) * 0.5;
    const midZ = (door.hingeZ + z1) * 0.5;
    const leftInside = isInsideRoomFloor(
      spec,
      midX + leftNx * 0.25,
      midZ + leftNz * 0.25,
    );
    const nx = leftInside ? -leftNx : leftNx;
    const nz = leftInside ? -leftNz : leftNz;
    const dim = makeDimension(
      `door:${door.id}`,
      "opening",
      door.hingeX,
      door.hingeZ,
      x1,
      z1,
      nx,
      nz,
      0.18,
    );
    if (dim !== null) lines.push(dim);
  }

  for (const win of spec.windows) {
    if (!win.storefront) continue;
    const dx = win.x1 - win.x0;
    const dz = win.z1 - win.z0;
    const len = Math.hypot(dx, dz);
    if (len < MIN_OPENING_WIDTH_M) continue;
    const leftNx = -dz / len;
    const leftNz = dx / len;
    const midX = (win.x0 + win.x1) * 0.5;
    const midZ = (win.z0 + win.z1) * 0.5;
    const leftInside = isInsideRoomFloor(
      spec,
      midX + leftNx * 0.28,
      midZ + leftNz * 0.28,
    );
    const nx = leftInside ? -leftNx : leftNx;
    const nz = leftInside ? -leftNz : leftNz;
    const dim = makeDimension(
      `window:${win.id}`,
      "opening",
      win.x0,
      win.z0,
      win.x1,
      win.z1,
      nx,
      nz,
      0.26,
    );
    if (dim !== null) lines.push(dim);
  }

  // Build wall/column obstacle boxes for choosing the cleanest open side of fixtures & benches
  const wallObstacles: Box2D[] = [
    ...spec.walls.map(wallBoundingBox),
    ...spec.columns.map((c) => ({
      x0: Math.min(c.x0, c.x1),
      z0: Math.min(c.z0, c.z1),
      x1: Math.max(c.x0, c.x1),
      z1: Math.max(c.z0, c.z1),
    })),
  ];

  // 4. Built-in sink counters & structural chases
  for (const fixture of spec.fixtures) {
    if (fixture.kind !== "sink-counter") continue;
    const x0 = Math.min(fixture.x0, fixture.x1);
    const x1 = Math.max(fixture.x0, fixture.x1);
    const z0 = Math.min(fixture.z0, fixture.z1);
    const z1 = Math.max(fixture.z0, fixture.z1);
    const w = x1 - x0;
    const d = z1 - z0;
    const cx = (x0 + x1) * 0.5;
    const cz = (z0 + z1) * 0.5;

    if (w >= MIN_FIXTURE_SIDE_M) {
      const southScore = scoreOpenPoint(spec, cx, z1 + 0.22, wallObstacles);
      const northScore = scoreOpenPoint(spec, cx, z0 - 0.22, wallObstacles);
      const useSouth = southScore >= northScore;
      const dimW = makeDimension(
        `fixture:${fixture.id}:w`,
        "fixture",
        x0,
        useSouth ? z1 : z0,
        x1,
        useSouth ? z1 : z0,
        0,
        useSouth ? 1 : -1,
        0.09,
      );
      if (dimW !== null) lines.push(dimW);
    }
    if (d >= MIN_FIXTURE_SIDE_M) {
      const eastScore = scoreOpenPoint(spec, x1 + 0.22, cz, wallObstacles);
      const westScore = scoreOpenPoint(spec, x0 - 0.22, cz, wallObstacles);
      const useEast = eastScore >= westScore;
      const dimD = makeDimension(
        `fixture:${fixture.id}:d`,
        "fixture",
        useEast ? x1 : x0,
        z0,
        useEast ? x1 : x0,
        z1,
        useEast ? 1 : -1,
        0,
        0.09,
      );
      if (dimD !== null) lines.push(dimD);
    }
  }

  for (const col of spec.columns) {
    const x0 = Math.min(col.x0, col.x1);
    const x1 = Math.max(col.x0, col.x1);
    const z0 = Math.min(col.z0, col.z1);
    const z1 = Math.max(col.z0, col.z1);
    const w = x1 - x0;
    const d = z1 - z0;
    if (Math.max(w, d) < 0.45) continue;
    const cx = (x0 + x1) * 0.5;
    const cz = (z0 + z1) * 0.5;
    if (d >= w) {
      const westScore = scoreOpenPoint(spec, x0 - 0.22, cz, wallObstacles);
      const eastScore = scoreOpenPoint(spec, x1 + 0.22, cz, wallObstacles);
      const useWest = westScore >= eastScore;
      const dim = makeDimension(
        `column:${col.id}:span`,
        "fixture",
        useWest ? x0 : x1,
        z0,
        useWest ? x0 : x1,
        z1,
        useWest ? -1 : 1,
        0,
        0.1,
      );
      if (dim !== null) lines.push(dim);
    } else {
      const southScore = scoreOpenPoint(spec, cx, z1 + 0.22, wallObstacles);
      const northScore = scoreOpenPoint(spec, cx, z0 - 0.22, wallObstacles);
      const useSouth = southScore >= northScore;
      const dim = makeDimension(
        `column:${col.id}:span`,
        "fixture",
        x0,
        useSouth ? z1 : z0,
        x1,
        useSouth ? z1 : z0,
        0,
        useSouth ? 1 : -1,
        0.1,
      );
      if (dim !== null) lines.push(dim);
    }
  }

  // 5. Placed benches, counters, vitrines & appliances (width & depth along open edges)
  const selectedId = input.selectedId ?? null;
  let selectedAppliance: MeasuredAppliance | null = null;

  for (const app of input.appliances) {
    const isSelected = selectedId === app.id || app.selected === true;
    if (isSelected) selectedAppliance = app;
    if (app.id === "decor-planter" && !isSelected) continue;
    const fp = applianceFootprint(spec.id, app.id);
    const hw = fp.halfWidth;
    const hd = fp.halfDepth;

    // Local axes in world XZ: u = +localX, v = +localZ
    const ux = Math.cos(app.rotY);
    const uz = -Math.sin(app.rotY);
    const vx = Math.sin(app.rotY);
    const vz = Math.cos(app.rotY);

    const peerObstacles = buildObstacleBoxes(
      spec,
      input.appliances,
      app.id,
    ).map((o) => o.box);

    // Choose open side for width (+v vs -v)
    const plusV = rotatedCorner(app.x, app.z, app.rotY, 0, hd + 0.28);
    const minusV = rotatedCorner(app.x, app.z, app.rotY, 0, -(hd + 0.28));
    const usePlusV =
      scoreOpenPoint(spec, plusV[0], plusV[1], peerObstacles) >=
      scoreOpenPoint(spec, minusV[0], minusV[1], peerObstacles);
    const zSign = usePlusV ? 1 : -1;
    const wA = rotatedCorner(app.x, app.z, app.rotY, -hw, zSign * hd);
    const wB = rotatedCorner(app.x, app.z, app.rotY, hw, zSign * hd);
    const widthDim = makeDimension(
      `app:${app.id}:w`,
      "appliance",
      wA[0],
      wA[1],
      wB[0],
      wB[1],
      zSign * vx,
      zSign * vz,
      0.13,
    );
    if (widthDim !== null) lines.push(widthDim);

    // Choose open side for depth (+u vs -u)
    const plusU = rotatedCorner(app.x, app.z, app.rotY, hw + 0.28, 0);
    const minusU = rotatedCorner(app.x, app.z, app.rotY, -(hw + 0.28), 0);
    const usePlusU =
      scoreOpenPoint(spec, plusU[0], plusU[1], peerObstacles) >=
      scoreOpenPoint(spec, minusU[0], minusU[1], peerObstacles);
    const xSign = usePlusU ? 1 : -1;
    const dA = rotatedCorner(app.x, app.z, app.rotY, xSign * hw, -hd);
    const dB = rotatedCorner(app.x, app.z, app.rotY, xSign * hw, hd);
    const depthDim = makeDimension(
      `app:${app.id}:d`,
      "appliance",
      dA[0],
      dA[1],
      dB[0],
      dB[1],
      xSign * ux,
      xSign * uz,
      0.13,
    );
    if (depthDim !== null) lines.push(depthDim);
  }

  // 6. Live 4-way clearance gaps for the selected/dragged bench or appliance
  if (selectedAppliance !== null) {
    lines.push(
      ...computeSelectedGaps(spec, selectedAppliance, input.appliances),
    );
  }

  // 7. Ambient key aisle clearances between counters/benches & opposing walls
  // Skip any ambient clearance whose label midpoint sits directly on an existing dimension label.
  const existingMidpoints = lines.map((d) => ({
    x: (d.p1x + d.p2x) * 0.5,
    z: (d.p1z + d.p2z) * 0.5,
  }));
  for (const aisle of computeAisleClearances(
    spec,
    input.appliances,
    selectedId,
  )) {
    const mx = (aisle.p1x + aisle.p2x) * 0.5;
    const mz = (aisle.p1z + aisle.p2z) * 0.5;
    const overlapsLabel = existingMidpoints.some(
      (pt) => Math.hypot(pt.x - mx, pt.z - mz) < 0.36,
    );
    if (!overlapsLabel) {
      lines.push(aisle);
      existingMidpoints.push({ x: mx, z: mz });
    }
  }

  return lines;
}
