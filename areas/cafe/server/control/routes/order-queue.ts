import { readCafeVariantPhotos } from "@kiji-kinetics/area-cafe-contract/server/menu-publication";
import { isOrderQueueAction } from "@kiji-kinetics/control-api";

import { signalShopScreens } from "../../menu-screen-signal";
import {
  advanceOrderQueueEntry,
  presentOrderQueueEntry,
} from "@kiji-kinetics/area-cafe-contract/server/order-queue-commands";
import {
  authorizeOrderQueueSocketRequest,
  type OrderQueueSocketRoute,
} from "../admission/order-queue";
import { requireActiveOrganisationActor } from "@kiji-kinetics/actor-runtime/actors/actor-router";
import type { Env } from "@kiji-kinetics/kernel/env";
import { admitUserMutation } from "@kiji-kinetics/control/worker/admission/control-mutation";
import {
  authorizeMerchantRead,
  resolveMerchantControlContext,
} from "@kiji-kinetics/area-commerce-contract/server/merchant-control";
import { authorizeOrganisationRequest } from "@kiji-kinetics/control/worker/authorization";
import {
  controlError,
  controlJson,
  readJsonRecord,
} from "@kiji-kinetics/control/worker/http";
import { recordCommerceMutationReceipt } from "@kiji-kinetics/control/worker/mutation-receipt";
import type { Variant } from "@kiji-kinetics/type-utils";

/** The staff order queue on the page (Plan 40B phase 3). */
export type OrderQueueControlRoute =
  | Readonly<{ kind: "orderQueue"; organisationIdRaw: string }>
  | Readonly<{
      kind: "orderQueueAdvance";
      organisationIdRaw: string;
      fulfillmentIdRaw: string;
    }>;

export function matchOrderQueueControlRoute(
  pathname: string,
): OrderQueueControlRoute | null {
  const queue =
    /^\/v1\/control\/organisations\/([^/]+)\/commerce\/order-queue$/u.exec(
      pathname,
    );
  if (queue !== null)
    return { kind: "orderQueue", organisationIdRaw: queue[1] ?? "" };
  const advance =
    /^\/v1\/control\/organisations\/([^/]+)\/commerce\/order-queue\/([^/]+)\/advance$/u.exec(
      pathname,
    );
  return advance === null
    ? null
    : {
        kind: "orderQueueAdvance",
        organisationIdRaw: advance[1] ?? "",
        fulfillmentIdRaw: decodeURIComponent(advance[2] ?? ""),
      };
}

export function handleOrderQueueControlRoute(
  request: Request,
  env: Env,
  route: OrderQueueControlRoute,
): Promise<Response> {
  return route.kind === "orderQueue"
    ? readOrderQueue(request, env, route.organisationIdRaw)
    : advanceOrder(request, env, route);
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

async function advanceOrder(
  request: Request,
  env: Env,
  route: Variant<OrderQueueControlRoute, "orderQueueAdvance">,
): Promise<Response> {
  if (request.method !== "POST") return controlError("method_not_allowed", 405);
  const authorized = await authorizeOrganisationRequest(
    request,
    env,
    route.organisationIdRaw,
    "operator",
    true,
  );
  if (!authorized.ok) return authorized.response;
  const body = await readJsonRecord(request);
  if (!body.ok || !isOrderQueueAction(body.value.action))
    return controlError("order_queue_request_invalid", 422);
  const action = body.value.action;
  const admitted = await admitUserMutation({
    request,
    env,
    authorized,
    body: body.value,
    boundary: "unversioned",
    user: "before_replay",
    route: `/v1/control/organisations/${authorized.organisationId}/commerce/order-queue/${route.fulfillmentIdRaw}/advance`,
    operation: `order_queue.${action}`,
  });
  if (admitted instanceof Response) return admitted;
  const { boundary, scope, user: identity } = admitted;
  const context = await resolveMerchantControlContext(env, authorized);
  if (context instanceof Response) return context;
  const moved = await advanceOrderQueueEntry(
    context,
    route.fulfillmentIdRaw,
    action,
    boundary.idempotencyKey,
  );
  if (!moved.ok) {
    switch (moved.code) {
      case "commerce_unavailable":
        return controlError(moved.code, 503);
      case "order_queue_refused":
        return controlJson(
          {
            ok: false,
            error: moved.code,
            step: moved.step,
            detail: moved.detail,
            field: moved.field,
          },
          409,
        );
      default:
        return controlError(moved.code, 409);
    }
  }
  const responseBody = { ok: true, action };
  const receipt = await recordCommerceMutationReceipt({
    authorized,
    identity,
    scope,
    boundary,
    request,
    responseBody,
    now: Date.now(),
  });
  if (!receipt.ok) return controlError(receipt.error.code, 409);
  // The pickup board and the other pages show the move now; Commerce's event
  // follows.
  await signalShopScreens(env, authorized.organisationId, "orders");
  return controlJson(responseBody);
}
