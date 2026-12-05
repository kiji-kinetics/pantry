import {
  parseProcedureAssumptions,
  scenarioAssumptionFields,
} from "@kiji-kinetics/bakery-model/bakery-procedure";
import {
  parseSettings,
  type SettingsField,
  type SettingsResult,
} from "@kiji-kinetics/bakery-model/bakery";
import type { Variant } from "@kiji-kinetics/type-utils";
import {
  floorRunErrorText,
  procedureShift,
  sampleShift,
  type FloorShiftResult,
} from "./floor-shift";
import {
  normalRun,
  type SimulatorShift,
  type SimulatorState,
} from "./simulator-state";

export { SHIFT_RUN_NOTICE } from "./simulator-notices";

/** Valid inputs of a shift; `run` asks the engine for its two runs. */
type ShiftRunRequest =
  | Readonly<{ kind: "ready"; run: () => Promise<FloorShiftResult> }>
  | Variant<SettingsResult, "invalid">;

type ShiftRunResult =
  | Readonly<{ kind: "ready"; shift: SimulatorShift }>
  | Readonly<{ kind: "refused"; message: string }>
  | Variant<SettingsResult, "invalid">;

// Apply changes: the applied inputs with these values, as a request for the
// normal and the outage run. The agent's run_shift takes the same path.
export function shiftRunRequest(
  state: SimulatorState,
  values: ReadonlyMap<SettingsField, string | number>,
): ShiftRunRequest {
  const raw = {
    ...normalRun(state).settings,
    ...Object.fromEntries(values),
  };
  const layout = state.run.layout;
  if (state.run.shift.kind === "procedure") {
    const result = parseProcedureAssumptions(
      state.run.shift.normal.source,
      raw,
    );
    if (result.kind === "invalid") return result;
    return {
      kind: "ready",
      run: procedureShift.bind(null, result.procedure, layout),
    };
  }
  const result = parseSettings(raw);
  if (result.kind === "invalid") return result;
  return {
    kind: "ready",
    run: sampleShift.bind(null, result.settings, layout),
  };
}

/** The request and its engine runs in one call. */
export async function runShiftInputs(
  state: SimulatorState,
  values: ReadonlyMap<SettingsField, string | number>,
): Promise<ShiftRunResult> {
  const request = shiftRunRequest(state, values);
  if (request.kind === "invalid") return request;
  const shift = await request.run();
  return shift.ok
    ? { kind: "ready", shift: shift.value }
    : { kind: "refused", message: floorRunErrorText(shift.error) };
}

// A recipe fixes every input but its scenario assumptions; the Inputs dock
// disables the others.
export function shiftInputEditable(
  state: SimulatorState,
  field: SettingsField,
): boolean {
  return (
    state.run.shift.kind !== "procedure" || scenarioAssumptionFields.has(field)
  );
}
