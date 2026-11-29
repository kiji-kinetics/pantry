import React from "react";

import type { HomeSnapshot } from "@purin-labs/control-api/portal/home";
import { parseHomeResponse } from "@purin-labs/control-api/portal/home";
import {
  ControlApiError,
  controlRead,
  lastControlRead,
} from "@purin-labs/control/portal/control-client";
import { homePath } from "@purin-labs/control/portal/control-paths";
import type { ControlErrorKind } from "@purin-labs/control-api/portal/errors";
import type { PageContent } from "@purin-labs/control/portal/page-content";
import {
  EmptyState,
  Notice,
  RecoverableError,
  formatRelativeTime,
} from "@purin-labs/ui/page-components";
import {
  OPERATIONS_SECTION_ID,
  workspacePagePath,
  workspaceResourcePath,
} from "@purin-labs/ui/route";
import {
  readCommerceProblemCounts,
  type CommerceProblemCount,
} from "@purin-labs/area-commerce-contract/ui/features/commerce/entity-plane/api";
import {
  WorkList,
  type WorkListAction,
  type WorkListRow,
} from "@purin-labs/ui/index";
import type { Variant } from "@purin-labs/type-utils";
import { assertNever } from "@purin-labs/std";
import type {
  HomeAttentionItem,
  HomeBlocker,
  HomeDestination,
  HomeSourceObservation,
} from "@purin-labs/control-api";
import "./home.css";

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
 * this page imports no area code: Bake from Kitchen, Order and Pack and ship
 * from commerce.
 */
export type TodayBlocks = Readonly<{
  bake: React.ReactNode;
  order: React.ReactNode;
  pack: React.ReactNode;
}>;

/**
 * Today, the first page of a workspace: what to bake, what to order, what to
 * pack and ship, and what went wrong. Each block is one list of work with one
 * action for each row (`WorkList`). The blocks show for an active workspace;
 * while a workspace sets up, the checklist above this page owns the story.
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
          title="Today is unavailable"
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
    setContent(homeFailureContent(kind));
  }
}

function readyHomeContent(
  home: HomeSnapshot,
  updating: boolean,
): Variant<PageContent<HomeSnapshot>, "ready"> {
  return {
    kind: "ready",
    data: home,
    freshness: homeFreshness(home),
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
): Variant<PageContent<HomeSnapshot>, "failed" | "unauthorized"> {
  if (errorKind === "forbidden") {
    return {
      kind: "unauthorized",
      reason: "Your role cannot view this workspace.",
    };
  }
  return {
    kind: "failed",
    problem: "Today could not be read.",
    recovery: { label: "Try again" },
  };
}

function homeFreshness(
  home: HomeSnapshot,
): Variant<PageContent<HomeSnapshot>, "ready">["freshness"] {
  const delayed = home.sourceObservations.find(sourceObservationIsDelayed);
  if (delayed?.observedAt !== null && delayed?.observedAt !== undefined) {
    return {
      kind: "delayed",
      observedAt: delayed.observedAt,
      explanation: "Some connected data is delayed.",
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
  return (
    <section
      className="portal-band home-section"
      aria-labelledby="home-loading-title"
      aria-busy="true"
    >
      <h2 id="home-loading-title">Preparing your daily brief</h2>
      <p role="status">Loading current work and operating facts…</p>
    </section>
  );
}

function HomeReady(props: {
  readonly links: HomeLinks;
  readonly content: Variant<PageContent<HomeSnapshot>, "ready">;
  readonly blocks: TodayBlocks;
  readonly commerceProblems: CommerceProblemsState;
}): React.ReactNode {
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
      .map(attentionRow.bind(null, props.links)),
    ...(settingUp
      ? []
      : snapshot.blockers
          .filter(isPantryHomeBlocker)
          .map(blockerRow.bind(null, props.links))),
    ...(active ? commerceProblemRows(props.links, props.commerceProblems) : []),
  ];
  /* The order is fixed: the work of the day in the order of the day (bake,
   * order, pack and ship), then what went wrong (style-guide.md, Today). */
  return (
    <div className="today">
      {renderHomeFreshness(props.content, active)}
      {active ? (
        <>
          {props.blocks.bake}
          {props.blocks.order}
          {props.blocks.pack}
        </>
      ) : null}
      {problems.length === 0 && !active ? null : (
        <WorkList
          title="Problems"
          content={{ kind: "ready", rows: problems }}
          empty="No problems."
        />
      )}
      {settingUp ? null : renderHomeSources(snapshot.sourceObservations)}
    </div>
  );
}

function isPantryHomeAttention(item: HomeAttentionItem): boolean {
  return item.kind !== "commerce_exception";
}

function isPantryHomeBlocker(blocker: HomeBlocker): boolean {
  return blocker.title !== "Commerce data is unavailable";
}

function attentionRow(links: HomeLinks, item: HomeAttentionItem): WorkListRow {
  /* A row that waits for a review says so with its action. Each other state
   * is a fact that the reason alone does not carry. */
  const reason =
    item.status === "awaiting_review"
      ? item.reason
      : `${attentionStatusLabel(item.status)}. ${item.reason}`;
  const note = `${reason} ${item.resource.label}, ${formatObservedAt(item.observedAt)}`;
  return {
    id: `${item.kind}:${item.resource.kind}:${item.observedAt}`,
    title: item.title,
    note,
    amount: null,
    quiet: false,
    action: homeAction(links, item.nextAction),
    problem: null,
  };
}

function blockerRow(links: HomeLinks, blocker: HomeBlocker): WorkListRow {
  return {
    id: `${blocker.kind}:${blocker.title}`,
    title: blocker.title,
    note: `${blocker.reason} ${blocker.consequence}`,
    amount: null,
    quiet: false,
    action: homeAction(links, blocker.nextAction),
    problem: null,
  };
}

/**
 * The commerce counts as rows: a count above zero is a problem with the page
 * that shows it, and a zero is no row. A count that could not be read is one
 * quiet row, so a failed read does not look like a day with no problem.
 */
function commerceProblemRows(
  links: HomeLinks,
  state: CommerceProblemsState,
): readonly WorkListRow[] {
  if (state.kind === "loading") return [];
  const rows: WorkListRow[] = [];
  for (const { name, count } of state.counts) {
    if (count === null || count === 0) continue;
    rows.push({
      id: name,
      title: commerceProblemTitle(name, count),
      note: null,
      amount: null,
      quiet: false,
      action: {
        kind: "open",
        label: "Open",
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
      title: "Payments and shipments could not be checked",
      note: null,
      amount: null,
      quiet: true,
      action: null,
      problem: null,
    });
  return rows;
}

function countIsUnread(problem: CommerceProblemCount): boolean {
  return problem.count === null;
}

function commerceProblemTitle(
  name: CommerceProblemCount["name"],
  count: number,
): string {
  switch (name) {
    case "payment_failures":
      return count === 1 ? "1 payment failed" : `${count} payments failed`;
    case "delayed_shipments":
      return count === 1
        ? "1 shipment is delayed"
        : `${count} shipments are delayed`;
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
): React.ReactNode {
  if (observations.every(sourceObservationIsCurrent)) return null;
  return (
    <p className="home-sources" aria-label="Data freshness">
      {observations.map(renderSourceObservation)}
    </p>
  );
}

function renderHomeFreshness(
  content: Variant<PageContent<HomeSnapshot>, "ready">,
  active: boolean,
): React.ReactNode {
  if (content.updating) {
    return (
      <Notice tone="neutral" announcement="polite">
        Refreshing the daily brief…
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
          {content.freshness.explanation} Last observed{" "}
          {formatObservedAt(content.freshness.observedAt)}.
        </Notice>
      );
    default:
      return assertNever(content.freshness, "Unhandled Home value");
  }
}

function renderSourceObservation(
  observation: HomeSourceObservation,
): React.ReactNode {
  return (
    <span className="home-source" key={observation.kind}>
      <span
        className={`home-source-dot home-source-dot-${observation.status}`}
        aria-hidden="true"
      />
      <span>
        {sourceLabel(observation.kind)} ·{" "}
        {sourceStatusLabel(observation.status)}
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
  action: Readonly<{ label: string; destination: HomeDestination }>,
): WorkListAction | null {
  const to = homeDestinationPath(links, action.destination);
  return to === null ? null : { kind: "open", label: action.label, to };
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

function attentionStatusLabel(status: HomeAttentionItem["status"]): string {
  switch (status) {
    case "awaiting_review":
      return "Awaiting review";
    case "blocked":
      return "Blocked";
    case "failed":
      return "Failed";
    case "uncertain":
      return "Outcome uncertain";
    default:
      return assertNever(status, "Unhandled Home value");
  }
}

function sourceLabel(kind: HomeSourceObservation["kind"]): string {
  switch (kind) {
    case "commerce":
      return "Commerce";
    case "governed_work":
      return "Approval workflow";
    case "workspace_readiness":
      return "Workspace readiness";
    default:
      return assertNever(kind, "Unhandled Home value");
  }
}

function sourceStatusLabel(status: HomeSourceObservation["status"]): string {
  switch (status) {
    case "current":
      return "Current";
    case "delayed":
      return "Delayed";
    case "unavailable":
      return "Unavailable";
    default:
      return assertNever(status, "Unhandled Home value");
  }
}

function formatObservedAt(value: string): string {
  return formatRelativeTime(new Date(value).getTime());
}
