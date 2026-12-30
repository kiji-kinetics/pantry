import { isProductionPlanLocationId } from "../../actors/production-plan";
import type { Env } from "@kiji-kinetics/kernel/env";
import {
  parseOrganisationId,
  type OrganisationId,
} from "@kiji-kinetics/kernel/ids";
import type { AuthorizedOrganisationRequest } from "@kiji-kinetics/control/worker/authorization";
import { authorizeOrganisationSocket } from "@kiji-kinetics/control/worker/admission/organisation-socket";

/**
 * Plan 40D: the shared production plan of one location. The socket carries
 * the draft quantities. "Accept plan" is the operation
 * `production_plan.accept` (FND-12).
 */
export type ProductionPlanRoute = Readonly<{
  kind: "productionPlan";
  organisationId: OrganisationId;
  locationId: string;
}>;

export function matchProductionPlanRoute(
  pathname: string,
): ProductionPlanRoute | null {
  const match =
    /^\/v1\/control\/organisations\/([^/]+)\/commerce\/inventory\/production-plan\/([^/]+)\/socket$/u.exec(
      pathname,
    );
  if (match === null) return null;
  try {
    const organisationId = parseOrganisationId(
      decodeURIComponent(match[1] ?? ""),
    );
    const locationId = decodeURIComponent(match[2] ?? "");
    return organisationId.ok && isProductionPlanLocationId(locationId)
      ? {
          kind: "productionPlan",
          organisationId: organisationId.value,
          locationId,
        }
      : null;
  } catch {
    return null;
  }
}

/** The check of the socket, the one route that the Actor serves: a viewer opens the plan. */
export async function authorizeProductionPlanSocket(
  request: Request,
  env: Env,
  route: ProductionPlanRoute,
): Promise<
  AuthorizedOrganisationRequest | Readonly<{ ok: false; response: Response }>
> {
  return authorizeOrganisationSocket(
    request,
    env,
    route.organisationId,
    "viewer",
  );
}
