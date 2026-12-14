import React from "react";
import { defineMessages } from "@kiji-kinetics/std/language";
import { Button } from "@kiji-kinetics/ui/index";
import { useMessages } from "@kiji-kinetics/ui/language";
import type { DocumentParticipant } from "./document-client";
import { participantColor } from "./participant-colors";
import { selfUserId, type SheetSelection } from "./sheet-presence";

/*
 * Follow a person on a sheet page (Plan 111, phase 4). A person chooses
 * Follow on the chip of another person; the page then goes where that
 * person goes: the sheet, the month or the tab, and the cell. A line in the
 * colour of that person runs around the page, with "Following Aiko" and
 * Stop. A scroll, a click or a key of the follower stops it, and so does the
 * other person's leave. It is client code only: it reads the selection that
 * the room sends already.
 */

const MESSAGES = defineMessages({
  en: {
    following: (name: string) => `Following ${name}`,
    stop: "Stop",
  },
  ja: {
    following: (name: string) => `${name}さんをフォロー中`,
    stop: "やめる",
  },
});

/** How long a page waits for the cell of a place to show. */
const REVEAL_WAIT_MS = 5_000;

/**
 * How soon after a follow left a sheet the person may come to it. A person
 * who comes that soon follows this page too: the move came back in the time
 * of a round trip of the room, not of a hand. Two pages that follow each
 * other would swap their sheets for ever, so the follow stops.
 */
const MUTUAL_FOLLOW_MS = 1_000;

/**
 * Whom a page follows: one for each page. A class page holds one as a
 * field; a function page takes one with `useSheetFollower`.
 */
export class SheetFollower {
  #sessionId: string | null = null;
  readonly #listeners = new Set<() => void>();

  /** The session that the page follows, or null. */
  get sessionId(): string | null {
    return this.#sessionId;
  }

  follow(sessionId: string): void {
    this.#set(sessionId);
  }

  stop(): void {
    this.#set(null);
  }

  readonly subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  };

  #set(sessionId: string | null): void {
    if (sessionId === this.#sessionId) return;
    this.#sessionId = sessionId;
    for (const listener of this.#listeners) listener();
  }
}

export function useSheetFollower(): SheetFollower {
  return React.useState(() => new SheetFollower())[0];
}

/**
 * Scrolls the cell of `cellKey` into view when `surface` shows it: a page
 * may first change its sheet or read a month. It waits up to 5 s; the
 * returned function cancels the wait.
 */
export function revealSheetCell(
  surface: React.RefObject<HTMLElement | null>,
  cellKey: string,
): () => void {
  const until = Date.now() + REVEAL_WAIT_MS;
  let frame = requestAnimationFrame(function look() {
    const cell = surface.current?.querySelector<HTMLElement>(
      `[data-sheet-key="${CSS.escape(cellKey)}"]`,
    );
    if (cell != null) {
      cell.scrollIntoView({ block: "nearest", inline: "nearest" });
      return;
    }
    if (Date.now() < until) frame = requestAnimationFrame(look);
  });
  return () => cancelAnimationFrame(frame);
}

/** The input that stops a follow: a scroll, a click or a key. */
const STOPS = ["wheel", "touchstart", "pointerdown", "keydown"] as const;

/**
 * The follow of a page: it takes the page to each new place of the person
 * that it follows, and draws the line and the words around the surface. Its
 * parent is the surface of the room. `go` changes the page to the sheet of a
 * selection; this part then shows the cell.
 */
export function SheetFollowFrame<Selection extends SheetSelection>(
  props: Readonly<{
    follower: SheetFollower;
    participants: readonly DocumentParticipant<Selection>[];
    colorBySession: ReadonlyMap<string, string>;
    surface: React.RefObject<HTMLElement | null>;
    go(selection: Selection): void;
  }>,
): React.ReactNode {
  const text = useMessages(MESSAGES);
  const { follower, surface } = props;
  const sessionId = React.useSyncExternalStore(
    follower.subscribe,
    () => follower.sessionId,
  );
  // Another tab of this person is this person: the page never follows it.
  const self = selfUserId(props.participants);
  const person =
    props.participants.find(
      (participant) =>
        participant.sessionId === sessionId && participant.userId !== self,
    ) ?? null;
  const go = React.useRef(props.go);
  go.current = props.go;
  // The sheet of this page, as the room shows it to the other people.
  const ownSheet = React.useRef<string | null>(null);
  ownSheet.current =
    props.participants.find((participant) => participant.isSelf)?.selection
      ?.sheet ?? null;
  // The sheet that the follow left last, and when.
  const left = React.useRef<Readonly<{ sheet: string; at: number }> | null>(
    null,
  );

  // The person left the room: the follow ends.
  const present = person !== null;
  React.useEffect(() => {
    if (sessionId !== null && !present) follower.stop();
  }, [follower, sessionId, present]);

  // Each new place of the person: the page goes there and shows the cell.
  const place = person?.selection ?? null;
  const placeText = JSON.stringify(place);
  React.useEffect(() => {
    const selection = JSON.parse(placeText) as Selection | null;
    if (selection === null) return undefined;
    const before = left.current;
    if (
      before !== null &&
      before.sheet === selection.sheet &&
      Date.now() - before.at < MUTUAL_FOLLOW_MS
    ) {
      left.current = null;
      follower.stop();
      return undefined;
    }
    const from = ownSheet.current;
    left.current =
      from !== null && from !== selection.sheet
        ? { sheet: from, at: Date.now() }
        : null;
    go.current(selection);
    return selection.cellKey === null
      ? undefined
      : revealSheetCell(surface, selection.cellKey);
  }, [follower, placeText, surface]);

  // A scroll, a click or a key of the follower ends the follow.
  React.useEffect(() => {
    if (sessionId === null) return undefined;
    const stop = () => follower.stop();
    const options = { capture: true, passive: true } as const;
    for (const kind of STOPS) window.addEventListener(kind, stop, options);
    return () => {
      for (const kind of STOPS) window.removeEventListener(kind, stop, options);
    };
  }, [follower, sessionId]);

  if (person === null) return null;
  const color = participantColor(props.colorBySession, person.sessionId);
  return (
    <div
      className="sheet-follow-frame"
      style={{ "--sheet-follow-color": color } as React.CSSProperties}
    >
      <div className="sheet-follow-tag" role="status">
        <span>{text.following(person.displayName)}</span>
        <Button size="md" variant="secondary" onClick={() => follower.stop()}>
          {text.stop}
        </Button>
      </div>
    </div>
  );
}
