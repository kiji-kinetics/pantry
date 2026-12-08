import type { RecipeRevision } from "@kiji-kinetics/commerce-contracts";

/*
 * Parts (Kitchen › Recipes). A recipe with a stocked output makes an
 * inventory item, and another recipe can use that item as an ingredient: the
 * shortcrust and the filling of a pie. Such an item is a part. A part has no
 * supplier price: its cost comes from the recipe that makes it. An item with
 * a pack price or an invoiced lot is bought, also when a recipe makes it.
 */

type Quantity = RecipeRevision["inputs"][number]["quantity"];

/** The active recipe that makes each part, by inventory item. */
export type MadeItems = ReadonlyMap<string, RecipeRevision>;

export function madeItems(
  recipes: readonly RecipeRevision[],
  bought: (inventoryItemId: string) => boolean,
): MadeItems {
  const made = new Map<string, RecipeRevision>();
  for (const recipe of recipes) {
    if (recipe.lifecycle.state !== "active" || recipe.output.kind !== "stocked")
      continue;
    const itemId = recipe.output.inventoryItemId;
    // The first recipe of an item makes it: an item has one cost.
    if (!made.has(itemId) && !bought(itemId)) made.set(itemId, recipe);
  }
  return made;
}

/** The recipes that use a part, by the recipe that makes the part. */
export function partUsers(
  recipes: readonly RecipeRevision[],
  made: MadeItems,
): ReadonlyMap<string, readonly RecipeRevision[]> {
  const users = new Map<string, RecipeRevision[]>();
  for (const recipe of recipes) {
    if (recipe.lifecycle.state === "retired") continue;
    for (const input of recipe.inputs) {
      const maker = made.get(input.inventoryItemId);
      if (maker === undefined || maker.recipeId === recipe.recipeId) continue;
      const list = users.get(maker.recipeId) ?? [];
      list.push(recipe);
      users.set(maker.recipeId, list);
    }
  }
  return users;
}

/**
 * True when `itemId` is `targetItemId`, or a part that is made with it. A
 * recipe that makes `targetItemId` cannot use such an item: the recipe would
 * need its own output.
 */
export function partContains(
  made: MadeItems,
  itemId: string,
  targetItemId: string,
): boolean {
  const seen = new Set<string>();
  const visit = (id: string): boolean => {
    if (id === targetItemId) return true;
    if (seen.has(id)) return false;
    seen.add(id);
    return (
      made.get(id)?.inputs.some((input) => visit(input.inventoryItemId)) ??
      false
    );
  };
  return visit(itemId);
}

/**
 * The batches of its recipe that a quantity of a part needs; null when the
 * quantity and the yield do not convert.
 */
export function partBatches(
  maker: RecipeRevision,
  quantityInBase: number,
  inBase: (quantity: Quantity, inventoryItemId: string) => number | null,
): number | null {
  if (maker.output.kind !== "stocked") return null;
  const batchYield = inBase(
    maker.output.yieldQuantity,
    maker.output.inventoryItemId,
  );
  return batchYield === null || batchYield <= 0
    ? null
    : quantityInBase / batchYield;
}

/**
 * The cost of one base unit of each part, in minor units: the cost of one
 * batch of its recipe, divided by the yield. Null when an ingredient has no
 * price, or when two recipes need the output of each other.
 */
export function partCostRates(
  input: Readonly<{
    made: MadeItems;
    /** The cost of one base unit of a bought item; null with no price. */
    supplierRate(inventoryItemId: string): number | null;
    /** A quantity in the base unit of its item; null when it does not convert. */
    inBase(quantity: Quantity, inventoryItemId: string): number | null;
  }>,
): ReadonlyMap<string, number | null> {
  const rates = new Map<string, number | null>();
  const open = new Set<string>();
  const rateOf = (itemId: string): number | null => {
    const maker = input.made.get(itemId);
    if (maker === undefined) return input.supplierRate(itemId);
    const known = rates.get(itemId);
    if (known !== undefined) return known;
    // The recipe of this part is open further up: a cycle has no cost.
    if (open.has(itemId)) return null;
    open.add(itemId);
    const rate = batchRate(maker);
    open.delete(itemId);
    rates.set(itemId, rate);
    return rate;
  };
  const batchRate = (maker: RecipeRevision): number | null => {
    // The share of one batch that one base unit of the part is.
    const batchShare = partBatches(maker, 1, input.inBase);
    if (batchShare === null) return null;
    let batchCost = 0;
    for (const line of maker.inputs) {
      const quantity = input.inBase(line.quantity, line.inventoryItemId);
      const rate = rateOf(line.inventoryItemId);
      if (quantity === null || rate === null) return null;
      batchCost += quantity * rate;
    }
    return batchCost * batchShare;
  };
  for (const itemId of input.made.keys()) rateOf(itemId);
  return rates;
}
