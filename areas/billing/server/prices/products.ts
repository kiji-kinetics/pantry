import type { AiCurrency } from "@kiji-kinetics/control-api/portal/ai-balance";
import type {
  CreditPackId,
  PaidPlanId,
} from "@kiji-kinetics/control-api/portal/billing";

type Money = Readonly<Record<AiCurrency, number>>;

export const PAID_PLANS: Readonly<
  Record<PaidPlanId, Readonly<{ price: Money; includedAi: Money }>>
> = {
  starter: {
    price: { JPY: 3_000, USD: 2_500 },
    includedAi: { JPY: 500, USD: 300 },
  },
  growth: {
    price: { JPY: 9_800, USD: 7_500 },
    includedAi: { JPY: 2_000, USD: 1_300 },
  },
  pro: {
    price: { JPY: 29_800, USD: 20_000 },
    includedAi: { JPY: 6_000, USD: 3_800 },
  },
};

export const CREDIT_PACKS: Readonly<Record<CreditPackId, Money>> = {
  small: { JPY: 1_000, USD: 1_000 },
  medium: { JPY: 3_000, USD: 2_000 },
  large: { JPY: 10_000, USD: 6_000 },
};

export const CREDIT_DAYS = 180;

export const PLAN_KEY = "pantry_plan";

export const PORTAL_CONFIGURATION_KEY = "pantry_billing";

export function planPriceKey(plan: PaidPlanId, currency: AiCurrency): string {
  return `pantry_plan_${plan}_${currency.toLowerCase()}`;
}
