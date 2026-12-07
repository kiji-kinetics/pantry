import * as THREE from "three";
import type { PersistentPhysicsMotion } from "@kiji-kinetics/bakery-model/bakery-physics";
import { loadRobotVisual } from "../../scene/robot-visual";
import { StationScene, type StationPlayback } from "../../scene/station-scene";
import { PhysicsModel } from "./physics-model";
import { loadWorkcellVisuals } from "./physics-workcell-visuals";

/** One moment of a recorded operation: its samples and the time from its start. */
export type RecordedCellFrame = Readonly<{
  motion: PersistentPhysicsMotion;
  seconds: number;
}>;

type Parts = Readonly<{
  robot: THREE.Group;
  fixtures: THREE.Group;
  ur5eTooling?: THREE.Group;
}>;

/** A frame replaces the frame before it: the player owns the time. */
const PLAYBACK: StationPlayback<RecordedCellFrame> = {
  durationMs: 1,
  interpolate: null,
};

const CAMERA = {
  position: [2.3, 1.8, 2.1],
  target: [0.9, 0.85, 0],
} as const;

/**
 * One robot cell that plays the recorded samples of an operation (Plan 107,
 * Phase 4: the recording of a server job). It draws the cell from the scene
 * of the recording with the model of the workcell scenes, and it runs no
 * engine: a frame is a time in the samples.
 */
export class RecordedCellScene extends StationScene<
  RecordedCellFrame,
  "cell",
  Parts
> {
  private readonly model: PhysicsModel;
  private motion: PersistentPhysicsMotion;

  constructor(view: HTMLElement, motion: PersistentPhysicsMotion) {
    super(
      {
        view,
        camera: new THREE.PerspectiveCamera(42, 1, 0.01, 100),
        renderer: { antialias: true, alpha: true },
        look: { exposure: 1.1, background: null, environmentIntensity: null },
        attach: "replace",
      },
      PLAYBACK,
    );
    this.motion = motion;
    this.model = new PhysicsModel(motion);
    const key = new THREE.DirectionalLight(0xffffff, 2.2);
    key.position.set(3, 5, 4);
    this.scene.add(
      this.model.root,
      new THREE.HemisphereLight(0xffffff, 0x8a8478, 1.4),
      key,
    );
    this.host.startAt(CAMERA, { minDistance: 0.6, maxDistance: 9 });
  }

  setCameraPreset(): void {
    this.host.moveCameraTo(CAMERA, 420, "smooth");
  }

  /** Where the carrier is now, in the frame of the physics (Z up), in metres. */
  carrierPosition(): readonly [number, number, number] {
    const { x, y, z } = this.model.tray.position;
    return [x, y, z];
  }

  protected async loadParts(signal: AbortSignal): Promise<Parts> {
    const [robot, visuals] = await Promise.all([
      loadRobotVisual(this.motion.request.robot, signal),
      loadWorkcellVisuals(
        { ur5eTooling: this.model.usesUr5eTooling() },
        signal,
      ),
    ]);
    return visuals.ur5eTooling === null
      ? { robot, fixtures: visuals.fixtures }
      : { robot, fixtures: visuals.fixtures, ur5eTooling: visuals.ur5eTooling };
  }

  protected attach(parts: Parts): void {
    this.model.attachRobot(parts.robot);
    this.model.attachWorkcellVisuals({
      fixtures: parts.fixtures,
      ur5eTooling: parts.ur5eTooling ?? null,
    });
  }

  protected show(frame: RecordedCellFrame): void {
    if (frame.motion !== this.motion) {
      // Each operation of one cell has the scene of that cell.
      this.model.setPersistentMotion(frame.motion);
      this.motion = frame.motion;
    }
    this.model.update(frame.seconds);
  }

  protected override release(): void {
    this.model.dispose();
  }
}
