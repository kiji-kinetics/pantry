import { isRecord } from "@kiji-kinetics/std";

/**
 * The room of the Recipes page (Plan 111): the people who have the recipes
 * open, their pointers and the cell that each selected, and a signal when a
 * recipe has a new revision. The room stores nothing and carries no quantity
 * and no name: a cell key names a recipe, a line and a column, and a page
 * reads the recipes through its checked routes. The draft of each person
 * stays the person's own.
 */

/**
 * Where a person is on the Recipes page. `sheet` is the row whose sheet is
 * open: a recipe, or the base recipe of a set of flavours. `cellKey` is the
 * `data-sheet-key` of the selected cell, or null.
 */
export type RecipeSheetSelection = Readonly<{
  sheet: string;
  cellKey: string | null;
}>;

/**
 * A recipe has a new revision. `by` is the person who saved it, or for whom
 * an agent saved it, or null when nobody is known.
 */
export type RecipeSheetEvent = Readonly<{
  kind: "changed";
  recipeId: string;
  by: string | null;
}>;

function isShortText(value: unknown, limit: number): value is string {
  return typeof value === "string" && value.length > 0 && value.length <= limit;
}

function isRecipeSheetSelection(
  value: unknown,
): value is RecipeSheetSelection | null {
  return (
    value === null ||
    (isRecord(value) &&
      Object.keys(value).length === 2 &&
      isShortText(value.sheet, 128) &&
      (value.cellKey === null || isShortText(value.cellKey, 256)))
  );
}

export const RECIPE_SHEET_FRAME_LIMIT = 64 * 1024;

/**
 * The protocol of the room, for `createPresenceProtocol` of the
 * collaboration module: the server and the page each build it from this.
 */
export const RECIPE_SHEET_ROOM_SPEC = {
  protocol: "recipe_sheet_room.v1",
  frameLimit: RECIPE_SHEET_FRAME_LIMIT,
  isSelection: isRecipeSheetSelection,
  events: {
    changed: {
      fields: ["recipeId", "by"],
      isValid: (raw: Readonly<Record<string, unknown>>) =>
        isShortText(raw.recipeId, 128) &&
        (raw.by === null || isShortText(raw.by, 128)),
    },
  },
} as const;
