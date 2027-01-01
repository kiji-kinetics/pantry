import type { Env } from "@kiji-kinetics/kernel/env";
import { parseIntegrationAccountId } from "@kiji-kinetics/kernel/ids";
import { readMailboxSetup } from "../../mail-inbox/mailbox-setup";
import { authorizeOrganisationRequest } from "@kiji-kinetics/control/worker/authorization";
import { controlError, controlJson } from "@kiji-kinetics/control/worker/http";

export async function handleAgentMailboxSetup(
  request: Request,
  env: Env,
  organisationIdRaw: string,
  integrationAccountIdRaw: string,
): Promise<Response> {
  if (request.method !== "GET") return controlError("method_not_allowed", 405);
  const authorized = await authorizeOrganisationRequest(
    request,
    env,
    organisationIdRaw,
    "admin",
    false,
  );
  if (!authorized.ok) return authorized.response;
  const accountId = parseIntegrationAccountId(integrationAccountIdRaw);
  if (!accountId.ok) return controlError("agent_mailbox_not_connected", 404);
  const setup = await readMailboxSetup({
    env,
    scope: authorized.executionScope,
    integrationAccountId: accountId.value,
    agent: null,
    now: Date.now(),
  });
  if (setup.ok) return controlJson({ ok: true, setup: setup.value.plan });
  return setup.error === "agent_mailbox_not_connected"
    ? controlError(setup.error, 404)
    : controlError("mailbox_setup_unavailable", 503);
}
