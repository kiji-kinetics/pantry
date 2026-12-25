import {
  OAuthError,
  OAuthResourceServer,
} from "@cloudflare/workers-oauth-provider";
import type { Env } from "@kiji-kinetics/kernel/env";
import { errorResponse } from "@kiji-kinetics/kernel/http";
import {
  parseOrganisationId,
  type OrganisationId,
} from "@kiji-kinetics/kernel/ids";
import { requirePublicOrigin } from "@kiji-kinetics/kernel/public-origin";
import { assertNever } from "@kiji-kinetics/std";
import { openOutsideAppCall, type OutsideAppCall } from "./mcp/call";
import { answerMcpRequest } from "./mcp/server";
import type { OutsideAppTool } from "./mcp/tools";
import { handleConnectPage } from "./oauth/authorize";
import {
  outsideAppsAddress,
  READ_SCOPE,
  shopSignInServer,
  tokenStore,
} from "./oauth/shop-server";
import { knownAppTokenRequest } from "./oauth/token-client";
import { RETRY_AFTER_LIMIT, withinCallLimit } from "./call-limit";
import { isConnectionId } from "./store";

export type OutsideAppsRoute = Readonly<{
  kind: "outsideApps";
  part: "server" | "connect" | "token" | "sign_in_metadata" | "server_metadata";
  organisationIdRaw: string;
}>;

const PATHS: readonly Readonly<{
  part: OutsideAppsRoute["part"];
  pattern: RegExp;
}>[] = [
  { part: "server", pattern: /^\/mcp\/([^/]+)$/u },
  { part: "connect", pattern: /^\/mcp\/([^/]+)\/authorize$/u },
  { part: "token", pattern: /^\/mcp\/([^/]+)\/oauth\/token$/u },
  {
    part: "sign_in_metadata",
    pattern: /^\/\.well-known\/oauth-authorization-server\/mcp\/([^/]+)$/u,
  },
  {
    part: "server_metadata",
    pattern: /^\/\.well-known\/oauth-protected-resource\/mcp\/([^/]+)$/u,
  },
];

export function matchOutsideAppsRoute(
  pathname: string,
): OutsideAppsRoute | null {
  for (const { part, pattern } of PATHS) {
    const organisationIdRaw = pattern.exec(pathname)?.[1];
    if (organisationIdRaw !== undefined)
      return { kind: "outsideApps", part, organisationIdRaw };
  }
  return null;
}

/**
 * `/mcp/{organisation}` for an AI app outside Pantry, with its sign-in. The
 * metadata is the same for each well-formed id, and reads no record.
 */
export async function handleOutsideAppsRoute(
  request: Request,
  env: Env,
  ctx: ExecutionContext,
  route: OutsideAppsRoute,
  tools: readonly OutsideAppTool[],
): Promise<Response> {
  const parsed = parseOrganisationId(route.organisationIdRaw);
  if (!parsed.ok || parsed.value !== route.organisationIdRaw)
    return errorResponse("not_found", "Not found", 404);
  const organisationId = parsed.value;
  switch (route.part) {
    case "connect":
      return handleConnectPage(request, env, organisationId, tools);
    case "token": {
      const known = await knownAppTokenRequest(request, env);
      return known instanceof Response
        ? known
        : shopSignInServer(env, organisationId).fetch(
            known,
            tokenStore(env),
            ctx,
          );
    }
    case "sign_in_metadata":
      return shopSignInServer(env, organisationId).fetch(
        request,
        tokenStore(env),
        ctx,
      );
    case "server":
      return fromAnotherSite(request, env)
        ? errorResponse("origin_invalid", "Origin not allowed", 403)
        : serveShop(request, env, ctx, organisationId, tools);
    case "server_metadata":
      return serveShop(request, env, ctx, organisationId, tools);
    default:
      return assertNever(route.part);
  }
}

/** A web page of another site is no app. An app outside a browser sends no origin. */
function fromAnotherSite(
  request: Request,
  env: Pick<Env, "PANTRY_PUBLIC_ORIGIN">,
): boolean {
  const origin = request.headers.get("origin");
  return (
    origin !== null && origin !== requirePublicOrigin(env.PANTRY_PUBLIC_ORIGIN)
  );
}

/** The resource of one shop: its metadata, the check of a token and the tools. */
async function serveShop(
  request: Request,
  env: Env,
  ctx: ExecutionContext,
  organisationId: OrganisationId,
  tools: readonly OutsideAppTool[],
): Promise<Response> {
  const address = outsideAppsAddress(env, organisationId);
  let call: OutsideAppCall | null = null;
  return new OAuthResourceServer<Env>({
    resourceMetadata: {
      resource: address,
      authorization_servers: [address],
      resource_name: "Kiji Pantry",
    },
    requiredScopes: [READ_SCOPE],
    validateToken: () => async (resource, token) => {
      const valid = await shopSignInServer(env, organisationId).validateToken(
        resource,
        token,
        tokenStore(env),
      );
      if (valid === null || !isConnectionId(valid.userId)) return null;
      if (!(await withinCallLimit(env, valid.userId)))
        throw new OAuthError("temporarily_unavailable", {
          description: "Too many calls. Try again in a minute.",
          statusCode: 429,
          headers: RETRY_AFTER_LIMIT,
        });
      call = await openOutsideAppCall(env, organisationId, valid.userId);
      return call === null ? null : valid;
    },
    handler: {
      fetch: async (accepted) => {
        if (call === null) throw new Error("The call was not checked");
        return answerMcpRequest(accepted, call, tools, ctx);
      },
    },
  }).fetch(request, env, ctx);
}
