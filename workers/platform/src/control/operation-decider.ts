import type { Env } from "@kiji-kinetics/kernel/env";
import type { OperationDecider } from "@kiji-kinetics/operations/answer";
import { updateSlackOperationCard } from "@kiji-kinetics/surface-slack/server/approval-outcome";
import { operationPhraseHeard } from "@kiji-kinetics/surface-voice/server/confirmation";
import { storedOperationFlow } from "@kiji-kinetics/tool-handlers/agent-tools/operation-flow";
import { operationFollowUp } from "@kiji-kinetics/tool-handlers/agent-tools/operation-outcome";
import { startApprovalFollowUp } from "../approval-follow-up";
import { OPERATION_REGISTRY } from "../operations";

/** The parts that an answer to an operation takes from the areas (FND-12). */
export const OPERATION_DECIDER: OperationDecider<Env> = {
  registry: OPERATION_REGISTRY,
  flow: storedOperationFlow,
  phraseHeard: (scope, { userId, card, now }) =>
    operationPhraseHeard(scope.database, {
      organisationId: scope.organisationId,
      userId,
      card,
      now,
    }),
  async tell(env, scope, { operation, decision, end }) {
    await updateSlackOperationCard(env, scope, decision, end);
    if (end === "values_changed") return;
    const followUp = operationFollowUp(operation, decision, end);
    if (followUp !== null) await startApprovalFollowUp(env, scope, followUp);
  },
};
