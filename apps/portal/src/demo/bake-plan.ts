import type {
  BakePlan,
  BakePlanPaidOff,
  BakePlanReason,
  BakePlanRow,
  BakePlanSuggestion,
  BakeStockLevelView,
} from "@kiji-kinetics/kitchen-control-api";
import { isRecord } from "@kiji-kinetics/std";

import { isRead, ok, type DemoArea } from "./answers";
import { STOCKED, type DemoItem } from "./catalogue";
import { DAY, HOUR, iso, localDay, MINUTE } from "./clock";
import {
  ACCEPTED_STEPS,
  bakeDay,
  itemMoney,
  levelOn,
  type BakeDay,
} from "./generate/bake-days";
import { bakedByRobot, DECK_OVEN, trayOf, type DemoShop } from "./shop";

/*
 * The bake plan of the demo shop (Plan 106 phase 2), for tomorrow. Its days
 * come from `generate/bake-days.ts`, as the Sell-outs view's do: the pear
 * pastry sells out and must be decided by 16:00 today, the black sesame
 * financier has lots that expire, the hotcake financier is at its limit of
 * six moulds, the matcha financier keeps 5 days, the apple pastry and the
 * houjicha financier show what an accepted step earned, and the financiers
 * fill the deck oven. Accept and Keep change the plan of this tab.
 */

/** 16:00 the day before: the pastry dough is laminated in the evening. */
const DECIDE_BY: Readonly<Record<string, number>> = {
  pastry_pear: -8 * 60,
};
/** The six hotcake moulds. */
const LIMITS: Readonly<Record<string, number>> = { hotcake_financier: 6 };

/** What the rule suggests for the products of the examples. */
const SUGGESTS: Readonly<Record<string, "raise" | "lower" | "price">> = {
  pastry_pear: "raise",
  financier_matcha: "raise",
  financier_black_sesame: "lower",
  hotcake_financier: "price",
};

/** The three hours before the shop opens, with two trays at a time. */
const OVEN_WINDOW = { from: "06:00", to: "09:00" } as const;
const OVEN_MINUTES = 3 * 60 * 2;
const BATCH_PIECES = 12;
const BATCH_MINUTES = 13.2;

/** A product with a recipe workflow whose oven time Pantry cannot read. */
const NO_OVEN_TIME: Readonly<Record<string, string>> = {
  hotcake_financier: "recipe_not_applied",
};

const PAST_WEEKS = 4;

type Context = Readonly<{
  shop: DemoShop;
  /** 00:00 of the sale day of the plan: tomorrow. */
  tomorrow: number;
  date: string;
  weekday: number;
}>;

function contextOf(shop: DemoShop): Context {
  const tomorrow = shop.dayStart + DAY;
  return {
    shop,
    tomorrow,
    date: dateOf(tomorrow),
    weekday: new Date(tomorrow + 12 * HOUR).getDay(),
  };
}

/** The local date of a day; noon keeps it right on a day of 23 hours. */
function dateOf(dayStart: number): string {
  return localDay(dayStart + 12 * HOUR);
}

function clockOf(at: number): string {
  const time = new Date(at);
  return `${String(time.getHours()).padStart(2, "0")}:${String(
    time.getMinutes(),
  ).padStart(2, "0")}`;
}

/** Financiers keep 5 days in their sealed bags; the rest is sold the same day. */
function keepsDays(item: DemoItem): number {
  return item.slug.startsWith("financier_") ? 5 : 1;
}

/** The level fields of Plan 106 on the Bakes board of the demo. */
export function planLevelFields(
  shop: DemoShop,
  item: DemoItem,
): Pick<
  BakeStockLevelView,
  "baseLevelPieces" | "dayLevels" | "decideByMinute" | "limitPieces"
> {
  const context = contextOf(shop);
  const step = ACCEPTED_STEPS.find((candidate) => candidate.slug === item.slug);
  const accepted =
    shop.planDecisions.get(item.inventoryItemId) === "accepted"
      ? suggestionOf(context, item)
      : null;
  const dayLevel =
    accepted?.kind === "level"
      ? { levelPieces: accepted.toPieces, effectiveFrom: accepted.firstDate }
      : step === undefined
        ? null
        : {
            levelPieces: step.toPieces,
            effectiveFrom: dateOf(context.tomorrow - step.weeksAgo * 7 * DAY),
          };
  return {
    baseLevelPieces: item.level ?? trayOf(item),
    dayLevels:
      dayLevel === null
        ? []
        : [{ weekday: context.weekday, previousPieces: null, ...dayLevel }],
    decideByMinute: DECIDE_BY[item.slug] ?? null,
    limitPieces: LIMITS[item.slug] ?? null,
  };
}

/** The same weekday `weeks` weeks before tomorrow. */
function pastDay(context: Context, item: DemoItem, weeks: number) {
  return bakeDay(context.shop, item, context.tomorrow - weeks * 7 * DAY);
}

function pastDayView(
  item: DemoItem,
  day: BakeDay,
): BakePlanRow["pastDays"][number] {
  const soldOutAt = day.soldOutAt === null ? null : clockOf(day.soldOutAt);
  return {
    date: dateOf(day.dayStart),
    soldPieces: day.sold,
    soldOutAt,
    // A 1-day product that sells out in its last hour is on target.
    onTarget:
      keepsDays(item) === 1 && soldOutAt !== null && soldOutAt >= "17:00",
    lostPieces: day.lost,
    wastePieces: day.waste,
    asks: day.asks,
    levelPieces: day.level,
  };
}

type PastDay = BakePlanRow["pastDays"][number];

/** The last same weekdays as one short state, the newest first. */
function stateOf(days: readonly PastDay[], tray: number): BakePlanRow["state"] {
  if (days.length < 3) return { kind: "needs_days", days: days.length };
  const soldOut = days.filter((day) => day.soldOutAt !== null && !day.onTarget);
  const lastAt = soldOut[0]?.soldOutAt;
  if (lastAt != null)
    return { kind: "sold_out", lastAt, days: soldOut.length, of: days.length };
  const target = days.find((day) => day.onTarget)?.soldOutAt;
  if (target != null) return { kind: "on_target", lastAt: target };
  const left = days.filter((day) => day.wastePieces >= tray);
  return left.length === 0
    ? { kind: "steady" }
    : {
        kind: "left_over",
        pieces: Math.max(...left.map((day) => day.wastePieces)),
        days: left.length,
        of: days.length,
      };
}

/** The days that the rule reads: the last 4, since the last accepted step. */
function countedDays(context: Context, item: DemoItem): PastDay[] {
  const step = ACCEPTED_STEPS.find((candidate) => candidate.slug === item.slug);
  const weeks = Math.min(PAST_WEEKS, step?.weeksAgo ?? PAST_WEEKS);
  const days: PastDay[] = [];
  for (let back = 1; back <= weeks; back += 1) {
    const day = pastDay(context, item, back);
    if (day !== null) days.push(pastDayView(item, day));
  }
  return days;
}

function deadlineOf(context: Context, item: DemoItem): BakePlanRow["decideBy"] {
  const minute = DECIDE_BY[item.slug];
  if (minute === undefined) return null;
  const at = context.tomorrow + minute * MINUTE;
  return {
    at: iso(at),
    date: localDay(at),
    time: clockOf(at),
    passed: Date.now() >= at,
  };
}

/** The oven minutes of the financiers at their levels of tomorrow (D10). */
function ovenItems(
  context: Context,
  levelOf: (item: DemoItem) => number,
): BakePlan["ovens"][number]["items"] {
  return STOCKED.filter(
    (item) => item.level !== null && bakedByRobot(item),
  ).map((item) => {
    const pieces = levelOf(item);
    const batches = Math.ceil(pieces / BATCH_PIECES);
    return {
      inventoryItemId: item.inventoryItemId,
      pieces,
      batches,
      minutes: batches * BATCH_MINUTES,
    };
  });
}

function ovenPercent(items: BakePlan["ovens"][number]["items"]): number {
  const minutes = items.reduce((sum, item) => sum + item.minutes, 0);
  return Math.round((minutes / OVEN_MINUTES) * 100);
}

/** The level of tomorrow, after a suggestion that a person accepted. */
function levelOfTomorrow(context: Context, item: DemoItem): number {
  const accepted =
    context.shop.planDecisions.get(item.inventoryItemId) === "accepted"
      ? suggestionOf(context, item)
      : null;
  return accepted?.kind === "level" ? accepted.toPieces : levelOn(item, 0);
}

function soldOutReason(days: readonly PastDay[]): BakePlanReason {
  const soldOut = days.filter((day) => day.soldOutAt !== null && !day.onTarget);
  return {
    kind: "sold_out",
    days: soldOut.length,
    of: days.length,
    times: soldOut.flatMap((day) => day.soldOutAt ?? []).sort(),
    asks: soldOut.reduce((sum, day) => sum + day.asks, 0),
  };
}

/** The suggestion of the examples, before a person accepts or keeps it. */
function suggestionOf(
  context: Context,
  item: DemoItem,
): BakePlanSuggestion | null {
  const kind = SUGGESTS[item.slug];
  if (kind === undefined) return null;
  const days = countedDays(context, item);
  const deadline = deadlineOf(context, item);
  const firstDate =
    deadline?.passed === true
      ? dateOf(context.tomorrow + 7 * DAY)
      : context.date;
  const level = levelOn(item, 0);
  const keeps: BakePlanReason[] =
    keepsDays(item) > 1 ? [{ kind: "keeps", days: keepsDays(item) }] : [];
  if (kind === "price") {
    const toMinor = Math.round((item.priceMinor * 1.05) / 10) * 10;
    return {
      kind: "price",
      action: {
        offerId: item.offerId,
        expectedOfferRevision: 2,
        menuEntryId: item.menuEntryId,
        itemName: item.title,
        currency: "JPY",
        fromMinor: item.priceMinor,
        toMinor,
      },
      firstDate,
      reasons: [
        { kind: "at_limit", limitPieces: LIMITS[item.slug] ?? level },
        soldOutReason(days),
      ],
      reasonText: `${item.item.title}: at its limit of ${level}. Price ${item.priceMinor} → ${toMinor} JPY.`,
    };
  }
  const tray = trayOf(item);
  if (kind === "lower") {
    const left = days.filter((day) => day.wastePieces >= tray);
    const leftover = left.map((day) => day.wastePieces);
    return {
      kind: "level",
      fromPieces: level,
      toPieces: level - tray,
      firstDate,
      lower: null,
      reasons: [
        {
          kind: "left_over",
          days: left.length,
          of: days.length,
          fewest: Math.min(...leftover),
          most: Math.max(...leftover),
        },
        { kind: "no_sell_out" },
        ...keeps,
      ],
      reasonText: `${item.item.title}: level ${level - tray}, not ${level}. Leftovers on ${left.length} of the last ${days.length} days.`,
    };
  }
  const oven: BakePlanReason[] = bakedByRobot(item)
    ? [
        {
          kind: "oven",
          ovenName: DECK_OVEN.name,
          beforePercent: ovenPercent(
            ovenItems(context, (other) => levelOn(other, 0)),
          ),
          afterPercent: ovenPercent(
            ovenItems(context, (other) =>
              other.slug === item.slug ? level + tray : levelOn(other, 0),
            ),
          ),
          window: OVEN_WINDOW,
        },
      ]
    : [];
  return {
    kind: "level",
    fromPieces: level,
    toPieces: level + tray,
    firstDate,
    lower: null,
    reasons: [
      soldOutReason(days),
      { kind: "nothing_left" },
      ...keeps,
      { kind: "curve", curve: keepsDays(item) > 1 ? "shop" : "product" },
      ...oven,
    ],
    reasonText: `${item.item.title}: level ${level + tray}, not ${level}. Sold out on ${
      days.filter((day) => day.soldOutAt !== null).length
    } of the last ${days.length} days.`,
  };
}

/** D7: what an accepted step earned on each later same weekday. */
function paidOffOf(context: Context, item: DemoItem): BakePlanPaidOff[] {
  const step = ACCEPTED_STEPS.find((candidate) => candidate.slug === item.slug);
  if (step === undefined) return [];
  const money = itemMoney(item);
  const margin = money.priceMinor - money.costMinor;
  const days: BakePlanPaidOff["days"][number][] = [];
  for (let back = 1; back <= step.weeksAgo; back += 1) {
    const day = pastDay(context, item, back);
    if (day === null) continue;
    const extra = Math.max(
      0,
      Math.min(day.sold, step.toPieces) - step.fromPieces,
    );
    days.push({
      date: dateOf(day.dayStart),
      soldPieces: day.sold,
      extraPieces: extra,
      gainMinor: extra * margin,
      soldOutAt: day.soldOutAt === null ? null : clockOf(day.soldOutAt),
    });
  }
  const before = pastDay(context, item, step.weeksAgo + 1);
  return [
    {
      stepId: `step_demo_${item.slug}`,
      inventoryItemId: item.inventoryItemId,
      productName: item.title,
      weekday: context.weekday,
      kind: "level",
      fromValue: step.fromPieces,
      toValue: step.toPieces,
      firstDate: dateOf(context.tomorrow - step.weeksAgo * 7 * DAY),
      soldOutBefore:
        before?.soldOutAt == null ? null : clockOf(before.soldOutAt),
      days,
      gainMinor: days.reduce((sum, day) => sum + day.gainMinor, 0),
    },
  ];
}

function rowOf(context: Context, item: DemoItem): BakePlanRow {
  const decision = context.shop.planDecisions.get(item.inventoryItemId);
  const tray = trayOf(item);
  const counted = countedDays(context, item);
  const pastDays: PastDay[] = [];
  for (let back = PAST_WEEKS; back >= 1; back -= 1) {
    const day = pastDay(context, item, back);
    if (day !== null) pastDays.push(pastDayView(item, day));
  }
  const suggestion =
    decision === undefined ? suggestionOf(context, item) : null;
  return {
    inventoryItemId: item.inventoryItemId,
    productName: item.title,
    variantId: item.variantId,
    levelPieces: levelOfTomorrow(context, item),
    trayPieces: tray,
    limitPieces: LIMITS[item.slug] ?? null,
    keepsDays: keepsDays(item),
    state: stateOf(counted, tray),
    pastDays,
    suggestion,
    dismissedUntil:
      decision === "kept" ? dateOf(context.tomorrow + 27 * DAY) : null,
    decideBy: deadlineOf(context, item),
    paidOff: paidOffOf(context, item),
  };
}

/** The lost profit and the waste of the 28 days before today. */
function lastFourWeeks(shop: DemoShop): BakePlan["lastFourWeeks"] {
  let lostProfitMinor = 0;
  let wasteMinor = 0;
  for (const item of STOCKED) {
    const money = itemMoney(item);
    for (let back = 1; back <= 28; back += 1) {
      const day = bakeDay(shop, item, shop.dayStart - back * DAY);
      if (day === null) continue;
      lostProfitMinor += day.lost * (money.priceMinor - money.costMinor);
      wasteMinor += day.waste * money.costMinor;
    }
  }
  return { lostProfitMinor, wasteMinor };
}

function planOf(shop: DemoShop): BakePlan {
  const context = contextOf(shop);
  const rows = STOCKED.filter((item) => item.level !== null).map((item) =>
    rowOf(context, item),
  );
  const steps = rows
    .flatMap((row) => row.paidOff)
    .sort((first, second) => second.firstDate.localeCompare(first.firstDate));
  const items = ovenItems(context, (item) => levelOfTomorrow(context, item));
  return {
    ok: true,
    timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    date: context.date,
    weekday: context.weekday,
    currency: "JPY",
    lastFourWeeks: lastFourWeeks(shop),
    rows,
    paidOff: {
      since: steps.map((step) => step.firstDate).sort()[0] ?? null,
      gainMinor: steps.reduce((sum, step) => sum + step.gainMinor, 0),
      latest: steps.find((step) => step.days.length > 0) ?? null,
    },
    ovens: [
      {
        ovenKey: DECK_OVEN.deviceId,
        ovenName: DECK_OVEN.name,
        window: OVEN_WINDOW,
        percent: ovenPercent(items),
        items,
      },
    ],
    ovenUnknown: STOCKED.flatMap((item) => {
      const reason = NO_OVEN_TIME[item.slug];
      return reason === undefined
        ? []
        : [{ inventoryItemId: item.inventoryItemId, reason }];
    }),
  };
}

/** Accept or Keep a suggestion of the demo's plan. */
function decide(
  shop: DemoShop,
  body: unknown,
  decision: "accepted" | "kept",
): ReturnType<DemoArea> {
  const input = isRecord(body) ? body.input : null;
  if (!isRecord(input) || typeof input.inventoryItemId !== "string")
    return null;
  shop.planDecisions.set(input.inventoryItemId, decision);
  return ok({
    outcome:
      decision === "kept"
        ? { until: dateOf(shop.dayStart + 28 * DAY) }
        : { steps: 1, firstDate: input.firstDate, toPieces: input.toPieces },
  });
}

export const bakePlanArea: DemoArea = (request) => {
  const { path, shop, body } = request;
  if (path === "/bakes/plan" && isRead(request))
    return { status: 200, body: planOf(shop) };
  // The two operations of a suggestion (FND-12), as the page sends them.
  if (path === "/operations/bake_plan.accept")
    return decide(shop, body, "accepted");
  if (path === "/operations/bake_plan.dismiss")
    return decide(shop, body, "kept");
  return null;
};
