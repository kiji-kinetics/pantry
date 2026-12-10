import { Type, type Static } from "typebox";
import {
  NonNegativeInteger,
  PositiveInteger,
  recordParser,
  textLimit,
} from "@kiji-kinetics/contract-schema";
import { nullableParser } from "./nullable-parser.ts";

/**
 * Plan 107 (Phase 1B): Kitchen product-workflow bindings and analytics-driven
 * Tier-1 simulation runs shared between the platform control routes and Portal.
 */

const locationId = textLimit(Type.String({ minLength: 1, maxLength: 128 }));
const inventoryItemId = textLimit(
  Type.String({ minLength: 1, maxLength: 255 }),
);
const workflowId = Type.String({ pattern: "^[a-z0-9][a-z0-9-]{0,127}$" });
const destinationId = textLimit(Type.String({ minLength: 1, maxLength: 128 }));
const shortText = textLimit(Type.String({ minLength: 1, maxLength: 255 }));
const dateString = Type.String({ pattern: "^\\d{4}-\\d{2}-\\d{2}$" });
const provenanceSchema = Type.Union([
  Type.Literal("model"),
  Type.Literal("measured"),
  Type.Literal("assumed"),
]);
const summaryProvenanceSchema = Type.Union([
  Type.Literal("browser_reported"),
  Type.Literal("container_verified"),
]);

const kitchenProductWorkflowSchema = Type.Object(
  {
    locationId,
    inventoryItemId,
    workflowId,
    outputDestinationId: Type.Union([destinationId, Type.Null()]),
    revision: PositiveInteger,
    setBy: shortText,
    setAt: NonNegativeInteger,
  },
  { additionalProperties: false },
);

export type KitchenProductWorkflow = Static<
  typeof kitchenProductWorkflowSchema
>;

const setKitchenProductWorkflowInputSchema = Type.Object(
  {
    locationId,
    inventoryItemId,
    workflowId,
    outputDestinationId: Type.Union([destinationId, Type.Null()]),
    expectedRevision: Type.Union([PositiveInteger, Type.Null()]),
  },
  { additionalProperties: false },
);

export type SetKitchenProductWorkflowInput = Static<
  typeof setKitchenProductWorkflowInputSchema
>;

export const parseSetKitchenProductWorkflowInput = nullableParser(
  recordParser(setKitchenProductWorkflowInputSchema),
);

const deleteKitchenProductWorkflowInputSchema = Type.Object(
  {
    locationId,
    inventoryItemId,
    expectedRevision: PositiveInteger,
  },
  { additionalProperties: false },
);

export type DeleteKitchenProductWorkflowInput = Static<
  typeof deleteKitchenProductWorkflowInputSchema
>;

export const parseDeleteKitchenProductWorkflowInput = nullableParser(
  recordParser(deleteKitchenProductWorkflowInputSchema),
);

const productWorkflowCatalogItemSchema = Type.Object(
  {
    inventoryItemId,
    productName: shortText,
    variantIds: Type.Array(shortText),
    batchYieldPieces: PositiveInteger,
    availablePieces: NonNegativeInteger,
  },
  { additionalProperties: false },
);

const kitchenProductWorkflowListResponseSchema = Type.Object(
  {
    ok: Type.Literal(true),
    locationId: Type.Union([locationId, Type.Null()]),
    locations: Type.Array(
      Type.Object(
        {
          locationId,
          name: shortText,
          timeZone: Type.Union([shortText, Type.Null()]),
        },
        { additionalProperties: false },
      ),
    ),
    bindings: Type.Array(kitchenProductWorkflowSchema),
    appliedWorkflows: Type.Array(
      Type.Object(
        {
          workflowId,
          recipe: shortText,
          title: shortText,
          currentRevision: PositiveInteger,
        },
        { additionalProperties: false },
      ),
    ),
    catalogProducts: Type.Array(productWorkflowCatalogItemSchema),
  },
  { additionalProperties: false },
);

export type KitchenProductWorkflowListResponse = Static<
  typeof kitchenProductWorkflowListResponseSchema
>;

export const parseKitchenProductWorkflowListResponse = nullableParser(
  recordParser(kitchenProductWorkflowListResponseSchema),
);

const analyticsDemandModeSchema = Type.Union([
  Type.Literal("historical_day"),
  Type.Literal("weekday_curve"),
  Type.Literal("production_plan"),
]);

export type AnalyticsScenarioDemandMode = Static<
  typeof analyticsDemandModeSchema
>;

const analyticsScenarioRunRequestSchema = Type.Object(
  {
    locationId,
    timeZone: shortText,
    mode: analyticsDemandModeSchema,
    /** Required for historical_day (YYYY-MM-DD in location timeZone). */
    localDate: Type.Union([dateString, Type.Null()]),
    /** Target weekday (0=Sun..6=Sat) for weekday_curve. */
    targetWeekday: Type.Union([
      Type.Integer({ minimum: 0, maximum: 6 }),
      Type.Null(),
    ]),
    /** History lookback in days for weekday_curve (14..56, default 28). */
    lookbackDays: Type.Union([
      Type.Integer({ minimum: 7, maximum: 56 }),
      Type.Null(),
    ]),
    /** Demand scale percentage (10..500, default 100). */
    demandScalePct: Type.Union([
      Type.Integer({ minimum: 10, maximum: 500 }),
      Type.Null(),
    ]),
    /** Shift start minute of local day (0..1439, default 360 = 06:00). */
    shiftStartMinute: Type.Union([
      Type.Integer({ minimum: 0, maximum: 1439 }),
      Type.Null(),
    ]),
    /** Shift horizon in seconds (600..86400, default 28800 = 8h). */
    shiftHorizonSeconds: Type.Union([
      Type.Integer({ minimum: 600, maximum: 86_400 }),
      Type.Null(),
    ]),
    /** Plan 107 D3 opt-in toggle: include Plan 106 lost demand after sell-outs. */
    includeUncensoredDemand: Type.Boolean(),
    /** Optional deterministic seed for calibrated reject schedule. */
    seed: Type.Union([
      Type.Integer({ minimum: 0, maximum: 2_147_483_647 }),
      Type.Null(),
    ]),
  },
  { additionalProperties: false },
);

export type AnalyticsScenarioRunRequest = Static<
  typeof analyticsScenarioRunRequestSchema
>;

export const parseAnalyticsScenarioRunRequest = nullableParser(
  recordParser(analyticsScenarioRunRequestSchema),
);

const analyticsLinkedRunSchema = Type.Object(
  {
    inventoryItemId,
    productName: shortText,
    workflowId,
    observedUnits: NonNegativeInteger,
    uncensoredAddedUnits: NonNegativeInteger,
    openingStockPieces: NonNegativeInteger,
    netDemandUnits: NonNegativeInteger,
    scheduledBatches: NonNegativeInteger,
    runStatus: shortText,
    completedAtSeconds: Type.Number({ minimum: 0 }),
    ordersCompleted: NonNegativeInteger,
    ordersTotal: NonNegativeInteger,
    verifiedNativeTasks: NonNegativeInteger,
    unverifiedNativeTasks: NonNegativeInteger,
    unverifiedBanner: Type.Union([shortText, Type.Null()]),
    verificationTasks: Type.Array(
      Type.Object(
        {
          taskId: shortText,
          cellId: shortText,
          skill: shortText,
          status: Type.Union([
            Type.Literal("verified"),
            Type.Literal("not_verified"),
          ]),
          provenance: Type.Union([summaryProvenanceSchema, Type.Null()]),
          durationSeconds: Type.Number({ minimum: 0 }),
        },
        { additionalProperties: false },
      ),
    ),
  },
  { additionalProperties: false },
);

const unmodelledSkuSchema = Type.Object(
  {
    variantId: shortText,
    inventoryItemId: Type.Union([inventoryItemId, Type.Null()]),
    title: shortText,
    observedUnits: NonNegativeInteger,
    uncensoredAddedUnits: NonNegativeInteger,
  },
  { additionalProperties: false },
);

const analyticsScenarioRunResponseSchema = Type.Object(
  {
    ok: Type.Literal(true),
    locationId,
    timeZone: shortText,
    mode: analyticsDemandModeSchema,
    demandScalePct: PositiveInteger,
    includeUncensoredDemand: Type.Boolean(),
    provenance: provenanceSchema,
    truncated: Type.Boolean(),
    calibration: Type.Object(
      {
        rejectRatePct: Type.Number({ minimum: 0, maximum: 100 }),
        shelfWastePct: Type.Number({ minimum: 0, maximum: 100 }),
        sampleDays: NonNegativeInteger,
        orderCount: NonNegativeInteger,
        provenance: provenanceSchema,
      },
      { additionalProperties: false },
    ),
    openingStockLots: Type.Array(
      Type.Object(
        {
          inventoryItemId,
          availablePieces: NonNegativeInteger,
          provenance: Type.Literal("measured"),
        },
        { additionalProperties: false },
      ),
    ),
    linkedRuns: Type.Array(analyticsLinkedRunSchema),
    unmodelledSkus: Type.Array(unmodelledSkuSchema),
    totalVerifiedNativeTasks: NonNegativeInteger,
    totalUnverifiedNativeTasks: NonNegativeInteger,
    unverifiedBanner: Type.Union([shortText, Type.Null()]),
  },
  { additionalProperties: false },
);

export type AnalyticsScenarioRunResponse = Static<
  typeof analyticsScenarioRunResponseSchema
>;

export const parseAnalyticsScenarioRunResponse = nullableParser(
  recordParser(analyticsScenarioRunResponseSchema),
);

// --- Plan 107 Phase 2: Floor layouts, customer scenarios, and multi-variant sweeps ---

const digestHex = Type.String({ pattern: "^[0-9a-f]{64}$" });
const demandKindSchema = Type.Union([
  Type.Literal("manual"),
  Type.Literal("historical_day"),
  Type.Literal("weekday_curve"),
  Type.Literal("production_plan"),
]);

const kitchenFloorLayoutSummarySchema = Type.Object(
  {
    layoutId: workflowId,
    locationId,
    title: shortText,
    currentRevision: PositiveInteger,
    currentDigest: digestHex,
    updatedBy: shortText,
    updatedAt: NonNegativeInteger,
  },
  { additionalProperties: false },
);

export type KitchenFloorLayoutSummary = Static<
  typeof kitchenFloorLayoutSummarySchema
>;

const kitchenFloorLayoutListResponseSchema = Type.Object(
  {
    ok: Type.Literal(true),
    layouts: Type.Array(kitchenFloorLayoutSummarySchema),
  },
  { additionalProperties: false },
);

export type KitchenFloorLayoutListResponse = Static<
  typeof kitchenFloorLayoutListResponseSchema
>;

export const parseKitchenFloorLayoutListResponse = nullableParser(
  recordParser(kitchenFloorLayoutListResponseSchema),
);

const kitchenScenarioSummarySchema = Type.Object(
  {
    scenarioId: workflowId,
    locationId,
    title: shortText,
    layoutId: workflowId,
    demandKind: demandKindSchema,
    currentRevision: PositiveInteger,
    currentDigest: digestHex,
    scenarioDigest: digestHex,
    appliedBy: shortText,
    appliedAt: NonNegativeInteger,
  },
  { additionalProperties: false },
);

export type KitchenScenarioSummary = Static<
  typeof kitchenScenarioSummarySchema
>;

const kitchenScenarioListResponseSchema = Type.Object(
  {
    ok: Type.Literal(true),
    scenarios: Type.Array(kitchenScenarioSummarySchema),
  },
  { additionalProperties: false },
);

export type KitchenScenarioListResponse = Static<
  typeof kitchenScenarioListResponseSchema
>;

export const parseKitchenScenarioListResponse = nullableParser(
  recordParser(kitchenScenarioListResponseSchema),
);

const kitchenScenarioRevisionWorkflowSummarySchema = Type.Object(
  {
    workflowId,
    productName: shortText,
    stepCount: PositiveInteger,
    criticalPathMinutes: NonNegativeInteger,
  },
  { additionalProperties: false },
);

const kitchenScenarioRevisionSummarySchema = Type.Object(
  {
    revision: PositiveInteger,
    digest: digestHex,
    baseDigest: Type.Union([digestHex, Type.Null()]),
    scenarioDigest: digestHex,
    appliedBy: shortText,
    appliedAt: NonNegativeInteger,
    title: shortText,
    layoutId: workflowId,
    staffCount: PositiveInteger,
    workflowCount: PositiveInteger,
    totalStepCount: PositiveInteger,
    demandKind: demandKindSchema,
    demandScalePct: Type.Union([PositiveInteger, Type.Null()]),
    workflows: Type.Array(kitchenScenarioRevisionWorkflowSummarySchema),
  },
  { additionalProperties: false },
);

export type KitchenScenarioRevisionSummary = Static<
  typeof kitchenScenarioRevisionSummarySchema
>;

const kitchenScenarioRevisionListResponseSchema = Type.Object(
  {
    ok: Type.Literal(true),
    scenarioId: workflowId,
    currentRevision: PositiveInteger,
    revisions: Type.Array(kitchenScenarioRevisionSummarySchema),
  },
  { additionalProperties: false },
);

export type KitchenScenarioRevisionListResponse = Static<
  typeof kitchenScenarioRevisionListResponseSchema
>;

export const parseKitchenScenarioRevisionListResponse = nullableParser(
  recordParser(kitchenScenarioRevisionListResponseSchema),
);

const sweepBottleneckSchema = Type.Object(
  {
    resource: shortText,
    capacity: PositiveInteger,
    claimedShare: Type.Number({ minimum: 0 }),
    occupiedSeconds: Type.Number({ minimum: 0 }),
  },
  { additionalProperties: false },
);

const kitchenScenarioSweepVariantResultSchema = Type.Object(
  {
    variantId: workflowId,
    label: shortText,
    staffCount: PositiveInteger,
    demandScalePct: PositiveInteger,
    status: shortText,
    completedAtSeconds: Type.Number({ minimum: 0 }),
    ordersCompleted: NonNegativeInteger,
    ordersTotal: NonNegativeInteger,
    lateOrders: NonNegativeInteger,
    maxWaitSeconds: Type.Number({ minimum: 0 }),
    producedPieces: NonNegativeInteger,
    stockoutPieces: NonNegativeInteger,
    predictedWastePieces: NonNegativeInteger,
    workerUtilizationPct: Type.Number({ minimum: 0, maximum: 100 }),
    energyKwh: Type.Number({ minimum: 0 }),
    estimatedImpactMinor: NonNegativeInteger,
    currency: shortText,
    bottlenecks: Type.Array(sweepBottleneckSchema),
    verifiedNativeTasks: NonNegativeInteger,
    unverifiedNativeTasks: NonNegativeInteger,
    unverifiedBanner: Type.Union([shortText, Type.Null()]),
  },
  { additionalProperties: false },
);

export type KitchenScenarioSweepVariantResult = Static<
  typeof kitchenScenarioSweepVariantResultSchema
>;

const kitchenScenarioSweepResponseSchema = Type.Object(
  {
    ok: Type.Literal(true),
    scenarioId: workflowId,
    scenarioTitle: shortText,
    scenarioRevision: PositiveInteger,
    layoutId: workflowId,
    variants: Type.Array(kitchenScenarioSweepVariantResultSchema),
  },
  { additionalProperties: false },
);

export type KitchenScenarioSweepResponse = Static<
  typeof kitchenScenarioSweepResponseSchema
>;

export const parseKitchenScenarioSweepResponse = nullableParser(
  recordParser(kitchenScenarioSweepResponseSchema),
);
