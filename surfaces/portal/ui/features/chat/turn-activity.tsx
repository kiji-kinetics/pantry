import React from "react";
import {
  ArrowUpRight,
  BookOpen,
  CircleAlert,
  CircleCheck,
  ListTodo,
  LoaderCircle,
} from "lucide-react";
import { ReasoningSteps, type ReasoningStep } from "@kiji-kinetics/ui/index";
import {
  Trace,
  TraceCollapsible,
  TraceCollapsibleContent,
  TraceCollapsibleTrigger,
  TraceDescription,
  TraceIcon,
  TraceLine,
  TraceTitle,
  type TraceStatus,
} from "@kiji-kinetics/ui/trace";
import type {
  ChatTimelineView,
  ChatWork,
} from "@kiji-kinetics/control-api/portal/chat";
import type { ConversationId } from "@kiji-kinetics/control-api";
import { CHAT_TEXTS } from "@kiji-kinetics/control-api/texts/chat";
import { CHAT_TOOL_TEXTS } from "@kiji-kinetics/control-api/texts/chat-tools";
import type { Variant } from "@kiji-kinetics/type-utils";
import { assertNever } from "@kiji-kinetics/std";
import {
  defineMessages,
  serverTextIn,
  type Language,
} from "@kiji-kinetics/std/language";
import { useLanguage } from "@kiji-kinetics/ui/language";
import { portalLanguage } from "@kiji-kinetics/ui/language-state";
import { readChatCaseId } from "@kiji-kinetics/area-brain-contract/ui/execution-client";
import { brainCaseHref } from "@kiji-kinetics/area-brain-contract/ui/features/brain/address";
import { controlRead } from "@kiji-kinetics/control/portal/control-client";
import {
  ChatApprovalRow,
  ChatReceiptRow,
  receiptNeedsAttention,
} from "./operation-events";

const TURN_MESSAGES = defineMessages({
  en: {
    working: "Working",
    workedFor: (duration: string) => `Worked for ${duration}`,
    seconds: (seconds: number) => `${seconds}s`,
    minutes: (minutes: number, seconds: number) => `${minutes}m ${seconds}s`,
    steps: (count: number) => `${count} ${count === 1 ? "step" : "steps"}`,
    activity: "Activity",
    progressUpdate: "Progress update",
    activityUpdate: "Activity update",
    runDetails: "Run details",
    opensInNewTab: "opens in a new tab",
  },
  ja: {
    working: "作業中",
    workedFor: (duration) => `作業時間 ${duration}`,
    seconds: (seconds) => `${seconds}秒`,
    minutes: (minutes, seconds) => `${minutes}分${seconds}秒`,
    steps: (count) => `${count}ステップ`,
    activity: "アクティビティ",
    progressUpdate: "進捗の更新",
    activityUpdate: "アクティビティの更新",
    runDetails: "実行の詳細",
    opensInNewTab: "新しいタブで開きます",
  },
});

function turnText(): (typeof TURN_MESSAGES)["en"] {
  return TURN_MESSAGES[portalLanguage()];
}

/** A duration in the Portal's language, such as "6s" or "1m 4s". */
export function formatWorkDuration(seconds: number): string {
  const text = turnText();
  if (seconds < 60) return text.seconds(seconds);
  return text.minutes(Math.floor(seconds / 60), seconds % 60);
}

type ToolEvent = Variant<ChatTimelineView, "tool_started" | "tool_settled">;
type ApprovalEvent = Variant<ChatTimelineView, "approval">;
type ReceiptEvent = Variant<ChatTimelineView, "receipt">;

type TurnItem =
  | Readonly<{ kind: "note"; eventId: string; progress: boolean; text: string }>
  /** A source that the turn read, such as "Read Commerce context." */
  | Readonly<{ kind: "read"; eventId: string; text: string }>
  | Readonly<{ kind: "tools"; destination: string; events: ToolEvent[] }>
  | Readonly<{ kind: "approval"; event: ApprovalEvent }>
  | Readonly<{ kind: "receipt"; event: ReceiptEvent }>;

/** The work of one turn: the items that its one line above the answer holds. */
export type TurnActivity = Readonly<{
  requestId: string;
  /** The line takes the place of the turn's first folded event. */
  firstEventId: string;
  items: readonly TurnItem[];
  /** The time that the turn worked; a wait for a retry does not count. */
  workedMs: number;
}>;

export type ChatTurns = Readonly<{
  turns: ReadonlyMap<string, TurnActivity>;
  /** The events that the lines hold; the timeline does not show them again. */
  folded: ReadonlySet<string>;
}>;

/**
 * Folds the work of each turn into one line: progress notes, the sources that
 * it read, tool steps, decided approvals and recorded receipts. A source
 * that the turn read several times shows one time. An approval that still waits and a
 * receipt with a failed or unknown outcome stay in the timeline, in view.
 */
export function collectChatTurns(
  events: readonly ChatTimelineView[],
): ChatTurns {
  const settledTools = new Set<string>();
  const settledApprovals = new Set<string>();
  const stretches = new Map<string, WorkStretch>();
  for (const event of events) {
    if (event.kind === "tool_settled") settledTools.add(toolKey(event));
    if (event.kind === "approval" && event.approval.kind === "settled")
      settledApprovals.add(event.approval.approvalId);
    countWork(stretches, event);
  }
  const building = new Map<
    string,
    { firstEventId: string; items: TurnItem[] }
  >();
  const folded = new Set<string>();
  for (const event of events) {
    const item = turnItem(event, settledTools, settledApprovals);
    if (item === undefined) continue;
    folded.add(event.eventId);
    if (item === null) continue;
    let turn = building.get(event.requestId);
    if (turn === undefined) {
      turn = { firstEventId: event.eventId, items: [] };
      building.set(event.requestId, turn);
    }
    if (item.kind === "read" && turn.items.some(sameRead.bind(null, item)))
      continue;
    const last = turn.items.at(-1);
    if (
      item.kind === "tools" &&
      last?.kind === "tools" &&
      last.destination === item.destination
    )
      last.events.push(...item.events);
    else turn.items.push(item);
  }
  const turns = new Map<string, TurnActivity>();
  for (const [requestId, turn] of building) {
    const stretch = stretches.get(requestId);
    turns.set(requestId, {
      requestId,
      firstEventId: turn.firstEventId,
      items: turn.items,
      workedMs:
        stretch === undefined
          ? 0
          : stretch.before + stretch.end - stretch.start,
    });
  }
  return { turns, folded };
}

/** The work time of one turn: the stretches before a retry, and the open one. */
type WorkStretch = {
  before: number;
  start: number;
  end: number;
  over: boolean;
};

/**
 * Adds an event to the work time of its turn. A run that failed or that a
 * person stopped ends a stretch; the first event after a retry starts the
 * next one, so the wait between them does not count.
 */
function countWork(
  stretches: Map<string, WorkStretch>,
  event: ChatTimelineView,
): void {
  const at = event.createdAt;
  const stretch = stretches.get(event.requestId);
  if (stretch === undefined)
    stretches.set(event.requestId, {
      before: 0,
      start: at,
      end: at,
      over: runEnded(event),
    });
  else if (stretch.over) {
    stretch.before += stretch.end - stretch.start;
    stretch.start = at;
    stretch.end = at;
    stretch.over = runEnded(event);
  } else {
    stretch.start = Math.min(stretch.start, at);
    stretch.end = Math.max(stretch.end, at);
    stretch.over = runEnded(event);
  }
}

function runEnded(event: ChatTimelineView): boolean {
  return event.kind === "run_failed" || event.kind === "run_cancelled";
}

function sameRead(item: TurnItem, other: TurnItem): boolean {
  return (
    other.kind === "read" && item.kind === "read" && other.text === item.text
  );
}

/**
 * The item that an event adds to its turn's line; null for an event that the
 * line replaces with a later one; undefined for an event that stays in the
 * timeline.
 */
function turnItem(
  event: ChatTimelineView,
  settledTools: ReadonlySet<string>,
  settledApprovals: ReadonlySet<string>,
): TurnItem | null | undefined {
  switch (event.kind) {
    case "progress":
    case "activity":
      return {
        kind: "note",
        eventId: event.eventId,
        progress: event.kind === "progress",
        text: event.text,
      };
    case "context":
      return { kind: "read", eventId: event.eventId, text: event.text };
    case "tool_started":
      return settledTools.has(toolKey(event))
        ? null
        : {
            kind: "tools",
            destination: event.tool.destination,
            events: [event],
          };
    case "tool_settled":
      return {
        kind: "tools",
        destination: event.tool.destination,
        events: [event],
      };
    case "approval":
      if (event.approval.kind === "settled") return { kind: "approval", event };
      return settledApprovals.has(event.approval.approvalId) ? null : undefined;
    case "receipt":
      return receiptNeedsAttention(event.receipt)
        ? undefined
        : { kind: "receipt", event };
    default:
      return undefined;
  }
}

function toolKey(event: ToolEvent): string {
  return JSON.stringify([event.requestId, event.tool.toolCallId]);
}

/** Where the line's "Run details" link reads the chat's Case. */
export type RunDetails = Readonly<{
  organisationId: string;
  conversationId: ConversationId;
  activityPath: string;
}>;

export function ChatTurnActivity(props: {
  readonly turn: TurnActivity;
  readonly work: ChatWork;
  readonly inherited: (event: ChatTimelineView) => boolean;
  readonly runDetails: RunDetails | null;
}): React.ReactNode {
  const { turn, work } = props;
  const language = useLanguage();
  const text = TURN_MESSAGES[language];
  const running = work.kind === "running" && work.requestId === turn.requestId;
  const status = running ? "running" : turnStatus(turn, work);
  const steps = turn.items.reduce(
    (count, item) =>
      item.kind === "tools" ? count + toolCalls(item).length : count,
    0,
  );
  // A turn takes at least a second; a faster one still reads "1s".
  const seconds = Math.max(1, Math.round(turn.workedMs / 1000));
  return (
    <Trace className="chat-turn-activity">
      <TraceCollapsible>
        <TraceCollapsibleTrigger>
          <TraceLine status={status}>
            <TraceIcon spinning={running}>
              {running ? (
                <LoaderCircle />
              ) : status === "error" ? (
                <CircleAlert />
              ) : (
                <CircleCheck />
              )}
            </TraceIcon>
            <TraceTitle>
              {running
                ? text.working
                : text.workedFor(formatWorkDuration(seconds))}
            </TraceTitle>
            {steps === 0 ? null : (
              <TraceDescription>{text.steps(steps)}</TraceDescription>
            )}
          </TraceLine>
        </TraceCollapsibleTrigger>
        <TraceCollapsibleContent keepMounted>
          <Trace>
            {turn.items.map((item) =>
              renderItem(item, work, props.inherited, language),
            )}
            {props.runDetails === null ? null : (
              <ChatRunDetailsLink {...props.runDetails} />
            )}
          </Trace>
        </TraceCollapsibleContent>
      </TraceCollapsible>
    </Trace>
  );
}

function turnStatus(turn: TurnActivity, work: ChatWork): TraceStatus {
  for (const item of turn.items) {
    if (
      item.kind === "tools" &&
      toolCalls(item).some((event) => toolStepState(event, work) === "failed")
    )
      return "error";
    if (
      item.kind === "approval" &&
      item.event.approval.kind === "settled" &&
      item.event.approval.outcome === "failed"
    )
      return "error";
  }
  return "completed";
}

function renderItem(
  item: TurnItem,
  work: ChatWork,
  inherited: (event: ChatTimelineView) => boolean,
  language: Language,
): React.ReactNode {
  const text = TURN_MESSAGES[language];
  switch (item.kind) {
    case "note":
      return (
        <TraceCollapsible key={item.eventId}>
          <TraceCollapsibleTrigger>
            <TraceLine status="completed">
              <TraceIcon>
                <ListTodo />
              </TraceIcon>
              <TraceTitle>
                {item.progress ? text.progressUpdate : text.activityUpdate}
              </TraceTitle>
            </TraceLine>
          </TraceCollapsibleTrigger>
          <TraceCollapsibleContent>
            <p>{CHAT_TEXTS.in(language, item.text)}</p>
          </TraceCollapsibleContent>
        </TraceCollapsible>
      );
    case "read":
      return (
        <TraceLine key={item.eventId} status="completed">
          <TraceIcon>
            <BookOpen />
          </TraceIcon>
          <TraceTitle>{CHAT_TEXTS.in(language, item.text)}</TraceTitle>
        </TraceLine>
      );
    case "tools":
      return (
        <ReasoningSteps
          key={toolKey(item.events[0] as ToolEvent)}
          summary={
            item.destination === ""
              ? text.activity
              : CHAT_TOOL_TEXTS.in(language, item.destination)
          }
          steps={toolSteps(item, work, language)}
        />
      );
    case "approval":
      return (
        <ChatApprovalRow
          key={item.event.eventId}
          approval={item.event.approval}
          inherited={inherited(item.event)}
        />
      );
    case "receipt":
      return (
        <ChatReceiptRow key={item.event.eventId} receipt={item.event.receipt} />
      );
    default:
      return assertNever(item, "Unknown turn item");
  }
}

/** The latest event of each tool call of an item, in the order of the calls. */
function toolCalls(item: Variant<TurnItem, "tools">): ToolEvent[] {
  const calls = new Map<string, ToolEvent>();
  for (const event of item.events) calls.set(event.tool.toolCallId, event);
  return [...calls.values()];
}

/**
 * One step for each tool call. The server words the action, the object, the
 * destination and the summary in English; `CHAT_TOOL_TEXTS` gives the words of
 * the person's language, and leaves a name or an id as it is. A summary can
 * also be a note of the chat, such as the result of a documentation read.
 */
function toolSteps(
  item: Variant<TurnItem, "tools">,
  work: ChatWork,
  language: Language,
): ReasoningStep[] {
  const words = (english: string): string =>
    CHAT_TOOL_TEXTS.in(language, english);
  const summary = (english: string): string =>
    serverTextIn(language, english, [CHAT_TOOL_TEXTS, CHAT_TEXTS]);
  return toolCalls(item).map((event) => ({
    id: event.tool.toolCallId,
    label: words(event.tool.action),
    detail:
      event.kind === "tool_settled"
        ? [event.summary, event.receipt?.summary ?? ""]
            .filter((text) => text !== "")
            .map(summary)
            .join(" · ")
        : `${words(event.tool.object)} · ${words(event.tool.destination)}`,
    state: toolStepState(event, work),
  }));
}

function toolStepState(
  event: ToolEvent,
  work: ChatWork,
): ReasoningStep["state"] {
  if (event.kind === "tool_started") {
    return work.kind === "running" && work.requestId === event.requestId
      ? "running"
      : "waiting";
  }
  switch (event.outcome) {
    case "succeeded":
      return "completed";
    case "failed":
    case "denied":
      return "failed";
    case "indeterminate":
      return "waiting";
    default:
      return assertNever(event.outcome, "Unknown tool outcome");
  }
}

/** The Case of each chat that a link has read; a chat keeps its Case. */
const chatCases = new Map<ConversationId, string>();

/**
 * Opens the chat's Case in Agents › Activity, where its run record shows each
 * tool input and output. It reads the Case when the line opens; a person who
 * may not read the chat's work sees no link.
 */
class ChatRunDetailsLink extends React.Component<
  RunDetails,
  { readonly caseId: string | null }
> {
  state = { caseId: chatCases.get(this.props.conversationId) ?? null };
  private mounted = false;

  componentDidMount(): void {
    this.mounted = true;
    if (this.state.caseId === null) void this.read();
  }
  componentWillUnmount(): void {
    this.mounted = false;
  }
  private async read(): Promise<void> {
    try {
      const caseId = await readChatCaseId(
        { read: controlRead },
        this.props.organisationId,
        this.props.conversationId,
      );
      chatCases.set(this.props.conversationId, caseId);
      if (this.mounted) this.setState({ caseId });
    } catch {
      // No link: the person may not read this chat's work, or it has none.
    }
  }
  render(): React.ReactNode {
    if (this.state.caseId === null) return null;
    const text = turnText();
    return (
      <a
        className="chat-run-details"
        href={brainCaseHref(this.props.activityPath, this.state.caseId)}
        target="_blank"
        rel="noopener noreferrer"
        aria-label={`${text.runDetails}, ${text.opensInNewTab}`}
      >
        {text.runDetails}
        <ArrowUpRight aria-hidden="true" />
      </a>
    );
  }
}
