import type { CobotObserved } from "@kiji-kinetics/control-api";
import type {
  BakeAuthorityMode,
  BakeRunHold,
  BakeRunSettlement,
} from "@kiji-kinetics/kitchen-control-api";
import type {
  BakeRunInput,
  PhysicalRun,
} from "@kiji-kinetics/production-simulation/physical";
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

export function parseStoredRun(json: string): StoredBakeRun {
  const run = JSON.parse(json) as StoredBakeRun;
  if (!hasFactsOfState(run))
    throw new Error(`The bake run row is invalid: ${String(run.state)}`);
  return run;
}

function hasFactsOfState({
  state,
  hold,
  pausedDevices,
  endedAt,
}: Pick<
  StoredBakeRun,
  "state" | "hold" | "pausedDevices" | "endedAt"
>): boolean {
  switch (state) {
    case "running":
      return hold === null && pausedDevices.length === 0 && endedAt === null;
    case "paused":
      return hold === null && endedAt === null;
    case "held":
      return hold !== null && endedAt === null;
    case "completed":
      return hold === null && pausedDevices.length === 0 && endedAt !== null;
    case "stopped":
      return endedAt !== null;
    default:
      return false;
  }
}
