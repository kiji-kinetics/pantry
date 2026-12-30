import type {
  SellOutBoard,
  SellOutBoardProduct,
} from "@kiji-kinetics/kitchen-control-api";
import { isRecord } from "@kiji-kinetics/std";

import { isRead, ok, operationInput, refused, type DemoArea } from "./answers";
import { STOCKED, type DemoItem } from "./catalogue";
import { DAY, iso, localDay } from "./clock";
import { localText } from "./language";
import type { DemoShop } from "./shop";
import { bakeDay, itemMoney } from "./generate/bake-days";

/*
 * Plan 106 in the demo shop: the sell-outs of the last 7 days on the Bakes
 * page, the asks on the Register's sold-out keys, and Close the day. The days
 * come from `generate/bake-days.ts`, which the bake plan reads too.
 */

function sellOutRow(
  shop: DemoShop,
  item: DemoItem,
  days: number,
): SellOutBoardProduct | null {
  const sellOuts: SellOutBoardProduct["sellOuts"][number][] = [];
  let soldPieces = 0;
  let asks = 0;
  let lostPieces = 0;
  let wastePieces = 0;
  for (let back = days - 1; back >= 0; back -= 1) {
    const day = bakeDay(shop, item, shop.dayStart - back * DAY);
    if (day === null) continue;
    soldPieces += day.sold;
    asks += day.asks;
    lostPieces += day.lost;
    wastePieces += day.waste;
    if (day.soldOutAt !== null)
      sellOuts.push({
        localDate: localDay(day.dayStart),
        at: iso(day.soldOutAt),
        backAt: day.backAt === null ? null : iso(day.backAt),
        source: day.source,
      });
  }
  asks += shop.sellOutAsks.get(item.variantId)?.length ?? 0;
  if (sellOuts.length === 0 && asks === 0 && wastePieces === 0) return null;
  const money = itemMoney(item);
  const lost = Math.max(lostPieces, asks);
  return {
    variantId: item.variantId,
    productId: item.productId,
    title: item.title,
    inventoryItemId: item.inventoryItemId,
    soldPieces,
    sellOuts,
    asks,
    lostPieces: lost,
    wastePieces,
    money: {
      ...money,
      lostProfitMinor: lost * (money.priceMinor - money.costMinor),
      wasteMinor: wastePieces * money.costMinor,
    },
  };
}

function sellOutBoard(shop: DemoShop, days: number): SellOutBoard {
  const products = STOCKED.flatMap((item) => {
    const row = sellOutRow(shop, item, days);
    return row === null ? [] : [row];
  });
  const sum = (value: (product: SellOutBoardProduct) => number): number =>
    products.reduce((total, product) => total + value(product), 0);
  return {
    ok: true,
    timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    start: iso(shop.dayStart - (days - 1) * DAY),
    end: iso(shop.dayStart + DAY),
    truncated: false,
    currency: "JPY",
    totals: {
      sellOuts: sum((product) => product.sellOuts.length),
      asks: sum((product) => product.asks),
      lostPieces: sum((product) => product.lostPieces),
      wastePieces: sum((product) => product.wastePieces),
      lostProfitMinor: sum((product) => product.money?.lostProfitMinor ?? 0),
      wasteMinor: sum((product) => product.money?.wasteMinor ?? 0),
    },
    products,
  };
}

/**
 * The asks of today for one variant, as the Register's popover reads them,
 * and the operations `sell_out_ask.record` and `sell_out_ask.withdraw`.
 */
function asks(request: Parameters<DemoArea>[0]): ReturnType<DemoArea> {
  const { path, shop } = request;
  const read = /^\/commerce\/sold-out\/([^/]+)\/asks$/u.exec(path)?.[1];
  if (read !== undefined && isRead(request))
    return ok({
      asksToday: (shop.sellOutAsks.get(decodeURIComponent(read)) ?? []).length,
    });
  const recorded = operationInput(request, "sell_out_ask.record");
  const withdrawn = operationInput(request, "sell_out_ask.withdraw");
  const { variantId, askId } = recorded ?? withdrawn ?? {};
  if (typeof variantId !== "string" || typeof askId !== "string") return null;
  const today = shop.sellOutAsks.get(variantId) ?? [];
  const known = today.includes(askId);
  if (recorded !== null) {
    if (!known) shop.sellOutAsks.set(variantId, [...today, askId]);
    return ok({ outcome: { askId, variantId, recorded: !known } });
  }
  shop.sellOutAsks.set(
    variantId,
    today.filter((each) => each !== askId),
  );
  return ok({ outcome: { askId, withdrawn: known } });
}

export const sellOutsArea: DemoArea = (request) => {
  const { path, query, shop, body } = request;
  if (path === "/bakes/sell-outs" && isRead(request)) {
    const days = Number(query.get("days") ?? "7");
    return { status: 200, body: sellOutBoard(shop, days) };
  }
  // The operation `counter_leftovers.discard` (FND-12), as the sheet sends it.
  if (
    path === "/operations/counter_leftovers.discard" &&
    isRecord(body) &&
    isRecord(body.input)
  ) {
    const { inventoryItemId, pieces } = body.input;
    const item = STOCKED.find(
      (candidate) => candidate.inventoryItemId === inventoryItemId,
    );
    if (
      item === undefined ||
      typeof pieces !== "number" ||
      pieces !== shop.counter(item)
    )
      return refused(
        "close_day_changed",
        localText(
          "The counter stock changed since you looked. Nothing was discarded. Look again.",
          "確認した後にカウンターの在庫が変わりました。何も廃棄していません。もう一度確認してください。",
        ),
      );
    shop.changeCounter(item, -pieces);
    return ok({ outcome: { discardedPieces: pieces } });
  }
  return asks(request);
};
