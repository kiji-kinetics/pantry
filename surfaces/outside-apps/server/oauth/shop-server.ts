import {
  OAuthAuthorizationServer,
  OAuthError,
} from "@cloudflare/workers-oauth-provider";
import type { Env } from "@kiji-kinetics/kernel/env";
import { newRequestId, type OrganisationId } from "@kiji-kinetics/kernel/ids";
import { traceWarn } from "@kiji-kinetics/kernel/observability";
import { requirePublicOrigin } from "@kiji-kinetics/kernel/public-origin";
import { outsideAppOf } from "../apps";
import { openOutsideAppCall } from "../mcp/call";
import { IDLE_CONNECTION_DAYS, isConnectionId } from "../store";

/**
 * The sign-in server of one Organisation (MCP-01). Each Organisation is its
 * own issuer with one resource, so a token of one shop is no token of
 * another. The library keeps the grants and the hashes of the tokens in KV.
 * The row of the connection decides at each call if they count.
 */

/** The one right that a connection has: the reads of the shop records. */
export const READ_SCOPE = "shop:read";

const IDLE_SECONDS = IDLE_CONNECTION_DAYS * 24 * 60 * 60;

type TokenStore = Readonly<{ OAUTH_KV: KVNamespace }>;

/** The address of the server of an Organisation: its issuer and its resource. */
export function outsideAppsAddress(
  env: Pick<Env, "PANTRY_PUBLIC_ORIGIN">,
  organisationId: OrganisationId,
): string {
  return `${requirePublicOrigin(env.PANTRY_PUBLIC_ORIGIN)}/mcp/${organisationId}`;
}

export function tokenStore(env: Pick<Env, "POLICY_KV">): TokenStore {
  return { OAUTH_KV: env.POLICY_KV };
}

export function shopSignInServer(
  env: Env,
  organisationId: OrganisationId,
): OAuthAuthorizationServer<TokenStore> {
  const address = outsideAppsAddress(env, organisationId);
  return new OAuthAuthorizationServer<TokenStore>({
    issuer: address,
    resources: [address],
    scopesSupported: [READ_SCOPE],
    clientIdMetadataDocumentEnabled: true,
    clientIdMetadataDocumentFallback: {
      eligible: (clientId) => outsideAppOf(clientId) !== null,
    },
    refreshTokenTTL: IDLE_SECONDS,
    refreshTokenIdleTTL: IDLE_SECONDS,
    // A connection that ended gives no new token, so the app asks the person
    // to connect again. The library then deletes the grant.
    tokenExchangeCallback: async ({ userId }) => {
      if (
        !isConnectionId(userId) ||
        (await openOutsideAppCall(env, organisationId, userId)) === null
      )
        throw new OAuthError("invalid_grant", {
          description: "The connection ended. Connect the app again.",
          internal: {
            category: "token-exchange-callback",
            reason: "connection_ended",
          },
        });
    },
    onError: ({ status, code, internal }) => {
      traceWarn("outside_apps.sign_in_refused", {
        requestId: newRequestId(),
        organisationId,
        status,
        code,
        // The name of the check that failed. The app does not get it.
        reason: internal.reason,
      });
    },
  });
}
