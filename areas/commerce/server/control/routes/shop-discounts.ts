import { authorizeMerchantRead } from "@kiji-kinetics/area-commerce-contract/server/merchant-control";
import { parseShopDiscountDraft } from "@kiji-kinetics/control-api";
import {
  controlError,
  controlJson,
  readJsonRecord,
} from "@kiji-kinetics/control/worker/http";
import type { Env } from "@kiji-kinetics/kernel/env";

import {
  createShopDiscount,
  readShopDiscounts,
  turnOffShopDiscount,
} from "../../shop-discounts";
import { changeShopSetting } from "./shop-setting";

/**
 * The Discounts page (Plan 190 phase 3). Staff read the discounts. An admin
 * creates one and turns one off.
 */
export type ShopDiscountsControlRoute = Readonly<{
  kind: "shopDiscounts";
  organisationIdRaw: string;
  /** The discount that a request turns off; null for the list. */
  discountIdRaw: string | null;
}>;

export function matchShopDiscountsControlRoute(
  pathname: string,
): ShopDiscountsControlRoute | null {
  const match =
    /^\/v1\/control\/organisations\/([^/]+)\/commerce\/discounts(?:\/([^/]+)\/off)?$/u.exec(
      pathname,
    );
  return match === null
    ? null
    : {
        kind: "shopDiscounts",
        organisationIdRaw: match[1] ?? "",
        discountIdRaw: match[2] ?? null,
      };
}

export function handleShopDiscountsControlRoute(
  request: Request,
  env: Env,
  route: ShopDiscountsControlRoute,
): Promise<Response> {
  if (request.method === "GET" && route.discountIdRaw === null)
    return readDiscounts(request, env, route.organisationIdRaw);
  if (request.method === "POST") return changeDiscounts(request, env, route);
  return Promise.resolve(controlError("method_not_allowed", 405));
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

async function changeDiscounts(
  request: Request,
  env: Env,
  route: ShopDiscountsControlRoute,
): Promise<Response> {
  const body = await readJsonRecord(request);
  if (!body.ok) return controlError("discount_invalid", 422);
  const { discountIdRaw } = route;
  const draft =
    discountIdRaw === null ? parseShopDiscountDraft(body.value) : null;
  if (discountIdRaw === null && draft === null)
    return controlError("discount_invalid", 422);
  const turnsOff = discountIdRaw !== null;
  return changeShopSetting(request, env, {
    organisationIdRaw: route.organisationIdRaw,
    path: turnsOff ? `discounts/${discountIdRaw}/off` : "discounts",
    operation: turnsOff ? "discount.turn_off" : "discount.create",
    body: body.value,
    run: async (context, idempotencyKey, now) => {
      const key = `portal_${idempotencyKey}`;
      const changed =
        draft === null
          ? await turnOffShopDiscount(
              context,
              decodeURIComponent(discountIdRaw ?? ""),
              key,
            )
          : await createShopDiscount(context, draft, key, now);
      if (changed.ok) return { discountId: changed.discountId };
      switch (changed.code) {
        case "commerce_unavailable":
          return controlError(changed.code, 503);
        case "discount_invalid":
          return controlError(changed.code, 422);
        case "discount_not_found":
          return controlError(changed.code, 404);
        default:
          return controlError(changed.code, 409);
      }
    },
  });
}
