import type {
  CommerceAdminClient,
  CommerceEntityPlaneClient,
} from "@kiji-kinetics/commerce-client";
import {
  createCommerceClient,
  createCommerceEntityPlaneClient,
} from "./client";
import {
  readMerchantBinding,
  type CommerceMerchantBinding,
} from "./merchant-binding";
import type { Env } from "@kiji-kinetics/kernel/env";
import type { IntegrationAccountId } from "@kiji-kinetics/kernel/ids";
import type { Result } from "@kiji-kinetics/kernel/result";
import {
  authorizeOrganisationRequest,
  type AuthorizedOrganisationRequest,
  type MemberReader,
} from "@kiji-kinetics/control/worker/authorization";
import { controlError } from "@kiji-kinetics/control/worker/http";

export type MerchantControlContext = Readonly<{
  merchantId: string;
  integrationAccountId: IntegrationAccountId;
  client: CommerceAdminClient;
}>;

type MerchantReader = Pick<
  MemberReader,
  "organisationId" | "executionScope" | "membership"
>;

export type MerchantError =
  | "organisation_not_found"
  | "commerce_binding_missing"
  | "commerce_unavailable";

export async function openMemberMerchant(
  env: Env,
  reader: MerchantReader,
): Promise<Result<MerchantControlContext, MerchantError>> {
  const binding = await readMerchantBinding(
    reader.executionScope.database,
    reader.organisationId,
  );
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

export async function openMemberEntityPlane(
  env: Env,
  reader: MerchantReader,
): Promise<
  Result<
    Readonly<{ merchantId: string; plane: CommerceEntityPlaneClient }>,
    MerchantError
  >
> {
  const binding = await readMerchantBinding(
    reader.executionScope.database,
    reader.organisationId,
  );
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

function merchantRefusal(error: MerchantError): Response {
  return controlError(error, error === "organisation_not_found" ? 404 : 503);
}

export async function resolveMerchantBinding(
  authorized: MerchantReader,
): Promise<CommerceMerchantBinding | Response> {
  const binding = await readMerchantBinding(
    authorized.executionScope.database,
    authorized.organisationId,
  );
  return binding.ok ? binding.value : merchantRefusal(binding.error);
}

export async function resolveMerchantControlContext(
  env: Env,
  authorized: MerchantReader,
): Promise<MerchantControlContext | Response> {
  const merchant = await openMemberMerchant(env, authorized);
  return merchant.ok ? merchant.value : merchantRefusal(merchant.error);
}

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
