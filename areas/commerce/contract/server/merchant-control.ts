import type { CommerceAdminClient } from "@kiji-kinetics/commerce-client";
import { createCommerceClient } from "./client";
import {
  readMerchantBinding,
  type CommerceMerchantBinding,
} from "./merchant-binding";
import type { Env } from "@kiji-kinetics/kernel/env";
import type { IntegrationAccountId } from "@kiji-kinetics/kernel/ids";
import {
  authorizeOrganisationRequest,
  type AuthorizedOrganisationRequest,
} from "@kiji-kinetics/control/worker/authorization";
import { controlError } from "@kiji-kinetics/control/worker/http";

export type MerchantControlContext = Readonly<{
  merchantId: string;
  integrationAccountId: IntegrationAccountId;
  client: CommerceAdminClient;
}>;

/**
 * The Organisation's commerce merchant: 404 when the Organisation has no
 * environment, 503 when it has no merchant binding.
 */
export async function resolveMerchantBinding(
  authorized: AuthorizedOrganisationRequest,
): Promise<CommerceMerchantBinding | Response> {
  const binding = await readMerchantBinding(
    authorized.executionScope.database,
    authorized.organisationId,
  );
  if (binding.ok) return binding.value;
  return controlError(
    binding.error,
    binding.error === "organisation_not_found" ? 404 : 503,
  );
}

/** The organisation's merchant, reached as the member who asked. */
export async function resolveMerchantControlContext(
  env: Env,
  authorized: AuthorizedOrganisationRequest,
): Promise<MerchantControlContext | Response> {
  const binding = await resolveMerchantBinding(authorized);
  if (binding instanceof Response) return binding;
  const client = createCommerceClient(env, undefined, {
    kind: "organisation",
    organisationId: String(authorized.organisationId),
    actor: String(authorized.membership.personId),
  });
  if (client === null) return controlError("commerce_unavailable", 503);
  return {
    merchantId: binding.merchantId,
    integrationAccountId: binding.integrationAccountId,
    client,
  };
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
