import {
  parseCustomerScenarioDocument,
  type CustomerScenarioDocument,
} from "@kiji-kinetics/bakery-model/bakery-customer-scenario";
import {
  parseFloorLayoutDocument,
  type FloorLayoutDocument,
} from "@kiji-kinetics/bakery-model/bakery-floor-layout";
import {
  parseWorkflowDocument,
  type BakeryWorkflowDocument,
} from "@kiji-kinetics/bakery-workflow";
import {
  parseAnalyticsScenarioRunResponse,
  parseKitchenFloorLayoutListResponse,
  parseKitchenProductWorkflowListResponse,
  parseKitchenScenarioListResponse,
  parseKitchenScenarioRevisionListResponse,
  parseKitchenScenarioSweepResponse,
  type AnalyticsScenarioDemandMode,
  type AnalyticsScenarioRunResponse,
  type KitchenFloorLayoutListResponse,
  type KitchenProductWorkflowListResponse,
  type KitchenScenarioListResponse,
  type KitchenScenarioRevisionListResponse,
  type KitchenScenarioSummary,
  type KitchenScenarioSweepResponse,
} from "@kiji-kinetics/kitchen-control-api";
import {
  controlMutation,
  controlRead,
  controlSignal,
} from "@kiji-kinetics/control/portal/control-client";
import { controlPath } from "@kiji-kinetics/control/portal/control-paths";
import { isRecord } from "@kiji-kinetics/std";

/**
 * Plan 107 feature request module for Workflow Simulator scenario docks
 * (Pantry analytics replay, product-workflow links, custom floor layouts,
 * and multi-variant sweeps).
 */

export async function readProductWorkflows(
  organisationId: string,
  requestedLocationId?: string,
  signal?: AbortSignal,
): Promise<KitchenProductWorkflowListResponse | null> {
  const query =
    requestedLocationId && requestedLocationId.length > 0
      ? `?locationId=${encodeURIComponent(requestedLocationId)}`
      : "";
  const raw = await controlRead(
    `${controlPath(organisationId, "kitchen/product-workflows")}${query}`,
    signal,
  );
  return parseKitchenProductWorkflowListResponse(raw);
}

export async function putProductWorkflowBinding(
  organisationId: string,
  body: Readonly<{
    locationId: string;
    inventoryItemId: string;
    workflowId: string;
    outputDestinationId: string | null;
    expectedRevision: number | null;
  }>,
  idempotencyKey: string,
): Promise<void> {
  await controlMutation(
    controlPath(organisationId, "kitchen/product-workflows"),
    "PUT",
    body,
    undefined,
    { kind: "prepared", idempotencyKey },
  );
}

export async function deleteProductWorkflowBinding(
  organisationId: string,
  body: Readonly<{
    locationId: string;
    inventoryItemId: string;
    expectedRevision: number;
  }>,
  idempotencyKey: string,
): Promise<void> {
  await controlMutation(
    controlPath(organisationId, "kitchen/product-workflows"),
    "DELETE",
    body,
    undefined,
    { kind: "prepared", idempotencyKey },
  );
}

export async function runAnalyticsScenarioRequest(
  organisationId: string,
  body: Readonly<{
    locationId: string;
    timeZone: string;
    mode: AnalyticsScenarioDemandMode;
    localDate: string | null;
    targetWeekday: number | null;
    lookbackDays: number | null;
    demandScalePct: number;
    shiftStartMinute: number | null;
    shiftHorizonSeconds: number | null;
    includeUncensoredDemand: boolean;
    seed: number | null;
  }>,
): Promise<AnalyticsScenarioRunResponse | null> {
  const raw = await controlSignal(
    controlPath(organisationId, "kitchen/scenarios/from-analytics"),
    body,
  );
  return parseAnalyticsScenarioRunResponse(raw);
}

export async function readFloorLayoutsAndScenarios(
  organisationId: string,
  signal?: AbortSignal,
): Promise<
  Readonly<{
    layouts: KitchenFloorLayoutListResponse | null;
    scenarios: KitchenScenarioListResponse | null;
  }>
> {
  const [rawLayouts, rawScenarios] = await Promise.all([
    controlRead(controlPath(organisationId, "kitchen/floor-layouts"), signal),
    controlRead(controlPath(organisationId, "kitchen/scenarios"), signal),
  ]);
  return {
    layouts: parseKitchenFloorLayoutListResponse(rawLayouts),
    scenarios: parseKitchenScenarioListResponse(rawScenarios),
  };
}

export async function saveFloorLayoutRequest(
  organisationId: string,
  body: Readonly<{
    document: Record<string, unknown>;
    expectedRevision: number | null;
  }>,
  idempotencyKey: string,
): Promise<void> {
  await controlMutation(
    controlPath(organisationId, "kitchen/floor-layouts"),
    "POST",
    body,
    undefined,
    { kind: "prepared", idempotencyKey },
  );
}

/** Deletes one floor layout at the revision that the list showed. */
export async function deleteFloorLayoutRequest(
  organisationId: string,
  layoutId: string,
  expectedRevision: number,
  idempotencyKey: string,
): Promise<void> {
  await controlMutation(
    controlPath(
      organisationId,
      `kitchen/floor-layouts/${encodeURIComponent(layoutId)}`,
    ),
    "DELETE",
    { expectedRevision },
    undefined,
    { kind: "prepared", idempotencyKey },
  );
}

export async function readFloorLayoutDetail(
  organisationId: string,
  layoutId: string,
  signal?: AbortSignal,
): Promise<FloorLayoutDocument | null> {
  const raw = await controlRead(
    controlPath(
      organisationId,
      `kitchen/floor-layouts/${encodeURIComponent(layoutId)}`,
    ),
    signal,
  );
  if (!isRecord(raw)) return null;
  const parsed = parseFloorLayoutDocument(raw.document);
  return parsed.ok ? parsed.value : null;
}

export type CustomerScenarioDetail = Readonly<{
  summary: KitchenScenarioSummary;
  document: CustomerScenarioDocument;
}>;

export async function readCustomerScenarioDetail(
  organisationId: string,
  scenarioId: string,
  signal?: AbortSignal,
): Promise<CustomerScenarioDetail | null> {
  const raw = await controlRead(
    controlPath(
      organisationId,
      `kitchen/scenarios/${encodeURIComponent(scenarioId)}`,
    ),
    signal,
  );
  if (!isRecord(raw) || !isRecord(raw.summary)) return null;
  const parsedDoc = parseCustomerScenarioDocument(raw.document);
  const parsedList = parseKitchenScenarioListResponse({
    ok: true,
    scenarios: [raw.summary],
  });
  const summary = parsedList?.scenarios[0];
  if (!parsedDoc.ok || summary === undefined) return null;
  return { summary, document: parsedDoc.value };
}

export async function saveCustomerScenarioRequest(
  organisationId: string,
  body: Readonly<{
    document: CustomerScenarioDocument;
    expectedRevision: number | null;
  }>,
  idempotencyKey: string,
): Promise<string> {
  const raw = await controlMutation(
    controlPath(organisationId, "kitchen/scenarios"),
    "POST",
    body,
    undefined,
    { kind: "prepared", idempotencyKey },
  );
  if (
    isRecord(raw) &&
    isRecord(raw.summary) &&
    typeof raw.summary.scenarioId === "string" &&
    raw.summary.scenarioId.length > 0
  ) {
    return raw.summary.scenarioId;
  }
  return body.document.scenarioId;
}

/** Deletes one customer scenario at the revision that the list showed. */
export async function deleteCustomerScenarioRequest(
  organisationId: string,
  scenarioId: string,
  expectedRevision: number,
  idempotencyKey: string,
): Promise<void> {
  await controlMutation(
    controlPath(
      organisationId,
      `kitchen/scenarios/${encodeURIComponent(scenarioId)}`,
    ),
    "DELETE",
    { expectedRevision },
    undefined,
    { kind: "prepared", idempotencyKey },
  );
}

/** Lists saved revisions of one customer scenario (newest first). */
export async function readCustomerScenarioRevisions(
  organisationId: string,
  scenarioId: string,
  signal?: AbortSignal,
): Promise<KitchenScenarioRevisionListResponse | null> {
  const raw = await controlRead(
    controlPath(
      organisationId,
      `kitchen/scenarios/${encodeURIComponent(scenarioId)}/revisions`,
    ),
    signal,
  );
  return parseKitchenScenarioRevisionListResponse(raw);
}

/** Restores a historical scenario revision as a new head revision. */
export async function restoreCustomerScenarioRevisionRequest(
  organisationId: string,
  scenarioId: string,
  targetRevision: number,
  expectedRevision: number,
  idempotencyKey: string,
): Promise<KitchenScenarioSummary | null> {
  const raw = await controlMutation(
    controlPath(
      organisationId,
      `kitchen/scenarios/${encodeURIComponent(scenarioId)}/revisions/${targetRevision}/restore`,
    ),
    "POST",
    { expectedRevision },
    undefined,
    { kind: "prepared", idempotencyKey },
  );
  if (!isRecord(raw) || !isRecord(raw.summary)) return null;
  const parsed = parseKitchenScenarioListResponse({
    ok: true,
    scenarios: [raw.summary],
  });
  return parsed?.scenarios[0] ?? null;
}

/** Reads the currently applied Plan 84 Workflow Canvas document for one recipe workflow. */
export async function readAppliedBakeryWorkflow(
  organisationId: string,
  workflowId: string,
  signal?: AbortSignal,
): Promise<BakeryWorkflowDocument | null> {
  const raw = await controlRead(
    controlPath(
      organisationId,
      `bakery/workflows/${encodeURIComponent(workflowId)}`,
    ),
    signal,
  );
  if (!isRecord(raw) || !isRecord(raw.current)) return null;
  const parsed = parseWorkflowDocument(raw.current.document);
  return parsed.ok ? parsed.value : null;
}

export async function runScenarioSweepRequest(
  organisationId: string,
  scenarioId: string,
  variants: readonly Record<string, unknown>[],
): Promise<KitchenScenarioSweepResponse | null> {
  const raw = await controlSignal(
    controlPath(
      organisationId,
      `kitchen/scenarios/${encodeURIComponent(scenarioId)}/sweep`,
    ),
    { variants },
  );
  return parseKitchenScenarioSweepResponse(raw);
}
