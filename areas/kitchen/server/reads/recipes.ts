import { openMemberMerchant } from "@kiji-kinetics/area-commerce-contract/server/merchant-control";
import { RECIPE_FLAVOUR_LIMITS } from "@kiji-kinetics/commerce-contracts/records/recipe-flavour";
import { RECIPE_METHOD_LIMITS } from "@kiji-kinetics/commerce-contracts/records/recipe-method";
import type { Env } from "@kiji-kinetics/kernel/env";
import {
  boundedList,
  CODE_WORD,
  defineRead,
  oneOf,
  orNull,
  RECORD_ID,
  writtenText,
  type ReadContext,
} from "@kiji-kinetics/operations/read";
import { readerOf } from "@kiji-kinetics/operations/read-member";
import { Type } from "typebox";
import { recipeCollectionOf } from "../recipe-commands";

const RECIPES = 500;
const ITEMS = 1_000;
/** The most ingredients that a save takes. */
const INPUTS = 100;

const UNIT = oneOf(["each", "gram", "kilogram", "milliliter", "liter"]);
/** The value is amount / 10^scale. */
const QUANTITY = Type.Object({
  amount: Type.Integer(),
  scale: Type.Integer(),
  unit: UNIT,
});

/** The recipes of the shop, as the Recipes page lists them. */
export const recipeRead = defineRead({
  id: "recipe.read",
  title: { en: "Recipes", ja: "レシピ" },
  description:
    "Read the shop's recipes, as staff see them on the Recipes page: each recipe's recipeId, latest revision, name, ingredients, output and method (the steps that a person follows, in order), and the stock items that a recipe can use with their ids and base units. An ingredient can be the output item of another recipe: a part. In the text of a step, @{inventoryItemId} names an ingredient of the recipe. A step can have minutes, and waiting: true for a step that needs no hands. " +
    "A recipe can be one flavour of a set: flavour gives the recipeId of the base of the set (baseRecipeId), the name of the flavour and, on the base, the name of the set. The page shows a set as one recipe with a column for each flavour. The method of a set is on its base: a step with a flavour (a recipeId) is for that flavour only.",
  sousChefNote: "recipe_save changes a recipe.",
  words: {
    en: "recipe, ingredients, how do we make, grams of flour, method, formula, which recipes use butter, flavours of a product, yield of a batch, allergen ingredients, dough quantities, how much sugar goes into it, how much butter goes in, what is in it",
    ja: "レシピ、材料、作り方、配合、小麦粉は何グラム、バターを使うレシピ、味の種類、出来上がりの数、分量、手順、砂糖は何グラム入れますか、何が入っていますか",
  },
  role: "viewer",
  readers: "page_roles",
  outsideApps: "may_read",
  input: Type.Object({}, { additionalProperties: false }),
  subject: () => ({ type: "recipes", id: null }),
  view: Type.Object({
    ...boundedList(
      "recipes",
      Type.Object({
        recipeId: RECORD_ID,
        revision: Type.Integer(),
        name: writtenText("member", 200),
        ...boundedList(
          "inputs",
          Type.Object({ inventoryItemId: RECORD_ID, quantity: QUANTITY }),
          INPUTS,
        ),
        output: Type.Union([
          Type.Object({ kind: Type.Literal("immediate") }),
          Type.Object({
            kind: Type.Literal("stocked"),
            inventoryItemId: RECORD_ID,
            yieldQuantity: QUANTITY,
          }),
        ]),
        method: Type.Array(
          Type.Object({
            text: writtenText("member", RECIPE_METHOD_LIMITS.text),
            detail: orNull(writtenText("member", RECIPE_METHOD_LIMITS.detail)),
            flavour: orNull(RECORD_ID),
            minutes: orNull(Type.Integer()),
            waiting: orNull(Type.Boolean()),
          }),
          { maxItems: RECIPE_METHOD_LIMITS.steps },
        ),
        flavour: orNull(
          Type.Object({
            baseRecipeId: RECORD_ID,
            name: writtenText("member", RECIPE_FLAVOUR_LIMITS.name),
            setName: orNull(
              writtenText("member", RECIPE_FLAVOUR_LIMITS.setName),
            ),
          }),
        ),
        state: CODE_WORD,
      }),
      RECIPES,
    ),
    /** The stock items that a recipe can use. */
    items: Type.Array(
      Type.Object({
        id: RECORD_ID,
        name: writtenText("member", 200),
        baseUnit: UNIT,
        lifecycle: oneOf(["active", "inactive"]),
      }),
      { maxItems: ITEMS },
    ),
  }),
  run: async (context: ReadContext<Env>) => {
    const merchant = await openMemberMerchant(context.env, readerOf(context));
    if (!merchant.ok) return { kind: "unavailable" };
    const snapshot = await merchant.value.client.readStockSnapshot(
      merchant.value.merchantId,
    );
    if (!snapshot.ok) return { kind: "unavailable" };
    const { recipes, items } = recipeCollectionOf(snapshot.value);
    return {
      kind: "found",
      view: {
        recipes: recipes.map((recipe) => ({
          recipeId: recipe.recipeId,
          revision: recipe.revision,
          name: recipe.name,
          inputs: recipe.inputs.map(({ inventoryItemId, quantity }) => ({
            inventoryItemId,
            quantity,
          })),
          output: recipe.output,
          method: (recipe.method ?? []).map((step) => ({
            text: step.text,
            detail: step.detail ?? null,
            flavour: step.flavour ?? null,
            minutes: step.minutes ?? null,
            waiting: step.waiting ?? null,
          })),
          flavour:
            recipe.flavour === undefined
              ? null
              : {
                  baseRecipeId: recipe.flavour.baseRecipeId,
                  name: recipe.flavour.name,
                  setName: recipe.flavour.setName ?? null,
                },
          state: recipe.lifecycle.state,
          more: false,
        })),
        items: [...items],
        more: false,
      },
    };
  },
});
