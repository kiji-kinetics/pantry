import { authorizeMerchantRead } from "@kiji-kinetics/area-commerce-contract/server/merchant-control";
import { parseSetCommerceShopLocationV1 } from "@kiji-kinetics/commerce-contracts/records/api-shop-location";
import {
  controlError,
  controlJson,
  readJsonRecord,
} from "@kiji-kinetics/control/worker/http";
import type { Env } from "@kiji-kinetics/kernel/env";

import {
  readShopLocationSetting,
  setShopLocation,
  type ShopLocationChange,
} from "../../shop-location";
import { changeShopSetting } from "./shop-setting";

/**
 * The location of the shop on the Hours & roster page (Plan 170 phase 4).
 * Each member reads it, as each member reads the shop hours: buyers read the
 * same address. An admin sets it, or removes it with `location: null`.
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
  if (request.method === "PUT")
    return changeLocation(request, env, route.organisationIdRaw);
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

async function changeLocation(
  request: Request,
  env: Env,
  organisationIdRaw: string,
): Promise<Response> {
  const body = await readJsonRecord(request);
  if (!body.ok) return wrongField("body");
  return changeShopSetting(request, env, {
    organisationIdRaw,
    path: "shop-location",
    operation: "shop_location.set",
    body: body.value,
    run: async (context) => {
      const change = parseSetCommerceShopLocationV1(body.value);
      if (!change.ok) return wrongField(change.error.field);
      const changed = await setShopLocation(context, change.value);
      return changed.ok
        ? { shopLocation: changed.setting }
        : locationRefusal(changed);
    },
  });
}

/** The form shows the refusal at the field that `field` names. */
function wrongField(field: string): Response {
  return controlJson({ ok: false, error: "shop_location_invalid", field }, 422);
}

function locationRefusal(
  refusal: Extract<ShopLocationChange, { ok: false }>,
): Response {
  switch (refusal.code) {
    case "shop_location_invalid":
      return wrongField(refusal.field);
    case "commerce_unavailable":
      return controlError(refusal.code, 503);
    default:
      return controlError(refusal.code, 409);
  }
}
