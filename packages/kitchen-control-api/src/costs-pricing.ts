import {
  calculateBakeryCostsAndMargins,
  currencyMinorDigits,
  type BakeryCostCalculation,
} from "./costs.ts";
import {
  PRICE_SENSITIVITY_ELASTICITY,
  type PriceSensitivity,
} from "./costs-sensitivity.ts";

const LOWEST_SHARE = 0.7;
const HIGHEST_SHARE = 1.6;
const GOOD_RANGE_SHARE = 0.02;
const QUICK_SEARCH_POINTS = 16;

type EngineInput = Parameters<typeof calculateBakeryCostsAndMargins>[0];

const TEST_CLEARED_FORMULAS = [
  "units",
  "price",
  "unitNet",
  "margin",
  "netDay",
] as const;

type PriceTestPoint = Readonly<{
  priceMinor: number;
  dailyUnits: number;
  expectedUnits: number;
  unitContributionMinor: number;
  netMarginPct: number;
  batchesPerDay: number;
  profitMinor: number;
}>;

export type ProductPriceTest = Readonly<{
  productId: string;
  sensitivity: PriceSensitivity;
  elasticity: number;
  stepMinor: number;
  current: PriceTestPoint;
  best: PriceTestPoint;
  profitChangeMinor: number;
  goodLowMinor: number;
  goodHighMinor: number;
  points: readonly PriceTestPoint[];
}>;

function priceTestStepMinor(currency: string): number {
  const digits = currencyMinorDigits(currency);
  return 10 ** Math.max(1, digits - 1);
}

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
