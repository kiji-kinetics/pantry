import type {
  Quantity,
  RecipeRevision,
} from "@kiji-kinetics/commerce-contracts";
import {
  calculateBakeryCostsAndMargins,
  madeItems,
  parseCostsOverview,
  parseRecipeCollection,
  partUsers,
  type CostUnit,
  type MadeItems,
  type RecipeCollection,
  type RecipeWrite,
} from "@kiji-kinetics/kitchen-control-api";
import { controlRead } from "@kiji-kinetics/control/portal/control-client";
import { requestOperation } from "@kiji-kinetics/control/portal/operation-client";
import { portalLanguage } from "@kiji-kinetics/ui/language-state";
import { formatMoneyMinor } from "@kiji-kinetics/ui/formatting";
import { costsPath, formatCostRate } from "../costs/api";
import { RECIPES_MESSAGES, type RecipesText } from "./recipes-messages";
/**
 * Saves one recipe as a new revision. The operation takes each field: a
 * `flavour` of null keeps the set, and a base of null leaves it.
 */
export async function saveRecipe(
  organisationId: string,
  { expectedRecipeRevision, recipe }: RecipeWrite,
  idempotencyKey: string,
): Promise<void> {
  const { recipeId, name, inputs, output, method = [], flavour } = recipe;
  await requestOperation(
    organisationId,
    "recipe.save",
    {
      recipeId,
      expectedRecipeRevision: expectedRecipeRevision ?? null,
      name,
      inputs,
      output:
        output.kind === "immediate"
          ? { kind: "immediate", inventoryItemId: null, yieldQuantity: null }
          : output,
      method: method.map((step) => ({
        text: step.text,
        detail: step.detail ?? null,
        flavour: step.flavour ?? null,
        minutes: step.minutes ?? null,
        waiting: step.waiting ?? null,
      })),
      flavour:
        flavour === undefined
          ? null
          : flavour === null
            ? { baseRecipeId: null, name: null, setName: null }
            : {
                baseRecipeId: flavour.baseRecipeId,
                name: flavour.name,
                setName: flavour.setName ?? null,
              },
    },
    idempotencyKey,
  );
}
export function recipesPath(organisationId: string): string {
  return `/v1/control/organisations/${encodeURIComponent(organisationId)}/commerce/recipes`;
}
export function quantityText(quantity: Quantity): string {
  return String(quantity.amount / 10 ** quantity.scale);
}
/**
 * The cost of one unit of a batch: "¥76 each" for pieces, and a price per kg
 * or per L for an output by weight or by volume.
 */
export function unitCostText(
  text: RecipesText,
  perUnitMinor: number,
  unit: CostUnit | undefined,
  currency: string,
): string {
  return unit === undefined || unit === "each"
    ? text.each(formatMoneyMinor(Math.round(perUnitMinor), currency))
    : formatCostRate(perUnitMinor, unit, currency);
}
export function recipeError(error: unknown): string {
  return error instanceof Error
    ? error.message
    : RECIPES_MESSAGES[portalLanguage()].unavailable;
}

/** What the Recipes page shows: the recipes, and the prices that cost them. */
export type RecipeLibrary = Readonly<{
  collection: RecipeCollection;
  /**
   * The cost of one base unit of each inventory item, in minor units; null
   * for an item with no price. The map is null when Costs cannot be read:
   * the recipes stay available without their costs.
   */
  rates: ReadonlyMap<string, number | null> | null;
  /** The photo of the product that a recipe makes, by recipe. */
  recipePhotos: ReadonlyMap<string, string>;
  currency: string;
  /**
   * The recipe that makes each part, by inventory item. A part is an item
   * that a recipe makes and that has no supplier price: its rate in `rates`
   * is the cost from that recipe.
   */
  made: MadeItems;
  /** The recipes that use a part, by the recipe that makes the part. */
  users: ReadonlyMap<string, readonly RecipeRevision[]>;
}>;

/** The parts of a collection, when Costs does not say which items are bought. */
function partsOf(
  collection: RecipeCollection,
  made: MadeItems = madeItems(collection.recipes, () => false),
): Pick<RecipeLibrary, "made" | "users"> {
  return { made, users: partUsers(collection.recipes, made) };
}

export async function readRecipeLibrary(
  organisationId: string,
): Promise<RecipeLibrary> {
  const [rawRecipes, rawCosts] = await Promise.all([
    controlRead(recipesPath(organisationId)),
    controlRead(costsPath(organisationId)).catch(() => null),
  ]);
  const collection = parseRecipeCollection(rawRecipes);
  const recipePhotos = new Map<string, string>();
  const withoutCosts: RecipeLibrary = {
    collection,
    rates: null,
    recipePhotos,
    currency: "JPY",
    ...partsOf(collection),
  };
  if (rawCosts === null) return withoutCosts;
  try {
    const overview = parseCostsOverview(rawCosts);
    const rates = new Map<string, number | null>();
    const costs = calculateBakeryCostsAndMargins({ overview });
    for (const supply of costs.supplies)
      rates.set(supply.inventoryItemId, supply.effectiveCostPerBaseUnitMinor);
    // A part takes the cost of its recipe, as Costs & margins counts it.
    const made = new Map<string, RecipeRevision>();
    for (const part of costs.parts) {
      const maker = collection.recipes.find(
        (recipe) => recipe.recipeId === part.recipeId,
      );
      if (maker === undefined) continue;
      made.set(part.inventoryItemId, maker);
      rates.set(part.inventoryItemId, part.costPerBaseUnitMinor);
    }
    // A recipe has no photo of its own: it shows its product's photo.
    for (const product of overview.products) {
      const photo = product.imageUrl ?? null;
      if (
        product.recipeId !== null &&
        photo !== null &&
        !recipePhotos.has(product.recipeId)
      )
        recipePhotos.set(product.recipeId, photo);
    }
    return {
      collection,
      rates,
      recipePhotos,
      currency: overview.currency,
      ...partsOf(collection, made),
    };
  } catch {
    // Keep recipes available even when cost terms are not ready.
    return withoutCosts;
  }
}
