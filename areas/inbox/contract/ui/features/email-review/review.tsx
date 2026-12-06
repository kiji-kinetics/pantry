import { DecisionButtons } from "@kiji-kinetics/ui/index";
import { EMAIL_REPLY_DECISION_TEXT } from "./decision-labels";
import React from "react";
import { defineMessages, type Language } from "@kiji-kinetics/std/language";
import { Notice, StatusChip, formatRelativeTime } from "@kiji-kinetics/ui/page-components";
import { formatAbsoluteTime } from "@kiji-kinetics/ui/formatting";
import type { EmailReplyMemory } from "@kiji-kinetics/control-api/portal/agent-mailbox";
import { emailReplyIsOpenable, emailReplyLifecycleStatus } from "../../pages/agent-mailbox";
import type { EmailOperationalPreviewResult, EmailOperationalQueueItem, EmailReplyPreviewResult, EmailReplyQueueItem } from "@kiji-kinetics/control-api/portal/agent-mailbox";
import type { EmailReviewActions } from "./api";
import type { EmailReviewQueue } from "@kiji-kinetics/control-api/portal/email-review";
import type { Variant } from "@kiji-kinetics/type-utils";
import { assertNever } from "@kiji-kinetics/std";

const REVIEW_TEXT = defineMessages({
  en: {
    title: "Review email",
    intro:
      "Check the exact recipients, subject, and message before Gmail sends it.",
    updating: "Updating the email review…",
    replyDraft: "Reply draft",
    noSubject: "No subject",
    from: (sender: string) => `From ${sender} · `,
    updated: (when: string) => `Updated ${when}`,
    reviewReply: "Review reply",
    notConfirmed:
      "Gmail did not confirm this send. Kiji Pantry will not retry it. Check the exact message in Gmail before reconciling.",
    checkSendState: "Check send state in Gmail",
    fetchingDraft: "Fetching the current draft from Gmail…",
    close: "Close",
    draftGone: "The Gmail draft is gone, so there is nothing to approve.",
    unsupported:
      "The Gmail draft gained an attachment or rich content, which cancelled this proposal.",
    changed:
      "A recipient, subject, or thread changed in Gmail, which cancelled this proposal.",
    expired: "This proposal expired before approval.",
    replyPreview: "Reply preview",
    to: "To",
    subject: "Subject",
    thread: "Thread",
    version: "Version",
    bodyChangedMark: " (body changed since the saved version)",
    expires: "Expires",
    bodyChanged:
      "The draft body changed after the saved version. Approval sends the exact text shown here.",
    changeCancels:
      "Changing a recipient, subject, or thread in Gmail cancels this proposal.",
    openInGmail: "Open in Gmail",
    target: "Target",
    status: "Status",
    indeterminate: "Gmail acceptance indeterminate",
    awaiting: "Awaiting approval",
    operationalNotConfirmed: (messageId: string) =>
      `Gmail did not confirm this send. Kiji Pantry will not retry it. Check Sent Mail for Message-ID ${messageId}.`,
    unavailableId: "(unavailable)",
    foundInSent: "Found in Sent Mail",
    notInSent: "Not in Sent Mail",
    reviewMessage: "Review message",
    selfTest: "Self-test · ownership confirmation required",
    customer: (customer: string, contact: string) =>
      `Customer ${customer} · contact ${contact}`,
    supplier: (supplier: string, contact: string) =>
      `Supplier ${supplier} · contact ${contact}`,
    fetchingProposal: "Fetching the current proposal…",
    proposalMissing: "This proposal is no longer available.",
    targetChanged: "The contact changed or is no longer permitted.",
    contentUnavailable: "The proposal content is no longer available.",
    fromLabel: "From",
    message: "Message",
    saveChanges: "Save changes",
    actionFailed: "The email review action could not be completed. Try again.",
    memoryUsed: "Memory used for this draft",
    memoryNote:
      "The agent was shown these accepted memories when it wrote the draft. Review them on the Brain page.",
  },
  ja: {
    title: "メールを確認",
    intro:
      "Gmail が送信する前に、宛先、件名、メッセージを正確に確認してください。",
    updating: "メールの確認を更新中…",
    replyDraft: "返信の下書き",
    noSubject: "（件名なし）",
    from: (sender) => `${sender} から · `,
    updated: (when) => `更新: ${when}`,
    reviewReply: "返信を確認",
    notConfirmed:
      "Gmail はこの送信を確認できませんでした。Kiji Pantry は再送しません。照合する前に、Gmail で該当のメッセージを確認してください。",
    checkSendState: "Gmail で送信状態を確認",
    fetchingDraft: "Gmail から最新の下書きを取得中…",
    close: "閉じる",
    draftGone: "Gmail の下書きがないため、承認するものはありません。",
    unsupported:
      "Gmail の下書きに添付ファイルか装飾された内容が加わったため、この提案は取り消されました。",
    changed:
      "Gmail で宛先、件名、スレッドのいずれかが変わったため、この提案は取り消されました。",
    expired: "この提案は、承認の前に期限が切れました。",
    replyPreview: "返信のプレビュー",
    to: "宛先",
    subject: "件名",
    thread: "スレッド",
    version: "バージョン",
    bodyChangedMark: "（保存した版から本文が変更されています）",
    expires: "期限",
    bodyChanged:
      "保存した版の後に、下書きの本文が変わりました。承認すると、ここに表示されたテキストをそのまま送信します。",
    changeCancels:
      "Gmail で宛先、件名、スレッドを変えると、この提案は取り消されます。",
    openInGmail: "Gmail で開く",
    target: "対象",
    status: "状態",
    indeterminate: "Gmail の受け付けを確認できません",
    awaiting: "承認待ち",
    operationalNotConfirmed: (messageId) =>
      `Gmail はこの送信を確認できませんでした。Kiji Pantry は再送しません。送信済みメールで Message-ID ${messageId} を確認してください。`,
    unavailableId: "（不明）",
    foundInSent: "送信済みメールにあった",
    notInSent: "送信済みメールになかった",
    reviewMessage: "メッセージを確認",
    selfTest: "テスト送信 · アドレスの所有確認が必要",
    customer: (customer, contact) => `お客様 ${customer} · 連絡先 ${contact}`,
    supplier: (supplier, contact) => `仕入れ先 ${supplier} · 連絡先 ${contact}`,
    fetchingProposal: "最新の提案を取得中…",
    proposalMissing: "この提案は、もう使えません。",
    targetChanged: "連絡先が変わったか、もう許可されていません。",
    contentUnavailable: "この提案の内容は、もう使えません。",
    fromLabel: "差出人",
    message: "メッセージ",
    saveChanges: "変更を保存",
    actionFailed:
      "メールの確認の操作を完了できませんでした。もう一度お試しください。",
    memoryUsed: "この下書きに使ったメモリー",
    memoryNote:
      "エージェントは下書きを書くとき、これらの承認済みのメモリーを参照しました。Brain のページで確認してください。",
  },
});

type ReviewText = (typeof REVIEW_TEXT)["en"];

function reviewText(props: EmailReviewSurfaceProps): ReviewText {
  return REVIEW_TEXT[props.language];
}

export type EmailReviewMutation =
  | Readonly<{
      kind: "reply";
      proposalId: string;
      operation: "approve" | "reject" | "resolve";
    }>
  | Readonly<{
      kind: "operational";
      proposalId: string;
      operation: "approve" | "reject" | "edit" | "attest";
    }>;

type EmailReviewSurfaceProps = Readonly<{
  queue: EmailReviewQueue;
  canManage: boolean;
  context: "workspace" | "conversation";
  actions: EmailReviewActions;
  isBusy?: (mutation: EmailReviewMutation) => boolean;
  feedback?: (mutation: EmailReviewMutation) => string | null;
  onChanged?: () => Promise<void>;
  /** The caller passes `useLanguage()`: a contract reads no Portal state. */
  language: Language;
}>;

type PreviewState =
  | { readonly kind: "idle" }
  | {
      readonly kind: "loading";
      readonly proposalId: string;
      readonly proposalKind: "reply" | "operational";
    }
  | {
      readonly kind: "reply";
      readonly proposalId: string;
      readonly result: EmailReplyPreviewResult;
    }
  | {
      readonly kind: "operational";
      readonly proposalId: string;
      readonly result: EmailOperationalPreviewResult;
    }
  | {
      readonly kind: "failed";
      readonly proposalId: string;
      readonly proposalKind: "reply" | "operational";
      readonly message: string;
    };

type LocalMutationState =
  | { readonly kind: "idle" }
  | { readonly kind: "running"; readonly mutation: EmailReviewMutation }
  | {
      readonly kind: "failed";
      readonly mutation: EmailReviewMutation;
      readonly message: string;
    };

export function EmailReviewSurface(
  props: EmailReviewSurfaceProps,
): React.ReactNode {
  const [preview, setPreview] = React.useState<PreviewState>({ kind: "idle" });
  const [localMutation, setLocalMutation] = React.useState<LocalMutationState>({
    kind: "idle",
  });
  const previousPreview = React.useRef<string | null>(null);
  React.useLayoutEffect(focusReplyReview.bind(null, preview, previousPreview), [
    preview,
  ]);
  const replies = props.queue.replies.filter(isVisibleReply);
  const operational = props.queue.operational.filter(isVisibleOperational);
  // Nothing waits: the surface takes no room. Inbox keeps the closed replies.
  if (replies.length === 0 && operational.length === 0) return null;
  const text = reviewText(props);
  return (
    <section
      className={
        props.context === "workspace"
          ? "integration-setup"
          : "chat-email-review"
      }
      aria-labelledby={`email-review-${props.context}-title`}
    >
      <div className="setup-heading">
        <div>
          <h3 id={`email-review-${props.context}-title`}>{text.title}</h3>
          <p>{text.intro}</p>
        </div>
      </div>
      {localMutation.kind === "running" ? (
        <p className="notice-text" role="status">
          {text.updating}
        </p>
      ) : null}
      {replies.map(
        renderReply.bind(
          null,
          props,
          preview,
          setPreview,
          localMutation,
          setLocalMutation,
        ),
      )}
      {operational.map(
        renderOperational.bind(
          null,
          props,
          preview,
          setPreview,
          localMutation,
          setLocalMutation,
        ),
      )}
    </section>
  );
}

/** Only a reply that needs a person is here. Inbox keeps the closed ones. */
function isVisibleReply(reply: EmailReplyQueueItem): boolean {
  return (
    emailReplyIsOpenable(reply.lifecycleKind) ||
    reply.lifecycleKind === "send_indeterminate"
  );
}

function isVisibleOperational(proposal: EmailOperationalQueueItem): boolean {
  return (
    proposal.lifecycleKind === "awaiting_approval" ||
    proposal.lifecycleKind === "send_indeterminate"
  );
}

function focusReplyReview(
  preview: PreviewState,
  previous: React.RefObject<string | null>,
): void {
  if (
    preview.kind === "reply" ||
    (preview.kind === "failed" && preview.proposalKind === "reply")
  ) {
    previous.current = preview.proposalId;
    const card = document.getElementById(`email-review-${preview.proposalId}`);
    const heading = card?.querySelector<HTMLElement>(
      "[data-email-preview-heading]",
    );
    (heading ?? card)?.focus();
  } else if (preview.kind === "idle" && previous.current !== null) {
    document
      .getElementById(`email-review-${previous.current}`)
      ?.querySelector<HTMLButtonElement>("[data-email-review-open]")
      ?.focus();
    previous.current = null;
  }
}

function renderReply(
  props: EmailReviewSurfaceProps,
  preview: PreviewState,
  setPreview: React.Dispatch<React.SetStateAction<PreviewState>>,
  localMutation: LocalMutationState,
  setLocalMutation: React.Dispatch<React.SetStateAction<LocalMutationState>>,
  reply: EmailReplyQueueItem,
): React.ReactNode {
  const open =
    preview.kind !== "idle" && preview.proposalId === reply.proposalId;
  const text = reviewText(props);
  const resolveMutation: EmailReviewMutation = {
    kind: "reply",
    proposalId: reply.proposalId,
    operation: "resolve",
  };
  return (
    <article
      key={reply.proposalId}
      className="connection-card email-review-card"
      id={`email-review-${reply.proposalId}`}
      tabIndex={-1}
    >
      <div className="connection-head">
        <div>
          <h4>
            {reply.headline === null
              ? text.replyDraft
              : reply.headline.subject || text.noSubject}
          </h4>
          <p>
            {reply.headline === null
              ? null
              : text.from(reply.headline.senderName)}
            {text.updated(formatRelativeTime(reply.updatedAt))}
          </p>
        </div>
        <StatusChip
          status={emailReplyLifecycleStatus(
            reply.lifecycleKind,
            props.language,
          )}
        />
      </div>
      {open
        ? renderReplyPreview(
            props,
            preview,
            setPreview,
            localMutation,
            setLocalMutation,
            reply,
          )
        : null}
      {emailReplyIsOpenable(reply.lifecycleKind) && !open ? (
        <div className="connection-actions">
          <button
            type="button"
            data-proposal-id={reply.proposalId}
            data-email-review-open
            onClick={openReplyPreview.bind(null, props, setPreview)}
            disabled={localMutation.kind === "running"}
          >
            {text.reviewReply}
          </button>
        </div>
      ) : null}
      {reply.lifecycleKind === "send_indeterminate" && props.canManage ? (
        <div className="connection-actions">
          <p className="notice-text">{text.notConfirmed}</p>
          <button
            type="button"
            onClick={resolveReply.bind(
              null,
              props,
              setPreview,
              setLocalMutation,
              reply,
              resolveMutation,
            )}
            disabled={reviewMutationBusy(props, localMutation, resolveMutation)}
          >
            {text.checkSendState}
          </button>
        </div>
      ) : null}
      {renderProposalFeedback(props, localMutation, "reply", reply.proposalId)}
    </article>
  );
}

async function openReplyPreview(
  props: EmailReviewSurfaceProps,
  setPreview: React.Dispatch<React.SetStateAction<PreviewState>>,
  event: React.MouseEvent<HTMLButtonElement>,
): Promise<void> {
  const proposalId = event.currentTarget.dataset.proposalId;
  if (proposalId === undefined) return;
  await loadReplyPreview(props, setPreview, proposalId);
}

async function loadReplyPreview(
  props: EmailReviewSurfaceProps,
  setPreview: React.Dispatch<React.SetStateAction<PreviewState>>,
  proposalId: string,
): Promise<void> {
  setPreview({ kind: "loading", proposalId, proposalKind: "reply" });
  let loaded: PreviewState;
  try {
    const result = await props.actions.loadEmailReply(proposalId);
    loaded = { kind: "reply", proposalId, result };
  } catch (error) {
    loaded = {
      kind: "failed",
      proposalId,
      proposalKind: "reply",
      message: reviewProblem(props, error),
    };
  }
  setPreview(settleReplyLoad.bind(null, loaded, proposalId));
}

/** A load that the reader left for another proposal changes nothing. */
function settleReplyLoad(
  loaded: PreviewState,
  proposalId: string,
  current: PreviewState,
): PreviewState {
  return current.kind === "loading" && current.proposalId === proposalId
    ? loaded
    : current;
}

function renderReplyPreview(
  props: EmailReviewSurfaceProps,
  preview: PreviewState,
  setPreview: React.Dispatch<React.SetStateAction<PreviewState>>,
  localMutation: LocalMutationState,
  setLocalMutation: React.Dispatch<React.SetStateAction<LocalMutationState>>,
  reply: EmailReplyQueueItem,
): React.ReactNode {
  const text = reviewText(props);
  if (preview.kind === "loading" && preview.proposalKind === "reply") {
    return <p role="status">{text.fetchingDraft}</p>;
  }
  if (preview.kind === "failed" && preview.proposalKind === "reply")
    return renderPreviewNotice(text, preview.message, setPreview, true);
  if (preview.kind !== "reply") return null;
  return renderLoadedReply(
    props,
    preview.result,
    setPreview,
    localMutation,
    setLocalMutation,
    reply,
  );
}

function renderLoadedReply(
  props: EmailReviewSurfaceProps,
  result: EmailReplyPreviewResult,
  setPreview: React.Dispatch<React.SetStateAction<PreviewState>>,
  localMutation: LocalMutationState,
  setLocalMutation: React.Dispatch<React.SetStateAction<LocalMutationState>>,
  reply: EmailReplyQueueItem,
): React.ReactNode {
  const text = reviewText(props);
  switch (result.kind) {
    case "proposal_missing":
      return renderPreviewNotice(text, text.draftGone, setPreview);
    case "invalidated":
      return renderPreviewNotice(
        text,
        result.reason === "unsupported_content"
          ? text.unsupported
          : text.changed,
        setPreview,
      );
    case "expired":
      return renderPreviewNotice(text, text.expired, setPreview);
    case "current": {
      const approveMutation: EmailReviewMutation = {
        kind: "reply",
        proposalId: reply.proposalId,
        operation: "approve",
      };
      const rejectMutation: EmailReviewMutation = {
        kind: "reply",
        proposalId: reply.proposalId,
        operation: "reject",
      };
      const busy =
        reviewMutationBusy(props, localMutation, approveMutation) ||
        reviewMutationBusy(props, localMutation, rejectMutation);
      const decision = EMAIL_REPLY_DECISION_TEXT[props.language].decision;
      return (
        <div className="email-reply-preview">
          <h5 data-email-preview-heading tabIndex={-1}>
            {text.replyPreview}
          </h5>
          <dl className="integration-account-details">
            <div>
              <dt>{text.to}</dt>
              <dd>{result.proposal.to}</dd>
            </div>
            <div>
              <dt>{text.subject}</dt>
              <dd>{result.proposal.subject}</dd>
            </div>
            <div>
              <dt>{text.thread}</dt>
              <dd>{result.proposal.gmailThreadId}</dd>
            </div>
            <div>
              <dt>{text.version}</dt>
              <dd>
                {result.proposal.version}
                {result.proposal.bodyEdited ? text.bodyChangedMark : ""}
              </dd>
            </div>
            <div>
              <dt>{text.expires}</dt>
              <dd>{formatAbsoluteTime(result.proposal.expiresAt)}</dd>
            </div>
          </dl>
          {result.proposal.bodyEdited ? (
            <Notice tone="warning" announcement="none">
              {text.bodyChanged}
            </Notice>
          ) : null}
          <pre className="email-reply-body">{result.proposal.body}</pre>
          <EmailReplyMemoryList text={text} memory={result.memory} />
          <p className="notice-text">{text.changeCancels}</p>
          <div className="connection-actions">
            {props.canManage ? (
              <>
                <DecisionButtons
                  disabled={busy}
                  allow={{
                    label: decision.sendLabel,
                    className: "connection-primary-action",
                    onSelect: approveReply.bind(
                      null,
                      props,
                      setPreview,
                      setLocalMutation,
                      result,
                      approveMutation,
                    ),
                  }}
                  refuse={{
                    label: decision.discardLabel,
                    onSelect: rejectReply.bind(
                      null,
                      props,
                      setPreview,
                      setLocalMutation,
                      reply,
                      rejectMutation,
                    ),
                  }}
                />
              </>
            ) : null}
            <a
              href={`https://mail.google.com/mail/#all/${encodeURIComponent(result.proposal.gmailThreadId)}`}
              target="_blank"
              rel="noreferrer"
            >
              {text.openInGmail}
            </a>
            <button type="button" onClick={closePreview.bind(null, setPreview)}>
              {text.close}
            </button>
          </div>
        </div>
      );
    }
    default:
      return assertNever(result, "Unexpected email review state");
  }
}

async function approveReply(
  props: EmailReviewSurfaceProps,
  setPreview: React.Dispatch<React.SetStateAction<PreviewState>>,
  setLocalMutation: React.Dispatch<React.SetStateAction<LocalMutationState>>,
  result: Variant<EmailReplyPreviewResult, "current">,
  mutation: EmailReviewMutation,
): Promise<void> {
  await performMutation(
    props,
    setPreview,
    setLocalMutation,
    mutation,
    props.actions.approveEmailReply.bind(null, result.proposal.proposalId, {
      version: result.proposal.version,
      snapshotDigest: result.proposal.snapshotDigest,
      challenge: result.challenge,
    }),
  );
}

async function rejectReply(
  props: EmailReviewSurfaceProps,
  setPreview: React.Dispatch<React.SetStateAction<PreviewState>>,
  setLocalMutation: React.Dispatch<React.SetStateAction<LocalMutationState>>,
  reply: EmailReplyQueueItem,
  mutation: EmailReviewMutation,
): Promise<void> {
  await performMutation(
    props,
    setPreview,
    setLocalMutation,
    mutation,
    props.actions.rejectEmailReply.bind(null, reply.proposalId),
  );
}

async function resolveReply(
  props: EmailReviewSurfaceProps,
  setPreview: React.Dispatch<React.SetStateAction<PreviewState>>,
  setLocalMutation: React.Dispatch<React.SetStateAction<LocalMutationState>>,
  reply: EmailReplyQueueItem,
  mutation: EmailReviewMutation,
): Promise<void> {
  await performMutation(
    props,
    setPreview,
    setLocalMutation,
    mutation,
    props.actions.resolveEmailReply.bind(null, reply.proposalId, reply.version),
  );
}

function renderOperational(
  props: EmailReviewSurfaceProps,
  preview: PreviewState,
  setPreview: React.Dispatch<React.SetStateAction<PreviewState>>,
  localMutation: LocalMutationState,
  setLocalMutation: React.Dispatch<React.SetStateAction<LocalMutationState>>,
  proposal: EmailOperationalQueueItem,
): React.ReactNode {
  const open =
    preview.kind !== "idle" && preview.proposalId === proposal.proposalId;
  const text = reviewText(props);
  const attestMutation: EmailReviewMutation = {
    kind: "operational",
    proposalId: proposal.proposalId,
    operation: "attest",
  };
  return (
    <article
      className="email-reply-approval email-review-card"
      id={`email-review-${proposal.proposalId}`}
      key={proposal.proposalId}
      tabIndex={-1}
    >
      <dl className="integration-account-details">
        <div>
          <dt>{text.target}</dt>
          <dd>{operationalTargetLabel(text, proposal)}</dd>
        </div>
        <div>
          <dt>{text.version}</dt>
          <dd>{proposal.version}</dd>
        </div>
        <div>
          <dt>{text.status}</dt>
          <dd>
            {proposal.lifecycleKind === "send_indeterminate"
              ? text.indeterminate
              : text.awaiting}
          </dd>
        </div>
      </dl>
      {proposal.lifecycleKind === "send_indeterminate" ? (
        <>
          <p className="notice-text">
            {text.operationalNotConfirmed(
              proposal.indeterminateRfcMessageId ?? text.unavailableId,
            )}
          </p>
          {props.canManage ? (
            <div className="connection-actions">
              <button
                type="button"
                onClick={attestOperational.bind(
                  null,
                  props,
                  setPreview,
                  setLocalMutation,
                  proposal.proposalId,
                  "present",
                  attestMutation,
                )}
                disabled={reviewMutationBusy(
                  props,
                  localMutation,
                  attestMutation,
                )}
              >
                {text.foundInSent}
              </button>
              <button
                type="button"
                onClick={attestOperational.bind(
                  null,
                  props,
                  setPreview,
                  setLocalMutation,
                  proposal.proposalId,
                  "absent",
                  attestMutation,
                )}
                disabled={reviewMutationBusy(
                  props,
                  localMutation,
                  attestMutation,
                )}
              >
                {text.notInSent}
              </button>
            </div>
          ) : null}
        </>
      ) : null}
      {proposal.lifecycleKind === "awaiting_approval" && !open ? (
        <div className="connection-actions">
          <button
            type="button"
            data-proposal-id={proposal.proposalId}
            onClick={openOperationalPreview.bind(null, props, setPreview)}
          >
            {text.reviewMessage}
          </button>
        </div>
      ) : null}
      {open
        ? renderOperationalPreview(
            props,
            preview,
            setPreview,
            localMutation,
            setLocalMutation,
            proposal,
          )
        : null}
      {renderProposalFeedback(
        props,
        localMutation,
        "operational",
        proposal.proposalId,
      )}
    </article>
  );
}

function operationalTargetLabel(
  text: ReviewText,
  proposal: EmailOperationalQueueItem,
): string {
  if (proposal.target.kind === "self_test") return text.selfTest;
  return proposal.target.kind === "customer_contact"
    ? text.customer(proposal.target.customerId, proposal.target.contactId)
    : text.supplier(proposal.target.supplierId, proposal.target.contactId);
}

async function openOperationalPreview(
  props: EmailReviewSurfaceProps,
  setPreview: React.Dispatch<React.SetStateAction<PreviewState>>,
  event: React.MouseEvent<HTMLButtonElement>,
): Promise<void> {
  const proposalId = event.currentTarget.dataset.proposalId;
  if (proposalId === undefined) return;
  setPreview({ kind: "loading", proposalId, proposalKind: "operational" });
  try {
    const result = await props.actions.loadEmailOperational(proposalId);
    setPreview({ kind: "operational", proposalId, result });
  } catch (error) {
    setPreview({
      kind: "failed",
      proposalId,
      proposalKind: "operational",
      message: reviewProblem(props, error),
    });
  }
}

function renderOperationalPreview(
  props: EmailReviewSurfaceProps,
  preview: PreviewState,
  setPreview: React.Dispatch<React.SetStateAction<PreviewState>>,
  localMutation: LocalMutationState,
  setLocalMutation: React.Dispatch<React.SetStateAction<LocalMutationState>>,
  proposal: EmailOperationalQueueItem,
): React.ReactNode {
  const text = reviewText(props);
  if (preview.kind === "loading" && preview.proposalKind === "operational") {
    return <p role="status">{text.fetchingProposal}</p>;
  }
  if (preview.kind === "failed" && preview.proposalKind === "operational")
    return renderPreviewNotice(text, preview.message, setPreview, true);
  if (preview.kind !== "operational") return null;
  return renderLoadedOperational(
    props,
    preview.result,
    setPreview,
    localMutation,
    setLocalMutation,
    proposal,
  );
}

function renderLoadedOperational(
  props: EmailReviewSurfaceProps,
  result: EmailOperationalPreviewResult,
  setPreview: React.Dispatch<React.SetStateAction<PreviewState>>,
  localMutation: LocalMutationState,
  setLocalMutation: React.Dispatch<React.SetStateAction<LocalMutationState>>,
  proposal: EmailOperationalQueueItem,
): React.ReactNode {
  const text = reviewText(props);
  switch (result.kind) {
    case "proposal_missing":
      return renderPreviewNotice(text, text.proposalMissing, setPreview);
    case "expired":
      return renderPreviewNotice(text, text.expired, setPreview);
    case "target_changed":
      return renderPreviewNotice(text, text.targetChanged, setPreview);
    case "content_unavailable":
      return renderPreviewNotice(
        text,
        text.contentUnavailable,
        setPreview,
      );
    case "current": {
      const approveMutation: EmailReviewMutation = {
        kind: "operational",
        proposalId: proposal.proposalId,
        operation: "approve",
      };
      const rejectMutation: EmailReviewMutation = {
        kind: "operational",
        proposalId: proposal.proposalId,
        operation: "reject",
      };
      const editMutation: EmailReviewMutation = {
        kind: "operational",
        proposalId: proposal.proposalId,
        operation: "edit",
      };
      const busy =
        reviewMutationBusy(props, localMutation, approveMutation) ||
        reviewMutationBusy(props, localMutation, rejectMutation) ||
        reviewMutationBusy(props, localMutation, editMutation);
      const labels = EMAIL_REPLY_DECISION_TEXT[props.language];
      return (
        <div className="email-reply-preview">
          <dl className="integration-account-details">
            <div>
              <dt>{text.fromLabel}</dt>
              <dd>{result.proposal.from}</dd>
            </div>
            <div>
              <dt>{text.to}</dt>
              <dd>
                {result.proposal.to}
                {result.proposal.recipientDisplayName
                  ? ` (${result.proposal.recipientDisplayName})`
                  : ""}
              </dd>
            </div>
            <div>
              <dt>{text.subject}</dt>
              <dd>{result.proposal.subject}</dd>
            </div>
            <div>
              <dt>{text.version}</dt>
              <dd>{result.proposal.version}</dd>
            </div>
            <div>
              <dt>{text.expires}</dt>
              <dd>{formatAbsoluteTime(result.proposal.expiresAt)}</dd>
            </div>
          </dl>
          <pre className="email-reply-body">{result.proposal.body}</pre>
          {props.canManage ? (
            <form
              className="email-review-edit"
              onSubmit={editOperational.bind(
                null,
                props,
                setPreview,
                setLocalMutation,
                proposal.proposalId,
                editMutation,
              )}
            >
              <label>
                <span>{text.subject}</span>
                <input
                  name="subject"
                  defaultValue={result.proposal.subject}
                  readOnly={result.proposal.target.kind === "self_test"}
                  maxLength={998}
                  required
                />
              </label>
              <label>
                <span>{text.message}</span>
                <textarea
                  name="body"
                  defaultValue={result.proposal.body}
                  readOnly={result.proposal.target.kind === "self_test"}
                  maxLength={20_000}
                  rows={6}
                  required
                />
              </label>
              <div className="connection-actions">
                <button
                  type="submit"
                  disabled={busy || result.proposal.target.kind === "self_test"}
                >
                  {text.saveChanges}
                </button>
                <DecisionButtons
                  disabled={busy}
                  allow={{
                    label:
                      result.proposal.target.kind === "self_test"
                        ? labels.selfTestSendLabel
                        : labels.decision.sendLabel,
                    className: "connection-primary-action",
                    onSelect: approveOperational.bind(
                      null,
                      props,
                      setPreview,
                      setLocalMutation,
                      result,
                      approveMutation,
                    ),
                  }}
                  refuse={{
                    label: labels.decision.discardLabel,
                    onSelect: rejectOperational.bind(
                      null,
                      props,
                      setPreview,
                      setLocalMutation,
                      proposal.proposalId,
                      rejectMutation,
                    ),
                  }}
                />
              </div>
            </form>
          ) : null}
          <button type="button" onClick={closePreview.bind(null, setPreview)}>
            {text.close}
          </button>
        </div>
      );
    }
    default:
      return assertNever(result, "Unexpected email review state");
  }
}

async function editOperational(
  props: EmailReviewSurfaceProps,
  setPreview: React.Dispatch<React.SetStateAction<PreviewState>>,
  setLocalMutation: React.Dispatch<React.SetStateAction<LocalMutationState>>,
  proposalId: string,
  mutation: EmailReviewMutation,
  event: React.FormEvent<HTMLFormElement>,
): Promise<void> {
  event.preventDefault();
  const form = new FormData(event.currentTarget);
  const subject = form.get("subject");
  const body = form.get("body");
  if (typeof subject !== "string" || typeof body !== "string") return;
  await performMutation(
    props,
    setPreview,
    setLocalMutation,
    mutation,
    props.actions.editEmailOperational.bind(null, proposalId, subject, body),
  );
}

async function approveOperational(
  props: EmailReviewSurfaceProps,
  setPreview: React.Dispatch<React.SetStateAction<PreviewState>>,
  setLocalMutation: React.Dispatch<React.SetStateAction<LocalMutationState>>,
  result: Variant<EmailOperationalPreviewResult, "current">,
  mutation: EmailReviewMutation,
): Promise<void> {
  await performMutation(
    props,
    setPreview,
    setLocalMutation,
    mutation,
    props.actions.approveEmailOperational.bind(
      null,
      result.proposal.proposalId,
      {
        version: result.proposal.version,
        snapshotDigest: result.proposal.snapshotDigest,
        challenge: result.challenge,
        ...(result.proposal.target.kind === "self_test"
          ? { selfTestOwnershipConfirmed: true as const }
          : {}),
      },
    ),
  );
}

async function rejectOperational(
  props: EmailReviewSurfaceProps,
  setPreview: React.Dispatch<React.SetStateAction<PreviewState>>,
  setLocalMutation: React.Dispatch<React.SetStateAction<LocalMutationState>>,
  proposalId: string,
  mutation: EmailReviewMutation,
): Promise<void> {
  await performMutation(
    props,
    setPreview,
    setLocalMutation,
    mutation,
    props.actions.rejectEmailOperational.bind(null, proposalId),
  );
}

async function attestOperational(
  props: EmailReviewSurfaceProps,
  setPreview: React.Dispatch<React.SetStateAction<PreviewState>>,
  setLocalMutation: React.Dispatch<React.SetStateAction<LocalMutationState>>,
  proposalId: string,
  attestation: "present" | "absent",
  mutation: EmailReviewMutation,
): Promise<void> {
  await performMutation(
    props,
    setPreview,
    setLocalMutation,
    mutation,
    props.actions.attestEmailOperational.bind(null, proposalId, attestation),
  );
}

async function performMutation(
  props: EmailReviewSurfaceProps,
  setPreview: React.Dispatch<React.SetStateAction<PreviewState>>,
  setLocalMutation: React.Dispatch<React.SetStateAction<LocalMutationState>>,
  mutation: EmailReviewMutation,
  action: () => Promise<void>,
): Promise<void> {
  setLocalMutation({ kind: "running", mutation });
  try {
    await action();
    setPreview({ kind: "idle" });
    setLocalMutation({ kind: "idle" });
    if (props.onChanged !== undefined) await props.onChanged();
  } catch (error) {
    setPreview({ kind: "idle" });
    setLocalMutation({
      kind: "failed",
      mutation,
      message: reviewProblem(props, error),
    });
  }
}

function closePreview(
  setPreview: React.Dispatch<React.SetStateAction<PreviewState>>,
): void {
  setPreview({ kind: "idle" });
}

/** Why a preview shows no draft, with the button that closes it. */
function renderPreviewNotice(
  text: ReviewText,
  message: string,
  setPreview: React.Dispatch<React.SetStateAction<PreviewState>>,
  failed = false,
): React.ReactNode {
  return (
    <div className="email-reply-preview">
      {failed ? (
        <p className="error-text" role="alert">
          {message}
        </p>
      ) : (
        <p className="notice-text">{message}</p>
      )}
      <button type="button" onClick={closePreview.bind(null, setPreview)}>
        {text.close}
      </button>
    </div>
  );
}

function reviewMutationBusy(
  props: EmailReviewSurfaceProps,
  local: LocalMutationState,
  mutation: EmailReviewMutation,
): boolean {
  if (local.kind === "running" && sameMutation(local.mutation, mutation)) {
    return true;
  }
  return props.isBusy?.(mutation) ?? false;
}

function renderProposalFeedback(
  props: EmailReviewSurfaceProps,
  local: LocalMutationState,
  kind: "reply" | "operational",
  proposalId: string,
): React.ReactNode {
  const mutations: readonly EmailReviewMutation[] =
    kind === "reply"
      ? [
          { kind, proposalId, operation: "approve" },
          { kind, proposalId, operation: "reject" },
          { kind, proposalId, operation: "resolve" },
        ]
      : [
          { kind, proposalId, operation: "approve" },
          { kind, proposalId, operation: "reject" },
          { kind, proposalId, operation: "edit" },
          { kind, proposalId, operation: "attest" },
        ];
  for (const mutation of mutations) {
    const localMessage =
      local.kind === "failed" && sameMutation(local.mutation, mutation)
        ? local.message
        : null;
    const message = localMessage ?? props.feedback?.(mutation) ?? null;
    if (message !== null) {
      return (
        <p className="error-text" role="alert">
          {message}
        </p>
      );
    }
  }
  return null;
}

function sameMutation(
  left: EmailReviewMutation,
  right: EmailReviewMutation,
): boolean {
  return (
    left.kind === right.kind &&
    left.proposalId === right.proposalId &&
    left.operation === right.operation
  );
}

function reviewProblem(props: EmailReviewSurfaceProps, error: unknown): string {
  return error instanceof Error
    ? error.message
    : reviewText(props).actionFailed;
}

/**
 * The accepted memories the agent was shown when it wrote this draft. The
 * list holds only what this person may inspect, and it is absent when the
 * draft used none of them.
 */
function EmailReplyMemoryList(props: {
  readonly text: ReviewText;
  readonly memory: readonly EmailReplyMemory[];
}) {
  if (props.memory.length === 0) return null;
  return (
    <section className="email-reply-memory" aria-label={props.text.memoryUsed}>
      <h6>{props.text.memoryUsed}</h6>
      <ul>
        {props.memory.map((memory) => (
          <li key={`${memory.memoryId}:${memory.revision}`}>
            {memory.statement}
          </li>
        ))}
      </ul>
      <p className="notice-text">{props.text.memoryNote}</p>
    </section>
  );
}
