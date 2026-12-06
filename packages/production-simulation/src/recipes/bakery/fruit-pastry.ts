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
  type TaskDefinition,
} from "../../scenario.ts";
import { timeFromSeconds } from "../../time.ts";
import {
  acquire,
  attendedExecutor,
  buildTask,
  capacityResource as equipment,
  count,
  declaredExecutor,
  exitOutput,
  mass,
  massProduct,
  materialStorage as pantry,
  move,
  openingStock as opening,
  pool,
  release,
  seconds,
} from "./scenario-builder.ts";

/** The three seasonal orchard fruit puff pastries on the pâtisserie menu. */
export const FRUIT_PASTRY_TYPES = ["apple", "pear", "nectarine"] as const;
export type FruitPastryType = (typeof FRUIT_PASTRY_TYPES)[number];

type FruitPastrySpec = Readonly<{
  fruit: FruitPastryType;
  title: string;
  description: string;
  piecesPerTray: number;
  pastryFlourG: number;
  butterG: number;
  fruitG: number;
  almondFlourG: number;
  sugarG: number;
  wholeEggG: number;
  glazeG: number;
  defaultBakeSeconds: number;
  defaultCoolSeconds: number;
  unitPriceJpy: number;
}>;

/**
 * Per-tray (12-piece) baseline from the pâtisserie menu (`PATISSERIE_ITEMS`):
 * - Apple pastry: puff pastry with apple and vanilla (honey-maple glaze).
 * - Pear pastry: puff pastry with pear and almond cream.
 * - Nectarine pastry: puff pastry with nectarine, almond cream and apricot glaze.
 */
export const FRUIT_PASTRY_SPECS: Readonly<
  Record<FruitPastryType, FruitPastrySpec>
> = {
  apple: {
    fruit: "apple",
    title: "Apple pastry",
    description: "Puff pastry with apple and vanilla",
    piecesPerTray: 12,
    pastryFlourG: 780,
    butterG: 620,
    fruitG: 1_400,
    almondFlourG: 0,
    sugarG: 240,
    wholeEggG: 120,
    glazeG: 80,
    defaultBakeSeconds: 1_320,
    defaultCoolSeconds: 900,
    unitPriceJpy: 680,
  },
  pear: {
    fruit: "pear",
    title: "Pear pastry",
    description: "Puff pastry with pear and almond cream",
    piecesPerTray: 12,
    pastryFlourG: 780,
    butterG: 680,
    fruitG: 1_350,
    almondFlourG: 220,
    sugarG: 260,
    wholeEggG: 120,
    glazeG: 0,
    defaultBakeSeconds: 1_440,
    defaultCoolSeconds: 900,
    unitPriceJpy: 750,
  },
  nectarine: {
    fruit: "nectarine",
    title: "Nectarine pastry",
    description: "Puff pastry with nectarine and apricot glaze",
    piecesPerTray: 12,
    pastryFlourG: 780,
    butterG: 640,
    fruitG: 1_450,
    almondFlourG: 180,
    sugarG: 240,
    wholeEggG: 140,
    glazeG: 110,
    defaultBakeSeconds: 1_380,
    defaultCoolSeconds: 900,
    unitPriceJpy: 780,
  },
};

type FruitPastryInput = {
  revision: number;
  fruit: FruitPastryType;
  trays: number;
  bakeSeconds: number;
  coolSeconds: number;
};

type FruitPastryProblem = Readonly<{ code: "invalid_fruit_pastry_recipe" }>;

const OVEN_RAILS = 4;
const TRANSFER_SECONDS = 15;
const PUFF_PREP_SECONDS = 240;
const FRUIT_PREP_SECONDS = 210;
const ALMOND_CREAM_SECONDS = 150;
const ASSEMBLE_SECONDS = 240;
const GLAZE_SECONDS = 90;
const PACK_SECONDS = 180;
const WASH_SECONDS = 90;
const PLACES = ["prep", "mixer", "oven", "cooling", "packing", "sink"] as const;

export function fruitPastryRecipeInput(
  fruit: FruitPastryType,
): FruitPastryInput {
  const spec = FRUIT_PASTRY_SPECS[fruit];
  return {
    revision: 1,
    fruit,
    trays: 1,
    bakeSeconds: spec.defaultBakeSeconds,
    coolSeconds: spec.defaultCoolSeconds,
  };
}

function parseInput(raw: unknown): FruitPastryInput {
  const input = d.record(raw, [
    "revision",
    "fruit",
    "trays",
    "bakeSeconds",
    "coolSeconds",
  ]);
  const revision = d.positive(input.revision);
  const fruit = input.fruit;
  d.requireValue(fruit === "apple" || fruit === "pear" || fruit === "nectarine");
  const trays = d.positive(input.trays);
  d.requireValue(trays <= OVEN_RAILS);
  const bakeSeconds = d.positive(input.bakeSeconds);
  d.requireValue(bakeSeconds >= 600 && bakeSeconds <= 2_400);
  const coolSeconds = d.positive(input.coolSeconds);
  d.requireValue(coolSeconds >= 300 && coolSeconds <= 1_800);
  return { revision, fruit, trays, bakeSeconds, coolSeconds };
}

/**
 * Compiles one to four trays (12–48 pieces) of a seasonal fruit puff pastry
 * (Apple, Pear or Nectarine) from dough lamination and fruit preparation
 * through MBCO-4ME oven bake, cooling, glazing, boxing and tray wash.
 */
export async function compileFruitPastryRecipe(
  raw: unknown,
): Promise<Result<CompiledScenario, FruitPastryProblem>> {
  let input: FruitPastryInput;
  try {
    input = parseInput(raw);
  } catch {
    return err({ code: "invalid_fruit_pastry_recipe" });
  }
  const spec = FRUIT_PASTRY_SPECS[input.fruit];
  const hasAlmondCream = spec.almondFlourG > 0;
  const hasGlaze = spec.glazeG > 0;
  const productId = `${input.fruit}-pastry`;
  const packedDestination = `packed-${input.fruit}-pastry`;

  const digest = d.digest(
    await sha256Hex(
      canonicalJson({
        recipe: "fruit-pastry",
        revision: input.revision,
        fruit: input.fruit,
        trays: input.trays,
        bakeSeconds: input.bakeSeconds,
        coolSeconds: input.coolSeconds,
      }),
    ),
  );

  const puffInputs: readonly MaterialInput[] = [
    pool("pastry-flour", spec.pastryFlourG * 1_000),
    pool("butter", spec.butterG * 1_000),
  ];
  const fruitInputs: readonly MaterialInput[] = [
    pool("orchard-fruit", spec.fruitG * 1_000),
    pool("sugar", spec.sugarG * 1_000),
  ];

  const tasks: TaskDefinition[] = [
    buildTask({
      key: "prepare-puff-squares",
      resources: ["scale"],
      executor: attendedExecutor(seconds(PUFF_PREP_SECONDS), "baker", "prep"),
      inputs: puffInputs,
      carriers: [
        acquire("pastry-tray", "clean-pastry-trays"),
        move(
          "pastry-tray",
          "clean-pastry-trays",
          "pastry-bench",
          TRANSFER_SECONDS,
        ),
      ],
    }),
    buildTask({
      key: "prepare-fruit",
      executor: attendedExecutor(seconds(FRUIT_PREP_SECONDS), "baker", "prep"),
      inputs: fruitInputs,
    }),
  ];

  const assemblePrereqs = ["prepare-puff-squares", "prepare-fruit"];
  if (hasAlmondCream) {
    tasks.push(
      buildTask({
        key: "mix-almond-cream",
        resources: ["mixer"],
        executor: attendedExecutor(
          seconds(ALMOND_CREAM_SECONDS),
          "baker",
          "mixer",
        ),
        inputs: [pool("almond-flour", spec.almondFlourG * 1_000)],
      }),
    );
    assemblePrereqs.push("mix-almond-cream");
  }

  tasks.push(
    buildTask({
      key: "assemble-and-egg-wash",
      previous: assemblePrereqs,
      executor: attendedExecutor(seconds(ASSEMBLE_SECONDS), "baker", "prep"),
      inputs: [pool("whole-egg", spec.wholeEggG * 1_000)],
    }),
    buildTask({
      key: "load-pastry-oven",
      previous: ["assemble-and-egg-wash"],
      resources: ["oven"],
      executor: attendedExecutor(
        seconds(TRANSFER_SECONDS),
        "baker",
        "prep",
        "oven",
      ),
      carriers: [
        move("pastry-tray", "pastry-bench", "oven-pastry-trays", TRANSFER_SECONDS),
      ],
    }),
    buildTask({
      key: "bake-pastry",
      previous: ["load-pastry-oven"],
      resources: ["oven"],
      executor: declaredExecutor(seconds(input.bakeSeconds)),
    }),
    buildTask({
      key: "unload-pastry-oven",
      previous: ["bake-pastry"],
      resources: ["oven"],
      executor: attendedExecutor(
        seconds(TRANSFER_SECONDS),
        "baker",
        "oven",
        "cooling",
      ),
      carriers: [
        move(
          "pastry-tray",
          "oven-pastry-trays",
          "pastry-cooling-rack",
          TRANSFER_SECONDS,
        ),
      ],
    }),
    buildTask({
      key: "cool-pastry",
      previous: ["unload-pastry-oven"],
      executor: declaredExecutor(seconds(input.coolSeconds)),
    }),
  );

  let beforePack = "cool-pastry";
  if (hasGlaze) {
    tasks.push(
      buildTask({
        key: "glaze-pastry",
        previous: ["cool-pastry"],
        executor: attendedExecutor(seconds(GLAZE_SECONDS), "baker", "cooling"),
        inputs: [pool("fruit-glaze", spec.glazeG * 1_000)],
      }),
    );
    beforePack = "glaze-pastry";
  }

  tasks.push(
    buildTask({
      key: "move-pastry-to-packing",
      previous: [beforePack],
      resources: ["packing"],
      executor: attendedExecutor(
        seconds(TRANSFER_SECONDS),
        "baker",
        "cooling",
        "packing",
      ),
      carriers: [
        move(
          "pastry-tray",
          "pastry-cooling-rack",
          "pastry-packing",
          TRANSFER_SECONDS,
        ),
      ],
    }),
    buildTask({
      key: "pack-pastries",
      previous: ["move-pastry-to-packing"],
      resources: ["packing"],
      executor: attendedExecutor(seconds(PACK_SECONDS), "baker", "packing"),
      inputs: [pool("pastry-box", count(spec.piecesPerTray))],
      outputs: [
        exitOutput(productId, count(spec.piecesPerTray), packedDestination),
      ],
    }),
    buildTask({
      key: "wash-pastry-tray",
      previous: ["pack-pastries"],
      resources: ["sink"],
      executor: attendedExecutor(
        seconds(WASH_SECONDS),
        "baker",
        "packing",
        "sink",
      ),
      carriers: [
        move(
          "pastry-tray",
          "pastry-packing",
          "pastry-tray-wash",
          TRANSFER_SECONDS,
        ),
      ],
    }),
    buildTask({
      key: "return-pastry-tray",
      previous: ["wash-pastry-tray"],
      executor: attendedExecutor(
        seconds(TRANSFER_SECONDS),
        "baker",
        "sink",
        "prep",
      ),
      carriers: [
        move(
          "pastry-tray",
          "pastry-tray-wash",
          "clean-pastry-trays",
          TRANSFER_SECONDS,
        ),
        release("pastry-tray"),
      ],
    }),
  );

  const products: CompiledScenario["products"][number][] = [
    massProduct("pastry-flour"),
    massProduct("butter"),
    massProduct("orchard-fruit"),
    massProduct("sugar"),
    massProduct("whole-egg"),
    ...(hasAlmondCream ? [massProduct("almond-flour")] : []),
    ...(hasGlaze ? [massProduct("fruit-glaze")] : []),
    { id: authoredId("product", "pastry-box"), unit: "each" },
    { id: authoredId("product", productId), unit: "each" },
  ];

  const storages: CompiledScenario["storages"][number][] = [
    pantry("pastry-flour", mass(spec.pastryFlourG * 1_000 * input.trays)),
    pantry("butter", mass(spec.butterG * 1_000 * input.trays)),
    pantry("orchard-fruit", mass(spec.fruitG * 1_000 * input.trays)),
    pantry("sugar", mass(spec.sugarG * 1_000 * input.trays)),
    pantry("whole-egg", mass(spec.wholeEggG * 1_000 * input.trays)),
    ...(hasAlmondCream
      ? [pantry("almond-flour", mass(spec.almondFlourG * 1_000 * input.trays))]
      : []),
    ...(hasGlaze
      ? [pantry("fruit-glaze", mass(spec.glazeG * 1_000 * input.trays))]
      : []),
    pantry("pastry-box", count(spec.piecesPerTray * input.trays)),
    ...(
      [
        ["clean-pastry-trays", input.trays],
        ["pastry-bench", input.trays],
        ["oven-pastry-trays", OVEN_RAILS],
        ["pastry-cooling-rack", input.trays],
        ["pastry-packing", input.trays],
        ["pastry-tray-wash", input.trays],
      ] as const
    ).map(([id, slots]) => ({
      id: authoredId("storage", id),
      capacity: { kind: "carriers" as const, slots },
      cell: null,
    })),
  ];

  const stock: CompiledScenario["stock"][number][] = [
    opening("pastry-flour", mass(spec.pastryFlourG * 1_000 * input.trays)),
    opening("butter", mass(spec.butterG * 1_000 * input.trays)),
    opening("orchard-fruit", mass(spec.fruitG * 1_000 * input.trays)),
    opening("sugar", mass(spec.sugarG * 1_000 * input.trays)),
    opening("whole-egg", mass(spec.wholeEggG * 1_000 * input.trays)),
    ...(hasAlmondCream
      ? [
          opening(
            "almond-flour",
            mass(spec.almondFlourG * 1_000 * input.trays),
          ),
        ]
      : []),
    ...(hasGlaze
      ? [opening("fruit-glaze", mass(spec.glazeG * 1_000 * input.trays))]
      : []),
    opening("pastry-box", count(spec.piecesPerTray * input.trays)),
  ];

  const carriers = Array.from({ length: input.trays }, (_, index) => ({
    id: authoredId("carrier", `pastry-tray-${index + 1}`),
    storage: authoredId("storage", "clean-pastry-trays"),
  }));

  const travel = [];
  for (const from of PLACES) {
    for (const to of PLACES) {
      if (from !== to) {
        travel.push({
          from: authoredId("location", from),
          to: authoredId("location", to),
          duration: seconds(TRANSFER_SECONDS),
          evidence: "assumed" as const,
        });
      }
    }
  }

  const workflow = authoredId("workflow", `${input.fruit}-pastry-batch`);
  const perTrayBudget =
    PUFF_PREP_SECONDS +
    FRUIT_PREP_SECONDS +
    ALMOND_CREAM_SECONDS +
    ASSEMBLE_SECONDS +
    input.bakeSeconds +
    input.coolSeconds +
    GLAZE_SECONDS +
    PACK_SECONDS +
    WASH_SECONDS +
    TRANSFER_SECONDS * 12;
  const horizonSeconds = Math.max(7_200, input.trays * perTrayBudget + 600);

  return ok({
    schemaVersion: SCENARIO_SCHEMA_VERSION,
    id: authoredId("scenario", `${input.fruit}-pastry-bake`),
    policy: DISPATCH_POLICY,
    sources: [
      {
        id: authoredId("source", `${input.fruit}-pastry-assumptions`),
        revision: input.revision,
        digest,
      },
    ],
    limits: {
      horizon: d.value(timeFromSeconds(horizonSeconds)),
      eventCap: MAX_EVENT_CAP,
    },
    products,
    destinations: [
      {
        id: authoredId("destination", packedDestination),
        product: authoredId("product", productId),
        role: "final-output",
      },
    ],
    resources: [
      {
        id: authoredId("resource", "baker"),
        kind: "worker",
        capacity: 1,
        configuration: null,
        initialLocation: authoredId("location", "prep"),
        travel,
      },
      {
        id: authoredId("resource", "oven"),
        kind: "capacity",
        capacity: OVEN_RAILS,
        configuration: null,
      },
      ...["scale", "mixer", "packing", "sink"].map(equipment),
    ],
    storages,
    carriers,
    cells: [],
    stock,
    workflows: [
      {
        id: workflow,
        revision: digest,
        demand: "order",
        tasks,
      },
    ],
    arrivals: [
      {
        id: authoredId("arrival-source", `${input.fruit}-pastry-trays`),
        workflow,
        kind: "explicit",
        arrivals: [{ time: d.value(timeFromSeconds(0)), quantity: input.trays }],
      },
    ],
    availability: [],
    dependencies: [],
  });
}
