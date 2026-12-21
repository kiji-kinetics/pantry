import type { Env } from "@kiji-kinetics/kernel/env";
import { resolveMerchantControlContext } from "@kiji-kinetics/area-commerce-contract/server/merchant-control";
import { authorizeOrganisationRequest } from "@kiji-kinetics/control/worker/authorization";
import { controlError, controlJson } from "@kiji-kinetics/control/worker/http";
import { readOrderPackingSlip } from "../../order-packing-slip";
import { readOrderPayments, readOrdersNeedingReview } from "../../order-review";

/**
 * The Orders reads of Plan 98: the items that need review, and the payments
 * of one order. The packing slip of one order is here too (Plan 190 phase 2).
 * Staff who work the orders may read them, and a viewer may not, as with the
 * Payments page. A change goes through the commerce actions route and waits
 * for an owner or admin approval.
 */
export type OrderReviewControlRoute =
  | Readonly<{ kind: "ordersNeedingReview"; organisationIdRaw: string }>
  | Readonly<{
      kind: "orderPayments" | "orderPackingSlip";
      organisationIdRaw: string;
      orderId: string;
    }>;

export function matchOrderReviewControlRoute(
  pathname: string,
): OrderReviewControlRoute | null {
  const review =
    /^\/v1\/control\/organisations\/([^/]+)\/commerce\/needs-review$/u.exec(
      pathname,
    );
  if (review !== null)
    return { kind: "ordersNeedingReview", organisationIdRaw: review[1] ?? "" };
  const order =
    /^\/v1\/control\/organisations\/([^/]+)\/commerce\/orders\/([^/]+)\/(payments|packing-slip)$/u.exec(
      pathname,
    );
  return order === null
    ? null
    : {
        kind: order[3] === "payments" ? "orderPayments" : "orderPackingSlip",
        organisationIdRaw: order[1] ?? "",
        orderId: decodeURIComponent(order[2] ?? ""),
      };
}

export async function handleOrderReviewControlRoute(
  request: Request,
  env: Env,
  route: OrderReviewControlRoute,
): Promise<Response> {
  if (request.method !== "GET") return controlError("method_not_allowed", 405);
  const authorized = await authorizeOrganisationRequest(
    request,
    env,
    route.organisationIdRaw,
    "operator",
    false,
  );
  if (!authorized.ok) return authorized.response;
  const context = await resolveMerchantControlContext(env, authorized);
  if (context instanceof Response) return context;
  const read =
    route.kind === "ordersNeedingReview"
      ? await readOrdersNeedingReview(context.client, context.merchantId)
      : await (
          route.kind === "orderPayments"
            ? readOrderPayments
            : readOrderPackingSlip
        )(context.client, context.merchantId, route.orderId);
  if (!read.ok)
    return controlError(
      read.error.code,
      read.error.code === "commerce_order_not_found" ? 404 : 503,
    );
  return controlJson({ ok: true, ...read.value });
}
