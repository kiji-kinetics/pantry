import type {
  CostUnit,
  MarketIndicatorCatalogResponse,
  MarketIndicatorCategory,
} from "@kiji-kinetics/kitchen-control-api";

export type MarketIndicatorsSearchRequest = Readonly<{
  query: string | null;
  category: MarketIndicatorCategory | null;
  unit: CostUnit | null;
}>;

export type MarketIndicatorsSearchTool = (
  request: MarketIndicatorsSearchRequest,
) => Promise<MarketIndicatorCatalogResponse>;
