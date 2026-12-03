import { formatLifecycle } from "@kiji-kinetics/ui/formatting";
import type { StatusChipStatus } from "@kiji-kinetics/ui/status-chip";
import { assertNever } from "@kiji-kinetics/std";
import { defineMessages, type Language } from "@kiji-kinetics/std/language";
import type { AgentMailboxView, MailboxPauseReasonView } from "@kiji-kinetics/control-api/portal/agent-mailbox";

/**
 * The words of a mailbox's state and of its reply drafts. Each function takes
 * the Portal's language from its caller: a contract reads no Portal state.
 */
const MAILBOX_TEXT = defineMessages({
  en: {
    summary: {
      disconnected:
        "Gmail is not connected. Kiji Pantry reads no mail until you reconnect this mailbox.",
      off: "Off. New mail stays in Gmail untouched.",
      starting: "On. Kiji Pantry is starting to watch this mailbox.",
      paused: "Paused. New mail stays in Gmail until processing resumes.",
      on: (agent: string | null) =>
        `On. ${agent ?? "The assigned agent"} reads new mail and prepares replies.`,
    },
    off: "Off",
    on: "On",
    paused: (reason: string) => `Paused · ${reason}`,
    pauseReason: {
      emailsInProgress: "emails in progress",
      inProgress: (observed: string, count: number) =>
        `${observed} ${count === 1 ? "email" : "emails"} in progress`,
      hourly: "hourly message limit",
      daily: "daily token budget",
      messageTooLarge: "message too large",
      attachmentTooLarge: "attachment too large",
      authorization: "Gmail sign-in expired",
      other: "limit reached",
    },
    pauseCopy: {
      cases: (observed: string | null, limit: string | null) =>
        `Processing paused: ${observed} emails are in progress, and ${limit} is the most at one time. Resume lets them finish first.`,
      hourly: (observed: string | null, limit: string | null) =>
        `Processing paused at the hourly message limit (${observed} of ${limit} this hour).`,
      daily: (limit: string | null) =>
        `Processing paused at the daily token budget (${limit} tokens).`,
      messageTooLarge: (observed: string | null, limit: string | null) =>
        `Processing paused on a message larger than the policy allows (${observed} of ${limit} bytes).`,
      attachmentTooLarge: (observed: string | null, limit: string | null) =>
        `Processing paused on an attachment larger than the policy allows (${observed} of ${limit} bytes).`,
      authorization:
        "Processing paused because Gmail authorization expired. New mail is waiting in Gmail, unread. Reconnect to resume.",
      attachmentsTotal: (observed: string | null, limit: string | null) =>
        `Processing paused on a message whose attachments together exceed the policy limit (${observed} of ${limit} bytes).`,
      other: "Processing paused by a policy limit.",
    },
    lifecycle: {
      awaiting_approval: "Awaiting your approval",
      sent: "Sent",
      rejected: "Rejected",
      invalidated: "Invalidated by a Gmail edit",
      expired: "Expired",
      superseded: "Superseded by a newer version",
      send_indeterminate: "Send unconfirmed",
      proposal_missing: "Draft deleted in Gmail",
      recorded: "Recorded",
    },
    status: {
      needsReview: "Needs review",
      sent: "Sent",
      unconfirmed: "Unconfirmed",
      closed: "Closed",
      rejected: "Rejected",
      superseded: "Superseded",
      recorded: "Recorded",
    },
  },
  ja: {
    summary: {
      disconnected:
        "Gmail は接続されていません。このメールボックスを再接続するまで、Kiji Pantry はメールを読みません。",
      off: "オフ。新しいメールは Gmail にそのまま残ります。",
      starting: "オン。Kiji Pantry がこのメールボックスの監視を始めています。",
      paused:
        "一時停止中。処理を再開するまで、新しいメールは Gmail に残ります。",
      on: (agent) =>
        `オン。${agent ?? "割り当てたエージェント"} が新しいメールを読み、返信を用意します。`,
    },
    off: "オフ",
    on: "オン",
    paused: (reason) => `一時停止中 · ${reason}`,
    pauseReason: {
      emailsInProgress: "処理中のメール",
      inProgress: (observed) => `処理中のメール ${observed}件`,
      hourly: "1時間のメッセージ上限",
      daily: "1日のトークン予算",
      messageTooLarge: "メッセージが大きすぎます",
      attachmentTooLarge: "添付ファイルが大きすぎます",
      authorization: "Gmail のログインの期限切れ",
      other: "上限に到達",
    },
    pauseCopy: {
      cases: (observed, limit) =>
        `処理を一時停止しました: 処理中のメールが${observed}件あり、同時に処理できるのは${limit}件までです。再開すると、先にそれらを終わらせます。`,
      hourly: (observed, limit) =>
        `1時間のメッセージ上限で、処理を一時停止しました（この1時間で${limit}件中${observed}件）。`,
      daily: (limit) =>
        `1日のトークン予算（${limit}トークン）で、処理を一時停止しました。`,
      messageTooLarge: (observed, limit) =>
        `ポリシーで許可される大きさを超えるメッセージで、処理を一時停止しました（${limit}バイト中${observed}バイト）。`,
      attachmentTooLarge: (observed, limit) =>
        `ポリシーで許可される大きさを超える添付ファイルで、処理を一時停止しました（${limit}バイト中${observed}バイト）。`,
      authorization:
        "Gmail の認可の期限が切れたため、処理を一時停止しました。新しいメールは、未読のまま Gmail で待っています。再開するには再接続してください。",
      attachmentsTotal: (observed, limit) =>
        `添付ファイルの合計がポリシーの上限を超えるメッセージで、処理を一時停止しました（${limit}バイト中${observed}バイト）。`,
      other: "ポリシーの上限で、処理を一時停止しました。",
    },
    lifecycle: {
      awaiting_approval: "あなたの承認待ち",
      sent: "送信済み",
      rejected: "却下済み",
      invalidated: "Gmail での編集により無効",
      expired: "期限切れ",
      superseded: "新しい版に置き換え",
      send_indeterminate: "送信未確認",
      proposal_missing: "Gmail で下書きを削除",
      recorded: "記録済み",
    },
    status: {
      needsReview: "要確認",
      sent: "送信済み",
      unconfirmed: "未確認",
      closed: "終了",
      rejected: "却下済み",
      superseded: "置き換え済み",
      recorded: "記録済み",
    },
  },
});

/**
 * An agent in a mailbox's list. A mailbox can be assigned to an agent that is
 * installed. An agent that exists without an active installation is named
 * too, so that the person sees why it cannot be chosen.
 */
export type MailboxInstallationOption =
  | {
      readonly kind: "ready";
      readonly installationId: string;
      readonly label: string;
      readonly agentDefinitionId?: never;
    }
  | {
      readonly kind: "setup_needed";
      readonly agentDefinitionId: string;
      readonly label: string;
      readonly installationId?: never;
    };

/**
 * The one sentence under a mailbox's address. It says if the agent reads mail
 * now and, if it does not, what holds it back.
 */
export function gmailMailboxSummary(
  mailbox: AgentMailboxView,
  agentName: string | null,
  language: Language,
): string {
  const text = MAILBOX_TEXT[language].summary;
  if (mailbox.connectionLifecycle !== "active") {
    return text.disconnected;
  }
  switch (mailbox.policy.kind) {
    case "disabled_by_default":
    case "disabled_by_operator":
      return text.off;
    case "enabled": {
      const processing = mailbox.runtime?.processing ?? null;
      if (processing === null) {
        return text.starting;
      }
      if (processing.kind === "paused") {
        return text.paused;
      }
      return text.on(agentName);
    }
    default:
      return assertNever(mailbox.policy, "Unhandled agent mailbox variant");
  }
}

/**
 * The one chip a mailbox shows, in the list and in its own view. A working
 * connection is Off, On or Paused. A broken connection outranks
 * them, because "On" is false while Gmail refuses Pantry.
 */
export function gmailMailboxStatus(
  mailbox: AgentMailboxView,
  language: Language,
): StatusChipStatus {
  const text = MAILBOX_TEXT[language];
  if (mailbox.connectionLifecycle !== "active") {
    return {
      kind: "warning",
      label: formatLifecycle(mailbox.connectionLifecycle),
    };
  }
  if (mailbox.policy.kind !== "enabled")
    return { kind: "neutral", label: text.off };
  const processing = mailbox.runtime?.processing ?? null;
  // The switch is on, but the runtime has not reported: on, not yet live.
  if (processing === null) return { kind: "info", label: text.on };
  switch (processing.kind) {
    case "paused":
      return {
        kind: "warning",
        label: text.paused(gmailPauseReasonLabel(processing.reason, language)),
      };
    case "evaluating":
    case "scheduled":
    case "waiting":
      return { kind: "success", label: text.on };
    default:
      return assertNever(processing, "Unhandled agent mailbox variant");
  }
}

/** The pause reason in the few words that fit beside "Paused" on a chip. */
function gmailPauseReasonLabel(
  reason: MailboxPauseReasonView,
  language: Language,
): string {
  const text = MAILBOX_TEXT[language].pauseReason;
  switch (reason.kind) {
    case "active_case_limit":
      return reason.observed === null
        ? text.emailsInProgress
        : text.inProgress(reason.observed.toLocaleString(), reason.observed);
    case "hourly_message_limit":
      return text.hourly;
    case "daily_token_budget":
      return text.daily;
    case "message_too_large":
      return text.messageTooLarge;
    case "attachment_too_large":
    case "attachment_total_too_large":
      return text.attachmentTooLarge;
    case "authorization_expired":
      return text.authorization;
    default:
      return text.other;
  }
}

export function gmailPauseCopy(
  reason: MailboxPauseReasonView,
  language: Language,
): string {
  const text = MAILBOX_TEXT[language].pauseCopy;
  const observed = reason.observed?.toLocaleString() ?? null;
  const limit = reason.limit?.toLocaleString() ?? null;
  switch (reason.kind) {
    case "active_case_limit":
      return text.cases(observed, limit);
    case "hourly_message_limit":
      return text.hourly(observed, limit);
    case "daily_token_budget":
      return text.daily(limit);
    case "message_too_large":
      return text.messageTooLarge(observed, limit);
    case "attachment_too_large":
      return text.attachmentTooLarge(observed, limit);
    case "authorization_expired":
      return text.authorization;
    case "attachment_total_too_large":
      return text.attachmentsTotal(observed, limit);
    default:
      return text.other;
  }
}

export function emailReplyIsOpenable(lifecycleKind: string): boolean {
  return lifecycleKind === "awaiting_approval";
}

/** A reply draft's state, by its lifecycle; an unknown one is "Recorded". */
export function emailReplyLifecycleLabel(
  lifecycleKind: string,
  language: Language,
): string {
  const text = MAILBOX_TEXT[language].lifecycle;
  switch (lifecycleKind) {
    case "awaiting_approval":
    case "sent":
    case "rejected":
    case "invalidated":
    case "expired":
    case "superseded":
    case "send_indeterminate":
    case "proposal_missing":
      return text[lifecycleKind];
    default:
      return text.recorded;
  }
}

export function emailReplyLifecycleStatus(
  lifecycleKind: string,
  language: Language,
): StatusChipStatus {
  const text = MAILBOX_TEXT[language].status;
  switch (lifecycleKind) {
    case "awaiting_approval":
      return { kind: "info", label: text.needsReview };
    case "sent":
      return { kind: "success", label: text.sent };
    case "send_indeterminate":
      return { kind: "warning", label: text.unconfirmed };
    case "invalidated":
    case "expired":
    case "proposal_missing":
      return { kind: "neutral", label: text.closed };
    case "rejected":
      return { kind: "neutral", label: text.rejected };
    case "superseded":
      return { kind: "neutral", label: text.superseded };
    default:
      return { kind: "neutral", label: text.recorded };
  }
}
