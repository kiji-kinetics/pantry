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
  recipeSaveInput,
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
export async function saveRecipe(
  organisationId: string,
  write: RecipeWrite,
  idempotencyKey: string,
): Promise<void> {
  await requestOperation(
    organisationId,
    "recipe.save",
    recipeSaveInput(write),
    idempotencyKey,
  );
}
function recipesPath(organisationId: string): string {
  return `/v1/control/organisations/${encodeURIComponent(organisationId)}/commerce/recipes`;
}
export function quantityText(quantity: Quantity): string {
  return String(quantity.amount / 10 ** quantity.scale);
}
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

export type RecipeLibrary = Readonly<{
  collection: RecipeCollection;
  rates: ReadonlyMap<string, number | null> | null;
  recipePhotos: ReadonlyMap<string, string>;
  currency: string;
  made: MadeItems;
  users: ReadonlyMap<string, readonly RecipeRevision[]>;
}>;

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
    const made = new Map<string, RecipeRevision>();
    for (const part of costs.parts) {
      const maker = collection.recipes.find(
        (recipe) => recipe.recipeId === part.recipeId,
      );
      if (maker === undefined) continue;
      made.set(part.inventoryItemId, maker);
      rates.set(part.inventoryItemId, part.costPerBaseUnitMinor);
    }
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
    return withoutCosts;
  }
}
