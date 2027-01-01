import { readOrganisationInferenceSelection } from "@kiji-kinetics/agent/data/organisation-inference-selection";
import { authorizeOrganisationRequest } from "@kiji-kinetics/control/worker/authorization";
import { controlError, controlJson } from "@kiji-kinetics/control/worker/http";
import { organisationPath } from "@kiji-kinetics/control/worker/path-match";
import type { Env } from "@kiji-kinetics/kernel/env";

export type SlackReasoningEffortRoute = Readonly<{ organisationIdRaw: string }>;

export function matchSlackReasoningEffortRoute(
  pathname: string,
): SlackReasoningEffortRoute | null {
  const organisationIdRaw = organisationPath(
    pathname,
    "inference/slack-reasoning-effort",
  );
  return organisationIdRaw === null ? null : { organisationIdRaw };
}

export async function handleOrganisationSlackReasoningEffort(
  request: Request,
  env: Env,
  organisationIdRaw: string,
): Promise<Response> {
  if (request.method !== "GET") return controlError("method_not_allowed", 405);
  const authorized = await authorizeOrganisationRequest(
    request,
    env,
    organisationIdRaw,
    "viewer",
    false,
  );
  if (!authorized.ok) return authorized.response;
  const selection = await readOrganisationInferenceSelection({
    db: authorized.executionScope.database,
    organisationId: authorized.organisationId,
  });
  return selection === null
    ? controlError("organisation_not_found", 404)
    : controlJson({ ok: true, effort: selection.slackReasoningEffort });
}
