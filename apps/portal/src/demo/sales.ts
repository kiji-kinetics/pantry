import type { SalesTimeline } from "@kiji-kinetics/control-api";

import { HOUR, iso, MINUTE, startOfLocalDay } from "./clock";
import { ITEMS, type DemoItem } from "./catalogue";

/*
 * The sales of the demo shop. The orders of a day come from its date alone,
 * so each read of a day gives the same orders, and a past day never changes.
 */
export type SaleLine = Readonly<{
  item: DemoItem;
  quantity: number;
  modifiers: readonly string[];
}>;

export type Sale = Readonly<{
  orderId: string;
  code: string;
  at: number;
  online: boolean;
  method: "card" | "felica" | "qr_code" | "cash";
  lines: readonly SaleLine[];
  amountMinor: number;
}>;

/** The orders of each hour from 7:00 on a weekday. */
const WEEKDAY = [3, 8, 10, 7, 6, 11, 10, 7, 8, 6, 7, 4];
/** A weekend starts slow and is busy at tea time. */
const WEEKEND = [1, 4, 7, 10, 12, 13, 12, 15, 17, 14, 9, 4];
const OPENS = 7;

const METHODS: readonly Sale["method"][] = [
  "card",
  "felica",
  "qr_code",
  "cash",
];
const CODE_LETTERS = "ABCDEFGHJK";

/** Numbers from 0 to 1 that only the seed decides (mulberry32). */
function numbers(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let mixed = state;
    mixed = Math.imul(mixed ^ (mixed >>> 15), mixed | 1);
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4_294_967_296;
  };
}

function pick(items: readonly DemoItem[], at: number): DemoItem {
  const total = items.reduce((sum, item) => sum + item.weight, 0);
  let left = at * total;
  for (const item of items) {
    left -= item.weight;
    if (left < 0) return item;
  }
  const [first] = items;
  if (first === undefined) throw new Error("The demo shop sells nothing.");
  return first;
}

export function amountOf(lines: readonly SaleLine[]): number {
  return lines.reduce(
    (sum, line) => sum + line.item.priceMinor * line.quantity,
    0,
  );
}

const BAKES = ITEMS.filter((item) => item.stocked);
const DRINKS = ITEMS.filter((item) => !item.stocked);

function linesOf(next: () => number): readonly SaleLine[] {
  const drink = pick(DRINKS, next());
  const bake = pick(BAKES, next());
  const shape = next();
  const modifiers = next() < 0.18 ? ["Oat milk"] : [];
  const small = bake.slug.startsWith("financier");
  if (shape < 0.22) return [{ item: drink, quantity: 1, modifiers }];
  if (shape < 0.46)
    return [
      {
        item: bake,
        quantity: small ? 2 + Math.floor(next() * 4) : 1,
        modifiers: [],
      },
    ];
  const lines: SaleLine[] = [
    { item: drink, quantity: shape > 0.86 ? 2 : 1, modifiers },
    {
      item: bake,
      quantity: small ? 1 + Math.floor(next() * 3) : 1,
      modifiers: [],
    },
  ];
  const extra = pick(BAKES, next());
  if (shape > 0.78 && extra !== bake)
    lines.push({ item: extra, quantity: 1, modifiers: [] });
  return lines;
}

const days = new Map<number, readonly Sale[]>();

/** Every order of the local day that starts at `dayStart`, oldest first. */
export function salesOfDay(dayStart: number): readonly Sale[] {
  const known = days.get(dayStart);
  if (known !== undefined) return known;
  const weekday = new Date(dayStart).getDay();
  const weekend = weekday === 0 || weekday === 6;
  const next = numbers(Math.round(dayStart / HOUR) * 2_654_435_761);
  // Some weeks sell more than others; today runs a little ahead of them.
  const today = dayStart === startOfLocalDay(Date.now());
  const pace = today ? 1.06 : 0.9 + next() * 0.18;
  const sales: Sale[] = [];
  (weekend ? WEEKEND : WEEKDAY).forEach((base, index) => {
    const count = Math.max(1, Math.round(base * pace + (next() - 0.5) * 2));
    for (let order = 0; order < count; order += 1) {
      const at =
        dayStart +
        (OPENS + index) * HOUR +
        Math.floor(((order + next()) / count) * 60) * MINUTE;
      const lines = linesOf(next);
      const online = next() < 0.24;
      sales.push({
        orderId: `order_demo_${String(dayStart / MINUTE)}_${String(sales.length)}`,
        code: "",
        at,
        online,
        method: online
          ? "card"
          : (METHODS[Math.floor(next() * METHODS.length)] ?? "card"),
        lines,
        amountMinor: amountOf(lines),
      });
    }
  });
  const sorted = sales
    .sort((left, right) => left.at - right.at)
    .map((sale, index) => ({ ...sale, code: pickupCode(index) }));
  days.set(dayStart, sorted);
  return sorted;
}

/** The code that the counter calls, such as `C-104`. */
export function pickupCode(index: number): string {
  const letter = CODE_LETTERS[index % CODE_LETTERS.length] ?? "A";
  return `${letter}-${String(101 + ((index * 37) % 899))}`;
}

/** The orders of a window, oldest first, with none after now. */
export function salesBetween(
  from: number,
  to: number,
  added: readonly Sale[],
): readonly Sale[] {
  const end = Math.min(to, Date.now() + 1);
  const sales: Sale[] = [];
  for (
    let day = startOfLocalDay(from);
    day < end;
    day = startOfLocalDay(day + 36 * HOUR)
  )
    sales.push(...salesOfDay(day));
  return [...sales, ...added]
    .filter((sale) => sale.at >= from && sale.at < end)
    .sort((left, right) => left.at - right.at);
}

/** What the orders took for each half hour, as the engine reports it. */
export function salesTimeline(
  sales: readonly Pick<Sale, "at" | "online" | "amountMinor">[],
): SalesTimeline {
  const half = HOUR / 2;
  const buckets = new Map<
    number,
    { orders: number; onlineOrders: number; amountMinor: number }
  >();
  for (const sale of sales) {
    const start = Math.floor(sale.at / half) * half;
    const bucket = buckets.get(start) ?? {
      orders: 0,
      onlineOrders: 0,
      amountMinor: 0,
    };
    bucket.orders += 1;
    if (sale.online) bucket.onlineOrders += 1;
    bucket.amountMinor += sale.amountMinor;
    buckets.set(start, bucket);
  }
  return {
    truncated: false,
    bucketMinutes: 30,
    buckets: [...buckets]
      .sort(([left], [right]) => left - right)
      .map(([start, bucket]) => ({
        start: iso(start),
        currency: "JPY",
        ...bucket,
      })),
  };
}
