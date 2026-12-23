import type { Env } from "@kiji-kinetics/kernel/env";
import { authorizeOrganisationRequest } from "@kiji-kinetics/control/worker/authorization";
import {
  controlError,
  controlJson,
} from "@kiji-kinetics/control/worker/http";
import { readShopHoursView } from "../../data/shop-hours";

/**
 * The opening hours of the shop (Plan 102):
 *
 *   GET  …/shop-hours   the week and the special days (viewer)
 *
 * The operation `shop_hours.change` changes them (FND-12).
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
  if (request.method !== "GET") return controlError("method_not_allowed", 405);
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
