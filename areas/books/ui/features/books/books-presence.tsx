import React from "react";
import {
  BOOKS_NEW_ENTRY,
  BOOKS_ROOM_SPEC,
  type BooksRoomEvent,
  type BooksSelection,
} from "@kiji-kinetics/area-books-contract/ui/books-room";
import { createPresenceProtocol } from "@kiji-kinetics/collaboration";
import { ChangedFrames } from "@kiji-kinetics/collaboration/portal/changed-frames";
import { participantColor } from "@kiji-kinetics/collaboration/portal/participant-colors";
import {
  selfUserId,
  type SheetCellMark,
} from "@kiji-kinetics/collaboration/portal/sheet-presence";
import {
  sheetRoomPresence,
  SheetRoomLayer,
  SheetRoomPeople,
  useSheetRoom,
  type SheetRoom,
} from "@kiji-kinetics/collaboration/portal/sheet-room";
import { defineMessages } from "@kiji-kinetics/std/language";
import { useMessages } from "@kiji-kinetics/ui/language";

import { monthWords } from "./books-format";

/*
 * The other people on the Books page (Plan 111): their chips, their pointers,
 * the cells that they selected and the entries that they edit, and a read of
 * the month when the books changed. The room carries no content of the books:
 * a cell key names an entry, a line and a column.
 */

const MESSAGES = defineMessages({
  en: {
    region: "People in the books",
    edits: (name: string) => `${name} edits this entry`,
    newEntry: "new entry",
    place: (month: string, sheet: string) => `${month}, ${sheet}`,
    ledgerOf: (sheet: string, account: string) =>
      `${sheet}, ledger of ${account}`,
    statementOf: (sheet: string, account: string) =>
      `${sheet}, statement of ${account}`,
    changedBy: (name: string) =>
      `${name} changed this entry. The page shows it now; your changes stay in the row.`,
  },
  ja: {
    region: "帳簿を開いている人",
    edits: (name: string) => `${name}さんがこの仕訳を編集しています`,
    newEntry: "新しい仕訳",
    place: (month: string, sheet: string) => `${month}・${sheet}`,
    ledgerOf: (sheet: string, account: string) => `${sheet}・${account}の元帳`,
    statementOf: (sheet: string, account: string) =>
      `${sheet}・${account}の明細`,
    changedBy: (name: string) =>
      `${name}さんがこの仕訳を変更しました。最新の内容を表示しています。入力した変更はこの行に残っています。`,
  },
});

const BOOKS_ROOM_PROTOCOL = createPresenceProtocol<
  BooksSelection,
  BooksRoomEvent
>(BOOKS_ROOM_SPEC);

/** The longest `sheet` that the room takes (`BOOKS_ROOM_SPEC`). */
const SHEET_LIMIT = 64;

/**
 * The `sheet` of a place: the month, the sheet and the account whose ledger
 * or statement is open (`2026-12/journal`, `2026-12/accounts/cash`,
 * `2026-12/close/bank-1`). An account code that makes the text too long
 * stays out: the place is then the sheet with no ledger or statement.
 */
function sheetOf(place: BooksPlace): string {
  const sheet = `${place.month}/${place.sheet}`;
  const withAccount = `${sheet}/${place.account}`;
  return place.account === null || withAccount.length > SHEET_LIMIT
    ? sheet
    : withAccount;
}

/** The place of a selection's `sheet`. */
function placeOf(selection: BooksSelection): BooksPlace {
  const [month = "", sheet = "", account = ""] = selection.sheet.split("/");
  return { month, sheet, account: account === "" ? null : account };
}

/** The row of a cell key, as `editing` names it: `entry:<id>`, `draft:<id>`. */
function rowOfKey(cellKey: string): string | null {
  const [kind, id] = cellKey.split(":");
  return (kind === "entry" || kind === "draft") && id !== undefined
    ? `${kind}:${id}`
    : null;
}

/**
 * A month, a sheet and the account of an open ledger (the Accounts sheet) or
 * of open statement lines (the Close sheet).
 */
export type BooksPlace = Readonly<{
  month: string;
  sheet: string;
  account: string | null;
}>;

export type BooksRoom = SheetRoom<BooksSelection> &
  Readonly<{
    place: BooksPlace;
    /** The page reads the month itself: the frames so far need no read. */
    settle(): void;
    /** The name of the last other person who edited `row`, or null. */
    lastEditor(row: string): string | null;
  }>;

/**
 * The page's place in the Books room. `editing` is the row that the person
 * types in: `entry:<id>` for an entry, `"new"` for a new entry, or null; a
 * focused row that waits counts too once the person typed in it
 * (`typedRows`): a click alone edits nothing, so the other people neither
 * see "edits this entry" nor blame the person for a change of that row. `read` reads the books again, and the
 * month when `month` is true. `go` shows a month, a sheet and a ledger or
 * a statement, for a jump to another person and a follow.
 */
export function useBooksRoom(
  input: Readonly<{
    organisationId: string;
    surface: React.RefObject<HTMLElement | null>;
    place: BooksPlace;
    editing: string | null;
    /** The rows that wait and that the person typed in: `draft:<id>`. */
    typedRows: ReadonlySet<string>;
    read: (month: boolean) => void;
    go: (place: BooksPlace) => void;
  }>,
): BooksRoom {
  const latest = React.useRef(input);
  latest.current = input;
  const editors = React.useRef(new Map<string, string>());
  // A frame marks the read when it names the month on the page.
  const [frames] = React.useState(
    () => new ChangedFrames((month) => latest.current.read(month)),
  );
  const settle = React.useCallback(() => frames.settle(), [frames]);
  React.useEffect(() => settle, [settle]);
  // A change of a month changes the balances of each later month too: a
  // page reads its month after a change of that month or of an earlier one.
  const changed = (month: string | null) =>
    frames.note(month === null || month <= latest.current.place.month);

  const room = useSheetRoom<BooksSelection, BooksRoomEvent>({
    path: `/v1/control/organisations/${encodeURIComponent(input.organisationId)}/books/socket`,
    protocol: BOOKS_ROOM_PROTOCOL,
    surface: input.surface,
    selection: (cellKey) => {
      const { place, editing, typedRows } = latest.current;
      const focusedRow = cellKey === null ? null : rowOfKey(cellKey);
      return {
        sheet: sheetOf(place),
        cellKey,
        editing:
          editing ??
          (focusedRow !== null && typedRows.has(focusedRow)
            ? focusedRow
            : null),
      };
    },
    // A signal that did not arrive while the socket was closed leaves no
    // page old: each open after the first reads the books once.
    joined: (count) => {
      if (count > 1) latest.current.read(true);
    },
    event: (event) => changed(event.month),
    go: (selection) => latest.current.go(placeOf(selection)),
  });

  // The last other person who edited each row, for a save that the engine
  // refuses because that person changed the entry first.
  const self = selfUserId(room.state.participants);
  for (const participant of room.state.participants) {
    const row = participant.selection?.editing;
    if (participant.userId !== self && row != null && row !== BOOKS_NEW_ENTRY)
      editors.current.set(row, participant.displayName);
  }

  return {
    ...room,
    place: input.place,
    settle,
    lastEditor: (row) => editors.current.get(row) ?? null,
  };
}

/** The text of a refusal because another person changed the row first. */
export function useChangedByText(): (name: string) => string {
  return useMessages(MESSAGES).changedBy;
}

/** The chips of the people in the room, for the heading of the page. */
export function BooksPeople(
  props: Readonly<{
    room: BooksRoom;
    sheetLabel: (sheet: string) => string;
    accountLabel: (code: string) => string;
    statementLabel: (code: string) => string;
  }>,
): React.ReactNode {
  const text = useMessages(MESSAGES);
  return (
    <SheetRoomPeople
      room={props.room}
      label={text.region}
      placeLabel={(selection) => {
        const place = placeOf(selection);
        const sheet = props.sheetLabel(place.sheet);
        const words = text.place(
          monthWords(place.month),
          place.account === null
            ? sheet
            : place.sheet === "close"
              ? text.statementOf(sheet, props.statementLabel(place.account))
              : text.ledgerOf(sheet, props.accountLabel(place.account)),
        );
        return selection.editing === BOOKS_NEW_ENTRY
          ? `${words} (${text.newEntry})`
          : words;
      }}
    />
  );
}

/**
 * The pointers and the marks of the other people on the sheet that this page
 * shows, and a mark around each entry that another person edits. Its parent
 * is the surface of the room.
 */
export function BooksPresenceLayer(
  props: Readonly<{ room: BooksRoom }>,
): React.ReactNode {
  const text = useMessages(MESSAGES);
  const { room } = props;
  const { participants } = room.state;
  const colors = sheetRoomPresence(room).colorBySession;
  const self = selfUserId(participants);
  const marks: SheetCellMark[] = [];
  for (const participant of participants) {
    const row = participant.selection?.editing;
    if (participant.userId === self || row == null || row === BOOKS_NEW_ENTRY)
      continue;
    marks.push({
      id: `edit:${participant.sessionId}`,
      key: `${row}:`,
      group: true,
      color: participantColor(colors, participant.sessionId),
      label: text.edits(participant.displayName),
    });
  }
  return (
    <SheetRoomLayer room={room} sheet={sheetOf(room.place)} marks={marks} />
  );
}
