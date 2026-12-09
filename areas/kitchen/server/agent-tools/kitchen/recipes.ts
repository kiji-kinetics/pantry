import { textLimit } from "@kiji-kinetics/contract-schema";
import { hasExactKeys, isRecord } from "@kiji-kinetics/std";
import { CAPABILITY_KEYS } from "@kiji-kinetics/authority/authorization/capability-catalogue";
import type { RecipeSaveRequest } from "@kiji-kinetics/area-kitchen-contract/server/agent-tools/kitchen/services";
import type { RecipeDraft } from "@kiji-kinetics/area-kitchen-contract/server/recipe-draft";
import { jsonSchema } from "@kiji-kinetics/agent-tools/define-tool";
import { defineKitchenTool } from "@kiji-kinetics/area-kitchen-contract/server/agent-tools/kitchen/services";
import { ProposalArgumentError } from "@kiji-kinetics/agent-tools/errors";
import {
  RECIPE_FLAVOUR_LIMITS,
  RECIPE_METHOD_LIMITS,
} from "@kiji-kinetics/commerce-contracts";

type RecipeQuantity = RecipeDraft["inputs"][number]["quantity"];

const RECIPE_ID_PATTERN = "^[A-Za-z0-9_:-]{1,128}$";

const RECIPE_QUANTITY_PARAMETER = {
  type: "object",
  properties: {
    amount: { type: "integer" },
    scale: { type: "integer", minimum: 0, maximum: 9 },
    unit: {
      type: "string",
      enum: ["each", "gram", "kilogram", "milliliter", "liter"],
    },
  },
  required: ["amount", "scale", "unit"],
  additionalProperties: false,
} as const;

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

export const recipeSave = defineKitchenTool({
  name: "recipe_save",
  description:
    "Add a recipe, or save a new revision of one, as staff do on the Recipes page. Give the whole recipe, because a save replaces it. " +
    "To edit, give recipeId and expectedRecipeRevision from recipe_read. To add, set both to null. " +
    "A quantity uses amount and scale, where the value is amount / 10^scale, and the base unit of its item. An immediate output sets inventoryItemId and yieldQuantity to null. A stocked output gives both. " +
    "method is the steps that a person follows, in order. A step has a text and a detail: a time or a temperature such as '170 °C fan', or null. In a text, write @{inventoryItemId} for an ingredient of the recipe, so that the page shows its quantity. Set method to null to keep the steps that the recipe has, and to an empty list to remove them. " +
    "flavour puts the recipe in a set of flavours. Set flavour to null to keep the set that the recipe has. For the base of a set, give its own recipeId as baseRecipeId, the name of its flavour and setName. For another flavour, give the recipeId of the base, the name of the flavour and null for setName, and name the recipe '<set name> (<flavour name>)'. Save the base before its flavours. A baseRecipeId of null takes the recipe out of its set. Write the steps of a set in the method of its base: a step for one flavour gives the recipeId of that flavour as its flavour, and a step for all flavours gives null. " +
    "A step can give minutes, how long it takes, and waiting: true for a step that needs no hands (a rest, an oven, a chill), false for work by hand. The page draws the preparation timeline of a recipe from them, with the steps of its parts first. Give null for both when the time is not known. " +
    "Say what you will change before you save, unless the person gave the exact change. A save moves no stock and no money. Earlier production keeps its revision, and new production can use this one.",
  input: jsonSchema({
    type: "object",
    properties: {
      recipeId: {
        type: ["string", "null"],
        pattern: RECIPE_ID_PATTERN,
      },
      expectedRecipeRevision: { type: ["integer", "null"], minimum: 1 },
      name: textLimit({ type: "string", minLength: 1, maxLength: 200 }),
      inputs: {
        type: "array",
        minItems: 1,
        maxItems: 100,
        items: {
          type: "object",
          properties: {
            inventoryItemId: {
              type: "string",
              pattern: RECIPE_ID_PATTERN,
            },
            quantity: RECIPE_QUANTITY_PARAMETER,
          },
          required: ["inventoryItemId", "quantity"],
          additionalProperties: false,
        },
      },
      output: {
        type: "object",
        properties: {
          kind: { type: "string", enum: ["immediate", "stocked"] },
          inventoryItemId: {
            type: ["string", "null"],
            pattern: RECIPE_ID_PATTERN,
          },
          yieldQuantity: {
            ...RECIPE_QUANTITY_PARAMETER,
            type: ["object", "null"],
          },
        },
        required: ["kind", "inventoryItemId", "yieldQuantity"],
        additionalProperties: false,
      },
      method: {
        type: ["array", "null"],
        maxItems: RECIPE_METHOD_LIMITS.steps,
        items: {
          type: "object",
          properties: {
            text: textLimit({
              type: "string",
              minLength: 1,
              maxLength: RECIPE_METHOD_LIMITS.text,
            }),
            detail: textLimit({
              type: ["string", "null"],
              maxLength: RECIPE_METHOD_LIMITS.detail,
            }),
            flavour: { type: ["string", "null"], pattern: RECIPE_ID_PATTERN },
            minutes: {
              type: ["integer", "null"],
              minimum: 1,
              maximum: RECIPE_METHOD_LIMITS.minutes,
            },
            waiting: { type: ["boolean", "null"] },
          },
          required: ["text", "detail", "flavour", "minutes", "waiting"],
          additionalProperties: false,
        },
      },
      flavour: {
        type: ["object", "null"],
        properties: {
          baseRecipeId: {
            type: ["string", "null"],
            pattern: RECIPE_ID_PATTERN,
          },
          name: textLimit({
            type: ["string", "null"],
            maxLength: RECIPE_FLAVOUR_LIMITS.name,
          }),
          setName: textLimit({
            type: ["string", "null"],
            maxLength: RECIPE_FLAVOUR_LIMITS.setName,
          }),
        },
        required: ["baseRecipeId", "name", "setName"],
        additionalProperties: false,
      },
    },
    required: [
      "recipeId",
      "expectedRecipeRevision",
      "name",
      "inputs",
      "output",
      "method",
      "flavour",
    ],
    additionalProperties: false,
  }),
  decodeOnly: true,
  decode: parseRecipeSaveArgs,
  effect: "receipt",
  rerun: {
    kind: "any_caller",
    reason:
      "The receipt answers a repeat. Lost before the receipt, the recipe that it saved answers, and a supplier's commands replay under their keys.",
  },
  selection: {
    kind: "capability",
    capability: CAPABILITY_KEYS.commerceRecipeSave,
  },
  unavailable: "recipe save is unavailable",
  prepare: ({ saveRecipe }) =>
    saveRecipe === undefined
      ? undefined
      : (request, call) => saveRecipe(request, call.operationId),
});

function parseRecipeSaveArgs(input: unknown): RecipeSaveRequest {
  if (
    !isRecord(input) ||
    !hasExactKeys(input, [
      "recipeId",
      "expectedRecipeRevision",
      "name",
      "inputs",
      "output",
      "method",
      "flavour",
    ]) ||
    typeof input.name !== "string" ||
    input.name.trim().length === 0 ||
    !Array.isArray(input.inputs) ||
    !isRecord(input.output)
  ) {
    throw new TypeError("recipe_save arguments are invalid");
  }
  const { recipeId, expectedRecipeRevision } = input;
  const edit =
    typeof recipeId === "string" &&
    recipeId.length > 0 &&
    Number.isSafeInteger(expectedRecipeRevision) &&
    Number(expectedRecipeRevision) > 0;
  if (!edit && (recipeId !== null || expectedRecipeRevision !== null)) {
    throw new ProposalArgumentError(
      "recipe_save needs both recipeId and expectedRecipeRevision from recipe_read to edit a recipe, or null for both to add one.",
    );
  }
  const inputs = input.inputs.map((line: unknown) => {
    const quantity = isRecord(line) ? parseRecipeQuantity(line.quantity) : null;
    if (
      !isRecord(line) ||
      !hasExactKeys(line, ["inventoryItemId", "quantity"]) ||
      typeof line.inventoryItemId !== "string" ||
      line.inventoryItemId.length === 0 ||
      quantity === null
    ) {
      throw new TypeError("recipe_save inputs are invalid");
    }
    return { inventoryItemId: line.inventoryItemId, quantity };
  });
  return {
    recipeId: edit ? recipeId : null,
    expectedRecipeRevision: edit ? Number(expectedRecipeRevision) : null,
    name: input.name.trim(),
    inputs,
    output: parseRecipeOutput(input.output),
    ...(input.method === null
      ? {}
      : { method: parseRecipeMethod(input.method) }),
    ...(input.flavour === null
      ? {}
      : { flavour: parseRecipeFlavour(input.flavour) }),
  };
}

/** The set of a recipe; null when the recipe leaves its set. */
function parseRecipeFlavour(flavour: unknown): RecipeDraft["flavour"] {
  if (
    !isRecord(flavour) ||
    !hasExactKeys(flavour, ["baseRecipeId", "name", "setName"]) ||
    (flavour.baseRecipeId !== null &&
      typeof flavour.baseRecipeId !== "string") ||
    (flavour.name !== null && typeof flavour.name !== "string") ||
    (flavour.setName !== null && typeof flavour.setName !== "string")
  ) {
    throw new TypeError("recipe_save flavour is invalid");
  }
  if (flavour.baseRecipeId === null) return null;
  const name = flavour.name?.trim() ?? "";
  const setName = flavour.setName?.trim() ?? "";
  if (name === "")
    throw new ProposalArgumentError(
      "A flavour needs a name. Give the name of the flavour, or a baseRecipeId of null to take the recipe out of its set.",
    );
  return {
    baseRecipeId: flavour.baseRecipeId,
    name,
    ...(setName === "" ? {} : { setName }),
  };
}

function parseRecipeMethod(
  method: unknown,
): NonNullable<RecipeDraft["method"]> {
  if (!Array.isArray(method))
    throw new TypeError("recipe_save method is invalid");
  return method.map((step: unknown) => {
    if (
      !isRecord(step) ||
      !hasExactKeys(step, [
        "text",
        "detail",
        "flavour",
        "minutes",
        "waiting",
      ]) ||
      (step.minutes !== null && !Number.isSafeInteger(step.minutes)) ||
      (step.waiting !== null && typeof step.waiting !== "boolean") ||
      typeof step.text !== "string" ||
      step.text.trim().length === 0 ||
      (step.detail !== null && typeof step.detail !== "string") ||
      (step.flavour !== null && typeof step.flavour !== "string")
    ) {
      throw new TypeError("recipe_save method is invalid");
    }
    const detail = step.detail === null ? "" : step.detail.trim();
    return {
      text: step.text.trim(),
      ...(detail === "" ? {} : { detail }),
      ...(step.flavour === null ? {} : { flavour: step.flavour }),
      ...(step.minutes === null ? {} : { minutes: Number(step.minutes) }),
      ...(step.minutes !== null && step.waiting === true
        ? { waiting: true }
        : {}),
    };
  });
}

function parseRecipeOutput(
  output: Readonly<Record<string, unknown>>,
): RecipeDraft["output"] {
  if (!hasExactKeys(output, ["kind", "inventoryItemId", "yieldQuantity"])) {
    throw new TypeError("recipe_save output is invalid");
  }
  if (output.kind === "immediate") {
    if (output.inventoryItemId !== null || output.yieldQuantity !== null) {
      throw new ProposalArgumentError(
        "An immediate recipe output sets inventoryItemId and yieldQuantity to null.",
      );
    }
    return { kind: "immediate" };
  }
  const yieldQuantity = parseRecipeQuantity(output.yieldQuantity);
  if (
    output.kind !== "stocked" ||
    typeof output.inventoryItemId !== "string" ||
    output.inventoryItemId.length === 0 ||
    yieldQuantity === null
  ) {
    throw new ProposalArgumentError(
      "A stocked recipe output needs inventoryItemId and yieldQuantity.",
    );
  }
  return {
    kind: "stocked",
    inventoryItemId: output.inventoryItemId,
    yieldQuantity,
  };
}

function parseRecipeQuantity(input: unknown): RecipeQuantity | null {
  return isRecord(input) &&
    hasExactKeys(input, ["amount", "scale", "unit"]) &&
    Number.isSafeInteger(input.amount) &&
    Number.isSafeInteger(input.scale) &&
    isRecipeUnit(input.unit)
    ? {
        amount: Number(input.amount),
        scale: Number(input.scale),
        unit: input.unit,
      }
    : null;
}

function isRecipeUnit(value: unknown): value is RecipeQuantity["unit"] {
  return RECIPE_QUANTITY_PARAMETER.properties.unit.enum.some(
    (unit) => unit === value,
  );
}
