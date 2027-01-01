import type {
  authorizeOrganisationRequest,
  AuthorizedOrganisationRequest,
} from "@kiji-kinetics/control/worker/authorization";
import {
  controlError,
  readJsonRecord,
  type JsonRecord,
} from "@kiji-kinetics/control/worker/http";
import {
  parseIntegrationAccountId,
  type IntegrationAccountId,
} from "@kiji-kinetics/kernel/ids";

type ChannelRevoke = Readonly<{
  authorized: AuthorizedOrganisationRequest;
  accountId: IntegrationAccountId;
  body: JsonRecord;
}>;

export async function readChannelRevoke(
  request: Request,
  authorize: () => ReturnType<typeof authorizeOrganisationRequest>,
  integrationAccountIdRaw: string,
  errors: Readonly<{ missing: string; invalid: string }>,
): Promise<ChannelRevoke | Response> {
  if (request.method !== "POST") return controlError("method_not_allowed", 405);
  const authorized = await authorize();
  if (!authorized.ok) return authorized.response;
  const accountId = parseIntegrationAccountId(integrationAccountIdRaw);
  if (!accountId.ok) return controlError(errors.missing, 404);
  const body = await readJsonRecord(request);
  return body.ok
    ? { authorized, accountId: accountId.value, body: body.value }
    : controlError(errors.invalid, 422);
}
