import { Type, type Static } from "typebox";
import { OpenObject, textLimit } from "@kiji-kinetics/contract-schema";
import { recipeReferenceSchema } from "./recipe-flavour.ts";

export const RECIPE_METHOD_LIMITS = Object.freeze({
  steps: 60,
  text: 600,
  detail: 60,
  minutes: 10_080,
});

export const recipeStepSchema = OpenObject({
  text: textLimit(
    Type.String({ minLength: 1, maxLength: RECIPE_METHOD_LIMITS.text }),
  ),
  detail: Type.Optional(
    textLimit(
      Type.String({ minLength: 1, maxLength: RECIPE_METHOD_LIMITS.detail }),
    ),
  ),
  flavour: Type.Optional(recipeReferenceSchema),
  minutes: Type.Optional(
    Type.Integer({ minimum: 1, maximum: RECIPE_METHOD_LIMITS.minutes }),
  ),
  waiting: Type.Optional(Type.Boolean()),
});
export type RecipeStep = Static<typeof recipeStepSchema>;

export const recipeMethodSchema = Type.Array(recipeStepSchema, {
  maxItems: RECIPE_METHOD_LIMITS.steps,
});
