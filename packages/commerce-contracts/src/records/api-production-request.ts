import { Type, type Static } from "typebox";
import { OpenObject, SafeInteger } from "@kiji-kinetics/contract-schema";
import { quantitySchema } from "./commerce-records.ts";

const productionRequestFieldsSchema = OpenObject({
  status: Type.Readonly(
    Type.Union([
      Type.Literal("requested"),
      Type.Literal("accepted"),
      Type.Literal("scheduled"),
      Type.Literal("completed"),
    ]),
  ),
  recipeId: Type.Readonly(Type.String()),
  recipeRevision: Type.Readonly(SafeInteger),
  locationId: Type.Readonly(Type.String()),
  quantity: Type.Readonly(quantitySchema),
  neededBy: Type.Readonly(Type.String()),
});
export type ProductionRequestFields = Static<
  typeof productionRequestFieldsSchema
>;
