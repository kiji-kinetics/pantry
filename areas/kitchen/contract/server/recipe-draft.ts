import type { RecipeRevision } from "@kiji-kinetics/commerce-contracts";

// The recipe save of the Kitchen recipe library, as the Kitchen tool services
// name it. A part of the Kitchen contract.

/** What a save asks for. A null recipe revision means a new recipe. */
export type RecipeDraft = Readonly<{
  recipeId: string;
  expectedRecipeRevision: number | null;
  name: string;
  inputs: RecipeRevision["inputs"];
  output: RecipeRevision["output"];
  /**
   * The steps that a person follows. Without it, the save keeps the steps
   * that the recipe has; an empty list removes them.
   */
  method?: NonNullable<RecipeRevision["method"]>;
  /**
   * The set that the recipe is a flavour of. Without it, the save keeps the
   * set that the recipe has; null takes the recipe out of its set.
   */
  flavour?: NonNullable<RecipeRevision["flavour"]> | null;
}>;
