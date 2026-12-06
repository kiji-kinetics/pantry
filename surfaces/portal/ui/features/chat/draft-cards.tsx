import { VoiceApprovalLine } from "@kiji-kinetics/surface-voice/ui/features/voice/approvals";
import { Select } from "@kiji-kinetics/ui/select";
/**
 * Messages the agent drafted in this conversation for another app. Each one
 * shows as a card in the timeline at the moment it was drafted, and nothing
 * is sent until a person selects Send on it.
 */
import React from "react";
import { assertNever } from "@kiji-kinetics/std";
import { defineMessages, type Language } from "@kiji-kinetics/std/language";
import { useLanguage, useMessages } from "@kiji-kinetics/ui/language";
import { ProviderTile } from "@kiji-kinetics/ui/page-components";
import type { EmailOperationalPreviewResult, EmailOperationalQueueItem, EmailReplyPreviewResult, EmailReplyQueueItem } from "@kiji-kinetics/control-api/portal/agent-mailbox";
import {
  DraftMessageCard,
  type DraftMessageField,
  type DraftMessageReview,
  type DraftMessageStatus,
} from "@kiji-kinetics/ui/index";
import { EMAIL_REPLY_DECISION_TEXT } from "@kiji-kinetics/area-inbox-contract/ui/features/email-review/decision-labels";
import type { EmailReviewActions } from "@kiji-kinetics/area-inbox-contract/ui/features/email-review/api";
import type { EmailReviewQueue } from "@kiji-kinetics/control-api/portal/email-review";
import {
  ClaimSummary,
  ClaimTrace,
  draftClaims,
  focusNumber,
  relocateSources,
  type ClaimFocus,
} from "@kiji-kinetics/area-inbox-contract/ui/features/mail-inbox/claim-trace";
import {
  DraftBodyMarks,
  type MailSourceLinks,
} from "@kiji-kinetics/area-inbox-contract/ui/features/mail-inbox/draft-sources";
import type { ChatTimelineInsert } from "./activity";
import type { SlackChannelView, SlackDraftView } from "@kiji-kinetics/control-api/portal/slack-drafts";
import type { SlackDraftActions } from "./slack-drafts";
import type { Variant } from "@kiji-kinetics/type-utils";
import { CHAT_MESSAGES } from "./chat-messages";

const DRAFT_MESSAGES = defineMessages({
  en: {
    readFailed: "The draft could not be read. Refresh to try again.",
    email: "Email",
    reviewDraft:
      "An owner or admin with edit access to this chat must review and send this draft.",
    reviewMessage:
      "An owner or admin with edit access to this chat must review and send this message.",
    expired: "This draft expired before anyone sent it.",
    changedInGmail:
      "The draft changed in Gmail, so it can no longer be sent from here.",
    goneFromGmail: "The draft is gone from Gmail.",
    targetChanged:
      "The contact changed or is no longer allowed, so this draft cannot be sent.",
    noLongerAvailable: "This draft is no longer available.",
    to: "To",
    subject: "Subject",
    from: "From",
    thread: "Thread",
    workspace: "Workspace",
    selectIt: "Select it",
    changeIt: "Change it",
    replyInGmail: "Reply in Gmail",
    selfTest: "Your own address (test)",
    customerContact: "A customer contact",
    supplierContact: "A supplier contact",
    unconfirmedWithId: (messageId: string) =>
      `Gmail did not confirm this send, and Kiji Pantry will not try again. Look in Sent Mail for Message-ID ${messageId}.`,
    unconfirmed:
      "Gmail did not confirm this send, and Kiji Pantry will not try again. Look in Sent Mail before you act.",
    notSent: "This message was not sent. Ask the agent for a new draft.",
    changedOrGone: "The draft changed or is gone in Gmail, so it was not sent.",
    accessRemoved:
      "Access to this mailbox was removed, so the draft was not sent.",
    closed: "This draft is closed.",
    tryLater: "Try again in a moment.",
    foundInSent: "Found in Sent Mail",
    notInSent: "Not in Sent Mail",
    slackMessage: "Slack message",
    chooseChannelFirst: "Choose a channel first.",
    channelsFailed: "Slack channels could not be loaded. Try again.",
    channel: "Channel",
    chooseChannel: "Choose a channel",
    noChannel: "No channel chosen",
    slackFailed: "Slack did not post this message.",
  },
  ja: {
    readFailed: "下書きを読み込めませんでした。更新して、もう一度お試しください。",
    email: "メール",
    reviewDraft:
      "このチャットを編集できるオーナーか管理者が、この下書きを確認して送信する必要があります。",
    reviewMessage:
      "このチャットを編集できるオーナーか管理者が、このメッセージを確認して送信する必要があります。",
    expired: "この下書きは、送信される前に期限が切れました。",
    changedInGmail:
      "下書きが Gmail で変更されたため、ここからは送信できません。",
    goneFromGmail: "下書きが Gmail から消えました。",
    targetChanged:
      "連絡先が変わったか、許可されなくなったため、この下書きは送信できません。",
    noLongerAvailable: "この下書きは利用できなくなりました。",
    to: "宛先",
    subject: "件名",
    from: "差出人",
    thread: "スレッド",
    workspace: "ワークスペース",
    selectIt: "選択する",
    changeIt: "変更する",
    replyInGmail: "Gmail で返信",
    selfTest: "自分のアドレス（テスト）",
    customerContact: "お客様の連絡先",
    supplierContact: "仕入れ先の連絡先",
    unconfirmedWithId: (messageId) =>
      `Gmail がこの送信を確認できませんでした。Kiji Pantry は再送しません。送信済みメールで Message-ID ${messageId} を探してください。`,
    unconfirmed:
      "Gmail がこの送信を確認できませんでした。Kiji Pantry は再送しません。操作する前に送信済みメールを確認してください。",
    notSent:
      "このメッセージは送信されませんでした。エージェントに新しい下書きを頼んでください。",
    changedOrGone:
      "下書きが Gmail で変更されたか消えたため、送信されませんでした。",
    accessRemoved:
      "このメールボックスへのアクセスが削除されたため、下書きは送信されませんでした。",
    closed: "この下書きは終了しました。",
    tryLater: "少し待ってから、もう一度お試しください。",
    foundInSent: "送信済みメールにあった",
    notInSent: "送信済みメールになかった",
    slackMessage: "Slack メッセージ",
    chooseChannelFirst: "先にチャンネルを選んでください。",
    channelsFailed:
      "Slack のチャンネルを読み込めませんでした。もう一度お試しください。",
    channel: "チャンネル",
    chooseChannel: "チャンネルを選択",
    noChannel: "チャンネルが未選択",
    slackFailed: "Slack はこのメッセージを投稿しませんでした。",
  },
});

type DraftText = (typeof DRAFT_MESSAGES)["en"];

type EmailDraft =
  | { readonly kind: "reply"; readonly item: EmailReplyQueueItem }
  | { readonly kind: "operational"; readonly item: EmailOperationalQueueItem };

type EmailDraftContext = Readonly<{
  actions: EmailReviewActions;
  canManage: boolean;
  onChanged: () => Promise<void>;
  /** The pages that a reply's sources open; null where there are none. */
  sourceLinks: MailSourceLinks | null;
}>;

/** The card's text and its language, for the parts of a card. */
type DraftWords = Readonly<{ language: Language; text: DraftText }>;

/** Claim Trace on a reply draft: open or closed, and the claim in focus. */
type TraceState = Readonly<{
  id: string;
  open: boolean;
  focus: ClaimFocus | null;
  toggle: () => void;
  onFocus: (focus: ClaimFocus | null) => void;
}>;

/** A draft that a newer version replaced has no card of its own. */
export function emailDraftInserts(
  queue: EmailReviewQueue,
  context: EmailDraftContext,
): readonly ChatTimelineInsert[] {
  const drafts: EmailDraft[] = [
    ...queue.replies.map((item) => ({ kind: "reply" as const, item })),
    ...queue.operational.map((item) => ({
      kind: "operational" as const,
      item,
    })),
  ];
  return drafts
    .filter((draft) => draft.item.lifecycleKind !== "superseded")
    .map((draft) => ({
      key: `email:${draft.item.proposalId}`,
      createdAt: draft.item.createdAt,
      node: (
        <ChatEmailDraftCard
          key={`email:${draft.item.proposalId}`}
          draft={draft}
          context={context}
        />
      ),
    }));
}

type Preview =
  | { readonly kind: "idle" }
  | { readonly kind: "loading" }
  | {
      readonly kind: "reply";
      readonly result: EmailReplyPreviewResult;
    }
  | {
      readonly kind: "operational";
      readonly result: EmailOperationalPreviewResult;
    }
  | { readonly kind: "failed"; readonly message: string };

function ChatEmailDraftCard(
  props: Readonly<{ draft: EmailDraft; context: EmailDraftContext }>,
): React.ReactNode {
  const { draft, context } = props;
  const language = useLanguage();
  const words: DraftWords = { language, text: DRAFT_MESSAGES[language] };
  const [preview, setPreview] = React.useState<Preview>({ kind: "idle" });
  const [reloads, setReloads] = React.useState(0);
  const [traceOpen, setTraceOpen] = React.useState(false);
  const [claimFocus, setClaimFocus] = React.useState<ClaimFocus | null>(null);
  const trace: TraceState = {
    id: `chat-claim-trace-${React.useId()}`,
    open: traceOpen,
    focus: claimFocus,
    toggle: () => {
      setTraceOpen(!traceOpen);
      setClaimFocus(null);
    },
    onFocus: setClaimFocus,
  };
  const awaiting = draft.item.lifecycleKind === "awaiting_approval";
  const loadKey = `${draft.item.proposalId}:${draft.item.version}:${draft.item.lifecycleKind}`;
  // After a save, the draft is read again even when its version is the same.
  const cardContext: EmailDraftContext = {
    ...context,
    onChanged: async () => {
      await context.onChanged();
      setReloads((count) => count + 1);
    },
  };
  React.useEffect(() => {
    // A settled draft keeps the text that was last shown, so a sent message
    // stays readable on its card. Only an owner or admin may read a draft
    // that is waiting.
    if (!awaiting || !context.canManage) return;
    let current = true;
    setPreview({ kind: "loading" });
    const load =
      draft.kind === "reply"
        ? context.actions
            .loadEmailReply(draft.item.proposalId)
            .then((result): Preview => ({ kind: "reply", result }))
        : context.actions
            .loadEmailOperational(draft.item.proposalId)
            .then((result): Preview => ({ kind: "operational", result }));
    load
      .catch((error: unknown): Preview => ({
        kind: "failed",
        message:
          error instanceof Error
            ? error.message
            : words.text.readFailed,
      }))
      .then((loaded) => {
        if (current) setPreview(loaded);
      });
    return () => {
      current = false;
    };
  }, [loadKey, reloads]);
  const view = emailDraftView(draft, preview, cardContext, trace, words);
  return (
    <DraftMessageCard
      icon={<ProviderTile provider="gmail" label="" />}
      title={words.text.email}
      status={view.status}
      fields={view.fields}
      body={view.body}
      edit={view.edit}
      decision={view.decision}
      review={view.review}
      footer={
        preview.kind === "failed" && awaiting && context.canManage ? (
          <DraftReadRetry retry={setReloads.bind(null, incrementDraftReload)} />
        ) : view.decision === null || view.decision === undefined ? (
          view.footer
        ) : (
          <>
            {view.footer}
            <VoiceApprovalLine
              target={{ kind: "email_draft", id: draft.item.proposalId }}
              approve={view.decision.onSend}
            />
          </>
        )
      }
    />
  );
}

type DraftView = Pick<
  React.ComponentProps<typeof DraftMessageCard>,
  "status" | "fields" | "body" | "edit" | "decision" | "footer" | "review"
>;

function emailDraftView(
  draft: EmailDraft,
  preview: Preview,
  context: EmailDraftContext,
  trace: TraceState,
  words: DraftWords,
): DraftView {
  const text = words.text;
  const settled = settledEmailStatus(draft, text);
  if (settled !== null) {
    const shown = currentProposal(preview, text);
    return {
      status: settled,
      fields: shown === null ? targetFields(draft, text) : shown.fields,
      body: shown?.body ?? null,
      edit: null,
      decision: null,
      footer:
        draft.kind === "operational" &&
        draft.item.lifecycleKind === "send_indeterminate" &&
        context.canManage ? (
          <AttestActions proposalId={draft.item.proposalId} context={context} />
        ) : undefined,
    };
  }
  if (!context.canManage)
    return {
      status: {
        kind: "waiting",
        message: text.reviewDraft,
      },
      fields: targetFields(draft, text),
      body: null,
      edit: null,
      decision: null,
    };
  switch (preview.kind) {
    case "idle":
    case "loading":
      return {
        status: { kind: "loading" },
        fields: targetFields(draft, text),
        body: null,
        edit: null,
        decision: null,
      };
    case "failed":
      return {
        status: { kind: "unavailable", message: preview.message },
        fields: targetFields(draft, text),
        body: null,
        edit: null,
        decision: null,
      };
    case "reply":
      return replyView(draft, preview.result, context, trace, words);
    case "operational":
      return operationalView(draft, preview.result, context, words);
    default:
      return assertNever(preview, "Unknown email draft preview");
  }
}

function DraftReadRetry(
  props: Readonly<{ retry: () => void | Promise<void> }>,
): React.ReactNode {
  const text = useMessages(CHAT_MESSAGES);
  return (
    <div className="draft-message-actions">
      <button
        type="button"
        className="draft-message-button"
        data-tone="secondary"
        onClick={props.retry}
      >
        {text.tryAgain}
      </button>
    </div>
  );
}

function replyView(
  draft: EmailDraft,
  result: EmailReplyPreviewResult,
  context: EmailDraftContext,
  trace: TraceState,
  words: DraftWords,
): DraftView {
  const text = words.text;
  if (result.kind !== "current")
    return {
      status: {
        kind: "unavailable",
        message:
          result.kind === "expired"
            ? text.expired
            : result.kind === "invalidated"
              ? text.changedInGmail
              : text.goneFromGmail,
      },
      fields: targetFields(draft, text),
      body: null,
      edit: null,
      decision: null,
    };
  const proposal = result.proposal;
  return {
    status: { kind: "ready" },
    fields: [
      { label: text.to, value: proposal.to },
      { label: text.subject, value: proposal.subject },
    ],
    body: proposal.body,
    review: replyReview(result, trace, context.sourceLinks, words),
    edit: context.canManage
      ? {
          maxLength: 20_000,
          revision: proposal.version,
          onSave: async (body) => {
            await context.actions.editEmailReply(proposal.proposalId, {
              version: proposal.version,
              snapshotDigest: proposal.snapshotDigest,
              challenge: result.challenge,
              body,
            });
            await context.onChanged();
            return null;
          },
        }
      : null,
    decision: context.canManage
      ? {
          ...EMAIL_REPLY_DECISION_TEXT[words.language].decision,
          onSend: async () => {
            await context.actions.approveEmailReply(proposal.proposalId, {
              version: proposal.version,
              snapshotDigest: proposal.snapshotDigest,
              challenge: result.challenge,
            });
            await context.onChanged();
            return null;
          },
          onDiscard: async () => {
            await context.actions.rejectEmailReply(proposal.proposalId);
            await context.onChanged();
            return null;
          },
        }
      : null,
  };
}

/**
 * The claims of a reply draft and the records behind them. While the person
 * edits, the claims follow the text in the editor.
 */
function replyReview(
  result: Variant<EmailReplyPreviewResult, "current">,
  trace: TraceState,
  links: MailSourceLinks | null,
  words: DraftWords,
): DraftMessageReview {
  const claimsOf = (body: string) => {
    const sources = relocateSources(result.proposal.body, result.sources, body);
    return { sources, claims: draftClaims(body, sources) };
  };
  return {
    renderBody: (body) => {
      const { sources, claims } = claimsOf(body);
      return (
        <DraftBodyMarks
          body={body}
          sources={sources}
          active={focusNumber(trace.focus, claims)}
          showNumbers={trace.open}
          unsourced={claims.filter((claim) => claim.numbers.length === 0)}
          activeUnsourced={
            trace.focus?.kind === "claim" ? trace.focus.key : null
          }
        />
      );
    },
    renderPanel: (draft) => {
      const { sources, claims } = claimsOf(draft.body);
      const select = draft.select;
      return (
        <>
          <ClaimSummary
            claims={claims}
            open={trace.open}
            controls={trace.id}
            onToggle={trace.toggle}
            language={words.language}
          />
          {trace.open && claims.length > 0 ? (
            <ClaimTrace
              id={trace.id}
              claims={claims}
              sources={sources}
              links={links}
              focus={trace.focus}
              onFocus={trace.onFocus}
              unsourcedAction={
                select === null
                  ? null
                  : {
                      label: draft.editing
                        ? words.text.selectIt
                        : words.text.changeIt,
                      run: (claim) => select(claim.text),
                    }
              }
              language={words.language}
            />
          ) : null}
        </>
      );
    },
  };
}

function operationalView(
  draft: EmailDraft,
  result: EmailOperationalPreviewResult,
  context: EmailDraftContext,
  words: DraftWords,
): DraftView {
  const text = words.text;
  if (result.kind !== "current")
    return {
      status: {
        kind: "unavailable",
        message:
          result.kind === "expired"
            ? text.expired
            : result.kind === "target_changed"
              ? text.targetChanged
              : text.noLongerAvailable,
      },
      fields: targetFields(draft, text),
      body: null,
      edit: null,
      decision: null,
    };
  const proposal = result.proposal;
  const selfTest = proposal.target.kind === "self_test";
  return {
    status: { kind: "ready" },
    fields: operationalFields(proposal, text),
    body: proposal.body,
    edit:
      context.canManage && !selfTest
        ? {
            maxLength: 20_000,
            revision: proposal.version,
            onSave: async (body) => {
              await context.actions.editEmailOperational(
                proposal.proposalId,
                proposal.subject,
                body,
                proposal.version,
              );
              await context.onChanged();
              return null;
            },
          }
        : null,
    decision: context.canManage
      ? {
          ...EMAIL_REPLY_DECISION_TEXT[words.language].decision,
          ...(selfTest
            ? {
                sendLabel:
                  EMAIL_REPLY_DECISION_TEXT[words.language].selfTestSendLabel,
              }
            : {}),
          onSend: async () => {
            await context.actions.approveEmailOperational(proposal.proposalId, {
              version: proposal.version,
              snapshotDigest: proposal.snapshotDigest,
              challenge: result.challenge,
              ...(selfTest
                ? { selfTestOwnershipConfirmed: true as const }
                : {}),
            });
            await context.onChanged();
            return null;
          },
          onDiscard: async () => {
            await context.actions.rejectEmailOperational(proposal.proposalId);
            await context.onChanged();
            return null;
          },
        }
      : null,
  };
}

function operationalFields(
  proposal: Variant<EmailOperationalPreviewResult, "current">["proposal"],
  text: DraftText,
): readonly DraftMessageField[] {
  return [
    { label: text.from, value: proposal.from },
    {
      label: text.to,
      value:
        proposal.recipientDisplayName === null
          ? proposal.to
          : `${proposal.recipientDisplayName} <${proposal.to}>`,
    },
    { label: text.subject, value: proposal.subject },
  ];
}

/** The text that was last shown for a draft that is now settled. */
function currentProposal(
  preview: Preview,
  text: DraftText,
): {
  readonly fields: readonly DraftMessageField[];
  readonly body: string;
} | null {
  if (preview.kind === "operational" && preview.result.kind === "current")
    return {
      fields: operationalFields(preview.result.proposal, text),
      body: preview.result.proposal.body,
    };
  if (preview.kind === "reply" && preview.result.kind === "current")
    return {
      fields: [
        { label: text.to, value: preview.result.proposal.to },
        { label: text.subject, value: preview.result.proposal.subject },
      ],
      body: preview.result.proposal.body,
    };
  return null;
}

/** What the queue says about the recipient before the draft text loads. */
function targetFields(
  draft: EmailDraft,
  text: DraftText,
): readonly DraftMessageField[] {
  if (draft.kind === "reply")
    return [{ label: text.thread, value: text.replyInGmail }];
  const target = draft.item.target;
  switch (target.kind) {
    case "self_test":
      return [{ label: text.to, value: text.selfTest }];
    case "customer_contact":
      return [{ label: text.to, value: text.customerContact }];
    case "supplier_contact":
      return [{ label: text.to, value: text.supplierContact }];
    default:
      return assertNever(target, "Unknown email target");
  }
}

function settledEmailStatus(
  draft: EmailDraft,
  text: DraftText,
): DraftMessageStatus | null {
  switch (draft.item.lifecycleKind) {
    case "awaiting_approval":
      return null;
    case "sent":
    case "operator_attested_present":
      return { kind: "sent" };
    case "rejected":
      return { kind: "discarded" };
    case "expired":
      return { kind: "expired" };
    case "send_indeterminate":
      return {
        kind: "unconfirmed",
        message:
          draft.kind === "operational" &&
          draft.item.indeterminateRfcMessageId !== null
            ? text.unconfirmedWithId(draft.item.indeterminateRfcMessageId)
            : text.unconfirmed,
      };
    case "operator_attested_absent":
      return {
        kind: "unavailable",
        message: text.notSent,
      };
    case "invalidated":
    case "proposal_missing":
      return {
        kind: "unavailable",
        message: text.changedOrGone,
      };
    case "revoked":
      return {
        kind: "unavailable",
        message: text.accessRemoved,
      };
    default:
      return { kind: "unavailable", message: text.closed };
  }
}

function AttestActions(
  props: Readonly<{ proposalId: string; context: EmailDraftContext }>,
): React.ReactNode {
  const text = useMessages(DRAFT_MESSAGES);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  async function attest(attestation: "present" | "absent"): Promise<void> {
    setBusy(true);
    setError(null);
    try {
      await props.context.actions.attestEmailOperational(
        props.proposalId,
        attestation,
      );
      await props.context.onChanged();
    } catch (caught) {
      setError(
        caught instanceof Error ? caught.message : text.tryLater,
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="draft-message-actions">
      <button
        type="button"
        className="draft-message-button"
        data-tone="secondary"
        aria-disabled={busy}
        onClick={() => void (busy ? undefined : attest("present"))}
      >
        {text.foundInSent}
      </button>
      <button
        type="button"
        className="draft-message-button"
        data-tone="secondary"
        aria-disabled={busy}
        onClick={() => void (busy ? undefined : attest("absent"))}
      >
        {text.notInSent}
      </button>
      {error === null ? null : (
        <p className="draft-message-error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

type SlackDraftContext = Readonly<{
  actions: SlackDraftActions;
  canManage: boolean;
  onChanged: () => Promise<void>;
}>;

export function slackDraftInserts(
  drafts: readonly SlackDraftView[],
  context: SlackDraftContext,
): readonly ChatTimelineInsert[] {
  return drafts.map((draft) => ({
    key: `slack:${draft.proposalId}`,
    createdAt: draft.createdAt,
    node: (
      <ChatSlackDraftCard
        key={`slack:${draft.proposalId}`}
        draft={draft}
        context={context}
      />
    ),
  }));
}

function ChatSlackDraftCard(
  props: Readonly<{ draft: SlackDraftView; context: SlackDraftContext }>,
): React.ReactNode {
  const { context } = props;
  const text = useMessages(DRAFT_MESSAGES);
  // The answer of the last action shows at once; the next chat read replaces it.
  const [answered, setAnswered] = React.useState<SlackDraftView | null>(null);
  const draft =
    answered !== null && answered.version >= props.draft.version
      ? answered
      : props.draft;
  const [channels, setChannels] = React.useState<SlackChannelsState>({
    kind: "loading",
  });
  const [reloads, setReloads] = React.useState(0);
  const [chosen, setChosen] = React.useState<string | null>(null);
  const open =
    draft.lifecycle === "awaiting_approval" ||
    draft.lifecycle === "send_failed";
  React.useEffect(() => {
    if (!open || !context.canManage) return;
    setChannels({ kind: "loading" });
    let current = true;
    context.actions
      .read(draft.proposalId)
      .then((read) => {
        if (current) setChannels({ kind: "ready", channels: read.channels });
      })
      .catch(() => {
        if (current) setChannels({ kind: "failed" });
      });
    return () => {
      current = false;
    };
  }, [draft.proposalId, open, context.canManage, reloads]);
  const knownChannels = channels.kind === "ready" ? channels.channels : null;
  const channelId = chosen ?? draft.channelId;
  async function settle(next: Promise<SlackDraftView>): Promise<string | null> {
    setAnswered(await next);
    await context.onChanged();
    return null;
  }
  const fields: DraftMessageField[] = [];
  if (draft.workspaceName !== null)
    fields.push({ label: text.workspace, value: draft.workspaceName });
  fields.push({
    label: text.to,
    value:
      open &&
      context.canManage &&
      knownChannels !== null &&
      knownChannels.length > 0 ? (
        <ChannelPicker
          channels={knownChannels}
          value={channelId}
          onChange={setChosen}
        />
      ) : (
        channelLabel(draft, channelId, knownChannels, text)
      ),
  });
  return (
    <DraftMessageCard
      icon={<ProviderTile provider="slack" label="" />}
      title={text.slackMessage}
      status={slackCardStatus(draft, context.canManage, channels, text)}
      footer={
        open && context.canManage && channels.kind === "failed" ? (
          <DraftReadRetry retry={setReloads.bind(null, incrementDraftReload)} />
        ) : open && context.canManage && channels.kind === "ready" ? (
          <VoiceApprovalLine
            target={{ kind: "slack_draft", id: draft.proposalId }}
            approve={async () =>
              channelId === null
                ? text.chooseChannelFirst
                : settle(context.actions.send(draft, channelId))
            }
          />
        ) : undefined
      }
      notice={
        draft.lifecycle === "send_failed" && context.canManage
          ? draft.failureMessage
          : null
      }
      fields={fields}
      body={draft.body}
      edit={
        open && context.canManage && channels.kind === "ready"
          ? {
              maxLength: 8000,
              revision: draft.version,
              onSave: (text) =>
                settle(context.actions.edit(draft, text, channelId)),
            }
          : null
      }
      decision={
        open && context.canManage && channels.kind === "ready"
          ? {
              onSend: async () =>
                channelId === null
                  ? text.chooseChannelFirst
                  : settle(context.actions.send(draft, channelId)),
              onDiscard: () => settle(context.actions.discard(draft)),
            }
          : null
      }
    />
  );
}

type SlackChannelsState =
  | Readonly<{ kind: "loading" }>
  | Readonly<{ kind: "failed" }>
  | Readonly<{ kind: "ready"; channels: readonly SlackChannelView[] }>;

function slackCardStatus(
  draft: SlackDraftView,
  canManage: boolean,
  channels: SlackChannelsState,
  text: DraftText,
): DraftMessageStatus {
  const editable =
    draft.lifecycle === "awaiting_approval" ||
    draft.lifecycle === "send_failed";
  if (!editable || !canManage) return slackStatus(draft, canManage, text);
  switch (channels.kind) {
    case "loading":
      return { kind: "loading" };
    case "failed":
      return {
        kind: "unavailable",
        message: text.channelsFailed,
      };
    case "ready":
      return slackStatus(draft, canManage, text);
    default:
      return assertNever(channels, "Unknown Slack channel read");
  }
}

function incrementDraftReload(value: number): number {
  return value + 1;
}

function ChannelPicker(
  props: Readonly<{
    channels: readonly SlackChannelView[];
    value: string | null;
    onChange: (channelId: string) => void;
  }>,
): React.ReactNode {
  const text = useMessages(DRAFT_MESSAGES);
  const items = props.channels.map((channel) => ({
    value: channel.channelId,
    label: `#${channel.name ?? channel.channelId}`,
  }));
  return (
    <Select.Root
      items={items}
      value={props.value}
      onValueChange={(value) => {
        if (value !== null) props.onChange(value);
      }}
    >
      <Select.Trigger
        className="draft-message-select"
        aria-label={text.channel}
      >
        <Select.Value placeholder={text.chooseChannel} />
      </Select.Trigger>
      <Select.Popup>
        {items.map((item) => (
          <Select.Item key={item.value} value={item.value}>
            {item.label}
          </Select.Item>
        ))}
      </Select.Popup>
    </Select.Root>
  );
}

function channelLabel(
  draft: SlackDraftView,
  channelId: string | null,
  channels: readonly SlackChannelView[] | null,
  text: DraftText,
): string {
  if (channelId === null)
    return draft.channelHint === null
      ? text.noChannel
      : `#${draft.channelHint}`;
  const known =
    channels?.find((channel) => channel.channelId === channelId)?.name ??
    (channelId === draft.channelId ? draft.channelName : null);
  return `#${known ?? channelId}`;
}

function slackStatus(
  draft: SlackDraftView,
  canManage: boolean,
  text: DraftText,
): DraftMessageStatus {
  switch (draft.lifecycle) {
    case "awaiting_approval":
      return canManage
        ? { kind: "ready" }
        : {
            kind: "waiting",
            message: text.reviewMessage,
          };
    case "sending":
      return { kind: "sending" };
    case "send_failed":
      return canManage
        ? { kind: "ready" }
        : {
            kind: "unavailable",
            message: draft.failureMessage ?? text.slackFailed,
          };
    case "sent":
      return { kind: "sent" };
    case "rejected":
      return { kind: "discarded" };
    case "expired":
      return { kind: "expired" };
    default:
      return assertNever(draft.lifecycle, "Unknown Slack draft state");
  }
}
