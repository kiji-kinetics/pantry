import { listIntegrationAccounts } from "@kiji-kinetics/connections/data/integration-account";
import { authorizeOrganisationRequest } from "@kiji-kinetics/control/worker/authorization";
import { controlError, controlJson } from "@kiji-kinetics/control/worker/http";
import type { Env } from "@kiji-kinetics/kernel/env";

export async function handleAccounts(
  request: Request,
  env: Env,
  organisationIdRaw: string,
): Promise<Response> {
  if (request.method !== "GET") {
    return controlError("method_not_allowed", 405);
  }
  const authorized = await authorizeOrganisationRequest(
    request,
    env,
    organisationIdRaw,
    "viewer",
    false,
  );
  if (!authorized.ok) {
    return authorized.response;
  }
  const accounts = await listIntegrationAccounts({
    db: authorized.executionScope.database,
    organisationId: authorized.organisationId,
  });
  return controlJson({ ok: true, accounts });
}
