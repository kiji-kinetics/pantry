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

/**
 * What the costs tools need from commerce for one turn. Commerce gives it,
 * and the Worker passes it, so Kitchen imports no file of commerce here.
 */
export type CostsCommerce = CommerceToolReads &
  Readonly<{
    /** Prepares one commerce read of this turn for the grant that is selected. */
    prepareRead(
      selectGrant: (
        input: Parameters<
          CommerceToolReads["selectMerchantReportSourceGrant"]
        >[3],
      ) => ReturnType<CommerceToolReads["selectMerchantReportSourceGrant"]>,
      label: string,
    ): Promise<PreparedCommerceRead>;
    /**
     * The Commerce clients of one person of the Organisation, behind this
     * turn's admission. Null when Commerce is not configured.
     */
    adminClient(actor: string): CommerceAdminClient | null;
    entityPlaneClient(actor: string): CommerceEntityPlaneClient | null;
  }>;

/**
 * The search of the price catalogue (Plan 140). Each change of Costs &
 * margins and of its Google Sheet is an operation (FND-12).
 */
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
