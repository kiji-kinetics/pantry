import type { Quantity } from "@kiji-kinetics/commerce-contracts";
import {
  calculateBakeryCostsAndMargins,
  parseCostsOverview,
  parseRecipeCollection,
  type RecipeCollection,
} from "@kiji-kinetics/kitchen-control-api";
import {
  controlRead,
  type ControlMutationIntent,
} from "@kiji-kinetics/control/portal/control-client";
import { portalLanguage } from "@kiji-kinetics/ui/language-state";
import { costsPath } from "../costs/api";
import { RECIPES_MESSAGES } from "./recipes-messages";
export type RecipeMutation = (
  path: string,
  body: unknown,
  intent: ControlMutationIntent,
) => Promise<unknown>;
export function recipesPath(organisationId: string): string {
  return `/v1/control/organisations/${encodeURIComponent(organisationId)}/commerce/recipes`;
}
export function quantityText(quantity: Quantity): string {
  return String(quantity.amount / 10 ** quantity.scale);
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
}>;

export async function readRecipeLibrary(
  organisationId: string,
): Promise<RecipeLibrary> {
  const [rawRecipes, rawCosts] = await Promise.all([
    controlRead(recipesPath(organisationId)),
    controlRead(costsPath(organisationId)).catch(() => null),
  ]);
  const collection = parseRecipeCollection(rawRecipes);
  const recipePhotos = new Map<string, string>();
  if (rawCosts === null)
    return { collection, rates: null, recipePhotos, currency: "JPY" };
  try {
    const overview = parseCostsOverview(rawCosts);
    const rates = new Map<string, number | null>();
    for (const supply of calculateBakeryCostsAndMargins({ overview }).supplies)
      rates.set(supply.inventoryItemId, supply.effectiveCostPerBaseUnitMinor);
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
    return { collection, rates, recipePhotos, currency: overview.currency };
  } catch {
    // Keep recipes available even when cost terms are not ready.
    return { collection, rates: null, recipePhotos, currency: "JPY" };
  }
}
