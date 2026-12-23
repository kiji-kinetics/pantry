import { CAPABILITY_KEYS } from "@kiji-kinetics/authority/authorization/capability-catalogue";
import { queueCommerceFeed } from "@kiji-kinetics/area-commerce-contract/server/feed-read";
import { operationMerchant } from "@kiji-kinetics/area-commerce-contract/server/operation-merchant";
import type { RecipeDraft } from "@kiji-kinetics/area-kitchen-contract/server/recipe-draft";
import {
  RECIPE_FLAVOUR_LIMITS,
  RECIPE_METHOD_LIMITS,
} from "@kiji-kinetics/commerce-contracts";
import { textLimit } from "@kiji-kinetics/contract-schema";
import { newRequestId } from "@kiji-kinetics/kernel/ids";
import { traceWarn } from "@kiji-kinetics/kernel/observability";
import {
  defineOperation,
  type OperationContext,
  type OperationCard,
  type OperationCardContext,
  type OperationFact,
  type OperationRun,
} from "@kiji-kinetics/operations/operation";
import {
  errorMessage,
  hasExactKeys,
  isRecord,
  sha256Hex,
} from "@kiji-kinetics/std";
import type { Env } from "@kiji-kinetics/kernel/env";
import { Type } from "typebox";
import { recipeRevisionsSaved } from "../actors/recipe-sheet-rooms";
import { quantityWithUnit } from "../quantity-text";
import { recipeCollectionOf, saveRecipeDraft } from "../recipe-commands";

/** The recipe library (Kitchen > Recipes), as an operation (FND-12). */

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

type RecipeSaveInput = Omit<RecipeDraft, "recipeId"> &
  Readonly<{ recipeId: string | null }>;

type SavedRecipe = Readonly<{ recipeId: string; revision: number }>;
type SaveRefusal =
  "recipe_changed" | "recipe_busy" | "recipe_invalid" | "recipe_refused";

export const recipeSave = defineOperation({
  id: "recipe.save",
  title: { en: "Save a recipe", ja: "レシピを保存" },
  description:
    "Add a recipe, or save a new revision of one, as staff do on the Recipes page. Give the whole recipe, because a save replaces it. " +
    "To edit, give recipeId and expectedRecipeRevision from recipe_read. To add, set both to null. " +
    "A quantity uses amount and scale, where the value is amount / 10^scale, and the base unit of its item. An immediate output sets inventoryItemId and yieldQuantity to null. A stocked output gives both. " +
    "method is the steps that a person follows, in order. A step has a text and a detail: a time or a temperature such as '170 °C fan', or null. In a text, write @{inventoryItemId} for an ingredient of the recipe, so that the page shows its quantity. Set method to null to keep the steps that the recipe has, and to an empty list to remove them. " +
    "flavour puts the recipe in a set of flavours. Set flavour to null to keep the set that the recipe has. For the base of a set, give its own recipeId as baseRecipeId, the name of its flavour and setName. For another flavour, give the recipeId of the base, the name of the flavour and null for setName, and name the recipe '<set name> (<flavour name>)'. Save the base before its flavours. A baseRecipeId of null takes the recipe out of its set. Write the steps of a set in the method of its base: a step for one flavour gives the recipeId of that flavour as its flavour, and a step for all flavours gives null. " +
    "A step can give minutes, how long it takes, and waiting: true for a step that needs no hands (a rest, an oven, a chill), false for work by hand. The page draws the preparation timeline of a recipe from them, with the steps of its parts first. Give null for both when the time is not known. " +
    "Say what you will change before you save, unless the person gave the exact change. A save moves no stock and no money. Earlier production keeps its revision, and new production can use this one.",
  input: Type.Unsafe<Readonly<{ recipeId: string | null }>>({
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
  outcome: Type.Object(
    {
      recipeId: Type.String({ pattern: RECIPE_ID_PATTERN }),
      revision: Type.Integer({ minimum: 1 }),
    },
    { additionalProperties: false },
  ),
  check: (input) => {
    try {
      parseRecipeSave(input);
      return null;
    } catch {
      return "recipe_invalid";
    }
  },
  refusals: {
    recipe_changed: {
      status: 409,
      words: {
        en: "That recipe changed after you read it, so this save would lose the other change.",
        ja: "読み込み後にレシピが変更されました。このまま保存するとほかの変更が失われます。",
      },
      agent: "Call recipe_read, and tell the person what changed.",
    },
    recipe_busy: {
      status: 409,
      words: {
        en: "The shop was busy, and the recipe was not saved. Try again.",
        ja: "ほかの処理と重なり、レシピを保存できませんでした。もう一度お試しください。",
      },
      agent: "Call the tool one more time.",
    },
    recipe_invalid: {
      status: 422,
      words: {
        en: "The recipe is not complete or not valid.",
        ja: "レシピの内容に不足または誤りがあります。",
      },
      agent:
        "Give recipeId and expectedRecipeRevision from recipe_read to edit, or null for both to add. Check the items, the quantities and the steps.",
    },
    recipe_refused: {
      status: 422,
      words: {
        en: "The shop refused this recipe.",
        ja: "このレシピは保存できません。",
      },
      agent: "Correct the field that the detail names.",
    },
  },
  subject: ({ recipeId }, outcome) => ({
    type: "recipe",
    id: outcome?.recipeId ?? recipeId,
  }),
  authority: {
    capability: CAPABILITY_KEYS.commerceRecipeSave,
    role: "operator",
    readRole: "operator",
  },
  // The name and the steps are text that each member reads.
  content: {
    scope: "kitchen:recipes",
    reaches: "organisation",
    readers: "every_member",
  },
  // An ingredient is a fact of food safety.
  level: 2,
  repeat: "key",
  undo: { kind: "final" },
  readBack: "recipe_read",
  card: recipeCard,
  say: {
    en: ({ revision }) =>
      revision === 1
        ? "The recipe is saved."
        : "The new version of the recipe is saved.",
    ja: ({ revision }) =>
      revision === 1
        ? "レシピを保存しました。"
        : "レシピの新しい版を保存しました。",
  },
  run: async (
    context: OperationContext<Env>,
    input,
  ): Promise<OperationRun<SavedRecipe, SaveRefusal>> => {
    const { env, scope, actor, key } = context;
    const merchant = await operationMerchant(context);
    if (merchant === null) return { kind: "unavailable" };
    const draft = parseRecipeSave(input);
    const saved = await saveRecipeDraft(
      merchant,
      {
        ...draft,
        // The id of a new recipe comes from the call, so a repeat finds it.
        recipeId:
          draft.recipeId ?? `recipe_${(await sha256Hex(key)).slice(0, 32)}`,
      },
      key,
    );
    if (saved.ok) {
      // The open Recipes and Costs pages hear of the revision.
      await Promise.all([
        recipeRevisionsSaved(env, scope, [saved.recipeId], actor.member.userId),
        queueCommerceFeed(env, {
          organisationId: scope.organisationId,
          integrationAccountId: merchant.integrationAccountId,
        }),
      ]).catch((error: unknown) => {
        traceWarn("recipe.save_notice_failed", {
          requestId: newRequestId(),
          error: errorMessage(error),
        });
      });
      return {
        kind: "done",
        outcome: { recipeId: saved.recipeId, revision: saved.revision },
      };
    }
    switch (saved.code) {
      case "commerce_unavailable":
        return { kind: "unavailable" };
      case "commerce_unconfirmed":
        throw new Error("Commerce did not confirm a recipe save");
      case "recipe_invalid":
        return {
          kind: "refused",
          code: saved.code,
          detail: { reason: saved.detail },
        };
      case "recipe_refused":
        return {
          kind: "refused",
          code: saved.code,
          detail: { reason: saved.detail, field: saved.field },
        };
      default:
        return { kind: "refused", code: saved.code };
    }
  },
});

/** What the save changes in the recipe of today. */
async function recipeCard(
  context: OperationCardContext<Env>,
  input: unknown,
): Promise<OperationCard<"recipe_changed">> {
  const draft = parseRecipeSave(input);
  const merchant = await operationMerchant(context);
  const snapshot = await merchant?.client.readStockSnapshot(
    merchant.merchantId,
  );
  if (snapshot?.ok !== true) throw new Error("Commerce gave no recipes");
  const { recipes, items } = recipeCollectionOf(snapshot.value);
  const current = recipes.find((recipe) => recipe.recipeId === draft.recipeId);
  if ((current?.revision ?? null) !== draft.expectedRecipeRevision)
    return {
      kind: "refused",
      code: "recipe_changed",
      detail: { revision: current?.revision ?? null },
    };
  const itemText = (line: RecipeDraft["inputs"][number] | undefined) =>
    line === undefined
      ? null
      : `${items.find((item) => item.id === line.inventoryItemId)?.name ?? line.inventoryItemId} ${quantityWithUnit(line.quantity)}`;
  const lineOf = (lines: RecipeDraft["inputs"] | undefined, itemId: string) =>
    lines?.find((line) => line.inventoryItemId === itemId);
  const itemIds = new Set(
    [...(current?.inputs ?? []), ...draft.inputs].map(
      (line) => line.inventoryItemId,
    ),
  );
  /** The names and the steps are text, so only the card shows them. */
  const written = (
    label: OperationFact["label"],
    before: string | null,
    after: string | null,
  ): readonly OperationFact[] =>
    before === after ? [] : [{ label, before, after, written: true }];
  const facts: readonly OperationFact[] = [
    {
      label: { en: "Recipe", ja: "レシピ" },
      before: current?.name ?? null,
      after: draft.name,
      written: true,
    },
    {
      label: { en: "Version", ja: "版" },
      before: current === undefined ? null : `#${String(current.revision)}`,
      after: `#${String((draft.expectedRecipeRevision ?? 0) + 1)}`,
    },
    ...[...itemIds].flatMap((itemId) =>
      written(
        { en: "Ingredient", ja: "材料" },
        itemText(lineOf(current?.inputs, itemId)),
        itemText(lineOf(draft.inputs, itemId)),
      ),
    ),
    ...written(
      { en: "Makes", ja: "できあがり" },
      yieldText(current?.output),
      yieldText(draft.output),
    ),
    ...(draft.method === undefined
      ? []
      : written(
          { en: "Steps", ja: "手順" },
          stepsText(current?.method),
          stepsText(draft.method),
        )),
    ...(draft.flavour === undefined
      ? []
      : written(
          { en: "Flavour", ja: "味" },
          current?.flavour?.name ?? null,
          draft.flavour?.name ?? null,
        )),
  ];
  return { kind: "card", facts };
}

function yieldText(output: RecipeDraft["output"] | undefined): string | null {
  return output?.kind === "stocked"
    ? quantityWithUnit(output.yieldQuantity)
    : null;
}

function stepsText(method: RecipeDraft["method"]): string | null {
  return method === undefined || method.length === 0
    ? null
    : method
        .map((step, index) =>
          [`${String(index + 1)}. ${step.text}`, step.detail]
            .filter((part) => part !== undefined)
            .join(" · "),
        )
        .join("\n");
}

function parseRecipeSave(input: unknown): RecipeSaveInput {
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
    throw new TypeError("recipe.save arguments are invalid");
  }
  const { recipeId, expectedRecipeRevision } = input;
  // An id with no revision adds a recipe with that id: the page names it.
  if (recipeId === null && expectedRecipeRevision !== null)
    throw new TypeError("recipe.save names a revision of no recipe");
  const inputs = input.inputs.map((line: unknown) => {
    const quantity = isRecord(line) ? parseRecipeQuantity(line.quantity) : null;
    if (
      !isRecord(line) ||
      !hasExactKeys(line, ["inventoryItemId", "quantity"]) ||
      typeof line.inventoryItemId !== "string" ||
      line.inventoryItemId.length === 0 ||
      quantity === null
    ) {
      throw new TypeError("recipe.save inputs are invalid");
    }
    return { inventoryItemId: line.inventoryItemId, quantity };
  });
  return {
    recipeId: typeof recipeId === "string" ? recipeId : null,
    expectedRecipeRevision:
      expectedRecipeRevision === null ? null : Number(expectedRecipeRevision),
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
    throw new TypeError("recipe.save flavour is invalid");
  }
  if (flavour.baseRecipeId === null) return null;
  const name = flavour.name?.trim() ?? "";
  const setName = flavour.setName?.trim() ?? "";
  if (name === "")
    throw new TypeError(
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
    throw new TypeError("recipe.save method is invalid");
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
      throw new TypeError("recipe.save method is invalid");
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
    throw new TypeError("recipe.save output is invalid");
  }
  if (output.kind === "immediate") {
    if (output.inventoryItemId !== null || output.yieldQuantity !== null) {
      throw new TypeError(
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
    throw new TypeError(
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
