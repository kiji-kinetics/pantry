import type { PaymentsDay } from "@kiji-kinetics/control-api";

import type { Env } from "@kiji-kinetics/kernel/env";
import { resolveMerchantControlContext } from "@kiji-kinetics/area-commerce-contract/server/merchant-control";
import { authorizeOrganisationRequest } from "@kiji-kinetics/control/worker/authorization";
import { controlError, controlJson } from "@kiji-kinetics/control/worker/http";
import { readPaymentWindow } from "./failed-payments";

export type CommercePaymentsControlRoute = Readonly<{
  kind: "commercePayments";
  organisationIdRaw: string;
}>;

export function matchCommercePaymentsControlRoute(
  pathname: string,
): CommercePaymentsControlRoute | null {
  const route =
    /^\/v1\/control\/organisations\/([^/]+)\/commerce\/payments$/u.exec(
      pathname,
    );
  return route === null
    ? null
    : { kind: "commercePayments", organisationIdRaw: route[1] ?? "" };
}

export async function handleCommercePaymentsControlRoute(
  request: Request,
  env: Env,
  route: CommercePaymentsControlRoute,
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
  const window = readPaymentWindow(new URL(request.url).searchParams);
  if (window === null) return controlError("payments_window_invalid", 422);
  const context = await resolveMerchantControlContext(env, authorized);
  if (context instanceof Response) return context;
  const payments = await context.client.readPayments(context.merchantId, {
    start: new Date(window.from).toISOString(),
    end: new Date(window.to).toISOString(),
  });
  if (!payments.ok) return controlError("commerce_unavailable", 503);
  const day: PaymentsDay = {
    truncated: payments.value.truncated,
    steps: payments.value.steps,
    waiting: (payments.value.waiting ?? []).map((waiting) => ({
      paymentAttemptId: waiting.paymentAttemptId,
      method: waiting.method,
      amount: waiting.amount,
      payBy: waiting.payBy,
      lines: waiting.lines,
    })),
  };
  return controlJson({ ok: true, ...day });
}
