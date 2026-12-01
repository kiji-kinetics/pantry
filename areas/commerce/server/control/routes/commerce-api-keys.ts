import {
  isCommerceApiScope,
  type CommerceApiScope,
  type CommerceClientError,
} from "@kiji-kinetics/commerce-client";

import type { Env } from "@kiji-kinetics/kernel/env";
import { authorizeMerchantRead } from "@kiji-kinetics/area-commerce-contract/server/merchant-control";
import { controlError, controlJson } from "@kiji-kinetics/control/worker/http";
import { merchantMutation } from "./merchant-mutation";
import type { Variant } from "@kiji-kinetics/type-utils";

/**
 * The API keys of an organisation's merchant (Plan 80 step 3): an owner or
 * an admin lists them, issues a key for the organisation's own systems, and
 * revokes one. Commerce gives a key only scopes that Pantry holds, and never
 * the scopes that record payments or manage keys. A new key's secret is in
 * the first answer only; a replay of the same request answers without it.
 */
export type CommerceApiKeyControlRoute =
  | Readonly<{ kind: "commerceApiKeys"; organisationIdRaw: string }>
  | Readonly<{
      kind: "commerceApiKeyRevocation";
      organisationIdRaw: string;
      credentialIdRaw: string;
    }>;

export function matchCommerceApiKeyControlRoute(
  pathname: string,
): CommerceApiKeyControlRoute | null {
  const revocation =
    /^\/v1\/control\/organisations\/([^/]+)\/commerce\/api-keys\/([^/]+)\/revocation$/u.exec(
      pathname,
    );
  if (revocation !== null)
    return {
      kind: "commerceApiKeyRevocation",
      organisationIdRaw: decode(revocation[1]),
      credentialIdRaw: decode(revocation[2]),
    };
  const keys =
    /^\/v1\/control\/organisations\/([^/]+)\/commerce\/api-keys$/u.exec(
      pathname,
    );
  return keys === null
    ? null
    : { kind: "commerceApiKeys", organisationIdRaw: decode(keys[1]) };
}

export async function handleCommerceApiKeyControlRoute(
  request: Request,
  env: Env,
  route: CommerceApiKeyControlRoute,
): Promise<Response> {
  if (route.kind === "commerceApiKeyRevocation")
    return request.method === "POST"
      ? revokeKey(request, env, route)
      : controlError("method_not_allowed", 405);
  if (request.method === "POST")
    return issueKey(request, env, route.organisationIdRaw);
  if (request.method !== "GET") return controlError("method_not_allowed", 405);
  const read = await authorizeMerchantRead(
    request,
    env,
    route.organisationIdRaw,
    "admin",
  );
  if (read instanceof Response) return read;
  const { client, merchantId } = read.context;
  const listed = await client.listApiCredentials(merchantId);
  if (!listed.ok) return commerceErrorResponse(listed.error);
  return controlJson({
    ok: true,
    apiKeys: listed.value.credentials.filter(
      (credential) => credential.kind === "api_key",
    ),
  });
}

function issueKey(
  request: Request,
  env: Env,
  organisationIdRaw: string,
): Promise<Response> {
  return merchantMutation(request, env, {
    organisationIdRaw,
    operation: "commerce_api_key.issue",
    invalid: "api_key_request_invalid",
    parse: parseKey,
    change: async (context, key) => {
      const issued = await context.client.issueApiKey(context.merchantId, key);
      if (!issued.ok) return { response: commerceErrorResponse(issued.error) };
      const { key: secret, ...apiKey } = issued.value;
      // The secret is shown once and never kept in Pantry's receipts.
      return {
        body: { ok: true, apiKey },
        firstBody: { ok: true, apiKey, key: secret },
      };
    },
  });
}

function revokeKey(
  request: Request,
  env: Env,
  route: Variant<CommerceApiKeyControlRoute, "commerceApiKeyRevocation">,
): Promise<Response> {
  return merchantMutation(request, env, {
    organisationIdRaw: route.organisationIdRaw,
    operation: "commerce_api_key.revoke",
    invalid: "api_key_request_invalid",
    parse: (body) => body,
    change: async (context) => {
      const revoked = await context.client.revokeApiKey(
        context.merchantId,
        route.credentialIdRaw,
      );
      return revoked.ok
        ? { body: { ok: true, apiKey: revoked.value } }
        : { response: commerceErrorResponse(revoked.error) };
    },
  });
}

function parseKey(
  body: Readonly<Record<string, unknown>>,
): Readonly<{ label: string; scopes: readonly CommerceApiScope[] }> | null {
  const { label, scopes } = body;
  if (typeof label !== "string") return null;
  const trimmed = label.trim();
  if (trimmed.length === 0 || trimmed.length > 100) return null;
  if (
    !Array.isArray(scopes) ||
    scopes.length === 0 ||
    !scopes.every(isCommerceApiScope)
  )
    return null;
  return { label: trimmed, scopes: [...new Set(scopes)] };
}

function commerceErrorResponse(error: CommerceClientError): Response {
  if (error.kind === "http" && error.status === 404)
    return controlError("api_key_not_found", 404);
  // Commerce refuses a scope that Pantry does not hold, or one that no key
  // may hold; the owner can choose other scopes.
  if (error.kind === "http" && error.status === 422)
    return controlJson(
      { ok: false, error: "api_key_rejected", detail: error.message },
      422,
    );
  return controlError("commerce_unavailable", 503);
}

function decode(value: string | undefined): string {
  if (value === undefined) throw new Error("API key route capture is missing");
  return decodeURIComponent(value);
}
