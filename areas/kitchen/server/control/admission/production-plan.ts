import { isProductionPlanLocationId } from "../../actors/production-plan";
import type { Env } from "@kiji-kinetics/kernel/env";
import {
  parseOrganisationId,
  type OrganisationId,
} from "@kiji-kinetics/kernel/ids";
import type { AuthorizedOrganisationRequest } from "@kiji-kinetics/control/worker/authorization";
import { controlError } from "@kiji-kinetics/control/worker/http";
import { authorizeOrganisationSocket } from "@kiji-kinetics/control/worker/admission/organisation-socket";

/**
 * Plan 40D: the shared production plan of one location. The socket carries
 * the draft quantities; "Accept plan" applies them to the production requests
 * through Commerce's validated commands.
 */
export type ProductionPlanRoute = Readonly<{
  kind: "productionPlan";
  organisationId: OrganisationId;
  locationId: string;
  transport: "socket" | "accept";
}>;

export function matchProductionPlanRoute(
  pathname: string,
): ProductionPlanRoute | null {
  const match =
    /^\/v1\/control\/organisations\/([^/]+)\/commerce\/inventory\/production-plan\/([^/]+)\/(socket|accept)$/u.exec(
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
          transport: match[3] === "accept" ? "accept" : "socket",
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
  if (route.transport !== "socket")
    return { ok: false, response: controlError("not_found", 404) };
  return authorizeOrganisationSocket(
    request,
    env,
    route.organisationId,
    "viewer",
  );
}
