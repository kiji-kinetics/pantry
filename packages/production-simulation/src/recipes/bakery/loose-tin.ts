import { canonicalJson, sha256Hex } from "@kiji-kinetics/std";
import type { LooseTinStation } from "@kiji-kinetics/bakery-model/bakery-cell-definition";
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

export type LooseTinRobot =
  "fairino-fr10" | "universal-robots-ur5e" | "fanuc-crx10ial";

type LooseTinRecipe = Readonly<{
  revision: number;
  robot: LooseTinRobot;
  regime: LooseTinStation["regime"];
  tinFriction: number;
  speedScale: number;
}>;

const HORIZON_S = 120;

export function parseLooseTinRecipe(raw: unknown): LooseTinRecipe {
  const input = d.record(raw, [
    "revision",
    "robot",
    "regime",
    "tinFriction",
    "speedScale",
  ]);
  const revision = d.positive(input.revision);
  const { robot, regime, tinFriction, speedScale } = input;
  if (
    (robot !== "fairino-fr10" &&
      robot !== "universal-robots-ur5e" &&
      robot !== "fanuc-crx10ial") ||
    (regime !== "financier" && regime !== "tall-mould") ||
    typeof tinFriction !== "number" ||
    !Number.isFinite(tinFriction) ||
    tinFriction < 0.1 ||
    tinFriction > 0.6 ||
    typeof speedScale !== "number" ||
    !Number.isFinite(speedScale) ||
    speedScale < 1 ||
    speedScale > 4
  )
    throw new Error("Choose a valid robot, tin regime, friction and speed.");
  return { revision, robot, regime, tinFriction, speedScale };
}

/** One 8-tin multi-body spanner tray carry on a prepared cell. */
export async function compileLooseTin(
  input: LooseTinRecipe,
  cell: NativeCell,
): Promise<CompiledScenario> {
  const { revision, robot, regime, tinFriction, speedScale } = input;
  d.requireValue(
    cell.fixture === "persistent-loose-tin/1" &&
      cell.robot === robot &&
      cell.station.regime === regime &&
      Math.abs(cell.station.tinFriction - tinFriction) < 1e-6 &&
      Math.abs(cell.station.speedScale - speedScale) < 1e-6,
  );
  const digest = d.digest(
    await sha256Hex(
      canonicalJson({
        revision,
        robot,
        regime,
        tinFriction,
        speedScale,
        model: cell.modelHash,
      }),
    ),
  );
  const workflow = authoredId("workflow", "loose-tin-carry");
  return {
    schemaVersion: SCENARIO_SCHEMA_VERSION,
    id: authoredId("scenario", "loose-tin-service"),
    policy: DISPATCH_POLICY,
    sources: [{ id: authoredId("source", "kiji-loose-tin"), revision, digest }],
    limits: {
      horizon: d.value(timeFromSeconds(HORIZON_S)),
      eventCap: MAX_EVENT_CAP,
    },
    products: [
      { id: authoredId("product", "loose-tin-tray"), unit: "each" },
      { id: authoredId("product", "loaded-tin-tray"), unit: "each" },
    ],
    destinations: [
      {
        id: authoredId("destination", "mbco4-rail2"),
        product: authoredId("product", "loaded-tin-tray"),
        role: "intermediate-stock",
      },
    ],
    resources: ["spanner-cobot", "mbco4-oven"].map((name) => ({
      kind: "capacity" as const,
      id: authoredId("resource", name),
      capacity: 1,
      configuration: null,
    })),
    storages: [
      {
        id: authoredId("storage", "prep-table"),
        capacity: {
          kind: "material",
          product: authoredId("product", "loose-tin-tray"),
          quantity: count(1),
        },
        cell: null,
      },
      {
        id: authoredId("storage", "oven-rail2"),
        capacity: {
          kind: "material",
          product: authoredId("product", "loaded-tin-tray"),
          quantity: count(1),
        },
        cell: null,
      },
    ],
    stock: [
      {
        id: authoredId("lot", "loose-tin-tray-1"),
        product: authoredId("product", "loose-tin-tray"),
        quantity: count(1),
        storage: authoredId("storage", "prep-table"),
      },
    ],
    carriers: [],
    cells: [stationCellDefinition(cell)],
    workflows: [
      singleStationWorkflow({
        workflow,
        revision: digest,
        taskKey: "loose-tin-oven-load",
        claims: ["spanner-cobot", "mbco4-oven"],
        cell,
        skill: "loose-tin-carry",
        inputs: [
          {
            kind: "pool",
            product: authoredId("product", "loose-tin-tray"),
            quantity: count(1),
          },
        ],
        outputs: [
          {
            kind: "lot",
            lot: authoredId("lot-key", "loaded-tin-tray"),
            product: authoredId("product", "loaded-tin-tray"),
            quantity: count(1),
            holder: {
              kind: "storage",
              storage: authoredId("storage", "oven-rail2"),
            },
            disposition: "released",
            report: authoredId("destination", "mbco4-rail2"),
          },
        ],
      }),
    ],
    arrivals: [
      {
        id: authoredId("arrival-source", "loose-tin-order"),
        workflow,
        kind: "explicit",
        arrivals: [{ time: ZERO_TIME, quantity: 1 }],
      },
    ],
    availability: [],
    dependencies: [],
  };
}
