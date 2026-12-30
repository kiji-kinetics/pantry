import { isBoundedText, isRecord } from "@kiji-kinetics/std";

export type BooksSelection = Readonly<{
  sheet: string;
  cellKey: string | null;
  editing: string | null;
}>;

export type BooksRoomEvent = Readonly<{
  kind: "changed";
  month: string | null;
}>;

export const BOOKS_NEW_ENTRY = "new";

const MONTH = /^[0-9]{4}-(0[1-9]|1[0-2])$/u;

function isBooksSelection(value: unknown): value is BooksSelection | null {
  return (
    value === null ||
    (isRecord(value) &&
      Object.keys(value).length === 3 &&
      isBoundedText(value.sheet, 64) &&
      (value.cellKey === null || isBoundedText(value.cellKey, 256)) &&
      (value.editing === null || isBoundedText(value.editing, 128)))
  );
}

export const BOOKS_ROOM_FRAME_LIMIT = 64 * 1024;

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
