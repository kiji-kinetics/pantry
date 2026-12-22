import { authorizeMerchantRead } from "@kiji-kinetics/area-commerce-contract/server/merchant-control";
import { parseSetCommerceStorefrontDeliveryScheduleV1 } from "@kiji-kinetics/commerce-contracts/records/api-delivery-schedule";
import {
  controlError,
  controlJson,
  readJsonRecord,
} from "@kiji-kinetics/control/worker/http";
import type { Env } from "@kiji-kinetics/kernel/env";

import {
  changeShopDeliverySchedule,
  readShopDeliverySchedule,
} from "../../delivery-schedule";
import { changeShopSetting } from "./shop-setting";

/**
 * The delivery schedule on the Orders page (Plan 190 phase 1). Staff read it,
 * and an admin changes it. A shop that does not ship has `schedule: null`.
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
  if (request.method === "PUT")
    return changeSchedule(request, env, route.organisationIdRaw);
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

async function changeSchedule(
  request: Request,
  env: Env,
  organisationIdRaw: string,
): Promise<Response> {
  const body = await readJsonRecord(request);
  const change = body.ok
    ? parseSetCommerceStorefrontDeliveryScheduleV1(body.value)
    : null;
  if (!body.ok || change?.ok !== true)
    return controlError("delivery_schedule_invalid", 422);
  const { policy, expectedRevision } = change.value;
  return changeShopSetting(request, env, {
    organisationIdRaw,
    path: "delivery-schedule",
    operation: "delivery_schedule.set",
    body: body.value,
    run: async (context) => {
      const changed = await changeShopDeliverySchedule(
        context,
        policy,
        expectedRevision,
      );
      if (changed.ok) return { schedule: changed.schedule };
      switch (changed.code) {
        case "commerce_unavailable":
          return controlError(changed.code, 503);
        case "delivery_schedule_invalid":
          return controlError(changed.code, 422);
        default:
          return controlError(changed.code, 409);
      }
    },
  });
}
