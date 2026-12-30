import { isBoundedText, isRecord } from "@kiji-kinetics/std";

export type RecipeSheetSelection = Readonly<{
  sheet: string;
  cellKey: string | null;
}>;

export type RecipeSheetEvent = Readonly<{
  kind: "changed";
  recipeId: string;
  by: string | null;
}>;

function isRecipeSheetSelection(
  value: unknown,
): value is RecipeSheetSelection | null {
  return (
    value === null ||
    (isRecord(value) &&
      Object.keys(value).length === 2 &&
      isBoundedText(value.sheet, 128) &&
      (value.cellKey === null || isBoundedText(value.cellKey, 256)))
  );
}

export const RECIPE_SHEET_FRAME_LIMIT = 64 * 1024;

export const RECIPE_SHEET_ROOM_SPEC = {
  protocol: "recipe_sheet_room.v1",
  frameLimit: RECIPE_SHEET_FRAME_LIMIT,
  isSelection: isRecipeSheetSelection,
  events: {
    changed: {
      fields: ["recipeId", "by"],
      isValid: (raw: Readonly<Record<string, unknown>>) =>
        isBoundedText(raw.recipeId, 128) &&
        (raw.by === null || isBoundedText(raw.by, 128)),
    },
  },
} as const;
