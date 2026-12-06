import {
  parseAnalyticsScenarioRunResponse,
  parseKitchenFloorLayoutListResponse,
  parseKitchenProductWorkflowListResponse,
  parseKitchenScenarioListResponse,
  parseKitchenScenarioSweepResponse,
  type AnalyticsScenarioDemandMode,
  type AnalyticsScenarioRunResponse,
  type KitchenFloorLayoutListResponse,
  type KitchenProductWorkflowListResponse,
  type KitchenScenarioListResponse,
  type KitchenScenarioSweepResponse,
} from "@kiji-kinetics/kitchen-control-api";
import {
  controlMutation,
  controlRead,
  controlSignal,
} from "@kiji-kinetics/control/portal/control-client";
import { controlPath } from "@kiji-kinetics/control/portal/control-paths";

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
