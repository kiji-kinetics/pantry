import { sha256Hex } from "@kiji-kinetics/std";

/**
 * What happened to the approval card of a change that an agent proposed: a
 * person approved it and the change ran, or failed, or nobody knows if it
 * ran, a person rejected it, or nobody decided it before it expired.
 */
const APPROVAL_OUTCOMES = [
  "applied",
  "failed",
  "unknown",
  "rejected",
  "expired",
] as const;
export type ApprovalOutcome = (typeof APPROVAL_OUTCOMES)[number];

/**
 * The follow-up turn of an approval card. An agent that proposed a change
 * learns its outcome: the chat of the Case gets one turn whose input is the
 * text below, for the person who asked. One card gives one turn, so each
 * surface keys the turn by `followUpId`.
 */
export type ApprovalFollowUp = Readonly<{
  followUpId: string;
  caseId: string;
  outcome: ApprovalOutcome;
  /** Fixed platform text for the agent; it holds no data of the change. */
  text: string;
  /** The agent turn that proposed the change. */
  sessionId: string;
  turnId: string;
  /** The Connector of the Case's thread; null for a Case with no thread. */
  connectorId: string | null;
}>;

/**
 * Starts the follow-up turn where the person asked: a Case with a Slack thread
 * answers there, and any other Case of an agent belongs to a Portal chat. The
 * Worker gives the two surfaces.
 */
export function approvalFollowUpStart<Bindings, Scope, Started>(
  surfaces: Readonly<{
    thread: (
      env: Bindings,
      scope: Scope,
      followUp: Readonly<{
        connectorId: string;
        followUpId: string;
        text: string;
      }>,
    ) => Promise<Started>;
    chat: (
      env: Bindings,
      scope: Scope,
      followUp: ApprovalFollowUp,
    ) => Promise<Started>;
  }>,
): (
  env: Bindings,
  scope: Scope,
  followUp: ApprovalFollowUp,
) => Promise<Started> {
  return (env, scope, followUp) => {
    const { connectorId, followUpId, text } = followUp;
    return connectorId === null
      ? surfaces.chat(env, scope, followUp)
      : surfaces.thread(env, scope, { connectorId, followUpId, text });
  };
}

/** The identifier of the follow-up turn of one action: 32 hexadecimal digits. */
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
};

/**
 * The input of the follow-up turn. A turn of a Portal chat runs in a new
 * Session and reads no earlier tool call, so the input names what the agent
 * proposed: the kind of the action and its identifiers. It holds no data of
 * the change, which keeps the label of the turn that read it. The agent reads
 * the changed record again with its tools, and it finds the person's request
 * in the earlier messages of the chat.
 */
export function approvalFollowUpText(
  proposed: Readonly<{
    outcome: ApprovalOutcome;
    actionKind: string;
    proposalId: string;
    actionNonce: string;
  }>,
): string {
  // The kind is a value of the action contract; anything else is not named.
  const kind = /^[a-z][a-z0-9_]{0,63}$/u.test(proposed.actionKind)
    ? `a "${proposed.actionKind}" action`
    : "a change";
  return `Approval card decided. Earlier in this chat you proposed ${kind} that needed a person's approval (proposal ${proposed.proposalId}, approval ${proposed.actionNonce}). ${RESULT[proposed.outcome]} This is the state now: a line of your action record that says staged was written before it. Tell the person this result in one or two sentences. Then read the earlier requests of this chat: if the task that needed the change has a step left, do that step now, and read the changed record again with your tools if you need its state. Do not propose the same change again unless the person asks for it.`;
}

const PORTAL_REQUEST = new RegExp(
  `^approval_(${APPROVAL_OUTCOMES.join("|")})_[0-9a-f]{32}$`,
  "u",
);

/**
 * The request of the follow-up turn in a Portal chat. Only Pantry makes such
 * a request: the chat refuses a message of a person that carries one.
 */
export function approvalFollowUpRequestId(
  followUp: Pick<ApprovalFollowUp, "followUpId" | "outcome">,
): string {
  return `approval_${followUp.outcome}_${followUp.followUpId}`;
}

/** The outcome that a follow-up request reports; null for any other request. */
export function approvalFollowUpOutcome(
  requestId: string,
): ApprovalOutcome | null {
  const outcome = PORTAL_REQUEST.exec(requestId)?.[1];
  return APPROVAL_OUTCOMES.find((entry) => entry === outcome) ?? null;
}
