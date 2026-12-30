import { requireActiveOrganisationActor } from "@kiji-kinetics/actor-runtime/actors/actor-router";
import type { Env } from "@kiji-kinetics/kernel/env";
import { controlError } from "@kiji-kinetics/control/worker/http";
import {
  type ProductionPlanRoute,
  authorizeProductionPlanSocket,
} from "../admission/production-plan";

/**
 * The socket of the shared production plan of one location (Plan 40D). The
 * changes of the plan and its acceptance are operations (FND-12).
 */
export async function handleProductionPlanRoute(
  request: Request,
  env: Env,
  route: ProductionPlanRoute,
): Promise<Response> {
  const authorized = await authorizeProductionPlanSocket(request, env, route);
  if (!authorized.ok) return authorized.response;
  try {
    const organisation = await requireActiveOrganisationActor({
      env,
      organisationId: authorized.organisationId,
      now: Date.now(),
    });
    return organisation.fetch(request);
  } catch {
    return controlError("production_plan_unavailable", 503);
  }
}
