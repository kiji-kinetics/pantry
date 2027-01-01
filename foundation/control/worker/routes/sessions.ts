import type { UserId } from "@kiji-kinetics/control-api";
import type { GlobalQuerySource } from "@kiji-kinetics/tenancy/data/query-source";
import { runtimeFetch } from "@kiji-kinetics/kernel/runtime-fetch";
import {
  APPROVAL_STEP_UP_MAX_AGE_MS,
  digestApprovalAction,
  isCommerceActionNonce,
  type ApprovalActionBinding,
} from "@kiji-kinetics/authority/approval-authentication";
import { requireActiveOrganisationActor } from "@kiji-kinetics/actor-runtime/actors/actor-router";
import {
  beginGoogleOidc,
  completeGoogleOidc,
  issueGoogleApprovalGrant,
} from "@kiji-kinetics/control/worker/oidc";
import {
  issueControlSession,
  listEligibleControlMemberships,
  renewControlSession,
  resolveUser,
  revokeControlSession,
  rotateControlSession,
  upsertUser,
  validateControlCsrf,
  type ActiveControlSession,
} from "@kiji-kinetics/tenancy/data/control-plane";
import type { Env } from "@kiji-kinetics/kernel/env";
import { requirePublicOrigin } from "@kiji-kinetics/kernel/public-origin";
import {
  APPROVAL_GRANT_COOKIE,
  CSRF_COOKIE,
  SESSION_COOKIE,
  authenticateControlMutation,
  authenticateControlRequest,
  authorizeOrganisationRequest,
  controlSessionError,
  parseCookies,
  sharedScreenMembership,
} from "@kiji-kinetics/control/worker/authorization";
import { googleConfig } from "@kiji-kinetics/control/worker/google-oidc-config";
import {
  controlError,
  controlHeaders,
  controlJson,
} from "@kiji-kinetics/control/worker/http";
import { assertNever } from "@kiji-kinetics/std";
import {
  collectSharedScreenSession,
  matchSharedScreenRoute,
  openSharedScreenPairing,
  SHARED_SCREEN_SESSION_TTL_MS,
  type SharedScreenRoute,
} from "./shared-screen";

const OIDC_STATE_COOKIE = "pantry_oidc_state";
const CONTROL_SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const CONTROL_SESSION_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;
const CONTROL_SESSION_RENEWAL_STEP_MS = 60 * 60 * 1000;

export type SessionControlRoute =
  | Readonly<{ kind: "googleStart" }>
  | Readonly<{ kind: "googleCallback" }>
  | Readonly<{ kind: "session" }>
  | Readonly<{ kind: "rotateSession" }>
  | Readonly<{ kind: "logout" }>
  | SharedScreenRoute;

export function matchSessionControlRoute(
  pathname: string,
): SessionControlRoute | null {
  switch (pathname) {
    case "/v1/control/auth/google/start":
      return { kind: "googleStart" };
    case "/v1/control/auth/google/callback":
      return { kind: "googleCallback" };
    case "/v1/control/session":
      return { kind: "session" };
    case "/v1/control/session/rotate":
      return { kind: "rotateSession" };
    case "/v1/control/logout":
      return { kind: "logout" };
    default:
      return matchSharedScreenRoute(pathname);
  }
}

export type SessionControlParts = Readonly<{
  resolveSupportRole(
    input: Readonly<{ db: GlobalQuerySource; userId: UserId }>,
  ): Promise<Readonly<{ kind: "support_agent" | "support_admin" }> | null>;
}>;

export function handleSessionControlRoute(
  request: Request,
  env: Env,
  route: SessionControlRoute,
  url: URL,
  parts: SessionControlParts,
): Promise<Response> {
  switch (route.kind) {
    case "googleStart":
      return handleGoogleStart(request, env, url);
    case "googleCallback":
      return handleGoogleCallback(request, env, url);
    case "session":
      return handleSession(request, env, parts);
    case "rotateSession":
      return handleRotateSession(request, env);
    case "logout":
      return handleLogout(request, env);
    case "sharedScreenPairing":
      return openSharedScreenPairing(request, env);
    case "sharedScreenSession":
      return handleSharedScreenSession(request, env, route.pairingId);
    default:
      return assertNever(route);
  }
}

async function handleGoogleStart(
  request: Request,
  env: Env,
  url: URL,
): Promise<Response> {
  if (request.method !== "GET") {
    return controlError("method_not_allowed", 405);
  }
  const publicOrigin = new URL(requirePublicOrigin(env.PANTRY_PUBLIC_ORIGIN));
  if (url.host !== publicOrigin.host) {
    const headers = controlHeaders();
    headers.set(
      "location",
      `${publicOrigin.origin}${url.pathname}${url.search}`,
    );
    return new Response(null, { status: 302, headers });
  }
  const config = googleConfig(env);
  if (config === null) {
    return controlError("google_oidc_unconfigured", 503);
  }
  const purpose = url.searchParams.get("purpose");
  const now = Date.now();
  let authentication: Parameters<typeof beginGoogleOidc>[0]["authentication"] =
    { kind: "sign_in" };
  if (purpose === "approval") {
    const organisationIdRaw = url.searchParams.get("organisation");
    const actionNonceRaw = url.searchParams.get("action");
    if (
      organisationIdRaw === null ||
      actionNonceRaw === null ||
      !isCommerceActionNonce(actionNonceRaw)
    ) {
      return controlError("approval_step_up_required", 401);
    }
    const authorized = await authorizeOrganisationRequest(
      request,
      env,
      organisationIdRaw,
      "admin",
      false,
    );
    if (!authorized.ok) return authorized.response;
    const organisation = await requireActiveOrganisationActor({
      env,
      organisationId: authorized.organisationId,
      now,
    });
    const action = await organisation.getAction({
      organisationId: authorized.organisationId,
      nonce: actionNonceRaw,
      now,
    });
    if (
      !action.ok ||
      (action.value.state !== "proposed" &&
        action.value.state !== "approval_requested")
    ) {
      return controlError("approval_step_up_required", 409);
    }
    const actionDigest = await digestApprovalAction(action.value.action);
    const expiresAt = Math.min(
      action.value.action.exp,
      now + APPROVAL_STEP_UP_MAX_AGE_MS,
    );
    if (expiresAt <= now) {
      return controlError("approval_step_up_required", 409);
    }
    const challenge: ApprovalActionBinding = {
      stepUpId: crypto.randomUUID(),
      organisationId: authorized.organisationId,
      actionNonce: action.value.action.nonce.value,
      actionDigest,
      policy: { kind: "unversioned_default" },
      issuedAt: now,
      expiresAt,
    };
    authentication = { kind: "approval_step_up", challenge };
  } else if (purpose !== null && purpose !== "sign_in") {
    return controlError("oidc_callback_invalid", 400);
  }
  const started = await beginGoogleOidc({
    db: env.DB,
    config,
    redirectPath: url.searchParams.get("returnTo") ?? "/portal",
    authentication,
    now,
  });
  const headers = controlHeaders();
  headers.set("location", started.authorizationUrl);
  headers.append(
    "set-cookie",
    controlCookie(
      OIDC_STATE_COOKIE,
      started.state,
      started.expiresAt,
      true,
      "/v1/control/auth/google/callback",
    ),
  );
  return new Response(null, { status: 302, headers });
}

async function handleGoogleCallback(
  request: Request,
  env: Env,
  url: URL,
): Promise<Response> {
  if (request.method !== "GET") {
    return controlError("method_not_allowed", 405);
  }
  const config = googleConfig(env);
  const state = url.searchParams.get("state");
  const code = url.searchParams.get("code");
  if (config === null || state === null) {
    return controlError("oidc_callback_invalid", 400);
  }
  const stateCookie = parseCookies(request.headers.get("cookie")).get(
    OIDC_STATE_COOKIE,
  );
  if (stateCookie === undefined || stateCookie !== state) {
    return controlError("oidc_callback_invalid", 400);
  }
  if (code === null) {
    return oidcCallbackError("oidc_callback_invalid", 400);
  }

  const now = Date.now();
  const completed = await completeGoogleOidc({
    db: env.DB,
    config,
    state,
    code,
    now,
    fetcher: runtimeFetch,
  });
  if (!completed.ok) {
    return oidcCallbackError(completed.error.code, 401);
  }
  const identity = await upsertUser({
    db: env.DB,
    identity: completed.value.identity,
    now,
  });
  const issued = await issueControlSession({
    db: env.DB,
    userId: identity.userId,
    now,
    ttlMs: CONTROL_SESSION_TTL_MS,
  });
  const redirect = new URL(
    completed.value.redirectPath,
    requirePublicOrigin(env.PANTRY_PUBLIC_ORIGIN),
  );
  const approvalGrant =
    completed.value.approvalChallenge === null
      ? undefined
      : await issueGoogleApprovalGrant(
          {
            stateHash: completed.value.approvalStateHash,
            userId: identity.userId,
            challenge: completed.value.approvalChallenge,
          },
          config.clientSecret,
        );
  const response = redirectWithControlCookies(
    redirect.toString(),
    issued.token,
    issued.csrfToken,
    issued.session.expiresAt,
    approvalGrant === undefined || completed.value.approvalChallenge === null
      ? undefined
      : {
          value: approvalGrant,
          expiresAt: completed.value.approvalChallenge.expiresAt,
        },
  );
  response.headers.append(
    "set-cookie",
    expiredCookie(OIDC_STATE_COOKIE, true, "/v1/control/auth/google/callback"),
  );
  return response;
}

function oidcCallbackError(code: string, status: number): Response {
  const response = controlError(code, status);
  response.headers.append(
    "set-cookie",
    expiredCookie(OIDC_STATE_COOKIE, true, "/v1/control/auth/google/callback"),
  );
  return response;
}

async function handleSharedScreenSession(
  request: Request,
  env: Env,
  pairingId: string,
): Promise<Response> {
  const collected = await collectSharedScreenSession(request, env, pairingId);
  if (!collected.ok) return collected.error;
  const { token, csrfToken, session } = collected.value;
  return controlJsonWithCookies(
    { state: "paired" },
    token,
    csrfToken,
    session.expiresAt,
  );
}

async function handleSession(
  request: Request,
  env: Env,
  parts: SessionControlParts,
): Promise<Response> {
  if (request.method !== "GET") {
    return controlError("method_not_allowed", 405);
  }
  const authenticated = await authenticateControlRequest(request, env);
  if (!authenticated.ok) {
    return controlSessionError(authenticated.error);
  }
  const { userId, screen } = authenticated.value.session;
  const [identity, memberships, supportRole, renewal] = await Promise.all([
    resolveUser({ db: env.DB, userId }),
    listEligibleControlMemberships({
      env,
      session: authenticated.value.session,
    }),
    screen === null ? parts.resolveSupportRole({ db: env.DB, userId }) : null,
    renewSessionOnRead(request, env, authenticated.value.session),
  ]);
  if (identity === null) {
    return controlError("app_user_missing", 401);
  }
  const session = renewal?.session ?? authenticated.value.session;
  const own =
    screen === null
      ? memberships.memberships
      : memberships.memberships
          .filter(
            ({ organisationId }) => organisationId === screen.organisationId,
          )
          .map(sharedScreenMembership);
  if (
    screen !== null &&
    own.length === 0 &&
    memberships.availability === "complete"
  )
    return controlJsonWithExpiredCookies(
      { ok: false, error: "control_session_revoked" },
      401,
    );
  const response = controlJson({
    ok: true,
    identity: {
      userId: identity.userId,
      email: screen === null ? identity.email : "",
      displayName: screen?.name ?? identity.displayName,
    },
    sharedScreen: screen !== null,
    session: {
      expiresAt: session.expiresAt,
      rotationGeneration: session.rotationGeneration,
    },
    supportRole: supportRole?.kind ?? null,
    memberships: own,
    membershipAvailability: memberships.availability,
  });
  if (renewal !== null) {
    appendControlCookies(
      response.headers,
      authenticated.value.token,
      renewal.csrfToken,
      session.expiresAt,
    );
  }
  return response;
}

function controlSessionExpiry(
  session: ActiveControlSession,
  now: number,
): number {
  return session.screen === null
    ? Math.min(
        now + CONTROL_SESSION_TTL_MS,
        session.createdAt + CONTROL_SESSION_MAX_AGE_MS,
      )
    : now + SHARED_SCREEN_SESSION_TTL_MS;
}

async function renewSessionOnRead(
  request: Request,
  env: Env,
  session: ActiveControlSession,
): Promise<{ session: ActiveControlSession; csrfToken: string } | null> {
  const expiresAt = controlSessionExpiry(session, Date.now());
  if (expiresAt - session.expiresAt < CONTROL_SESSION_RENEWAL_STEP_MS) {
    return null;
  }
  const csrfToken = parseCookies(request.headers.get("cookie")).get(
    CSRF_COOKIE,
  );
  if (csrfToken === undefined) return null;
  const csrf = await validateControlCsrf({ db: env.DB, session, csrfToken });
  if (!csrf.ok) return null;
  const renewed = await renewControlSession({
    db: env.DB,
    session,
    expiresAt,
  });
  return renewed === null ? null : { session: renewed, csrfToken };
}

async function handleRotateSession(
  request: Request,
  env: Env,
): Promise<Response> {
  if (request.method !== "POST") {
    return controlError("method_not_allowed", 405);
  }
  const authenticated = await authenticateControlMutation(request, env);
  if (!authenticated.ok) {
    return authenticated.response;
  }
  const now = Date.now();
  const rotated = await rotateControlSession({
    db: env.DB,
    session: authenticated.value.session,
    now,
    expiresAt: controlSessionExpiry(authenticated.value.session, now),
  });
  if (!rotated.ok) {
    return controlSessionError(rotated.error);
  }
  return controlJsonWithCookies(
    { ok: true, expiresAt: rotated.value.session.expiresAt },
    rotated.value.token,
    rotated.value.csrfToken,
    rotated.value.session.expiresAt,
  );
}

async function handleLogout(request: Request, env: Env): Promise<Response> {
  if (request.method !== "POST") {
    return controlError("method_not_allowed", 405);
  }
  const authenticated = await authenticateControlMutation(request, env);
  if (!authenticated.ok) {
    return authenticated.response;
  }
  await revokeControlSession({
    db: env.DB,
    session: authenticated.value.session,
    now: Date.now(),
  });
  return controlJsonWithExpiredCookies({ ok: true });
}

function redirectWithControlCookies(
  location: string,
  token: string,
  csrfToken: string,
  expiresAt: number,
  approvalGrant?: { readonly value: string; readonly expiresAt: number },
): Response {
  const headers = controlHeaders();
  headers.set("location", location);
  appendControlCookies(headers, token, csrfToken, expiresAt, approvalGrant);
  return new Response(null, { status: 302, headers });
}

function controlJsonWithCookies(
  body: unknown,
  token: string,
  csrfToken: string,
  expiresAt: number,
): Response {
  const headers = controlHeaders();
  headers.set("content-type", "application/json; charset=utf-8");
  appendControlCookies(headers, token, csrfToken, expiresAt);
  return new Response(JSON.stringify(body), { status: 200, headers });
}

function controlJsonWithExpiredCookies(body: unknown, status = 200): Response {
  const headers = controlHeaders();
  headers.set("content-type", "application/json; charset=utf-8");
  headers.append("set-cookie", expiredCookie(SESSION_COOKIE, true));
  headers.append("set-cookie", expiredCookie(CSRF_COOKIE, false));
  return new Response(JSON.stringify(body), { status, headers });
}

function appendControlCookies(
  headers: Headers,
  token: string,
  csrfToken: string,
  expiresAt: number,
  approvalGrant?: { readonly value: string; readonly expiresAt: number },
): void {
  headers.append(
    "set-cookie",
    controlCookie(SESSION_COOKIE, token, expiresAt, true),
  );
  headers.append(
    "set-cookie",
    controlCookie(CSRF_COOKIE, csrfToken, expiresAt, false),
  );
  if (approvalGrant !== undefined) {
    headers.append(
      "set-cookie",
      controlCookie(
        APPROVAL_GRANT_COOKIE,
        approvalGrant.value,
        approvalGrant.expiresAt,
        true,
      ),
    );
  }
}

function controlCookie(
  name: string,
  value: string,
  expiresAt: number,
  httpOnly: boolean,
  path = "/",
): string {
  const fields = [
    `${name}=${encodeURIComponent(value)}`,
    `Path=${path}`,
    "Secure",
    "SameSite=Lax",
    `Expires=${new Date(expiresAt).toUTCString()}`,
  ];
  if (httpOnly) {
    fields.push("HttpOnly");
  }
  return fields.join("; ");
}

function expiredCookie(name: string, httpOnly: boolean, path = "/"): string {
  return controlCookie(name, "", 0, httpOnly, path);
}
