import { isRecord } from "@kiji-kinetics/std";
import { isAiCurrency, type AiCurrency } from "./ai-balance";
import { parseChatHistoryRule, type ChatHistoryRule } from "./chat";

/**
 * Settings › Billing (Plan 95 step 6): the plan, the payment state in
 * Pantry's own Stripe account, and the free and paid Jev use of the month.
 * Only the owner and an admin read it. Pantry keeps no card data, so the view
 * has none.
 */
export type BillingPaymentState = "none" | "active" | "past_due" | "canceled";

/** The plans that a shop can buy. */
export const PAID_PLAN_IDS = ["starter", "growth", "pro"] as const;
export type PaidPlanId = (typeof PAID_PLAN_IDS)[number];

export function isPaidPlanId(value: unknown): value is PaidPlanId {
  return PAID_PLAN_IDS.some((id) => id === value);
}

/** The amounts of credits that a shop can buy. */
export const CREDIT_PACK_IDS = ["small", "medium", "large"] as const;
export type CreditPackId = (typeof CREDIT_PACK_IDS)[number];

export function isCreditPackId(value: unknown): value is CreditPackId {
  return CREDIT_PACK_IDS.some((id) => id === value);
}

/** What the owner buys on the Stripe page. */
export type BillingPurchase = Readonly<{ currency: AiCurrency }> &
  (
    | Readonly<{ kind: "plan"; planId: PaidPlanId }>
    | Readonly<{ kind: "credits"; packId: CreditPackId }>
  );

const BUYER_RIGHTS = ["all", "credits", "none"] as const;

/** What the shop bought and can buy (BIL-01). Money is in whole yen or cents. */
export type BillingSales = Readonly<{
  /** The one currency of the shop, or null before its first payment. */
  currency: AiCurrency | null;
  /** What the person who reads may buy: the owner all, an admin with the right only credits. */
  mayBuy: (typeof BUYER_RIGHTS)[number];
  /** The plan that the shop pays, or null. */
  subscription: Readonly<{
    planId: PaidPlanId;
    paymentState: Exclude<BillingPaymentState, "none">;
    /** The end of the month that runs. */
    periodEnd: number;
    /** False: the plan ends at `periodEnd`. */
    renews: boolean;
    /** Another person paid. A new owner must change the card. */
    cardOfOther: boolean;
  }> | null;
  plans: readonly Readonly<{
    id: PaidPlanId;
    priceMinor: Readonly<Record<AiCurrency, number>>;
    includedAiMinor: Readonly<Record<AiCurrency, number>>;
  }>[];
  packs: readonly Readonly<{
    id: CreditPackId;
    priceMinor: Readonly<Record<AiCurrency, number>>;
  }>[];
  /** Credits end this many days after the payment. */
  creditDays: number;
}>;

export type BillingView = Readonly<{
  plan: Readonly<{
    id: string;
    name: string;
    /** The free Jev use of each UTC month, as TypeSafe cost. */
    freeJevUseMicrousd: number;
    /** The highest monthly spending limit, in US cents. */
    highestSpendingLimitMinor: number;
    /**
     * How long a Portal chat with no message stays (Plan 112), as Kiji staff
     * set it for the plan. Null keeps each chat.
     */
    chatHistory: ChatHistoryRule | null;
  }>;
  /** The plans and the credits, or null while the shop can buy none. */
  sales: BillingSales | null;
  /** Whether this deployment bills paid Jev use through Stripe. When false, its payment setup is closed. */
  open: boolean;
  paymentState: BillingPaymentState;
  /** Null when the Organisation's own TypeSafe key pays for Jev. */
  freeUse: Readonly<{
    usedMicrousd: number;
    limitMicrousd: number;
    /** The first millisecond of the next UTC month. */
    resetsAt: number;
  }> | null;
  paidUse: Readonly<{
    enabled: boolean;
    /** The charge of the month so far, in US cents. */
    spentMinor: number;
    spendingLimitMinor: number;
    /** Paid use is on and at its limit: Jev stops until the next month. */
    limitReached: boolean;
  }>;
}>;

const UNAVAILABLE = "Billing is unavailable.";

export function parseBillingView(raw: unknown): BillingView {
  if (
    !isRecord(raw) ||
    !isRecord(raw.plan) ||
    typeof raw.plan.id !== "string" ||
    typeof raw.plan.name !== "string" ||
    !amount(raw.plan.freeJevUseMicrousd) ||
    !amount(raw.plan.highestSpendingLimitMinor) ||
    !isChatHistory(raw.plan.chatHistory) ||
    typeof raw.open !== "boolean" ||
    !isBillingPaymentState(raw.paymentState) ||
    !isRecord(raw.paidUse) ||
    typeof raw.paidUse.enabled !== "boolean" ||
    !amount(raw.paidUse.spentMinor) ||
    !amount(raw.paidUse.spendingLimitMinor) ||
    typeof raw.paidUse.limitReached !== "boolean"
  )
    throw new Error(UNAVAILABLE);
  const { freeUse } = raw;
  if (
    freeUse !== null &&
    (!isRecord(freeUse) ||
      !amount(freeUse.usedMicrousd) ||
      !amount(freeUse.limitMicrousd) ||
      !amount(freeUse.resetsAt))
  )
    throw new Error(UNAVAILABLE);
  return {
    plan: {
      id: raw.plan.id,
      name: raw.plan.name,
      freeJevUseMicrousd: raw.plan.freeJevUseMicrousd,
      highestSpendingLimitMinor: raw.plan.highestSpendingLimitMinor,
      chatHistory: parseChatHistoryRule(raw.plan.chatHistory),
    },
    sales: raw.sales === null ? null : parseSales(raw.sales),
    open: raw.open,
    paymentState: raw.paymentState,
    freeUse:
      freeUse === null
        ? null
        : {
            usedMicrousd: freeUse.usedMicrousd as number,
            limitMicrousd: freeUse.limitMicrousd as number,
            resetsAt: freeUse.resetsAt as number,
          },
    paidUse: {
      enabled: raw.paidUse.enabled,
      spentMinor: raw.paidUse.spentMinor,
      spendingLimitMinor: raw.paidUse.spendingLimitMinor,
      limitReached: raw.paidUse.limitReached,
    },
  };
}

export function isBillingPaymentState(
  value: unknown,
): value is BillingPaymentState {
  return (
    value === "none" ||
    value === "active" ||
    value === "past_due" ||
    value === "canceled"
  );
}

function parseSales(raw: unknown): BillingSales {
  const mayBuy = isRecord(raw)
    ? BUYER_RIGHTS.find((right) => right === raw.mayBuy)
    : undefined;
  if (
    !isRecord(raw) ||
    (raw.currency !== null && !isAiCurrency(raw.currency)) ||
    mayBuy === undefined ||
    !Array.isArray(raw.plans) ||
    !Array.isArray(raw.packs) ||
    !amount(raw.creditDays)
  )
    throw new Error(UNAVAILABLE);
  return {
    currency: raw.currency,
    mayBuy,
    subscription:
      raw.subscription === null ? null : parseSubscription(raw.subscription),
    plans: raw.plans.map((plan: unknown) => {
      if (!isRecord(plan) || !isPaidPlanId(plan.id))
        throw new Error(UNAVAILABLE);
      return {
        id: plan.id,
        priceMinor: parsePrices(plan.priceMinor),
        includedAiMinor: parsePrices(plan.includedAiMinor),
      };
    }),
    packs: raw.packs.map((pack: unknown) => {
      if (!isRecord(pack) || !isCreditPackId(pack.id))
        throw new Error(UNAVAILABLE);
      return { id: pack.id, priceMinor: parsePrices(pack.priceMinor) };
    }),
    creditDays: raw.creditDays,
  };
}

function parseSubscription(
  raw: unknown,
): NonNullable<BillingSales["subscription"]> {
  if (
    !isRecord(raw) ||
    !isPaidPlanId(raw.planId) ||
    !isBillingPaymentState(raw.paymentState) ||
    raw.paymentState === "none" ||
    !amount(raw.periodEnd) ||
    typeof raw.renews !== "boolean" ||
    typeof raw.cardOfOther !== "boolean"
  )
    throw new Error(UNAVAILABLE);
  return {
    planId: raw.planId,
    paymentState: raw.paymentState,
    periodEnd: raw.periodEnd,
    renews: raw.renews,
    cardOfOther: raw.cardOfOther,
  };
}

function parsePrices(raw: unknown): Readonly<Record<AiCurrency, number>> {
  if (!isRecord(raw) || !amount(raw.JPY) || !amount(raw.USD))
    throw new Error(UNAVAILABLE);
  return { JPY: raw.JPY, USD: raw.USD };
}

/** A rule, or null for a plan that keeps each chat. */
function isChatHistory(value: unknown): boolean {
  return value === null || parseChatHistoryRule(value) !== null;
}

function amount(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}
