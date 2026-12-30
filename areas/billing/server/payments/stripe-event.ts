import type { BillingPaymentState } from "@kiji-kinetics/control-api/portal/billing";
import {
  stripeBillingConfig,
  type StripeBillingCall,
} from "@kiji-kinetics/area-billing-contract/server/stripe-account";
import {
  verifyStripeWebhookSignature,
  type StripeSignatureError,
} from "./stripe-webhook-signature";
import type { Env } from "@kiji-kinetics/kernel/env";
import type { OrganisationId } from "@kiji-kinetics/kernel/ids";
import type { Result } from "@kiji-kinetics/kernel/result";
import { assertNever, isRecord } from "@kiji-kinetics/std";
import type { Variant } from "@kiji-kinetics/type-utils";
import {
  readBillingAccount,
  readBillingAccountOfStripeCustomer,
  updateBillingAccountFromStripeEvent,
  type BillingAccount,
  type BillingPayment,
} from "../account/billing-account";
import { jevBilling } from "../jev-billing-port";
import {
  applyPurchaseEvent,
  parsePurchaseEvent,
  type PurchaseEvent,
} from "./purchase-event";
import { readChargeCustomer } from "./stripe-client";
import { subscriptionPaymentState } from "./subscription-state";
import {
  configuredOrganisationDatabases,
  OrganisationExecutionScope,
} from "@kiji-kinetics/tenancy/organisation-execution-scope";

export type BillingEventError = Readonly<{
  code:
    | "billing_closed"
    | StripeSignatureError["code"]
    | "billing_event_invalid"
    | "billing_unavailable";
}>;

export type BillingEventOutcome =
  | Readonly<{
      kind: "ignored";
      reason: "event_unsupported" | "account_unknown" | "event_older";
    }>
  | Readonly<{ kind: "unchanged" }>
  | Readonly<{
      kind: "changed";
      organisationId: OrganisationId;
      change: BillingPaymentState | PurchaseEvent["kind"];
    }>;

type BillingEvent = Readonly<{ created: number; customerId: string }> &
  (
    | Readonly<{ kind: "checkout_completed"; subscriptionId: string }>
    | Readonly<{
        kind: "subscription";
        subscriptionId: string;
        paymentState: Exclude<BillingPaymentState, "none">;
      }>
    | Readonly<{
        kind: "invoice_paid" | "invoice_payment_failed";
        subscriptionId: string | null;
      }>
  );

export async function applyStripeBillingEvent(
  input: Readonly<{
    env: Env;
    rawBody: string;
    signatureHeader: string | null;
    now: number;
  }>,
): Promise<Result<BillingEventOutcome, BillingEventError>> {
  const config = stripeBillingConfig(input.env);
  if (config === null) return failure("billing_closed");
  const verified = await verifyStripeWebhookSignature({
    rawBody: input.rawBody,
    signatureHeader: input.signatureHeader,
    signingSecret: config.webhookSecret,
    nowMs: input.now,
  });
  if (!verified.ok) return verified;
  const parsed = parseStripeEvent(input.rawBody);
  if (parsed === null) return failure("billing_event_invalid");
  const purchase = parsePurchaseEvent(
    parsed.type,
    parsed.created,
    parsed.object,
  );
  if (purchase === "other") return ignored("event_unsupported");
  if (purchase !== null)
    return applyPurchase({ ...input, call: { config }, event: purchase });
  const event = parseJevEvent(parsed);
  if (event === "invalid") return failure("billing_event_invalid");
  if (event === "unsupported") return ignored("event_unsupported");

  const located = await locateBillingAccount(input.env, event.customerId);
  if (located === "unavailable") return failure("billing_unavailable");
  if (located === null) return ignored("account_unknown");
  const { account, scope } = located;
  const next = accountAfterEvent(account, event);
  if (
    next.paymentState === account.paymentState &&
    next.stripeSubscriptionId === account.stripeSubscriptionId
  )
    return { ok: true, value: { kind: "unchanged" } };
  if (event.created < account.lastStripeEventCreated)
    return ignored("event_older");

  const syncJev = (
    of: BillingAccount,
    paymentState: BillingPaymentState,
  ): Promise<void> =>
    jevBilling.use().syncPayment({
      env: input.env,
      organisationId: of.organisationId,
      account: { paymentState, stripeCustomerId: of.stripeCustomerId },
      now: input.now,
    });
  try {
    await syncJev(account, next.paymentState);
    const stored = await updateBillingAccountFromStripeEvent(scope.database, {
      organisationId: account.organisationId,
      payment: next,
      eventCreated: event.created,
      now: input.now,
    });
    if (!stored) {
      const current = await readBillingAccount(
        scope.database,
        account.organisationId,
      );
      if (current !== null) await syncJev(current, current.paymentState);
      return ignored("event_older");
    }
  } catch {
    return failure("billing_unavailable");
  }
  return {
    ok: true,
    value: {
      kind: "changed",
      organisationId: account.organisationId,
      change: next.paymentState,
    },
  };
}

async function applyPurchase(
  input: Readonly<{
    env: Env;
    call: StripeBillingCall;
    event: PurchaseEvent;
    now: number;
  }>,
): Promise<Result<BillingEventOutcome, BillingEventError>> {
  const { event } = input;
  let customerId: string | null;
  if ("customerId" in event) customerId = event.customerId;
  else {
    const read = await readChargeCustomer(input.call, event.chargeId);
    if (!read.ok) return failure("billing_unavailable");
    customerId = read.value;
  }
  if (customerId === null) return ignored("account_unknown");
  const located = await locateBillingAccount(input.env, customerId);
  if (located === "unavailable") return failure("billing_unavailable");
  if (located === null) return ignored("account_unknown");
  const { scope } = located;
  try {
    const applied = await applyPurchaseEvent({ ...input, scope });
    return {
      ok: true,
      value:
        applied === "unchanged"
          ? { kind: "unchanged" }
          : {
              kind: "changed",
              organisationId: scope.organisationId,
              change: event.kind,
            },
    };
  } catch {
    return failure("billing_unavailable");
  }
}

async function locateBillingAccount(
  env: Env,
  customerId: string,
): Promise<
  | Readonly<{ account: BillingAccount; scope: OrganisationExecutionScope }>
  | "unavailable"
  | null
> {
  try {
    for (const database of configuredOrganisationDatabases(env)) {
      const account = await readBillingAccountOfStripeCustomer(
        database,
        customerId,
      );
      if (account === null) continue;
      const scope = await OrganisationExecutionScope.resolve(
        env,
        account.organisationId,
      );
      if (!scope.ok) return "unavailable";
      if (scope.value.database === database)
        return { account, scope: scope.value };
    }
    return null;
  } catch {
    return "unavailable";
  }
}

function accountAfterEvent(
  account: BillingAccount,
  event: BillingEvent,
): BillingPayment {
  switch (event.kind) {
    case "checkout_completed":
      return {
        paymentState: "active",
        stripeSubscriptionId: event.subscriptionId,
      };
    case "subscription":
      return account.stripeSubscriptionId !== null &&
        account.stripeSubscriptionId !== event.subscriptionId
        ? account
        : {
            paymentState: event.paymentState,
            stripeSubscriptionId: event.subscriptionId,
          };
    case "invoice_payment_failed":
      return account.paymentState === "active" && ofAccount(account, event)
        ? { ...account, paymentState: "past_due" }
        : account;
    case "invoice_paid":
      return account.paymentState === "past_due" && ofAccount(account, event)
        ? { ...account, paymentState: "active" }
        : account;
    default:
      return assertNever(event);
  }
}

function ofAccount(
  account: BillingAccount,
  event: Readonly<{ subscriptionId: string | null }>,
): boolean {
  return (
    event.subscriptionId === null ||
    event.subscriptionId === account.stripeSubscriptionId
  );
}

type StripeEvent = Readonly<{
  type: string;
  created: number;
  object: Readonly<Record<string, unknown>>;
}>;

function parseStripeEvent(rawBody: string): StripeEvent | null {
  let raw: unknown;
  try {
    raw = JSON.parse(rawBody);
  } catch {
    return null;
  }
  if (
    !isRecord(raw) ||
    typeof raw.type !== "string" ||
    typeof raw.created !== "number" ||
    !Number.isSafeInteger(raw.created) ||
    raw.created < 0 ||
    !isRecord(raw.data) ||
    !isRecord(raw.data.object)
  )
    return null;
  return { type: raw.type, created: raw.created, object: raw.data.object };
}

function parseJevEvent({
  type,
  created,
  object,
}: StripeEvent): BillingEvent | "invalid" | "unsupported" {
  const customerId = object.customer;
  const base = { created };
  switch (type) {
    case "checkout.session.completed":
      if (object.mode !== "subscription") return "unsupported";
      return stripeId(customerId, "cus_") &&
        stripeId(object.subscription, "sub_")
        ? {
            ...base,
            kind: "checkout_completed",
            customerId,
            subscriptionId: object.subscription,
          }
        : "invalid";
    case "customer.subscription.updated":
    case "customer.subscription.deleted": {
      const paymentState =
        type === "customer.subscription.deleted"
          ? "canceled"
          : subscriptionPaymentState(object.status);
      return stripeId(customerId, "cus_") &&
        stripeId(object.id, "sub_") &&
        paymentState !== null
        ? {
            ...base,
            kind: "subscription",
            customerId,
            subscriptionId: object.id,
            paymentState,
          }
        : "invalid";
    }
    case "invoice.paid":
    case "invoice.payment_failed":
      return stripeId(customerId, "cus_")
        ? {
            ...base,
            kind:
              type === "invoice.paid"
                ? "invoice_paid"
                : "invoice_payment_failed",
            customerId,
            subscriptionId: invoiceSubscription(object),
          }
        : "invalid";
    default:
      return "unsupported";
  }
}

function invoiceSubscription(
  invoice: Readonly<Record<string, unknown>>,
): string | null {
  const details = isRecord(invoice.parent)
    ? invoice.parent.subscription_details
    : null;
  return isRecord(details) && typeof details.subscription === "string"
    ? details.subscription
    : null;
}

function stripeId(value: unknown, prefix: "cus_" | "sub_"): value is string {
  return (
    typeof value === "string" &&
    value.startsWith(prefix) &&
    /^[A-Za-z0-9_]{5,255}$/u.test(value)
  );
}

function ignored(
  reason: Variant<BillingEventOutcome, "ignored">["reason"],
): Result<BillingEventOutcome, BillingEventError> {
  return { ok: true, value: { kind: "ignored", reason } };
}

function failure(
  code: BillingEventError["code"],
): Result<never, BillingEventError> {
  return { ok: false, error: { code } };
}
