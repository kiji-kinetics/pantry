import { readCafeVariantPhotos } from "@kiji-kinetics/area-cafe-contract/server/menu-publication";

import { presentOrderQueueEntry } from "@kiji-kinetics/area-cafe-contract/server/order-queue-commands";
import {
  authorizeOrderQueueSocketRequest,
  type OrderQueueSocketRoute,
} from "../admission/order-queue";
import { requireActiveOrganisationActor } from "@kiji-kinetics/actor-runtime/actors/actor-router";
import type { Env } from "@kiji-kinetics/kernel/env";
import { authorizeMerchantRead } from "@kiji-kinetics/area-commerce-contract/server/merchant-control";
import { controlError, controlJson } from "@kiji-kinetics/control/worker/http";

/**
 * The staff order queue on the page (Plan 40B phase 3). A step of an order is
 * the operation `order_queue.advance` (FND-12).
 */
export type OrderQueueControlRoute = Readonly<{
  kind: "orderQueue";
  organisationIdRaw: string;
}>;

export function matchOrderQueueControlRoute(
  pathname: string,
): OrderQueueControlRoute | null {
  const queue =
    /^\/v1\/control\/organisations\/([^/]+)\/commerce\/order-queue$/u.exec(
      pathname,
    );
  return queue === null
    ? null
    : { kind: "orderQueue", organisationIdRaw: queue[1] ?? "" };
}

export function handleOrderQueueControlRoute(
  request: Request,
  env: Env,
  route: OrderQueueControlRoute,
): Promise<Response> {
  return readOrderQueue(request, env, route.organisationIdRaw);
}

/** The page's signal socket: the Organisation Actor checks it again and keeps it. */
export async function handleOrderQueueSocketRoute(
  request: Request,
  env: Env,
  route: OrderQueueSocketRoute,
): Promise<Response> {
  const authorized = await authorizeOrderQueueSocketRequest(
    request,
    env,
    route,
  );
  if (!authorized.ok) return authorized.response;
  try {
    const organisation = await requireActiveOrganisationActor({
      env,
      organisationId: route.organisationId,
      now: Date.now(),
    });
    return await organisation.fetch(request);
  } catch {
    return controlError("order_queue_signal_unavailable", 503);
  }
}

async function readOrderQueue(
  request: Request,
  env: Env,
  organisationIdRaw: string,
): Promise<Response> {
  if (request.method !== "GET") return controlError("method_not_allowed", 405);
  const read = await authorizeMerchantRead(
    request,
    env,
    organisationIdRaw,
    "operator",
  );
  if (read instanceof Response) return read;
  const { context } = read;
  const [queue, photos] = await Promise.all([
    context.client.readPickupQueue(context.merchantId),
    readCafeVariantPhotos(
      context.client,
      context.merchantId,
      env.COMMERCE_BASE_URL,
    ),
  ]);
  if (!queue.ok) return controlError("commerce_unavailable", 503);
  return controlJson({
    ok: true,
    entries: queue.value.entries.map((entry) =>
      presentOrderQueueEntry(entry, photos),
    ),
  });
}
