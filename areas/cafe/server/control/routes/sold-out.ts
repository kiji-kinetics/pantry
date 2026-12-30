import { readCafeSoldOutMenu } from "@kiji-kinetics/area-cafe-contract/server/order-queue-commands";
import type { Env } from "@kiji-kinetics/kernel/env";
import { authorizeMerchantRead } from "@kiji-kinetics/area-commerce-contract/server/merchant-control";
import { controlError, controlJson } from "@kiji-kinetics/control/worker/http";
import { isIanaTimezone } from "@kiji-kinetics/control-api";
import { readSellOutAsksToday } from "@kiji-kinetics/area-cafe-contract/server/sell-outs";
import type { Variant } from "@kiji-kinetics/type-utils";

/**
 * The reads of "sold out today" (Plan 40B phase 3) and of the customers who
 * ask for a sold-out product (Plan 106), for the order queue page and the
 * Register. The changes are the operations `sold_out.mark`,
 * `sell_out_ask.record` and `sell_out_ask.withdraw` (FND-12).
 */
export type SoldOutControlRoute =
  | Readonly<{ kind: "soldOutItems"; organisationIdRaw: string }>
  | Readonly<{
      kind: "sellOutAsks";
      organisationIdRaw: string;
      variantIdRaw: string;
    }>;

export function matchSoldOutControlRoute(
  pathname: string,
): SoldOutControlRoute | null {
  const asks =
    /^\/v1\/control\/organisations\/([^/]+)\/commerce\/sold-out\/([^/]+)\/asks$/u.exec(
      pathname,
    );
  if (asks !== null)
    return {
      kind: "sellOutAsks",
      organisationIdRaw: asks[1] ?? "",
      variantIdRaw: decodeURIComponent(asks[2] ?? ""),
    };
  const items =
    /^\/v1\/control\/organisations\/([^/]+)\/commerce\/sold-out$/u.exec(
      pathname,
    );
  return items === null
    ? null
    : { kind: "soldOutItems", organisationIdRaw: items[1] ?? "" };
}

export function handleSoldOutControlRoute(
  request: Request,
  env: Env,
  route: SoldOutControlRoute,
): Promise<Response> {
  if (request.method !== "GET")
    return Promise.resolve(controlError("method_not_allowed", 405));
  return route.kind === "soldOutItems"
    ? readSoldOutItems(request, env, route.organisationIdRaw)
    : readAsks(request, env, route);
}

/**
 * Plan 106: the customers who asked today for one product that is off sale,
 * for the Register's sold-out key.
 */
async function readAsks(
  request: Request,
  env: Env,
  route: Variant<SoldOutControlRoute, "sellOutAsks">,
): Promise<Response> {
  const timeZone = new URL(request.url).searchParams.get("timeZone");
  if (!isIanaTimezone(timeZone))
    return controlError("sell_out_ask_invalid", 422);
  const read = await authorizeMerchantRead(
    request,
    env,
    route.organisationIdRaw,
    "operator",
  );
  if (read instanceof Response) return read;
  const asks = await readSellOutAsksToday(
    read.context,
    route.variantIdRaw,
    timeZone,
    Date.now(),
  );
  return asks === "unavailable"
    ? controlError("commerce_unavailable", 503)
    : controlJson({ ok: true, asksToday: asks });
}

async function readSoldOutItems(
  request: Request,
  env: Env,
  organisationIdRaw: string,
): Promise<Response> {
  const read = await authorizeMerchantRead(
    request,
    env,
    organisationIdRaw,
    "operator",
  );
  if (read instanceof Response) return read;
  const { context } = read;
  const menu = await readCafeSoldOutMenu(context, env.COMMERCE_BASE_URL);
  if (menu === null) return controlError("commerce_unavailable", 503);
  return controlJson({ ok: true, items: menu.items });
}
