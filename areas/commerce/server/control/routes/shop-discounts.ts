import {
  authorizeMerchantRead,
  resolveMerchantControlContext,
} from "@kiji-kinetics/area-commerce-contract/server/merchant-control";
import { parseShopDiscountDraft } from "@kiji-kinetics/control-api";
import { admitUserMutation } from "@kiji-kinetics/control/worker/admission/control-mutation";
import { authorizeOrganisationRequest } from "@kiji-kinetics/control/worker/authorization";
import {
  controlError,
  controlJson,
  readJsonRecord,
} from "@kiji-kinetics/control/worker/http";
import { recordCommerceMutationReceipt } from "@kiji-kinetics/control/worker/mutation-receipt";
import type { Env } from "@kiji-kinetics/kernel/env";

import {
  createShopDiscount,
  readShopDiscounts,
  turnOffShopDiscount,
} from "../../shop-discounts";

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
  const authorized = await authorizeOrganisationRequest(
    request,
    env,
    route.organisationIdRaw,
    "admin",
    true,
  );
  if (!authorized.ok) return authorized.response;
  const path = `/v1/control/organisations/${authorized.organisationId}/commerce/discounts`;
  const admitted = await admitUserMutation({
    request,
    env,
    authorized,
    body: body.value,
    boundary: "unversioned",
    user: "before_replay",
    route: discountIdRaw === null ? path : `${path}/${discountIdRaw}/off`,
    operation: discountIdRaw === null ? "discount.create" : "discount.turn_off",
  });
  if (admitted instanceof Response) return admitted;
  const { boundary, scope, user: identity } = admitted;
  const context = await resolveMerchantControlContext(env, authorized);
  if (context instanceof Response) return context;
  const now = Date.now();
  const key = `portal_${boundary.idempotencyKey}`;
  const changed =
    draft === null
      ? await turnOffShopDiscount(
          context,
          decodeURIComponent(discountIdRaw ?? ""),
          key,
        )
      : await createShopDiscount(context, draft, key, now);
  if (!changed.ok) {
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
  }
  const responseBody = { ok: true, discountId: changed.discountId };
  const receipt = await recordCommerceMutationReceipt({
    authorized,
    identity,
    scope,
    boundary,
    request,
    responseBody,
    now,
  });
  if (!receipt.ok) return controlError(receipt.error.code, 409);
  return controlJson(responseBody);
}
