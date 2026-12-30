import type { RecipeRevision } from "@kiji-kinetics/commerce-contracts";

type Quantity = RecipeRevision["inputs"][number]["quantity"];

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
    if (!made.has(itemId) && !bought(itemId)) made.set(itemId, recipe);
  }
  return made;
}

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

export function partCostRates(
  input: Readonly<{
    made: MadeItems;
    supplierRate(inventoryItemId: string): number | null;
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
    if (open.has(itemId)) return null;
    open.add(itemId);
    const rate = batchRate(maker);
    open.delete(itemId);
    rates.set(itemId, rate);
    return rate;
  };
  const batchRate = (maker: RecipeRevision): number | null => {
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
