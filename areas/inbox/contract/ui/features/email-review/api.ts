import { CONTROL_ERROR_TEXTS } from "@kiji-kinetics/control-api/portal/errors";
import type {
  EmailOperationalPreviewResult,
  EmailReplyPreviewResult,
} from "@kiji-kinetics/control-api/portal/agent-mailbox";
import type { MailReplyEdit } from "@kiji-kinetics/control-api";
import {
  ControlApiError,
  controlRead,
  controlWrite,
  readCookie,
} from "@kiji-kinetics/control/portal/control-client";
import { isRecord } from "@kiji-kinetics/std";
import { defineMessages, type Language } from "@kiji-kinetics/std/language";
import {
  parseEmailOperationalPreviewResponse,
  parseEmailReplyPreviewResponse,
} from "@kiji-kinetics/control-api/portal/email-review";

export type EmailReviewActions = Readonly<{
  loadEmailReply: (proposalId: string) => Promise<EmailReplyPreviewResult>;
  editEmailReply: (proposalId: string, edit: MailReplyEdit) => Promise<void>;
  /** Plan 40D: saves the reply's shared draft as the next Gmail version. */
  saveEmailReplyDraft: (proposalId: string) => Promise<void>;
  /** Plan 40D: starts the shared draft again from the current Gmail version. */
  reloadEmailReplyDraft: (proposalId: string) => Promise<void>;
  approveEmailReply: (
    proposalId: string,
    approval: Readonly<{
      version: number;
      snapshotDigest: string;
      challenge: string;
    }>,
  ) => Promise<void>;
  rejectEmailReply: (proposalId: string) => Promise<void>;
  resolveEmailReply: (
    proposalId: string,
    dispatchVersion: number,
  ) => Promise<void>;
  loadEmailOperational: (
    proposalId: string,
  ) => Promise<EmailOperationalPreviewResult>;
  approveEmailOperational: (
    proposalId: string,
    approval: Readonly<{
      version: number;
      snapshotDigest: string;
      challenge: string;
      selfTestOwnershipConfirmed?: true;
    }>,
  ) => Promise<void>;
  rejectEmailOperational: (proposalId: string) => Promise<void>;
  editEmailOperational: (
    proposalId: string,
    subject: string,
    body: string,
    version?: number,
  ) => Promise<void>;
  attestEmailOperational: (
    proposalId: string,
    attestation: "present" | "absent",
  ) => Promise<void>;
}>;

/**
 * The review actions of one Organisation. A failure names its problem in the
 * language that `language` gives at the time of the action: the caller
 * passes `portalLanguage`, because a contract reads no Portal state.
 */
export function createEmailReviewActions(
  organisationId: string,
  language: () => Language,
): EmailReviewActions {
  return {
    loadEmailReply: (proposalId) =>
      readEmailReplyPreview(organisationId, proposalId, undefined, language()),
    editEmailReply: editEmailReply.bind(null, organisationId, language),
    saveEmailReplyDraft: saveEmailReplyDraft.bind(
      null,
      organisationId,
      language,
    ),
    reloadEmailReplyDraft: reloadEmailReplyDraft.bind(
      null,
      organisationId,
      language,
    ),
    approveEmailReply: approveEmailReply.bind(null, organisationId, language),
    rejectEmailReply: rejectEmailReply.bind(null, organisationId, language),
    resolveEmailReply: resolveEmailReply.bind(null, organisationId, language),
    loadEmailOperational: readEmailOperationalPreview.bind(
      null,
      organisationId,
      language,
    ),
    approveEmailOperational: approveEmailOperational.bind(
      null,
      organisationId,
      language,
    ),
    rejectEmailOperational: rejectEmailOperational.bind(
      null,
      organisationId,
      language,
    ),
    editEmailOperational: editEmailOperational.bind(
      null,
      organisationId,
      language,
    ),
    attestEmailOperational: attestEmailOperational.bind(
      null,
      organisationId,
      language,
    ),
  };
}

export async function readEmailReplyPreview(
  organisationId: string,
  proposalId: string,
  signal: AbortSignal | undefined,
  language: Language,
): Promise<EmailReplyPreviewResult> {
  return parseEmailReplyPreviewResponse(
    await emailReviewResult(
      language,
      controlRead(emailReplyPath(organisationId, proposalId), signal),
    ),
  );
}

async function readEmailOperationalPreview(
  organisationId: string,
  language: () => Language,
  proposalId: string,
): Promise<EmailOperationalPreviewResult> {
  return parseEmailOperationalPreviewResponse(
    await emailReviewResult(
      language(),
      controlRead(emailOperationalPath(organisationId, proposalId)),
    ),
  );
}

async function approveEmailReply(
  organisationId: string,
  language: () => Language,
  proposalId: string,
  approval: Readonly<{
    version: number;
    snapshotDigest: string;
    challenge: string;
  }>,
): Promise<void> {
  await emailReviewMutation(
    language(),
    `${emailReplyPath(organisationId, proposalId)}/approve`,
    approval,
  );
}

export async function editEmailReply(
  organisationId: string,
  language: () => Language,
  proposalId: string,
  edit: MailReplyEdit,
): Promise<void> {
  await emailReviewMutation(
    language(),
    `${emailReplyPath(organisationId, proposalId)}/edit`,
    edit,
  );
}

export async function saveEmailReplyDraft(
  organisationId: string,
  language: () => Language,
  proposalId: string,
): Promise<void> {
  await emailReviewMutation(
    language(),
    `${emailReplyPath(organisationId, proposalId)}/draft-save`,
    {},
  );
}

export async function reloadEmailReplyDraft(
  organisationId: string,
  language: () => Language,
  proposalId: string,
): Promise<void> {
  await emailReviewMutation(
    language(),
    `${emailReplyPath(organisationId, proposalId)}/draft-reload`,
    {},
  );
}

/** A save found a newer version in Gmail than the shared draft started from. */
export class EmailReplyDraftStaleError extends Error {}

async function rejectEmailReply(
  organisationId: string,
  language: () => Language,
  proposalId: string,
): Promise<void> {
  await emailReviewMutation(
    language(),
    `${emailReplyPath(organisationId, proposalId)}/reject`,
    {},
  );
}

async function resolveEmailReply(
  organisationId: string,
  language: () => Language,
  proposalId: string,
  dispatchVersion: number,
): Promise<void> {
  await emailReviewMutation(
    language(),
    `${emailReplyPath(organisationId, proposalId)}/resolve`,
    {
      dispatchVersion,
    },
  );
}

async function approveEmailOperational(
  organisationId: string,
  language: () => Language,
  proposalId: string,
  approval: Readonly<{
    version: number;
    snapshotDigest: string;
    challenge: string;
    selfTestOwnershipConfirmed?: true;
  }>,
): Promise<void> {
  await emailReviewMutation(
    language(),
    `${emailOperationalPath(organisationId, proposalId)}/approve`,
    approval,
  );
}

async function rejectEmailOperational(
  organisationId: string,
  language: () => Language,
  proposalId: string,
): Promise<void> {
  await emailReviewMutation(
    language(),
    `${emailOperationalPath(organisationId, proposalId)}/reject`,
    {},
  );
}

async function editEmailOperational(
  organisationId: string,
  language: () => Language,
  proposalId: string,
  subject: string,
  body: string,
  version?: number,
): Promise<void> {
  await emailReviewMutation(
    language(),
    `${emailOperationalPath(organisationId, proposalId)}/edit`,
    {
      subject,
      body,
      ...(version === undefined ? {} : { version }),
    },
  );
}

async function attestEmailOperational(
  organisationId: string,
  language: () => Language,
  proposalId: string,
  attestation: "present" | "absent",
): Promise<void> {
  await emailReviewMutation(
    language(),
    `${emailOperationalPath(organisationId, proposalId)}/attest-${attestation}`,
    {},
  );
}

async function emailReviewMutation(
  language: Language,
  path: string,
  body: unknown,
): Promise<void> {
  const csrf = readCookie("pantry_csrf");
  if (csrf === null) {
    throw new Error(CONTROL_ERROR_TEXTS[language].sessionExpired);
  }
  await emailReviewResult(language, controlWrite(path, "POST", body));
}

const REVIEW_PROBLEM_TEXT = defineMessages({
  en: {
    requestFailed: (status: number) =>
      `The email review request failed (HTTP ${status}).`,
    unreadable: "Could not read the email review response.",
    draftChanged:
      "This draft changed. Review its latest version before saving or sending.",
    gmailNewer:
      "Gmail has a newer version of this reply. Load it to continue. The unsaved shared changes are then dropped.",
    unsaved:
      "The shared draft has changes that are not saved. Select Edit, check them, and save before you send.",
    closed: "This reply is closed. Refresh conversation work.",
    draftUnavailable:
      "The shared draft is not available now. Try again in a moment.",
    saveUnconfirmed:
      "Gmail did not confirm this save. Reload the draft to check its current text before editing again.",
    sendStarted:
      "Pantry already sent this reply, or tried to send it, so it cannot be rejected. Look in the Sent folder of Gmail.",
    notEditable:
      "This reply cannot be edited in its current state. Refresh conversation work.",
    notAvailable:
      "This reply is no longer available to you. Refresh conversation work.",
    commerceChanged:
      "Purchasing information changed. A fresh investigation is needed before this reply can be sent.",
    memoryChanged:
      "A memory this draft used was changed or removed. A fresh draft is needed before this reply can be sent.",
    memoryUnavailable:
      "The memory this draft used could not be checked. Try again in a moment.",
    sourceInactive:
      "The mailbox's settings, agent or connection changed after this draft was made, so it cannot be sent. Answer this mail in Gmail.",
    failed:
      "The email review action could not be completed. Refresh and try again.",
  },
  ja: {
    requestFailed: (status) =>
      `メールの確認のリクエストに失敗しました（HTTP ${status}）。`,
    unreadable: "メールの確認の応答を読み込めませんでした。",
    draftChanged:
      "この下書きは変更されました。保存または送信の前に、最新の版を確認してください。",
    gmailNewer:
      "Gmail に、この返信の新しい版があります。続けるには読み込んでください。その場合、保存していない共有の変更は破棄されます。",
    unsaved:
      "共有の下書きに、保存していない変更があります。送信する前に「編集」を選び、変更を確認して保存してください。",
    closed: "この返信は閉じられています。会話の作業を更新してください。",
    draftUnavailable:
      "共有の下書きは今は使えません。少し待ってから、もう一度お試しください。",
    saveUnconfirmed:
      "Gmail はこの保存を確認できませんでした。もう一度編集する前に、下書きを読み込み直して現在のテキストを確認してください。",
    sendStarted:
      "この返信はすでに送信されたか、送信が試みられたため、却下できません。Gmail の送信済みフォルダを確認してください。",
    notEditable:
      "この返信は、今の状態では編集できません。会話の作業を更新してください。",
    notAvailable: "この返信はもう使えません。会話の作業を更新してください。",
    commerceChanged:
      "仕入れの情報が変わりました。この返信を送るには、あらためて調べ直す必要があります。",
    memoryChanged:
      "この下書きが使ったメモリーが変更または削除されました。この返信を送るには、新しい下書きが必要です。",
    memoryUnavailable:
      "この下書きが使ったメモリーを確認できませんでした。少し待ってから、もう一度お試しください。",
    sourceInactive:
      "この下書きの作成後に、メールボックスの設定、エージェント、接続のいずれかが変わったため、送信できません。このメールには Gmail で返信してください。",
    failed:
      "メールの確認の操作を完了できませんでした。更新して、もう一度お試しください。",
  },
});

async function emailReviewResult(
  language: Language,
  request: Promise<unknown>,
): Promise<Record<string, unknown>> {
  const text = REVIEW_PROBLEM_TEXT[language];
  let raw: unknown;
  let ok = true;
  try {
    raw = await request;
  } catch (error) {
    if (!(error instanceof ControlApiError)) throw error;
    // An answer that is not JSON: an accepted one has no status of its own.
    if (error.details === null)
      throw new Error(text.requestFailed(error.status ?? 200));
    raw = error.details;
    ok = false;
  }
  if (!isRecord(raw)) throw new Error(text.unreadable);
  if (!ok) {
    if (
      raw.error === "email_reply_approval_stale" ||
      raw.error === "email_reply_challenge_stale" ||
      raw.error === "email_reply_edit_stale"
    )
      throw new Error(text.draftChanged);
    if (raw.error === "email_reply_draft_stale")
      throw new EmailReplyDraftStaleError(text.gmailNewer);
    if (raw.error === "email_reply_draft_unsaved")
      throw new Error(text.unsaved);
    if (
      raw.error === "email_reply_draft_closed" ||
      raw.error === "draft_closed"
    )
      throw new Error(text.closed);
    if (
      raw.error === "email_reply_draft_missing" ||
      raw.error === "mail_reply_draft_unavailable"
    )
      throw new Error(text.draftUnavailable);
    if (raw.error === "email_reply_edit_unconfirmed")
      throw new Error(text.saveUnconfirmed);
    if (raw.error === "email_reply_send_started")
      throw new Error(text.sendStarted);
    if (raw.error === "email_reply_edit_unavailable")
      throw new Error(text.notEditable);
    if (
      raw.error === "email_reply_unavailable" ||
      raw.error === "email_commerce_unavailable" ||
      raw.error === "email_source_unavailable" ||
      raw.error === "email_reply_not_found"
    )
      throw new Error(text.notAvailable);
    if (raw.error === "email_commerce_changed")
      throw new Error(text.commerceChanged);
    if (raw.error === "email_memory_changed")
      throw new Error(text.memoryChanged);
    if (raw.error === "email_memory_unavailable")
      throw new Error(text.memoryUnavailable);
    // The mailbox's settings, its agent or its connection changed after the
    // turn that wrote this draft. The platform then answers no review of it.
    if (raw.error === "source_subject_inactive")
      throw new Error(text.sourceInactive);
    throw new Error(
      typeof raw.message === "string" ? raw.message : text.failed,
    );
  }
  return raw;
}

function emailReplyPath(organisationId: string, proposalId: string): string {
  return `/v1/control/organisations/${encodeURIComponent(organisationId)}/email-replies/${encodeURIComponent(proposalId)}`;
}

function emailOperationalPath(
  organisationId: string,
  proposalId: string,
): string {
  return `/v1/control/organisations/${encodeURIComponent(organisationId)}/email-operational/${encodeURIComponent(proposalId)}`;
}
