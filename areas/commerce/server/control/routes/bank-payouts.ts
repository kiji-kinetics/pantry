import type { BankPayoutsWindow } from "@kiji-kinetics/control-api";

import type { Env } from "@kiji-kinetics/kernel/env";
import { resolveMerchantControlContext } from "@kiji-kinetics/area-commerce-contract/server/merchant-control";
import { authorizeOrganisationRequest } from "@kiji-kinetics/control/worker/authorization";
import { controlError, controlJson } from "@kiji-kinetics/control/worker/http";
import { bankPayoutWindow } from "../../bank-payouts-read";

/**
 * The money that Stripe and Square send to the shop's bank. Commerce holds
 * the connections and the record; this route adds only who may read. Staff who
 * may read the failed payments may read it, and a viewer may not.
 */
export type BankPayoutsControlRoute = Readonly<{
  kind: "bankPayouts";
  organisationIdRaw: string;
}>;

export function matchBankPayoutsControlRoute(
  pathname: string,
): BankPayoutsControlRoute | null {
  const route =
    /^\/v1\/control\/organisations\/([^/]+)\/commerce\/bank-payouts$/u.exec(
      pathname,
    );
  return route === null
    ? null
    : { kind: "bankPayouts", organisationIdRaw: route[1] ?? "" };
}

export async function handleBankPayoutsControlRoute(
  request: Request,
  env: Env,
  route: BankPayoutsControlRoute,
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
  const query = new URL(request.url).searchParams;
  const days = bankPayoutWindow(query.get("from"), query.get("to"));
  if (days === null) return controlError("bank_payouts_window_invalid", 422);
  const context = await resolveMerchantControlContext(env, authorized);
  if (context instanceof Response) return context;
  const read = await context.client.readBankPayouts(context.merchantId, days);
  if (!read.ok) return controlError("commerce_unavailable", 503);
  const window: BankPayoutsWindow = {
    sources: read.value.sources,
    truncated: read.value.truncated,
    payouts: read.value.payouts,
  };
  return controlJson({ ok: true, ...window });
}
