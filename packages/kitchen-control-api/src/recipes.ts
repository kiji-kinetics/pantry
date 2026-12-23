import { Type, type Static } from "typebox";
import { recordParser, PositiveInteger } from "@kiji-kinetics/contract-schema";
import {
  recipeRevisionInputSchema,
  recipeRevisionResourceSchema,
} from "@kiji-kinetics/commerce-contracts/records/api-food-service";

const text = Type.String({ minLength: 1 });
const revision = PositiveInteger;
const itemSchema = Type.Object({
  id: text,
  name: text,
  baseUnit: Type.Union([
    Type.Literal("each"),
    Type.Literal("gram"),
    Type.Literal("kilogram"),
    Type.Literal("milliliter"),
    Type.Literal("liter"),
  ]),
  lifecycle: Type.Union([Type.Literal("active"), Type.Literal("inactive")]),
});
const collectionSchema = Type.Object({
  ok: Type.Literal(true),
  merchantRevision: revision,
  recipes: Type.Array(recipeRevisionResourceSchema),
  items: Type.Array(itemSchema),
});
const writeSchema = Type.Union([
  Type.Object({
    kind: Type.Literal("create"),
    merchantRevision: revision,
    requestedAt: Type.String({ minLength: 1 }),
    expectedRecipeRevision: Type.Optional(Type.Never()),
    recipe: recipeRevisionInputSchema,
  }),
  Type.Object({
    kind: Type.Literal("edit"),
    merchantRevision: revision,
    requestedAt: Type.String({ minLength: 1 }),
    expectedRecipeRevision: revision,
    recipe: recipeRevisionInputSchema,
  }),
]);
export type RecipeCollection = Static<typeof collectionSchema>;
export type RecipeWrite = Static<typeof writeSchema>;
export type RecipeItem = RecipeCollection["items"][number];

const decodeCollection = recordParser(collectionSchema);
const decodeWrite = recordParser(writeSchema);

export function parseRecipeCollection(value: unknown): RecipeCollection {
  const result = decodeCollection(value);
  if (!result.ok) throw new Error("Recipes could not be read.");
  return result.value;
}

/**
 * The input of the operation `recipe.save` for this write. The operation takes
 * each field: a `method` or a `flavour` of null keeps what the recipe has, an
 * empty method removes the steps, and a base of null leaves the set.
 */
export function recipeSaveInput({
  expectedRecipeRevision,
  recipe,
}: Pick<RecipeWrite, "expectedRecipeRevision" | "recipe">) {
  const { recipeId, name, inputs, output, method, flavour } = recipe;
  return {
    recipeId,
    expectedRecipeRevision: expectedRecipeRevision ?? null,
    name,
    inputs,
    output:
      output.kind === "immediate"
        ? { kind: output.kind, inventoryItemId: null, yieldQuantity: null }
        : output,
    method:
      method?.map((step) => ({
        text: step.text,
        detail: step.detail ?? null,
        flavour: step.flavour ?? null,
        minutes: step.minutes ?? null,
        waiting: step.waiting ?? null,
      })) ?? null,
    flavour:
      flavour === undefined
        ? null
        : {
            baseRecipeId: flavour?.baseRecipeId ?? null,
            name: flavour?.name ?? null,
            setName: flavour?.setName ?? null,
          },
  };
}

export function parseRecipeWrite(value: unknown): RecipeWrite {
  const result = decodeWrite(value);
  if (!result.ok) throw new Error("The recipe is invalid.");
  if (!Number.isFinite(Date.parse(result.value.requestedAt)))
    throw new Error("The recipe save time is invalid.");
  const recipe = result.value.recipe;
  const ids = new Set<string>();
  if (recipe.inputs.length === 0)
    throw new Error("Add at least one ingredient.");
  for (const input of recipe.inputs) {
    if (ids.has(input.inventoryItemId))
      throw new Error("Choose each ingredient only once.");
    if (input.quantity.amount <= 0)
      throw new Error("Enter a positive ingredient quantity.");
    ids.add(input.inventoryItemId);
  }
  if (
    recipe.output.kind === "stocked" &&
    recipe.output.yieldQuantity.amount <= 0
  )
    throw new Error("Enter a positive batch yield.");
  if (
    recipe.output.kind === "stocked" &&
    ids.has(recipe.output.inventoryItemId)
  )
    throw new Error("A recipe cannot use its own output as an ingredient.");
  return result.value;
}
