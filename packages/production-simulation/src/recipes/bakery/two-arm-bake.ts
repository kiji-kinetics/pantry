import { canonicalJson, sha256Hex } from "@kiji-kinetics/std";
import type { TwoArmStation } from "@kiji-kinetics/bakery-model/bakery-cell-definition";
import * as d from "../../document-values.ts";
import { authoredId } from "../../identity.ts";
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

type TwoArmBakeRecipe = Readonly<{
  revision: number;
  mode: TwoArmStation["mode"];
}>;

const HORIZON_S = 180;

export function parseTwoArmBakeRecipe(raw: unknown): TwoArmBakeRecipe {
  const input = d.record(raw, ["revision", "mode"]);
  const revision = d.positive(input.revision);
  const { mode } = input;
  if (mode !== "overlapped" && mode !== "sequential" && mode !== "conflict")
    throw new Error("Choose a valid two-arm interlock mode.");
  return { revision, mode };
}

/** One coupled two-arm FR10 + MBCO-4ME bake swap on a prepared cell. */
export async function compileTwoArmBake(
  input: TwoArmBakeRecipe,
  cell: NativeCell,
): Promise<CompiledScenario> {
  const { revision, mode } = input;
  d.requireValue(
    cell.fixture === "persistent-two-arm-bake/1" && cell.station.mode === mode,
  );
  const digest = d.digest(
    await sha256Hex(canonicalJson({ revision, mode, model: cell.modelHash })),
  );
  const workflow = authoredId("workflow", "two-arm-swap");
  return {
    schemaVersion: SCENARIO_SCHEMA_VERSION,
    id: authoredId("scenario", "two-arm-bake-service"),
    policy: DISPATCH_POLICY,
    sources: [
      { id: authoredId("source", "kiji-two-arm-bake"), revision, digest },
    ],
    limits: {
      horizon: d.value(timeFromSeconds(HORIZON_S)),
      eventCap: MAX_EVENT_CAP,
    },
    products: [
      { id: authoredId("product", "fresh-tray"), unit: "each" },
      { id: authoredId("product", "swapped-tray"), unit: "each" },
    ],
    destinations: [
      {
        id: authoredId("destination", "two-arm-cooling-rack"),
        product: authoredId("product", "swapped-tray"),
        role: "intermediate-stock",
      },
    ],
    resources: ["cobot-loader", "cobot-unloader", "mbco4-oven"].map((name) => ({
      kind: "capacity" as const,
      id: authoredId("resource", name),
      capacity: 1,
      configuration: null,
    })),
    storages: [
      {
        id: authoredId("storage", "cold-table"),
        capacity: {
          kind: "material",
          product: authoredId("product", "fresh-tray"),
          quantity: count(2),
        },
        cell: null,
      },
      {
        id: authoredId("storage", "cooling-rack"),
        capacity: {
          kind: "material",
          product: authoredId("product", "swapped-tray"),
          quantity: count(2),
        },
        cell: null,
      },
    ],
    stock: [
      {
        id: authoredId("lot", "fresh-financier-tray"),
        product: authoredId("product", "fresh-tray"),
        quantity: count(1),
        storage: authoredId("storage", "cold-table"),
      },
    ],
    carriers: [],
    cells: [stationCellDefinition(cell)],
    workflows: [
      singleStationWorkflow({
        workflow,
        revision: digest,
        taskKey: "two-arm-oven-swap",
        claims: ["cobot-loader", "cobot-unloader", "mbco4-oven"],
        cell,
        skill: "two-arm-swap",
        inputs: [
          {
            kind: "pool",
            product: authoredId("product", "fresh-tray"),
            quantity: count(1),
          },
        ],
        outputs: [
          {
            kind: "lot",
            lot: authoredId("lot-key", "swapped-tray"),
            product: authoredId("product", "swapped-tray"),
            quantity: count(1),
            holder: {
              kind: "storage",
              storage: authoredId("storage", "cooling-rack"),
            },
            disposition: "released",
            report: authoredId("destination", "two-arm-cooling-rack"),
          },
        ],
      }),
    ],
    arrivals: [
      {
        id: authoredId("arrival-source", "two-arm-swap-order"),
        workflow,
        kind: "explicit",
        arrivals: [{ time: ZERO_TIME, quantity: 1 }],
      },
    ],
    availability: [],
    dependencies: [],
  };
}
