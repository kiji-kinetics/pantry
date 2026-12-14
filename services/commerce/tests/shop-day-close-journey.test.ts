// Plan 110 phase 2: the café closes its day. With no opening hours the shop
// has no time zone, and the close is refused. On Friday 14 August 2026 in
// Tokyo the Register sells two cash sales at 10 % included tax, a buyer pays
// a pickup order online by card, and staff give the second cash sale back in
// cash. At 18:30 staff close the shop's first day: the drawer started with
// ¥200, and they count it ¥100 short after ¥500 paid out for milk. The
// engine computes the day, keeps the close and gives one `shop_day.closed`
// event. A repeat of the request answers the same close; a second close of
// the date is refused. A sale at 18:40 goes into Saturday, which opens with
// the float that Friday left and takes no float of its own. Set SHOP_DAY_CLOSE_ARTIFACT_DIR
// to keep the run's evidence; the file repeats byte for byte for the same
// commit.
import type {
  CommerceAdminClient,
  CommerceShopDayCloseV1,
  ShopHours,
} from "@kiji-kinetics/commerce-client";
import { expect, it } from "vitest";

import {
  Buyer,
  jpy,
  merchantId,
  required,
  startBackend,
  writeEvidence,
  type Evidence,
} from "./journey-support.ts";
import {
  RegisterDesk,
  publishMenuRegister,
  type RegisterSale,
} from "./register-desk.ts";

const OPEN = { closed: false, opensAtMinute: 8 * 60, closesAtMinute: 20 * 60 };
const CAFE_HOURS: ShopHours = {
  timeZone: "Asia/Tokyo",
  week: [OPEN, OPEN, OPEN, OPEN, OPEN, OPEN, OPEN],
  specialDays: [],
};
const LATTE = {
  kind: "menu" as const,
  menuId: "menu_cafe_main",
  menuEntryId: "menu_entry_sesame_latte",
  modifierOptionIds: [],
  quantity: 1,
};
// Tokyo is nine hours ahead of UTC.
const FRIDAY_1000 = "2026-08-14T01:00:00.000Z";
const FRIDAY_1830 = "2026-08-14T09:30:00.000Z";
const FRIDAY_1840 = "2026-08-14T09:40:00.000Z";
const SATURDAY_0900 = "2026-08-15T00:00:00.000Z";

it(
  "closes a café day with its sales, tenders, cash refund and cash count",
  { timeout: 60_000 },
  shopDayCloseJourney,
);

async function shopDayCloseJourney(): Promise<void> {
  let clock = Date.parse(FRIDAY_1000);
  const at = (time: string) => {
    clock = Date.parse(time);
  };
  const minutesLater = (minutes: number) => {
    clock += minutes * 60_000;
  };
  const backend = await startBackend({
    now: () => new Date(clock).toISOString(),
  });
  const { admin, buyer } = backend;
  const evidence: Evidence = { merchantId };
  try {
    const desk = new ClosingDesk(admin);

    // 1. A shop with no hours has no time zone, so it cannot close a day.
    expect(await required(desk.close("close_no_hours", 0, 0, 0))).toEqual({
      outcome: "rejected",
      error: { code: "shop_hours_not_set" },
    });
    await required(admin.setShopHours(merchantId, { hours: CAFE_HOURS }));
    await publishMenuRegister(admin, {
      expectedRevision: null,
      cashEnabled: true,
      publishedAt: FRIDAY_1000,
    });

    // 2. Two cash sales at the Register, a card order online, and the
    //    second cash sale given back in cash.
    minutesLater(5);
    const first = await desk.ring("menu_entry_matcha_cookie", 2);
    await desk.payCash(first);
    minutesLater(5);
    const second = await desk.ring("menu_entry_sesame_financier", 1);
    await desk.payCash(second);
    minutesLater(5);
    const online = await Buyer.start(buyer, "mio_online");
    const onlineOrderId = await online.buyLines([LATTE]);
    minutesLater(10);
    await desk.refundInCash(second);

    // 3. The open day at 18:30 runs from midnight to now, with no float
    //    before the first close. The refunded sale still counts on the day
    //    of its capture, and its cash refund counts one time.
    at(FRIDAY_1830);
    const yen = (amountMinor: number) => jpy(amountMinor);
    const fridayWindow = {
      start: "2026-08-13T15:00:00.000Z",
      end: FRIDAY_1830,
    };
    const fridaySummary = {
      schemaVersion: "commerce.shop-day-summary.v1",
      businessDate: "2026-08-14",
      timeZone: "Asia/Tokyo",
      window: fridayWindow,
      currency: "JPY",
      orderCount: 3,
      sales: [
        {
          channel: "counter",
          ratePercent: 10,
          export: false,
          amount: yen(1_400),
          tax: yen(127),
        },
        {
          channel: "online",
          ratePercent: 10,
          export: false,
          amount: yen(770),
          tax: yen(70),
        },
      ],
      charges: [],
      tenders: [
        { tender: "cash", provider: null, method: null, amount: yen(1_400) },
        {
          tender: "provider",
          provider: "komoju_online",
          method: "card",
          amount: yen(770),
        },
      ],
      refunds: [
        {
          tender: "cash",
          provider: null,
          method: null,
          channel: "counter",
          ratePercent: 10,
          amount: yen(500),
          // The whole latte went back, so its receipt's tax goes back.
          tax: yen(45),
        },
      ],
      exceptions: [],
      disputes: [],
      unplacedCaptures: [],
      cash: { openingFloat: yen(0), sales: yen(1_400), refunds: yen(500) },
    };
    const open = await required(admin.readShopDay(merchantId));
    expect(open).toEqual({
      schemaVersion: "commerce.shop-day.v1",
      merchantId,
      summary: fridaySummary,
      expectedCashBeforePaidOut: yen(900),
      newestCloseId: null,
    });

    // The day reads the payments of its window through the capture index.
    const plan = backend.database
      .prepare(
        `EXPLAIN QUERY PLAN SELECT payment_snapshot_json FROM payment
         WHERE merchant_id = ?
           AND json_extract(payment_snapshot_json, '$.lifecycle.capturedAt') >= ?
           AND json_extract(payment_snapshot_json, '$.lifecycle.capturedAt') < ?`,
      )
      .all<Readonly<{ detail: string }>>(merchantId, "a", "b")
      .map((row) => row.detail);
    expect(plan.join("\n")).toContain("USING INDEX payment_captured_at");

    // 4. The first close gives the float that the drawer started with:
    //    ¥200. Staff paid ¥500 from the drawer for milk and count ¥500:
    //    ¥100 short. They leave ¥300 as the float for Saturday.
    const closed = await required(
      desk.close("close_friday", 500, 500, 300, 200),
    );
    if (closed.outcome !== "applied") throw new Error(JSON.stringify(closed));
    const closeId = closed.receipt.resource.id;
    expect(closed.receipt).toMatchObject({
      commandKind: "close_shop_day",
      resource: { kind: "shop_day_close", revision: 1 },
    });
    const friday: CommerceShopDayCloseV1 = {
      schemaVersion: "commerce.shop-day-close.v1",
      merchantId,
      closeId,
      businessDate: "2026-08-14",
      timeZone: "Asia/Tokyo",
      window: fridayWindow,
      openingFloat: yen(200),
      cashSales: yen(1_400),
      cashRefunds: yen(500),
      cashPaidOut: yen(500),
      expectedCash: yen(600),
      countedCash: yen(500),
      difference: yen(-100),
      nextFloat: yen(300),
      summary: {
        ...fridaySummary,
        cash: { ...fridaySummary.cash, openingFloat: yen(200) },
      } as CommerceShopDayCloseV1["summary"],
      closedAt: FRIDAY_1830,
    };
    expect(await required(admin.readShopDayClose(merchantId, closeId))).toEqual(
      friday,
    );

    // 5. The same request again answers the same close; a second close of
    //    the same date is refused.
    minutesLater(1);
    expect(
      await required(desk.close("close_friday", 500, 500, 300, 200)),
    ).toEqual({
      outcome: "replayed",
      receipt: closed.receipt,
    });
    expect(await required(desk.close("close_friday_again", 0, 0, 0))).toEqual({
      outcome: "rejected",
      error: {
        code: "day_already_closed",
        businessDate: "2026-08-14",
        closeId,
      },
    });

    // 6. The feed gives one `shop_day.closed` event, for the close.
    const events = await required(admin.readEvents(merchantId, { limit: 200 }));
    const closeEvents = events.events.filter(
      (event) => event.kind === "shop_day.closed",
    );
    expect(closeEvents.map((event) => event.resources)).toEqual([
      [{ kind: "shop_day_close", id: closeId, revision: 1 }],
    ]);

    // 7. A sale at 18:40 goes into Saturday, which opens with Friday's
    //    float and starts at Friday's close.
    at(FRIDAY_1840);
    const late = await desk.ring("menu_entry_matcha_cookie", 2);
    await desk.payCash(late);
    at(SATURDAY_0900);
    const saturday = await required(admin.readShopDay(merchantId));
    expect(saturday).toMatchObject({
      summary: {
        businessDate: "2026-08-15",
        window: { start: FRIDAY_1830, end: SATURDAY_0900 },
        orderCount: 1,
        sales: [
          {
            channel: "counter",
            ratePercent: 10,
            export: false,
            amount: yen(900),
            tax: yen(82),
          },
        ],
        refunds: [],
        cash: { openingFloat: yen(300), sales: yen(900), refunds: yen(0) },
      },
      expectedCashBeforePaidOut: yen(1_200),
      newestCloseId: closeId,
    });
    // Saturday opens with Friday's float, so its close takes no float.
    expect(
      await required(desk.close("close_saturday_float", 0, 0, 0, 100)),
    ).toEqual({
      outcome: "rejected",
      error: { code: "resource_relationship_invalid", field: "openingFloat" },
    });
    expect(
      await required(
        admin.listShopDayCloses(merchantId, {
          from: "2026-08-01",
          to: "2026-08-31",
        }),
      ),
    ).toEqual({
      schemaVersion: "commerce.shop-day-closes.v1",
      merchantId,
      from: "2026-08-01",
      to: "2026-08-31",
      closes: [friday],
    });

    Object.assign(evidence, {
      onlineOrderId,
      friday,
      saturday,
      capturePlan: plan,
    });
  } finally {
    writeEvidence("SHOP_DAY_CLOSE_ARTIFACT_DIR", "shop-day-close", evidence);
    backend.close();
  }
}

class ClosingDesk extends RegisterDesk {
  constructor(admin: CommerceAdminClient) {
    super(admin, "closing");
  }

  close(
    key: string,
    countedCash: number,
    cashPaidOut: number,
    nextFloat: number,
    openingFloat?: number,
  ) {
    return this.admin.closeShopDay({
      merchantId,
      idempotencyKey: key,
      countedCash: jpy(countedCash),
      cashPaidOut: jpy(cashPaidOut),
      nextFloat: jpy(nextFloat),
      ...(openingFloat === undefined
        ? {}
        : { openingFloat: jpy(openingFloat) }),
    });
  }

  /** Gives the whole of a Register sale back in cash. */
  async refundInCash(sale: RegisterSale): Promise<void> {
    const { order, payments } = await this.record(sale.orderId);
    const [payment] = payments;
    const [line] = order.lineItems;
    if (payment === undefined || line === undefined)
      throw new Error(`${sale.orderId} has no payment or no line`);
    await this.apply(
      this.admin.refundOrder({
        ...(await this.base(`refund_${sale.orderId}`)),
        orderId: order.id,
        orderRevision: order.revision,
        paymentId: payment.id,
        paymentRevision: payment.revision,
        refundAttemptId: `refund_${sale.orderId}`,
        refundPolicyId: "refund_counter",
        amount: line.lineTotal,
        allocation: {
          lineAllocations: [{ orderLineId: line.id, amount: line.lineTotal }],
          taxAllocations: [],
          dutyAllocations: [],
          shippingAllocation: jpy(0),
        },
        reason: "The customer changed their mind",
      }),
    );
  }
}
