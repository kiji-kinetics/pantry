import { Type, type Static } from "typebox";
import { Value } from "typebox/value";
import { assertNever, isRecord } from "@kiji-kinetics/std";
import { openExecutionWorker, type ExecutionWorker } from "../execution-client";
import type { OverheadCommand } from "../execution-protocol";

export type Scenario = Extract<OverheadCommand, { op: "start" }>["scenario"];
const number = Type.Number();
const pair = Type.Tuple([number, number]);
const pose = Type.Tuple([
  number,
  number,
  number,
  number,
  number,
  number,
  number,
]);
const arm = Type.Object({
  rail: number,
  angles: Type.Tuple([number, number, number, number, number, number]),
  jaws: pair,
  trim: number,
  trimTarget: number,
  trimTorqueNm: number,
  padForceN: pair,
  compression: pair,
  shear: pair,
  bend: pair,
  twist: pair,
  sensedLiftN: number,
  tabDropMm: number,
  sourceForceN: number,
  liftN: number,
  assistN: number,
  supportN: pair,
  rollTorqueNm: number,
  poses: Type.Tuple([pose, pose, pose, pose]),
  tilt: number,
});
const recovery = Type.Union([
  Type.Object(
    {
      kind: Type.Union([Type.Literal("none"), Type.Literal("opening")]),
      shiftMm: Type.Optional(Type.Never()),
      samples: Type.Optional(Type.Never()),
      spreadMm: Type.Optional(Type.Never()),
    },
    { additionalProperties: false },
  ),
  Type.Object(
    {
      kind: Type.Union([
        Type.Literal("aligning"),
        Type.Literal("regripping"),
        Type.Literal("recovered"),
      ]),
      shiftMm: pair,
      samples: Type.Integer({ minimum: 3, maximum: 5 }),
      spreadMm: Type.Number({ minimum: 0, maximum: 0.25 }),
    },
    { additionalProperties: false },
  ),
]);
const temperatures = Type.Tuple([number, number, number]);
const thermal = Type.Object({
  deckC: temperatures,
  rimC: temperatures,
  rackC: number,
  freeBend: pair,
  freeTwist: pair,
  setBend: pair,
  setTwist: pair,
});
const frame = Type.Object({
  thermal: Type.Union([Type.Null(), thermal]),
  recovery,
  oven: Type.Tuple([number, number, number]),
  loader: arm,
  unloader: arm,
});
const measured = Type.Object({
  placementErrorMm: number,
  peakTiltDeg: number,
  maxTinShiftMm: number,
  peakEffortRatio: number,
  peakSupportN: number,
  peakSpeedRatio: number,
});
const report = Type.Object({
  cycles: Type.Array(Type.Object({ bend: pair, twist: pair }), {
    maxItems: 12,
  }),
  physicsHz: Type.Literal(4000),
  steps: Type.Literal(158000),
  minArmDistanceMm: number,
  peakDoorDeg: number,
  peakLatchDeg: number,
  closedDoorDeg: number,
  loader: measured,
  unloader: measured,
});
const batch = Type.Array(frame, { maxItems: 101 });
const step = Type.Integer({ minimum: 0, maximum: 158000 });
const replySchema = Type.Union([
  Type.Object({
    kind: Type.Literal("started"),
    totalSteps: Type.Literal(158000),
    hz: Type.Literal(100),
    modelHash: Type.String(),
  }),
  Type.Object({ kind: Type.Literal("running"), step, frames: batch }),
  Type.Object({ kind: Type.Literal("completed"), step, frames: batch, report }),
  Type.Object({
    kind: Type.Literal("stopped"),
    step,
    frames: batch,
    reason: Type.String(),
  }),
]);
type Reply = Static<typeof replySchema>;
export type Frame = Static<typeof frame>;
export type Report = Static<typeof report>;
export type Status =
  | { kind: "starting" }
  | { kind: "running"; fraction: number }
  | { kind: "completed"; report: Report }
  | { kind: "stopped"; reason: string; seconds: number }
  | { kind: "failed"; reason: string };

async function send(
  worker: ExecutionWorker,
  command: OverheadCommand,
): Promise<Reply> {
  const reply = await worker.request({ kind: "overhead", command });
  if (Value.Check(replySchema, reply)) return reply;
  if (isRecord(reply) && typeof reply.detail === "string")
    throw new Error(reply.detail);
  throw new Error("Invalid overhead exchange response");
}

export async function runExchange(
  scenario: Scenario,
  signal: AbortSignal,
  frames: Frame[],
  update: (status: Status) => void,
): Promise<void> {
  const opened = await openExecutionWorker(signal);
  if (!opened.ok) throw new Error(opened.error.code);
  const worker = opened.value;
  const terminate = worker.terminate.bind(worker);
  signal.addEventListener("abort", terminate, { once: true });
  try {
    signal.throwIfAborted();
    const start = await send(worker, { op: "start", scenario });
    if (start.kind !== "started") throw new Error("Exchange did not start");
    let step = 0;
    while (step < start.totalSteps) {
      signal.throwIfAborted();
      const reply = await send(worker, { op: "advance", steps: 2000 });
      switch (reply.kind) {
        case "started":
          throw new Error("Unexpected exchange restart");
        case "running":
          if (reply.step <= step) throw new Error("No simulation progress");
          frames.push(...reply.frames);
          step = reply.step;
          update({ kind: "running", fraction: step / start.totalSteps });
          break;
        case "completed":
          frames.push(...reply.frames);
          if (
            frames.length !==
            (reply.report.steps * start.hz) / reply.report.physicsHz + 1
          )
            throw new Error("Incomplete simulation recording");
          update({ kind: "completed", report: reply.report });
          return;
        case "stopped":
          frames.push(...reply.frames);
          update({
            kind: "stopped",
            reason: reply.reason,
            seconds: reply.step / 4000,
          });
          return;
        default:
          assertNever(reply);
      }
    }
    throw new Error("Missing simulation result");
  } finally {
    signal.removeEventListener("abort", terminate);
    terminate();
  }
}
