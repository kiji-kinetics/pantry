import type { ControlRole } from "@kiji-kinetics/tenancy/data/control-plane";
import type { Env } from "@kiji-kinetics/kernel/env";
import {
  parseIntegrationAccountId,
  type IntegrationAccountId,
} from "@kiji-kinetics/kernel/ids";
import {
  authorizeOrganisationRequest,
  type AuthorizedOrganisationRequest,
} from "@kiji-kinetics/control/worker/authorization";
import { controlError } from "@kiji-kinetics/control/worker/http";

export async function authorizeAccountRequest(
  request: Request,
  env: Env,
  organisationIdRaw: string,
  integrationAccountIdRaw: string,
  method: "GET" | "POST" | "DELETE",
  role: ControlRole,
): Promise<
  | Readonly<{
      authorized: AuthorizedOrganisationRequest;
      integrationAccountId: IntegrationAccountId;
    }>
  | Response
> {
  if (request.method !== method) {
    return controlError("method_not_allowed", 405);
  }
  const authorized = await authorizeOrganisationRequest(
    request,
    env,
    organisationIdRaw,
    role,
    method !== "GET",
  );
  if (!authorized.ok) return authorized.response;
  const integrationAccountId = parseIntegrationAccountId(
    integrationAccountIdRaw,
  );
  if (!integrationAccountId.ok) {
    return controlError("integration_account_not_found", 404);
  }
  return { authorized, integrationAccountId: integrationAccountId.value };
}

export function parseReplacementAccountId(
  raw: unknown,
): IntegrationAccountId | null | undefined {
  if (raw === undefined || raw === null) return null;
  if (typeof raw !== "string") return undefined;
  const parsed = parseIntegrationAccountId(raw);
  return parsed.ok ? parsed.value : undefined;
}
