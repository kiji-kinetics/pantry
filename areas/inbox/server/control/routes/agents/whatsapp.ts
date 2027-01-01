import { runtimeFetch } from "@kiji-kinetics/kernel/runtime-fetch";
import { recordCommerceMutationReceipt } from "@kiji-kinetics/control/worker/mutation-receipt";
import {
  authorizeOrganisationRequest,
  memberControlAuthority,
  type AuthorizedOrganisationRequest,
} from "@kiji-kinetics/control/worker/authorization";
import {
  controlError,
  controlJson,
  noStoreJson,
  readJsonRecord,
  type JsonRecord,
} from "@kiji-kinetics/control/worker/http";
import { admitUserMutation } from "@kiji-kinetics/control/worker/admission/control-mutation";
import {
  listWhatsAppReplyProposalProjections,
  projectWhatsAppReplyProposal,
  readWhatsAppCaseConversationWindowByCaseId,
  readWhatsAppPhoneNumberAccount,
  readWhatsAppReplyProposalProjection,
  revokeWhatsAppConnection,
  type WhatsAppIngressPolicy,
  type WhatsAppPhoneNumber,
} from "../../../data/whatsapp";
import type { WhatsAppSettings } from "@kiji-kinetics/control-api";
import type { Env } from "@kiji-kinetics/kernel/env";
import { permissionRequiredResponse } from "@kiji-kinetics/control/worker/permission-required";
import { whatsappConnector } from "../../../mail-inbox/agent-mailbox-connector";
import { listWhatsAppAccountSettings } from "../../../whatsapp/accounts";
import { readChannelRevoke } from "./channel-revoke";
import {
  authorizeWhatsAppSupportRead,
  whatsappSupportReadPermission,
} from "../../../whatsapp/read-authorization";
import { parseIntegrationAccountId, type IntegrationAccountId } from "@kiji-kinetics/kernel/ids";
import { resolveWhatsAppApplicationConfiguration } from "@kiji-kinetics/connections/whatsapp/application";
import { resolveWhatsAppOrganisationCredential } from "../../../whatsapp/credential";
import { unsubscribeWhatsAppApp } from "@kiji-kinetics/connections/whatsapp/graph";
import { hasExactKeys, isPositiveInteger, isRecord } from "@kiji-kinetics/std";

const WHATSAPP_MAX_REPLY_CHARS = 4_000;
const WHATSAPP_QUEUE_LIMIT = 50;
const WHATSAPP_HUMAN_REPLY_TTL_MS = 60 * 60_000;

export type WhatsAppReplyAction = "approve" | "reject" | "edit" | "resolve";

export type WhatsAppCaseAction = "human-reply";

export function isWhatsAppReplyAction(
  raw: string | undefined,
): raw is WhatsAppReplyAction {
  return (
    raw === "approve" || raw === "reject" || raw === "edit" || raw === "resolve"
  );
}

export function isWhatsAppCaseAction(
  raw: string | undefined,
): raw is WhatsAppCaseAction {
  return (
    raw === "human-reply"
  );
}

function projectAccount(
  account: WhatsAppPhoneNumber,
  policy: WhatsAppIngressPolicy,
  settings: WhatsAppSettings,
  binding: {
    readonly supportBindingId: string;
    readonly currentRevision: number;
    readonly installationId: string;
  } | null,
  runtime: unknown,
): JsonRecord {
  return {
    integration_account_id: account.integrationAccountId,
    provider_connection_id: account.providerConnectionId,
    business_portfolio_id: account.businessPortfolioId,
    waba_id: account.wabaId,
    phone_number_id: account.phoneNumberId,
    display_phone_number: account.displayPhoneNumber,
    verified_name: account.verifiedName,
    provider_health: account.providerHealth,
    selected_at: account.selectedAt,
    policy:
      policy.kind === "disabled_by_default"
        ? { kind: policy.kind }
        : { kind: policy.kind, policyVersion: policy.policyVersion },
    settings: {
      maxActiveCases: settings.maxActiveCases,
      maxMessagesPerHour: settings.maxMessagesPerHour,
      dailyAgentTokenBudget: settings.dailyAgentTokenBudget,
      maxMessageBytes: settings.maxMessageBytes,
      maxActiveCaseMessages: settings.maxActiveCaseMessages,
      maxActiveCaseBytes: settings.maxActiveCaseBytes,
      debounceSeconds: settings.debounceSeconds,
      relevantMessageTopics: settings.relevantMessageTopics,
      automaticAcknowledgementText: settings.automaticAcknowledgementText,
      agentMode: settings.agentMode,
      alwaysWaitTopics: settings.alwaysWaitTopics,
    },
    binding:
      binding === null
        ? null
        : {
            support_binding_id: binding.supportBindingId,
            current_revision: binding.currentRevision,
            installation_id: binding.installationId,
          },
    runtime,
  };
}

export async function handleWhatsAppAccounts(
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
  const projected: JsonRecord[] = [];
  for (const {
    account,
    policy,
    settings,
    binding,
    runtime,
  } of await listWhatsAppAccountSettings(env, authorized.executionScope)) {
    projected.push(
      projectAccount(
        account,
        policy,
        settings,
        binding,
        runtime.kind === "read" ? runtime.status : null,
      ),
    );
  }
  const application = resolveWhatsAppApplicationConfiguration(env);
  return controlJson({
    ok: true,
    application_configured: application.ok,
    accounts: projected,
  });
}

export async function handleWhatsAppAccountRevoke(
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
      missing: "whatsapp_account_not_connected",
      invalid: "whatsapp_request_invalid",
    },
  );
  if (revoke instanceof Response) return revoke;
  const { authorized, accountId, body } = revoke;
  const admitted = await admitUserMutation({
    request,
    env,
    authorized,
    body,
    boundary: "unversioned",
    user: "after_replay",
    route: `/v1/control/organisations/${authorized.organisationId}/whatsapp-accounts/${accountId}/revoke`,
    operation: "whatsapp_account.revoke",
  });
  if (admitted instanceof Response) return admitted;
  const { boundary, scope, user: identity } = admitted;
  const account = await readWhatsAppPhoneNumberAccount({
    db: authorized.executionScope.database,
    organisationId: authorized.organisationId,
    integrationAccountId: accountId,
  });
  if (!account.ok) return controlError("whatsapp_account_not_connected", 404);
  const now = Date.now();
  const outcome = await revokeWhatsAppAccess({
    env,
    authorized,
    account: account.value,
    accountId,
    body,
    now,
  });
  if (!outcome.ok) return outcome.error;
  const recordedMutationReceipt = await recordCommerceMutationReceipt({

    authorized,
    identity,
    scope,
    boundary,
    request,
    responseBody: outcome.value,
    now,
  });
  if (!recordedMutationReceipt.ok) return controlError(recordedMutationReceipt.error.code, 409);
  return controlJson(outcome.value);
}

async function revokeWhatsAppAccess(
  input: Readonly<{
    env: Env;
    authorized: AuthorizedOrganisationRequest;
    account: WhatsAppPhoneNumber;
    accountId: IntegrationAccountId;
    body: JsonRecord;
    now: number;
  }>,
): Promise<
  | { readonly ok: true; readonly value: JsonRecord }
  | { readonly ok: false; readonly error: Response }
> {
  const { env, authorized, account, body, now } = input;
  if (!hasExactKeys(body, ["confirmed"]) || body.confirmed !== true) {
    return {
      ok: false,
      error: controlError("whatsapp_revoke_not_confirmed", 422),
    };
  }
  const credential = await resolveWhatsAppOrganisationCredential({
    env,
    scope: authorized.executionScope,
    integrationAccountId: input.accountId,
    now,
  });
  const providerRemoval = credential.ok
    ? (
        await unsubscribeWhatsAppApp({
          wabaId: account.wabaId,
          accessToken: credential.value.accessToken,
          fetcher: runtimeFetch,
        })
      ).ok
    : false;
  const revoked = await revokeWhatsAppConnection({
    db: authorized.executionScope.database,
    organisationId: authorized.organisationId,
    providerConnectionId: account.providerConnectionId,
    now,
  });
  if (!revoked.ok) {
    return { ok: false, error: controlError(revoked.error.code, 409) };
  }
  for (const revokedAccount of revoked.value.accounts) {
    const connector = await whatsappConnector(
      env,
      authorized.organisationId,
      revokedAccount.integrationAccountId,
    );
    if (!connector.ok) continue;
    await connector.value.stub.disableWhatsAppProcessing({
      identity: connector.value.identity,
      now,
    });
  }
  return {
    ok: true,
    value: {
      ok: true,
      kind: "revoked",
      credential_generation: revoked.value.credentialGeneration,
      revoked_integration_account_ids: revoked.value.accounts.map(
        (revokedAccount) => revokedAccount.integrationAccountId,
      ),
      provider_removal: providerRemoval ? "removed" : "manual_action_required",
    },
  };
}

async function whatsappTextReadable(
  authorized: AuthorizedOrganisationRequest,
  integrationAccountId: IntegrationAccountId,
): Promise<Response | null> {
  const authority = await memberControlAuthority(authorized);
  if (
    authority !== null &&
    (await authorizeWhatsAppSupportRead(
      authorized.executionScope,
      authority,
      integrationAccountId,
    ))
  )
    return null;
  const permission = await whatsappSupportReadPermission(
    authorized.executionScope,
    authorized.membership.personId,
    integrationAccountId,
  );
  return permission === null
    ? controlError("whatsapp_read_refused", 403)
    : permissionRequiredResponse(
        "whatsapp_read_permission_required",
        permission,
      );
}

export async function handleWhatsAppReplyQueue(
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
  const proposals = await listWhatsAppReplyProposalProjections({
    db: authorized.executionScope.database,
    organisationId: authorized.organisationId,
    limit: WHATSAPP_QUEUE_LIMIT,
  });
  return noStoreJson({
    ok: true,
    proposals: proposals.map((proposal) => ({
      proposal_id: proposal.proposalId,
      integration_account_id: proposal.integrationAccountId,
      case_id: proposal.caseId,
      customer_wa_id: proposal.customerWaId,
      version: proposal.currentVersion,
      lifecycle_kind: proposal.lifecycleKind,
      author: proposal.author,
      service_window_expires_at: proposal.serviceWindowExpiresAt,
      updated_at: proposal.updatedAt,
    })),
  });
}

export async function handleWhatsAppReply(
  request: Request,
  env: Env,
  organisationIdRaw: string,
  proposalIdRaw: string,
  action: WhatsAppReplyAction | null,
): Promise<Response> {
  const authorized = await authorizeOrganisationRequest(
    request,
    env,
    organisationIdRaw,
    action === null ? "viewer" : "admin",
    action !== null,
  );
  if (!authorized.ok) return authorized.response;
  const projection = await readWhatsAppReplyProposalProjection({
    db: authorized.executionScope.database,
    organisationId: authorized.organisationId,
    proposalId: proposalIdRaw,
  });
  if (projection === null) return controlError("whatsapp_reply_not_found", 404);
  const accountId = parseIntegrationAccountId(projection.integrationAccountId);
  if (!accountId.ok) return controlError("whatsapp_reply_not_found", 404);
  const connector = await whatsappConnector(
    env,
    authorized.organisationId,
    accountId.value,
  );
  if (!connector.ok) return controlError("whatsapp_connector_unavailable", 502);
  const now = Date.now();

  if (action === null) {
    if (request.method !== "GET")
      return controlError("method_not_allowed", 405);
    const readable = await whatsappTextReadable(
      authorized,
      accountId.value,
    );
    if (readable !== null) return readable;
    const preview = await connector.value.stub.previewWhatsAppProposal({
      identity: connector.value.identity,
      proposalId: projection.proposalId,
      now,
    });
    if (!preview.ok) return controlError(preview.error.code, 502);
    if (preview.value.kind === "expired") {
      const projected = await projectWhatsAppReplyProposal({
        db: authorized.executionScope.database,
        organisationId: authorized.organisationId,
        integrationAccountId: accountId.value,
        proposalId: projection.proposalId,
        caseId: projection.caseId,
        customerWaId: projection.customerWaId,
        currentVersion: projection.currentVersion,
        lifecycleKind: "expired",
        author: projection.author,
        serviceWindowExpiresAt: projection.serviceWindowExpiresAt,
        now,
      });
      if (!projected.ok) return controlError(projected.error.code, 502);
    }
    if (preview.value.kind !== "current") {
      return noStoreJson({ ok: true, kind: preview.value.kind });
    }
    const current = preview.value.preview;
    return noStoreJson({
      ok: true,
      kind: "current",
      proposal: {
        proposal_id: current.proposalId,
        version: current.version,
        case_id: current.caseId,
        customer_wa_id: current.customerWaId,
        author: current.author,
        body: current.body,
        body_digest: current.bodyDigest,
        service_window_expires_at: current.serviceWindowExpiresAt,
        expires_at: current.expiresAt,
      },
    });
  }
  if (request.method !== "POST") return controlError("method_not_allowed", 405);
  const body = await readJsonRecord(request);
  if (!body.ok) return controlError("whatsapp_request_invalid", 422);
  const admitted = await admitUserMutation({
    request,
    env,
    authorized,
    body: body.value,
    boundary: "unversioned",
    user: "after_replay",
    route: `/v1/control/organisations/${authorized.organisationId}/whatsapp-replies/${projection.proposalId}/${action}`,
    operation: `whatsapp_reply.${action}`,
  });
  if (admitted instanceof Response) return admitted;
  const { boundary, scope, user: identity } = admitted;
  const operator = authorized.authenticated.session.userId;
  let responseBody: JsonRecord;

  if (action === "approve") {
    if (
      !hasExactKeys(body.value, ["version", "bodyDigest"]) ||
      !isPositiveInteger(body.value.version) ||
      typeof body.value.bodyDigest !== "string" ||
      !/^[0-9a-f]{64}$/u.test(body.value.bodyDigest)
    ) {
      return controlError("whatsapp_request_invalid", 422);
    }
    const dispatched = await connector.value.stub.dispatchWhatsAppReply({
      origin: { kind: "operator" },
      identity: connector.value.identity,
      proposalId: projection.proposalId,
      approvedVersion: body.value.version,
      approvedBodyDigest: body.value.bodyDigest,
      approvedBy: operator,
      now,
    });
    if (!dispatched.ok) return controlError(dispatched.error.code, 502);
    responseBody = { ok: true, result: dispatched.value };
  } else if (action === "reject") {
    if (Object.keys(body.value).length > 0) {
      return controlError("whatsapp_request_invalid", 422);
    }
    const disposed = await connector.value.stub.disposeWhatsAppProposal({
      identity: connector.value.identity,
      proposalId: projection.proposalId,
      state: "rejected",
      actorUserId: operator,
      now,
    });
    if (!disposed.ok) return controlError(disposed.error.code, 502);
    responseBody = { ok: true, result: disposed.value };
  } else if (action === "edit") {
    if (
      !hasExactKeys(body.value, ["body"]) ||
      typeof body.value.body !== "string"
    ) {
      return controlError("whatsapp_request_invalid", 422);
    }
    const edited = await connector.value.stub.editWhatsAppProposal({
      origin: { kind: "operator" },
      identity: connector.value.identity,
      proposalId: projection.proposalId,
      body: body.value.body,
      maxReplyChars: WHATSAPP_MAX_REPLY_CHARS,
      now,
    });
    if (!edited.ok) return controlError(edited.error.code, 502);
    responseBody = { ok: true, result: edited.value };
  } else {
    const resolution = body.value.resolution;
    if (!hasExactKeys(body.value, ["resolution"]) || !isRecord(resolution)) {
      return controlError("whatsapp_request_invalid", 422);
    }
    const parsed =
      resolution.kind === "not_delivered"
        ? { kind: "not_delivered" as const }
        : resolution.kind === "delivered" &&
            typeof resolution.whatsappMessageId === "string"
          ? {
              kind: "delivered" as const,
              whatsappMessageId: resolution.whatsappMessageId,
            }
          : null;
    if (parsed === null) return controlError("whatsapp_request_invalid", 422);
    const resolved =
      await connector.value.stub.resolveWhatsAppIndeterminateSend({
        identity: connector.value.identity,
        proposalId: projection.proposalId,
        resolution: parsed,
        now,
      });
    if (!resolved.ok) return controlError(resolved.error.code, 502);
    responseBody = { ok: true, result: resolved.value };
  }
  const recordedMutationReceipt = await recordCommerceMutationReceipt({

    authorized,
    identity,
    scope,
    boundary,
    request,
    responseBody,
    now,
  });
  if (!recordedMutationReceipt.ok) return controlError(recordedMutationReceipt.error.code, 409);
  return controlJson(responseBody);
}

export async function handleWhatsAppCase(
  request: Request,
  env: Env,
  organisationIdRaw: string,
  caseIdRaw: string,
  action: WhatsAppCaseAction | null,
): Promise<Response> {
  const authorized = await authorizeOrganisationRequest(
    request,
    env,
    organisationIdRaw,
    action === null ? "viewer" : "admin",
    action !== null,
  );
  if (!authorized.ok) return authorized.response;
  const conversationWindow = await readWhatsAppCaseConversationWindowByCaseId({
    db: authorized.executionScope.database,
    organisationId: authorized.organisationId,
    caseId: caseIdRaw,
  });
  if (conversationWindow === null) return controlError("whatsapp_case_not_found", 404);
  const connector = await whatsappConnector(
    env,
    authorized.organisationId,
    conversationWindow.integrationAccountId,
  );
  if (!connector.ok) return controlError("whatsapp_connector_unavailable", 502);
  const now = Date.now();

  if (action === null) {
    if (request.method !== "GET")
      return controlError("method_not_allowed", 405);
    const readable = await whatsappTextReadable(
      authorized,
      conversationWindow.integrationAccountId,
    );
    if (readable !== null) return readable;
    const panel = await connector.value.stub.readWhatsAppCasePanel({
      identity: connector.value.identity,
      caseId: caseIdRaw,
      now,
    });
    if (!panel.ok) return controlError(panel.error.code, 502);
    return noStoreJson({ ok: true, case: panel.value });
  }
  if (request.method !== "POST") return controlError("method_not_allowed", 405);
  const body = await readJsonRecord(request);
  if (!body.ok) return controlError("whatsapp_request_invalid", 422);
  const admitted = await admitUserMutation({
    request,
    env,
    authorized,
    body: body.value,
    boundary: "unversioned",
    user: "after_replay",
    route: `/v1/control/organisations/${authorized.organisationId}/whatsapp-cases/${caseIdRaw}/${action}`,
    operation: `whatsapp_case.${action.replaceAll("-", "_")}`,
  });
  if (admitted instanceof Response) return admitted;
  const { boundary, scope, user: identity } = admitted;
  const operator = authorized.authenticated.session.userId;
  if (
    !hasExactKeys(body.value, ["body", "confirmed"]) ||
    typeof body.value.body !== "string" ||
    body.value.confirmed !== true
  ) {
    return controlError("whatsapp_request_invalid", 422);
  }
  if (
    conversationWindow.ownership.kind !== "human_owned" ||
    conversationWindow.ownership.ownerId !== operator
  ) {
    return controlError("whatsapp_case_not_owned", 409);
  }
  const composed = await connector.value.stub.composeWhatsAppHumanReply({
    origin: { kind: "operator" },
    identity: connector.value.identity,
    caseId: caseIdRaw,
    proposalId: `proposal_human_${crypto.randomUUID()}`,
    body: body.value.body,
    maxReplyChars: WHATSAPP_MAX_REPLY_CHARS,
    expiresAt: Math.min(
      now + WHATSAPP_HUMAN_REPLY_TTL_MS,
      conversationWindow.serviceWindowExpiresAt,
    ),
    now,
  });
  if (!composed.ok) return controlError(composed.error.code, 502);
  const sent = await connector.value.stub.dispatchWhatsAppReply({
    origin: { kind: "operator" },
    identity: connector.value.identity,
    proposalId: composed.value.proposalId,
    approvedVersion: composed.value.version,
    approvedBodyDigest: composed.value.bodyDigest,
    approvedBy: operator,
    now,
  });
  if (!sent.ok) return controlError(sent.error.code, 502);
  const responseBody: JsonRecord = { ok: true, result: sent.value };
  const recordedMutationReceipt = await recordCommerceMutationReceipt({

    authorized,
    identity,
    scope,
    boundary,
    request,
    responseBody,
    now,
  });
  if (!recordedMutationReceipt.ok) return controlError(recordedMutationReceipt.error.code, 409);
  return controlJson(responseBody);
}
