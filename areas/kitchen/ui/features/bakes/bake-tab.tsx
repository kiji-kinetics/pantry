import { usePagePhotos } from "@kiji-kinetics/ui/product-photos";
import { ProductThumb } from "@kiji-kinetics/ui/index";
import React from "react";
import { Minus, Plus } from "lucide-react";
import type {
  BakeBoard,
  BakeHandRecordView,
  BakeStockLevelView,
} from "@kiji-kinetics/kitchen-control-api";

import { Button, EmptyState } from "@kiji-kinetics/ui/index";
import {
  bakedToday,
  bakeRowView,
  isResolved,
  isUnsettledRecord,
  nextRowChange,
  wastedPieces,
  writeOfRecord,
  type BakeRowView,
  type HandBakeWrite,
} from "./hand-bake-rows";
import { UNKNOWN_END, useHandBakes, type HandBakes } from "./use-hand-bakes";
import "./bake-tab.css";

/**
 * The Bake tab (Plan 24): a person bakes with no robot. One row for each
 * product with a stock level says how many pieces to bake. `Baked` records the
 * bake at once; the row then shows the count with − and +, and Undo. The
 * Platform computes the number and keeps the records: a row reads as baked
 * only from a record that the Platform gave.
 */

/** Undo takes no press this soon after the row turned to baked. */
const DOUBLE_TAP_MS = 500;

type Pressed = Readonly<{ recordId: string; pieces: number; at: number }>;

export function BakeTab(
  props: Readonly<{
    organisationId: string;
    board: BakeBoard;
    /** When the board arrived, in the time of this screen. */
    arrivedAt: number;
    /** The last read failed, so the board is an old one. */
    stale: boolean;
    reload: () => Promise<void>;
    openLevels: () => void;
    openProposal: (proposalId: string) => void;
  }>,
): React.ReactNode {
  const { board } = props;
  const hand = useHandBakes(
    props.organisationId,
    board.handRecords,
    props.reload,
  );
  const [pressed, setPressed] = React.useState<ReadonlyMap<string, Pressed>>(
    () => new Map(),
  );
  const [oneTray, setOneTray] = React.useState<ReadonlySet<string>>(
    () => new Set(),
  );
  const [listed, setListed] = React.useState<ReadonlySet<string>>(
    () => new Set(),
  );
  // The time of the Platform, so that a screen with a wrong clock reads the
  // age of a record right.
  const now = board.readAt + (Date.now() - props.arrivedAt);
  useRowClock(nextRowChange(hand.records, now), now);

  const chooseTray = (itemId: string, chosen: boolean): void =>
    setOneTray((current) => {
      const next = new Set(current);
      if (chosen) next.add(itemId);
      else next.delete(itemId);
      return next;
    });
  const bake = (level: BakeStockLevelView, pieces: number): void => {
    const write: HandBakeWrite = {
      recordId: newRecordId(),
      input: {
        action: "record",
        inventoryItemId: level.inventoryItemId,
        plannedPieces: pieces,
        goodPieces: pieces,
      },
    };
    setPressed((current) =>
      new Map(current).set(level.inventoryItemId, {
        recordId: write.recordId,
        pieces,
        at: now,
      }),
    );
    void hand.send(write).then((taken) => {
      if (taken !== null) chooseTray(level.inventoryItemId, false);
    });
  };

  const rows = board.levels.map((level) => ({
    level,
    view: bakeRowView(
      level,
      board,
      hand.records,
      {
        pressed: pressed.get(level.inventoryItemId) ?? null,
        unknown: hand.unknown,
        running: hand.running,
        counting:
          hand.records.find(
            (record) =>
              record.inventoryItemId === level.inventoryItemId &&
              hand.counts.has(record.recordId),
          )?.recordId ?? null,
        listed,
        oneTray: oneTray.has(level.inventoryItemId),
      },
      now,
    ),
  }));
  const shown = new Set(rows.flatMap(({ view }) => recordOf(view) ?? []));
  const today = bakedToday(hand.records, shown, now);
  const mayBake = board.access.mayDecide;
  const todayFocus = useKeptFocus<HTMLElement>(
    today.map((record) => record.recordId).join(),
    "h3",
  );

  if (rows.length === 0)
    return (
      <EmptyState
        title="No stock levels"
        description={
          board.access.mayEditLevels
            ? "Set a level for each fresh product. Then this page shows how many to bake."
            : "An admin sets the level of each fresh product. Then this page shows how many to bake."
        }
        actions={
          board.access.mayEditLevels ? (
            <Button variant="primary" onClick={props.openLevels}>
              Set stock levels
            </Button>
          ) : undefined
        }
      />
    );
  return (
    <div className="bake-tab">
      <p className="bake-day">{dayText(now)}</p>
      {props.stale ? (
        <p className="bake-note" role="status">
          Pantry does not answer. These numbers are from{" "}
          {timeText(board.readAt)}.
        </p>
      ) : null}
      {mayBake ? null : (
        <p className="bake-note">
          Your role reads the bakes. An operator, an admin or the owner records
          them.
        </p>
      )}
      <ul className="bake-rows" aria-label="Bakes of today">
        {rows.map(({ level, view }) => (
          <BakeRow
            key={level.inventoryItemId}
            level={level}
            view={view}
            hand={hand}
            mayBake={mayBake}
            problem={problemOf(view, pressed.get(level.inventoryItemId), hand)}
            bake={(pieces) => bake(level, pieces)}
            chooseTray={() => chooseTray(level.inventoryItemId, true)}
            openProposal={props.openProposal}
          />
        ))}
      </ul>
      {today.length === 0 ? null : (
        <section
          className="bake-today"
          aria-labelledby="bake-today-title"
          {...todayFocus}
        >
          <h3 id="bake-today-title" tabIndex={-1}>
            Baked today
          </h3>
          <ul>
            {today.map((record) => (
              <TodayRecord
                key={record.recordId}
                record={record}
                hand={hand}
                mayBake={mayBake}
                keep={() =>
                  setListed((current) => new Set(current).add(record.recordId))
                }
              />
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

function newRecordId(): string {
  return `hand_${crypto.randomUUID().replaceAll("-", "").slice(0, 24)}`;
}

/** Renders again when the next row changes by itself. */
function useRowClock(at: number | null, now: number): void {
  const [, tick] = React.useReducer((count: number) => count + 1, 0);
  const wait = at === null ? null : Math.max(250, at - now + 50);
  React.useEffect(() => {
    if (wait === null) return undefined;
    const timer = setTimeout(tick, wait);
    return () => clearTimeout(timer);
  }, [wait]);
}

function recordOf(view: BakeRowView): string | null {
  if (view.kind === "baked") return view.record.recordId;
  return view.kind === "unknown" ? view.write.recordId : null;
}

/** Why the last write of the row failed, in the words of the Platform. */
function problemOf(
  view: BakeRowView,
  pressed: Pressed | undefined,
  hand: HandBakes,
): string | null {
  if (view.kind === "saving") return null;
  if (view.kind === "unknown")
    return hand.problem(view.write.recordId)?.text ?? UNKNOWN_END;
  const ofPress =
    pressed === undefined ? null : refusalOf(pressed.recordId, hand);
  switch (view.kind) {
    case "baked":
      // A press that came after the bake on the row was refused for it.
      return (
        refusalOf(view.record.recordId, hand) ??
        (pressed !== undefined && view.record.changedAt < pressed.at + 2_000
          ? ofPress
          : null)
      );
    case "enough":
      return null;
    default:
      return ofPress;
  }
}

/** A refusal changed nothing. A lost answer has the row that says so. */
function refusalOf(recordId: string, hand: HandBakes): string | null {
  const problem = hand.problem(recordId);
  return problem === null || problem.unknown ? null : problem.text;
}

type RowProps = Readonly<{
  level: BakeStockLevelView;
  view: BakeRowView;
  hand: HandBakes;
  mayBake: boolean;
  problem: string | null;
  bake: (pieces: number) => void;
  chooseTray: () => void;
  openProposal: (proposalId: string) => void;
}>;

function BakeRow(props: RowProps): React.ReactNode {
  const { level, view, problem } = props;
  const focus = useKeptFocus<HTMLLIElement>(view.kind, "button");
  const photo = usePagePhotos().byInventoryItem.get(level.inventoryItemId);
  return (
    <li className="bake-row" data-kind={view.kind} {...focus}>
      {photo === undefined ? null : (
        <ProductThumb title={level.productName} imageUrl={photo} size="row" />
      )}
      <div className="bake-row-main">
        <span className="bake-row-name">{level.productName}</span>
        {problem === null ? null : (
          <span className="bake-row-problem" role="alert">
            {problem}
          </span>
        )}
        {view.kind === "unknown" ? null : (
          <span className="bake-row-detail" aria-live="polite">
            {detailText(props)}
          </span>
        )}
      </div>
      <RowControls {...props} />
    </li>
  );
}

/**
 * Keeps the focus in a row or a list after a press: when the button that a
 * person pressed goes away with a change of `shown`, the first `target` inside
 * takes the focus.
 */
function useKeptFocus<Element extends HTMLElement>(
  shown: string,
  target: "button" | "h3",
) {
  const row = React.useRef<Element>(null);
  const inside = React.useRef(false);
  React.useLayoutEffect(() => {
    const element = row.current;
    if (element === null || !inside.current) return;
    if (element.contains(document.activeElement)) return;
    element.querySelector(target)?.focus();
  }, [shown, target]);
  return {
    ref: row,
    onFocus: () => {
      inside.current = true;
    },
    onBlur: (event: React.FocusEvent<Element>) => {
      const left = event.target;
      const to = event.relatedTarget;
      // A button that React takes away also loses the focus: then it is no
      // longer in the document, and the row keeps its claim.
      queueMicrotask(() => {
        if (left.isConnected && !(to !== null && row.current?.contains(to)))
          inside.current = false;
      });
    },
  };
}

function detailText({ level, view, hand }: RowProps): string {
  const counter =
    level.counterPieces === null
      ? null
      : `${level.counterPieces} on the counter`;
  switch (view.kind) {
    case "proposal":
      return view.proposal.state === "open"
        ? `A bake of ${view.proposal.quantityPieces} is proposed. Decide it first.`
        : `A bake of ${view.proposal.quantityPieces} is approved. It ends first.`;
    case "unknown":
      return "";
    case "saving":
      return "Saving…";
    case "baked":
      return bakedText(view.record, hand, "Baked");
    case "todo": {
      const minutes = level.recipe?.bakeMinutes ?? null;
      const bakes =
        minutes === null
          ? ""
          : `, bakes ${minutes} ${minutes === 1 ? "minute" : "minutes"}`;
      return `${traysText(view.pieces, level.piecesPerGroup)}${bakes}. ${counter ?? ""}.`;
    }
    case "enough":
      return `${counter ?? ""}, level ${level.levelPieces}. Enough.`;
    case "uncounted":
      return "The counter stock is not counted. Count it on the Stock page first.";
  }
}

/** What a recorded bake says: a write that runs, or its count and its waste. */
function bakedText(
  record: BakeHandRecordView,
  hand: HandBakes,
  saved: string,
): string {
  if (hand.running(record.recordId)) return "Saving…";
  const count = hand.counts.get(record.recordId)?.pieces ?? record.goodPieces;
  const wasted = wastedPieces(record, count);
  const words = count === record.goodPieces ? saved : "Not saved yet";
  return `${words}${wasted === 0 ? "" : `, ${wasted} to waste`}`;
}

function traysText(pieces: number, tray: number): string {
  const trays = pieces / tray;
  return trays === 1 ? `1 tray of ${tray}` : `${trays} trays of ${tray}`;
}

function RowControls(props: RowProps): React.ReactNode {
  const { level, view, hand, mayBake } = props;
  const name = level.productName;
  switch (view.kind) {
    case "uncounted":
      return null;
    case "proposal":
      return (
        <div className="bake-row-controls">
          <Button
            className="bake-button"
            onClick={() => props.openProposal(view.proposal.proposalId)}
          >
            Open proposal
          </Button>
        </div>
      );
    case "unknown":
      return mayBake ? (
        <div className="bake-row-controls">
          <Button
            className="bake-button"
            aria-label={`Try again: ${name}`}
            onClick={() => void hand.send(view.write)}
          >
            Try again
          </Button>
        </div>
      ) : null;
    case "saving":
      return (
        <div className="bake-row-controls">
          <strong className="bake-number">{view.pieces}</strong>
          {mayBake ? (
            <Button
              variant="primary"
              className="bake-button bake-baked"
              aria-label={`Baked ${view.pieces} ${name}`}
              disabled
              focusableWhenDisabled
            >
              Baked
            </Button>
          ) : null}
        </div>
      );
    case "todo":
      return (
        <div className="bake-row-controls">
          <strong className="bake-number">{view.pieces}</strong>
          {mayBake ? (
            <Button
              variant="primary"
              className="bake-button bake-baked"
              aria-label={`Baked ${view.pieces} ${name}`}
              onClick={() => props.bake(view.pieces)}
            >
              Baked
            </Button>
          ) : null}
        </div>
      );
    case "enough":
      return mayBake ? (
        <div className="bake-row-controls">
          <Button
            className="bake-button"
            aria-label={`Bake one tray of ${name}`}
            onClick={props.chooseTray}
          >
            Bake one tray
          </Button>
        </div>
      ) : null;
    case "baked":
      return (
        <BakedControls
          record={view.record}
          name={name}
          hand={hand}
          mayBake={mayBake}
          keep={null}
        />
      );
  }
}

/** − count + and Undo of one recorded bake, in its row or in the list of today. */
function BakedControls(
  props: Readonly<{
    record: BakeHandRecordView;
    name: string;
    hand: HandBakes;
    mayBake: boolean;
    /** Keeps a record of the list of today there while it changes. */
    keep: (() => void) | null;
  }>,
): React.ReactNode {
  const { record, name, hand, mayBake, keep } = props;
  const shownAt = React.useRef(Date.now());
  const busy = hand.running(record.recordId);
  const count = hand.counts.get(record.recordId)?.pieces ?? record.goodPieces;
  const step = (by: 1 | -1): void => {
    keep?.();
    hand.count(record, by);
  };
  const output = (
    <output className="bake-number bake-count" aria-live="polite">
      {count}
      <span className="visually-hidden"> good pieces of {name}</span>
    </output>
  );
  if (!mayBake) return <div className="bake-row-controls">{output}</div>;
  return (
    <div className="bake-row-controls">
      <Button
        className="bake-step"
        aria-label={`One less ${name}`}
        onClick={() => step(-1)}
      >
        <Minus size="1em" strokeWidth={1.75} aria-hidden="true" />
      </Button>
      {output}
      <Button
        className="bake-step"
        aria-label={`One more ${name}`}
        onClick={() => step(1)}
      >
        <Plus size="1em" strokeWidth={1.75} aria-hidden="true" />
      </Button>
      <Button
        className="bake-button bake-undo"
        aria-label={`Undo ${name}`}
        disabled={busy}
        focusableWhenDisabled
        onClick={() => {
          // Undo stands where Baked stood, so a double tap reaches it.
          if (Date.now() - shownAt.current <= DOUBLE_TAP_MS) return;
          keep?.();
          hand.undo(record);
        }}
      >
        Undo
      </Button>
    </div>
  );
}

/** One bake of today that no row shows. */
function TodayRecord(
  props: Readonly<{
    record: BakeHandRecordView;
    hand: HandBakes;
    mayBake: boolean;
    keep: () => void;
  }>,
): React.ReactNode {
  const { record, hand, mayBake } = props;
  const busy = hand.running(record.recordId);
  const name = `${record.productName}, baked at ${timeText(record.recordedAt)}`;
  const sent = hand.unknown.get(record.recordId);
  const write =
    sent !== undefined && !isResolved(sent, record)
      ? sent
      : isUnsettledRecord(record) && !busy
        ? writeOfRecord(record)
        : null;
  const problem =
    write === null
      ? refusalOf(record.recordId, hand)
      : (hand.problem(record.recordId)?.text ?? UNKNOWN_END);
  return (
    <li className="bake-today-row">
      <div className="bake-row-main">
        <span>{record.productName}</span>
        {problem === null ? null : (
          <span className="bake-row-problem" role="alert">
            {problem}
          </span>
        )}
        <span className="bake-today-detail" aria-live="polite">
          {bakedText(record, hand, timeText(record.recordedAt))}
        </span>
      </div>
      {write === null ? (
        <BakedControls {...props} name={name} />
      ) : mayBake ? (
        <div className="bake-row-controls">
          <Button
            className="bake-button"
            aria-label={`Try again: ${name}`}
            disabled={busy}
            focusableWhenDisabled
            onClick={() => void hand.send(write)}
          >
            Try again
          </Button>
        </div>
      ) : null}
    </li>
  );
}

function dayText(at: number): string {
  return new Intl.DateTimeFormat(undefined, {
    weekday: "long",
    day: "numeric",
    month: "long",
  }).format(new Date(at));
}

function timeText(at: number): string {
  return new Intl.DateTimeFormat(undefined, { timeStyle: "short" }).format(
    new Date(at),
  );
}
