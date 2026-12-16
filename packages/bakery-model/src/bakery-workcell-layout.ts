/**
 * The layout of a composed workcell (`workcell_layout.v1`; Plan 107 Phase 5,
 * D5, D18, D19, D21). The engine composes the cell at runtime from curated
 * component packs: a layout names each part by the id and the digest of a
 * pack of the pinned manifest, and gives the poses, the box obstacles, the
 * carrier slots and the intents of each skill. It holds no MJCF and no mesh
 * path. The cell frame is Z-up, in metres; +x is the direction in which the
 * forks enter a carrier, so the oven mouth and the rack face −x.
 *
 * `workcellLayoutFromFloorLayout` derives a layout from a floor layout, and
 * `workcellPresentation` gives the poses and the display geometry that the
 * engine reports for the composed cell, so that a scene places its parts
 * before any recording exists.
 */
import { Type, type Static } from "typebox";
import { Value } from "typebox/value";
import {
  COMPONENT_PACKS,
  WORKCELL_PARTS,
  type ComponentPackId,
} from "./bakery-component-packs.ts";
import type { FloorLayoutDocument } from "./bakery-floor-layout.ts";
import { composePose, yawQuat, type Pose7 } from "./bakery-pose.ts";

export type Parsed<Value> =
  Readonly<{ ok: true; value: Value }> | Readonly<{ ok: false; error: string }>;

const closed = { additionalProperties: false } as const;

const PourStepSchema = Type.Object(
  {
    startS: Type.Number({ minimum: 0, maximum: 600 }),
    targetG: Type.Number({ minimum: 1, maximum: 700 }),
    laps: Type.Integer({ minimum: 1, maximum: 10 }),
  },
  closed,
);

/** The pour schedule of a pour-over station, and its water model. */
export const PourOverRecipeParamsSchema = Type.Object(
  {
    pours: Type.Optional(
      Type.Array(PourStepSchema, { minItems: 1, maxItems: 8 }),
    ),
    pourSeconds: Type.Optional(Type.Number({ minimum: 2, maximum: 60 })),
    regulateS: Type.Optional(Type.Number({ minimum: 1, maximum: 60 })),
    spiralMinM: Type.Optional(Type.Number({ minimum: 0, maximum: 0.02 })),
    spiralMaxM: Type.Optional(Type.Number({ minimum: 0, maximum: 0.035 })),
    hoverM: Type.Optional(Type.Number({ minimum: 0.03, maximum: 0.12 })),
    brewWindowS: Type.Optional(
      Type.Tuple([
        Type.Number({ minimum: 30, maximum: 600 }),
        Type.Number({ minimum: 30, maximum: 900 }),
      ]),
    ),
    drainageTimeoutS: Type.Optional(
      Type.Number({ minimum: 60, maximum: 1200 }),
    ),
    retentionRatio: Type.Optional(Type.Number({ minimum: 1, maximum: 4 })),
    nominalDrainS: Type.Optional(Type.Number({ minimum: 4, maximum: 60 })),
    reducedDrainageFactor: Type.Optional(
      Type.Number({ minimum: 0.1, maximum: 1 }),
    ),
    grindDurationS: Type.Optional(Type.Number({ minimum: 1, maximum: 60 })),
  },
  closed,
);

const PackRefSchema = Type.Object(
  {
    id: Type.String({ pattern: "^[a-z]+/[a-z0-9-]{1,64}$" }),
    digest: Type.String({ pattern: "^[0-9a-f]{64}$" }),
  },
  closed,
);
const PartSchema = Type.Object({ pack: PackRefSchema }, closed);
const FloorPointSchema = Type.Tuple([
  Type.Number({ minimum: -2.5, maximum: 2.5 }),
  Type.Number({ minimum: -2, maximum: 2 }),
]);
/** A place where a carrier rests: the table, the rack or an oven shelf. */
const SiteSchema = Type.String({ pattern: "^(table|rack/1|oven/[1-5])$" });
const DOOR_ANGLE = Type.Number({ minimum: 0, maximum: 110 });

/** What an operation of a composed cell does (D21). Rust plans the motion. */
const IntentSchema = Type.Union([
  Type.Object(
    {
      kind: Type.Literal("pick_from_site"),
      site: SiteSchema,
      carrier: Type.Optional(Type.String({ pattern: "^[A-Za-z0-9_-]{1,80}$" })),
    },
    closed,
  ),
  Type.Object(
    { kind: Type.Literal("place_at_site"), site: SiteSchema },
    closed,
  ),
  Type.Object(
    { kind: Type.Literal("open_door"), angleDeg: DOOR_ANGLE },
    closed,
  ),
  Type.Object(
    { kind: Type.Literal("pour_curve"), recipe: PourOverRecipeParamsSchema },
    closed,
  ),
]);
type WorkcellIntent = Static<typeof IntentSchema>;

const ObstacleSchema = Type.Object(
  {
    id: Type.String({ pattern: "^[a-z0-9-]{1,32}$" }),
    center: Type.Tuple([
      Type.Number({ minimum: -2.5, maximum: 2.5 }),
      Type.Number({ minimum: -2, maximum: 2 }),
      Type.Number({ minimum: 0, maximum: 2.5 }),
    ]),
    halfSize: Type.Tuple([
      Type.Number({ minimum: 0.02, maximum: 1 }),
      Type.Number({ minimum: 0.02, maximum: 1 }),
      Type.Number({ minimum: 0.02, maximum: 1 }),
    ]),
    yawDeg: Type.Optional(Type.Number({ minimum: -180, maximum: 180 })),
  },
  closed,
);

export const WorkcellLayoutSchema = Type.Object(
  {
    schema: Type.Literal("workcell_layout.v1"),
    kind: Type.Union([Type.Literal("transfer"), Type.Literal("pour-over")]),
    robot: Type.Object(
      {
        pack: PackRefSchema,
        base: Type.Tuple([
          Type.Number({ minimum: -1, maximum: 1 }),
          Type.Number({ minimum: -1, maximum: 1 }),
        ]),
        yawDeg: Type.Optional(Type.Number({ minimum: -180, maximum: 180 })),
      },
      closed,
    ),
    gripper: PartSchema,
    fixture: Type.Optional(PartSchema),
    table: Type.Optional(Type.Object({ position: FloorPointSchema }, closed)),
    rack: Type.Optional(
      Type.Object(
        {
          position: FloorPointSchema,
          railHeightM: Type.Optional(
            Type.Number({ minimum: 0.45, maximum: 1.05 }),
          ),
        },
        closed,
      ),
    ),
    oven: Type.Optional(
      Type.Object(
        {
          pack: PackRefSchema,
          position: FloorPointSchema,
          door: Type.Object(
            {
              kind: Type.Union([
                Type.Literal("fixed"),
                Type.Literal("articulated"),
              ]),
              angleDeg: DOOR_ANGLE,
            },
            closed,
          ),
        },
        closed,
      ),
    ),
    carrier: Type.Optional(PartSchema),
    carrierSlots: Type.Optional(Type.Integer({ minimum: 0, maximum: 6 })),
    obstacles: Type.Optional(Type.Array(ObstacleSchema, { maxItems: 8 })),
    station: Type.Optional(PartSchema),
    skills: Type.Optional(
      Type.Record(
        Type.String({ pattern: "^[a-z0-9-]{1,64}$" }),
        Type.Array(IntentSchema, { minItems: 1, maxItems: 4 }),
      ),
    ),
  },
  closed,
);
export type WorkcellLayout = Static<typeof WorkcellLayoutSchema>;

function isPackId(id: string): id is ComponentPackId {
  return Object.hasOwn(COMPONENT_PACKS, id);
}

/** A reference to a pack of the pinned manifest. */
export function componentPack(id: ComponentPackId) {
  return { id, digest: COMPONENT_PACKS[id].digest };
}

/**
 * A layout, or the first reason of its refusal: a field that the schema
 * refuses (the path names it; a raw model or a mesh path is an unknown
 * field), a pack that the pinned manifest does not hold, or a part that
 * its kind of workcell does not have. The engine checks the same again,
 * and the poses against its bounds.
 */
export function parseWorkcellLayout(value: unknown): Parsed<WorkcellLayout> {
  if (!Value.Check(WorkcellLayoutSchema, value)) {
    const first = Value.Errors(WorkcellLayoutSchema, value)[0];
    return {
      ok: false,
      error:
        first === undefined
          ? "The workcell layout is invalid."
          : `${first.instancePath || "/"}: ${first.message}`,
    };
  }
  const parts = [
    ["robot", value.robot.pack],
    ["gripper", value.gripper.pack],
    ["fixture", value.fixture?.pack],
    ["appliance", value.oven?.pack],
    ["carrier", value.carrier?.pack],
    ["station", value.station?.pack],
  ] as const;
  for (const [kind, pack] of parts) {
    if (pack === undefined) continue;
    if (!isPackId(pack.id))
      return {
        ok: false,
        error: `Component pack ${pack.id} is not in the pinned manifest.`,
      };
    const pinned = COMPONENT_PACKS[pack.id];
    if (pinned.digest !== pack.digest || pinned.kind !== kind)
      return {
        ok: false,
        error: `Component pack ${pack.id} has another digest or kind in the pinned manifest.`,
      };
  }
  const transfer = value.kind === "transfer";
  const complete = transfer
    ? value.station === undefined &&
      value.fixture !== undefined &&
      value.table !== undefined &&
      value.carrier !== undefined
    : value.station !== undefined &&
      value.fixture === undefined &&
      value.table === undefined &&
      value.rack === undefined &&
      value.oven === undefined &&
      value.carrier === undefined &&
      (value.carrierSlots ?? 0) === 0 &&
      (value.obstacles ?? []).length === 0;
  if (!complete)
    return {
      ok: false,
      error: transfer
        ? "A transfer workcell has a fixture, a table and a carrier, and no station."
        : "A pour-over workcell has a station and no transfer part.",
    };
  return { ok: true, value };
}

/** The intents of a skill of a layout, as a start sends them. */
export function workcellSkill(
  layout: WorkcellLayout,
  skill: string,
): readonly WorkcellIntent[] | null {
  const skills = layout.skills ?? {};
  return Object.hasOwn(skills, skill) ? (skills[skill] ?? null) : null;
}

type FloorEquipment = FloorLayoutDocument["equipment"][number];

type WorkcellDerivation = Readonly<{
  /** The arm of the cell and its gripper. */
  robot: ComponentPackId;
  gripper: ComponentPackId;
  /** The `robot-cell` instance of the floor; the only one when omitted. */
  robotCell?: string;
  door?: Readonly<{ kind: "fixed" | "articulated"; angleDeg: number }>;
  carrierSlots?: number;
  railHeightM?: number;
  /** The height of the box that stands for another footprint in reach. */
  obstacleHeightM?: number;
  /** A footprint whose centre is farther from the arm is no obstacle. */
  reachM?: number;
  skills?: WorkcellLayout["skills"];
}>;

/**
 * The layout of the workcell around a `robot-cell` of a floor layout. The
 * cell frame has its origin at the robot cell, with +x along the robot
 * cell's own x axis; the floor is Y-up, so a floor point (x, z) is the
 * cell point (x, −z) before that rotation. The nearest `stage` is the
 * source table, the nearest `station-cooling-rack` the rack and the nearest
 * `station-oven` the oven. Each other footprint in reach becomes a box
 * obstacle (the eight nearest). A floor with no robot cell or no stage is
 * refused.
 */
export function workcellLayoutFromFloorLayout(
  floor: FloorLayoutDocument,
  options: WorkcellDerivation,
): Parsed<WorkcellLayout> {
  const cells = floor.equipment.filter(
    (item) =>
      item.modelId === "robot-cell" &&
      (options.robotCell === undefined ||
        item.instanceId === options.robotCell),
  );
  const origin = cells[0];
  if (origin === undefined || cells.length !== 1)
    return {
      ok: false,
      error:
        cells.length === 0
          ? "The floor layout has no robot cell."
          : "The floor layout has several robot cells: name one.",
    };
  const cos = Math.cos(origin.rotY);
  const sin = Math.sin(origin.rotY);
  const place = (item: FloorEquipment): [number, number] => {
    const dx = item.x - origin.x;
    const dz = item.z - origin.z;
    // Whole millimetres: the same floor gives the same layout text.
    return [
      Math.round((dx * cos - dz * sin) * 1000) / 1000,
      Math.round(-(dx * sin + dz * cos) * 1000) / 1000,
    ];
  };
  const distance = (item: FloorEquipment) =>
    Math.hypot(item.x - origin.x, item.z - origin.z);
  const others = floor.equipment
    .filter((item) => item !== origin)
    .sort((first, second) => distance(first) - distance(second));
  const nearest = (modelId: string) =>
    others.find((item) => item.modelId === modelId);
  const table = nearest("stage");
  if (table === undefined)
    return { ok: false, error: "The floor layout has no stage for the table." };
  const rack = nearest("station-cooling-rack");
  const oven = nearest("station-oven");
  const used = new Set([table, rack, oven]);
  const obstacles = others
    .filter(
      (item) => !used.has(item) && distance(item) <= (options.reachM ?? 2),
    )
    .slice(0, 8)
    .map((item) => {
      const [x, y] = place(item);
      // The chiller station includes the full-height Hitachi R-HWS47XL.
      const height =
        options.obstacleHeightM ??
        (item.modelId === "station-chiller" ? 1.833 : 0.9);
      const relative = item.rotY - origin.rotY;
      const yaw = Math.atan2(Math.sin(relative), Math.cos(relative));
      const yawDeg = Math.round((yaw * 180_000) / Math.PI) / 1000;
      return {
        id: item.instanceId.slice(0, 32),
        center: [x, y, height / 2] as [number, number, number],
        halfSize: [item.halfWidth, item.halfDepth, height / 2] as [
          number,
          number,
          number,
        ],
        ...(yawDeg === 0 ? {} : { yawDeg: ((yawDeg + 540) % 360) - 180 }),
      };
    });
  return parseWorkcellLayout({
    schema: "workcell_layout.v1",
    kind: "transfer",
    robot: { pack: componentPack(options.robot), base: [0, 0] },
    gripper: { pack: componentPack(options.gripper) },
    fixture: { pack: componentPack("fixture/steel-table-rack") },
    table: { position: place(table) },
    ...(rack === undefined
      ? {}
      : {
          rack: {
            position: place(rack),
            ...(options.railHeightM === undefined
              ? {}
              : { railHeightM: options.railHeightM }),
          },
        }),
    ...(oven === undefined
      ? {}
      : {
          oven: {
            pack: componentPack("appliance/maruzen-mbco-5e"),
            position: place(oven),
            door: options.door ?? { kind: "fixed", angleDeg: 100 },
          },
        }),
    carrier: { pack: componentPack("carrier/mbco-tray") },
    carrierSlots: options.carrierSlots ?? 1,
    obstacles,
    skills: options.skills ?? {},
  });
}

type PartGeometry = Readonly<{
  name: string;
  body: string;
  shape: string;
  size: readonly [number, number, number];
  pose: Pose7;
  rgba: readonly [number, number, number, number];
}>;

type WorkcellPresentation = Readonly<{
  robotBase: Pose7;
  fixture:
    | Readonly<{ kind: "rack" }>
    | Readonly<{
        kind: "oven-and-rack" | "maruzen-oven";
        pose: Pose7;
        doorAngle: number;
        glbSha256: string;
      }>;
  geometry: readonly PartGeometry[];
  /** Where a carrier rests at each named site, as a tray pose. */
  sites: Readonly<Record<string, Pose7>>;
}>;

const TRAY_QUAT = [Math.SQRT1_2, 0, 0, -Math.SQRT1_2] as const;
const FIXTURE_RAIL_HEIGHT_M = 0.79;
const OVEN_FRAME_HEIGHT_M = 0.444;
const ROBOT_MOUNT_HEIGHT_M = 0.75;
/** The shelf sites of the MBCO-5E in the oven's frame. */
const OVEN_SHELF = {
  x: -0.1,
  y: -0.013,
  z: [0.181, 0.269, 0.357, 0.445, 0.533],
};

function isOvenPack(id: string): id is "appliance/maruzen-mbco-5e" {
  return id === "appliance/maruzen-mbco-5e";
}

function isForkGripper(id: string): id is keyof typeof WORKCELL_PARTS.grippers {
  return Object.hasOwn(WORKCELL_PARTS.grippers, id);
}

/**
 * What the engine reports for the composed cell of a transfer layout: the
 * pose of the robot base, the fixture, each site and the display geometry
 * (the parts of the packs at the poses of the layout, and each obstacle).
 * `ingredientMassKg` is the cell's ingredient load: a carrier with none
 * shows no contents. A pour-over layout has no transfer scene.
 */
export function workcellPresentation(
  layout: WorkcellLayout,
  ingredientMassKg = 1,
): WorkcellPresentation | null {
  const { table, rack, oven } = layout;
  if (layout.kind !== "transfer" || table === undefined) return null;
  const at = (x: number, y: number, z = 0): Pose7 => [x, y, z, 1, 0, 0, 0];
  const placed = (frame: Pose7, parts: readonly PartGeometry[]) =>
    parts.map((part) => ({ ...part, pose: composePose(frame, part.pose) }));
  const [baseX, baseY] = layout.robot.base;
  const yaw = yawQuat(((layout.robot.yawDeg ?? 0) * Math.PI) / 180);
  const basePose: Pose7 = [baseX, baseY, 0, ...yaw];
  const geometry: PartGeometry[] = [
    ...placed(basePose, WORKCELL_PARTS.pedestal),
    ...placed(at(...table.position), WORKCELL_PARTS.table),
  ];
  const sites: Record<string, Pose7> = {
    table: [table.position[0] - 0.26, table.position[1], 0.801, ...TRAY_QUAT],
  };
  if (rack !== undefined) {
    const rails = rack.railHeightM ?? FIXTURE_RAIL_HEIGHT_M;
    const post = rails === FIXTURE_RAIL_HEIGHT_M ? 0.39 : (rails - 0.01) / 2;
    const frame = at(...rack.position);
    for (const part of WORKCELL_PARTS.rack) {
      const [x, y, z, ...quat] = part.pose;
      const isPost = part.name.startsWith("rack_post_");
      const height = isPost
        ? post
        : rails === FIXTURE_RAIL_HEIGHT_M
          ? z
          : rails;
      geometry.push({
        ...part,
        size: isPost ? [part.size[0], part.size[1], post] : part.size,
        pose: composePose(frame, [x, y, height, ...quat]),
      });
    }
    sites["rack/1"] = [
      rack.position[0],
      rack.position[1],
      rails === FIXTURE_RAIL_HEIGHT_M ? 0.801 : rails + 0.011,
      ...TRAY_QUAT,
    ];
  }
  let fixture: WorkcellPresentation["fixture"] = { kind: "rack" };
  if (oven !== undefined) {
    const [x, y] = oven.position;
    const pose: Pose7 = [x, y, OVEN_FRAME_HEIGHT_M, ...TRAY_QUAT];
    const doorAngle = (oven.door.angleDeg * Math.PI) / 180;
    // The hinge turns the door about the oven's −z axis.
    const door = composePose(pose, [
      ...WORKCELL_PARTS.doorHinge,
      ...yawQuat(-doorAngle),
    ]);
    geometry.push(
      ...placed(pose, WORKCELL_PARTS.oven),
      ...placed(door, WORKCELL_PARTS.door),
      ...placed(at(x, y), WORKCELL_PARTS.ovenStand),
    );
    // A tray on a shelf has the oven's own rotation.
    OVEN_SHELF.z.forEach((z, index) => {
      sites[`oven/${index + 1}`] = composePose(
        pose,
        at(OVEN_SHELF.x, OVEN_SHELF.y, z),
      );
    });
    const pack = oven.pack.id;
    fixture = {
      kind: rack === undefined ? "maruzen-oven" : "oven-and-rack",
      pose,
      doorAngle,
      glbSha256: isOvenPack(pack) ? COMPONENT_PACKS[pack].glbSha256 : "",
    };
  }
  const gripper = layout.gripper.pack.id;
  if (isForkGripper(gripper))
    geometry.push(...WORKCELL_PARTS.grippers[gripper]);
  if ((layout.carrierSlots ?? 0) > 0)
    geometry.push(
      ...WORKCELL_PARTS.tray.filter(
        (part) => part.name !== "cold_contents" || ingredientMassKg > 0,
      ),
    );
  for (const obstacle of layout.obstacles ?? [])
    geometry.push({
      name: `obstacle_${obstacle.id}`,
      body: "world",
      shape: "box",
      size: obstacle.halfSize,
      pose: [
        ...obstacle.center,
        ...yawQuat(((obstacle.yawDeg ?? 0) * Math.PI) / 180),
      ],
      // The engine holds a colour as 32-bit floats.
      rgba: [Math.fround(0.8), Math.fround(0.45), Math.fround(0.1), 1],
    });
  return {
    robotBase: [baseX, baseY, ROBOT_MOUNT_HEIGHT_M, ...yaw],
    fixture,
    geometry,
    sites,
  };
}
