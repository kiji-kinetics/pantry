import type { CommerceApiScope } from "@kiji-kinetics/commerce-client";

import { routeFor, type RouteDefinition } from "../../route-definitions.ts";

export type ProductionDemandRoute = Readonly<{
  kind: "publish_production_demand_preset";
  merchantId: string;
}>;

const route = routeFor<ProductionDemandRoute>();

export const PRODUCTION_DEMAND_ROUTES: readonly RouteDefinition<ProductionDemandRoute>[] =
  [
    route(
      "POST",
      "/v1/admin/merchants/:merchantId/entity-plane/production-demand-preset",
      "publish_production_demand_preset",
    ),
  ];

export const PRODUCTION_DEMAND_BUYER_ROUTE_KINDS =
  [] as const satisfies readonly ProductionDemandRoute["kind"][];

export const PRODUCTION_DEMAND_ROUTE_ACCESS: Readonly<
  Record<
    Exclude<
      ProductionDemandRoute["kind"],
      (typeof PRODUCTION_DEMAND_BUYER_ROUTE_KINDS)[number]
    >,
    CommerceApiScope | "operator"
  >
> = {
  publish_production_demand_preset: "entity_plane:write",
};
