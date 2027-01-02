import { sha256Hex } from "@kiji-kinetics/std";

const APPROVAL_OUTCOMES = [
  "applied",
  "failed",
  "unknown",
  "rejected",
  "expired",
  "undone",
] as const;
export type ApprovalOutcome = (typeof APPROVAL_OUTCOMES)[number];

export const APPROVAL_FOLLOW_UP_TEXT_LIMIT = 2_000;

export type ApprovalFollowUp = Readonly<{
  followUpId: string;
  caseId: string;
  outcome: ApprovalOutcome;
  text: string;
  sessionId: string;
  turnId: string;
  connectorId: string | null;
}>;

export function startWhereAsked<
  Bindings,
  Scope,
  Turn extends Readonly<{ connectorId: string | null }>,
  Started,
>(
  surfaces: Readonly<{
    thread: (
      env: Bindings,
      scope: Scope,
      turn: Turn & Readonly<{ connectorId: string }>,
    ) => Promise<Started>;
    chat: (env: Bindings, scope: Scope, turn: Turn) => Promise<Started>;
  }>,
): (env: Bindings, scope: Scope, turn: Turn) => Promise<Started> {
  return (env, scope, turn) => {
    const { connectorId } = turn;
    return connectorId === null
      ? surfaces.chat(env, scope, turn)
      : surfaces.thread(env, scope, { ...turn, connectorId });
  };
}

export async function approvalFollowUpId(actionNonce: string): Promise<string> {
  return (await sha256Hex(`approval_follow_up:${actionNonce}`)).slice(0, 32);
}

const RESULT: Record<ApprovalOutcome, string> = {
  applied: "An owner or admin approved it, and Pantry applied the change.",
  failed:
    "An owner or admin approved it, but Pantry could not apply the change.",
  unknown:
    "An owner or admin approved it, but Pantry does not know if the change happened. Read the record before a new step.",
  rejected: "An owner or admin rejected it, so nothing changed.",
  expired: "Nobody decided it before its card expired, so nothing changed.",
  undone:
    "An owner or admin approved it, and then a person took the change back.",
};

export function approvalFollowUpText(
  proposed: Readonly<{
    outcome: ApprovalOutcome;
    actionKind: string;
    proposalId: string;
    actionNonce: string;
  }>,
): string {
  const kind = /^[a-z][a-z0-9_]{0,63}$/u.test(proposed.actionKind)
    ? `a "${proposed.actionKind}" action`
    : "a change";
  return `Approval card decided. Earlier in this chat you proposed ${kind} that needed a person's approval (proposal ${proposed.proposalId}, approval ${proposed.actionNonce}). ${RESULT[proposed.outcome]} This is the state now: a line of your action record that says staged was written before it. Tell the person this result in one or two sentences. Then read the earlier requests of this chat: if the task that needed the change has a step left, do that step now. ${proposed.outcome === "applied" ? "When no step is left, read the changed record again with your tools and compare it with what the person asked for, before you report. " : ""}Do not propose the same change again unless the person asks for it.`;
}

const PORTAL_REQUEST = new RegExp(
  `^approval_(${APPROVAL_OUTCOMES.join("|")})_[0-9a-f]{32}$`,
  "u",
);

export function approvalFollowUpRequestId(
  followUp: Pick<ApprovalFollowUp, "followUpId" | "outcome">,
): string {
  return `approval_${followUp.outcome}_${followUp.followUpId}`;
}

export function approvalFollowUpOutcome(
  requestId: string,
): ApprovalOutcome | null {
  const outcome = PORTAL_REQUEST.exec(requestId)?.[1];
  return APPROVAL_OUTCOMES.find((entry) => entry === outcome) ?? null;
}
