import {
  parseMailOrganizationCommand,
  parseMailClassificationSelection,
} from "@kiji-kinetics/control-api";
import {
  authorizeOrganisationRequest,
  memberControlAuthority,
} from "@kiji-kinetics/control/worker/authorization";
import { controlError, controlJson, readBoundedJsonRecord } from "@kiji-kinetics/control/worker/http";
import { authorizeMailSource } from "@kiji-kinetics/area-inbox-contract/server/mail-source-authorization";
import { resolveActiveConnectorActor } from "@kiji-kinetics/actor-runtime/actors/actor-router";
import { gmailConnectorId } from "@kiji-kinetics/area-inbox-contract/server/connector-ids";
import {
  parseIntegrationAccountId,
  parseOrganisationId,
  type OrganisationId,
  type IntegrationAccountId,
} from "@kiji-kinetics/kernel/ids";
import type { Env } from "@kiji-kinetics/kernel/env";
export type MailOrganizationRoute = Readonly<{
  kind: "mailOrganization";
  organisationId: OrganisationId;
  integrationAccountId: IntegrationAccountId;
}>;
export function matchMailOrganizationRoute(
  pathname: string,
): MailOrganizationRoute | null {
  const match =
    /^\/v1\/control\/organisations\/([^/]+)\/mail-inbox\/([^/]+)\/organization$/.exec(
      pathname,
    );
  if (match === null) return null;
  const organisationId = parseOrganisationId(match[1] ?? "");
  const accountId = parseIntegrationAccountId(match[2] ?? "");
  return organisationId.ok && accountId.ok
    ? {
        kind: "mailOrganization",
        organisationId: organisationId.value,
        integrationAccountId: accountId.value,
      }
    : null;
}
export async function handleMailOrganizationRoute(
  request: Request,
  env: Env,
  route: MailOrganizationRoute,
): Promise<Response> {
  if (request.method !== "GET" && request.method !== "POST")
    return controlError("method_not_allowed", 405);
  const authorized = await authorizeOrganisationRequest(
    request,
    env,
    route.organisationId,
    request.method === "GET" ? "viewer" : "admin",
    request.method === "POST",
  );
  if (!authorized.ok) return authorized.response;
  try {
    const authority = await memberControlAuthority(authorized);
    if (
      authority === null ||
      (await authorizeMailSource(
        env,
        authority,
        route.integrationAccountId,
      )) === null
    )
      return controlError("mail_inbox_not_found", 404);
    const connectorId = gmailConnectorId(route.integrationAccountId);
    if (!connectorId.ok) return controlError("mail_inbox_not_found", 404);
    const connector = await resolveActiveConnectorActor({
      env: env,
      namespace: env.CONNECTOR,
      organisationId: route.organisationId,
      connectorId: connectorId.value,
      now: Date.now(),
    });
    if (!connector.ok)
      return controlError("mail_organization_unavailable", 503);
    const input = {
      identity: {
        organisationId: route.organisationId,
        connectorId: connectorId.value,
      },
      integrationAccountId: route.integrationAccountId,
      authority,
    };
    let result;
    if (request.method === "GET") {
      const messageIds = parseMailClassificationSelection(
        new URL(request.url).searchParams.getAll("messageId"),
      );
      if (messageIds === null)
        return controlError("mail_classification_selection_invalid", 422);
      result = await connector.value.readMailOrganization({
        ...input,
        messageIds,
      });
    } else {
      const command = parseMailOrganizationCommand(
        await readBoundedJsonRecord(request, 16_384),
      );
      // A pause, a resume and a correction are operations
      // (`operations/mail-rules.ts`). This route keeps the publication, its
      // preview and the request to sort chosen mail.
      if (
        command === null ||
        command.kind === "pause" ||
        command.kind === "resume" ||
        command.kind === "correct"
      )
        return controlError("mail_rules_invalid", 422);
      result = await connector.value.manageMailOrganization({
        ...input,
        command,
      });
    }
    const live = await authorizeOrganisationRequest(
      request,
      env,
      route.organisationId,
      "viewer",
      false,
    );
    if (!live.ok) return controlError("mail_inbox_not_found", 404);
    const currentAuthority = await memberControlAuthority(live);
    if (
      currentAuthority === null ||
      (await authorizeMailSource(
        env,
        currentAuthority,
        route.integrationAccountId,
      )) === null
    )
      return controlError("mail_inbox_not_found", 404);
    if (result.ok) return controlJson(result.value);
    return controlError(
      result.error.code,
      result.error.code === "mail_inbox_not_found" ? 404 : 409,
    );
  } catch {
    return controlError("mail_organization_unavailable", 503);
  }
}
