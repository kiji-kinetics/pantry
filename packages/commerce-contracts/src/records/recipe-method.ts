import { Type, type Static } from "typebox";
import { OpenObject, textLimit } from "@kiji-kinetics/contract-schema";

/*
 * The method of a recipe: the steps that a person follows, in order. A step
 * is text. In the text, `@{inventoryItemId}` names an ingredient of the
 * recipe, so that a page can show its quantity from the recipe lines.
 */

/** The sizes that a method can have. */
export const RECIPE_METHOD_LIMITS = Object.freeze({
  steps: 60,
  text: 600,
  detail: 60,
});

export const recipeStepSchema = OpenObject({
  /** What to do. */
  text: textLimit(
    Type.String({ minLength: 1, maxLength: RECIPE_METHOD_LIMITS.text }),
  ),
  /** A short fact of the step: a time or a temperature, "170 °C fan". */
  detail: Type.Optional(
    textLimit(
      Type.String({ minLength: 1, maxLength: RECIPE_METHOD_LIMITS.detail }),
    ),
  ),
});
export type RecipeStep = Static<typeof recipeStepSchema>;

export const recipeMethodSchema = Type.Array(recipeStepSchema, {
  maxItems: RECIPE_METHOD_LIMITS.steps,
});
