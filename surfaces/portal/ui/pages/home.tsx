import React from "react";
import { useLocation, useNavigate } from "react-router";

import type { HomeSnapshot } from "@kiji-kinetics/control-api/portal/home";
import { parseHomeResponse } from "@kiji-kinetics/control-api/portal/home";
import { parseNeedsMeView } from "@kiji-kinetics/control-api/portal/needs-me";
import {
  ControlApiError,
  controlRead,
  lastControlRead,
} from "@kiji-kinetics/control/portal/control-client";
import { homePath } from "@kiji-kinetics/control/portal/control-paths";
import { readOnPage } from "@kiji-kinetics/control/portal/page-read";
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
  Button,
  ButtonLink,
  WorkList,
  WorkRows,
  useLatestRead,
  type WorkListAction,
  type WorkListRow,
} from "@kiji-kinetics/ui/index";
import { GlanceStrip } from "@kiji-kinetics/ui/charts";
import { useSurfacePlace } from "@kiji-kinetics/ui/features/surface-observation";
import { formatSince } from "@kiji-kinetics/ui/formatting";
import { pageAddress, pageLink } from "@kiji-kinetics/ui/page-address";
import { assertNever } from "@kiji-kinetics/std";
import { defineMessages, type Language } from "@kiji-kinetics/std/language";
import { COMMON_MESSAGES } from "@kiji-kinetics/ui/common-messages";
import { useLanguage, useMessages } from "@kiji-kinetics/ui/language";
import { portalLocale } from "@kiji-kinetics/ui/language-state";
import type {
  HomeAttentionItem,
  HomeBlocker,
  HomeDestination,
  HomeSourceObservation,
} from "@kiji-kinetics/control-api";
import { HOME_TEXTS } from "@kiji-kinetics/control-api/texts/home";
import { KITCHEN_MODE_MESSAGES } from "../features/kitchen-mode/kitchen-mode-messages";
import { WaitingOperations } from "../features/operation-decisions/waiting-operations";
import { isPantryHomeAttention } from "./home-attention";
import { WAITING_MESSAGES, waitingRows } from "./home-waiting";
import "./home.css";

const MESSAGES = defineMessages({
  en: {
    unavailable: "Today is unavailable",
    roleCannotView: "Your role cannot view this workspace.",
    readFailed: "Today could not be read.",
    notUpdated: (since: string) =>
      `Pantry does not answer. This page has not updated since ${since}.`,
    dataDelayed: "Some connected data is delayed.",
    lastObserved: (time: string) => ` Last observed ${time}.`,
    preparing: "Preparing your daily brief",
    loading: "Loading current work and operating facts…",
    refreshing: "Refreshing the daily brief…",
    shopNow: "The shop now",
    toDo: "To do",
    nothingNeedsYou: "Nothing needs you now.",
    nothingElseNeedsYou: "Nothing else needs you now.",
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
    notUpdated: (since) =>
      `Pantry から応答がありません。このページは${since}から更新されていません。`,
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

const KitchenMode = React.lazy(async () => ({
  default: (await import("../features/kitchen-mode/kitchen-mode")).KitchenMode,
}));

type HomeLinks = Readonly<{
  organisationHandle: string;
  workspaceHandle: string;
  operationsOnPage: boolean;
}>;

type KitchenView = Readonly<{
  open: boolean;
  link: ReturnType<typeof pageLink>;
  close: () => void;
  memberName: string;
}>;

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
  bakeFacts: (inventoryItemId: string) => React.ReactNode;
  stock: React.ReactNode;
  money: React.ReactNode;
  mix: React.ReactNode;
  hours: React.ReactNode;
}>;

const REFRESH_MS = 60_000;

export function HomePage(props: {
  readonly organisationId: string;
  readonly organisationHandle: string;
  readonly workspaceHandle: string;
  readonly operationsOnPage: boolean;
  readonly memberName: string;
  readonly refreshKey: string;
  readonly onWorkChange: () => void;
  readonly blocks: TodayBlocks;
}): React.ReactNode {
  const { organisationId, onWorkChange } = props;
  const messages = useMessages(MESSAGES);
  const common = useMessages(COMMON_MESSAGES);
  const location = useLocation();
  const navigate = useNavigate();
  const { pathname, search } = pageAddress(location);
  const day = pageLink(location, pathname);
  const wall = pageLink(location, `${pathname}?view=kitchen`);
  const kitchenOpen = new URLSearchParams(search).get("view") === "kitchen";
  const closeKitchen = (): void =>
    void navigate(day.to, { state: day.state, replace: true });
  useSurfacePlace({
    page: "overview",
    tab: {
      open: kitchenOpen ? "kitchen" : "day",
      show: (tab) =>
        tab === "kitchen"
          ? void navigate(wall.to, { state: wall.state })
          : closeKitchen(),
    },
  });
  const timed = { everyMs: REFRESH_MS, pauseWhenHidden: !kitchenOpen };
  const readHome = React.useCallback(
    async () => parseHomeResponse(await controlRead(homePath(organisationId))),
    [organisationId],
  );
  const { read: home, retry } = useLatestRead(readHome, {
    ...timed,
    reloadOn: props.refreshKey,
  });
  const work = home.kind === "ready" ? workKey(home.value) : null;
  const lastWork = React.useRef<string | null>(null);
  React.useEffect(() => {
    if (work === null) return;
    if (lastWork.current !== null && lastWork.current !== work) onWorkChange();
    lastWork.current = work;
  }, [work, onWorkChange]);
  const readProblems = React.useCallback(
    () => readCommerceProblemCounts(organisationId),
    [organisationId],
  );
  const { read: problems } = useLatestRead(readProblems, timed);
  const readWaiting = React.useCallback(
    (signal: AbortSignal) =>
      readOnPage(
        organisationId,
        { id: "needs_me.read", input: {} },
        parseNeedsMeView,
        signal,
      ),
    [organisationId],
  );
  const { read: waitingKinds } = useLatestRead(readWaiting, timed);
  const lastVisit = React.useMemo(
    () => lastHome(organisationId),
    [organisationId],
  );
  if (home.kind === "failed")
    return home.error instanceof ControlApiError &&
      home.error.kind === "forbidden" ? (
      <EmptyState
        title={messages.unavailable}
        detail={messages.roleCannotView}
        action={null}
      />
    ) : (
      <RecoverableError
        message={messages.readFailed}
        action={<Button onClick={() => void retry()}>{common.tryAgain}</Button>}
      />
    );
  const snapshot = home.kind === "ready" ? home.value : lastVisit;
  if (snapshot === null) return <HomeLoading />;
  return (
    <HomeReady
      links={{
        organisationHandle: props.organisationHandle,
        workspaceHandle: props.workspaceHandle,
        operationsOnPage: props.operationsOnPage,
      }}
      snapshot={snapshot}
      state={
        home.kind === "loading"
          ? { kind: "updating" }
          : home.oldSince === null
            ? { kind: "current" }
            : { kind: "old", since: home.oldSince }
      }
      blocks={props.blocks}
      commerceProblems={problems.kind === "ready" ? problems.value : []}
      waitingKinds={waitingKinds}
      kitchen={{
        open: kitchenOpen,
        link: wall,
        close: closeKitchen,
        memberName: props.memberName,
      }}
      messages={messages}
    />
  );
}

type HomeState =
  | Readonly<{ kind: "current" }>
  | Readonly<{ kind: "updating" }>
  | Readonly<{ kind: "old"; since: number }>;

function workKey(home: HomeSnapshot): string {
  return home.attention
    .map((item) => `${item.title}:${item.status}:${item.observedAt}`)
    .join("|");
}

function lastHome(organisationId: string): HomeSnapshot | null {
  const last = lastControlRead(homePath(organisationId));
  if (last === undefined) return null;
  try {
    return parseHomeResponse(last);
  } catch {
    return null;
  }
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
  readonly snapshot: HomeSnapshot;
  readonly state: HomeState;
  readonly blocks: TodayBlocks;
  readonly commerceProblems: readonly CommerceProblemCount[];
  readonly waitingKinds: Parameters<typeof waitingRows>[2];
  readonly kitchen: KitchenView;
  readonly messages: HomeMessages;
}): React.ReactNode {
  const { messages, snapshot } = props;
  const waitingMessages = useMessages(WAITING_MESSAGES);
  const kitchenMessages = useMessages(KITCHEN_MODE_MESSAGES);
  const elsewhere = waitingRows(
    props.links,
    {
      messages: waitingMessages,
      approve: messages.approve,
      open: messages.open,
    },
    props.waitingKinds,
  );
  const language = useLanguage();
  const lifecycle = snapshot.workspace.lifecycle;
  const active = lifecycle === "active";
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
        {renderHomeFreshness(snapshot, props.state, messages)}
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
  const { blocks, kitchen } = props;
  if (kitchen.open)
    return blocks.frame(
      <React.Suspense fallback={null}>
        <KitchenMode
          organisationId={snapshot.workspace.organisationId}
          viewer={{
            kind: "person",
            name: kitchen.memberName,
            elsewhere: workElsewhere(props.waitingKinds),
            close: kitchen.close,
          }}
          day={todayWords(snapshot.generatedAt, messages)}
          blocks={{
            tiles: (
              <>
                {blocks.now.kitchen}
                {blocks.now.pack}
                {blocks.now.counter}
                {blocks.now.stock}
                {blocks.now.sales}
              </>
            ),
            counter: blocks.counter,
            bakeFacts: blocks.bakeFacts,
          }}
        />
      </React.Suspense>,
    );
  return blocks.frame(
    <div className="today">
      {renderHomeFreshness(snapshot, props.state, messages)}
      <div className="today-head">
        <p className="today-brief">
          {todayWords(snapshot.generatedAt, messages)}
          {waiting === 0 ? null : messages.thingsNeedYou(waiting)}
        </p>
        <ButtonLink to={kitchen.link.to} state={kitchen.link.state}>
          {kitchenMessages.name}
        </ButtonLink>
      </div>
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
        <WorkRows
          kind={messages.approve}
          name={waitingMessages.name}
          content={elsewhere.desk}
        />
        {blocks.bake}
        {blocks.order}
        {blocks.pack}
        <WorkRows
          kind={messages.problem}
          name={messages.problems}
          content={{
            kind: "ready",
            rows: [
              ...problems.filter((row) => !isApproval(row)),
              ...elsewhere.problems,
            ],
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

function workElsewhere(read: Parameters<typeof waitingRows>[2]): number | null {
  if (read.kind !== "ready") return null;
  return read.value.waiting
    .filter((entry) => entry.kind !== "operation" && entry.youMayAct)
    .reduce((sum, entry) => sum + entry.count, 0);
}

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

function commerceProblemRows(
  links: HomeLinks,
  messages: HomeMessages,
  counts: readonly CommerceProblemCount[],
): readonly WorkListRow[] {
  const rows: WorkListRow[] = [];
  for (const { name, count } of counts) {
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
  if (counts.some(countIsUnread))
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
  snapshot: HomeSnapshot,
  state: HomeState,
  messages: HomeMessages,
): React.ReactNode {
  switch (state.kind) {
    case "updating":
      return (
        <Notice tone="neutral" announcement="polite">
          {messages.refreshing}
        </Notice>
      );
    case "old":
      return (
        <Notice tone="warning" announcement="polite">
          {messages.notUpdated(formatSince(state.since))}
        </Notice>
      );
    case "current": {
      const observedAt = snapshot.sourceObservations.find(
        sourceObservationIsDelayed,
      )?.observedAt;
      if (observedAt == null || snapshot.workspace.lifecycle !== "active")
        return null;
      return (
        <Notice tone="warning" announcement="none">
          {messages.dataDelayed}
          {messages.lastObserved(formatObservedAt(observedAt))}
        </Notice>
      );
    }
    default:
      return assertNever(state, "Unhandled Home value");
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
