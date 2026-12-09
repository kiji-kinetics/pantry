// The price test of Costs & margins (Plan 109): how the units sold a day and
// the profit a day of one product change with its price. The units follow a
// line through the planned price and units; the profit at each price comes
// from the cost model itself, so batch rounding, unsold pieces and bulk tiers
// count. The model plans whole pieces, so the profit at an expected 16.4
// pieces is the mix of the profit at 16 and at 17 pieces: else each step of
// the rounding would look like a better price. The Portal page and
// `costs_read` use the same function.

import {
  calculateBakeryCostsAndMargins,
  currencyMinorDigits,
  type BakeryCostCalculation,
} from "./costs.ts";
import {
  PRICE_SENSITIVITY_ELASTICITY,
  type PriceSensitivity,
} from "./costs-sensitivity.ts";

/** The lowest and the highest test price, as shares of the planned price. */
const LOWEST_SHARE = 0.7;
const HIGHEST_SHARE = 1.6;
/** A price whose profit is within this share of the best is "as good". */
const GOOD_RANGE_SHARE = 0.02;
/** The count of prices that the quick search of a table row runs first. */
const QUICK_SEARCH_POINTS = 16;

type EngineInput = Parameters<typeof calculateBakeryCostsAndMargins>[0];

/** The formula columns that would set the price or the units of the test. */
const TEST_CLEARED_FORMULAS = [
  "units",
  "price",
  "unitNet",
  "margin",
  "netDay",
] as const;

type PriceTestPoint = Readonly<{
  priceMinor: number;
  /** The whole pieces that the plan gets at this price. */
  dailyUnits: number;
  /** The pieces that the demand line expects, for the chart. */
  expectedUnits: number;
  /** The contribution of one piece after the costs, waste, tax and fee. */
  unitContributionMinor: number;
  netMarginPct: number;
  batchesPerDay: number;
  /**
   * The profit a day that the product brings: its own contribution, and the
   * change that its volume makes to the other products (a bulk tier).
   */
  profitMinor: number;
}>;

export type ProductPriceTest = Readonly<{
  productId: string;
  sensitivity: PriceSensitivity;
  elasticity: number;
  stepMinor: number;
  current: PriceTestPoint;
  best: PriceTestPoint;
  /** The change of the profit a day from the current price to the best one. */
  profitChangeMinor: number;
  /** The prices whose profit is within 2% of the best. */
  goodLowMinor: number;
  goodHighMinor: number;
  /** Every tested price, from the lowest; empty when the call asks for the best only. */
  points: readonly PriceTestPoint[];
}>;

/** The price step of a currency: ¥10 for JPY, 0.10 for a currency with cents. */
function priceTestStepMinor(currency: string): number {
  const digits = currencyMinorDigits(currency);
  return 10 ** Math.max(1, digits - 1);
}

/** The expected units of the linear demand model at a price, never below zero. */
export function unitsAtPrice(
  plannedUnits: number,
  plannedPriceMinor: number,
  priceMinor: number,
  elasticity: number,
): number {
  if (plannedPriceMinor <= 0) return plannedUnits;
  const change = (priceMinor - plannedPriceMinor) / plannedPriceMinor;
  return Math.max(0, plannedUnits * (1 + elasticity * change));
}

/**
 * The price test of one product. `engine` is the input of the calculation
 * that `base` came from; each tested price runs the cost model again with
 * only this product's price and units changed. `detail: "best"` runs a quick
 * search for the table; `"curve"` tests every step for the chart.
 */
export function calculateProductPriceTest(
  input: Readonly<{
    engine: EngineInput;
    base: BakeryCostCalculation;
    productId: string;
    sensitivity: PriceSensitivity;
    detail: "best" | "curve";
  }>,
): ProductPriceTest | null {
  const row = input.base.products.find(
    (product) => product.productId === input.productId,
  );
  // No price or no planned units: no line to test along.
  if (
    row === undefined ||
    row.grossPriceMinor <= 0 ||
    row.dailyTargetUnits <= 0
  )
    return null;
  const elasticity = PRICE_SENSITIVITY_ELASTICITY[input.sensitivity];
  const step = priceTestStepMinor(row.currency);
  const plannedPrice = row.grossPriceMinor;
  const plannedUnits = row.dailyTargetUnits;
  const low = Math.max(
    step,
    Math.round((plannedPrice * LOWEST_SHARE) / step) * step,
  );
  const high = Math.max(
    low,
    Math.round((plannedPrice * HIGHEST_SHARE) / step) * step,
  );

  const productKeys = [row.productId, row.variantId, row.offerId];
  const weeklyTargets: Record<string, readonly number[]> = {
    ...input.engine.weeklyTargets,
  };
  for (const key of productKeys) delete weeklyTargets[key];
  const existingFormulas =
    input.engine.productFormulas?.[row.productId] ??
    input.engine.productFormulas?.[row.variantId] ??
    {};
  const formulas: Record<string, string> = { ...existingFormulas };
  for (const column of TEST_CLEARED_FORMULAS) formulas[column] = "";

  type Run = Readonly<{ point: PriceTestPoint; total: number }>;
  const cache = new Map<string, Run>();
  // One run of the cost model with whole units at a price.
  const runWhole = (priceMinor: number, units: number): Run => {
    const key = `${priceMinor}:${units}`;
    const known = cache.get(key);
    if (known !== undefined) return known;
    const calculation = calculateBakeryCostsAndMargins({
      ...input.engine,
      demandMode: "daily",
      weeklyTargets,
      dailyTargets: { ...input.engine.dailyTargets, [row.variantId]: units },
      priceOverridesMinor: {
        ...input.engine.priceOverridesMinor,
        [row.variantId]: priceMinor,
      },
      productFormulas: {
        ...input.engine.productFormulas,
        [row.productId]: formulas,
      },
    });
    const own = calculation.products.find(
      (product) => product.productId === row.productId,
    );
    const result = {
      total: calculation.summary.dailyNetContributionMinor,
      point: {
        priceMinor,
        dailyUnits: units,
        expectedUnits: units,
        unitContributionMinor: own?.netContributionUnitMinor ?? 0,
        netMarginPct: own?.netMarginPct ?? 0,
        batchesPerDay: own?.batchesPerDay ?? 0,
        profitMinor: own?.dailyNetContributionMinor ?? 0,
      },
    };
    cache.set(key, result);
    return result;
  };
  // The expected units mix the runs at the whole units below and above.
  const run = (priceMinor: number): Run => {
    const expected = unitsAtPrice(
      plannedUnits,
      plannedPrice,
      priceMinor,
      elasticity,
    );
    const below = Math.floor(expected);
    const share = expected - below;
    const low = runWhole(priceMinor, below);
    if (share < 1e-9)
      return { ...low, point: { ...low.point, expectedUnits: expected } };
    const high = runWhole(priceMinor, below + 1);
    const mix = (a: number, b: number): number => a + (b - a) * share;
    const whole = share < 0.5 ? low.point : high.point;
    return {
      total: mix(low.total, high.total),
      point: {
        priceMinor,
        dailyUnits: whole.dailyUnits,
        expectedUnits: expected,
        unitContributionMinor: mix(
          low.point.unitContributionMinor,
          high.point.unitContributionMinor,
        ),
        netMarginPct: mix(low.point.netMarginPct, high.point.netMarginPct),
        batchesPerDay: whole.batchesPerDay,
        profitMinor: mix(low.point.profitMinor, high.point.profitMinor),
      },
    };
  };

  // The profit of the product at a price: its contribution at the planned
  // price, plus the change of the whole plan's contribution.
  const reference = run(plannedPrice);
  const pointAt = (priceMinor: number): PriceTestPoint => {
    const tested = run(priceMinor);
    return {
      ...tested.point,
      profitMinor:
        reference.point.profitMinor + (tested.total - reference.total),
    };
  };

  const prices: number[] = [];
  for (let price = low; price <= high; price += step) prices.push(price);
  if (!prices.includes(plannedPrice)) {
    prices.push(plannedPrice);
    prices.sort((a, b) => a - b);
  }

  let tested: readonly number[];
  if (input.detail === "curve") {
    tested = prices;
  } else {
    // A quick search: a coarse pass, then every step around its best price.
    const stride = Math.max(1, Math.ceil(prices.length / QUICK_SEARCH_POINTS));
    const coarse = prices.filter((_, index) => index % stride === 0);
    coarse.push(plannedPrice);
    const coarseBest = bestOf(coarse.map(pointAt), plannedPrice);
    const at = prices.indexOf(coarseBest.priceMinor);
    tested = [
      ...coarse,
      ...prices.slice(Math.max(0, at - stride), at + stride + 1),
    ];
  }
  const points = [...new Set(tested)].sort((a, b) => a - b).map(pointAt);
  const current = pointAt(plannedPrice);
  const best = bestOf(points, plannedPrice);
  const good = points.filter(
    (point) =>
      point.profitMinor >=
      best.profitMinor - Math.abs(best.profitMinor) * GOOD_RANGE_SHARE,
  );
  return {
    productId: row.productId,
    sensitivity: input.sensitivity,
    elasticity,
    stepMinor: step,
    current,
    best,
    profitChangeMinor: best.profitMinor - current.profitMinor,
    goodLowMinor: Math.min(...good.map((point) => point.priceMinor)),
    goodHighMinor: Math.max(...good.map((point) => point.priceMinor)),
    points: input.detail === "curve" ? points : [],
  };
}

/** The point with the highest profit; a tie goes to the price nearest the planned one. */
function bestOf(
  points: readonly PriceTestPoint[],
  plannedPriceMinor: number,
): PriceTestPoint {
  let best = points[0]!;
  for (const point of points) {
    if (
      point.profitMinor > best.profitMinor ||
      (point.profitMinor === best.profitMinor &&
        Math.abs(point.priceMinor - plannedPriceMinor) <
          Math.abs(best.priceMinor - plannedPriceMinor))
    ) {
      best = point;
    }
  }
  return best;
}
