// The part that every proposal of a person in the Portal shares: the
// person's authority, the propose capability, the merchant Case with its
// Slack destination, the Case proposal, the ledger entry and the wait for the
// approval. Each kind first checks its own target and builds its draft.
import { ensureCaseProject } from "@kiji-kinetics/conversation/projects/case-project";
import { controlActionMutationExecution } from "@kiji-kinetics/conversation/actors/action-mutation-execution";
import type { OrganisationExecutionScope } from "@kiji-kinetics/tenancy/organisation-execution-scope";
import type { Env } from "@kiji-kinetics/kernel/env";
import type {
  CaseActorStub,
  OrganisationActorStub,
} from "@kiji-kinetics/actor-runtime/actors/actor-stubs";
import type { Result } from "@kiji-kinetics/kernel/result";
import type { CanonicalActionDraft } from "@kiji-kinetics/authority/actors/action-ledger";
import type { CaseBinding, CommerceSystemKind } from "@kiji-kinetics/contracts";
import type { CommerceSystemRevision } from "@kiji-kinetics/connections/data/organisation-commerce-system";
import type { SourceProvenance } from "@kiji-kinetics/commerce-contracts";
import { resolveActiveCaseActor } from "@kiji-kinetics/actor-runtime/actors/actor-router";
import { authorizeCapabilityUse } from "@kiji-kinetics/authority/authorization/access-grants/turn-authority";
import type { ProviderCapabilityDefinition } from "@kiji-kinetics/authority/authorization/access-grants/capability-key";
import type { ActiveOrganisationMembership } from "@kiji-kinetics/tenancy/data/control-plane";
import { mailControlAuthority } from "@kiji-kinetics/area-inbox-contract/server/control-authority";
import type {
  UnversionedControlMutationBoundary,
  ControlMutationReceiptScope,
} from "@kiji-kinetics/tenancy/data/control-mutation";
import { resolveConfiguredSlackInstallationIdentity } from "@kiji-kinetics/connections/slack/installation-identity";
import {
  bindUnboundSetupChannel,
  prepareSlackRoutingAuditEvent,
  resolveActiveSlackDestinationConnection,
} from "@kiji-kinetics/authority/slack/installation-store";
import { prepareTurnAuthority } from "@kiji-kinetics/agent/context/turn-context";
import {
  parseCaseId,
  parseChannelId,
  parseConnectorId,
  parseSessionId,
  parseWorkspaceId,
  type CaseId,
  type IntegrationAccountId,
} from "@kiji-kinetics/kernel/ids";
import { loadOrganisationPolicyOrDefaultDeny } from "@kiji-kinetics/authority/policy-snapshot";
import { resolveOrganisationModelRoute } from "@kiji-kinetics/agent/models/route";
import {
  onboardingProjection,
  controlMutationIdentity,
} from "@kiji-kinetics/control/worker/admission/control-mutation";
import type { AuthorizedOrganisationRequest } from "@kiji-kinetics/control/worker/authorization";
import { controlError, controlJson } from "@kiji-kinetics/control/worker/http";
import { recordCommerceMutationReceipt } from "@kiji-kinetics/control/worker/mutation-receipt";
import type { CommerceActionRequest } from "@kiji-kinetics/area-commerce-contract/server/action-requests";
import { controlMutationDigest } from "@kiji-kinetics/control/worker/organisation-mutation";
import { commerceActionRecord } from "../../../actions";
import { commerceActionLedgerError } from "./support";

export type MerchantProposalAdmission = Readonly<{
  request: Request;
  env: Env;
  authorized: AuthorizedOrganisationRequest;
  organisation: OrganisationActorStub;
  identity: Readonly<{ issuer: string; subject: string; userId: string }>;
  scope: ControlMutationReceiptScope;
  boundary: UnversionedControlMutationBoundary;
}>;

/** What the ledger and the Case name as the authority of the change. */
export type MerchantProposalAuthority =
  | Readonly<{
      kind: "commerce_system";
      system: CommerceSystemKind;
      revision: CommerceSystemRevision;
      integrationAccountId: IntegrationAccountId;
    }>
  | Readonly<{
      kind: "integration_account";
      integrationAccountId: IntegrationAccountId;
    }>;

/** The case of the person's proposal, from its idempotency key. */
export async function merchantProposalIdentity(
  boundary: UnversionedControlMutationBoundary,
): Promise<Readonly<{ caseId: CaseId; proposalId: string }> | null> {
  const digest = await controlMutationDigest(boundary);
  const caseId = parseCaseId(`case_merchant_action_${digest}`);
  return caseId.ok
    ? { caseId: caseId.value, proposalId: `proposal_merchant_action_${digest}` }
    : null;
}

/**
 * Records one person's proposal and waits for its approval. The caller has
 * checked the target and built the draft. `refused` answers a person who
 * lacks the propose capability for the draft's resource.
 */
export async function recordMerchantProposal(
  admission: MerchantProposalAdmission,
  input: Readonly<{
    action: CommerceActionRequest;
    draft: CanonicalActionDraft;
    integrationAccountId: IntegrationAccountId;
    authority: MerchantProposalAuthority;
    provenance: SourceProvenance | null;
    purpose: string;
    workspaceRevision: string;
    expiresAt: number;
    sourceRevision: number;
    now: number;
    refused: (
      error: Readonly<{ code: string; detail?: string }>,
      capability: ProviderCapabilityDefinition,
    ) => Promise<Response>;
  }>,
): Promise<Response> {
  const { request, env, authorized, organisation, identity, scope, boundary } =
    admission;
  const now = input.now;
  const sessionId = parseSessionId(
    authorized.authenticated.session.controlSessionId,
  );
  const names = await merchantProposalIdentity(boundary);
  if (!sessionId.ok || names === null)
    return controlError("commerce_action_identity_invalid", 500);
  const { caseId, proposalId } = names;
  const requestAuthority = await mailControlAuthority(authorized);
  if (requestAuthority === null)
    return controlError("commerce_action_authority_unavailable", 503);
  const modelRoute = await resolveOrganisationModelRoute({
    env,
    organisationId: authorized.organisationId,
    now,
  });
  if (!modelRoute.ok)
    return controlError("commerce_action_authority_unavailable", 503);
  const loaded = await loadOrganisationPolicyOrDefaultDeny({
    bindings: { db: authorized.executionScope.database, kv: env.POLICY_KV },
    organisationId: authorized.organisationId,
    now,
  });
  const turn = await prepareTurnAuthority({
    db: authorized.executionScope.database,
    accountAccess: authorized.executionScope.accountAccess,
    userAuthority: {
      kind: "authenticated_session",
      nativeSessionId: authorized.authenticated.session.controlSessionId,
    },
    action: "execute",
    organisationId: authorized.organisationId,
    requestAuthority,
    policy: { version: loaded.snapshot.version },
  });
  if (!turn.ok) return controlError("commerce_action_forbidden", 403);
  const capability: ProviderCapabilityDefinition = {
    kind: "provider_resource",
    capabilityId: "commerce.action.propose",
    capabilityVersion: 1,
    integrationAccountId: input.integrationAccountId,
    resourceScope: input.draft.resourceKey,
  };
  const allowed = await authorizeCapabilityUse({
    db: authorized.executionScope.database,
    accountAccess: authorized.executionScope.accountAccess,
    userAuthority: {
      kind: "authenticated_session",
      nativeSessionId: authorized.authenticated.session.controlSessionId,
    },
    action: "execute",
    organisationId: authorized.organisationId,
    authority: requestAuthority,
    authorityPartition: turn.value.authorityPartition,
    request: { capabilities: [capability] },
  });
  if (!allowed.ok) return input.refused(allowed.error, capability);
  const caseActor = await resolveActiveCaseActor({
    env,
    namespace: env.CASE,
    organisationId: authorized.organisationId,
    caseId,
    now,
  });
  if (!caseActor.ok)
    return controlError("commerce_action_case_unavailable", 503);
  const placed = await ensureCaseProject({
    scope: authorized.executionScope,
    caseId,
    origin: "commerce_approval",
    now,
  });
  if (!placed.ok) return controlError(placed.error.code, 409);
  const ensured = await caseActor.value.ensure({
    identity: { organisationId: authorized.organisationId, caseId },
    purpose: input.purpose,
    workspaceRevision: input.workspaceRevision,
    lifecycle: { kind: "open", openedAt: now },
  });
  if (!ensured.ok) return controlError("commerce_action_case_unavailable", 409);
  const bound = await attachMerchantActionDestination({
    env,
    execution: authorized.executionScope,
    membership: authorized.membership,
    caseId,
    caseActor: caseActor.value,
    mutationIdentity: await controlMutationIdentity(request, identity, now),
  });
  if (!bound.ok) return controlError(bound.error.code, 409);
  const inspected = await caseActor.value.inspect();
  if (inspected.ok !== true)
    return controlError("commerce_action_case_unavailable", 409);
  const actionExecution = await controlActionMutationExecution(
    env,
    authorized.organisationId,
    authorized.authenticated.session,
  );
  if (!actionExecution.ok) return controlError(actionExecution.error.code, 409);
  const caseProposal = await caseActor.value.acceptCommerceProposal({
    execution: actionExecution.value,
    authorityPartition: turn.value.authorityPartition,
    proposal: {
      proposalId,
      caseId,
      basedOnRevision: inspected.value.revision,
      requestAuthority,
      action: input.action,
      authority: input.authority,
      provenance: input.provenance,
      origin: {
        kind: "merchant_control",
        userId: authorized.authenticated.session.userId,
        controlSessionId: authorized.authenticated.session.controlSessionId,
      },
    },
    acceptedAt: now,
  });
  if (!caseProposal.ok)
    return controlError("commerce_action_case_proposal_rejected", 409);
  const proposed = await organisation.proposeAction({
    execution: actionExecution.value,
    organisationId: authorized.organisationId,
    integrationAccountId: input.integrationAccountId,
    requestAuthority,
    authorityPartition: turn.value.authorityPartition,
    authority:
      input.authority.kind === "commerce_system"
        ? {
            kind: "commerce_system",
            system: input.authority.system,
            revision: input.authority.revision,
          }
        : { kind: "integration_account" },
    caseId,
    proposalId,
    sessionId: sessionId.value,
    threadId: caseId,
    draft: input.draft,
    flowBinding: caseProposal.value.flowBinding,
    exp: input.expiresAt,
    now,
  });
  if (!proposed.ok) return commerceActionLedgerError(proposed.error);
  const waiting = await caseActor.value.waitForCommerceApproval({
    execution: actionExecution.value,
    caseId,
    proposalId,
    actionNonce: proposed.value.action.nonce.value,
    expectedCaseRevision: caseProposal.value.revision,
    requestedAt: now,
  });
  if (!waiting.ok)
    return controlError("commerce_action_case_approval_wait_failed", 409);
  const responseBody = {
    ok: true,
    action: commerceActionRecord(proposed.value),
    case: { caseId, proposalId, revision: waiting.value.revision },
    state: proposed.value.state,
    source_revision: input.sourceRevision,
    approval: { kind: "required" as const, next: "request_approval" as const },
  };
  const recordedMutationReceipt = await recordCommerceMutationReceipt({
    authorized,
    identity,
    scope,
    boundary,
    request,
    responseBody,
    now,
  });
  if (!recordedMutationReceipt.ok)
    return controlError(recordedMutationReceipt.error.code, 409);
  return controlJson(responseBody);
}

async function attachMerchantActionDestination(input: {
  readonly env: Env;
  readonly execution: OrganisationExecutionScope;
  readonly membership: ActiveOrganisationMembership;
  readonly caseId: CaseId;
  readonly caseActor: CaseActorStub;
  readonly mutationIdentity: Readonly<{
    auditEventId: string;
    receiptId: string;
  }>;
}): Promise<
  Result<
    { readonly kind: "attached" | "already_attached" },
    { readonly code: string }
  >
> {
  const projection = await onboardingProjection.use()({
    db: input.execution.database,
    organisationId: input.execution.organisationId,
    membership: input.membership,
    now: Date.now(),
  });
  if (
    projection === null ||
    projection.operating_profile.kind !== "configured" ||
    projection.operating_profile.cue_target.kind !== "slack"
  ) {
    return {
      ok: false,
      error: { code: "commerce_action_destination_unavailable" },
    };
  }
  const workspaceId = parseWorkspaceId(
    projection.operating_profile.cue_target.workspace_id,
  );
  const channelId = parseChannelId(
    projection.operating_profile.cue_target.channel_id,
  );
  if (!workspaceId.ok || !channelId.ok) {
    return {
      ok: false,
      error: { code: "commerce_action_destination_invalid" },
    };
  }
  const installationIdentity = resolveConfiguredSlackInstallationIdentity({
    deploymentProfile: input.env.PANTRY_DEPLOYMENT_PROFILE,
    appId: input.env.SLACK_APP_ID,
  });
  if (!installationIdentity.ok) {
    return {
      ok: false,
      error: { code: "commerce_action_connector_unavailable" },
    };
  }
  const destination = {
    environment: installationIdentity.value.environment,
    appId: installationIdentity.value.appId,
    organisationId: input.execution.organisationId,
    workspaceId: workspaceId.value,
    channelId: channelId.value,
  };
  let connection = await resolveActiveSlackDestinationConnection(
    input.env,
    destination,
  );
  if (!connection.ok) {
    // A workspace that saved its setup before setup saves bound the channel
    // has no binding for it. The admin who sends binds it, as a setup save
    // would; a channel that another active connection holds stays refused.
    const bound = await bindUnboundSetupChannel(input.env, {
      ...destination,
      userId: input.membership.userId,
      changedAt: Date.now(),
    });
    if (bound.ok) {
      await prepareSlackRoutingAuditEvent(input.env.DB, {
        change: bound.value.change,
        revision: bound.value.channelDefault.revision,
        nextConnectionId: bound.value.channelDefault.connectionId,
        mutationIdentity: input.mutationIdentity,
      }).run();
      connection = await resolveActiveSlackDestinationConnection(
        input.env,
        destination,
      );
    }
  }
  if (!connection.ok) {
    return {
      ok: false,
      error: { code: "commerce_action_connector_unavailable" },
    };
  }
  const connectorId = parseConnectorId(
    `connector_slack_${connection.value.integrationAccountId}`,
  );
  if (!connectorId.ok) {
    return { ok: false, error: { code: "commerce_action_connector_invalid" } };
  }
  const binding: CaseBinding = {
    bindingId: `binding_${input.caseId}`,
    caseId: input.caseId,
    connectorId: connectorId.value,
    address: {
      kind: "slack_channel",
      workspaceId: workspaceId.value,
      channelId: channelId.value,
    },
  };
  const attached = await input.caseActor.attachBinding(binding);
  return attached.ok
    ? { ok: true, value: { kind: attached.value.kind } }
    : { ok: false, error: { code: attached.error.code } };
}
