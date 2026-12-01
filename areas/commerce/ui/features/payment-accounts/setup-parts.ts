import { KomojuPaymentAccountSetup } from "./komoju-account";
import { StripePaymentAccountSetup } from "./stripe-account";

/**
 * The payment account parts of the Integrations page: the shop's Stripe
 * account and its own KOMOJU account (Plan 98). The Portal wiring gives them
 * to the page, so the Integrations area imports no commerce file.
 */
export const PAYMENT_ACCOUNT_SETUP_PARTS = {
  stripeSetup: StripePaymentAccountSetup,
  komojuSetup: KomojuPaymentAccountSetup,
} as const;
