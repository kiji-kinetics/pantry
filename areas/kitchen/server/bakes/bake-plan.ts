// The bake plan (Plan 106 phase 2): for the next sale day, a better counter
// level for each product with a level, with its reasons, from the last 4 same
// weekdays. It is the newsvendor rule in its simplest form: one more piece
// pays when the chance to sell it is higher than its cost share. The rule
// reads the engine's sell-out report, Costs & margins, the lots (shelf life),
// the shop hours (the close), the accepted steps and the dismissals, and the
// oven of each product with a recipe workflow (phase 3). It writes nothing;
// Accept and Dismiss are `plan-commands.ts`.
import type {
  CommerceOrderCurveV1,
  CommerceSellOutDayV1,
  CommerceSellOutReportV1,
} from "@kiji-kinetics/commerce-client";
import type { CommerceStockSnapshot } from "@kiji-kinetics/commerce-client";
import { commerceCanonicalResourceId } from "@kiji-kinetics/area-commerce-contract/server/resource-ids";
import { CAFE_MENU_ID } from "@kiji-kinetics/area-cafe-contract/server/menu-publication";
import {
  localClock,
  localDate,
  localMidnight,
  shiftDate,
} from "@kiji-kinetics/area-cafe-contract/server/shop-clock";
import {
  shopHoursOn,
  type ShopHours,
} from "@kiji-kinetics/contract-schema/shop-hours";
import type { Variant } from "@kiji-kinetics/type-utils";
import type {
  BakePlan,
  BakePlanOvenLoad,
  BakePlanPaidOff,
  BakePlanReason,
  BakePlanRow,
  BakePlanSuggestion,
} from "@kiji-kinetics/kitchen-control-api";
import { lostPiecesOf, type Money } from "./sell-outs";
import {
  levelOnDate,
  weekdayOf,
  type BakePlanDismissal,
  type BakePlanStep,
} from "./plan-records";
import type { BakeStockLevel } from "./records";
import { moveOvenTime, ovenFit, type OvenProfile } from "./oven-time";

/** The same weekdays that the rule reads, and the fewest with sales. */
const PAST_WEEKS = 4;
const FEWEST_DAYS = 3;
/** D6: the product's own curve needs 2 days with no sell-out and 20 pieces. */
const PRODUCT_CURVE_DAYS = 2;
const PRODUCT_CURVE_PIECES = 20;
/** D9: a 1-day product that sells out in the last hour is on target. */
const ON_TARGET_MINUTES = 60;
/** A dismissed suggestion comes back after 4 more weeks of data. */
const DISMISS_DAYS = 28;
/** One price step of D12, in percent. */
const PRICE_STEP_PERCENT = 5;
/** D10 without shop hours: the oven window of the mock. */
const DEFAULT_OVEN_WINDOW = { fromMinute: 6 * 60, toMinute: 9 * 60 };
const OVEN_WINDOW_MINUTES = 3 * 60;

const WEEKDAYS = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
];

export type BakePlanInput = Readonly<{
  now: number;
  timeZone: string;
  merchantId: string;
  report: CommerceSellOutReportV1;
  levels: readonly BakeStockLevel[];
  money: Money | null;
  snapshot: CommerceStockSnapshot | null;
  hours: ShopHours | null;
  steps: readonly BakePlanStep[];
  dismissals: readonly BakePlanDismissal[];
  ovens: Readonly<{
    profiles: readonly OvenProfile[];
    unknown: readonly Readonly<{ inventoryItemId: string; reason: string }>[];
  }> | null;
}>;

type ItemDays = Readonly<{
  variantId: string;
  productId: string;
  days: ReadonlyMap<string, CommerceSellOutDayV1>;
}>;

/** The bake plan of tomorrow, in the shop's time zone. */
export function bakePlanOf(input: BakePlanInput): BakePlan {
  const { now, timeZone } = input;
  const today = localDate(now, timeZone);
  const date = shiftDate(today, 1);
  const weekday = weekdayOf(date);
  const items = itemDaysOf(input.report, input.merchantId);
  const keeps = keepsDaysOf(input.snapshot, input.merchantId, now);
  const prices = priceActionsOf(input.snapshot);
  const window = ovenWindow(input.hours, date);
  const levelsOnDate = input.levels.map((level) => ({
    inventoryItemId: level.inventoryItemId,
    pieces: levelOnDate(level.baseLevelPieces, level.dayLevels, date),
  }));
  const loads =
    input.ovens === null
      ? []
      : ovenFit({
          profiles: input.ovens.profiles,
          levels: levelsOnDate,
          windowMinutes: OVEN_WINDOW_MINUTES,
        });
  const rows: BakePlanRow[] = [];
  for (const level of input.levels) {
    const item = items.get(level.inventoryItemId) ?? null;
    rows.push(
      rowOf(input, {
        level,
        item,
        items,
        today,
        date,
        weekday,
        keepsDays: keeps.get(level.inventoryItemId) ?? 1,
        price: item === null ? null : (prices.get(item.variantId) ?? null),
        loads,
        window,
        levelsOnDate,
      }),
    );
  }
  const paidOff = rows
    .flatMap((row) => row.paidOff)
    .toSorted((first, second) =>
      second.firstDate.localeCompare(first.firstDate),
    );
  return {
    ok: true,
    timeZone,
    date,
    weekday,
    currency: input.money?.currency ?? null,
    lastFourWeeks: lastFourWeeksOf(input, items, today),
    rows,
    paidOff: {
      since:
        paidOff.length === 0
          ? null
          : (paidOff
              .map((step) => step.firstDate)
              .toSorted()
              .at(0) ?? null),
      gainMinor: paidOff.reduce((sum, step) => sum + step.gainMinor, 0),
      latest: paidOff.find((step) => step.days.length > 0) ?? null,
    },
    ovens: loads.map((load) => ovenLoadView(load, window)),
    ovenUnknown: (input.ovens?.unknown ?? []).map((unknown) => ({
      inventoryItemId: unknown.inventoryItemId,
      reason: unknown.reason,
    })),
  };
}

type RowContext = Readonly<{
  level: BakeStockLevel;
  item: ItemDays | null;
  items: ReadonlyMap<string, ItemDays>;
  today: string;
  date: string;
  weekday: number;
  keepsDays: number;
  price: PriceAction | null;
  loads: ReturnType<typeof ovenFit>;
  window: OvenWindow;
  levelsOnDate: readonly Readonly<{
    inventoryItemId: string;
    pieces: number;
  }>[];
}>;

function rowOf(input: BakePlanInput, context: RowContext): BakePlanRow {
  const { level, item, date, weekday, today } = context;
  const tray = level.piecesPerGroup;
  const levelPieces = levelOnDate(level.baseLevelPieces, level.dayLevels, date);
  const decideBy = decideByOf(level, date, input);
  const firstDate =
    decideBy !== null && decideBy.passed ? shiftDate(date, 7) : date;
  // The days since the last change of the level count; older days show
  // what the old level did, and the rule waits for the new one. A price step
  // whose new price holds changes the price of every weekday, so the rule
  // also waits for days at the new price (D12).
  const lastStep = input.steps
    .filter(
      (step) =>
        step.inventoryItemId === level.inventoryItemId &&
        (step.kind === "level"
          ? step.weekday === weekday
          : context.price?.priceMinor === step.toValue),
    )
    .at(-1);
  const pastDates = Array.from({ length: PAST_WEEKS }, (_, index) =>
    shiftDate(date, -7 * (index + 1)),
  );
  const curve = curveOf(input.report, item, weekday);
  const pastDays = pastDates
    .map((pastDate) => pastDayOf(input, item, level, pastDate, curve, context))
    .filter((day) => day !== null);
  const counted = pastDays.filter(
    (day) =>
      day.soldPieces > 0 &&
      (lastStep === undefined || day.date >= lastStep.firstDate),
  );
  const dismissal = input.dismissals.find(
    (candidate) =>
      candidate.inventoryItemId === level.inventoryItemId &&
      candidate.weekday === weekday,
  );
  const dismissedUntil =
    dismissal === undefined
      ? null
      : shiftDate(dismissal.dismissedDate, DISMISS_DAYS);
  const priced =
    item === null ? null : (input.money?.products.get(item.productId) ?? null);
  const base = {
    inventoryItemId: level.inventoryItemId,
    productName: level.productName,
    variantId: item?.variantId ?? null,
    levelPieces,
    trayPieces: tray,
    limitPieces: level.limitPieces,
    keepsDays: context.keepsDays,
    pastDays: pastDays.toReversed(),
    dismissedUntil:
      dismissedUntil !== null && today < dismissedUntil ? dismissedUntil : null,
    decideBy,
    paidOff: paidOffOf(input, level, item, context),
  };
  if (counted.length < FEWEST_DAYS)
    return {
      ...base,
      state: { kind: "needs_days", days: counted.length },
      suggestion: null,
    };
  const state = stateOf(counted, tray);
  if (priced === null || priced.priceMinor <= 0)
    return { ...base, state: { kind: "needs_cost" }, suggestion: null };
  const suggestion =
    base.dismissedUntil !== null
      ? null
      : suggestionOf({
          input,
          context,
          counted,
          levelPieces,
          firstDate,
          costShare: Math.min(1, priced.costMinor / priced.priceMinor),
          curve: curve.kind,
        });
  return { ...base, state, suggestion };
}

type PastDay = BakePlanRow["pastDays"][number];

type Curve = Readonly<{
  kind: "product" | "shop";
  report: Pick<CommerceSellOutReportV1, "orderCurves" | "timeZone">;
}>;

/**
 * D6: the product's own curve when it sold on enough days with no sell-out,
 * else the shop's curve of all orders.
 */
function curveOf(
  report: CommerceSellOutReportV1,
  item: ItemDays | null,
  weekday: number,
): Curve {
  const own = report.productCurves?.find(
    (candidate) =>
      candidate.variantId === item?.variantId && candidate.weekday === weekday,
  );
  if (
    own !== undefined &&
    own.days >= PRODUCT_CURVE_DAYS &&
    own.soldPieces >= PRODUCT_CURVE_PIECES
  ) {
    const curve: CommerceOrderCurveV1 = {
      weekday,
      days: own.days,
      halfHourOrders: own.halfHourPieces,
    };
    return {
      kind: "product",
      report: { orderCurves: [curve], timeZone: report.timeZone },
    };
  }
  return { kind: "shop", report };
}

function pastDayOf(
  input: BakePlanInput,
  item: ItemDays | null,
  level: BakeStockLevel,
  date: string,
  curve: Curve,
  context: RowContext,
): PastDay | null {
  if (date < input.report.start.slice(0, 10)) return null;
  const day = item?.days.get(date);
  const levelPieces = levelOnDate(level.baseLevelPieces, level.dayLevels, date);
  if (day === undefined)
    return {
      date,
      soldPieces: 0,
      soldOutAt: null,
      onTarget: false,
      lostPieces: 0,
      wastePieces: 0,
      asks: 0,
      levelPieces,
    };
  const first = day.soldOut[0];
  const soldOutAt =
    first === undefined ? null : clockOf(Date.parse(first.at), input.timeZone);
  const close = input.hours === null ? null : shopHoursOn(input.hours, date);
  const onTarget =
    soldOutAt !== null &&
    context.keepsDays === 1 &&
    close !== null &&
    !close.closed &&
    minuteOf(soldOutAt) >= close.closesAtMinute - ON_TARGET_MINUTES;
  return {
    date,
    soldPieces: day.soldPieces,
    soldOutAt,
    onTarget,
    lostPieces: lostPiecesOf(day, curve.report, false, input.now),
    wastePieces: day.wastePieces,
    asks: day.asks,
    levelPieces,
  };
}

function stateOf(days: readonly PastDay[], tray: number): BakePlanRow["state"] {
  const soldOut = days.filter((day) => day.soldOutAt !== null && !day.onTarget);
  const latest = soldOut[0];
  if (latest?.soldOutAt != null)
    return {
      kind: "sold_out",
      lastAt: latest.soldOutAt,
      days: soldOut.length,
      of: days.length,
    };
  const onTarget = days.find((day) => day.onTarget && day.soldOutAt !== null);
  if (onTarget?.soldOutAt != null)
    return { kind: "on_target", lastAt: onTarget.soldOutAt };
  const left = days.filter((day) => day.wastePieces >= tray);
  if (left.length > 0)
    return {
      kind: "left_over",
      pieces: Math.max(...left.map((day) => day.wastePieces)),
      days: left.length,
      of: days.length,
    };
  return { kind: "steady" };
}

function suggestionOf(
  args: Readonly<{
    input: BakePlanInput;
    context: RowContext;
    counted: readonly PastDay[];
    levelPieces: number;
    firstDate: string;
    costShare: number;
    curve: Curve["kind"];
  }>,
): BakePlanSuggestion | null {
  const { context, counted, levelPieces, costShare } = args;
  const { level, keepsDays } = context;
  const tray = level.piecesPerGroup;
  const n = counted.length;
  const soldOut = counted.filter(
    (day) => day.soldOutAt !== null && !day.onTarget,
  );
  const left = counted.filter((day) => day.wastePieces >= tray);
  const maxStep = Math.max(tray, Math.floor((0.2 * levelPieces) / tray) * tray);
  const curveReason: BakePlanReason = { kind: "curve", curve: args.curve };
  const keepsReason: BakePlanReason[] =
    keepsDays >= 2 ? [{ kind: "keeps", days: keepsDays }] : [];
  // Raise: a 1-day product sold out on more than its cost share of the days;
  // a product that keeps aims at no sell-out. Nothing was left on those days.
  const raise =
    soldOut.length > 0 &&
    (keepsDays >= 2 || soldOut.length / n > costShare) &&
    soldOut.every((day) => day.wastePieces < tray);
  if (raise) {
    const step = Math.min(
      maxStep,
      Math.max(
        tray,
        Math.ceil(median(soldOut.map((day) => day.lostPieces)) / tray) * tray,
      ),
    );
    const soldOutReason: BakePlanReason = {
      kind: "sold_out",
      days: soldOut.length,
      of: n,
      times: soldOut
        .map((day) => day.soldOutAt)
        .filter((time) => time !== null)
        .toSorted(),
      asks: soldOut.reduce((sum, day) => sum + day.asks, 0),
    };
    const limit = level.limitPieces;
    const atLimit = limit !== null && levelPieces >= limit;
    let toPieces = Math.min(
      levelPieces + step,
      limit ?? Number.MAX_SAFE_INTEGER,
    );
    let oven: BakePlanReason[] = [];
    let lower: Variant<BakePlanSuggestion, "level">["lower"] = null;
    let ovenFull = false;
    if (!atLimit) {
      const moved = ovenMove(args.input, context, levelPieces, toPieces);
      if (moved !== null) {
        oven = [moved.reason];
        lower = moved.lower;
        ovenFull = !moved.fits;
      }
    }
    if (atLimit || ovenFull) {
      // D12: a product that cannot grow and sells out on every day gets a
      // price step instead of a larger level.
      if (soldOut.length < n || context.price === null) return null;
      const toMinor = priceStepOf(context.price.priceMinor);
      const reasons: BakePlanReason[] = [
        ...(atLimit && limit !== null
          ? [{ kind: "at_limit", limitPieces: limit } as const]
          : oven),
        soldOutReason,
      ];
      return {
        kind: "price",
        action: {
          offerId: context.price.offerId,
          expectedOfferRevision: context.price.expectedOfferRevision,
          menuEntryId: context.price.menuEntryId,
          itemName: context.price.itemName,
          currency: context.price.currency,
          fromMinor: context.price.priceMinor,
          toMinor,
        },
        firstDate: args.firstDate,
        reasons,
        reasonText: priceText(level, context, soldOutReason, toMinor, limit),
      };
    }
    if (toPieces <= levelPieces) return null;
    toPieces = Math.max(toPieces, tray);
    const reasons: BakePlanReason[] = [
      soldOutReason,
      { kind: "nothing_left" },
      ...keepsReason,
      curveReason,
      ...oven,
    ];
    return {
      kind: "level",
      fromPieces: levelOnDate(
        level.baseLevelPieces,
        level.dayLevels,
        args.firstDate,
      ),
      toPieces,
      firstDate: args.firstDate,
      lower,
      reasons,
      reasonText: levelText(context, levelPieces, toPieces, reasons, lower),
    };
  }
  // Lower: a tray or more was left on more than 1 - c of the days, and the
  // product never sold out before its target.
  const neverSoldOut = counted.every(
    (day) => day.soldOutAt === null || day.onTarget,
  );
  if (neverSoldOut && left.length / n > 1 - costShare) {
    const step = Math.min(
      maxStep,
      Math.max(
        tray,
        Math.floor(median(left.map((day) => day.wastePieces)) / tray) * tray,
      ),
    );
    const toPieces = Math.max(tray, levelPieces - step);
    if (toPieces >= levelPieces) return null;
    const leftover = left.map((day) => day.wastePieces);
    const reasons: BakePlanReason[] = [
      {
        kind: "left_over",
        days: left.length,
        of: n,
        fewest: Math.min(...leftover),
        most: Math.max(...leftover),
      },
      { kind: "no_sell_out" },
      ...keepsReason,
    ];
    return {
      kind: "level",
      fromPieces: levelOnDate(
        level.baseLevelPieces,
        level.dayLevels,
        args.firstDate,
      ),
      toPieces,
      firstDate: args.firstDate,
      lower: null,
      reasons,
      reasonText: levelText(context, levelPieces, toPieces, reasons, null),
    };
  }
  return null;
}

/**
 * D10: whether a raise fits the oven of the product, and which product with
 * leftovers on the same oven gives oven time when it does not. Null when the
 * product has no oven profile.
 */
function ovenMove(
  input: BakePlanInput,
  context: RowContext,
  fromPieces: number,
  toPieces: number,
): Readonly<{
  fits: boolean;
  reason: BakePlanReason;
  lower: Variant<BakePlanSuggestion, "level">["lower"];
}> | null {
  if (input.ovens === null) return null;
  const profile = input.ovens.profiles.find(
    (candidate) => candidate.inventoryItemId === context.level.inventoryItemId,
  );
  if (profile === undefined) return null;
  const load = context.loads.find(
    (candidate) => candidate.ovenKey === profile.ovenKey,
  );
  if (load === undefined) return null;
  // The products of the same oven that left a tray or more on their last
  // same weekday give their time first.
  const leftovers = input.levels
    .filter((level) => level.inventoryItemId !== context.level.inventoryItemId)
    .filter((level) => {
      const row = context.levelsOnDate.find(
        (candidate) => candidate.inventoryItemId === level.inventoryItemId,
      );
      return (
        row !== undefined &&
        leftOnLastWeekday(level, context) >= level.piecesPerGroup
      );
    })
    .map((level) => ({
      inventoryItemId: level.inventoryItemId,
      levelPieces: levelOnDate(
        level.baseLevelPieces,
        level.dayLevels,
        context.date,
      ),
      trayPieces: level.piecesPerGroup,
    }));
  const moved = moveOvenTime({
    load,
    raise: {
      inventoryItemId: context.level.inventoryItemId,
      fromPieces,
      toPieces,
    },
    leftovers,
    profiles: input.ovens.profiles,
  });
  const reason: BakePlanReason = {
    kind: "oven",
    ovenName: load.ovenName,
    beforePercent: moved.before,
    afterPercent: moved.after,
    window: {
      from: clockText(context.window.fromMinute),
      to: clockText(context.window.toMinute),
    },
  };
  if (!moved.fits) return { fits: false, reason, lower: null };
  if (!("lower" in moved)) return { fits: true, reason, lower: null };
  const lowered = input.levels.find(
    (level) => level.inventoryItemId === moved.lower.inventoryItemId,
  );
  return {
    fits: true,
    reason,
    lower:
      lowered === undefined
        ? null
        : {
            inventoryItemId: lowered.inventoryItemId,
            productName: lowered.productName,
            fromPieces: moved.lower.fromPieces,
            toPieces: moved.lower.toPieces,
          },
  };
}

/** The waste of a product on the last same weekday, in pieces. */
function leftOnLastWeekday(level: BakeStockLevel, context: RowContext): number {
  const day = context.items
    .get(level.inventoryItemId)
    ?.days.get(shiftDate(context.date, -7));
  return day?.wastePieces ?? 0;
}

/** The deadline of a level on its sale date (D8). */
function decideByOf(
  level: BakeStockLevel,
  date: string,
  input: BakePlanInput,
): BakePlanRow["decideBy"] {
  if (level.decideByMinute === null) return null;
  const at =
    localMidnight(date, input.timeZone) + level.decideByMinute * 60_000;
  const clock = localClock(at, input.timeZone);
  return {
    at: new Date(at).toISOString(),
    date: clock.date,
    time: clockOf(at, input.timeZone),
    passed: input.now >= at,
  };
}

/**
 * D7: what each accepted step of the product earned on the later same
 * weekdays: the pieces sold above the old level times the margin of one
 * piece; for a price step, every piece sold times the price difference, once
 * the new price holds.
 */
function paidOffOf(
  input: BakePlanInput,
  level: BakeStockLevel,
  item: ItemDays | null,
  context: RowContext,
): BakePlanPaidOff[] {
  const steps = input.steps.filter(
    (step) => step.inventoryItemId === level.inventoryItemId,
  );
  if (steps.length === 0 || item === null) return [];
  const priced = input.money?.products.get(item.productId) ?? null;
  const margin =
    priced === null ? null : Math.max(0, priced.priceMinor - priced.costMinor);
  return steps.toReversed().map((step) => {
    const priceHolds =
      step.kind === "price" && context.price?.priceMinor === step.toValue;
    const days = [...item.days.values()]
      .filter(
        (day) =>
          day.localDate >= step.firstDate &&
          day.localDate < context.today &&
          weekdayOf(day.localDate) === step.weekday &&
          (step.kind === "level" || priceHolds),
      )
      .toSorted((first, second) =>
        second.localDate.localeCompare(first.localDate),
      )
      .map((day) => {
        const extraPieces =
          step.kind === "level"
            ? Math.max(
                0,
                Math.min(day.soldPieces, step.toValue) - step.fromValue,
              )
            : day.soldPieces;
        const gainMinor =
          step.kind === "level"
            ? extraPieces * (step.marginMinor ?? margin ?? 0)
            : extraPieces * Math.max(0, step.toValue - step.fromValue);
        const first = day.soldOut[0];
        return {
          date: day.localDate,
          soldPieces: day.soldPieces,
          extraPieces,
          gainMinor,
          soldOutAt:
            first === undefined
              ? null
              : clockOf(Date.parse(first.at), input.timeZone),
        };
      });
    const before = item.days.get(shiftDate(step.firstDate, -7))?.soldOut[0];
    return {
      stepId: step.stepId,
      inventoryItemId: step.inventoryItemId,
      productName: step.productName,
      weekday: step.weekday,
      kind: step.kind,
      fromValue: step.fromValue,
      toValue: step.toValue,
      firstDate: step.firstDate,
      soldOutBefore:
        before === undefined
          ? null
          : clockOf(Date.parse(before.at), input.timeZone),
      days,
      gainMinor: days.reduce((sum, day) => sum + day.gainMinor, 0),
    };
  });
}

/**
 * The lost margin and the waste of the last 28 days, every product. A day's
 * lost pieces come from the same curve as the rows (D6), so the line agrees
 * with the rows below it.
 */
function lastFourWeeksOf(
  input: BakePlanInput,
  items: ReadonlyMap<string, ItemDays>,
  today: string,
): BakePlan["lastFourWeeks"] {
  if (input.money === null) return { lostProfitMinor: null, wasteMinor: null };
  const start = shiftDate(today, -28);
  let lostProfitMinor = 0;
  let wasteMinor = 0;
  for (const item of items.values()) {
    const priced = input.money.products.get(item.productId);
    if (priced === undefined) continue;
    for (const day of item.days.values()) {
      if (day.localDate < start || day.localDate >= today) continue;
      const curve = curveOf(input.report, item, weekdayOf(day.localDate));
      lostProfitMinor +=
        lostPiecesOf(day, curve.report, false, input.now) *
        Math.max(0, priced.priceMinor - priced.costMinor);
      wasteMinor += day.wastePieces * priced.costMinor;
    }
  }
  return { lostProfitMinor, wasteMinor };
}

/**
 * The days of each counted item of the report, by its canonical id. An item
 * sold as several variants keeps the variant that sold the most.
 */
function itemDaysOf(
  report: CommerceSellOutReportV1,
  merchantId: string,
): ReadonlyMap<string, ItemDays> {
  const byVariant = new Map<string, CommerceSellOutDayV1[]>();
  for (const day of report.days)
    if (day.inventoryItemId !== null)
      byVariant.set(day.variantId, [
        ...(byVariant.get(day.variantId) ?? []),
        day,
      ]);
  const items = new Map<string, ItemDays & { sold: number }>();
  for (const [variantId, days] of byVariant) {
    const first = days[0];
    if (first?.inventoryItemId == null) continue;
    const id = commerceCanonicalResourceId(merchantId, first.inventoryItemId);
    const sold = days.reduce((sum, day) => sum + day.soldPieces, 0);
    const known = items.get(id);
    if (known !== undefined && known.sold >= sold) continue;
    items.set(id, {
      variantId,
      productId: first.productId,
      days: new Map(days.map((day) => [day.localDate, day])),
      sold,
    });
  }
  return items;
}

/**
 * D9: the days that a lot of each item keeps: the middle value of expiry
 * minus receipt of its lots of the last 8 weeks. An item without such a lot
 * keeps 1 day.
 */
function keepsDaysOf(
  snapshot: CommerceStockSnapshot | null,
  merchantId: string,
  now: number,
): ReadonlyMap<string, number> {
  const spans = new Map<string, number[]>();
  for (const lot of snapshot?.lots ?? []) {
    if (lot.expiry.kind !== "expires") continue;
    const received = Date.parse(lot.occurredAt);
    if (!(received >= now - 56 * 86_400_000)) continue;
    const days = Math.round(
      (Date.parse(lot.expiry.expiresAt) - received) / 86_400_000,
    );
    const id = commerceCanonicalResourceId(merchantId, lot.inventoryItemId);
    spans.set(id, [...(spans.get(id) ?? []), Math.max(1, days)]);
  }
  return new Map(
    [...spans].map(([id, days]) => [id, Math.max(1, Math.round(median(days)))]),
  );
}

type PriceAction = Readonly<{
  offerId: string;
  expectedOfferRevision: number;
  menuEntryId: string;
  itemName: string;
  currency: string;
  priceMinor: number;
}>;

/**
 * The listed price of each variant on the published café menu, as the
 * Commerce price action names it (D12). A variant with a deal gets no price
 * step: the deal is the owner's own price decision.
 */
function priceActionsOf(
  snapshot: CommerceStockSnapshot | null,
): ReadonlyMap<string, PriceAction> {
  const prices = new Map<string, PriceAction>();
  if (snapshot === null) return prices;
  const menu = snapshot.foodService.resources.menus.find(
    (candidate) =>
      candidate.menuId === CAFE_MENU_ID &&
      candidate.lifecycle.state === "published",
  );
  for (const entry of menu?.entries ?? []) {
    if (entry.lifecycle !== "active") continue;
    const offer = snapshot.commerce.resources.offers.find(
      (candidate) => candidate.id === entry.offerId,
    );
    if (
      offer === undefined ||
      offer.lifecycle.state !== "listed" ||
      (offer.compareAtPrice !== null &&
        offer.compareAtPrice.amountMinor > offer.price.amountMinor)
    )
      continue;
    const variant = snapshot.commerce.resources.variants.find(
      (candidate) => candidate.id === offer.variantId,
    );
    const product = snapshot.commerce.resources.products.find(
      (candidate) => candidate.id === variant?.productId,
    );
    prices.set(offer.variantId, {
      offerId: offer.id,
      expectedOfferRevision: offer.revision,
      menuEntryId: entry.menuEntryId,
      itemName: (product?.title ?? entry.menuEntryId).slice(0, 280),
      currency: offer.price.currency,
      priceMinor: offer.price.amountMinor,
    });
  }
  return prices;
}

/** D12: 5% more, rounded to 10 minor units (¥10), and at least 10 more. */
function priceStepOf(priceMinor: number): number {
  const stepped =
    Math.round((priceMinor * (100 + PRICE_STEP_PERCENT)) / 100 / 10) * 10;
  return Math.max(stepped, priceMinor + 10);
}

type OvenWindow = Readonly<{ fromMinute: number; toMinute: number }>;

/** D10: the 3 hours before the shop opens on the sale date, or 06:00–09:00. */
function ovenWindow(hours: ShopHours | null, date: string): OvenWindow {
  const day = hours === null ? null : shopHoursOn(hours, date);
  if (day === null || day.closed) return DEFAULT_OVEN_WINDOW;
  const toMinute = day.opensAtMinute;
  return {
    fromMinute: Math.max(0, toMinute - OVEN_WINDOW_MINUTES),
    toMinute,
  };
}

function ovenLoadView(
  load: ReturnType<typeof ovenFit>[number],
  window: OvenWindow,
): BakePlanOvenLoad {
  return {
    ovenKey: load.ovenKey,
    ovenName: load.ovenName,
    window: {
      from: clockText(window.fromMinute),
      to: clockText(window.toMinute),
    },
    percent: load.percent,
    items: load.items.map((item) => ({ ...item })),
  };
}

function levelText(
  context: RowContext,
  fromPieces: number,
  toPieces: number,
  reasons: readonly BakePlanReason[],
  lower: Variant<BakePlanSuggestion, "level">["lower"],
): string {
  const day = WEEKDAYS[context.weekday] ?? "Day";
  const lines = [
    `${day} level ${toPieces}, not ${fromPieces}.`,
    ...reasons
      .map((reason) => reasonLine(reason, day))
      .filter((line) => line !== ""),
    ...(lower === null
      ? []
      : [
          `${lower.productName} ${lower.fromPieces} → ${lower.toPieces} gives the oven time.`,
        ]),
  ];
  return lines.join(" ").slice(0, 500);
}

function priceText(
  level: BakeStockLevel,
  context: RowContext,
  soldOut: Variant<BakePlanReason, "sold_out">,
  toMinor: number,
  limit: number | null,
): string {
  const day = WEEKDAYS[context.weekday] ?? "Day";
  const from = context.price?.priceMinor ?? 0;
  const cause =
    limit !== null &&
    levelOnDate(level.baseLevelPieces, level.dayLevels, context.date) >= limit
      ? `At its limit of ${limit}.`
      : "The oven is full.";
  return [
    `${level.productName}: ${cause}`,
    reasonLine(soldOut, day),
    `Price ${from} → ${toMinor} ${context.price?.currency ?? ""}.`.trim(),
  ]
    .join(" ")
    .slice(0, 500);
}

function reasonLine(reason: BakePlanReason, day: string): string {
  switch (reason.kind) {
    case "sold_out":
      return `Sold out at ${listText(reason.times)} on ${reason.days} of the last ${reason.of} ${day}s.${
        reason.asks > 0 ? ` ${reason.asks} asks.` : ""
      }`;
    case "left_over":
      return reason.fewest === reason.most
        ? `${reason.most} left at close on ${reason.days} of the last ${reason.of} ${day}s.`
        : `${reason.fewest} to ${reason.most} left at close on ${reason.days} of the last ${reason.of} ${day}s.`;
    case "nothing_left":
      return "Nothing left at close.";
    case "no_sell_out":
      return "No sell-out.";
    case "at_limit":
      return `At its limit of ${reason.limitPieces}.`;
    case "curve":
      return reason.curve === "product"
        ? "Lost pieces from the product's own sales curve."
        : "";
    case "keeps":
      return `Keeps ${reason.days} days, so the aim is no sell-out.`;
    case "oven":
      return `Fits your oven: ${reason.beforePercent}% → ${reason.afterPercent}% from ${reason.window.from} to ${reason.window.to}.`;
  }
}

function listText(items: readonly string[]): string {
  if (items.length <= 1) return items[0] ?? "";
  return `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`;
}

function clockOf(instant: number, timeZone: string): string {
  const minutes = Math.floor(
    (localClock(instant, timeZone).asUtc % 86_400_000) / 60_000,
  );
  return clockText(minutes);
}

function clockText(minutes: number): string {
  const hour = Math.floor(minutes / 60) % 24;
  return `${String(hour).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
}

function minuteOf(clock: string): number {
  const [hour, minute] = clock.split(":").map(Number);
  return (hour ?? 0) * 60 + (minute ?? 0);
}

function median(values: readonly number[]): number {
  if (values.length === 0) return 0;
  const sorted = values.toSorted((first, second) => first - second);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? (sorted[middle] ?? 0)
    : ((sorted[middle - 1] ?? 0) + (sorted[middle] ?? 0)) / 2;
}
