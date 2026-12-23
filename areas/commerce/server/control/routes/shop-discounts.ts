import { authorizeMerchantRead } from "@kiji-kinetics/area-commerce-contract/server/merchant-control";
import { controlError, controlJson } from "@kiji-kinetics/control/worker/http";
import type { Env } from "@kiji-kinetics/kernel/env";

import { readShopDiscounts } from "../../shop-discounts";

/**
 * The Discounts page (Plan 190 phase 3). Staff read the discounts. The
 * operations `discount.create` and `discount.turn_off` change them (FND-12).
 */
export type ShopDiscountsControlRoute = Readonly<{
  kind: "shopDiscounts";
  organisationIdRaw: string;
}>;

export function matchShopDiscountsControlRoute(
  pathname: string,
): ShopDiscountsControlRoute | null {
  const match =
    /^\/v1\/control\/organisations\/([^/]+)\/commerce\/discounts$/u.exec(
      pathname,
    );
  return match === null
    ? null
    : {
        kind: "shopDiscounts",
        organisationIdRaw: match[1] ?? "",
      };
}

export function handleShopDiscountsControlRoute(
  request: Request,
  env: Env,
  route: ShopDiscountsControlRoute,
): Promise<Response> {
  return request.method === "GET"
    ? readDiscounts(request, env, route.organisationIdRaw)
    : Promise.resolve(controlError("method_not_allowed", 405));
}

async function readDiscounts(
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
  const discounts = await readShopDiscounts(read.context, Date.now());
  if (discounts === null) return controlError("commerce_unavailable", 503);
  return controlJson({ ok: true, discounts });
}
