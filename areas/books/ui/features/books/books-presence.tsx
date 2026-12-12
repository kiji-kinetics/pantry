import React from "react";
import {
  BOOKS_NEW_ENTRY,
  BOOKS_ROOM_SPEC,
  type BooksRoomEvent,
  type BooksSelection,
} from "@kiji-kinetics/area-books-contract/ui/books-room";
import { createPresenceProtocol } from "@kiji-kinetics/collaboration";
import { webSocketUrl } from "@kiji-kinetics/collaboration/portal/document-client";
import { participantColor } from "@kiji-kinetics/collaboration/portal/participant-colors";
import {
  PresenceClient,
  type PresenceState,
} from "@kiji-kinetics/collaboration/portal/presence-client";
import {
  buildSheetPresence,
  selfUserId,
  sheetCellAnchor,
  sheetCellMarks,
  SheetCellMarks,
  SheetPeople,
  SheetPointers,
  type SheetCellMark,
} from "@kiji-kinetics/collaboration/portal/sheet-presence";
import "@kiji-kinetics/collaboration/portal/sheet-presence.css";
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
    changedBy: (name: string) =>
      `${name} changed this entry. The page shows it now; your changes stay in the row.`,
    failed: "The live view of the other people stopped.",
  },
  ja: {
    region: "帳簿を開いている人",
    edits: (name: string) => `${name}さんがこの仕訳を編集しています`,
    newEntry: "新しい仕訳",
    place: (month: string, sheet: string) => `${month}・${sheet}`,
    changedBy: (name: string) =>
      `${name}さんがこの仕訳を変更しました。最新の内容を表示しています。入力した変更はこの行に残っています。`,
    failed: "ほかの人の表示が止まりました。",
  },
});

const BOOKS_ROOM_PROTOCOL = createPresenceProtocol<
  BooksSelection,
  BooksRoomEvent
>(BOOKS_ROOM_SPEC);

/** How long the page waits after a `changed` frame, for the frames after it. */
const CHANGED_WAIT_MS = 300;

/** How long a jump to a cell waits for its month to show. */
const JUMP_WAIT_MS = 5_000;

/** The row of a cell key, as `editing` names it: `entry:<id>`, `draft:<id>`. */
function rowOfKey(cellKey: string): string | null {
  const [kind, id] = cellKey.split(":");
  return (kind === "entry" || kind === "draft") && id !== undefined
    ? `${kind}:${id}`
    : null;
}

type BooksPlace = Readonly<{ month: string; sheet: string }>;

export type BooksRoom = Readonly<{
  state: PresenceState<BooksSelection>;
  place: BooksPlace;
  retry(): void;
  /** The page reads the month itself: the frames so far need no read. */
  settle(): void;
  /** The name of the last other person who edited `row`, or null. */
  lastEditor(row: string): string | null;
  /** Scrolls the cell into view when the page shows it. */
  reveal(cellKey: string): void;
}>;

const INITIAL: PresenceState<BooksSelection> = {
  status: "connecting",
  code: null,
  access: "read",
  participants: [],
};

/**
 * The page's place in the Books room. `editing` is the row that the person
 * types in: `entry:<id>` for an entry, `"new"` for a new entry, or null; a
 * focused row that waits counts too. `read` reads the books again, and the
 * month when `month` is true.
 */
export function useBooksRoom(
  input: Readonly<{
    organisationId: string;
    surface: React.RefObject<HTMLElement | null>;
    place: BooksPlace;
    editing: string | null;
    read: (month: boolean) => void;
  }>,
): BooksRoom {
  const [state, setState] = React.useState(INITIAL);
  const [cellKey, setCellKey] = React.useState<string | null>(null);
  const client = React.useRef<PresenceClient<
    BooksSelection,
    BooksRoomEvent
  > | null>(null);
  const latest = React.useRef(input);
  latest.current = input;
  const editors = React.useRef(new Map<string, string>());
  const waiting = React.useRef<{ timer: number; month: boolean } | null>(null);
  const jump = React.useRef<{ cellKey: string; until: number } | null>(null);

  const settle = React.useCallback(() => {
    if (waiting.current !== null) window.clearTimeout(waiting.current.timer);
    waiting.current = null;
  }, []);
  const changed = React.useCallback((month: string | null) => {
    const shown = month === null || month === latest.current.place.month;
    if (waiting.current !== null) {
      waiting.current.month ||= shown;
      return;
    }
    waiting.current = {
      month: shown,
      timer: window.setTimeout(() => {
        const read = waiting.current;
        waiting.current = null;
        if (read !== null) latest.current.read(read.month);
      }, CHANGED_WAIT_MS),
    };
  }, []);

  React.useEffect(() => {
    const surface = input.surface.current;
    if (surface === null) return undefined;
    const room = new PresenceClient<BooksSelection, BooksRoomEvent>({
      url: webSocketUrl(
        `/v1/control/organisations/${encodeURIComponent(input.organisationId)}/books/socket`,
      ),
      protocol: BOOKS_ROOM_PROTOCOL,
      surface,
      pointerAnchor: sheetCellAnchor,
      emit: setState,
      // A signal that did not arrive while the socket was closed leaves no
      // page old: each open after the first reads the books once.
      joined: (count) => {
        if (count > 1) latest.current.read(true);
      },
      event: (event) => changed(event.month),
    });
    client.current = room;
    room.connect();
    const focus = (event: FocusEvent) => {
      const target = event.target instanceof Element ? event.target : null;
      setCellKey(
        target?.closest("[data-sheet-key]")?.getAttribute("data-sheet-key") ??
          null,
      );
    };
    const blur = (event: FocusEvent) => {
      const next = event.relatedTarget;
      if (!(next instanceof Node) || !surface.contains(next)) setCellKey(null);
    };
    surface.addEventListener("focusin", focus);
    surface.addEventListener("focusout", blur);
    return () => {
      surface.removeEventListener("focusin", focus);
      surface.removeEventListener("focusout", blur);
      settle();
      client.current = null;
      room.dispose();
    };
  }, [input.organisationId, input.surface, changed, settle]);

  const { month, sheet } = input.place;
  const focusedRow = cellKey === null ? null : rowOfKey(cellKey);
  const editing =
    input.editing ?? (focusedRow?.startsWith("draft:") ? focusedRow : null);
  React.useEffect(() => {
    client.current?.select({ sheet: `${month}/${sheet}`, cellKey, editing });
  }, [month, sheet, cellKey, editing]);

  // The last other person who edited each row, for a save that the engine
  // refuses because that person changed the entry first.
  const self = selfUserId(state.participants);
  for (const participant of state.participants) {
    const row = participant.selection?.editing;
    if (participant.userId !== self && row != null && row !== BOOKS_NEW_ENTRY)
      editors.current.set(row, participant.displayName);
  }

  // A jump waits until the page shows the cell of the person.
  React.useEffect(() => {
    const target = jump.current;
    const surface = input.surface.current;
    if (target === null || surface === null) return;
    if (Date.now() > target.until) {
      jump.current = null;
      return;
    }
    const cell = surface.querySelector<HTMLElement>(
      `[data-sheet-key="${CSS.escape(target.cellKey)}"]`,
    );
    if (cell === null) return;
    jump.current = null;
    cell.scrollIntoView({ block: "nearest", inline: "nearest" });
  });

  return {
    state,
    place: input.place,
    retry: () => client.current?.retry(),
    settle,
    lastEditor: (row) => editors.current.get(row) ?? null,
    reveal: (key) => {
      jump.current = { cellKey: key, until: Date.now() + JUMP_WAIT_MS };
    },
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
    onJump: (month: string, sheet: string, cellKey: string | null) => void;
  }>,
): React.ReactNode {
  const text = useMessages(MESSAGES);
  const { state } = props.room;
  const colors = buildSheetPresence(
    state.participants,
    [],
    () => null,
  ).colorBySession;
  const placeOf = (selection: BooksSelection) => {
    const [month = "", sheet = ""] = selection.sheet.split("/");
    return { month, sheet };
  };
  return (
    <div role="group" aria-label={text.region}>
      <SheetPeople
        status={{
          kind:
            state.status === "connected"
              ? "synced"
              : state.status === "failed"
                ? "failed"
                : state.status,
          access: state.access,
          message: text.failed,
          canRetry: state.code === "storage_unavailable",
        }}
        participants={state.participants}
        agents={[]}
        colorBySession={colors}
        placeLabel={(selection) => {
          const place = placeOf(selection);
          const words = text.place(
            monthWords(place.month),
            props.sheetLabel(place.sheet),
          );
          return selection.editing === BOOKS_NEW_ENTRY
            ? `${words} (${text.newEntry})`
            : words;
        }}
        onJump={(participant) => {
          const selection = participant.selection;
          if (selection === null) return;
          const place = placeOf(selection);
          if (selection.cellKey !== null) props.room.reveal(selection.cellKey);
          props.onJump(place.month, place.sheet, selection.cellKey);
        }}
        onRetry={props.room.retry}
      />
    </div>
  );
}

/**
 * The pointers and the marks of the other people on the sheet that this page
 * shows. Its parent is the surface of the room.
 */
export function BooksPresenceLayer(
  props: Readonly<{ room: BooksRoom }>,
): React.ReactNode {
  const text = useMessages(MESSAGES);
  const { state, place } = props.room;
  const here = `${place.month}/${place.sheet}`;
  const presence = buildSheetPresence(state.participants, [], () => null);
  const self = selfUserId(state.participants);
  const marks: SheetCellMark[] = sheetCellMarks(presence.peersByCell);
  for (const participant of state.participants) {
    const row = participant.selection?.editing;
    if (participant.userId === self || row == null || row === BOOKS_NEW_ENTRY)
      continue;
    marks.push({
      id: `edit:${participant.sessionId}`,
      key: `${row}:`,
      group: true,
      color: participantColor(presence.colorBySession, participant.sessionId),
      label: text.edits(participant.displayName),
    });
  }
  return (
    <>
      <SheetCellMarks marks={marks} />
      <SheetPointers
        participants={state.participants.filter(
          (participant) => participant.selection?.sheet === here,
        )}
        colorBySession={presence.colorBySession}
      />
    </>
  );
}
