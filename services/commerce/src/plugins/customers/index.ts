import type { CommerceCustomerCommandV1 } from "@kiji-kinetics/commerce-client";

export * from "./customers.ts";
export * from "./customer-vault.ts";
export { CUSTOMER_SCHEMA } from "./schema.ts";
export {
  CUSTOMERS_BUYER_ROUTE_KINDS,
  CUSTOMERS_ROUTE_ACCESS,
  CUSTOMERS_ROUTES,
  type CustomersRoute,
} from "./routes.ts";
export { CUSTOMERS_COMMAND_EVENTS } from "./events.ts";

export type CustomersCommand = CommerceCustomerCommandV1;
