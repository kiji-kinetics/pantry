import { Type, type Static } from "typebox";
import { OpenObject, textLimit } from "@kiji-kinetics/contract-schema";
import { recipeReferenceSchema } from "./recipe-flavour.ts";

/*
 * The method of a recipe: the steps that a person follows, in order. A step
 * is text. In the text, `@{inventoryItemId}` names an ingredient of the
 * recipe, so that a page can show its quantity from the recipe lines. The
 * method of the base of a set of flavours holds the steps of each flavour: a
 * step with a flavour is for that flavour only.
 */

/** The sizes that a method can have. */
export const RECIPE_METHOD_LIMITS = Object.freeze({
  steps: 60,
  text: 600,
  detail: 60,
  /** The longest time of one step: seven days. */
  minutes: 10_080,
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
  /** The recipe of the one flavour that this step is for. */
  flavour: Type.Optional(recipeReferenceSchema),
  /** How long the step takes, for the preparation timeline. */
  minutes: Type.Optional(
    Type.Integer({ minimum: 1, maximum: RECIPE_METHOD_LIMITS.minutes }),
  ),
  /**
   * True for a step that needs no hands: a rest, an oven, a chill. A step
   * with minutes and without it is work by hand.
   */
  waiting: Type.Optional(Type.Boolean()),
});
export type RecipeStep = Static<typeof recipeStepSchema>;

export const recipeMethodSchema = Type.Array(recipeStepSchema, {
  maxItems: RECIPE_METHOD_LIMITS.steps,
});
