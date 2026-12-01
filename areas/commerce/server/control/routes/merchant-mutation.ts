// One change of a merchant's settings by an owner or an admin: the role, the
// body, the control mutation boundary, the merchant and the receipt. The API
// keys, the webhooks and the site list of a storefront share it.
import type { Env } from "@kiji-kinetics/kernel/env";
import { admitUserMutation } from "@kiji-kinetics/control/worker/admission/control-mutation";
import {
  resolveMerchantControlContext,
  type MerchantControlContext,
} from "@kiji-kinetics/area-commerce-contract/server/merchant-control";
import { authorizeOrganisationRequest } from "@kiji-kinetics/control/worker/authorization";
import {
  controlError,
  controlJson,
  readJsonRecord,
  type JsonRecord,
} from "@kiji-kinetics/control/worker/http";
import { recordCommerceMutationReceipt } from "@kiji-kinetics/control/worker/mutation-receipt";
import { commerceActionMutationDigest } from "../../action-model";

type MerchantMutationResult =
  | Readonly<{
      /** The answer that the receipt keeps and a replay gets. */
      body: JsonRecord;
      /** The first answer, when it holds a value that is shown one time. */
      firstBody?: JsonRecord;
    }>
  | Readonly<{ response: Response }>;

/**
 * Runs one change, replayed by its control mutation boundary. `change` gets a
 * key that is the same for a repeated request, for a command of the engine.
 */
export async function merchantMutation<Input>(
  request: Request,
  env: Env,
  mutation: Readonly<{
    organisationIdRaw: string;
    operation: string;
    /** The error of a body that `parse` refuses. */
    invalid: string;
    parse: (body: JsonRecord) => Input | null;
    change: (
      context: MerchantControlContext,
      input: Input,
      idempotencyKey: string,
    ) => Promise<MerchantMutationResult>;
  }>,
): Promise<Response> {
  const authorized = await authorizeOrganisationRequest(
    request,
    env,
    mutation.organisationIdRaw,
    "admin",
    true,
  );
  if (!authorized.ok) return authorized.response;
  const body = await readJsonRecord(request);
  const input = body.ok ? mutation.parse(body.value) : null;
  if (!body.ok || input === null) return controlError(mutation.invalid, 422);
  const admitted = await admitUserMutation({
    request,
    env,
    authorized,
    body: body.value,
    boundary: "unversioned",
    user: "before_replay",
    route: new URL(request.url).pathname,
    operation: mutation.operation,
  });
  if (admitted instanceof Response) return admitted;
  const { boundary, scope, user: identity } = admitted;
  const context = await resolveMerchantControlContext(env, authorized);
  if (context instanceof Response) return context;
  const result = await mutation.change(
    context,
    input,
    `portal_${await commerceActionMutationDigest(boundary)}`,
  );
  if ("response" in result) return result.response;
  const recorded = await recordCommerceMutationReceipt({
    authorized,
    identity,
    scope,
    boundary,
    request,
    responseBody: result.body,
    now: Date.now(),
  });
  // A value that the engine shows one time is gone from it, so the person gets
  // it also when the receipt could not be kept.
  if (!recorded.ok && result.firstBody === undefined)
    return controlError(recorded.error.code, 409);
  return controlJson(result.firstBody ?? result.body);
}
