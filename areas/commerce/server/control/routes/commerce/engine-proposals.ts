// The proposals of a person that Commerce, not a local record, checks: the
// record of a refund that staff made in KOMOJU and the resolution of a payment
// that placed no order (Plan 98 Slice 3, the Orders page), and the price step
// of the Bakes page (Plan 106 D12). The route reads Commerce now and freezes
// the exact change, so that the approval signs it.
import { ACTION_PROPOSAL_EXPIRY_MS } from "@kiji-kinetics/authority/actors/action-ledger";
import type { ProviderCapabilityDefinition } from "@kiji-kinetics/authority/authorization/access-grants/capability-key";
import { resolveCommerceMerchantBinding } from "@kiji-kinetics/connections/data/commerce-merchant-binding";
import { resolveOrganisationCommerceSystemAuthority } from "@kiji-kinetics/connections/data/organisation-commerce-system";
import { createCommerceClient } from "@kiji-kinetics/area-commerce-contract/server/client";
import type {
  ChangeMenuPriceAction,
  CommerceActionError,
} from "@kiji-kinetics/area-commerce-contract/server/action-requests";
import { ToolRequestError } from "@kiji-kinetics/agent-tools/errors";
import type { Result } from "@kiji-kinetics/kernel/result";
import { controlError, controlJson } from "@kiji-kinetics/control/worker/http";
import {
  buildMenuPriceActionDraft,
  buildOrderRefundActionDraft,
  buildUnplacedCaptureActionDraft,
} from "../../../action-model";
import {
  parseChangeMenuPriceRequest,
  planMenuPriceAction,
} from "../../../menu-price-action";
import {
  isProviderRefundReference,
  planProviderRefundAction,
  type ProviderRefundRecordRequest,
} from "../../../order-refund-action";
import {
  parseUnplacedCaptureResolutionRequest,
  planCaptureResolutionAction,
  type UnplacedCaptureResolutionRequest,
} from "../../../unplaced-capture-action";
import {
  recordMerchantProposal,
  type MerchantProposalAdmission,
} from "./merchant-proposal";

export type EngineProposalRequest =
  | (Readonly<{ kind: "record_provider_refund" }> & ProviderRefundRecordRequest)
  | (Readonly<{ kind: "resolve_unplaced_capture" }> &
      UnplacedCaptureResolutionRequest)
  | ChangeMenuPriceAction;

function invalid(field: string): Result<never, CommerceActionError> {
  return { ok: false, error: { code: "commerce_action_invalid", field } };
}

/**
 * The request of the Orders page, or null for another kind. A resolution
 * names only the capture and the outcome: the route reads the money.
 */
export function parseEngineProposalRequest(
  body: Record<string, unknown>,
): Result<EngineProposalRequest, CommerceActionError> | null {
  if (body.kind === "change_menu_price")
    return parseChangeMenuPriceRequest(body);
  if (body.kind === "resolve_unplaced_capture") {
    // A signed resolution carries its money; the page sends none.
    if ("amountMinor" in body) return null;
    const request = parseUnplacedCaptureResolutionRequest(body);
    return request.ok
      ? {
          ok: true,
          value: { kind: "resolve_unplaced_capture", ...request.value },
        }
      : request;
  }
  if (body.kind !== "record_provider_refund") return null;
  if (typeof body.orderId !== "string" || body.orderId.length === 0)
    return invalid("orderId");
  if (
    typeof body.expectedOrderRevision !== "number" ||
    !Number.isSafeInteger(body.expectedOrderRevision) ||
    body.expectedOrderRevision < 1
  )
    return invalid("expectedOrderRevision");
  if (
    typeof body.amountMinor !== "number" ||
    !Number.isSafeInteger(body.amountMinor) ||
    body.amountMinor < 1
  )
    return invalid("amountMinor");
  if (!isProviderRefundReference(body.providerRefundReference))
    return invalid("providerRefundReference");
  if (
    typeof body.reason !== "string" ||
    body.reason.trim().length === 0 ||
    body.reason.length > 256
  )
    return invalid("reason");
  return {
    ok: true,
    value: {
      kind: "record_provider_refund",
      orderId: body.orderId,
      expectedOrderRevision: body.expectedOrderRevision,
      amountMinor: body.amountMinor,
      providerRefundReference: body.providerRefundReference,
      reason: body.reason.trim(),
    },
  };
}

/** Plans the change against Commerce now, then records the proposal. */
export async function proposeEngineAction(
  admission: MerchantProposalAdmission,
  request: EngineProposalRequest,
  refused: (
    error: Readonly<{ code: string; detail?: string }>,
    capability: ProviderCapabilityDefinition,
  ) => Promise<Response>,
): Promise<Response> {
  const { env, authorized } = admission;
  const authority = await resolveOrganisationCommerceSystemAuthority({
    db: authorized.executionScope.database,
    organisationId: authorized.organisationId,
  });
  if (!authority.ok || authority.value.provider !== "commerce")
    return controlError("commerce_action_provider_unsupported", 409);
  const binding = await resolveCommerceMerchantBinding({
    db: authorized.executionScope.database,
    organisationId: authorized.organisationId,
    integrationAccountId: authority.value.integrationAccountId,
  });
  if (!binding.ok) return controlError("commerce_binding_missing", 503);
  const client = createCommerceClient(env, undefined, {
    kind: "organisation",
    organisationId: String(authorized.organisationId),
    actor: String(authorized.membership.personId),
  });
  if (client === null) return controlError("commerce_unavailable", 503);
  const merchantId = binding.value.merchantId;
  let planned;
  try {
    planned =
      request.kind === "change_menu_price"
        ? await planMenuPriceAction(client, merchantId, request)
        : request.kind === "resolve_unplaced_capture"
          ? await planCaptureResolutionAction(client, merchantId, request)
          : await planProviderRefundAction(client, merchantId, request);
  } catch (error) {
    if (error instanceof ToolRequestError)
      return controlJson(
        { ok: false, error: "commerce_action_refused", message: error.message },
        409,
      );
    return controlError("commerce_unavailable", 503);
  }
  const draft =
    planned.kind === "change_menu_price"
      ? await buildMenuPriceActionDraft(planned)
      : planned.kind === "resolve_unplaced_capture"
        ? await buildUnplacedCaptureActionDraft(planned)
        : await buildOrderRefundActionDraft(planned);
  if (!draft.ok) return controlError("commerce_action_invalid", 422);
  const now = Date.now();
  return recordMerchantProposal(admission, {
    action: planned,
    draft: draft.value,
    integrationAccountId: authority.value.integrationAccountId,
    authority: {
      kind: "commerce_system",
      system: authority.value.commerceSystem.kind,
      revision: authority.value.commerceSystem.revision,
      integrationAccountId: authority.value.integrationAccountId,
    },
    provenance: null,
    purpose: "merchant commerce action",
    workspaceRevision: `commerce:${authority.value.integrationAccountId}`,
    expiresAt: now + ACTION_PROPOSAL_EXPIRY_MS,
    sourceRevision:
      planned.kind === "change_menu_price"
        ? planned.expectedOfferRevision
        : planned.kind === "resolve_unplaced_capture"
          ? planned.expectedRevision
          : planned.expectedOrderRevision,
    now,
    refused,
  });
}
