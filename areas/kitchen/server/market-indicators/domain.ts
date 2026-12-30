import {
  filterMarketIndicators,
  type CostUnit,
  type MarketIndicatorCatalogResponse,
  type MarketIndicatorCategory,
} from "@kiji-kinetics/kitchen-control-api";
import {
  readJapanMarketIndicators,
  type MarketIndicatorStoreEnv,
} from "./store";

export async function queryJapanMarketIndicators(
  env: MarketIndicatorStoreEnv,
  options: Readonly<{
    query?: string | null;
    category?: MarketIndicatorCategory | null;
    compatibleBaseUnit?: CostUnit | null;
    nowMs: number;
  }>,
): Promise<MarketIndicatorCatalogResponse> {
  const catalogue = await readJapanMarketIndicators(env, options.nowMs);
  const items = filterMarketIndicators(catalogue, {
    query: options.query ?? null,
    category: options.category ?? null,
    compatibleBaseUnit: options.compatibleBaseUnit ?? null,
  });
  return {
    market: "JP",
    currency: "JPY",
    items: [...items],
  };
}
