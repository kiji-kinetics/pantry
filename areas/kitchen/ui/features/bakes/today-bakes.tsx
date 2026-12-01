import { usePagePhotos } from "@kiji-kinetics/ui/product-photos";
import React from "react";
import type {
  BakeBoard,
  BakeProposalView,
  BakeStockLevelView,
} from "@kiji-kinetics/kitchen-control-api";

import {
  ButtonLink,
  ProductThumb,
  WorkRows,
  startOfDay,
  useLatestRead,
  useMutation,
  type Mutation,
  type WorkListContent,
  type WorkListRow,
} from "@kiji-kinetics/ui/index";
import { ChartCard, Ring } from "@kiji-kinetics/ui/charts";
import { decideBake, readBakes, refusalText } from "./requests";
import { runStateWords } from "./run-words";
import "./today-bakes.css";

/**
 * The bakes of the Today page, from one read of the bake board.
 *
 * `TodayBakes` is the Bake rows of the To do list: each fresh product below
 * its stock level, and how many pieces to bake now. A product that a person
 * bakes by hand shows the number of the Platform, and "Bake" opens the Bakes
 * page, which records the bake. A product with an open proposal shows its
 * quantity, and a person who may decide approves it here, as "Approve bake"
 * does on the Bakes page. The label is "Start" only where an approval sends
 * the bake to the oven; in shadow mode it is "Approve". A product whose
 * counted stock is at its level is no work, so it has no row.
 *
 * `TodayCounter` is the "On the counter" card: each product with a level, its
 * photo in a ring that fills with the counter stock against the level, and
 * one word for what happens next.
 *
 * `TodayBakeBoard` reads the board for both, again each minute while the
 * page is on screen. A closed page reads nothing.
 */

const REFRESH_MS = 60_000;
/** The card shows this many products; the Bakes page shows each one. */
const SHOWN_PRODUCTS = 8;

type Approval = Mutation<string, null, void>;

type TodayBoard = Readonly<{
  loaded: ReturnType<typeof useLatestRead<BakeBoard>>["read"];
  approval: Approval;
}>;

const TodayBoardContext = React.createContext<TodayBoard | null>(null);

function useTodayBoard(): TodayBoard {
  const board = React.useContext(TodayBoardContext);
  if (board === null)
    throw new Error("A Today bake block needs TodayBakeBoard above it.");
  return board;
}

/** Reads the bake board for the bake blocks of Today below it. */
export function TodayBakeBoard(
  props: Readonly<{ organisationId: string; children: React.ReactNode }>,
): React.ReactNode {
  const { organisationId } = props;
  const read = React.useCallback(
    (signal: AbortSignal) => readBakes(organisationId, signal),
    [organisationId],
  );
  const { read: loaded, reload } = useLatestRead(read, {
    everyMs: REFRESH_MS,
    pauseWhenHidden: true,
  });
  const approval: Approval = useMutation(
    (_input: null, idempotencyKey: string, proposalId: string) =>
      decideBake(
        organisationId,
        proposalId,
        { decision: "approve" },
        idempotencyKey,
      ),
    () => reload(),
  );
  const board = React.useMemo(() => ({ loaded, approval }), [loaded, approval]);
  return (
    <TodayBoardContext.Provider value={board}>
      {props.children}
    </TodayBoardContext.Provider>
  );
}

export function TodayBakes(
  props: Readonly<{ bakesHref: string }>,
): React.ReactNode {
  const { loaded, approval } = useTodayBoard();
  return (
    <WorkRows
      kind="Bake"
      name="Bakes"
      content={bakeContent(loaded, props.bakesHref, approval)}
    />
  );
}

/** The proposal of each product that is open or approved. */
function activeProposals(
  board: BakeBoard,
): ReadonlyMap<string, BakeProposalView> {
  const active = new Map<string, BakeProposalView>();
  for (const proposal of board.proposals) {
    if (proposal.state === "open" || proposal.state === "approved")
      active.set(proposal.inventoryItemId, proposal);
  }
  return active;
}

/** The good pieces of the bakes that ended since the start of the day. */
function bakedToday(board: BakeBoard): number {
  const dayStart = startOfDay(board.readAt);
  let pieces = 0;
  for (const run of board.runs) {
    if (run.mode === "approval" && (run.endedAt ?? 0) >= dayStart)
      pieces += run.goodPieces ?? 0;
  }
  for (const record of board.handRecords) {
    if (record.state === "recorded" && record.recordedAt >= dayStart)
      pieces += record.goodPieces;
  }
  return pieces;
}

type CounterTone = "accent" | "ok" | "bad";

/** What the ring of one product says below its numbers. */
function counterState(
  level: BakeStockLevelView,
  proposal: BakeProposalView | undefined,
): Readonly<{ tone: CounterTone; words: string }> {
  if (level.counterPieces === null)
    return { tone: "accent", words: "Not counted" };
  if (level.counterPieces >= level.levelPieces)
    return { tone: "ok", words: "Full" };
  if (proposal?.state === "approved")
    return { tone: "accent", words: "Baking" };
  const pieces = proposal?.quantityPieces ?? level.toBakePieces;
  if (proposal !== undefined || level.workflowId === null)
    return pieces === null || pieces === 0
      ? { tone: "ok", words: "Good" }
      : { tone: "accent", words: `Bake ${pieces}` };
  return level.toBakePieces === 0
    ? { tone: "ok", words: "Good" }
    : { tone: "bad", words: "No bake yet" };
}

export function TodayCounter(
  props: Readonly<{ bakesHref: string }>,
): React.ReactNode {
  const { loaded } = useTodayBoard();
  const photos = usePagePhotos();
  if (loaded.kind === "loading")
    return <ChartCard title="On the counter" line="Loading…" wide />;
  if (loaded.kind === "failed")
    return (
      <ChartCard
        title="On the counter"
        line="The bakes could not be read."
        wide
      />
    );
  const board = loaded.value;
  if (board.levels.length === 0)
    return (
      <ChartCard
        title="On the counter"
        line={
          <>
            No product has a stock level.{" "}
            <ButtonLink variant="link" to={props.bakesHref}>
              Set stock levels
            </ButtonLink>
          </>
        }
        wide
      />
    );
  const active = activeProposals(board);
  const items = board.levels.map((level) => ({
    level,
    state: counterState(level, active.get(level.inventoryItemId)),
  }));
  // The products with something to do come first, as in the To do list.
  const ordered = [
    ...items.filter((item) => item.state.tone !== "ok"),
    ...items.filter((item) => item.state.tone === "ok"),
  ];
  const below = items.filter(
    (item) =>
      item.level.counterPieces !== null &&
      item.level.counterPieces < item.level.levelPieces,
  ).length;
  const baked = bakedToday(board);
  const more = ordered.length - SHOWN_PRODUCTS;
  return (
    <ChartCard
      title="On the counter"
      line={
        <>
          {baked === 1 ? "1 piece" : `${baked} pieces`} baked today.{" "}
          {below === 0
            ? "Each product is at its level."
            : below === 1
              ? "1 product is below its level."
              : `${below} products are below their level.`}
          {more > 0 ? (
            <>
              {" "}
              <ButtonLink variant="link" to={props.bakesHref}>
                {more} more on Bakes
              </ButtonLink>
            </>
          ) : null}
        </>
      }
      wide
    >
      <ul className="today-counter">
        {ordered.slice(0, SHOWN_PRODUCTS).map(({ level, state }) => (
          <li key={level.inventoryItemId}>
            <Ring
              size={92}
              share={
                level.counterPieces === null
                  ? 0
                  : level.counterPieces / level.levelPieces
              }
              tone={state.tone}
            >
              <ProductThumb
                title={level.productName}
                imageUrl={photos.byInventoryItem.get(level.inventoryItemId)}
                size="row"
              />
            </Ring>
            <strong>{level.productName}</strong>
            <span className="today-counter-count">
              {level.counterPieces === null
                ? `Level ${level.levelPieces}`
                : `${level.counterPieces} of ${level.levelPieces}`}
            </span>
            <span className="today-counter-state" data-tone={state.tone}>
              {state.words}
            </span>
          </li>
        ))}
      </ul>
    </ChartCard>
  );
}

function bakeContent(
  loaded: TodayBoard["loaded"],
  bakesHref: string,
  approval: Approval,
): WorkListContent {
  if (loaded.kind === "loading") return { kind: "loading" };
  if (loaded.kind === "failed") return { kind: "unavailable" };
  return {
    kind: "ready",
    rows: bakeRows(loaded.value, bakesHref, approval),
  };
}

/** One row for each level, in the order of the levels. */
function bakeRows(
  board: BakeBoard,
  bakesHref: string,
  approval: Approval,
): readonly WorkListRow[] {
  const active = activeProposals(board);
  return board.levels.map((level) => {
    const proposal = active.get(level.inventoryItemId);
    return proposal === undefined
      ? levelRow(level, bakesHref)
      : proposalRow(proposal, board, bakesHref, approval);
  });
}

/**
 * A product with no active proposal. Only a counted stock at its level means
 * that there is nothing to bake. A proposal opens on the first fall below the
 * level, so a stock can be low with none, for example after a rejection.
 */
function levelRow(level: BakeStockLevelView, bakesHref: string): WorkListRow {
  const counter = level.counterPieces;
  const toBake = level.toBakePieces;
  const byHand = level.workflowId === null;
  const enough = toBake === 0;
  const stock =
    counter === null
      ? "The counter stock is not counted."
      : `${counter} on the counter, level ${level.levelPieces}`;
  return {
    id: level.inventoryItemId,
    title: level.productName,
    note:
      toBake === null || enough || byHand
        ? stock
        : `${stock}. No bake is proposed.`,
    amount: enough ? "0" : byHand ? (toBake?.toString() ?? null) : null,
    quiet: enough,
    action: enough
      ? null
      : {
          kind: "open",
          label: byHand && toBake !== null ? "Bake" : "Open",
          to: bakesHref,
        },
    problem: null,
  };
}

function proposalRow(
  proposal: BakeProposalView,
  board: BakeBoard,
  bakesHref: string,
  approval: Approval,
): WorkListRow {
  const row: WorkListRow = {
    id: proposal.inventoryItemId,
    title: proposal.productName,
    note: null,
    amount: String(proposal.quantityPieces),
    quiet: false,
    action: { kind: "open", label: "Open", to: bakesHref },
    problem: null,
  };
  if (proposal.state === "approved")
    return { ...row, note: approvedNote(proposal, board) };
  if (proposal.oven === null)
    return { ...row, note: `No oven at ${proposal.kitchenLocation}.` };
  // A location with no authority of its own is in shadow mode.
  const bakes = board.authority.some(
    (item) =>
      item.kitchenLocation === proposal.kitchenLocation &&
      item.mode === "approval",
  );
  const stock = `${proposal.stockAvailable} on the counter, level ${proposal.stockLevel}`;
  const note = bakes ? stock : `${stock}. Shadow mode: the oven gets nothing.`;
  if (!board.access.mayDecide) return { ...row, note };
  const state = approval.state(proposal.proposalId);
  return {
    ...row,
    note,
    action: {
      kind: "write",
      label: bakes ? "Start" : "Approve",
      busy: state.kind === "running",
      run: () => void approval.run(proposal.proposalId, null),
    },
    problem: state.kind === "failed" ? refusalText(state.error) : null,
  };
}

/** What became of an approved proposal. An approval alone is not a bake. */
function approvedNote(proposal: BakeProposalView, board: BakeBoard): string {
  const run = board.runs.find(
    (item) => item.proposalId === proposal.proposalId,
  );
  if (run === undefined) return "Approved. No run yet.";
  const name = run.mode === "shadow" ? "Shadow run" : "Bake run";
  const words = `${name}: ${runStateWords(run).toLowerCase()}.`;
  return run.problem === null ? words : `${words} ${run.problem.message}`;
}
