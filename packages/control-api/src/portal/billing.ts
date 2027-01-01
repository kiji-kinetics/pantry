import { isRecord } from "@kiji-kinetics/std";
import { isAiCurrency, type AiCurrency } from "./ai-balance";
import { parseChatHistoryRule, type ChatHistoryRule } from "./chat";

export type BillingPaymentState = "none" | "active" | "past_due" | "canceled";

export const PAID_PLAN_IDS = ["starter", "growth", "pro"] as const;
export type PaidPlanId = (typeof PAID_PLAN_IDS)[number];

export function isPaidPlanId(value: unknown): value is PaidPlanId {
  return PAID_PLAN_IDS.some((id) => id === value);
}

export const CREDIT_PACK_IDS = ["small", "medium", "large"] as const;
export type CreditPackId = (typeof CREDIT_PACK_IDS)[number];

function isCreditPackId(value: unknown): value is CreditPackId {
  return CREDIT_PACK_IDS.some((id) => id === value);
}

export type BillingPurchase = Readonly<{ currency: AiCurrency }> &
  (
    | Readonly<{ kind: "plan"; planId: PaidPlanId }>
    | Readonly<{ kind: "credits"; packId: CreditPackId }>
  );

export type PaymentPage =
  Readonly<{ kind: "setup" }> | Readonly<{ kind: "manage" }> | BillingPurchase;

const BUYER_RIGHTS = ["all", "credits", "none"] as const;

export type BillingSales = Readonly<{
  currency: AiCurrency | null;
  mayBuy: (typeof BUYER_RIGHTS)[number];
  subscription: Readonly<{
    planId: PaidPlanId;
    paymentState: Exclude<BillingPaymentState, "none">;
    periodEnd: number;
    renews: boolean;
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
  creditDays: number;
}>;

export type BillingView = Readonly<{
  plan: Readonly<{
    id: string;
    name: string;
    freeJevUseMicrousd: number;
    highestSpendingLimitMinor: number;
    chatHistory: ChatHistoryRule | null;
  }>;
  sales: BillingSales | null;
  open: boolean;
  paymentState: BillingPaymentState;
  freeUse: Readonly<{
    usedMicrousd: number;
    limitMicrousd: number;
    resetsAt: number;
  }> | null;
  paidUse: Readonly<{
    enabled: boolean;
    spentMinor: number;
    spendingLimitMinor: number;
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

function isChatHistory(value: unknown): boolean {
  return value === null || parseChatHistoryRule(value) !== null;
}

function amount(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}
