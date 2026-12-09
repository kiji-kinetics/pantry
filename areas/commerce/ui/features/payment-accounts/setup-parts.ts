import { KomojuPaymentAccountSetup } from "./komoju-account";

/**
 * The payment account part of the Integrations page: the shop's own KOMOJU
 * account (Plan 98). The Portal wiring gives it to the page, so the
 * Integrations area imports no commerce file.
 */
export const PAYMENT_ACCOUNT_SETUP_PARTS = {
  komojuSetup: KomojuPaymentAccountSetup,
} as const;
