import { DESCRIPTION_LIMIT } from "@kiji-kinetics/product-description-crdt/limits";

import type { OrganisationId } from "@kiji-kinetics/kernel/ids";
import type {
  CanonicalActionDraft,
  LedgerCanonicalAction,
} from "@kiji-kinetics/authority/actors/action-ledger";
import type { Result } from "@kiji-kinetics/kernel/result";
import {
  orderRefundActionPath,
  orderRefundVerb,
  parseOrderRefundAction,
  parseOrderRefundActionPath,
} from "./order-refund-action";
import {
  RESOLVE_UNPLACED_CAPTURE_VERB,
  parseResolveUnplacedCaptureAction,
  parseResolveUnplacedCaptureActionPath,
  resolveUnplacedCaptureActionPath,
} from "./unplaced-capture-action";
import {
  CHECKOUT_DESIGN_CHANGE_VERB,
  checkoutDesignActionPath,
  parseChangeCheckoutDesignAction,
  parseCheckoutDesignActionPath,
} from "./checkout-design-action";
import {
  CHECKOUT_ROUTES_CHANGE_VERB,
  checkoutRoutesActionPath,
  parseChangeCheckoutRoutesAction,
  parseCheckoutRoutesActionPath,
} from "./checkout-routes-action";
import {
  parseStockOperationAction,
  parseStockOperationActionPath,
  stockOperationActionPath,
  stockOperationExpectedRevision,
  stockOperationResourceId,
  stockOperationVerb,
} from "@kiji-kinetics/area-kitchen-contract/server/stock-action";
import type { StockOperationAction } from "@kiji-kinetics/area-commerce-contract/server/stock-operations";
import {
  CAFE_MENU_PUBLISH_VERB,
  cafeMenuActionPath,
  parseCafeMenuActionPath,
  parsePublishCafeMenuRequest,
} from "./cafe-menu-action";
import {
  MENU_PRICE_CHANGE_VERB,
  menuPriceActionPath,
  parseChangeMenuPriceRequest,
  parseMenuPriceActionPath,
} from "./menu-price-action";
import {
  reconcileActionExecution,
  type ActionLedgerEntry,
  type ActionLedgerError,
} from "@kiji-kinetics/authority/actors/action-ledger";
import type { Variant } from "@kiji-kinetics/type-utils";
import {
  hasExactKeys,
  isPositiveInteger,
  isRecord,
  positiveIntegerOrNull,
  sha256Hex,
} from "@kiji-kinetics/std";
import type { CommerceProviderReceipt } from "@kiji-kinetics/control-api";
import type { CommerceProviderReceiptError } from "@kiji-kinetics/area-commerce-contract/server/provider-receipts";
import type {
  ChangeMenuPriceAction,
  CommerceActionError,
  CommerceActionPath,
  CommerceActionRequest,
  CommerceCancellationAuthority,
  CommerceCancellationRequest,
  OrderRefundAction,
  PublishCafeMenuAction,
  ResolveUnplacedCaptureAction,
  ChangeCheckoutDesignAction,
  ChangeCheckoutPaymentRoutesAction,
} from "@kiji-kinetics/area-commerce-contract/server/action-requests";
import {
  COMMERCE_COUNTER_REFUND_WAYS,
  isCommerceCancellationReason,
} from "@kiji-kinetics/area-commerce-contract/server/action-requests";
import type { GovernedActionRequest } from "./governed-action-targets";

export type {
  CommerceActionPath,
  CommerceActionRequest,
  CommerceCancellationAuthority,
} from "@kiji-kinetics/area-commerce-contract/server/action-requests";

export type CommerceEntityPlaneActionPath = {
  readonly kind: "patch_commerce_list_entry";
  readonly entryId: string;
  readonly listId: string;
  readonly expectedRevision: number;
  readonly expectedListRevision: number;
};

export type CommerceProviderReceiptReconciliationError =
  | CommerceProviderReceiptError
  | ActionLedgerError
  | { readonly code: "commerce_provider_receipt_action_mismatch" };

export function reconcileCommerceProviderReceipt(
  sql: SqlStorage,
  input: {
    readonly organisationId: OrganisationId;
    readonly nonce: string;
    readonly receipt: CommerceProviderReceipt;
    readonly now: number;
  },
): Result<ActionLedgerEntry, CommerceProviderReceiptReconciliationError> {
  if (input.receipt.actionNonce !== input.nonce) {
    return {
      ok: false,
      error: { code: "commerce_provider_receipt_action_mismatch" },
    };
  }
  // An engine receipt is the receipt of an accepted effect.
  return reconcileActionExecution(sql, {
    organisationId: input.organisationId,
    nonce: input.nonce,
    outcome: "confirmed",
    providerResult: JSON.stringify(input.receipt),
    now: input.now,
  });
}

export function parseCommerceActionRequest(
  raw: unknown,
): Result<CommerceActionRequest, CommerceActionError> {
  if (!isRecord(raw) || typeof raw.kind !== "string") {
    return invalid("kind");
  }
  if (raw.kind === "publish_cafe_menu") {
    return parsePublishCafeMenuRequest(raw);
  }
  if (raw.kind === "change_menu_price") {
    return parseChangeMenuPriceRequest(raw);
  }
  if (raw.kind === "refund_order") {
    return parseOrderRefundAction(raw);
  }
  if (raw.kind === "resolve_unplaced_capture") {
    return parseResolveUnplacedCaptureAction(raw);
  }
  if (raw.kind === "change_checkout_payment_routes") {
    return parseChangeCheckoutRoutesAction(raw);
  }
  if (raw.kind === "change_checkout_design") {
    return parseChangeCheckoutDesignAction(raw);
  }
  if (raw.kind === "stock_operation") {
    return parseStockOperationAction(raw);
  }
  if (raw.kind === "publish_catalog_listing") {
    return parsePublishRequest(raw);
  }
  if (raw.kind === "update_product_description") {
    return parseUpdateProductDescriptionRequest(raw);
  }
  if (raw.kind === "cancel_order") {
    return parseCancelRequest(raw);
  }
  if (raw.kind === "attach_tracking") {
    return parseAttachTrackingRequest(raw);
  }
  if (raw.kind === "adjust_offer_price") {
    return parseAdjustOfferPriceRequest(raw);
  }
  if (raw.kind === "submit_supplier_payout") {
    return parseSubmitSupplierPayoutRequest(raw);
  }
  if (raw.kind === "resume_supplier_payout_funding") {
    return parseResumeSupplierPayoutFundingRequest(raw);
  }
  return invalid("kind");
}

/**
 * A payout submission request.
 *
 * The digest is required to be a digest, not merely a string: it is the proof
 * of which economics were approved, and a malformed one could never match the
 * payout it claims to authorize.
 */
function parseSubmitSupplierPayoutRequest(
  raw: Record<string, unknown>,
): Result<CommerceActionRequest, CommerceActionError> {
  const payoutId = text(raw.payoutId) ? raw.payoutId : null;
  if (payoutId === null) return invalid("payoutId");
  if (!isPositiveInteger(raw.expectedPayoutRevision))
    return invalid("expectedPayoutRevision");
  if (
    typeof raw.approvalDigest !== "string" ||
    !/^[a-f0-9]{64}$/u.test(raw.approvalDigest)
  ) {
    return invalid("approvalDigest");
  }
  return {
    ok: true,
    value: {
      kind: "submit_supplier_payout",
      payoutId,
      expectedPayoutRevision: raw.expectedPayoutRevision,
      approvalDigest: raw.approvalDigest,
    },
  };
}

function parseResumeSupplierPayoutFundingRequest(
  raw: Record<string, unknown>,
): Result<CommerceActionRequest, CommerceActionError> {
  const payoutId = text(raw.payoutId) ? raw.payoutId : null;
  if (payoutId === null) return invalid("payoutId");
  if (!isPositiveInteger(raw.expectedPayoutRevision))
    return invalid("expectedPayoutRevision");
  if (
    typeof raw.approvalDigest !== "string" ||
    !/^[a-f0-9]{64}$/u.test(raw.approvalDigest)
  ) {
    return invalid("approvalDigest");
  }
  if (!text(raw.attemptId)) return invalid("attemptId");
  if (!text(raw.providerTransferId)) return invalid("providerTransferId");
  return {
    ok: true,
    value: {
      kind: "resume_supplier_payout_funding",
      payoutId,
      expectedPayoutRevision: raw.expectedPayoutRevision,
      approvalDigest: raw.approvalDigest,
      attemptId: raw.attemptId,
      providerTransferId: raw.providerTransferId,
    },
  };
}

export function parseCommerceCancellationAuthority(
  raw: unknown,
): Result<CommerceCancellationAuthority, CommerceActionError> {
  if (isRecord(raw) && raw.kind === "commerce_counter_sale")
    return parseCounterSaleCancellationAuthority(raw);
  if (
    !isRecord(raw) ||
    !hasExactKeys(raw, [
      "kind",
      "merchantRevision",
      "paymentId",
      "paymentRevision",
      "fulfillmentId",
      "fulfillmentRevision",
      "checkoutProfileId",
      "checkoutProfileRevision",
      "refundPolicyId",
      "refundAmountMinor",
      "refundCurrency",
    ])
  ) {
    return invalid("authority");
  }
  if (raw.kind !== "commerce_full_refund") return invalid("authority.kind");
  const merchantRevision = positiveIntegerOrNull(raw.merchantRevision);
  if (merchantRevision === null) return invalid("authority.merchantRevision");
  const paymentId = text(raw.paymentId) ? raw.paymentId : null;
  if (paymentId === null) return invalid("authority.paymentId");
  const paymentRevision = positiveIntegerOrNull(raw.paymentRevision);
  if (paymentRevision === null) return invalid("authority.paymentRevision");
  const fulfillmentId = text(raw.fulfillmentId) ? raw.fulfillmentId : null;
  if (fulfillmentId === null) return invalid("authority.fulfillmentId");
  const fulfillmentRevision = positiveIntegerOrNull(raw.fulfillmentRevision);
  if (fulfillmentRevision === null)
    return invalid("authority.fulfillmentRevision");
  const checkoutProfileId = text(raw.checkoutProfileId)
    ? raw.checkoutProfileId
    : null;
  if (checkoutProfileId === null) return invalid("authority.checkoutProfileId");
  const checkoutProfileRevision = positiveIntegerOrNull(
    raw.checkoutProfileRevision,
  );
  if (checkoutProfileRevision === null)
    return invalid("authority.checkoutProfileRevision");
  const refundPolicyId = text(raw.refundPolicyId) ? raw.refundPolicyId : null;
  if (refundPolicyId === null) return invalid("authority.refundPolicyId");
  const refundAmountMinor = positiveIntegerOrNull(raw.refundAmountMinor);
  if (refundAmountMinor === null) return invalid("authority.refundAmountMinor");
  if (!currencyCode(raw.refundCurrency))
    return invalid("authority.refundCurrency");
  return {
    ok: true,
    value: {
      kind: "commerce_full_refund",
      merchantRevision,
      paymentId,
      paymentRevision,
      fulfillmentId,
      fulfillmentRevision,
      checkoutProfileId,
      checkoutProfileRevision,
      refundPolicyId,
      refundAmountMinor,
      refundCurrency: raw.refundCurrency,
    },
  };
}

/**
 * The authority of a counter sale's cancellation. A refund way that returns
 * money names an amount above zero; `none` names zero.
 */
function parseCounterSaleCancellationAuthority(
  raw: Record<string, unknown>,
): Result<CommerceCancellationAuthority, CommerceActionError> {
  if (
    !hasExactKeys(raw, [
      "kind",
      "merchantRevision",
      "paymentId",
      "paymentRevision",
      "fulfillmentId",
      "fulfillmentRevision",
      "refundWay",
      "refundAmountMinor",
      "refundCurrency",
    ])
  )
    return invalid("authority");
  const merchantRevision = positiveIntegerOrNull(raw.merchantRevision);
  if (merchantRevision === null) return invalid("authority.merchantRevision");
  if (!text(raw.paymentId)) return invalid("authority.paymentId");
  const paymentRevision = positiveIntegerOrNull(raw.paymentRevision);
  if (paymentRevision === null) return invalid("authority.paymentRevision");
  if (!text(raw.fulfillmentId)) return invalid("authority.fulfillmentId");
  const fulfillmentRevision = positiveIntegerOrNull(raw.fulfillmentRevision);
  if (fulfillmentRevision === null)
    return invalid("authority.fulfillmentRevision");
  const refundWay = COMMERCE_COUNTER_REFUND_WAYS.find(
    (way) => way === raw.refundWay,
  );
  if (refundWay === undefined) return invalid("authority.refundWay");
  const refundAmountMinor = raw.refundAmountMinor;
  if (
    typeof refundAmountMinor !== "number" ||
    !Number.isSafeInteger(refundAmountMinor) ||
    (refundWay === "none" ? refundAmountMinor !== 0 : refundAmountMinor <= 0)
  )
    return invalid("authority.refundAmountMinor");
  if (!currencyCode(raw.refundCurrency))
    return invalid("authority.refundCurrency");
  return {
    ok: true,
    value: {
      kind: "commerce_counter_sale",
      merchantRevision,
      paymentId: raw.paymentId,
      paymentRevision,
      fulfillmentId: raw.fulfillmentId,
      fulfillmentRevision,
      refundWay,
      refundAmountMinor,
      refundCurrency: raw.refundCurrency,
    },
  };
}

/**
 * A cancellation that leaves the buyer with all of the money back: a full
 * refund, or no refund for a counter sale that is refunded already. The
 * authority comes from the engine's order at the revision that the request
 * names: its payment, its fulfillment and the money that goes back.
 */
export async function buildCommerceCancellationActionDraft(
  input: Readonly<{
    readonly request: CommerceCancellationRequest;
    readonly authority: CommerceCancellationAuthority;
  }>,
): Promise<Result<CanonicalActionDraft, CommerceActionError>> {
  if (input.request.refund !== "full") return invalid("refund");
  if (!input.request.restock) return invalid("restock");
  if (input.request.notifyCustomer) return invalid("notifyCustomer");
  if (input.request.note !== null) return invalid("note");

  const authority = parseCommerceCancellationAuthority(input.authority);
  if (!authority.ok) return authority;

  const path: CommerceActionPath = {
    kind: "cancel_order",
    resourceId: input.request.resourceId,
    expectedRevision: input.request.expectedRevision,
    reason: input.request.reason,
    refund: input.request.refund,
    restock: input.request.restock,
    notifyCustomer: input.request.notifyCustomer,
    note: input.request.note,
    execution: authority.value,
  };
  const pathValue = cancellationPath(path);
  // A cancellation with no refund moves no money.
  const amountValue =
    authority.value.refundAmountMinor === 0
      ? null
      : canonicalAmountValue(
          authority.value.refundAmountMinor,
          authority.value.refundCurrency,
        );
  if (amountValue === null && authority.value.refundAmountMinor !== 0)
    return invalid("authority.refundCurrency");
  const argsHash = await sha256Hex(JSON.stringify(pathValue));
  return {
    ok: true,
    value: {
      host: "pantry.commerce",
      verb: "commerce.order.cancel",
      path: pathValue,
      argsHash,
      amount: amountValue,
      resourceKey: `commerce:cancel_order:${input.request.resourceId}`,
    },
  };
}

/** A governed action other than a cancellation moves no money. */
export function buildCommerceActionDraft(
  request: Exclude<GovernedActionRequest, CommerceCancellationRequest>,
): Promise<Result<CanonicalActionDraft, CommerceActionError>> {
  return buildActionRequestDraft(request);
}

/** A refund names its money on the ledger, as a cancellation does. */
export async function buildOrderRefundActionDraft(
  request: OrderRefundAction,
): Promise<Result<CanonicalActionDraft, CommerceActionError>> {
  const draft = await buildActionRequestDraft(request);
  if (!draft.ok) return draft;
  const amount = canonicalAmountValue(request.amountMinor, request.currency);
  if (amount === null) return invalid("currency");
  return { ok: true, value: { ...draft.value, amount } };
}

/** A change of the checkout moves no money. */
export function buildCheckoutChangeActionDraft(
  request: ChangeCheckoutPaymentRoutesAction | ChangeCheckoutDesignAction,
): Promise<Result<CanonicalActionDraft, CommerceActionError>> {
  return buildActionRequestDraft(request);
}

/** A resolution moves no money: the provider already took or returned it. */
export function buildUnplacedCaptureActionDraft(
  request: ResolveUnplacedCaptureAction,
): Promise<Result<CanonicalActionDraft, CommerceActionError>> {
  return buildActionRequestDraft(request);
}

export function buildStockOperationActionDraft(
  request: StockOperationAction,
): Promise<Result<CanonicalActionDraft, CommerceActionError>> {
  return buildActionRequestDraft(request);
}

export function buildCafeMenuActionDraft(
  request: PublishCafeMenuAction,
): Promise<Result<CanonicalActionDraft, CommerceActionError>> {
  return buildActionRequestDraft(request);
}

export function buildMenuPriceActionDraft(
  request: ChangeMenuPriceAction,
): Promise<Result<CanonicalActionDraft, CommerceActionError>> {
  return buildActionRequestDraft(request);
}

export function buildSupplierPayoutActionDraft(
  request: Variant<
    CommerceActionRequest,
    "submit_supplier_payout" | "resume_supplier_payout_funding"
  >,
): Promise<Result<CanonicalActionDraft, CommerceActionError>> {
  return buildActionRequestDraft(request);
}

async function buildActionRequestDraft(
  request: CommerceActionRequest,
): Promise<Result<CanonicalActionDraft, CommerceActionError>> {
  const path = actionPath(request);
  if (!path.ok) return path;
  const argsHash = await sha256Hex(JSON.stringify(path.value));
  const common = {
    host: "pantry.commerce",
    path: path.value,
    argsHash,
    amount: null,
    resourceKey: `commerce:${request.kind}:${actionResourceId(request)}`,
  } as const;
  return {
    ok: true,
    value: {
      ...common,
      verb: actionVerb(request),
    },
  };
}

/**
 * The commerce actions that an owner or admin may approve from a Slack card,
 * without the Google step-up. The owner chose these on 2026-10-28: each one
 * changes the catalogue, a price, tracking or a plugin. An order cancellation
 * refunds money and a supplier payout sends it, so both keep the step-up.
 */
const SLACK_APPROVABLE_ACTION_KINDS: ReadonlySet<string> = new Set([
  "publish_catalog_listing",
  "update_product_description",
  "attach_tracking",
  "adjust_offer_price",
  // Plan 40B phase 4: a café menu price or deal is a price change too.
  "change_menu_price",
]);

/** Whether an approval from a Slack card may sign this action. */
export function slackMayApproveAction(
  action: Pick<LedgerCanonicalAction, "verb" | "path">,
): boolean {
  const path = parseCommerceActionPath(action);
  return path.ok && SLACK_APPROVABLE_ACTION_KINDS.has(path.value.kind);
}

export function parseCommerceActionPath(
  action: Pick<LedgerCanonicalAction, "verb" | "path">,
): Result<CommerceActionPath, CommerceActionError> {
  let url: URL;
  try {
    url = new URL(`https://commerce.invalid${action.path}`);
  } catch {
    return { ok: false, error: { code: "commerce_action_path_invalid" } };
  }
  const orderRefund = parseOrderRefundActionPath(action.verb, url);
  if (orderRefund !== null)
    return orderRefund.ok
      ? orderRefund
      : { ok: false, error: { code: "commerce_action_path_invalid" } };
  const routes = parseCheckoutRoutesActionPath(action.verb, url);
  if (routes !== null)
    return routes.ok
      ? routes
      : { ok: false, error: { code: "commerce_action_path_invalid" } };
  const design = parseCheckoutDesignActionPath(action.verb, url);
  if (design !== null)
    return design.ok
      ? design
      : { ok: false, error: { code: "commerce_action_path_invalid" } };
  const resolution = parseResolveUnplacedCaptureActionPath(action.verb, url);
  if (resolution !== null)
    return resolution.ok
      ? resolution
      : { ok: false, error: { code: "commerce_action_path_invalid" } };
  const stockOperation = parseStockOperationActionPath(action.verb, url);
  if (stockOperation !== null)
    return stockOperation.ok
      ? stockOperation
      : { ok: false, error: { code: "commerce_action_path_invalid" } };
  const cafeMenu = parseCafeMenuActionPath(action.verb, url);
  if (cafeMenu !== null)
    return cafeMenu.ok
      ? cafeMenu
      : { ok: false, error: { code: "commerce_action_path_invalid" } };
  const menuPrice = parseMenuPriceActionPath(action.verb, url);
  if (menuPrice !== null)
    return menuPrice.ok
      ? menuPrice
      : { ok: false, error: { code: "commerce_action_path_invalid" } };
  const supplierPayout = parseSupplierPayoutActionPath(action, url);
  if (supplierPayout !== null) return supplierPayout;
  const resource = url.pathname.match(
    /^\/(catalog|orders|fulfillments|offers)\/([^/]+)\/(listing|description|cancel|attach-tracking|price)$/u,
  );
  const rawRevision = url.searchParams.get("expected_revision");
  if (
    resource === null ||
    rawRevision === null ||
    !/^\d+$/u.test(rawRevision)
  ) {
    return { ok: false, error: { code: "commerce_action_path_invalid" } };
  }
  const expectedRevision = Number(rawRevision);
  if (!Number.isSafeInteger(expectedRevision) || expectedRevision < 1) {
    return { ok: false, error: { code: "commerce_action_path_invalid" } };
  }
  let resourceId: string;
  try {
    resourceId = decodeURIComponent(resource[2] ?? "");
  } catch {
    return { ok: false, error: { code: "commerce_action_path_invalid" } };
  }
  if (resourceId.length === 0)
    return { ok: false, error: { code: "commerce_action_path_invalid" } };
  if (
    action.verb === "commerce.catalog.update_description" &&
    resource[1] === "catalog" &&
    resource[3] === "description"
  ) {
    if (
      !hasExactActionSearchParams(url.searchParams, [
        "expected_revision",
        "description",
      ])
    ) {
      return { ok: false, error: { code: "commerce_action_path_invalid" } };
    }
    const description = url.searchParams.get("description");
    if (description === null || !validProductDescription(description)) {
      return { ok: false, error: { code: "commerce_action_path_invalid" } };
    }
    return {
      ok: true,
      value: {
        kind: "update_product_description",
        productId: resourceId,
        productRevision: expectedRevision,
        description,
      },
    };
  }
  if (
    action.verb === "commerce.offer.adjust_price" &&
    resource[1] === "offers" &&
    resource[3] === "price"
  ) {
    const expectedPolicyRevision = positiveIntegerParam(
      url.searchParams.get("expected_policy_revision"),
    );
    const proposedPriceMinor = positiveIntegerParam(
      url.searchParams.get("proposed_price_minor"),
    );
    const currency = url.searchParams.get("currency");
    if (
      expectedPolicyRevision === null ||
      proposedPriceMinor === null ||
      currency === null ||
      !/^[A-Z]{3}$/u.test(currency)
    ) {
      return { ok: false, error: { code: "commerce_action_path_invalid" } };
    }
    return {
      ok: true,
      value: {
        kind: "adjust_offer_price",
        offerId: resourceId,
        expectedOfferRevision: expectedRevision,
        expectedPolicyRevision,
        proposedPriceMinor,
        currency,
      },
    };
  }
  if (
    action.verb === "commerce.catalog.publish" &&
    resource[1] === "catalog" &&
    resource[3] === "listing"
  ) {
    const productId = url.searchParams.get("product_id");
    const productRevision = positiveIntegerParam(
      url.searchParams.get("product_revision"),
    );
    const variantId = url.searchParams.get("variant_id");
    const variantRevision = positiveIntegerParam(
      url.searchParams.get("variant_revision"),
    );
    const offerId = resourceId;
    const offerRevision = positiveIntegerParam(
      url.searchParams.get("offer_revision"),
    );
    const salesChannelId = url.searchParams.get("sales_channel_id");
    const salesChannelRevision = positiveIntegerParam(
      url.searchParams.get("sales_channel_revision"),
    );
    if (
      !text(productId) ||
      productRevision === null ||
      !text(variantId) ||
      variantRevision === null ||
      offerRevision === null ||
      !text(salesChannelId) ||
      salesChannelRevision === null ||
      expectedRevision !== offerRevision
    ) {
      return { ok: false, error: { code: "commerce_action_path_invalid" } };
    }
    return {
      ok: true,
      value: {
        kind: "publish_catalog_listing",
        productId,
        productRevision,
        variantId,
        variantRevision,
        offerId,
        offerRevision,
        salesChannelId,
        salesChannelRevision,
      },
    };
  }
  if (
    action.verb === "commerce.fulfillment.attach_tracking" &&
    resource[1] === "fulfillments" &&
    resource[3] === "attach-tracking"
  ) {
    const batchId = url.searchParams.get("batch_id");
    const merchantRevision = positiveIntegerParam(
      url.searchParams.get("merchant_revision"),
    );
    const orderId = url.searchParams.get("order_id");
    const shipmentId = url.searchParams.get("shipment_id");
    const shipmentRevision = positiveIntegerParam(
      url.searchParams.get("shipment_revision"),
    );
    const trackingNumber = url.searchParams.get("tracking_number");
    if (
      !trackingBatchId(batchId) ||
      merchantRevision === null ||
      !text(orderId) ||
      !text(shipmentId) ||
      shipmentRevision === null ||
      !text(trackingNumber)
    ) {
      return { ok: false, error: { code: "commerce_action_path_invalid" } };
    }
    return {
      ok: true,
      value: {
        kind: "attach_tracking",
        batchId,
        merchantRevision,
        orderId,
        fulfillmentId: resourceId,
        fulfillmentRevision: expectedRevision,
        shipmentId,
        shipmentRevision,
        trackingNumber,
      },
    };
  }
  if (
    action.verb !== "commerce.order.cancel" ||
    resource[1] !== "orders" ||
    resource[3] !== "cancel"
  ) {
    return { ok: false, error: { code: "commerce_action_path_invalid" } };
  }
  if (
    !hasUniqueQueryKeys(url.searchParams, [
      "expected_revision",
      "reason",
      "refund",
      "restock",
      "notify_customer",
      "note",
      "execution",
      "merchant_revision",
      "payment_id",
      "payment_revision",
      "fulfillment_id",
      "fulfillment_revision",
      "checkout_profile_id",
      "checkout_profile_revision",
      "refund_policy_id",
      "refund_amount_minor",
      "refund_currency",
      COUNTER_REFUND_WAY_KEY,
      SIGNED_REFUND_GOVERNANCE_KEY,
    ])
  ) {
    return { ok: false, error: { code: "commerce_action_path_invalid" } };
  }
  const reason = url.searchParams.get("reason");
  const refund = url.searchParams.get("refund");
  const restock = url.searchParams.get("restock");
  const notifyCustomer = url.searchParams.get("notify_customer");
  const note = url.searchParams.get("note");
  if (
    !isCommerceCancellationReason(reason) ||
    (refund !== "none" && refund !== "full") ||
    (restock !== "true" && restock !== "false") ||
    (notifyCustomer !== "true" && notifyCustomer !== "false") ||
    note === null
  ) {
    return { ok: false, error: { code: "commerce_action_path_invalid" } };
  }
  const execution = url.searchParams.get("execution");
  const commerceAuthorityKeys = [
    "merchant_revision",
    "payment_id",
    "payment_revision",
    "fulfillment_id",
    "fulfillment_revision",
    "checkout_profile_id",
    "checkout_profile_revision",
    "refund_policy_id",
    "refund_amount_minor",
    "refund_currency",
  ] as const;
  const hasCommerceAuthorityField =
    commerceAuthorityKeys.some((key) => url.searchParams.has(key)) ||
    url.searchParams.has(COUNTER_REFUND_WAY_KEY) ||
    url.searchParams.has(SIGNED_REFUND_GOVERNANCE_KEY);
  if (execution === null || execution === "provider_managed") {
    if (hasCommerceAuthorityField) {
      return { ok: false, error: { code: "commerce_action_path_invalid" } };
    }
    return {
      ok: true,
      value: {
        kind: "cancel_order",
        resourceId,
        expectedRevision,
        reason,
        refund,
        restock: restock === "true",
        notifyCustomer: notifyCustomer === "true",
        note: note.length === 0 ? null : note,
        execution: { kind: "provider_managed" },
      },
    };
  }
  if (
    refund !== "full" ||
    restock !== "true" ||
    notifyCustomer !== "false" ||
    note.length !== 0
  ) {
    return { ok: false, error: { code: "commerce_action_path_invalid" } };
  }
  if (execution === "commerce_counter_sale") {
    // The exact keys of a counter sale: none of an online order's profile.
    const counterKeys: readonly string[] = COUNTER_SALE_AUTHORITY_KEYS;
    if (
      !COUNTER_SALE_AUTHORITY_KEYS.every((key) => url.searchParams.has(key)) ||
      commerceAuthorityKeys.some(
        (key) => !counterKeys.includes(key) && url.searchParams.has(key),
      ) ||
      url.searchParams.has(SIGNED_REFUND_GOVERNANCE_KEY)
    )
      return { ok: false, error: { code: "commerce_action_path_invalid" } };
    const amount = url.searchParams.get("refund_amount_minor");
    const counter = parseCommerceCancellationAuthority({
      kind: execution,
      ...readSignedOrderRecords(url.searchParams),
      refundWay: url.searchParams.get(COUNTER_REFUND_WAY_KEY),
      refundAmountMinor: amount === "0" ? 0 : positiveIntegerParam(amount),
      refundCurrency: url.searchParams.get("refund_currency"),
    });
    if (!counter.ok)
      return { ok: false, error: { code: "commerce_action_path_invalid" } };
    return {
      ok: true,
      value: {
        kind: "cancel_order",
        resourceId,
        expectedRevision,
        reason,
        refund,
        restock: true,
        notifyCustomer: false,
        note: null,
        execution: counter.value,
      },
    };
  }
  if (
    execution !== "commerce_full_refund" ||
    url.searchParams.has(COUNTER_REFUND_WAY_KEY) ||
    !commerceAuthorityKeys.every((key) => url.searchParams.has(key)) ||
    !signedRefundGovernanceIsKnown(url.searchParams)
  ) {
    return { ok: false, error: { code: "commerce_action_path_invalid" } };
  }
  const authority = parseCommerceCancellationAuthority({
    kind: execution,
    ...readSignedOrderRecords(url.searchParams),
    checkoutProfileId: url.searchParams.get("checkout_profile_id"),
    checkoutProfileRevision: positiveIntegerParam(
      url.searchParams.get("checkout_profile_revision"),
    ),
    refundPolicyId: url.searchParams.get("refund_policy_id"),
    refundAmountMinor: positiveIntegerParam(
      url.searchParams.get("refund_amount_minor"),
    ),
    refundCurrency: url.searchParams.get("refund_currency"),
  });
  if (!authority.ok)
    return { ok: false, error: { code: "commerce_action_path_invalid" } };
  return {
    ok: true,
    value: {
      kind: "cancel_order",
      resourceId,
      expectedRevision,
      reason,
      refund,
      restock: restock === "true",
      notifyCustomer: false,
      note: null,
      execution: authority.value,
    },
  };
}

function parseSupplierPayoutActionPath(
  action: Pick<LedgerCanonicalAction, "verb" | "path">,
  url: URL,
): Result<CommerceActionPath, CommerceActionError> | null {
  const resource = url.pathname.match(
    /^\/supplier-payouts\/([^/]+)\/(submission|funding)$/u,
  );
  if (resource === null) return null;
  if (action.verb !== "commerce.supplier_payout.submit") {
    return { ok: false, error: { code: "commerce_action_path_invalid" } };
  }
  const operation = resource[2];
  const allowed =
    operation === "submission"
      ? ["expected_revision", "approval_digest"]
      : [
          "expected_revision",
          "approval_digest",
          "attempt_id",
          "provider_transfer_id",
        ];
  if (!hasUniqueQueryKeys(url.searchParams, allowed)) {
    return { ok: false, error: { code: "commerce_action_path_invalid" } };
  }
  const expectedPayoutRevision = positiveIntegerParam(
    url.searchParams.get("expected_revision"),
  );
  const approvalDigest = url.searchParams.get("approval_digest");
  let payoutId: string;
  try {
    payoutId = decodeURIComponent(resource[1] ?? "");
  } catch {
    return { ok: false, error: { code: "commerce_action_path_invalid" } };
  }
  if (
    !text(payoutId) ||
    expectedPayoutRevision === null ||
    approvalDigest === null ||
    !/^[a-f0-9]{64}$/u.test(approvalDigest)
  ) {
    return { ok: false, error: { code: "commerce_action_path_invalid" } };
  }
  if (operation === "submission") {
    return {
      ok: true,
      value: {
        kind: "submit_supplier_payout",
        payoutId,
        expectedPayoutRevision,
        approvalDigest,
      },
    };
  }
  const attemptId = url.searchParams.get("attempt_id");
  const providerTransferId = url.searchParams.get("provider_transfer_id");
  if (!text(attemptId) || !text(providerTransferId)) {
    return { ok: false, error: { code: "commerce_action_path_invalid" } };
  }
  return {
    ok: true,
    value: {
      kind: "resume_supplier_payout_funding",
      payoutId,
      expectedPayoutRevision,
      approvalDigest,
      attemptId,
      providerTransferId,
    },
  };
}

export function parseCommerceEntityPlaneActionPath(
  action: Pick<LedgerCanonicalAction, "verb" | "path">,
): Result<CommerceEntityPlaneActionPath, CommerceActionError> {
  if (action.verb !== "commerce.list_entry.patch") {
    return { ok: false, error: { code: "commerce_action_path_invalid" } };
  }
  let url: URL;
  try {
    url = new URL(`https://commerce.invalid${action.path}`);
  } catch {
    return { ok: false, error: { code: "commerce_action_path_invalid" } };
  }
  const resource = url.pathname.match(/^\/list-entries\/([^/]+)\/patch$/u);
  if (
    resource === null ||
    url.hash.length !== 0 ||
    !hasExactActionSearchParams(url.searchParams, [
      "list_id",
      "expected_revision",
      "expected_list_revision",
    ])
  ) {
    return { ok: false, error: { code: "commerce_action_path_invalid" } };
  }
  const entryId = decodeActionPathText(resource[1]);
  const listId = decodeActionPathText(url.searchParams.get("list_id"));
  const expectedRevision = positiveIntegerParam(
    url.searchParams.get("expected_revision"),
  );
  const expectedListRevision = positiveIntegerParam(
    url.searchParams.get("expected_list_revision"),
  );
  if (
    entryId === null ||
    listId === null ||
    expectedRevision === null ||
    expectedListRevision === null
  ) {
    return { ok: false, error: { code: "commerce_action_path_invalid" } };
  }
  return {
    ok: true,
    value: {
      kind: "patch_commerce_list_entry",
      entryId,
      listId,
      expectedRevision,
      expectedListRevision,
    },
  };
}

function hasExactActionSearchParams(
  params: URLSearchParams,
  expected: readonly string[],
): boolean {
  const actual = Array.from(params.keys());
  return (
    actual.length === expected.length &&
    actual.every((key) => expected.includes(key)) &&
    expected.every((key) => params.getAll(key).length === 1)
  );
}

function decodeActionPathText(value: string | null | undefined): string | null {
  if (value === null || value === undefined) return null;
  try {
    const decoded = decodeURIComponent(value);
    return text(decoded) ? decoded : null;
  } catch {
    return null;
  }
}

function parseAdjustOfferPriceRequest(
  raw: Readonly<Record<string, unknown>>,
): Result<CommerceActionRequest, CommerceActionError> {
  // Read the fields this action needs and ignore the rest, the way the other
  // three request parsers do. The proposal tool schema is one flat object
  // covering every action kind, so a model that obeys it sends the fields of
  // the other kinds explicitly as null; rejecting on key count would refuse
  // exactly what the schema tells the model to send.
  if (!text(raw.offerId)) return invalid("offerId");
  if (!isPositiveInteger(raw.expectedOfferRevision))
    return invalid("expectedOfferRevision");
  if (!isPositiveInteger(raw.expectedPolicyRevision))
    return invalid("expectedPolicyRevision");
  // A zero or negative price is not a discount; the action does not express it.
  if (!isPositiveInteger(raw.proposedPriceMinor))
    return invalid("proposedPriceMinor");
  if (typeof raw.currency !== "string" || !/^[A-Z]{3}$/u.test(raw.currency)) {
    return invalid("currency");
  }
  // Any other field must be absent or null, never a value: a request that
  // names both an Offer price and a listing is not a price change with extra
  // noise, it is an ambiguous request. Checking the complement of our own
  // fields means a kind added later cannot slip a value past this.
  const own = new Set([
    "kind",
    "offerId",
    "expectedOfferRevision",
    "expectedPolicyRevision",
    "proposedPriceMinor",
    "currency",
  ]);
  for (const [key, value] of Object.entries(raw)) {
    if (!own.has(key) && value !== null && value !== undefined)
      return invalid(key);
  }
  return {
    ok: true,
    value: {
      kind: "adjust_offer_price",
      offerId: raw.offerId,
      expectedOfferRevision: raw.expectedOfferRevision,
      expectedPolicyRevision: raw.expectedPolicyRevision,
      proposedPriceMinor: raw.proposedPriceMinor,
      currency: raw.currency,
    },
  };
}

export function commerceActionExpectedRevision(
  path: CommerceActionPath | CommerceActionRequest,
): number {
  switch (path.kind) {
    case "publish_cafe_menu":
      return path.expectedMenuRevision ?? 0;
    case "change_menu_price":
      return path.expectedOfferRevision;
    case "refund_order":
      return path.expectedOrderRevision;
    case "resolve_unplaced_capture":
      return path.expectedRevision;
    case "change_checkout_payment_routes":
    case "change_checkout_design":
      return path.checkoutProfileRevision;
    case "stock_operation":
      return stockOperationExpectedRevision(path.operation);
    case "publish_catalog_listing":
      return path.offerRevision;
    case "update_product_description":
      return path.productRevision;
    case "cancel_order":
      return path.expectedRevision;
    case "attach_tracking":
      return path.fulfillmentRevision;
    case "adjust_offer_price":
      return path.expectedOfferRevision;
    case "submit_supplier_payout":
      return path.expectedPayoutRevision;
    case "resume_supplier_payout_funding":
      return path.expectedPayoutRevision;
  }
}

function actionPath(
  request: CommerceActionRequest,
): Result<string, CommerceActionError> {
  if (request.kind === "publish_cafe_menu")
    return { ok: true, value: cafeMenuActionPath(request) };
  if (request.kind === "change_menu_price")
    return { ok: true, value: menuPriceActionPath(request) };
  if (request.kind === "refund_order")
    return { ok: true, value: orderRefundActionPath(request) };
  if (request.kind === "resolve_unplaced_capture")
    return { ok: true, value: resolveUnplacedCaptureActionPath(request) };
  if (request.kind === "change_checkout_payment_routes")
    return { ok: true, value: checkoutRoutesActionPath(request) };
  if (request.kind === "change_checkout_design")
    return { ok: true, value: checkoutDesignActionPath(request) };
  if (request.kind === "stock_operation")
    return { ok: true, value: stockOperationActionPath(request) };
  if (request.kind === "publish_catalog_listing") {
    const params = new URLSearchParams({
      expected_revision: String(request.offerRevision),
      product_id: request.productId,
      product_revision: String(request.productRevision),
      variant_id: request.variantId,
      variant_revision: String(request.variantRevision),
      offer_revision: String(request.offerRevision),
      sales_channel_id: request.salesChannelId,
      sales_channel_revision: String(request.salesChannelRevision),
    });
    return {
      ok: true,
      value: `/catalog/${encodeURIComponent(request.offerId)}/listing?${params.toString()}`,
    };
  }
  if (request.kind === "update_product_description") {
    const params = new URLSearchParams({
      expected_revision: String(request.productRevision),
      description: request.description,
    });
    return {
      ok: true,
      value: `/catalog/${encodeURIComponent(request.productId)}/description?${params.toString()}`,
    };
  }
  if (request.kind === "attach_tracking") {
    const params = new URLSearchParams({
      expected_revision: String(request.fulfillmentRevision),
      batch_id: request.batchId,
      merchant_revision: String(request.merchantRevision),
      order_id: request.orderId,
      shipment_id: request.shipmentId,
      shipment_revision: String(request.shipmentRevision),
      tracking_number: request.trackingNumber,
    });
    return {
      ok: true,
      value: `/fulfillments/${encodeURIComponent(request.fulfillmentId)}/attach-tracking?${params.toString()}`,
    };
  }
  if (request.kind === "adjust_offer_price") {
    const params = new URLSearchParams({
      expected_revision: String(request.expectedOfferRevision),
      expected_policy_revision: String(request.expectedPolicyRevision),
      proposed_price_minor: String(request.proposedPriceMinor),
      currency: request.currency,
    });
    return {
      ok: true,
      value: `/offers/${encodeURIComponent(request.offerId)}/price?${params.toString()}`,
    };
  }
  if (request.kind === "submit_supplier_payout") {
    const params = new URLSearchParams({
      expected_revision: String(request.expectedPayoutRevision),
      approval_digest: request.approvalDigest,
    });
    return {
      ok: true,
      value: `/supplier-payouts/${encodeURIComponent(request.payoutId)}/submission?${params.toString()}`,
    };
  }
  if (request.kind === "resume_supplier_payout_funding") {
    const params = new URLSearchParams({
      expected_revision: String(request.expectedPayoutRevision),
      approval_digest: request.approvalDigest,
      attempt_id: request.attemptId,
      provider_transfer_id: request.providerTransferId,
    });
    return {
      ok: true,
      value: `/supplier-payouts/${encodeURIComponent(request.payoutId)}/funding?${params.toString()}`,
    };
  }
  return {
    ok: true,
    value: cancellationPath({
      kind: "cancel_order",
      resourceId: request.resourceId,
      expectedRevision: request.expectedRevision,
      reason: request.reason,
      refund: request.refund,
      restock: request.restock,
      notifyCustomer: request.notifyCustomer,
      note: request.note,
      execution: { kind: "provider_managed" },
    }),
  };
}

function cancellationPath(
  path: Variant<CommerceActionPath, "cancel_order">,
): string {
  const params = new URLSearchParams({
    expected_revision: String(path.expectedRevision),
    reason: path.reason,
    refund: path.refund,
    restock: String(path.restock),
    notify_customer: String(path.notifyCustomer),
    note: path.note ?? "",
  });
  switch (path.execution.kind) {
    case "provider_managed":
      break;
    case "commerce_full_refund":
      setSignedOrderRecords(params, path.execution);
      params.set("checkout_profile_id", path.execution.checkoutProfileId);
      params.set(
        "checkout_profile_revision",
        String(path.execution.checkoutProfileRevision),
      );
      params.set("refund_policy_id", path.execution.refundPolicyId);
      params.set(
        "refund_amount_minor",
        String(path.execution.refundAmountMinor),
      );
      params.set("refund_currency", path.execution.refundCurrency);
      break;
    case "commerce_counter_sale":
      setSignedOrderRecords(params, path.execution);
      params.set(COUNTER_REFUND_WAY_KEY, path.execution.refundWay);
      params.set(
        "refund_amount_minor",
        String(path.execution.refundAmountMinor),
      );
      params.set("refund_currency", path.execution.refundCurrency);
      break;
  }
  return `/orders/${encodeURIComponent(path.resourceId)}/cancel?${params.toString()}`;
}

/** The engine records that a cancellation signs, as its path writes them. */
function setSignedOrderRecords(
  params: URLSearchParams,
  execution: CommerceCancellationAuthority,
): void {
  params.set("execution", execution.kind);
  params.set("merchant_revision", String(execution.merchantRevision));
  params.set("payment_id", execution.paymentId);
  params.set("payment_revision", String(execution.paymentRevision));
  params.set("fulfillment_id", execution.fulfillmentId);
  params.set("fulfillment_revision", String(execution.fulfillmentRevision));
}

/** The signed engine records of a cancellation's path, unchecked. */
function readSignedOrderRecords(searchParams: URLSearchParams) {
  return {
    merchantRevision: positiveIntegerParam(
      searchParams.get("merchant_revision"),
    ),
    paymentId: searchParams.get("payment_id"),
    paymentRevision: positiveIntegerParam(searchParams.get("payment_revision")),
    fulfillmentId: searchParams.get("fulfillment_id"),
    fulfillmentRevision: positiveIntegerParam(
      searchParams.get("fulfillment_revision"),
    ),
  };
}

/** The refund way of a counter sale's cancellation (Plan 90 Phase 6). */
const COUNTER_REFUND_WAY_KEY = "refund_way";

const COUNTER_SALE_AUTHORITY_KEYS = [
  "merchant_revision",
  "payment_id",
  "payment_revision",
  "fulfillment_id",
  "fulfillment_revision",
  COUNTER_REFUND_WAY_KEY,
  "refund_amount_minor",
  "refund_currency",
] as const;

/**
 * A cancellation with a full refund that was signed before every refund
 * needed an approval carries `refund_governance`. A signed action never
 * changes, so its history still parses: the key is read, checked and dropped.
 */
const SIGNED_REFUND_GOVERNANCE_KEY = "refund_governance";

function signedRefundGovernanceIsKnown(searchParams: URLSearchParams): boolean {
  const value = searchParams.get(SIGNED_REFUND_GOVERNANCE_KEY);
  return (
    value === null ||
    value === "approval_required" ||
    value === "automatic_eligible"
  );
}

function hasUniqueQueryKeys(
  searchParams: URLSearchParams,
  allowed: readonly string[],
): boolean {
  const allowedKeys = new Set(allowed);
  for (const key of searchParams.keys()) {
    if (!allowedKeys.has(key) || searchParams.getAll(key).length !== 1)
      return false;
  }
  return true;
}

function currencyCode(value: unknown): value is string {
  return typeof value === "string" && /^[A-Z]{3}$/u.test(value);
}

function canonicalAmountValue(
  amountMinor: number,
  currency: string,
): NonNullable<CanonicalActionDraft["amount"]> | null {
  if (
    !Number.isSafeInteger(amountMinor) ||
    amountMinor <= 0 ||
    !currencyCode(currency)
  ) {
    return null;
  }
  let fractionDigits: number | undefined;
  try {
    fractionDigits = new Intl.NumberFormat("en-US", {
      style: "currency",
      currency,
    }).resolvedOptions().maximumFractionDigits;
  } catch {
    return null;
  }
  if (
    fractionDigits === undefined ||
    !Number.isSafeInteger(fractionDigits) ||
    fractionDigits < 0
  ) {
    return null;
  }
  const value = amountMinor / 10 ** fractionDigits;
  return Number.isFinite(value) ? { value, currency } : null;
}

/** The record of an action, which its resource key names. */
export function actionResourceId(
  input: CommerceActionRequest | CommerceActionPath,
): string {
  switch (input.kind) {
    case "publish_cafe_menu":
      return input.menu.menuId;
    case "change_menu_price":
      return input.offerId;
    case "refund_order":
      return input.orderId;
    case "resolve_unplaced_capture":
      return input.paymentAttemptId;
    case "change_checkout_payment_routes":
    case "change_checkout_design":
      return input.storefrontId;
    case "stock_operation":
      return stockOperationResourceId(input.operation);
    case "publish_catalog_listing":
      return input.offerId;
    case "update_product_description":
      return input.productId;
    case "cancel_order":
      return input.resourceId;
    case "attach_tracking":
      return input.fulfillmentId;
    case "adjust_offer_price":
      return input.offerId;
    case "submit_supplier_payout":
      return input.payoutId;
    case "resume_supplier_payout_funding":
      return input.payoutId;
  }
}

function actionVerb(
  input: CommerceActionRequest,
): LedgerCanonicalAction["verb"] {
  switch (input.kind) {
    case "publish_cafe_menu":
      return CAFE_MENU_PUBLISH_VERB;
    case "change_menu_price":
      return MENU_PRICE_CHANGE_VERB;
    case "refund_order":
      return orderRefundVerb(input);
    case "resolve_unplaced_capture":
      return RESOLVE_UNPLACED_CAPTURE_VERB;
    case "change_checkout_payment_routes":
      return CHECKOUT_ROUTES_CHANGE_VERB;
    case "change_checkout_design":
      return CHECKOUT_DESIGN_CHANGE_VERB;
    case "stock_operation":
      return stockOperationVerb(input.operation);
    case "publish_catalog_listing":
      return "commerce.catalog.publish";
    case "update_product_description":
      return "commerce.catalog.update_description";
    case "cancel_order":
      return "commerce.order.cancel";
    case "attach_tracking":
      return "commerce.fulfillment.attach_tracking";
    case "adjust_offer_price":
      return "commerce.offer.adjust_price";
    case "submit_supplier_payout":
    case "resume_supplier_payout_funding":
      // Proposing and submitting are different authorities. A propose-capable
      // agent must not be able to send money by reaching the execution path.
      return "commerce.supplier_payout.submit";
  }
}

function positiveIntegerParam(value: string | null): number | null {
  if (value === null || !/^\d+$/u.test(value)) return null;
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
}

function parseUpdateProductDescriptionRequest(
  raw: Record<string, unknown>,
): Result<CommerceActionRequest, CommerceActionError> {
  if (!text(raw.productId)) return invalid("productId");
  const productRevision = positiveIntegerOrNull(raw.productRevision);
  if (productRevision === null) return invalid("productRevision");
  if (!validProductDescription(raw.description)) return invalid("description");
  return {
    ok: true,
    value: {
      kind: "update_product_description",
      productId: raw.productId,
      productRevision,
      description: raw.description,
    },
  };
}

function validProductDescription(value: unknown): value is string {
  return typeof value === "string" && value.length <= DESCRIPTION_LIMIT;
}

function parsePublishRequest(
  raw: Record<string, unknown>,
): Result<CommerceActionRequest, CommerceActionError> {
  const productId = text(raw.productId) ? raw.productId : null;
  const variantId = text(raw.variantId) ? raw.variantId : null;
  const offerId = text(raw.offerId) ? raw.offerId : null;
  const salesChannelId = text(raw.salesChannelId) ? raw.salesChannelId : null;
  if (productId === null) return invalid("productId");
  if (variantId === null) return invalid("variantId");
  if (offerId === null) return invalid("offerId");
  if (salesChannelId === null) return invalid("salesChannelId");
  const productRevision = positiveIntegerOrNull(raw.productRevision);
  const variantRevision = positiveIntegerOrNull(raw.variantRevision);
  const offerRevision = positiveIntegerOrNull(raw.offerRevision);
  const salesChannelRevision = positiveIntegerOrNull(raw.salesChannelRevision);
  if (
    productRevision === null ||
    variantRevision === null ||
    offerRevision === null ||
    salesChannelRevision === null
  ) {
    return invalid("revision");
  }
  return {
    ok: true,
    value: {
      kind: "publish_catalog_listing",
      productId,
      productRevision,
      variantId,
      variantRevision,
      offerId,
      offerRevision,
      salesChannelId,
      salesChannelRevision,
    },
  };
}

function parseCancelRequest(
  raw: Record<string, unknown>,
): Result<CommerceActionRequest, CommerceActionError> {
  if (!text(raw.resourceId)) return invalid("resourceId");
  const expectedRevision = positiveIntegerOrNull(raw.expectedRevision);
  if (expectedRevision === null) return invalid("expectedRevision");
  if (!isCommerceCancellationReason(raw.reason)) return invalid("reason");
  if (raw.refund !== "none" && raw.refund !== "full") return invalid("refund");
  if (typeof raw.restock !== "boolean") return invalid("restock");
  if (typeof raw.notifyCustomer !== "boolean") return invalid("notifyCustomer");
  const note = raw.note === null ? null : text(raw.note) ? raw.note : undefined;
  if (note === undefined) return invalid("note");
  return {
    ok: true,
    value: {
      kind: "cancel_order",
      resourceId: raw.resourceId,
      expectedRevision,
      reason: raw.reason,
      refund: raw.refund,
      restock: raw.restock,
      notifyCustomer: raw.notifyCustomer,
      note,
    },
  };
}

function parseAttachTrackingRequest(
  raw: Record<string, unknown>,
): Result<CommerceActionRequest, CommerceActionError> {
  if (!trackingBatchId(raw.batchId)) return invalid("batchId");
  const merchantRevision = positiveIntegerOrNull(raw.merchantRevision);
  if (merchantRevision === null) return invalid("merchantRevision");
  if (!text(raw.orderId)) return invalid("orderId");
  if (!text(raw.fulfillmentId)) return invalid("fulfillmentId");
  const fulfillmentRevision = positiveIntegerOrNull(raw.fulfillmentRevision);
  if (fulfillmentRevision === null) return invalid("fulfillmentRevision");
  if (!text(raw.shipmentId)) return invalid("shipmentId");
  const shipmentRevision = positiveIntegerOrNull(raw.shipmentRevision);
  if (shipmentRevision === null) return invalid("shipmentRevision");
  if (!text(raw.trackingNumber)) return invalid("trackingNumber");
  return {
    ok: true,
    value: {
      kind: "attach_tracking",
      batchId: raw.batchId,
      merchantRevision,
      orderId: raw.orderId,
      fulfillmentId: raw.fulfillmentId,
      fulfillmentRevision,
      shipmentId: raw.shipmentId,
      shipmentRevision,
      trackingNumber: raw.trackingNumber,
    },
  };
}

function trackingBatchId(value: unknown): value is string {
  return (
    typeof value === "string" && /^tracking_batch_[0-9a-f]{64}$/u.test(value)
  );
}

function invalid(field: string): Result<never, CommerceActionError> {
  return { ok: false, error: { code: "commerce_action_invalid", field } };
}

function text(value: unknown): value is string {
  return (
    typeof value === "string" && value.trim().length > 0 && value.length <= 256
  );
}
