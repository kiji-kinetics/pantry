import type { ShopDayView } from "@kiji-kinetics/kitchen-control-api";

import { NOT_SAVED, isRead, type DemoArea } from "./answers";
import { iso, localDay } from "./clock";
import type { DemoShop } from "./shop";

/*
 * Plan 110 phase 2 in the demo shop: the day on the Close the day sheet. The
 * day comes from the orders of today; each is takeaway at 8%, and its tax is
 * the tax in its amount, rounded down, as each receipt prints it. The drawer
 * started with a float of ¥20,000. A close is example data: it is not saved.
 */

const FLOAT = 20_000;
const RATE = 8;

function openDay(shop: DemoShop): ShopDayView {
  const sales = shop.salesToday();
  const yen = (amountMinor: number) => ({ amountMinor, currency: "JPY" });
  const byChannel = new Map<"counter" | "online", [number, number]>();
  let cash = 0;
  let provider = 0;
  for (const sale of sales) {
    const channel = sale.online ? "online" : "counter";
    const [amount, tax] = byChannel.get(channel) ?? [0, 0];
    byChannel.set(channel, [
      amount + sale.amountMinor,
      tax + Math.floor((sale.amountMinor * RATE) / (100 + RATE)),
    ]);
    if (sale.method === "cash") cash += sale.amountMinor;
    else provider += sale.amountMinor;
  }
  const now = Date.now();
  return {
    state: "open",
    firstClose: false,
    expectedBeforePaidOutMinor: FLOAT + cash,
    summary: {
      schemaVersion: "commerce.shop-day-summary.v1",
      businessDate: localDay(now),
      timeZone: "Asia/Tokyo",
      window: { start: iso(shop.dayStart), end: iso(now) },
      currency: "JPY",
      orderCount: sales.length,
      sales: [...byChannel].map(([channel, [amount, tax]]) => ({
        channel,
        ratePercent: RATE,
        export: false,
        amount: yen(amount),
        tax: yen(tax),
      })),
      charges: [],
      tenders: [
        ...(cash === 0
          ? []
          : [
              {
                tender: "cash" as const,
                provider: null,
                method: null,
                amount: yen(cash),
              },
            ]),
        ...(provider === 0
          ? []
          : [
              {
                tender: "provider" as const,
                provider: "square_terminal",
                method: "card",
                amount: yen(provider),
              },
            ]),
      ],
      refunds: [],
      exceptions: [],
      disputes: [],
      unplacedCaptures: [],
      cash: { openingFloat: yen(FLOAT), sales: yen(cash), refunds: yen(0) },
    },
  };
}

export const shopDayArea: DemoArea = (request) => {
  if (request.path === "/bakes/shop-day" && isRead(request))
    return { status: 200, body: openDay(request.shop) };
  if (request.path === "/operations/shop_day.close") return NOT_SAVED;
  return null;
};
