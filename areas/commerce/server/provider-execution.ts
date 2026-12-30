import type { OrganisationDatabase } from "@kiji-kinetics/kernel/database-handles";
import type { OrganisationAccess } from "@kiji-kinetics/tenancy/organisation-access/access";
import { acceptedExecutionAuthority } from "@kiji-kinetics/tenancy/organisation-access/access";
import type { OrganisationExecutionScope } from "@kiji-kinetics/tenancy/organisation-execution-scope";
import { decideCurrentAuthorityFlowSink } from "@kiji-kinetics/conversation/chat/information-flow";

import { parseCommerceActionPath } from "./action-model";
import type { CommerceActionPath } from "@kiji-kinetics/area-commerce-contract/server/action-requests";
import {
  admitCommerceCapability,
  type CommerceCapability,
} from "./data/commerce-capability-activation";
import { resolveCommerceMerchantBinding } from "@kiji-kinetics/connections/data/commerce-merchant-binding";
import { resolveOrganisationCommerceSystemAuthority } from "@kiji-kinetics/connections/data/organisation-commerce-system";
import type {
  ActionLedgerEntry,
  ExecutingActionLedgerEntry,
  LedgerCanonicalAction,
} from "@kiji-kinetics/authority/actors/action-ledger";
import type { Env } from "@kiji-kinetics/kernel/env";
import type {
  CommerceProviderExecutionError,
  CommerceProviderOperation,
  CommerceProviderReconciliation,
} from "@kiji-kinetics/area-commerce-contract/server/commerce-provider";
import type { Result } from "@kiji-kinetics/kernel/result";
import { assertNever } from "@kiji-kinetics/std";
import {
  createCommerceClient,
  createCommerceEntityPlaneClient,
} from "@kiji-kinetics/area-commerce-contract/server/client";
import {
  reconcileCommerceCafeMenuPublication,
  reconcileCommerceOfferUpdate,
  reconcileCommerceOrderRefund,
} from "./provider";
import { authorizeCapabilityUse } from "@kiji-kinetics/authority/authorization/access-grants/turn-authority";
import type { ProviderCapabilityDefinition } from "@kiji-kinetics/authority/authorization/access-grants/capability-key";
import { parseStoredRequestAuthority } from "@kiji-kinetics/authority/request-authority/index";
import {
  flowBindingMatchesIdentity,
  FlowBinding,
  type FlowDecision,
} from "@kiji-kinetics/authority/policy/index";
import type { Variant, VariantBy } from "@kiji-kinetics/type-utils";
import type { CommerceAdminClient } from "@kiji-kinetics/commerce-client";
import type { CommerceEngineProviderReceipt } from "@kiji-kinetics/control-api";
import { isEngineAction, type EngineActionKind } from "./engine-action";
import {
  commerceReceipt,
  type EngineChangeOutcome,
  type EngineReceiptProjectionKind,
} from "./engine-receipt";
import {
  commerceRefundAttemptId,
  runGovernedEngineAction,
} from "./governed-action-execution";
import {
  orderRefundAllocation,
  submitOrderRefund,
} from "./order-refund-action";
import { runCaptureResolution } from "./unplaced-capture-action";
import { runCheckoutDesignChange } from "./checkout-design-action";
import { runCheckoutRoutesChange } from "./checkout-routes-action";
import { stockOperationResourceId } from "@kiji-kinetics/area-kitchen-contract/server/stock-action";
import { costsPagesChanged } from "@kiji-kinetics/area-kitchen-contract/server/costs-pages";
import {
  executeStockOperation,
  reconcileStockOperation,
  type StockExecution,
} from "@kiji-kinetics/area-kitchen-contract/server/stock-action-execution";
import { requireActiveOrganisationActor } from "@kiji-kinetics/actor-runtime/actors/actor-router";
import type { MenuBoardOrganisationActor } from "@kiji-kinetics/area-cafe-contract/server/menu-board-commands";
import { executeCafeMenuPublication } from "@kiji-kinetics/area-cafe-contract/server/menu-publication-executor";
import { createCommerceOutboxReconcileQueueMessage } from "@kiji-kinetics/area-commerce-contract/server/queue-messages";
import { newRequestId } from "@kiji-kinetics/kernel/ids";
import { sendTraced, traceWarn } from "@kiji-kinetics/kernel/observability";

type ApprovedCommerceActionEntry = VariantBy<
  ActionLedgerEntry,
  "state",
  "executing" | "indeterminate"
>;

/** One approved action on an engine record, with what its call needs. */
type ApprovedEngineInput = Readonly<{
  env: Env;
  scope: OrganisationExecutionScope;
  action: ApprovedCommerceActionEntry;
  now: number;
  fetcher: typeof fetch | undefined;
}>;

export async function validateCommerceActionAuthorityBeforeExecution(
  input: Readonly<{
    scope: OrganisationExecutionScope;
    action: LedgerCanonicalAction;
    now: number;
  }>,
): Promise<Result<null, CommerceProviderExecutionError>> {
  if (
    input.scope.organisationId !== input.action.organisationId ||
    !(await input.scope.isActive())
  ) {
    return {
      ok: false,
      error: { code: "commerce_action_authority_superseded" },
    };
  }
  const requestAuthority = parseStoredRequestAuthority(
    input.action.requestAuthority,
  );
  if (
    !requestAuthority.ok ||
    requestAuthority.value.requestAuthority.organisationId !==
      input.action.organisationId
  ) {
    return {
      ok: false,
      error: { code: "commerce_action_authority_superseded" },
    };
  }
  const requiredCapability = commerceActionCapability(input.action);
  const liveAuthority = await authorizeCapabilityUse({
    db: input.scope.database,
    accountAccess: input.scope.accountAccess,
    userAuthority: acceptedExecutionAuthority(
      input.action.sessionId,
      input.action.nonce.value,
    ),
    action: "execute",
    organisationId: input.action.organisationId,
    authority: requestAuthority.value.requestAuthority,
    authorityPartition: input.action.authorityPartition,
    request: { capabilities: [requiredCapability] },
  });
  if (!liveAuthority.ok) {
    return {
      ok: false,
      error: { code: "commerce_action_authority_superseded" },
    };
  }
  return validateEngineActionAuthority(input.scope, input.action);
}

// An engine action has no projection. The commerce system that the proposal
// named must still be Pantry Commerce, on the same account and revision.
async function validateEngineActionAuthority(
  scope: OrganisationExecutionScope,
  action: LedgerCanonicalAction,
): Promise<Result<null, CommerceProviderExecutionError>> {
  if (action.authority.kind !== "commerce_system") {
    return authorityRebaseRequired(0, 0);
  }
  const authority = await resolveOrganisationCommerceSystemAuthority({
    db: scope.database,
    organisationId: action.organisationId,
  });
  if (
    !authority.ok ||
    authority.value.commerceSystem.kind !== action.authority.system ||
    authority.value.provider !== "commerce" ||
    authority.value.integrationAccountId !== action.integrationAccountId ||
    authority.value.commerceSystem.revision !== action.authority.revision
  ) {
    return authorityRebaseRequired(
      action.authority.revision,
      authority.ok ? authority.value.commerceSystem.revision : 0,
    );
  }
  return { ok: true, value: null };
}

function commerceActionCapability(
  action: LedgerCanonicalAction,
): ProviderCapabilityDefinition {
  return {
    kind: "provider_resource",
    capabilityId: "commerce.action.propose",
    capabilityVersion: 1,
    integrationAccountId: action.integrationAccountId,
    resourceScope: action.resourceKey,
  };
}

export async function admitCommerceActionCapability(
  input: Readonly<{
    scope: OrganisationExecutionScope;
    action: LedgerCanonicalAction;
    path: CommerceActionPath;
  }>,
): Promise<Result<null, CommerceProviderExecutionError>> {
  if (
    input.scope.organisationId !== input.action.organisationId ||
    !(await input.scope.isActive())
  ) {
    return {
      ok: false,
      error: { code: "commerce_action_authority_superseded" },
    };
  }
  const capability = commerceActionPathCapability(input.path);
  if (capability === null) return { ok: true, value: null };
  const admitted = await admitCommerceCapability({
    db: input.scope.database,
    organisationId: input.action.organisationId,
    capability,
    scope: { kind: "organisation" },
  });
  return admitted.ok
    ? { ok: true, value: null }
    : { ok: false, error: { code: "commerce_action_capability_inactive" } };
}

function commerceActionPathCapability(
  path: CommerceActionPath,
): CommerceCapability | null {
  switch (path.kind) {
    case "publish_catalog_listing":
    case "attach_tracking":
      return "online_commerce";
    case "update_product_description":
    case "adjust_offer_price":
    case "cancel_order":
    case "publish_cafe_menu":
    case "change_menu_price":
    case "refund_order":
    case "resolve_unplaced_capture":
    case "change_checkout_payment_routes":
    case "change_checkout_design":
    case "stock_operation":
      return "core";
    case "submit_supplier_payout":
    case "resume_supplier_payout_funding":
      return null;
    default:
      return assertNever(path);
  }
}

export async function reconcileCommerceProviderAction(
  input: Readonly<{
    env: Env;
    scope: OrganisationExecutionScope;
    action: VariantBy<ActionLedgerEntry, "state", "indeterminate">;
    now: number;
    fetcher?: typeof fetch;
  }>,
): Promise<
  Result<CommerceProviderReconciliation, CommerceProviderExecutionError>
> {
  const path = parseCommerceActionPath(input.action.action);
  if (!path.ok) return path;
  if (isEngineAction(path.value)) {
    // The merchant revision moves after a commit, so the receipt under the
    // action's key, or the record itself, decides. With none, the action may
    // run again.
    const outcome = await runApprovedEngineAction(
      { ...input, fetcher: input.fetcher },
      path.value,
      "reconcile",
    );
    if (!outcome.ok) return outcome;
    switch (outcome.value.kind) {
      case "settled":
        return {
          ok: true,
          value: { kind: "settled", receipt: outcome.value.receipt },
        };
      case "absent":
        return {
          ok: true,
          value: {
            kind: "retryable",
            evidence: {
              kind: "provider_idempotency_absent",
              integrationAccountId: input.action.action.integrationAccountId,
              idempotencyKey: input.action.idempotencyKey,
              observedAt: input.now,
            },
          },
        };
      case "indeterminate":
        return { ok: true, value: { kind: "unresolved" } };
    }
  }
  return { ok: false, error: { code: "commerce_action_path_invalid" } };
}

export async function executeCommerceProviderAction(input: {
  readonly env: Env;
  scope: OrganisationExecutionScope;
  readonly action: ExecutingActionLedgerEntry;
  readonly now: number;
  readonly fetcher?: typeof fetch;
}): Promise<Result<CommerceProviderOperation, CommerceProviderExecutionError>> {
  const path = parseCommerceActionPath(input.action.action);
  if (!path.ok) return path;
  if (isEngineAction(path.value)) {
    const outcome = await runApprovedEngineAction(
      { ...input, fetcher: input.fetcher },
      path.value,
      "execute",
    );
    if (!outcome.ok) return outcome;
    switch (outcome.value.kind) {
      case "settled":
        return {
          ok: true,
          value: {
            kind: "provider_receipt",
            receipt: outcome.value.receipt,
          },
        };
      case "indeterminate":
        return {
          ok: false,
          error: { code: "commerce_action_provider_indeterminate" },
        };
      case "absent":
        return {
          ok: false,
          error: { code: "commerce_action_provider_execution_failed" },
        };
    }
  }
  return { ok: false, error: { code: "commerce_action_path_invalid" } };
}

function authorityRebaseRequired(
  expectedRevision: number,
  actualRevision: number,
): Result<never, CommerceProviderExecutionError> {
  return {
    ok: false,
    error: {
      code: "commerce_action_authority_rebase_required",
      expectedRevision,
      actualRevision,
    },
  };
}

type CommerceTrackingAttachmentResult =
  | Readonly<{ kind: "settled"; receipt: CommerceEngineProviderReceipt }>
  | Readonly<{ kind: "absent" }>
  | Readonly<{ kind: "indeterminate" }>;

/**
 * Publishes the menu that the approval signed. Commerce checks the menu
 * revision and each offer and plan revision at commit, so a menu that the
 * shop changed since the proposal is refused there.
 */
async function publishApprovedCafeMenu(
  input: Readonly<{
    env: Env;
    scope: OrganisationExecutionScope;
    action: ApprovedCommerceActionEntry;
    path: Variant<CommerceActionPath, "publish_cafe_menu">;
    now: number;
    fetcher: typeof fetch | undefined;
  }>,
): Promise<
  Result<CommerceTrackingAttachmentResult, CommerceProviderExecutionError>
> {
  const authority = await validateCommerceActionAuthorityBeforeExecution({
    scope: input.scope,
    action: input.action.action,
    now: input.now,
  });
  if (!authority.ok) return authority;
  const merchantBinding = await resolveCommerceMerchantBinding({
    db: input.scope.database,
    organisationId: input.action.action.organisationId,
    integrationAccountId: input.action.action.integrationAccountId,
  });
  if (!merchantBinding.ok) {
    return {
      ok: false,
      error: { code: "commerce_action_provider_execution_failed" },
    };
  }
  const flowDecision = await authorizeCommerceEffectSink(
    input.scope.database,
    input.scope.accountAccess,
    input.action.action,
  );
  if (!flowDecision.ok) return flowDecision;
  const client = createCommerceClient(input.env, input.fetcher, {
    kind: "organisation",
    organisationId: String(input.action.action.organisationId),
    // The member who approved the action (Plan 80 step 3).
    actor: String(input.action.approval.principal.personId),
  });
  if (client === null) return { ok: true, value: { kind: "indeterminate" } };
  const merchantId = merchantBinding.value.merchantId;
  const stock = await client.readStockSnapshot(merchantId);
  if (!stock.ok) return { ok: true, value: { kind: "indeterminate" } };
  // Plan 108: the signed option groups first, then the menu that pins them.
  const published = await executeCafeMenuPublication(client, {
    merchantId,
    stock: stock.value,
    idempotencyKey: input.action.idempotencyKey,
    groupWrites: input.path.groupWrites,
    menu: input.path.menu,
    expectedMenuRevision: input.path.expectedMenuRevision ?? undefined,
  });
  if (published.kind === "unavailable")
    return { ok: true, value: { kind: "indeterminate" } };
  if (
    published.kind === "rejected" ||
    published.kind === "option_stock_invalid"
  )
    return { ok: true, value: { kind: "absent" } };
  await signalCafeMenuScreens(input.env, input.action);
  return {
    ok: true,
    value: {
      kind: "settled",
      receipt: commerceReceipt({
        receipt: published.result.receipt,
        actionNonce: input.action.action.nonce.value,
        resourceId: input.path.menu.menuId,
        projectionKind: "cafe_menu",
        flowDecision: flowDecision.value,
      }),
    },
  };
}

/**
 * Sets the price, and the "was" price of a deal, that the approval signed
 * (Plan 40B phase 4). Commerce checks the offer revision at commit, so a
 * price that changed since the proposal is refused there and stays.
 */
async function changeApprovedMenuPrice(
  input: Readonly<{
    env: Env;
    scope: OrganisationExecutionScope;
    action: ApprovedCommerceActionEntry;
    path: Variant<CommerceActionPath, "change_menu_price">;
    now: number;
    fetcher: typeof fetch | undefined;
  }>,
): Promise<
  Result<CommerceTrackingAttachmentResult, CommerceProviderExecutionError>
> {
  const authority = await validateCommerceActionAuthorityBeforeExecution({
    scope: input.scope,
    action: input.action.action,
    now: input.now,
  });
  if (!authority.ok) return authority;
  const merchantBinding = await resolveCommerceMerchantBinding({
    db: input.scope.database,
    organisationId: input.action.action.organisationId,
    integrationAccountId: input.action.action.integrationAccountId,
  });
  if (!merchantBinding.ok) {
    return {
      ok: false,
      error: { code: "commerce_action_provider_execution_failed" },
    };
  }
  const flowDecision = await authorizeCommerceEffectSink(
    input.scope.database,
    input.scope.accountAccess,
    input.action.action,
  );
  if (!flowDecision.ok) return flowDecision;
  const client = createCommerceClient(input.env, input.fetcher, {
    kind: "organisation",
    organisationId: String(input.action.action.organisationId),
    // The member who approved the action (Plan 80 step 3).
    actor: String(input.action.approval.principal.personId),
  });
  if (client === null) return { ok: true, value: { kind: "indeterminate" } };
  const updated = await client.updateOffer({
    merchantId: merchantBinding.value.merchantId,
    idempotencyKey: input.action.idempotencyKey,
    offerId: input.path.offerId,
    expectedOfferRevision: input.path.expectedOfferRevision,
    changes: {
      price: input.path.after.price,
      compareAtPrice: input.path.after.compareAtPrice,
    },
  });
  if (!updated.ok) return { ok: true, value: { kind: "indeterminate" } };
  if (updated.value.outcome === "rejected")
    return { ok: true, value: { kind: "absent" } };
  await signalCafeMenuScreens(input.env, input.action);
  await costsPagesChanged.use()(input.env, input.scope);
  return {
    ok: true,
    value: {
      kind: "settled",
      receipt: commerceReceipt({
        receipt: updated.value.receipt,
        actionNonce: input.action.action.nonce.value,
        resourceId: input.path.offerId,
        projectionKind: "offer",
        flowDecision: flowDecision.value,
      }),
    },
  };
}

async function reconcileApprovedMenuPrice(
  input: Readonly<{
    env: Env;
    scope: OrganisationExecutionScope;
    action: ApprovedCommerceActionEntry;
    path: Variant<CommerceActionPath, "change_menu_price">;
    now: number;
    fetcher: typeof fetch | undefined;
  }>,
): Promise<
  Result<CommerceTrackingAttachmentResult, CommerceProviderExecutionError>
> {
  const call = await openApprovedEngineCall(input);
  if (!call.ok || call.value === null)
    return call.ok ? { ok: true, value: { kind: "indeterminate" } } : call;
  const { client, merchantId, flowDecision } = call.value;
  const reconciliation = await reconcileCommerceOfferUpdate({
    client,
    merchantId,
    idempotencyKey: input.action.idempotencyKey,
    offerId: input.path.offerId,
  });
  if (reconciliation.kind !== "committed")
    return { ok: true, value: reconciliation };
  await signalCafeMenuScreens(input.env, input.action);
  return {
    ok: true,
    value: {
      kind: "settled",
      receipt: commerceReceipt({
        receipt: reconciliation.receipt,
        actionNonce: input.action.action.nonce.value,
        resourceId: input.path.offerId,
        projectionKind: "offer",
        flowDecision,
      }),
    },
  };
}

/**
 * Refunds exactly what the approval signed. The merchant and payment revisions
 * are current ones; the order revision is the proposal's, so an order that
 * changed since the proposal is refused.
 */
async function refundApprovedOrder(
  input: Readonly<{
    env: Env;
    scope: OrganisationExecutionScope;
    action: ApprovedCommerceActionEntry;
    path: Variant<CommerceActionPath, "refund_order">;
    now: number;
    fetcher: typeof fetch | undefined;
  }>,
): Promise<
  Result<CommerceTrackingAttachmentResult, CommerceProviderExecutionError>
> {
  const authority = await validateCommerceActionAuthorityBeforeExecution({
    scope: input.scope,
    action: input.action.action,
    now: input.now,
  });
  if (!authority.ok) return authority;
  const merchantBinding = await resolveCommerceMerchantBinding({
    db: input.scope.database,
    organisationId: input.action.action.organisationId,
    integrationAccountId: input.action.action.integrationAccountId,
  });
  if (!merchantBinding.ok) {
    return {
      ok: false,
      error: { code: "commerce_action_provider_execution_failed" },
    };
  }
  const flowDecision = await authorizeCommerceEffectSink(
    input.scope.database,
    input.scope.accountAccess,
    input.action.action,
  );
  if (!flowDecision.ok) return flowDecision;
  const client = createCommerceClient(input.env, input.fetcher, {
    kind: "organisation",
    organisationId: String(input.action.action.organisationId),
    // The member who approved the action (Plan 80 step 3).
    actor: String(input.action.approval.principal.personId),
  });
  if (client === null) return { ok: true, value: { kind: "indeterminate" } };
  const merchantId = merchantBinding.value.merchantId;
  const snapshot = await client.readSnapshot(merchantId);
  if (!snapshot.ok) return { ok: true, value: { kind: "indeterminate" } };
  const payment = snapshot.value.resources.payments.find(
    (candidate) => candidate.id === input.path.paymentId,
  );
  if (payment === undefined) return { ok: true, value: { kind: "absent" } };
  const refunded = await submitOrderRefund(
    client,
    {
      merchantId,
      expectedMerchantRevision: snapshot.value.merchantRevision,
      idempotencyKey: input.action.idempotencyKey,
      orderId: input.path.providerOrderId,
      orderRevision: input.path.expectedOrderRevision,
      paymentId: payment.id,
      paymentRevision: payment.revision,
      refundAttemptId: commerceRefundAttemptId(input.action.action.nonce.value),
      refundPolicyId: input.path.refundPolicyId,
      amount: {
        amountMinor: input.path.amountMinor,
        currency: input.path.currency,
      },
      allocation: orderRefundAllocation(input.path),
      reason: input.path.reason,
    },
    input.path,
  );
  if (!refunded.ok)
    return refunded.error.kind === "rejected"
      ? { ok: true, value: { kind: "absent" } }
      : { ok: true, value: { kind: "indeterminate" } };
  if (refunded.value.outcome === "rejected")
    return { ok: true, value: { kind: "absent" } };
  return {
    ok: true,
    value: {
      kind: "settled",
      receipt: commerceReceipt({
        receipt: refunded.value.receipt,
        actionNonce: input.action.action.nonce.value,
        resourceId: input.path.orderId,
        projectionKind: "order_refund",
        flowDecision: flowDecision.value,
      }),
    },
  };
}

/**
 * Runs or reconciles the stock change that the approval signed, under the
 * member who approved it, and refreshes the Portal's stock records after it.
 */
async function runApprovedStockOperation(
  input: Readonly<{
    env: Env;
    scope: OrganisationExecutionScope;
    action: ApprovedCommerceActionEntry;
    path: Variant<CommerceActionPath, "stock_operation">;
    now: number;
    fetcher: typeof fetch | undefined;
  }>,
  run: typeof executeStockOperation,
): Promise<
  Result<CommerceTrackingAttachmentResult, CommerceProviderExecutionError>
> {
  const authority = await validateCommerceActionAuthorityBeforeExecution({
    scope: input.scope,
    action: input.action.action,
    now: input.now,
  });
  if (!authority.ok) return authority;
  const merchantBinding = await resolveCommerceMerchantBinding({
    db: input.scope.database,
    organisationId: input.action.action.organisationId,
    integrationAccountId: input.action.action.integrationAccountId,
  });
  if (!merchantBinding.ok)
    return { ok: true, value: { kind: "indeterminate" } };
  const flowDecision = await authorizeCommerceEffectSink(
    input.scope.database,
    input.scope.accountAccess,
    input.action.action,
  );
  if (!flowDecision.ok) return flowDecision;
  const organisationId = String(input.action.action.organisationId);
  const actor = String(input.action.approval.principal.personId);
  const caller = { kind: "organisation", organisationId, actor } as const;
  const admin = createCommerceClient(input.env, input.fetcher, caller);
  const plane = createCommerceEntityPlaneClient(
    input.env,
    input.fetcher,
    caller,
  );
  if (admin === null || plane === null)
    return { ok: true, value: { kind: "indeterminate" } };
  const result: StockExecution = await run({
    admin,
    plane,
    organisationId,
    merchantId: merchantBinding.value.merchantId,
    actor,
    idempotencyKey: input.action.idempotencyKey,
    nonce: input.action.action.nonce.value,
    action: input.path,
    now: input.now,
  });
  if (result.kind !== "settled") return { ok: true, value: result };
  await refreshStockRecords(input);
  return {
    ok: true,
    value: {
      kind: "settled",
      receipt: commerceReceipt({
        receipt: result.receipt,
        actionNonce: input.action.action.nonce.value,
        resourceId: stockOperationResourceId(input.path.operation),
        projectionKind: "stock_operation",
        flowDecision: flowDecision.value,
      }),
    },
  };
}

async function refreshStockRecords(
  input: Readonly<{ env: Env; action: ApprovedCommerceActionEntry }>,
): Promise<void> {
  const message = createCommerceOutboxReconcileQueueMessage({
    requestId: newRequestId(),
    receivedAt: Date.now(),
    organisationId: input.action.action.organisationId,
    integrationAccountId: input.action.action.integrationAccountId,
  });
  try {
    await sendTraced(input.env, input.env.EVENT_Q, message, {
      contentType: "json",
    });
  } catch {
    // Scheduled recovery drains the native outbox independently of this call.
    traceWarn("stock_action.projection_refresh_pending", {
      requestId: message.requestId,
    });
  }
}

/**
 * What an approved call of the Commerce engine checks first: the authority
 * that the proposal named, the merchant binding and the flow of its
 * information. Then the client of the member who approved it. Null when the
 * binding or the client is missing, so that the outcome stays unknown.
 */
async function openApprovedEngineCall(input: ApprovedEngineInput): Promise<
  Result<
    Readonly<{
      client: CommerceAdminClient;
      merchantId: string;
      flowDecision: Variant<FlowDecision, "allow">;
    }> | null,
    CommerceProviderExecutionError
  >
> {
  const authority = await validateCommerceActionAuthorityBeforeExecution({
    scope: input.scope,
    action: input.action.action,
    now: input.now,
  });
  if (!authority.ok) return authority;
  const merchantBinding = await resolveCommerceMerchantBinding({
    db: input.scope.database,
    organisationId: input.action.action.organisationId,
    integrationAccountId: input.action.action.integrationAccountId,
  });
  if (!merchantBinding.ok) return { ok: true, value: null };
  const flowDecision = await authorizeCommerceEffectSink(
    input.scope.database,
    input.scope.accountAccess,
    input.action.action,
  );
  if (!flowDecision.ok) return flowDecision;
  const client = createCommerceClient(input.env, input.fetcher, {
    kind: "organisation",
    organisationId: String(input.action.action.organisationId),
    // The member who approved the action (Plan 80 step 3).
    actor: String(input.action.approval.principal.personId),
  });
  return {
    ok: true,
    value:
      client === null
        ? null
        : {
            client,
            merchantId: merchantBinding.value.merchantId,
            flowDecision: flowDecision.value,
          },
  };
}

/**
 * Runs one approved call of the engine under the member who approved it, and
 * gives its receipt.
 */
async function runApprovedEngineCall(
  input: ApprovedEngineInput,
  projectionKind: EngineReceiptProjectionKind,
  run: (
    client: CommerceAdminClient,
    merchantId: string,
  ) => Promise<EngineChangeOutcome>,
): Promise<
  Result<CommerceTrackingAttachmentResult, CommerceProviderExecutionError>
> {
  const call = await openApprovedEngineCall(input);
  if (!call.ok || call.value === null)
    return call.ok ? { ok: true, value: { kind: "indeterminate" } } : call;
  const outcome = await run(call.value.client, call.value.merchantId);
  if (outcome.kind !== "settled") return { ok: true, value: outcome };
  return {
    ok: true,
    value: {
      kind: "settled",
      receipt: commerceReceipt({
        receipt: outcome.receipt,
        actionNonce: input.action.action.nonce.value,
        resourceId: outcome.resourceId,
        projectionKind,
        flowDecision: call.value.flowDecision,
      }),
    },
  };
}

/**
 * Runs the action on an engine record that the approval signed, or reads
 * whether it ran.
 */
function runApprovedEngineAction(
  input: ApprovedEngineInput,
  path: Extract<CommerceActionPath, Readonly<{ kind: EngineActionKind }>>,
  mode: "execute" | "reconcile",
): Promise<
  Result<CommerceTrackingAttachmentResult, CommerceProviderExecutionError>
> {
  const execute = mode === "execute";
  switch (path.kind) {
    case "stock_operation":
      return runApprovedStockOperation(
        { ...input, path },
        execute ? executeStockOperation : reconcileStockOperation,
      );
    case "refund_order":
      return execute
        ? refundApprovedOrder({ ...input, path })
        : reconcileApprovedOrderRefund({ ...input, path });
    case "change_menu_price":
      return execute
        ? changeApprovedMenuPrice({ ...input, path })
        : reconcileApprovedMenuPrice({ ...input, path });
    case "publish_cafe_menu":
      return execute
        ? publishApprovedCafeMenu({ ...input, path })
        : reconcileApprovedCafeMenu({ ...input, path });
    case "resolve_unplaced_capture":
      return runApprovedEngineCall(input, "unplaced_capture", (client, id) =>
        runCaptureResolution(client, id, path, mode),
      );
    case "change_checkout_payment_routes":
    case "change_checkout_design":
      return runApprovedEngineCall(input, "checkout_profile", (client, id) => {
        const run = {
          merchantId: id,
          actionNonce: input.action.action.nonce.value,
          actor: String(input.action.approval.principal.personId),
          now: input.now,
          mode,
        };
        return path.kind === "change_checkout_design"
          ? runCheckoutDesignChange(client, path, run)
          : runCheckoutRoutesChange(client, path, run);
      });
    case "update_product_description":
    case "publish_catalog_listing":
    case "adjust_offer_price":
    case "cancel_order":
    case "attach_tracking":
      return runApprovedGovernedAction(input, path, mode);
    default:
      return assertNever(path);
  }
}

/** One of the five governed actions, under the member who approved it. */
async function runApprovedGovernedAction(
  input: ApprovedEngineInput,
  path: Parameters<typeof runGovernedEngineAction>[1],
  mode: "execute" | "reconcile",
): Promise<
  Result<CommerceTrackingAttachmentResult, CommerceProviderExecutionError>
> {
  const call = await openApprovedEngineCall(input);
  if (!call.ok || call.value === null)
    return call.ok ? { ok: true, value: { kind: "indeterminate" } } : call;
  const result = await runGovernedEngineAction(
    {
      ...call.value,
      idempotencyKey: input.action.idempotencyKey,
      actionNonce: input.action.action.nonce.value,
      mode,
    },
    path,
  );
  // The open Costs pages show the price.
  if (
    path.kind === "adjust_offer_price" &&
    result.ok &&
    result.value.kind === "settled"
  )
    await costsPagesChanged.use()(input.env, input.scope);
  return result;
}

async function reconcileApprovedOrderRefund(
  input: Readonly<{
    env: Env;
    scope: OrganisationExecutionScope;
    action: ApprovedCommerceActionEntry;
    path: Variant<CommerceActionPath, "refund_order">;
    now: number;
    fetcher: typeof fetch | undefined;
  }>,
): Promise<
  Result<CommerceTrackingAttachmentResult, CommerceProviderExecutionError>
> {
  const call = await openApprovedEngineCall(input);
  if (!call.ok || call.value === null)
    return call.ok ? { ok: true, value: { kind: "indeterminate" } } : call;
  const reconciliation = await reconcileCommerceOrderRefund({
    client: call.value.client,
    merchantId: call.value.merchantId,
    idempotencyKey: input.action.idempotencyKey,
    refundAttemptId: commerceRefundAttemptId(input.action.action.nonce.value),
  });
  switch (reconciliation.kind) {
    case "committed":
      return {
        ok: true,
        value: {
          kind: "settled",
          receipt: commerceReceipt({
            receipt: reconciliation.receipt,
            actionNonce: input.action.action.nonce.value,
            resourceId: input.path.orderId,
            projectionKind: "order_refund",
            flowDecision: call.value.flowDecision,
          }),
        },
      };
    case "absent":
      return { ok: true, value: { kind: "absent" } };
    case "indeterminate":
      return { ok: true, value: { kind: "indeterminate" } };
  }
}

async function reconcileApprovedCafeMenu(
  input: Readonly<{
    env: Env;
    scope: OrganisationExecutionScope;
    action: ApprovedCommerceActionEntry;
    path: Variant<CommerceActionPath, "publish_cafe_menu">;
    now: number;
    fetcher: typeof fetch | undefined;
  }>,
): Promise<
  Result<CommerceTrackingAttachmentResult, CommerceProviderExecutionError>
> {
  const call = await openApprovedEngineCall(input);
  if (!call.ok || call.value === null)
    return call.ok ? { ok: true, value: { kind: "indeterminate" } } : call;
  const { client, merchantId, flowDecision } = call.value;
  const reconciliation = await reconcileCommerceCafeMenuPublication({
    client,
    merchantId,
    idempotencyKey: input.action.idempotencyKey,
    menuId: input.path.menu.menuId,
  });
  if (reconciliation.kind !== "committed")
    return { ok: true, value: reconciliation };
  await signalCafeMenuScreens(input.env, input.action);
  return {
    ok: true,
    value: {
      kind: "settled",
      receipt: commerceReceipt({
        receipt: reconciliation.receipt,
        actionNonce: input.action.action.nonce.value,
        resourceId: input.path.menu.menuId,
        projectionKind: "cafe_menu",
        flowDecision,
      }),
    },
  };
}

/** A lost signal costs the screens a later read, never the publication. */
async function signalCafeMenuScreens(
  env: Env,
  action: ApprovedCommerceActionEntry,
): Promise<void> {
  try {
    const organisation =
      await requireActiveOrganisationActor<MenuBoardOrganisationActor>({
        env,
        organisationId: action.action.organisationId,
        now: Date.now(),
      });
    await organisation.signalMenuScreens({
      organisationId: action.action.organisationId,
    });
  } catch {
    return;
  }
}

async function authorizeCommerceEffectSink(
  db: OrganisationDatabase,
  accountAccess: OrganisationAccess,
  action: LedgerCanonicalAction,
): Promise<
  Result<Variant<FlowDecision, "allow">, CommerceProviderExecutionError>
> {
  const binding = await FlowBinding.restore(action.flowBinding);
  if (
    !binding.ok ||
    !flowBindingMatchesIdentity(binding.value, {
      organisationId: action.organisationId,
      sessionId: action.sessionId,
      authorityPartitionDigest: action.authorityPartition.digest,
    })
  ) {
    return {
      ok: false,
      error: { code: "commerce_action_flow_binding_invalid" },
    };
  }
  const decision = await decideCurrentAuthorityFlowSink(db, accountAccess, {
    binding: binding.value,
    sink: {
      kind: "tool_effect",
      destinationAuthority: action.requestAuthority,
      capabilityId: "commerce.action.propose",
      integrationAccountId: action.integrationAccountId,
      resourceScope: action.resourceKey,
      approvalSatisfied: true,
    },
  });
  return decision.kind === "allow"
    ? { ok: true, value: decision }
    : { ok: false, error: { code: "commerce_action_flow_denied" } };
}
