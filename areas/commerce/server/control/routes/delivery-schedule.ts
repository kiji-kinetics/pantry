import { authorizeMerchantRead } from "@kiji-kinetics/area-commerce-contract/server/merchant-control";
import { controlError, controlJson } from "@kiji-kinetics/control/worker/http";
import type { Env } from "@kiji-kinetics/kernel/env";

import { readShopDeliverySchedule } from "../../delivery-schedule";

/**
 * The delivery schedule on the Orders page (Plan 190 phase 1). Staff read it
 * here. An admin changes it with the operation `delivery_schedule.set`
 * (FND-12). A shop that does not ship has `schedule: null`.
 */
export type DeliveryScheduleControlRoute = Readonly<{
  kind: "deliverySchedule";
  organisationIdRaw: string;
}>;

export function matchDeliveryScheduleControlRoute(
  pathname: string,
): DeliveryScheduleControlRoute | null {
  const match =
    /^\/v1\/control\/organisations\/([^/]+)\/commerce\/delivery-schedule$/u.exec(
      pathname,
    );
  return match === null
    ? null
    : { kind: "deliverySchedule", organisationIdRaw: match[1] ?? "" };
}

export function handleDeliveryScheduleControlRoute(
  request: Request,
  env: Env,
  route: DeliveryScheduleControlRoute,
): Promise<Response> {
  if (request.method === "GET")
    return readSchedule(request, env, route.organisationIdRaw);
  return Promise.resolve(controlError("method_not_allowed", 405));
}

async function readSchedule(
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
  const schedule = await readShopDeliverySchedule(read.context);
  if (schedule === null) return controlError("commerce_unavailable", 503);
  return controlJson({
    ok: true,
    schedule: schedule === "none" ? null : schedule,
  });
}
