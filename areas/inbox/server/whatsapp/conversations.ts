import {
  whatsappConversationState,
  type InboxConversations,
  type InboxWhatsAppConversation,
} from "@kiji-kinetics/control-api";
import type { WhatsAppPhoneNumber } from "@kiji-kinetics/area-inbox-contract/server/connection-parts";
import {
  memberControlAuthority,
  type MemberReader,
} from "@kiji-kinetics/control/worker/authorization";
import type { Env } from "@kiji-kinetics/kernel/env";
import {
  listWhatsAppCaseConversationWindows,
  listWhatsAppPhoneNumberAccounts,
  listWhatsAppReplyProposalProjections,
  readWhatsAppIngressPolicy,
  type WhatsAppCaseConversationWindow,
  type WhatsAppReplyProposalProjection,
} from "../data/whatsapp";
import { whatsappConnectorIdValue } from "@kiji-kinetics/area-inbox-contract/server/connector-ids";
import { findInboxConnector } from "../mail-inbox/agent-mailbox-connector";
import {
  authorizeWhatsAppSupportRead,
  whatsappSupportReadPermission,
} from "./read-authorization";

/** The most conversations of one number, open ones first. */
const WHATSAPP_WINDOW_LIMIT = 50;
const WHATSAPP_PROPOSAL_LIMIT = 100;
const OPEN_LIFECYCLES: ReadonlySet<string> = new Set([
  "awaiting_approval",
  "approved",
  "send_indeterminate",
]);

/**
 * The WhatsApp conversations that a member may read: the newest of each
 * number, and who must act on each one. The Inbox page and the agent's reads
 * (FND-12) use it.
 */
export async function readWhatsAppConversations(
  env: Env,
  authorized: MemberReader,
): Promise<InboxConversations["whatsapp"]> {
  const accounts = (
    await listWhatsAppPhoneNumberAccounts({
      db: authorized.executionScope.database,
      organisationId: authorized.organisationId,
    })
  ).filter(isSelected);
  if (accounts.length === 0) return { kind: "none" };
  const authority = await memberControlAuthority(authorized);
  if (authority === null) return { kind: "failed" };
  const proposals = await listWhatsAppReplyProposalProjections({
    db: authorized.executionScope.database,
    organisationId: authorized.organisationId,
    limit: WHATSAPP_PROPOSAL_LIMIT,
  });
  const conversations: InboxWhatsAppConversation[] = [];
  let refused: unknown = null;
  let truncated = false;
  for (const account of accounts) {
    const allowed = await authorizeWhatsAppSupportRead(
      authorized.executionScope,
      authority,
      account.integrationAccountId,
    );
    if (!allowed) {
      refused ??= await whatsappSupportReadPermission(
        authorized.executionScope,
        authorized.membership.personId,
        account.integrationAccountId,
      );
      continue;
    }
    const windows = await listWhatsAppCaseConversationWindows({
      db: authorized.executionScope.database,
      organisationId: authorized.organisationId,
      integrationAccountId: account.integrationAccountId,
      limit: WHATSAPP_WINDOW_LIMIT + 1,
    });
    truncated ||= windows.length > WHATSAPP_WINDOW_LIMIT;
    conversations.push(
      ...(await readAccountConversations(
        env,
        authorized,
        account,
        windows.slice(0, WHATSAPP_WINDOW_LIMIT),
        proposals,
      )),
    );
  }
  return { kind: "read", conversations, truncated, refused };
}

async function readAccountConversations(
  env: Env,
  authorized: MemberReader,
  account: WhatsAppPhoneNumber,
  windows: readonly WhatsAppCaseConversationWindow[],
  proposals: readonly WhatsAppReplyProposalProjection[],
): Promise<readonly InboxWhatsAppConversation[]> {
  if (windows.length === 0) return [];
  const now = Date.now();
  const policy = await readWhatsAppIngressPolicy({
    db: authorized.executionScope.database,
    organisationId: authorized.organisationId,
    integrationAccountId: account.integrationAccountId,
    connectedAt: account.selectedAt ?? now,
  });
  const agentMode = policy.kind === "enabled" ? policy.agentMode : "off";
  const isOpen = (window: WhatsAppCaseConversationWindow): boolean =>
    window.closedAt === null && window.serviceWindowExpiresAt > now;
  const openIds = windows.filter(isOpen).map((window) => window.caseId);
  const heads = new Map<
    string,
    Readonly<{
      preview: string | null;
      lastDirection: "inbound" | "outbound" | null;
      lastInboundAt: number | null;
      agentWorks: boolean;
    }>
  >();
  if (openIds.length > 0) {
    const connector = await findInboxConnector(
      env,
      authorized.executionScope,
      whatsappConnectorIdValue(account.integrationAccountId),
    );
    if (connector === null) throw new Error("whatsapp_connector_missing");
    const read = await connector.stub.readWhatsAppConversationHeads({
      identity: connector.identity,
      caseIds: openIds,
      now,
    });
    if (!read.ok) throw new Error(read.error.code);
    for (const head of read.value) heads.set(head.caseId, head);
  }
  return windows.map((window) => {
    const open = isOpen(window);
    const head = open ? heads.get(window.caseId) : undefined;
    const proposal = proposals.find(
      (candidate) =>
        candidate.caseId === window.caseId &&
        OPEN_LIFECYCLES.has(candidate.lifecycleKind),
    );
    return {
      integrationAccountId: window.integrationAccountId,
      caseId: window.caseId,
      customerWaId: window.customerWaId,
      proposalId: open && proposal !== undefined ? proposal.proposalId : null,
      preview: head?.preview ?? null,
      ownership: window.ownership.kind,
      state: whatsappConversationState({
        closed: !open,
        ownership: window.ownership.kind,
        handoffRequested: window.handoffRequestedAt !== null,
        proposalLifecycle: proposal?.lifecycleKind ?? null,
        lastDirection: head?.lastDirection ?? null,
        agentWorks: head?.agentWorks ?? false,
        agentMode,
      }),
      waitingSince: head?.lastInboundAt ?? window.closedAt ?? window.openedAt,
      serviceWindowExpiresAt: window.serviceWindowExpiresAt,
    };
  });
}

function isSelected(account: WhatsAppPhoneNumber): boolean {
  return account.selectedAt !== null;
}
