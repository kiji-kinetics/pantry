import type { HarnessTurnLease } from "@kiji-kinetics/contracts";

export const SLACK_TURN_PREFIX = "turn_ingress_slack_";

export function turnMayScheduleFollowUp(
  authority: HarnessTurnLease["requestAuthority"],
  turnId: string,
): boolean {
  return (
    (authority.kind === "direct_conversation" ||
      authority.kind === "shared_conversation") &&
    turnId.startsWith(SLACK_TURN_PREFIX)
  );
}

export function turnMayProposeMemory(
  authority: HarnessTurnLease["requestAuthority"],
): boolean {
  return (
    authority.kind === "control" &&
    (authority.role === "admin" || authority.role === "owner")
  );
}

export function turnMayProposeSideCase(
  authority: HarnessTurnLease["requestAuthority"],
  turnId: string,
  conversationSession: boolean,
): boolean {
  return (
    turnMayScheduleFollowUp(authority, turnId) ||
    turnMayKeepChat(authority, turnId, conversationSession)
  );
}

export function turnMayKeepChat(
  authority: HarnessTurnLease["requestAuthority"],
  turnId: string,
  conversationSession: boolean,
): boolean {
  return (
    authority.kind === "control" &&
    conversationSession &&
    turnId.startsWith("turn_trigger_")
  );
}
