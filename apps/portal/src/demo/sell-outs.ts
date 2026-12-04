import type {
  SellOutBoard,
  SellOutBoardProduct,
} from "@kiji-kinetics/kitchen-control-api";
import { isRecord } from "@kiji-kinetics/std";

import { isRead, ok, refused, type DemoArea } from "./answers";
import { STOCKED, type DemoItem } from "./catalogue";
import { DAY, iso, localDay, MINUTE } from "./clock";
import { localText } from "./language";
import { trayOf, type DemoShop } from "./shop";
import { numbers } from "./generate/random";

/*
 * Plan 106 in the demo shop: the sell-outs of the last 7 days on the Bakes
 * page, the asks on the Register's sold-out keys, and Close the day.
 */

/** Pastries take 8% tax for take-away; the cost is about 30% of the price. */
const TAX = 1.08;
const COST_SHARE = 0.3;

function sellOutRow(
  shop: DemoShop,
  item: DemoItem,
  days: number,
): SellOutBoardProduct | null {
  const random = numbers("sell-outs", item.slug, shop.dayStart);
  const sellOuts: SellOutBoardProduct["sellOuts"][number][] = [];
  let soldPieces = 0;
  let asks = 0;
  let lostPieces = 0;
  let wastePieces = 0;
  for (let back = days - 1; back >= 0; back -= 1) {
    const dayStart = shop.dayStart - back * DAY;
    const level = item.level ?? trayOf(item);
    soldPieces += Math.round(level * (0.7 + random.next() * 0.3));
    if (back > 0 && random.chance(item.weight / 30)) {
      const at = dayStart + (10 * 60 + random.whole(0, 10) * 30) * MINUTE;
      const backAt = random.chance(0.4)
        ? at + random.whole(2, 4) * 30 * MINUTE
        : null;
      const dayAsks = random.whole(0, 4);
      sellOuts.push({
        localDate: localDay(dayStart),
        at: iso(at),
        backAt: backAt === null ? null : iso(backAt),
        source: random.chance(0.7) ? "stock" : "mark",
      });
      asks += dayAsks;
      lostPieces += Math.max(dayAsks, random.whole(2, Math.ceil(level / 4)));
    } else if (back > 0 && random.chance(0.4))
      wastePieces += random.whole(1, Math.max(1, Math.floor(trayOf(item) / 2)));
  }
  asks += shop.sellOutAsks.get(item.variantId)?.length ?? 0;
  if (sellOuts.length === 0 && asks === 0 && wastePieces === 0) return null;
  const priceMinor = Math.round(item.priceMinor / TAX);
  const costMinor = Math.round(priceMinor * COST_SHARE);
  return {
    variantId: item.variantId,
    productId: item.productId,
    title: item.title,
    inventoryItemId: item.inventoryItemId,
    soldPieces,
    sellOuts,
    asks,
    lostPieces: Math.max(lostPieces, asks),
    wastePieces,
    money: {
      priceMinor,
      costMinor,
      // The pies have no recipe cost yet in the demo shop.
      costSource: item.slug.startsWith("pie_") ? "shop_average" : "recipe",
      lostProfitMinor: Math.max(lostPieces, asks) * (priceMinor - costMinor),
      wasteMinor: wastePieces * costMinor,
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

/** The asks of today for one variant, as the Register's popover reads them. */
function asks(request: Parameters<DemoArea>[0]): ReturnType<DemoArea> {
  const { path, shop, body } = request;
  const match =
    /^\/commerce\/sold-out\/([^/]+)\/asks(?:\/([^/]+)\/withdraw)?$/u.exec(path);
  if (match === null) return null;
  const variantId = decodeURIComponent(match[1] ?? "");
  const today = shop.sellOutAsks.get(variantId) ?? [];
  if (isRead(request)) return ok({ asksToday: today.length });
  const withdrawn = match[2];
  if (withdrawn !== undefined) {
    if (!today.includes(withdrawn))
      return refused(
        "sell_out_ask_unknown",
        localText("This ask is gone.", "この記録はありません。"),
        404,
      );
    const left = today.filter((askId) => askId !== withdrawn);
    shop.sellOutAsks.set(variantId, left);
    return ok({ asksToday: left.length });
  }
  const askId = isRecord(body) ? body.askId : undefined;
  if (typeof askId !== "string") return null;
  const recorded = today.includes(askId) ? today : [...today, askId];
  shop.sellOutAsks.set(variantId, recorded);
  return ok({ asksToday: recorded.length });
}

export const sellOutsArea: DemoArea = (request) => {
  const { path, query, shop, body } = request;
  if (path === "/bakes/sell-outs" && isRead(request)) {
    const days = Number(query.get("days") ?? "7");
    return { status: 200, body: sellOutBoard(shop, days) };
  }
  if (path === "/bakes/close-day" && isRecord(body)) {
    const item = STOCKED.find(
      (candidate) => candidate.inventoryItemId === body.inventoryItemId,
    );
    if (item === undefined || body.pieces !== shop.counter(item))
      return refused(
        "close_day_changed",
        localText(
          "The counter stock changed since you looked. Nothing was discarded. Look again.",
          "確認した後にカウンターの在庫が変わりました。何も廃棄していません。もう一度確認してください。",
        ),
      );
    shop.changeCounter(item, -body.pieces);
    return ok({
      inventoryItemId: item.inventoryItemId,
      discarded: body.pieces,
    });
  }
  return asks(request);
};
