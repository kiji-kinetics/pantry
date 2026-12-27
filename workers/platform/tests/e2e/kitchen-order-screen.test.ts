// The kitchen screen's orders (Plan 97, phase 1), on the production Worker and
// Commerce: QR orders with a modifier, two of them for a time that the buyer
// chose, and a cash sale of the Register, as two screens of one shop read and
// move them. The last part puts this Platform in front of an engine that still
// answers version 1, as a release does.
import { env, exports } from "cloudflare:workers";
import { expect, it } from "vitest";
import {
  parseOrderQueueEntries,
  type OrderQueueEntry,
} from "@kiji-kinetics/control-api";
import { parseEnvelope as parseCounterSaleEnvelope } from "@kiji-kinetics/control-api/portal/counter-sale";
import { CommerceAdminClient } from "@kiji-kinetics/commerce-client";
import { isRecord } from "@kiji-kinetics/std";
import { advanceOrderQueueEntry } from "@kiji-kinetics/area-cafe-contract/server/order-queue-commands";
import { CAFE_STOREFRONT_ID } from "@kiji-kinetics/area-cafe-contract/server/menu-publication";

import { placePickupOrder } from "./cafe-order-support";
import { commerceHeaders } from "./commerce-support";
import {
  COOKIE_ENTRY,
  DRINK_ENTRY,
  MENU_ID,
  OAT_MILK_MOD,
  menuLine,
  setupRegisterShop,
} from "./counter-register-support";
import { send } from "./device-fleet-support";

const BUYER_EMAIL = "buyer-private@example.test";
const MINUTE = 60_000;

it(
  "gives two kitchen screens the same orders in the order to make them, with the times of a QR order, a chosen pickup and a Register sale, and refuses the late tap of the second screen",
  { timeout: 240_000 },
  kitchenOrdersJourney,
);

async function kitchenOrdersJourney(): Promise<void> {
  const { merchantId, locationId, base, owner, staff, viewer } =
    await setupRegisterShop("kitchen-screen");
  const queuePath = `${base}/commerce/order-queue`;
  const chosen = (minutes: number): string =>
    new Date(
      Math.ceil(Date.now() / 1_000) * 1_000 + minutes * MINUTE,
    ).toISOString();
  const placeDrink = async (key: string, pickupAt?: string): Promise<string> =>
    (
      await placePickupOrder(
        merchantId,
        CAFE_STOREFRONT_ID,
        [
          {
            kind: "menu",
            menuId: MENU_ID,
            menuEntryId: DRINK_ENTRY,
            modifierOptionIds: [OAT_MILK_MOD],
            quantity: 1,
          },
        ],
        { key, email: BUYER_EMAIL, pickupAt },
      )
    ).orderId;
  const read = async (
    session: typeof staff.session,
  ): Promise<readonly OrderQueueEntry[]> => {
    const answer = await send(queuePath, session, "GET");
    expect(answer.status, JSON.stringify(answer.body)).toBe(200);
    expect(JSON.stringify(answer.body)).not.toContain(BUYER_EMAIL);
    const entries = parseOrderQueueEntries(
      isRecord(answer.body) ? answer.body.entries : null,
    );
    if (entries === null) throw new Error(JSON.stringify(answer.body));
    return entries;
  };
  const move = (
    session: typeof staff.session,
    entry: OrderQueueEntry,
    action: "ready" | "hand_over",
  ) =>
    send(`${base}/operations/order_queue.advance`, session, "POST", {
      input: { fulfillmentId: entry.fulfillmentId, action },
    });
  const find = (
    entries: readonly OrderQueueEntry[],
    orderId: string,
  ): OrderQueueEntry => {
    const entry = entries.find((candidate) => candidate.orderId === orderId);
    if (entry === undefined) throw new Error(`No order ${orderId}`);
    return entry;
  };

  // 1. Two buyers choose a time, the later one first. Then a buyer orders for
  //    now, and the Register sells a cookie for cash.
  const startedAt = Date.now();
  const threeHours = chosen(180);
  const halfHour = chosen(30);
  const forThreeHours = await placeDrink("three-hours", threeHours);
  const forHalfHour = await placeDrink("half-hour", halfHour);
  const forNow = await placeDrink("now");
  const checkoutId = `chk_kitchen_${crypto.randomUUID().slice(0, 8)}`;
  const opened = await send(
    `${base}/commerce/counter-sales`,
    staff.session,
    "POST",
    {
      pantryLocationId: locationId,
      checkoutId,
      tenderMode: "cash",
      lines: [menuLine("l_cookie", COOKIE_ENTRY, [], 1)],
    },
  );
  expect(opened.status, JSON.stringify(opened.body)).toBe(200);
  const quote = parseCounterSaleEnvelope(
    (
      await send(
        `${base}/commerce/counter-sales/${checkoutId}`,
        staff.session,
        "GET",
      )
    ).body,
  ).quote;
  if (quote === null) throw new Error("The sale has no quote");
  const paid = await send(
    `${base}/commerce/counter-sales/${checkoutId}/cash`,
    staff.session,
    "POST",
    {
      checkoutRevision: quote.checkoutRevision,
      quoteDigest: quote.quoteDigest,
      cashReceived: { amountMinor: 2_000, currency: "JPY" },
    },
  );
  expect(paid.status, JSON.stringify(paid.body)).toBe(200);
  const counterSale = parseCounterSaleEnvelope(paid.body).orderId;
  if (counterSale === null) throw new Error("The sale has no order");

  // The owner gives the cookie a photo on Products; the drink has none.
  const photoForm = new FormData();
  photoForm.set("productId", "product_taro_cookie");
  photoForm.set("expectedPhotoRevision", "0");
  photoForm.set("altText", "Taro cookie");
  photoForm.set(
    "photo",
    new File(
      [new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x09])],
      "cookie.png",
      { type: "image/png" },
    ),
  );
  const photoHeaders = commerceHeaders(owner.session);
  photoHeaders.delete("content-type");
  photoHeaders.set("idempotency-key", `kitchen-photo-${crypto.randomUUID()}`);
  const photoAdded = await exports.default.fetch(
    `${base}/commerce/products/photos/add`,
    { method: "POST", headers: photoHeaders, body: photoForm },
  );
  expect(photoAdded.status, await photoAdded.clone().text()).toBe(200);

  // 2. Both screens read the same list. An order for now comes before each
  //    chosen time, although those buyers paid first.
  const first = await read(staff.session);
  const second = await read(owner.session);
  expect(second).toEqual(first);
  expect(first.map((entry) => entry.orderId)).toEqual([
    forNow,
    counterSale,
    forHalfHour,
    forThreeHours,
  ]);
  const qr = find(first, forNow);
  expect(qr).toMatchObject({
    channel: "online",
    stage: "preparing",
    pickupChosen: false,
    // The line of a product with no photo has none.
    lines: [{ quantity: 1, modifiers: ["Oat milk"], image: null }],
  });
  const placedAt = Date.parse(qr.placedAt);
  expect(placedAt).toBeGreaterThanOrEqual(startedAt - 1_000);
  expect(placedAt).toBeLessThanOrEqual(Date.now());
  expect(Date.parse(qr.expectedBy ?? "")).toBeGreaterThan(placedAt);
  expect(find(first, counterSale)).toMatchObject({
    channel: "counter",
    pickupChosen: false,
    // The line shows the photo that Products shows for the cookie.
    lines: [
      {
        quantity: 1,
        modifiers: [],
        image: {
          url: expect.stringMatching(/\/media\/media_/u),
          altText: "Taro cookie",
        },
      },
    ],
  });
  // A chosen order has its time, and the wait since 10:00 does not make an
  // order for 13:00 late.
  expect(find(first, forThreeHours)).toMatchObject({
    pickupChosen: true,
    expectedBy: threeHours,
  });
  expect(find(first, forHalfHour)).toMatchObject({
    pickupChosen: true,
    expectedBy: halfHour,
  });

  // 3. A viewer reads no order.
  const refused = await send(queuePath, viewer.session, "GET");
  expect(refused.body).toMatchObject({
    error: "organisation_role_insufficient",
  });

  // 4. The second screen finishes and hands over the order while the first one
  //    still holds its Ready. The late Ready is refused, and the stock moved
  //    one time.
  const ready = await move(owner.session, qr, "ready");
  expect(ready.status, JSON.stringify(ready.body)).toBe(200);
  const waiting = find(await read(staff.session), forNow);
  expect(waiting).toMatchObject({ stage: "ready", placedAt: qr.placedAt });
  const handed = await move(owner.session, qr, "hand_over");
  expect(handed.status, JSON.stringify(handed.body)).toBe(200);
  const stock = async (): Promise<unknown> => {
    const snapshot = await engine().readStockSnapshot(merchantId);
    if (!snapshot.ok) throw new Error(JSON.stringify(snapshot.error));
    return snapshot.value.commerce.resources.inventoryPositions;
  };
  const stockAfter = await stock();
  const late = await move(staff.session, qr, "ready");
  expect(late.status).toBe(409);
  expect(late.body).toMatchObject({ error: "order_queue_changed" });
  expect(await stock()).toEqual(stockAfter);

  // 5. The release order: this Platform reads an engine that answers version 1.
  const versionOne = engine(answerVersionOne);
  const old = await versionOne.readPickupQueue(merchantId);
  if (!old.ok) throw new Error(JSON.stringify(old.error));
  const oldEntry = old.value.entries.find(
    (entry) => entry.orderId === counterSale,
  );
  expect(oldEntry).toMatchObject({ expectedBy: null, pickupChosen: false });
  const moved = await advanceOrderQueueEntry(
    { client: versionOne, merchantId },
    find(first, counterSale).fulfillmentId,
    "ready",
    crypto.randomUUID(),
  );
  expect(moved).toEqual({ ok: true, moved: true });
  const finalEntries = await read(staff.session);
  expect(find(finalEntries, counterSale).stage).toBe("ready");

  const written = await env.JOURNEY_ARTIFACTS.fetch(
    "http://artifacts/plan-97/kitchen-order-screen.json",
    {
      method: "PUT",
      body: JSON.stringify({
        status: "passed",
        order: first.map((entry) => ({
          channel: entry.channel,
          pickupChosen: entry.pickupChosen,
          lines: entry.lines,
        })),
        refusals: {
          viewer: "organisation_role_insufficient",
          lateTap: late.status,
        },
        versionOne: moved,
      }),
    },
  );
  expect(written.status, await written.clone().text()).toBe(200);
}

/** The engine of the journey. `answer` can change what it answers. */
function engine(
  answer: (response: Response) => Response | Promise<Response> = (response) =>
    response,
): CommerceAdminClient {
  return new CommerceAdminClient({
    baseUrl: "http://commerce.test",
    serviceToken: "commerce-e2e-token",
    fetch: async (input, init) => answer(await env.COMMERCE.fetch(input, init)),
  });
}

/** The real queue in the shape of the engine before Plan 97. */
async function answerVersionOne(response: Response): Promise<Response> {
  const body: unknown = await response.clone().json();
  if (
    !isRecord(body) ||
    body.schemaVersion !== "commerce.pickup-queue.v2" ||
    !Array.isArray(body.entries)
  )
    return response;
  const entries = body.entries.map((entry: Record<string, unknown>) => {
    const { placedAt, expectedBy, pickupChosen, ...before } = entry;
    expect([placedAt, expectedBy, pickupChosen]).not.toContain(undefined);
    return before;
  });
  return Response.json({
    ...body,
    schemaVersion: "commerce.pickup-queue.v1",
    entries,
  });
}
