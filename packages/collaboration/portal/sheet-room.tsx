import React from "react";
import type { PresenceProtocol } from "@kiji-kinetics/collaboration";
import { defineMessages } from "@kiji-kinetics/std/language";
import { useMessages } from "@kiji-kinetics/ui/language";
import { webSocketUrl } from "./document-client";
import { PresenceClient, type PresenceState } from "./presence-client";
import {
  buildSheetPresence,
  sheetCellAnchor,
  sheetCellMarks,
  SheetCellMarks,
  SheetPeople,
  SheetPointers,
  type SheetCellMark,
  type SheetPresence,
  type SheetSelection,
} from "./sheet-presence";
import "./sheet-presence.css";

/*
 * A sheet page in a room of presence only (Plan 111), such as the Books and
 * the recipe sheets: the page's socket, the person's place, the chips of the
 * other people, and their pointers and cell marks. The page says where the
 * person is and what an event of the room means; this file does the rest.
 */

const MESSAGES = defineMessages({
  en: { failed: "The live view of the other people stopped." },
  ja: { failed: "ほかの人の表示が止まりました。" },
});

/** How long a jump to a cell waits for the page to show the cell. */
const JUMP_WAIT_MS = 5_000;

export type SheetRoom<Selection> = Readonly<{
  state: PresenceState<Selection>;
  /** The `data-sheet-key` of the focused cell of the surface, or null. */
  cellKey: string | null;
  retry(): void;
  /** Scrolls the cell into view when the page shows it. */
  reveal(cellKey: string): void;
}>;

const INITIAL: PresenceState<never> = {
  status: "connecting",
  code: null,
  access: "read",
  participants: [],
};

/**
 * The page's place in its room. `path` is the path of the socket. The room
 * gets `selection(cellKey)` again after each render that changes it; `event`
 * and `joined` get the events of the room and each join of the socket.
 */
export function useSheetRoom<
  Selection extends SheetSelection,
  Event extends Readonly<{ kind: string }>,
>(
  input: Readonly<{
    path: string;
    protocol: PresenceProtocol<Selection, Event>;
    surface: React.RefObject<HTMLElement | null>;
    selection(cellKey: string | null): Selection | null;
    event(event: Event): void;
    joined?(count: number): void;
  }>,
): SheetRoom<Selection> {
  const [state, setState] = React.useState<PresenceState<Selection>>(INITIAL);
  const [cellKey, setCellKey] = React.useState<string | null>(null);
  const client = React.useRef<PresenceClient<Selection, Event> | null>(null);
  const latest = React.useRef(input);
  latest.current = input;
  const jump = React.useRef<{ cellKey: string; until: number } | null>(null);
  const { path, protocol, surface } = input;

  React.useEffect(() => {
    const element = surface.current;
    if (element === null) return undefined;
    const room = new PresenceClient<Selection, Event>({
      url: webSocketUrl(path),
      protocol,
      surface: element,
      pointerAnchor: sheetCellAnchor,
      emit: setState,
      joined: (count) => latest.current.joined?.(count),
      event: (event) => latest.current.event(event),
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
      if (!(next instanceof Node) || !element.contains(next)) setCellKey(null);
    };
    element.addEventListener("focusin", focus);
    element.addEventListener("focusout", blur);
    return () => {
      element.removeEventListener("focusin", focus);
      element.removeEventListener("focusout", blur);
      client.current = null;
      room.dispose();
    };
  }, [path, protocol, surface]);

  // The room hears of each change of the person's place; the client sends
  // only a change.
  React.useEffect(() => {
    client.current?.select(latest.current.selection(cellKey));
  });

  // A jump waits until the page shows the cell of the person.
  React.useEffect(() => {
    const target = jump.current;
    const element = surface.current;
    if (target === null || element === null) return;
    if (Date.now() > target.until) {
      jump.current = null;
      return;
    }
    const cell = element.querySelector<HTMLElement>(
      `[data-sheet-key="${CSS.escape(target.cellKey)}"]`,
    );
    if (cell === null) return;
    jump.current = null;
    cell.scrollIntoView({ block: "nearest", inline: "nearest" });
  });

  return {
    state,
    cellKey,
    retry: () => client.current?.retry(),
    reveal: (key) => {
      jump.current = { cellKey: key, until: Date.now() + JUMP_WAIT_MS };
    },
  };
}

/** The other people of a room, by cell and by sheet, and their colours. */
export function sheetRoomPresence<Selection extends SheetSelection>(
  room: SheetRoom<Selection>,
): SheetPresence {
  return buildSheetPresence(room.state.participants, [], () => null);
}

/**
 * The chips of the people in the room, for the heading of the page. A click
 * on a chip shows the place of that person: `onJump` goes there, and the
 * cell comes into view when the page shows it.
 */
export function SheetRoomPeople<Selection extends SheetSelection>(
  props: Readonly<{
    room: SheetRoom<Selection>;
    label: string;
    placeLabel: (selection: Selection) => string;
    onJump: (selection: Selection) => void;
  }>,
): React.ReactNode {
  const text = useMessages(MESSAGES);
  const { room } = props;
  const { state } = room;
  return (
    <div role="group" aria-label={props.label}>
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
        colorBySession={sheetRoomPresence(room).colorBySession}
        placeLabel={props.placeLabel}
        onJump={(participant) => {
          const selection = participant.selection;
          if (selection === null) return;
          if (selection.cellKey !== null) room.reveal(selection.cellKey);
          props.onJump(selection);
        }}
        onRetry={room.retry}
      />
    </div>
  );
}

/**
 * The pointers of the other people on `sheet` and the marks of the cells
 * that they selected, with the page's own `marks`. Its parent is the
 * surface of the room.
 */
export function SheetRoomLayer<Selection extends SheetSelection>(
  props: Readonly<{
    room: SheetRoom<Selection>;
    sheet: string;
    marks?: readonly SheetCellMark[];
  }>,
): React.ReactNode {
  const { room, sheet } = props;
  const presence = sheetRoomPresence(room);
  return (
    <>
      <SheetCellMarks
        marks={[
          ...sheetCellMarks(presence.peersByCell),
          ...(props.marks ?? []),
        ]}
      />
      <SheetPointers
        participants={room.state.participants.filter(
          (participant) => participant.selection?.sheet === sheet,
        )}
        colorBySession={presence.colorBySession}
      />
    </>
  );
}
