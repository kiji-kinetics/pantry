// A production café that takes cards through Square in Commerce (Plan 80
// step 4), for the journeys that need one: Square's production API as a
// fake that only answers, the café's counter and its cookies, the Square
// connection through Pantry, the Terminal and a card sale at the counter,
// and Square's payouts to the café's bank (Plan 110 phase 3).
import { env, exports } from "cloudflare:workers";
import { HttpResponse } from "msw";
import { expect } from "vitest";
import { isRecord } from "@kiji-kinetics/std";
import type { IssuedControlSession } from "@kiji-kinetics/tenancy/data/control-plane";
import { createCommerceClient } from "@kiji-kinetics/area-commerce-contract/server/client";

import { commerceClient } from "./commerce-support";
import { configurationHeaders } from "./commerce-journey-support";
import { fixtureDatabase } from "./organisation-database";
import { PlanJourney } from "./production-plan-support";

export const PUBLIC_ORIGIN = "https://localhost";
export const SQUARE = "https://connect.squareup.com";
export const SELLER = "MLSQUARECAFE01";
export const CAFE = "LSQUARECAFE01";
const BACK_OFFICE = "LSQUAREBACK01";
export const DEVICE = "device:995CS397A6475287";
export const COUNTER = "location_cafe";
export const TOKENS = ["sq-access-1", "sq-refresh-1"];

/**
 * Pantry runs Square's production application for the café. The answer
 * puts the sandbox application back.
 */
export function useSquareProduction(): () => void {
  const settings = env as unknown as Record<string, string | undefined>;
  const sandboxApplication = {
    SQUARE_OAUTH_ENVIRONMENT: settings.SQUARE_OAUTH_ENVIRONMENT,
    SQUARE_OAUTH_CLIENT_ID: settings.SQUARE_OAUTH_CLIENT_ID,
  };
  settings.SQUARE_OAUTH_ENVIRONMENT = "production";
  settings.SQUARE_OAUTH_CLIENT_ID = "sq0idp-cafe-e2e";
  return () => Object.assign(settings, sandboxApplication);
}

/** One entry of a payout: its type, its gross and Square's fee, in yen. */
type FakePayoutEntry = Readonly<{
  type: string;
  gross: number;
  fee: number;
}>;

/** A payout of the café's location, as Square lists it. */
export type FakePayout = Readonly<{
  id: string;
  status: "SENT" | "PAID" | "FAILED";
  /** The calendar day at the bank. */
  arrivalDate: string;
  entries: readonly FakePayoutEntry[];
}>;

/** Square's production API as the café's seller account answers it. */
export class FakeSquare {
  readonly exchanges: Record<string, unknown>[] = [];
  readonly revocations: Record<string, unknown>[] = [];
  readonly terminalCheckouts: Record<string, unknown>[] = [];
  readonly orderReads: string[] = [];
  /** The payouts of the café's location, the newest last. */
  readonly payouts: (FakePayout & Readonly<{ createdAt: string }>)[] = [];
  /** Each read of a payout's entries. */
  payoutEntryReads = 0;
  #posPayment: Record<string, unknown> | undefined;

  /**
   * What the Square Point of Sale app does when the buyer pays on the
   * Reader: Square keeps an order with one tender and its payment.
   */
  takePosPayment(
    amountMinor: number,
  ): Readonly<{ transactionId: string; clientTransactionId: string }> {
    this.#posPayment = {
      id: "payment_ipad_cookie",
      status: "COMPLETED",
      source_type: "CARD",
      card_details: { card: { card_brand: "JCB" }, entry_method: "EMV" },
      location_id: CAFE,
      order_id: "order_ipad_cookie",
      created_at: new Date().toISOString(),
      amount_money: { amount: amountMinor, currency: "JPY" },
    };
    return {
      transactionId: "order_ipad_cookie",
      clientTransactionId: "client_ipad_cookie",
    };
  }
  #tokens = new Set<string>();
  #paired = false;
  #checkout: Record<string, unknown> | undefined;
  #checkoutReads = 0;

  pair(): void {
    this.#paired = true;
  }

  /** Square sends a payout to the café's bank now, or at `createdAt`. */
  pay(payout: FakePayout & Readonly<{ createdAt?: string }>): void {
    this.payouts.push({
      ...payout,
      createdAt:
        payout.createdAt ?? new Date(Date.now() - 60_000).toISOString(),
    });
  }

  async answer(
    request: Readonly<{
      url: string;
      method: string;
      headers: Headers;
      text(): Promise<string>;
    }>,
  ): Promise<Response> {
    const url = new URL(request.url);
    const path = url.pathname;
    const raw = request.method === "POST" ? await request.text() : "";
    const body: unknown = raw === "" ? null : (JSON.parse(raw) as unknown);
    if (path === "/oauth2/token" && isRecord(body)) {
      if (
        body.grant_type !== "authorization_code" ||
        body.code !== "square-code-cafe"
      )
        return HttpResponse.json(
          { errors: [{ code: "invalid_grant" }] },
          { status: 400 },
        );
      this.exchanges.push({ code: body.code, clientId: body.client_id });
      this.#tokens.add("sq-access-1");
      return HttpResponse.json({
        access_token: "sq-access-1",
        refresh_token: "sq-refresh-1",
        merchant_id: SELLER,
        token_type: "bearer",
        expires_at: new Date(Date.now() + 30 * 86_400_000).toISOString(),
      });
    }
    if (path === "/oauth2/revoke" && isRecord(body)) {
      this.revocations.push({
        authorization: request.headers.get("authorization"),
        seller: body.merchant_id,
      });
      this.#tokens.clear();
      return HttpResponse.json({ success: true });
    }
    const bearer = request.headers
      .get("authorization")
      ?.replace(/^Bearer /u, "");
    if (bearer === undefined || !this.#tokens.has(bearer))
      return HttpResponse.json(
        { errors: [{ code: "UNAUTHORIZED" }] },
        { status: 401 },
      );
    if (path === "/v2/merchants/me")
      return HttpResponse.json({
        merchant: {
          id: SELLER,
          business_name: "Pantry Café",
          country: "JP",
          currency: "JPY",
        },
      });
    if (path === "/v2/locations")
      return HttpResponse.json({
        locations: [location(CAFE, true), location(BACK_OFFICE, false)],
      });
    if (path.startsWith("/v2/locations/")) {
      const id = path.slice("/v2/locations/".length);
      return HttpResponse.json({ location: location(id, id === CAFE) });
    }
    if (path === "/v2/payouts") return this.#listPayouts(url);
    const entries = /^\/v2\/payouts\/([^/]+)\/payout-entries$/u.exec(path);
    if (entries !== null) return this.#payoutEntries(entries[1] ?? "");
    if (path === "/v2/devices")
      return HttpResponse.json({
        devices: this.#paired
          ? [
              {
                id: DEVICE,
                attributes: { name: "Front counter" },
                status: { category: "AVAILABLE" },
              },
            ]
          : [],
      });
    if (path === "/v2/devices/codes" || path.startsWith("/v2/devices/codes/"))
      return HttpResponse.json({
        device_code: {
          id: "devcode_front",
          code: "PAIRCAFE",
          name: "Front counter",
          product_type: "TERMINAL_API",
          location_id: CAFE,
          status: this.#paired ? "PAIRED" : "UNPAIRED",
          pair_by: new Date(Date.now() + 5 * 60_000).toISOString(),
          ...(this.#paired ? { device_id: DEVICE } : {}),
        },
      });
    if (
      path === "/v2/terminals/checkouts" &&
      isRecord(body) &&
      isRecord(body.checkout)
    ) {
      const checkout = body.checkout;
      const options = isRecord(checkout.device_options)
        ? checkout.device_options
        : {};
      const money = isRecord(checkout.amount_money)
        ? checkout.amount_money
        : {};
      this.terminalCheckouts.push({
        deviceId: options.device_id,
        amount: money.amount,
      });
      this.#checkout = {
        id: "terminal_checkout_cookie",
        reference_id: checkout.reference_id,
        amount_money: checkout.amount_money,
        device_options: checkout.device_options,
        status: "PENDING",
      };
      this.#checkoutReads = 0;
      return HttpResponse.json({ checkout: this.#checkout });
    }
    if (
      path.startsWith("/v2/terminals/checkouts/") &&
      this.#checkout !== undefined
    ) {
      this.#checkoutReads += 1;
      return HttpResponse.json({
        checkout:
          this.#checkoutReads < 2
            ? this.#checkout
            : {
                ...this.#checkout,
                status: "COMPLETED",
                payment_ids: ["payment_cookie"],
              },
      });
    }
    if (path === "/v2/payments/payment_cookie" && this.#checkout !== undefined)
      return HttpResponse.json({
        payment: {
          id: "payment_cookie",
          status: "COMPLETED",
          source_type: "CARD",
          location_id: CAFE,
          amount_money: this.#checkout.amount_money,
          reference_id: this.#checkout.reference_id,
          refund_ids: [],
        },
      });
    if (
      path === "/v2/orders/order_ipad_cookie" &&
      this.#posPayment !== undefined
    ) {
      this.orderReads.push("order_ipad_cookie");
      return HttpResponse.json({
        order: {
          id: "order_ipad_cookie",
          location_id: CAFE,
          state: "COMPLETED",
          tenders: [
            { id: "payment_ipad_cookie", payment_id: "payment_ipad_cookie" },
          ],
        },
      });
    }
    if (
      path === "/v2/payments/payment_ipad_cookie" &&
      this.#posPayment !== undefined
    )
      return HttpResponse.json({ payment: this.#posPayment });
    if (path === "/v2/refunds" && isRecord(body))
      return HttpResponse.json({
        refund: {
          id: "refund_cookie",
          status: "COMPLETED",
          amount_money: body.amount_money,
          payment_id: body.payment_id,
          reason: body.reason,
        },
      });
    return HttpResponse.json(
      { errors: [{ code: "NOT_FOUND" }] },
      { status: 404 },
    );
  }

  /** The payouts that Square made in the window of the call. */
  #listPayouts(url: URL): Response {
    if (url.searchParams.get("location_id") !== CAFE)
      return HttpResponse.json({ payouts: [] });
    const from = Date.parse(url.searchParams.get("begin_time") ?? "");
    const to = Date.parse(url.searchParams.get("end_time") ?? "");
    return HttpResponse.json({
      payouts: this.payouts
        .filter((payout) => {
          const created = Date.parse(payout.createdAt);
          return from <= created && created < to;
        })
        .reverse()
        .map((payout) => ({
          id: payout.id,
          status: payout.status,
          location_id: CAFE,
          created_at: payout.createdAt,
          amount_money: {
            amount: payout.entries.reduce(
              (total, entry) => total + entry.gross - entry.fee,
              0,
            ),
            currency_code: "JPY",
          },
          arrival_date: payout.arrivalDate,
          type: "BATCH",
        })),
    });
  }

  #payoutEntries(payoutId: string): Response {
    this.payoutEntryReads += 1;
    const payout = this.payouts.find((each) => each.id === payoutId);
    if (payout === undefined)
      return HttpResponse.json(
        { errors: [{ code: "NOT_FOUND" }] },
        { status: 404 },
      );
    const money = (amount: number) => ({ amount, currency_code: "JPY" });
    return HttpResponse.json({
      payout_entries: payout.entries.map((entry, index) => ({
        id: `poe_${payoutId}_${String(index)}`,
        payout_id: payoutId,
        effective_at: payout.createdAt,
        type: entry.type,
        gross_amount_money: money(entry.gross),
        fee_amount_money: money(entry.fee),
        net_amount_money: money(entry.gross - entry.fee),
      })),
    });
  }
}

function location(id: string, cards: boolean): Record<string, unknown> {
  return {
    id,
    name: id === CAFE ? "Pantry Café counter" : "Back office",
    merchant_id: SELLER,
    country: "JP",
    currency: "JPY",
    status: "ACTIVE",
    capabilities: cards ? ["CREDIT_CARD_PROCESSING"] : [],
  };
}

/** The cafe demo shop and the counter policy of its pickup location. */
export async function openCafeCounter(
  organisationId: string,
  merchantId: string,
  owner: Awaited<ReturnType<typeof commerceClient>>,
): Promise<void> {
  const shop = new PlanJourney(organisationId, merchantId, owner.session);
  const provisioned = await shop.native.provisionDemo({
    schemaVersion: "commerce.provision-demo.v2",
    externalReference: organisationId,
    merchantId,
    profile: "cafe_patisserie",
    createdAt: new Date().toISOString(),
  });
  if (!provisioned.ok) throw new Error(JSON.stringify(provisioned));
  const operator = createCommerceClient(env, undefined, { kind: "operator" });
  if (operator === null) throw new Error("No Commerce client");
  const published = await operator.publishPointOfSaleConfiguration({
    schemaVersion: "commerce.publish-point-of-sale-configuration.v1",
    merchantId,
    expectedRevision: null,
    publishedAt: new Date().toISOString(),
    publishedBy: owner.identity.userId,
    configuration: {
      configurationId: "pos_configuration_front_counter",
      organisationId,
      pantryLocationId: COUNTER,
      salesChannelId: "sales_channel_cafe",
      currency: "JPY",
      supportedItems: [
        { variantId: "variant_sesame_cookie", maxQuantityPerLine: 6 },
      ],
      quoteTtlSeconds: 900,
      tax: { kind: "percentage", basisPoints: 800 },
      pickupReadyLeadTimeSeconds: 0,
      afterSalePolicy: {
        cancellationPolicyId: "cancellation_counter",
        refundPolicyId: "refund_policy_standard",
        refundGovernance: { kind: "approval_required" },
      },
      presentationPolicy: {
        locale: "ja-JP",
        merchantDisplayName: "Pantry Café",
        termsPolicyId: "terms_counter",
        privacyPolicyId: "privacy_counter",
        supportContact: "support@example.test",
      },
    },
  });
  if (!published.ok) throw new Error(JSON.stringify(published.error));
}

/** Staff receive a lot of twelve cookies at the counter location. */
export async function receiveCookies(
  organisationId: string,
  merchantId: string,
  session: IssuedControlSession,
): Promise<void> {
  const operator = createCommerceClient(env, undefined, { kind: "operator" });
  if (operator === null) throw new Error("No Commerce client");
  const stock = await operator.readStockSnapshot(merchantId);
  if (!stock.ok) throw new Error(JSON.stringify(stock.error));
  const position = stock.value.commerce.resources.inventoryPositions.find(
    (candidate) =>
      candidate.inventoryItemId === "inventory_sesame_cookie" &&
      candidate.locationId === COUNTER,
  );
  if (position === undefined) throw new Error("No cookie position");
  const read = await exports.default.fetch(
    `${PUBLIC_ORIGIN}/v1/control/organisations/${organisationId}/commerce/inventory/receipts?position=${position.id}`,
    {
      headers: {
        cookie: `pantry_session=${session.token}; pantry_csrf=${session.csrfToken}`,
        origin: PUBLIC_ORIGIN,
      },
    },
  );
  const answer = record(await read.json());
  expect(read.status, JSON.stringify(answer)).toBe(200);
  const context = record(answer.context);
  const received = await post(
    `/v1/control/organisations/${organisationId}/commerce/inventory/receipts`,
    session,
    {
      merchantRevision: context.merchantRevision,
      inventoryItemId: context.inventoryItemId,
      inventoryItemRevision: context.inventoryItemRevision,
      inventoryPositionId: context.inventoryPositionId,
      inventoryPositionRevision: context.inventoryPositionRevision,
      locationId: context.locationId,
      receivedQuantity: { amount: 12, scale: 0, unit: context.unit },
      purchase: { kind: "unlinked" },
      lot: {
        kind: "tracked",
        lotId: "lot_morning_cookies",
        lotCode: "morning-cookies",
        expiry: {
          kind: "expires",
          expiresAt: new Date(Date.now() + 2 * 86_400_000).toISOString(),
        },
      },
      receiptId: "receipt_morning_cookies",
      receiptLineId: "1",
      receivedAt: new Date().toISOString(),
    },
  );
  expect(received.status, JSON.stringify(received.body)).toBe(200);
}

/** The owner connects Square from the Portal; Commerce exchanges the code. */
export async function connectSquare(
  organisationId: string,
  session: IssuedControlSession,
): Promise<void> {
  const started = await exports.default.fetch(
    `${PUBLIC_ORIGIN}/v1/control/organisations/${organisationId}/providers/square/start`,
    {
      method: "POST",
      headers: {
        ...configurationHeaders(session, "square-cafe-connect"),
        "x-pantry-configuration-version":
          await configurationVersion(organisationId),
      },
      body: JSON.stringify({ returnPath: `/portal/${organisationId}` }),
    },
  );
  expect(started.status, await started.clone().text()).toBe(201);
  const start = (await started.json()) as { authorization_url: string };
  const state = new URL(start.authorization_url).searchParams.get("state");
  if (state === null) throw new Error("The authorization has no state");
  const callback = new URL(
    `${PUBLIC_ORIGIN}/v1/control/providers/square/callback`,
  );
  callback.searchParams.set("code", "square-code-cafe");
  callback.searchParams.set("state", state);
  const completed = await exports.default.fetch(callback.toString());
  await expect(completed.text()).resolves.toContain(
    "pantry.provider-attempt.completed",
  );
}

/** The version of the settings now, as the page sends it with a change. */
async function configurationVersion(organisationId: string): Promise<string> {
  const row = await fixtureDatabase()
    .prepare(
      "SELECT configuration_version AS version FROM organisation_onboarding WHERE organisation_id = ?",
    )
    .bind(organisationId)
    .first<{ version: number }>();
  return String(row?.version ?? 1);
}

export async function squareAccount(organisationId: string): Promise<string> {
  const row = await fixtureDatabase()
    .prepare(
      "SELECT integration_account_id AS id FROM integration_account WHERE organisation_id = ? AND provider = 'square' AND lifecycle IN ('active', 'degraded')",
    )
    .bind(organisationId)
    .first<{ id: string }>();
  if (row === null) throw new Error("No Square account");
  return row.id;
}

export async function refreshResources(
  organisationId: string,
  session: IssuedControlSession,
  account: string,
): Promise<void> {
  const refreshed = await exports.default.fetch(
    `${PUBLIC_ORIGIN}/v1/control/organisations/${organisationId}/accounts/${account}/resources/refresh`,
    {
      method: "POST",
      headers: {
        ...configurationHeaders(session, "square-cafe-resources"),
        "x-pantry-configuration-version":
          await configurationVersion(organisationId),
      },
      body: JSON.stringify({}),
    },
  );
  expect(refreshed.status, await refreshed.clone().text()).toBe(200);
}

/** The owner pairs the café's Terminal at the counter through Commerce. */
export async function pairTerminal(
  organisationId: string,
  session: IssuedControlSession,
  square: FakeSquare,
  account: string,
): Promise<void> {
  const started = await terminalControl(organisationId, session, "/pairings", {
    pantryLocationId: COUNTER,
    integrationAccountId: account,
    providerLocationId: CAFE,
    deviceName: "Front counter",
  });
  expect(started.status, JSON.stringify(started.body)).toBe(200);
  const pairing = record(record(started.body).pairing);
  expect(pairing).toMatchObject({ providerLocationId: CAFE, status: "open" });
  square.pair();
  const activated = await terminalControl(
    organisationId,
    session,
    `/pairings/${String(pairing.deviceCodeId)}/activation`,
    { pantryLocationId: COUNTER, integrationAccountId: account },
  );
  expect(activated.status, JSON.stringify(activated.body)).toBe(200);
}

/**
 * A barista sells one cookie; the Terminal takes the card, and Commerce's
 * alarm reads it and places the order. The answer is the sale as the
 * Register reads it when it is complete, and the quote that it collected.
 */
export async function sellCookieOnTerminal(
  organisationId: string,
  session: IssuedControlSession,
  checkoutId = "checkout_counter_cookie",
): Promise<
  Readonly<{
    sale: Record<string, unknown>;
    quote: Record<string, unknown>;
  }>
> {
  const opened = await counterControl(organisationId, session, "", {
    pantryLocationId: COUNTER,
    checkoutId,
    lines: [
      {
        cartLineId: `cart_line_${checkoutId}`,
        checkoutLineId: `checkout_line_${checkoutId}`,
        source: { kind: "catalog", variantId: "variant_sesame_cookie" },
        quantity: { amount: 1, scale: 0, unit: "each" },
      },
    ],
  });
  expect(opened.status, JSON.stringify(opened.body)).toBe(200);
  const rung = await counterSale(organisationId, session, checkoutId);
  const quote = record(rung.quote);
  const collected = await counterControl(
    organisationId,
    session,
    `/${checkoutId}/collection`,
    {
      pantryLocationId: COUNTER,
      checkoutRevision: quote.checkoutRevision,
      quoteDigest: quote.quoteDigest,
      amount: quote.amount,
    },
  );
  expect(collected.status, JSON.stringify(collected.body)).toBe(200);
  let sale = rung;
  for (let round = 0; round < 30 && sale.state !== "complete"; round += 1) {
    await new Promise((resolve) => setTimeout(resolve, 1_000));
    sale = await counterSale(organisationId, session, checkoutId);
  }
  expect(sale.state).toBe("complete");
  return { sale, quote };
}

export async function counterSale(
  organisationId: string,
  session: IssuedControlSession,
  checkoutId = "checkout_counter_cookie",
): Promise<Record<string, unknown>> {
  const response = await exports.default.fetch(
    `${PUBLIC_ORIGIN}/v1/control/organisations/${organisationId}/commerce/counter-sales/${checkoutId}`,
    {
      headers: {
        cookie: `pantry_session=${session.token}; pantry_csrf=${session.csrfToken}`,
        origin: PUBLIC_ORIGIN,
      },
    },
  );
  const body: unknown = await response.json();
  expect(response.status, JSON.stringify(body)).toBe(200);
  return record(record(body).counterSale);
}

export function terminalControl(
  organisationId: string,
  session: IssuedControlSession,
  suffix: string,
  body: Record<string, unknown>,
) {
  return post(
    `/v1/control/organisations/${organisationId}/commerce/terminal-operations${suffix}`,
    session,
    body,
  );
}

export function counterControl(
  organisationId: string,
  session: IssuedControlSession,
  suffix: string,
  body: Record<string, unknown>,
) {
  return post(
    `/v1/control/organisations/${organisationId}/commerce/counter-sales${suffix}`,
    session,
    body,
  );
}

async function post(
  path: string,
  session: IssuedControlSession,
  body: Record<string, unknown>,
): Promise<Readonly<{ status: number; body: unknown }>> {
  const response = await exports.default.fetch(`${PUBLIC_ORIGIN}${path}`, {
    method: "POST",
    headers: configurationHeaders(session, crypto.randomUUID()),
    body: JSON.stringify(body),
  });
  return { status: response.status, body: await response.json() };
}

export function record(value: unknown): Record<string, unknown> {
  if (!isRecord(value)) throw new Error(`Not a record: ${String(value)}`);
  return value;
}
