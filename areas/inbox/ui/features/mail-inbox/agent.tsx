import React from "react";
import { assertNever } from "@kiji-kinetics/std";
import { defineMessages } from "@kiji-kinetics/std/language";
import { useLanguage, useMessages } from "@kiji-kinetics/ui/language";
import { portalLanguage } from "@kiji-kinetics/ui/language-state";
import { INBOX_TEXT, inboxText } from "./inbox-messages";
import type {
  InboxUnansweredThread,
  InboxWhatsAppConversation,
  MailInboxMessage,
} from "@kiji-kinetics/control-api";
import { Check, MessageCircle } from "lucide-react";
import { formatListDate, formatMailDate, senderParts } from "./thread";
import { emailReplyIsOpenable, emailReplyLifecycleLabel } from "@kiji-kinetics/area-inbox-contract/ui/pages/agent-mailbox";
import type { EmailReplyQueueItem } from "@kiji-kinetics/control-api/portal/agent-mailbox";
import { readMailAgent, resumeMailAgent } from "./api";
import type {
  MailAgentHold,
  MailAgentPause,
  MailAgentState,
} from "@kiji-kinetics/control-api/portal/mail-agent";

const AGENT_TEXT = defineMessages({
  en: {
    mailboxAgent: "Mailbox agent",
    waiting: (reason: string) => `Waiting: ${reason}.`,
    paused: (reason: string) => `Paused: ${reason}.`,
    resumeProcessing: "Resume processing",
    resumeFailed: "Processing did not resume. Try again.",
    hold: {
      termsYou: (model: string) =>
        `the agent answers no new mail until you accept the data terms of ${model}`,
      termsManager: (model: string) =>
        `the agent answers no new mail until an owner or admin accepts the data terms of ${model}`,
      notReviewed: (model: string) =>
        `Kiji has not reviewed this connection to ${model} for email, so the agent answers no new mail`,
    },
    pause: {
      cases: (observed: number, limit: number) =>
        observed === 1
          ? `1 Case is open and the limit is ${limit}`
          : `${observed} Cases are open and the limit is ${limit}`,
      authorization: "Gmail authorization expired",
      policy: "the mailbox reached a policy limit",
    },
    nothingWaits: "Nothing waits for you.",
    noReplyYet: "No reply yet",
    noText: "No text. Kiji deleted it.",
    whatsappState: {
      reply_waiting: "Reply",
      handoff_requested: "Asks for you",
      no_reply_yet: "No reply yet",
      send_uncertain: "Check send",
      agent_handled: "Agent",
      person_replied: "You replied",
      closed: "Closed",
    } satisfies Record<InboxWhatsAppConversation["state"], string>,
    noOtherMail: "No other mail.",
    unread: ", unread",
    noneDecided: "No reply drafts were decided yet.",
    repliesDone: "Email replies that are done",
    waitedShort: {
      minutes: (count: number) => `${count} min`,
      hours: (count: number) => `${count} h`,
      days: (count: number) => `${count} days`,
    },
    waited: {
      minutes: (count: number) =>
        count === 1 ? "1 minute" : `${count} minutes`,
      hours: (count: number) => (count === 1 ? "1 hour" : `${count} hours`),
      days: (count: number) => `${count} days`,
    },
  },
  ja: {
    mailboxAgent: "メールボックスのエージェント",
    waiting: (reason) => `待機中: ${reason}。`,
    paused: (reason) => `一時停止中: ${reason}。`,
    resumeProcessing: "処理を再開",
    resumeFailed: "処理を再開できませんでした。もう一度お試しください。",
    hold: {
      termsYou: (model) =>
        `${model} のデータ利用規約にあなたが同意するまで、エージェントは新しいメールに返信しません`,
      termsManager: (model) =>
        `オーナーか管理者が ${model} のデータ利用規約に同意するまで、エージェントは新しいメールに返信しません`,
      notReviewed: (model) =>
        `Kiji は ${model} へのこの接続方法をメール用に審査していないため、エージェントは新しいメールに返信しません`,
    },
    pause: {
      cases: (observed, limit) =>
        `対応中のケースが${observed}件あり、上限は${limit}件です`,
      authorization: "Gmail の認可の期限が切れました",
      policy: "メールボックスがポリシーの上限に達しました",
    },
    nothingWaits: "対応待ちはありません。",
    noReplyYet: "未返信",
    noText: "テキストはありません。Kiji が削除しました。",
    whatsappState: {
      reply_waiting: "返信",
      handoff_requested: "対応を依頼",
      no_reply_yet: "未返信",
      send_uncertain: "送信を確認",
      agent_handled: "エージェント",
      person_replied: "返信済み",
      closed: "終了",
    },
    noOtherMail: "その他のメールはありません。",
    unread: "、未読",
    noneDecided: "判断済みの返信の下書きはまだありません。",
    repliesDone: "完了したメールの返信",
    waitedShort: {
      minutes: (count) => `${count}分`,
      hours: (count) => `${count}時間`,
      days: (count) => `${count}日`,
    },
    waited: {
      minutes: (count) => `${count}分`,
      hours: (count) => `${count}時間`,
      days: (count) => `${count}日`,
    },
  },
});

type StripProps = Readonly<{
  organisationId: string;
  accountId: string;
  settingsHref: string;
  canManage: boolean;
  onChange: (agent: MailAgentState | null) => void;
  onResumed: () => void;
  onTurnOn: () => void;
}>;
type StripState = Readonly<{
  agent: MailAgentState | null;
  resume: "idle" | "running" | "failed";
}>;

export class MailAgentStrip extends React.Component<StripProps, StripState> {
  state: StripState = { agent: null, resume: "idle" };
  private sentence = React.createRef<HTMLParagraphElement>();
  private read = 0;
  private disposed = false;

  componentDidMount(): void {
    this.disposed = false;
    void this.refresh();
  }
  componentWillUnmount(): void {
    this.disposed = true;
  }

  refresh = async (): Promise<void> => {
    const read = ++this.read;
    let agent: MailAgentState | null;
    try {
      agent = await readMailAgent(
        this.props.organisationId,
        this.props.accountId,
      );
    } catch {
      agent = null;
    }
    if (this.disposed || read !== this.read) return;
    this.setState({ agent, resume: "idle" });
    this.props.onChange(agent);
  };

  private resume = async (): Promise<void> => {
    this.setState({ resume: "running" });
    let resume: StripState["resume"] = "idle";
    try {
      await resumeMailAgent(this.props.organisationId, this.props.accountId);
    } catch {
      resume = "failed";
    }
    await this.refresh();
    if (!this.disposed) this.setState({ resume }, this.focusState);
  };

  private focusState = (): void => {
    if (this.sentence.current === null) this.props.onResumed();
    else this.sentence.current.focus();
  };

  render(): React.ReactNode {
    const { agent, resume } = this.state;
    if (agent === null || agent.kind === "on") return null;
    const needsSettings =
      agent.kind === "paused" && agent.reason.kind === "authorization_expired";
    const text = AGENT_TEXT[portalLanguage()];
    const words = inboxText();
    return (
      <div
        className="mail-agent-strip"
        role="group"
        aria-label={text.mailboxAgent}
        data-agent={agent.kind}
      >
        <p ref={this.sentence} tabIndex={-1}>
          {agent.kind === "off"
            ? words.agentState.off
            : agent.kind === "held"
              ? text.waiting(
                  mailAgentHoldReason(agent.reason, this.props.canManage),
                )
              : text.paused(mailAgentPauseReason(agent.reason))}
        </p>
        {agent.kind === "off" && this.props.canManage ? (
          <button type="button" onClick={this.props.onTurnOn}>
            {words.turnOn}
          </button>
        ) : null}
        {agent.kind === "paused" && !needsSettings && this.props.canManage ? (
          <button
            type="button"
            onClick={this.resume}
            disabled={resume === "running"}
          >
            {text.resumeProcessing}
          </button>
        ) : null}
        {agent.kind === "paused" ||
        (agent.kind === "held" && this.props.canManage) ? (
          <a href={this.props.settingsHref}>{words.mailboxSettings}</a>
        ) : null}
        {agent.kind === "paused" && resume === "failed" ? (
          <p role="alert">{text.resumeFailed}</p>
        ) : null}
      </div>
    );
  }
}

function mailAgentHoldReason(
  reason: MailAgentHold,
  canManage: boolean,
): string {
  const text = AGENT_TEXT[portalLanguage()].hold;
  switch (reason.kind) {
    case "model_terms":
      return canManage
        ? text.termsYou(reason.model)
        : text.termsManager(reason.model);
    case "model_not_reviewed":
      return text.notReviewed(reason.model);
    default:
      return assertNever(reason);
  }
}

function mailAgentPauseReason(reason: MailAgentPause): string {
  const text = AGENT_TEXT[portalLanguage()].pause;
  switch (reason.kind) {
    case "active_case_limit":
      return text.cases(reason.observed, reason.limit);
    case "authorization_expired":
      return text.authorization;
    case "policy_limit":
      return text.policy;
    default:
      return assertNever(reason);
  }
}

export function waitingMailDrafts(
  replies: readonly EmailReplyQueueItem[],
  accountId: string | null,
): readonly EmailReplyQueueItem[] {
  const waiting: EmailReplyQueueItem[] = [];
  for (const reply of replies)
    if (
      reply.integrationAccountId === accountId &&
      emailReplyIsOpenable(reply.lifecycleKind)
    )
      waiting.push(reply);
  waiting.sort(newestDraftFirst);
  const drafts: EmailReplyQueueItem[] = [];
  for (const draft of waiting)
    if (!mailThreadHasDraft(drafts, draft.gmailThreadId)) drafts.push(draft);
  return drafts;
}

function newestDraftFirst(
  left: EmailReplyQueueItem,
  right: EmailReplyQueueItem,
): number {
  return right.updatedAt - left.updatedAt;
}

export function mailThreadHasDraft(
  drafts: readonly EmailReplyQueueItem[],
  threadId: string,
): boolean {
  for (const draft of drafts) if (draft.gmailThreadId === threadId) return true;
  return false;
}

export type MailDraftItem = Readonly<{
  draft: EmailReplyQueueItem;
  sender: string;
  subject: string;
  since: number;
}>;

export function mailDraftItem(
  messages: readonly MailInboxMessage[],
  draft: EmailReplyQueueItem,
): MailDraftItem {
  const words = inboxText();
  if (draft.headline !== null)
    return {
      draft,
      sender: draft.headline.senderName,
      subject: draft.headline.subject || words.noSubject,
      since: draft.headline.receivedAt,
    };
  const message = threadMessage(messages, draft.gmailThreadId);
  if (message !== null)
    return {
      draft,
      sender: senderParts(message.from).name,
      subject: message.subject || words.noSubject,
      since: message.receivedAt,
    };
  return {
    draft,
    sender: words.replyDraft,
    subject: "",
    since: draft.createdAt,
  };
}

export function handledMailDrafts(
  replies: readonly EmailReplyQueueItem[],
  accountId: string | null,
): readonly EmailReplyQueueItem[] {
  const handled: EmailReplyQueueItem[] = [];
  for (const reply of replies)
    if (
      reply.integrationAccountId === accountId &&
      !emailReplyIsOpenable(reply.lifecycleKind)
    )
      handled.push(reply);
  return handled.sort(newestDraftFirst);
}

type NeedsYouProps = Readonly<{
  items: readonly MailDraftItem[];
  whatsapp?: readonly InboxWhatsAppConversation[];
  unanswered?: readonly InboxUnansweredThread[];
  openThreadId: string | null;
  openCaseId?: string | null;
  onOpen: (threadId: string) => void;
  onOpenWhatsApp?: (caseId: string) => void;
}>;

export function MailNeedsYouList(props: NeedsYouProps): React.ReactNode {
  const language = useLanguage();
  const text = AGENT_TEXT[language];
  const words = INBOX_TEXT[language];
  const whatsapp = props.whatsapp ?? [];
  const unanswered = props.unanswered ?? [];
  if (
    props.items.length === 0 &&
    whatsapp.length === 0 &&
    unanswered.length === 0
  )
    return (
      <div className="mail-case-empty">
        <Check size={18} aria-hidden="true" />
        <p>{text.nothingWaits}</p>
      </div>
    );
  const now = Date.now();
  const rows: { readonly since: number; readonly row: React.ReactNode }[] = [];
  for (const item of props.items)
    rows.push({
      since: item.since,
      row: renderNeedsYouRow(props, now, item),
    });
  for (const thread of unanswered)
    rows.push({
      since: thread.receivedAt,
      row: (
        <li key={thread.threadId}>
          <button
            type="button"
            className="mail-case-row"
            aria-current={
              props.openThreadId === thread.threadId ? "true" : undefined
            }
            data-thread-id={thread.threadId}
            onClick={props.onOpen.bind(null, thread.threadId)}
          >
            <MailAvatar name={thread.senderName} />
            <span className="mail-case-row-main">
              <span className="mail-case-row-name">{thread.senderName}</span>
              <span className="mail-case-row-line">
                {thread.subject || words.noSubject}
              </span>
            </span>
            <span className="mail-case-row-side">
              <time
                className="mail-case-row-age"
                dateTime={new Date(thread.receivedAt).toISOString()}
                title={formatMailDate(thread.receivedAt)}
              >
                {formatWaitedShort(now - thread.receivedAt)}
              </time>
              <span className="mail-case-row-kind">{text.noReplyYet}</span>
            </span>
          </button>
        </li>
      ),
    });
  for (const conversation of whatsapp)
    rows.push({
      since: conversation.waitingSince,
      row: (
        <WhatsAppRow
          key={conversation.caseId}
          conversation={conversation}
          now={now}
          open={props.openCaseId === conversation.caseId}
          onOpen={props.onOpenWhatsApp}
        />
      ),
    });
  rows.sort(longestWaitFirst);
  return (
    <ul className="mail-case-list" aria-label={words.waitingForYou}>
      {rows.map(rowNode)}
    </ul>
  );
}

function longestWaitFirst(
  left: Readonly<{ since: number }>,
  right: Readonly<{ since: number }>,
): number {
  return left.since - right.since;
}

function rowNode(entry: Readonly<{ row: React.ReactNode }>): React.ReactNode {
  return entry.row;
}

export function InboxWhatsAppList(
  props: Readonly<{
    label: string;
    conversations: readonly InboxWhatsAppConversation[];
    openCaseId: string | null;
    onOpen: (caseId: string) => void;
  }>,
): React.ReactNode {
  if (props.conversations.length === 0) return null;
  const now = Date.now();
  return (
    <ul className="mail-case-list" aria-label={props.label}>
      {props.conversations.map((conversation) => (
        <WhatsAppRow
          key={conversation.caseId}
          conversation={conversation}
          now={now}
          open={props.openCaseId === conversation.caseId}
          onOpen={props.onOpen}
        />
      ))}
    </ul>
  );
}

function WhatsAppRow(
  props: Readonly<{
    conversation: InboxWhatsAppConversation;
    now: number;
    open: boolean;
    onOpen: ((caseId: string) => void) | undefined;
  }>,
): React.ReactNode {
  const { conversation } = props;
  const text = useMessages(AGENT_TEXT);
  return (
    <li>
      <button
        type="button"
        className="mail-case-row"
        aria-current={props.open ? "true" : undefined}
        data-case-id={conversation.caseId}
        onClick={props.onOpen?.bind(null, conversation.caseId)}
      >
        <span
          className="mail-avatar"
          data-channel="whatsapp"
          aria-hidden="true"
        >
          <MessageCircle size={16} />
        </span>
        <span className="mail-case-row-main">
          <span className="mail-case-row-name">
            {conversation.customerWaId}
          </span>
          <span className="mail-case-row-line">
            {conversation.preview ?? text.noText}
          </span>
        </span>
        <span className="mail-case-row-side">
          <time
            className="mail-case-row-age"
            dateTime={new Date(conversation.waitingSince).toISOString()}
            title={formatMailDate(conversation.waitingSince)}
          >
            {formatWaitedShort(props.now - conversation.waitingSince)}
          </time>
          <span className="mail-case-row-kind">
            WhatsApp · {text.whatsappState[conversation.state]}
          </span>
        </span>
      </button>
    </li>
  );
}

function renderNeedsYouRow(
  props: NeedsYouProps,
  now: number,
  item: MailDraftItem,
): React.ReactNode {
  const threadId = item.draft.gmailThreadId;
  return (
    <li key={threadId}>
      <button
        type="button"
        className="mail-case-row"
        aria-current={props.openThreadId === threadId ? "true" : undefined}
        data-thread-id={threadId}
        onClick={props.onOpen.bind(null, threadId)}
      >
        <MailAvatar name={item.sender} />
        <span className="mail-case-row-main">
          <span className="mail-case-row-name">{item.sender}</span>
          {item.subject === "" ? null : (
            <span className="mail-case-row-line">{item.subject}</span>
          )}
        </span>
        <span className="mail-case-row-side">
          <time
            className="mail-case-row-age"
            dateTime={new Date(item.since).toISOString()}
            title={formatMailDate(item.since)}
          >
            {formatWaitedShort(now - item.since)}
          </time>
          <span className="mail-case-row-kind">
            {AGENT_TEXT[portalLanguage()].whatsappState.reply_waiting}
          </span>
        </span>
      </button>
    </li>
  );
}

type OtherMailProps = Readonly<{
  messages: readonly MailInboxMessage[];
  openThreadId: string | null;
  onOpen: (threadId: string) => void;
}>;

export function MailOtherList(props: OtherMailProps): React.ReactNode {
  const language = useLanguage();
  const text = AGENT_TEXT[language];
  const words = INBOX_TEXT[language];
  if (props.messages.length === 0)
    return (
      <div className="mail-case-empty">
        <p>{text.noOtherMail}</p>
      </div>
    );
  return (
    <ul
      className="mail-case-list"
      data-list="other"
      aria-label={words.otherMail}
    >
      {props.messages.map((message) => {
        const sender = senderParts(message.from).name;
        return (
          <li key={message.threadId}>
            <button
              type="button"
              className="mail-case-row"
              aria-current={
                props.openThreadId === message.threadId ? "true" : undefined
              }
              data-thread-id={message.threadId}
              data-unread={message.unread ? "true" : undefined}
              onClick={props.onOpen.bind(null, message.threadId)}
            >
              <MailAvatar name={sender} />
              <span className="mail-case-row-main">
                <span className="mail-case-row-name">
                  {sender}
                  {message.unread ? (
                    <span className="visually-hidden">{text.unread}</span>
                  ) : null}
                </span>
                <span className="mail-case-row-line">
                  {message.subject || words.noSubject}
                </span>
              </span>
              <span className="mail-case-row-side">
                <time
                  className="mail-case-row-age"
                  dateTime={new Date(message.receivedAt).toISOString()}
                  title={formatMailDate(message.receivedAt)}
                >
                  {formatListDate(message.receivedAt)}
                </time>
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

type HandledProps = Readonly<{
  replies: readonly EmailReplyQueueItem[];
  names: ReadonlyMap<string, string>;
  messages: readonly MailInboxMessage[];
  openThreadId: string | null;
  onOpen: (threadId: string) => void;
}>;

export function MailHandledList(props: HandledProps): React.ReactNode {
  const text = useMessages(AGENT_TEXT);
  if (props.replies.length === 0)
    return (
      <div className="mail-case-empty">
        <p>{text.noneDecided}</p>
      </div>
    );
  return (
    <ul className="mail-case-list" aria-label={text.repliesDone}>
      {props.replies.map(renderHandledRow.bind(null, props))}
    </ul>
  );
}

function renderHandledRow(
  props: HandledProps,
  reply: EmailReplyQueueItem,
): React.ReactNode {
  return (
    <li key={reply.proposalId}>
      <button
        type="button"
        className="mail-case-row mail-handled-row"
        aria-current={
          props.openThreadId === reply.gmailThreadId ? "true" : undefined
        }
        onClick={props.onOpen.bind(null, reply.gmailThreadId)}
      >
        <time
          className="mail-handled-time"
          dateTime={new Date(reply.updatedAt).toISOString()}
        >
          {formatListDate(reply.updatedAt)}
        </time>
        <span className="mail-case-row-main">
          <span className="mail-case-row-line">
            <strong>{handledSender(props, reply)}</strong>
            {" · "}
            {emailReplyLifecycleLabel(reply.lifecycleKind, portalLanguage())}
          </span>
        </span>
      </button>
    </li>
  );
}

function handledSender(
  props: HandledProps,
  reply: EmailReplyQueueItem,
): string {
  const named = props.names.get(reply.proposalId);
  if (named !== undefined) return named;
  const message = threadMessage(props.messages, reply.gmailThreadId);
  return message === null
    ? inboxText().replyDraft
    : senderParts(message.from).name;
}

function MailAvatar(
  props: Readonly<{ name: string; size?: "small" }>,
): React.ReactNode {
  return (
    <span
      className="mail-avatar"
      data-tone={avatarTone(props.name)}
      data-size={props.size}
      aria-hidden="true"
    >
      {initials(props.name)}
    </span>
  );
}

function initials(name: string): string {
  let letters = "";
  for (const word of name.split(/[\s·,.@_-]+/u))
    if (/^[\p{L}\p{N}]/u.test(word) && letters.length < 2)
      letters += [...word][0]?.toLocaleUpperCase() ?? "";
  return letters || "?";
}

const AVATAR_TONES = ["accent", "ok", "warn"] as const;

function avatarTone(name: string): (typeof AVATAR_TONES)[number] {
  let sum = 0;
  for (const character of name) sum += character.codePointAt(0) ?? 0;
  return AVATAR_TONES[sum % AVATAR_TONES.length] ?? "accent";
}

function formatWaitedShort(waited: number): string {
  return formatWaitedIn(AGENT_TEXT[portalLanguage()].waitedShort, waited);
}

export function formatWaited(waited: number): string {
  return formatWaitedIn(AGENT_TEXT[portalLanguage()].waited, waited);
}

function formatWaitedIn(
  units: (typeof AGENT_TEXT)["en"]["waited"],
  waited: number,
): string {
  const minutes = Math.max(1, Math.floor(waited / 60_000));
  if (minutes < 60) return units.minutes(minutes);
  const hours = Math.floor(minutes / 60);
  if (hours < 48) return units.hours(hours);
  return units.days(Math.floor(hours / 24));
}

function threadMessage(
  messages: readonly MailInboxMessage[],
  threadId: string,
): MailInboxMessage | null {
  for (const message of messages)
    if (message.threadId === threadId) return message;
  return null;
}
