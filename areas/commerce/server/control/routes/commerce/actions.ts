import type { OrganisationDatabase } from "@kiji-kinetics/kernel/database-handles";
import { controlActionMutationExecution } from "@kiji-kinetics/conversation/actors/action-mutation-execution";
import { OrganisationExecutionScope } from "@kiji-kinetics/tenancy/organisation-execution-scope";
import type { Env } from "@kiji-kinetics/kernel/env";
import type {
  PendingDecisionAnswer,
  PendingDecisionProof,
} from "@kiji-kinetics/control/worker/decide-pending-decision";
import type { OrganisationActorStub } from "@kiji-kinetics/actor-runtime/actors/actor-stubs";
import type { Result } from "@kiji-kinetics/kernel/result";
import {
  ACTION_PROPOSAL_EXPIRY_MS,
  isCommerceLedgerAction,
  type ActionLedgerEntry,
} from "@kiji-kinetics/authority/actors/action-ledger";
import {
  resolveActiveCaseActor,
  requireActiveOrganisationActor,
} from "@kiji-kinetics/actor-runtime/actors/actor-router";
import {
  approvalActionBindingMatches,
  digestApprovalAction,
  isCommerceActionNonce as isActionNonce,
  type ApprovalEvidence,
  type MerchantActionRejectionEvidence,
} from "@kiji-kinetics/authority/approval-authentication";
import type { ProviderCapabilityDefinition } from "@kiji-kinetics/authority/authorization/access-grants/capability-key";
import {
  buildCommerceActionDraft,
  buildSupplierPayoutActionDraft,
  buildCommerceCancellationActionDraft,
  commerceActionExpectedRevision,
  commerceActionProjectionTarget,
  commerceActionProviderSupported,
  commerceTrackingAttachmentTargetMatches,
  parseCommerceActionPath,
  parseCommerceActionRequest,
} from "../../../action-model";
import type {
  CommerceActionError,
  CommerceActionRequest,
} from "@kiji-kinetics/area-commerce-contract/server/action-requests";
import { commerceProjectionRevision } from "@kiji-kinetics/area-commerce-contract/server/commerce-provider";
import { listPublishedCommerceTargets } from "../../../entity-plane/published-resources";
import type { PermissionRequired } from "@kiji-kinetics/control-api";
import { CAPABILITY_KEYS } from "@kiji-kinetics/authority/authorization/capability-catalogue";
import {
  permissionRequiredResponse,
  personPermission,
} from "@kiji-kinetics/control/worker/permission-required";
import { consumeGoogleApprovalCeremony } from "@kiji-kinetics/control/worker/oidc";
import { verifyApprovalStepUp } from "@kiji-kinetics/control/worker/approval-step-up";
import type { ActiveOrganisationMembership } from "@kiji-kinetics/tenancy/data/control-plane";
import {
  type UnversionedControlMutationBoundary,
  type ControlMutationReceiptScope,
} from "@kiji-kinetics/tenancy/data/control-mutation";
import {
  resolveOrganisationCommerceMerchantBinding,
  resolveCommerceMerchantBinding,
} from "@kiji-kinetics/connections/data/commerce-merchant-binding";
import { resolveOrganisationCommerceSystemAuthority } from "@kiji-kinetics/connections/data/organisation-commerce-system";
import { previewMerchantPluginAction } from "../../../provider-execution";
import type { CommerceProviderExecutionError } from "@kiji-kinetics/area-commerce-contract/server/commerce-provider";
import {
  parseIntegrationAccountId,
  parseSessionId,
  type OrganisationId,
} from "@kiji-kinetics/kernel/ids";
import { resolveCommerceCancellationAuthority } from "../../../provider";
import {
  commerceCanonicalResourceId,
  commerceProviderResourceId,
} from "@kiji-kinetics/area-commerce-contract/server/resource-ids";
import { createCommerceClient } from "@kiji-kinetics/area-commerce-contract/server/client";
import {
  admitUserMutation,
  controlMutationScope,
  parseMutationBoundary,
  replayControlMutation,
  resolveMutationUser,
} from "@kiji-kinetics/control/worker/admission/control-mutation";
import {
  authorizeOrganisationRequest,
  type AuthorizedOrganisationRequest,
} from "@kiji-kinetics/control/worker/authorization";
import { readSupplierPayout } from "../../../data/supplier-payout-store";
import { readSealedPayoutPlan } from "../../../data/supplier-payout-plan";
import { readSupplierPayoutAttempt } from "../../../data/supplier-payout-attempt";
import { readSupplierDestinationRevision } from "../../../data/supplier-payable-store";
import {
  controlError,
  controlJson,
  readJsonRecord,
} from "@kiji-kinetics/control/worker/http";
import { recordCommerceMutationReceipt } from "@kiji-kinetics/control/worker/mutation-receipt";
import { readOrganisationEnvironment } from "@kiji-kinetics/agent/control/organisation-runtime";
import { executeApprovedSupplierPayout } from "../supplier-payout-execution";
import type { Variant } from "@kiji-kinetics/type-utils";
import { assertNever } from "@kiji-kinetics/std";
import {
  type CommerceActionFailure,
  acceptAndDeliverCommerceOutcome,
  commerceActionRecord,
  executeCommerceAction,
} from "../../../actions";
import { commerceActionLedgerError } from "./support";
import {
  merchantProposalIdentity,
  recordMerchantProposal,
} from "./merchant-proposal";
import {
  parseEngineProposalRequest,
  proposeEngineAction,
} from "./engine-proposals";

/**
 * The refusals that the propose prompt can resolve: a missing grant, or the
 * capability switched off for the organisation, which the policy reports as a
 * capability outside its allowed tools.
 */
function proposePermissionMayBeOffered(
  error: Readonly<{ code: string; detail?: string }>,
  required: ProviderCapabilityDefinition,
): boolean {
  return (
    error.code === "capability_not_granted" ||
    (error.code === "organisation_policy_superseded" &&
      error.detail === required.capabilityId)
  );
}

/**
 * What this person needs to propose this action: the propose capability
 * switched on, and the grant on the published commerce target of the same
 * resource. An order, offer or fulfillment has no published target, so its
 * prompt can only switch the capability on. Null when nothing that a prompt
 * can change would admit the proposal.
 */
async function commerceActionPermission(
  env: Env,
  scope: OrganisationExecutionScope,
  personId: string,
  required: ProviderCapabilityDefinition,
  refusal: Readonly<{ code: string }>,
): Promise<PermissionRequired | null> {
  const targets = await listPublishedCommerceTargets({
    env,
    organisationId: scope.organisationId,
  });
  const target = targets.ok
    ? targets.value.find(
        (candidate) =>
          candidate.providerTarget.kind === "provider_resource" &&
          candidate.providerTarget.capabilityId === required.capabilityId &&
          candidate.providerTarget.integrationAccountId ===
            required.integrationAccountId &&
          candidate.providerTarget.resourceScope === required.resourceScope,
      )
    : undefined;
  if (target === undefined && refusal.code === "capability_not_granted")
    return null;
  return personPermission(
    scope,
    CAPABILITY_KEYS.commerceActionPropose,
    target === undefined
      ? null
      : {
          personId,
          target: {
            kind: "published_commerce_target",
            capabilityRef: {
              capabilityId: required.capabilityId,
              capabilityVersion: required.capabilityVersion,
            },
            targetRef: target.targetRef,
          },
        },
  );
}

/**
 * The Orders page reads a Commerce order from Commerce, so it names the
 * order by Commerce's own id. The local projection and the provider call
 * name it by its canonical id.
 */
async function withCanonicalOrderId(
  db: OrganisationDatabase,
  organisationId: OrganisationId,
  body: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  if (
    body.kind !== "cancel_order" ||
    typeof body.resourceId !== "string" ||
    body.resourceId.startsWith("commerce:")
  )
    return body;
  const environment = await readOrganisationEnvironment(db, organisationId);
  if (environment === null) return body;
  const binding = await resolveOrganisationCommerceMerchantBinding({
    db,
    organisationId,
    environment,
  });
  return binding.ok
    ? {
        ...body,
        resourceId: commerceCanonicalResourceId(
          binding.value.merchantId,
          body.resourceId,
        ),
      }
    : body;
}

/**
 * The answer to a person who may not propose this change. A person who only
 * lacks the propose permission can be given it here, for this resource,
 * through the same Access mutations as the Access page. While the
 * organisation keeps the capability switched off, the policy admits no tool
 * for it, and the prompt offers to switch it on as well.
 */
async function proposeRefusal(
  env: Env,
  authorized: AuthorizedOrganisationRequest,
  error: Readonly<{ code: string; detail?: string }>,
  required: ProviderCapabilityDefinition,
): Promise<Response> {
  const permission = proposePermissionMayBeOffered(error, required)
    ? await commerceActionPermission(
        env,
        authorized.executionScope,
        authorized.membership.personId,
        required,
        error,
      )
    : null;
  return permission === null ||
    (error.code === "organisation_policy_superseded" &&
      permission.mode !== "disabled")
    ? controlError("commerce_action_forbidden", 403)
    : permissionRequiredResponse(
        "commerce_action_permission_required",
        permission,
      );
}

export async function handleCommerceActions(
  request: Request,
  env: Env,
  organisationIdRaw: string,
  actionNonceRaw: string | null,
): Promise<Response> {
  const requiredRole: "admin" | "viewer" =
    request.method === "GET" ? "viewer" : "admin";
  const authorized = await authorizeOrganisationRequest(
    request,
    env,
    organisationIdRaw,
    requiredRole,
    request.method !== "GET",
  );
  if (!authorized.ok) return authorized.response;
  const organisation = await requireActiveOrganisationActor({
    env,
    organisationId: authorized.organisationId,
    now: Date.now(),
  });
  if (request.method === "GET") {
    if (actionNonceRaw === null || !isActionNonce(actionNonceRaw))
      return controlError("commerce_action_not_found", 404);
    const action = await readCommerceLedgerAction(organisation, {
      organisationId: authorized.organisationId,
      nonce: actionNonceRaw,
      now: Date.now(),
    });
    return action.ok
      ? controlJson({ ok: true, action: commerceActionRecord(action.value) })
      : action.error;
  }
  if (request.method !== "POST" || actionNonceRaw !== null)
    return controlError("method_not_allowed", 405);
  const body = await readJsonRecord(request);
  if (!body.ok) return controlError("commerce_action_invalid", 422);
  const engine = parseEngineProposalRequest(body.value);
  if (engine !== null && !engine.ok)
    return commerceActionErrorResponse(engine.error);
  const parsed =
    engine === null
      ? parseCommerceActionRequest(
          await withCanonicalOrderId(
            authorized.executionScope.database,
            authorized.organisationId,
            body.value,
          ),
        )
      : null;
  if (parsed !== null && !parsed.ok)
    return commerceActionErrorResponse(parsed.error);
  const admitted = await admitUserMutation({
    request,
    env,
    authorized,
    body: body.value,
    boundary: "unversioned",
    user: "after_replay",
    route: `/v1/control/organisations/${authorized.organisationId}/commerce/actions`,
    operation: "commerce.action.propose",
  });
  if (admitted instanceof Response) return admitted;
  const { boundary, scope, user: identity } = admitted;
  const admission = {
    request,
    env,
    authorized,
    organisation,
    identity,
    scope,
    boundary,
  };
  if (parsed === null)
    return engine === null || !engine.ok
      ? commerceActionErrorResponse({ code: "commerce_action_path_invalid" })
      : proposeEngineAction(
          admission,
          engine.value,
          proposeRefusal.bind(null, env, authorized),
        );
  const target = commerceActionProjectionTarget(parsed.value);
  if (target === null) {
    if (
      parsed.value.kind !== "submit_supplier_payout" &&
      parsed.value.kind !== "resume_supplier_payout_funding"
    ) {
      return commerceActionErrorResponse({
        code: "commerce_action_path_invalid",
      });
    }
    return proposePayoutAction({
      ...admission,
      action: parsed.value,
      now: Date.now(),
    });
  }
  const current = await organisation.readCurrentCommerceProjection({
    organisationId: authorized.organisationId,
    kind: target.kind,
    canonicalId: target.resourceId,
  });
  if (!current.ok) return commerceActionProjectionError(current.error.code);
  if (current.value === null)
    return commerceActionErrorResponse({
      code: "commerce_action_projection_missing",
    });
  if (
    !commerceActionProviderSupported(
      current.value.projection.provenance.source,
      parsed.value.kind,
    )
  ) {
    return commerceActionErrorResponse({
      code: "commerce_action_provider_unsupported",
    });
  }
  const expectedRevision = commerceActionExpectedRevision(parsed.value);
  const actualRevision = commerceProjectionRevision(current.value);
  if (actualRevision !== expectedRevision) {
    return commerceActionErrorResponse({
      code: "commerce_action_revision_stale",
      expected: expectedRevision,
      actual: actualRevision,
    });
  }
  if (parsed.value.kind === "publish_catalog_listing") {
    const required = [
      {
        kind: "product" as const,
        id: parsed.value.productId,
        revision: parsed.value.productRevision,
      },
      {
        kind: "sellable_variant" as const,
        id: parsed.value.variantId,
        revision: parsed.value.variantRevision,
      },
      {
        kind: "offer" as const,
        id: parsed.value.offerId,
        revision: parsed.value.offerRevision,
      },
      {
        kind: "sales_channel" as const,
        id: parsed.value.salesChannelId,
        revision: parsed.value.salesChannelRevision,
      },
    ];
    for (const requirement of required) {
      const related = await organisation.readCurrentCommerceProjection({
        organisationId: authorized.organisationId,
        kind: requirement.kind,
        canonicalId: requirement.id,
      });
      if (
        !related.ok ||
        related.value === null ||
        related.value.projection.provenance.revision !== requirement.revision ||
        related.value.projection.provenance.integrationAccountId !==
          current.value.projection.provenance.integrationAccountId
      ) {
        return commerceActionErrorResponse({
          code: "commerce_action_revision_stale",
          expected: requirement.revision,
          actual:
            related.ok && related.value !== null
              ? commerceProjectionRevision(related.value)
              : 0,
        });
      }
    }
  }
  if (parsed.value.kind === "attach_tracking") {
    if (current.value.kind !== "fulfillment") {
      return commerceActionErrorResponse({
        code: "commerce_action_projection_kind_mismatch",
      });
    }
    const shipment = await organisation.readCurrentCommerceProjection({
      organisationId: authorized.organisationId,
      kind: "shipment",
      canonicalId: parsed.value.shipmentId,
    });
    if (
      !shipment.ok ||
      shipment.value === null ||
      shipment.value.kind !== "shipment" ||
      !commerceTrackingAttachmentTargetMatches({
        fulfillment: current.value,
        shipment: shipment.value,
        request: parsed.value,
      })
    ) {
      return commerceActionErrorResponse({
        code: "commerce_action_revision_stale",
        expected: parsed.value.shipmentRevision,
        actual:
          shipment.ok && shipment.value !== null
            ? commerceProjectionRevision(shipment.value)
            : 0,
      });
    }
  }
  const sessionId = parseSessionId(
    authorized.authenticated.session.controlSessionId,
  );
  const names = await merchantProposalIdentity(boundary);
  if (!sessionId.ok || names === null)
    return controlError("commerce_action_identity_invalid", 500);
  const integrationAccountId = parseIntegrationAccountId(
    current.value.projection.provenance.integrationAccountId,
  );
  if (!integrationAccountId.ok)
    return controlError("commerce_action_projection_invalid", 500);
  const commerceAuthority = await resolveOrganisationCommerceSystemAuthority({
    db: authorized.executionScope.database,
    organisationId: authorized.organisationId,
  });
  if (
    !commerceAuthority.ok ||
    commerceAuthority.value.provider !==
      current.value.projection.provenance.source ||
    commerceAuthority.value.integrationAccountId !== integrationAccountId.value
  ) {
    return controlError("commerce_action_authority_rebase_required", 409);
  }
  const now = Date.now();
  let draft: Awaited<ReturnType<typeof buildCommerceActionDraft>>;
  if (
    parsed.value.kind === "cancel_order" &&
    current.value.projection.provenance.source === "commerce"
  ) {
    if (current.value.kind !== "commerce_order") {
      return commerceActionErrorResponse({
        code: "commerce_action_projection_kind_mismatch",
      });
    }
    const binding = await resolveCommerceMerchantBinding({
      db: authorized.executionScope.database,
      organisationId: authorized.organisationId,
      integrationAccountId: integrationAccountId.value,
    });
    if (!binding.ok) {
      return controlError(
        binding.error.code === "commerce_binding_not_found"
          ? "commerce_binding_missing"
          : "commerce_binding_mismatch",
        503,
      );
    }
    if (
      commerceAuthority.value.provider !== "commerce" ||
      commerceAuthority.value.commerceSystem.kind !== "builtin_commerce" ||
      binding.value.organisationId !== authorized.organisationId ||
      binding.value.integrationAccountId !== integrationAccountId.value ||
      binding.value.bindingId !==
        commerceAuthority.value.commerceSystem.bindingId ||
      binding.value.merchantId !==
        commerceAuthority.value.commerceSystem.merchantId
    ) {
      return controlError("commerce_binding_mismatch", 503);
    }
    const client = createCommerceClient(env, undefined, {
      kind: "organisation",
      organisationId: String(authorized.organisationId),
      actor: String(authorized.membership.personId),
    });
    if (client === null) return controlError("commerce_unavailable", 503);
    const orderId = commerceProviderResourceId(
      binding.value.merchantId,
      parsed.value.resourceId,
    );
    if (orderId === null)
      return controlError("commerce_action_projection_invalid", 500);
    const authority = await resolveCommerceCancellationAuthority({
      client,
      organisationId: authorized.organisationId,
      merchantId: binding.value.merchantId,
      orderId,
      orderRevision: commerceProjectionRevision(current.value),
      requestedAt: new Date(now).toISOString(),
    });
    if (!authority.ok) {
      return authority.error.code === "commerce_unavailable"
        ? controlError("commerce_unavailable", 503)
        : controlError("commerce_action_invalid", 422);
    }
    draft = await buildCommerceCancellationActionDraft({
      request: parsed.value,
      authority: authority.value,
      current: current.value,
    });
  } else {
    draft = await buildCommerceActionDraft({
      organisationId: authorized.organisationId,
      integrationAccountId: integrationAccountId.value,
      sessionId: sessionId.value,
      threadId: names.caseId,
      request: parsed.value,
      current: current.value,
      exp: now + ACTION_PROPOSAL_EXPIRY_MS,
      now,
    });
  }
  if (!draft.ok) return commerceActionErrorResponse(draft.error);
  return recordMerchantProposal(admission, {
    action: parsed.value,
    draft: draft.value,
    integrationAccountId: integrationAccountId.value,
    authority: {
      kind: "commerce_system",
      system: commerceAuthority.value.commerceSystem.kind,
      revision: commerceAuthority.value.commerceSystem.revision,
      integrationAccountId: commerceAuthority.value.integrationAccountId,
    },
    provenance: current.value.projection.provenance,
    purpose: "merchant commerce action",
    workspaceRevision: `commerce:${integrationAccountId.value}`,
    expiresAt: now + ACTION_PROPOSAL_EXPIRY_MS,
    sourceRevision: expectedRevision,
    now,
    refused: proposeRefusal.bind(null, env, authorized),
  });
}

async function proposePayoutAction(
  input: Readonly<{
    request: Request;
    env: Env;
    authorized: AuthorizedOrganisationRequest;
    organisation: OrganisationActorStub;
    identity: Readonly<{
      issuer: string;
      subject: string;
      userId: string;
    }>;
    scope: ControlMutationReceiptScope;
    boundary: UnversionedControlMutationBoundary;
    action: Variant<
      CommerceActionRequest,
      "submit_supplier_payout" | "resume_supplier_payout_funding"
    >;
    now: number;
  }>,
): Promise<Response> {
  const { authorized, action, now } = input;
  const payout = await readSupplierPayout(
    authorized.executionScope.database,
    authorized.organisationId,
    action.payoutId,
  );
  if (payout === undefined)
    return controlError("supplier_payout_not_found", 404);
  if (
    payout.revision !== action.expectedPayoutRevision ||
    payout.approvalDigest !== action.approvalDigest
  ) {
    return controlError("supplier_payout_approval_stale", 409);
  }
  const plan = readSealedPayoutPlan(payout, authorized.organisationId);
  if (
    plan === null ||
    Date.parse(plan.seal.executionDeadline) <= now ||
    (plan.kind === "wise" && Date.parse(plan.rateExpiresAt) <= now)
  ) {
    return controlError("supplier_payout_plan_expired", 409);
  }
  if (action.kind === "submit_supplier_payout") {
    if (payout.stateKind !== "approved")
      return controlError("supplier_payout_not_approved", 409);
  } else {
    const attempt = await readSupplierPayoutAttempt(
      authorized.executionScope.database,
      authorized.organisationId,
      action.attemptId,
    );
    if (
      plan.kind !== "wise" ||
      payout.stateKind !== "provider_action_required" ||
      attempt === undefined ||
      attempt.payoutId !== payout.payoutId ||
      attempt.approvalDigest !== payout.approvalDigest ||
      attempt.requestIdentity !== plan.seal.idempotencyKey ||
      attempt.providerTransferId !== action.providerTransferId ||
      attempt.fundingOperationId !== null
    ) {
      return controlError("supplier_payout_funding_identity_mismatch", 409);
    }
  }
  const integrationAccountId = parseIntegrationAccountId(
    payout.integrationAccountId,
  );
  if (!integrationAccountId.ok)
    return controlError("commerce_action_identity_invalid", 500);
  const draft = await buildSupplierPayoutActionDraft(action);
  if (!draft.ok) return commerceActionErrorResponse(draft.error);
  return recordMerchantProposal(input, {
    action,
    draft: draft.value,
    integrationAccountId: integrationAccountId.value,
    authority: {
      kind: "integration_account",
      integrationAccountId: integrationAccountId.value,
    },
    provenance: null,
    purpose: "supplier payout approval",
    workspaceRevision: `payout:${payout.payoutId}:${payout.revision}`,
    expiresAt: Math.min(
      now + ACTION_PROPOSAL_EXPIRY_MS,
      Date.parse(plan.seal.executionDeadline),
    ),
    sourceRevision: payout.revision,
    now,
    refused: payoutProposeRefusal,
  });
}

function payoutProposeRefusal(): Promise<Response> {
  return Promise.resolve(controlError("commerce_action_forbidden", 403));
}

/**
 * The start of each decision route of one action: a POST of an owner or an
 * admin, for an id that has the form of an action nonce.
 */
async function authorizeCommerceActionDecision(
  request: Request,
  env: Env,
  organisationIdRaw: string,
  actionNonceRaw: string,
): Promise<AuthorizedOrganisationRequest | Response> {
  if (request.method !== "POST") return controlError("method_not_allowed", 405);
  const authorized = await authorizeOrganisationRequest(
    request,
    env,
    organisationIdRaw,
    "admin",
    true,
  );
  if (!authorized.ok) return authorized.response;
  if (!isActionNonce(actionNonceRaw))
    return controlError("commerce_action_not_found", 404);
  return authorized;
}

/**
 * Records the answer of a person to one commerce action of the ledger, for
 * the one decide call.
 */
export function decideCommerceAction(
  env: Env,
  { request, organisationIdRaw }: PendingDecisionProof,
  call: Readonly<{ id: string; answer: PendingDecisionAnswer }>,
): Promise<Response> {
  return call.answer === "allow"
    ? handleCommerceActionApproval(request, env, organisationIdRaw, call.id)
    : handleCommerceActionRejection(request, env, organisationIdRaw, call.id);
}

async function handleCommerceActionApproval(
  request: Request,
  env: Env,
  organisationIdRaw: string,
  actionNonceRaw: string,
): Promise<Response> {
  const authorized = await authorizeCommerceActionDecision(
    request,
    env,
    organisationIdRaw,
    actionNonceRaw,
  );
  if (authorized instanceof Response) return authorized;
  const body = await readJsonRecord(request);
  if (!body.ok || Object.keys(body.value).length !== 0)
    return controlError("commerce_action_approval_invalid", 422);
  const boundary = await parseMutationBoundary(
    request,
    body.value,
    "unversioned",
  );
  if (boundary instanceof Response) return boundary;
  const now = Date.now();
  const grant = await verifyApprovalStepUp({
    request,
    env,
    session: authorized.authenticated.session,
    organisationId: authorized.organisationId,
    actionNonce: actionNonceRaw,
    now,
  });
  if (!grant.ok) return grant.error;
  const identity = await resolveMutationUser(
    env,
    authorized.authenticated.session.userId,
  );
  if (identity instanceof Response) return identity;
  const organisation = await requireActiveOrganisationActor({
    env,
    organisationId: authorized.organisationId,
    now,
  });
  const existing = await readCommerceLedgerAction(organisation, {
    organisationId: authorized.organisationId,
    nonce: actionNonceRaw,
    now,
  });
  if (!existing.ok) return existing.error;
  const actionDigest = await digestApprovalAction(existing.value.action);
  const payoutPath = parseCommerceActionPath(existing.value.action);
  if (
    payoutPath.ok &&
    (payoutPath.value.kind === "submit_supplier_payout" ||
      payoutPath.value.kind === "resume_supplier_payout_funding")
  ) {
    const payout = await readSupplierPayout(
      authorized.executionScope.database,
      authorized.organisationId,
      payoutPath.value.payoutId,
    );
    if (
      payout === undefined ||
      payout.revision !== payoutPath.value.expectedPayoutRevision ||
      payout.approvalDigest !== payoutPath.value.approvalDigest
    )
      return controlError("supplier_payout_approval_stale", 409);
    const destination = await readSupplierDestinationRevision(
      authorized.executionScope.database,
      authorized.organisationId,
      payout.destinationRevisionId,
    );
    if (
      destination === undefined ||
      destination.state !== "active" ||
      destination.proposedBy === identity.userId
    ) {
      return controlError("supplier_payout_approver_forbidden", 403);
    }
  }
  if (
    !approvalActionBindingMatches(
      grant.value.challenge,
      existing.value.action,
      actionDigest,
    )
  ) {
    return controlError("approval_step_up_required", 409);
  }
  const scope = controlMutationScope(
    authorized,
    `/v1/control/organisations/${authorized.organisationId}/commerce/actions/${actionNonceRaw}/approval`,
    "commerce.action.approval",
  );
  const replayed = await replayControlMutation({
    db: authorized.executionScope.database,
    scope,
    boundary,
  });
  if (replayed !== null) return replayed;
  const approval: ApprovalEvidence = {
    kind: "app_user",
    principal: {
      kind: "app_user",
      userId: identity.userId,
      personId: authorized.membership.personId,
      role: requireApprovalControlRole(authorized.membership.role),
    },
    authentication: {
      kind: "google_oidc_step_up",
      controlSessionId: authorized.authenticated.session.controlSessionId,
      authenticatedAt: authorized.authenticated.session.createdAt,
      challenge: grant.value.challenge,
    },
  };
  if (
    existing.value.state === "proposed" ||
    existing.value.state === "approval_requested"
  ) {
    const consumed = await consumeGoogleApprovalCeremony({
      db: env.DB,
      stateHash: grant.value.stateHash,
      challenge: grant.value.challenge,
    });
    if (!consumed) return controlError("approval_step_up_required", 401);
    const actionExecution = await controlActionMutationExecution(
      env,
      authorized.organisationId,
      authorized.authenticated.session,
    );
    if (!actionExecution.ok)
      return controlError(actionExecution.error.code, 409);
    const requested = await organisation.requestActionApproval({
      execution: actionExecution.value,
      organisationId: authorized.organisationId,
      nonce: actionNonceRaw,
      now,
    });
    if (!requested.ok) return commerceActionLedgerError(requested.error);
  }
  const signed = await organisation.signAction({
    organisationId: authorized.organisationId,
    nonce: actionNonceRaw,
    approval,
    now,
  });
  if (!signed.ok) return commerceActionLedgerError(signed.error);
  const caseActor = await resolveActiveCaseActor({
    env: env,
    namespace: env.CASE,
    organisationId: authorized.organisationId,
    caseId: signed.value.caseId,
    now,
  });
  if (!caseActor.ok)
    return controlError("commerce_action_case_unavailable", 503);
  const resolved = await caseActor.value.syncCommerceApprovalWait({
    caseId: signed.value.caseId,
    actionNonce: actionNonceRaw,
  });
  if (!resolved.ok)
    return controlError("commerce_action_case_approval_resolution_failed", 409);
  const responseBody = {
    ok: true,
    action: commerceActionRecord(signed.value),
    state: signed.value.state,
    approval: {
      kind: approval.authentication.kind,
      authenticated_at: authorized.authenticated.session.createdAt,
    },
    case: { caseId: signed.value.caseId, revision: resolved.value.revision },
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

async function handleCommerceActionRejection(
  request: Request,
  env: Env,
  organisationIdRaw: string,
  actionNonceRaw: string,
): Promise<Response> {
  const authorized = await authorizeCommerceActionDecision(
    request,
    env,
    organisationIdRaw,
    actionNonceRaw,
  );
  if (authorized instanceof Response) return authorized;
  const body = await readJsonRecord(request);
  if (
    !body.ok ||
    Object.keys(body.value).length !== 1 ||
    body.value.reason !== "merchant_declined"
  ) {
    return controlError("commerce_action_rejection_invalid", 422);
  }
  const boundary = await parseMutationBoundary(
    request,
    body.value,
    "unversioned",
  );
  if (boundary instanceof Response) return boundary;
  const now = Date.now();
  const identity = await resolveMutationUser(
    env,
    authorized.authenticated.session.userId,
  );
  if (identity instanceof Response) return identity;
  const organisation = await requireActiveOrganisationActor({
    env,
    organisationId: authorized.organisationId,
    now,
  });
  const existing = await readCommerceLedgerAction(organisation, {
    organisationId: authorized.organisationId,
    nonce: actionNonceRaw,
    now,
  });
  if (!existing.ok) return existing.error;
  const actionDigest = await digestApprovalAction(existing.value.action);
  const rejection: MerchantActionRejectionEvidence =
    existing.value.state === "rejected"
      ? existing.value.rejection
      : {
          kind: "merchant_rejection",
          principal: {
            kind: "app_user",
            userId: identity.userId,
            personId: authorized.membership.personId,
            role: requireApprovalControlRole(authorized.membership.role),
          },
          authentication: {
            kind: "control_session",
            controlSessionId: authorized.authenticated.session.controlSessionId,
            authenticatedAt: now,
          },
          decision: {
            kind: "rejected",
            reason: "merchant_declined",
            action: {
              organisationId: authorized.organisationId,
              actionNonce: actionNonceRaw,
              actionDigest,
            },
          },
        };
  const scope = controlMutationScope(
    authorized,
    `/v1/control/organisations/${authorized.organisationId}/commerce/actions/${actionNonceRaw}/rejection`,
    "commerce.action.rejection",
  );
  const replayed = await replayControlMutation({
    db: authorized.executionScope.database,
    scope,
    boundary,
  });
  if (replayed !== null) return replayed;
  const rejected = await organisation.rejectAction({
    organisationId: authorized.organisationId,
    nonce: actionNonceRaw,
    rejection,
    now,
  });
  if (!rejected.ok) return commerceActionLedgerError(rejected.error);
  if (rejected.value.state !== "rejected") {
    return commerceActionLedgerError({ code: "invalid_action_transition" });
  }
  const caseActor = await resolveActiveCaseActor({
    env: env,
    namespace: env.CASE,
    organisationId: authorized.organisationId,
    caseId: rejected.value.caseId,
    now,
  });
  if (!caseActor.ok)
    return controlError("commerce_action_case_unavailable", 503);
  const resolved = await caseActor.value.syncCommerceApprovalWait({
    caseId: rejected.value.caseId,
    actionNonce: actionNonceRaw,
  });
  if (!resolved.ok)
    return controlError("commerce_action_case_approval_resolution_failed", 409);
  const caseOutcome = await acceptAndDeliverCommerceOutcome({
    kind: "merchant_rejection",
    env,
    entry: rejected.value,
    rejection,
    now,
  });
  if (!caseOutcome.ok) return controlError(caseOutcome.error.code, 503);
  if (caseOutcome.value.kind === "pending") {
    return controlJson(
      {
        ok: false,
        error: "commerce_case_delivery_pending",
        retry_at: caseOutcome.value.retryAt,
      },
      202,
    );
  }
  const responseBody = {
    ok: true,
    action: commerceActionRecord(rejected.value),
    state: rejected.value.state,
    decision: { kind: "rejected" as const, reason: rejection.decision.reason },
    case: {
      caseId: rejected.value.caseId,
      revision: caseOutcome.value.caseRevision,
    },
    case_output: caseOutcome.value,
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

/**
 * Reads one commerce action of the ledger for a commerce route. The ledger
 * also holds the writes of custom connectors, which have their own routes and
 * checks, so another kind of entry answers 404 before any write.
 */
async function readCommerceLedgerAction(
  organisation: OrganisationActorStub,
  input: Parameters<OrganisationActorStub["getAction"]>[0],
): Promise<Result<ActionLedgerEntry, Response>> {
  const entry = await organisation.getAction(input);
  if (!entry.ok)
    return { ok: false, error: commerceActionLedgerError(entry.error) };
  if (
    entry.value.action.authority.kind === "custom_connector" ||
    !isCommerceLedgerAction(entry.value.action)
  ) {
    return {
      ok: false,
      error: controlError("commerce_action_not_found", 404),
    };
  }
  return { ok: true, value: entry.value };
}

function requireApprovalControlRole(
  role: ActiveOrganisationMembership["role"],
): "owner" | "admin" {
  switch (role) {
    case "owner":
    case "admin":
      return role;
    case "operator":
    case "viewer":
      throw new Error("approval role invariant failed");
    default:
      return assertNever(role);
  }
}

/**
 * The live preview on a plugin's approval card: the proposed checkout
 * functions over the merchant's recent checkouts, read again each time the
 * card opens. Only the members who may approve can run it, and only while
 * the action waits for a decision.
 */
export async function handleCommerceActionPluginPreview(
  request: Request,
  env: Env,
  organisationIdRaw: string,
  actionNonceRaw: string,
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
  if (!isActionNonce(actionNonceRaw))
    return controlError("commerce_action_not_found", 404);
  const organisation = await requireActiveOrganisationActor({
    env,
    organisationId: authorized.organisationId,
    now: Date.now(),
  });
  const action = await readCommerceLedgerAction(organisation, {
    organisationId: authorized.organisationId,
    nonce: actionNonceRaw,
    now: Date.now(),
  });
  if (!action.ok) return action.error;
  if (
    action.value.state !== "proposed" &&
    action.value.state !== "approval_requested"
  )
    return controlError("commerce_action_not_awaiting_decision", 409);
  const preview = await previewMerchantPluginAction({
    env,
    scope: authorized.executionScope,
    action: action.value,
  });
  return preview.ok
    ? controlJson({ ok: true, preview: preview.value })
    : commerceProviderExecutionErrorResponse(preview.error);
}

export async function handleCommerceActionExecution(
  request: Request,
  env: Env,
  organisationIdRaw: string,
  actionNonceRaw: string,
): Promise<Response> {
  const authorized = await authorizeCommerceActionDecision(
    request,
    env,
    organisationIdRaw,
    actionNonceRaw,
  );
  if (authorized instanceof Response) return authorized;
  const body = await readJsonRecord(request);
  if (!body.ok || Object.keys(body.value).length !== 0)
    return controlError("commerce_action_execution_invalid", 422);
  const admitted = await admitUserMutation({
    request,
    env,
    authorized,
    body: body.value,
    boundary: "unversioned",
    user: "after_replay",
    route: `/v1/control/organisations/${authorized.organisationId}/commerce/actions/${actionNonceRaw}/execute`,
    operation: "commerce.action.execute",
  });
  if (admitted instanceof Response) return admitted;
  const { boundary, scope, user: identity } = admitted;
  const now = Date.now();
  const organisation = await requireActiveOrganisationActor({
    env,
    organisationId: authorized.organisationId,
    now,
  });
  const existing = await readCommerceLedgerAction(organisation, {
    organisationId: authorized.organisationId,
    nonce: actionNonceRaw,
    now,
  });
  if (!existing.ok) return existing.error;
  const preflightPath = parseCommerceActionPath(existing.value.action);
  if (
    preflightPath.ok &&
    (preflightPath.value.kind === "submit_supplier_payout" ||
      preflightPath.value.kind === "resume_supplier_payout_funding")
  ) {
    if (
      existing.value.state === "confirmed" ||
      existing.value.state === "failed"
    )
      return new Response(existing.value.providerResult, {
        status: existing.value.state === "confirmed" ? 200 : 409,
        headers: {
          "content-type": "application/json",
          "cache-control": "no-store",
        },
      });
    // Money leaving the merchant is not a change to a commerce projection, so
    // none of the projection-shaped preflight applies. The payout's own store
    // is the authority: the revision the approval bound, the digest it was
    // approved against, and whether the rail is certified for this amount.
    const begun = await organisation.beginActionExecution({
      organisationId: authorized.organisationId,
      nonce: actionNonceRaw,
      now,
    });
    if (!begun.ok) return commerceActionLedgerError(begun.error);
    if (begun.value.state !== "executing") {
      return commerceActionLedgerError({ code: "invalid_action_transition" });
    }
    const response = await executeApprovedSupplierPayout({
      request,
      env,
      authorized,
      identity,
      scope,
      boundary,
      organisation,
      action: existing.value,
      actionNonce: actionNonceRaw,
      path: preflightPath.value,
      now,
    });
    const providerResult = await response.clone().text();
    const completed = await organisation.completeActionExecution({
      organisationId: authorized.organisationId,
      nonce: actionNonceRaw,
      now,
      executionLeaseId: begun.value.executionLease.leaseId,
      outcome: response.ok ? "confirmed" : "failed",
      providerResult,
    });
    return completed.ok ? response : commerceActionLedgerError(completed.error);
  }
  const executed = await executeCommerceAction({
    env,
    executionScope: authorized.executionScope,
    organisation,
    action: existing.value,
    actionNonce: actionNonceRaw,
    now,
  });
  if (!executed.ok) return commerceActionFailureResponse(executed.error);
  const recordedMutationReceipt = await recordCommerceMutationReceipt({
    authorized,
    identity,
    scope,
    boundary,
    request,
    responseBody: executed.value.body,
    now,
  });
  if (!recordedMutationReceipt.ok)
    return controlError(recordedMutationReceipt.error.code, 409);
  return controlJson(executed.value.body);
}

/** The HTTP answer for a commerce action that did not finish. */
function commerceActionFailureResponse(
  failure: CommerceActionFailure,
): Response {
  switch (failure.kind) {
    case "case_unavailable":
      return controlError("commerce_action_case_unavailable", 503);
    case "proposal_unavailable":
      return controlError("commerce_entity_plane_proposal_unavailable", 409);
    case "capability_inactive":
      return controlError("commerce_action_capability_inactive", 409);
    case "reconciliation_pending":
      return controlJson(
        {
          ok: false,
          error: "commerce_action_reconciliation_pending",
          action: failure.action,
        },
        202,
      );
    case "action":
      return commerceActionErrorResponse(failure.error);
    case "entity_plane":
      return commerceEntityPlaneExecutionErrorResponse(failure.error);
    case "projection":
      return commerceActionProjectionError(failure.code);
    case "provider":
      return commerceProviderExecutionErrorResponse(failure.error);
    case "ledger":
      return commerceActionLedgerError(failure.error);
  }
}

function commerceActionErrorResponse(error: CommerceActionError): Response {
  switch (error.code) {
    case "commerce_action_invalid":
    case "commerce_action_path_invalid":
      return controlError(error.code, 422);
    case "commerce_action_projection_missing":
      return controlError(error.code, 404);
    case "commerce_action_projection_kind_mismatch":
    case "commerce_action_provider_unsupported":
      return controlError(error.code, 409);
    case "commerce_action_authority_rebase_required":
      return controlJson(
        {
          ok: false,
          error: error.code,
          expected: error.expectedRevision,
          actual: error.actualRevision,
        },
        409,
      );
    case "commerce_action_revision_stale":
      return controlJson(
        {
          ok: false,
          error: error.code,
          expected: error.expected,
          actual: error.actual,
        },
        409,
      );
    case "commerce_action_event_invalid":
      return controlError(error.code, 422);
  }
}

function commerceProviderExecutionErrorResponse(
  error: CommerceProviderExecutionError,
): Response {
  switch (error.code) {
    case "commerce_action_authority_superseded":
    case "commerce_action_capability_inactive":
    case "commerce_action_order_has_prepared_lines":
      return controlError(error.code, 409);
    case "commerce_action_flow_binding_invalid":
    case "commerce_action_flow_denied":
      return controlError(error.code, 403);
    case "commerce_action_provider_indeterminate":
      return controlError(error.code, 503);
    case "commerce_action_provider_execution_failed":
      return controlError(error.code, 502);
    default:
      return commerceActionErrorResponse(error);
  }
}

function commerceEntityPlaneExecutionErrorResponse(error: {
  readonly code: string;
}): Response {
  switch (error.code) {
    case "commerce_entity_plane_authority_invalid":
    case "commerce_entity_plane_flow_binding_invalid":
    case "commerce_entity_plane_flow_denied":
      return controlError(error.code, 403);
    case "commerce_entity_plane_proposal_missing":
    case "commerce_entity_plane_proposal_conflict":
      return controlError(error.code, 409);
    case "commerce_entity_plane_binding_missing":
    case "commerce_entity_plane_commerce_unavailable":
    case "commerce_entity_plane_command_invalid":
      return controlError(error.code, 503);
    case "commerce_entity_plane_command_rejected":
    case "commerce_entity_plane_receipt_invalid":
    case "commerce_entity_plane_action_failed":
      return controlError(error.code, 502);
    default:
      return controlError("commerce_entity_plane_execution_failed", 502);
  }
}

function commerceActionProjectionError(code: string): Response {
  return controlError(code, code === "commerce_projection_corrupt" ? 500 : 409);
}
