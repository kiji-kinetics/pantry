import type { PaidPlanId } from "@kiji-kinetics/control-api/portal/billing";

/**
 * The plan catalog (Plan 95, "Plans"). `organisation.plan` names one entry.
 * A new plan needs an entry here, not a table. Kiji staff move an
 * Organisation to another plan (`plan-move.ts`) and set the chat rule of
 * each plan (`chat-retention.ts`, Plan 112). A shop buys Starter, Growth and
 * Pro in Settings › Billing; Billing has their prices and moves the plan
 * (BIL-01).
 */
export type OrganisationPlanId = "beta" | "plus" | PaidPlanId;

export type OrganisationPlan = Readonly<{
  id: OrganisationPlanId;
  /** The name that the Portal and the agent show. */
  name: string;
  /** Plan 88 D3: the free Jev use of each UTC month, as TypeSafe cost. */
  freeJevUseMicrousd: number;
  /** The monthly limit of paid Jev use until the owner sets one, in US cents. */
  defaultSpendingLimitMinor: number;
  /** The highest monthly limit that an owner can set, in US cents. */
  highestSpendingLimitMinor: number;
}>;

/** The Jev limits of each plan today. */
const JEV_LIMITS = {
  freeJevUseMicrousd: 1_000_000,
  defaultSpendingLimitMinor: 500,
  highestSpendingLimitMinor: 1_000,
} as const;

const PLAN_CATALOG: Readonly<Record<OrganisationPlanId, OrganisationPlan>> =
  Object.freeze({
    beta: Object.freeze({ id: "beta", name: "Beta", ...JEV_LIMITS }),
    // Plan 112 phase 4: the plan that keeps each chat (D2). Only Kiji staff
    // give it.
    plus: Object.freeze({ id: "plus", name: "Plus", ...JEV_LIMITS }),
    starter: Object.freeze({ id: "starter", name: "Starter", ...JEV_LIMITS }),
    growth: Object.freeze({ id: "growth", name: "Growth", ...JEV_LIMITS }),
    pro: Object.freeze({ id: "pro", name: "Pro", ...JEV_LIMITS }),
  });

/** The plan of a new Organisation, and of each Organisation today. */
export const DEFAULT_PLAN_ID: OrganisationPlanId = "beta";

export function organisationPlan(id: OrganisationPlanId): OrganisationPlan {
  return PLAN_CATALOG[id];
}

/** Each plan of the catalog, in a fixed order. */
export function organisationPlans(): readonly OrganisationPlan[] {
  return Object.values(PLAN_CATALOG);
}

/** The catalog entry of a stored plan value, or null for an unknown value. */
export function parseOrganisationPlan(raw: unknown): OrganisationPlan | null {
  return typeof raw === "string" && Object.hasOwn(PLAN_CATALOG, raw)
    ? PLAN_CATALOG[raw as OrganisationPlanId]
    : null;
}
