import {
  MAX_PHYSICS_SUMMARY_BODY_BYTES,
  storePhysicsSummaries,
} from "../../bakery/physics-summaries";
import type { Env } from "@kiji-kinetics/kernel/env";
import {
  parseOrganisationId,
  type OrganisationId,
} from "@kiji-kinetics/kernel/ids";
import { authorizeOrganisationRequest } from "@kiji-kinetics/control/worker/authorization";
import {
  controlError,
  controlJson,
  readBoundedJsonRecord,
} from "@kiji-kinetics/control/worker/http";
import { hasExactKeys } from "@kiji-kinetics/std";

type BakeryPhysicsSummariesRoute = Readonly<{
  kind: "bakeryPhysicsSummaries";
  organisationId: OrganisationId;
}>;

export function matchBakeryPhysicsSummariesRoute(
  pathname: string,
): BakeryPhysicsSummariesRoute | null {
  const match =
    /^\/v1\/control\/organisations\/([^/]+)\/bakery\/physics-summaries$/u.exec(
      pathname,
    );
  if (match?.[1] === undefined) return null;
  try {
    const organisationId = parseOrganisationId(decodeURIComponent(match[1]));
    return organisationId.ok
      ? {
          kind: "bakeryPhysicsSummaries",
          organisationId: organisationId.value,
        }
      : null;
  } catch {
    return null;
  }
}

/**
 * Records Step 4 physics operation summaries produced by an operator's browser
 * run so headless agent schedule runs can reuse verified durations and events.
 */
export async function handleBakeryPhysicsSummariesRoute(
  request: Request,
  env: Env,
  route: BakeryPhysicsSummariesRoute,
): Promise<Response> {
  if (request.method !== "POST") return controlError("method_not_allowed", 405);
  const authorized = await authorizeOrganisationRequest(
    request,
    env,
    route.organisationId,
    "operator",
    true,
  );
  if (!authorized.ok) return authorized.response;
  const body = await readBoundedJsonRecord(
    request,
    MAX_PHYSICS_SUMMARY_BODY_BYTES,
  );
  if (
    body === null ||
    !hasExactKeys(body, ["summaries"]) ||
    !Array.isArray(body.summaries)
  ) {
    return controlError("bakery_physics_summaries_invalid", 422);
  }
  try {
    const outcome = await storePhysicsSummaries(
      env,
      authorized.organisationId,
      body.summaries,
      "browser_reported",
    );
    if (!outcome.ok) {
      return controlJson(
        {
          error: "bakery_physics_summaries_invalid",
          message: outcome.message,
        },
        422,
      );
    }
    return controlJson({
      stored: outcome.stored,
      existing: outcome.existing,
    });
  } catch {
    return controlError("bakery_physics_summaries_unavailable", 503);
  }
}
