import { isRecord } from "@kiji-kinetics/std";
import {
  parseBillingView,
  type BillingPurchase,
  type BillingView,
} from "@kiji-kinetics/control-api/portal/billing";
import {
  parseAiBalanceView,
  type AiBalanceView,
} from "@kiji-kinetics/control-api/portal/ai-balance";
import {
  parseAiUseView,
  type AiUseView,
} from "@kiji-kinetics/control-api/portal/ai-use";
import {
  controlMutation,
  controlRead,
} from "@kiji-kinetics/control/portal/control-client";
import { readOnPage } from "@kiji-kinetics/control/portal/page-read";

/** The control API answered without the billing state or the Stripe address. */
export class BillingUnavailableError extends Error {
  constructor() {
    super("Billing is unavailable.");
  }
}

function billingPath(organisationId: string): string {
  return `/v1/control/organisations/${encodeURIComponent(organisationId)}/billing`;
}

/** The billing state. Only the owner and an admin may read it. */
export async function readBilling(
  organisationId: string,
): Promise<BillingView> {
  const raw = await controlRead(billingPath(organisationId));
  if (!isRecord(raw) || raw.ok !== true) throw new BillingUnavailableError();
  return parseBillingView(raw.value);
}

/**
 * A page of Stripe: the payment setup of Jev, the Customer Portal with the
 * card and the plan, or the payment of a purchase.
 */
export type StripePage = "checkout" | "portal" | BillingPurchase;

/** The address of a Stripe page. Stripe returns the person to `returnPath`. */
export async function openBillingPayment(
  organisationId: string,
  page: StripePage,
  returnPath: string,
): Promise<string> {
  const raw = await controlMutation(
    `${billingPath(organisationId)}/${typeof page === "string" ? page : "purchase"}`,
    "POST",
    typeof page === "string" ? { returnPath } : { returnPath, purchase: page },
    undefined,
    // Each click opens a new Stripe page.
    { kind: "prepared", idempotencyKey: `portal-${crypto.randomUUID()}` },
  );
  if (!isRecord(raw) || raw.ok !== true || typeof raw.url !== "string")
    throw new BillingUnavailableError();
  return raw.url;
}

/** The use of Kiji AI in a month: of the shop, or of the member who asks. */
export function readAiUse(
  organisationId: string,
  month: "this" | "last",
  signal: AbortSignal,
): Promise<AiUseView> {
  return readOnPage(
    organisationId,
    { id: "ai_use.read", input: { month } },
    parseAiUseView,
    signal,
  );
}

/** What the shop has left for Kiji AI. Only the owner and an admin may read it. */
export function readAiBalance(
  organisationId: string,
  signal: AbortSignal,
): Promise<AiBalanceView> {
  return readOnPage(
    organisationId,
    { id: "ai_balance.read", input: {} },
    parseAiBalanceView,
    signal,
  );
}
