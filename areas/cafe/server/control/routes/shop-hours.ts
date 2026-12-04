import type { Env } from "@kiji-kinetics/kernel/env";
import { authorizeOrganisationRequest } from "@kiji-kinetics/control/worker/authorization";
import {
  controlError,
  controlJson,
  readJsonRecord,
} from "@kiji-kinetics/control/worker/http";
import { readShopHoursView } from "@kiji-kinetics/tenancy/data/shop-hours";
import { saveShopHoursWithOrderPage } from "../../shop-hours-save";

/**
 * The opening hours of the shop (Plan 102):
 *
 *   GET  …/shop-hours   the week and the special days (viewer)
 *   PUT  …/shop-hours   replaces them (operator), and sends them to the QR
 *                       order page; the answer says how that went
 *
 * A save of the stored hours writes nothing, so a repeat of a request is safe.
 */

export type ShopHoursControlRoute = Readonly<{
  kind: "shopHours";
  organisationIdRaw: string;
}>;

const SHOP_HOURS_PATH = /^\/v1\/control\/organisations\/([^/]+)\/shop-hours$/u;

export function matchShopHoursControlRoute(
  pathname: string,
): ShopHoursControlRoute | null {
  const match = SHOP_HOURS_PATH.exec(pathname);
  return match?.[1] === undefined
    ? null
    : { kind: "shopHours", organisationIdRaw: decodeURIComponent(match[1]) };
}

export async function handleShopHoursControlRoute(
  request: Request,
  env: Env,
  route: ShopHoursControlRoute,
): Promise<Response> {
  if (request.method === "GET") {
    const authorized = await authorizeOrganisationRequest(
      request,
      env,
      route.organisationIdRaw,
      "viewer",
      false,
    );
    if (!authorized.ok) return authorized.response;
    return controlJson(
      await readShopHoursView(
        authorized.executionScope.database,
        authorized.organisationId,
        Date.now(),
      ),
    );
  }
  if (request.method !== "PUT") return controlError("method_not_allowed", 405);
  const authorized = await authorizeOrganisationRequest(
    request,
    env,
    route.organisationIdRaw,
    "operator",
    true,
  );
  if (!authorized.ok) return authorized.response;
  const body = await readJsonRecord(request);
  if (!body.ok) return controlError("shop_hours_invalid", 422);
  const now = Date.now();
  const saved = await saveShopHoursWithOrderPage({
    env,
    scope: authorized.executionScope,
    save: body.value,
    userId: authorized.authenticated.session.userId,
    now,
  });
  if (!saved.ok) return controlError(saved.error, 422);
  const view = await readShopHoursView(
    authorized.executionScope.database,
    authorized.organisationId,
    now,
  );
  return controlJson({ ...view, orderPage: saved.value.orderPage });
}
