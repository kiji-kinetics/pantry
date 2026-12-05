import type { DemoItem } from "../catalogue";
import { DAY, MINUTE } from "../clock";
import { trayOf, type DemoShop } from "../shop";
import { numbers } from "./random";

/*
 * One day of a counted product (Plan 106): the pieces sold, the sell-out, the
 * customers who still asked, the pieces lost after the sell-out and the
 * waste. The Sell-outs view and the bake plan read the same days, so the two
 * agree. The last same weekdays of tomorrow follow the stories below, the
 * examples that the bake plan shows; every other day comes from the seed.
 */

/** Pastries take 8% tax for take-away; the cost is about 30% of the price. */
const TAX = 1.08;
const COST_SHARE = 0.3;

export type ItemMoney = Readonly<{
  priceMinor: number;
  costMinor: number;
  costSource: "recipe" | "shop_average";
}>;

/** The price without tax and the cost of one piece, in whole yen. */
export function itemMoney(item: DemoItem): ItemMoney {
  const priceMinor = Math.round(item.priceMinor / TAX);
  return {
    priceMinor,
    costMinor: Math.round(priceMinor * COST_SHARE),
    // The pies have no recipe cost yet in the demo shop.
    costSource: item.slug.startsWith("pie_") ? "shop_average" : "recipe",
  };
}

/**
 * The steps that the owner accepted on the bake plan (D7): the level of the
 * weekday of tomorrow, from `weeksAgo` weeks before tomorrow.
 */
export const ACCEPTED_STEPS: readonly Readonly<{
  slug: string;
  fromPieces: number;
  toPieces: number;
  weeksAgo: number;
}>[] = [
  { slug: "pastry_apple", fromPieces: 24, toPieces: 36, weeksAgo: 3 },
  { slug: "financier_houjicha", fromPieces: 48, toPieces: 60, weeksAgo: 5 },
];

/** One same weekday: sold, the sell-out time, lost, waste and asks. */
type StoryDay = readonly [
  sold: number,
  soldOut: string | null,
  lost: number,
  waste: number,
  asks: number,
];

/**
 * The last same weekdays of tomorrow, the newest first: index 0 is one week
 * before tomorrow. A product with fewer days was not on sale before them.
 */
const STORIES: Readonly<Record<string, readonly StoryDay[]>> = {
  // It sells out by late morning on each day: the plan raises its level.
  pastry_pear: [
    [24, "11:20", 7, 0, 1],
    [24, "10:55", 8, 0, 3],
    [24, "11:50", 6, 0, 1],
    [24, "10:40", 9, 0, 2],
  ],
  // The step from 24 to 36 three weeks ago: it now sells out near the close.
  pastry_apple: [
    [36, "17:20", 1, 0, 0],
    [36, "17:05", 0, 0, 0],
    [35, null, 0, 1, 0],
    [24, "11:40", 8, 0, 2],
  ],
  // Six moulds, sold out on each day: the plan suggests a price step.
  hotcake_financier: [
    [6, "11:40", 4, 0, 2],
    [6, "12:10", 5, 0, 3],
    [6, "11:05", 3, 0, 1],
    [6, "11:30", 4, 0, 2],
  ],
  // It keeps 5 days, so each sell-out is a reason to bake more.
  financier_matcha: [
    [34, null, 0, 0, 0],
    [36, "16:30", 4, 0, 0],
    [33, null, 0, 0, 0],
    [36, "15:10", 5, 0, 1],
  ],
  // Lots that expire unsold on 3 of 4 days: the plan lowers its level.
  financier_black_sesame: [
    [24, null, 0, 12, 0],
    [22, null, 0, 0, 0],
    [22, null, 0, 14, 0],
    [24, null, 0, 12, 0],
  ],
  financier_coffee: [
    [12, null, 0, 12, 0],
    [23, null, 0, 0, 0],
    [12, null, 0, 12, 0],
    [22, null, 0, 0, 0],
  ],
  // The step from 48 to 60 five weeks ago.
  financier_houjicha: [
    [59, null, 0, 0, 0],
    [56, null, 0, 0, 0],
    [58, null, 0, 0, 0],
    [55, null, 0, 0, 0],
    [57, null, 0, 0, 0],
    [48, "13:40", 9, 0, 2],
  ],
  // On the menu for two weeks only: the plan waits for more days.
  pastry_nectarine: [
    [12, "12:40", 4, 0, 1],
    [12, "13:10", 3, 0, 0],
  ],
};

export type BakeDay = Readonly<{
  dayStart: number;
  /** The level that held on that day. */
  level: number;
  sold: number;
  soldOutAt: number | null;
  backAt: number | null;
  source: "stock" | "mark";
  asks: number;
  lost: number;
  waste: number;
}>;

/** The weeks from `dayStart` to tomorrow, when it is the weekday of tomorrow. */
function weeksBeforeTomorrow(shop: DemoShop, dayStart: number): number | null {
  const days = Math.round((shop.dayStart + DAY - dayStart) / DAY);
  return days > 0 && days % 7 === 0 ? days / 7 : null;
}

/** The level of a product on a day: a weekday level from an accepted step. */
export function levelOn(item: DemoItem, weeksBack: number | null): number {
  const step = ACCEPTED_STEPS.find((candidate) => candidate.slug === item.slug);
  if (step !== undefined)
    return weeksBack !== null && weeksBack <= step.weeksAgo
      ? step.toPieces
      : step.fromPieces;
  return item.level ?? trayOf(item);
}

/** `HH:MM` as minutes from 00:00. */
function minutesOf(clock: string): number {
  const [hour = 0, minute = 0] = clock.split(":").map(Number);
  return hour * 60 + minute;
}

/** One day of a counted product; null when it was not on sale that day. */
export function bakeDay(
  shop: DemoShop,
  item: DemoItem,
  dayStart: number,
): BakeDay | null {
  const weeksBack = weeksBeforeTomorrow(shop, dayStart);
  const level = levelOn(item, weeksBack);
  const story = weeksBack === null ? undefined : STORIES[item.slug];
  if (story !== undefined && weeksBack !== null) {
    const told = story[weeksBack - 1];
    if (told === undefined) return null;
    const [sold, soldOut, lost, waste, asks] = told;
    return {
      dayStart,
      level,
      sold,
      soldOutAt:
        soldOut === null ? null : dayStart + minutesOf(soldOut) * MINUTE,
      backAt: null,
      source: "stock",
      asks,
      lost,
      waste,
    };
  }
  const random = numbers("bake-days", item.slug, dayStart);
  const sold = Math.round(level * (0.7 + random.next() * 0.3));
  const quiet = {
    dayStart,
    level,
    sold,
    soldOutAt: null,
    backAt: null,
    source: "stock",
    asks: 0,
    lost: 0,
    waste: 0,
  } as const;
  // Today has its own sales: the shop's orders of the day. On the weekday of
  // tomorrow, a product with no story sells steadily, as its plan row says.
  if (dayStart >= shop.dayStart) return quiet;
  if (weeksBack === null && random.chance(item.weight / 30)) {
    const at = dayStart + (10 * 60 + random.whole(0, 10) * 30) * MINUTE;
    const asks = random.whole(0, 4);
    return {
      ...quiet,
      soldOutAt: at,
      backAt: random.chance(0.4) ? at + random.whole(2, 4) * 30 * MINUTE : null,
      source: random.chance(0.7) ? "stock" : "mark",
      asks,
      lost: Math.max(asks, random.whole(2, Math.ceil(level / 4))),
    };
  }
  return random.chance(0.4)
    ? {
        ...quiet,
        waste: random.whole(1, Math.max(1, Math.floor(trayOf(item) / 2))),
      }
    : quiet;
}
