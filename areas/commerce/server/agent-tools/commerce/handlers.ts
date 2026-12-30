import { pantryCommerceAccess } from "@kiji-kinetics/area-commerce-contract/server/client";
import { isSystemCommerceEntity } from "@kiji-kinetics/commerce-contracts";
import type { PaymentsReadRequest } from "./services";
import {
  CommerceEntityPlaneClient,
  normalizeCommercePickupCode,
  type CommerceAdminClient,
} from "@kiji-kinetics/commerce-client";
import { ToolRequestError } from "@kiji-kinetics/agent-tools/errors";
import type {
  CaseAssignment,
  HarnessTurnLease,
} from "@kiji-kinetics/contracts";
import type { Env } from "@kiji-kinetics/kernel/env";
import type { Result } from "@kiji-kinetics/kernel/result";
import {
  SessionExecutionAdmission,
  requireSessionExecution,
  admittedSessionOperation,
} from "@kiji-kinetics/agent/actors/session-execution-admission";
import { commerceGraphResponseBody } from "../../entity-plane/routes";
import { merchantReportDefinition } from "../../entity-plane/merchant-reports";
import type { CommerceObservationEntity } from "@kiji-kinetics/agent/actors/agent-session-information-flow";
import { runMerchantReport } from "../../entity-plane/merchant-report-runner";
import { resolveOrganisationCommerceSystemAuthority } from "@kiji-kinetics/connections/data/organisation-commerce-system";
import { resolveCurrentOrganisationCommerceMerchantBinding } from "@kiji-kinetics/connections/data/commerce-merchant-binding";
import { createCommerceClient } from "@kiji-kinetics/area-commerce-contract/server/client";
import {
  readCafeSoldOutMenu,
  type CounterSaleReadRequest,
  type CounterSaleSameCode,
  type CounterSaleToolRead,
  type SoldOutToolRead,
} from "@kiji-kinetics/area-cafe-contract/server/order-queue-commands";
import type { CounterSaleView } from "@kiji-kinetics/area-cafe-contract/server/counter-sale";
import { presentPayments, type PaymentsToolRead } from "../../payments-read";
import { cafeServices } from "@kiji-kinetics/area-cafe-contract/server/cafe-services";
import {
  PRODUCT_SALES_SOURCE_TYPES,
  readBoundProductSales,
} from "../../entity-plane/product-sales-report";
import {
  STOCK_SHORTAGE_SOURCE_TYPE,
  readBoundStockShortages,
} from "../../entity-plane/stock-shortage-report";
import {
  isRequestableEntityTypeRead,
  readNeedsPrivateChat,
  type RequestableEntityTypeRead,
} from "@kiji-kinetics/authority/authorization/requestable-capabilities";
import { commerceCanonicalResourceId } from "@kiji-kinetics/area-commerce-contract/server/resource-ids";
import {
  createCurrentSourceFlowLabel,
  decideContextAdmission,
  integrationResourceScopeForGrant,
  outsideWrittenFlowLabel,
} from "@kiji-kinetics/authority/policy/index";
import { listAccessGrants } from "@kiji-kinetics/authority/data/access-grants";
import type { AccessGrant } from "@kiji-kinetics/authority/authorization/access-grants/types";
import { holdsBuyerWrittenText } from "../../entity-plane/buyer-text";
import { CommerceEngineSource } from "../../entity-plane/commerce-source";
import { createCommerceGraphReader } from "../../entity-plane/selected-graph-reader";
import {
  CommerceReadRequestError,
  type CommerceContextAssemblyError,
} from "@kiji-kinetics/area-commerce-contract/server/read-errors";
import {
  assembleCommerceContext,
  selectCommerceContextSourceGrant,
} from "../../entity-plane/context-read";
import type { SessionToolContext } from "@kiji-kinetics/agent/agent-tools/context";
import {
  admitCommerceReadObservation,
  prepareStaffPageWork,
  requestableReportRead,
  selectMerchantReportSourceGrant,
} from "./read-support";
import type { PreparedCommerceRead } from "@kiji-kinetics/area-commerce-contract/server/tool-reads";

export async function prepareCommerceReadForEmbeddedHarness(
  env: Env,
  execution: SessionExecutionAdmission,
  lease: HarnessTurnLease,
  assignment: CaseAssignment,
  selectGrant: (
    input: Readonly<{
      organisationId: string;
      merchantId: string;
      grants: readonly import("@kiji-kinetics/authority/authorization/access-grants/types").AccessGrant[];
      now: string;
    }>,
  ) => Result<
    import("@kiji-kinetics/authority/authorization/access-grants/types").AccessGrant,
    CommerceContextAssemblyError
  >,
  label: string,
): Promise<PreparedCommerceRead> {
  const organisationId = execution.scope.organisationId;
  await requireSessionExecution(execution, lease);
  if (
    assignment.sessionId !== lease.session.sessionId ||
    assignment.caseId.length === 0
  ) {
    throw new Error(`${label} information-flow identity unavailable`);
  }
  const [commerceAuthority, binding, grants] = await Promise.all([
    resolveOrganisationCommerceSystemAuthority({
      db: execution.scope.database,
      organisationId,
    }),
    resolveCurrentOrganisationCommerceMerchantBinding({
      db: execution.scope.database,
      organisationId,
    }),
    listAccessGrants({
      db: execution.scope.database,
      organisationId,
      lifecycle: "active",
    }),
  ]);
  if (!commerceAuthority.ok) {
    throw new Error(`${label} provider authority unavailable`);
  }
  if (!binding.ok) {
    throw new Error(`${label} Commerce binding unavailable`);
  }
  if (!grants.ok) {
    throw new Error(`${label} source policy unavailable`);
  }
  const now = new Date().toISOString();
  const merchantId = String(binding.value.merchantId);
  const sourceGrant = selectGrant({
    organisationId: String(organisationId),
    merchantId,
    grants: grants.value,
    now,
  });
  if (!sourceGrant.ok) {
    throw new CommerceReadRequestError(sourceGrant.error);
  }
  const resourceScope = integrationResourceScopeForGrant(sourceGrant.value);
  if (resourceScope === null) {
    throw new Error(`${label} source scope unavailable`);
  }
  const flowLabel = await createCurrentSourceFlowLabel({
    kind: "integration_resource",
    db: execution.scope.database,
    organisationId,
    integrationAccountId: String(commerceAuthority.value.integrationAccountId),
    resourceScope,
    capabilityId: sourceGrant.value.target.capabilityId,
    grantIds: [sourceGrant.value.grantId],
  });
  if (!flowLabel.ok) {
    throw new Error(`${label} flow label invalid: ${flowLabel.error.code}`);
  }
  const admission = await decideContextAdmission({
    subject: {
      kind: "authority_derived",
      requestAuthority: lease.requestAuthority,
      caseId: String(assignment.caseId),
    },
    inputLabel: flowLabel.value,
  });
  if (admission.kind !== "admit") {
    throw new Error(`${label} information-flow admission denied`);
  }
  if (
    env.COMMERCE_BASE_URL === undefined ||
    env.COMMERCE_SERVICE_TOKEN === undefined
  ) {
    throw new Error(`${label} Commerce unavailable`);
  }
  let client: CommerceEntityPlaneClient;
  try {
    client = new CommerceEntityPlaneClient({
      baseUrl: env.COMMERCE_BASE_URL,
      ...pantryCommerceAccess(
        env.COMMERCE_SERVICE_TOKEN,
        String(organisationId),
        admittedSessionOperation(
          execution,
          lease,
          env.COMMERCE.fetch.bind(env.COMMERCE),
        ),
      ),
    });
  } catch {
    throw new Error(`${label} Commerce unavailable`);
  }
  const commerceEngine = new CommerceEngineSource({
    organisationId: String(organisationId),
    merchantId,
    integrationAccountId: String(binding.value.integrationAccountId),
    client,
  });
  const reader = createCommerceGraphReader({
    organisationId,
    merchantId,
    commerce: commerceEngine,
  });
  await requireSessionExecution(execution, lease);
  return {
    execution,
    merchantId,
    integrationAccountId: String(commerceAuthority.value.integrationAccountId),
    resourceScope,
    grants: grants.value,
    label: flowLabel.value,
    reader,
    now,
  };
}

function observedCommerceEntities(
  result: import("@kiji-kinetics/commerce-contracts").CommerceGraphQueryResult,
  merchantId: string,
): readonly CommerceObservationEntity[] {
  const observed: CommerceObservationEntity[] = [];
  for (const entity of result.entities) {
    const entityId =
      isSystemCommerceEntity(entity) && entity.provenance.source === "commerce"
        ? commerceCanonicalResourceId(merchantId, entity.reference.entityId)
        : entity.reference.entityId;
    observed.push({
      entityType: entity.reference.typeId,
      entityId,
      revision: Number(entity.revision),
    });
  }
  for (const entry of result.listEntries) {
    observed.push({
      entityType: `list_entry:${String(entry.listId)}`,
      entityId: String(entry.entryId),
      revision: Number(entry.revision),
    });
  }
  return observed;
}

export async function readEntityContextForEmbeddedHarness(
  context: SessionToolContext,
  request: import("@kiji-kinetics/commerce-contracts").CommerceContextRequest,
): Promise<
  import("@kiji-kinetics/commerce-contracts").CommerceGraphQueryResult
> {
  const { env, storage, execution, lease, assignment } = context;
  const prepared = await prepareCommerceReadForEmbeddedHarness(
    env,
    execution,
    lease,
    assignment,
    selectEntityContextSourceGrant.bind(null, lease, request),
    "commerce entity context",
  ).catch(requestableRecordRead.bind(null, request));
  const read = await assembleCommerceContext({
    organisationId: String(execution.scope.organisationId),
    merchantId: prepared.merchantId,
    grants: prepared.grants,
    requestAuthority: lease.requestAuthority,
    causationId: String(lease.turn.turnId),
    request,
    reader: prepared.reader,
    now: prepared.now,
  });
  if (!read.ok) {
    requestableRecordRead(request, new CommerceReadRequestError(read.error));
  }
  const result = commerceGraphResponseBody(read.value).result;
  await admitCommerceReadObservation(
    storage,
    lease,
    holdsBuyerWrittenText(read.value)
      ? { ...prepared, label: await outsideWrittenFlowLabel(prepared.label) }
      : prepared,
    result,
    Number(read.value.merchantRevision),
    "commerce entity context",
    observedCommerceEntities(read.value, prepared.merchantId),
  );
  return read.value;
}

function selectEntityContextSourceGrant(
  lease: HarnessTurnLease,
  request: import("@kiji-kinetics/commerce-contracts").CommerceContextRequest,
  input: Readonly<{
    organisationId: string;
    merchantId: string;
    grants: readonly AccessGrant[];
    now: string;
  }>,
) {
  return selectCommerceContextSourceGrant({
    organisationId: input.organisationId,
    merchantId: input.merchantId,
    grants: input.grants,
    now: input.now,
    requestAuthority: lease.requestAuthority,
    causationId: String(lease.turn.turnId),
    request,
  });
}

function requestableRecordRead(
  request: import("@kiji-kinetics/commerce-contracts").CommerceContextRequest,
  error: unknown,
): never {
  const read = recordReadOfRequest(request);
  if (
    read !== null &&
    error instanceof CommerceReadRequestError &&
    error.failure.code === "commerce_context_authority_denied"
  ) {
    throw new CommerceReadRequestError(error.failure, read);
  }
  throw error;
}

function recordReadOfRequest(
  request: import("@kiji-kinetics/commerce-contracts").CommerceContextRequest,
): RequestableEntityTypeRead | null {
  if (request.selection.kind === "entity_seeds") {
    const typeId = request.selection.seeds[0]?.typeId;
    return request.selection.seeds.every(
      (seed) => seed.origin === "system" && seed.typeId === typeId,
    )
      ? recordReadOfType(typeId)
      : null;
  }
  const query = request.selection.selector.query;
  if (query.kind === "entity_type_page") {
    return query.entityTypeId.origin === "system"
      ? recordReadOfType(query.entityTypeId.typeId)
      : null;
  }
  if (query.kind !== "commerce_list_page") {
    return null;
  }
  const listId = String(query.listId);
  return listId === "production_requests" || listId === "replenishment_queue"
    ? listId
    : null;
}

function recordReadOfType(typeId: unknown): RequestableEntityTypeRead | null {
  return typeId === "inventory_position" ||
    (isRequestableEntityTypeRead(typeId) && readNeedsPrivateChat(typeId))
    ? typeId
    : null;
}

export async function readCounterSaleForEmbeddedHarness(
  context: SessionToolContext,
  request: CounterSaleReadRequest,
): Promise<CounterSaleToolRead> {
  const { env, storage, execution, lease, assignment } = context;
  const work = await prepareStaffPageWork(
    env,
    execution,
    lease,
    assignment,
    "order",
    "counter sale",
  );
  await requireSessionExecution(execution, lease);
  const found =
    "pickupCode" in request
      ? await counterSalesOfCode(
          work.context.client,
          work.context.merchantId,
          request.pickupCode,
        )
      : { checkoutId: request.checkoutId, older: [] };
  await requireSessionExecution(execution, lease);
  const loaded = await cafeServices.use().readCounterSaleView(
    {
      env,
      scope: execution.scope,
      organisationId: execution.scope.organisationId,
      merchantId: work.context.merchantId,
      client: work.context.client,
    },
    found.checkoutId,
  );
  await requireSessionExecution(execution, lease);
  if (!loaded.ok) {
    if (
      loaded.failure.kind === "error" &&
      loaded.failure.code === "counter_sale_not_found"
    )
      throw new ToolRequestError(NO_SALE_WITH_ID);
    throw new Error("counter sale unavailable");
  }
  const view = loaded.value;
  const value: CounterSaleToolRead = {
    checkoutId: view.checkoutId,
    pantryLocationId: view.pantryLocationId,
    state: view.state,
    collectable: view.collectable,
    orderId: view.orderId,
    pickupCode: view.pickupCode ?? null,
    paymentMethod: view.paymentMethod ?? null,
    tenderBrand: view.tenderBrand ?? null,
    providerRefundable: view.providerRefundable ?? null,
    amountMinor: view.quote?.amount.amountMinor ?? null,
    currency: view.quote?.amount.currency ?? null,
    cashReceivedMinor: view.manualTender?.cashReceivedMinor ?? null,
    changeDueMinor: view.manualTender?.changeDueMinor ?? null,
    cancelWith: cancelPathOf(view),
    olderSalesWithThisCode: found.older,
    afterSale:
      view.afterSale === null
        ? null
        : {
            orderState: view.afterSale.order.state,
            paymentState: view.afterSale.payment.state,
            fulfillmentState: view.afterSale.fulfillment.state,
            refundState: view.afterSale.refundState,
          },
  };
  await admitCommerceReadObservation(
    storage,
    lease,
    work.prepared,
    value,
    view.revision,
    "counter sale",
  );
  return value;
}

const NO_SALE_WITH_ID =
  "The counter has no sale with that checkoutId. A code such as Y-536 is a pickup code and not a checkoutId: call counter_sale_read again with pickupCode. Do not guess a checkoutId. Else ask the person which sale they mean.";

const SALES_OF_ONE_CODE = 5;

function cancelPathOf(
  view: CounterSaleView,
): CounterSaleToolRead["cancelWith"] {
  if (view.state === "collecting" || view.state === "submission_unknown")
    return "counter_sale_cancel";
  return view.state === "complete" &&
    view.afterSale !== null &&
    view.afterSale.order.state !== "cancelled" &&
    view.afterSale.refundState === "none"
    ? "commerce_propose_action"
    : null;
}

async function counterSalesOfCode(
  client: CommerceAdminClient,
  merchantId: string,
  asked: string,
): Promise<
  Readonly<{ checkoutId: string; older: readonly CounterSaleSameCode[] }>
> {
  const code = normalizeCommercePickupCode(asked);
  if (code === null)
    throw new ToolRequestError(
      "pickupCode is the code of an order, one letter and three digits such as F-062. Ask the person for the code on the receipt or on the pickup board.",
    );
  const listed = await client.listOrders(merchantId, {
    code,
    limit: 2 * SALES_OF_ONE_CODE,
  });
  if (!listed.ok) throw new Error("counter sale unavailable");
  if (listed.value.records.length === 0)
    throw new ToolRequestError(
      `No order has the pickup code ${code}. A sale gets its pickup code when it is paid: an open sale that is not paid has none, and counter_sale_open gave its checkoutId. Ask the person to read the code from the receipt or the pickup board again. Do not guess a checkoutId.`,
    );
  const sales = listed.value.records
    .flatMap(({ order }) =>
      order.origin.kind === "point_of_sale"
        ? [
            {
              checkoutId: order.origin.checkoutId,
              orderId: order.id,
              placedAt: order.placedAt ?? null,
              amountMinor: order.totals.total.amountMinor,
              currency: order.totals.total.currency,
            },
          ]
        : [],
    )
    .sort((one, other) =>
      (other.placedAt ?? "").localeCompare(one.placedAt ?? ""),
    );
  const [newest, ...older] = sales;
  if (newest === undefined)
    throw new ToolRequestError(
      `The pickup code ${code} is an order that was not rung up at the counter Register. Read it with orders_read: counter_sale_read is for a sale at the counter.`,
    );
  return {
    checkoutId: newest.checkoutId,
    older: older.slice(0, SALES_OF_ONE_CODE - 1),
  };
}

export async function readPaymentsForEmbeddedHarness(
  context: SessionToolContext,
  request: PaymentsReadRequest,
): Promise<PaymentsToolRead> {
  const { env, storage, execution, lease, assignment } = context;
  const work = await prepareStaffPageWork(
    env,
    execution,
    lease,
    assignment,
    "order",
    "payments",
  );
  await requireSessionExecution(execution, lease);
  const payments = await work.context.client.readPayments(
    work.context.merchantId,
    request,
  );
  await requireSessionExecution(execution, lease);
  if (!payments.ok) {
    throw new Error("payments unavailable");
  }
  const value = presentPayments(payments.value);
  await admitCommerceReadObservation(
    storage,
    lease,
    work.prepared,
    value,
    Number(payments.value.merchantRevision),
    "payments",
  );
  return value;
}

export async function readSoldOutForEmbeddedHarness(
  context: SessionToolContext,
): Promise<SoldOutToolRead> {
  const { env, storage, execution, lease, assignment } = context;
  const work = await prepareStaffPageWork(
    env,
    execution,
    lease,
    assignment,
    "product",
    "sold out",
  );
  await requireSessionExecution(execution, lease);
  const menu = await readCafeSoldOutMenu(work.context);
  await requireSessionExecution(execution, lease);
  if (menu === null) {
    throw new Error("sold out items unavailable");
  }
  const value = { items: menu.items };
  await admitCommerceReadObservation(
    storage,
    lease,
    work.prepared,
    value,
    menu.merchantRevision,
    "sold out",
  );
  return value;
}

export async function readMerchantReportForEmbeddedHarness(
  context: SessionToolContext,
  request: import("./services").HarnessMerchantReportRequest,
): Promise<import("../../entity-plane/merchant-reports").MerchantReportResult> {
  const { env, storage, execution, lease, assignment } = context;
  const organisationId = execution.scope.organisationId;
  if (request.name === "product_sales") {
    return readProductSalesForEmbeddedHarness(
      env,
      storage,
      execution,
      lease,
      assignment,
    );
  }
  if (request.name === "low_stock_exposure") {
    return readStockShortagesForEmbeddedHarness(
      env,
      storage,
      execution,
      lease,
      assignment,
    );
  }
  const definition = merchantReportDefinition(request.name);
  const prepared = await prepareCommerceReadForEmbeddedHarness(
    env,
    execution,
    lease,
    assignment,
    selectMerchantReportSourceGrant.bind(
      null,
      lease,
      definition.entityType,
      "internal",
    ),
    "merchant report",
  ).catch(requestableReportRead.bind(null, definition.entityType));
  const report = await runMerchantReport({
    organisationId: String(organisationId),
    merchantId: prepared.merchantId,
    grants: prepared.grants,
    requestAuthority: lease.requestAuthority,
    causationId: String(lease.turn.turnId),
    reader: prepared.reader,
    allowedSensitivity: "internal",
    name: request.name,
    now: prepared.now,
  });
  if (!report.ok) {
    requestableReportRead(
      definition.entityType,
      new CommerceReadRequestError(report.error),
    );
  }
  if (report.value.kind === "reported") {
    const entities: CommerceObservationEntity[] = [];
    for (const record of report.value.population) {
      entities.push({
        entityType: record.entityType,
        entityId: record.entityId,
        revision: record.revision,
      });
    }
    await admitCommerceReadObservation(
      storage,
      lease,
      prepared,
      report.value,
      Number(report.value.merchantRevision),
      "merchant report",
      entities,
    );
  }
  return report.value;
}

async function readProductSalesForEmbeddedHarness(
  env: Env,
  storage: DurableObjectStorage,
  execution: SessionExecutionAdmission,
  lease: HarnessTurnLease,
  assignment: CaseAssignment,
): Promise<import("../../entity-plane/merchant-reports").MerchantReportResult> {
  const organisationId = execution.scope.organisationId;
  await requireSessionExecution(execution, lease);
  const unavailable = {
    kind: "unavailable" as const,
    name: "product_sales" as const,
    metric: "Seven-day booked merchandise before refunds by product.",
    reason:
      "This report requires a Kiji Checkout merchant and restricted reads of orders, variants, and products in an authorized operator conversation.",
    dependency: "authorized_product_sales_read",
  };
  const authority = await resolveOrganisationCommerceSystemAuthority({
    db: execution.scope.database,
    organisationId,
  });
  if (
    !authority.ok ||
    authority.value.commerceSystem.kind !== "builtin_commerce"
  ) {
    return unavailable;
  }
  const sources: PreparedCommerceRead[] = [];
  for (const typeId of PRODUCT_SALES_SOURCE_TYPES) {
    sources.push(
      await prepareCommerceReadForEmbeddedHarness(
        env,
        execution,
        lease,
        assignment,
        selectMerchantReportSourceGrant.bind(null, lease, typeId, "restricted"),
        "product sales",
      ),
    );
  }
  const source = sources[0];
  if (source === undefined) {
    throw new Error("product sales sources missing");
  }
  for (const prepared of sources) {
    if (
      prepared.merchantId !== source.merchantId ||
      prepared.integrationAccountId !== source.integrationAccountId ||
      prepared.integrationAccountId !==
        String(authority.value.integrationAccountId)
    ) {
      throw new Error("product sales binding changed during authorization");
    }
  }
  const client = createCommerceClient(
    env,
    admittedSessionOperation(
      execution,
      lease,
      env.COMMERCE.fetch.bind(env.COMMERCE),
    ),
    {
      kind: "organisation",
      organisationId: String(organisationId),
    },
  );
  if (client === null) {
    return unavailable;
  }
  const value = await readBoundProductSales({
    client,
    organisationId: String(organisationId),
    merchantId: source.merchantId,
    now: source.now,
  });
  for (const prepared of sources) {
    await admitCommerceReadObservation(
      storage,
      lease,
      prepared,
      value,
      value.report.merchantRevision,
      "product sales",
    );
  }
  return value;
}

async function readStockShortagesForEmbeddedHarness(
  env: Env,
  storage: DurableObjectStorage,
  execution: SessionExecutionAdmission,
  lease: HarnessTurnLease,
  assignment: CaseAssignment,
): Promise<import("../../entity-plane/merchant-reports").MerchantReportResult> {
  const organisationId = execution.scope.organisationId;
  await requireSessionExecution(execution, lease);
  const unavailable = {
    kind: "unavailable" as const,
    name: "low_stock_exposure" as const,
    metric: merchantReportDefinition("low_stock_exposure").metric,
    reason:
      "Stock shortages need a Kiji Checkout shop and a read of its stock positions.",
    dependency: "authorized_stock_snapshot_read",
  };
  const authority = await resolveOrganisationCommerceSystemAuthority({
    db: execution.scope.database,
    organisationId,
  });
  if (
    !authority.ok ||
    authority.value.commerceSystem.kind !== "builtin_commerce"
  ) {
    return unavailable;
  }
  const prepared = await prepareCommerceReadForEmbeddedHarness(
    env,
    execution,
    lease,
    assignment,
    selectMerchantReportSourceGrant.bind(
      null,
      lease,
      STOCK_SHORTAGE_SOURCE_TYPE,
      "internal",
    ),
    "stock shortages",
  ).catch(requestableReportRead.bind(null, STOCK_SHORTAGE_SOURCE_TYPE));
  if (
    prepared.integrationAccountId !==
    String(authority.value.integrationAccountId)
  ) {
    throw new Error("stock shortage binding changed during authorization");
  }
  const client = createCommerceClient(
    env,
    admittedSessionOperation(
      execution,
      lease,
      env.COMMERCE.fetch.bind(env.COMMERCE),
    ),
    {
      kind: "organisation",
      organisationId: String(organisationId),
    },
  );
  if (client === null) {
    return unavailable;
  }
  const value = await readBoundStockShortages({
    client,
    merchantId: prepared.merchantId,
    now: prepared.now,
  });
  await admitCommerceReadObservation(
    storage,
    lease,
    prepared,
    value,
    Number(value.merchantRevision),
    "stock shortages",
  );
  return value;
}
