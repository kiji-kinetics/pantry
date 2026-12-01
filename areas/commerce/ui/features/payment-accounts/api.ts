import { isRecord } from "@kiji-kinetics/std";
import {
  ControlApiError,
  controlMutation,
  controlRead,
  controlSecretMutation,
} from "@kiji-kinetics/control/portal/control-client";
import {
  type KomojuPaymentAccount,
  type StripePaymentAccount,
  parseKomojuAccount,
  parseStripeAccount,
  unexpected,
} from "@kiji-kinetics/control-api/portal/payment-accounts";

function accountsPath(organisationId: string): string {
  return `/v1/control/organisations/${encodeURIComponent(organisationId)}/commerce/payment-accounts`;
}

async function readPaymentAccounts<Account>(
  organisationId: string,
  provider: "stripe" | "komoju",
  parse: (raw: unknown) => Account,
): Promise<readonly Account[]> {
  const raw = await controlRead(accountsPath(organisationId));
  const list = isRecord(raw) ? raw.accounts : undefined;
  if (!Array.isArray(list)) throw unexpected();
  return list
    .filter((item: unknown) => isRecord(item) && item.provider === provider)
    .map((item: unknown) => parse(item));
}

export function readStripePaymentAccounts(
  organisationId: string,
): Promise<readonly StripePaymentAccount[]> {
  return readPaymentAccounts(organisationId, "stripe", parseStripeAccount);
}

export function readKomojuPaymentAccounts(
  organisationId: string,
): Promise<readonly KomojuPaymentAccount[]> {
  return readPaymentAccounts(organisationId, "komoju", parseKomojuAccount);
}

export type KomojuAccountKeys = Readonly<{
  publishableKey: string;
  secretKey: string;
  webhookSecret: string;
  methods: readonly string[];
  offlinePaymentDays: number;
}>;

/**
 * Connects the shop's KOMOJU account, or replaces its keys. The keys go to
 * Pantry in this request only; the answer holds no secret.
 */
export async function connectKomojuAccount(
  organisationId: string,
  keys: KomojuAccountKeys,
): Promise<KomojuPaymentAccount> {
  // The tab keeps no copy of the body, so the keys live only in this request.
  const raw = await controlSecretMutation(
    `${accountsPath(organisationId)}/komoju`,
    "PUT",
    keys,
  );
  if (!isRecord(raw) || raw.ok !== true) throw unexpected();
  return parseKomojuAccount(raw.account);
}

/** Opens Stripe's hosted onboarding; Stripe returns the owner to `returnPath`. */
export async function startStripeOnboarding(
  organisationId: string,
  country: string,
  returnPath: string,
): Promise<string> {
  const raw = await controlMutation(
    `${accountsPath(organisationId)}/stripe/onboarding`,
    "POST",
    { country, returnPath },
    undefined,
    // Each link is good for one visit; a new click asks for a new link.
    { kind: "prepared", idempotencyKey: `portal-${crypto.randomUUID()}` },
  );
  if (!isRecord(raw) || typeof raw.onboardingUrl !== "string")
    throw unexpected();
  return raw.onboardingUrl;
}

export function paymentAccountErrorMessage(
  error: unknown,
  provider: "Stripe" | "KOMOJU" = "Stripe",
): string {
  const details =
    error instanceof ControlApiError && isRecord(error.details)
      ? error.details
      : null;
  const code = typeof details?.error === "string" ? details.error : null;
  switch (code) {
    case "payment_account_refused":
      return `${provider} refused this account for the shop.`;
    case "komoju_account_invalid":
      // Commerce names the field of a refusal, never its value.
      return typeof details?.detail === "string"
        ? `Check the KOMOJU details: ${details.detail}.`
        : "Check the KOMOJU details.";
    case "organisation_role_insufficient":
      return `Only an owner or an admin can change the ${provider} account.`;
    case "stripe_onboarding_invalid":
      return "Choose the country of the business.";
    case "commerce_binding_missing":
      return "This workspace has no shop yet.";
    default:
      return "Pantry could not reach the shop. Try again.";
  }
}
