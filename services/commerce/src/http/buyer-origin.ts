import { CHECKOUT_PARENT_HEADER } from "@kiji-kinetics/checkout/frame-origin";

import { matchRoute, isBuyerRoute, type BuyerRoute } from "../http-routes.ts";
import type { HttpRouteContext } from "./context.ts";
import { jsonResponse } from "./responses.ts";

function otherSite(request: Request): string | undefined {
  const origin = request.headers.get("origin");
  if (origin === null) return undefined;
  try {
    return new URL(origin).host === new URL(request.url).host
      ? undefined
      : origin;
  } catch {
    return origin;
  }
}

export async function fromAllowedSite(
  ctx: HttpRouteContext,
  request: Request,
  route: BuyerRoute,
  respond: () => Promise<Response>,
): Promise<Response> {
  if (route.kind === "read_storefront_media") return respond();
  const site = otherSite(request);
  const parent = request.headers.get(CHECKOUT_PARENT_HEADER) ?? undefined;
  if (site === undefined && parent === undefined) return respond();
  const allowed = ctx.firstPartyOrigins;
  if (
    (site !== undefined && !allowed.includes(site)) ||
    (parent !== undefined && !allowed.includes(parent))
  ) {
    const refused = jsonResponse(403, {
      message: "This site is not one of Kiji's own pages",
      code: "site_origin_refused",
    });
    refused.headers.append("vary", "Origin");
    return refused;
  }
  const response = await respond();
  return site === undefined ? response : readableBy(site, response);
}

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
    !ctx.firstPartyOrigins.includes(site)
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
