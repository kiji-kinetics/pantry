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
  operationSignInSubject,
  pendingOperations,
  sharedScreenOperations,
} from "@kiji-kinetics/operations/page";
import { commerceSignInSubject } from "@kiji-kinetics/area-commerce/server/control/commerce-sign-in-subject";
import type { ReadSignInSubject } from "@kiji-kinetics/control/worker/strong-sign-in";

export function pendingDecisionSources(env: Env): PendingDecisionSources {
  return {
    governedActions: (authorized) =>
      readPendingGovernedActions(env, authorized),
    heldOutputs: (authorized) => pendingHeldOutputs(env, authorized),
    permissionRequests: pendingPermissionRequests,
    emailReviews: pendingEmailReviews,
    operations: pendingOperations,
    sharedScreen: sharedScreenOperations,
  };
}

function pendingDecisionDeciders(env: Env): PendingDecisionDeciders {
  return {
    heldOutput: (proof, call) => decideHeldOutput(env, proof, call),
    permissionRequest: (proof, call) => decideAgentPermission(env, proof, call),
    commerceAction: (proof, call) => decideCommerceAction(env, proof, call),
    emailReview: (proof, call) => decideEmailReview(env, proof, call),
    operation: (proof, call) => decideOperation(env, proof, call),
  };
}

export function decidePendingDecisionWith(env: Env): DecidePendingDecision {
  return (proof, call) =>
    decidePendingDecision(pendingDecisionDeciders(env), proof, call);
}

export function signInSubjectWith(env: Env): ReadSignInSubject {
  return (authorized, id, now) =>
    id.startsWith("dec_")
      ? operationSignInSubject(authorized, id, now)
      : commerceSignInSubject(env, authorized.organisationId, id, now);
}
