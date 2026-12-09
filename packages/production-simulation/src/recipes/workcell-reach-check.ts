import type { FloorLayoutDocument } from "@kiji-kinetics/bakery-model/bakery-floor-layout";
import {
  workcellLayoutFromFloorLayout,
  type Parsed,
  type WorkcellLayout,
} from "@kiji-kinetics/bakery-model/bakery-workcell-layout";
import type { ValueProblem } from "../adapters.ts";
import type { NativeCell } from "../native/cell-adapter.ts";
import type { Result } from "../result.ts";
import type { CompiledScenario } from "../scenario.ts";
import {
  coldCellJourneyAdapter,
  coldCellJourneySnapshot,
} from "./cold-cell-journey.ts";

/**
 * The reach check of a floor layout (Plan 107, Phase 5, D22). The engine
 * composes the workcell around the robot cell of the floor, and the arm
 * carries a tray from the table to each place that the floor gives it: a
 * shelf of the oven, and the cooling rack. Each carry is one robot
 * operation of one small schedule, so a server job runs the check and
 * stores its recording as it does for each other schedule.
 */

/** The run ends before this time, in microseconds of run time. */
export const REACH_CHECK_HORIZON_MICROSECONDS = 600_000_000;
/** The cell that the check composes. */
export const REACH_CHECK_CELL = "reach-check-cell";
/**
 * The skills of the check; the layout gives the intents of each. They have
 * the names of the same carries of the fixed cells, so each view of a run
 * that knows those skills shows the carries of a check.
 */
const TO_OVEN = "oven-loading";
const TO_RACK = "rack-transfer";
/** The middle shelf of the oven. */
const SHELF = "oven/3";

type WorkcellIntent = NonNullable<WorkcellLayout["skills"]>[string][number];

const pick = (site: string): WorkcellIntent => ({
  kind: "pick_from_site",
  site,
});
const place = (site: string): WorkcellIntent => ({
  kind: "place_at_site",
  site,
});

/**
 * The workcell of the check for a floor layout: the FAIRINO FR10 with the
 * fork clamp at the floor's robot cell, the nearest stage as the table, and
 * the nearest oven and cooling rack. The oven door stands open. A floor
 * with no robot cell or stage, or with no oven and no cooling rack, is
 * refused with its reason.
 */
export function reachCheckLayout(
  floor: FloorLayoutDocument,
): Parsed<WorkcellLayout> {
  const derived = workcellLayoutFromFloorLayout(floor, {
    robot: "robot/fairino-fr10",
    gripper: "gripper/fork-clamp",
    carrierSlots: 1,
  });
  if (!derived.ok) return derived;
  const layout = derived.value;
  const oven = layout.oven !== undefined;
  const rack = layout.rack !== undefined;
  if (!oven && !rack)
    return {
      ok: false,
      error:
        "The floor layout has no oven and no cooling rack for the robot cell.",
    };
  return {
    ok: true,
    value: {
      ...layout,
      skills: {
        ...(oven ? { [TO_OVEN]: [pick("table"), place(SHELF)] } : {}),
        ...(rack ? { [TO_RACK]: [pick("table"), place("rack/1")] } : {}),
      },
    },
  };
}

/**
 * The schedule of the check on a composed cell that the engine defined.
 * For each skill of the layout, a baker puts a tray on the table, the arm
 * runs the skill, and the baker takes the tray away.
 */
export async function reachCheckScenario(
  cell: NativeCell,
  layout: WorkcellLayout,
): Promise<Result<CompiledScenario, readonly ValueProblem[]>> {
  const skills = [TO_OVEN, TO_RACK].filter((skill) =>
    Object.hasOwn(layout.skills ?? {}, skill),
  );
  const carry = { pickupSeconds: 2, placementSeconds: 4, durationSeconds: 6 };
  return coldCellJourneyAdapter.compile(
    await coldCellJourneySnapshot(
      {
        horizonSeconds: REACH_CHECK_HORIZON_MICROSECONDS / 1_000_000,
        orders: 1,
        trays: skills.map((skill) => `tray-${skill}`),
        cell: {
          id: cell.cellId,
          modelHash: cell.modelHash,
          controllerSourceHash: cell.controllerSourceHash,
          timestepSeconds: 0.002,
          // A composed cell offers no settled hold: it steps while idle.
          holdModel: null,
        },
        skills,
        load: carry,
        unload: carry,
      },
      1,
    ),
  );
}
