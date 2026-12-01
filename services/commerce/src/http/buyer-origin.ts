// Which site a buyer request comes from (Plan 98). A browser names the site in
// `Origin`, and the payment frame names the page that embeds it. Both must be
// Kiji's own pages or a site of the storefront; every other site is refused.
// A request with neither, such as one of a merchant's server, has no site.
import { CHECKOUT_PARENT_HEADER } from "@kiji-kinetics/checkout/frame-origin";

import { matchRoute, isBuyerRoute, type BuyerRoute } from "../http-routes.ts";
import type { HttpRouteContext } from "./context.ts";
import { jsonResponse } from "./responses.ts";

type StorefrontRoute = Readonly<{ merchantId: string; storefrontId: string }>;

/** The sites that may embed the storefront's payment frame. */
export function frameAncestors(
  ctx: HttpRouteContext,
  route: StorefrontRoute,
): readonly string[] {
  return [
    ...ctx.firstPartyOrigins,
    ...ctx.authority.readSiteOrigins(route.merchantId, route.storefrontId)
      .siteOrigins,
  ];
}

/** The site of a request that is not the engine's own address, or none. */
function otherSite(request: Request): string | undefined {
  const origin = request.headers.get("origin");
  if (origin === null) return undefined;
  try {
    return new URL(origin).host === new URL(request.url).host
      ? undefined
      : origin;
  } catch {
    // `null`: a sandboxed frame or a local file. It is no site.
    return origin;
  }
}

/** Answers the request of an allowed site, and refuses every other site. */
export async function fromAllowedSite(
  ctx: HttpRouteContext,
  request: Request,
  route: BuyerRoute,
  respond: () => Promise<Response>,
): Promise<Response> {
  // A product image needs no session, and any page may show it.
  if (route.kind === "read_storefront_media") return respond();
  const site = otherSite(request);
  const parent = request.headers.get(CHECKOUT_PARENT_HEADER) ?? undefined;
  if (site === undefined && parent === undefined) return respond();
  const allowed = frameAncestors(ctx, route);
  if (
    (site !== undefined && !allowed.includes(site)) ||
    (parent !== undefined && !allowed.includes(parent))
  ) {
    const refused = jsonResponse(403, {
      message: "This site is not a site of the storefront",
      code: "site_origin_refused",
    });
    refused.headers.append("vary", "Origin");
    return refused;
  }
  const response = await respond();
  return site === undefined ? response : readableBy(site, response);
}

/** The browser asks before it sends a buyer request from another site. */
export function buyerPreflight(
  ctx: HttpRouteContext,
  request: Request,
  pathname: string,
): Response {
  const method = request.headers.get("access-control-request-method") ?? "";
  const route = matchRoute(pathname, method)?.route;
  const site = otherSite(request);
  if (
    route === undefined ||
    !isBuyerRoute(route) ||
    site === undefined ||
    !frameAncestors(ctx, route).includes(site)
  )
    return new Response(null, { status: 403, headers: { vary: "Origin" } });
  return readableBy(
    site,
    new Response(null, {
      status: 204,
      headers: {
        "access-control-allow-methods": method,
        "access-control-allow-headers": "authorization, content-type",
        "access-control-max-age": "600",
      },
    }),
  );
}

function readableBy(site: string, response: Response): Response {
  const headers = new Headers(response.headers);
  headers.set("access-control-allow-origin", site);
  headers.append("vary", "Origin");
  return new Response(response.body, {
    status: response.status,
    headers,
  });
}
