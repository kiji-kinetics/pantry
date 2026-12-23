import { CAPABILITY_KEYS } from "@kiji-kinetics/authority/authorization/capability-catalogue";
import { jsonSchema } from "@kiji-kinetics/agent-tools/define-tool";
import { defineKitchenTool } from "@kiji-kinetics/area-kitchen-contract/server/agent-tools/kitchen/services";

export const recipeRead = defineKitchenTool({
  name: "recipe_read",
  description:
    "Read the shop's recipes, as staff see them on the Recipes page: each recipe's recipeId, latest revision, name, ingredients, output and method (the steps that a person follows, in order), and the stock items that a recipe can use with their ids and base units. An ingredient can be the output item of another recipe: a part. In the text of a step, @{inventoryItemId} names an ingredient of the recipe. A step can have minutes, and waiting: true for a step that needs no hands. " +
    "A recipe can be one flavour of a set: flavour gives the recipeId of the base of the set (baseRecipeId), the name of the flavour and, on the base, the name of the set. The page shows a set as one recipe with a column for each flavour. The method of a set is on its base: a step with a flavour (a recipeId) is for that flavour only.",
  input: jsonSchema({
    type: "object",
    properties: {},
    required: [],
    additionalProperties: false,
  }),
  decode: () => null,
  effect: "read",
  rerun: { kind: "any_caller", reason: "A read changes nothing." },
  selection: {
    kind: "capability",
    capability: CAPABILITY_KEYS.commerceEntityPlaneContext,
  },
  unavailable: "recipe read is unavailable",
  handler: ({ readRecipes }) =>
    readRecipes === undefined ? undefined : () => readRecipes(),
});
