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
  chooseGoogleProfileLocation,
  completeGoogleProfileSignIn,
  disconnectGoogleProfile,
  readGoogleProfilePage,
  startGoogleProfileSignIn,
} from "../../google-profile/page";
import { resolveProviderCallbackScope } from "../../provider-lifecycle/completion";

/**
 * The shop's Google Business Profile (Plan 105): what Google Maps shows
 * beside what Pantry has. Staff read the page. An admin signs in with
 * Google, chooses the location and disconnects. Phase 1 changes nothing on
 * the profile.
 */
export type GoogleProfileControlRoute =
  | Readonly<{
      kind: "googleProfile" | "googleProfileStart" | "googleProfileLocation";
      organisationIdRaw: string;
    }>
  | Readonly<{ kind: "googleProfileCallback" }>;

export function matchGoogleProfileControlRoute(
  pathname: string,
): GoogleProfileControlRoute | null {
  if (pathname === GOOGLE_PROFILE_CALLBACK_PATH)
    return { kind: "googleProfileCallback" };
  const match =
    /^\/v1\/control\/organisations\/([^/]+)\/google-profile(\/start|\/location)?$/u.exec(
      pathname,
    );
  if (match === null) return null;
  return {
    kind:
      match[2] === "/start"
        ? "googleProfileStart"
        : match[2] === "/location"
          ? "googleProfileLocation"
          : "googleProfile",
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
    case "googleProfileLocation":
      return chooseLocation(request, env, route.organisationIdRaw);
    default:
      return request.method === "DELETE"
        ? disconnect(request, env, route.organisationIdRaw)
        : readPage(request, env, route.organisationIdRaw);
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

/** A `POST` of an admin or the owner: who asks, and the fields of the body. */
async function adminPost(
  request: Request,
  env: Env,
  organisationIdRaw: string,
) {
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
  return { authorized, fields: body.ok ? body.value : {} };
}

async function startSignIn(
  request: Request,
  env: Env,
  organisationIdRaw: string,
): Promise<Response> {
  const post = await adminPost(request, env, organisationIdRaw);
  if (post instanceof Response) return post;
  const { authorized, fields } = post;
  const started = await startGoogleProfileSignIn({
    env,
    db: authorized.executionScope.database,
    organisationId: authorized.organisationId,
    userId: authorized.authenticated.session.userId,
    returnPath: fields.returnPath,
    now: Date.now(),
  });
  return started.ok
    ? controlJson({
        ok: true,
        authorizationUrl: started.value.authorizationUrl,
      })
    : controlError(started.error.code, 409);
}

async function chooseLocation(
  request: Request,
  env: Env,
  organisationIdRaw: string,
): Promise<Response> {
  const post = await adminPost(request, env, organisationIdRaw);
  if (post instanceof Response) return post;
  const chosen = await chooseGoogleProfileLocation({
    db: post.authorized.executionScope.database,
    organisationId: post.authorized.organisationId,
    location: post.fields.location,
    now: Date.now(),
  });
  // The next read of the page asks Google for the chosen location.
  return chosen.ok
    ? controlJson({ ok: true })
    : controlError(chosen.error.code, 422);
}

async function disconnect(
  request: Request,
  env: Env,
  organisationIdRaw: string,
): Promise<Response> {
  const authorized = await authorizeOrganisationRequest(
    request,
    env,
    organisationIdRaw,
    "admin",
    true,
  );
  if (!authorized.ok) return authorized.response;
  await disconnectGoogleProfile({
    env,
    db: authorized.executionScope.database,
    organisationId: authorized.organisationId,
    fetcher: runtimeFetch,
    now: Date.now(),
  });
  return controlJson({ ok: true });
}

/**
 * Google sends the person here after the consent page. The request has no
 * session: the state names the Organisation and one sign-in of it. The
 * person goes back to the page that started the sign-in, with the outcome
 * in the address when the sign-in failed.
 */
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
