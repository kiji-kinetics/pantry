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

export const REACH_CHECK_HORIZON_MICROSECONDS = 600_000_000;
export const REACH_CHECK_CELL = "reach-check-cell";
const TO_OVEN = "oven-loading";
const TO_RACK = "rack-transfer";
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
