import type { PersistentPhysicsScene } from "@kiji-kinetics/bakery-model/bakery-physics";
import type { OvenLiveFrame } from "@kiji-kinetics/production-simulation/runs/oven-live-physics";
import type {
  OvenRecordings,
  RecordingArchive,
} from "@kiji-kinetics/production-simulation/runs/oven-recordings";
import type { OvenSave } from "@kiji-kinetics/production-simulation/runs/oven-run-file";

type PickupRecovery = import("./overhead/run").Frame["recovery"];
type TrayThermal = NonNullable<import("./overhead/run").Frame["thermal"]>;
declare const deckOnly: Pick<TrayThermal, "deckC" | "rackC">;
// @ts-expect-error A heated frame needs both the rim temperatures and free bend.
export const missingWarp: TrayThermal = { ...deckOnly };
declare const uncycled: Omit<TrayThermal, "setTwist" | "setBend">;
// @ts-expect-error An unloaded shape requires both permanent angles at each end.
export const missingColdTwist: TrayThermal = { ...uncycled, setBend: [0, 0] };
declare const temperatures: Omit<TrayThermal, "freeBend">;
// @ts-expect-error The panel angles at both hinges belong to each thermal sample.
export const oneHinge: TrayThermal = { ...temperatures, freeBend: [0] };
declare const rawRecovery: unknown;
declare const measuredCorrection: { shiftMm: [number, number] };
// @ts-expect-error An open gripper has not measured a correction yet.
export const earlyShift: PickupRecovery = {
  ...measuredCorrection,
  kind: "opening",
};
// @ts-expect-error A confirmed retry needs a measured two-axis correction.
export const missingShift: PickupRecovery = { kind: "recovered" };
// @ts-expect-error An alignment cannot use a correction without fresh observations.
export const unobservedShift: PickupRecovery = {
  ...measuredCorrection,
  kind: "aligning",
};
// @ts-expect-error A raw solver response must pass the frame parser first.
export const rawRetry: PickupRecovery = rawRecovery;

declare const idle: Extract<OvenLiveFrame, { purpose: "idle" }>;
declare const idleWithoutContacts: Omit<typeof idle, "contacts">;
// @ts-expect-error Every idle frame declares recorded or unavailable contact coverage.
export const missingIdleContacts: OvenLiveFrame = idleWithoutContacts;
declare const handoff: Extract<
  OvenLiveFrame,
  { purpose: "admission" | "removal" }
>;
// @ts-expect-error Idle poses have no operation identity.
export const idleWithTask: OvenLiveFrame = { ...idle, task: "invented" };
// @ts-expect-error Handoff endpoints cannot become one continuous motion.
export const continuousHandoff: OvenLiveFrame = {
  ...handoff,
  motion: idle.motion,
};
// @ts-expect-error An operation needs a real task and attempt-relative clock.
export const idleAsOperation: OvenLiveFrame = { ...idle, purpose: "operation" };

declare const reader: OvenRecordings;
declare const save: OvenSave;
declare const archive: RecordingArchive;
declare const scene: PersistentPhysicsScene;
declare const rawSave: unknown;
declare const rawScene: unknown;
// @ts-expect-error A recording query requires an admitted saved document.
void reader.latest(rawSave, scene, 0);
// @ts-expect-error Scene identity must pass the retained-scene boundary parser.
void reader.operation(archive, rawScene, "batch-A#0/oven-load");
// @ts-expect-error A recording query cannot omit its committed-time bound.
void reader.latest(archive, scene);

// @ts-expect-error Artifact access is required at the storage boundary.
export const missingArtifactReader: RecordingArchive = {
  document: save.document,
};

declare const espressoCell: import("@kiji-kinetics/bakery-model/bakery-physics").PersistentEspressoCell;
// @ts-expect-error An espresso fixture cannot acquire robot configuration through a spread.
export const espressoWithRobot: import("@kiji-kinetics/bakery-model/bakery-physics").PersistentCell =
  { ...espressoCell, robot: "fairino-fr10" };
