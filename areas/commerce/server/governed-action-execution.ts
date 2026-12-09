// The engine calls of the five governed actions (Refactor 19, step 3): a
// product description, a listing, an offer price, an order cancellation and
// a tracking attachment. Each call runs the command that the approval signed,
// under the action's idempotency key, or reads its receipt. The engine checks
// each revision that the approval signed and refuses a stale one.
import type {
  CommerceAdminClient,
  CommerceMutationErrorV1,
  CommerceMutationReceiptV1,
} from "@kiji-kinetics/commerce-client";
import type { CommerceEngineProviderReceipt } from "@kiji-kinetics/control-api";
import type { CommerceActionPath } from "@kiji-kinetics/area-commerce-contract/server/action-requests";
import type { CommerceProviderExecutionError } from "@kiji-kinetics/area-commerce-contract/server/commerce-provider";
import { commerceProviderResourceId } from "@kiji-kinetics/area-commerce-contract/server/resource-ids";
import type { FlowDecision } from "@kiji-kinetics/authority/policy/index";
import type { Result } from "@kiji-kinetics/kernel/result";
import type { Variant, VariantBy } from "@kiji-kinetics/type-utils";
import {
  commerceReceipt,
  engineCommandResult,
  readCommittedCommand,
  type CommerceMutationReceiptReconciliation,
  type EngineCommandResult,
  type EngineReceiptProjectionKind,
} from "./engine-receipt";
import type { GovernedActionRequest } from "./governed-action-targets";

type GovernedActionPath = Variant<
  CommerceActionPath,
  GovernedActionRequest["kind"]
>;

type GovernedEngineOutcome =
  | Readonly<{ kind: "settled"; receipt: CommerceEngineProviderReceipt }>
  | Readonly<{ kind: "absent" }>
  | Readonly<{ kind: "indeterminate" }>;

type GovernedCall = Readonly<{
  client: CommerceAdminClient;
  merchantId: string;
  idempotencyKey: string;
  actionNonce: string;
  flowDecision: Variant<FlowDecision, "allow">;
  /** Execute runs the command; reconcile reads what it came to. */
  mode: "execute" | "reconcile";
}>;

type GovernedResult = Result<
  GovernedEngineOutcome,
  CommerceProviderExecutionError
>;

/**
 * Runs or reconciles one approved governed action. A price change and a
 * tracking attachment run again to reconcile: the engine replays the receipt
 * of the action's key and applies nothing twice. The other three read the
 * receipt of the key.
 */
export function runGovernedEngineAction(
  call: GovernedCall,
  path: GovernedActionPath,
): Promise<GovernedResult> {
  switch (path.kind) {
    case "update_product_description":
      return updateProductDescription(call, path);
    case "publish_catalog_listing":
      return publishCatalogListing(call, path);
    case "adjust_offer_price":
      return adjustOfferPrice(call, path);
    case "cancel_order":
      return cancelOrder(call, path);
    case "attach_tracking":
      return attachTracking(call, path);
  }
}

/** The id of a refund that an approved action starts. */
export function commerceRefundAttemptId(actionNonce: string): string {
  return `refund_attempt_${actionNonce}`;
}

async function updateProductDescription(
  call: GovernedCall,
  path: Variant<GovernedActionPath, "update_product_description">,
): Promise<GovernedResult> {
  const productId = commerceProviderResourceId(call.merchantId, path.productId);
  if (productId === null) return outcome({ kind: "absent" });
  const receipt = (committed: CommerceMutationReceiptV1) =>
    governedReceipt(call, committed, path.productId, "product");
  if (call.mode === "reconcile")
    return committedOutcome(
      await readCommittedCommand(call.client, {
        merchantId: call.merchantId,
        idempotencyKey: call.idempotencyKey,
        commandKind: "update_product_description",
        resource: { kind: "product", id: productId },
      }),
      receipt,
    );
  const merchant = await call.client.readMerchantRevision(call.merchantId);
  if (!merchant.ok) return outcome({ kind: "indeterminate" });
  return commandOutcome(
    call,
    engineCommandResult(
      await call.client.updateProductDescription({
        merchantId: call.merchantId,
        expectedMerchantRevision: merchant.value.merchantRevision,
        productId,
        expectedProductRevision: path.productRevision,
        description: path.description,
        idempotencyKey: call.idempotencyKey,
      }),
    ),
    receipt,
  );
}

async function publishCatalogListing(
  call: GovernedCall,
  path: Variant<GovernedActionPath, "publish_catalog_listing">,
): Promise<GovernedResult> {
  const id = (canonical: string) =>
    commerceProviderResourceId(call.merchantId, canonical);
  const productId = id(path.productId);
  const variantId = id(path.variantId);
  const offerId = id(path.offerId);
  const salesChannelId = id(path.salesChannelId);
  if (
    productId === null ||
    variantId === null ||
    offerId === null ||
    salesChannelId === null
  )
    return outcome({ kind: "absent" });
  const receipt = (committed: CommerceMutationReceiptV1) =>
    governedReceipt(call, committed, path.offerId, "offer");
  if (call.mode === "reconcile")
    return committedOutcome(
      await readCommittedCommand(call.client, {
        merchantId: call.merchantId,
        idempotencyKey: call.idempotencyKey,
        commandKind: "publish_catalog_listing",
        resource: { kind: "offer", id: offerId },
      }),
      receipt,
    );
  return commandOutcome(
    call,
    engineCommandResult(
      await call.client.publishCatalogListing({
        merchantId: call.merchantId,
        idempotencyKey: call.idempotencyKey,
        productId,
        productRevision: path.productRevision,
        variantId,
        variantRevision: path.variantRevision,
        offerId,
        offerRevision: path.offerRevision,
        salesChannelId,
        salesChannelRevision: path.salesChannelRevision,
      }),
    ),
    receipt,
  );
}

async function adjustOfferPrice(
  call: GovernedCall,
  path: Variant<GovernedActionPath, "adjust_offer_price">,
): Promise<GovernedResult> {
  const offerId = commerceProviderResourceId(call.merchantId, path.offerId);
  if (offerId === null) return outcome({ kind: "absent" });
  return commandOutcome(
    call,
    engineCommandResult(
      await call.client.adjustOfferPrice({
        merchantId: call.merchantId,
        idempotencyKey: call.idempotencyKey,
        offerId,
        expectedOfferRevision: path.expectedOfferRevision,
        expectedPolicyRevision: path.expectedPolicyRevision,
        proposedPriceMinor: path.proposedPriceMinor,
        currency: path.currency,
      }),
    ),
    (committed) => governedReceipt(call, committed, path.offerId, "offer"),
  );
}

async function attachTracking(
  call: GovernedCall,
  path: Variant<GovernedActionPath, "attach_tracking">,
): Promise<GovernedResult> {
  const orderId = commerceProviderResourceId(call.merchantId, path.orderId);
  const fulfillmentId = commerceProviderResourceId(
    call.merchantId,
    path.fulfillmentId,
  );
  const shipmentId = commerceProviderResourceId(
    call.merchantId,
    path.shipmentId,
  );
  if (orderId === null || fulfillmentId === null || shipmentId === null)
    return outcome({ kind: "absent" });
  return commandOutcome(
    call,
    engineCommandResult(
      await call.client.attachFulfillmentTracking({
        merchantId: call.merchantId,
        expectedMerchantRevision: path.merchantRevision,
        idempotencyKey: call.idempotencyKey,
        orderId,
        fulfillmentId,
        fulfillmentRevision: path.fulfillmentRevision,
        shipmentId,
        shipmentRevision: path.shipmentRevision,
        trackingNumber: path.trackingNumber,
      }),
    ),
    (committed) =>
      governedReceipt(call, committed, path.fulfillmentId, "fulfillment"),
  );
}

/**
 * Cancels the order as the approval signed: with a refund of its payment in
 * full, or with no refund for a counter sale that is refunded already. The
 * receipt names the order at the revision that the approval signed, and the
 * record that the engine's receipt names: the refund attempt that the
 * cancellation started, or the order when no money goes back.
 */
async function cancelOrder(
  call: GovernedCall,
  path: Variant<GovernedActionPath, "cancel_order">,
): Promise<GovernedResult> {
  const { execution } = path;
  if (execution.kind === "provider_managed")
    return {
      ok: false,
      error: { code: "commerce_action_provider_unsupported" },
    };
  const orderId = commerceProviderResourceId(call.merchantId, path.resourceId);
  if (
    orderId === null ||
    execution.paymentId.length === 0 ||
    execution.fulfillmentId.length === 0
  )
    return outcome({ kind: "absent" });
  const refundAttemptId = commerceRefundAttemptId(call.actionNonce);
  // The engine's own refund field: absent for the payment's own way.
  const refund =
    execution.kind !== "commerce_counter_sale" ||
    execution.refundWay === "provider" ||
    execution.refundWay === "cash"
      ? undefined
      : execution.refundWay;
  const committedResource =
    refund === "none"
      ? ({ kind: "commerce_order", id: orderId } as const)
      : ({ kind: "refund_attempt", id: refundAttemptId } as const);
  const receipt = (
    committed: CommerceMutationReceiptV1,
  ): CommerceEngineProviderReceipt | null =>
    committed.commandKind === "cancel_order" &&
    committed.resource.kind === committedResource.kind &&
    committed.resource.id === committedResource.id
      ? {
          kind: "commerce_provider_receipt",
          provider: "commerce",
          receiptId: committed.receiptId,
          effectId: committed.effectId,
          actionNonce: call.actionNonce,
          flowBindingDigest: call.flowDecision.flowBindingDigest,
          decisionDigest: call.flowDecision.decisionDigest,
          eventId: committed.deliveryId,
          resourceId: path.resourceId,
          projectionKind: "commerce_order",
          revision: path.expectedRevision,
          status: "accepted",
          merchantId: committed.merchantId,
          merchantRevision: committed.merchantRevision,
          providerResource: {
            ...committedResource,
            revision: committed.resource.revision,
          },
          observedAt: committed.committedAt,
        }
      : null;
  if (call.mode === "reconcile")
    return committedOutcome(
      await readCommittedCommand(call.client, {
        merchantId: call.merchantId,
        idempotencyKey: call.idempotencyKey,
        commandKind: "cancel_order",
        resource: committedResource,
      }),
      receipt,
    );
  const result = engineCommandResult(
    await call.client.cancelOrder({
      merchantId: call.merchantId,
      expectedMerchantRevision: execution.merchantRevision,
      idempotencyKey: call.idempotencyKey,
      orderId,
      orderRevision: path.expectedRevision,
      paymentId: execution.paymentId,
      paymentRevision: execution.paymentRevision,
      fulfillmentId: execution.fulfillmentId,
      fulfillmentRevision: execution.fulfillmentRevision,
      refundAttemptId,
      reason: path.reason,
      ...(refund === undefined ? {} : { refund }),
    }),
  );
  // Commerce cancels a made-to-order order until its preparation ends. A
  // ticket that staff completed refuses the cancellation: its stock was used.
  return result.status === "rejected" && preparationEnded(result.error)
    ? { ok: false, error: { code: "commerce_action_order_has_prepared_lines" } }
    : commandOutcome(call, result, receipt);
}

function preparationEnded(error: CommerceMutationErrorV1): boolean {
  return (
    error.code === "invalid_transition" &&
    error.machine === "preparation_ticket" &&
    error.event === "cancel"
  );
}

/**
 * What one command came to. A refusal changed nothing. A refusal of a stale
 * revision while the action runs tells the person that a record changed
 * since the proposal. While it reconciles, a refusal lets the action run
 * again, so that its run gives the answer.
 */
function commandOutcome(
  call: GovernedCall,
  result: EngineCommandResult,
  receipt: (
    committed: CommerceMutationReceiptV1,
  ) => CommerceEngineProviderReceipt | null,
): GovernedResult {
  switch (result.status) {
    case "unavailable":
      return outcome({ kind: "indeterminate" });
    case "rejected":
      return call.mode === "execute" &&
        (result.error.code === "stale_resource_revision" ||
          result.error.code === "stale_merchant_revision")
        ? {
            ok: false,
            error: {
              code: "commerce_action_revision_stale",
              expected: result.error.expected,
              actual: result.error.actual,
            },
          }
        : outcome({ kind: "absent" });
    case "applied":
    case "replayed":
      return committedOutcome(
        { kind: "committed", receipt: result.receipt },
        receipt,
      );
  }
}

/** A receipt that names another change leaves the outcome unknown. */
function committedOutcome(
  reconciliation: CommerceMutationReceiptReconciliation,
  receipt: (
    committed: CommerceMutationReceiptV1,
  ) => CommerceEngineProviderReceipt | null,
): GovernedResult {
  if (reconciliation.kind !== "committed") return outcome(reconciliation);
  const settled = receipt(reconciliation.receipt);
  return outcome(
    settled === null
      ? { kind: "indeterminate" }
      : { kind: "settled", receipt: settled },
  );
}

function governedReceipt(
  call: GovernedCall,
  committed: CommerceMutationReceiptV1,
  resourceId: string,
  projectionKind: EngineReceiptProjectionKind,
): VariantBy<
  CommerceEngineProviderReceipt,
  "projectionKind",
  EngineReceiptProjectionKind
> {
  return commerceReceipt({
    receipt: committed,
    actionNonce: call.actionNonce,
    resourceId,
    projectionKind,
    flowDecision: call.flowDecision,
  });
}

function outcome(value: GovernedEngineOutcome): GovernedResult {
  return { ok: true, value };
}
