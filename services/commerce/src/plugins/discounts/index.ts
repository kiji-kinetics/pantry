import type { CommerceDiscountCommandV1 } from "@kiji-kinetics/commerce-client";

export * from "./discounts.ts";
export { DISCOUNT_SCHEMA } from "./schema.ts";
export {
  DISCOUNTS_BUYER_ROUTE_KINDS,
  DISCOUNTS_ROUTE_ACCESS,
  DISCOUNTS_ROUTES,
  type DiscountsRoute,
} from "./routes.ts";
export { DISCOUNTS_COMMAND_EVENTS } from "./events.ts";

export { discountCitesProduct } from "./discounts.ts";

export type DiscountsCommand = CommerceDiscountCommandV1;
