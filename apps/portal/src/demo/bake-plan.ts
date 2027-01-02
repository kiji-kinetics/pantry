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

const DECIDE_BY: Readonly<Record<string, number>> = {
  pastry_pear: -8 * 60,
};
const LIMITS: Readonly<Record<string, number>> = { hotcake_financier: 6 };

const SUGGESTS: Readonly<Record<string, "raise" | "lower" | "price">> = {
  pastry_pear: "raise",
  financier_matcha: "raise",
  financier_black_sesame: "lower",
  hotcake_financier: "price",
};

const OVEN_WINDOW = { from: "06:00", to: "09:00" } as const;
const OVEN_MINUTES = 3 * 60 * 2;
const BATCH_PIECES = 12;
const BATCH_MINUTES = 13.2;

const NO_OVEN_TIME: Readonly<Record<string, string>> = {
  hotcake_financier: "recipe_not_applied",
};

const PAST_WEEKS = 4;

type Context = Readonly<{
  shop: DemoShop;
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

function dateOf(dayStart: number): string {
  return localDay(dayStart + 12 * HOUR);
}

function clockOf(at: number): string {
  const time = new Date(at);
  return `${String(time.getHours()).padStart(2, "0")}:${String(
    time.getMinutes(),
  ).padStart(2, "0")}`;
}

function keepsDays(item: DemoItem): number {
  return item.slug.startsWith("financier_") ? 5 : 1;
}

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
    onTarget:
      keepsDays(item) === 1 && soldOutAt !== null && soldOutAt >= "17:00",
    lostPieces: day.lost,
    wastePieces: day.waste,
    asks: day.asks,
    levelPieces: day.level,
  };
}

type PastDay = BakePlanRow["pastDays"][number];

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

function orderedOfTomorrow(
  { shop, date }: Context,
  { inventoryItemId }: DemoItem,
): number {
  return shop.open
    .filter(
      (order) =>
        order.stage !== "finished" && localDay(order.expectedBy) === date,
    )
    .flatMap((order) => order.sale.lines)
    .filter((line) => line.item.inventoryItemId === inventoryItemId)
    .reduce((pieces, line) => pieces + line.quantity, 0);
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
    orderedPieces: orderedOfTomorrow(context, item),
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
  if (path === "/operations/bake_plan.accept")
    return decide(shop, body, "accepted");
  if (path === "/operations/bake_plan.dismiss")
    return decide(shop, body, "kept");
  return null;
};
