// An undo entry of the Simulator page is data (Refactor 18, step 10, F17): a
// label and two page actions. The page that records an entry attaches the one
// function that applies the actions, and its entries leave the history when it
// unmounts. An undo never restores a draft revision: the reducer moves it on.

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
      /** The panel to show again; null keeps the open one. */
      dock: SimulatorState["view"]["dock"] | null;
    }>
  | Readonly<{ kind: "compareOutage" }>
  | Readonly<{
      kind: "draft";
      draft: SimulatorState["scenario"]["assumptionDraft"];
    }>
  | Readonly<{ kind: "draftDiscarded" }>
  /** The runs of kept inputs and the scenario of that time. */
  | Readonly<{
      kind: "floorInputs";
      inputs: FloorInputs;
      scenario: SimulatorState["scenario"];
    }>
  /** A shift of kept inputs, shown as `action` showed it. */
  | Readonly<{
      kind: "shift";
      inputs: ShiftInputs;
      action: Variant<
        SimulatorExperimentAction,
        "demoSelected" | "experimentApplied"
      >;
    }>;

/** What a page entry needs from the page that applies it. */
export type PageHistoryHost = Readonly<{
  stopFrame(): void;
  update(update: (state: SimulatorState) => SimulatorState): void;
  /** Gives an update to the state; settles when the state has it. */
  applied(update: (state: SimulatorState) => SimulatorState): Promise<void>;
  /** Runs an engine floor job after the jobs before it. */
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
        // A demo is a sample shift, and its inputs give a sample shift.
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
