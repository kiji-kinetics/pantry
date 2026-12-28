import { quantityText } from "../../quantity-text";
import type {
  CaseAssignment,
  HarnessTurnLease,
} from "@kiji-kinetics/contracts";
import type { Env } from "@kiji-kinetics/kernel/env";
import { requireActiveOrganisationActorAtPlacement } from "@kiji-kinetics/actor-runtime/actors/actor-router";
import {
  SessionExecutionAdmission,
  requireSessionExecution,
} from "@kiji-kinetics/agent/actors/session-execution-admission";
import type {
  HarnessProductionPlan,
  HarnessProductionPlanRead,
} from "@kiji-kinetics/area-kitchen-contract/server/agent-tools/kitchen/services";
import type { AccessGrant } from "@kiji-kinetics/authority/authorization/access-grants/types";
import { CommerceReadRequestError } from "@kiji-kinetics/area-commerce-contract/server/read-errors";
import { parseProductionRequestFields } from "@kiji-kinetics/commerce-client";
import type {
  CommerceToolReads,
  PreparedCommerceRead,
} from "@kiji-kinetics/area-commerce-contract/server/tool-reads";
import type { KitchenToolContext } from "@kiji-kinetics/area-kitchen-contract/server/agent-tools/kitchen/services";

/**
 * Plan 40D: the production requests of a location, read under a read grant
 * for the `production_requests` list. When no grant admits the read, a
 * permission request may ask for that grant.
 */
function requestableProductionRead(error: unknown): never {
  if (
    error instanceof CommerceReadRequestError &&
    error.failure.code === "commerce_context_authority_denied"
  ) {
    throw new CommerceReadRequestError(error.failure, "production_requests");
  }
  throw error;
}

function productionRequestsQuery(
  commerce: CommerceToolReads,
  locationId: string,
) {
  return commerce.parseCommerceGraphQuery({
    kind: "commerce_list_page",
    listId: "production_requests",
    filter: {
      kind: "attribute",
      filter: {
        operator: "equals",
        attributeId: "location_id",
        value: { kind: "short_text", value: locationId },
      },
    },
    sorts: [],
    pagination: { limit: 100, cursor: null },
  });
}

function selectProductionRequestsSourceGrant(
  commerce: CommerceToolReads,
  lease: HarnessTurnLease,
  locationId: string,
  input: Readonly<{
    organisationId: string;
    merchantId: string;
    grants: readonly AccessGrant[];
    now: string;
  }>,
) {
  return commerce.selectInternalQuerySourceGrant(
    lease,
    productionRequestsQuery(commerce, locationId),
    input,
  );
}

type ProductionPlanSources = Readonly<{
  prepared: PreparedCommerceRead;
  plan: HarnessProductionPlan;
  merchantRevision: number;
}>;

/**
 * Reads the location's waiting requests from Commerce and the shared
 * plan's draft quantities. The plan is an edit of those requests, so the read
 * carries the requests' label: a person who may read the requests may read
 * the plan.
 */
async function readProductionPlanSources(
  commerce: CommerceToolReads,
  env: Env,
  execution: SessionExecutionAdmission,
  lease: HarnessTurnLease,
  assignment: CaseAssignment,
  locationId: string,
  label: string,
): Promise<ProductionPlanSources> {
  const organisationId = execution.scope.organisationId;
  const source = await commerce
    .prepareCommerceRead(
      env,
      execution,
      lease,
      assignment,
      selectProductionRequestsSourceGrant.bind(
        null,
        commerce,
        lease,
        locationId,
      ),
      label,
    )
    .catch(requestableProductionRead);
  const prepared = await commerce.prepareSharedCommerceObservation(source);
  const query = productionRequestsQuery(commerce, locationId);
  if (!query.ok) {
    throw new Error(`${label} query invalid`);
  }
  const read = await commerce.readNamedCommerceQuery({
    organisationId: String(organisationId),
    merchantId: prepared.merchantId,
    grants: prepared.grants,
    requestAuthority: lease.requestAuthority,
    causationId: String(lease.turn.turnId),
    query: query.value,
    allowedSensitivity: "internal",
    reader: prepared.reader,
    now: prepared.now,
  });
  if (!read.ok) {
    requestableProductionRead(new CommerceReadRequestError(read.error));
  }
  const organisation = await requireActiveOrganisationActorAtPlacement({
    env,
    organisationId,
    placement: execution.scope.placement,
    now: Date.now(),
  });
  await requireSessionExecution(execution, lease);
  const stored = await organisation.readProductionPlan({
    organisationId,
    locationId,
  });
  if (!stored.ok) {
    throw new Error(`${label} unavailable: ${stored.error.code}`);
  }
  const planned = new Map<string, string>();
  for (const line of stored.value.lines) {
    planned.set(line.requestId, line.quantity);
  }
  // The read returns each entry's item with the entries, under the same grant.
  const itemNames = new Map<string, string>();
  for (const entity of read.value.entities) {
    if (
      entity.reference.origin === "system" &&
      entity.reference.typeId === "inventory_item"
    ) {
      itemNames.set(String(entity.reference.entityId), entity.displayName);
    }
  }
  const requests: HarnessProductionPlan["requests"][number][] = [];
  for (const entry of read.value.listEntries) {
    let fields: ReturnType<typeof parseProductionRequestFields>;
    try {
      fields = parseProductionRequestFields(entry.attributeValues);
    } catch {
      continue;
    }
    if (fields.status !== "requested" || fields.locationId !== locationId) {
      continue;
    }
    const requestId = String(entry.entryId);
    requests.push({
      requestId,
      inventoryItemId: String(entry.entityRef.entityId),
      itemName: itemNames.get(String(entry.entityRef.entityId)) ?? null,
      recipeId: fields.recipeId,
      requestedQuantity: quantityText(fields.quantity),
      unit: fields.quantity.unit,
      neededBy: fields.neededBy,
      plannedQuantity: planned.get(requestId) ?? null,
    });
  }
  return {
    prepared,
    plan: {
      locationId,
      requests,
      truncated: read.value.nextCursor !== null,
    },
    merchantRevision: Number(read.value.merchantRevision),
  };
}

export async function readProductionPlanForEmbeddedHarness(
  context: KitchenToolContext,
  request: HarnessProductionPlanRead,
): Promise<HarnessProductionPlan> {
  const { env, storage, execution, lease, assignment } = context;
  const read = await readProductionPlanSources(
    context.commerce,
    env,
    execution,
    lease,
    assignment,
    request.locationId,
    "production plan",
  );
  await context.commerce.admitCommerceReadObservation(
    storage,
    lease,
    read.prepared,
    read.plan,
    read.merchantRevision,
    "production plan",
  );
  return read.plan;
}
