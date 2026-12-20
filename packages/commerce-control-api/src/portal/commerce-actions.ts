import {
  isCommerceSystemKind,
  type CommerceSystemKind,
  type ActionState,
} from "@kiji-kinetics/contracts";
import {
  parseStockOperationDetails,
  type StockOperationDetails,
} from "@kiji-kinetics/control-api/portal/stock-operation";
import { DESCRIPTION_LIMIT } from "@kiji-kinetics/product-description-crdt/limits";
import type { Variant } from "@kiji-kinetics/type-utils";
import {
  assertNever,
  hasExactKeys,
  isPositiveInteger,
  isRecord,
} from "@kiji-kinetics/std";
import {
  readCommerceProviderReceipt,
  type CommerceProviderReceipt,
} from "@kiji-kinetics/control-api";
import {
  parseMenuPriceDetails,
  type MenuPriceDetails,
} from "@kiji-kinetics/control-api/portal/menu-price-details";
import type { CheckoutPaymentMethodRoute } from "@kiji-kinetics/commerce-contracts";
import {
  parseCheckoutDesign,
  type CheckoutDesign,
} from "@kiji-kinetics/commerce-contracts/checkout-design";
import { isPaymentMethod } from "./checkout-payment-routes.ts";
import type { CommerceActionSlackNotice } from "../commerce.ts";

type CommerceActionAuthority =
  | {
      readonly kind: "commerce_system";
      readonly system: CommerceSystemKind;
      readonly revision: number;
    }
  | {
      readonly kind: "integration_account";
      readonly integrationAccountId: string;
    };

export type CommerceActionRecord = {
  readonly nonce: string;
  readonly caseId: string;
  readonly proposalId: string;
  readonly state: ActionState;
  readonly verb: string;
  readonly resourceKey: string;
  readonly amount: CommerceActionAmount;
  readonly commerceSystem: CommerceActionAuthority;
  readonly details: CommerceActionDetails;
  readonly receipt: CommerceProviderReceipt | null;
};

type CafeMenuEntryName = Readonly<{
  menuEntryId: string;
  displayName: string;
}>;

/** Plan 108: a changed or new option price; `before` is null for a new option. */
type CafeOptionPriceChangeDetails = Readonly<{
  group: string;
  option: string;
  before: Readonly<{ amountMinor: number; currency: string }> | null;
  after: Readonly<{ amountMinor: number; currency: string }>;
}>;

/** What the approval card shows of the menu that the approval signs. */
type CafeMenuDetails = Readonly<{
  menuId: string;
  name: string;
  sections: readonly Readonly<{
    sectionId: string;
    name: string;
    position: number;
  }>[];
  entries: readonly Readonly<{ menuEntryId: string; sectionId: string }>[];
}>;

export type CommerceActionDetails =
  | {
      readonly kind: "publish_catalog_listing";
      readonly productId: string;
      readonly productRevision: number;
      readonly variantId: string;
      readonly variantRevision: number;
      readonly offerId: string;
      readonly offerRevision: number;
      readonly salesChannelId: string;
      readonly salesChannelRevision: number;
    }
  | {
      readonly kind: "update_product_description";
      readonly productId: string;
      readonly productRevision: number;
      readonly description: string;
    }
  | {
      readonly kind: "cancel_order";
      readonly resourceId: string;
      readonly expectedRevision: number;
      readonly reason:
        "customer_requested" | "fraud_suspected" | "inventory_unavailable";
      readonly refund: "none" | "full";
      readonly restock: boolean;
      readonly notifyCustomer: boolean;
      readonly note: string | null;
      readonly execution: CommerceCancellationExecution;
    }
  | {
      readonly kind: "attach_tracking";
      readonly batchId: string;
      readonly merchantRevision: number;
      readonly orderId: string;
      readonly fulfillmentId: string;
      readonly fulfillmentRevision: number;
      readonly shipmentId: string;
      readonly shipmentRevision: number;
      readonly trackingNumber: string;
    }
  | {
      readonly kind: "patch_commerce_list_entry";
      readonly entryId: string;
      readonly listId: string;
      readonly expectedRevision: number;
      readonly expectedListRevision: number;
    }
  | {
      readonly kind: "adjust_offer_price";
      readonly offerId: string;
      readonly expectedOfferRevision: number;
      readonly expectedPolicyRevision: number;
      readonly proposedPriceMinor: number;
      readonly currency: string;
    }
  | {
      readonly kind: "refund_order";
      readonly orderId: string;
      readonly reason: string;
      readonly amountMinor: number;
      readonly currency: string;
      readonly wholeOrder: boolean;
      readonly lines: readonly {
        readonly orderLineId: string;
        readonly title: string;
        readonly amountMinor: number;
      }[];
      readonly taxes: readonly {
        readonly orderLineId: string;
        readonly amountMinor: number;
      }[];
      readonly shippingMinor: number;
      /** KOMOJU's refund id: the approval records a refund made there. */
      readonly providerRefundReference: string | null;
    }
  | {
      readonly kind: "resolve_unplaced_capture";
      readonly paymentAttemptId: string;
      readonly expectedRevision: number;
      readonly resolution: "refunded" | "placed_by_hand";
      readonly note: string | null;
      readonly amountMinor: number;
      readonly currency: string;
      readonly providerPaymentReference: string;
    }
  | {
      readonly kind: "change_checkout_payment_routes";
      readonly storefrontId: string;
      readonly checkoutProfileId: string;
      readonly checkoutProfileRevision: number;
      readonly profileName: string;
      readonly before: readonly CheckoutPaymentMethodRoute[];
      readonly after: readonly CheckoutPaymentMethodRoute[];
    }
  | {
      readonly kind: "change_checkout_design";
      readonly storefrontId: string;
      readonly checkoutProfileId: string;
      readonly checkoutProfileRevision: number;
      readonly profileName: string;
      readonly before: CheckoutDesign;
      readonly after: CheckoutDesign;
    }
  | StockOperationDetails
  | MenuPriceDetails
  | {
      readonly kind: "publish_cafe_menu";
      readonly documentRevision: number;
      readonly expectedMenuRevision: number | null;
      readonly menu: CafeMenuDetails;
      readonly entryNames: readonly CafeMenuEntryName[];
      readonly addedEntryIds: readonly string[];
      readonly removedNames: readonly string[];
      /** Plan 108: the names of the option groups that change with the menu. */
      readonly changedOptionGroups: readonly string[];
      readonly priceChanges: readonly CafeOptionPriceChangeDetails[];
    };

export type CommerceActionAmount = Readonly<{
  readonly value: number;
  readonly currency: string;
}> | null;

type CommerceCancellationExecution =
  | Readonly<{ readonly kind: "provider_managed" }>
  | Readonly<{
      readonly kind: "commerce_full_refund";
      readonly merchantRevision: number;
      readonly paymentId: string;
      readonly paymentRevision: number;
      readonly fulfillmentId: string;
      readonly fulfillmentRevision: number;
      readonly checkoutProfileId: string;
      readonly checkoutProfileRevision: number;
      readonly refundPolicyId: string;
      readonly refundAmountMinor: number;
      readonly refundCurrency: string;
    }>
  | Readonly<{
      /** A counter sale: the way the money goes back, and how much. */
      readonly kind: "commerce_counter_sale";
      readonly merchantRevision: number;
      readonly paymentId: string;
      readonly paymentRevision: number;
      readonly fulfillmentId: string;
      readonly fulfillmentRevision: number;
      readonly refundWay: CounterSaleRefundWay;
      readonly refundAmountMinor: number;
      readonly refundCurrency: string;
    }>;

const COUNTER_SALE_REFUND_WAYS = [
  "provider",
  "cash",
  "manual_cash",
  "none",
] as const;

type CounterSaleRefundWay = (typeof COUNTER_SALE_REFUND_WAYS)[number];

export function parseCommerceActionRecordResponse(
  raw: unknown,
): CommerceActionRecord {
  const providerResult =
    isRecord(raw) && isRecord(raw.action)
      ? raw.action.providerResult
      : undefined;
  if (
    !isRecord(raw) ||
    raw.ok !== true ||
    !isRecord(raw.action) ||
    !isRecord(raw.action.nonce) ||
    typeof raw.action.nonce.value !== "string" ||
    typeof raw.action.caseId !== "string" ||
    typeof raw.action.proposalId !== "string" ||
    typeof raw.action.state !== "string" ||
    typeof raw.action.verb !== "string" ||
    typeof raw.action.resourceKey !== "string" ||
    !isCommerceActionAuthority(raw.action.commerceSystem) ||
    (providerResult !== undefined &&
      providerResult !== null &&
      typeof providerResult !== "string") ||
    !isCommerceActionState(raw.action.state)
  ) {
    throw new Error("Commerce action response is invalid.");
  }
  const amount = parseCommerceActionAmount(raw.action.amount);
  return {
    nonce: raw.action.nonce.value,
    caseId: raw.action.caseId,
    proposalId: raw.action.proposalId,
    state: raw.action.state,
    verb: raw.action.verb,
    resourceKey: raw.action.resourceKey,
    amount,
    commerceSystem: parseCommerceActionAuthority(raw.action.commerceSystem),
    details: parseCommerceActionDetails(raw.action.details),
    receipt: parseCommerceProviderReceipt(providerResult ?? null),
  };
}

/** A pending reconciliation keeps the same indeterminate action and can be checked again. */
/**
 * The Slack notice that an action's read or run answers with. An answer with
 * no notice, such as a rejection, knows of none.
 */
export function parseCommerceActionSlackNotice(
  raw: unknown,
): CommerceActionSlackNotice {
  const notice = isRecord(raw) ? raw.slack_notice : undefined;
  if (!isRecord(notice)) return { state: "none" };
  switch (notice.state) {
    case "sent":
      return { state: "sent" };
    case "waiting":
      return typeof notice.reason === "string" &&
        typeof notice.retryAt === "number"
        ? { state: "waiting", reason: notice.reason, retryAt: notice.retryAt }
        : { state: "none" };
    case "refused":
      return typeof notice.reason === "string"
        ? { state: "refused", reason: notice.reason }
        : { state: "none" };
    default:
      return { state: "none" };
  }
}

export function parseCommerceActionExecutionResponse(
  raw: unknown,
): CommerceActionRecord {
  if (
    isRecord(raw) &&
    raw.ok === false &&
    raw.error === "commerce_action_reconciliation_pending"
  ) {
    const action = parseCommerceActionRecordResponse({
      ok: true,
      action: raw.action,
    });
    if (action.state !== "indeterminate")
      throw new Error("Pending reconciliation must retain an unknown outcome.");
    return action;
  }
  return parseCommerceActionRecordResponse(raw);
}

function parseCommerceActionDetails(raw: unknown): CommerceActionDetails {
  if (!isRecord(raw) || typeof raw.kind !== "string") {
    throw new Error("Commerce action details are invalid.");
  }
  switch (raw.kind) {
    case "cancel_order":
      if (
        !hasExactKeys(raw, [
          "kind",
          "resourceId",
          "expectedRevision",
          "reason",
          "refund",
          "restock",
          "notifyCustomer",
          "note",
          "execution",
        ]) ||
        typeof raw.resourceId !== "string" ||
        !isPositiveInteger(raw.expectedRevision) ||
        !isCancellationReason(raw.reason) ||
        (raw.refund !== "none" && raw.refund !== "full") ||
        typeof raw.restock !== "boolean" ||
        typeof raw.notifyCustomer !== "boolean" ||
        (raw.note !== null && typeof raw.note !== "string")
      ) {
        throw new Error("Order cancellation details are invalid.");
      }
      return {
        kind: raw.kind,
        resourceId: raw.resourceId,
        expectedRevision: raw.expectedRevision,
        reason: raw.reason,
        refund: raw.refund,
        restock: raw.restock,
        notifyCustomer: raw.notifyCustomer,
        note: raw.note,
        execution: parseCommerceCancellationExecution(raw.execution),
      };
    case "publish_catalog_listing":
      if (
        typeof raw.productId !== "string" ||
        !isPositiveInteger(raw.productRevision) ||
        typeof raw.variantId !== "string" ||
        !isPositiveInteger(raw.variantRevision) ||
        typeof raw.offerId !== "string" ||
        !isPositiveInteger(raw.offerRevision) ||
        typeof raw.salesChannelId !== "string" ||
        !isPositiveInteger(raw.salesChannelRevision)
      ) {
        throw new Error("Catalog listing details are invalid.");
      }
      return {
        kind: raw.kind,
        productId: raw.productId,
        productRevision: raw.productRevision,
        variantId: raw.variantId,
        variantRevision: raw.variantRevision,
        offerId: raw.offerId,
        offerRevision: raw.offerRevision,
        salesChannelId: raw.salesChannelId,
        salesChannelRevision: raw.salesChannelRevision,
      };
    case "update_product_description":
      if (
        !nonEmptyText(raw.productId) ||
        !isPositiveInteger(raw.productRevision) ||
        typeof raw.description !== "string" ||
        raw.description.length > DESCRIPTION_LIMIT
      ) {
        throw new Error("Product description details are invalid.");
      }
      return {
        kind: raw.kind,
        productId: raw.productId,
        productRevision: raw.productRevision,
        description: raw.description,
      };
    case "attach_tracking":
      if (
        typeof raw.batchId !== "string" ||
        !/^tracking_batch_[0-9a-f]{64}$/u.test(raw.batchId) ||
        !isPositiveInteger(raw.merchantRevision) ||
        typeof raw.orderId !== "string" ||
        typeof raw.fulfillmentId !== "string" ||
        !isPositiveInteger(raw.fulfillmentRevision) ||
        typeof raw.shipmentId !== "string" ||
        !isPositiveInteger(raw.shipmentRevision) ||
        typeof raw.trackingNumber !== "string"
      ) {
        throw new Error("Tracking attachment details are invalid.");
      }
      return {
        kind: raw.kind,
        batchId: raw.batchId,
        merchantRevision: raw.merchantRevision,
        orderId: raw.orderId,
        fulfillmentId: raw.fulfillmentId,
        fulfillmentRevision: raw.fulfillmentRevision,
        shipmentId: raw.shipmentId,
        shipmentRevision: raw.shipmentRevision,
        trackingNumber: raw.trackingNumber,
      };
    case "patch_commerce_list_entry":
      if (
        !hasExactKeys(raw, [
          "kind",
          "entryId",
          "listId",
          "expectedRevision",
          "expectedListRevision",
        ]) ||
        !nonEmptyText(raw.entryId) ||
        !nonEmptyText(raw.listId) ||
        !isPositiveInteger(raw.expectedRevision) ||
        !isPositiveInteger(raw.expectedListRevision)
      ) {
        throw new Error("Commerce list-entry patch details are invalid.");
      }
      return {
        kind: raw.kind,
        entryId: raw.entryId,
        listId: raw.listId,
        expectedRevision: raw.expectedRevision,
        expectedListRevision: raw.expectedListRevision,
      };
    case "adjust_offer_price":
      if (
        !nonEmptyText(raw.offerId) ||
        !isPositiveInteger(raw.expectedOfferRevision) ||
        !isPositiveInteger(raw.expectedPolicyRevision) ||
        !isPositiveInteger(raw.proposedPriceMinor) ||
        typeof raw.currency !== "string" ||
        !/^[A-Z]{3}$/u.test(raw.currency)
      ) {
        throw new Error("Offer price change details are invalid.");
      }
      return {
        kind: raw.kind,
        offerId: raw.offerId,
        expectedOfferRevision: raw.expectedOfferRevision,
        expectedPolicyRevision: raw.expectedPolicyRevision,
        proposedPriceMinor: raw.proposedPriceMinor,
        currency: raw.currency,
      };
    case "publish_cafe_menu":
      return parseCafeMenuDetails(raw);
    case "change_menu_price":
      return parseMenuPriceDetails(raw);
    case "refund_order":
      return parseOrderRefundDetails(raw);
    case "resolve_unplaced_capture":
      if (
        !nonEmptyText(raw.paymentAttemptId) ||
        !isPositiveInteger(raw.expectedRevision) ||
        (raw.resolution !== "refunded" &&
          raw.resolution !== "placed_by_hand") ||
        (raw.note !== null && typeof raw.note !== "string") ||
        typeof raw.amountMinor !== "number" ||
        !nonEmptyText(raw.currency) ||
        !nonEmptyText(raw.providerPaymentReference)
      )
        throw new Error("Capture resolution details are invalid.");
      return {
        kind: raw.kind,
        paymentAttemptId: raw.paymentAttemptId,
        expectedRevision: raw.expectedRevision,
        resolution: raw.resolution,
        note: raw.note,
        amountMinor: raw.amountMinor,
        currency: raw.currency,
        providerPaymentReference: raw.providerPaymentReference,
      };
    case "change_checkout_payment_routes": {
      const before = parseRouteDetails(raw.before);
      const after = parseRouteDetails(raw.after);
      if (
        !nonEmptyText(raw.storefrontId) ||
        !nonEmptyText(raw.checkoutProfileId) ||
        !isPositiveInteger(raw.checkoutProfileRevision) ||
        !nonEmptyText(raw.profileName) ||
        before === null ||
        after === null
      )
        throw new Error("Checkout payment route details are invalid.");
      return {
        kind: raw.kind,
        storefrontId: raw.storefrontId,
        checkoutProfileId: raw.checkoutProfileId,
        checkoutProfileRevision: raw.checkoutProfileRevision,
        profileName: raw.profileName,
        before,
        after,
      };
    }
    case "change_checkout_design": {
      const before = parseCheckoutDesign(raw.before);
      const after = parseCheckoutDesign(raw.after);
      if (
        !nonEmptyText(raw.storefrontId) ||
        !nonEmptyText(raw.checkoutProfileId) ||
        !isPositiveInteger(raw.checkoutProfileRevision) ||
        !nonEmptyText(raw.profileName) ||
        !before.ok ||
        !after.ok
      )
        throw new Error("Checkout design details are invalid.");
      return {
        kind: raw.kind,
        storefrontId: raw.storefrontId,
        checkoutProfileId: raw.checkoutProfileId,
        checkoutProfileRevision: raw.checkoutProfileRevision,
        profileName: raw.profileName,
        before: before.value,
        after: after.value,
      };
    }
    case "stock_operation":
      return parseStockOperationDetails(raw);
    default:
      throw new Error("Commerce action details are invalid.");
  }
}

function parseRouteDetails(raw: unknown): CheckoutPaymentMethodRoute[] | null {
  if (!Array.isArray(raw)) return null;
  const routes: CheckoutPaymentMethodRoute[] = [];
  for (const route of raw as unknown[]) {
    if (
      !isRecord(route) ||
      !isPaymentMethod(route.method) ||
      !nonEmptyText(route.paymentProviderBindingId)
    )
      return null;
    routes.push({
      method: route.method,
      paymentProviderBindingId: route.paymentProviderBindingId,
    });
  }
  return routes;
}

function parseOrderRefundDetails(
  raw: Record<string, unknown>,
): Variant<CommerceActionDetails, "refund_order"> {
  if (
    !nonEmptyText(raw.orderId) ||
    !nonEmptyText(raw.reason) ||
    !isPositiveInteger(raw.amountMinor) ||
    !nonEmptyText(raw.currency) ||
    typeof raw.wholeOrder !== "boolean" ||
    typeof raw.shippingMinor !== "number" ||
    !Array.isArray(raw.lines) ||
    !Array.isArray(raw.taxes) ||
    (raw.providerRefundReference !== undefined &&
      !nonEmptyText(raw.providerRefundReference))
  )
    throw new Error("Refund details are invalid.");
  return {
    kind: "refund_order",
    orderId: raw.orderId,
    reason: raw.reason,
    amountMinor: raw.amountMinor,
    currency: raw.currency,
    wholeOrder: raw.wholeOrder,
    shippingMinor: raw.shippingMinor,
    providerRefundReference:
      typeof raw.providerRefundReference === "string"
        ? raw.providerRefundReference
        : null,
    lines: raw.lines.map((line: unknown) => {
      if (
        !isRecord(line) ||
        !nonEmptyText(line.orderLineId) ||
        typeof line.title !== "string" ||
        typeof line.amountMinor !== "number"
      )
        throw new Error("Refund line is invalid.");
      return {
        orderLineId: line.orderLineId,
        title: line.title,
        amountMinor: line.amountMinor,
      };
    }),
    taxes: raw.taxes.map((tax: unknown) => {
      if (
        !isRecord(tax) ||
        !nonEmptyText(tax.orderLineId) ||
        typeof tax.amountMinor !== "number"
      )
        throw new Error("Refund tax is invalid.");
      return { orderLineId: tax.orderLineId, amountMinor: tax.amountMinor };
    }),
  };
}

function parseCafeMenuDetails(
  raw: Record<string, unknown>,
): Variant<CommerceActionDetails, "publish_cafe_menu"> {
  const menu = raw.menu;
  if (
    !hasExactKeys(raw, [
      "kind",
      "documentRevision",
      "expectedMenuRevision",
      "menu",
      "entryNames",
      "addedEntryIds",
      "removedNames",
      "groupWrites",
      "priceChanges",
    ]) ||
    !Array.isArray(raw.groupWrites) ||
    !Array.isArray(raw.priceChanges) ||
    !isPositiveInteger(raw.documentRevision) ||
    (raw.expectedMenuRevision !== null &&
      !isPositiveInteger(raw.expectedMenuRevision)) ||
    !isRecord(menu) ||
    !nonEmptyText(menu.menuId) ||
    !nonEmptyText(menu.name) ||
    !Array.isArray(menu.sections) ||
    !Array.isArray(menu.entries) ||
    !Array.isArray(raw.entryNames) ||
    !Array.isArray(raw.addedEntryIds) ||
    !raw.addedEntryIds.every(nonEmptyText) ||
    !Array.isArray(raw.removedNames) ||
    !raw.removedNames.every((name) => typeof name === "string")
  )
    throw new Error("Menu publication details are invalid.");
  return {
    kind: "publish_cafe_menu",
    documentRevision: raw.documentRevision,
    expectedMenuRevision: raw.expectedMenuRevision,
    menu: {
      menuId: menu.menuId,
      name: menu.name,
      sections: menu.sections.map((section: unknown) => {
        if (
          !isRecord(section) ||
          !nonEmptyText(section.sectionId) ||
          !nonEmptyText(section.name) ||
          typeof section.position !== "number"
        )
          throw new Error("Menu section is invalid.");
        return {
          sectionId: section.sectionId,
          name: section.name,
          position: section.position,
        };
      }),
      entries: menu.entries.map((entry: unknown) => {
        if (
          !isRecord(entry) ||
          !nonEmptyText(entry.menuEntryId) ||
          !nonEmptyText(entry.sectionId)
        )
          throw new Error("Menu entry is invalid.");
        return { menuEntryId: entry.menuEntryId, sectionId: entry.sectionId };
      }),
    },
    entryNames: raw.entryNames.map((entry: unknown) => {
      if (
        !isRecord(entry) ||
        !nonEmptyText(entry.menuEntryId) ||
        typeof entry.displayName !== "string"
      )
        throw new Error("Menu entry name is invalid.");
      return {
        menuEntryId: entry.menuEntryId,
        displayName: entry.displayName,
      };
    }),
    addedEntryIds: raw.addedEntryIds,
    removedNames: raw.removedNames,
    changedOptionGroups: raw.groupWrites.map((write: unknown) => {
      const group = isRecord(write) ? write.modifierGroupRevision : undefined;
      if (!isRecord(group) || typeof group.name !== "string")
        throw new Error("Menu option group is invalid.");
      return group.name;
    }),
    priceChanges: raw.priceChanges.map(parseOptionPriceChange),
  };
}

function parseOptionPriceChange(raw: unknown): CafeOptionPriceChangeDetails {
  if (
    !isRecord(raw) ||
    typeof raw.group !== "string" ||
    typeof raw.option !== "string" ||
    (raw.before !== null && !isMoney(raw.before)) ||
    !isMoney(raw.after)
  )
    throw new Error("Menu option price is invalid.");
  return {
    group: raw.group,
    option: raw.option,
    before:
      raw.before === null
        ? null
        : {
            amountMinor: raw.before.amountMinor,
            currency: raw.before.currency,
          },
    after: { amountMinor: raw.after.amountMinor, currency: raw.after.currency },
  };
}

function isMoney(
  value: unknown,
): value is Readonly<{ amountMinor: number; currency: string }> {
  return (
    isRecord(value) &&
    typeof value.amountMinor === "number" &&
    typeof value.currency === "string"
  );
}

function parseCommerceActionAuthority(raw: unknown): CommerceActionAuthority {
  if (!isCommerceActionAuthority(raw)) {
    throw new Error("Commerce action authority is invalid.");
  }
  switch (raw.kind) {
    case "commerce_system":
      return {
        kind: raw.kind,
        system: raw.system,
        revision: raw.revision,
      };
    case "integration_account":
      return {
        kind: raw.kind,
        integrationAccountId: raw.integrationAccountId,
      };
    default:
      return assertNever(raw, "Unexpected commerce action value");
  }
}

function isCommerceActionAuthority(
  raw: unknown,
): raw is CommerceActionAuthority {
  if (!isRecord(raw) || typeof raw.kind !== "string") return false;
  switch (raw.kind) {
    case "commerce_system":
      return (
        hasExactKeys(raw, ["kind", "system", "revision"]) &&
        isCommerceSystemKind(raw.system) &&
        isPositiveInteger(raw.revision)
      );
    case "integration_account":
      return (
        hasExactKeys(raw, ["kind", "integrationAccountId"]) &&
        nonEmptyText(raw.integrationAccountId)
      );
    default:
      return false;
  }
}

function nonEmptyText(value: unknown): value is string {
  return (
    typeof value === "string" && value.trim().length > 0 && value.length <= 256
  );
}

export function parseCommerceActionAmount(raw: unknown): CommerceActionAmount {
  if (raw === null) return null;
  if (
    !isRecord(raw) ||
    !hasExactKeys(raw, ["value", "currency"]) ||
    typeof raw.value !== "number" ||
    !Number.isFinite(raw.value) ||
    typeof raw.currency !== "string" ||
    raw.currency.length === 0
  ) {
    throw new Error("Commerce action amount is invalid.");
  }
  return { value: raw.value, currency: raw.currency };
}

function parseCommerceCancellationExecution(
  raw: unknown,
): CommerceCancellationExecution {
  if (!isRecord(raw) || typeof raw.kind !== "string") {
    throw new Error("Order cancellation execution is invalid.");
  }
  switch (raw.kind) {
    case "provider_managed":
      if (!hasExactKeys(raw, ["kind"])) {
        throw new Error("Order cancellation execution is invalid.");
      }
      return { kind: raw.kind };
    case "commerce_full_refund":
      if (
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
        ]) ||
        typeof raw.paymentId !== "string" ||
        raw.paymentId.length === 0 ||
        typeof raw.fulfillmentId !== "string" ||
        raw.fulfillmentId.length === 0 ||
        typeof raw.checkoutProfileId !== "string" ||
        raw.checkoutProfileId.length === 0 ||
        typeof raw.refundPolicyId !== "string" ||
        raw.refundPolicyId.length === 0 ||
        !isPositiveInteger(raw.merchantRevision) ||
        !isPositiveInteger(raw.paymentRevision) ||
        !isPositiveInteger(raw.fulfillmentRevision) ||
        !isPositiveInteger(raw.checkoutProfileRevision) ||
        !isPositiveInteger(raw.refundAmountMinor) ||
        typeof raw.refundCurrency !== "string" ||
        raw.refundCurrency.length === 0
      ) {
        throw new Error("Order cancellation execution is invalid.");
      }
      return {
        kind: raw.kind,
        merchantRevision: raw.merchantRevision,
        paymentId: raw.paymentId,
        paymentRevision: raw.paymentRevision,
        fulfillmentId: raw.fulfillmentId,
        fulfillmentRevision: raw.fulfillmentRevision,
        checkoutProfileId: raw.checkoutProfileId,
        checkoutProfileRevision: raw.checkoutProfileRevision,
        refundPolicyId: raw.refundPolicyId,
        refundAmountMinor: raw.refundAmountMinor,
        refundCurrency: raw.refundCurrency,
      };
    case "commerce_counter_sale": {
      const refundWay = COUNTER_SALE_REFUND_WAYS.find(
        (way) => way === raw.refundWay,
      );
      const { refundAmountMinor } = raw;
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
        ]) ||
        typeof raw.paymentId !== "string" ||
        raw.paymentId.length === 0 ||
        typeof raw.fulfillmentId !== "string" ||
        raw.fulfillmentId.length === 0 ||
        !isPositiveInteger(raw.merchantRevision) ||
        !isPositiveInteger(raw.paymentRevision) ||
        !isPositiveInteger(raw.fulfillmentRevision) ||
        refundWay === undefined ||
        typeof refundAmountMinor !== "number" ||
        // The amount is zero only when no money goes back.
        (refundWay === "none"
          ? refundAmountMinor !== 0
          : !isPositiveInteger(refundAmountMinor)) ||
        typeof raw.refundCurrency !== "string" ||
        raw.refundCurrency.length === 0
      ) {
        throw new Error("Order cancellation execution is invalid.");
      }
      return {
        kind: raw.kind,
        merchantRevision: raw.merchantRevision,
        paymentId: raw.paymentId,
        paymentRevision: raw.paymentRevision,
        fulfillmentId: raw.fulfillmentId,
        fulfillmentRevision: raw.fulfillmentRevision,
        refundWay,
        refundAmountMinor,
        refundCurrency: raw.refundCurrency,
      };
    }
    default:
      throw new Error("Order cancellation execution is invalid.");
  }
}

function isCancellationReason(
  value: unknown,
): value is Variant<CommerceActionDetails, "cancel_order">["reason"] {
  return (
    value === "customer_requested" ||
    value === "fraud_suspected" ||
    value === "inventory_unavailable"
  );
}

function parseCommerceProviderReceipt(
  raw: unknown,
): CommerceProviderReceipt | null {
  if (raw === null || typeof raw !== "string") return null;
  try {
    return readCommerceProviderReceipt(JSON.parse(raw));
  } catch {
    return null;
  }
}

function isCommerceActionState(
  raw: string,
): raw is CommerceActionRecord["state"] {
  switch (raw) {
    case "proposed":
    case "approval_requested":
    case "signed":
    case "executing":
    case "confirmed":
    case "failed":
    case "rejected":
    case "expired":
    case "indeterminate":
      return true;
    default:
      return false;
  }
}
