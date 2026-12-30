import type { CommerceCollectionCommandV1 } from "@kiji-kinetics/commerce-client";

export * from "./collections.ts";
export { COLLECTION_SCHEMA } from "./schema.ts";
export {
  COLLECTIONS_BUYER_ROUTE_KINDS,
  COLLECTIONS_ROUTE_ACCESS,
  COLLECTIONS_ROUTES,
  type CollectionsRoute,
} from "./routes.ts";
export { COLLECTIONS_COMMAND_EVENTS } from "./events.ts";

export { removeProductFromCollections } from "./collections.ts";

export type CollectionsCommand = CommerceCollectionCommandV1;
