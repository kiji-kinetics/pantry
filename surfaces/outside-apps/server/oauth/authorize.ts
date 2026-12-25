import {
  AuthorizationError,
  CimdFetchError,
  type OAuthHelpers,
} from "@cloudflare/workers-oauth-provider";
import { organisationServices } from "@kiji-kinetics/area-organisation-contract/server/organisation-services";
import {
  authorizeOrganisationRequest,
  type AuthorizedOrganisationRequest,
} from "@kiji-kinetics/control/worker/authorization";
import type { Env } from "@kiji-kinetics/kernel/env";
import { methodNotAllowed } from "@kiji-kinetics/kernel/http";
import { newRequestId, type OrganisationId } from "@kiji-kinetics/kernel/ids";
import { traceWarn } from "@kiji-kinetics/kernel/observability";
import { requirePublicOrigin } from "@kiji-kinetics/kernel/public-origin";
import {
  personReaderKey,
  recordActivity,
} from "@kiji-kinetics/operations/activity";
import { errorMessage } from "@kiji-kinetics/std";
import type { Language } from "@kiji-kinetics/std/language";
import { outsideAppName, outsideAppOf, type OutsideAppId } from "../apps";
import { readNamesOfRole, type OutsideAppTool } from "../mcp/tools";
import { endConnection, openConnection, readShopPermission } from "../store";
import { connectRefusalPage, consentPage } from "./consent-page";
import { READ_SCOPE, shopSignInServer, tokenStore } from "./shop-server";

/**
 * The page where a person connects an outside app to one shop (MCP-01). The
 * person has the Portal sign-in, and Google gives it when it is missing. The
 * page then checks the membership, the allow of the shop and the app, in this
 * order, before it asks. The answer checks them again.
 */
export async function handleConnectPage(
  request: Request,
  env: Env,
  organisationId: OrganisationId,
  tools: readonly OutsideAppTool[],
): Promise<Response> {
  if (request.method !== "GET" && request.method !== "POST")
    return methodNotAllowed(["GET", "POST"]);
  const url = new URL(request.url);
  const authorized = await authorizeOrganisationRequest(
    request,
    env,
    organisationId,
    "viewer",
    false,
  );
  if (!authorized.ok) {
    const { status } = authorized.response;
    if (status !== 401)
      return connectRefusalPage(
        status === 404 ? "not_a_member" : "unavailable",
        "en",
      );
    // The form may go only to Pantry and the app, so its answer is no way to
    // Google.
    return request.method === "POST"
      ? connectRefusalPage("invalid_request", "en")
      : redirectTo(
          `/v1/control/auth/google/start?${new URLSearchParams({
            returnTo: `${url.pathname}${url.search}`,
          })}`,
        );
  }
  const language = await organisationServices
    .use()
    .readPersonLanguage(env.DB, authorized.membership.userId);
  const shop = await readShopPermission(
    authorized.executionScope.database,
    organisationId,
  );
  if (!shop.outsideAppsAllowed)
    return connectRefusalPage("not_allowed", language);
  const app = outsideAppOf(url.searchParams.get("client_id") ?? "");
  if (app === null) return connectRefusalPage("unknown_app", language);
  const oauth = shopSignInServer(env, organisationId).getOAuthApi(
    tokenStore(env),
  );
  try {
    return request.method === "GET"
      ? await askPerson(request, oauth, {
          language,
          app,
          shop: shop.name,
          member: authorized.membership,
          reads: readNamesOfRole(tools, authorized.membership.role, language),
        })
      : await answerOfPerson(request, env, oauth, authorized, app, language);
  } catch (error) {
    if (error instanceof AuthorizationError)
      return error.redirectTo === undefined
        ? connectRefusalPage("invalid_request", language)
        : redirectTo(error.redirectTo);
    if (error instanceof CimdFetchError)
      return connectRefusalPage("unavailable", language);
    throw error;
  }
}

async function askPerson(
  request: Request,
  oauth: OAuthHelpers,
  shown: Pick<
    Parameters<typeof consentPage>[0],
    "language" | "shop" | "member" | "reads"
  > &
    Readonly<{ app: OutsideAppId }>,
): Promise<Response> {
  const asked = await oauth.parseAuthRequest(request);
  const client = await oauth.describeConsent(asked);
  const consent = await oauth.beginConsent(asked);
  return consentPage({
    ...shown,
    app: outsideAppName(shown.app),
    redirect: {
      uri: client.redirectUri,
      host: client.redirectHost,
      isLoopback: client.redirectIsLoopback,
    },
    handle: consent.handle,
    headers: consent.headers,
  });
}

async function answerOfPerson(
  request: Request,
  env: Env,
  oauth: OAuthHelpers,
  authorized: AuthorizedOrganisationRequest,
  app: OutsideAppId,
  language: Language,
): Promise<Response> {
  if (
    request.headers.get("origin") !==
    requirePublicOrigin(env.PANTRY_PUBLIC_ORIGIN)
  )
    return connectRefusalPage("invalid_request", language);
  const { executionScope, membership } = authorized;
  const form = await request.formData();
  // Another person can sign in to Pantry while the page is open.
  if (form.get("person") !== membership.userId)
    return connectRefusalPage("invalid_request", language);
  const handle = String(form.get("handle") ?? "");
  if (form.get("choice") !== "allow") {
    const declined = await oauth.denyConsent(request, handle);
    return new Response(null, { status: 302, headers: declined.headers });
  }
  const approved = await oauth.approveConsent(request, handle, {
    scope: [READ_SCOPE],
  });
  // The page asked about the app of its address, so the answer is for it only.
  if (outsideAppOf(approved.request.clientId) !== app)
    return connectRefusalPage("invalid_request", language, approved.headers);
  const now = Date.now();
  const opened = await openConnection(executionScope, {
    personId: membership.personId,
    userId: membership.userId,
    app,
    now,
  });
  if (opened === null)
    return connectRefusalPage("not_allowed", language, approved.headers);
  const { connectionId, isNew } = opened;
  let completed: Awaited<ReturnType<OAuthHelpers["completeAuthorization"]>>;
  try {
    completed = await oauth.completeAuthorization({
      request: approved.request,
      userId: connectionId,
      metadata: null,
      scope: approved.request.scope,
      props: null,
    });
  } catch (error) {
    // The app got nothing, so Settings must not show it as connected.
    if (isNew) await endConnection(executionScope, connectionId);
    throw error;
  }
  await recordActivity(
    {
      scope: executionScope,
      key: ["outside_app.connect", connectionId, String(now)],
      caller: "page",
      personId: membership.personId,
      readerKey: personReaderKey(membership.personId),
      what: {
        kind: "operation",
        operation: "outside_app.connect",
        subject: { type: "outside_app_connection", id: connectionId },
        readRole: "admin",
      },
      turn: null,
    },
    "done",
    now,
  ).catch((error: unknown) => {
    // The app is connected, also when its line of the activity is lost.
    traceWarn("outside_apps.activity_not_recorded", {
      requestId: newRequestId(),
      organisationId: executionScope.organisationId,
      error: errorMessage(error),
    });
  });
  approved.headers.set("location", completed.redirectTo);
  return new Response(null, { status: 302, headers: approved.headers });
}

function redirectTo(location: string): Response {
  return new Response(null, {
    status: 302,
    headers: { location, "cache-control": "no-store" },
  });
}
