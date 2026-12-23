// Plan 110 phase 2, slice 1: the sales of the shop's day, by one channel
// rule. A café in Auckland keeps its hours in `Pacific/Auckland`, a zone that
// is not the test machine's. It sells a cookie for cash at the Register and a
// cookie through its QR order page, and a marketplace sends it two orders and
// cancels a third. Two more cash sales were placed just before and just after
// the shop's midnight. The sales timeline of the Today page names the shop's
// zone, so the Sales today card counts the day from midnight in Auckland: the
// sale after midnight is in today and the sale before it is in yesterday. The
// counter counts only the Register sales, and the marketplace orders count
// apart. The chat agent's `sales_read` of the same day gives the same counts,
// and the Orders page names each order of the day by the same channel rule.
// The model answers from a script and only chooses the tool call. The
// artifact is `output/plan-110/commerce-sales-shop-day.json`.
import { env } from "cloudflare:workers";
import { expect, it } from "vitest";
import {
  ordersByChannel,
  parseOrderTimes,
  parseSalesTimeline,
  parseShopHoursView,
  type SalesTimeline,
} from "@kiji-kinetics/control-api";
import { CAFE_STOREFRONT_ID } from "@kiji-kinetics/area-cafe-contract/server/menu-publication";
import { dayAfter, startOfDay } from "@kiji-kinetics/ui/local-day";

import { writeArtifact } from "./bake-support";
import { toolValue } from "./books-support";
import { placePickupOrder } from "./cafe-order-support";
import {
  COOKIE_ENTRY,
  MENU_ID,
  openRegisterCounter,
  sellForCash,
} from "./counter-register-support";
import { controlBase, send } from "./device-fleet-support";
import { installMemoryFixture, joinMember } from "./memory-support";
import {
  installScriptedModel,
  lastScriptedOutput,
  scriptedChat,
} from "./scripted-agent-support";
import { saveShopHours } from "./operation-support";

const TIME_ZONE = "Pacific/Auckland";
// Open all day, so the QR order is taken at any hour of the run.
const OPEN = { closed: false, opensAtMinute: 0, closesAtMinute: 24 * 60 };

it(
  "counts the sales of the shop's day from midnight in the shop's zone, with the marketplace orders apart, on the Today page and in sales_read",
  { timeout: 240_000 },
  async (): Promise<void> => {
    // 1. A café in Auckland: the owner saves its hours on the Hours page.
    const fixture = await installMemoryFixture();
    const { organisationId, author: owner } = fixture;
    expect(Intl.DateTimeFormat().resolvedOptions().timeZone).not.toBe(
      TIME_ZONE,
    );
    const barista = await joinMember(
      organisationId,
      "salesday-barista",
      "operator",
    );
    const { merchantId, locationId } = await openRegisterCounter(
      "salesday",
      organisationId,
      owner.userId,
    );
    const base = controlBase(organisationId);
    const hoursView = parseShopHoursView(
      (await send(`${base}/shop-hours`, owner.session, "GET")).body,
    );
    if (hoursView === null) throw new Error("No hours view");
    const saved = await saveShopHours({ organisationId }, owner, {
      hours: {
        timeZone: TIME_ZONE,
        week: [OPEN, OPEN, OPEN, OPEN, OPEN, OPEN, OPEN],
        specialDays: [],
      },
      specialDaysFrom: hoursView.specialDaysFrom,
    });
    expect(saved.status, JSON.stringify(saved.body)).toBe(200);

    // 2. A cash sale at the Register, a QR order, and the marketplace.
    const cash = await sellForCash(
      barista.session,
      organisationId,
      locationId,
      [COOKIE_ENTRY],
    );
    const counterOrderId = cash.afterSale?.order.id;
    if (counterOrderId === undefined) throw new Error("No counter order");
    await placePickupOrder(
      merchantId,
      CAFE_STOREFRONT_ID,
      [
        {
          kind: "menu",
          menuId: MENU_ID,
          menuEntryId: COOKIE_ENTRY,
          modifierOptionIds: [],
          quantity: 1,
        },
      ],
      { key: "salesday-qr", email: "buyer-private@example.test" },
    );
    // Two marketplace orders and a cancelled one, as a provider import writes them.
    await commerceFixture(merchantId, { kind: "order_capacity" });

    // 3. Two cash sales of the Register, placed just before and just after
    //    the shop's midnight.
    const now = Date.now();
    const dayStart = startOfDay(now, TIME_ZONE);
    const browserDayStart = startOfDay(now);
    expect(dayStart).not.toBe(browserDayStart);
    const afterMidnight = dayStart + Math.min(90_000, (now - dayStart) / 2);
    const beforeMidnight = dayStart - 90_000;
    await commerceFixture(merchantId, {
      kind: "past_sales_at",
      orderId: counterOrderId,
      times: [beforeMidnight, afterMidnight].map((at) =>
        new Date(at).toISOString(),
      ),
    });

    // 4. The Today page reads the timeline and gets the shop's zone, so the
    //    Sales today card moves its day to midnight in Auckland.
    const browserDay = await timeline(
      owner.session,
      base,
      browserDayStart,
      dayAfter(browserDayStart, 1),
    );
    expect(browserDay.timeZone).toBe(TIME_ZONE);
    const today = await timeline(
      owner.session,
      base,
      dayStart,
      dayAfter(dayStart, 1, TIME_ZONE),
    );
    const yesterday = await timeline(
      owner.session,
      base,
      dayAfter(dayStart, -1, TIME_ZONE),
      dayStart,
    );
    // Today: the cash sale, the sale after midnight, the QR order and the two
    // marketplace orders. The cancelled marketplace order is no sale.
    const todayChannels = ordersByChannel(today.buckets);
    expect(todayChannels).toEqual({
      counter: 2,
      online: 1,
      marketplace: 2,
      agent: 0,
    });
    // The sale after midnight is in today's first half hour; the sale before
    // midnight is the one sale of yesterday's last half hour.
    expect(today.buckets[0]?.start).toBe(new Date(dayStart).toISOString());
    expect(ordersByChannel(yesterday.buckets)).toEqual({
      counter: 1,
      online: 0,
      marketplace: 0,
      agent: 0,
    });
    expect(yesterday.buckets.at(-1)?.start).toBe(
      new Date(dayStart - 30 * 60_000).toISOString(),
    );

    // 5. The Orders page names the channel of each order of the day: the
    //    Register sales at the counter, the QR order online, and the
    //    marketplace orders (also the cancelled one) as marketplace orders.
    const orderTimes = await send(
      `${base}/commerce/order-times?from=${String(dayStart)}&to=${String(dayAfter(dayStart, 1, TIME_ZONE))}`,
      owner.session,
      "GET",
    );
    expect(orderTimes.status, JSON.stringify(orderTimes.body)).toBe(200);
    const orderChannels = channelCounts(
      parseOrderTimes(orderTimes.body).orders,
    );
    expect(orderChannels).toEqual({ counter: 2, online: 1, marketplace: 3 });

    // 6. The chat agent reads the same day with sales_read.
    const journey = installScriptedModel({
      SALESDAY: {
        tool: "sales_read",
        args: {
          start: new Date(dayStart).toISOString(),
          end: new Date(dayAfter(dayStart, 1, TIME_ZONE)).toISOString(),
        },
        ask: ["commerce.entity_plane.context"],
        reads: ["order"],
      },
    });
    await scriptedChat(fixture, owner, "SALESDAY");
    const agentRead = toolValue(lastScriptedOutput(journey, "SALESDAY"));
    expect(agentRead).toMatchObject({
      summary: { orders: 5, ordersByChannel: todayChannels },
    });

    await writeArtifact("plan-110/commerce-sales-shop-day.json", {
      timeZone: TIME_ZONE,
      browserTimeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      shopDayStart: new Date(dayStart).toISOString(),
      browserDayStart: new Date(browserDayStart).toISOString(),
      placed: {
        beforeMidnight: new Date(beforeMidnight).toISOString(),
        afterMidnight: new Date(afterMidnight).toISOString(),
      },
      today: { channels: todayChannels, buckets: today.buckets },
      orderTimes: { channels: orderChannels },
      yesterday: { channels: ordersByChannel(yesterday.buckets) },
      browserDay: { channels: ordersByChannel(browserDay.buckets) },
      salesRead: agentRead,
    });
  },
);

/** The count of the orders of each channel. */
function channelCounts(
  orders: readonly Readonly<{ channel: string }>[],
): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const { channel } of orders)
    counts[channel] = (counts[channel] ?? 0) + 1;
  return counts;
}

/** The Today page's read of the sales timeline. */
async function timeline(
  session: Parameters<typeof send>[1],
  base: string,
  from: number,
  to: number,
): Promise<SalesTimeline> {
  const read = await send(
    `${base}/commerce/sales-timeline?from=${String(from)}&to=${String(to)}`,
    session,
    "GET",
  );
  expect(read.status, JSON.stringify(read.body)).toBe(200);
  return parseSalesTimeline(read.body);
}

async function commerceFixture(
  merchantId: string,
  body: Record<string, unknown>,
): Promise<void> {
  const response = await env.COMMERCE.fetch(
    `http://commerce.test/v1/admin/merchants/${merchantId}/test-fixture`,
    {
      method: "POST",
      headers: {
        authorization: "Bearer commerce-e2e-token",
        "content-type": "application/json",
      },
      body: JSON.stringify(body),
    },
  );
  expect(response.status, await response.clone().text()).toBe(200);
}
