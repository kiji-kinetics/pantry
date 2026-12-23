import { approvalFollowUpStart } from "@kiji-kinetics/conversation/actors/case/approval-follow-up";
import type { CaseParts } from "@kiji-kinetics/conversation/actors/case/parts";

/**
 * Starts the turn that tells an agent what became of its card: the approval
 * card of a commerce change, or the card of an operation. Each surface loads
 * on first use.
 */
export const startApprovalFollowUp: CaseParts["approvalFollowUp"]["start"] =
  approvalFollowUpStart({
    thread: async (...call) =>
      (
        await import("@kiji-kinetics/surface-slack/server/approval-outcome")
      ).startSlackApprovalFollowUp(...call),
    chat: async (...call) =>
      (
        await import("@kiji-kinetics/surface-portal/server/chat/approval-outcome")
      ).startConversationApprovalFollowUp(...call),
  });
