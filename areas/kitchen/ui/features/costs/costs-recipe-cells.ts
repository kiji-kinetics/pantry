import type {
  CostsOverview,
  RecipeQuantityWrite,
} from "@kiji-kinetics/kitchen-control-api";
import {
  parseRecipeInputCellKey,
  recipeInputCellKey,
} from "@kiji-kinetics/costs-sheet-crdt";

/**
 * The recipe quantity cells of the workbook (Plan 109): the quantity of one
 * input in one batch of a recipe, in the unit of that recipe line. The page
 * computes the margins with them, and Save changes saves a new revision of
 * each recipe that has one.
 */
export type RecipeEdits = Readonly<
  Record<string, Readonly<Record<string, string>>>
>;

type Quantity = CostsOverview["recipes"][number]["inputs"][number]["quantity"];

/** The draft quantity of each recipe line, by recipe and item. */
export function recipeEditsOf(
  cells: Readonly<Record<string, string>>,
): RecipeEdits {
  const edits: Record<string, Record<string, string>> = {};
  for (const [cellKey, value] of Object.entries(cells)) {
    const key = parseRecipeInputCellKey(cellKey);
    if (key === null) continue;
    (edits[key.recipeId] ??= {})[key.itemId] = value;
  }
  return edits;
}

/** A decimal of at most six places as a recipe quantity, or null. */
export function quantityOfText(
  raw: string,
  unit: Quantity["unit"],
): Quantity | null {
  const text = raw.trim();
  const match = /^([0-9]{1,9})(?:\.([0-9]{1,6}))?$/u.exec(text);
  if (match === null) return null;
  const decimals = (match[2] ?? "").replace(/0+$/u, "");
  const amount = Number(`${match[1]}${decimals}`);
  if (!Number.isSafeInteger(amount) || amount <= 0) return null;
  return { amount, scale: decimals.length, unit };
}

/** The overview with the draft quantities in its recipes. */
export function applyPreviewRecipeEdits(
  overview: CostsOverview,
  edits: RecipeEdits,
): CostsOverview {
  if (Object.keys(edits).length === 0) return overview;
  return {
    ...overview,
    recipes: overview.recipes.map((recipe) => {
      const lines = edits[recipe.recipeId];
      if (lines === undefined) return recipe;
      return {
        ...recipe,
        inputs: recipe.inputs.map((input) => {
          const raw = lines[input.inventoryItemId];
          const quantity =
            raw === undefined ? null : quantityOfText(raw, input.quantity.unit);
          return quantity === null ? input : { ...input, quantity };
        }),
      };
    }),
  };
}

/** The recipe lines whose draft quantity differs from the saved recipe. */
export function recipeWritesOf(
  overview: CostsOverview,
  edits: RecipeEdits,
): readonly RecipeQuantityWrite[] {
  const writes: RecipeQuantityWrite[] = [];
  for (const recipe of overview.recipes) {
    const lines = edits[recipe.recipeId];
    if (lines === undefined) continue;
    const inputs: RecipeQuantityWrite["inputs"][number][] = [];
    for (const input of recipe.inputs) {
      const raw = lines[input.inventoryItemId];
      if (raw === undefined) continue;
      const quantity = quantityOfText(raw, input.quantity.unit);
      if (quantity === null || sameQuantity(quantity, input.quantity)) continue;
      inputs.push({ inventoryItemId: input.inventoryItemId, quantity });
    }
    if (inputs.length > 0)
      writes.push({
        recipeId: recipe.recipeId,
        expectedRecipeRevision: recipe.revision,
        inputs,
      });
  }
  return writes;
}

/** The cells of the lines that a save would change. */
export function dirtyRecipeCellKeys(
  overview: CostsOverview,
  edits: RecipeEdits,
): ReadonlySet<string> {
  const keys = new Set<string>();
  for (const write of recipeWritesOf(overview, edits))
    for (const input of write.inputs)
      keys.add(recipeInputCellKey(write.recipeId, input.inventoryItemId));
  return keys;
}

function sameQuantity(first: Quantity, second: Quantity): boolean {
  return (
    first.unit === second.unit &&
    first.amount * 10 ** second.scale === second.amount * 10 ** first.scale
  );
}
