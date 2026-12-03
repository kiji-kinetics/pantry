import React from "react";
import { Button } from "@kiji-kinetics/ui/index";
import {
  parseInventoryProductionPlanResult,
  PRODUCTION_PLAN_ACCEPT_LIMIT,
  type InventoryProductionPlanOutcome,
  type InventoryProductionRequest,
} from "@kiji-kinetics/kitchen-control-api";
import { isPlanQuantity } from "@kiji-kinetics/production-plan-crdt";
import type { Quantity } from "@kiji-kinetics/commerce-contracts";
import { assertNever } from "@kiji-kinetics/std";
import {
  ControlApiError,
  controlMutation,
  controlRead,
} from "@kiji-kinetics/control/portal/control-client";
import type { CommerceMutationTransport } from "@kiji-kinetics/area-commerce-contract/ui/features/commerce/entity-plane/api";
import { formatNeededBy } from "./needed-by";
import {
  ProductionPlanClient,
  type ProductionPlanView,
} from "./production-plan-client";
import "./inventory.css";
import "./production-plan.css";
import {
  type PlanSharing,
  parseSharing,
} from "@kiji-kinetics/control-api/portal/production-plan-sharing";
import { defineMessages } from "@kiji-kinetics/std/language";
import { useMessages } from "@kiji-kinetics/ui/language";
import { portalLanguage } from "@kiji-kinetics/ui/language-state";
import { COMMERCE_MESSAGES } from "./commerce-messages";
import { STOCK_MESSAGES } from "./stock-messages";

const MESSAGES = defineMessages({
  en: {
    planLabel: (location: string) => `Production plan for ${location}`,
    acceptingPlan: "Accepting plan…",
    acceptPlan: "Accept plan",
    alsoHere: (names: readonly string[]) => `Also here: ${names.join(", ")}`,
    retryConnection: "Retry connection",
    noRequests: "No requests at this location wait for acceptance.",
    acceptLimit: (limit: number) =>
      `Accept plan takes the first ${limit} requests. Accept again for the rest.`,
    acceptResults: "Accept results",
    requested: (quantity: string, needed: string) =>
      `${quantity} requested · ${needed}`,
    planned: "Planned",
    plannedFor: (name: string) => `Planned quantity for ${name}`,
    changedFrom: (quantity: string) => `Changed from ${quantity}`,
    editing: (names: readonly string[]) => `${names.join(", ")} editing`,
    saved: "Saved",
    viewOnly: "View only",
    notConnected: "Not connected",
    outcomeSeparator: ": ",
    outcome: {
      revisedAccepted: (quantity: string) =>
        `quantity changed to ${quantity} and accepted`,
      accepted: "accepted",
      revisedChanged:
        "quantity changed, but the request changed before it was accepted. Review it again.",
      changed: "the request changed after this page loaded. Review it again.",
      missing: "the request no longer exists.",
      invalid: "the planned quantity is not valid for this unit.",
      unavailable:
        "not accepted, because the commerce engine could not be reached. Accept the plan again.",
    },
    notAccepted: "The plan could not be accepted.",
    share: {
      start: "Share with a conversation",
      change: "Change sharing",
      reach:
        "Every member who reads the plan can then see what that conversation holds.",
      link: "Slack thread link or Portal chat link",
      submit: "Share with the plan",
      stop: "Stop sharing",
      none: "No conversation can change this plan.",
      slack: (thread: React.ReactNode): React.ReactNode => (
        <>An agent can change this plan from the {thread}.</>
      ),
      slackThread: "shared Slack thread",
      portal: "An agent can change this plan from a shared Portal chat.",
      paste: "Paste the link to a Slack thread or a Portal chat.",
      chatPrivate:
        "This chat is private. Share it in a Project first, then share it with the plan.",
      notSaved:
        "Could not save. Use a thread of this workspace's connected Slack channel or a chat that you can open, and sign in as an owner or admin.",
    },
  },
  ja: {
    planLabel: (location) => `${location}の製造計画`,
    acceptingPlan: "計画を受け付け中…",
    acceptPlan: "計画を受け付ける",
    alsoHere: (names) => `ほかに表示中: ${names.join("、")}`,
    retryConnection: "接続を再試行",
    noRequests: "この場所に受付待ちの依頼はありません。",
    acceptLimit: (limit) =>
      `「計画を受け付ける」は最初の${limit}件の依頼を受け付けます。残りはもう一度受け付けてください。`,
    acceptResults: "受付の結果",
    requested: (quantity, needed) => `依頼 ${quantity} · ${needed}`,
    planned: "計画数",
    plannedFor: (name) => `${name}の計画数`,
    changedFrom: (quantity) => `${quantity}から変更`,
    editing: (names) => `${names.join("、")}が編集中`,
    saved: "保存済み",
    viewOnly: "表示のみ",
    notConnected: "未接続",
    outcomeSeparator: "：",
    outcome: {
      revisedAccepted: (quantity) =>
        `数量を${quantity}に変更して受け付けました`,
      accepted: "受け付けました",
      revisedChanged:
        "数量を変更しましたが、受け付ける前に依頼が変更されました。もう一度確認してください。",
      changed:
        "このページを開いた後に依頼が変更されました。もう一度確認してください。",
      missing: "依頼はもうありません。",
      invalid: "計画数がこの単位では無効です。",
      unavailable:
        "販売システムに接続できなかったため、受け付けられませんでした。もう一度計画を受け付けてください。",
    },
    notAccepted: "計画を受け付けられませんでした。",
    share: {
      start: "会話と共有",
      change: "共有を変更",
      reach:
        "計画を読めるメンバー全員が、その会話の内容を見られるようになります。",
      link: "Slack スレッドのリンクまたは Portal チャットのリンク",
      submit: "計画と共有",
      stop: "共有を停止",
      none: "この計画を変更できる会話はありません。",
      slack: (thread) => (
        <>エージェントは、{thread}からこの計画を変更できます。</>
      ),
      slackThread: "共有した Slack スレッド",
      portal:
        "エージェントは、共有した Portal チャットからこの計画を変更できます。",
      paste:
        "Slack スレッドまたは Portal チャットのリンクを貼り付けてください。",
      chatPrivate:
        "このチャットは非公開です。先にプロジェクトで共有してから、計画と共有してください。",
      notSaved:
        "保存できませんでした。このワークスペースに接続した Slack チャンネルのスレッドか、開けるチャットを使い、オーナーまたは管理者としてサインインしてください。",
    },
  },
});

type PlanText = (typeof MESSAGES)["en"];

/**
 * Plan 40D: the shared plan of one location. Each request that waits for
 * acceptance has a planned quantity that every open page sees. "Accept plan"
 * revises changed quantities and accepts each request.
 */
type Props = Readonly<{
  organisationId: string;
  locationId: string;
  /** The name that a person reads for the location. */
  locationName: string;
  /** The location's requests that wait for acceptance. */
  requests: readonly InventoryProductionRequest[];
  /** The location's loaded requests that no longer wait for acceptance. */
  settledRequestIds: readonly string[];
  canOperate: boolean;
  /** Owners and admins choose where an agent may plan from. */
  canManage: boolean;
  mutate: CommerceMutationTransport;
  onAccepted: () => void;
}>;

type State = Readonly<{
  view: ProductionPlanView | null;
  /** Text in the focused field, which may not be a valid quantity yet. */
  editing: Readonly<{ requestId: string; text: string }> | null;
  work:
    | Readonly<{ kind: "idle" }>
    | Readonly<{ kind: "accepting" }>
    | Readonly<{
        kind: "accepted";
        lines: readonly InventoryProductionPlanOutcome[];
        /** Product names when the plan was accepted; accepted requests leave the list. */
        names: ReadonlyMap<string, string>;
      }>
    | Readonly<{ kind: "failed"; message: string }>;
}>;

export class ProductionPlanPanel extends React.Component<Props, State> {
  state: State = { view: null, editing: null, work: { kind: "idle" } };
  readonly #surface = React.createRef<HTMLElement>();
  #client: ProductionPlanClient | null = null;

  componentDidMount(): void {
    this.#open();
  }

  componentDidUpdate(previous: Props): void {
    if (
      previous.organisationId !== this.props.organisationId ||
      previous.locationId !== this.props.locationId
    ) {
      this.#client?.dispose();
      this.#client = null;
      this.setState({ view: null, editing: null, work: { kind: "idle" } });
      this.#open();
    }
  }

  componentWillUnmount(): void {
    this.#client?.dispose();
    this.#client = null;
  }

  #open(): void {
    const surface = this.#surface.current;
    if (surface === null) return;
    this.#client = new ProductionPlanClient(
      this.props.organisationId,
      this.props.locationId,
      surface,
      this.#viewed.bind(this),
    );
  }

  #viewed(view: ProductionPlanView): void {
    this.setState({ view });
    // A line of a request that was accepted elsewhere has no effect; an
    // editor removes it so it does not count toward the plan's limit.
    if (
      !this.props.canOperate ||
      view.kind !== "synced" ||
      view.access !== "edit"
    )
      return;
    const settled = this.props.settledRequestIds.filter(
      view.lines.has.bind(view.lines),
    );
    if (settled.length > 0) this.#client?.clear(settled);
  }

  #focus(requestId: string): void {
    this.setState({
      editing: { requestId, text: this.#quantityOf(requestId) },
    });
    this.#client?.select(requestId);
  }

  #blur(): void {
    this.setState({ editing: null });
    this.#client?.select(null);
  }

  #change(
    request: InventoryProductionRequest,
    event: React.ChangeEvent<HTMLInputElement>,
  ): void {
    const text = event.currentTarget.value;
    this.setState({ editing: { requestId: request.id, text } });
    if (validQuantity(text, request.quantity.unit))
      this.#client?.setQuantity(request.id, text);
  }

  #quantityOf(requestId: string): string {
    const planned = this.state.view?.lines.get(requestId);
    if (planned !== undefined) return planned;
    const request = this.props.requests.find(
      requestIdentity.bind(null, requestId),
    );
    return request === undefined ? "" : quantityText(request.quantity);
  }

  async #accept(): Promise<void> {
    if (
      !this.props.canOperate ||
      this.state.view?.access !== "edit" ||
      !this.#client?.isSynced() ||
      this.state.work.kind === "accepting"
    )
      return;
    const lines = [];
    for (const request of this.props.requests.slice(
      0,
      PRODUCTION_PLAN_ACCEPT_LIMIT,
    ))
      lines.push({
        requestId: request.id,
        requestRevision: request.revision,
        quantity: this.#quantityOf(request.id),
      });
    if (lines.length === 0) return;
    const names = new Map(this.props.requests.map(requestName));
    this.setState({ work: { kind: "accepting" } });
    try {
      const response = await this.props.mutate(
        `/v1/control/organisations/${encodeURIComponent(this.props.organisationId)}/commerce/inventory/production-plan/${encodeURIComponent(this.props.locationId)}/accept`,
        { kind: "accept_plan", lines },
        `production_plan:${crypto.randomUUID()}`,
      );
      const result = parseInventoryProductionPlanResult(response);
      this.setState({
        work: { kind: "accepted", lines: result.lines, names },
      });
      this.props.onAccepted();
    } catch (error) {
      this.setState({
        work: {
          kind: "failed",
          message:
            error instanceof Error
              ? error.message
              : MESSAGES[portalLanguage()].notAccepted,
        },
      });
    }
  }

  #retry(): void {
    this.#client?.retry();
  }

  render(): React.ReactNode {
    const { view, work } = this.state;
    const editable =
      this.props.canOperate &&
      view !== null &&
      view.access === "edit" &&
      view.kind !== "failed";
    const others = view?.participants.filter(isOtherParticipant) ?? [];
    const language = portalLanguage();
    const text = MESSAGES[language];
    const requestsText = STOCK_MESSAGES[language].requests;
    return (
      <section
        ref={this.#surface}
        className="production-plan"
        aria-label={text.planLabel(this.props.locationName)}
      >
        <header className="production-plan-header">
          <h2>{requestsText.planFor(this.props.locationName)}</h2>
          <p role="status">{planStatus(view)}</p>
          {this.props.canOperate && (
            <Button
              variant="primary"
              disabled={
                !editable ||
                view?.kind !== "synced" ||
                work.kind === "accepting" ||
                this.props.requests.length === 0
              }
              onClick={this.#accept.bind(this)}
            >
              {work.kind === "accepting" ? text.acceptingPlan : text.acceptPlan}
            </Button>
          )}
        </header>
        {others.length > 0 && (
          <p className="production-plan-people">
            {text.alsoHere(others.map(participantName))}
          </p>
        )}
        {view?.kind === "failed" && <p role="alert">{view.message}</p>}
        {view?.kind === "failed" && view.recovery === "retry" && (
          <button type="button" onClick={this.#retry.bind(this)}>
            {text.retryConnection}
          </button>
        )}
        {this.props.requests.length === 0 ? (
          <p>{text.noRequests}</p>
        ) : (
          <ul className="production-plan-lines">
            {this.props.requests.map(this.#renderLine.bind(this, editable))}
          </ul>
        )}
        {this.props.requests.length > PRODUCTION_PLAN_ACCEPT_LIMIT && (
          <p>{text.acceptLimit(PRODUCTION_PLAN_ACCEPT_LIMIT)}</p>
        )}
        {work.kind === "failed" && <p role="alert">{work.message}</p>}
        {this.props.canManage && (
          <PlanShareControl
            path={`/v1/control/organisations/${encodeURIComponent(this.props.organisationId)}/commerce/inventory/production-plan/${encodeURIComponent(this.props.locationId)}/share`}
          />
        )}
        {work.kind === "accepted" && (
          <ul
            className="production-plan-results"
            aria-label={text.acceptResults}
          >
            {work.lines.map(outcomeItem.bind(null, text, work.names))}
          </ul>
        )}
      </section>
    );
  }

  #renderLine(
    editable: boolean,
    request: InventoryProductionRequest,
  ): React.ReactNode {
    const editing =
      this.state.editing?.requestId === request.id ? this.state.editing : null;
    const value = editing?.text ?? this.#quantityOf(request.id);
    const current = quantityText(request.quantity);
    const editors = [
      ...(this.state.view?.participants
        .filter(editsLine.bind(null, request.id))
        .map(participantName) ?? []),
      ...(this.state.view?.agents
        .filter(agentEditsLine.bind(null, request.id))
        .map(agentName) ?? []),
    ];
    const invalid =
      editing !== null && !validQuantity(editing.text, request.quantity.unit);
    const language = portalLanguage();
    const text = MESSAGES[language];
    const commerce = COMMERCE_MESSAGES[language];
    return (
      <li key={request.id} data-request={request.id}>
        <span className="production-plan-name">
          <strong>{request.name}</strong>
          <span>
            {text.requested(
              commerce.quantity(current, request.quantity.unit),
              STOCK_MESSAGES[language].requests.needed(
                formatNeededBy(request.neededBy),
              ),
            )}
          </span>
        </span>
        <span className="production-plan-planned">
          <label>
            {text.planned}{" "}
            <input
              inputMode="decimal"
              aria-label={text.plannedFor(request.name)}
              aria-invalid={invalid}
              readOnly={!editable}
              value={value}
              onFocus={this.#focus.bind(this, request.id)}
              onBlur={this.#blur.bind(this)}
              onChange={this.#change.bind(this, request)}
            />{" "}
            {commerce.unit(request.quantity.unit)}
          </label>
          {value !== current && !invalid && (
            <small className="production-plan-changed">
              {text.changedFrom(current)}
            </small>
          )}
          {editors.length > 0 && (
            <small className="production-plan-editor">
              {text.editing(editors)}
            </small>
          )}
        </span>
      </li>
    );
  }
}

/** Pieces take whole numbers; weights and volumes take decimals. */
function validQuantity(text: string, unit: Quantity["unit"]): boolean {
  return isPlanQuantity(text) && (unit !== "each" || !text.includes("."));
}

function planStatus(view: ProductionPlanView | null): string {
  const language = portalLanguage();
  const common = COMMERCE_MESSAGES[language];
  const text = MESSAGES[language];
  if (view === null) return common.connecting;
  switch (view.kind) {
    case "connecting":
      return common.connecting;
    case "reconnecting":
      return common.reconnecting;
    case "syncing":
      return common.saving;
    case "synced":
      return view.access === "edit" ? text.saved : text.viewOnly;
    case "failed":
      return text.notConnected;
    default:
      return assertNever(view, "Unexpected production plan branch");
  }
}

function outcomeItem(
  text: PlanText,
  names: ReadonlyMap<string, string>,
  line: InventoryProductionPlanOutcome,
): React.ReactNode {
  return (
    <li key={line.requestId} data-outcome={line.outcome}>
      <strong>{names.get(line.requestId) ?? line.requestId}</strong>
      {text.outcomeSeparator}
      {outcomeText(text.outcome, line)}
    </li>
  );
}

function requestName(request: InventoryProductionRequest): [string, string] {
  return [request.id, request.name];
}

function outcomeText(
  text: PlanText["outcome"],
  line: InventoryProductionPlanOutcome,
): string {
  switch (line.outcome) {
    case "accepted":
      return line.revised
        ? text.revisedAccepted(quantityText(line.quantity))
        : text.accepted;
    case "refused":
      switch (line.reason) {
        case "request_changed":
          return line.revised ? text.revisedChanged : text.changed;
        case "request_missing":
          return text.missing;
        case "quantity_invalid":
          return text.invalid;
        default:
          return assertNever(line.reason, "Unexpected production plan branch");
      }
    case "unavailable":
      return text.unavailable;
    default:
      return assertNever(line, "Unexpected production plan branch");
  }
}

function isOtherParticipant(
  participant: ProductionPlanView["participants"][number],
): boolean {
  return !participant.isSelf;
}

function editsLine(
  requestId: string,
  participant: ProductionPlanView["participants"][number],
): boolean {
  return (
    !participant.isSelf &&
    participant.state === "editing" &&
    participant.selection?.requestId === requestId
  );
}

function agentEditsLine(
  requestId: string,
  activity: ProductionPlanView["agents"][number],
): boolean {
  return activity.target === requestId;
}

function agentName(activity: ProductionPlanView["agents"][number]): string {
  return activity.agent.displayName;
}

function participantName(
  participant: ProductionPlanView["participants"][number],
): string {
  return participant.displayName;
}

function requestIdentity(
  id: string,
  request: InventoryProductionRequest,
): boolean {
  return request.id === id;
}

/** The exact decimal text of a quantity, without trailing zeros. */
function quantityText(quantity: Quantity): string {
  const digits = String(quantity.amount).padStart(quantity.scale + 1, "0");
  const whole = digits.slice(0, digits.length - quantity.scale);
  const fraction = digits
    .slice(digits.length - quantity.scale)
    .replace(/0+$/u, "");
  return fraction.length === 0 ? whole : `${whole}.${fraction}`;
}

type PlanShareState =
  | Readonly<{ kind: "loading" }>
  | Readonly<{ kind: "ready" | "saving"; sharing: PlanSharing }>
  | Readonly<{ kind: "failed"; sharing: PlanSharing; message: string }>;

/**
 * Where an agent may change this plan from: one Slack thread or one Portal
 * chat that is shared in a Project. Its context may then reach every role
 * that reads the plan.
 */
function PlanShareControl(props: Readonly<{ path: string }>): React.ReactNode {
  const [state, setState] = React.useState<PlanShareState>({
    kind: "loading",
  });
  const id = React.useId();
  const text = useMessages(MESSAGES).share;
  React.useEffect(loadPlanShare.bind(null, props.path, setState), [props.path]);
  if (state.kind === "loading") return null;
  return (
    <div className="production-plan-share">
      <p>{planSharingStatus(text, state.sharing)}</p>
      <details>
        <summary>{state.sharing === null ? text.start : text.change}</summary>
        <p>{text.reach}</p>
        <form
          className="stacked-form"
          onSubmit={savePlanShare.bind(
            null,
            props.path,
            text,
            state.sharing,
            setState,
          )}
        >
          <label htmlFor={id}>{text.link}</label>
          <input id={id} name="target" type="text" />
          <div className="stock-operation-actions">
            <button
              type="submit"
              name="action"
              value="share"
              disabled={state.kind === "saving"}
            >
              {text.submit}
            </button>
            {state.sharing !== null && (
              <button
                type="submit"
                name="action"
                value="stop"
                className="secondary"
                disabled={state.kind === "saving"}
              >
                {text.stop}
              </button>
            )}
          </div>
          {state.kind === "failed" && <p role="alert">{state.message}</p>}
        </form>
      </details>
    </div>
  );
}

/** Which conversation, if any, an agent may change this plan from. */
function planSharingStatus(
  text: PlanText["share"],
  sharing: PlanSharing,
): React.ReactNode {
  if (sharing === null) return text.none;
  switch (sharing.kind) {
    case "slack_thread":
      return text.slack(
        <a href={sharing.threadUrl} target="_blank" rel="noreferrer">
          {text.slackThread}
        </a>,
      );
    case "portal_chat":
      return text.portal;
    default:
      return assertNever(sharing, "Unexpected plan sharing");
  }
}

function loadPlanShare(
  path: string,
  setState: React.Dispatch<React.SetStateAction<PlanShareState>>,
): () => void {
  const request = { active: true };
  void controlRead(path).then(
    (raw) => {
      if (request.active)
        setState({ kind: "ready", sharing: parseSharing(raw) });
    },
    () => {
      if (request.active) setState({ kind: "ready", sharing: null });
    },
  );
  return () => {
    request.active = false;
  };
}

async function savePlanShare(
  path: string,
  words: PlanText["share"],
  sharing: PlanSharing,
  setState: React.Dispatch<React.SetStateAction<PlanShareState>>,
  event: React.FormEvent<HTMLFormElement>,
): Promise<void> {
  event.preventDefault();
  const submitter =
    event.nativeEvent instanceof SubmitEvent
      ? event.nativeEvent.submitter
      : null;
  const stop =
    submitter instanceof HTMLButtonElement && submitter.value === "stop";
  const text = new FormData(event.currentTarget).get("target");
  const value = typeof text === "string" ? text.trim() : "";
  const chat = /conv_[0-9a-f-]{36}/u.exec(value)?.[0] ?? null;
  if (!stop && value.length === 0) {
    setState({
      kind: "failed",
      sharing,
      message: words.paste,
    });
    return;
  }
  setState({ kind: "saving", sharing });
  try {
    const saved = await controlMutation(
      path,
      stop ? "DELETE" : "PUT",
      stop
        ? null
        : chat === null
          ? { threadUrl: value }
          : { conversationId: chat },
    );
    setState({ kind: "ready", sharing: parseSharing(saved) });
  } catch (error) {
    setState({
      kind: "failed",
      sharing,
      message:
        error instanceof ControlApiError &&
        error.kind === "production_plan_chat_private"
          ? words.chatPrivate
          : words.notSaved,
    });
  }
}
