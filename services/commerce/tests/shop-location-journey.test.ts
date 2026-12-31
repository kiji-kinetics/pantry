import {
  CommerceAdminClient,
  type CommerceBuyerShopPlaceV1,
  type CommerceStorefrontClient,
  type ShopLocation,
} from "@kiji-kinetics/commerce-client";
import { expect, it } from "vitest";

import { CATALOG_SNAPSHOT_SECONDS } from "../src/catalog-snapshots.ts";
import {
  BASE_URL,
  Buyer,
  SERVICE_TOKEN,
  STOREFRONT,
  StaffDesk,
  catalogLine,
  installApp,
  merchantId,
  required,
  startBackend,
  writeEvidence,
  type Evidence,
} from "./journey-support.ts";
import { OrderDesk, SMALL_SENCHA } from "./order-desk.ts";
import { PARCEL_SHOP, ParcelBuyer, quotedParcel } from "./parcel-buyer.ts";
import { startWorkerdBackend } from "./workerd-backend.ts";

const ADDRESS = "東京都新宿区神楽坂1-2-3\nきじビル 1F";
const ADDRESS_AS_TYPED = `  東京都新宿区神楽坂1-2-3 \r\nきじビル 1F  `;
const NO_PIN: ShopLocation = { address: ADDRESS, position: null };
const PIN = { latitude: 35.701618, longitude: 139.740004 };
const MAP_KEY = "journey-map-embed-key";

type OrderLink = Readonly<{ checkoutId: string; recoveryToken: string }>;

it(
  "shows a buyer of a pickup where the shop is, as the shop gave it last",
  { timeout: 60_000 },
  shopLocation,
);

it(
  "gives the page of a pickup the key of the map, when the Worker has one",
  { timeout: 120_000 },
  mapKey,
);

async function shopPage(client: CommerceStorefrontClient, shop: string) {
  const session = await required(
    client.createSession(merchantId, shop, {
      schemaVersion: "commerce.create-buyer-session.v1",
      buyer: { kind: "guest" },
    }),
  );
  return required(client.readCatalog(merchantId, shop, session.token));
}

function orderPage(
  client: CommerceStorefrontClient,
  shop: string,
  link: OrderLink,
) {
  return required(
    client.recoverOrder(merchantId, shop, link.checkoutId, link.recoveryToken),
  );
}

function placeOn(page: CommerceBuyerShopPlaceV1) {
  return { shopLocation: page.shopLocation, shopMapKey: page.shopMapKey };
}

const NO_PLACE = { shopLocation: undefined, shopMapKey: undefined };

function expectNoPlace(page: object): void {
  expect(page).not.toHaveProperty("shopLocation");
  expect(page).not.toHaveProperty("shopMapKey");
}

async function pickupTea(client: CommerceStorefrontClient, name: string) {
  const buyer = await Buyer.start(client, name);
  const orderId = await buyer.buyLines([catalogLine(SMALL_SENCHA)]);
  if (buyer.lastPlacement === undefined)
    throw new Error(`${name} has no order link`);
  return { buyer, orderId, link: buyer.lastPlacement };
}

async function parcelOfCookies(
  client: CommerceStorefrontClient,
  name: string,
): Promise<OrderLink> {
  const buyer = await ParcelBuyer.start(client, name);
  const paid = await buyer.pay(quotedParcel(await buyer.quote()));
  if (paid.state !== "placed") throw new Error(`${name} has no parcel`);
  return {
    checkoutId: paid.checkoutId,
    recoveryToken: paid.orderRecovery.token,
  };
}

async function shopLocation(): Promise<void> {
  let clock = "2026-08-14T10:00:00.000Z";
  const backend = await startBackend({ now: () => clock });
  const { admin, buyer } = backend;
  const evidence: Evidence = { merchantId };
  const put = async (
    body: unknown,
    token: string | undefined,
  ): Promise<Readonly<Record<string, unknown>>> => {
    const response = await backend.fetch(
      `${BASE_URL}/v1/admin/merchants/${merchantId}/shop-location`,
      {
        method: "PUT",
        headers: {
          "content-type": "application/json",
          ...(token === undefined ? {} : { authorization: `Bearer ${token}` }),
        },
        body: JSON.stringify(body),
      },
    );
    const answer = (await response.json()) as Record<string, unknown>;
    return { ...answer, status: response.status };
  };
  const set = (expectedRevision: number, location: ShopLocation | null) =>
    required(admin.setShopLocation(merchantId, { expectedRevision, location }));
  const record = (
    revision: number,
    location: ShopLocation | null,
    updatedAt: string | null,
  ) => ({
    schemaVersion: "commerce.shop-location.v1",
    merchantId,
    revision,
    location,
    updatedAt,
  });
  const changed = (...stored: Parameters<typeof record>) => ({
    schemaVersion: "commerce.shop-location-change.v1",
    outcome: "set",
    shopLocation: record(...stored),
  });

  try {
    const desk = new OrderDesk(admin, "shop_location");
    await desk.createTea();

    expect(await required(admin.readShopLocation(merchantId))).toEqual(
      record(0, null, null),
    );
    const yui = await pickupTea(buyer, "yui");
    const mei = await parcelOfCookies(buyer, "mei");
    expectNoPlace(await shopPage(buyer, STOREFRONT));
    expectNoPlace(await orderPage(buyer, STOREFRONT, yui.link));
    const books = {
      merchantRevision: await desk.merchantRevision(),
      yuiOrder: await desk.order(yui.orderId),
    };

    const caller = (token: string) =>
      new CommerceAdminClient({
        baseUrl: BASE_URL,
        serviceToken: token,
        fetch: backend.fetch,
      });
    const windowDisplay = caller(
      await installApp(admin, "window_display", ["settings:read"]),
    );
    const stockCounter = caller(
      await installApp(admin, "stock_counter", ["inventory:read"]),
    );
    const change = { expectedRevision: 0, location: NO_PIN };
    const noRight = {
      ok: false,
      error: { status: 403, code: "missing_scope" },
    };
    expect(await windowDisplay.readShopLocation(merchantId)).toMatchObject({
      ok: true,
      value: { revision: 0 },
    });
    expect(
      await windowDisplay.setShopLocation(merchantId, change),
    ).toMatchObject(noRight);
    expect(await stockCounter.readShopLocation(merchantId)).toMatchObject(
      noRight,
    );
    expect(
      await stockCounter.setShopLocation(merchantId, change),
    ).toMatchObject(noRight);
    expect(await put(change, undefined)).toMatchObject({ status: 401 });

    const position = { latitude: 35.7016, longitude: 139.74 };
    const wrong: Readonly<Record<string, readonly [unknown, string, string]>> =
      {
        "a latitude past the pole": [
          { address: ADDRESS, position: { ...position, latitude: 90.5 } },
          "position.latitude",
          "out_of_range",
        ],
        "a longitude past the date line": [
          { address: ADDRESS, position: { ...position, longitude: -180.1 } },
          "position.longitude",
          "out_of_range",
        ],
        "half a position": [
          { address: ADDRESS, position: { latitude: position.latitude } },
          "position.longitude",
          "invalid",
        ],
        "a position and no address": [{ position }, "address", "invalid"],
        "an address of spaces": [
          { address: " \n ", position: null },
          "address",
          "empty",
        ],
        "an address of 201 characters": [
          { address: "あ".repeat(201), position: null },
          "address",
          "too_long",
        ],
        "an address of five lines": [
          { address: "1\n2\n3\n4\n5", position: null },
          "address",
          "too_many_lines",
        ],
        "an address with a bell character": [
          { address: "Kagurazaka\u0007", position: null },
          "address",
          "control_character",
        ],
        "a telephone number": [
          { ...NO_PIN, phone: "03-0000-0000" },
          "phone",
          "unknown_field",
        ],
        "an altitude": [
          { address: ADDRESS, position: { ...position, altitude: 28 } },
          "position.altitude",
          "unknown_field",
        ],
      };
    const refusals: Evidence = {};
    for (const [attempt, [location, field, reason]] of Object.entries(wrong)) {
      const refusal = await put(
        { expectedRevision: 0, location },
        SERVICE_TOKEN,
      );
      expect(refusal, attempt).toEqual({
        status: 400,
        message: expect.any(String),
        code: "shop_location_invalid",
        field,
        reason,
      });
      refusals[attempt] = { field: refusal.field, reason: refusal.reason };
    }
    expect(await put({ location: NO_PIN }, SERVICE_TOKEN)).toMatchObject({
      status: 400,
      field: "expectedRevision",
    });
    expect(
      await admin.setShopLocation(merchantId, {
        expectedRevision: 0,
        location: { address: ADDRESS, position: { ...position, latitude: 91 } },
      }),
    ).toMatchObject({
      ok: false,
      error: {
        kind: "http",
        status: 400,
        code: "shop_location_invalid",
        field: "position.latitude",
      },
    });
    expect(await required(admin.readShopLocation(merchantId))).toEqual(
      record(0, null, null),
    );

    clock = "2026-08-14T10:05:00.000Z";
    const addressSet = clock;
    const first = await required(
      admin.setShopLocation(merchantId, {
        expectedRevision: 0,
        location: { address: ADDRESS_AS_TYPED } as ShopLocation,
      }),
    );
    expect(first).toEqual(changed(1, NO_PIN, addressSet));

    const cafePage = await required(
      buyer.readCatalog(merchantId, STOREFRONT, yui.buyer.token),
    );
    const yuiPage = await orderPage(buyer, STOREFRONT, yui.link);
    expect(placeOn(cafePage)).toEqual({ ...NO_PLACE, shopLocation: NO_PIN });
    expect(placeOn(yuiPage)).toEqual({ ...NO_PLACE, shopLocation: NO_PIN });
    expect(cafePage).not.toHaveProperty("shopMapKey");
    expect(yuiPage).not.toHaveProperty("shopMapKey");
    expectNoPlace(await shopPage(buyer, PARCEL_SHOP));
    expectNoPlace(await orderPage(buyer, PARCEL_SHOP, mei));

    clock = "2026-08-14T10:10:00.000Z";
    expect(await set(0, { address: "Somewhere else", position: null })).toEqual(
      {
        schemaVersion: "commerce.shop-location-change.v1",
        outcome: "stale",
        actualRevision: 1,
      },
    );
    expect(await set(0, NO_PIN)).toEqual(first);

    clock = "2026-08-14T10:15:00.000Z";
    const pinned: ShopLocation = { address: ADDRESS, position: PIN };
    expect(
      await set(1, {
        address: ADDRESS,
        position: { latitude: 35.70161849, longitude: 139.74000351 },
      }),
    ).toEqual(changed(2, pinned, clock));
    expect(placeOn(await orderPage(buyer, STOREFRONT, yui.link))).toEqual({
      ...NO_PLACE,
      shopLocation: pinned,
    });

    expect({
      merchantRevision: await desk.merchantRevision(),
      yuiOrder: await desk.order(yui.orderId),
    }).toEqual(books);
    const aki = await pickupTea(buyer, "aki");
    const akiPage = await orderPage(buyer, STOREFRONT, aki.link);
    expect(akiPage.total).toEqual(yuiPage.total);
    expect(placeOn(akiPage)).toEqual({ ...NO_PLACE, shopLocation: pinned });

    clock = "2026-08-14T10:20:00.000Z";
    const removed = await set(2, null);
    expect(removed).toEqual(changed(3, null, clock));
    expectNoPlace(await shopPage(buyer, STOREFRONT));
    expectNoPlace(await orderPage(buyer, STOREFRONT, yui.link));
    expectNoPlace(await orderPage(buyer, STOREFRONT, aki.link));

    await set(3, pinned);
    await required(admin.closeMerchant(merchantId));
    expect(await required(admin.readShopLocation(merchantId))).toEqual(
      record(0, null, null),
    );
    expect(await put(change, SERVICE_TOKEN)).toMatchObject({
      status: 409,
      code: "merchant_closed",
    });
    expectNoPlace(await orderPage(buyer, STOREFRONT, yui.link));

    Object.assign(evidence, {
      refusals,
      addressOnly: first,
      cafePage: placeOn(cafePage),
      yuiPage: placeOn(yuiPage),
      akiPage: placeOn(akiPage),
      removed,
    });
  } finally {
    writeEvidence("SHOP_LOCATION_ARTIFACT_DIR", "shop-location", evidence);
    backend.close();
  }
}

async function mapKey(): Promise<void> {
  const backend = await startWorkerdBackend({
    variables: { GOOGLE_MAPS_EMBED_KEY: `${MAP_KEY}\n` },
  });
  const { admin, buyer } = backend;
  try {
    await new StaffDesk(admin, "map_key").createTea();
    const location: ShopLocation = { address: ADDRESS, position: PIN };
    await required(
      admin.setShopLocation(merchantId, { expectedRevision: 0, location }),
    );
    const place = { shopLocation: location, shopMapKey: MAP_KEY };

    await expect
      .poll(async () => placeOn(await shopPage(buyer, STOREFRONT)), {
        timeout: (CATALOG_SNAPSHOT_SECONDS + 3) * 1_000,
        interval: 500,
      })
      .toEqual(place);
    const rin = await pickupTea(buyer, "rin");
    expect(placeOn(await orderPage(buyer, STOREFRONT, rin.link))).toEqual(
      place,
    );

    expectNoPlace(await shopPage(buyer, PARCEL_SHOP));
    expectNoPlace(
      await orderPage(buyer, PARCEL_SHOP, await parcelOfCookies(buyer, "mei")),
    );
    const stored = await required(admin.readShopLocation(merchantId));
    expect(stored.location).toEqual(location);
    expect(JSON.stringify(stored)).not.toContain(MAP_KEY);

    await required(
      admin.setShopLocation(merchantId, {
        expectedRevision: 1,
        location: null,
      }),
    );
    expectNoPlace(await orderPage(buyer, STOREFRONT, rin.link));
  } finally {
    await backend.close();
  }
}
