import { Type, type Static } from "typebox";
import { OpenObject, textLimit } from "@kiji-kinetics/contract-schema";

export const RECIPE_FLAVOUR_LIMITS = Object.freeze({
  name: 60,
  setName: 200,
});

export const recipeReferenceSchema = Type.String({
  pattern: "^[A-Za-z0-9_:-]{1,128}$",
});

export const recipeFlavourSchema = OpenObject({
  baseRecipeId: recipeReferenceSchema,
  name: textLimit(
    Type.String({ minLength: 1, maxLength: RECIPE_FLAVOUR_LIMITS.name }),
  ),
  setName: Type.Optional(
    textLimit(
      Type.String({ minLength: 1, maxLength: RECIPE_FLAVOUR_LIMITS.setName }),
    ),
  ),
});
export type RecipeFlavour = Static<typeof recipeFlavourSchema>;
