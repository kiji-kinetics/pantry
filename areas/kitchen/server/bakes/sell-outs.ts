// Sell-outs on the Bakes page (Plan 106): what the sell-outs of the last days
// cost and what the leftovers cost, in pieces and in money, side by side.
// The engine gives the facts of each day (the sales, the periods off sale,
// the asks and the waste); this module estimates the pieces lost after a
// sell-out and prices them with the unit cost and the price of Costs &
// margins. The Bakes page and the agent's sell_out_report_read both read it.
// It writes nothing.
import type {
  CommerceOrderCurveV1,
  CommerceSellOutDayV1,
  CommerceSellOutReportV1,
} from "@kiji-kinetics/commerce-client";
import {
  createCommerceClient,
  createCommerceEntityPlaneClient,
} from "@kiji-kinetics/area-commerce-contract/server/client";
import { commerceCanonicalResourceId } from "@kiji-kinetics/area-commerce-contract/server/resource-ids";
import { readCafeSellOuts } from "@kiji-kinetics/area-cafe-contract/server/sell-outs";
import { localClock } from "@kiji-kinetics/area-cafe-contract/server/shop-clock";
import { resolveCurrentOrganisationCommerceMerchantBinding } from "@kiji-kinetics/connections/data/commerce-merchant-binding";
import type { Env } from "@kiji-kinetics/kernel/env";
import type { Result } from "@kiji-kinetics/kernel/result";
import {
  calculateBakeryCostsAndMargins,
  type SellOutBoard,
  type SellOutBoardProduct,
} from "@kiji-kinetics/kitchen-control-api";
import type { OrganisationExecutionScope } from "@kiji-kinetics/tenancy/organisation-execution-scope";
import { readCostsOverview } from "../cost-commands";

export type SellOutBoardError =
  "commerce_not_connected" | "commerce_unavailable" | "cafe_menu_missing";

/** The unit price and cost of a product, with where the cost came from. */
type ProductMoney = Readonly<{
  priceMinor: number;
  costMinor: number;
  costSource: "recipe" | "shop_average";
}>;

export type Money = Readonly<{
  currency: string;
  products: ReadonlyMap<string, ProductMoney>;
}>;

export type SellOutReads = Readonly<{
  merchantId: string;
  client: NonNullable<ReturnType<typeof createCommerceClient>>;
  report: CommerceSellOutReportV1;
  /** Null without Costs & margins: then the page shows pieces and no money. */
  money: Money | null;
}>;

/**
 * The reads that the sell-outs and the bake plan share: the engine's report
 * of the last `days` days at the café's location, and the price and cost of
 * each product from Costs & margins.
 */
export async function readSellOutFacts(
  input: Readonly<{
    env: Env;
    scope: OrganisationExecutionScope;
    /** The person or agent the engine records as the caller. */
    actor: string;
    timeZone: string;
    days: number;
    now: number;
    productCurves?: boolean;
  }>,
): Promise<Result<SellOutReads, SellOutBoardError>> {
  const { env, scope } = input;
  const binding = await resolveCurrentOrganisationCommerceMerchantBinding({
    db: scope.database,
    organisationId: scope.organisationId,
  });
  if (!binding.ok) return { ok: false, error: "commerce_not_connected" };
  const caller = {
    kind: "organisation",
    organisationId: scope.organisationId,
    actor: input.actor,
  } as const;
  const client = createCommerceClient(env, undefined, caller);
  const plane = createCommerceEntityPlaneClient(env, undefined, caller);
  if (client === null || plane === null)
    return { ok: false, error: "commerce_unavailable" };
  const merchantId = binding.value.merchantId;
  const [report, overview] = await Promise.all([
    readCafeSellOuts(
      { client, merchantId },
      {
        timeZone: input.timeZone,
        days: input.days,
        now: input.now,
        ...(input.productCurves === true ? { productCurves: true } : {}),
      },
    ),
    readCostsOverview({
      adminClient: client,
      entityPlaneClient: plane,
      organisationId: scope.organisationId,
      merchantId,
      nowMs: input.now,
      db: scope.database,
    }),
  ]);
  if (report === "unavailable")
    return { ok: false, error: "commerce_unavailable" };
  if (report === null) return { ok: false, error: "cafe_menu_missing" };
  return {
    ok: true,
    value: {
      merchantId,
      client,
      report,
      money: overview.ok ? productMoney(overview.value) : null,
    },
  };
}

export async function readSellOutBoard(
  input: Parameters<typeof readSellOutFacts>[0],
): Promise<Result<SellOutBoard, SellOutBoardError>> {
  const facts = await readSellOutFacts(input);
  if (!facts.ok) return facts;
  const { report, money, merchantId } = facts.value;
  return {
    ok: true,
    value: sellOutBoard(report, money, merchantId, input.now),
  };
}

/** The price and the unit cost of each product, ex tax, from Costs & margins. */
function productMoney(
  overview: Parameters<typeof calculateBakeryCostsAndMargins>[0]["overview"],
): Money | null {
  const calculation = calculateBakeryCostsAndMargins({ overview });
  const priced = calculation.products.filter(
    (product) => product.netExTaxPriceMinor > 0,
  );
  const costed = priced.filter(
    (product) =>
      product.missingCostItemIds.length === 0 &&
      product.effectiveCogsUnitMinor > 0,
  );
  // A product with no recipe cost takes the shop's average cost share.
  const averageShare =
    costed.length === 0
      ? null
      : costed.reduce(
          (sum, product) =>
            sum + product.effectiveCogsUnitMinor / product.netExTaxPriceMinor,
          0,
        ) / costed.length;
  const products = new Map<string, ProductMoney>();
  for (const product of priced) {
    const hasCost = costed.includes(product);
    if (!hasCost && averageShare === null) continue;
    // Costs & margins keeps fractions of a minor unit; the page shows whole
    // ones, and the sums use the same whole numbers.
    products.set(product.productId, {
      priceMinor: Math.round(product.netExTaxPriceMinor),
      costMinor: Math.round(
        hasCost
          ? product.effectiveCogsUnitMinor
          : product.netExTaxPriceMinor * (averageShare ?? 0),
      ),
      costSource: hasCost ? "recipe" : "shop_average",
    });
  }
  return products.size === 0 ? null : { currency: overview.currency, products };
}

function sellOutBoard(
  report: CommerceSellOutReportV1,
  money: Money | null,
  merchantId: string,
  now: number,
): SellOutBoard {
  const byVariant = new Map<string, CommerceSellOutDayV1[]>();
  for (const day of report.days)
    byVariant.set(day.variantId, [
      ...(byVariant.get(day.variantId) ?? []),
      day,
    ]);
  const today = localClock(now, report.timeZone).date;
  const products: SellOutBoardProduct[] = [];
  for (const [variantId, days] of byVariant) {
    const first = days[0];
    if (first === undefined) continue;
    const priced = money?.products.get(first.productId) ?? null;
    let lostPieces = 0;
    const sellOuts: SellOutBoardProduct["sellOuts"][number][] = [];
    for (const day of days) {
      const lost = lostPiecesOf(day, report, day.localDate === today, now);
      lostPieces += lost;
      for (const period of day.soldOut)
        sellOuts.push({ localDate: day.localDate, ...period });
      if (day.soldOut.length === 0 && day.asks > 0)
        sellOuts.push({
          localDate: day.localDate,
          at: null,
          backAt: null,
          source: "asks",
        });
    }
    const soldPieces = sum(days, (day) => day.soldPieces);
    const asks = sum(days, (day) => day.asks);
    const wastePieces = sum(days, (day) => day.wastePieces);
    if (sellOuts.length === 0 && wastePieces === 0) continue;
    products.push({
      variantId,
      productId: first.productId,
      title: first.title,
      inventoryItemId:
        first.inventoryItemId === null
          ? null
          : commerceCanonicalResourceId(merchantId, first.inventoryItemId),
      soldPieces,
      sellOuts,
      asks,
      lostPieces,
      wastePieces,
      money:
        priced === null
          ? null
          : {
              priceMinor: priced.priceMinor,
              costMinor: priced.costMinor,
              costSource: priced.costSource,
              lostProfitMinor:
                lostPieces * Math.max(0, priced.priceMinor - priced.costMinor),
              wasteMinor: wastePieces * priced.costMinor,
            },
    });
  }
  products.sort(
    (first, second) =>
      (second.money?.lostProfitMinor ?? 0) +
        (second.money?.wasteMinor ?? 0) -
        ((first.money?.lostProfitMinor ?? 0) +
          (first.money?.wasteMinor ?? 0)) ||
      second.lostPieces - first.lostPieces ||
      first.title.localeCompare(second.title),
  );
  const pricedProducts = products.filter((product) => product.money !== null);
  return {
    ok: true,
    timeZone: report.timeZone,
    start: report.start,
    end: report.end,
    truncated: report.truncated,
    currency: money?.currency ?? null,
    totals: {
      sellOuts: sum(
        products,
        (product) =>
          product.sellOuts.filter((sellOut) => sellOut.source !== "asks")
            .length,
      ),
      asks: sum(products, (product) => product.asks),
      lostPieces: sum(products, (product) => product.lostPieces),
      wastePieces: sum(products, (product) => product.wastePieces),
      lostProfitMinor:
        money === null
          ? null
          : sum(
              pricedProducts,
              (product) => product.money?.lostProfitMinor ?? 0,
            ),
      wasteMinor:
        money === null
          ? null
          : sum(pricedProducts, (product) => product.money?.wasteMinor ?? 0),
    },
    products,
  };
}

/**
 * The pieces a day lost after its sell-outs (Plan 106, "Lost pieces"). The
 * product sold `soldBefore` pieces in the share `s(first)` of the day's
 * customers, so each share of customers buys `soldBefore / s(first)` pieces.
 * It missed the shares of its periods off sale; a period that stayed open
 * ends at the close, or now on today. The estimate is at most `soldBefore`,
 * so a day never counts more than twice its sales before the sell-out. The
 * customers who asked are a floor.
 */
export function lostPiecesOf(
  day: Pick<
    CommerceSellOutDayV1,
    "localDate" | "soldOut" | "soldBeforePieces" | "asks"
  >,
  report: Pick<CommerceSellOutReportV1, "orderCurves" | "timeZone">,
  isToday: boolean,
  now: number,
): number {
  const firstAt = day.soldOut[0]?.at;
  if (firstAt === undefined) return day.asks;
  const weekday = new Date(`${day.localDate}T00:00:00.000Z`).getUTCDay();
  const curve = report.orderCurves.find(
    (candidate) => candidate.weekday === weekday,
  );
  const share = (instant: number) =>
    curve === undefined ? 0 : curveShare(curve, instant, report.timeZone);
  const before = share(Date.parse(firstAt));
  let missed = 0;
  for (const period of day.soldOut) {
    const end =
      period.backAt !== null
        ? share(Date.parse(period.backAt))
        : isToday
          ? share(now)
          : 1;
    missed += Math.max(0, end - share(Date.parse(period.at)));
  }
  const byTraffic =
    before > 0
      ? Math.min(
          day.soldBeforePieces,
          Math.round((day.soldBeforePieces * missed) / before),
        )
      : 0;
  return Math.max(day.asks, byTraffic);
}

/** The share of a weekday's orders that come before an instant's local time. */
function curveShare(
  curve: CommerceOrderCurveV1,
  instant: number,
  timeZone: string,
): number {
  const total = sum(curve.halfHourOrders, (count) => count);
  if (total === 0) return 0;
  const clock = localClock(instant, timeZone);
  const minutes = Math.floor((clock.asUtc % 86_400_000) / 60_000);
  const slot = Math.floor(minutes / 30);
  const within = (minutes % 30) / 30;
  let before = 0;
  for (let index = 0; index < slot; index += 1)
    before += curve.halfHourOrders[index] ?? 0;
  before += within * (curve.halfHourOrders[slot] ?? 0);
  return before / total;
}

function sum<T>(items: readonly T[], value: (item: T) => number): number {
  return items.reduce((total, item) => total + value(item), 0);
}
