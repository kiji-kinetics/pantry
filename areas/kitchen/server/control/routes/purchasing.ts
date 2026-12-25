import { pantryCommerceAccess } from "@kiji-kinetics/area-commerce-contract/server/client";
import { CommerceEntityPlaneClient } from "@kiji-kinetics/commerce-client";

import type {
  UnversionedControlMutationBoundary,
  ControlMutationReceiptScope,
} from "@kiji-kinetics/tenancy/data/control-mutation";
import type { Env } from "@kiji-kinetics/kernel/env";
import { createCommerceOutboxReconcileQueueMessage } from "@kiji-kinetics/area-commerce-contract/server/queue-messages";
import {
  newRequestId,
  type IntegrationAccountId,
  type OrganisationId,
} from "@kiji-kinetics/kernel/ids";
import { admitUserMutation } from "@kiji-kinetics/control/worker/admission/control-mutation";
import { resolveMerchantBinding } from "@kiji-kinetics/area-commerce-contract/server/merchant-control";
import {
  authorizeOrganisationRequest,
  type AuthorizedOrganisationRequest,
} from "@kiji-kinetics/control/worker/authorization";
import {
  controlError,
  controlJson,
  readJsonRecord,
} from "@kiji-kinetics/control/worker/http";
import { recordCommerceMutationReceipt } from "@kiji-kinetics/control/worker/mutation-receipt";

/** A supplier and its T-number are operations (`operations/suppliers.ts`). */
export type PurchasingControlAction =
  Readonly<{ kind: "activate" }> | Readonly<{ kind: "reconcile" }>;

type PurchasingControlContext = Readonly<{
  authorized: AuthorizedOrganisationRequest;
  identity: Readonly<{
    userId: string;
    issuer: string;
    subject: string;
  }>;
  client: CommerceEntityPlaneClient;
  merchantId: string;
  integrationAccountId: IntegrationAccountId;
  boundary: UnversionedControlMutationBoundary;
  scope: ControlMutationReceiptScope;
}>;

type PurchasingContextResult =
  | Readonly<{ ok: true; value: PurchasingControlContext }>
  | Readonly<{ ok: false; response: Response }>;

export async function handlePurchasingControlRoute(
  request: Request,
  env: Env,
  organisationIdRaw: string,
  action: PurchasingControlAction,
): Promise<Response> {
  if (request.method !== "POST") return controlError("method_not_allowed", 405);
  const body = await readJsonRecord(request);
  if (!body.ok) return controlError("commerce_purchasing_invalid", 422);
  if (Object.keys(body.value).length !== 0)
    return controlError("commerce_purchasing_invalid", 422);
  const role = action.kind === "activate" ? "admin" : "operator";
  const context = await resolvePurchasingControlContext(
    request,
    env,
    organisationIdRaw,
    role,
    action,
    body.value,
  );
  if (!context.ok) return context.response;
  return action.kind === "activate"
    ? activatePurchasing(request, env, context.value)
    : reconcilePurchasing(request, env, context.value);
}

async function activatePurchasing(
  request: Request,
  env: Env,
  context: PurchasingControlContext,
): Promise<Response> {
  const published = await context.client.publishPurchasingPreset({
    organisationId: context.authorized.organisationId,
    merchantId: context.merchantId,
  });
  if (!published.ok) return controlError("commerce_unavailable", 503);
  if (
    published.value.organisationId !== context.authorized.organisationId ||
    published.value.merchantId !== context.merchantId
  ) {
    return controlError("commerce_scope_mismatch", 502);
  }
  const reconciled = await context.client.reconcilePurchasing({
    organisationId: context.authorized.organisationId,
    merchantId: context.merchantId,
  });
  if (!reconciled.ok) return controlError("commerce_unavailable", 503);
  if (!purchasingResponseMatchesContext(context, reconciled.value)) {
    return controlError("commerce_scope_mismatch", 502);
  }
  const queued = await enqueuePurchasingProjectionRefresh(env, context);
  if (!queued)
    return controlError("commerce_projection_refresh_unavailable", 503);
  const responseBody = {
    ok: true,
    publication: published.value,
    reconciliation: reconciled.value,
  };
  const recordedMutationReceipt = await recordPurchasingReceipt(
    request,
    context,
    responseBody,
  );
  if (!recordedMutationReceipt.ok)
    return controlError(recordedMutationReceipt.error.code, 409);
  return controlJson(responseBody);
}

async function reconcilePurchasing(
  request: Request,
  env: Env,
  context: PurchasingControlContext,
): Promise<Response> {
  const reconciled = await context.client.reconcilePurchasing({
    organisationId: context.authorized.organisationId,
    merchantId: context.merchantId,
  });
  if (!reconciled.ok) return controlError("commerce_unavailable", 503);
  if (!purchasingResponseMatchesContext(context, reconciled.value)) {
    return controlError("commerce_scope_mismatch", 502);
  }
  const queued = await enqueuePurchasingProjectionRefresh(env, context);
  if (!queued)
    return controlError("commerce_projection_refresh_unavailable", 503);
  const responseBody = { ok: true, reconciliation: reconciled.value };
  const recordedMutationReceipt = await recordPurchasingReceipt(
    request,
    context,
    responseBody,
  );
  if (!recordedMutationReceipt.ok)
    return controlError(recordedMutationReceipt.error.code, 409);
  return controlJson(responseBody);
}

async function resolvePurchasingControlContext(
  request: Request,
  env: Env,
  organisationIdRaw: string,
  role: "admin" | "operator",
  action: PurchasingControlAction,
  body: Readonly<Record<string, unknown>>,
): Promise<PurchasingContextResult> {
  const authorized = await authorizeOrganisationRequest(
    request,
    env,
    organisationIdRaw,
    role,
    true,
  );
  if (!authorized.ok) return authorized;
  const admitted = await admitUserMutation({
    request,
    env,
    authorized,
    body,
    boundary: "unversioned",
    user: "after_replay",
    route: purchasingRoute(authorized.organisationId, action),
    operation: purchasingOperation(action),
  });
  if (admitted instanceof Response) return { ok: false, response: admitted };
  const binding = await resolveMerchantBinding(authorized);
  if (binding instanceof Response) return { ok: false, response: binding };
  const client = createPurchasingClient(env, String(authorized.organisationId));
  if (client === null)
    return { ok: false, response: controlError("commerce_unavailable", 503) };
  return {
    ok: true,
    value: {
      authorized,
      identity: admitted.user,
      client,
      merchantId: binding.merchantId,
      integrationAccountId: binding.integrationAccountId,
      boundary: admitted.boundary,
      scope: admitted.scope,
    },
  };
}

function createPurchasingClient(
  env: Env,
  organisationId: string,
): CommerceEntityPlaneClient | null {
  if (
    env.COMMERCE_BASE_URL === undefined ||
    env.COMMERCE_SERVICE_TOKEN === undefined
  )
    return null;
  try {
    return new CommerceEntityPlaneClient({
      baseUrl: env.COMMERCE_BASE_URL,
      ...pantryCommerceAccess(
        env.COMMERCE_SERVICE_TOKEN,
        organisationId,
        env.COMMERCE.fetch.bind(env.COMMERCE),
      ),
    });
  } catch {
    return null;
  }
}

function purchasingResponseMatchesContext(
  context: PurchasingControlContext,
  response: Readonly<{ organisationId: string; merchantId: string }>,
): boolean {
  return (
    response.organisationId === context.authorized.organisationId &&
    response.merchantId === context.merchantId
  );
}

async function enqueuePurchasingProjectionRefresh(
  env: Env,
  context: PurchasingControlContext,
): Promise<boolean> {
  try {
    await env.EVENT_Q.send(
      createCommerceOutboxReconcileQueueMessage({
        requestId: newRequestId(),
        receivedAt: Date.now(),
        organisationId: context.authorized.organisationId,
        integrationAccountId: context.integrationAccountId,
      }),
      { contentType: "json" },
    );
    return true;
  } catch {
    return false;
  }
}

async function recordPurchasingReceipt(
  request: Request,
  context: PurchasingControlContext,
  responseBody: unknown,
  now = Date.now(),
): ReturnType<typeof recordCommerceMutationReceipt> {
  return recordCommerceMutationReceipt({
    authorized: context.authorized,
    identity: context.identity,
    scope: context.scope,
    boundary: context.boundary,
    request,
    responseBody,
    now,
  });
}

function purchasingRoute(
  organisationId: OrganisationId,
  action: PurchasingControlAction,
): string {
  return `/v1/control/organisations/${organisationId}/commerce/purchasing/${action.kind}`;
}

function purchasingOperation(action: PurchasingControlAction): string {
  return `commerce.purchasing.${action.kind}`;
}
