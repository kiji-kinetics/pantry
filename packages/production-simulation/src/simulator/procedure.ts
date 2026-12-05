import type { CompiledProcedure } from "@kiji-kinetics/bakery-model/bakery-procedure";
import {
  floorShiftRun,
  type FloorRunError,
} from "../recipes/bakery/floor-run.ts";
import type { Run, ScheduleVariant } from "../recipes/bakery/schedule-types.ts";
import type { ScheduleSpatialLayout } from "../recipes/bakery/schedule-layout.ts";
import { ok, type Result } from "../result.ts";
export type ProcedureRun = Readonly<{
  source: CompiledProcedure;
  schedule: Run;
}>;

/** The floor run of a procedure: an engine run of its settings. */
export async function procedureRun(
  source: CompiledProcedure,
  variant: ScheduleVariant,
  layout: ScheduleSpatialLayout | null,
): Promise<Result<ProcedureRun, FloorRunError>> {
  const run = await floorShiftRun(source.settings, variant, layout);
  return run.ok ? ok(Object.freeze({ source, schedule: run.value })) : run;
}
