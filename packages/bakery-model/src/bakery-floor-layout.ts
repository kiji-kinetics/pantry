import { Type, type Static } from "typebox";
import {
  PositiveInteger,
  recordParser,
  textLimit,
} from "@kiji-kinetics/contract-schema";

/**
 * Plan 107 (Phase 2): Tenant-authored custom floor layout document
 * (`floor_layout.v1`). Replaces hardcoded Tokyo rooms with arbitrary room
 * dimensions, walls, doors/windows with swing awareness, zones, and placed
 * equipment instances with rated electrical power (kW).
 */

const idPattern = Type.String({ pattern: "^[a-z0-9][a-z0-9-]{0,127}$" });
const labelText = textLimit(Type.String({ minLength: 1, maxLength: 120 }));
const finiteNumber = Type.Number({ minimum: -100, maximum: 100 });
const positiveMeters = Type.Number({ minimum: 0.1, maximum: 50 });

const layoutPointSchema = Type.Object(
  {
    x: finiteNumber,
    z: finiteNumber,
  },
  { additionalProperties: false },
);

const layoutZoneSchema = Type.Object(
  {
    id: idPattern,
    label: labelText,
    kind: Type.Union([
      Type.Literal("main"),
      Type.Literal("wet"),
      Type.Literal("toilet"),
      Type.Literal("corridor"),
      Type.Literal("closet"),
    ]),
    x0: finiteNumber,
    z0: finiteNumber,
    x1: finiteNumber,
    z1: finiteNumber,
  },
  { additionalProperties: false },
);

const layoutWallSchema = Type.Object(
  {
    id: idPattern,
    x0: finiteNumber,
    z0: finiteNumber,
    x1: finiteNumber,
    z1: finiteNumber,
    thickness: Type.Number({ minimum: 0.04, maximum: 1 }),
    height: Type.Number({ minimum: 0.05, maximum: 6 }),
    exterior: Type.Boolean(),
  },
  { additionalProperties: false },
);

const layoutDoorSchema = Type.Object(
  {
    id: idPattern,
    label: labelText,
    hingeX: finiteNumber,
    hingeZ: finiteNumber,
    leafX: finiteNumber,
    leafZ: finiteNumber,
    width: Type.Number({ minimum: 0.4, maximum: 3 }),
    height: Type.Number({ minimum: 1.5, maximum: 4 }),
    swingRad: Type.Number({ minimum: -Math.PI, maximum: Math.PI }),
  },
  { additionalProperties: false },
);

const layoutWindowSchema = Type.Object(
  {
    id: idPattern,
    label: labelText,
    x0: finiteNumber,
    z0: finiteNumber,
    x1: finiteNumber,
    z1: finiteNumber,
    sillHeight: Type.Number({ minimum: 0, maximum: 3 }),
    headHeight: Type.Number({ minimum: 0.5, maximum: 5 }),
    storefront: Type.Boolean(),
  },
  { additionalProperties: false },
);

const placedEquipmentSchema = Type.Object(
  {
    instanceId: idPattern,
    /** Matches a model in APPLIANCE_FOOTPRINTS (or a custom station model id). */
    modelId: idPattern,
    label: labelText,
    x: finiteNumber,
    z: finiteNumber,
    rotY: Type.Number({ minimum: -Math.PI * 2, maximum: Math.PI * 2 }),
    halfWidth: Type.Number({ minimum: 0.1, maximum: 5 }),
    halfDepth: Type.Number({ minimum: 0.1, maximum: 5 }),
    handoffOffset: Type.Tuple([
      Type.Number({ minimum: -3, maximum: 3 }),
      Type.Number({ minimum: -3, maximum: 3 }),
    ]),
    /** Parallel capacity (e.g. trays/slots/stations) when claimed by tasks. */
    capacity: PositiveInteger,
    /** Rated active electrical power in kW (0 for passive benches/racks). */
    ratedKw: Type.Number({ minimum: 0, maximum: 100 }),
  },
  { additionalProperties: false },
);

// FloorLayoutEquipmentInstance kept internal to module.

const floorLayoutDocumentSchema = Type.Object(
  {
    schema: Type.Literal("floor_layout.v1"),
    layoutId: idPattern,
    locationId: textLimit(Type.String({ minLength: 1, maxLength: 128 })),
    title: labelText,
    templateRoomId: Type.Union([idPattern, Type.Null()]),
    widthMeters: Type.Number({ minimum: 2, maximum: 50 }),
    depthMeters: Type.Number({ minimum: 2, maximum: 50 }),
    ceilingHeightMeters: positiveMeters,
    /** Optional custom room polygon; null means centered rectangle [-W/2..W/2, -D/2..D/2]. */
    polygon: Type.Union([Type.Array(layoutPointSchema, { minItems: 3, maxItems: 32 }), Type.Null()]),
    zones: Type.Array(layoutZoneSchema, { maxItems: 32 }),
    walls: Type.Array(layoutWallSchema, { maxItems: 64 }),
    doors: Type.Array(layoutDoorSchema, { maxItems: 24 }),
    windows: Type.Array(layoutWindowSchema, { maxItems: 24 }),
    equipment: Type.Array(placedEquipmentSchema, { minItems: 1, maxItems: 64 }),
  },
  { additionalProperties: false },
);

export type FloorLayoutDocument = Static<typeof floorLayoutDocumentSchema>;

const parseRawFloorLayout = recordParser(floorLayoutDocumentSchema);

type FloorLayoutValidationResult =
  | Readonly<{ ok: true; value: FloorLayoutDocument }>
  | Readonly<{ ok: false; message: string }>;

/**
 * Validates a `FloorLayoutDocument` structurally and geometrically:
 * - unique `instanceId` per equipment placement,
 * - every placed equipment footprint fits inside the room bounds,
 * - no two equipment footprints overlap.
 */
export function parseFloorLayoutDocument(
  raw: unknown,
): FloorLayoutValidationResult {
  const parsed = parseRawFloorLayout(raw);
  if (!parsed.ok) {
    return { ok: false, message: "Floor layout document is malformed." };
  }
  const doc = parsed.value;
  const halfW = doc.widthMeters / 2 + 1e-4;
  const halfD = doc.depthMeters / 2 + 1e-4;
  const seen = new Set<string>();
  const boxes: {
    id: string;
    x0: number;
    z0: number;
    x1: number;
    z1: number;
  }[] = [];

  for (const eq of doc.equipment) {
    if (seen.has(eq.instanceId)) {
      return {
        ok: false,
        message: `Duplicate equipment instanceId: ${eq.instanceId}.`,
      };
    }
    seen.add(eq.instanceId);
    const cos = Math.abs(Math.cos(eq.rotY));
    const sin = Math.abs(Math.sin(eq.rotY));
    const hw = eq.halfWidth * cos + eq.halfDepth * sin;
    const hd = eq.halfWidth * sin + eq.halfDepth * cos;
    const x0 = eq.x - hw;
    const x1 = eq.x + hw;
    const z0 = eq.z - hd;
    const z1 = eq.z + hd;
    if (x0 < -halfW || x1 > halfW || z0 < -halfD || z1 > halfD) {
      return {
        ok: false,
        message: `Equipment ${eq.instanceId} extends outside the ${doc.widthMeters}m x ${doc.depthMeters}m room.`,
      };
    }
    for (const other of boxes) {
      const separated =
        x1 <= other.x0 + 1e-4 ||
        x0 >= other.x1 - 1e-4 ||
        z1 <= other.z0 + 1e-4 ||
        z0 >= other.z1 - 1e-4;
      if (!separated) {
        return {
          ok: false,
          message: `Equipment ${eq.instanceId} overlaps ${other.id}.`,
        };
      }
    }
    boxes.push({ id: eq.instanceId, x0, z0, x1, z1 });
  }

  return { ok: true, value: doc };
}
