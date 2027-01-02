import { literalUnion } from "@kiji-kinetics/contract-schema";
import { Type, type Static } from "typebox";
import { Value } from "typebox/value";

const quantity = Type.String({ pattern: "^[0-9]+([.][0-9]+)?$" });

const planIngredientsSchema = Type.Object({
  checked: Type.Integer({ minimum: 0 }),
  countedAll: Type.Boolean(),
  short: Type.Array(
    Type.Object({
      inventoryItemId: Type.String({ minLength: 1 }),
      item: Type.String(),
      unit: literalUnion([
        "each",
        "gram",
        "kilogram",
        "milliliter",
        "liter",
      ] as const),
      needed: quantity,
      inStock: Type.Union([quantity, Type.Null()]),
      missing: quantity,
    }),
  ),
  more: Type.Boolean(),
});

const planViewSchema = Type.Object({
  ingredients: Type.Union([planIngredientsSchema, Type.Null()]),
});

export type PlanIngredientsView = Static<typeof planIngredientsSchema>;

export function parsePlanIngredients(raw: unknown): PlanIngredientsView {
  if (!Value.Check(planViewSchema, raw) || raw.ingredients === null)
    throw new Error("The ingredients of the plan are unavailable.");
  return raw.ingredients;
}
