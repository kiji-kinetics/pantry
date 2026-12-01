import { BuyerPaymentStateStage } from "./buyer-checkout/payment-state-stage.ts";

/**
 * A storefront's buyer checkout (Plan 77 step 2). Each layer below is one stage of the checkout, in the order of the calls: the storefront and its catalog, the cart, the quote reads, the checkout, its refresh, the payment, the placed order, the reconciliation (Refactor 14), a change of method and the state that the payment frame reads (Plan 98).
 */
export class BuyerCheckoutAuthority extends BuyerPaymentStateStage {}
