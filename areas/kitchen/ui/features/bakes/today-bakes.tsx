import {
  usePagePhotos,
  type ProductPhotoIndex,
} from "@kiji-kinetics/ui/product-photos";
import React from "react";
import { defineMessages, type Language } from "@kiji-kinetics/std/language";
import { BAKE_TEXTS } from "@kiji-kinetics/control-api/texts/bakes";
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
import {
  ChartCard,
  GlanceTile,
  Ring,
  StateDots,
  StatePhotos,
  type StateTone,
} from "@kiji-kinetics/ui/charts";
import { useLanguage, useMessages } from "@kiji-kinetics/ui/language";
import { workspacePageText } from "@kiji-kinetics/ui/page-names";
import { BAKES_MESSAGES } from "./bakes-messages";
import { decideBake, readBakes, refusalText } from "./requests";
import { clockOfMinute } from "./plan-words";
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
 * counted stock is at its level is no work, so it has no row. A level whose
 * deadline for tomorrow (Plan 106 D8) is later today says so on its row.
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
/** The rings of the card of a shop with no level. */
const GHOST_RINGS = [0, 1, 2, 3, 4, 5];

function piecesEnglish(count: number): string {
  return count === 1 ? "1 piece" : `${count} pieces`;
}

const MESSAGES = defineMessages({
  en: {
    kind: "Bake",
    name: "Bakes",
    title: "On the counter",
    loading: "Loading…",
    failed: BAKES_MESSAGES.en.failed,
    noLevel: "No product to bake yet.",
    setLevels: "Add products",
    /** The pieces baked today, and the products below their level. */
    counter: (pieces: number, below: number) =>
      `${piecesEnglish(pieces)} baked today. ${
        below === 0
          ? "Each product is at its level."
          : below === 1
            ? "1 product is below its level."
            : `${below} products are below their level.`
      }`,
    more: (count: number, page: string) => `${count} more on ${page}`,
    tile: {
      unit: "to bake",
      failed: "Could not be read",
      noLevel: "No bake level yet",
      /** The pieces baked today, and the products in the oven now. */
      note: (pieces: number, baking: number) =>
        [...(baking > 0 ? [`${baking} baking`] : []), `${pieces} baked`].join(
          " · ",
        ),
    },
    state: {
      notCounted: "Not counted",
      full: "Full",
      baking: "Baking",
      good: "Good",
      bake: (pieces: number) => `Bake ${pieces}`,
      noBake: "No bake yet",
    },
    level: (level: number) => `Level ${level}`,
    ofLevel: (counter: number, level: number) => `${counter} of ${level}`,
    notCounted: "The counter stock is not counted.",
    onCounter: (counter: number, level: number) =>
      `${counter} on the counter, level ${level}`,
    noProposal: (stock: string) => `${stock}. No bake is proposed.`,
    noOven: (location: string) => `No oven at ${location}.`,
    shadow: (stock: string) => `${stock}. Shadow mode: the oven gets nothing.`,
    action: {
      bake: "Bake",
      open: "Open",
      start: "Start",
      approve: "Approve",
    },
    approvedNoRun: "Approved. No run yet.",
    shadowRun: BAKES_MESSAGES.en.run.shadowRun,
    bakeRun: BAKES_MESSAGES.en.run.bakeRun,
    run: (name: string, words: string) => `${name}: ${words.toLowerCase()}.`,
    withProblem: (words: string, problem: string) => `${words} ${problem}`,
    withDeadline: (note: string | null, time: string) =>
      `${note === null ? "" : `${note} · `}Decide by ${time} today`,
  },
  ja: {
    kind: "焼成",
    name: "焼成の情報",
    title: "店頭の商品",
    loading: "読み込み中…",
    failed: BAKES_MESSAGES.ja.failed,
    noLevel: "焼く商品がまだありません。",
    setLevels: "商品を追加",
    counter: (pieces, below) =>
      `今日は${pieces}個を焼成しました。${
        below === 0
          ? "すべての商品が目安に達しています。"
          : `${below}種類の商品が目安を下回っています。`
      }`,
    more: (count, page) => `${page}ページでほか${count}件を見る`,
    tile: {
      unit: "種類を焼成",
      failed: "読み込めませんでした",
      noLevel: "目安はまだありません",
      note: (pieces, baking) =>
        [
          ...(baking > 0 ? [`焼成中 ${baking}`] : []),
          `焼成済み ${pieces}個`,
        ].join("・"),
    },
    state: {
      notCounted: "未計数",
      full: "十分",
      baking: "焼成中",
      good: "問題なし",
      bake: (pieces) => `${pieces}個焼成`,
      noBake: "焼成予定なし",
    },
    level: (level) => `目安 ${level}`,
    ofLevel: (counter, level) => `${counter} / ${level}`,
    notCounted: "店頭在庫はまだ数えていません。",
    onCounter: (counter, level) => `店頭に${counter}個、目安${level}個`,
    noProposal: (stock) => `${stock}。焼成の提案はありません。`,
    noOven: (location) => `${location}にオーブンがありません。`,
    shadow: (stock) =>
      `${stock}。シャドーモードのため、オーブンには何も送りません。`,
    action: {
      bake: "焼成",
      open: "開く",
      start: "開始",
      approve: "承認",
    },
    approvedNoRun: "承認済みです。焼成はまだ始まっていません。",
    shadowRun: BAKES_MESSAGES.ja.run.shadowRun,
    bakeRun: BAKES_MESSAGES.ja.run.bakeRun,
    run: (name, words) => `${name}: ${words}。`,
    withProblem: (words, problem) => `${words}${problem}`,
    withDeadline: (note, time) =>
      `${note === null ? "" : `${note} · `}今日の${time}までに決めてください`,
  },
});

type Text = (typeof MESSAGES)["en"];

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
  const photos = usePagePhotos();
  const text = useMessages(MESSAGES);
  const language = useLanguage();
  return (
    <WorkRows
      kind={text.kind}
      name={text.name}
      content={bakeContent(
        loaded,
        props.bakesHref,
        approval,
        photos,
        text,
        language,
      )}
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

/**
 * What the ring of one product says below its numbers, and the color of its
 * dot on the tile: gray is not counted, green is enough, blue bakes now,
 * amber waits for a bake, and red has no bake to wait for.
 */
function counterState(
  level: BakeStockLevelView,
  proposal: BakeProposalView | undefined,
  text: Text["state"],
): Readonly<{ tone: CounterTone; words: string; mark: StateTone }> {
  if (level.counterPieces === null)
    return { tone: "accent", words: text.notCounted, mark: "muted" };
  if (level.counterPieces >= level.levelPieces)
    return { tone: "ok", words: text.full, mark: "ok" };
  if (proposal?.state === "approved")
    return { tone: "accent", words: text.baking, mark: "busy" };
  const pieces = proposal?.quantityPieces ?? level.toBakePieces;
  if (proposal !== undefined || level.workflowId === null)
    return pieces === null || pieces === 0
      ? { tone: "ok", words: text.good, mark: "ok" }
      : { tone: "accent", words: text.bake(pieces), mark: "warn" };
  return level.toBakePieces === 0
    ? { tone: "ok", words: text.good, mark: "ok" }
    : { tone: "bad", words: text.noBake, mark: "bad" };
}

/** The dots of the tile come in this order: the work first. */
const MARK_ORDER: readonly StateTone[] = ["bad", "warn", "busy", "muted", "ok"];

/**
 * The Counter tile of the strip: how many products wait for a bake, and their
 * photos. With no product to bake it is one dot for each product with a level.
 */
export function TodayCounterTile(
  props: Readonly<{ bakesHref: string }>,
): React.ReactNode {
  const { loaded } = useTodayBoard();
  const photos = usePagePhotos();
  const text = useMessages(MESSAGES);
  if (loaded.kind !== "ready")
    return (
      <GlanceTile
        title={text.title}
        to={props.bakesHref}
        value={null}
        note={loaded.kind === "loading" ? text.loading : text.tile.failed}
      >
        <StateDots marks={[]} empty={8} />
      </GlanceTile>
    );
  const board = loaded.value;
  const active = activeProposals(board);
  const products = board.levels
    .map((level) => ({
      id: level.inventoryItemId,
      title: level.productName,
      imageUrl: photos.byInventoryItem.get(level.inventoryItemId),
      tone: counterState(level, active.get(level.inventoryItemId), text.state)
        .mark,
    }))
    .sort(
      (left, right) =>
        MARK_ORDER.indexOf(left.tone) - MARK_ORDER.indexOf(right.tone),
    );
  const toBake = products.filter(
    ({ tone }) => tone === "warn" || tone === "bad",
  );
  const baking = products.filter(({ tone }) => tone === "busy").length;
  return (
    <GlanceTile
      title={text.title}
      to={props.bakesHref}
      value={products.length === 0 ? null : String(toBake.length)}
      unit={text.tile.unit}
      note={
        products.length === 0
          ? text.tile.noLevel
          : text.tile.note(bakedToday(board), baking)
      }
      oldSince={loaded.oldSince}
    >
      {toBake.length > 0 ? (
        <StatePhotos photos={toBake} />
      ) : (
        <StateDots marks={products.map(({ tone }) => tone)} empty={8} />
      )}
    </GlanceTile>
  );
}

export function TodayCounter(
  props: Readonly<{ bakesHref: string }>,
): React.ReactNode {
  const { loaded } = useTodayBoard();
  const photos = usePagePhotos();
  const text = useMessages(MESSAGES);
  const bakesName = workspacePageText("bakes", useLanguage()).title;
  if (loaded.kind === "loading")
    return <ChartCard title={text.title} line={text.loading} wide />;
  if (loaded.kind === "failed")
    return <ChartCard title={text.title} line={text.failed} wide />;
  const board = loaded.value;
  if (board.levels.length === 0)
    return (
      <ChartCard
        title={text.title}
        line={
          <>
            {text.noLevel}{" "}
            <ButtonLink variant="link" to={props.bakesHref}>
              {text.setLevels}
            </ButtonLink>
          </>
        }
        wide
      >
        {/* With no level, the card keeps its shape: rings with no product. */}
        <ul className="today-counter" aria-hidden="true">
          {GHOST_RINGS.map((ring) => (
            <li key={ring}>
              <Ring size={92} share={0} tone="ok" />
            </li>
          ))}
        </ul>
      </ChartCard>
    );
  const active = activeProposals(board);
  const items = board.levels.map((level) => ({
    level,
    state: counterState(level, active.get(level.inventoryItemId), text.state),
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
      title={text.title}
      line={
        <>
          {text.counter(baked, below)}
          {more > 0 ? (
            <>
              {" "}
              <ButtonLink variant="link" to={props.bakesHref}>
                {text.more(more, bakesName)}
              </ButtonLink>
            </>
          ) : null}
        </>
      }
      oldSince={loaded.oldSince}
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
                ? text.level(level.levelPieces)
                : text.ofLevel(level.counterPieces, level.levelPieces)}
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
  photos: ProductPhotoIndex,
  text: Text,
  language: Language,
): WorkListContent {
  if (loaded.kind === "loading") return { kind: "loading" };
  if (loaded.kind === "failed") return { kind: "unavailable" };
  return {
    kind: "ready",
    rows: bakeRows(loaded.value, bakesHref, approval, photos, text, language),
  };
}

/** One row for each level, in the order of the levels, with its photo. */
function bakeRows(
  board: BakeBoard,
  bakesHref: string,
  approval: Approval,
  photos: ProductPhotoIndex,
  text: Text,
  language: Language,
): readonly WorkListRow[] {
  const active = activeProposals(board);
  const now = Date.now();
  return board.levels.map((level) => {
    const proposal = active.get(level.inventoryItemId);
    const row =
      proposal === undefined
        ? levelRow(level, bakesHref, text)
        : proposalRow(proposal, board, bakesHref, approval, text, language);
    const deadline = deadlineToday(level, now);
    return {
      ...row,
      note:
        deadline === null ? row.note : text.withDeadline(row.note, deadline),
      picture: (
        <ProductThumb
          title={level.productName}
          imageUrl={photos.byInventoryItem.get(level.inventoryItemId)}
        />
      ),
    };
  });
}

/**
 * Plan 106 D8: the time of the deadline of tomorrow's level, when it is on
 * the day before and still ahead on this screen's clock; else null.
 */
function deadlineToday(level: BakeStockLevelView, now: number): string | null {
  const minute = level.decideByMinute;
  if (minute === null || minute >= 0) return null;
  const at = startOfDay(now) + (1440 + minute) * 60_000;
  return now < at ? clockOfMinute(minute) : null;
}

/**
 * A product with no active proposal. Only a counted stock at its level means
 * that there is nothing to bake. A proposal opens on the first fall below the
 * level, so a stock can be low with none, for example after a rejection.
 */
function levelRow(
  level: BakeStockLevelView,
  bakesHref: string,
  text: Text,
): WorkListRow {
  const counter = level.counterPieces;
  const toBake = level.toBakePieces;
  const byHand = level.workflowId === null;
  const enough = toBake === 0;
  const stock =
    counter === null
      ? text.notCounted
      : text.onCounter(counter, level.levelPieces);
  return {
    id: level.inventoryItemId,
    title: level.productName,
    note: toBake === null || enough || byHand ? stock : text.noProposal(stock),
    amount: enough ? "0" : byHand ? (toBake?.toString() ?? null) : null,
    quiet: enough,
    action: enough
      ? null
      : {
          kind: "open",
          label:
            byHand && toBake !== null ? text.action.bake : text.action.open,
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
  text: Text,
  language: Language,
): WorkListRow {
  const row: WorkListRow = {
    id: proposal.inventoryItemId,
    title: proposal.productName,
    note: null,
    amount: String(proposal.quantityPieces),
    quiet: false,
    action: { kind: "open", label: text.action.open, to: bakesHref },
    problem: null,
  };
  if (proposal.state === "approved")
    return { ...row, note: approvedNote(proposal, board, text, language) };
  if (proposal.oven === null)
    return { ...row, note: text.noOven(proposal.kitchenLocation) };
  // A location with no authority of its own is in shadow mode.
  const bakes = board.authority.some(
    (item) =>
      item.kitchenLocation === proposal.kitchenLocation &&
      item.mode === "approval",
  );
  const stock = text.onCounter(proposal.stockAvailable, proposal.stockLevel);
  const note = bakes ? stock : text.shadow(stock);
  if (!board.access.mayDecide) return { ...row, note };
  const state = approval.state(proposal.proposalId);
  return {
    ...row,
    note,
    action: {
      kind: "write",
      label: bakes ? text.action.start : text.action.approve,
      busy: state.kind === "running",
      run: () => void approval.run(proposal.proposalId, null),
    },
    problem:
      state.kind === "failed" ? refusalText(language, state.error) : null,
  };
}

/** What became of an approved proposal. An approval alone is not a bake. */
function approvedNote(
  proposal: BakeProposalView,
  board: BakeBoard,
  text: Text,
  language: Language,
): string {
  const run = board.runs.find(
    (item) => item.proposalId === proposal.proposalId,
  );
  if (run === undefined) return text.approvedNoRun;
  const name = run.mode === "shadow" ? text.shadowRun : text.bakeRun;
  const words = text.run(name, runStateWords(run, language));
  return run.problem === null
    ? words
    : text.withProblem(words, BAKE_TEXTS.in(language, run.problem.message));
}
