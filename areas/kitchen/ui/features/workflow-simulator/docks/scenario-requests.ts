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
import { KITCHEN_SCENARIO_TEXTS } from "@kiji-kinetics/control-api/texts/kitchen-scenarios";
import {
  controlRead,
  controlRefusal,
  controlSignal,
} from "@kiji-kinetics/control/portal/control-client";
import { controlPath } from "@kiji-kinetics/control/portal/control-paths";
import {
  operationRefusalWords,
  requestOperation,
} from "@kiji-kinetics/control/portal/operation-client";
import { isRecord } from "@kiji-kinetics/std";
import type { Language } from "@kiji-kinetics/std/language";

/**
 * Plan 107 feature request module for Workflow Simulator scenario docks
 * (Pantry analytics replay, product-workflow links, custom floor layouts,
 * and multi-variant sweeps). Each change of a saved record is an operation
 * (FND-12): a new record has the revision 0 in its input.
 */

/**
 * The sentence of a refused change of the Simulator, in the person's
 * language: what the store says is wrong, or the words of the operation.
 * Null: the request got no refusal with words, such as a lost connection.
 */
export function simulatorRefusal(
  error: unknown,
  language: Language,
): string | null {
  const body = controlRefusal(error)?.body;
  if (!isRecord(body)) return null;
  return isRecord(body.detail) && typeof body.detail.message === "string"
    ? KITCHEN_SCENARIO_TEXTS.in(language, body.detail.message)
    : (operationRefusalWords(error)?.[language] ?? null);
}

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
  await requestOperation(
    organisationId,
    "kitchen_product_workflow.bind",
    { ...body, expectedRevision: body.expectedRevision ?? 0 },
    idempotencyKey,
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
  await requestOperation(
    organisationId,
    "kitchen_product_workflow.unbind",
    body,
    idempotencyKey,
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
  await requestOperation(
    organisationId,
    "kitchen_floor_layout.save",
    {
      document: body.document,
      expectedRevision: body.expectedRevision ?? 0,
    },
    idempotencyKey,
  );
}

/** Deletes one floor layout at the revision that the list showed. */
export async function deleteFloorLayoutRequest(
  organisationId: string,
  layoutId: string,
  expectedRevision: number,
  idempotencyKey: string,
): Promise<void> {
  await requestOperation(
    organisationId,
    "kitchen_floor_layout.delete",
    { layoutId, expectedRevision },
    idempotencyKey,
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
  const outcome = await requestOperation(
    organisationId,
    "kitchen_scenario.save",
    {
      document: body.document,
      expectedRevision: body.expectedRevision ?? 0,
    },
    idempotencyKey,
  );
  return typeof outcome.scenarioId === "string"
    ? outcome.scenarioId
    : body.document.scenarioId;
}

/** Deletes one customer scenario at the revision that the list showed. */
export async function deleteCustomerScenarioRequest(
  organisationId: string,
  scenarioId: string,
  expectedRevision: number,
  idempotencyKey: string,
): Promise<void> {
  await requestOperation(
    organisationId,
    "kitchen_scenario.delete",
    { scenarioId, expectedRevision },
    idempotencyKey,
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

/** Restores a historical scenario revision as a new head revision, and reads its summary. */
export async function restoreCustomerScenarioRevisionRequest(
  organisationId: string,
  scenarioId: string,
  targetRevision: number,
  expectedRevision: number,
  idempotencyKey: string,
): Promise<KitchenScenarioSummary | null> {
  await requestOperation(
    organisationId,
    "kitchen_scenario.restore",
    { scenarioId, version: targetRevision, expectedRevision },
    idempotencyKey,
  );
  // The answer of an operation holds no title: the page reads the scenario.
  const restored = await readCustomerScenarioDetail(organisationId, scenarioId);
  return restored?.summary ?? null;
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
