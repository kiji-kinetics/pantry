import type { CaseParts } from "@kiji-kinetics/conversation/actors/case/parts";

/**
 * Starts the turn that tells an agent what became of its card: the approval
 * card of a commerce change, or the card of an operation. A Case with a Slack
 * thread answers there; any other Case of an agent belongs to a Portal chat.
 * Each surface loads on first use.
 */
export const startApprovalFollowUp: CaseParts["approvalFollowUp"]["start"] =
  async (env, scope, followUp) => {
    if (followUp.connectorId !== null) {
      const { startSlackApprovalFollowUp } =
        await import("@kiji-kinetics/surface-slack/server/approval-outcome");
      return startSlackApprovalFollowUp(env, scope, {
        connectorId: followUp.connectorId,
        followUpId: followUp.followUpId,
        text: followUp.text,
      });
    }
    const { startConversationApprovalFollowUp } =
      await import("@kiji-kinetics/surface-portal/server/chat/approval-outcome");
    return startConversationApprovalFollowUp(env, scope, followUp);
  };
