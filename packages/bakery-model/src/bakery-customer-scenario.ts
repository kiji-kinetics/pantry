import { Type, type Static } from "typebox";
import {
  NonNegativeInteger,
  PositiveInteger,
  recordParser,
  textLimit,
} from "@kiji-kinetics/contract-schema";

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
    shiftStartMinute: Type.Integer({ minimum: 0, maximum: 1439 }),
    shiftEndMinute: Type.Integer({ minimum: 1, maximum: 1440 }),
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
    equipmentIds: Type.Array(idPattern, { maxItems: 8 }),
    stationId: idPattern,
    workerIds: Type.Array(idPattern, { maxItems: 16 }),
    prerequisites: Type.Array(idPattern, { maxItems: 16 }),
  },
  { additionalProperties: false },
);

const scenarioProductWorkflowSchema = Type.Object(
  {
    workflowId: idPattern,
    productId: idPattern,
    productName: labelText,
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
    offsetSeconds: Type.Integer({ minimum: 0, maximum: 86_399 }),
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
    staffCount: Type.Union([
      Type.Integer({ minimum: 1, maximum: 24 }),
      Type.Null(),
    ]),
    equipmentCapacityOverrides: Type.Record(
      idPattern,
      Type.Integer({ minimum: 1, maximum: 32 }),
    ),
    demandScalePct: Type.Integer({ minimum: 10, maximum: 500 }),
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
