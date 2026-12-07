import type { Env } from "@kiji-kinetics/kernel/env";
import { revokeCredential } from "@kiji-kinetics/authority/credential-vault/index";
import {
  authorizeCredentialRevocation,
  listCredentialInventory,
  recordCredentialRevocationMutation,
} from "@kiji-kinetics/area-integrations-contract/server/credential-lifecycle";
import {
  admitUserMutation,
  controlMutationIdentity,
  projectionReplay,
  projectionResponse,
} from "@kiji-kinetics/control/worker/admission/control-mutation";
import { authorizeOrganisationRequest } from "@kiji-kinetics/control/worker/authorization";
import {
  controlError,
  controlJson,
  readJsonRecord,
} from "@kiji-kinetics/control/worker/http";
import { activateRevocationPolicy } from "@kiji-kinetics/control/worker/credential-revocation-policy";
import { connectionParts } from "../../../contract/connection-parts";
import {
  authorizeAccountRequest,
  parseReplacementAccountId,
} from "./account-request";

export async function handleCredentialInventory(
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
    "admin",
    false,
  );
  if (!authorized.ok) {
    return authorized.response;
  }
  const inventory = await listCredentialInventory({
    db: authorized.executionScope.database,
    organisationId: authorized.organisationId,
  });
  if (!inventory.ok) {
    return controlError(inventory.error.code, 500);
  }
  return controlJson({
    kind: "success",
    schema_version: "pantry.credential-inventory.v1",
    inventory: inventory.value,
  });
}

export async function handleRevokeAccountCredential(
  request: Request,
  env: Env,
  organisationIdRaw: string,
  integrationAccountIdRaw: string,
): Promise<Response> {
  const target = await authorizeAccountRequest(
    request,
    env,
    organisationIdRaw,
    integrationAccountIdRaw,
    "POST",
    "admin",
  );
  if (target instanceof Response) return target;
  const { authorized, integrationAccountId } = target;
  const body = await readJsonRecord(request);
  if (!body.ok) {
    return controlError("revoke_credential_request_invalid", 422);
  }
  const replacement = parseReplacementAccountId(
    body.value.replacementIntegrationAccountId,
  );
  if (replacement === undefined) {
    return controlError("default_account_replacement_invalid", 422);
  }
  const admitted = await admitUserMutation({
    request,
    env,
    authorized,
    body: body.value,
    boundary: "configuration_versioned",
    user: "before_replay",
    route: `/v1/control/organisations/${authorized.organisationId}/accounts/${integrationAccountId}/revoke-credential`,
    operation: "provider.credential.revoke",
    replay: projectionReplay(authorized),
  });
  if (admitted instanceof Response) return admitted;
  const now = Date.now();
  const teardown = await connectionParts
    .use()
    .mailbox.tearDownAgentMailboxForRemoval(
      env,
      authorized.executionScope,
      integrationAccountId,
      "erase",
    );
  if (teardown.kind === "connector_unavailable") {
    return controlError("email_teardown_unavailable", 503);
  }
  const authorization = await authorizeCredentialRevocation({
    db: authorized.executionScope.database,
    organisationId: authorized.organisationId,
    integrationAccountId,
    replacementIntegrationAccountId: replacement,
    expectedConfigurationVersion:
      admitted.boundary.expectedConfigurationVersion,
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
    if (!activation.ok) {
      return controlError("credential_revocation_policy_pending", 503);
    }
  }
  await recordCredentialRevocationMutation({
    db: authorized.executionScope.database,
    organisationId: authorized.organisationId,
    authorization: authorization.value,
    mutation: {
      boundary: admitted.boundary,
      scope: admitted.scope,
      identity: await controlMutationIdentity(request, admitted.user, now),
    },
    actorUserId: admitted.user.userId,
    receiptBody: {
      receipt_id: `credential-revocation:${authorized.organisationId}`,
      organisation_id: authorized.organisationId,
      integration_account_id: integrationAccountId,
    },
    now,
  });
  return projectionResponse(
    authorized,
    "credential revocation projection is missing",
    {
      revocation: {
        revocation_id: committed.revocationId,
        state: committed.state,
        credential_generation_count: committed.credentialGenerationCount,
        vault_secret_count: committed.vaultSecretCount,
        started_at: committed.startedAt,
        committed_at: committed.committedAt,
      },
    },
  );
}
