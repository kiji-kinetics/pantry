// A pâtisserie on a day of trade, for the questions about its pages: guests
// order, one bake sells out, the money of the cards is on its way, the shop
// closes one day, two people work, and flour comes from the mill.
import { http } from "msw";
import { expect } from "vitest";
import {
  addShopDays,
  newStaffPersonId,
  shopLocalTime,
  shopWeekStart,
} from "@kiji-kinetics/control-api";
import { CAFE_STOREFRONT_ID } from "@kiji-kinetics/area-cafe-contract/server/menu-publication";
import { isRecord } from "@kiji-kinetics/std";

import { putLevel, readBoard, reconcileFeed } from "../bake-support";
import { offerGift, placePickupOrder } from "../cafe-order-support";
import { publishCashCounter, sellForCash } from "../counter-register-support";
import { controlBase, send } from "../device-fleet-support";
import { joinMember, type MemoryFixture } from "../memory-support";
import { network } from "../network";
import { operate, saveShopHours, SHOP_TIME_ZONE } from "../operation-support";
import { providerClient } from "../pi-sdk-effect-support";
import { readOnPage, rowsOf } from "../read-journey-support";
import { LOCATION, PlanJourney, PRODUCTION } from "../production-plan-support";
import {
  countedProduct,
  openPatisserie,
  orderFromMenu,
  variantOf,
} from "../sell-out-support";
import {
  connectSquare,
  FakeSquare,
  refreshResources,
  squareAccount,
} from "../square-cafe-support";
import { GIFT, orderFlour } from "./commerce";

const MERCHANT_ID = "merchant_trade";
const at = (hour: number): number => hour * 60;

/** The money of the cards: one payout that came, and one on its way. */
const PAYOUTS = { came: 58_300, onItsWay: { gross: 41_600, fee: 1_352 } };

export type TradeShop = Awaited<ReturnType<typeof openTradeShop>>;

export async function openTradeShop(fixture: MemoryFixture) {
  const { author: owner, organisationId } = fixture;
  const staff = await joinMember(organisationId, "trade-staff", "operator");
  await openPatisserie(organisationId, owner, MERCHANT_ID);
  await publishCashCounter(providerClient(), {
    merchantId: MERCHANT_ID,
    organisationId,
    locationId: LOCATION,
    channelId: "sales_channel_cafe",
    configurationId: "pos_cfg_trade",
    publishedBy: owner.userId,
  });
  const shop = new PlanJourney(organisationId, MERCHANT_ID, owner.session);
  const base = controlBase(organisationId);
  const change = async (
    path: string,
    method: "POST" | "PUT",
    body: object,
  ): Promise<unknown> => {
    const answer = await send(`${base}${path}`, owner.session, method, body);
    expect(answer.status, `${path}: ${JSON.stringify(answer.body)}`).toBe(200);
    return answer.body;
  };

  const today = shopLocalTime(SHOP_TIME_ZONE, Date.now()).date;

  // Two codes.
  const discount = {
    productIds: null,
    minimumSubtotalMinor: null,
    startsAt: null,
    endsAt: null,
  };
  for (const body of [
    {
      ...discount,
      title: "Autumn",
      code: "AUTUMN10",
      offer: { kind: "percent", percent: 10 },
      usageLimit: null,
      oncePerCustomer: true,
    },
    {
      ...discount,
      title: "Winter gift",
      code: "WINTER300",
      offer: { kind: "amount", amountMinor: 300 },
      minimumSubtotalMinor: 3_000,
      usageLimit: 50,
      oncePerCustomer: false,
    },
  ]) {
    const made = await operate(fixture, owner, "discount.create", body);
    expect(made.status, JSON.stringify(made.body)).toBe(200);
  }

  // A gift with a card.
  await offerGift(MERCHANT_ID, CAFE_STOREFRONT_ID, "message_and_noshi");
  const gift = await placePickupOrder(
    MERCHANT_ID,
    CAFE_STOREFRONT_ID,
    [
      {
        kind: "menu",
        menuId: "menu_cafe_main",
        menuEntryId: "menu_entry_patisserie_financier_houjicha",
        modifierOptionIds: [],
        quantity: 3,
      },
    ],
    { key: "gift", email: "hana@example.test", orderDetails: GIFT },
  );

  // Two guests take the six hotcake financiers, and two people ask for more.
  await orderFromMenu(MERCHANT_ID, "first", "hotcake_financier", 2);
  await orderFromMenu(MERCHANT_ID, "second", "hotcake_financier", 4);
  await reconcileFeed();
  const hotcake = variantOf(await shop.stock(), "Hotcake financier");
  for (const askId of ["ask_counter_first", "ask_counter_second"])
    await change("/operations/sell_out_ask.record", "POST", {
      input: { variantId: hotcake, askId },
    });
  // A sale at the counter for cash.
  await sellForCash(staff.session, organisationId, LOCATION, [
    "menu_entry_patisserie_financier_matcha",
  ]);

  // The level of a bake by hand, three bakes to accept, and the flour.
  const board = await readBoard(organisationId, owner.session);
  const houjicha = countedProduct(board, "Houjicha financier");
  const level = await putLevel(organisationId, owner.session, {
    inventoryItemId: houjicha.inventoryItemId,
    productName: "Houjicha financier",
    levelPieces: 30,
    piecesPerGroup: 6,
    workflowId: null,
    kitchenLocation: null,
    expectedRevision: null,
  });
  expect(level.status, JSON.stringify(level.body)).toBe(200);
  await shop.write(PRODUCTION, { kind: "setup" });
  await shop.createRequests(3);
  const flour = await orderFlour(shop);
  await flour.receive("flour-part");

  // Square has sent two payouts to the bank.
  const square = new FakeSquare();
  network.use(
    http.all("https://connect.squareupsandbox.com/*", ({ request }) =>
      square.answer(request),
    ),
  );
  await connectSquare(organisationId, owner.session);
  await refreshResources(
    organisationId,
    owner.session,
    await squareAccount(organisationId),
  );
  const paid = (id: string, day: string, status: "PAID" | "SENT") => ({
    id,
    status,
    arrivalDate: day,
    createdAt: new Date(Date.now() - 86_400_000).toISOString(),
  });
  const cameOn = addShopDays(today, -1);
  const arrivesOn = addShopDays(today, 2);
  square.pay({
    ...paid("po_last", cameOn, "PAID"),
    entries: [{ type: "CHARGE", gross: PAYOUTS.came, fee: 0 }],
  });
  square.pay({
    ...paid("po_next", arrivesOn, "SENT"),
    entries: [{ type: "CHARGE", ...PAYOUTS.onItsWay }],
  });
  // The hours, one closed day, and the shifts of next week. The orders came
  // before, so that the shop takes them at any hour of the journey.
  const closedOn = addShopDays(today, 9);
  const open = {
    closed: false,
    opensAtMinute: at(8),
    closesAtMinute: at(18),
  };
  const hours = await saveShopHours(fixture, owner, {
    hours: {
      timeZone: SHOP_TIME_ZONE,
      week: [open, open, open, open, open, open, open],
      specialDays: [
        { ...open, date: closedOn, closed: true, reason: "Oven service" },
      ],
    },
    specialDaysFrom: today,
  });
  expect(hours.status, JSON.stringify(hours.body)).toBe(200);
  const monday = shopWeekStart(addShopDays(today, 7));
  const person = (name: string, role: string) => ({
    personId: newStaffPersonId(),
    before: null,
    after: { name, role, archived: false },
  });
  const [mei, sota] = [person("Mei", "Counter"), person("Sota", "Baker")];
  await change("/operations/roster.people_set", "POST", {
    input: { people: [mei, sota] },
  });
  const shift = (
    { personId }: Readonly<{ personId: string }>,
    from: number,
    to: number,
  ) => ({
    personId,
    date: monday,
    shifts: [{ startsAtMinute: at(from), endsAtMinute: at(to) }],
    before: [],
  });
  const shifts = await operate(fixture, owner, "roster.shifts_set", {
    days: [shift(sota, 8, 14), shift(mei, 15, 18)],
  });
  expect(shifts.status, JSON.stringify(shifts.body)).toBe(200);

  await reconcileFeed();
  return {
    shop,
    today,
    closedOn,
    monday,
    cameOn,
    arrivesOn,
    came: PAYOUTS.came,
    onItsWay: PAYOUTS.onItsWay.gross - PAYOUTS.onItsWay.fee,
    giftOrderId: gift.orderId,
    flour,
  };
}

/** The codes that the Order queue shows. */
export async function orderCodes({ author: owner }: MemoryFixture) {
  const now = Date.now();
  const read = await readOnPage(owner, "order_times.read", {
    start: new Date(now - 3_600_000).toISOString(),
    end: new Date(now + 60_000).toISOString(),
  });
  const orders = isRecord(read.body)
    ? rowsOf(read.body.view, "orders").filter(isRecord)
    : [];
  const code = (title: string, quantity: number): string => {
    const order = orders.find(
      ({ lines }) =>
        Array.isArray(lines) &&
        lines.some(
          (line: unknown) =>
            isRecord(line) &&
            line.title === title &&
            line.quantity === quantity,
        ),
    );
    if (typeof order?.code !== "string")
      throw new Error(`No order of ${title}: ${JSON.stringify(read)}`);
    return order.code;
  };
  return {
    gift: code("Houjicha financier", 3),
    four: code("Hotcake financier", 4),
    counter: code("Matcha financier", 1),
  };
}
