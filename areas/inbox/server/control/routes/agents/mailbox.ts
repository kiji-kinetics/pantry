import { runtimeFetch } from "@kiji-kinetics/kernel/runtime-fetch";
import type { Env } from "@kiji-kinetics/kernel/env";
import {
  authorizeCredentialRevocation,
  recordCredentialRevocationMutation,
} from "@kiji-kinetics/area-integrations-contract/server/credential-lifecycle";
import {
  publishMailboxIngressPolicy,
  readEmailMailboxAccount,
} from "../../../data/email-mailbox";
import { revokeCredential } from "@kiji-kinetics/authority/credential-vault/index";
import { resolveCredentialRevocationSecret } from "@kiji-kinetics/authority/credential-vault/credential-revocation-resolution";
import { revokeGoogleOAuthToken } from "@kiji-kinetics/area-integrations-contract/server/google-oauth-revocation";
import { parseIntegrationAccountId } from "@kiji-kinetics/kernel/ids";
import { activateRevocationPolicy } from "@kiji-kinetics/control/worker/credential-revocation-policy";
import {
  admitUserMutation,
  controlMutationIdentity,
} from "@kiji-kinetics/control/worker/admission/control-mutation";
import { authorizeOrganisationRequest } from "@kiji-kinetics/control/worker/authorization";
import { controlError, controlJson } from "@kiji-kinetics/control/worker/http";
import { agentMailboxConnector } from "../../../mail-inbox/agent-mailbox-connector";
import { readChannelRevoke } from "./channel-revoke";
import {
  agentMailboxWire,
  readAgentMailboxState,
} from "../../../mail-inbox/agent-mailbox-projection";
import { withdrawGmailModelConsentsWhenNoMailboxIsOn } from "../../../mail-inbox/gmail-inference-eligibility";

export async function handleAgentMailbox(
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
    "viewer",
    false,
  );
  if (!authorized.ok) return authorized.response;
  const accountId = parseIntegrationAccountId(integrationAccountIdRaw);
  if (!accountId.ok) return controlError("agent_mailbox_not_connected", 404);
  const mailbox = await readAgentMailboxState(
    env,
    authorized.executionScope,
    accountId.value,
  );
  return mailbox === null
    ? controlError("agent_mailbox_not_connected", 404)
    : controlJson({ ok: true, mailbox: agentMailboxWire(mailbox) });
}

export async function handleAgentMailboxRevoke(
  request: Request,
  env: Env,
  organisationIdRaw: string,
  integrationAccountIdRaw: string,
): Promise<Response> {
  const revoke = await readChannelRevoke(
    request,
    () =>
      authorizeOrganisationRequest(
        request,
        env,
        organisationIdRaw,
        "admin",
        true,
      ),
    integrationAccountIdRaw,
    {
      missing: "agent_mailbox_not_connected",
      invalid: "agent_mailbox_request_invalid",
    },
  );
  if (revoke instanceof Response) return revoke;
  const { authorized, accountId, body } = revoke;
  const admitted = await admitUserMutation({
    request,
    env,
    authorized,
    body,
    boundary: "configuration_versioned",
    user: "after_replay",
    route: `/v1/control/organisations/${authorized.organisationId}/agent-mailboxes/${accountId}/revoke`,
    operation: "agent_mailbox.revoke",
  });
  if (admitted instanceof Response) return admitted;
  const { boundary, scope, user: identity } = admitted;
  const mailbox = await readEmailMailboxAccount({
    db: authorized.executionScope.database,
    organisationId: authorized.organisationId,
    integrationAccountId: accountId,
  });
  if (!mailbox.ok) return controlError("agent_mailbox_not_connected", 404);
  const now = Date.now();
  if (Object.keys(body).length > 0) {
    return controlError("agent_mailbox_request_invalid", 422);
  }
  const authorization = await authorizeCredentialRevocation({
    db: authorized.executionScope.database,
    organisationId: authorized.organisationId,
    integrationAccountId: accountId,
    replacementIntegrationAccountId: null,
    expectedConfigurationVersion: boundary.expectedConfigurationVersion,
  });
  if (!authorization.ok) {
    const status =
      authorization.error.code === "integration_account_not_found" ||
      authorization.error.code === "provider_connection_not_found"
        ? 404
        : authorization.error.code === "configuration_version_conflict" ||
            authorization.error.code === "credential_already_revoked"
          ? 409
          : 422;
    return controlError(authorization.error.code, status);
  }
  const connector = await agentMailboxConnector(
    env,
    authorized.organisationId,
    accountId,
  );
  if (!connector.ok)
    return controlError("agent_mailbox_connector_unavailable", 502);
  const revoked = await connector.value.stub.revokeEmailMailbox({
    identity: connector.value.identity,
    kind: "erase",
    integrationAccountId: accountId,
    now,
  });
  if (!revoked.ok) return controlError("agent_mailbox_revoke_failed", 502);
  const credential = await resolveCredentialRevocationSecret({
    db: authorized.executionScope.database,
    keys: env,
    organisationId: authorized.organisationId,
    integrationAccountId: accountId,
    provider: "gmail",
    environment: authorization.value.account.environment,
    providerAccountId: authorization.value.account.providerAccountId,
    providerConnectionId: authorization.value.connection.providerConnectionId,
    handle: authorization.value.handle,
  });
  const providerGrant =
    credential.ok && credential.value.kind === "oauth_tokens"
      ? await revokeGoogleOAuthToken(
          credential.value.refreshToken,
          runtimeFetch,
        )
      : {
          kind: "permanent_failure" as const,
          reason: "provider_cleanup_credential_missing" as const,
          instruction: "revoke_gmail_access_in_google" as const,
        };
  await publishMailboxIngressPolicy({
    db: authorized.executionScope.database,
    organisationId: authorized.organisationId,
    integrationAccountId: accountId,
    environment: mailbox.value.environment,
    request: { kind: "disabled_by_operator" },
    publishedBy: authorized.authenticated.session.userId,
    now,
  });
  await withdrawGmailModelConsentsWhenNoMailboxIsOn({
    db: authorized.executionScope.database,
    organisationId: authorized.organisationId,
    now,
  });
  const committed = await revokeCredential({
    db: authorized.executionScope.database,
    organisationId: authorized.organisationId,
    handle: authorization.value.handle,
    now,
  });
  if (committed.state === "committed") {
    const activation = await activateRevocationPolicy(
      env,
      authorized.executionScope,
      committed,
      Date.now(),
    );
    if (!activation.ok)
      return controlError("credential_revocation_policy_pending", 503);
  }
  const unresolved = revoked.value.disposals.filter(
    (disposal) => disposal.kind !== "deleted",
  );
  const revocationBody = {
    ok: true,
    watch_stopped: revoked.value.watchStopped,
    credential_revoked: committed.state === "committed",
    inbox_erased: true,
    provider_grant_revoked: providerGrant.kind === "removed",
    provider_cleanup_needed: providerGrant.kind !== "removed",
    drafts_deleted: revoked.value.disposals.length - unresolved.length,
    cleanup_needed: unresolved.map((disposal) => ({
      proposal_id: disposal.proposalId,
      version: disposal.version,
      state: disposal.kind,
    })),
  };
  await recordCredentialRevocationMutation({
    db: authorized.executionScope.database,
    organisationId: authorized.organisationId,
    authorization: authorization.value,
    mutation: {
      boundary,
      scope,
      identity: await controlMutationIdentity(request, identity, now),
    },
    actorUserId: identity.userId,
    receiptBody: {
      receipt_id: `agent-mailbox-revocation:${authorized.organisationId}`,
      organisation_id: authorized.organisationId,
      integration_account_id: accountId,
    },
    now,
  });
  return controlJson(revocationBody);
}
