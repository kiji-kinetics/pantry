import { authorizeMerchantRead } from "@kiji-kinetics/area-commerce-contract/server/merchant-control";
import { authorizeOrganisationRequest } from "@kiji-kinetics/control/worker/authorization";
import {
  controlError,
  controlHeaders,
  controlJson,
  readJsonRecord,
} from "@kiji-kinetics/control/worker/http";
import type { Env } from "@kiji-kinetics/kernel/env";
import { requirePublicOrigin } from "@kiji-kinetics/kernel/public-origin";
import { runtimeFetch } from "@kiji-kinetics/kernel/runtime-fetch";
import { roleMayConfigure } from "@kiji-kinetics/tenancy/data/control-plane";
import {
  GOOGLE_PROFILE_CALLBACK_PATH,
  completeGoogleProfileSignIn,
  readGoogleProfilePage,
  startGoogleProfileSignIn,
} from "../../google-profile/page";
import { resolveProviderCallbackScope } from "../../provider-lifecycle/completion";

/**
 * The read of the Google profile and the sign-in of a person with Google. The
 * choice of the location and the disconnect are operations (FND-12).
 */
export type GoogleProfileControlRoute =
  | Readonly<{
      kind: "googleProfile" | "googleProfileStart";
      organisationIdRaw: string;
    }>
  | Readonly<{ kind: "googleProfileCallback" }>;

export function matchGoogleProfileControlRoute(
  pathname: string,
): GoogleProfileControlRoute | null {
  if (pathname === GOOGLE_PROFILE_CALLBACK_PATH)
    return { kind: "googleProfileCallback" };
  const match =
    /^\/v1\/control\/organisations\/([^/]+)\/google-profile(\/start)?$/u.exec(
      pathname,
    );
  if (match === null) return null;
  return {
    kind: match[2] === "/start" ? "googleProfileStart" : "googleProfile",
    organisationIdRaw: decodeURIComponent(match[1] ?? ""),
  };
}

export function handleGoogleProfileControlRoute(
  request: Request,
  env: Env,
  route: GoogleProfileControlRoute,
): Promise<Response> {
  switch (route.kind) {
    case "googleProfileCallback":
      return finishSignIn(request, env);
    case "googleProfileStart":
      return startSignIn(request, env, route.organisationIdRaw);
    default:
      return readPage(request, env, route.organisationIdRaw);
  }
}

async function readPage(
  request: Request,
  env: Env,
  organisationIdRaw: string,
): Promise<Response> {
  if (request.method !== "GET") return controlError("method_not_allowed", 405);
  const read = await authorizeMerchantRead(
    request,
    env,
    organisationIdRaw,
    "operator",
  );
  if (read instanceof Response) return read;
  const page = await readGoogleProfilePage(
    {
      env,
      db: read.authorized.executionScope.database,
      organisationId: read.authorized.organisationId,
      merchant: read.context,
      fetcher: runtimeFetch,
      now: Date.now(),
    },
    roleMayConfigure(read.authorized.membership.role),
  );
  if (page.ok) return controlJson(page.value);
  return page.error.code === "commerce_unavailable"
    ? controlError(page.error.code, 503)
    : controlError(page.error.code, 404);
}

async function startSignIn(
  request: Request,
  env: Env,
  organisationIdRaw: string,
): Promise<Response> {
  if (request.method !== "POST") return controlError("method_not_allowed", 405);
  const authorized = await authorizeOrganisationRequest(
    request,
    env,
    organisationIdRaw,
    "admin",
    true,
  );
  if (!authorized.ok) return authorized.response;
  const body = await readJsonRecord(request);
  const started = await startGoogleProfileSignIn({
    env,
    db: authorized.executionScope.database,
    organisationId: authorized.organisationId,
    userId: authorized.authenticated.session.userId,
    returnPath: body.ok ? body.value.returnPath : undefined,
    now: Date.now(),
  });
  return started.ok
    ? controlJson({
        ok: true,
        authorizationUrl: started.value.authorizationUrl,
      })
    : controlError(started.error.code, 409);
}

async function finishSignIn(request: Request, env: Env): Promise<Response> {
  if (request.method !== "GET") return controlError("method_not_allowed", 405);
  const url = new URL(request.url);
  const scope = await resolveProviderCallbackScope(
    env,
    url.searchParams.get("state") ?? "",
  );
  const completed = scope.ok
    ? await completeGoogleProfileSignIn({
        env,
        scope: scope.value,
        url,
        fetcher: runtimeFetch,
        now: Date.now(),
      })
    : null;
  const target = new URL(
    completed === null
      ? "/portal"
      : completed.ok
        ? completed.value.returnPath
        : completed.error.returnPath,
    requirePublicOrigin(env.PANTRY_PUBLIC_ORIGIN),
  );
  if (completed === null || !completed.ok)
    target.searchParams.set(
      "google_profile",
      completed === null
        ? "google_profile_state_invalid"
        : completed.error.code,
    );
  const headers = controlHeaders();
  headers.set("location", target.toString());
  return new Response(null, { status: 303, headers });
}
