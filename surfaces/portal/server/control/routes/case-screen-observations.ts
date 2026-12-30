import { resolveCaseReference } from "@kiji-kinetics/authority/access-control/references";
import { readCaseScreenObservations } from "../../chat/case-screen-observations";
import type { ConversationScope } from "@kiji-kinetics/conversation/chat/store";
import type { Env } from "@kiji-kinetics/kernel/env";
import { OrganisationExecutionScope } from "@kiji-kinetics/tenancy/organisation-execution-scope";
import { controlError, controlJson } from "@kiji-kinetics/control/worker/http";

export async function handleCaseScreenObservationsRoute(
  request: Request,
  env: Env,
  scope: ConversationScope,
): Promise<Response> {
  const query = new URL(request.url).searchParams;
  const reference = query.get("case_ref");
  const revision = Number(query.get("revision"));
  if (
    reference === null ||
    !/^case_[a-f0-9]{32}$/.test(reference) ||
    !Number.isSafeInteger(revision) ||
    revision < 1
  )
    return controlError("case_screen_observations_invalid", 422);
  const caseId = await resolveCaseReference(
    { env, organisationId: scope.organisationId, now: Date.now() },
    reference,
    revision,
  );
  if (!caseId.ok)
    return controlError("case_screen_observations_unavailable", 404);
  const execution = await OrganisationExecutionScope.resolve(
    env,
    scope.organisationId,
  );
  if (!execution.ok)
    return controlError("case_screen_observations_unavailable", 503);
  const observations = await readCaseScreenObservations(
    execution.value.database,
    scope,
    caseId.value,
  );
  return controlJson({ ok: true, observations });
}
