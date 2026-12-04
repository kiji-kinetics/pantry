// One change of an Organisation's records by a person: the role, the body,
// the control mutation boundary, the records to change and the receipt. An
// owner or an admin changes the API keys, the webhooks and the site list of a
// storefront; an operator marks an item sold out, records an ask after a
// sell-out and moves an order on the queue.
import type { Env } from "@kiji-kinetics/kernel/env";
import type { OrganisationId } from "@kiji-kinetics/kernel/ids";
import { hashOpaqueSecret } from "@kiji-kinetics/tenancy/data/control-plane";
import type { UnversionedControlMutationBoundary } from "@kiji-kinetics/tenancy/data/control-mutation";
import { admitUserMutation } from "./admission/control-mutation";
import {
  authorizeOrganisationRequest,
  type AuthorizedOrganisationRequest,
} from "./authorization";
import {
  controlError,
  controlJson,
  readJsonRecord,
  type JsonRecord,
} from "./http";
import { recordCommerceMutationReceipt } from "./mutation-receipt";

type OrganisationMutationResult =
  | Readonly<{
      /** The answer that the receipt keeps and a replay gets. */
      body: JsonRecord;
      /** The first answer, when it holds a value that is shown one time. */
      firstBody?: JsonRecord;
    }>
  | Readonly<{ response: Response }>;

export type OrganisationMutation<Context, Input> = Readonly<{
  organisationIdRaw: string;
  /** The lowest role that may make the change. The default is admin. */
  role?: "operator" | "admin";
  /** The error of a body that `parse` refuses. */
  invalid: string;
  parse: (body: JsonRecord) => Input | null;
  /** The operation of the receipt, also by the parsed body. */
  operation: string | ((input: Input) => string);
  /** The records to change, or the refusal when they are not there. */
  open: (
    env: Env,
    authorized: AuthorizedOrganisationRequest,
  ) => Promise<Context | Response>;
  change: (
    context: Context,
    input: Input,
    idempotencyKey: string,
  ) => Promise<OrganisationMutationResult>;
  /** Runs after the receipt is kept, for example to signal the shop's screens. */
  after?: (organisationId: OrganisationId) => Promise<void>;
}>;

/**
 * Runs one change, replayed by its control mutation boundary. `change` gets a
 * key that is the same for a repeated request, for a command of the engine.
 */
export async function organisationMutation<Context, Input>(
  request: Request,
  env: Env,
  mutation: OrganisationMutation<Context, Input>,
): Promise<Response> {
  const authorized = await authorizeOrganisationRequest(
    request,
    env,
    mutation.organisationIdRaw,
    mutation.role ?? "admin",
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
    operation:
      typeof mutation.operation === "string"
        ? mutation.operation
        : mutation.operation(input),
  });
  if (admitted instanceof Response) return admitted;
  const { boundary, scope, user: identity } = admitted;
  const context = await mutation.open(env, authorized);
  if (context instanceof Response) return context;
  const result = await mutation.change(
    context,
    input,
    `portal_${await controlMutationDigest(boundary)}`,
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
  await mutation.after?.(authorized.organisationId);
  return controlJson(result.firstBody ?? result.body);
}

/**
 * The engine's key for one control mutation: the same for a repeated
 * request, and different for another body under the same key.
 */
export async function controlMutationDigest(
  boundary: UnversionedControlMutationBoundary,
): Promise<string> {
  return (
    await hashOpaqueSecret(
      `${boundary.idempotencyKey}\u0000${boundary.requestHash}`,
    )
  ).slice(0, 32);
}
