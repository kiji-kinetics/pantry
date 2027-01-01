import { requireActiveOrganisationActor } from "@kiji-kinetics/actor-runtime/actors/actor-router";
import { authorizeOrganisationRequest } from "@kiji-kinetics/control/worker/authorization";
import { controlError, controlJson } from "@kiji-kinetics/control/worker/http";
import { organisationPath } from "@kiji-kinetics/control/worker/path-match";
import type { Env } from "@kiji-kinetics/kernel/env";

export type JevFeaturesRoute = Readonly<{
  kind: "jevFeatures";
  organisationIdRaw: string;
}>;

export function matchJevFeaturesRoute(
  pathname: string,
): JevFeaturesRoute | null {
  const organisationIdRaw = organisationPath(pathname, "jev-features");
  return organisationIdRaw === null
    ? null
    : { kind: "jevFeatures", organisationIdRaw };
}

export async function handleJevFeaturesRoute(
  request: Request,
  env: Env,
  { organisationIdRaw }: JevFeaturesRoute,
): Promise<Response> {
  if (request.method !== "GET") return controlError("method_not_allowed", 405);
  const authorized = await authorizeOrganisationRequest(
    request,
    env,
    organisationIdRaw,
    "viewer",
    false,
  );
  if (!authorized.ok) return authorized.response;
  const { organisationId } = authorized;
  try {
    const actor = await requireActiveOrganisationActor({
      env,
      organisationId,
      now: Date.now(),
    });
    const features = await actor.readJevFeatures({ organisationId });
    return features.ok
      ? controlJson(features)
      : controlError(features.error.code, 409);
  } catch {
    return controlError("jev_features_unavailable", 503);
  }
}
