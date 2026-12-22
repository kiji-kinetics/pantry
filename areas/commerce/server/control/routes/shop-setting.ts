import {
  resolveMerchantControlContext,
  type MerchantControlContext,
} from "@kiji-kinetics/area-commerce-contract/server/merchant-control";
import { admitUserMutation } from "@kiji-kinetics/control/worker/admission/control-mutation";
import { authorizeOrganisationRequest } from "@kiji-kinetics/control/worker/authorization";
import { controlError, controlJson } from "@kiji-kinetics/control/worker/http";
import { recordCommerceMutationReceipt } from "@kiji-kinetics/control/worker/mutation-receipt";
import type { Env } from "@kiji-kinetics/kernel/env";

/**
 * One change of a setting of the shop that an admin makes: the discounts, the
 * delivery schedule and the location. The change runs one time for each
 * idempotency key, and it leaves a commerce mutation receipt.
 */
export async function changeShopSetting(
  request: Request,
  env: Env,
  change: Readonly<{
    organisationIdRaw: string;
    /** The address under `/commerce/`, such as `delivery-schedule`. */
    path: string;
    operation: string;
    body: Readonly<Record<string, unknown>>;
    /** The answer of a change that happened, or the refusal. */
    run: (
      context: MerchantControlContext,
      idempotencyKey: string,
      now: number,
    ) => Promise<Readonly<Record<string, unknown>> | Response>;
  }>,
): Promise<Response> {
  const authorized = await authorizeOrganisationRequest(
    request,
    env,
    change.organisationIdRaw,
    "admin",
    true,
  );
  if (!authorized.ok) return authorized.response;
  const admitted = await admitUserMutation({
    request,
    env,
    authorized,
    body: change.body,
    boundary: "unversioned",
    user: "before_replay",
    route: `/v1/control/organisations/${authorized.organisationId}/commerce/${change.path}`,
    operation: change.operation,
  });
  if (admitted instanceof Response) return admitted;
  const { boundary, scope, user: identity } = admitted;
  const context = await resolveMerchantControlContext(env, authorized);
  if (context instanceof Response) return context;
  const now = Date.now();
  const changed = await change.run(context, boundary.idempotencyKey, now);
  if (changed instanceof Response) return changed;
  const responseBody = { ok: true, ...changed };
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
