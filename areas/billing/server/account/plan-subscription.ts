import {
  isBillingPaymentState,
  isPaidPlanId,
  type BillingSales,
} from "@kiji-kinetics/control-api/portal/billing";
import { parseUserId, type UserId } from "@kiji-kinetics/control-api/ids";
import type { OrganisationId } from "@kiji-kinetics/kernel/ids";
import type { OrganisationQuerySource } from "@kiji-kinetics/tenancy/data/query-source";

/**
 * The organisation_plan_subscription row (BIL-01): the plan that an
 * Organisation pays at Stripe. The Stripe customer is in the billing account,
 * and Jev has its own subscription there. The row starts with the first paid
 * month. A plan that ended keeps its row as `canceled`.
 */
export type PlanSubscription = Readonly<{
  subscriptionId: string;
  /** When Stripe made the subscription, in milliseconds. */
  subscriptionCreatedAt: number;
  planId: NonNullable<BillingSales["subscription"]>["planId"];
  paymentState: NonNullable<BillingSales["subscription"]>["paymentState"];
  /** The end of the month that runs, in milliseconds. */
  periodEnd: number;
  /** False: the plan ends at `periodEnd`. */
  renews: boolean;
  /** The person who paid at Stripe Checkout. */
  startedBy: UserId;
}>;

export async function readPlanSubscription(
  db: OrganisationQuerySource,
  organisationId: OrganisationId,
): Promise<PlanSubscription | null> {
  const row = await db
    .prepare(
      `SELECT stripe_subscription_id, subscription_created_at, plan_id,
         payment_state, period_end, renews, started_by_user_id
       FROM organisation_plan_subscription WHERE organisation_id = ?`,
    )
    .bind(organisationId)
    .first<Record<string, unknown>>();
  if (row === null) return null;
  const startedBy =
    typeof row.started_by_user_id === "string"
      ? parseUserId(row.started_by_user_id)
      : null;
  if (
    typeof row.stripe_subscription_id !== "string" ||
    typeof row.subscription_created_at !== "number" ||
    !isPaidPlanId(row.plan_id) ||
    !isBillingPaymentState(row.payment_state) ||
    row.payment_state === "none" ||
    typeof row.period_end !== "number" ||
    startedBy?.ok !== true
  )
    throw new Error("organisation_plan_subscription_invalid");
  return {
    subscriptionId: row.stripe_subscription_id,
    subscriptionCreatedAt: row.subscription_created_at,
    planId: row.plan_id,
    paymentState: row.payment_state,
    periodEnd: row.period_end,
    renews: row.renews === 1,
    startedBy: startedBy.value,
  };
}

/** Stores the plan. The caller compares first, so a repeat writes nothing. */
export async function writePlanSubscription(
  db: OrganisationQuerySource,
  organisationId: OrganisationId,
  plan: PlanSubscription,
  now: number,
): Promise<void> {
  await db
    .prepare(
      `INSERT INTO organisation_plan_subscription
         (organisation_id, stripe_subscription_id, subscription_created_at,
          plan_id, payment_state, period_end, renews, started_by_user_id, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (organisation_id) DO UPDATE SET
         stripe_subscription_id = excluded.stripe_subscription_id,
         subscription_created_at = excluded.subscription_created_at,
         plan_id = excluded.plan_id,
         payment_state = excluded.payment_state,
         period_end = excluded.period_end,
         renews = excluded.renews,
         started_by_user_id = excluded.started_by_user_id,
         updated_at = excluded.updated_at`,
    )
    .bind(
      organisationId,
      plan.subscriptionId,
      plan.subscriptionCreatedAt,
      plan.planId,
      plan.paymentState,
      plan.periodEnd,
      plan.renews ? 1 : 0,
      plan.startedBy,
      now,
    )
    .run();
}
