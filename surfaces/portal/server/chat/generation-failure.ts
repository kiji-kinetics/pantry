import { CHAT_TEXTS } from "@kiji-kinetics/control-api/texts/chat";
import { assertNever } from "@kiji-kinetics/std";
import type { DirectCaseCommandError } from "@kiji-kinetics/conversation/actors/case-direct-processing";
import type { RequestId } from "@kiji-kinetics/kernel/ids";
import { traceWarn } from "@kiji-kinetics/kernel/observability";
import { stoppedByPlatformBalance } from "@kiji-kinetics/agent/models/platform-model-use";
import { AI_BALANCE_USED_UP } from "@kiji-kinetics/control-api/portal/ai-balance";
import type { ConversationScope } from "@kiji-kinetics/conversation/chat/store";

// A sentence of the chat that has its Japanese in `CHAT_TEXTS` (Plan 101).
const chatText = CHAT_TEXTS.text;

/**
 * A turn that settles as a failure the person sees. `code` is the internal
 * reason; the person sees only `message`, so the code goes to the log.
 */
export class ConversationGenerationFailure extends Error {
  constructor(
    message: string,
    readonly code: string | null = null,
  ) {
    super(message);
  }
}

export function conversationCommandFailure(
  error: DirectCaseCommandError,
): ConversationGenerationFailure {
  const cause = namedFailureCause(error);
  const code =
    error.kind === "budget_exhausted" ? "budget_exhausted" : error.code;
  return cause === null
    ? unfinishedResponseFailure(code)
    : new ConversationGenerationFailure(cause, code);
}

/** A step that did not finish, when Kiji Pantry knows no cause to name. */
export function unfinishedResponseFailure(
  code: string,
): ConversationGenerationFailure {
  return new ConversationGenerationFailure(
    chatText(
      "The selected AI could not finish this response. Check its connection and budget, then retry.",
    ),
    code,
  );
}

/**
 * Whether the failure names its own cause: a budget limit, the Kiji AI
 * balance, or a card that waits. Such a step does not start again when the
 * settings of the Organisation change (`runConversation`): the person reads
 * the cause.
 */
export function failureNamesItsCause(error: DirectCaseCommandError): boolean {
  return namedFailureCause(error) !== null;
}

/**
 * The step ended because its authority is no longer the person's current
 * one, and it cannot start again. The person keeps each right, so a retry
 * answers.
 */
export function supersededAuthorityFailure(
  code: string,
): ConversationGenerationFailure {
  return new ConversationGenerationFailure(
    chatText(
      "The settings of this workspace changed while the AI was working. Retry to get the response.",
    ),
    code,
  );
}

export function traceConversationFailure(
  requestId: RequestId,
  scope: ConversationScope,
  conversationId: string,
  failure: ConversationGenerationFailure,
): void {
  traceWarn("chat.turn_failed", {
    requestId,
    organisation_id: scope.organisationId,
    conversation_id: conversationId,
    error_code: failure.code ?? "unspecified",
  });
}

/** The sentence of a failure that names its cause, or null. */
function namedFailureCause(error: DirectCaseCommandError): string | null {
  if (error.kind === "budget_exhausted") {
    const { exhaustion, budget } = error;
    switch (exhaustion.dimension) {
      case "tokens":
        return chatText(
          "This session reached its token limit ({used} used; {allowed} allowed). Budget {budget}. An owner or admin can change AI budgets in Access for new sessions. Provider limits still apply.",
          {
            used: exhaustion.observedUsage.tokens,
            allowed: budget.maxTokens,
            budget: budget.budgetRevision,
          },
        );
      case "active_wall_ms":
        return chatText(
          "This session reached its active runtime limit ({used} seconds used; {allowed} allowed). Budget {budget}. An owner or admin can change AI budgets in Access for new sessions. Provider limits still apply.",
          {
            used: Math.ceil(exhaustion.observedUsage.activeWallMs / 1000),
            allowed: budget.maxWallMs / 1000,
            budget: budget.budgetRevision,
          },
        );
      case "capability_calls":
        return chatText(
          "This session reached its tool-call limit ({used} used; {allowed} allowed). Budget {budget}. An owner or admin can change AI budgets in Access for new sessions. Provider limits still apply.",
          {
            used: exhaustion.observedUsage.capabilityCalls,
            allowed: budget.maxToolCalls,
            budget: budget.budgetRevision,
          },
        );
      default:
        return assertNever(exhaustion.dimension);
    }
  }
  if (stoppedByPlatformBalance(error.code)) return chatText(AI_BALANCE_USED_UP);
  switch (error.code) {
    case "session_turn:budget_exhausted":
      return chatText(
        "This session reached an AI budget limit. The older result does not identify which limit. An owner or admin can review AI budgets in Access before retrying.",
      );
    case "case_waiting_for_approval":
      return chatText(
        "This chat waits for a decision on its approval card. Approve or reject the card, then send your message again.",
      );
    default:
      return null;
  }
}
