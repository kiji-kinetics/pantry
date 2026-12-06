import {
  changeOrderAhead,
  orderAheadChangeRole,
  orderAheadIsPaused,
  parseOrderAheadChange,
  readOrderAhead,
  type OrderAheadSettings,
} from "@kiji-kinetics/area-cafe-contract/server/order-ahead-commands";
import {
  authorizeMerchantRead,
  resolveMerchantControlContext,
} from "@kiji-kinetics/area-commerce-contract/server/merchant-control";
import { admitUserMutation } from "@kiji-kinetics/control/worker/admission/control-mutation";
import { authorizeOrganisationRequest } from "@kiji-kinetics/control/worker/authorization";
import {
  controlError,
  controlJson,
  readJsonRecord,
} from "@kiji-kinetics/control/worker/http";
import { recordCommerceMutationReceipt } from "@kiji-kinetics/control/worker/mutation-receipt";
import type { Env } from "@kiji-kinetics/kernel/env";

/**
 * Order ahead (Plan 104): the settings of the café for a pickup time that
 * the buyer chooses, on the Menu items sheet. An admin changes the settings.
 * Staff pause order ahead until the shop's next midnight, and end the pause.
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

export function handleOrderAheadControlRoute(
  request: Request,
  env: Env,
  route: OrderAheadControlRoute,
): Promise<Response> {
  if (request.method === "GET")
    return readSettings(request, env, route.organisationIdRaw);
  if (request.method === "PUT")
    return changeSettings(request, env, route.organisationIdRaw);
  return Promise.resolve(controlError("method_not_allowed", 405));
}

function settingsBody(settings: OrderAheadSettings, now: number) {
  return {
    ok: true,
    revision: settings.revision,
    policy: settings.policy,
    timeZone: settings.timeZone,
    paused: orderAheadIsPaused(settings.policy, now),
  };
}

async function readSettings(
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
  const settings = await readOrderAhead(read.context);
  if (settings === null) return controlError("commerce_unavailable", 503);
  return controlJson(settingsBody(settings, Date.now()));
}

async function changeSettings(
  request: Request,
  env: Env,
  organisationIdRaw: string,
): Promise<Response> {
  const body = await readJsonRecord(request);
  const change = body.ok ? parseOrderAheadChange(body.value) : null;
  if (!body.ok || change === null)
    return controlError("order_ahead_invalid", 422);
  const authorized = await authorizeOrganisationRequest(
    request,
    env,
    organisationIdRaw,
    orderAheadChangeRole(change.patch),
    true,
  );
  if (!authorized.ok) return authorized.response;
  const admitted = await admitUserMutation({
    request,
    env,
    authorized,
    body: body.value,
    boundary: "unversioned",
    user: "before_replay",
    route: `/v1/control/organisations/${authorized.organisationId}/commerce/order-ahead`,
    operation: "order_ahead.set",
  });
  if (admitted instanceof Response) return admitted;
  const { boundary, scope, user: identity } = admitted;
  const context = await resolveMerchantControlContext(env, authorized);
  if (context instanceof Response) return context;
  const now = Date.now();
  const changed = await changeOrderAhead(
    context,
    change.patch,
    now,
    change.expectedRevision,
  );
  if (!changed.ok) {
    switch (changed.code) {
      case "commerce_unavailable":
        return controlError(changed.code, 503);
      case "order_ahead_invalid":
        return controlError(changed.code, 422);
      default:
        return controlError(changed.code, 409);
    }
  }
  const responseBody = settingsBody(changed.settings, now);
  const receipt = await recordCommerceMutationReceipt({
    authorized,
    identity,
    scope,
    boundary,
    request,
    responseBody,
    now,
  });
  if (!receipt.ok) return controlError(receipt.error.code, 409);
  return controlJson(responseBody);
}
