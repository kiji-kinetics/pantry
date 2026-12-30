import { authorizeMerchantRead } from "@kiji-kinetics/area-commerce-contract/server/merchant-control";
import { controlError, controlJson } from "@kiji-kinetics/control/worker/http";
import type { Env } from "@kiji-kinetics/kernel/env";

import { readShopLocationSetting } from "../../shop-location";

/**
 * The location of the shop on the Hours & roster page (Plan 170 phase 4).
 * Each member reads it here, as each member reads the shop hours: buyers read
 * the same address. An admin sets or removes it with the operation
 * `shop_location.set` (FND-12).
 */
export type ShopLocationControlRoute = Readonly<{
  kind: "shopLocation";
  organisationIdRaw: string;
}>;

export function matchShopLocationControlRoute(
  pathname: string,
): ShopLocationControlRoute | null {
  const match =
    /^\/v1\/control\/organisations\/([^/]+)\/commerce\/shop-location$/u.exec(
      pathname,
    );
  return match === null
    ? null
    : { kind: "shopLocation", organisationIdRaw: match[1] ?? "" };
}

export function handleShopLocationControlRoute(
  request: Request,
  env: Env,
  route: ShopLocationControlRoute,
): Promise<Response> {
  if (request.method === "GET")
    return readLocation(request, env, route.organisationIdRaw);
  return Promise.resolve(controlError("method_not_allowed", 405));
}

async function readLocation(
  request: Request,
  env: Env,
  organisationIdRaw: string,
): Promise<Response> {
  const read = await authorizeMerchantRead(
    request,
    env,
    organisationIdRaw,
    "viewer",
  );
  if (read instanceof Response) return read;
  const shopLocation = await readShopLocationSetting(read.context);
  if (shopLocation === null) return controlError("commerce_unavailable", 503);
  return controlJson({ ok: true, shopLocation });
}
