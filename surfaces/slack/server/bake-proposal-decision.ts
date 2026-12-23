import { resolveSlackLinkedMember } from "./data/identity-link-reads";
import { requireActiveOrganisationActor } from "@kiji-kinetics/actor-runtime/actors/actor-router";
import type { Env } from "@kiji-kinetics/kernel/env";
import type { RequestId } from "@kiji-kinetics/kernel/ids";
import { traceWarn } from "@kiji-kinetics/kernel/observability";
import { OrganisationExecutionScope } from "@kiji-kinetics/tenancy/organisation-execution-scope";
import { resolveClickThread, type SlackClick } from "./click-thread";
import { tellClicker } from "./interaction-reply";

/**
 * A Slack click on Approve or Reject of a bake proposal's card (Plan 24 S1),
 * or on Pause of its bake run's card in the same thread (S6). The thread
 * names the Organisation and the proposal's Case. The clicker needs a
 * verified Slack link to a member; the Organisation Actor runs the same
 * command as the Bakes page, so a viewer stays refused and a rejection keeps
 * its reason. The command updates the cards; a refusal or a repeated click
 * gets a message that only the clicker sees. No click moves a cobot.
 */
export type BakeDecisionClick = SlackClick &
  Readonly<{
    proposalId: string;
    action:
      | Readonly<{
          kind: "decide";
          decision: "approve" | "reject";
          reason: string | null;
        }>
      | Readonly<{ kind: "pause" }>;
  }>;

const UNLINKED =
  "Only an operator, an admin or the owner whose Slack account is linked to Kiji Pantry can decide or pause this bake.";
const FAILED =
  "Kiji Pantry could not do this now. Try again, or use the Bakes page.";

export async function decideBakeProposalFromSlack(
  env: Env,
  click: BakeDecisionClick,
  requestId: RequestId,
): Promise<void> {
  const answer = await decide(env, click).catch((error: unknown): string => {
    traceWarn("kitchen.bake_proposal_slack_decision_failed", {
      requestId,
      proposalId: click.proposalId,
      error: error instanceof Error ? error.message : String(error),
    });
    return FAILED;
  });
  if (answer !== null && !(await tellClicker(click.responseUrl, answer)))
    traceWarn("kitchen.bake_proposal_slack_reply_failed", {
      requestId,
      proposalId: click.proposalId,
    });
}

/** Null when the card shows the decision; otherwise the clicker's message. */
async function decide(
  env: Env,
  click: BakeDecisionClick,
): Promise<string | null> {
  const thread = await resolveClickThread(env, click);
  if (thread === null) return FAILED;
  const scope = await OrganisationExecutionScope.resolve(
    env,
    thread.organisationId,
  );
  if (!scope.ok) return FAILED;
  const member = await resolveSlackLinkedMember(scope.value.database, {
    organisationId: thread.organisationId,
    integrationAccountId: thread.integrationAccountId,
    workspaceId: click.workspaceId,
    slackUserId: click.starter,
  });
  if (member === null) return UNLINKED;
  const organisation = await requireActiveOrganisationActor({
    env,
    organisationId: thread.organisationId,
    now: Date.now(),
  });
  const { action } = click;
  const decided = await organisation.runBakeCommand({
    organisationId: thread.organisationId,
    command:
      action.kind === "pause"
        ? {
            kind: "run_action",
            proposalId: click.proposalId,
            caseId: thread.caseId,
            action: { kind: "pause" },
            requester: {
              userId: member.userId,
              role: member.role,
              via: "person",
            },
          }
        : {
            kind: "decide",
            proposalId: click.proposalId,
            caseId: thread.caseId,
            decision: action.decision,
            reason: action.reason,
            decider: { userId: member.userId, role: member.role, via: "slack" },
          },
  });
  if (!decided.ok)
    return "message" in decided.error &&
      typeof decided.error.message === "string"
      ? decided.error.message
      : FAILED;
  // The run's card shows the pause.
  if (action.kind === "pause") return null;
  if (decided.value.kind !== "unchanged") return null;
  const proposal = decided.value.proposal;
  return proposal.state === "approved" || proposal.state === "ended"
    ? "This bake is already approved. Nothing changed."
    : "This bake proposal is already rejected. Nothing changed.";
}
