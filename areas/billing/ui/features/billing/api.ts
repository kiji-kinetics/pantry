import { isRecord } from "@kiji-kinetics/std";
import {
  parseBillingView,
  type BillingView,
  type PaymentPage,
} from "@kiji-kinetics/control-api/portal/billing";
import {
  parseAiBalanceView,
  type AiBalanceView,
} from "@kiji-kinetics/control-api/portal/ai-balance";
import {
  parseAiUseView,
  type AiUseView,
} from "@kiji-kinetics/control-api/portal/ai-use";
import { controlRead } from "@kiji-kinetics/control/portal/control-client";
import { requestOperation } from "@kiji-kinetics/control/portal/operation-client";
import { readOnPage } from "@kiji-kinetics/control/portal/page-read";

export class BillingUnavailableError extends Error {
  constructor() {
    super("Billing is unavailable.");
  }
}

function billingPath(organisationId: string): string {
  return `/v1/control/organisations/${encodeURIComponent(organisationId)}/billing`;
}

export async function readBilling(
  organisationId: string,
): Promise<BillingView> {
  const raw = await controlRead(billingPath(organisationId));
  if (!isRecord(raw) || raw.ok !== true) throw new BillingUnavailableError();
  return parseBillingView(raw.value);
}

export async function openBillingPayment(
  organisationId: string,
  page: PaymentPage,
  returnPath: string,
): Promise<string> {
  const { url } = await requestOperation(
    organisationId,
    "payment_page.open",
    { page, returnPath },
    crypto.randomUUID(),
  );
  if (typeof url !== "string") throw new BillingUnavailableError();
  return url;
}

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
