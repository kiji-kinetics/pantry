import { runtimeFetch } from "@kiji-kinetics/kernel/runtime-fetch";
import type { Env } from "@kiji-kinetics/kernel/env";
import { resolveActiveSlackOrganisationCredential } from "@kiji-kinetics/authority/credential-vault/index";
import {
  prepareControlMutationReceipt,
  readControlMutationReplay,
  prepareControlMutationReceiptCompletion,
} from "@kiji-kinetics/tenancy/data/control-mutation";
import {
  parseSlackInstallationId,
  parseWorkspaceId,
} from "@kiji-kinetics/kernel/ids";
import { configuredValue } from "@kiji-kinetics/connections/provider-adapters/authorization";
import { uninstallSlackApplication } from "../../../provider-adapters/slack";
import {
  controlMutationIdentity,
  controlMutationScope,
  parseMutationBoundary,
  resolveMutationUser,
} from "@kiji-kinetics/control/worker/admission/control-mutation";
import { authorizeOrganisationRequest } from "@kiji-kinetics/control/worker/authorization";
import {
  controlError,
  controlJson,
  readJsonRecord,
} from "@kiji-kinetics/control/worker/http";
import {
  userMayDisconnectSlackInstallation,
  disconnectSlackInstallation,
  listSlackOrganisationRouting,
} from "@kiji-kinetics/authority/slack/installation-store";
import { resolveConfiguredSlackInstallationIdentity } from "@kiji-kinetics/connections/slack/installation-identity";
import { isRecord } from "@kiji-kinetics/std";
import { prepareSlackInstallationDisconnectAuditEvent } from "@kiji-kinetics/authority/data/slack-installation-records";
import { findSlackInstallationRouting } from "../../../slack/channel-baseline-grant";

export async function handleSlackRouting(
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
  if (!authorized.ok) return authorized.response;
  const connections = await listSlackOrganisationRouting(
    env.DB,
    authorized.organisationId,
  );
  return controlJson({ ok: true, connections });
}

export async function handleDisconnectSlackInstallation(
  request: Request,
  env: Env,
  organisationIdRaw: string,
  installationIdRaw: string,
): Promise<Response> {
  if (request.method !== "POST") {
    return controlError("method_not_allowed", 405);
  }
  const authorized = await authorizeOrganisationRequest(
    request,
    env,
    organisationIdRaw,
    "admin",
    true,
  );
  if (!authorized.ok) return authorized.response;
  const installationId = parseSlackInstallationId(installationIdRaw);
  if (!installationId.ok) {
    return controlError("slack_installation_not_found", 404);
  }
  const body = await readJsonRecord(request);
  if (!body.ok || Object.keys(body.value).length !== 0) {
    return controlError("slack_installation_disconnect_request_invalid", 422);
  }
  const boundary = await parseMutationBoundary(
    request,
    body.value,
    "unversioned",
  );
  if (boundary instanceof Response) return boundary;
  const identity = await resolveMutationUser(
    env,
    authorized.authenticated.session.userId,
  );
  if (identity instanceof Response) return identity;
  const scope = controlMutationScope(
    authorized,
    `/v1/control/organisations/${authorized.organisationId}/slack-routing/installations/${installationId.value}/disconnect`,
    "slack.installation.disconnect",
  );
  const replay = await readControlMutationReplay({
    db: env.DB,
    scope,
    boundary,
  });
  if (replay.kind === "conflict") {
    return controlError("idempotency_key_conflict", 409);
  }
  if (replay.kind === "replay" && replay.receipt.responseStatus !== 202) {
    return controlJson(
      replay.receipt.responseBody,
      replay.receipt.responseStatus,
    );
  }
  const now = Date.now();
  const proposedIdentity = await controlMutationIdentity(
    request,
    identity,
    now,
  );
  let cleanupReceiptId: string;
  let cleanupAuditEventId: string;
  let disconnectedAt: number;
  if (replay.kind === "replay") {
    const pending = replay.receipt.responseBody;
    if (
      !isRecord(pending) ||
      pending.kind !== "provider_removed" ||
      pending.installationId !== installationId.value ||
      typeof pending.receiptId !== "string" ||
      typeof pending.auditEventId !== "string" ||
      typeof pending.disconnectedAt !== "number" ||
      !Number.isSafeInteger(pending.disconnectedAt)
    ) {
      return controlError("slack_installation_disconnect_receipt_invalid", 409);
    }
    cleanupReceiptId = pending.receiptId;
    cleanupAuditEventId = pending.auditEventId;
    disconnectedAt = pending.disconnectedAt;
  } else {
    const permitted = await userMayDisconnectSlackInstallation(env, {
      userId: identity.userId,
      installationId: installationId.value,
    });
    if (!permitted) {
      return controlError(
        "slack_installation_disconnect_authority_missing",
        403,
      );
    }
    const routing = await listSlackOrganisationRouting(
      env.DB,
      authorized.organisationId,
    );
    const connection = findSlackInstallationRouting(
      routing,
      installationId.value,
    );
    const installationIdentity = resolveConfiguredSlackInstallationIdentity({
      deploymentProfile: env.PANTRY_DEPLOYMENT_PROFILE,
      appId: env.SLACK_APP_ID,
    });
    const workspaceId =
      connection === null ? null : parseWorkspaceId(connection.workspaceId);
    if (
      connection === null ||
      !installationIdentity.ok ||
      workspaceId === null ||
      !workspaceId.ok
    ) {
      return controlError("slack_installation_not_found", 404);
    }
    const credential = await resolveActiveSlackOrganisationCredential({
      env,
      keys: env,
      installationIdentity: installationIdentity.value,
      organisationId: authorized.organisationId,
      integrationAccountId: connection.integrationAccountId,
      workspaceId: workspaceId.value,
    });
    const clientId = configuredValue(env.SLACK_CLIENT_ID);
    const clientSecret = configuredValue(env.SLACK_CLIENT_SECRET);
    if (
      !credential.ok ||
      credential.value.kind !== "bearer" ||
      clientId === null ||
      clientSecret === null
    ) {
      return controlError("provider_cleanup_credential_unavailable", 409);
    }
    const uninstalled = await uninstallSlackApplication({
      fetcher: runtimeFetch,
      token: credential.value.value,
      clientId,
      clientSecret,
    });
    if (uninstalled.kind !== "removed") {
      return controlError(
        uninstalled.reason,
        uninstalled.kind === "retryable_failure" ? 503 : 409,
      );
    }
    cleanupReceiptId = proposedIdentity.receiptId;
    cleanupAuditEventId = proposedIdentity.auditEventId;
    disconnectedAt = now;
    await prepareControlMutationReceipt(env.DB, {
      scope,
      boundary,
      identity: proposedIdentity,
      responseStatus: 202,
      responseBody: {
        kind: "provider_removed",
        installationId: installationId.value,
        receiptId: cleanupReceiptId,
        auditEventId: cleanupAuditEventId,
        disconnectedAt,
      },
    }).run();
  }
  const disconnected = await disconnectSlackInstallation({
    env,
    installationId: installationId.value,
    disconnectedAt,
  });
  if (!disconnected.ok) return controlError(disconnected.error.code, 409);
  const responseBody = {
    kind: "success",
    installationId: installationId.value,
    disconnectedConnectionCount: disconnected.value.disconnectedConnectionCount,
    receipt: { receiptId: cleanupReceiptId },
  };
  await env.DB.batch([
    prepareControlMutationReceiptCompletion(env.DB, {
      receiptId: cleanupReceiptId,
      requestHash: boundary.requestHash,
      responseBody,
    }),
    prepareSlackInstallationDisconnectAuditEvent(env.DB, {
      auditEventId: cleanupAuditEventId,
      installationId: installationId.value,
      actorUserId: identity.userId,
      receiptId: cleanupReceiptId,
      occurredAt: now,
    }),
  ]);
  return controlJson(responseBody);
}
