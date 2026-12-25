import type {
  CostsSheetCell,
  CostsSheetCellChange,
} from "@kiji-kinetics/costs-sheet-crdt";
import type {
  CostUnit,
  MarketIndicatorCatalogResponse,
  MarketIndicatorCategory,
} from "@kiji-kinetics/kitchen-control-api";
import type { CatalogExecutionContext } from "@kiji-kinetics/agent-tools/catalog/execute";
import type { PreparedEffect } from "@kiji-kinetics/agent-tools/tool-effect";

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

export type CostsSheetEditRequest = Readonly<{
  changes: readonly CostsSheetCellChange[];
}>;

export type CostsSheetEditResult = Readonly<{
  documentId: "costs-sheet";
  revision: number;
  generation: number;
  cells: readonly CostsSheetCell[];
}>;

export type CostsSheetEditTool = (
  request: CostsSheetEditRequest,
  operationId: string,
  execution: CatalogExecutionContext,
) => Promise<PreparedEffect>;

/**
 * KIT-04: the agent pushes the saved model to the Google Sheet that a person
 * linked. A person creates, links and unlinks the Sheet on the page.
 */
export type CostsGoogleSheetPushTool = (
  operationId: string,
) => Promise<PreparedEffect>;

/** What a pull put into the shared draft. The cells are in `costs_read`. */
export type CostsGoogleSheetPullResult = Readonly<{
  changedCount: number;
  skippedCount: number;
  result: string;
}>;

/** KIT-04: the agent pulls the edited cells of the linked Sheet into the draft. */
export type CostsGoogleSheetPullTool = (
  operationId: string,
  execution: CatalogExecutionContext,
) => Promise<PreparedEffect>;
