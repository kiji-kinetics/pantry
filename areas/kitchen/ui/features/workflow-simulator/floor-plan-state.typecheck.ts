import type {
  ApplianceId,
  AppliancePose,
} from "@kiji-kinetics/production-simulation/floor/appliance-catalogue";
import type { ResolvedApplianceMove } from "@kiji-kinetics/production-simulation/floor/collisions";
import type { FloorPlanOpening } from "@kiji-kinetics/production-simulation/floor/openings";
import type { SceneGesture } from "./scene";
import type { Variant } from "@kiji-kinetics/type-utils";

/** Compile-only checks for invalid identities and mixed domain branches. */
export function floorPlanTypeChecks(
  pose: AppliancePose,
  door: Variant<FloorPlanOpening, "door">,
  window: Variant<FloorPlanOpening, "window">,
  move: Variant<SceneGesture, "move">,
  raw: string,
): void {
  // @ts-expect-error Raw UI identities must pass the catalogue guard.
  const identity: ApplianceId = raw;
  // @ts-expect-error Failure cannot carry success-only collision diagnostics.
  const blocked: ResolvedApplianceMove = {
    kind: "blocked",
    pose,
    reason: "no-clearance",
    contactedBoundary: true,
  };
  // @ts-expect-error A broad spread must not combine door and window branches.
  const opening: FloorPlanOpening = { ...door, window: window.window };
  // @ts-expect-error A completed gesture cannot retain drag fields through a spread.
  const idle: SceneGesture = { ...move, kind: "idle" };
  // @ts-expect-error A broad assertion does not establish a valid move result.
  const asserted: ResolvedApplianceMove = {} as {
    kind: string;
    pose: AppliancePose;
  };
  // @ts-expect-error A sliding fridge front cannot have a swing arc.
  const slider: FloorPlanOpening = {
    ...door,
    kind: "slider",
    planId: "mukojima-fujii-102",
    station: "stage",
    label: "Wall fridge",
  };
  const bin = {
    kind: "ice-bin",
    label: "Ice machine bin",
    planId: "nihonbashi-duke-scala",
  } as const;
  // @ts-expect-error The fixed ice bin cannot take a sliding fridge station.
  const mixedBin: FloorPlanOpening = { ...bin, station: "stage" };
  void [identity, blocked, opening, idle, asserted, slider, mixedBin];
}
