import type {
  CommerceAdminClient,
  CommerceEntityPlaneClient,
} from "@kiji-kinetics/commerce-client";
import type { MarketIndicatorsSearchTool } from "@kiji-kinetics/area-kitchen-contract/server/costs-tools";
import { queryJapanMarketIndicators } from "../../market-indicators/domain";
import type { MarketIndicatorStoreEnv } from "../../market-indicators/store";
import type {
  CommerceToolReads,
  PreparedCommerceRead,
} from "@kiji-kinetics/area-commerce-contract/server/tool-reads";

export type CostsCommerce = CommerceToolReads &
  Readonly<{
    prepareRead(
      selectGrant: (
        input: Parameters<
          CommerceToolReads["selectMerchantReportSourceGrant"]
        >[3],
      ) => ReturnType<CommerceToolReads["selectMerchantReportSourceGrant"]>,
      label: string,
    ): Promise<PreparedCommerceRead>;
    adminClient(actor: string): CommerceAdminClient | null;
    entityPlaneClient(actor: string): CommerceEntityPlaneClient | null;
  }>;

export function embeddedHarnessCostsTools(
  env: MarketIndicatorStoreEnv,
): Readonly<{ searchMarketIndicators: MarketIndicatorsSearchTool }> {
  return {
    searchMarketIndicators: (request) =>
      queryJapanMarketIndicators(env, {
        query: request.query,
        category: request.category,
        compatibleBaseUnit: request.unit,
        nowMs: Date.now(),
      }),
  };
}
