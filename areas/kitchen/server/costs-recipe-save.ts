/**
 * The recipe quantities of a Costs & margins save (Plan 109). A person changes
 * the quantity of a recipe line in the workbook; Save changes makes a new
 * revision of that recipe through the same command as Kitchen › Recipes, with
 * the same name, output and other lines. Earlier production keeps the revision
 * that it used.
 */
import type { CommerceStockSnapshot } from "@kiji-kinetics/commerce-client";
import type { RecipeRevision } from "@kiji-kinetics/commerce-contracts";
import { recipeInputCellKey } from "@kiji-kinetics/costs-sheet-crdt";
import type { RecipeQuantityWrite } from "@kiji-kinetics/kitchen-control-api";
import type { RecipeDraft } from "@kiji-kinetics/area-kitchen-contract/server/recipe-draft";
import { saveRecipeDraft, type RecipeSaveResult } from "./recipe-commands";

type RecipeWriteRefusal =
  | Readonly<{ code: "stale_resource_revision" | "commerce_unavailable" }>
  | Readonly<{ code: "recipe_invalid"; detail: string }>;

/** The refusal of a write that the save must not start, or null. */
export function recipeWriteProblem(
  snapshot: CommerceStockSnapshot,
  write: RecipeQuantityWrite,
): RecipeWriteRefusal | null {
  const current = currentRecipe(snapshot, write.recipeId);
  if (current === undefined)
    return {
      code: "recipe_invalid",
      detail: `Recipe ${write.recipeId} was not found.`,
    };
  if (current.revision !== write.expectedRecipeRevision)
    return { code: "stale_resource_revision" };
  for (const input of write.inputs) {
    const line = current.inputs.find(
      (candidate) => candidate.inventoryItemId === input.inventoryItemId,
    );
    if (line === undefined)
      return {
        code: "recipe_invalid",
        detail: `Recipe ${write.recipeId} has no line for ${input.inventoryItemId}.`,
      };
    if (line.quantity.unit !== input.quantity.unit)
      return {
        code: "recipe_invalid",
        detail: `The line ${input.inventoryItemId} of recipe ${write.recipeId} is in ${line.quantity.unit}.`,
      };
  }
  return null;
}

/** The recipe as it is now, with the new quantities of the written lines. */
function recipeDraftOfWrite(
  snapshot: CommerceStockSnapshot,
  write: RecipeQuantityWrite,
): RecipeDraft | null {
  const current = currentRecipe(snapshot, write.recipeId);
  if (current === undefined) return null;
  const quantityByItem = new Map(
    write.inputs.map((input) => [input.inventoryItemId, input.quantity]),
  );
  return {
    recipeId: current.recipeId,
    expectedRecipeRevision: current.revision,
    name: current.name,
    inputs: current.inputs.map((line) => ({
      ...line,
      quantity: quantityByItem.get(line.inventoryItemId) ?? line.quantity,
    })),
    output: current.output,
  };
}

/** Saves each recipe write in turn; the first refusal stops the rest. */
export async function saveRecipeWrites(
  context: Parameters<typeof saveRecipeDraft>[0],
  snapshot: CommerceStockSnapshot,
  writes: readonly RecipeQuantityWrite[],
  idempotencyKey: string,
): Promise<
  Readonly<{
    savedRecipeIds: readonly string[];
    failure: RecipeWriteRefusal | null;
  }>
> {
  const savedRecipeIds: string[] = [];
  for (const write of writes) {
    const draft = recipeDraftOfWrite(snapshot, write);
    if (draft === null)
      return {
        savedRecipeIds,
        failure: {
          code: "recipe_invalid",
          detail: `Recipe ${write.recipeId} was not found.`,
        },
      };
    const saved = await saveRecipeDraft(
      context,
      draft,
      `${idempotencyKey.slice(0, 72)}:recipe:${write.recipeId}`,
    );
    if (!saved.ok) return { savedRecipeIds, failure: recipeRefusal(saved) };
    savedRecipeIds.push(write.recipeId);
  }
  return { savedRecipeIds, failure: null };
}

/** The draft cells that a saved recipe write settles. */
export function recipeWriteCellKeys(write: RecipeQuantityWrite): string[] {
  return write.inputs.map((input) =>
    recipeInputCellKey(write.recipeId, input.inventoryItemId),
  );
}

function currentRecipe(
  snapshot: CommerceStockSnapshot,
  recipeId: string,
): RecipeRevision | undefined {
  return snapshot.foodService.resources.recipeRevisions.find(
    (candidate) => candidate.recipeId === recipeId,
  );
}

function recipeRefusal(
  saved: Exclude<RecipeSaveResult, { ok: true }>,
): RecipeWriteRefusal {
  switch (saved.code) {
    case "recipe_changed":
    case "recipe_busy":
      return { code: "stale_resource_revision" };
    case "commerce_unavailable":
    case "commerce_unconfirmed":
      return { code: "commerce_unavailable" };
    case "recipe_invalid":
    case "recipe_refused":
      return { code: "recipe_invalid", detail: saved.detail };
  }
}
