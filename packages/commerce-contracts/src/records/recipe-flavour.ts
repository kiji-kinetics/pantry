import { Type, type Static } from "typebox";
import { OpenObject, textLimit } from "@kiji-kinetics/contract-schema";

/*
 * Flavours (Kitchen › Recipes). A shop makes one product in more than one
 * flavour: a financier with hazelnut, with matcha, with black sesame. Each
 * flavour is a recipe of its own, with its ingredients, its output and its
 * cost. A recipe names the set that it is a flavour of: the recipe that the
 * set is built on, the base. The base names itself, and holds the name of the
 * set. A page shows the set as one recipe with one column for each flavour.
 */

/** The sizes of the names of a flavour. */
export const RECIPE_FLAVOUR_LIMITS = Object.freeze({
  name: 60,
  setName: 200,
});

/** The id of a recipe, as a flavour or a step names it. */
export const recipeReferenceSchema = Type.String({
  pattern: "^[A-Za-z0-9_:-]{1,128}$",
});

export const recipeFlavourSchema = OpenObject({
  /** The recipe that the set is built on. The base names itself. */
  baseRecipeId: recipeReferenceSchema,
  /** The name of this flavour in the set: "Hazelnut". */
  name: textLimit(
    Type.String({ minLength: 1, maxLength: RECIPE_FLAVOUR_LIMITS.name }),
  ),
  /** On the base only: the name of the set, "Brown butter financier". */
  setName: Type.Optional(
    textLimit(
      Type.String({ minLength: 1, maxLength: RECIPE_FLAVOUR_LIMITS.setName }),
    ),
  ),
});
export type RecipeFlavour = Static<typeof recipeFlavourSchema>;
