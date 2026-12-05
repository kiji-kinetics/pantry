import { canonicalJson, sha256Hex } from "@kiji-kinetics/std";
import * as d from "../../document-values.ts";
import { authoredId } from "../../identity.ts";
import type { GantryStation } from "@kiji-kinetics/bakery-model/bakery-cell-definition";
import type { NativeCell } from "../../native/cell-adapter.ts";
import {
  DISPATCH_POLICY,
  MAX_EVENT_CAP,
  SCENARIO_SCHEMA_VERSION,
  type CompiledScenario,
} from "../../scenario.ts";
import { ZERO_TIME, timeFromSeconds } from "../../time.ts";
import {
  singleStationWorkflow,
  stationCellDefinition,
} from "./station-recipe.ts";
import { count } from "./tea-process.ts";

type GantryBakeRecipe = Readonly<{
  revision: number;
  mount: GantryStation["mount"];
  mode: GantryStation["mode"];
  fault: GantryStation["fault"];
  trayCount: GantryStation["trayCount"];
}>;

const HORIZON_S = 300;

export function parseGantryBakeRecipe(raw: unknown): GantryBakeRecipe {
  const allowed =
    typeof raw === "object" && raw !== null && "trayCount" in raw
      ? ["revision", "mount", "mode", "fault", "trayCount"]
      : ["revision", "mount", "mode", "fault"];
  const input = d.record(raw, allowed);
  const revision = d.positive(input.revision);
  const { mount, mode, fault } = input;
  const trayCount = input.trayCount === undefined ? 1 : input.trayCount;
  if (
    (mount !== "option-a1" && mount !== "option-a2") ||
    (mode !== "full-bake-cycle" &&
      mode !== "load-oven" &&
      mode !== "unload-to-rack") ||
    (fault !== "none" &&
      fault !== "closed-door" &&
      fault !== "blocked-rack" &&
      fault !== "lost-grip") ||
    (trayCount !== 1 && trayCount !== 2 && trayCount !== 3 && trayCount !== 4)
  )
    throw new Error("Choose a valid ceiling gantry mount, mode and check.");
  return { revision, mount, mode, fault, trayCount };
}

/** One overhead ceiling gantry bake shift (1–4 trays) on a prepared FR10 cell. */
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
  const workflow = authoredId("workflow", "gantry-bake");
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
      { id: authoredId("product", "pastry-tray"), unit: "each" },
      { id: authoredId("product", "baked-tray"), unit: "each" },
    ],
    destinations: [
      {
        id: authoredId("destination", "cooling-rack"),
        product: authoredId("product", "baked-tray"),
        role: "intermediate-stock",
      },
    ],
    resources: ["gantry-cobot", "mbco4-oven"].map((name) => ({
      kind: "capacity" as const,
      id: authoredId("resource", name),
      capacity: 1,
      configuration: null,
    })),
    storages: [
      {
        id: authoredId("storage", "prep-cradle"),
        capacity: {
          kind: "material",
          product: authoredId("product", "pastry-tray"),
          quantity: count(4),
        },
        cell: null,
      },
      {
        id: authoredId("storage", "cooling-rack-slot7"),
        capacity: {
          kind: "material",
          product: authoredId("product", "baked-tray"),
          quantity: count(4),
        },
        cell: null,
      },
    ],
    stock: [
      {
        id: authoredId("lot", "staged-tray-1"),
        product: authoredId("product", "pastry-tray"),
        quantity: count(trayCount),
        storage: authoredId("storage", "prep-cradle"),
      },
    ],
    carriers: [],
    cells: [stationCellDefinition(cell)],
    workflows: [
      singleStationWorkflow({
        workflow,
        revision: digest,
        taskKey: "gantry-bake-cycle",
        claims: ["gantry-cobot", "mbco4-oven"],
        cell,
        skill: "gantry-bake",
        inputs: [
          {
            kind: "pool",
            product: authoredId("product", "pastry-tray"),
            quantity: count(trayCount),
          },
        ],
        outputs: [
          {
            kind: "lot",
            lot: authoredId("lot-key", "baked-tray"),
            product: authoredId("product", "baked-tray"),
            quantity: count(trayCount),
            holder: {
              kind: "storage",
              storage: authoredId("storage", "cooling-rack-slot7"),
            },
            disposition: "released",
            report: authoredId("destination", "cooling-rack"),
          },
        ],
      }),
    ],
    arrivals: [
      {
        id: authoredId("arrival-source", "gantry-bake-order"),
        workflow,
        kind: "explicit",
        arrivals: [{ time: ZERO_TIME, quantity: 1 }],
      },
    ],
    availability: [],
    dependencies: [],
  };
}
