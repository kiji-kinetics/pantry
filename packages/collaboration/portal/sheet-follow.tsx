import React from "react";
import { defineMessages } from "@kiji-kinetics/std/language";
import { Button } from "@kiji-kinetics/ui/index";
import { useMessages } from "@kiji-kinetics/ui/language";
import type { DocumentParticipant } from "./document-client";
import { participantColor } from "./participant-colors";
import { selfUserId, type SheetSelection } from "./sheet-presence";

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

const REVEAL_WAIT_MS = 5_000;

const MUTUAL_FOLLOW_MS = 1_000;

export class SheetFollower {
  #sessionId: string | null = null;
  readonly #listeners = new Set<() => void>();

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

const STOPS = ["wheel", "touchstart", "pointerdown", "keydown"] as const;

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
  const self = selfUserId(props.participants);
  const person =
    props.participants.find(
      (participant) =>
        participant.sessionId === sessionId && participant.userId !== self,
    ) ?? null;
  const go = React.useRef(props.go);
  go.current = props.go;
  const ownSheet = React.useRef<string | null>(null);
  ownSheet.current =
    props.participants.find((participant) => participant.isSelf)?.selection
      ?.sheet ?? null;
  const left = React.useRef<Readonly<{ sheet: string; at: number }> | null>(
    null,
  );

  const present = person !== null;
  React.useEffect(() => {
    if (sessionId !== null && !present) follower.stop();
  }, [follower, sessionId, present]);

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
