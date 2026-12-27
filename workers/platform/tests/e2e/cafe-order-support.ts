import type { DeliveryChoice } from "@kiji-kinetics/commerce-contracts/records/delivery-plan";
import { env, exports } from "cloudflare:workers";
import { expect } from "vitest";
import {
  CommerceStorefrontClient,
  DEFAULT_CHECKOUT_DESIGN,
  type GiftOption,
  type OrderDetails,
} from "@kiji-kinetics/commerce-client";
import {
  parseOrderQueueEntries,
  type OrderQueueAction,
  type OrderQueueEntry,
} from "@kiji-kinetics/control-api";
import { isRecord } from "@kiji-kinetics/std";

import {
  CAFE_STOREFRONT_ID,
  planCafeMenu,
} from "@kiji-kinetics/area-cafe-contract/server/menu-publication";
import { commerceHeaders } from "./commerce-support";
import type { Member } from "./memory-support";
import { providerClient } from "./pi-sdk-effect-support";

type CafeMenuValidity = Extract<
  ReturnType<typeof planCafeMenu>,
  { kind: "ready" }
>["menu"]["validity"];

/**
 * The café menu of a demo shop, published so that a buyer can order from it.
 * `validity` gives the menu serving hours; without it the menu serves all day.
 */
/** The browser of a buyer: a client of the shop's public pages. */
export function guestBuyer(): CommerceStorefrontClient {
  return new CommerceStorefrontClient({
    baseUrl: "http://commerce.test",
    fetch: env.COMMERCE.fetch.bind(env.COMMERCE),
  });
}

/** The two items of the journeys' café menu, by product title. */
const CAFE_MENU_ITEMS = [
  { id: "item_taro", title: "Taro Milk Tea" },
  { id: "item_cookie", title: "Taro Cookie" },
] as const;

export async function publishCafeMenu(
  merchantId: string,
  validity?: CafeMenuValidity,
  items: readonly Readonly<{ id: string; title: string }>[] = CAFE_MENU_ITEMS,
): Promise<void> {
  const client = providerClient();
  const storefront = await client.readStorefront(
    merchantId,
    CAFE_STOREFRONT_ID,
  );
  const stock = await client.readStockSnapshot(merchantId);
  if (
    !storefront.ok ||
    storefront.value.fulfillment.kind !== "pickup" ||
    !stock.ok
  )
    throw new Error("No café storefront");
  const productId = (title: string): string => {
    const product = stock.value.commerce.resources.products.find(
      (candidate) => candidate.title === title,
    );
    if (product === undefined) throw new Error(`No product ${title}`);
    return product.id;
  };
  const item = (id: string, title: string, order: number) => ({
    id,
    productId: productId(title),
    displayName: title,
    description: "",
    placement: { sectionId: "section_main", order },
  });
  const plan = planCafeMenu(
    {
      title: "Café menu",
      sections: [{ id: "section_main", title: "Main", order: 0 }],
      items: items.map((entry, order) => item(entry.id, entry.title, order)),
    } as Parameters<typeof planCafeMenu>[0],
    stock.value,
    {
      salesChannelId: storefront.value.salesChannelId,
      locationId: storefront.value.fulfillment.locationId,
    },
  );
  if (plan.kind !== "ready") throw new Error(`Menu is ${plan.kind}`);
  const published = await client.publishMenu({
    merchantId: merchantId,
    expectedMerchantRevision: stock.value.commerce.merchantRevision,
    idempotencyKey: `journey_menu_${crypto.randomUUID()}`,
    menu: validity === undefined ? plan.menu : { ...plan.menu, validity },
  });
  if (!published.ok || published.value.outcome === "rejected")
    throw new Error(`Menu refused: ${JSON.stringify(published)}`);
}

/** One paid pickup order of a guest buyer, as the QR order page places it. */
export async function placeCafeOrder(
  merchantId: string,
  menuEntryIds: readonly string[] = ["item_taro", "item_cookie"],
): Promise<string> {
  const placed = await placePickupOrder(
    merchantId,
    CAFE_STOREFRONT_ID,
    menuEntryIds.map((menuEntryId) => ({
      kind: "menu" as const,
      menuId: "menu_cafe_main",
      menuEntryId,
      modifierOptionIds: [],
      quantity: 1,
    })),
    { key: "refund", email: "buyer-private@example.test" },
  );
  return placed.orderId;
}

type PickupOrderLine =
  | Readonly<{
      kind: "menu";
      menuId: string;
      menuEntryId: string;
      modifierOptionIds: readonly string[];
      quantity: number;
    }>
  | Readonly<{ kind: "catalog"; variantId: string; quantity: number }>;

/**
 * One paid pickup order of a guest buyer through a storefront's buyer API,
 * from the cart to the reconciled payment. Its checkout holds the stock.
 * `key` names the order's idempotency keys, and `pickupAt` is a time that the
 * buyer chose.
 */
export async function placePickupOrder(
  merchantId: string,
  storefrontId: string,
  lines: readonly PickupOrderLine[],
  order: Readonly<{
    key: string;
    email: string;
    pickupAt?: string;
    discountCodes?: readonly string[];
    /** A gift with a card message and a noshi (Plan 190 phase 2). */
    orderDetails?: OrderDetails;
  }>,
) {
  const visit = await startVisit(merchantId, storefrontId, order.key, lines);
  const checkout = await required(
    visit.buyer.createPickupCheckout(merchantId, storefrontId, visit.token, {
      schemaVersion: "commerce.create-buyer-pickup-checkout.v1",
      idempotencyKey: `checkout-${order.key}`,
      cartId: visit.cart.cartId,
      cartRevision: visit.cart.revision,
      buyer: {
        kind: "guest",
        contact: { kind: "email", email: order.email },
      },
      ...(order.pickupAt === undefined ? {} : { pickupAt: order.pickupAt }),
      ...(order.discountCodes === undefined
        ? {}
        : { discountCodes: order.discountCodes }),
      ...(order.orderDetails === undefined
        ? {}
        : { orderDetails: order.orderDetails }),
    }),
  );
  return payCheckout(visit, checkout);
}

/** One paid order of a guest buyer that ships inside Japan, for a chosen date. */
export async function placeParcelOrder(
  merchantId: string,
  storefrontId: string,
  lines: readonly PickupOrderLine[],
  order: Readonly<{
    key: string;
    email: string;
    serviceCode: string;
    delivery: DeliveryChoice;
    orderDetails?: OrderDetails;
  }>,
) {
  const visit = await startVisit(merchantId, storefrontId, order.key, lines);
  const validation = await required(
    visit.buyer.validateShippingAddress(merchantId, storefrontId, visit.token, {
      schemaVersion: "commerce.validate-buyer-shipping-address.v1",
      idempotencyKey: `address-${order.key}`,
      address: {
        countryCode: "JP",
        recipientName: "Ken Sato",
        addressLine1: "1-1 Marunouchi",
        locality: "Chiyoda-ku",
        administrativeArea: "Tokyo",
        postalCode: "100-0005",
      },
    }),
  );
  if (validation.state !== "accepted") throw new Error("Address not accepted");
  const checkout = await required(
    visit.buyer.createShippingCheckout(merchantId, storefrontId, visit.token, {
      schemaVersion: "commerce.create-buyer-shipping-checkout.v1",
      idempotencyKey: `checkout-${order.key}`,
      cartId: visit.cart.cartId,
      cartRevision: visit.cart.revision,
      buyer: {
        kind: "guest",
        contact: { kind: "email", email: order.email },
      },
      shippingServiceCode: order.serviceCode,
      shippingDestination: {
        kind: "provided_address",
        address: validation.address,
        acceptance: {
          kind: "accepted_as_entered",
          addressValidationReference: validation.validationReference,
        },
      },
      delivery: order.delivery,
      ...(order.orderDetails === undefined
        ? {}
        : { orderDetails: order.orderDetails }),
    }),
  );
  return payCheckout(visit, checkout);
}

/**
 * The owner publishes a checkout design that offers `gift` and makes it the
 * live design of the storefront, as the Checkout tab does after its approval.
 */
export async function offerGift(
  merchantId: string,
  storefrontId: string,
  gift: GiftOption,
): Promise<void> {
  const admin = providerClient();
  const { profile } = await required(
    admin.readActiveCheckoutProfile(merchantId, storefrontId),
  );
  const { presentationPolicy } = profile.configuration;
  const checkoutProfileId = `checkout_profile_${storefrontId}_gift_${gift}`;
  const now = new Date().toISOString();
  const draft = await required(
    admin.createCheckoutProfileDraft({
      schemaVersion: "commerce.create-checkout-profile-draft.v1",
      merchantId,
      checkoutProfileId,
      name: `Gift ${gift}`,
      configuration: {
        ...profile.configuration,
        presentationPolicy: {
          ...presentationPolicy,
          design: {
            ...(presentationPolicy.design ?? DEFAULT_CHECKOUT_DESIGN),
            gift,
          },
        },
      },
      createdAt: now,
    }),
  );
  const published = await required(
    admin.publishCheckoutProfile({
      schemaVersion: "commerce.publish-checkout-profile.v1",
      merchantId,
      checkoutProfileId,
      expectedRevision: draft.revision,
      publishedAt: now,
      publishedBy: "staff_owner",
    }),
  );
  await required(
    admin.activateCheckoutProfile({
      schemaVersion: "commerce.activate-checkout-profile.v1",
      merchantId,
      storefrontId,
      checkoutProfileId,
      checkoutProfileRevision: published.revision,
      activatedAt: now,
      activatedBy: "staff_owner",
    }),
  );
}

/** A guest buyer's session with a filled cart. */
async function startVisit(
  merchantId: string,
  storefrontId: string,
  key: string,
  lines: readonly PickupOrderLine[],
) {
  const buyer = guestBuyer();
  const { token } = await required(
    buyer.createSession(merchantId, storefrontId, {
      schemaVersion: "commerce.create-buyer-session.v1",
      buyer: { kind: "guest" },
    }),
  );
  const cart = await required(
    buyer.createCart(merchantId, storefrontId, token, {
      schemaVersion: "commerce.create-buyer-cart.v1",
      idempotencyKey: `cart-${key}`,
      lines: lines.map((line) =>
        line.kind === "menu"
          ? { ...line, modifierOptionIds: [...line.modifierOptionIds] }
          : line,
      ),
    }),
  );
  return { buyer, token, cart, merchantId, storefrontId, key };
}

/** The buyer pays the quote, and the order is placed. */
async function payCheckout(
  visit: Awaited<ReturnType<typeof startVisit>>,
  checkout: Readonly<{
    checkoutId: string;
    revision: number;
    quote: Readonly<{ quoteDigest: string }>;
  }>,
) {
  const { buyer, token, merchantId, storefrontId, key } = visit;
  const payment = await required(
    buyer.createPaymentSession(
      merchantId,
      storefrontId,
      checkout.checkoutId,
      token,
      {
        schemaVersion: "commerce.create-buyer-payment-session.v1",
        idempotencyKey: `payment-${key}`,
        checkoutRevision: checkout.revision,
        quoteDigest: checkout.quote.quoteDigest,
        returnUrl: "https://commerce.test/return",
      },
    ),
  );
  if (payment.state !== "ready") throw new Error("No payment session");
  const placed = await required(
    buyer.reconcilePayment(
      merchantId,
      storefrontId,
      checkout.checkoutId,
      token,
      {
        schemaVersion: "commerce.reconcile-buyer-payment.v1",
        idempotencyKey: `payment-${key}`,
        checkoutRevision: payment.checkoutRevision,
        quoteDigest: checkout.quote.quoteDigest,
        confirmation: { kind: "provider_ui_completed" },
      },
    ),
  );
  if (placed.state !== "placed") throw new Error(`Payment ${placed.state}`);
  return placed;
}

/** A guest buyer's card payment that the provider declines: no order is placed. */
export async function declineCafeOrder(
  merchantId: string,
  key = "declined",
): Promise<string> {
  const buyer = guestBuyer();
  const session = await required(
    buyer.createSession(merchantId, CAFE_STOREFRONT_ID, {
      schemaVersion: "commerce.create-buyer-session.v1",
      buyer: { kind: "guest" },
    }),
  );
  const cart = await required(
    buyer.createCart(merchantId, CAFE_STOREFRONT_ID, session.token, {
      schemaVersion: "commerce.create-buyer-cart.v1",
      idempotencyKey: `cart-${key}`,
      lines: [
        {
          kind: "menu" as const,
          menuId: "menu_cafe_main",
          menuEntryId: "item_taro",
          modifierOptionIds: [],
          quantity: 1,
        },
      ],
    }),
  );
  const checkout = await required(
    buyer.createPickupCheckout(merchantId, CAFE_STOREFRONT_ID, session.token, {
      schemaVersion: "commerce.create-buyer-pickup-checkout.v1",
      idempotencyKey: `checkout-${key}`,
      cartId: cart.cartId,
      cartRevision: cart.revision,
      buyer: {
        kind: "guest",
        contact: { kind: "email", email: "buyer-private@example.test" },
      },
    }),
  );
  const payment = await required(
    buyer.createPaymentSession(
      merchantId,
      CAFE_STOREFRONT_ID,
      checkout.checkoutId,
      session.token,
      {
        schemaVersion: "commerce.create-buyer-payment-session.v1",
        idempotencyKey: `payment-${key}`,
        checkoutRevision: checkout.revision,
        quoteDigest: checkout.quote.quoteDigest,
        returnUrl: "https://commerce.test/return",
      },
    ),
  );
  if (payment.state !== "ready") throw new Error("No payment session");
  const admin = providerClient();
  const snapshot = await required(admin.readSnapshot(merchantId));
  const declined = await required(
    admin.resolveCheckoutPayment({
      merchantId,
      expectedMerchantRevision: snapshot.merchantRevision,
      idempotencyKey: `decline-${key}`,
      checkoutId: checkout.checkoutId,
      checkoutRevision: payment.checkoutRevision + 1,
      quoteDigest: checkout.quote.quoteDigest,
      paymentAttemptId: payment.paymentAttemptId,
      paymentAttemptRevision: 1,
      outcome: { kind: "declined", reasonCode: "card_declined" },
    }),
  );
  if (declined.outcome !== "applied")
    throw new Error(`Decline ${declined.outcome}`);
  return payment.paymentAttemptId;
}

/** Runs a named seed of the Commerce fixture Worker for one shop. */
export async function commerceScenario(
  merchantId: string,
  name: string,
  input: Record<string, unknown>,
): Promise<void> {
  const response = await env.COMMERCE.fetch(
    `http://commerce.test/v1/admin/merchants/${merchantId}/test-fixture`,
    {
      method: "POST",
      headers: {
        authorization: "Bearer commerce-e2e-token",
        "content-type": "application/json",
      },
      body: JSON.stringify({ kind: name, ...input }),
    },
  );
  if (!response.ok) throw new Error(`${name}: ${await response.text()}`);
}

export async function required<T>(
  result: Promise<
    Readonly<{ ok: true; value: T }> | Readonly<{ ok: false; error: unknown }>
  >,
): Promise<T> {
  const answered = await result;
  if (!answered.ok) throw new Error(JSON.stringify(answered.error));
  return answered.value;
}

/** Staff take every pickup of one order from the queue to the hand-over. */
export async function handOverOrder(
  owner: Member,
  organisationPath: string,
  orderId: string,
): Promise<void> {
  const queuePath = `${organisationPath}/commerce/order-queue`;
  let entries: readonly OrderQueueEntry[] = [];
  await expect
    .poll(
      async () => {
        entries = (await orderQueue(owner, queuePath)).filter(
          (entry) => entry.orderId === orderId,
        );
        return entries.length;
      },
      { timeout: 30_000 },
    )
    .toBeGreaterThan(0);
  for (const entry of entries) {
    const actions: readonly OrderQueueAction[] =
      entry.preparation === "not_needed" ? ["ready"] : ["start", "ready"];
    for (const action of [...actions, "hand_over" as const]) {
      const moved = await advanceOrder(
        owner,
        organisationPath,
        entry.fulfillmentId,
        action,
      );
      expect(moved.status, `${action}: ${await moved.clone().text()}`).toBe(
        200,
      );
    }
  }
}

async function orderQueue(
  owner: Member,
  queuePath: string,
): Promise<readonly OrderQueueEntry[]> {
  const response = await exports.default.fetch(
    `https://localhost${queuePath}`,
    {
      headers: commerceHeaders(owner.session),
    },
  );
  const body: unknown = await response.json();
  const entries = parseOrderQueueEntries(isRecord(body) ? body.entries : null);
  if (entries === null) throw new Error(`No queue: ${JSON.stringify(body)}`);
  return entries;
}

/** One step of an order, as the order queue page sends it (FND-12). */
function advanceOrder(
  owner: Member,
  organisationPath: string,
  fulfillmentId: string,
  action: OrderQueueAction,
): Promise<Response> {
  const headers = commerceHeaders(owner.session);
  headers.set("idempotency-key", crypto.randomUUID());
  headers.set("x-pantry-configuration-version", "1");
  return exports.default.fetch(
    `https://localhost${organisationPath}/operations/order_queue.advance`,
    {
      method: "POST",
      headers,
      body: JSON.stringify({ input: { fulfillmentId, action } }),
    },
  );
}
