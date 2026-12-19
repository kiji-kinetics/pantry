import type { FloorLayoutDocument } from "@kiji-kinetics/bakery-model/bakery-floor-layout";
import { authoredId } from "../identity.ts";
import type { TravelRoute } from "../scenario.ts";
import { durationFromSeconds } from "../time.ts";
import {
  applianceFootprint,
  DEFAULT_ROOM_APPLIANCE_LAYOUTS,
  type ApplianceId,
} from "./appliance-catalogue.ts";
import { BAKERY_FLOOR_PLANS, type BakeryFloorPlanId } from "./bakery-room.ts";

/**
 * Plan 107 (Phase 2): Generic obstacle-aware shortest-path walk-graph solver
 * over any tenant `FloorLayoutDocument`, replacing the fixed 9 `SHIFT_LOCATIONS`.
 *
 * Also builds starter `FloorLayoutDocument` templates from the built-in Tokyo rooms.
 */

type WalkSpeedPreset = "standard" | "brisk" | "congested-aisle";

const WALK_SPEED_MPS: Readonly<Record<WalkSpeedPreset, number>> = {
  standard: 1.1,
  brisk: 1.35,
  "congested-aisle": 0.8,
};

const CELL_SIZE_M = 0.2;
const CLEARANCE_M = 0.08;
const SQRT2 = Math.SQRT2;

/**
 * Creates a starter `FloorLayoutDocument` from one of the built-in Tokyo rooms
 * (offered as optional templates in Phase 2).
 */
export function starterFloorLayoutFromRoom(
  roomId: BakeryFloorPlanId,
  locationId: string,
  layoutId: string = roomId,
  stationIds: readonly ApplianceId[] = [
    "stage",
    "portion",
    "bake",
    "cool",
    "pack",
  ],
): FloorLayoutDocument {
  const room = BAKERY_FLOOR_PLANS[roomId];
  const poses = DEFAULT_ROOM_APPLIANCE_LAYOUTS[roomId];
  const equipment = stationIds.map((id) => {
    const fp = applianceFootprint(roomId, id);
    const pose = poses[id];
    return {
      instanceId: id,
      modelId: id,
      label: fp.label,
      x: pose.x,
      z: pose.z,
      rotY: pose.rotY,
      halfWidth: fp.halfWidth,
      halfDepth: fp.halfDepth,
      handoffOffset: [fp.handoffOffset[0], fp.handoffOffset[1]] as [
        number,
        number,
      ],
      capacity: 1,
      ratedKw: fp.ratedKw,
    };
  });
  return {
    schema: "floor_layout.v1",
    layoutId,
    locationId,
    title: room.shortLabel,
    templateRoomId: roomId,
    widthMeters: room.width,
    depthMeters: room.depth,
    ceilingHeightMeters: room.ceilingHeight,
    polygon:
      room.polygon !== undefined
        ? room.polygon.map(([x, z]) => ({ x, z }))
        : null,
    zones: room.zones.map((z) => ({
      id: z.id,
      label: z.label,
      kind: z.kind,
      x0: z.x0,
      z0: z.z0,
      x1: z.x1,
      z1: z.z1,
    })),
    walls: room.walls.map((w) => ({
      id: w.id,
      x0: w.x0,
      z0: w.z0,
      x1: w.x1,
      z1: w.z1,
      thickness: w.thickness,
      height: w.height,
      exterior: w.exterior,
    })),
    doors: room.doors.map((d) => ({
      id: d.id,
      label: d.label,
      hingeX: d.hingeX,
      hingeZ: d.hingeZ,
      leafX: d.leafX,
      leafZ: d.leafZ,
      width: d.width,
      height: d.height,
      swingRad: d.swingRad,
    })),
    windows: room.windows.map((w) => ({
      id: w.id,
      label: w.label,
      x0: w.x0,
      z0: w.z0,
      x1: w.x1,
      z1: w.z1,
      sillHeight: w.sillHeight,
      headHeight: w.headHeight,
      storefront: w.storefront,
    })),
    equipment,
  };
}

type GridBox = Readonly<{ x0: number; z0: number; x1: number; z1: number }>;

function rotatedHandoff(
  eq: FloorLayoutDocument["equipment"][number],
): readonly [number, number] {
  const cos = Math.cos(eq.rotY);
  const sin = Math.sin(eq.rotY);
  const [ox, oz] = eq.handoffOffset;
  return [eq.x + ox * cos + oz * sin, eq.z - ox * sin + oz * cos];
}

function equipmentBox(eq: FloorLayoutDocument["equipment"][number]): GridBox {
  const cos = Math.abs(Math.cos(eq.rotY));
  const sin = Math.abs(Math.sin(eq.rotY));
  const hw = eq.halfWidth * cos + eq.halfDepth * sin + CLEARANCE_M;
  const hd = eq.halfWidth * sin + eq.halfDepth * cos + CLEARANCE_M;
  return { x0: eq.x - hw, z0: eq.z - hd, x1: eq.x + hw, z1: eq.z + hd };
}

function pointNearSegment(
  px: number,
  pz: number,
  x0: number,
  z0: number,
  x1: number,
  z1: number,
  radius: number,
): boolean {
  const dx = x1 - x0;
  const dz = z1 - z0;
  const lenSq = dx * dx + dz * dz;
  if (lenSq < 1e-8) {
    return (px - x0) ** 2 + (pz - z0) ** 2 <= radius * radius;
  }
  const t = Math.max(0, Math.min(1, ((px - x0) * dx + (pz - z0) * dz) / lenSq));
  const projX = x0 + t * dx;
  const projZ = z0 + t * dz;
  return (px - projX) ** 2 + (pz - projZ) ** 2 <= radius * radius;
}

function pointInPolygon(
  px: number,
  pz: number,
  polygon: readonly Readonly<{ x: number; z: number }>[],
): boolean {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i, i += 1) {
    const a = polygon[i]!;
    const b = polygon[j]!;
    if (
      a.z > pz !== b.z > pz &&
      px < ((b.x - a.x) * (pz - a.z)) / (b.z - a.z) + a.x
    ) {
      inside = !inside;
    }
  }
  return inside;
}

type WalkGraphResult = Readonly<{
  routes: readonly TravelRoute[];
  distancesMeters: Readonly<Record<string, number>>;
}>;

/**
 * Computes complete directed `TravelRoute[]` between every pair of placed
 * equipment stations in `layout` using 8-connected shortest-path routing over
 * the room's walkable floor grid. Falls back to 1.25x Manhattan distance if
 * a station's handoff point is boxed in so compilation stays total.
 */
export function solveFloorWalkGraph(
  layout: FloorLayoutDocument,
  walkSpeedPreset: WalkSpeedPreset = "standard",
): WalkGraphResult {
  const speed = WALK_SPEED_MPS[walkSpeedPreset];
  const halfW = layout.widthMeters / 2;
  const halfD = layout.depthMeters / 2;
  const cols = Math.max(
    4,
    Math.min(200, Math.ceil(layout.widthMeters / CELL_SIZE_M)),
  );
  const rows = Math.max(
    4,
    Math.min(200, Math.ceil(layout.depthMeters / CELL_SIZE_M)),
  );
  const stepX = layout.widthMeters / cols;
  const stepZ = layout.depthMeters / rows;

  const boxes = layout.equipment.map(equipmentBox);
  const interiorWalls = layout.walls.filter((w) => !w.exterior);
  const roomPolygon = layout.polygon;

  // Build walkability grid (1 = blocked, 0 = walkable).
  const blocked = new Uint8Array(cols * rows);
  for (let r = 0; r < rows; r += 1) {
    const cz = -halfD + (r + 0.5) * stepZ;
    for (let c = 0; c < cols; c += 1) {
      const cx = -halfW + (c + 0.5) * stepX;
      let isBlocked =
        roomPolygon !== null && !pointInPolygon(cx, cz, roomPolygon);
      if (!isBlocked) {
        for (const box of boxes) {
          if (cx >= box.x0 && cx <= box.x1 && cz >= box.z0 && cz <= box.z1) {
            isBlocked = true;
            break;
          }
        }
      }
      if (!isBlocked) {
        for (const wall of interiorWalls) {
          if (
            pointNearSegment(
              cx,
              cz,
              wall.x0,
              wall.z0,
              wall.x1,
              wall.z1,
              wall.thickness / 2 + CLEARANCE_M,
            )
          ) {
            isBlocked = true;
            break;
          }
        }
      }
      if (isBlocked) blocked[r * cols + c] = 1;
    }
  }

  function worldToCell(x: number, z: number): readonly [number, number] {
    const c = Math.max(0, Math.min(cols - 1, Math.floor((x + halfW) / stepX)));
    const r = Math.max(0, Math.min(rows - 1, Math.floor((z + halfD) / stepZ)));
    return [c, r];
  }

  // Locate nearest walkable cell to each station's rotated handoff point.
  const stationCells = layout.equipment.map((eq) => {
    const [hx, hz] = rotatedHandoff(eq);
    const clampedX = Math.max(-halfW + 0.05, Math.min(halfW - 0.05, hx));
    const clampedZ = Math.max(-halfD + 0.05, Math.min(halfD - 0.05, hz));
    const [c0, r0] = worldToCell(clampedX, clampedZ);
    let bestIdx = r0 * cols + c0;
    if (blocked[bestIdx] === 1) {
      let bestDist = Infinity;
      for (let dr = -4; dr <= 4; dr += 1) {
        for (let dc = -4; dc <= 4; dc += 1) {
          const r = r0 + dr;
          const c = c0 + dc;
          if (r < 0 || r >= rows || c < 0 || c >= cols) continue;
          const idx = r * cols + c;
          if (blocked[idx] === 1) continue;
          const d = dr * dr + dc * dc;
          if (d < bestDist) {
            bestDist = d;
            bestIdx = idx;
          }
        }
      }
    }
    return {
      id: eq.instanceId,
      hx: clampedX,
      hz: clampedZ,
      cellIdx: bestIdx,
    };
  });

  const dirs: readonly (readonly [number, number, number])[] = [
    [1, 0, stepX],
    [-1, 0, stepX],
    [0, 1, stepZ],
    [0, -1, stepZ],
    [1, 1, Math.hypot(stepX, stepZ)],
    [1, -1, Math.hypot(stepX, stepZ)],
    [-1, 1, Math.hypot(stepX, stepZ)],
    [-1, -1, Math.hypot(stepX, stepZ)],
  ];
  // Avoid unused constant warning while documenting diagonal metric.
  void SQRT2;

  const totalCells = cols * rows;
  const routes: TravelRoute[] = [];
  const distancesMeters: Record<string, number> = {};

  for (const from of stationCells) {
    // Dijkstra over small room grid (typically <= 30x25 = 750 cells).
    const dist = new Float64Array(totalCells);
    dist.fill(Infinity);
    const visited = new Uint8Array(totalCells);
    dist[from.cellIdx] = 0;
    const heap: number[] = [from.cellIdx];

    while (heap.length > 0) {
      // Pop smallest-distance cell from open set.
      let bestPos = 0;
      let bestD = dist[heap[0]!]!;
      for (let i = 1; i < heap.length; i += 1) {
        const d = dist[heap[i]!]!;
        if (d < bestD) {
          bestD = d;
          bestPos = i;
        }
      }
      const cur = heap[bestPos]!;
      heap[bestPos] = heap[heap.length - 1]!;
      heap.pop();
      if (visited[cur] === 1) continue;
      visited[cur] = 1;
      const cr = Math.floor(cur / cols);
      const cc = cur % cols;

      for (const [dc, dr, weight] of dirs) {
        const nr = cr + dr;
        const nc = cc + dc;
        if (nr < 0 || nr >= rows || nc < 0 || nc >= cols) continue;
        const nIdx = nr * cols + nc;
        if (visited[nIdx] === 1 || blocked[nIdx] === 1) continue;
        const nd = bestD + weight;
        if (nd < dist[nIdx]!) {
          dist[nIdx] = nd;
          heap.push(nIdx);
        }
      }
    }

    for (const to of stationCells) {
      if (from.id === to.id) continue;
      const gridDist = dist[to.cellIdx]!;
      const manhattanFallback =
        (Math.abs(from.hx - to.hx) + Math.abs(from.hz - to.hz)) * 1.25;
      const meters = Number.isFinite(gridDist)
        ? Math.max(0.2, gridDist)
        : Math.max(0.5, manhattanFallback);
      const roundedMeters = Number(meters.toFixed(2));
      distancesMeters[`${from.id}->${to.id}`] = roundedMeters;
      const travelSeconds = Math.max(1, Math.round(meters / speed));
      const tickDur = durationFromSeconds(travelSeconds);
      if (!tickDur.ok) continue;
      routes.push({
        from: authoredId("location", from.id),
        to: authoredId("location", to.id),
        duration: tickDur.value,
        evidence: "model",
      });
    }
  }

  return { routes, distancesMeters };
}
