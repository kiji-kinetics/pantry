import type { StockOperationAction } from "./stock-operations";
import type {
  CreateModifierGroupRevisionCommand,
  PublishMenuCommand,
} from "@kiji-kinetics/commerce-client";
import type { Variant } from "@kiji-kinetics/type-utils";
import type { CheckoutPaymentMethodRoute } from "@kiji-kinetics/commerce-contracts";
import type { CheckoutDesign } from "@kiji-kinetics/commerce-contracts/checkout-design";

export type OrderRefundLine = Readonly<{
  orderLineId: string;
  title: string;
  amountMinor: number;
}>;

export type OrderRefundAction = Readonly<{
  kind: "refund_order";
  orderId: string;
  providerOrderId: string;
  expectedOrderRevision: number;
  reason: string;
  paymentId: string;
  refundPolicyId: string;
  amountMinor: number;
  currency: string;
  wholeOrder: boolean;
  lines: readonly OrderRefundLine[];
  taxes: readonly Readonly<{ orderLineId: string; amountMinor: number }>[];
  shippingMinor: number;
  providerRefundReference?: string;
}>;

export type ResolveUnplacedCaptureAction = Readonly<{
  kind: "resolve_unplaced_capture";
  paymentAttemptId: string;
  expectedRevision: number;
  resolution: "refunded" | "placed_by_hand";
  note: string | null;
  amountMinor: number;
  currency: string;
  providerPaymentReference: string;
}>;

export type LiveCheckoutTarget = Readonly<{
  storefrontId: string;
  checkoutProfileId: string;
  checkoutProfileRevision: number;
  profileName: string;
}>;

export type ChangeCheckoutPaymentRoutesAction = LiveCheckoutTarget &
  Readonly<{
    kind: "change_checkout_payment_routes";
    before: readonly CheckoutPaymentMethodRoute[];
    after: readonly CheckoutPaymentMethodRoute[];
  }>;

export type ChangeCheckoutDesignAction = LiveCheckoutTarget &
  Readonly<{
    kind: "change_checkout_design";
    before: CheckoutDesign;
    after: CheckoutDesign;
  }>;

export type MenuPriceMoney = Readonly<{
  amountMinor: number;
  currency: string;
}>;

export type MenuPriceSide = Readonly<{
  price: MenuPriceMoney;
  compareAtPrice: MenuPriceMoney | null;
}>;

export type ChangeMenuPriceAction = Readonly<{
  kind: "change_menu_price";
  offerId: string;
  expectedOfferRevision: number;
  menuEntryId: string;
  itemName: string;
  before: MenuPriceSide;
  after: MenuPriceSide;
}>;

export type PublishCafeMenuAction = Readonly<{
  kind: "publish_cafe_menu";
  documentRevision: number;
  expectedMenuRevision: number | null;
  menu: PublishMenuCommand["menu"];
  entryNames: readonly Readonly<{ menuEntryId: string; displayName: string }>[];
  addedEntryIds: readonly string[];
  removedNames: readonly string[];
  groupWrites: readonly Readonly<{
    modifierGroupRevision: CreateModifierGroupRevisionCommand["modifierGroupRevision"];
    expectedRevision: number | null;
  }>[];
  priceChanges: readonly Readonly<{
    group: string;
    option: string;
    before: MenuPriceMoney | null;
    after: MenuPriceMoney;
  }>[];
}>;

const COMMERCE_CANCELLATION_REASONS = [
  "customer_requested",
  "fraud_suspected",
  "inventory_unavailable",
] as const;

type CommerceCancellationReason =
  (typeof COMMERCE_CANCELLATION_REASONS)[number];

export function isCommerceCancellationReason(
  value: unknown,
): value is CommerceCancellationReason {
  return (COMMERCE_CANCELLATION_REASONS as readonly unknown[]).includes(value);
}

export type CommerceActionRequest =
  | PublishCafeMenuAction
  | ChangeMenuPriceAction
  | OrderRefundAction
  | ResolveUnplacedCaptureAction
  | ChangeCheckoutPaymentRoutesAction
  | ChangeCheckoutDesignAction
  | StockOperationAction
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
      readonly reason: CommerceCancellationReason;
      readonly refund: "none" | "full";
      readonly restock: boolean;
      readonly notifyCustomer: boolean;
      readonly note: string | null;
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
      readonly kind: "adjust_offer_price";
      readonly offerId: string;
      readonly expectedOfferRevision: number;
      readonly expectedPolicyRevision: number;
      readonly proposedPriceMinor: number;
      readonly currency: string;
    }
  | {
      readonly kind: "submit_supplier_payout";
      readonly payoutId: string;
      readonly expectedPayoutRevision: number;
      readonly approvalDigest: string;
    }
  | {
      readonly kind: "resume_supplier_payout_funding";
      readonly payoutId: string;
      readonly expectedPayoutRevision: number;
      readonly approvalDigest: string;
      readonly attemptId: string;
      readonly providerTransferId: string;
    };

export type CommerceCancellationRequest = Variant<
  CommerceActionRequest,
  "cancel_order"
>;

type CommerceOnlineCancellationAuthority = Readonly<{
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
}>;

export const COMMERCE_COUNTER_REFUND_WAYS = [
  "provider",
  "cash",
  "manual_cash",
  "none",
] as const;

type CommerceCounterRefundWay = (typeof COMMERCE_COUNTER_REFUND_WAYS)[number];

type CommerceCounterSaleCancellationAuthority = Readonly<{
  readonly kind: "commerce_counter_sale";
  readonly merchantRevision: number;
  readonly paymentId: string;
  readonly paymentRevision: number;
  readonly fulfillmentId: string;
  readonly fulfillmentRevision: number;
  readonly refundWay: CommerceCounterRefundWay;
  readonly refundAmountMinor: number;
  readonly refundCurrency: string;
}>;

export type CommerceCancellationAuthority =
  | CommerceOnlineCancellationAuthority
  | CommerceCounterSaleCancellationAuthority;

type CommerceCancellationPathFields = Readonly<{
  readonly kind: "cancel_order";
  readonly resourceId: string;
  readonly expectedRevision: number;
  readonly reason: CommerceCancellationRequest["reason"];
  readonly refund: CommerceCancellationRequest["refund"];
  readonly restock: boolean;
  readonly notifyCustomer: boolean;
  readonly note: string | null;
}>;

export type CommerceActionError =
  | { readonly code: "commerce_action_invalid"; readonly field: string }
  | { readonly code: "commerce_action_record_missing" }
  | {
      readonly code: "commerce_action_revision_stale";
      readonly expected: number;
      readonly actual: number;
    }
  | { readonly code: "commerce_action_provider_unsupported" }
  | {
      readonly code: "commerce_action_authority_rebase_required";
      readonly expectedRevision: number;
      readonly actualRevision: number;
    }
  | { readonly code: "commerce_action_path_invalid" }
  | { readonly code: "commerce_action_event_invalid"; readonly field: string };

export type CommerceActionPath =
  | Exclude<CommerceActionRequest, CommerceCancellationRequest>
  | (CommerceCancellationRequest & {
      readonly execution: Readonly<{ readonly kind: "provider_managed" }>;
    })
  | (CommerceCancellationPathFields & {
      readonly execution: CommerceCancellationAuthority;
    });
