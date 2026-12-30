import {
  isTerminalMachineState,
  machineTransition,
  type MachineEvent,
  type MachineState,
} from "@kiji-kinetics/std/state-machine";

import type { EmailReplyProposalLifecycle } from "./email-mailbox";
import { EMAIL_REPLY_PROPOSAL_MACHINE } from "./email-reply-proposal.machine";

export type EmailReplyProposalKind = EmailReplyProposalLifecycle["kind"];

type MachineKinds = MachineState<typeof EMAIL_REPLY_PROPOSAL_MACHINE>;
const sameKinds: [MachineKinds, EmailReplyProposalKind] extends [
  EmailReplyProposalKind,
  MachineKinds,
]
  ? true
  : never = true;
void sameKinds;

type EmailReplyProposalEvent = MachineEvent<
  typeof EMAIL_REPLY_PROPOSAL_MACHINE
>;

const EVENT_INTO: Readonly<
  Record<EmailReplyProposalKind, EmailReplyProposalEvent | null>
> = {
  draft_creation_indeterminate: null,
  awaiting_approval: "await_approval",
  approved: "approve",
  sent: "send",
  send_indeterminate: "send_uncertain",
  operator_attested_present: "attest_present",
  operator_attested_absent: "attest_absent",
  proposal_missing: "lose_draft",
  invalidated: "invalidate",
  rejected: "reject",
  expired: "expire",
  superseded: "supersede",
  revoked: "revoke",
};

type EmailReplyProposalMove =
  | Readonly<{ kind: "moved" }>
  | Readonly<{ kind: "repeat" }>
  | Readonly<{ kind: "refused"; terminal: boolean }>;

export function emailReplyProposalTransition(
  from: EmailReplyProposalKind,
  to: EmailReplyProposalKind,
): EmailReplyProposalMove {
  const terminal = isTerminalMachineState(EMAIL_REPLY_PROPOSAL_MACHINE, from);
  if (from === to && terminal) return { kind: "repeat" };
  const event = EVENT_INTO[to];
  if (event === null) return { kind: "refused", terminal };
  return machineTransition(EMAIL_REPLY_PROPOSAL_MACHINE, from, event).allowed
    ? { kind: "moved" }
    : { kind: "refused", terminal };
}

export function emailReplyProposalSupersedes(
  from: EmailReplyProposalKind,
): boolean {
  return (
    from === "superseded" ||
    emailReplyProposalTransition(from, "superseded").kind === "moved"
  );
}

export function isEmailReplyProposalKind(
  value: unknown,
): value is EmailReplyProposalKind {
  return typeof value === "string" && Object.hasOwn(EVENT_INTO, value);
}
