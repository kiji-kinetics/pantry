import { readOrganisationIdField } from "@kiji-kinetics/contracts/boundary";
import { listIntegrationAccounts } from "@kiji-kinetics/connections/data/integration-account";
import type { Env } from "@kiji-kinetics/kernel/env";
import {
  jsonResponse,
  methodNotAllowed,
  notFound,
  readJsonObject,
} from "@kiji-kinetics/kernel/http";
import {
  fieldErrorResponse,
  isAuthorizedOrganisationAdminRequest,
  isLocalDebugRequest,
  jsonBodyErrorResponse,
  resolveAdminOrganisationScope,
} from "@kiji-kinetics/control/worker/gateway/request-helpers";

export async function handleListIntegrationAccounts(
  request: Request,
  env: Env,
): Promise<Response> {
  if (request.method !== "POST") {
    return methodNotAllowed(["POST"]);
  }

  if (
    !isLocalDebugRequest(request) &&
    !isAuthorizedOrganisationAdminRequest(request, env)
  ) {
    return notFound();
  }

  const body = await readJsonObject(request);

  if (!body.ok) {
    return jsonBodyErrorResponse(body.error);
  }

  const organisationId = readOrganisationIdField(body.value);

  if (!organisationId.ok) {
    return fieldErrorResponse(organisationId.error);
  }

  const execution = await resolveAdminOrganisationScope(
    env,
    organisationId.value,
  );
  if (!execution.ok) return execution.error;

  const accounts = await listIntegrationAccounts({
    db: execution.value.database,
    organisationId: organisationId.value,
  });
  return jsonResponse({
    ok: true,
    organisationId: organisationId.value,
    accounts,
  });
}
