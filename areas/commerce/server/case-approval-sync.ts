import { errorMessage } from "@kiji-kinetics/std";

import { resolveActiveCaseActor } from "@kiji-kinetics/actor-runtime/actors/actor-router";
import type { Env } from "@kiji-kinetics/kernel/env";
import {
  newRequestId,
  type CaseId,
  type OrganisationId,
} from "@kiji-kinetics/kernel/ids";
import { traceWarn } from "@kiji-kinetics/kernel/observability";

export async function syncCaseApprovalWait(
  env: Env,
  input: Readonly<{
    organisationId: OrganisationId;
    caseId: CaseId;
    actionNonce: string;
    now: number;
  }>,
): Promise<boolean> {
  try {
    const caseActor = await resolveActiveCaseActor({
      env,
      namespace: env.CASE,
      organisationId: input.organisationId,
      caseId: input.caseId,
      now: input.now,
    });
    if (!caseActor.ok) return false;
    const synced = await caseActor.value.syncCommerceApprovalWait({
      caseId: input.caseId,
      actionNonce: input.actionNonce,
    });
    return synced.ok;
  } catch (error) {
    traceWarn("commerce.case_approval_sync_failed", {
      requestId: newRequestId(),
      organisation_id: input.organisationId,
      case_id: input.caseId,
      error: errorMessage(error).slice(0, 500),
    });
    return false;
  }
}
