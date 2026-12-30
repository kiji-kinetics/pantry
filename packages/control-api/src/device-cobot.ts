import { Type, type Static } from "typebox";
import { NonNegativeInteger, textLimit } from "@kiji-kinetics/contract-schema";

import { shortText, sourceKey, strict } from "./device-shapes.ts";

const dispatchIdSchema = Type.String({ pattern: "^dsp_[a-f0-9]{24}$" });
const reasonCode = textLimit(
  Type.String({
    minLength: 1,
    maxLength: 40,
    pattern: "^[a-z0-9_]+$",
  }),
);

const cobotStationSchema = Type.Union([
  Type.Literal("cold_rack"),
  Type.Literal("oven"),
  Type.Literal("cooling_rack"),
]);
export type CobotStation = Static<typeof cobotStationSchema>;

const cobotPlaceSchema = Type.Object(
  {
    station: cobotStationSchema,
    shelf: Type.Integer({ minimum: 1, maximum: 12 }),
  },
  strict,
);
export type CobotPlace = Static<typeof cobotPlaceSchema>;

const cobotTaskSchema = Type.Union([
  Type.Object(
    {
      kind: Type.Literal("move_mould_group"),
      mouldGroup: Type.Integer({ minimum: 1, maximum: 32 }),
      from: cobotPlaceSchema,
      to: cobotPlaceSchema,
    },
    strict,
  ),
  Type.Object(
    {
      kind: Type.Literal("bake"),
      programSeconds: Type.Integer({ minimum: 1, maximum: 7200 }),
      temperatureC: Type.Integer({ minimum: 50, maximum: 300 }),
    },
    strict,
  ),
]);
export type CobotTask = Static<typeof cobotTaskSchema>;

const cobotTaskStateSchema = Type.Union([
  Type.Literal("accepted"),
  Type.Literal("running"),
  Type.Literal("completed"),
  Type.Literal("rejected"),
  Type.Literal("indeterminate"),
]);
export type CobotTaskState = Static<typeof cobotTaskStateSchema>;

const carrierAtSchema = Type.Union([
  Type.Literal("source"),
  Type.Literal("tool"),
  Type.Literal("destination"),
  Type.Literal("unknown"),
]);
export type CarrierAt = Static<typeof carrierAtSchema>;

const deviceRunStateSchema = Type.Union([
  Type.Literal("idle"),
  Type.Literal("busy"),
  Type.Literal("paused"),
  Type.Literal("stopped"),
  Type.Literal("estop"),
]);
export type DeviceRunState = Static<typeof deviceRunStateSchema>;

const counter = NonNegativeInteger;

export const cobotTaskMessageSchema = Type.Object(
  {
    type: Type.Literal("cobot_task"),
    requestId: dispatchIdSchema,
    sourceKey,
    runId: shortText,
    taskId: shortText,
    task: cobotTaskSchema,
  },
  strict,
);
export type CobotTaskMessage = Static<typeof cobotTaskMessageSchema>;

export const cobotInquireMessageSchema = Type.Object(
  {
    type: Type.Literal("cobot_inquire"),
    requestId: dispatchIdSchema,
    sourceKey,
  },
  strict,
);

export const cobotClockReadMessageSchema = Type.Object(
  { type: Type.Literal("cobot_clock_read"), requestId: shortText },
  strict,
);

export const deviceStopMessageSchema = Type.Object(
  { type: Type.Literal("stop"), requestId: shortText, sourceKey },
  strict,
);

export const cobotReportMessageSchema = Type.Object(
  {
    type: Type.Literal("cobot_report"),
    requestId: dispatchIdSchema,
    sourceKey,
    state: cobotTaskStateSchema,
    sequence: counter,
    deviceClockMs: counter,
    progress: Type.Union([
      Type.Null(),
      Type.Number({ minimum: 0, maximum: 1 }),
    ]),
    phase: Type.Union([Type.Null(), shortText]),
    carrierAt: Type.Union([Type.Null(), carrierAtSchema]),
    reason: Type.Union([Type.Null(), reasonCode]),
    observedSeconds: Type.Union([Type.Null(), Type.Number({ minimum: 0 })]),
    replayed: Type.Boolean(),
  },
  strict,
);
export type CobotReport = Static<typeof cobotReportMessageSchema>;

const cobotClockEntrySchema = Type.Object(
  {
    sourceKey,
    sequence: counter,
    deviceClockMs: counter,
    state: deviceRunStateSchema,
  },
  strict,
);
export type CobotClockEntry = Static<typeof cobotClockEntrySchema>;

export const cobotClockMessageSchema = Type.Object(
  {
    type: Type.Literal("cobot_clock"),
    requestId: Type.Optional(shortText),
    clocks: Type.Array(cobotClockEntrySchema, { minItems: 1, maxItems: 64 }),
  },
  strict,
);
export type CobotClock = Static<typeof cobotClockMessageSchema>;

export const cobotObservedMessageSchema = Type.Object(
  {
    type: Type.Literal("cobot_observed"),
    sourceKey,
    observationId: shortText,
    task: cobotTaskSchema,
    state: Type.Union([
      Type.Literal("started"),
      Type.Literal("completed"),
      Type.Literal("failed"),
    ]),
    sequence: counter,
    deviceClockMs: counter,
    carrierAt: Type.Union([Type.Null(), carrierAtSchema]),
    reason: Type.Union([Type.Null(), reasonCode]),
  },
  strict,
);
export type CobotObserved = Static<typeof cobotObservedMessageSchema>;

export type CobotRunSignal =
  | Readonly<{ kind: "report"; report: CobotReport }>
  | Readonly<{ kind: "clock"; clock: CobotClock }>
  | Readonly<{ kind: "observed"; observed: CobotObserved }>
  | Readonly<{
      kind: "fault";
      sourceKey: string;
      faultCode: string | null;
      at: number;
    }>
  | Readonly<{
      kind: "connection_lost";
      requestIds: readonly string[];
      at: number;
    }>
  | Readonly<{ kind: "device_revoked"; sourceKey: string; at: number }>;
