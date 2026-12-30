import type {
  CommerceReturnCommandV1,
  ExchangeCommerceOrderLinesV1,
} from "@kiji-kinetics/commerce-client";

export * from "./returns.ts";
export { ORDER_RETURN_SCHEMA } from "./schema.ts";
export {
  RETURNS_BUYER_ROUTE_KINDS,
  RETURNS_ROUTE_ACCESS,
  RETURNS_ROUTES,
  type ReturnsRoute,
} from "./routes.ts";
export { RETURNS_COMMAND_EVENTS } from "./events.ts";
export { RETURNS_SETTINGS } from "./settings.ts";

export type ReturnsCommand =
  CommerceReturnCommandV1 | ExchangeCommerceOrderLinesV1;
