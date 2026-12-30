import { env } from "cloudflare:workers";
import { runInDurableObject } from "cloudflare:test";
import { expect, it } from "vitest";
import { parseBillingView } from "@kiji-kinetics/control-api/portal/billing";
import { requireActiveOrganisationActor } from "@kiji-kinetics/actor-runtime/actors/actor-router";
import type { IssuedControlSession } from "@kiji-kinetics/tenancy/data/control-plane";
import type { OrganisationId } from "@kiji-kinetics/kernel/ids";

import { controlFetch } from "./chat-journey-support";
import { commerceClient } from "./commerce-support";
import { runArmedAlarm } from "./durable-object-alarm-support";
import { PUBLIC_ORIGIN } from "./hibernatable-socket-support";
import {
  change,
  features,
  installFakes,
  PANTRY_KEY,
  preview,
  seedTokenUse,
  shop,
} from "./jev-journey-support";
import { installMemoryFixture } from "./memory-support";
import { fixtureDatabase } from "./organisation-database";
import { addOrganisationMember } from "./organisation-fixture";
import {
  installScriptedModel,
  lastScriptedOutput,
  scriptedChat,
} from "./scripted-agent-support";
import {
  billing,
  installFakeStripe,
  sendEvent,
  signedEvent,
  type FakeStripe,
  type StripeCall,
} from "./stripe-billing-support";
import { WriteMeter } from "./write-meter";
import { toolValue } from "./tool-answer-support";

const BILLING_KEY = "sk_test_pantry_billing_e2e";
const PRICE_ID = "price_pantryjeve2e";

const HOUR_MS = 3_600_000;
const FREE_TOKENS = 23_809_523;
const MAIL_TOKENS = 60_000;
const RETURN_PATH = "/portal/jev-billing/billing";

it(
  "J6: the owner sets up payment and turns on paid use; a failed payment stops paid use and free use continues; the spending limit stops the next call; a replayed webhook writes nothing; the meter gets only the tokens above the free use; an admin cannot open Checkout",
  paidUseJourney,
  240_000,
);

async function paidUseJourney(): Promise<void> {
  const typeSafe = installFakes(Promise.resolve(), MAIL_TOKENS);
  const stripe = installFakeStripe();
  const { organisationId, owner, accountId } = await shop("p95-billing");
  const admin = await commerceClient("p95-billing-admin");
  await addOrganisationMember(organisationId, admin, "admin");
  await change(organisationId, owner.session, {
    feature: "mail_classification",
    enabled: true,
  });
  const organisation = await requireActiveOrganisationActor({
    env,
    organisationId,
    now: Date.now(),
  });

  expect(await billing(organisationId, admin.session)).toEqual({
    plan: {
      id: "beta",
      name: "Beta",
      freeJevUseMicrousd: 1_000_000,
      highestSpendingLimitMinor: 1_000,
      chatHistory: null,
    },
    sales: null,
    open: true,
    paymentState: "none",
    freeUse: {
      usedMicrousd: 0,
      limitMicrousd: 1_000_000,
      resetsAt: (await features(organisationId, owner.session)).allowance
        ?.resetsAt,
    },
    paidUse: {
      enabled: false,
      spentMinor: 0,
      spendingLimitMinor: 500,
      limitReached: false,
    },
  });
  expect(await billingAccountRows(organisationId)).toEqual([]);

  const early = await paidUse(organisationId, owner.session, true, 6);
  expect(early.status).toBe(409);
  expect(await early.text()).toContain("jev_payment_setup_required");
  for (const page of ["checkout", "portal"] as const)
    expect(
      (await paymentPage(organisationId, admin.session, page)).status,
    ).toBe(404);
  expect(stripe.calls).toEqual([]);
  expect(await billingAccountRows(organisationId)).toEqual([]);

  const checkout = await paymentPage(organisationId, owner.session, "checkout");
  expect(checkout.status, await checkout.clone().text()).toBe(200);
  expect(await checkout.json()).toEqual({
    ok: true,
    url: "https://checkout.stripe.test/session/1",
  });
  const customerId = stripe.customers[0];
  if (customerId === undefined) throw new Error("No Stripe customer");
  expect(stripe.calls.map(pathOf)).toEqual([
    "/v1/customers",
    "/v1/checkout/sessions",
  ]);
  expect(stripe.calls[0]?.form).toMatchObject({
    "metadata[organisation_id]": organisationId,
  });
  expect(stripe.calls[1]?.form).toMatchObject({
    mode: "subscription",
    customer: customerId,
    client_reference_id: organisationId,
    "line_items[0][price]": PRICE_ID,
    success_url: `${PUBLIC_ORIGIN}${RETURN_PATH}`,
  });
  expect(
    (await paymentPage(organisationId, owner.session, "checkout")).status,
  ).toBe(200);
  expect(stripe.calls.map(pathOf)).toEqual([
    "/v1/customers",
    "/v1/checkout/sessions",
    "/v1/checkout/sessions",
  ]);
  expect(stripe.calls.every((call) => call.key === BILLING_KEY)).toBe(true);
  expect(await billingAccountRows(organisationId)).toEqual([
    { stripe_customer_id: customerId, payment_state: "none" },
  ]);

  const started = Math.floor(Date.now() / 1_000) - 100;
  const completed = await signedEvent("checkout.session.completed", started, {
    mode: "subscription",
    customer: customerId,
    subscription: "sub_p95e2e",
  });
  const forged = await sendEvent(
    completed.body,
    `t=${String(completed.timestamp)},v1=${"0".repeat(64)}`,
  );
  expect(forged.status).toBe(400);
  expect((await billing(organisationId, owner.session)).paymentState).toBe(
    "none",
  );
  expect((await sendEvent(completed.body, completed.signature)).status).toBe(
    200,
  );
  expect((await billing(organisationId, admin.session)).paymentState).toBe(
    "active",
  );
  const turnedOn = await paidUse(organisationId, owner.session, true, 6);
  expect(turnedOn.status, await turnedOn.clone().text()).toBe(200);
  expect(
    (await paidUse(organisationId, owner.session, true, 1_001)).status,
  ).toBe(422);

  const failed = await signedEvent("invoice.payment_failed", started + 10, {
    customer: customerId,
  });
  expect((await sendEvent(failed.body, failed.signature)).status).toBe(200);
  expect((await billing(organisationId, owner.session)).paymentState).toBe(
    "past_due",
  );
  const free = await preview(organisationId, owner.session, accountId, ["m1"]);
  expect(free.status, await free.clone().text()).toBe(200);
  expect(typeSafe).toEqual([{ key: PANTRY_KEY, purpose: "mail" }]);

  await runInDurableObject(
    organisation,
    seedTokenUse.bind(
      null,
      organisationId,
      "earlier-free",
      FREE_TOKENS - MAIL_TOKENS - 4_000,
    ),
  );
  const unfunded = await preview(organisationId, owner.session, accountId, [
    "m2",
  ]);
  expect(await unfunded.text()).toContain("paid_use_unfunded");
  expect(typeSafe).toHaveLength(1);

  const paid = await signedEvent("invoice.paid", started + 20, {
    customer: customerId,
  });
  expect((await sendEvent(paid.body, paid.signature)).status).toBe(200);
  expect((await billing(organisationId, owner.session)).paymentState).toBe(
    "active",
  );
  const funded = await preview(organisationId, owner.session, accountId, [
    "m2",
  ]);
  expect(funded.status, await funded.clone().text()).toBe(200);
  expect(typeSafe).toHaveLength(2);

  const limited = await preview(organisationId, owner.session, accountId, [
    "m3",
  ]);
  expect(await limited.text()).toContain("spending_limit_reached");
  expect(typeSafe).toHaveLength(2);
  expect((await billing(organisationId, owner.session)).paidUse).toEqual({
    enabled: true,
    spentMinor: 1,
    spendingLimitMinor: 6,
    limitReached: true,
  });

  const meter = new WriteMeter();
  expect(
    await meter.during(async () => {
      expect((await sendEvent(paid.body, paid.signature)).status).toBe(200);
      expect((await sendEvent(failed.body, failed.signature)).status).toBe(200);
    }),
  ).toEqual({});
  expect((await billing(organisationId, owner.session)).paymentState).toBe(
    "active",
  );

  expect(meterEvents(stripe)).toEqual([]);
  const closedHour = Math.floor(Date.now() / HOUR_MS) * HOUR_MS - 3 * HOUR_MS;
  await runInDurableObject(organisation, theHourClosed.bind(null, closedHour));
  await runArmedAlarm(organisation);
  const events = meterEvents(stripe);
  expect(events).toHaveLength(1);
  expect(events[0]?.form).toMatchObject({
    event_name: "pantry_jev_input_tokens",
    "payload[stripe_customer_id]": customerId,
    "payload[value]": "56000",
    timestamp: String(Math.floor((closedHour + HOUR_MS - 1) / 1_000)),
  });
  expect(await runInDurableObject(organisation, readHours)).toEqual([
    { feature: "mail_classification", inputTokens: 120_000, state: "recorded" },
    {
      feature: "related_cases",
      inputTokens: FREE_TOKENS - MAIL_TOKENS - 4_000,
      state: "not_billed",
    },
  ]);

  await runInDurableObject(organisation, sendTheHourAgain);
  await runArmedAlarm(organisation);
  const repeated = meterEvents(stripe);
  expect(repeated).toHaveLength(2);
  expect(repeated[1]?.form).toEqual(repeated[0]?.form);
  expect(repeated[1]?.idempotencyKey).toBe(repeated[0]?.idempotencyKey);
  expect(repeated[0]?.form.identifier).toMatch(/^jev_[a-f0-9]{64}$/u);

  const portal = await paymentPage(organisationId, owner.session, "portal");
  expect(await portal.json()).toEqual({
    ok: true,
    url: "https://billing.stripe.test/session/1",
  });
  expect(stripe.calls.at(-1)?.form).toEqual({
    configuration: "bpc_pantry",
    customer: customerId,
    return_url: `${PUBLIC_ORIGIN}${RETURN_PATH}`,
  });
}

it(
  "J6: the agent reads the billing state that the page shows, and no tool lets it change billing",
  { timeout: 300_000 },
  async (): Promise<void> => {
    const fixture = await installMemoryFixture();
    const journey = installScriptedModel({
      READBILLING: {
        tool: "billing_account_read",
        args: {},
        ask: ["billing.account.read"],
      },
      FINDBILLING: {
        tool: "tool_search",
        args: {
          query: "billing payment setup checkout spending limit paid use",
          limit: 20,
        },
        ask: [],
      },
    });

    await scriptedChat(fixture, fixture.author, "READBILLING");
    const read = parseBillingView(
      toolValue(lastScriptedOutput(journey, "READBILLING")),
    );
    expect(read).toEqual(
      await billing(fixture.organisationId, fixture.author.session),
    );
    expect(read).toMatchObject({
      plan: { id: "beta" },
      paymentState: "none",
      paidUse: { enabled: false },
    });

    await scriptedChat(fixture, fixture.author, "FINDBILLING");
    const found = lastScriptedOutput(journey, "FINDBILLING");
    const foundNames = [...found.matchAll(/name\\*":\\*"([a-z0-9_]+)/gu)].map(
      (match) => match[1] ?? "",
    );
    expect(foundNames).toContain("billing_account_read");
    const named = new Set(
      [...foundNames, ...journey.offered].filter((name) =>
        /billing|payment|checkout|paid_use|spending/u.test(name),
      ),
    );
    // No tool of these names changes anything: each is a read. The checkout
    // profiles of the shop are how the shop takes money from buyers, and they
    // are not the bill that the shop pays to Pantry.
    expect([...named].filter((name) => !name.endsWith("_read"))).toEqual([]);
    expect(
      [...named].filter((name) => /billing|paid_use|spending/u.test(name)),
    ).toEqual(["billing_account_read"]);
  },
);

function pathOf(call: StripeCall): string {
  return call.path;
}

function meterEvents(stripe: FakeStripe): readonly StripeCall[] {
  return stripe.calls.filter(
    (call) => call.path === "/v1/billing/meter_events",
  );
}

function paymentPage(
  organisationId: OrganisationId,
  session: IssuedControlSession,
  page: "checkout" | "portal",
): Promise<Response> {
  return controlFetch(organisationId, session, `billing/${page}`, {
    returnPath: RETURN_PATH,
  });
}

function paidUse(
  organisationId: OrganisationId,
  session: IssuedControlSession,
  enabled: boolean,
  spendingLimitMinor: number,
): Promise<Response> {
  return controlFetch(organisationId, session, "jev-features/paid-use", {
    enabled,
    spendingLimitMinor,
  });
}

async function billingAccountRows(
  organisationId: OrganisationId,
): Promise<readonly Record<string, unknown>[]> {
  const rows = await fixtureDatabase()
    .prepare(
      "SELECT stripe_customer_id, payment_state FROM organisation_billing_account WHERE organisation_id = ?",
    )
    .bind(organisationId)
    .all<Record<string, unknown>>();
  return rows.results;
}

async function theHourClosed(
  closedHour: number,
  _actor: unknown,
  state: DurableObjectState,
): Promise<void> {
  state.storage.sql.exec(
    "UPDATE typesafe_evaluation SET reserved_at = ?, expires_at = ?",
    closedHour + 60_000,
    closedHour + 70_000,
  );
  state.storage.sql.exec("UPDATE jev_paid_hold SET hour_start = ?", closedHour);
  await state.storage.setAlarm(Date.now() + HOUR_MS);
}

async function sendTheHourAgain(
  _actor: unknown,
  state: DurableObjectState,
): Promise<void> {
  state.storage.sql.exec(
    "UPDATE jev_usage_hour SET state = 'pending', outcome = NULL, due_at = 0 WHERE state = 'recorded'",
  );
  await state.storage.setAlarm(Date.now() + HOUR_MS);
}

function readHours(
  _actor: unknown,
  state: DurableObjectState,
): readonly { feature: string; inputTokens: number; state: string }[] {
  return state.storage.sql
    .exec<{ feature: string; input_tokens: number; state: string }>(
      "SELECT feature, input_tokens, state FROM jev_usage_hour ORDER BY feature",
    )
    .toArray()
    .map((row) => ({
      feature: row.feature,
      inputTokens: row.input_tokens,
      state: row.state,
    }));
}
