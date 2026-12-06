/**
 * The contract of a cell definition (Refactor 18, step 21; F40). A controller
 * defines a cell from a configuration: the fixture, the cell name and the
 * inputs of that fixture (a robot, an espresso machine, a prepared station).
 * It answers with a stored definition, which pins the cell to its build.
 *
 * One table names each persistent fixture with its configuration, and one
 * schema each names the stations and the configuration. The bakery model's
 * reader, the engine's reader, the replay and the execution worker use them;
 * none keeps its own copy of the rules.
 */
import { Type, type Static } from "typebox";
import { Value } from "typebox/value";
import { isRecord } from "@kiji-kinetics/std";

/** Each persistent fixture, with the configuration that defines it. */
const CELL_FIXTURES = {
  "persistent-rack/1": { configuration: "rack", station: false },
  "persistent-oven-rack/1": { configuration: "oven-rack", station: false },
  "persistent-spanner-oven-rack/1": {
    configuration: "spanner-oven-rack",
    station: false,
  },
  "persistent-pan-staging/1": { configuration: "pan-staging", station: false },
  "persistent-espresso/1": { configuration: "espresso", station: true },
  "persistent-pour-over/1": { configuration: "pour-over", station: true },
  "persistent-gantry-bake/1": { configuration: "gantry", station: true },
  "persistent-two-arm-bake/1": { configuration: "two-arm", station: true },
  "persistent-loose-tin/1": { configuration: "loose-tin", station: true },
} as const;

type CellFixture = keyof typeof CELL_FIXTURES;

export function isCellFixture(value: unknown): value is CellFixture {
  return typeof value === "string" && Object.hasOwn(CELL_FIXTURES, value);
}

const GrinderModelSchema = Type.Union([
  Type.Literal("option-o-lagom-casa"),
  Type.Literal("timemore-bricks-01s"),
  Type.Literal("fellow-opus-2"),
  Type.Literal("miicoffee-df64-gen2"),
]);
export type GrinderModel = Static<typeof GrinderModelSchema>;

const EspressoMachineSchema = Type.Union([
  Type.Literal("linea"),
  Type.Literal("eagle-one"),
]);
export type EspressoMachine = Static<typeof EspressoMachineSchema>;

const TrayCountSchema = Type.Union([
  Type.Literal(1),
  Type.Literal(2),
  Type.Literal(3),
  Type.Literal(4),
]);
export type GantryTrayCount = Static<typeof TrayCountSchema>;

const GANTRY_FIELDS = {
  mount: Type.Union([Type.Literal("option-a1"), Type.Literal("option-a2")]),
  mode: Type.Union([
    Type.Literal("full-bake-cycle"),
    Type.Literal("load-oven"),
    Type.Literal("unload-to-rack"),
  ]),
  fault: Type.Union([
    Type.Literal("none"),
    Type.Literal("closed-door"),
    Type.Literal("blocked-rack"),
    Type.Literal("lost-grip"),
  ]),
  // A definition from before the tray count names none: one tray.
  trayCount: Type.Optional(TrayCountSchema),
};
const GantryStationSchema = Type.Object(GANTRY_FIELDS, {
  additionalProperties: false,
});
export type GantryStation = Readonly<
  Required<Static<typeof GantryStationSchema>>
>;

const POUR_OVER_FIELDS = {
  drainage: Type.Union([Type.Literal("nominal"), Type.Literal("reduced")]),
  fault: Type.Union([Type.Literal("none"), Type.Literal("lost-grip")]),
  grinder: Type.Optional(GrinderModelSchema),
};
/** The prepared pour-over station a human set out before the robot starts. */
const PourOverStationSchema = Type.Object(
  {
    kettleWaterG: Type.Integer({ minimum: 420, maximum: 700 }),
    kettleWaterC: Type.Literal(93),
    coffeeG: Type.Literal(27),
    ...POUR_OVER_FIELDS,
  },
  { additionalProperties: false },
);
export type PourOverStation = Readonly<Static<typeof PourOverStationSchema>>;

const TWO_ARM_FIELDS = {
  mode: Type.Union([
    Type.Literal("overlapped"),
    Type.Literal("sequential"),
    Type.Literal("conflict"),
  ]),
};
const TwoArmStationSchema = Type.Object(TWO_ARM_FIELDS, {
  additionalProperties: false,
});
export type TwoArmStation = Readonly<Static<typeof TwoArmStationSchema>>;

const LOOSE_TIN_FIELDS = {
  regime: Type.Union([Type.Literal("financier"), Type.Literal("tall-mould")]),
  tinFriction: Type.Number({ minimum: 0.1, maximum: 0.6 }),
  speedScale: Type.Number({ minimum: 1, maximum: 4 }),
};
const LooseTinStationSchema = Type.Object(LOOSE_TIN_FIELDS, {
  additionalProperties: false,
});
export type LooseTinStation = Readonly<Static<typeof LooseTinStationSchema>>;

export function parseTwoArmStation(value: unknown): TwoArmStation | null {
  if (!Value.Check(TwoArmStationSchema, value)) return null;
  return Object.freeze({ mode: value.mode });
}

export function parseLooseTinStation(value: unknown): LooseTinStation | null {
  if (!Value.Check(LooseTinStationSchema, value)) return null;
  if (!Number.isFinite(value.tinFriction) || !Number.isFinite(value.speedScale))
    return null;
  return Object.freeze({
    regime: value.regime,
    tinFriction: value.tinFriction,
    speedScale: value.speedScale,
  });
}

export function parseGrinderModel(value: unknown): GrinderModel | null {
  return Value.Check(GrinderModelSchema, value) ? value : null;
}

/** The station of a gantry definition; an older one gets one tray. */
export function parseGantryStation(value: unknown): GantryStation | null {
  if (!Value.Check(GantryStationSchema, value)) return null;
  return Object.freeze({
    mount: value.mount,
    mode: value.mode,
    fault: value.fault,
    trayCount: value.trayCount ?? 1,
  });
}

export function parsePourOverStation(value: unknown): PourOverStation | null {
  if (!Value.Check(PourOverStationSchema, value)) return null;
  return Object.freeze({
    kettleWaterG: value.kettleWaterG,
    kettleWaterC: 93,
    coffeeG: 27,
    drainage: value.drainage,
    fault: value.fault,
    ...(value.grinder === undefined ? {} : { grinder: value.grinder }),
  });
}

const CellNameSchema = Type.String({ pattern: "^[A-Za-z0-9_-]{1,80}$" });

/** What a controller defines a cell from: the `define` command's input. */
const CellConfigurationSchema = Type.Union([
  Type.Object(
    {
      fixture: Type.Union([
        Type.Literal("rack"),
        Type.Literal("oven-rack"),
        Type.Literal("spanner-oven-rack"),
        Type.Literal("pan-staging"),
      ]),
      cell: CellNameSchema,
      robot: Type.String(),
    },
    { additionalProperties: false },
  ),
  Type.Object(
    {
      fixture: Type.Literal("espresso"),
      cell: CellNameSchema,
      appliance: EspressoMachineSchema,
      grinder: Type.Optional(GrinderModelSchema),
    },
    { additionalProperties: false },
  ),
  Type.Object(
    {
      fixture: Type.Literal("pour-over"),
      cell: CellNameSchema,
      // The controller checks the range of the water it is given.
      kettleWaterG: Type.Integer(),
      ...POUR_OVER_FIELDS,
    },
    { additionalProperties: false },
  ),
  Type.Object(
    {
      fixture: Type.Literal("gantry"),
      cell: CellNameSchema,
      ...GANTRY_FIELDS,
    },
    { additionalProperties: false },
  ),
  Type.Object(
    {
      fixture: Type.Literal("two-arm"),
      cell: CellNameSchema,
      ...TWO_ARM_FIELDS,
    },
    { additionalProperties: false },
  ),
  Type.Object(
    {
      fixture: Type.Literal("loose-tin"),
      cell: CellNameSchema,
      robot: Type.Union([
        Type.Literal("fairino-fr10"),
        Type.Literal("universal-robots-ur5e"),
        Type.Literal("fanuc-crx10ial"),
      ]),
      ...LOOSE_TIN_FIELDS,
    },
    { additionalProperties: false },
  ),
]);
export type CellConfiguration = Static<typeof CellConfigurationSchema>;

type Parsed<Value> =
  Readonly<{ ok: true; value: Value }> | Readonly<{ ok: false; error: string }>;

/**
 * A configuration, or the path of the first field that the schema of its
 * fixture refuses.
 */
export function parseCellConfiguration(
  value: unknown,
): Parsed<CellConfiguration> {
  if (Value.Check(CellConfigurationSchema, value)) return { ok: true, value };
  const fixture = isRecord(value) ? value.fixture : undefined;
  const branch = CellConfigurationSchema.anyOf.find((schema) =>
    Value.Check(schema.properties.fixture, fixture),
  );
  if (branch === undefined)
    return { ok: false, error: "/fixture: unknown fixture" };
  const first = Value.Errors(branch, value)[0];
  return {
    ok: false,
    error:
      first === undefined
        ? "The cell configuration is invalid."
        : `${first.instancePath || "/"}: ${first.message}`,
  };
}

/**
 * The configuration that made a stored definition, so that a controller of
 * another build defines the same cell again. A definition from before the
 * second espresso machine names none: a Linea.
 */
export function storedCellConfiguration(
  definition: unknown,
): Parsed<CellConfiguration> {
  if (!isRecord(definition) || typeof definition.cellId !== "string")
    return { ok: false, error: "A saved cell has no identity." };
  const fixture = definition.fixture;
  if (!isCellFixture(fixture))
    return { ok: false, error: "A saved cell has an unknown fixture." };
  const cell = definition.cellId;
  const { configuration, station } = CELL_FIXTURES[fixture];
  if (!station) {
    if (typeof definition.robot !== "string")
      return { ok: false, error: "A saved cell has an unknown fixture." };
    return parseCellConfiguration({
      fixture: configuration,
      cell,
      robot: definition.robot,
    });
  }
  if (configuration === "espresso")
    return parseCellConfiguration({
      fixture: configuration,
      cell,
      appliance: definition.appliance ?? "linea",
      ...(definition.grinder === undefined
        ? {}
        : { grinder: definition.grinder }),
    });
  const prepared = definition.station;
  if (!isRecord(prepared))
    return {
      ok: false,
      error:
        configuration === "pour-over"
          ? "A pour-over cell has no station."
          : "A ceiling gantry cell has no station.",
    };
  if (configuration === "pour-over")
    return parseCellConfiguration({
      fixture: configuration,
      cell,
      kettleWaterG: prepared.kettleWaterG,
      drainage: prepared.drainage,
      fault: prepared.fault,
      ...(prepared.grinder === undefined ? {} : { grinder: prepared.grinder }),
    });
  if (configuration === "two-arm")
    return parseCellConfiguration({
      fixture: configuration,
      cell,
      mode: prepared.mode,
    });
  if (configuration === "loose-tin")
    return parseCellConfiguration({
      fixture: configuration,
      cell,
      robot: definition.robot,
      regime: prepared.regime,
      tinFriction: prepared.tinFriction,
      speedScale: prepared.speedScale,
    });
  return parseCellConfiguration({
    fixture: configuration,
    cell,
    mount: prepared.mount,
    mode: prepared.mode,
    fault: prepared.fault,
    ...(prepared.trayCount === undefined
      ? {}
      : { trayCount: prepared.trayCount }),
  });
}
