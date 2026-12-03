import React from "react";
import { defineMessages } from "@kiji-kinetics/std/language";
import { portalLanguage } from "@kiji-kinetics/ui/language-state";
import type {
  EmailReplyPreviewResult,
  EmailOperationalPreviewResult,
} from "@kiji-kinetics/control-api/portal/agent-mailbox";
import {
  runIntegrationsCommand,
  runProviderConnection,
  startProviderConnection,
} from "./page-actions";
import type {
  IntegrationsRouteMutationContext,
  MailboxSetupRequest,
} from "@kiji-kinetics/area-integrations-contract/ui/features/integrations/settings-types";

/** The results of the mailbox and email review actions. */
const MESSAGES = defineMessages({
  en: {
    nowReads: (agent: string, address: string) =>
      `${agent} now reads new mail in ${address}.`,
    readsAgain: (agent: string, address: string) =>
      `${agent} reads new mail in ${address} again.`,
    accessBack: (agent: string) => `${agent} has the access it needs again.`,
    resumed: "Processing resumed.",
    syncRestarted: "Mail sync restarted. Kiji Pantry starts again from now.",
    turnedOff: "Processing is off. New mail stays in Gmail.",
    revoked: "Mailbox access revoked.",
    skipped:
      "Message skipped. Processing resumed; the skipped message stays in Gmail.",
    replySent: "Reply sent from your Gmail address.",
    replyRejected:
      "Reply rejected. Kiji Pantry is removing its draft from Gmail.",
    reconciled: "Send state reconciled with Gmail.",
    acceptedByGmail: "Accepted by Gmail.",
    operationalRejected: "Operational email rejected.",
    operationalUpdated: "Operational email updated for review.",
    attestedPresent: "Recorded that the message is present in Sent Mail.",
    attestedAbsent:
      "Recorded that the message is absent. Create a new proposal before sending again.",
  },
  ja: {
    nowReads: (agent, address) =>
      `${agent} が ${address} の新しいメールを読むようになりました。`,
    readsAgain: (agent, address) =>
      `${agent} が ${address} の新しいメールをまた読むようになりました。`,
    accessBack: (agent) => `${agent} に必要なアクセスを戻しました。`,
    resumed: "処理を再開しました。",
    syncRestarted:
      "メールの同期を再開しました。Kiji Pantry は今の時点から読み込みを始めます。",
    turnedOff: "処理をオフにしました。新しいメールは Gmail に残ります。",
    revoked: "メールボックスへのアクセスを取り消しました。",
    skipped:
      "メッセージを飛ばして、処理を再開しました。飛ばしたメッセージは Gmail に残ります。",
    replySent: "Gmail のアドレスから返信を送信しました。",
    replyRejected:
      "返信を却下しました。Kiji Pantry が Gmail から下書きを削除しています。",
    reconciled: "送信の状態を Gmail と照合しました。",
    acceptedByGmail: "Gmail が受け付けました。",
    operationalRejected: "業務メールを却下しました。",
    operationalUpdated: "確認用に業務メールを更新しました。",
    attestedPresent: "メッセージが送信済みメールにあることを記録しました。",
    attestedAbsent:
      "メッセージがないことを記録しました。もう一度送信する前に、新しい提案を作成してください。",
  },
});

/** The result text in the Portal's language at the time of the action. */
function mailboxActionMessages(): (typeof MESSAGES)["en"] {
  return MESSAGES[portalLanguage()];
}

/**
 * The Gmail, Dropbox and Google Drive cards state what the sign-in allows, as
 * the consent sheet does, so their buttons open the provider without the
 * consent sheet in between.
 */
export async function connectGmail(
  context: IntegrationsRouteMutationContext,
): Promise<void> {
  context.setFeedback(null);
  await startProviderConnection(
    context,
    { kind: "connect_gmail" },
    { kind: "connect_provider", provider: "gmail" },
  );
}

export async function connectGmailSendOnly(
  context: IntegrationsRouteMutationContext,
): Promise<void> {
  context.setFeedback(null);
  await startProviderConnection(
    context,
    { kind: "connect_gmail_send_only" },
    { kind: "connect_provider", provider: "gmail" },
  );
}

export async function connectDropbox(
  context: IntegrationsRouteMutationContext,
): Promise<void> {
  context.setFeedback(null);
  await startProviderConnection(
    context,
    { kind: "connect_dropbox" },
    { kind: "connect_provider", provider: "dropbox" },
  );
}

export async function connectGoogleDrive(
  context: IntegrationsRouteMutationContext,
): Promise<void> {
  context.setFeedback(null);
  await startProviderConnection(
    context,
    { kind: "connect_google_drive" },
    { kind: "connect_provider", provider: "google_drive" },
  );
}

export async function connectWhatsApp(
  context: IntegrationsRouteMutationContext,
): Promise<void> {
  await runProviderConnection(
    context,
    { kind: "connect_whatsapp" },
    { kind: "connect_provider", provider: "whatsapp" },
  );
}

/**
 * Makes each change that the mailbox's setup names, and records the
 * acceptance of the model's terms. With `turnOn`, it then turns the mailbox
 * on with the server's default limits.
 */
export async function setUpMailbox(
  context: IntegrationsRouteMutationContext,
  request: MailboxSetupRequest,
): Promise<void> {
  const messages = mailboxActionMessages();
  await runIntegrationsCommand(
    context,
    {
      kind: "set_up_mailbox",
      integrationAccountId: request.integrationAccountId,
      agent: request.agent.choice,
      turnOn: request.turnOn,
      accepted: request.accepted,
    },
    { kind: "agent_mailbox", integrationAccountId: request.integrationAccountId },
    request.turnOn
      ? messages.nowReads(request.agent.name, request.address)
      : request.accepted !== null
        ? messages.readsAgain(request.agent.name, request.address)
        : messages.accessBack(request.agent.name),
  );
}

export async function resumeMailboxProcessing(
  context: IntegrationsRouteMutationContext,
  event: React.MouseEvent<HTMLButtonElement>,
): Promise<void> {
  const integrationAccountId = event.currentTarget.dataset.accountId;
  if (integrationAccountId === undefined) return;
  await runIntegrationsCommand(
    context,
    { kind: "resume_mailbox", integrationAccountId },
    { kind: "agent_mailbox", integrationAccountId },
    mailboxActionMessages().resumed,
  );
}

export async function reconnectAgentMailbox(
  context: IntegrationsRouteMutationContext,
  event: React.MouseEvent<HTMLButtonElement>,
): Promise<void> {
  const integrationAccountId = event.currentTarget.dataset.accountId;
  if (integrationAccountId === undefined) return;
  await runIntegrationsCommand(
    context,
    { kind: "reconnect_mailbox", integrationAccountId },
    { kind: "agent_mailbox", integrationAccountId },
    mailboxActionMessages().syncRestarted,
  );
}

export async function disableAgentMailbox(
  context: IntegrationsRouteMutationContext,
  event: React.MouseEvent<HTMLButtonElement>,
): Promise<void> {
  const integrationAccountId = event.currentTarget.dataset.accountId;
  if (integrationAccountId === undefined) return;
  await runIntegrationsCommand(
    context,
    { kind: "disable_mailbox", integrationAccountId },
    { kind: "agent_mailbox", integrationAccountId },
    mailboxActionMessages().turnedOff,
  );
}

export async function revokeAgentMailbox(
  context: IntegrationsRouteMutationContext,
  event: React.MouseEvent<HTMLButtonElement>,
): Promise<void> {
  const integrationAccountId = event.currentTarget.dataset.accountId;
  if (integrationAccountId === undefined) return;
  await runIntegrationsCommand(
    context,
    { kind: "revoke_mailbox", integrationAccountId },
    { kind: "agent_mailbox", integrationAccountId },
    mailboxActionMessages().revoked,
  );
}

export async function skipAndResumeMailboxProcessing(
  context: IntegrationsRouteMutationContext,
  event: React.MouseEvent<HTMLButtonElement>,
): Promise<void> {
  const integrationAccountId = event.currentTarget.dataset.accountId;
  const providerMessageId = event.currentTarget.dataset.messageId;
  if (integrationAccountId === undefined || providerMessageId === undefined)
    return;
  await runIntegrationsCommand(
    context,
    {
      kind: "skip_and_resume_mailbox",
      integrationAccountId,
      providerMessageId,
    },
    { kind: "agent_mailbox", integrationAccountId },
    mailboxActionMessages().skipped,
  );
}

export function loadEmailReplyPreview(
  context: IntegrationsRouteMutationContext,
  proposalId: string,
): Promise<EmailReplyPreviewResult> {
  return context.props.transport.readEmailReply(
    context.props.organisationId,
    proposalId,
  );
}

export async function approveEmailReply(
  context: IntegrationsRouteMutationContext,
  proposalId: string,
  approval: {
    readonly version: number;
    readonly snapshotDigest: string;
    readonly challenge: string;
  },
): Promise<void> {
  await runIntegrationsCommand(
    context,
    { kind: "approve_email_reply", proposalId, ...approval },
    { kind: "email_reply", proposalId, operation: "approve" },
    mailboxActionMessages().replySent,
  );
}

export async function rejectEmailReply(
  context: IntegrationsRouteMutationContext,
  proposalId: string,
): Promise<void> {
  await runIntegrationsCommand(
    context,
    { kind: "reject_email_reply", proposalId },
    { kind: "email_reply", proposalId, operation: "reject" },
    mailboxActionMessages().replyRejected,
  );
}

export async function resolveEmailReply(
  context: IntegrationsRouteMutationContext,
  proposalId: string,
  dispatchVersion: number,
): Promise<void> {
  await runIntegrationsCommand(
    context,
    { kind: "resolve_email_reply", proposalId, dispatchVersion },
    { kind: "email_reply", proposalId, operation: "resolve" },
    mailboxActionMessages().reconciled,
  );
}

export function loadEmailOperationalPreview(
  context: IntegrationsRouteMutationContext,
  proposalId: string,
): Promise<EmailOperationalPreviewResult> {
  return context.props.transport.readEmailOperational(
    context.props.organisationId,
    proposalId,
  );
}

export async function approveEmailOperational(
  context: IntegrationsRouteMutationContext,
  proposalId: string,
  approval: {
    readonly version: number;
    readonly snapshotDigest: string;
    readonly challenge: string;
    readonly selfTestOwnershipConfirmed?: true;
  },
): Promise<void> {
  await runIntegrationsCommand(
    context,
    { kind: "approve_email_operational", proposalId, ...approval },
    { kind: "email_operational", proposalId, operation: "approve" },
    mailboxActionMessages().acceptedByGmail,
  );
}

export async function rejectEmailOperational(
  context: IntegrationsRouteMutationContext,
  proposalId: string,
): Promise<void> {
  await runIntegrationsCommand(
    context,
    { kind: "reject_email_operational", proposalId },
    { kind: "email_operational", proposalId, operation: "reject" },
    mailboxActionMessages().operationalRejected,
  );
}

export async function editEmailOperational(
  context: IntegrationsRouteMutationContext,
  proposalId: string,
  subject: string,
  body: string,
): Promise<void> {
  await runIntegrationsCommand(
    context,
    { kind: "edit_email_operational", proposalId, subject, body },
    { kind: "email_operational", proposalId, operation: "edit" },
    mailboxActionMessages().operationalUpdated,
  );
}

export async function attestEmailOperational(
  context: IntegrationsRouteMutationContext,
  proposalId: string,
  attestation: "present" | "absent",
): Promise<void> {
  await runIntegrationsCommand(
    context,
    { kind: "attest_email_operational", proposalId, attestation },
    { kind: "email_operational", proposalId, operation: "attest" },
    attestation === "present"
      ? mailboxActionMessages().attestedPresent
      : mailboxActionMessages().attestedAbsent,
  );
}
