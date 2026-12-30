import type { CommerceMediaCommandV1 } from "@kiji-kinetics/commerce-client";

export * from "./media.ts";
export * from "./media-store.ts";
export { MEDIA_SCHEMA } from "./schema.ts";
export {
  MEDIA_BUYER_ROUTE_KINDS,
  MEDIA_ROUTE_ACCESS,
  MEDIA_ROUTES,
  type MediaRoute,
} from "./routes.ts";
export { MEDIA_COMMAND_EVENTS } from "./events.ts";

export { removeProductMedia } from "./media.ts";

export type MediaCommand = CommerceMediaCommandV1;
