// The one floor-plan command function (Refactor 18, step 10, F18). A command
// changes the floor-plan store of the open plan and answers only after the
// change ran: "applied" is never an answer for a change that can still be
// refused. The agent's surface commands come here through
// `runFloorPlanSurfaceCommand`, which first checks that the plan the agent
// read is still the open plan.

import type {
  BakeryFloorPlanResetAction,
  BakeryStoreInteriorAction,
  RejectedBakerySurfaceCommandResultV1,
} from "@kiji-kinetics/bakery-model/bakery-surface";
import { assertNever } from "@kiji-kinetics/std";
import { err, ok, type Result } from "@kiji-kinetics/production-simulation";
import { BAKERY_FLOOR_PLAN_ORDER } from "@kiji-kinetics/production-simulation/floor/bakery-room";
import { findFloorPlanOpening } from "@kiji-kinetics/production-simulation/floor/openings";
import {
  shiftApplianceIds,
  isApplianceId,
} from "@kiji-kinetics/production-simulation/floor/appliance-catalogue";
import {
  moveApplianceWithCollisions,
  rotateApplianceWithCollisions,
  setApplianceRotationWithCollisions,
} from "./bakery-appliance-layout";
import { floorPlanWorkspace } from "./floor-plan-workspace";
import {
  applyStoreInteriorPreset,
  setGantryVisibility,
  updateStoreInteriorDesign,
} from "./store-interior-design";
import type {
  FloorPlanSurfaceCommand,
  PreparedBakerySurfaceCommand,
} from "./bakery-surface-command-types.ts";
import {
  equipmentAngleRejected,
  equipmentMoveRejected,
  equipmentRotationRejected,
  floorPlanResetRejected,
  openingToggleRejected,
} from "./bakery-surface-prepare.ts";
import { rejectedCommand, shiftLayout } from "./bakery-surface-reads.ts";

export type FloorPlanCommand =
  | Readonly<{ kind: "rotate"; applianceId: string }>
  | Readonly<{ kind: "angle"; applianceId: string; yawDegrees: number }>
  | Readonly<{ kind: "move"; applianceId: string; xMm: number; zMm: number }>
  | Readonly<{ kind: "opening"; openingId: string; open: boolean }>
  | Readonly<{ kind: "select"; floorPlan: string }>
  | Readonly<{ kind: "interior"; action: BakeryStoreInteriorAction }>
  | Readonly<{ kind: "reset"; action: BakeryFloorPlanResetAction }>;

export type FloorPlanRefusal = Readonly<{
  code: "target_not_found" | "invalid_edit";
  message: string;
}>;

/** Changes the open floor plan, or refuses and leaves it unchanged. */
export function applyFloorPlanCommand(
  command: FloorPlanCommand,
): Result<void, FloorPlanRefusal> {
  const plan = floorPlanWorkspace.getActivePlan();
  switch (command.kind) {
    case "rotate":
    case "angle":
    case "move": {
      if (
        !isApplianceId(command.applianceId) ||
        !shiftApplianceIds(plan).includes(command.applianceId)
      )
        return refused("target_not_found", TEXT.noAppliance);
      const placed =
        command.kind === "rotate"
          ? rotateApplianceWithCollisions(
              plan,
              command.applianceId,
              shiftApplianceIds(plan),
            )
          : command.kind === "angle"
            ? setApplianceRotationWithCollisions(
                plan,
                command.applianceId,
                (command.yawDegrees * Math.PI) / 180,
                shiftApplianceIds(plan),
                false,
              )
            : moveApplianceWithCollisions(
                plan,
                command.applianceId,
                command.xMm / 1000,
                command.zMm / 1000,
                shiftApplianceIds(plan),
              );
      return placed.kind === "blocked"
        ? refused("invalid_edit", TEXT.noRoom[command.kind])
        : ok(undefined);
    }
    case "opening": {
      const opening = findFloorPlanOpening(plan, command.openingId);
      if (opening === null) return refused("target_not_found", TEXT.noOpening);
      const before = floorPlanWorkspace.getHistoryVersion();
      floorPlanWorkspace.setOpeningTarget(opening, command.open ? 1 : 0);
      const progress = floorPlanWorkspace.progress(opening);
      if (command.open ? progress > 0 : progress < 1) return ok(undefined);
      // A blocked opening leaves no history step behind.
      if (floorPlanWorkspace.getHistoryVersion() !== before)
        floorPlanWorkspace.undo();
      return refused("invalid_edit", TEXT.blockedOpening);
    }
    case "select": {
      const target = BAKERY_FLOOR_PLAN_ORDER.find(
        (id) => id === command.floorPlan,
      );
      if (target === undefined)
        return refused("invalid_edit", TEXT.noFloorPlan);
      floorPlanWorkspace.setActivePlan(target);
      return ok(undefined);
    }
    case "interior":
      if (
        command.action.kind === "set_gantry" &&
        plan !== "nihonbashi-duke-scala"
      )
        return refused(
          "invalid_edit",
          "The gantry preview is available only in Duke Scala.",
        );
      applyInterior(command.action);
      return ok(undefined);
    case "reset":
      return resetFloorPlan(command.action);
    default:
      return assertNever(command);
  }
}

export function isFloorPlanSurfaceCommand(
  prepared: PreparedBakerySurfaceCommand,
): prepared is FloorPlanSurfaceCommand {
  switch (prepared.kind) {
    case "equipment_rotation":
    case "equipment_angle":
    case "equipment_move":
    case "opening_toggle":
    case "floor_plan_select":
    case "interior_configure":
    case "floor_plan_reset":
      return true;
    default:
      return false;
  }
}

/**
 * Runs an agent's floor-plan command on the plan that the agent read. The
 * answer is "applied" only after the store changed.
 */
export function runFloorPlanSurfaceCommand(
  prepared: FloorPlanSurfaceCommand,
): RejectedBakerySurfaceCommandResultV1 | null {
  const stale = staleFloorPlan(prepared);
  if (stale !== null) return stale;
  const result = applyFloorPlanCommand(floorPlanCommand(prepared));
  return result.ok
    ? null
    : rejectedCommand(
        prepared.command.kind,
        result.error.code,
        result.error.message,
      );
}

function staleFloorPlan(
  prepared: FloorPlanSurfaceCommand,
): RejectedBakerySurfaceCommandResultV1 | null {
  const layout = shiftLayout();
  if (layout === null)
    return rejectedCommand(
      prepared.command.kind,
      "unsupported_command",
      TEXT.notOpen,
    );
  if (
    prepared.kind === "floor_plan_select" ||
    prepared.kind === "interior_configure"
  )
    return null;
  if (layout.floorPlan !== prepared.floorPlan)
    return rejectedCommand(
      prepared.command.kind,
      "stale_surface",
      TEXT.planChanged,
    );
  switch (prepared.kind) {
    case "equipment_rotation":
      return equipmentRotationRejected(prepared.command, layout);
    case "equipment_angle":
      return equipmentAngleRejected(prepared.command, layout);
    case "equipment_move":
      return equipmentMoveRejected(prepared.command, layout);
    case "opening_toggle":
      return openingToggleRejected(prepared.command, layout);
    case "floor_plan_reset":
      return floorPlanResetRejected(prepared.command, layout);
    default:
      return assertNever(prepared);
  }
}

function floorPlanCommand(prepared: FloorPlanSurfaceCommand): FloorPlanCommand {
  const command = prepared.command;
  switch (command.kind) {
    case "rotate_equipment":
      return { kind: "rotate", applianceId: command.applianceId };
    case "set_equipment_angle":
      return {
        kind: "angle",
        applianceId: command.applianceId,
        yawDegrees: command.yawDegrees,
      };
    case "move_equipment":
      return {
        kind: "move",
        applianceId: command.applianceId,
        xMm: command.xMm,
        zMm: command.zMm,
      };
    case "toggle_opening":
      return {
        kind: "opening",
        openingId: command.openingId,
        open: command.open,
      };
    case "select_floor_plan":
      return { kind: "select", floorPlan: command.floorPlan };
    case "configure_interior":
      return { kind: "interior", action: command.action };
    case "reset_floor_plan":
      return { kind: "reset", action: command.action };
    default:
      return assertNever(command);
  }
}

function applyInterior(action: BakeryStoreInteriorAction): void {
  switch (action.kind) {
    case "apply_preset":
      applyStoreInteriorPreset(action.preset);
      return;
    case "set_floor_material":
      updateStoreInteriorDesign({ floorMaterial: action.floorMaterial });
      return;
    case "set_wall_material":
      updateStoreInteriorDesign({ wallMaterial: action.wallMaterial });
      return;
    case "set_fixture_finish":
      updateStoreInteriorDesign({ fixtureFinish: action.fixtureFinish });
      return;
    case "set_lighting_style":
      updateStoreInteriorDesign({ lightingStyle: action.lightingStyle });
      return;
    case "set_wall_height":
      updateStoreInteriorDesign({ wallHeightMode: action.wallHeightMode });
      return;
    case "set_gantry":
      setGantryVisibility(action.showGantry);
      return;
    case "set_furnishings":
      updateStoreInteriorDesign({ showFurnishings: action.showFurnishings });
      return;
    default:
      assertNever(action);
  }
}

function resetFloorPlan(
  action: BakeryFloorPlanResetAction,
): Result<void, FloorPlanRefusal> {
  switch (action) {
    case "undo":
      return floorPlanWorkspace.undo()
        ? ok(undefined)
        : refused("invalid_edit", TEXT.noUndo);
    case "redo":
      return floorPlanWorkspace.redo()
        ? ok(undefined)
        : refused("invalid_edit", TEXT.noRedo);
    case "reset_appliances": {
      const before = floorPlanWorkspace.getPlacementVersion();
      floorPlanWorkspace.resetPlacements(floorPlanWorkspace.getActivePlan());
      return floorPlanWorkspace.getPlacementVersion() === before
        ? refused("invalid_edit", TEXT.atDefaults)
        : ok(undefined);
    }
    case "reset_initial": {
      const history = floorPlanWorkspace.getHistorySnapshot();
      if (!history.canUndo && !history.canRedo && !history.hasCustomLayout)
        return refused("invalid_edit", TEXT.atInitial);
      floorPlanWorkspace.resetToInitialLayout();
      return ok(undefined);
    }
    default:
      return assertNever(action);
  }
}

function refused(
  code: FloorPlanRefusal["code"],
  message: string,
): Result<void, FloorPlanRefusal> {
  return err({ code, message });
}

// Agent-facing English, as the other surface refusals.
const TEXT = {
  notOpen: "The floor plan is not open.",
  planChanged: "The floor plan changed before the command could run.",
  noAppliance: "That appliance is not in this floor plan.",
  noRoom: {
    rotate:
      "There is not enough room to rotate this appliance. Its position stays unchanged.",
    angle:
      "There is not enough room to rotate this appliance to that angle. Its position stays unchanged.",
    move: "There is not enough room to place this appliance there. Its position stays unchanged.",
  },
  noOpening: "That door or window is not in this floor plan.",
  blockedOpening: "An appliance is blocking that opening.",
  noFloorPlan: "That floor plan is not available.",
  noUndo: "There is no floor plan action to undo.",
  noRedo: "There is no floor plan action to redo.",
  atDefaults: "Appliance placements are already at their room defaults.",
  atInitial: "The floor plan is already at its initial layout.",
} as const;
