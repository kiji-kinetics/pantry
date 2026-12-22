// Plan 170 phase 4: the location of a shop. A café in Kagurazaka sells tea
// for pickup and ships cookies abroad. Yui pays for a tea before the café
// says where it is, and Mei pays for a parcel. The owner then writes the
// address, after attempts that the engine refuses with the wrong field
// named. Yui's order page, which she opens by its private link, now shows the
// address, and so does the café's own page; the cookie store and Mei's parcel
// show none. The map puts the pin in the wrong street, so the owner adds a
// position, which the engine keeps with six decimal places. A second Portal
// page that read the old location changes nothing. No order and no price
// changes. The owner removes the location, and each page is as it was. When
// the Organisation ends, its address goes.
// The second journey runs in workerd with the Worker variable of the map key:
// the café's page and a pickup order carry the key, and nothing else does.
// Set SHOP_LOCATION_ARTIFACT_DIR to keep the evidence of the first journey;
// the file repeats byte for byte for the same commit.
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
// As the owner pastes it: a Windows line end, and spaces at the ends.
const ADDRESS_AS_TYPED = `  東京都新宿区神楽坂1-2-3 \r\nきじビル 1F  `;
const NO_PIN: ShopLocation = { address: ADDRESS, position: null };
const PIN = { latitude: 35.701618, longitude: 139.740004 };
// Not a key of Google: the journey only follows the text.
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

/** What the page of a shop reads before a buyer orders: its catalog. */
async function shopPage(client: CommerceStorefrontClient, shop: string) {
  const session = await required(
    client.createSession(merchantId, shop, {
      schemaVersion: "commerce.create-buyer-session.v1",
      buyer: { kind: "guest" },
    }),
  );
  return required(client.readCatalog(merchantId, shop, session.token));
}

/** The order page that a buyer opens by its private link, on any device. */
function orderPage(
  client: CommerceStorefrontClient,
  shop: string,
  link: OrderLink,
) {
  return required(
    client.recoverOrder(merchantId, shop, link.checkoutId, link.recoveryToken),
  );
}

/** What a page can draw of the shop's place; undefined: the page has none. */
function placeOn(page: CommerceBuyerShopPlaceV1) {
  return { shopLocation: page.shopLocation, shopMapKey: page.shopMapKey };
}

const NO_PLACE = { shopLocation: undefined, shopMapKey: undefined };

/** A page with no place has no field of it, so an older page reads it too. */
function expectNoPlace(page: object): void {
  expect(page).not.toHaveProperty("shopLocation");
  expect(page).not.toHaveProperty("shopMapKey");
}

/** A buyer pays for a tea to pick up, and keeps the order link. */
async function pickupTea(client: CommerceStorefrontClient, name: string) {
  const buyer = await Buyer.start(client, name);
  const orderId = await buyer.buyLines([catalogLine(SMALL_SENCHA)]);
  if (buyer.lastPlacement === undefined)
    throw new Error(`${name} has no order link`);
  return { buyer, orderId, link: buyer.lastPlacement };
}

/** A buyer pays for a parcel of cookies, and keeps the order link. */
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
  /** What the engine answers to a body, as a tool of the owner sees it. */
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

    // The café never said where it is: no reader has a location.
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

    // Only a caller with the right to change settings writes the location.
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

    // Each wrong location is refused with its field, and nothing is kept.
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
    // The client gives the field to the form or the tool that sent it.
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

    // The owner writes the address, with no position: the map finds it.
    clock = "2026-08-14T10:05:00.000Z";
    const addressSet = clock;
    const first = await required(
      admin.setShopLocation(merchantId, {
        expectedRevision: 0,
        location: { address: ADDRESS_AS_TYPED } as ShopLocation,
      }),
    );
    expect(first).toEqual(changed(1, NO_PIN, addressSet));

    // Yui's session is older than the address, and her page still reads the
    // shop. Her order page shows the address, with no map: this engine has
    // no key. The cookie store and Mei's parcel show no address.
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

    // A second Portal page still has the empty form. Its other address is
    // refused; the same address again is no change.
    clock = "2026-08-14T10:10:00.000Z";
    expect(await set(0, { address: "Somewhere else", position: null })).toEqual(
      {
        schemaVersion: "commerce.shop-location-change.v1",
        outcome: "stale",
        actualRevision: 1,
      },
    );
    expect(await set(0, NO_PIN)).toEqual(first);

    // The pin is in the wrong street, so the owner adds a position.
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

    // The location is in no order and in no price: the books did not move,
    // and Aki pays what Yui paid.
    expect({
      merchantRevision: await desk.merchantRevision(),
      yuiOrder: await desk.order(yui.orderId),
    }).toEqual(books);
    const aki = await pickupTea(buyer, "aki");
    const akiPage = await orderPage(buyer, STOREFRONT, aki.link);
    expect(akiPage.total).toEqual(yuiPage.total);
    expect(placeOn(akiPage)).toEqual({ ...NO_PLACE, shopLocation: pinned });

    // The owner removes the location: each page is as it was.
    clock = "2026-08-14T10:20:00.000Z";
    const removed = await set(2, null);
    expect(removed).toEqual(changed(3, null, clock));
    expectNoPlace(await shopPage(buyer, STOREFRONT));
    expectNoPlace(await orderPage(buyer, STOREFRONT, yui.link));
    expectNoPlace(await orderPage(buyer, STOREFRONT, aki.link));

    // The Organisation ends with an address on its pages. The close takes
    // the address away, and the closed merchant takes no new one.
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
  // A secret that was put from a file ends with a line feed.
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

    // The Worker answers the café's page from its snapshot, so the page has
    // the location and the key when the snapshot is new again.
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

    // The key is for the map of a pickup: the cookie store, a parcel and the
    // owner's own read do not have it.
    expectNoPlace(await shopPage(buyer, PARCEL_SHOP));
    expectNoPlace(
      await orderPage(buyer, PARCEL_SHOP, await parcelOfCookies(buyer, "mei")),
    );
    const stored = await required(admin.readShopLocation(merchantId));
    expect(stored.location).toEqual(location);
    expect(JSON.stringify(stored)).not.toContain(MAP_KEY);

    // With no location there is no map to draw, and no key.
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
