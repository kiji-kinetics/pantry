import { Type, type Static } from "typebox";
import {
  NonNegativeInteger,
  PositiveInteger,
  recordParser,
  textLimit,
} from "@kiji-kinetics/contract-schema";
import { nullableParser } from "./nullable-parser.ts";

const shortText = textLimit(Type.String({ minLength: 1, maxLength: 128 }));
const detailText = textLimit(Type.String({ minLength: 1, maxLength: 240 }));
const jobId = Type.String({ pattern: "^[a-z0-9][a-z0-9-]{0,63}$" });
const workflowId = Type.String({ pattern: "^[a-z0-9][a-z0-9-]{0,127}$" });
const layoutId = Type.String({ pattern: "^[a-z0-9][a-z0-9-]{0,127}$" });

const presetSchema = Type.Union([
  Type.Literal("financier"),
  Type.Literal("pie"),
  Type.Literal("ginger-milk-tea"),
  Type.Literal("latte"),
  Type.Literal("bakery-shift"),
]);

const targetSchema = Type.Union([
  Type.Object(
    {
      kind: Type.Literal("preset"),
      preset: presetSchema,
      pieces: Type.Union([
        Type.Integer({ minimum: 1, maximum: 200 }),
        Type.Null(),
      ]),
    },
    { additionalProperties: false },
  ),
  Type.Object(
    { kind: Type.Literal("workflow"), workflowId },
    { additionalProperties: false },
  ),
  Type.Object(
    { kind: Type.Literal("layout"), layoutId },
    { additionalProperties: false },
  ),
]);
export type KitchenSimulationJobTarget = Static<typeof targetSchema>;

const submitRequestSchema = Type.Object(
  { target: targetSchema },
  { additionalProperties: false },
);

const stateSchema = Type.Union([
  Type.Literal("queued"),
  Type.Literal("running"),
  Type.Literal("completed"),
  Type.Literal("failed"),
  Type.Literal("cancelled"),
  Type.Literal("expired"),
]);
export type KitchenSimulationJobState = Static<typeof stateSchema>;

const jobSchema = Type.Object(
  {
    jobId,
    target: Type.Object(
      {
        kind: Type.Union([
          Type.Literal("preset"),
          Type.Literal("workflow"),
          Type.Literal("layout"),
        ]),
        id: shortText,
        title: shortText,
      },
      { additionalProperties: false },
    ),
    state: stateSchema,
    runStatus: Type.Union([shortText, Type.Null()]),
    errorCode: Type.Union([shortText, Type.Null()]),
    errorDetail: Type.Union([detailText, Type.Null()]),
    failedTask: Type.Union([detailText, Type.Null()]),
    progressSteps: NonNegativeInteger,
    expectedSteps: PositiveInteger,
    chunks: NonNegativeInteger,
    reservedWallSeconds: PositiveInteger,
    usedWallSeconds: NonNegativeInteger,
    storedSummaries: NonNegativeInteger,
    leaseExpiresAt: NonNegativeInteger,
    requestedBy: shortText,
    createdAt: NonNegativeInteger,
    startedAt: Type.Union([NonNegativeInteger, Type.Null()]),
    endedAt: Type.Union([NonNegativeInteger, Type.Null()]),
  },
  { additionalProperties: false },
);
export type KitchenSimulationJob = Static<typeof jobSchema>;

const quotaSchema = Type.Object(
  {
    maxConcurrentJobs: NonNegativeInteger,
    maxJobWallSeconds: PositiveInteger,
    monthlyWallSecondsLimit: NonNegativeInteger,
    periodKey: Type.String({ pattern: "^\\d{4}-\\d{2}$" }),
    reservedWallSeconds: NonNegativeInteger,
    usedWallSeconds: NonNegativeInteger,
  },
  { additionalProperties: false },
);
export type KitchenSimulationQuota = Static<typeof quotaSchema>;

const jobResponseSchema = Type.Object(
  { ok: Type.Literal(true), job: jobSchema, quota: quotaSchema },
  { additionalProperties: false },
);
export type KitchenSimulationJobResponse = Static<typeof jobResponseSchema>;

const jobListResponseSchema = Type.Object(
  {
    ok: Type.Literal(true),
    jobs: Type.Array(jobSchema, { maxItems: 50 }),
    quota: quotaSchema,
  },
  { additionalProperties: false },
);
export type KitchenSimulationJobListResponse = Static<
  typeof jobListResponseSchema
>;

const artifactSchema = Type.Object(
  {
    digest: Type.String({ pattern: "^[0-9a-f]{64}$" }),
    role: Type.Union([
      Type.Literal("recording-segment"),
      Type.Literal("cell-checkpoint"),
      Type.Literal("native-request"),
    ]),
    byteLength: NonNegativeInteger,
  },
  { additionalProperties: false },
);

const recordingResponseSchema = Type.Object(
  {
    ok: Type.Literal(true),
    jobId,
    document: Type.Unknown(),
    scenes: Type.Array(Type.Unknown(), { maxItems: 16 }),
    artifacts: Type.Array(artifactSchema, { maxItems: 512 }),
  },
  { additionalProperties: false },
);
export type KitchenSimulationJobRecordingResponse = Static<
  typeof recordingResponseSchema
>;

export const parseKitchenSimulationJobSubmitRequest = nullableParser(
  recordParser(submitRequestSchema),
);
export const parseKitchenSimulationJobResponse = nullableParser(
  recordParser(jobResponseSchema),
);
export const parseKitchenSimulationJobListResponse = nullableParser(
  recordParser(jobListResponseSchema),
);
export const parseKitchenSimulationJobRecordingResponse = nullableParser(
  recordParser(recordingResponseSchema),
);
