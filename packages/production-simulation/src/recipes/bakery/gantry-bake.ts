import { GANTRY_STAGED_HOLD } from "../../native/station-registry.ts";
import { assertNever, canonicalJson, sha256Hex } from "@kiji-kinetics/std";
import * as d from "../../document-values.ts";
import { authoredId } from "../../identity.ts";
import {
  parseGantryStation,
  type GantryStation,
} from "@kiji-kinetics/bakery-model/bakery-cell-definition";
import type { NativeCell } from "../../native/cell-adapter.ts";
import {
  DISPATCH_POLICY,
  MAX_EVENT_CAP,
  SCENARIO_SCHEMA_VERSION,
  type CompiledScenario,
} from "../../scenario.ts";
import {
  ZERO_DURATION,
  ZERO_TIME,
  durationFromSeconds,
  timeFromSeconds,
} from "../../time.ts";
import {
  singleStationWorkflow,
  stationCellDefinition,
} from "./station-recipe.ts";
import { claim, count } from "./tea-process.ts";

type GantryBakeRecipe = Readonly<GantryStation & { revision: number }>;

type GantryScheduledBakeRecipe = Readonly<{
  revision: number;
  mount: GantryStation["mount"];
  trayCount: GantryStation["trayCount"];
  /** Assumed bake duration in seconds (separated from 500 Hz robot motion). */
  bakeDurationS?: number;
}>;

const HORIZON_S = 300;
/** Default Maruzen MBCO-4ME convection bake duration (15 min) for discrete-event scheduling. */
const DEFAULT_OVEN_BAKE_DURATION_S = 900;

type ScheduledInput = GantryScheduledBakeRecipe & {
  mode: "scheduled-bake";
  fault: "none";
};

export function parseGantryBakeRecipe(
  raw: unknown,
): GantryBakeRecipe | ScheduledInput {
  const allowed =
    typeof raw === "object" && raw !== null && "trayCount" in raw
      ? ["revision", "mount", "mode", "fault", "trayCount"]
      : ["revision", "mount", "mode", "fault"];
  const input = d.record(raw, allowed);
  const revision = d.positive(input.revision);
  const scheduled = input.mode === "scheduled-bake";
  const station = parseGantryStation({
    mount: input.mount,
    mode: scheduled ? "full-bake-cycle" : input.mode,
    fault: input.fault,
    trayCount: input.trayCount === undefined ? 1 : input.trayCount,
  });
  if (!station)
    throw new Error("Choose a valid ceiling gantry mount, mode and check.");
  if (scheduled) {
    if (station.fault !== "none")
      throw new Error("Choose a mechanical cycle for fault checks.");
    return {
      revision,
      mode: "scheduled-bake",
      fault: "none",
      mount: station.mount,
      trayCount: station.trayCount,
    };
  }
  return { revision, ...station };
}

function gantryResources(): CompiledScenario["resources"] {
  return ["gantry-cobot", "mbco4-oven"].map((name) => ({
    kind: "capacity" as const,
    id: authoredId("resource", name),
    capacity: 1,
    configuration: null,
  }));
}

function gantryOrder(
  workflow: CompiledScenario["workflows"][number]["id"],
): CompiledScenario["arrivals"] {
  return [
    {
      id: authoredId("arrival-source", "gantry-bake-order"),
      workflow,
      kind: "explicit",
      arrivals: [{ time: ZERO_TIME, quantity: 1 }],
    },
  ];
}

function trayStorage(
  id: CompiledScenario["storages"][number]["id"],
  product: CompiledScenario["products"][number]["id"],
): CompiledScenario["storages"][number] {
  return {
    id,
    capacity: { kind: "material", product, quantity: count(4) },
    cell: null,
  };
}

type ModeMaterialSpec = Readonly<{
  taskKey: string;
  inputProduct: string;
  outputProduct: string;
  inputStorage: string;
  outputStorage: string;
  destination: string;
  initialLotId: string;
  outputLotKey: string;
}>;

function modeMaterialSpec(mode: GantryStation["mode"]): ModeMaterialSpec {
  switch (mode) {
    case "load-oven":
      return {
        taskKey: "gantry-load-oven",
        inputProduct: "pastry-tray",
        outputProduct: "loaded-oven-tray",
        inputStorage: "prep-cradle",
        outputStorage: "mbco4-oven-chamber",
        destination: "oven-chamber",
        initialLotId: "staged-tray-1",
        outputLotKey: "loaded-oven-tray",
      };
    case "unload-to-rack":
      return {
        taskKey: "gantry-unload-to-rack",
        inputProduct: "baked-oven-tray",
        outputProduct: "baked-tray",
        inputStorage: "mbco4-oven-chamber",
        outputStorage: "cooling-rack",
        destination: "cooling-rack",
        initialLotId: "baked-oven-tray-1",
        outputLotKey: "baked-tray",
      };
    case "full-bake-cycle":
      return {
        taskKey: "gantry-bake-cycle",
        inputProduct: "pastry-tray",
        outputProduct: "baked-tray",
        inputStorage: "prep-cradle",
        outputStorage: "cooling-rack",
        destination: "cooling-rack",
        initialLotId: "staged-tray-1",
        outputLotKey: "baked-tray",
      };
    default:
      return assertNever(mode);
  }
}

/**
 * One overhead ceiling gantry operation (1–4 trays) on a prepared FR10 cell.
 *
 * Each mode declares its own physical material inputs, initial stock, and
 * outputs (`load-oven` lands `loaded-oven-tray` in `mbco4-oven-chamber`;
 * `unload-to-rack` draws `baked-oven-tray` from `mbco4-oven-chamber` to
 * `cooling-rack`; `full-bake-cycle` runs a single time-compressed 500 Hz
 * mechanical continuity check with a 2.5 s convection dwell).
 * For production schedules that separate real oven bake time from robot motion
 * and free the cobot during baking, use `compileGantryScheduledBake`.
 */
export async function compileGantryBake(
  input: GantryBakeRecipe,
  cell: NativeCell,
): Promise<CompiledScenario> {
  const { revision, mount, mode, fault, trayCount } = input;
  d.requireValue(
    cell.fixture === "persistent-gantry-bake/1" &&
      cell.station.mount === mount &&
      cell.station.mode === mode &&
      cell.station.fault === fault &&
      cell.station.trayCount === trayCount,
  );
  const digest = d.digest(
    await sha256Hex(
      canonicalJson({
        revision,
        mount,
        mode,
        fault,
        ...(trayCount === 1 ? {} : { trayCount }),
        model: cell.modelHash,
      }),
    ),
  );
  const spec = modeMaterialSpec(mode);
  const workflow = authoredId("workflow", "gantry-bake");
  const inProduct = authoredId("product", spec.inputProduct);
  const outProduct = authoredId("product", spec.outputProduct);
  const inStorage = authoredId("storage", spec.inputStorage);
  const outStorage = authoredId("storage", spec.outputStorage);
  const destination = authoredId("destination", spec.destination);
  return {
    schemaVersion: SCENARIO_SCHEMA_VERSION,
    id: authoredId("scenario", "gantry-bake-service"),
    policy: DISPATCH_POLICY,
    sources: [
      { id: authoredId("source", "kiji-gantry-bake"), revision, digest },
    ],
    limits: {
      horizon: d.value(timeFromSeconds(HORIZON_S)),
      eventCap: MAX_EVENT_CAP,
    },
    products: [
      { id: inProduct, unit: "each" },
      { id: outProduct, unit: "each" },
    ],
    destinations: [
      {
        id: destination,
        product: outProduct,
        role: "intermediate-stock",
      },
    ],
    resources: gantryResources(),
    storages: [
      trayStorage(inStorage, inProduct),
      trayStorage(outStorage, outProduct),
    ],
    stock: [
      {
        id: authoredId("lot", spec.initialLotId),
        product: inProduct,
        quantity: count(trayCount),
        storage: inStorage,
      },
    ],
    carriers: [],
    cells: [stationCellDefinition(cell)],
    workflows: [
      singleStationWorkflow({
        workflow,
        revision: digest,
        taskKey: spec.taskKey,
        claims: ["gantry-cobot", "mbco4-oven"],
        cell,
        skill: "gantry-bake",
        inputs: [
          {
            kind: "pool",
            product: inProduct,
            quantity: count(trayCount),
          },
        ],
        outputs: [
          {
            kind: "lot",
            lot: authoredId("lot-key", spec.outputLotKey),
            product: outProduct,
            quantity: count(trayCount),
            holder: {
              kind: "storage",
              storage: outStorage,
            },
            disposition: "released",
            report: destination,
          },
        ],
      }),
    ],
    arrivals: gantryOrder(workflow),
    availability: [],
    dependencies: [],
  };
}

function scheduledCell(cell: NativeCell) {
  return { ...stationCellDefinition(cell), holdModel: GANTRY_STAGED_HOLD };
}

/**
 * Composed production gantry bake workflow separating 500 Hz robot handling
 * (`load-oven`, `unload-to-rack`) from the assumed oven duration
 * (`oven-bake`, default 15 min), releasing `gantry-cobot` while `mbco4-oven`
 * bakes.
 */
export async function compileGantryScheduledBake(
  input: GantryScheduledBakeRecipe,
  loadCell: NativeCell,
  unloadCell: NativeCell,
): Promise<CompiledScenario> {
  const { revision, mount, trayCount } = input;
  const bakeDurationS = input.bakeDurationS ?? DEFAULT_OVEN_BAKE_DURATION_S;
  d.requireValue(
    bakeDurationS > 0 &&
      Number.isFinite(bakeDurationS) &&
      loadCell.fixture === "persistent-gantry-bake/1" &&
      loadCell.station.mount === mount &&
      loadCell.station.mode === "load-oven" &&
      loadCell.station.fault === "none" &&
      loadCell.station.trayCount === trayCount &&
      unloadCell.fixture === "persistent-gantry-bake/1" &&
      unloadCell.station.mount === mount &&
      unloadCell.station.mode === "unload-to-rack" &&
      unloadCell.station.fault === "none" &&
      unloadCell.station.trayCount === trayCount &&
      loadCell.cellId !== unloadCell.cellId,
  );
  const digest = d.digest(
    await sha256Hex(
      canonicalJson({
        revision,
        mount,
        trayCount,
        bakeDurationS,
        loadModel: loadCell.modelHash,
        unloadModel: unloadCell.modelHash,
      }),
    ),
  );
  const workflow = authoredId("workflow", "gantry-scheduled-bake");
  const pastryTray = authoredId("product", "pastry-tray");
  const loadedOvenTray = authoredId("product", "loaded-oven-tray");
  const bakedOvenTray = authoredId("product", "baked-oven-tray");
  const bakedTray = authoredId("product", "baked-tray");
  const prepCradle = authoredId("storage", "prep-cradle");
  const ovenRaw = authoredId("storage", "mbco4-oven-raw");
  const ovenBaked = authoredId("storage", "mbco4-oven-baked");
  const coolingRackStorage = authoredId("storage", "cooling-rack");
  const ovenDest = authoredId("destination", "oven-chamber");
  const rackDest = authoredId("destination", "cooling-rack");
  const loadKey = authoredId("task-key", "gantry-load-oven");
  const bakeKey = authoredId("task-key", "oven-bake");
  const unloadKey = authoredId("task-key", "gantry-unload-to-rack");
  const loadedLot = authoredId("lot-key", "loaded-oven-tray");
  const bakedOvenLot = authoredId("lot-key", "baked-oven-tray");
  const coolingLot = authoredId("lot-key", "baked-tray");

  return {
    schemaVersion: SCENARIO_SCHEMA_VERSION,
    id: authoredId("scenario", "gantry-scheduled-bake-service"),
    policy: DISPATCH_POLICY,
    sources: [
      { id: authoredId("source", "kiji-gantry-bake"), revision, digest },
    ],
    limits: {
      horizon: d.value(timeFromSeconds(Math.ceil(bakeDurationS) + HORIZON_S)),
      eventCap: MAX_EVENT_CAP,
    },
    products: [
      { id: pastryTray, unit: "each" },
      { id: loadedOvenTray, unit: "each" },
      { id: bakedOvenTray, unit: "each" },
      { id: bakedTray, unit: "each" },
    ],
    destinations: [
      { id: ovenDest, product: loadedOvenTray, role: "intermediate-stock" },
      { id: rackDest, product: bakedTray, role: "intermediate-stock" },
    ],
    resources: gantryResources(),
    storages: [
      trayStorage(prepCradle, pastryTray),
      trayStorage(ovenRaw, loadedOvenTray),
      trayStorage(ovenBaked, bakedOvenTray),
      trayStorage(coolingRackStorage, bakedTray),
    ],
    stock: [
      {
        id: authoredId("lot", "staged-tray-1"),
        product: pastryTray,
        quantity: count(trayCount),
        storage: prepCradle,
      },
    ],
    carriers: [],
    cells: [scheduledCell(loadCell), scheduledCell(unloadCell)],
    workflows: [
      {
        id: workflow,
        revision: digest,
        demand: "order",
        tasks: [
          {
            key: loadKey,
            priority: 0,
            releaseAfter: ZERO_DURATION,
            prerequisites: [],
            claims: ["gantry-cobot", "mbco4-oven"].map(claim),
            executor: {
              kind: "native",
              operation: {
                cell: loadCell.cellId,
                skill: authoredId("skill", "gantry-bake"),
                parameters: loadCell.modelHash,
              },
            },
            inputs: [
              { kind: "pool", product: pastryTray, quantity: count(trayCount) },
            ],
            outputs: [
              {
                kind: "lot",
                lot: loadedLot,
                product: loadedOvenTray,
                quantity: count(trayCount),
                holder: { kind: "storage", storage: ovenRaw },
                disposition: "released",
                report: ovenDest,
              },
            ],
            releases: [],
            carriers: [],
          },
          {
            key: bakeKey,
            priority: 0,
            releaseAfter: ZERO_DURATION,
            prerequisites: [loadKey],
            // Only the oven is held during baking; the gantry cobot is free.
            claims: ["mbco4-oven"].map(claim),
            executor: {
              kind: "declared",
              duration: d.value(durationFromSeconds(bakeDurationS)),
              evidence: "assumed",
            },
            inputs: [
              { kind: "lot", lot: loadedLot, quantity: count(trayCount) },
            ],
            outputs: [
              {
                kind: "lot",
                lot: bakedOvenLot,
                product: bakedOvenTray,
                quantity: count(trayCount),
                holder: { kind: "storage", storage: ovenBaked },
                disposition: "released",
                report: null,
              },
            ],
            releases: [],
            carriers: [],
          },
          {
            key: unloadKey,
            priority: 0,
            releaseAfter: ZERO_DURATION,
            prerequisites: [bakeKey],
            claims: ["gantry-cobot", "mbco4-oven"].map(claim),
            executor: {
              kind: "native",
              operation: {
                cell: unloadCell.cellId,
                skill: authoredId("skill", "gantry-bake"),
                parameters: unloadCell.modelHash,
              },
            },
            inputs: [
              { kind: "lot", lot: bakedOvenLot, quantity: count(trayCount) },
            ],
            outputs: [
              {
                kind: "lot",
                lot: coolingLot,
                product: bakedTray,
                quantity: count(trayCount),
                holder: { kind: "storage", storage: coolingRackStorage },
                disposition: "released",
                report: rackDest,
              },
            ],
            releases: [],
            carriers: [],
          },
        ],
      },
    ],
    arrivals: gantryOrder(workflow),
    availability: [],
    dependencies: [],
  };
}
