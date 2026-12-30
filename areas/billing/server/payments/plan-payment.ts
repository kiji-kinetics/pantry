import {
  stripeBillingConfig,
  type StripeBillingCall,
} from "@kiji-kinetics/area-billing-contract/server/stripe-account";
import { requireActiveOrganisationActorAtScope } from "@kiji-kinetics/actor-runtime/actors/actor-router";
import {
  isAiCurrency,
  type AiCurrency,
} from "@kiji-kinetics/control-api/portal/ai-balance";
import { isPaidPlanId } from "@kiji-kinetics/control-api/portal/billing";
import { parseUserId } from "@kiji-kinetics/control-api/ids";
import type { Env } from "@kiji-kinetics/kernel/env";
import { newRequestId } from "@kiji-kinetics/kernel/ids";
import { traceWarn } from "@kiji-kinetics/kernel/observability";
import { isRecord } from "@kiji-kinetics/std";
import type { OrganisationExecutionScope } from "@kiji-kinetics/tenancy/organisation-execution-scope";
import { moveOrganisationPlan } from "@kiji-kinetics/tenancy/plan-move";
import {
  DEFAULT_PLAN_ID,
  organisationPlan,
} from "@kiji-kinetics/tenancy/plans";
import {
  readPlanSubscription,
  writePlanSubscription,
  type PlanSubscription,
} from "../account/plan-subscription";
import type { AiWalletPayment } from "../meter/organisation-part";
import type { PlanChange } from "../wallet/wallet-store";
import { microOfMinor } from "../prices/charge";
import { PAID_PLANS, PLAN_KEY } from "../prices/products";
import { endStripeSubscription, readStripeSubscription } from "./stripe-client";
import { subscriptionPaymentState } from "./subscription-state";

type PlanAtStripe = PlanSubscription &
  Readonly<{ currency: AiCurrency; periodStart: number; paid: boolean }>;

export async function syncPlan(
  input: Readonly<{
    env: Env;
    call: StripeBillingCall;
    scope: OrganisationExecutionScope;
    subscriptionId: string;
    now: number;
  }>,
): Promise<"changed" | "unchanged"> {
  const { env, call, scope, now } = input;
  const { database, organisationId } = scope;
  const read = await readStripeSubscription(call, input.subscriptionId);
  if (!read.ok) throw new Error(read.error.code);
  const plan = parsePlanAtStripe(read.value);
  if (plan === null) throw new Error("stripe_plan_subscription_invalid");
  const row = await readPlanSubscription(database, organisationId);
  const same = row?.subscriptionId === plan.subscriptionId;
  if (same && row.paymentState === "canceled") return "unchanged";
  if (plan.paymentState !== "canceled" && !(await isOpen(scope))) {
    const ended = await endStripeSubscription(call, plan.subscriptionId, "now");
    if (!ended.ok) throw new Error(ended.error.code);
    traceWarn("billing.plan_of_archived_shop_ended", {
      requestId: newRequestId(),
      organisation_id: organisationId,
    });
    return "unchanged";
  }
  if (!same) {
    if (
      !plan.paid ||
      (row !== null && row.subscriptionCreatedAt > plan.subscriptionCreatedAt)
    )
      return "unchanged";
    if (row !== null && row.paymentState !== "canceled") {
      const ended = await endStripeSubscription(
        call,
        row.subscriptionId,
        "period_end",
      );
      if (!ended.ok) throw new Error(ended.error.code);
    }
  }
  await applyToWallet(env, scope, {
    kind: "plan",
    plan: plan.paymentState === "canceled" ? null : walletPlan(plan),
  });
  const moved = await moveOrganisationPlan({
    directory: env.DB,
    execution: scope,
    plan: organisationPlan(
      plan.paymentState === "canceled" ? DEFAULT_PLAN_ID : plan.planId,
    ),
    userId: plan.startedBy,
    now,
  });
  if (!moved.ok) throw new Error(moved.error.code);
  if (row !== null && samePlan(row, plan)) return "unchanged";
  await writePlanSubscription(database, organisationId, plan, now);
  return "changed";
}

async function isOpen(scope: OrganisationExecutionScope): Promise<boolean> {
  const shop = await scope.database
    .prepare("SELECT status FROM organisation WHERE organisation_id = ?")
    .bind(scope.organisationId)
    .first<{ status: unknown }>();
  return shop?.status === "active";
}

export async function stopPlan(
  input: Readonly<{ env: Env; scope: OrganisationExecutionScope; now: number }>,
): Promise<boolean> {
  const { env, scope, now } = input;
  const plan = await readPlanSubscription(scope.database, scope.organisationId);
  if (plan === null || plan.paymentState === "canceled") return true;
  const config = stripeBillingConfig(env);
  if (config === null) return false;
  const call = { config };
  const { subscriptionId } = plan;
  try {
    await endStripeSubscription(call, subscriptionId, "now");
    await syncPlan({ env, call, scope, subscriptionId, now });
    const after = await readPlanSubscription(
      scope.database,
      scope.organisationId,
    );
    return after?.paymentState === "canceled";
  } catch {
    return false;
  }
}

export async function applyToWallet(
  env: Env,
  scope: OrganisationExecutionScope,
  payment: AiWalletPayment,
): Promise<void> {
  const organisation = await requireActiveOrganisationActorAtScope({
    env,
    scope,
    now: Date.now(),
  });
  const applied = await organisation.applyAiPayment({
    organisationId: scope.organisationId,
    payment,
  });
  if (!applied.ok) throw new Error(applied.error.code);
}

function walletPlan(plan: PlanAtStripe): PlanChange {
  const { currency } = plan;
  return {
    currency,
    includedMicro: microOfMinor(
      PAID_PLANS[plan.planId].includedAi[currency],
      currency,
    ),
    paidMonth: plan.paid
      ? { start: plan.periodStart, end: plan.periodEnd }
      : null,
    renews: plan.renews,
  };
}

function samePlan(a: PlanSubscription, b: PlanSubscription): boolean {
  return (
    a.subscriptionId === b.subscriptionId &&
    a.planId === b.planId &&
    a.paymentState === b.paymentState &&
    a.periodEnd === b.periodEnd &&
    a.renews === b.renews
  );
}

function parsePlanAtStripe(
  raw: Readonly<Record<string, unknown>>,
): PlanAtStripe | null {
  const items = isRecord(raw.items) ? raw.items.data : null;
  const item: unknown = Array.isArray(items) ? items[0] : null;
  const price = isRecord(item) ? item.price : null;
  const planId =
    isRecord(price) && isRecord(price.metadata)
      ? price.metadata[PLAN_KEY]
      : null;
  const currency =
    typeof raw.currency === "string" ? raw.currency.toUpperCase() : null;
  const paymentState = subscriptionPaymentState(raw.status);
  const startedBy =
    isRecord(raw.metadata) && typeof raw.metadata.started_by === "string"
      ? parseUserId(raw.metadata.started_by)
      : null;
  if (
    typeof raw.id !== "string" ||
    typeof raw.created !== "number" ||
    !isRecord(item) ||
    typeof item.current_period_start !== "number" ||
    typeof item.current_period_end !== "number" ||
    !isPaidPlanId(planId) ||
    !isAiCurrency(currency) ||
    paymentState === null ||
    startedBy?.ok !== true
  )
    return null;
  return {
    subscriptionId: raw.id,
    subscriptionCreatedAt: raw.created * 1_000,
    planId,
    currency,
    paymentState,
    periodStart: item.current_period_start * 1_000,
    periodEnd: item.current_period_end * 1_000,
    paid:
      paymentState === "active" &&
      isRecord(raw.latest_invoice) &&
      raw.latest_invoice.status === "paid",
    renews:
      paymentState !== "canceled" &&
      raw.cancel_at_period_end !== true &&
      typeof raw.cancel_at !== "number",
    startedBy: startedBy.value,
  };
}
