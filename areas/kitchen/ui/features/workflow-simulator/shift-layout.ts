import { floorPlanWorkspace } from "./floor-plan-workspace";
import type {
  BakerySurfaceEquipment,
  BakerySurfaceOpening,
  BakerySurfaceShiftLayout,
} from "@kiji-kinetics/bakery-model/bakery-surface";
import {
  BAKERY_FLOOR_PLANS,
  type BakeryFloorPlanId,
} from "@kiji-kinetics/production-simulation/floor/bakery-room";
import {
  doorOpening,
  FUJII_FRIDGES,
  isDoorOpen,
  openingId,
  windowOpening,
} from "@kiji-kinetics/production-simulation/floor/openings";
import {
  applianceFootprint,
  shiftApplianceIds,
  type ApplianceId,
} from "@kiji-kinetics/production-simulation/floor/appliance-catalogue";
import { getStoreInteriorDesign } from "./store-interior-design";

// The appliances, openings, interior palette and undo history on the open floor
// plan, for the agent's context of the shift page.
export function shiftFloorPlanLayout(): BakerySurfaceShiftLayout {
  const floorPlan = floorPlanWorkspace.getActivePlan();
  const history = floorPlanWorkspace.getHistorySnapshot();
  return {
    floorPlan,
    equipment: shiftApplianceIds(floorPlan).flatMap(
      shiftEquipment.bind(null, floorPlan),
    ),
    openings: shiftOpenings(floorPlan),
    interior: getStoreInteriorDesign(),
    history: {
      canUndo: history.canUndo,
      canRedo: history.canRedo,
      hasCustomLayout: history.hasCustomLayout,
      undoLabel: history.undoLabel,
      redoLabel: history.redoLabel,
    },
  };
}

function shiftEquipment(
  floorPlan: BakeryFloorPlanId,
  id: ApplianceId,
): BakerySurfaceEquipment[] {
  const footprint = applianceFootprint(floorPlan, id);
  const pose = floorPlanWorkspace.getPose(floorPlan, id);
  return [
    {
      id,
      label: footprint.label,
      rotationDegrees: yawDegrees(pose.rotY),
      xMm: Math.round(pose.x * 1000),
      zMm: Math.round(pose.z * 1000),
    },
  ];
}

function shiftOpenings(floorPlan: BakeryFloorPlanId): BakerySurfaceOpening[] {
  const spec = BAKERY_FLOOR_PLANS[floorPlan];
  const openings: BakerySurfaceOpening[] = [];
  for (const door of spec.doors) {
    const opening = doorOpening(floorPlan, door);
    const progress = Number(floorPlanWorkspace.progress(opening).toFixed(3));
    openings.push({
      id: openingId(opening),
      label: door.label,
      kind: "door",
      open: isDoorOpen(progress),
      progress,
    });
  }
  for (const window of spec.windows) {
    const opening = windowOpening(floorPlan, window);
    const progress = Number(floorPlanWorkspace.progress(opening).toFixed(3));
    openings.push({
      id: openingId(opening),
      label: window.label,
      kind: "window",
      open: isDoorOpen(progress),
      progress,
    });
  }
  for (const fridge of FUJII_FRIDGES) {
    if (fridge.planId !== floorPlan) continue;
    const progress = floorPlanWorkspace.progress(fridge);
    openings.push({
      id: openingId(fridge),
      label: fridge.label,
      kind: "door",
      open: isDoorOpen(progress),
      progress,
    });
  }
  return openings;
}

function yawDegrees(radians: number): number {
  const degrees = Math.round((radians * 180) / Math.PI);
  const normalized = ((((degrees + 180) % 360) + 360) % 360) - 180;
  return normalized === -180 ? 180 : normalized;
}
