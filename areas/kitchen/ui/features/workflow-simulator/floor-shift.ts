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

export async function sampleSimulatorState(
  dock: SimulatorDock,
  preferences?: SimulatorViewPreferences,
  layout: ScheduleSpatialLayout | null = null,
): Promise<SimulatorState> {
  const shift = await sampleShift(sampleSettings(), layout);
  if (!shift.ok) throw new Error(floorRunErrorText(shift.error));
  return initialSimulatorState(dock, shift.value, preferences, layout);
}

export function shiftSettings(shift: SimulatorShift): Settings {
  return shift.kind === "sample"
    ? shift.normal.settings
    : shift.normal.source.settings;
}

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

export async function previewRun(
  settings: Settings,
  variant: ScheduleVariant,
  layout: ScheduleSpatialLayout | null,
): Promise<Result<Run, string>> {
  const run = await floorShiftRun(settings, variant, layout);
  return run.ok ? run : err(floorRunErrorText(run.error));
}

export class FloorJobs {
  private last: Promise<void> = Promise.resolve();
  private open = true;

  close(): void {
    this.open = false;
  }

  reopen(): void {
    this.open = true;
  }

  run<Value>(
    start: () => Promise<Result<Value, FloorRunError>>,
    receive: (value: Value) => void | Promise<void>,
    refuse: (message: string) => void,
  ): Promise<void> {
    this.last = this.last.then(async () => {
      if (!this.open) return;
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
