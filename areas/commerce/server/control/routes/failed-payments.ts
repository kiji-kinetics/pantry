import type { FailedPaymentsDay } from "@kiji-kinetics/control-api";

import type { Env } from "@kiji-kinetics/kernel/env";
import { resolveMerchantControlContext } from "@kiji-kinetics/area-commerce-contract/server/merchant-control";
import { authorizeOrganisationRequest } from "@kiji-kinetics/control/worker/authorization";
import { controlError, controlJson } from "@kiji-kinetics/control/worker/http";
import { isPaymentWindow } from "../../payments-read";

export type FailedPaymentsControlRoute = Readonly<{
  kind: "failedPayments";
  organisationIdRaw: string;
}>;

export function readPaymentWindow(
  query: URLSearchParams,
): Readonly<{ from: number; to: number }> | null {
  const from = Number(query.get("from"));
  const to = Number(query.get("to"));
  return isPaymentWindow(from, to) ? { from, to } : null;
}

export function matchFailedPaymentsControlRoute(
  pathname: string,
): FailedPaymentsControlRoute | null {
  const route =
    /^\/v1\/control\/organisations\/([^/]+)\/commerce\/failed-payments$/u.exec(
      pathname,
    );
  return route === null
    ? null
    : { kind: "failedPayments", organisationIdRaw: route[1] ?? "" };
}

export async function handleFailedPaymentsControlRoute(
  request: Request,
  env: Env,
  route: FailedPaymentsControlRoute,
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
  if (window === null)
    return controlError("failed_payments_window_invalid", 422);
  const context = await resolveMerchantControlContext(env, authorized);
  if (context instanceof Response) return context;
  const failed = await context.client.readFailedPayments(context.merchantId, {
    start: new Date(window.from).toISOString(),
    end: new Date(window.to).toISOString(),
  });
  if (!failed.ok) return controlError("commerce_unavailable", 503);
  const day: FailedPaymentsDay = {
    truncated: failed.value.truncated,
    steps: failed.value.steps,
  };
  return controlJson({ ok: true, ...day });
}
