import {
  ordersByChannel,
  type OrdersByChannel,
  type SalesBucket,
  type SalesTimeline,
} from "@kiji-kinetics/control-api";
import type { PacePoint } from "@kiji-kinetics/ui/charts";
import { dayAfter, weekdayAndHour } from "@kiji-kinetics/ui/index";

const HOUR_MS = 60 * 60_000;

export type ShopClock = Readonly<{ dayStart: number; timeZone: string | null }>;

function mainCurrency(buckets: readonly SalesBucket[]): string | null {
  const totals = new Map<string, number>();
  for (const bucket of buckets)
    totals.set(
      bucket.currency,
      (totals.get(bucket.currency) ?? 0) + bucket.amountMinor,
    );
  let best: string | null = null;
  for (const [currency, total] of totals) {
    if (best === null || total > (totals.get(best) ?? 0)) best = currency;
  }
  return best;
}

type Stretch = Readonly<{ start: number; end: number; amountMinor: number }>;

function totalUntil(list: readonly Stretch[], at: number): number {
  let total = 0;
  for (const stretch of list) {
    if (at <= stretch.start) continue;
    total +=
      at >= stretch.end
        ? stretch.amountMinor
        : (stretch.amountMinor * (at - stretch.start)) /
          (stretch.end - stretch.start);
  }
  return total;
}

type Pace = Readonly<{
  start: number;
  end: number;
  ticks: readonly number[];
  current: readonly PacePoint[];
  before: readonly PacePoint[];
  projection: readonly PacePoint[];
  total: number;
  against: number | null;
  projected: number | null;
}>;

function paceOf(
  today: readonly Stretch[],
  before: readonly Stretch[],
  { dayStart, timeZone }: ShopClock,
  now: number,
): Pace | null {
  const all = [...today, ...before];
  if (all.length === 0) return null;
  const first = Math.min(...all.map((stretch) => stretch.start));
  const last = Math.max(now, ...all.map((stretch) => stretch.end));
  const start = Math.max(dayStart, Math.floor(first / HOUR_MS) * HOUR_MS);
  const end = Math.max(
    start + 4 * HOUR_MS,
    Math.min(
      dayAfter(dayStart, 1, timeZone),
      Math.ceil(last / HOUR_MS) * HOUR_MS,
    ),
  );
  const steps: number[] = [];
  for (let at = start; at <= end; at += HOUR_MS / 2) steps.push(at);
  const total = totalUntil(today, now);
  const beforeNow = totalUntil(before, now);
  const ratio = beforeNow > 0 ? total / beforeNow : null;
  const projection =
    ratio === null || now >= end
      ? []
      : [now, ...steps.filter((at) => at > now)].map((at) => ({
          at,
          value: total + (totalUntil(before, at) - beforeNow) * ratio,
        }));
  const ticks: number[] = [];
  for (let at = start; at <= end; at += HOUR_MS) {
    if (weekdayAndHour(at, timeZone).hour % 2 === 0) ticks.push(at);
  }
  return {
    start,
    end,
    ticks,
    current: [
      ...steps
        .filter((at) => at < now)
        .map((at) => ({ at, value: totalUntil(today, at) })),
      { at: Math.min(now, end), value: total },
    ],
    before:
      before.length === 0
        ? []
        : steps.map((at) => ({ at, value: totalUntil(before, at) })),
    projection,
    total,
    against: ratio === null ? null : ratio - 1,
    projected: projection[projection.length - 1]?.value ?? null,
  };
}

export type SalesDay = Readonly<{
  currency: string;
  pace: Pace;
  orders: number;
  channels: OrdersByChannel;
}>;

export function sameDayLastWeek(
  buckets: readonly SalesBucket[],
  { dayStart, timeZone }: ShopClock,
): readonly SalesBucket[] {
  const weekBefore = dayAfter(dayStart, -7, timeZone);
  const end = dayAfter(dayStart, -6, timeZone);
  return buckets.filter((bucket) => {
    const at = Date.parse(bucket.start);
    return at >= weekBefore && at < end;
  });
}

export function salesOfDay(
  today: SalesTimeline,
  readAt: number,
  clock: ShopClock,
  lastWeek: readonly SalesBucket[],
): SalesDay | null {
  const { dayStart, timeZone } = clock;
  const currency =
    mainCurrency(today.buckets) ?? mainCurrency(lastWeek) ?? null;
  if (currency === null) return null;
  const now = Math.min(readAt, dayAfter(dayStart, 1, timeZone));
  const bucketMs = today.bucketMinutes * 60_000;
  const weekBefore = dayAfter(dayStart, -7, timeZone);
  const todayBuckets = today.buckets.filter(
    (bucket) => bucket.currency === currency,
  );
  const pace = paceOf(
    todayBuckets.map((bucket) => {
      const start = Date.parse(bucket.start);
      return {
        start,
        end: Math.max(start + 1, Math.min(start + bucketMs, now)),
        amountMinor: bucket.amountMinor,
      };
    }),
    lastWeek
      .filter((bucket) => bucket.currency === currency)
      .map((bucket) => {
        const start = Date.parse(bucket.start) - weekBefore + dayStart;
        return {
          start,
          end: start + bucketMs,
          amountMinor: bucket.amountMinor,
        };
      }),
    clock,
    now,
  );
  if (pace === null) return null;
  const orders = todayBuckets.reduce(
    (count, bucket) => count + bucket.orders,
    0,
  );
  return {
    currency,
    pace,
    orders,
    channels: ordersByChannel(todayBuckets),
  };
}
