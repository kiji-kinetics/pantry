import { authorizeMerchantRead } from "@kiji-kinetics/area-commerce-contract/server/merchant-control";
import { parseSetCommerceStorefrontSiteOriginsV1 } from "@kiji-kinetics/commerce-contracts/records/api-site-origins";
import { controlError, controlJson } from "@kiji-kinetics/control/worker/http";
import type { Env } from "@kiji-kinetics/kernel/env";
import { readSiteOrigins, setSiteOrigins } from "../../site-origins";
import { merchantMutation } from "./merchant-mutation";

/**
 * The sites that may show a storefront's checkout (Plan 98): an owner or an
 * admin reads the list and replaces it at the revision that was read.
 */
export type SiteOriginsControlRoute = Readonly<{
  kind: "storefrontSiteOrigins";
  organisationIdRaw: string;
  storefrontId: string;
}>;

export function matchSiteOriginsControlRoute(
  pathname: string,
): SiteOriginsControlRoute | null {
  const match =
    /^\/v1\/control\/organisations\/([^/]+)\/commerce\/storefronts\/([^/]+)\/site-origins$/u.exec(
      pathname,
    );
  return match === null
    ? null
    : {
        kind: "storefrontSiteOrigins",
        organisationIdRaw: decodeURIComponent(match[1] ?? ""),
        storefrontId: decodeURIComponent(match[2] ?? ""),
      };
}

export async function handleSiteOriginsControlRoute(
  request: Request,
  env: Env,
  route: SiteOriginsControlRoute,
): Promise<Response> {
  if (request.method === "PUT") return replaceSites(request, env, route);
  if (request.method !== "GET") return controlError("method_not_allowed", 405);
  const read = await authorizeMerchantRead(
    request,
    env,
    route.organisationIdRaw,
    "admin",
  );
  if (read instanceof Response) return read;
  const { client, merchantId } = read.context;
  const sites = await readSiteOrigins(client, merchantId, route.storefrontId);
  return sites.ok
    ? controlJson({ ok: true, siteOrigins: sites.value })
    : failureResponse(sites.error);
}

function replaceSites(
  request: Request,
  env: Env,
  route: SiteOriginsControlRoute,
): Promise<Response> {
  return merchantMutation(request, env, {
    organisationIdRaw: route.organisationIdRaw,
    operation: "storefront_site_origins.replace",
    invalid: "site_origins_invalid",
    parse: (body) => {
      const list = parseSetCommerceStorefrontSiteOriginsV1(body);
      return list.ok ? list.value : null;
    },
    change: async ({ client, merchantId }, list) => {
      const set = await setSiteOrigins(
        client,
        merchantId,
        route.storefrontId,
        list,
      );
      return set.ok
        ? { body: { ok: true, siteOrigins: set.value } }
        : { response: failureResponse(set.error) };
    },
  });
}

type SiteOriginsError = Extract<
  Awaited<ReturnType<typeof setSiteOrigins>>,
  { ok: false }
>["error"];

function failureResponse(error: SiteOriginsError): Response {
  switch (error.code) {
    case "site_origins_stale":
      return controlError(error.code, 409);
    case "site_origins_invalid":
      return controlError(error.code, 422);
    case "storefront_not_found":
      return controlError(error.code, 404);
    case "commerce_unavailable":
      return controlError(error.code, 503);
  }
}
