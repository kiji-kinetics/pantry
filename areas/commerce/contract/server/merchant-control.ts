import type {
  CommerceAdminClient,
  CommerceEntityPlaneClient,
} from "@kiji-kinetics/commerce-client";
import {
  createCommerceClient,
  createCommerceEntityPlaneClient,
} from "./client";
import {
  resolveOrganisationCommerceMerchantBinding,
  type CommerceMerchantBinding,
} from "@kiji-kinetics/connections/data/commerce-merchant-binding";
import type { Env } from "@kiji-kinetics/kernel/env";
import type { IntegrationAccountId } from "@kiji-kinetics/kernel/ids";
import type { Result } from "@kiji-kinetics/kernel/result";
import {
  authorizeOrganisationRequest,
  type AuthorizedOrganisationRequest,
  type MemberReader,
} from "@kiji-kinetics/control/worker/authorization";
import { controlError } from "@kiji-kinetics/control/worker/http";
import { readOrganisationEnvironment } from "@kiji-kinetics/agent/control/organisation-runtime";

export type MerchantControlContext = Readonly<{
  merchantId: string;
  integrationAccountId: IntegrationAccountId;
  client: CommerceAdminClient;
}>;

/** The member whose merchant opens: a page and a read of an agent give it. */
type MerchantReader = Pick<
  MemberReader,
  "organisationId" | "executionScope" | "membership"
>;

/** Why an Organisation has no merchant to reach now. */
export type MerchantError =
  | "organisation_not_found"
  | "commerce_binding_missing"
  | "commerce_unavailable";

async function openMerchantBinding({
  executionScope,
  organisationId,
}: MerchantReader): Promise<Result<CommerceMerchantBinding, MerchantError>> {
  const environment = await readOrganisationEnvironment(
    executionScope.database,
    organisationId,
  );
  if (environment === null)
    return { ok: false, error: "organisation_not_found" };
  const binding = await resolveOrganisationCommerceMerchantBinding({
    db: executionScope.database,
    organisationId,
    environment,
  });
  return binding.ok
    ? { ok: true, value: binding.value }
    : { ok: false, error: "commerce_binding_missing" };
}

/** The Organisation's merchant, reached as one member. */
export async function openMemberMerchant(
  env: Env,
  reader: MerchantReader,
): Promise<Result<MerchantControlContext, MerchantError>> {
  const binding = await openMerchantBinding(reader);
  if (!binding.ok) return binding;
  const client = createCommerceClient(env, undefined, {
    kind: "organisation",
    organisationId: String(reader.organisationId),
    actor: String(reader.membership.personId),
  });
  return client === null
    ? { ok: false, error: "commerce_unavailable" }
    : {
        ok: true,
        value: {
          merchantId: binding.value.merchantId,
          integrationAccountId: binding.value.integrationAccountId,
          client,
        },
      };
}

/** The lists and the graph of the merchant, reached as one member. */
export async function openMemberEntityPlane(
  env: Env,
  reader: MerchantReader,
): Promise<
  Result<
    Readonly<{ merchantId: string; plane: CommerceEntityPlaneClient }>,
    MerchantError
  >
> {
  const binding = await openMerchantBinding(reader);
  if (!binding.ok) return binding;
  const plane = createCommerceEntityPlaneClient(env, undefined, {
    kind: "organisation",
    organisationId: String(reader.organisationId),
    actor: String(reader.membership.personId),
  });
  return plane === null
    ? { ok: false, error: "commerce_unavailable" }
    : { ok: true, value: { merchantId: binding.value.merchantId, plane } };
}

/** 404 when the Organisation has no environment, else 503. */
function merchantRefusal(error: MerchantError): Response {
  return controlError(error, error === "organisation_not_found" ? 404 : 503);
}

/** The Organisation's commerce merchant, or the refusal of a route. */
export async function resolveMerchantBinding(
  authorized: MerchantReader,
): Promise<CommerceMerchantBinding | Response> {
  const binding = await openMerchantBinding(authorized);
  return binding.ok ? binding.value : merchantRefusal(binding.error);
}

/** The merchant of the member who asked, or the refusal of a route. */
export async function resolveMerchantControlContext(
  env: Env,
  authorized: MerchantReader,
): Promise<MerchantControlContext | Response> {
  const merchant = await openMemberMerchant(env, authorized);
  return merchant.ok ? merchant.value : merchantRefusal(merchant.error);
}

/** A read of the merchant: the member's role check, then the merchant. */
export async function authorizeMerchantRead(
  request: Request,
  env: Env,
  organisationIdRaw: string,
  role: Parameters<typeof authorizeOrganisationRequest>[3],
): Promise<
  | Readonly<{
      authorized: AuthorizedOrganisationRequest;
      context: MerchantControlContext;
    }>
  | Response
> {
  const authorized = await authorizeOrganisationRequest(
    request,
    env,
    organisationIdRaw,
    role,
    false,
  );
  if (!authorized.ok) return authorized.response;
  const context = await resolveMerchantControlContext(env, authorized);
  if (context instanceof Response) return context;
  return { authorized, context };
}
