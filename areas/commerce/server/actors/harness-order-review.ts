// Sous Chef's Orders proposals of Plan 98 Slice 3: the resolution of a
// payment that placed no order, and the record of a refund that staff made in
// KOMOJU. Each one plans the change as the Orders page does, from current
// Commerce reads, and waits for an owner or admin approval with a step-up.
import {
  admittedSessionOperation,
  requireSessionExecution,
} from "@kiji-kinetics/agent/actors/session-execution-admission";
import { sessionObservedCommerceEntityId } from "@kiji-kinetics/agent/actors/agent-session-information-flow";
import type { CommerceActionProposalOrigin } from "@kiji-kinetics/agent-tools/catalog/types";
import type { SessionToolContext } from "@kiji-kinetics/agent/agent-tools/context";
import type { CommerceAdminClient } from "@kiji-kinetics/commerce-client";
import { resolveOrganisationCommerceSystemAuthority } from "@kiji-kinetics/connections/data/organisation-commerce-system";
import { resolveCommerceMerchantBinding } from "@kiji-kinetics/connections/data/commerce-merchant-binding";
import { createCommerceClient } from "@kiji-kinetics/area-commerce-contract/server/client";
import { commerceProviderResourceId } from "@kiji-kinetics/area-commerce-contract/server/resource-ids";
import {
  buildOrderRefundActionDraft,
  buildUnplacedCaptureActionDraft,
} from "../action-model";
import {
  OrderRefundRequestError,
  planProviderRefundAction,
} from "../order-refund-action";
import {
  UnplacedCaptureRequestError,
  planCaptureResolutionAction,
  type UnplacedCaptureResolutionRequest,
} from "../unplaced-capture-action";
import { recordBuiltinCommerceProposal } from "./harness-commerce-proposal";

/** The entity type under which the review read records a capture it showed. */
export const UNPLACED_CAPTURE_ENTITY = "unplaced_capture";

export type ProviderRefundProposalRequest = Readonly<{
  orderId: string;
  expectedRevision: number;
  amountMinor: number;
  providerRefundReference: string;
  reason: string;
}>;

/** Proposes the resolution of a capture that the session read in the review list. */
export async function proposeCaptureResolutionForHarness(
  input: SessionToolContext,
  request: UnplacedCaptureResolutionRequest,
  origin?: CommerceActionProposalOrigin,
): Promise<unknown> {
  await requireSessionExecution(input.execution, input.lease);
  if (
    observed(
      input,
      UNPLACED_CAPTURE_ENTITY,
      request.paymentAttemptId,
      request.expectedRevision,
    ) === null
  )
    throw new UnplacedCaptureRequestError(
      "Read the review list with orders_review_read first. Give the payment's id and the revision that you read.",
    );
  const merchant = await openMerchant(input, "capture resolution");
  const action = await planCaptureResolutionAction(
    merchant.client,
    merchant.merchantId,
    request,
  );
  await requireSessionExecution(input.execution, input.lease);
  return recordBuiltinCommerceProposal(input, origin, {
    request: action,
    resourceId: action.paymentAttemptId,
    buildDraft: () => buildUnplacedCaptureActionDraft(action),
  });
}

/** Proposes the record of a KOMOJU refund of an order that the session read. */
export async function proposeProviderRefundForHarness(
  input: SessionToolContext,
  request: ProviderRefundProposalRequest,
  origin?: CommerceActionProposalOrigin,
): Promise<unknown> {
  await requireSessionExecution(input.execution, input.lease);
  const orderId = observed(
    input,
    "order",
    request.orderId,
    request.expectedRevision,
  );
  if (orderId === null)
    throw new OrderRefundRequestError(
      "Read this order with commerce_entity_context first. Give its id and the revision that you read.",
    );
  const merchant = await openMerchant(input, "provider refund");
  const providerOrderId =
    commerceProviderResourceId(merchant.merchantId, orderId) ?? orderId;
  const action = await planProviderRefundAction(
    merchant.client,
    merchant.merchantId,
    {
      orderId: providerOrderId,
      expectedOrderRevision: request.expectedRevision,
      amountMinor: request.amountMinor,
      providerRefundReference: request.providerRefundReference,
      reason: request.reason,
    },
  );
  await requireSessionExecution(input.execution, input.lease);
  return recordBuiltinCommerceProposal(input, origin, {
    request: action,
    resourceId: action.orderId,
    buildDraft: () => buildOrderRefundActionDraft(action),
  });
}

function observed(
  input: SessionToolContext,
  entityType: string,
  entityId: string,
  revision: number,
): string | null {
  return sessionObservedCommerceEntityId({
    sql: input.storage.sql,
    organisationId: String(input.execution.scope.organisationId),
    sessionId: String(input.assignment.sessionId),
    entityType,
    entityId,
    revision,
  });
}

/** The Kiji Checkout merchant of the session, reached as the session. */
async function openMerchant(
  input: SessionToolContext,
  label: string,
): Promise<Readonly<{ client: CommerceAdminClient; merchantId: string }>> {
  const organisationId = input.execution.scope.organisationId;
  const authority = await resolveOrganisationCommerceSystemAuthority({
    db: input.execution.scope.database,
    organisationId,
  });
  if (!authority.ok || authority.value.provider !== "commerce")
    throw new Error(`${label} proposal needs Kiji Checkout`);
  const binding = await resolveCommerceMerchantBinding({
    db: input.execution.scope.database,
    organisationId,
    integrationAccountId: authority.value.integrationAccountId,
  });
  if (!binding.ok) throw new Error(`${label} merchant binding unavailable`);
  const client = createCommerceClient(
    input.env,
    admittedSessionOperation(
      input.execution,
      input.lease,
      input.env.COMMERCE.fetch.bind(input.env.COMMERCE),
    ),
    { kind: "organisation", organisationId: String(organisationId) },
  );
  if (client === null) throw new Error(`${label} Commerce unavailable`);
  await requireSessionExecution(input.execution, input.lease);
  return { client, merchantId: binding.value.merchantId };
}
