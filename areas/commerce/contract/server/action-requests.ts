// The governed commerce actions that an approval signs: the request of each
// kind, the path of an approved action and its errors. The action modules of
// commerce parse and build them; another area names them through the
// contract.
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
  /** The canonical order id, as the action ledger names a record. */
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
  /**
   * KOMOJU's id of a refund that staff made in KOMOJU's dashboard (Plan 98).
   * With it, the approval records that refund in Commerce and moves no money;
   * without it, Commerce refunds through the provider.
   */
  providerRefundReference?: string;
}>;

/**
 * Staff record what they did for a capture that placed no order (Plan 98):
 * the money went back in the provider's dashboard, or staff made the order
 * by hand. The amount and the provider's payment are for the approval card.
 */
export type ResolveUnplacedCaptureAction = Readonly<{
  kind: "resolve_unplaced_capture";
  paymentAttemptId: string;
  /** The capture revision that the proposal read; a later one is refused. */
  expectedRevision: number;
  resolution: "refunded" | "placed_by_hand";
  note: string | null;
  amountMinor: number;
  currency: string;
  providerPaymentReference: string;
}>;

/**
 * The live checkout of a storefront, as a proposal read it. The approval
 * writes the change into a new draft of this profile, publishes it and
 * activates it, as the Portal does. A later revision is refused.
 */
export type LiveCheckoutTarget = Readonly<{
  storefrontId: string;
  checkoutProfileId: string;
  checkoutProfileRevision: number;
  profileName: string;
}>;

/** A new payment route for each method of a storefront's checkout (Plan 98). */
export type ChangeCheckoutPaymentRoutesAction = LiveCheckoutTarget &
  Readonly<{
    kind: "change_checkout_payment_routes";
    before: readonly CheckoutPaymentMethodRoute[];
    after: readonly CheckoutPaymentMethodRoute[];
  }>;

/** A new design of a storefront's checkout page (Plan 170). */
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
  /** The "was" price of a deal; null when the item has no deal. */
  compareAtPrice: MenuPriceMoney | null;
}>;

export type ChangeMenuPriceAction = Readonly<{
  kind: "change_menu_price";
  /** The plain Commerce offer ID of the menu item. */
  offerId: string;
  /** The offer revision that the proposal read; a later one is refused. */
  expectedOfferRevision: number;
  /** The menu item (Commerce menu entry) that the boards show. */
  menuEntryId: string;
  /** The item's name on the menu, for the card. */
  itemName: string;
  before: MenuPriceSide;
  after: MenuPriceSide;
}>;

export type PublishCafeMenuAction = Readonly<{
  kind: "publish_cafe_menu";
  /** The draft revision that the proposal read, for the approval card. */
  documentRevision: number;
  /** The published revision that this menu replaces; null for the first. */
  expectedMenuRevision: number | null;
  menu: PublishMenuCommand["menu"];
  /** Each entry's name in the draft, because a Commerce entry has none. */
  entryNames: readonly Readonly<{ menuEntryId: string; displayName: string }>[];
  addedEntryIds: readonly string[];
  removedNames: readonly string[];
  /**
   * Plan 108: the option group revisions that go before the menu, in order;
   * a new group has no `expectedRevision`. An action of before phase 2 has
   * none.
   */
  groupWrites: readonly Readonly<{
    modifierGroupRevision: CreateModifierGroupRevisionCommand["modifierGroupRevision"];
    expectedRevision: number | null;
  }>[];
  /** Each changed or new option price of a written group, for the card. */
  priceChanges: readonly Readonly<{
    group: string;
    option: string;
    before: MenuPriceMoney | null;
    after: MenuPriceMoney;
  }>[];
}>;

/** The reasons that the engine takes for an order cancellation. */
const COMMERCE_CANCELLATION_REASONS = [
  "customer_requested",
  "fraud_suspected",
  "inventory_unavailable",
] as const;

type CommerceCancellationReason =
  (typeof COMMERCE_CANCELLATION_REASONS)[number];

/** True when the value is one of {@link COMMERCE_CANCELLATION_REASONS}. */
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
      /**
       * One immediate price change on a listed Offer.
       *
       * Both revisions are bound: the Offer the proposal was built against and
       * the price policy the approval was given under. A change to either
       * needs a new proposal, because the allowance the operator approved may
       * no longer be the one that applies.
       */
      readonly kind: "adjust_offer_price";
      readonly offerId: string;
      readonly expectedOfferRevision: number;
      readonly expectedPolicyRevision: number;
      readonly proposedPriceMinor: number;
      readonly currency: string;
    }
  | {
      /**
       * Submitting one approved supplier payout to its provider.
       *
       * The payout revision is bound because the approval is single-use: a
       * payout that has moved on since the proposal was built is not the one
       * anybody approved, and the economics digest it carries is the proof of
       * which one they did.
       */
      readonly kind: "submit_supplier_payout";
      readonly payoutId: string;
      readonly expectedPayoutRevision: number;
      readonly approvalDigest: string;
    }
  | {
      /** Funding the exact Wise transfer recovered after interrupted creation. */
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

/** The cancellation of an online order: its whole payment goes back. */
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

/**
 * How the money of a cancelled counter sale goes back (Plan 90 Phase 6):
 * `provider` through the payment provider, `cash` as the cash of a cash
 * sale, `manual_cash` as cash for a capture that the provider cannot refund
 * (FeliCa, transit IC), and `none` for a sale that is refunded in full.
 */
export const COMMERCE_COUNTER_REFUND_WAYS = [
  "provider",
  "cash",
  "manual_cash",
  "none",
] as const;

type CommerceCounterRefundWay = (typeof COMMERCE_COUNTER_REFUND_WAYS)[number];

/**
 * The cancellation of a counter sale before its hand-over. The approval
 * signs the refund way and the amount; the amount is zero only with `none`.
 */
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

/**
 * The path of an approved action: the request, with the execution of a
 * cancellation bound to its provider or to the full Commerce refund.
 */
export type CommerceActionPath =
  | Exclude<CommerceActionRequest, CommerceCancellationRequest>
  | (CommerceCancellationRequest & {
      readonly execution: Readonly<{ readonly kind: "provider_managed" }>;
    })
  | (CommerceCancellationPathFields & {
      readonly execution: CommerceCancellationAuthority;
    });
