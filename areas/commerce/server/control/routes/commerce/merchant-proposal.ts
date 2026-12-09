// The part that every proposal of a person in the Portal shares: the
// person's authority, the propose capability, the merchant Case, the Case
// proposal, the ledger entry and the wait for the approval. Each kind first
// checks its own target and builds its draft. The Case has no Slack thread:
// the outcome goes to the operations channel as a notice
// (`portal-action-notice.ts`), so a shop with no Slack can propose too.
import { ensureCaseProject } from "@kiji-kinetics/conversation/projects/case-project";
import { controlActionMutationExecution } from "@kiji-kinetics/conversation/actors/action-mutation-execution";
import type { Env } from "@kiji-kinetics/kernel/env";
import type { OrganisationActorStub } from "@kiji-kinetics/actor-runtime/actors/actor-stubs";
import type { CanonicalActionDraft } from "@kiji-kinetics/authority/actors/action-ledger";
import type { CommerceSystemKind } from "@kiji-kinetics/contracts";
import type { CommerceSystemRevision } from "@kiji-kinetics/connections/data/organisation-commerce-system";
import { resolveActiveCaseActor } from "@kiji-kinetics/actor-runtime/actors/actor-router";
import { authorizeCapabilityUse } from "@kiji-kinetics/authority/authorization/access-grants/turn-authority";
import type { ProviderCapabilityDefinition } from "@kiji-kinetics/authority/authorization/access-grants/capability-key";
import { mailControlAuthority } from "@kiji-kinetics/area-inbox-contract/server/control-authority";
import type {
  UnversionedControlMutationBoundary,
  ControlMutationReceiptScope,
} from "@kiji-kinetics/tenancy/data/control-mutation";
import { prepareTurnAuthority } from "@kiji-kinetics/agent/context/turn-context";
import {
  parseCaseId,
  parseSessionId,
  type CaseId,
  type IntegrationAccountId,
} from "@kiji-kinetics/kernel/ids";
import { loadOrganisationPolicyOrDefaultDeny } from "@kiji-kinetics/authority/policy-snapshot";
import { resolveOrganisationModelRoute } from "@kiji-kinetics/agent/models/route";
import type { AuthorizedOrganisationRequest } from "@kiji-kinetics/control/worker/authorization";
import { controlError, controlJson } from "@kiji-kinetics/control/worker/http";
import { recordCommerceMutationReceipt } from "@kiji-kinetics/control/worker/mutation-receipt";
import type { CommerceActionRequest } from "@kiji-kinetics/area-commerce-contract/server/action-requests";
import { controlMutationDigest } from "@kiji-kinetics/control/worker/organisation-mutation";
import { commerceActionRecord } from "../../../actions";
import { portalProposalCaseId } from "../../../portal-action-notice";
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
async function merchantProposalIdentity(
  boundary: UnversionedControlMutationBoundary,
): Promise<Readonly<{ caseId: CaseId; proposalId: string }> | null> {
  const digest = await controlMutationDigest(boundary);
  const caseId = parseCaseId(portalProposalCaseId(digest));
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
      provenance: null,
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
