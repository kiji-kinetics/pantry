import React from "react";

import type { HomeSnapshot } from "@kiji-kinetics/control-api/portal/home";
import { parseHomeResponse } from "@kiji-kinetics/control-api/portal/home";
import {
  ControlApiError,
  controlRead,
  lastControlRead,
} from "@kiji-kinetics/control/portal/control-client";
import { homePath } from "@kiji-kinetics/control/portal/control-paths";
import type { ControlErrorKind } from "@kiji-kinetics/control-api/portal/errors";
import type { PageContent } from "@kiji-kinetics/control/portal/page-content";
import {
  EmptyState,
  Notice,
  RecoverableError,
  formatRelativeTime,
} from "@kiji-kinetics/ui/page-components";
import {
  OPERATIONS_SECTION_ID,
  workspacePagePath,
  workspaceResourcePath,
} from "@kiji-kinetics/ui/route";
import {
  readCommerceProblemCounts,
  type CommerceProblemCount,
} from "@kiji-kinetics/area-commerce-contract/ui/features/commerce/entity-plane/api";
import {
  WorkList,
  WorkRows,
  type WorkListAction,
  type WorkListRow,
} from "@kiji-kinetics/ui/index";
import { GlanceStrip } from "@kiji-kinetics/ui/charts";
import type { Variant } from "@kiji-kinetics/type-utils";
import { assertNever } from "@kiji-kinetics/std";
import { defineMessages, type Language } from "@kiji-kinetics/std/language";
import { COMMON_MESSAGES } from "@kiji-kinetics/ui/common-messages";
import { useLanguage, useMessages } from "@kiji-kinetics/ui/language";
import { portalLanguage, portalLocale } from "@kiji-kinetics/ui/language-state";
import type {
  HomeAttentionItem,
  HomeBlocker,
  HomeDestination,
  HomeSourceObservation,
} from "@kiji-kinetics/control-api";
import { HOME_TEXTS } from "@kiji-kinetics/control-api/texts/home";
import { WaitingOperations } from "../features/operation-decisions/waiting-operations";
import { isPantryHomeAttention } from "./home-attention";
import "./home.css";

const MESSAGES = defineMessages({
  en: {
    unavailable: "Today is unavailable",
    roleCannotView: "Your role cannot view this workspace.",
    readFailed: "Today could not be read.",
    dataDelayed: "Some connected data is delayed.",
    /** The sentence after `dataDelayed`, with its gap. */
    lastObserved: (time: string) => ` Last observed ${time}.`,
    preparing: "Preparing your daily brief",
    loading: "Loading current work and operating facts…",
    refreshing: "Refreshing the daily brief…",
    shopNow: "The shop now",
    toDo: "To do",
    nothingNeedsYou: "Nothing needs you now.",
    nothingElseNeedsYou: "Nothing else needs you now.",
    /** The day of the read: "Monday 30 November." */
    today: (date: string) => `${date}.`,
    thingsNeedYou: (count: number) =>
      count === 1 ? " 1 thing needs you." : ` ${count} things need you.`,
    approve: "Approve",
    approvals: "Approvals",
    problem: "Problem",
    problems: "Problems",
    open: "Open",
    attentionReason: (status: string, reason: string) => `${status}. ${reason}`,
    attentionNote: (reason: string, resource: string, time: string) =>
      `${reason} ${resource}, ${time}`,
    commerceUnread: "Payments and shipments could not be checked",
    paymentsFailed: (count: number) =>
      count === 1 ? "1 payment failed" : `${count} payments failed`,
    shipmentsDelayed: (count: number) =>
      count === 1 ? "1 shipment is delayed" : `${count} shipments are delayed`,
    dataFreshness: "Data freshness",
    attentionStatus: {
      awaiting_review: "Awaiting review",
      blocked: "Blocked",
      failed: "Failed",
      uncertain: "Outcome uncertain",
    } satisfies Record<HomeAttentionItem["status"], string>,
    source: {
      commerce: "Commerce",
      governed_work: "Approval workflow",
      workspace_readiness: "Workspace readiness",
    } satisfies Record<HomeSourceObservation["kind"], string>,
    sourceStatus: {
      current: "Current",
      delayed: "Delayed",
      unavailable: "Unavailable",
    } satisfies Record<HomeSourceObservation["status"], string>,
  },
  ja: {
    unavailable: "今日のページを表示できません",
    roleCannotView: "あなたの役割では、このワークスペースを表示できません。",
    readFailed: "今日のページを読み込めませんでした。",
    dataDelayed: "接続先のデータの一部が遅れています。",
    lastObserved: (time) => `最終確認: ${time}。`,
    preparing: "今日の概要を準備しています",
    loading: "現在の作業と営業データを読み込んでいます…",
    refreshing: "今日の概要を更新しています…",
    shopNow: "いまの店の状況",
    toDo: "やること",
    nothingNeedsYou: "いま対応が必要なことはありません。",
    nothingElseNeedsYou: "ほかに対応が必要なことはありません。",
    today: (date) => `${date}。`,
    thingsNeedYou: (count) => `対応が必要なことが${count}件あります。`,
    approve: "承認",
    approvals: "承認待ちの項目",
    problem: "問題",
    problems: "問題の一覧",
    open: "開く",
    attentionReason: (status, reason) => `${status}。${reason}`,
    attentionNote: (reason, resource, time) => `${reason} ${resource}、${time}`,
    commerceUnread: "支払いと配送を確認できませんでした",
    paymentsFailed: (count) => `支払いが${count}件失敗しました`,
    shipmentsDelayed: (count) => `配送が${count}件遅れています`,
    dataFreshness: "データの更新状況",
    attentionStatus: {
      awaiting_review: "確認待ち",
      blocked: "ブロック中",
      failed: "失敗",
      uncertain: "結果が不明",
    },
    source: {
      commerce: "販売",
      governed_work: "承認フロー",
      workspace_readiness: "ワークスペースの準備状況",
    },
    sourceStatus: {
      current: "最新",
      delayed: "遅延",
      unavailable: "利用できません",
    },
  },
});

type HomeMessages = (typeof MESSAGES)["en"];

/**
 * The addresses of Home's links. The Approvals and activity section is on
 * Home only when the workspace is not setting up; with no section, a link to
 * it would change only the address, so Home shows none.
 */
type HomeLinks = Readonly<{
  organisationHandle: string;
  workspaceHandle: string;
  operationsOnPage: boolean;
}>;

/**
 * The blocks of Today that an area owns. The page table loads each one, so
 * this page imports no area code. `now` holds the tiles of the strip
 * (`GlanceTile`); `bake`, `order` and `pack` are the rows of the To do list
 * (`WorkRows`); `sales`, `counter`, `stock`, `money`, `mix` and `hours` are
 * the cards of the board. `frame` goes around them all: it holds the reads
 * that two blocks share.
 */
export type TodayBlocks = Readonly<{
  frame: (content: React.ReactNode) => React.ReactNode;
  now: Readonly<{
    kitchen: React.ReactNode;
    pack: React.ReactNode;
    counter: React.ReactNode;
    stock: React.ReactNode;
    sales: React.ReactNode;
  }>;
  bake: React.ReactNode;
  order: React.ReactNode;
  pack: React.ReactNode;
  aiBalance: React.ReactNode;
  sales: React.ReactNode;
  counter: React.ReactNode;
  stock: React.ReactNode;
  money: React.ReactNode;
  mix: React.ReactNode;
  hours: React.ReactNode;
}>;

/**
 * Today, the first page of a workspace: the shop now, what needs the person,
 * then how the shop does. The strip is one tile for each part of the work of
 * the day, with one large figure and one picture, for a look from across the
 * room. To do is one list of work with one action for each row
 * (`WorkList`): what to approve, bake, order and pack, and what went wrong.
 * The board below it is one card for each part of the business. Both show for
 * an active workspace; while a workspace sets up, the checklist above this
 * page owns the story.
 */
export function HomePage(props: {
  readonly organisationId: string;
  readonly organisationHandle: string;
  readonly workspaceHandle: string;
  /** Whether the Approvals and activity section is on this page. */
  readonly operationsOnPage: boolean;
  readonly blocks: TodayBlocks;
}): React.ReactNode {
  const [content, setContent] = React.useState<HomePageContent>({
    kind: "loading",
  });
  const [commerceProblems, setCommerceProblems] =
    React.useState<CommerceProblemsState>({ kind: "loading" });
  const requestRevision = React.useRef(0);
  const aggregationRequestRevision = React.useRef(0);
  React.useEffect(
    beginHomePageLoad.bind(
      null,
      props.organisationId,
      requestRevision,
      setContent,
    ),
    [props.organisationId],
  );
  React.useEffect(
    beginCommerceProblemsLoad.bind(
      null,
      props.organisationId,
      aggregationRequestRevision,
      setCommerceProblems,
    ),
    [props.organisationId],
  );
  return (
    <HomePageView
      links={{
        organisationHandle: props.organisationHandle,
        workspaceHandle: props.workspaceHandle,
        operationsOnPage: props.operationsOnPage,
      }}
      content={content}
      blocks={props.blocks}
      commerceProblems={commerceProblems}
      retry={retryHomePage.bind(
        null,
        props.organisationId,
        requestRevision,
        setContent,
        aggregationRequestRevision,
        setCommerceProblems,
      )}
    />
  );
}

function HomePageView(props: {
  readonly links: HomeLinks;
  readonly content: HomePageContent;
  readonly blocks: TodayBlocks;
  readonly commerceProblems: CommerceProblemsState;
  readonly retry: () => void;
}): React.ReactNode {
  const messages = useMessages(MESSAGES);
  switch (props.content.kind) {
    case "loading":
      return <HomeLoading />;
    case "ready":
      return (
        <HomeReady
          links={props.links}
          content={props.content}
          blocks={props.blocks}
          commerceProblems={props.commerceProblems}
          messages={messages}
        />
      );
    case "failed":
      return (
        <RecoverableError
          message={props.content.problem}
          action={
            <button type="button" onClick={props.retry}>
              {props.content.recovery.label}
            </button>
          }
        />
      );
    case "unauthorized":
      return (
        <EmptyState
          title={messages.unavailable}
          detail={props.content.reason}
          action={null}
        />
      );
    default:
      return assertNever(props.content, "Unhandled Home value");
  }
}

/** Home has no empty state: an Organisation with nothing to show still has its sections. */
type HomePageContent = Variant<
  PageContent<HomeSnapshot>,
  "loading" | "ready" | "failed" | "unauthorized"
>;

type HomeRequestRevision = { current: number };
type HomeContentSetter = React.Dispatch<React.SetStateAction<HomePageContent>>;

/** The commerce counts of the Problems block. A count is null when its read failed. */
type CommerceProblemsState =
  | Readonly<{ kind: "loading" }>
  | Readonly<{ kind: "ready"; counts: readonly CommerceProblemCount[] }>;

function beginHomePageLoad(
  organisationId: string,
  requestRevision: HomeRequestRevision,
  setContent: HomeContentSetter,
): () => void {
  void loadHomePage(organisationId, requestRevision, setContent, "initial");
  return invalidateHomePageRequest.bind(null, requestRevision);
}

function retryHomePage(
  organisationId: string,
  requestRevision: HomeRequestRevision,
  setContent: HomeContentSetter,
  aggregationRequestRevision: HomeRequestRevision,
  setCommerceProblems: React.Dispatch<
    React.SetStateAction<CommerceProblemsState>
  >,
): void {
  void loadHomePage(organisationId, requestRevision, setContent, "refresh");
  void loadCommerceProblems(
    organisationId,
    aggregationRequestRevision,
    setCommerceProblems,
  );
}

function beginCommerceProblemsLoad(
  organisationId: string,
  requestRevision: HomeRequestRevision,
  setState: React.Dispatch<React.SetStateAction<CommerceProblemsState>>,
): () => void {
  void loadCommerceProblems(organisationId, requestRevision, setState);
  return invalidateHomePageRequest.bind(null, requestRevision);
}

async function loadCommerceProblems(
  organisationId: string,
  requestRevision: HomeRequestRevision,
  setState: React.Dispatch<React.SetStateAction<CommerceProblemsState>>,
): Promise<void> {
  const revision = ++requestRevision.current;
  setState({ kind: "loading" });
  const counts = await readCommerceProblemCounts(organisationId);
  if (requestRevision.current === revision) setState({ kind: "ready", counts });
}

async function loadHomePage(
  organisationId: string,
  requestRevision: HomeRequestRevision,
  setContent: HomeContentSetter,
  mode: "initial" | "refresh",
): Promise<void> {
  const revision = ++requestRevision.current;
  setContent(
    mode === "initial"
      ? lastHomeContent(organisationId)
      : refreshingPageContent,
  );
  try {
    const home = parseHomeResponse(await controlRead(homePath(organisationId)));
    if (requestRevision.current !== revision) return;
    setContent(readyHomeContent(home, false));
  } catch (error) {
    if (requestRevision.current !== revision) return;
    const kind = error instanceof ControlApiError ? error.kind : null;
    setContent(homeFailureContent(kind, portalLanguage()));
  }
}

/** The ready page. Its text is in the language of the Portal when the read ends. */
function readyHomeContent(
  home: HomeSnapshot,
  updating: boolean,
): Variant<PageContent<HomeSnapshot>, "ready"> {
  return {
    kind: "ready",
    data: home,
    freshness: homeFreshness(home, MESSAGES[portalLanguage()]),
    updating,
  };
}

/**
 * What an earlier visit read for this Organisation, shown while the read
 * runs again. Without an earlier visit the page shows that it is loading.
 */
function lastHomeContent(organisationId: string): HomePageContent {
  const last = lastControlRead(homePath(organisationId));
  if (last === undefined) return { kind: "loading" };
  try {
    return readyHomeContent(parseHomeResponse(last), true);
  } catch {
    return { kind: "loading" };
  }
}

function invalidateHomePageRequest(requestRevision: HomeRequestRevision): void {
  requestRevision.current += 1;
}

function refreshingPageContent(content: HomePageContent): HomePageContent {
  return content.kind === "ready"
    ? { ...content, updating: true }
    : { kind: "loading" };
}

function homeFailureContent(
  errorKind: ControlErrorKind | null,
  language: Language,
): Variant<PageContent<HomeSnapshot>, "failed" | "unauthorized"> {
  const messages = MESSAGES[language];
  if (errorKind === "forbidden") {
    return { kind: "unauthorized", reason: messages.roleCannotView };
  }
  return {
    kind: "failed",
    problem: messages.readFailed,
    recovery: { label: COMMON_MESSAGES[language].tryAgain },
  };
}

function homeFreshness(
  home: HomeSnapshot,
  messages: HomeMessages,
): Variant<PageContent<HomeSnapshot>, "ready">["freshness"] {
  const delayed = home.sourceObservations.find(sourceObservationIsDelayed);
  if (delayed?.observedAt !== null && delayed?.observedAt !== undefined) {
    return {
      kind: "delayed",
      observedAt: delayed.observedAt,
      explanation: messages.dataDelayed,
    };
  }
  return { kind: "current" };
}

function sourceObservationIsCurrent(
  observation: HomeSourceObservation,
): boolean {
  return observation.status === "current";
}

function sourceObservationIsDelayed(
  observation: HomeSourceObservation,
): boolean {
  return observation.status === "delayed";
}

function HomeLoading(): React.ReactNode {
  const messages = useMessages(MESSAGES);
  return (
    <section
      className="portal-band home-section"
      aria-labelledby="home-loading-title"
      aria-busy="true"
    >
      <h2 id="home-loading-title">{messages.preparing}</h2>
      <p role="status">{messages.loading}</p>
    </section>
  );
}

function HomeReady(props: {
  readonly links: HomeLinks;
  readonly content: Variant<PageContent<HomeSnapshot>, "ready">;
  readonly blocks: TodayBlocks;
  readonly commerceProblems: CommerceProblemsState;
  readonly messages: HomeMessages;
}): React.ReactNode {
  const { messages } = props;
  // The server words the rows of this read; Today shows them in the
  // person's language (`HOME_TEXTS`).
  const language = useLanguage();
  const snapshot = props.content.data;
  const lifecycle = snapshot.workspace.lifecycle;
  const active = lifecycle === "active";
  /* While configuring, the setup checklist above this page owns the whole
   * story; the blocks of the day, the freshness and an empty Problems list
   * are operational concepts that cannot be true yet. A problem with real
   * content always shows; it is the empty states that wait. */
  const settingUp = lifecycle === "configuring";
  const problems: readonly WorkListRow[] = [
    ...snapshot.attention
      .filter(isPantryHomeAttention)
      .map(attentionRow.bind(null, props.links, messages, language)),
    ...(settingUp
      ? []
      : snapshot.blockers
          .filter(isPantryHomeBlocker)
          .map(blockerRow.bind(null, props.links, language))),
    ...(active
      ? commerceProblemRows(props.links, messages, props.commerceProblems)
      : []),
  ];
  const isApproval = (row: WorkListRow): boolean =>
    row.kind === messages.approve;
  const [rows, setRows] = React.useState(0);
  const [cards, setCards] = React.useState(0);
  const waiting = rows + cards;
  const problemRows = (
    <WorkRows
      kind={messages.problem}
      name={messages.problems}
      content={{ kind: "ready", rows: problems }}
    />
  );
  if (!active)
    return (
      <div className="today">
        {renderHomeFreshness(props.content, active, messages)}
        {problems.length === 0 ? null : (
          <WorkList title={messages.toDo} empty={messages.nothingNeedsYou}>
            {problemRows}
          </WorkList>
        )}
        {settingUp
          ? null
          : renderHomeSources(snapshot.sourceObservations, messages)}
      </div>
    );
  /* The order is fixed: the shop now, as one strip of tiles; what needs the
   * person, in the order of the day (approve, bake, order, pack), then what
   * went wrong; then how the shop does (style-guide.md, Today). */
  const { blocks } = props;
  return blocks.frame(
    <div className="today">
      {renderHomeFreshness(props.content, active, messages)}
      <p className="today-brief">
        {todayWords(props.content.data.generatedAt, messages)}
        {waiting === 0 ? null : messages.thingsNeedYou(waiting)}
      </p>
      <GlanceStrip label={messages.shopNow}>
        {blocks.now.kitchen}
        {blocks.now.pack}
        {blocks.now.counter}
        {blocks.now.stock}
        {blocks.now.sales}
      </GlanceStrip>
      <WaitingOperations
        organisationId={snapshot.workspace.organisationId}
        onCount={setCards}
      />
      <WorkList
        title={messages.toDo}
        empty={
          cards === 0 ? messages.nothingNeedsYou : messages.nothingElseNeedsYou
        }
        onCount={setRows}
      >
        <WorkRows
          kind={messages.approve}
          name={messages.approvals}
          content={{ kind: "ready", rows: problems.filter(isApproval) }}
        />
        {blocks.bake}
        {blocks.order}
        {blocks.pack}
        <WorkRows
          kind={messages.problem}
          name={messages.problems}
          content={{
            kind: "ready",
            rows: problems.filter((row) => !isApproval(row)),
          }}
        />
        {blocks.aiBalance}
      </WorkList>
      <div className="today-board">
        {blocks.sales}
        {blocks.counter}
        {blocks.stock}
        {blocks.money}
        {blocks.mix}
        {blocks.hours}
      </div>
      {renderHomeSources(snapshot.sourceObservations, messages)}
    </div>,
  );
}

/** The day of the read, in the words of the reader: "Monday 30 November." */
function todayWords(generatedAt: number, messages: HomeMessages): string {
  return messages.today(
    new Intl.DateTimeFormat(portalLocale(), {
      weekday: "long",
      day: "numeric",
      month: "long",
    }).format(new Date(generatedAt)),
  );
}

function isPantryHomeBlocker(blocker: HomeBlocker): boolean {
  return blocker.title !== "Commerce data is unavailable";
}

function attentionRow(
  links: HomeLinks,
  messages: HomeMessages,
  language: Language,
  item: HomeAttentionItem,
): WorkListRow {
  const itemReason = HOME_TEXTS.in(language, item.reason);
  /* A row that waits for a review says so with its action. Each other state
   * is a fact that the reason alone does not carry. */
  const reason =
    item.status === "awaiting_review"
      ? itemReason
      : messages.attentionReason(
          messages.attentionStatus[item.status],
          itemReason,
        );
  return {
    id: `${item.kind}:${item.resource.kind}:${item.observedAt}`,
    title: HOME_TEXTS.in(language, item.title),
    ...(item.status === "awaiting_review" ? { kind: messages.approve } : {}),
    note: messages.attentionNote(
      reason,
      HOME_TEXTS.in(language, item.resource.label),
      formatObservedAt(item.observedAt),
    ),
    amount: null,
    quiet: false,
    action: homeAction(links, language, item.nextAction),
    problem: null,
  };
}

function blockerRow(
  links: HomeLinks,
  language: Language,
  blocker: HomeBlocker,
): WorkListRow {
  // Japanese sentences end with "。" and take no space between them.
  const separator = language === "ja" ? "" : " ";
  return {
    id: `${blocker.kind}:${blocker.title}`,
    title: HOME_TEXTS.in(language, blocker.title),
    note: `${HOME_TEXTS.in(language, blocker.reason)}${separator}${HOME_TEXTS.in(language, blocker.consequence)}`,
    amount: null,
    quiet: false,
    action: homeAction(links, language, blocker.nextAction),
    problem: null,
  };
}

/**
 * The commerce counts as rows: a count above zero is a problem with the page
 * that shows it, and a zero is no row. A count that could not be read is one
 * row with no action, so a failed read does not look like a day with no problem.
 */
function commerceProblemRows(
  links: HomeLinks,
  messages: HomeMessages,
  state: CommerceProblemsState,
): readonly WorkListRow[] {
  if (state.kind === "loading") return [];
  const rows: WorkListRow[] = [];
  for (const { name, count } of state.counts) {
    if (count === null || count === 0) continue;
    rows.push({
      id: name,
      title: commerceProblemTitle(messages, name, count),
      note: null,
      amount: null,
      quiet: false,
      action: {
        kind: "open",
        label: messages.open,
        to: workspacePagePath(
          links.organisationHandle,
          links.workspaceHandle,
          name === "payment_failures" ? "payments" : "orders",
        ),
      },
      problem: null,
    });
  }
  if (state.counts.some(countIsUnread))
    rows.push({
      id: "commerce_unread",
      title: messages.commerceUnread,
      note: null,
      amount: null,
      quiet: false,
      action: null,
      problem: null,
    });
  return rows;
}

function countIsUnread(problem: CommerceProblemCount): boolean {
  return problem.count === null;
}

function commerceProblemTitle(
  messages: HomeMessages,
  name: CommerceProblemCount["name"],
  count: number,
): string {
  switch (name) {
    case "payment_failures":
      return messages.paymentsFailed(count);
    case "delayed_shipments":
      return messages.shipmentsDelayed(count);
    default:
      return assertNever(name, "Unhandled Home value");
  }
}

/**
 * One quiet line of source freshness. It shows only when a source is late or
 * unavailable: a line of sources that are all current says nothing.
 */
function renderHomeSources(
  observations: readonly HomeSourceObservation[],
  messages: HomeMessages,
): React.ReactNode {
  if (observations.every(sourceObservationIsCurrent)) return null;
  return (
    <p className="home-sources" aria-label={messages.dataFreshness}>
      {observations.map(renderSourceObservation.bind(null, messages))}
    </p>
  );
}

function renderHomeFreshness(
  content: Variant<PageContent<HomeSnapshot>, "ready">,
  active: boolean,
  messages: HomeMessages,
): React.ReactNode {
  if (content.updating) {
    return (
      <Notice tone="neutral" announcement="polite">
        {messages.refreshing}
      </Notice>
    );
  }
  switch (content.freshness.kind) {
    case "current":
      return null;
    case "delayed":
      /* A "data is delayed" warning is only meaningful once the workspace is
       * live; before activation there is no expectation of fresh data. */
      if (!active) return null;
      return (
        <Notice tone="warning" announcement="none">
          {content.freshness.explanation}
          {messages.lastObserved(
            formatObservedAt(content.freshness.observedAt),
          )}
        </Notice>
      );
    default:
      return assertNever(content.freshness, "Unhandled Home value");
  }
}

function renderSourceObservation(
  messages: HomeMessages,
  observation: HomeSourceObservation,
): React.ReactNode {
  return (
    <span className="home-source" key={observation.kind}>
      <span
        className={`home-source-dot home-source-dot-${observation.status}`}
        aria-hidden="true"
      />
      <span>
        {messages.source[observation.kind]} ·{" "}
        {messages.sourceStatus[observation.status]}
        {observation.observedAt === null ? null : (
          <>
            {" "}
            ·{" "}
            <time dateTime={observation.observedAt}>
              {formatObservedAt(observation.observedAt)}
            </time>
          </>
        )}
      </span>
    </span>
  );
}

/** The link of an item's next action, or nothing when its target is not here. */
function homeAction(
  links: HomeLinks,
  language: Language,
  action: Readonly<{ label: string; destination: HomeDestination }>,
): WorkListAction | null {
  const to = homeDestinationPath(links, action.destination);
  return to === null
    ? null
    : { kind: "open", label: HOME_TEXTS.in(language, action.label), to };
}

function homeDestinationPath(
  links: HomeLinks,
  destination: HomeDestination,
): string | null {
  const { organisationHandle, workspaceHandle } = links;
  switch (destination.kind) {
    case "home":
      return workspacePagePath(organisationHandle, workspaceHandle, "overview");
    case "commerce":
      return workspacePagePath(organisationHandle, workspaceHandle, "orders");
    case "orders":
      return workspacePagePath(organisationHandle, workspaceHandle, "orders");
    case "product":
      return workspaceResourcePath(
        organisationHandle,
        workspaceHandle,
        "product",
        destination.resourceId,
      );
    case "customer_order":
      return workspaceResourcePath(
        organisationHandle,
        workspaceHandle,
        "customer_order",
        destination.resourceId,
      );
    case "operations":
      return links.operationsOnPage
        ? `${workspacePagePath(organisationHandle, workspaceHandle, "overview")}#${OPERATIONS_SECTION_ID}`
        : null;
    case "integrations":
      return workspacePagePath(
        organisationHandle,
        workspaceHandle,
        "integrations",
      );
    case "settings":
      return workspacePagePath(organisationHandle, workspaceHandle, "settings");
    default:
      return assertNever(destination, "Unhandled Home value");
  }
}

function formatObservedAt(value: string): string {
  return formatRelativeTime(new Date(value).getTime());
}
