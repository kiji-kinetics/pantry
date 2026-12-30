import {
  orderAheadIsPaused,
  readOrderAhead,
} from "@kiji-kinetics/area-cafe-contract/server/order-ahead-commands";
import { authorizeMerchantRead } from "@kiji-kinetics/area-commerce-contract/server/merchant-control";
import { controlError, controlJson } from "@kiji-kinetics/control/worker/http";
import type { Env } from "@kiji-kinetics/kernel/env";

/**
 * Order ahead (Plan 104): the settings of the café for a pickup time that
 * the buyer chooses, as the Menu items sheet reads them. The changes are the
 * operations `order_ahead.set` and `order_ahead.pause` (FND-12).
 */
export type OrderAheadControlRoute = Readonly<{
  kind: "orderAhead";
  organisationIdRaw: string;
}>;

export function matchOrderAheadControlRoute(
  pathname: string,
): OrderAheadControlRoute | null {
  const match =
    /^\/v1\/control\/organisations\/([^/]+)\/commerce\/order-ahead$/u.exec(
      pathname,
    );
  return match === null
    ? null
    : { kind: "orderAhead", organisationIdRaw: match[1] ?? "" };
}

export async function handleOrderAheadControlRoute(
  request: Request,
  env: Env,
  route: OrderAheadControlRoute,
): Promise<Response> {
  if (request.method !== "GET") return controlError("method_not_allowed", 405);
  const read = await authorizeMerchantRead(
    request,
    env,
    route.organisationIdRaw,
    "operator",
  );
  if (read instanceof Response) return read;
  const settings = await readOrderAhead(read.context);
  if (settings === null) return controlError("commerce_unavailable", 503);
  return controlJson({
    ok: true,
    revision: settings.revision,
    policy: settings.policy,
    timeZone: settings.timeZone,
    paused: orderAheadIsPaused(settings.policy, Date.now()),
  });
}
