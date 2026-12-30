import type { CommerceMarketCommandV1 } from "@kiji-kinetics/commerce-client";

export * from "./markets.ts";
export { MARKET_SCHEMA } from "./schema.ts";
export {
  MARKETS_BUYER_ROUTE_KINDS,
  MARKETS_ROUTE_ACCESS,
  MARKETS_ROUTES,
  type MarketsRoute,
} from "./routes.ts";
export { MARKETS_COMMAND_EVENTS } from "./events.ts";

export { marketCitesVariant } from "./markets.ts";

export type MarketsCommand = CommerceMarketCommandV1;
