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
import { COMMON_MESSAGES } from "@kiji-kinetics/ui/common-messages";
import { PageLink } from "@kiji-kinetics/ui/page-link";
import { useMessages } from "@kiji-kinetics/ui/language";
import { portalLocale } from "@kiji-kinetics/ui/language-state";
import { BAKES_MESSAGES, type BakesText } from "./bakes-messages";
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
import { newHandRecordId } from "./requests";
import { useHandBakes, type HandBakes } from "./use-hand-bakes";
import "./bake-tab.css";

/**
 * The Today tab (Plan 24): a person bakes with no robot. One row for each
 * product with a stock level says how many pieces to bake. `Baked` records the
 * bake at once; the row then shows the count with − and +, and Undo. The
 * Platform computes the number and keeps the records: a row reads as baked
 * only from a record that the Platform gave. The name of a product opens its
 * level, and an admin adds a product here.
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
    /** Opens the level of a product in a side drawer, or a new one. */
    openLevel: (level: BakeStockLevelView | "new") => void;
    openProposal: (proposalId: string) => void;
    /**
     * The address of the recipe card of a product at a size, or null for a
     * product with no recipe.
     */
    recipeCard: (inventoryItemId: string, pieces: number) => string | null;
  }>,
): React.ReactNode {
  const { board } = props;
  const mayAdd = board.access.mayEditLevels;
  const text = useMessages(BAKES_MESSAGES);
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
      recordId: newHandRecordId(),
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
        title={text.levels.none}
        description={
          mayAdd ? text.levels.addThenBake : text.levels.adminAddsThenBake
        }
        actions={
          mayAdd ? (
            <Button variant="primary" onClick={() => props.openLevel("new")}>
              {text.levels.add}
            </Button>
          ) : undefined
        }
      />
    );
  return (
    <div className="bake-tab">
      <div className="bake-head">
        <p className="bake-day">{dayText(now)}</p>
        {mayAdd ? (
          <Button onClick={() => props.openLevel("new")}>
            {text.levels.add}
          </Button>
        ) : null}
      </div>
      {props.stale ? (
        <p className="bake-note" role="status">
          {text.tab.stale(timeText(board.readAt))}
        </p>
      ) : null}
      {mayBake ? null : <p className="bake-note">{text.tab.readOnly}</p>}
      <ul className="bake-rows" aria-label={text.tab.rows}>
        {rows.map(({ level, view }) => (
          <BakeRow
            key={level.inventoryItemId}
            level={level}
            view={view}
            hand={hand}
            mayBake={mayBake}
            problem={problemOf(
              view,
              pressed.get(level.inventoryItemId),
              hand,
              text,
            )}
            bake={(pieces) => bake(level, pieces)}
            chooseTray={() => chooseTray(level.inventoryItemId, true)}
            openLevel={() => props.openLevel(level)}
            openProposal={props.openProposal}
            recipeCard={props.recipeCard(
              level.inventoryItemId,
              bakeSize(level, view),
            )}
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
            {text.tab.bakedToday}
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

/** The pieces of the bake of a row: what it bakes now, or one tray. */
function bakeSize(level: BakeStockLevelView, view: BakeRowView): number {
  switch (view.kind) {
    case "todo":
    case "saving":
      return view.pieces;
    case "proposal":
      return view.proposal.quantityPieces;
    case "baked":
      return view.record.plannedPieces;
    default:
      return level.toBakePieces === null || level.toBakePieces === 0
        ? level.piecesPerGroup
        : level.toBakePieces;
  }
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
  text: BakesText,
): string | null {
  if (view.kind === "saving") return null;
  if (view.kind === "unknown")
    return hand.problem(view.write.recordId)?.text ?? text.unknownEnd;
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
  openLevel: () => void;
  openProposal: (proposalId: string) => void;
  /** The recipe card at the size of the bake of the row, or null. */
  recipeCard: string | null;
}>;

function BakeRow(props: RowProps): React.ReactNode {
  const { level, view, problem } = props;
  const text = useMessages(BAKES_MESSAGES);
  const focus = useKeptFocus<HTMLLIElement>(
    view.kind,
    ".bake-row-controls button",
  );
  const photo = usePagePhotos().byInventoryItem.get(level.inventoryItemId);
  return (
    <li className="bake-row" data-kind={view.kind} {...focus}>
      {photo === undefined ? null : (
        <ProductThumb title={level.productName} imageUrl={photo} size="row" />
      )}
      <div className="bake-row-main">
        <button
          type="button"
          className="bake-row-name"
          aria-label={text.levels.open(level.productName)}
          aria-haspopup="dialog"
          onClick={props.openLevel}
        >
          {level.productName}
        </button>
        {problem === null ? null : (
          <span className="bake-row-problem" role="alert">
            {problem}
          </span>
        )}
        {view.kind === "unknown" ? null : (
          <span className="bake-row-detail" aria-live="polite">
            {detailText(props, text)}
          </span>
        )}
        {props.recipeCard === null ? null : (
          <PageLink className="bake-row-recipe" to={props.recipeCard}>
            {text.tab.recipeCard}
            <span className="visually-hidden">
              {text.tab.recipeCardOf(level.productName, bakeSize(level, view))}
            </span>
          </PageLink>
        )}
      </div>
      <RowControls {...props} />
    </li>
  );
}

/**
 * Keeps the focus in a row or a list after a press: when the button that a
 * person pressed goes away with a change of `shown`, the first element inside
 * that matches the selector `target` takes the focus.
 */
function useKeptFocus<Element extends HTMLElement>(
  shown: string,
  target: string,
) {
  const row = React.useRef<Element>(null);
  const inside = React.useRef(false);
  React.useLayoutEffect(() => {
    const element = row.current;
    if (element === null || !inside.current) return;
    if (element.contains(document.activeElement)) return;
    element.querySelector<HTMLElement>(target)?.focus();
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

function detailText({ level, view, hand }: RowProps, text: BakesText): string {
  const words = text.tab;
  const counter =
    level.counterPieces === null ? null : words.onCounter(level.counterPieces);
  switch (view.kind) {
    case "proposal":
      return view.proposal.state === "open"
        ? words.proposed(view.proposal.quantityPieces)
        : words.approved(view.proposal.quantityPieces);
    case "unknown":
      return "";
    case "saving":
      return words.saving;
    case "baked":
      return bakedText(view.record, hand, words.baked, text);
    case "todo":
      return words.todo(
        words.trays(view.pieces / level.piecesPerGroup, level.piecesPerGroup),
        level.recipe?.bakeMinutes ?? null,
        counter,
        level.levelPieces,
      );
    case "enough":
      return words.enough(counter, level.levelPieces);
    case "uncounted":
      return words.uncounted(level.levelPieces);
  }
}

/** What a recorded bake says: a write that runs, or its count and its waste. */
function bakedText(
  record: BakeHandRecordView,
  hand: HandBakes,
  saved: string,
  text: BakesText,
): string {
  if (hand.running(record.recordId)) return text.tab.saving;
  const count = hand.counts.get(record.recordId)?.pieces ?? record.goodPieces;
  const wasted = wastedPieces(record, count);
  const words = count === record.goodPieces ? saved : text.tab.notSaved;
  return text.tab.withWaste(words, wasted);
}

function RowControls(props: RowProps): React.ReactNode {
  const { level, view, hand, mayBake } = props;
  const text = useMessages(BAKES_MESSAGES).tab;
  const common = useMessages(COMMON_MESSAGES);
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
            {text.openProposal}
          </Button>
        </div>
      );
    case "unknown":
      return mayBake ? (
        <div className="bake-row-controls">
          <Button
            className="bake-button"
            aria-label={text.tryAgainFor(name)}
            onClick={() => void hand.send(view.write)}
          >
            {common.tryAgain}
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
              aria-label={text.bakedPieces(view.pieces, name)}
              disabled
              focusableWhenDisabled
            >
              {text.baked}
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
              aria-label={text.bakedPieces(view.pieces, name)}
              onClick={() => props.bake(view.pieces)}
            >
              {text.baked}
            </Button>
          ) : null}
        </div>
      );
    case "enough":
      return mayBake ? (
        <div className="bake-row-controls">
          <Button
            className="bake-button"
            aria-label={text.bakeTrayOf(name)}
            onClick={props.chooseTray}
          >
            {text.bakeTray}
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
  const text = useMessages(BAKES_MESSAGES).tab;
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
      <span className="visually-hidden">{text.goodPieces(name)}</span>
    </output>
  );
  if (!mayBake) return <div className="bake-row-controls">{output}</div>;
  return (
    <div className="bake-row-controls">
      <Button
        className="bake-step"
        aria-label={text.oneLess(name)}
        onClick={() => step(-1)}
      >
        <Minus size="1em" strokeWidth={1.75} aria-hidden="true" />
      </Button>
      {output}
      <Button
        className="bake-step"
        aria-label={text.oneMore(name)}
        onClick={() => step(1)}
      >
        <Plus size="1em" strokeWidth={1.75} aria-hidden="true" />
      </Button>
      <Button
        className="bake-button bake-undo"
        aria-label={text.undoFor(name)}
        disabled={busy}
        focusableWhenDisabled
        onClick={() => {
          // Undo stands where Baked stood, so a double tap reaches it.
          if (Date.now() - shownAt.current <= DOUBLE_TAP_MS) return;
          keep?.();
          hand.undo(record);
        }}
      >
        {text.undo}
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
  const text = useMessages(BAKES_MESSAGES);
  const common = useMessages(COMMON_MESSAGES);
  const busy = hand.running(record.recordId);
  const name = text.tab.bakedAt(
    record.productName,
    timeText(record.recordedAt),
  );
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
      : (hand.problem(record.recordId)?.text ?? text.unknownEnd);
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
          {bakedText(record, hand, timeText(record.recordedAt), text)}
        </span>
      </div>
      {write === null ? (
        <BakedControls {...props} name={name} />
      ) : mayBake ? (
        <div className="bake-row-controls">
          <Button
            className="bake-button"
            aria-label={text.tab.tryAgainFor(name)}
            disabled={busy}
            focusableWhenDisabled
            onClick={() => void hand.send(write)}
          >
            {common.tryAgain}
          </Button>
        </div>
      ) : null}
    </li>
  );
}

function dayText(at: number): string {
  return new Intl.DateTimeFormat(portalLocale(), {
    weekday: "long",
    day: "numeric",
    month: "long",
  }).format(new Date(at));
}

function timeText(at: number): string {
  return new Intl.DateTimeFormat(portalLocale(), { timeStyle: "short" }).format(
    new Date(at),
  );
}
