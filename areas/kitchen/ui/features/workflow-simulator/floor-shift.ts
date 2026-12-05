// The floor shift of the Simulator as a job. The page keeps the inputs of a
// shift and asks the engine for its runs; the reducer receives the runs. An
// undo entry keeps `FloorInputs`, not a run.
import type { CompiledProcedure } from "@kiji-kinetics/bakery-model/bakery-procedure";
import {
  sampleSettings,
  type Settings,
} from "@kiji-kinetics/bakery-model/bakery";
import { err, ok, type Result } from "@kiji-kinetics/production-simulation";
import {
  floorRunErrorText,
  floorRunInput,
  floorShiftRun,
  rerunFloor,
  type FloorRunError,
} from "@kiji-kinetics/production-simulation/recipes/bakery/floor-run";
import type {
  FinancierRunInput,
  Run,
  ScheduleVariant,
} from "@kiji-kinetics/production-simulation/recipes/bakery/schedule-types";
import type { ScheduleSpatialLayout } from "@kiji-kinetics/production-simulation/recipes/bakery/schedule-layout";
import { procedureRun } from "@kiji-kinetics/production-simulation/simulator/procedure";
import type { Variant } from "@kiji-kinetics/type-utils";
import {
  initialSimulatorState,
  type RunSourceState,
  type SimulatorDock,
  type SimulatorShift,
  type SimulatorState,
  type SimulatorViewPreferences,
} from "./simulator-state";

export { floorRunErrorText, type FloorRunError };

export type FloorShiftResult<Shift extends SimulatorShift = SimulatorShift> =
  Result<Shift, FloorRunError>;

/** The normal run and the outage run of one set of inputs. */
export async function sampleShift(
  settings: Settings,
  layout: ScheduleSpatialLayout | null,
): Promise<FloorShiftResult<Variant<SimulatorShift, "sample">>> {
  const [normal, outage] = await Promise.all([
    floorShiftRun(settings, "normal", layout),
    floorShiftRun(settings, "outage", layout),
  ]);
  if (!normal.ok) return normal;
  if (!outage.ok) return outage;
  return ok({ kind: "sample", normal: normal.value, outage: outage.value });
}

export async function procedureShift(
  procedure: CompiledProcedure,
  layout: ScheduleSpatialLayout | null,
): Promise<FloorShiftResult<Variant<SimulatorShift, "procedure">>> {
  const [normal, outage] = await Promise.all([
    procedureRun(procedure, "normal", layout),
    procedureRun(procedure, "outage", layout),
  ]);
  if (!normal.ok) return normal;
  if (!outage.ok) return outage;
  return ok({ kind: "procedure", normal: normal.value, outage: outage.value });
}

/**
 * The first state of the Simulator with the sample shift, as the engine runs
 * it. A harness that needs a state with no page calls this.
 */
export async function sampleSimulatorState(
  dock: SimulatorDock,
  preferences?: SimulatorViewPreferences,
  layout: ScheduleSpatialLayout | null = null,
): Promise<SimulatorState> {
  const shift = await sampleShift(sampleSettings(), layout);
  if (!shift.ok) throw new Error(floorRunErrorText(shift.error));
  return initialSimulatorState(dock, shift.value, preferences, layout);
}

/** The settings that a shift ran with. */
function shiftSettings(shift: SimulatorShift): Settings {
  return shift.kind === "sample"
    ? shift.normal.settings
    : shift.normal.source.settings;
}

/** Run a shift again on `layout`, with new settings when they are given. */
export function rerunShift(
  shift: SimulatorShift,
  layout: ScheduleSpatialLayout | null,
  settings?: Settings,
): Promise<FloorShiftResult> {
  if (shift.kind === "sample")
    return sampleShift(settings ?? shift.normal.settings, layout);
  const source = shift.normal.source;
  return procedureShift(
    settings === undefined ? source : { ...source, settings },
    layout,
  );
}

/** The shop capacity that a customer rush asks for. */
type RushCapacity = Readonly<{
  batchCount: number;
  workerCount: number;
  ovenTrays: number;
  horizonMinutes: number;
}>;

/**
 * The settings of `shift` at the capacity of a customer rush; null if the
 * shift has that capacity. A recipe fixes its oven.
 */
export function rushScaledSettings(
  shift: SimulatorShift,
  rush: RushCapacity,
): Settings | null {
  const current = shiftSettings(shift);
  const ovenTrays =
    shift.kind === "procedure"
      ? current.ovenTrays
      : Math.max(rush.ovenTrays, current.traysPerBatch);
  const horizonMinutes = Math.max(rush.horizonMinutes, current.outageEnd);
  if (
    current.batchCount === rush.batchCount &&
    current.workerCount === rush.workerCount &&
    current.ovenTrays === ovenTrays &&
    current.horizonMinutes === horizonMinutes
  )
    return null;
  return {
    ...current,
    batchCount: rush.batchCount,
    workerCount: rush.workerCount,
    ovenTrays,
    horizonMinutes,
  };
}

/** The inputs of a shift: its two runs, and its procedure if it has one. */
export type ShiftInputs = Readonly<{
  procedure: CompiledProcedure | null;
  normal: FinancierRunInput;
  outage: FinancierRunInput;
}>;

export function shiftInputs(shift: SimulatorShift): ShiftInputs {
  return shift.kind === "sample"
    ? {
        procedure: null,
        normal: floorRunInput(shift.normal),
        outage: floorRunInput(shift.outage),
      }
    : {
        procedure: shift.normal.source,
        normal: floorRunInput(shift.normal.schedule),
        outage: floorRunInput(shift.outage.schedule),
      };
}

/** Runs kept shift inputs again, for a redo. */
export async function rerunShiftInputs(
  inputs: ShiftInputs,
): Promise<FloorShiftResult> {
  const [normal, outage] = await Promise.all([
    rerunFloor(inputs.normal),
    rerunFloor(inputs.outage),
  ]);
  if (!normal.ok) return normal;
  if (!outage.ok) return outage;
  const source = inputs.procedure;
  return ok(
    source === null
      ? { kind: "sample", normal: normal.value, outage: outage.value }
      : {
          kind: "procedure",
          normal: { source, schedule: normal.value },
          outage: { source, schedule: outage.value },
        },
  );
}

/**
 * The inputs of the runs that the page shows: the shift, the pinned
 * comparison run, the variant and the floor layout. An undo entry keeps this.
 */
export type FloorInputs = Readonly<{
  shift: ShiftInputs;
  baseline: FinancierRunInput;
  variant: ScheduleVariant;
  layout: ScheduleSpatialLayout | null;
}>;

export function floorInputs(run: RunSourceState): FloorInputs {
  return {
    shift: shiftInputs(run.shift),
    baseline: floorRunInput(run.baseline),
    variant: run.variant,
    layout: run.layout,
  };
}

/** Runs kept inputs again, for an undo. */
export async function runFloorInputs(
  inputs: FloorInputs,
): Promise<Result<RunSourceState, FloorRunError>> {
  const [shift, baseline] = await Promise.all([
    rerunShiftInputs(inputs.shift),
    rerunFloor(inputs.baseline),
  ]);
  if (!shift.ok) return shift;
  if (!baseline.ok) return baseline;
  return ok({
    baseline: baseline.value,
    shift: shift.value,
    variant: inputs.variant,
    layout: inputs.layout,
  });
}

/** One run of `settings`, for a preview that changes no state. */
export async function previewRun(
  settings: Settings,
  variant: ScheduleVariant,
  layout: ScheduleSpatialLayout | null,
): Promise<Result<Run, string>> {
  const run = await floorShiftRun(settings, variant, layout);
  return run.ok ? run : err(floorRunErrorText(run.error));
}

/**
 * Runs the floor jobs of a page one after the other. A walk change, a rush
 * change, Run and an undo can each ask for a shift. Each job reads the state
 * that the job before it left, so no answer replaces a newer one.
 */
export class FloorJobs {
  private last: Promise<void> = Promise.resolve();
  private open = true;

  /** Ends every job; a result that arrives later is dropped. */
  close(): void {
    this.open = false;
  }

  reopen(): void {
    this.open = true;
  }

  /**
   * `start` reads the inputs and asks the engine. `receive` gives the result
   * to the state and settles when the state has it.
   */
  run<Value>(
    start: () => Promise<Result<Value, FloorRunError>>,
    receive: (value: Value) => void | Promise<void>,
    refuse: (message: string) => void,
  ): Promise<void> {
    this.last = this.last.then(async () => {
      if (!this.open) return;
      // A job that throws must not stop the jobs after it.
      try {
        const result = await start();
        if (!this.open) return;
        if (result.ok) await receive(result.value);
        else refuse(floorRunErrorText(result.error));
      } catch (error) {
        if (this.open) refuse(error instanceof Error ? error.message : "");
      }
    });
    return this.last;
  }
}
