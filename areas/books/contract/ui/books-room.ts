import { isRecord } from "@kiji-kinetics/std";

/**
 * The room of the Books page (Plan 111): the people who have the books open,
 * their pointers and the cell that each selected, and a signal when the books
 * changed. Only an admin and the owner join. The room stores nothing and
 * carries no amount, no payee and no memo: a cell key names an entry, a line
 * and a column, and a page reads the books through its checked routes.
 */

/**
 * Where a person is on the Books page. `sheet` is the month and the sheet
 * (`2026-12/journal`). `cellKey` is the `data-sheet-key` of the selected
 * cell, or null. `editing` is the entry or the row that waits that the person
 * edits now, `"new"` for a new entry that is not posted, or null.
 */
export type BooksSelection = Readonly<{
  sheet: string;
  cellKey: string | null;
  editing: string | null;
}>;

/** The books changed: the month, or null when any month may have changed. */
export type BooksRoomEvent = Readonly<{
  kind: "changed";
  month: string | null;
}>;

/** The value of `editing` for a new entry that is not posted. */
export const BOOKS_NEW_ENTRY = "new";

const MONTH = /^[0-9]{4}-(0[1-9]|1[0-2])$/u;

function isShortText(value: unknown, limit: number): value is string {
  return typeof value === "string" && value.length > 0 && value.length <= limit;
}

function isBooksSelection(value: unknown): value is BooksSelection | null {
  return (
    value === null ||
    (isRecord(value) &&
      Object.keys(value).length === 3 &&
      isShortText(value.sheet, 64) &&
      (value.cellKey === null || isShortText(value.cellKey, 256)) &&
      (value.editing === null || isShortText(value.editing, 128)))
  );
}

export const BOOKS_ROOM_FRAME_LIMIT = 64 * 1024;

/**
 * The protocol of the room, for `createPresenceProtocol` of the
 * collaboration module: the server and the page each build it from this.
 */
export const BOOKS_ROOM_SPEC = {
  protocol: "books_room.v1",
  frameLimit: BOOKS_ROOM_FRAME_LIMIT,
  isSelection: isBooksSelection,
  events: {
    changed: {
      fields: ["month"],
      isValid: (raw: Readonly<Record<string, unknown>>) =>
        raw.month === null ||
        (typeof raw.month === "string" && MONTH.test(raw.month)),
    },
  },
} as const;
