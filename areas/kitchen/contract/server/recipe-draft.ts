import type { RecipeRevision } from "@kiji-kinetics/commerce-contracts";

export type RecipeDraft = Readonly<{
  recipeId: string;
  expectedRecipeRevision: number | null;
  name: string;
  inputs: RecipeRevision["inputs"];
  output: RecipeRevision["output"];
  method?: NonNullable<RecipeRevision["method"]>;
  flavour?: NonNullable<RecipeRevision["flavour"]> | null;
}>;
