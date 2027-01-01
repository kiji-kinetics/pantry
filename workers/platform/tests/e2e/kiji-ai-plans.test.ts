import { env } from "cloudflare:workers";
import { afterEach, beforeEach, expect, it } from "vitest";
import { newConversationId } from "@kiji-kinetics/control-api";
import type { BillingPurchase } from "@kiji-kinetics/control-api/portal/billing";
import { opaqueSubjectReference } from "@kiji-kinetics/authority/access-control/references";
import { CAPABILITY_KEYS } from "@kiji-kinetics/authority/authorization/capability-catalogue";
import { isRecord } from "@kiji-kinetics/std";

import { createGrant, enableCapability } from "./access-route-support";
import { PUBLIC_ORIGIN } from "./hibernatable-socket-support";
import { balance, CountingModel } from "./kiji-ai-balance-support";
import {
  createConversation,
  installMemoryFixture,
  instruct,
  type Member,
} from "./memory-support";
import { network } from "./network";
import { operateSignedIn } from "./passkey-support";
import {
  billing,
  installFakeStripe,
  sendEvent,
  signedEvent,
  type FakeStripe,
} from "./stripe-billing-support";
import { WriteMeter } from "./write-meter";

const DAY_MS = 24 * 3_600_000;
const RETURN_PATH = "/portal/memory/billing";
const STARTER_YEN = { id: "price_starterjpy", unit_amount: 3_000 };

let salesFrom: string | undefined;
beforeEach(() => {
  salesFrom = env.PANTRY_KIJI_AI_SALES_FROM;
});
afterEach(() => {
  setSalesFrom(salesFrom);
});

it(
  "sells a plan and credits in dollars, pays each answer from the plan first, and takes back what a refund returns",
  { timeout: 240_000 },
  async (): Promise<void> => {
    const stripe = installFakeStripe();
    const model = new CountingModel();
    const fixture = await installMemoryFixture();
    network.use(model.handler);
    const { author: owner, reviewer: admin, organisationId } = fixture;

    setSalesFrom(new Date().toISOString());
    expect(await balance(owner)).toEqual({ balance: null });
    expect((await billing(organisationId, owner.session)).sales).toBeNull();
    expect(await buy(owner, plan("growth", "USD"))).toEqual({
      status: 409,
      error: "billing_closed",
    });
    expect(stripe.calls).toEqual([]);

    setSalesFrom("2026-01-01T00:00:00Z");
    expect(await balance(owner)).toMatchObject({
      balance: { state: "ready", currency: "JPY", leftMinor: 500 },
    });
    expect((await billing(organisationId, owner.session)).sales).toMatchObject({
      currency: null,
      mayBuy: "all",
      subscription: null,
      creditDays: 180,
    });

    expect((await buy(admin, credits("small", "USD"))).status).toBe(404);
    await letAdminsBuyCredits(owner);
    expect((await buy(admin, plan("growth", "USD"))).status).toBe(404);
    expect((await buy(admin, credits("small", "USD"))).status).toBe(200);
    const customer = stripe.customers[0];
    if (customer === undefined) throw new Error("No Stripe customer");
    const pack = stripe.calls.at(-1)?.form;
    expect(pack).toMatchObject({
      mode: "payment",
      customer,
      success_url: `${PUBLIC_ORIGIN}${RETURN_PATH}`,
      "line_items[0][price_data][currency]": "usd",
      "line_items[0][price_data][unit_amount]": "1000",
      "invoice_creation[enabled]": "true",
    });

    stripe.prices.set("pantry_plan_growth_usd", {
      id: "price_growthusd",
      currency: "usd",
      unit_amount: 9_900,
    });
    expect(await buy(owner, plan("growth", "USD"))).toMatchObject({
      status: 409,
      error: "billing_provider_unavailable",
    });
    stripe.prices.set("pantry_plan_growth_usd", {
      id: "price_growthusd",
      currency: "usd",
      unit_amount: 7_500,
    });
    expect(await buy(owner, plan("growth", "USD"))).toMatchObject({
      status: 200,
      url: "https://checkout.stripe.test/session/1",
    });
    const checkout = stripe.calls.at(-1)?.form ?? {};
    expect(checkout).toMatchObject({
      mode: "subscription",
      customer,
      "line_items[0][price]": "price_growthusd",
      "tax_id_collection[enabled]": "true",
    });
    expect(stripe.customers).toHaveLength(1);

    const start = seconds(Date.now() - 60_000) * 1_000;
    const subscription = subscriptionOf(checkout, {
      id: "sub_growth",
      customer,
      plan: "growth",
      currency: "usd",
      start,
      end: start + 30 * DAY_MS,
    });
    stripe.objects.set("/v1/subscriptions/sub_growth", subscription);
    const paid = await signedEvent(
      "checkout.session.completed",
      seconds(start),
      {
        mode: "subscription",
        customer,
        subscription: "sub_growth",
        metadata: metadataOf(checkout, "metadata"),
      },
    );
    expect((await sendEvent(paid.body, paid.signature)).status).toBe(200);
    expect(await billing(organisationId, owner.session)).toMatchObject({
      plan: { id: "growth" },
      paymentState: "none",
      sales: {
        currency: "USD",
        subscription: {
          planId: "growth",
          paymentState: "active",
          renews: true,
          cardOfOther: false,
        },
      },
    });
    expect((await billing(organisationId, admin.session)).sales).toMatchObject({
      mayBuy: "credits",
      subscription: { cardOfOther: true },
    });
    expect(await amounts(owner)).toEqual([
      ["plan", 1_300, start + 30 * DAY_MS],
      ["trial", 313, null],
    ]);
    const meter = new WriteMeter();
    expect(
      await meter.during(async () => {
        expect((await sendEvent(paid.body, paid.signature)).status).toBe(200);
      }),
    ).toEqual({});
    expect(await buy(owner, plan("growth", "USD"))).toMatchObject({
      status: 409,
      error: "billing_plan_active",
    });
    expect(await buy(owner, credits("small", "JPY"))).toMatchObject({
      status: 409,
      error: "billing_currency_fixed",
    });

    const session = {
      mode: "payment",
      customer,
      payment_intent: "pi_credits",
      metadata: metadataOf(pack ?? {}, "metadata"),
    };
    await deliver("checkout.session.completed", start, {
      ...session,
      payment_status: "unpaid",
    });
    expect(await amounts(owner)).toHaveLength(2);
    for (let time = 0; time < 2; time += 1)
      await deliver("checkout.session.async_payment_succeeded", start, {
        ...session,
        payment_status: "paid",
      });
    const creditsEnd = start + 180 * DAY_MS;
    expect(await amounts(owner)).toEqual([
      ["plan", 1_300, start + 30 * DAY_MS],
      ["credits", 1_000, creditsEnd],
      ["trial", 313, null],
    ]);

    const chat = newConversationId();
    await createConversation(owner, chat, fixture.route);
    await instruct(owner, chat, "request_week", "Plan the week.");
    expect((await amounts(owner))[0]).toEqual([
      "plan",
      1_240,
      start + 30 * DAY_MS,
    ]);

    setPlan(subscription, "pro");
    await deliver("customer.subscription.updated", start, subscription);
    expect((await amounts(owner))[0]).toEqual([
      "plan",
      3_740,
      start + 30 * DAY_MS,
    ]);
    expect((await billing(organisationId, owner.session)).plan.id).toBe("pro");

    const charge = { customer, payment_intent: "pi_credits" };
    await deliver("charge.refunded", start, { ...charge, refunded: false });
    expect(await amounts(owner)).toHaveLength(3);
    await deliver("charge.refunded", start, { ...charge, refunded: true });
    await deliver("checkout.session.async_payment_succeeded", start, {
      ...session,
      payment_status: "paid",
    });
    expect((await amounts(owner)).map(([kind]) => kind)).toEqual([
      "plan",
      "trial",
    ]);

    await deliver("checkout.session.completed", start, {
      ...session,
      payment_intent: "pi_disputed",
      payment_status: "paid",
    });
    expect(await amounts(owner)).toHaveLength(3);
    stripe.objects.set("/v1/charges/ch_disputed", { customer });
    await deliver("charge.dispute.created", start, {
      charge: "ch_disputed",
      payment_intent: "pi_disputed",
    });
    expect(await amounts(owner)).toHaveLength(2);

    const written = await env.JOURNEY_ARTIFACTS.fetch(
      "http://artifacts/billing/kiji-ai-plans.json",
      {
        method: "PUT",
        body: JSON.stringify({
          page: await billing(organisationId, owner.session),
          balance: await balance(owner),
          checkout,
          pack,
        }),
      },
    );
    expect(written.status, await written.text()).toBe(200);
  },
);

it(
  "starts a new month before its payment, ends it without one, and ends the plan before an archive",
  { timeout: 240_000 },
  async (): Promise<void> => {
    setSalesFrom("2026-01-01T00:00:00Z");
    const stripe = installFakeStripe();
    const fixture = await installMemoryFixture();
    network.use(new CountingModel().handler);
    const { author: owner, organisationId } = fixture;
    const { checkout, customer } = await openStarter(stripe, owner);

    const renewal = seconds(Date.now() - 3_600_000) * 1_000;
    const subscription = subscriptionOf(checkout, {
      id: "sub_starter",
      customer,
      plan: "starter",
      currency: "jpy",
      start: renewal - 30 * DAY_MS,
      end: renewal,
    });
    stripe.objects.set("/v1/subscriptions/sub_starter", subscription);
    const invoice = {
      customer,
      parent: {
        subscription_details: {
          subscription: "sub_starter",
          metadata: subscription.metadata,
        },
      },
    };
    await deliver("invoice.paid", renewal, invoice);
    expect(await amounts(owner)).toEqual([
      ["plan", 500, renewal + 7 * DAY_MS],
      ["trial", 500, null],
    ]);
    const chat = newConversationId();
    await createConversation(owner, chat, fixture.route);
    await instruct(owner, chat, "request_week", "Plan the week.");
    expect((await amounts(owner))[0]).toEqual([
      "plan",
      404,
      renewal + 7 * DAY_MS,
    ]);

    setMonth(subscription, renewal, renewal + 30 * DAY_MS);
    subscription.status = "past_due";
    subscription.latest_invoice = { status: "open" };
    await deliver("invoice.payment_failed", renewal, invoice);
    expect(
      (await billing(organisationId, owner.session)).sales?.subscription,
    ).toMatchObject({ paymentState: "past_due" });
    expect((await amounts(owner))[0]).toEqual([
      "plan",
      404,
      renewal + 7 * DAY_MS,
    ]);
    subscription.status = "active";
    subscription.latest_invoice = { status: "paid" };
    await deliver("invoice.paid", renewal, invoice);
    expect((await amounts(owner))[0]).toEqual([
      "plan",
      404,
      renewal + 30 * DAY_MS,
    ]);

    stripe.down = true;
    expect(
      await operateSignedIn(organisationId, owner, "organisation.archive", {}),
    ).toMatchObject({
      status: 409,
      body: { error: "billing_provider_unavailable" },
    });
    expect((await billing(organisationId, owner.session)).plan.id).toBe(
      "starter",
    );
    stripe.down = false;
    const archived = await operateSignedIn(
      organisationId,
      owner,
      "organisation.archive",
      {},
    );
    expect(archived.status, JSON.stringify(archived.body)).toBe(200);
    expect(stripe.calls.at(-1)).toMatchObject({
      method: "DELETE",
      path: "/v1/subscriptions/sub_starter",
    });
    await deliver("customer.subscription.deleted", renewal, subscription);

    const late = subscriptionOf(checkout, {
      id: "sub_late",
      customer,
      plan: "starter",
      currency: "jpy",
      start: renewal + 1_800_000,
      end: renewal + 31 * DAY_MS,
    });
    stripe.objects.set("/v1/subscriptions/sub_late", late);
    await deliver("checkout.session.completed", renewal, {
      mode: "subscription",
      customer,
      subscription: "sub_late",
      metadata: metadataOf(checkout, "metadata"),
    });
    expect(stripe.calls.at(-1)).toMatchObject({
      method: "DELETE",
      path: "/v1/subscriptions/sub_late",
    });

    const restored = await operateSignedIn(
      organisationId,
      owner,
      "organisation.restore",
      {},
    );
    expect(restored.status, JSON.stringify(restored.body)).toBe(200);
    expect(await billing(organisationId, owner.session)).toMatchObject({
      plan: { id: "beta" },
      sales: { subscription: { paymentState: "canceled" } },
    });
    expect((await amounts(owner))[0]).toEqual([
      "plan",
      404,
      renewal + 30 * DAY_MS,
    ]);
  },
);

async function openStarter(stripe: FakeStripe, owner: Member) {
  stripe.prices.set("pantry_plan_starter_jpy", {
    ...STARTER_YEN,
    currency: "jpy",
  });
  expect((await buy(owner, plan("starter", "JPY"))).status).toBe(200);
  const customer = stripe.customers[0];
  const checkout = stripe.calls.at(-1)?.form;
  if (customer === undefined || checkout === undefined)
    throw new Error("No payment page");
  return { checkout, customer };
}

function plan(
  planId: "starter" | "growth" | "pro",
  currency: BillingPurchase["currency"],
): BillingPurchase {
  return { kind: "plan", planId, currency };
}

function credits(
  packId: "small" | "medium" | "large",
  currency: BillingPurchase["currency"],
): BillingPurchase {
  return { kind: "credits", packId, currency };
}

async function buy(
  person: Member,
  purchase: BillingPurchase,
): Promise<Readonly<{ status: number; url?: unknown; error?: unknown }>> {
  const { status, body } = await operateSignedIn(
    person.organisationId,
    person,
    "payment_page.open",
    { page: purchase, returnPath: RETURN_PATH },
  );
  if (!isRecord(body)) throw new Error("Invalid purchase answer");
  return {
    status,
    ...(isRecord(body.outcome)
      ? { url: body.outcome.url }
      : { error: body.error }),
  };
}

async function amounts(
  person: Member,
): Promise<readonly (readonly [unknown, unknown, unknown])[]> {
  const view = await balance(person);
  if (
    !isRecord(view) ||
    !isRecord(view.balance) ||
    !Array.isArray(view.balance.amounts)
  )
    throw new Error("No balance");
  return view.balance.amounts.map((amount: Record<string, unknown>) => [
    amount.kind,
    amount.leftMinor,
    typeof amount.endsAt === "string" ? Date.parse(amount.endsAt) : null,
  ]);
}

async function letAdminsBuyCredits(owner: Member): Promise<void> {
  const capabilityId = CAPABILITY_KEYS.billingAccountManage;
  await enableCapability(owner.organisationId, owner.session, capabilityId);
  await createGrant(owner.organisationId, owner.session, {
    subjectRef: {
      subjectRefId: await opaqueSubjectReference(owner.organisationId, {
        kind: "organisation_role",
        firstId: "admin",
        secondId: null,
        revision: 1,
      }),
      revision: 1,
    },
    target: {
      kind: "platform",
      capabilityRef: { capabilityId, capabilityVersion: 1 },
    },
  });
}

function subscriptionOf(
  checkout: Readonly<Record<string, string>>,
  of: Readonly<{
    id: string;
    customer: string;
    plan: string;
    currency: string;
    start: number;
    end: number;
  }>,
): Record<string, unknown> {
  const subscription: Record<string, unknown> = {
    id: of.id,
    customer: of.customer,
    status: "active",
    created: seconds(of.start),
    currency: of.currency,
    cancel_at_period_end: false,
    cancel_at: null,
    latest_invoice: { status: "paid" },
    metadata: metadataOf(checkout, "subscription_data[metadata]"),
    items: { data: [{ price: { metadata: { pantry_plan: of.plan } } }] },
  };
  setMonth(subscription, of.start, of.end);
  return subscription;
}

function setPlan(subscription: Record<string, unknown>, planId: string): void {
  Object.assign(firstItem(subscription), {
    price: { metadata: { pantry_plan: planId } },
  });
}

function setMonth(
  subscription: Record<string, unknown>,
  start: number,
  end: number,
): void {
  Object.assign(firstItem(subscription), {
    current_period_start: seconds(start),
    current_period_end: seconds(end),
  });
}

function firstItem(subscription: Record<string, unknown>): object {
  const { items } = subscription;
  const item: unknown =
    isRecord(items) && Array.isArray(items.data) ? items.data[0] : null;
  if (!isRecord(item)) throw new Error("No subscription item");
  return item;
}

function metadataOf(
  form: Readonly<Record<string, string>>,
  field: string,
): Record<string, string> {
  return Object.fromEntries(
    Object.entries(form)
      .filter(([key]) => key.startsWith(`${field}[`))
      .map(([key, value]) => [key.slice(field.length + 1, -1), value]),
  );
}

async function deliver(
  type: string,
  at: number,
  object: Readonly<Record<string, unknown>>,
): Promise<void> {
  const event = await signedEvent(type, seconds(at), object);
  const response = await sendEvent(event.body, event.signature);
  expect(response.status, await response.text()).toBe(200);
}

function seconds(at: number): number {
  return Math.floor(at / 1_000);
}

function setSalesFrom(value: string | undefined): void {
  if (value === undefined) delete env.PANTRY_KIJI_AI_SALES_FROM;
  else env.PANTRY_KIJI_AI_SALES_FROM = value;
}
