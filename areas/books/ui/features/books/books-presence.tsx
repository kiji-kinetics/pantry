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

const SHEET_LIMIT = 64;

function sheetOf(place: BooksPlace): string {
  const sheet = `${place.month}/${place.sheet}`;
  const withAccount = `${sheet}/${place.account}`;
  return place.account === null || withAccount.length > SHEET_LIMIT
    ? sheet
    : withAccount;
}

function placeOf(selection: BooksSelection): BooksPlace {
  const [month = "", sheet = "", account = ""] = selection.sheet.split("/");
  return { month, sheet, account: account === "" ? null : account };
}

function rowOfKey(cellKey: string): string | null {
  const [kind, id] = cellKey.split(":");
  return (kind === "entry" || kind === "draft") && id !== undefined
    ? `${kind}:${id}`
    : null;
}

export type BooksPlace = Readonly<{
  month: string;
  sheet: string;
  account: string | null;
}>;

export type BooksRoom = SheetRoom<BooksSelection> &
  Readonly<{
    place: BooksPlace;
    settle(): void;
    lastEditor(row: string): string | null;
  }>;

export function useBooksRoom(
  input: Readonly<{
    organisationId: string;
    surface: React.RefObject<HTMLElement | null>;
    place: BooksPlace;
    editing: string | null;
    typedRows: ReadonlySet<string>;
    read: (month: boolean) => void;
    go: (place: BooksPlace) => void;
  }>,
): BooksRoom {
  const latest = React.useRef(input);
  latest.current = input;
  const editors = React.useRef(new Map<string, string>());
  const [frames] = React.useState(
    () => new ChangedFrames((month) => latest.current.read(month)),
  );
  const settle = React.useCallback(() => frames.settle(), [frames]);
  React.useEffect(() => settle, [settle]);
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
    joined: (count) => {
      if (count > 1) latest.current.read(true);
    },
    event: (event) => changed(event.month),
    go: (selection) => latest.current.go(placeOf(selection)),
  });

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

export function useChangedByText(): (name: string) => string {
  return useMessages(MESSAGES).changedBy;
}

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
