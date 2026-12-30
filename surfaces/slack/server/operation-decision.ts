import type { Env } from "@kiji-kinetics/kernel/env";
import type { RequestId } from "@kiji-kinetics/kernel/ids";
import { traceWarn } from "@kiji-kinetics/kernel/observability";
import {
  answerOperation,
  type OperationCardId,
} from "@kiji-kinetics/operations/answer";
import type { AllowAnswer } from "@kiji-kinetics/operations/gate";
import type { Operation } from "@kiji-kinetics/operations/operation";
import {
  PASSED_ON,
  STOPPED,
  VALUES_CHANGED,
} from "@kiji-kinetics/operations/page";
import { assertNever, errorMessage } from "@kiji-kinetics/std";
import { OrganisationExecutionScope } from "@kiji-kinetics/tenancy/organisation-execution-scope";
import { resolveClickThread, type SlackClick } from "./click-thread";
import { resolveSlackLinkedMember } from "./data/identity-link-reads";
import { tellClicker } from "./interaction-reply";

/** A press on Allow or Refuse of an operation's card (FND-12). */
export type OperationDecisionClick = SlackClick &
  Readonly<{ card: OperationCardId; answer: "allow" | "refuse" }>;

const FAILED =
  "Kiji Pantry could not record your answer. Press the button again, or answer on the Today page of the Portal.";
const UNLINKED =
  "Only a member whose Slack account is linked to Kiji Pantry can answer this card.";
const NOT_YOURS = "This card is for another person. Nothing changed.";
const NOT_WAITING = "This card does not wait for an answer now.";

/**
 * The answer of a member to an operation that waits. A verified Slack link
 * names the member, and the answer passes the same checks as in the Portal.
 * The card shows the end. A refusal goes only to the person who pressed.
 */
export async function decideOperationFromSlack(
  env: Env,
  click: OperationDecisionClick,
  requestId: RequestId,
): Promise<void> {
  const refusal = await decide(env, click).catch((error: unknown) => {
    traceWarn("operation.slack_answer_failed", {
      requestId,
      decision_id: click.card.decisionId,
      error: errorMessage(error),
    });
    return FAILED;
  });
  if (refusal !== null) await tellClicker(click.responseUrl, refusal);
}

/** Null when the card shows the end; otherwise what the person reads. */
async function decide(
  env: Env,
  click: OperationDecisionClick,
): Promise<string | null> {
  const thread = await resolveClickThread(env, click);
  if (thread === null) return FAILED;
  const { organisationId, integrationAccountId } = thread;
  const scope = await OrganisationExecutionScope.resolve(env, organisationId);
  if (!scope.ok) return FAILED;
  const member = await resolveSlackLinkedMember(scope.value.database, {
    organisationId,
    integrationAccountId,
    workspaceId: click.workspaceId,
    slackUserId: click.starter,
  });
  if (member === null) return UNLINKED;
  const answered = await answerOperation(env, {
    scope: scope.value,
    organisationId,
    member,
    card: click.card,
    answer: click.answer,
    factor: "card",
    now: Date.now(),
  });
  switch (answered.kind) {
    case "not_found":
      return NOT_YOURS;
    case "role":
      return `This step needs the ${answered.operation.authority.role} role or higher. Nothing changed.`;
    case "phrase_refused":
      return FAILED;
    case "denied":
      return null;
    case "answered":
      return refusalText(answered.operation, answered.answer);
    default:
      return assertNever(answered);
  }
}

function refusalText(
  operation: Operation<Env>,
  answer: AllowAnswer,
): string | null {
  switch (answer.kind) {
    // The card shows these ends.
    case "done":
    case "unknown":
      return null;
    case "values_changed":
      return VALUES_CHANGED.en;
    case "passed_on":
      return PASSED_ON.en;
    case "stopped":
      return STOPPED[answer.because].en;
    case "refused":
      return `${operation.refusals[answer.code]?.words.en ?? answer.code} Nothing changed.`;
    case "not_waiting":
      return NOT_WAITING;
    case "not_checked":
    case "unavailable":
    case "invalid":
    case "forbidden":
    case "conflict":
    case "staged":
      return FAILED;
    default:
      return assertNever(answer);
  }
}
