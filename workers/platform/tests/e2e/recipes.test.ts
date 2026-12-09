import { env, exports } from "cloudflare:workers";
import { fixtureDatabase } from "./organisation-database";
import { expect, it, type TestContext } from "vitest";
import {
  calculateBakeryCostsAndMargins,
  convertCostQuantity,
  parseCostsOverview,
  parseRecipeCollection,
  scaledQuantityAmount,
  type CostsOverview,
  type RecipeCollection,
  type RecipeWrite,
} from "@kiji-kinetics/kitchen-control-api";
import {
  CommerceAdminClient,
  type CommerceStockSnapshot,
} from "@kiji-kinetics/commerce-client";
import {
  commerceClient,
  commerceWorkspace,
  commerceHeaders,
  connectCommerceFixture,
} from "./commerce-support";

it(
  "creates and revises recipes, rejects stale edits, protects the library and costs a recipe that uses another recipe",
  { timeout: 180000 },
  recipeJourney,
);

async function recipeJourney(context: TestContext): Promise<void> {
  const owner = await commerceClient(`recipes-owner-${crypto.randomUUID()}`);
  const foreign = await commerceClient(
    `recipes-foreign-${crypto.randomUUID()}`,
  );
  const viewer = await commerceClient(`recipes-viewer-${crypto.randomUUID()}`);
  const organisationId = await commerceWorkspace(
    owner,
    "Recipe library acceptance",
  );
  const merchantId = `merchant_recipes_${crypto.randomUUID()}`;
  await connectCommerceFixture(
    organisationId,
    owner.identity.userId,
    merchantId,
  );
  await fixtureDatabase().batch([
    fixtureDatabase()
      .prepare(
        "INSERT INTO person (organisation_id, person_id, display_name) VALUES (?, 'recipe_viewer', 'Viewer')",
      )
      .bind(organisationId),
    fixtureDatabase()
      .prepare(
        "INSERT INTO service_role_grant (organisation_id, user_id, person_id, role, status, created_at, revoked_at) VALUES (?, ?, 'recipe_viewer', 'viewer', 'active', ?, NULL)",
      )
      .bind(organisationId, viewer.identity.userId, Date.now()),
  ]);
  const native = new CommerceAdminClient({
    baseUrl: "http://commerce.test",
    serviceToken: "commerce-e2e-token",
    fetch: env.COMMERCE.fetch.bind(env.COMMERCE),
  });
  const seeded = await native.provisionDemo({
    schemaVersion: "commerce.provision-demo.v2",
    externalReference: organisationId,
    merchantId,
    profile: "cafe_patisserie",
    createdAt: new Date().toISOString(),
  });
  expect(seeded.ok).toBe(true);
  const journey = new RecipeJourney(organisationId, owner.session);
  const initial = await journey.read();
  const source = initial.recipes.find(stockedRecipe);
  if (source === undefined || source.output.kind !== "stocked")
    throw new Error("Stocked recipe fixture missing");
  const firstInput = source.inputs[0];
  if (firstInput === undefined) throw new Error("Recipe fixture has no input");
  // The method of the recipe: a step names an ingredient of the recipe.
  const method = [
    { text: "Preheat the oven.", detail: "170 °C fan" },
    { text: `Brown @{${firstInput.inventoryItemId}} until golden.` },
  ];
  const created: RecipeWrite = {
    kind: "create",
    merchantRevision: initial.merchantRevision,
    requestedAt: new Date().toISOString(),
    recipe: {
      recipeId: "recipe_acceptance",
      name: "Acceptance financiers",
      inputs: source.inputs,
      output: source.output,
      method,
    },
  };
  const key = crypto.randomUUID();
  const accepted = await journey.send(created, key);
  expect(accepted.status, await accepted.clone().text()).toBe(200);
  expect(await (await journey.send(created, key)).json()).toEqual(
    await accepted.json(),
  );
  await fixtureDatabase()
    .prepare(
      "DELETE FROM control_mutation_receipt WHERE organisation_scope = ? AND idempotency_key = ?",
    )
    .bind(organisationId, key)
    .run();
  const recovered = await journey.send(created, key);
  expect(recovered.status, await recovered.clone().text()).toBe(200);
  const afterCreate = await journey.read();
  expect(afterCreate.recipes.find(acceptanceRecipe)).toMatchObject({
    name: "Acceptance financiers",
    revision: 1,
    method,
  });
  const edited: RecipeWrite = {
    kind: "edit",
    merchantRevision: afterCreate.merchantRevision,
    expectedRecipeRevision: 1,
    requestedAt: new Date().toISOString(),
    recipe: {
      recipeId: "recipe_acceptance",
      name: "Acceptance financiers — revised",
      inputs: source.inputs,
      output: { kind: "immediate" },
    },
  };
  expect((await journey.send(edited)).status).toBe(200);
  expect((await journey.send(edited)).status).toBe(409);
  const final = await journey.read();
  expect(final.recipes.filter(acceptanceRecipe)).toHaveLength(1);
  // The edit named no method: the new revision keeps the steps.
  expect(final.recipes.find(acceptanceRecipe)).toMatchObject({
    revision: 2,
    name: "Acceptance financiers — revised",
    output: { kind: "immediate" },
    method,
  });
  const tooLong = await journey.send({
    ...edited,
    merchantRevision: final.merchantRevision,
    expectedRecipeRevision: 2,
    recipe: { ...edited.recipe, method: [{ text: "x".repeat(601) }] },
  });
  expect(tooLong.status).toBe(422);
  const invalid = {
    kind: "create",
    merchantRevision: final.merchantRevision,
    requestedAt: new Date().toISOString(),
    recipe: {
      recipeId: "recipe_invalid",
      name: "Invalid duplicate",
      inputs: [source.inputs[0], source.inputs[0]],
      output: { kind: "immediate" },
    },
  };
  expect((await journey.send(invalid)).status).toBe(422);
  const viewerJourney = new RecipeJourney(organisationId, viewer.session);
  expect(
    (await viewerJourney.read()).recipes.find(acceptanceRecipe)?.revision,
  ).toBe(2);
  expect([403, 404]).toContain((await viewerJourney.send(edited)).status);
  const denied = await new RecipeJourney(
    organisationId,
    foreign.session,
  ).send();
  expect([403, 404]).toContain(denied.status);
  expect((await journey.read()).merchantRevision).toBe(final.merchantRevision);
  // Receive fresh ingredients through the same authority as a delivery.
  for (const input of source.inputs) {
    const currentStock = await native.readStockSnapshot(merchantId);
    if (!currentStock.ok) throw new Error("Ingredient stock unavailable");
    const inputPosition =
      currentStock.value.commerce.resources.inventoryPositions.find(
        positionForItem.bind(null, input.inventoryItemId),
      );
    const item = currentStock.value.commerce.resources.inventoryItems.find(
      itemIdentity.bind(null, input.inventoryItemId),
    );
    if (inputPosition === undefined || item === undefined)
      throw new Error("Ingredient fixture missing");
    const receipt = await native.receiveInventory({
      merchantId,
      expectedMerchantRevision: currentStock.value.commerce.merchantRevision,
      idempotencyKey: `fresh:${item.id}`,
      purchase: { kind: "unlinked" },
      receiptId: `fresh:${item.id}`,
      receiptLineId: `fresh-line:${item.id}`,
      inventoryItemId: item.id,
      inventoryItemRevision: item.revision,
      inventoryPositionId: inputPosition.id,
      inventoryPositionRevision: inputPosition.revision,
      locationId: inputPosition.locationId,
      receivedQuantity: input.quantity,
      lot: {
        kind: "tracked",
        lotId: `fresh-lot:${item.id}`,
        lotCode: `FRESH-${item.id}`,
        expiry: {
          kind: "expires",
          expiresAt: new Date(Date.now() + 86400000).toISOString(),
        },
      },
      receivedAt: new Date().toISOString(),
    });
    expect(receipt, JSON.stringify(receipt)).toMatchObject({
      ok: true,
      value: { outcome: "applied" },
    });
  }
  const stock = await native.readStockSnapshot(merchantId);
  if (!stock.ok) throw new Error("Stock snapshot unavailable");
  const position = stock.value.commerce.resources.inventoryPositions.find(
    positionForItem.bind(null, source.output.inventoryItemId),
  );
  if (position === undefined) throw new Error("Output stock position missing");
  const batch = await native.completeProductionBatch({
    merchantId,
    expectedMerchantRevision: stock.value.commerce.merchantRevision,
    idempotencyKey: "recipe-pinned-batch",
    productionBatchId: "recipe_pinned_batch",
    demand: { kind: "stock" },
    outputLotId: "recipe_pinned_lot",
    outputInventoryPositionId: position.id,
    recipeId: "recipe_acceptance",
    recipeRevision: 1,
    stationId: "station_bakery",
    locationId: position.locationId,
    plannedYield: source.output.yieldQuantity,
    actualYield: source.output.yieldQuantity,
    outputLotCode: "RECIPE-ACCEPTANCE",
    outputExpiresAt: new Date(Date.now() + 86400000).toISOString(),
    expectedInputPositionRevisions: source.inputs.map(
      inputPositionRevision.bind(null, stock.value),
    ),
    expectedOutputPositionRevision: position.revision,
  });
  expect(batch, JSON.stringify(batch)).toMatchObject({
    ok: true,
    value: { outcome: "applied" },
  });
  const produced = await native.readStockSnapshot(merchantId);
  if (!produced.ok) throw new Error("Produced stock unavailable");
  expect(produced.value.foodService.resources.productionBatches).toContainEqual(
    expect.objectContaining({
      recipeId: "recipe_acceptance",
      recipeRevision: 1,
    }),
  );
  const parts = await partJourney(journey, source.recipeId);
  // A save with an empty method removes the steps.
  const withSteps = await journey.read();
  const cleared = await journey.send({
    ...edited,
    merchantRevision: withSteps.merchantRevision,
    expectedRecipeRevision: 2,
    recipe: { ...edited.recipe, method: [] },
  } satisfies RecipeWrite);
  expect(cleared.status, await cleared.clone().text()).toBe(200);
  const withoutSteps = (await journey.read()).recipes.find(acceptanceRecipe);
  expect(withoutSteps?.revision).toBe(3);
  expect(withoutSteps?.method).toBeUndefined();
  const flavours = await flavourJourney(journey, source.recipeId);
  Object.assign(context.task.meta, {
    recipeLibraryEvidence: {
      collection: final,
      parts,
      flavours,
      checks: [
        "a recipe keeps its method",
        "an edit without a method keeps the steps",
        "an empty method removes the steps",
        "a recipe becomes the base of a set of flavours",
        "a flavour names its base, and the base holds its step",
        "a flavour of a recipe that is no base is refused",
        "an edit without a flavour keeps the set",
        "a flavour leaves its set",
        "a step that is too long is refused",
        "a recipe uses the output of another recipe",
        "a part takes the cost of its recipe",
        "the demand for a part uses the ingredients of its recipe",
        "a recipe cannot use its own output",
        "create",
        "edit",
        "same-key replay",
        "lost Portal receipt recovered",
        "production uses pinned recipe after edit",
        "stale edit rejected",
        "duplicate ingredient rejected",
        "viewer read",
        "viewer write denied",
        "foreign read denied",
      ],
    },
  });
}
/**
 * Flavours: the acceptance recipe becomes the base of a set, and a second
 * recipe is its hazelnut flavour. The base holds the step of the flavour.
 */
async function flavourJourney(
  journey: RecipeJourney,
  plainId: string,
): Promise<unknown> {
  const save = async (
    recipe: RecipeWrite["recipe"],
    expectedRecipeRevision: number | null,
  ): Promise<Response> => {
    const { merchantRevision } = await journey.read();
    const shared = {
      merchantRevision,
      requestedAt: new Date().toISOString(),
      recipe,
    };
    return journey.send(
      expectedRecipeRevision === null
        ? { kind: "create", ...shared }
        : { kind: "edit", expectedRecipeRevision, ...shared },
    );
  };
  const base = (await journey.read()).recipes.find(acceptanceRecipe);
  if (base === undefined) throw new Error("Acceptance recipe missing");
  const flavourId = "recipe_acceptance_hazelnut";
  const hazelnut = {
    recipeId: flavourId,
    name: "Acceptance financiers (Hazelnut)",
    inputs: base.inputs,
    output: base.output,
  };
  // No recipe is a base yet: the flavour has nothing to join.
  const early = await save(
    {
      ...hazelnut,
      flavour: { baseRecipeId: "recipe_acceptance", name: "Hazelnut" },
    },
    null,
  );
  expect(early.status, await early.clone().text()).toBe(409);
  const method = [
    // The times of a step, for the preparation timeline.
    { text: "Mix the batter.", minutes: 10 },
    { text: "Rest the batter.", minutes: 720, waiting: true },
    { text: "Fold in the hazelnut.", flavour: flavourId },
  ];
  const asBase = await save(
    {
      recipeId: base.recipeId,
      name: base.name,
      inputs: base.inputs,
      output: base.output,
      method,
      flavour: {
        baseRecipeId: base.recipeId,
        name: "Plain",
        setName: "Acceptance financiers",
      },
    },
    base.revision,
  );
  expect(asBase.status, await asBase.clone().text()).toBe(200);
  const joined = await save(
    {
      ...hazelnut,
      flavour: { baseRecipeId: base.recipeId, name: "Hazelnut" },
    },
    null,
  );
  expect(joined.status, await joined.clone().text()).toBe(200);
  // A recipe alone is no base: a flavour cannot name it.
  const astray = await save(
    {
      ...hazelnut,
      recipeId: "recipe_acceptance_astray",
      flavour: { baseRecipeId: plainId, name: "Astray" },
    },
    null,
  );
  expect(astray.status, await astray.clone().text()).toBe(409);
  // A save that names no flavour, as a quantity change does, keeps the set.
  const kept = await save(hazelnut, 1);
  expect(kept.status, await kept.clone().text()).toBe(200);
  const set = (await journey.read()).recipes.filter(
    (recipe) => recipe.flavour?.baseRecipeId === base.recipeId,
  );
  expect(set.map((recipe) => [recipe.recipeId, recipe.flavour])).toEqual([
    [
      base.recipeId,
      {
        baseRecipeId: base.recipeId,
        name: "Plain",
        setName: "Acceptance financiers",
      },
    ],
    [flavourId, { baseRecipeId: base.recipeId, name: "Hazelnut" }],
  ]);
  expect(set[0]?.method).toEqual(method);
  const left = await save({ ...hazelnut, flavour: null }, 2);
  expect(left.status, await left.clone().text()).toBe(200);
  const after = (await journey.read()).recipes.find(
    (recipe) => recipe.recipeId === flavourId,
  );
  expect(after?.revision).toBe(3);
  expect(after?.flavour).toBeUndefined();
  return set;
}
/**
 * A part: the gift set uses the pieces that another recipe makes. The owner
 * gives each ingredient of that recipe a pack price. Costs & margins then
 * costs the gift set from the recipe of its part, and the demand for gift
 * sets uses the ingredients of that recipe.
 */
async function partJourney(
  journey: RecipeJourney,
  sourceId: string,
): Promise<Record<string, number>> {
  const before = await journey.read();
  const source = before.recipes.find((recipe) => recipe.recipeId === sourceId);
  const first = source?.inputs[0];
  const output = source?.output;
  if (source === undefined || output?.kind !== "stocked" || first === undefined)
    throw new Error("Stocked recipe fixture missing");
  for (const input of source.inputs) {
    const overview = await journey.costs();
    const terms = overview.items.find(
      (item) => item.id === input.inventoryItemId,
    )?.costTerms;
    const priced = await journey.send(
      {
        merchantRevision: overview.merchantRevision,
        requestedAt: new Date().toISOString(),
        inventoryItemId: input.inventoryItemId,
        expectedEntryRevision: terms?.entryRevision ?? null,
        currency: overview.currency,
        packQuantity: 100,
        packUnit: input.quantity.unit,
        packPriceMinor: 300,
        supplierId: null,
        bulkTier: null,
        notes: null,
      },
      crypto.randomUUID(),
      "costs",
    );
    expect(priced.status, await priced.clone().text()).toBe(200);
  }
  const pieces = (count: number) => ({
    inventoryItemId: output.inventoryItemId,
    quantity: {
      ...output.yieldQuantity,
      amount: count * 10 ** output.yieldQuantity.scale,
    },
  });
  const created = await journey.send({
    kind: "create",
    merchantRevision: (await journey.read()).merchantRevision,
    requestedAt: new Date().toISOString(),
    recipe: {
      recipeId: "recipe_gift_set",
      name: "Gift set of six",
      inputs: [pieces(6)],
      output: { kind: "immediate" },
    },
  } satisfies RecipeWrite);
  expect(created.status, await created.clone().text()).toBe(200);
  const ownOutput = await journey.send({
    kind: "create",
    merchantRevision: (await journey.read()).merchantRevision,
    requestedAt: new Date().toISOString(),
    recipe: {
      recipeId: "recipe_own_output",
      name: "Uses its own output",
      inputs: [pieces(1)],
      output,
    },
  });
  expect(ownOutput.status).toBe(422);

  const overview = await journey.costs();
  const costs = (giftSetsADay: number) =>
    calculateBakeryCostsAndMargins({
      overview,
      dailyTargets: { recipe_gift_set: giftSetsADay },
    });
  const quiet = costs(0);
  const busy = costs(10);
  const maker = busy.recipes.find((recipe) => recipe.recipeId === sourceId);
  const set = busy.recipes.find(
    (recipe) => recipe.recipeId === "recipe_gift_set",
  );
  if (maker === undefined || set === undefined)
    throw new Error("Costs & margins lacks the recipes of the part");
  expect(maker.missingCostItemIds).toEqual([]);
  expect(maker.rawUnitCostMinor).toBeGreaterThan(0);
  expect(set.missingCostItemIds).toEqual([]);
  expect(set.lines).toEqual([
    expect.objectContaining({
      inventoryItemId: output.inventoryItemId,
      costSource: "recipe",
    }),
  ]);
  expect(set.totalBatchCostMinor).toBeCloseTo(6 * maker.rawUnitCostMinor, 6);

  // Ten gift sets a day take sixty pieces: the first ingredient of the
  // pieces is used for the batches that make them.
  const usage = (calculation: typeof busy) =>
    calculation.supplies.find(
      (supply) => supply.inventoryItemId === first.inventoryItemId,
    );
  const supply = usage(busy);
  if (supply === undefined) throw new Error("Ingredient supply row missing");
  const perBatch = convertCostQuantity(
    scaledQuantityAmount(first.quantity),
    first.quantity.unit,
    supply.baseUnit,
  );
  if (perBatch === null) throw new Error("Ingredient unit does not convert");
  const prepared = 1 / Math.max(0.05, 1 - busy.assumptions.prepRejectPct / 100);
  const batches =
    (6 * 10 * 7 * prepared) / scaledQuantityAmount(output.yieldQuantity);
  const extra =
    supply.sevenDayBaseUsage - (usage(quiet)?.sevenDayBaseUsage ?? 0);
  expect(extra).toBeGreaterThan(0);
  expect(extra).toBeCloseTo(batches * perBatch, 6);
  return {
    pieceCostMinor: maker.rawUnitCostMinor,
    giftSetCostMinor: set.totalBatchCostMinor,
    extraSevenDayUsage: extra,
  };
}
function stockedRecipe(recipe: RecipeCollection["recipes"][number]): boolean {
  return recipe.output.kind === "stocked";
}
function acceptanceRecipe(
  recipe: RecipeCollection["recipes"][number],
): boolean {
  return recipe.recipeId === "recipe_acceptance";
}
class RecipeJourney {
  constructor(
    readonly organisationId: string,
    readonly session: Awaited<ReturnType<typeof commerceClient>>["session"],
  ) {}
  async send(
    body?: unknown,
    key = crypto.randomUUID(),
    resource: "recipes" | "costs" = "recipes",
  ): Promise<Response> {
    const headers = commerceHeaders(this.session);
    headers.set("idempotency-key", key);
    return exports.default.fetch(
      `https://localhost/v1/control/organisations/${this.organisationId}/commerce/${resource}`,
      {
        method: body === undefined ? "GET" : "POST",
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
      },
    );
  }
  /** Costs & margins, as the page reads it. */
  async costs(): Promise<CostsOverview> {
    const response = await this.send(undefined, undefined, "costs");
    expect(response.status, await response.clone().text()).toBe(200);
    return parseCostsOverview(await response.json());
  }
  async read(): Promise<RecipeCollection> {
    const response = await this.send();
    expect(response.status, await response.clone().text()).toBe(200);
    return parseRecipeCollection(await response.json());
  }
}

function positionForItem(
  itemId: string,
  position: CommerceStockSnapshot["commerce"]["resources"]["inventoryPositions"][number],
): boolean {
  return position.inventoryItemId === itemId;
}
function inputPositionRevision(
  snapshot: CommerceStockSnapshot,
  input: RecipeCollection["recipes"][number]["inputs"][number],
): { inventoryPositionId: string; revision: number } {
  const position = snapshot.commerce.resources.inventoryPositions.find(
    positionForItem.bind(null, input.inventoryItemId),
  );
  if (position === undefined) throw new Error("Input stock position missing");
  return { inventoryPositionId: position.id, revision: position.revision };
}

function itemIdentity(
  id: string,
  item: CommerceStockSnapshot["commerce"]["resources"]["inventoryItems"][number],
): boolean {
  return item.id === id;
}
