import type { GlobalDatabase } from "@kiji-kinetics/kernel/database-handles";
import {
  isConversationId,
  SLACK_APP_NAME,
  SLACK_BOT_NAME,
} from "@kiji-kinetics/control-api";
import { deriveDirectCaseIdentities } from "@kiji-kinetics/conversation/actors/case-direct-processing";
import { conversationCaseIdentity } from "@kiji-kinetics/conversation/chat/conversation-access";
import type { ConversationScope } from "@kiji-kinetics/conversation/chat/store";
import type { OrganisationExecutionScope } from "@kiji-kinetics/tenancy/organisation-execution-scope";
import {
  listSlackMessageProposalsForCase,
  readSlackChannelOptions,
  type SlackChannelOptions,
  type SlackMessageProposal,
} from "./slack-message-proposal";

type SlackDraftView = ReturnType<typeof slackDraftView>;

/**
 * The drafts of the chat's Case for the conversation read. Each draft names
 * its channel, so the card shows "#general" without another request.
 */
export async function readConversationSlackDrafts(
  globalDatabase: GlobalDatabase,
  placement: OrganisationExecutionScope,
  scope: ConversationScope,
  conversationId: string,
): Promise<readonly SlackDraftView[] | null> {
  if (!isConversationId(conversationId)) return null;
  const caseId = await conversationCase(placement, scope, conversationId);
  if (caseId === null) return null;
  const now = Date.now();
  const proposals = await listSlackMessageProposalsForCase({
    db: placement.database,
    organisationId: scope.organisationId,
    caseId,
    now,
  });
  const options = new Map<string, SlackChannelOptions | null>();
  const drafts: SlackDraftView[] = [];
  for (const proposal of proposals) {
    let channels = options.get(proposal.integrationAccountId);
    if (channels === undefined) {
      channels = await readSlackChannelOptions({
        globalDatabase,
        db: placement.database,
        organisationId: scope.organisationId,
        integrationAccountId: proposal.integrationAccountId,
      });
      options.set(proposal.integrationAccountId, channels);
    }
    drafts.push(slackDraftView(proposal, channels));
  }
  return drafts;
}

function sendFailureMessage(code: string): string {
  if (code === "not_in_channel")
    return `${SLACK_BOT_NAME} is not in that channel. Invite the ${SLACK_APP_NAME} app to the channel in Slack, then send again.`;
  if (code === "channel_not_found" || code === "is_archived")
    return "Slack could not find that channel. Choose another channel and send again.";
  if (code.startsWith("retry:"))
    return "Slack did not answer in time. The message was not posted. Send again in a moment.";
  return "Slack did not accept the message. The message was not posted.";
}

/** A draft as the chat shows it, with the name of its channel. */
export function slackDraftView(
  proposal: SlackMessageProposal,
  options: SlackChannelOptions | null,
) {
  const channelId = proposal.sentChannelId ?? proposal.channelId;
  const channel =
    channelId === null
      ? null
      : (options?.channels.find((option) => option.channelId === channelId) ??
        null);
  return {
    proposalId: proposal.proposalId,
    version: proposal.version,
    workspaceName: options?.workspaceName ?? null,
    channelId,
    channelName: channel?.name ?? null,
    channelHint: proposal.channelHint,
    body: proposal.body,
    bodyDigest: proposal.bodyDigest,
    lifecycle: proposal.lifecycleKind,
    failureCode: proposal.failureCode,
    failureMessage:
      proposal.failureCode === null
        ? null
        : sendFailureMessage(proposal.failureCode),
    messageTs: proposal.sentMessageTs,
    createdAt: proposal.createdAt,
    updatedAt: proposal.updatedAt,
    expiresAt: proposal.expiresAt,
  };
}

/** The chat's Case, when this person may open the chat; otherwise null. */
export async function conversationCase(
  placement: OrganisationExecutionScope,
  scope: ConversationScope,
  conversationId: string,
): Promise<string | null> {
  if (!isConversationId(conversationId)) return null;
  let identity: string;
  try {
    identity = await conversationCaseIdentity(
      placement.database,
      scope,
      conversationId,
    );
  } catch {
    return null;
  }
  const derived = await deriveDirectCaseIdentities(identity);
  return derived.ok ? derived.value.caseId : null;
}
