import { canonicalJson, sha256Hex } from "@kiji-kinetics/std";
import * as d from "../../document-values.ts";
import { authoredId } from "../../identity.ts";
import { err, ok, type Result } from "../../result.ts";
import {
  DISPATCH_POLICY,
  MAX_EVENT_CAP,
  SCENARIO_SCHEMA_VERSION,
  type CompiledScenario,
  type MaterialInput,
  type MaterialOutput,
  type TaskDefinition,
} from "../../scenario.ts";
import { timeFromSeconds } from "../../time.ts";
import {
  attendedExecutor,
  buildTask,
  capacityResource as equipment,
  count,
  exitOutput,
  mass,
  massProduct,
  materialStorage as pantry,
  openingStock as opening,
  pool,
  seconds,
} from "./scenario-builder.ts";

/** Whisked green-tea lattes on the café bar menu. */
export const TEA_LATTE_VARIETIES = ["matcha", "houjicha"] as const;
export type TeaLatteVariety = (typeof TEA_LATTE_VARIETIES)[number];

type TeaLatteSpec = Readonly<{
  variety: TeaLatteVariety;
  title: string;
  powderProduct: "matcha-powder" | "houjicha-powder";
  powderG: number;
  waterG: number;
  waterTempC: number;
  defaultMilkG: number;
  defaultWhiskSeconds: number;
  unitPriceJpy: number;
}>;

/**
 * Per-cup baseline from the pâtisserie menu (`PATISSERIE_ITEMS`):
 * - Matcha latte: 4 g ceremonial matcha, 60 ml 80 °C water, 200 ml whole milk.
 * - Houjicha latte: 5 g stone-milled houjicha, 60 ml 85 °C water, 200 ml whole milk.
 */
export const TEA_LATTE_SPECS: Readonly<Record<TeaLatteVariety, TeaLatteSpec>> =
  {
    matcha: {
      variety: "matcha",
      title: "Matcha latte",
      powderProduct: "matcha-powder",
      powderG: 4,
      waterG: 60,
      waterTempC: 80,
      defaultMilkG: 200,
      defaultWhiskSeconds: 35,
      unitPriceJpy: 680,
    },
    houjicha: {
      variety: "houjicha",
      title: "Houjicha latte",
      powderProduct: "houjicha-powder",
      powderG: 5,
      waterG: 60,
      waterTempC: 85,
      defaultMilkG: 200,
      defaultWhiskSeconds: 25,
      unitPriceJpy: 650,
    },
  };

type TeaLatteInput = {
  revision: number;
  variety: TeaLatteVariety;
  orders: number;
  milkG: number;
  whiskSeconds: number;
};

type TeaLatteProblem = Readonly<{ code: "invalid_tea_latte_recipe" }>;

const BAR = authoredId("location", "bar");
const BARISTA = authoredId("resource", "barista");
const ORDER_SPACING_S = 30;
const SIFT_SECONDS = 12;
const POUR_WATER_SECONDS = 10;
const STEAM_MILK_SECONDS = 28;
const ASSEMBLE_SECONDS = 14;
const RINSE_SECONDS = 15;

export function teaLatteRecipeInput(variety: TeaLatteVariety): TeaLatteInput {
  const spec = TEA_LATTE_SPECS[variety];
  return {
    revision: 1,
    variety,
    orders: 2,
    milkG: spec.defaultMilkG,
    whiskSeconds: spec.defaultWhiskSeconds,
  };
}

function parseInput(raw: unknown): TeaLatteInput {
  const input = d.record(raw, [
    "revision",
    "variety",
    "orders",
    "milkG",
    "whiskSeconds",
  ]);
  const revision = d.positive(input.revision);
  const variety = input.variety;
  d.requireValue(variety === "matcha" || variety === "houjicha");
  const orders = d.positive(input.orders);
  d.requireValue(orders <= 12);
  const milkG = d.positive(input.milkG);
  d.requireValue(milkG >= 120 && milkG <= 260);
  const whiskSeconds = d.positive(input.whiskSeconds);
  d.requireValue(whiskSeconds >= 15 && whiskSeconds <= 90);
  return { revision, variety, orders, milkG, whiskSeconds };
}

type Step = Readonly<{
  key: string;
  after: readonly string[];
  durationSeconds: number;
  claims: readonly string[];
  inputs?: readonly MaterialInput[];
  outputs?: readonly MaterialOutput[];
}>;

/**
 * Compiles one or more café orders of a whisked tea latte (Matcha latte or
 * Houjicha latte). Tea whisking and milk steaming are separate branches that
 * join at the pour; one barista sequences both on the bar.
 */
export async function compileTeaLatteRecipe(
  raw: unknown,
): Promise<Result<CompiledScenario, TeaLatteProblem>> {
  let input: TeaLatteInput;
  try {
    input = parseInput(raw);
  } catch {
    return err({ code: "invalid_tea_latte_recipe" });
  }
  const spec = TEA_LATTE_SPECS[input.variety];
  const powderMg = spec.powderG * 1_000;
  const waterMg = spec.waterG * 1_000;
  const milkMg = input.milkG * 1_000;
  const drinkProduct = `${input.variety}-latte`;
  const servedDestination = `served-${input.variety}-latte`;

  const digest = d.digest(
    await sha256Hex(
      canonicalJson({
        recipe: "tea-latte",
        revision: input.revision,
        variety: input.variety,
        orders: input.orders,
        milkG: input.milkG,
        whiskSeconds: input.whiskSeconds,
      }),
    ),
  );

  const steps: readonly Step[] = [
    {
      key: "sift-tea",
      after: [],
      durationSeconds: SIFT_SECONDS,
      claims: ["bar-scale", "whisk-bowl"],
      inputs: [pool(spec.powderProduct, powderMg)],
    },
    {
      key: "pour-hot-water",
      after: ["sift-tea"],
      durationSeconds: POUR_WATER_SECONDS,
      claims: ["kettle", "whisk-bowl"],
      inputs: [pool("water", waterMg)],
    },
    {
      key: "whisk-tea-base",
      after: ["pour-hot-water"],
      durationSeconds: input.whiskSeconds,
      claims: ["whisk-bowl"],
    },
    {
      key: "steam-milk",
      after: [],
      durationSeconds: STEAM_MILK_SECONDS,
      claims: ["milk-pitcher", "steam-wand"],
      inputs: [pool("milk", milkMg)],
    },
    {
      key: "pour-and-serve",
      after: ["whisk-tea-base", "steam-milk"],
      durationSeconds: ASSEMBLE_SECONDS,
      claims: ["whisk-bowl", "milk-pitcher"],
      inputs: [pool("cup-sleeve", count(1))],
      outputs: [exitOutput(drinkProduct, count(1), servedDestination)],
    },
    {
      key: "rinse-tools",
      after: ["pour-and-serve"],
      durationSeconds: RINSE_SECONDS,
      claims: ["bar-sink", "whisk-bowl", "milk-pitcher"],
    },
  ];

  const workflow = authoredId("workflow", `${input.variety}-latte-order`);
  const cycleSeconds =
    SIFT_SECONDS +
    POUR_WATER_SECONDS +
    input.whiskSeconds +
    STEAM_MILK_SECONDS +
    ASSEMBLE_SECONDS +
    RINSE_SECONDS;
  const horizonSeconds = Math.max(
    300,
    input.orders * (cycleSeconds + ORDER_SPACING_S) + 120,
  );

  const arrivals = Array.from({ length: input.orders }, (_, index) => ({
    time: d.value(timeFromSeconds(index * ORDER_SPACING_S)),
    quantity: 1,
  }));

  return ok({
    schemaVersion: SCENARIO_SCHEMA_VERSION,
    id: authoredId("scenario", `${input.variety}-latte-service`),
    policy: DISPATCH_POLICY,
    sources: [
      {
        id: authoredId("source", `${input.variety}-latte-assumptions`),
        revision: input.revision,
        digest,
      },
    ],
    limits: {
      horizon: d.value(timeFromSeconds(horizonSeconds)),
      eventCap: MAX_EVENT_CAP,
    },
    products: [
      massProduct(spec.powderProduct),
      massProduct("water"),
      massProduct("milk"),
      { id: authoredId("product", "cup-sleeve"), unit: "each" },
      { id: authoredId("product", drinkProduct), unit: "each" },
    ],
    destinations: [
      {
        id: authoredId("destination", servedDestination),
        product: authoredId("product", drinkProduct),
        role: "final-output",
      },
    ],
    resources: [
      {
        id: BARISTA,
        kind: "worker",
        capacity: 1,
        configuration: null,
        initialLocation: BAR,
        travel: [],
      },
      ...[
        "bar-scale",
        "whisk-bowl",
        "kettle",
        "milk-pitcher",
        "steam-wand",
        "bar-sink",
      ].map(equipment),
    ],
    storages: [
      pantry(spec.powderProduct, mass(powderMg * input.orders)),
      pantry("water", mass(waterMg * input.orders)),
      pantry("milk", mass(milkMg * input.orders)),
      pantry("cup-sleeve", count(input.orders)),
    ],
    carriers: [],
    cells: [],
    stock: [
      opening(spec.powderProduct, mass(powderMg * input.orders)),
      opening("water", mass(waterMg * input.orders)),
      opening("milk", mass(milkMg * input.orders)),
      opening("cup-sleeve", count(input.orders)),
    ],
    workflows: [
      {
        id: workflow,
        revision: digest,
        demand: "order",
        tasks: steps.map(task),
      },
    ],
    arrivals: [
      {
        id: authoredId("arrival-source", `${input.variety}-latte-orders`),
        workflow,
        kind: "explicit",
        arrivals,
      },
    ],
    availability: [],
    dependencies: [],
  });
}

function task(step: Step): TaskDefinition {
  return buildTask({
    key: step.key,
    previous: step.after,
    resources: step.claims,
    executor: attendedExecutor(seconds(step.durationSeconds), "barista", "bar"),
    inputs: step.inputs,
    outputs: step.outputs,
  });
}
