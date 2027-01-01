import { Type, type Static } from "typebox";
import { Value } from "typebox/value";

export const KITCHEN_SCREEN_ADDRESS = "/kitchen";

const kitchenScreensViewSchema = Type.Object({
  mayManage: Type.Boolean(),
  screens: Type.Array(
    Type.Object({
      screenId: Type.String({ minLength: 1 }),
      name: Type.String({ minLength: 1 }),
      pairedBy: Type.String(),
      pairedAt: Type.String(),
      signedInUntil: Type.String(),
    }),
  ),
});

export type KitchenScreensView = Static<typeof kitchenScreensViewSchema>;

export function parseKitchenScreensView(raw: unknown): KitchenScreensView {
  if (!Value.Check(kitchenScreensViewSchema, raw))
    throw new Error("The kitchen screens are unavailable.");
  return raw;
}
