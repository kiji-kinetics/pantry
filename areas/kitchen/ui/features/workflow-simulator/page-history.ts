import { assertNever } from "@kiji-kinetics/std";
import type { Result } from "@kiji-kinetics/production-simulation";
import type { Variant } from "@kiji-kinetics/type-utils";
import {
  rerunShiftInputs,
  runFloorInputs,
  type FloorInputs,
  type FloorRunError,
  type ShiftInputs,
} from "./floor-shift";
import {
  applySimulatorExperimentAction,
  applySimulatorReplayAction,
  type SimulatorExperimentAction,
  type SimulatorState,
} from "./simulator-state";

export type PageHistoryAction =
  | Readonly<{
      kind: "variant";
      variant: SimulatorState["run"]["variant"];
      dock: SimulatorState["view"]["dock"] | null;
    }>
  | Readonly<{ kind: "compareOutage" }>
  | Readonly<{
      kind: "draft";
      draft: SimulatorState["scenario"]["assumptionDraft"];
    }>
  | Readonly<{ kind: "draftDiscarded" }>
  | Readonly<{
      kind: "floorInputs";
      inputs: FloorInputs;
      scenario: SimulatorState["scenario"];
    }>
  | Readonly<{
      kind: "shift";
      inputs: ShiftInputs;
      action: Variant<
        SimulatorExperimentAction,
        "demoSelected" | "experimentApplied"
      >;
    }>;

export type PageHistoryHost = Readonly<{
  stopFrame(): void;
  update(update: (state: SimulatorState) => SimulatorState): void;
  applied(update: (state: SimulatorState) => SimulatorState): Promise<void>;
  floorJob<Value>(
    start: () => Promise<Result<Value, FloorRunError>>,
    receive: (value: Value) => void | Promise<void>,
  ): void;
}>;

export function applyPageHistory(
  host: PageHistoryHost,
  action: PageHistoryAction,
): void {
  switch (action.kind) {
    case "variant": {
      const { variant, dock } = action;
      host.stopFrame();
      host.update((state) => {
        const next = applySimulatorReplayAction(
          { kind: "chooseVariant", variant },
          state,
        );
        return dock === null ? next : { ...next, view: { ...next.view, dock } };
      });
      return;
    }
    case "compareOutage":
      host.stopFrame();
      host.update(
        applySimulatorReplayAction.bind(null, { kind: "compareOutage" }),
      );
      return;
    case "draft":
      host.update(
        applySimulatorExperimentAction.bind(null, {
          kind: "assumptionDraftChanged",
          draft: action.draft,
        }),
      );
      return;
    case "draftDiscarded":
      host.update(
        applySimulatorExperimentAction.bind(null, {
          kind: "assumptionDraftDiscarded",
        }),
      );
      return;
    case "floorInputs": {
      const scenario = action.scenario;
      host.floorJob(runFloorInputs.bind(null, action.inputs), (run) => {
        host.stopFrame();
        return host.applied(
          applySimulatorExperimentAction.bind(null, {
            kind: "shiftRestored",
            run,
            scenario,
          }),
        );
      });
      return;
    }
    case "shift": {
      const shown = action.action;
      host.floorJob(rerunShiftInputs.bind(null, action.inputs), (shift) => {
        const again =
          shown.kind === "experimentApplied"
            ? { ...shown, shift }
            : shift.kind === "sample"
              ? { ...shown, shift }
              : null;
        if (again === null) return;
        host.stopFrame();
        return host.applied(applySimulatorExperimentAction.bind(null, again));
      });
      return;
    }
    default:
      assertNever(action);
  }
}
