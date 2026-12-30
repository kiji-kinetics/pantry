import type {
  CostUnit,
  MarketIndicatorCatalogResponse,
  MarketIndicatorCategory,
} from "@kiji-kinetics/kitchen-control-api";

// The requests and the results of the Kitchen Costs & margins tools, as the
// Kitchen tool services name them. A part of the Kitchen contract.

export type MarketIndicatorsSearchRequest = Readonly<{
  query: string | null;
  category: MarketIndicatorCategory | null;
  unit: CostUnit | null;
}>;

export type MarketIndicatorsSearchTool = (
  request: MarketIndicatorsSearchRequest,
) => Promise<MarketIndicatorCatalogResponse>;
