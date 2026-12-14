import { pantryCommerceAccess } from "@kiji-kinetics/area-commerce-contract/server/client";
import { CommerceEntityPlaneClient } from "@kiji-kinetics/commerce-client";

import {
  parseSupplierCreation,
  registerSupplier,
  type SupplierRegistrationError,
} from "../../purchasing/supplier-creation";
import {
  parseSupplierInvoiceRegistrationChange,
  setSupplierInvoiceRegistration,
  supplierInvoiceRegistrationRoute,
  SUPPLIER_INVOICE_REGISTRATION_OPERATION,
  type SupplierInvoiceRegistrationError,
} from "../../purchasing/supplier-invoice-registration";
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

export type PurchasingControlAction =
  | Readonly<{ kind: "activate" }>
  | Readonly<{ kind: "reconcile" }>
  | Readonly<{ kind: "create_supplier" }>
  | Readonly<{ kind: "set_supplier_invoice_registration"; supplierId: string }>;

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
  if (
    (action.kind === "activate" || action.kind === "reconcile") &&
    Object.keys(body.value).length !== 0
  ) {
    return controlError("commerce_purchasing_invalid", 422);
  }
  // A T-number goes on the shop's tax records, so only an admin sets it.
  const role =
    action.kind === "activate" ||
    action.kind === "set_supplier_invoice_registration"
      ? "admin"
      : "operator";
  const context = await resolvePurchasingControlContext(
    request,
    env,
    organisationIdRaw,
    role,
    action,
    body.value,
  );
  if (!context.ok) return context.response;
  switch (action.kind) {
    case "activate":
      return activatePurchasing(request, env, context.value);
    case "reconcile":
      return reconcilePurchasing(request, env, context.value);
    case "create_supplier":
      return createPurchasingSupplier(request, env, context.value, body.value);
    case "set_supplier_invoice_registration":
      return setPurchasingSupplierInvoiceRegistration(
        request,
        env,
        context.value,
        body.value,
        action.supplierId,
      );
  }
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

async function createPurchasingSupplier(
  request: Request,
  env: Env,
  context: PurchasingControlContext,
  body: Readonly<Record<string, unknown>>,
): Promise<Response> {
  const parsed = parseSupplierCreation(body);
  if (!parsed.ok) return supplierCreationErrorResponse(parsed.error);
  const now = Date.now();
  const registered = await registerSupplier({
    client: context.client,
    db: context.authorized.executionScope.database,
    queue: env.EVENT_Q,
    organisationId: context.authorized.organisationId,
    merchantId: context.merchantId,
    integrationAccountId: context.integrationAccountId,
    principalId: context.identity.userId,
    idempotencyKey: context.boundary.idempotencyKey,
    supplier: parsed.value,
    now,
  });
  if (!registered.ok) return supplierCreationErrorResponse(registered.error);
  const responseBody = {
    ok: true,
    supplier: registered.value.supplier,
    reconciliation: registered.value.reconciliation,
  };
  const recordedMutationReceipt = await recordPurchasingReceipt(
    request,
    context,
    responseBody,
    now,
  );
  if (!recordedMutationReceipt.ok)
    return controlError(recordedMutationReceipt.error.code, 409);
  return controlJson(responseBody);
}

async function setPurchasingSupplierInvoiceRegistration(
  request: Request,
  env: Env,
  context: PurchasingControlContext,
  body: Readonly<Record<string, unknown>>,
  supplierId: string,
): Promise<Response> {
  const parsed = parseSupplierInvoiceRegistrationChange(body);
  if (!parsed.ok)
    return controlJson(
      { ok: false, error: parsed.error.code, detail: parsed.error.detail },
      422,
    );
  const now = Date.now();
  const saved = await setSupplierInvoiceRegistration({
    client: context.client,
    queue: env.EVENT_Q,
    organisationId: context.authorized.organisationId,
    merchantId: context.merchantId,
    integrationAccountId: context.integrationAccountId,
    principalId: context.identity.userId,
    idempotencyKey: context.boundary.idempotencyKey,
    supplierId,
    invoiceRegistrationNumber: parsed.value,
  });
  if (!saved.ok) return supplierInvoiceRegistrationErrorResponse(saved.error);
  const responseBody = {
    ok: true,
    supplier: {
      supplierId: saved.value.supplierId,
      invoiceRegistrationNumber: saved.value.invoiceRegistrationNumber,
    },
    changed: saved.value.changed,
  };
  const recordedMutationReceipt = await recordPurchasingReceipt(
    request,
    context,
    responseBody,
    now,
  );
  if (!recordedMutationReceipt.ok)
    return controlError(recordedMutationReceipt.error.code, 409);
  return controlJson(responseBody);
}

function supplierInvoiceRegistrationErrorResponse(
  error: SupplierInvoiceRegistrationError,
): Response {
  switch (error.code) {
    case "supplier_not_found":
      return controlError(error.code, 404);
    case "purchasing_inactive":
      return controlError(error.code, 409);
    case "command_rejected":
      return controlJson(
        { ok: false, error: error.code, detail: error.detail },
        409,
      );
    case "commerce_unavailable":
    case "commerce_projection_refresh_unavailable":
      return controlError(error.code, 503);
  }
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

function supplierCreationErrorResponse(
  error: SupplierRegistrationError,
): Response {
  switch (error.code) {
    case "invalid":
    case "invoice_registration_number_invalid":
      return controlJson(
        { ok: false, error: error.code, detail: error.detail },
        422,
      );
    case "purchasing_inactive":
      return controlError(error.code, 409);
    case "command_rejected":
      return controlJson(
        { ok: false, error: error.code, detail: error.detail },
        409,
      );
    case "unavailable":
      return controlError("commerce_unavailable", 503);
    case "email_operational_contact_sync_failed":
    case "commerce_projection_refresh_unavailable":
      return controlError(error.code, 503);
    case "commerce_scope_mismatch":
      return controlError(error.code, 502);
  }
}

function purchasingRoute(
  organisationId: OrganisationId,
  action: PurchasingControlAction,
): string {
  switch (action.kind) {
    case "activate":
      return `/v1/control/organisations/${organisationId}/commerce/purchasing/activate`;
    case "reconcile":
      return `/v1/control/organisations/${organisationId}/commerce/purchasing/reconcile`;
    case "create_supplier":
      return `/v1/control/organisations/${organisationId}/commerce/suppliers`;
    case "set_supplier_invoice_registration":
      return supplierInvoiceRegistrationRoute(
        organisationId,
        action.supplierId,
      );
  }
}

function purchasingOperation(action: PurchasingControlAction): string {
  switch (action.kind) {
    case "activate":
      return "commerce.purchasing.activate";
    case "reconcile":
      return "commerce.purchasing.reconcile";
    case "create_supplier":
      return "commerce.supplier.create";
    case "set_supplier_invoice_registration":
      return SUPPLIER_INVOICE_REGISTRATION_OPERATION;
  }
}
