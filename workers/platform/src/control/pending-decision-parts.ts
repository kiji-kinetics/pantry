import type { Env } from "@kiji-kinetics/kernel/env";
import {
  decidePendingDecision,
  type DecidePendingDecision,
  type PendingDecisionDeciders,
} from "@kiji-kinetics/control/worker/decide-pending-decision";
import type { PendingDecisionSources } from "@kiji-kinetics/control/worker/pending-decisions";
import { readPendingGovernedActions } from "@kiji-kinetics/control/worker/pending-governed-actions";
import { pendingEmailReviews } from "@kiji-kinetics/area-inbox/server/control/pending-email-reviews";
import { decideEmailReview } from "@kiji-kinetics/area-inbox/server/control/routes/agents/email-review-decision";
import { decideCommerceAction } from "@kiji-kinetics/area-commerce/server/control/routes/commerce/actions";
import {
  decideAgentPermission,
  pendingPermissionRequests,
} from "@kiji-kinetics/conversation/control/routes/agent-permission-requests";
import {
  decideHeldOutput,
  pendingHeldOutputs,
} from "@kiji-kinetics/conversation/control/routes/held-output-requests";

import {
  decideOperation,
  pendingOperations,
} from "@kiji-kinetics/operations/page";
import { storedOperationFlow } from "@kiji-kinetics/tool-handlers/agent-tools/operation-flow";
import { OPERATION_REGISTRY } from "../operations";

/**
 * The readers of the stores of the decisions that wait for a person. The
 * Worker router gives this value to the route. Each reader uses the read
 * that the page of its store uses today.
 */
export function pendingDecisionSources(env: Env): PendingDecisionSources {
  return {
    governedActions: (authorized) =>
      readPendingGovernedActions(env, authorized),
    heldOutputs: (authorized) => pendingHeldOutputs(env, authorized),
    permissionRequests: pendingPermissionRequests,
    emailReviews: pendingEmailReviews,
    operations: (authorized) =>
      pendingOperations(OPERATION_REGISTRY, authorized),
  };
}

/**
 * The stores that record an answer, as the routes of each store did before
 * the one decide call. Each store keeps its checks, its receipt and its
 * effect.
 */
function pendingDecisionDeciders(env: Env): PendingDecisionDeciders {
  return {
    heldOutput: (proof, call) => decideHeldOutput(env, proof, call),
    permissionRequest: (proof, call) => decideAgentPermission(env, proof, call),
    commerceAction: (proof, call) => decideCommerceAction(env, proof, call),
    emailReview: (proof, call) => decideEmailReview(env, proof, call),
    operation: (proof, call) =>
      decideOperation(
        { registry: OPERATION_REGISTRY, flow: storedOperationFlow },
        env,
        proof,
        call,
      ),
  };
}

/** The one decide call, with the stores of this Worker. */
export function decidePendingDecisionWith(env: Env): DecidePendingDecision {
  return (proof, call) =>
    decidePendingDecision(pendingDecisionDeciders(env), proof, call);
}
