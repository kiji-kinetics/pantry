import type { SessionToolContext } from "../../agent-tools/context";
import {
  listOrganisationMembers,
  parseControlRole,
} from "@kiji-kinetics/tenancy/data/control-plane";
import { requireSessionExecution } from "../session-execution-admission";

export const OPERATOR_DRAFT_TTL_MS = 60 * 60 * 1000;

export type ProposalTurn = Pick<
  SessionToolContext,
  "execution" | "lease" | "assignment"
>;

export type ProposalStaging = Readonly<{
  caseId: string;
  actorPersonId: string;
  actorUserId: string;
  now: number;
}>;

export type StageConfigurationDraft = (
  staging: Pick<
    ProposalStaging,
    "caseId" | "actorPersonId" | "actorUserId" | "now"
  >,
  rawCommand: unknown,
  extra: Readonly<Record<string, unknown>>,
) => Promise<unknown>;

export async function beginProposalStaging(
  input: ProposalTurn,
  label: string,
  surfaces: Readonly<{ portalChat: boolean }> = { portalChat: false },
): Promise<ProposalStaging> {
  await requireSessionExecution(input.execution, input.lease);
  const now = Date.now();
  if (
    String(input.assignment.sessionId) !== String(input.lease.session.sessionId)
  ) {
    throw new Error(`${label} session identity is invalid`);
  }
  const authority = input.lease.requestAuthority;
  if (
    authority.kind !== "direct_conversation" &&
    authority.kind !== "shared_conversation" &&
    (authority.kind !== "control" || !surfaces.portalChat)
  ) {
    throw new Error(`${label} requester is not a person`);
  }
  if (!parseControlRole(authority.role).ok) {
    throw new Error(`${label} requester role is unrecognised`);
  }
  const members = await listOrganisationMembers({
    db: input.execution.scope.database,
    organisationId: input.execution.scope.organisationId,
  });
  const member = members.find(
    (candidate) =>
      candidate.personId === authority.requesterPersonId &&
      candidate.role === authority.role,
  );
  if (member === undefined)
    throw new Error(`${label} requester is not a current member`);
  await requireSessionExecution(input.execution, input.lease);
  return {
    caseId: String(input.assignment.caseId),
    actorPersonId: authority.requesterPersonId,
    actorUserId: member.userId,
    now,
  };
}
