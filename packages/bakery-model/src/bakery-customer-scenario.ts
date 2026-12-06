import { Type, type Static } from "typebox";
import {
  NonNegativeInteger,
  PositiveInteger,
  recordParser,
  textLimit,
} from "@kiji-kinetics/contract-schema";

/**
 * Plan 107 (Phase 2): Customer-authored simulation scenario document
 * (`customer_scenario.v1`) and bounded multi-variant Tier-1 sweep request
 * (up to 16 variants). Contains zero buyer PII and zero raw `order_id`.
 */

const idPattern = Type.String({ pattern: "^[a-z0-9][a-z0-9-]{0,127}$" });
const labelText = textLimit(Type.String({ minLength: 1, maxLength: 120 }));
const digestHex = Type.String({ pattern: "^[0-9a-f]{64}$" });
const shortText = textLimit(Type.String({ minLength: 1, maxLength: 255 }));

const MAX_SCENARIO_SWEEP_VARIANTS = 16;

const semanticTaskRoleSchema = Type.Union([
  Type.Literal("prep"),
  Type.Literal("bake"),
  Type.Literal("cool"),
  Type.Literal("pack"),
  Type.Literal("serve"),
  Type.Literal("clean"),
  Type.Literal("inspect"),
]);

const semanticDestinationRoleSchema = Type.Union([
  Type.Literal("serving"),
  Type.Literal("packed"),
  Type.Literal("waste"),
  Type.Literal("intermediate"),
]);

const scenarioStaffSchema = Type.Object(
  {
    workerId: idPattern,
    label: labelText,
    initialStationId: idPattern,
    /** Shift start minute of local day (0..1439). */
    shiftStartMinute: Type.Integer({ minimum: 0, maximum: 1439 }),
    /** Shift end minute of local day (1..1440). */
    shiftEndMinute: Type.Integer({ minimum: 1, maximum: 1440 }),
    /** Optional hourly labor rate in minor currency units for Plan 86 feedback. */
    hourlyRateMinor: Type.Union([NonNegativeInteger, Type.Null()]),
  },
  { additionalProperties: false },
);

const scenarioStepSchema = Type.Object(
  {
    stepKey: idPattern,
    label: labelText,
    kind: Type.Union([
      Type.Literal("work"),
      Type.Literal("wait"),
      Type.Literal("inspect"),
    ]),
    semanticRole: semanticTaskRoleSchema,
    durationSeconds: Type.Number({ minimum: 1, maximum: 86_400 }),
    /** Equipment instanceId(s) claimed while this step executes. */
    equipmentIds: Type.Array(idPattern, { maxItems: 8 }),
    /** Station locationId where staff starts and finishes an attended step. */
    stationId: idPattern,
    /** Eligible workerIds for `work` steps (empty -> any staff member). */
    workerIds: Type.Array(idPattern, { maxItems: 16 }),
    /** Prerequisite stepKeys within the same workflow. */
    prerequisites: Type.Array(idPattern, { maxItems: 16 }),
  },
  { additionalProperties: false },
);

const scenarioProductWorkflowSchema = Type.Object(
  {
    workflowId: idPattern,
    productId: idPattern,
    productName: labelText,
    /** Optional link back to a Commerce inventory item for Plan 86 & analytics. */
    commerceInventoryItemId: Type.Union([shortText, Type.Null()]),
    batchYieldPieces: PositiveInteger,
    outputDestinationId: idPattern,
    outputDestinationRole: semanticDestinationRoleSchema,
    steps: Type.Array(scenarioStepSchema, { minItems: 1, maxItems: 48 }),
  },
  { additionalProperties: false },
);

const manualArrivalEntrySchema = Type.Object(
  {
    workflowId: idPattern,
    /** Seconds after shift start when this order/batch arrives. */
    offsetSeconds: Type.Integer({ minimum: 0, maximum: 86_399 }),
    /** Number of batches (or customer orders) arriving at this offset. */
    batches: PositiveInteger,
  },
  { additionalProperties: false },
);

const scenarioDemandSchema = Type.Union([
  Type.Object(
    {
      kind: Type.Literal("manual"),
      arrivals: Type.Array(manualArrivalEntrySchema, {
        minItems: 1,
        maxItems: 500,
      }),
    },
    { additionalProperties: false },
  ),
  Type.Object(
    {
      kind: Type.Union([
        Type.Literal("historical_day"),
        Type.Literal("weekday_curve"),
        Type.Literal("production_plan"),
      ]),
      timeZone: textLimit(Type.String({ minLength: 1, maxLength: 128 })),
      localDate: Type.Union([
        Type.String({ pattern: "^\\d{4}-\\d{2}-\\d{2}$" }),
        Type.Null(),
      ]),
      targetWeekday: Type.Union([
        Type.Integer({ minimum: 0, maximum: 6 }),
        Type.Null(),
      ]),
      lookbackDays: Type.Union([
        Type.Integer({ minimum: 7, maximum: 56 }),
        Type.Null(),
      ]),
      demandScalePct: Type.Integer({ minimum: 10, maximum: 500 }),
      includeUncensoredDemand: Type.Boolean(),
      /** Snapshot batch arrivals compiled from analytics (zero PII/order_id). */
      arrivals: Type.Array(manualArrivalEntrySchema, {
        minItems: 1,
        maxItems: 500,
      }),
    },
    { additionalProperties: false },
  ),
]);

const scenarioCalibrationSchema = Type.Object(
  {
    rejectRatePct: Type.Number({ minimum: 0, maximum: 100 }),
    shelfWastePct: Type.Number({ minimum: 0, maximum: 100 }),
    orderSlaSeconds: Type.Integer({ minimum: 60, maximum: 14_400 }),
    electricityRateMinorPerKwh: Type.Union([NonNegativeInteger, Type.Null()]),
    seed: Type.Integer({ minimum: 0, maximum: 2_147_483_647 }),
  },
  { additionalProperties: false },
);

const customerScenarioDocumentSchema = Type.Object(
  {
    schema: Type.Literal("customer_scenario.v1"),
    scenarioId: idPattern,
    locationId: textLimit(Type.String({ minLength: 1, maxLength: 128 })),
    title: labelText,
    note: textLimit(Type.String({ maxLength: 2000 })),
    floorLayoutId: idPattern,
    floorLayoutDigest: digestHex,
    walkSpeedPreset: Type.Union([
      Type.Literal("standard"),
      Type.Literal("brisk"),
      Type.Literal("congested-aisle"),
    ]),
    shiftStartMinute: Type.Integer({ minimum: 0, maximum: 1439 }),
    shiftHorizonSeconds: Type.Integer({ minimum: 600, maximum: 86_400 }),
    staff: Type.Array(scenarioStaffSchema, { minItems: 1, maxItems: 24 }),
    workflows: Type.Array(scenarioProductWorkflowSchema, {
      minItems: 1,
      maxItems: 32,
    }),
    demand: scenarioDemandSchema,
    calibration: scenarioCalibrationSchema,
  },
  { additionalProperties: false },
);

export type CustomerScenarioDocument = Static<
  typeof customerScenarioDocumentSchema
>;

const parseRawScenario = recordParser(customerScenarioDocumentSchema);

export function parseCustomerScenarioDocument(
  raw: unknown,
): Readonly<
  | { ok: true; value: CustomerScenarioDocument }
  | { ok: false; message: string }
> {
  const parsed = parseRawScenario(raw);
  if (!parsed.ok) {
    return { ok: false, message: "Customer scenario document is malformed." };
  }
  const doc = parsed.value;
  const workerIds = new Set<string>();
  for (const person of doc.staff) {
    if (workerIds.has(person.workerId)) {
      return {
        ok: false,
        message: `Duplicate staff workerId: ${person.workerId}.`,
      };
    }
    if (person.shiftEndMinute <= person.shiftStartMinute) {
      return {
        ok: false,
        message: `Staff ${person.workerId} shiftEndMinute must exceed shiftStartMinute.`,
      };
    }
    workerIds.add(person.workerId);
  }
  const workflowIds = new Set<string>();
  for (const wf of doc.workflows) {
    if (workflowIds.has(wf.workflowId)) {
      return {
        ok: false,
        message: `Duplicate workflowId: ${wf.workflowId}.`,
      };
    }
    workflowIds.add(wf.workflowId);
    const stepKeys = new Set(wf.steps.map((s) => s.stepKey));
    if (stepKeys.size !== wf.steps.length) {
      return {
        ok: false,
        message: `Workflow ${wf.workflowId} contains duplicate step keys.`,
      };
    }
    for (const step of wf.steps) {
      for (const prereq of step.prerequisites) {
        if (!stepKeys.has(prereq) || prereq === step.stepKey) {
          return {
            ok: false,
            message: `Workflow ${wf.workflowId} step ${step.stepKey} references invalid prerequisite ${prereq}.`,
          };
        }
      }
    }
  }
  for (const arrival of doc.demand.arrivals) {
    if (!workflowIds.has(arrival.workflowId)) {
      return {
        ok: false,
        message: `Demand arrival references unknown workflowId: ${arrival.workflowId}.`,
      };
    }
  }
  return { ok: true, value: doc };
}

const scenarioSweepVariantSchema = Type.Object(
  {
    variantId: idPattern,
    label: labelText,
    /** Override number of staff (adds cloned workers or trims roster to count). */
    staffCount: Type.Union([
      Type.Integer({ minimum: 1, maximum: 24 }),
      Type.Null(),
    ]),
    /** Override capacity of named equipment instances (e.g. { "oven-1": 2 }). */
    equipmentCapacityOverrides: Type.Record(
      idPattern,
      Type.Integer({ minimum: 1, maximum: 32 }),
    ),
    /** Scale demand batch counts (10..500%, default 100). */
    demandScalePct: Type.Integer({ minimum: 10, maximum: 500 }),
    /** Optional walk-speed preset override. */
    walkSpeedPreset: Type.Union([
      Type.Literal("standard"),
      Type.Literal("brisk"),
      Type.Literal("congested-aisle"),
      Type.Null(),
    ]),
  },
  { additionalProperties: false },
);

export type CustomerScenarioSweepVariant = Static<
  typeof scenarioSweepVariantSchema
>;

const scenarioSweepRequestSchema = Type.Object(
  {
    variants: Type.Array(scenarioSweepVariantSchema, {
      minItems: 1,
      maxItems: MAX_SCENARIO_SWEEP_VARIANTS,
    }),
  },
  { additionalProperties: false },
);

export type CustomerScenarioSweepRequest = Static<
  typeof scenarioSweepRequestSchema
>;

const parseRawSweepRequest = recordParser(scenarioSweepRequestSchema);

export function parseCustomerScenarioSweepRequest(
  raw: unknown,
): CustomerScenarioSweepRequest | null {
  const parsed = parseRawSweepRequest(raw);
  if (!parsed.ok) return null;
  const seen = new Set<string>();
  for (const variant of parsed.value.variants) {
    if (seen.has(variant.variantId)) return null;
    seen.add(variant.variantId);
  }
  return parsed.value;
}
