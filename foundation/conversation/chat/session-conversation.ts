import type {
  SessionConversation,
  SessionSideCase,
  SessionSideCaseSource,
} from "@kiji-kinetics/agent/actors/session/conversation-port";
import { decideCaseConversationSink } from "../actors/case-conversation-sink";
import type { OrganisationExecutionScope } from "@kiji-kinetics/tenancy/organisation-execution-scope";
import {
  admitChatForkInformationFlow,
  authorizeForkHistoryAccess,
  readInheritedChatHistory,
} from "./forks";
import { decideChatFlowDelivery } from "./information-flow";
import { isOwnPrivateChatTurn } from "./turn-access";
import {
  admitSideCaseInformationFlow,
  authorizeSideCaseAccess,
  parseProposalRow,
  SIDE_CASE_HARNESS_INSTRUCTION,
  type SideCaseProposal,
} from "./side-cases";

export function sessionConversation(
  slackThread: SessionSideCaseSource,
): SessionConversation {
  return {
    readInheritedHistory: readInheritedChatHistory,
    authorizeInheritedHistoryAccess: (scope, inherited, authority) =>
      authorizeForkHistoryAccess(
        scope,
        inherited.history,
        authority,
        { kind: "current" },
        inherited.source === "earlier_turns" ? "earlier_turns" : "grant",
      ),
    admitForkInformationFlow: admitChatForkInformationFlow,
    readSideCase: (scope, caseId) => readSideCase(scope, caseId, slackThread),
    decideFlowDelivery: decideChatFlowDelivery,
    ownsPrivateChatTurn: isOwnPrivateChatTurn,
    decideStreamSink: decideCaseConversationSink,
  };
}

async function readSideCase(
  placement: OrganisationExecutionScope,
  caseId: string,
  slackThread: SessionSideCaseSource,
): Promise<SessionSideCase | null> {
  const raw = await placement.database
    .prepare(
      "SELECT * FROM side_case_proposal WHERE organisation_id = ? AND destination_case_id = ?",
    )
    .bind(placement.organisationId, caseId)
    .first();
  if (raw === null) return null;
  switch (raw.source_kind) {
    case "portal_chat":
      return portalChatSideCase(await parseProposalRow(raw));
    case "slack_thread":
      return slackThread(raw);
    default:
      throw new Error("side_case_storage_invalid");
  }
}

function portalChatSideCase(proposal: SideCaseProposal): SessionSideCase {
  return {
    instruction: SIDE_CASE_HARNESS_INSTRUCTION,
    async admit(input) {
      const authority = input.lease.requestAuthority;
      if (authority.kind !== "control") throw new Error("side_case_forbidden");
      await authorizeSideCaseAccess(input.scope, proposal, authority);
      await admitSideCaseInformationFlow(
        input.scope.database,
        input.scope.accountAccess,
        input.storage,
        input.lease,
        proposal,
        input.authorizeCommit,
      );
    },
  };
}
