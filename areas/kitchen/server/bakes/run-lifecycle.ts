import {
  cobotObservedMessageSchema,
  type CobotObserved,
} from "@kiji-kinetics/control-api";
import { NonNegativeInteger } from "@kiji-kinetics/contract-schema";
import {
  bakeRunApprovalSchema,
  bakeRunHoldSchema,
  bakeRunModeSchema,
  bakeRunSettlementSchema,
  type BakeAuthorityMode,
  type BakeRunHold,
  type BakeRunSettlement,
} from "@kiji-kinetics/kitchen-control-api";
import type {
  BakeRunInput,
  PhysicalRun,
} from "@kiji-kinetics/production-simulation/physical";
import { Type } from "typebox";
import { Value } from "typebox/value";
import type { BakeDecidedVia, BakeDeciderRole } from "./records";

export type BakeRunDevice = Readonly<{
  deviceId: string;
  gatewayId: string;
  locationId: string;
  sourceKey: string;
  name: string;
  role: "cobot" | "oven";
}>;

/** Who approved the run: one approval covers the run (D1). */
export type BakeRunApproval = Readonly<{
  by: string;
  role: BakeDeciderRole;
  via: BakeDecidedVia;
  at: number;
}>;

type BakeRunFacts = Readonly<{
  organisationId: string;
  runId: string;
  proposalId: string;
  productName: string;
  /** A shadow run (S5) watches its devices and sends them nothing. */
  mode: BakeAuthorityMode;
  input: BakeRunInput;
  devices: readonly BakeRunDevice[];
  approval: BakeRunApproval;
  physical: PhysicalRun;
  /**
   * When the run last started to wait for evidence: its start, a dispatch, a
   * resume or a settle. The watch counts silence from here or from the last
   * new line of the device, whichever is later.
   */
  lastEvidenceAt: number;
  /**
   * S6: the last sequence of each device that the run took in, and when it
   * rose. A repeated or stale line does not move it, so a frozen device
   * holds the run even while the gateway still sends its last clock.
   */
  progress: Readonly<
    Record<string, Readonly<{ sequence: number; at: number }>>
  >;
  /** A shadow run's observed moves, in the order of their arrival. */
  observed: readonly CobotObserved[];
  /**
   * S6: an unload that does not start this long after the bake ends shows
   * the over-bake risk. The recipe's step between the bake and the unload
   * gives it.
   */
  unloadGraceSeconds: number;
  /** The over-bake risk that the run found, once, and when it told Slack. */
  overBake: Readonly<{
    step: string;
    lateSeconds: number;
    detectedAt: number;
  }> | null;
  /** Each hold that a person settled, oldest first. */
  settlements: readonly BakeRunSettlement[];
  startedAt: number;
}>;

type PausedDevices = readonly string[];

export type RunningBakeRun = BakeRunFacts &
  Readonly<{
    state: "running";
    hold: null;
    pausedDevices: readonly [];
    endedAt: null;
  }>;

type PausedBakeRun = BakeRunFacts &
  Readonly<{
    state: "paused";
    hold: null;
    pausedDevices: PausedDevices;
    endedAt: null;
  }>;

export type HeldBakeRun = BakeRunFacts &
  Readonly<{
    state: "held";
    hold: BakeRunHold;
    pausedDevices: PausedDevices;
    endedAt: null;
  }>;

type CompletedBakeRun = BakeRunFacts &
  Readonly<{
    state: "completed";
    hold: null;
    pausedDevices: readonly [];
    endedAt: number;
  }>;

type StoppedBakeRun = BakeRunFacts &
  Readonly<{
    state: "stopped";
    hold: BakeRunHold | null;
    pausedDevices: PausedDevices;
    endedAt: number;
  }>;

export type ActiveBakeRun = RunningBakeRun | PausedBakeRun | HeldBakeRun;
export type StoredBakeRun = ActiveBakeRun | CompletedBakeRun | StoppedBakeRun;

export function startedRun(facts: BakeRunFacts): RunningBakeRun {
  return {
    ...facts,
    state: "running",
    hold: null,
    pausedDevices: [],
    endedAt: null,
  };
}

export function heldRun(
  run: ActiveBakeRun,
  hold: Omit<BakeRunHold, "at">,
  now: number,
): HeldBakeRun {
  return run.state === "held"
    ? run
    : { ...run, state: "held", hold: { ...hold, at: now } };
}

export function completedRun(
  run: RunningBakeRun,
  now: number,
): CompletedBakeRun {
  return { ...run, state: "completed", endedAt: now };
}

export function pausedRun(
  run: ActiveBakeRun,
  pausedDevices: PausedDevices,
): PausedBakeRun | HeldBakeRun {
  return run.state === "held"
    ? { ...run, pausedDevices }
    : { ...run, state: "paused", pausedDevices };
}

export function resumedRun(run: PausedBakeRun, now: number): RunningBakeRun {
  return { ...run, state: "running", pausedDevices: [], lastEvidenceAt: now };
}

export function stoppedRun(run: ActiveBakeRun, now: number): StoppedBakeRun {
  return { ...run, state: "stopped", endedAt: now };
}

export function continuedRun(
  run: HeldBakeRun,
  now: number,
): RunningBakeRun | PausedBakeRun {
  const lifted = { ...run, hold: null, lastEvidenceAt: now };
  return run.pausedDevices.length > 0
    ? { ...lifted, state: "paused" }
    : { ...lifted, state: "running", pausedDevices: [] };
}

export function isActiveRun(run: StoredBakeRun): run is ActiveBakeRun {
  return run.state !== "completed" && run.state !== "stopped";
}

const text = Type.String();
const amount = Type.Number();
const time = NonNegativeInteger;

const physicalRunSchema = Type.Unsafe<PhysicalRun>(
  Type.Object({
    bake: Type.Object({ steps: Type.Array(Type.Object({})) }),
    run: Type.Object({ status: Type.Object({ kind: text }) }),
    ledger: Type.Object({
      devices: Type.Record(text, Type.Object({})),
      dispatches: Type.Record(text, Type.Object({})),
    }),
    applied: Type.Record(
      text,
      Type.Object({ pickup: Type.Boolean(), placement: Type.Boolean() }),
    ),
  }),
);

const factsSchema = {
  organisationId: text,
  runId: text,
  proposalId: text,
  productName: text,
  mode: bakeRunModeSchema,
  input: Type.Object({
    runId: text,
    recipeRevision: text,
    mouldGroups: Type.Array(
      Type.Object({
        mouldGroup: amount,
        coldRackShelf: amount,
        ovenShelf: amount,
        coolingRackShelf: amount,
      }),
    ),
    oven: Type.Object({ programSeconds: amount, temperatureC: amount }),
    cobots: Type.Tuple([text, text]),
    ovenSource: text,
    moveSeconds: Type.Object({ load: amount, unload: amount }),
    unavailable: Type.Optional(
      Type.Array(
        Type.Object({
          sourceKey: text,
          fromSeconds: amount,
          toSeconds: amount,
        }),
      ),
    ),
  }),
  devices: Type.Array(
    Type.Object({
      deviceId: text,
      gatewayId: text,
      locationId: text,
      sourceKey: text,
      name: text,
      role: Type.Union([Type.Literal("cobot"), Type.Literal("oven")]),
    }),
  ),
  approval: bakeRunApprovalSchema,
  physical: physicalRunSchema,
  lastEvidenceAt: time,
  progress: Type.Record(text, Type.Object({ sequence: time, at: time })),
  observed: Type.Array(cobotObservedMessageSchema),
  unloadGraceSeconds: amount,
  overBake: Type.Union([
    Type.Object({ step: text, lateSeconds: amount, detectedAt: time }),
    Type.Null(),
  ]),
  settlements: Type.Array(bakeRunSettlementSchema),
  startedAt: time,
};

const storedRunSchema = Type.Union([
  Type.Object({
    ...factsSchema,
    state: Type.Literal("running"),
    hold: Type.Null(),
    pausedDevices: Type.Tuple([]),
    endedAt: Type.Null(),
  }),
  Type.Object({
    ...factsSchema,
    state: Type.Literal("paused"),
    hold: Type.Null(),
    pausedDevices: Type.Array(text),
    endedAt: Type.Null(),
  }),
  Type.Object({
    ...factsSchema,
    state: Type.Literal("held"),
    hold: bakeRunHoldSchema,
    pausedDevices: Type.Array(text),
    endedAt: Type.Null(),
  }),
  Type.Object({
    ...factsSchema,
    state: Type.Literal("completed"),
    hold: Type.Null(),
    pausedDevices: Type.Tuple([]),
    endedAt: time,
  }),
  Type.Object({
    ...factsSchema,
    state: Type.Literal("stopped"),
    hold: Type.Union([bakeRunHoldSchema, Type.Null()]),
    pausedDevices: Type.Array(text),
    endedAt: time,
  }),
]);

export function parseStoredRun(json: string): StoredBakeRun {
  const run: unknown = JSON.parse(json);
  if (!Value.Check(storedRunSchema, run))
    throw new Error("The bake run row is invalid");
  return run;
}
