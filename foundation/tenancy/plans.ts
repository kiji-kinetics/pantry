import type { PaidPlanId } from "@kiji-kinetics/control-api/portal/billing";

export type OrganisationPlanId = "beta" | "plus" | PaidPlanId;

export type OrganisationPlan = Readonly<{
  id: OrganisationPlanId;
  name: string;
  freeJevUseMicrousd: number;
  defaultSpendingLimitMinor: number;
  highestSpendingLimitMinor: number;
}>;

const JEV_LIMITS = {
  freeJevUseMicrousd: 1_000_000,
  defaultSpendingLimitMinor: 500,
  highestSpendingLimitMinor: 1_000,
} as const;

const PLAN_CATALOG: Readonly<Record<OrganisationPlanId, OrganisationPlan>> =
  Object.freeze({
    beta: Object.freeze({ id: "beta", name: "Beta", ...JEV_LIMITS }),
    plus: Object.freeze({ id: "plus", name: "Plus", ...JEV_LIMITS }),
    starter: Object.freeze({ id: "starter", name: "Starter", ...JEV_LIMITS }),
    growth: Object.freeze({ id: "growth", name: "Growth", ...JEV_LIMITS }),
    pro: Object.freeze({ id: "pro", name: "Pro", ...JEV_LIMITS }),
  });

export const DEFAULT_PLAN_ID: OrganisationPlanId = "beta";

export function organisationPlan(id: OrganisationPlanId): OrganisationPlan {
  return PLAN_CATALOG[id];
}

export function organisationPlans(): readonly OrganisationPlan[] {
  return Object.values(PLAN_CATALOG);
}

export function parseOrganisationPlan(raw: unknown): OrganisationPlan | null {
  return typeof raw === "string" && Object.hasOwn(PLAN_CATALOG, raw)
    ? PLAN_CATALOG[raw as OrganisationPlanId]
    : null;
}
