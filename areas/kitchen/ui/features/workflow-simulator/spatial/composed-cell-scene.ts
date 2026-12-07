import * as THREE from "three";
import { WORKCELL_PARTS } from "@kiji-kinetics/bakery-model/bakery-component-packs";
import type {
  PhysicsGeometry,
  PhysicsPose,
  PhysicsSample,
} from "@kiji-kinetics/bakery-model/bakery-physics";
import {
  composePose,
  relativePose,
  yawQuat,
} from "@kiji-kinetics/bakery-model/bakery-pose";
import {
  ROBOT_IDS,
  type RobotModel,
} from "@kiji-kinetics/bakery-model/bakery-robots";
import {
  workcellPresentation,
  type WorkcellLayout,
} from "@kiji-kinetics/bakery-model/bakery-workcell-layout";
import { loadRobotVisual } from "../../scene/robot-visual";
import { StationScene, type StationPlayback } from "../../scene/station-scene";
import {
  mountRobotVisual,
  samplePhysics,
  setPhysicsPose,
  turnRobotJoints,
  type RobotPivot,
} from "./physics-model";
import { buildSpannerGroup } from "./physics-spanner-visuals";
import type { RecordedCellFrame } from "./recorded-cell-scene";

type Parts = Readonly<{ robot: THREE.Group }>;

/** A frame replaces the frame before it: the player owns the time. */
const PLAYBACK: StationPlayback<RecordedCellFrame> = {
  durationMs: 1,
  interpolate: null,
};

/** A carrier below the floor is parked: its slot holds no carrier now. */
const PARKED_BELOW_M = -1;

const DOOR_PARTS: ReadonlySet<string> = new Set(
  WORKCELL_PARTS.door.map((part) => part.name),
);

/** The robot that a layout names by its pack, as the display models know it. */
function robotOf(layout: WorkcellLayout): RobotModel {
  const slug = layout.robot.pack.id.slice("robot/".length);
  const robot = ROBOT_IDS.find((id) => id === slug);
  if (robot === undefined)
    throw new Error("The workcell layout names a robot with no display model.");
  return robot;
}

/** The parts of a presentation, as the solids that the scene draws. */
function solids(
  parts: NonNullable<ReturnType<typeof workcellPresentation>>["geometry"],
): readonly PhysicsGeometry[] {
  const drawn: PhysicsGeometry[] = [];
  for (const part of parts) {
    const { body, shape } = part;
    if (
      (body !== "world" &&
        body !== "tool" &&
        body !== "jaw" &&
        body !== "tray") ||
      (shape !== "box" && shape !== "cylinder" && shape !== "capsule")
    )
      throw new Error(`The workcell part ${part.name} has no drawing.`);
    drawn.push({ ...part, body, shape });
  }
  return drawn;
}

/**
 * One workcell that the engine composes at runtime (Plan 107, Phase 5). The
 * scene places each fixed part from the layout, with `workcellPresentation`:
 * the rule that gives the poses of the MuJoCo bodies. So a part of the scene
 * and its body in the engine have one pose. Before a recording exists the
 * cell rests: the first carrier is on the table. A frame of a recording
 * moves the arm, the gripper, each carrier and the door. It runs no engine.
 */
export class ComposedCellScene extends StationScene<
  RecordedCellFrame,
  "cell",
  Parts
> {
  /** Only this root converts Z-up physics into Three.js Y-up. */
  private readonly root = new THREE.Group();
  private readonly robot = new THREE.Group();
  private readonly tool: THREE.Group;
  private readonly jaw: THREE.Group;
  private readonly door: THREE.Group | null;
  private readonly carriers: readonly THREE.Group[];
  private readonly robotModel: RobotModel;
  private readonly oven: PhysicsPose | null;
  private readonly camera: Readonly<{
    position: readonly [number, number, number];
    target: readonly [number, number, number];
  }>;
  private pivots: RobotPivot[] = [];
  private handled = 0;

  constructor(view: HTMLElement, layout: WorkcellLayout, ingredientMassKg = 1) {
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
    const presentation = workcellPresentation(layout, ingredientMassKg);
    if (presentation === null)
      throw new Error("A pour-over layout has no transfer scene.");
    this.robotModel = robotOf(layout);
    const parts = solids(presentation.geometry);
    const group = (name: string, keep: (part: PhysicsGeometry) => boolean) =>
      buildSpannerGroup(parts, keep, name, setPhysicsPose, true);

    this.root.rotation.x = -Math.PI / 2;
    setPhysicsPose(this.robot, presentation.robotBase);
    this.tool = group("composed_tool", (part) => part.body === "tool");
    this.jaw = group("composed_jaw", (part) => part.body === "jaw");
    // The gripper has a pose only in a sample of a recording.
    this.tool.visible = false;
    this.jaw.visible = false;
    this.root.add(
      this.robot,
      this.tool,
      this.jaw,
      group(
        "composed_fixed",
        (part) => part.body === "world" && !DOOR_PARTS.has(part.name),
      ),
    );

    this.oven =
      presentation.fixture.kind === "rack" ? null : presentation.fixture.pose;
    if (presentation.fixture.kind === "rack") this.door = null;
    else {
      // The parts of the door have their poses in the frame of its hinge.
      this.door = buildSpannerGroup(
        solids(WORKCELL_PARTS.door),
        () => true,
        "composed_door",
        setPhysicsPose,
        true,
      );
      this.root.add(this.door);
      this.turnDoor(presentation.fixture.doorAngle);
    }

    const carriers = [];
    const table = presentation.sites.table;
    for (let slot = 0; slot < (layout.carrierSlots ?? 0); slot++) {
      const carrier = group(
        `composed_carrier_${slot + 1}`,
        (part) => part.body === "tray",
      );
      // At rest the first carrier is on the table; each other slot is parked.
      if (slot === 0 && table !== undefined) setPhysicsPose(carrier, table);
      else carrier.visible = false;
      carriers.push(carrier);
      this.root.add(carrier);
    }
    this.carriers = carriers;

    const key = new THREE.DirectionalLight(0xffffff, 2.2);
    key.position.set(3, 5, 4);
    this.scene.add(
      this.root,
      new THREE.HemisphereLight(0xffffff, 0x8a8478, 1.4),
      key,
    );
    this.root.updateMatrixWorld(true);
    this.camera = this.frameOf(layout);
    this.host.startAt(this.camera, { minDistance: 0.6, maxDistance: 12 });
  }

  setCameraPreset(): void {
    this.host.moveCameraTo(this.camera, 420, "smooth");
  }

  /**
   * The pose of a part as the scene draws it, in the frame of the physics
   * (Z up, metres; the quaternion is w, x, y, z). A part is a solid by its
   * name, `carrier/<slot>`, `tool`, `jaw`, `door` or `robot`. Null for no such part
   * and for a part that the scene does not show now.
   */
  partPose(name: string): PhysicsPose | null {
    const object = this.partOf(name);
    if (object === null) return null;
    for (
      let current: THREE.Object3D | null = object;
      current !== null && current !== this.root;
      current = current.parent
    )
      if (!current.visible) return null;
    this.root.updateMatrixWorld(true);
    const local = new THREE.Matrix4()
      .copy(this.root.matrixWorld)
      .invert()
      .multiply(object.matrixWorld);
    const position = new THREE.Vector3();
    const rotation = new THREE.Quaternion();
    local.decompose(position, rotation, new THREE.Vector3());
    return [
      position.x,
      position.y,
      position.z,
      rotation.w,
      rotation.x,
      rotation.y,
      rotation.z,
    ];
  }

  /** The angle of the oven door as the scene draws it, in radians. */
  doorAngle(): number | null {
    const pose = this.door === null ? null : this.partPose("door");
    if (pose === null || this.oven === null) return null;
    const turn = relativePose(this.oven, pose);
    // The hinge turns the door by −angle about the oven's z axis. A rotation
    // has two quaternions, q and −q: the one with a positive w gives the angle.
    const sign = turn[3] < 0 ? -1 : 1;
    return -2 * Math.atan2(sign * turn[6], sign * turn[3]);
  }

  /** Where the carrier of the operation is now, in the frame of the physics. */
  carrierPosition(): readonly [number, number, number] {
    const pose = this.partPose(`carrier/${this.handled + 1}`);
    return pose === null ? [0, 0, 0] : [pose[0], pose[1], pose[2]];
  }

  protected async loadParts(signal: AbortSignal): Promise<Parts> {
    return { robot: await loadRobotVisual(this.robotModel, signal) };
  }

  protected attach(parts: Parts): void {
    this.pivots = mountRobotVisual(this.robot, parts.robot, this.robotModel);
  }

  protected show(frame: RecordedCellFrame): void {
    const sample = samplePhysics(frame.motion, frame.seconds);
    turnRobotJoints(this.pivots, sample.joints);
    this.tool.visible = true;
    this.jaw.visible = true;
    setPhysicsPose(this.tool, sample.tool);
    setPhysicsPose(this.jaw, sample.jaw);
    this.placeCarriers(sample);
    if (sample.door !== undefined) this.turnDoor(sample.door);
    this.root.updateMatrixWorld(true);
  }

  private placeCarriers(sample: PhysicsSample): void {
    const poses = sample.carriers ?? [sample.tray];
    for (const [slot, carrier] of this.carriers.entries()) {
      const pose = poses[slot];
      carrier.visible = pose !== undefined && pose[2] > PARKED_BELOW_M;
      if (pose !== undefined) setPhysicsPose(carrier, pose);
    }
    // `tray` is the carrier that the operation handles.
    const handled = poses.findIndex((pose) =>
      pose.every((value, index) => value === sample.tray[index]),
    );
    if (handled >= 0) this.handled = handled;
  }

  /** The door turns about the oven's −z axis, at its hinge. */
  private turnDoor(angle: number): void {
    if (this.door === null || this.oven === null) return;
    setPhysicsPose(
      this.door,
      composePose(this.oven, [...WORKCELL_PARTS.doorHinge, ...yawQuat(-angle)]),
    );
  }

  private partOf(name: string): THREE.Object3D | null {
    if (name === "robot") return this.robot;
    if (name === "tool") return this.tool;
    if (name === "jaw") return this.jaw;
    if (name === "door") return this.door;
    if (name.startsWith("carrier/"))
      return this.carriers[Number(name.slice("carrier/".length)) - 1] ?? null;
    return this.root.getObjectByName(`${name}_visual`) ?? null;
  }

  /** A camera that sees the robot, the table, the rack and the oven. */
  private frameOf(layout: WorkcellLayout) {
    const points = [
      layout.robot.base,
      layout.table?.position,
      layout.rack?.position,
      layout.oven?.position,
      ...(layout.obstacles ?? []).map(
        (obstacle) => [obstacle.center[0], obstacle.center[1]] as const,
      ),
    ].filter((point) => point !== undefined);
    const xs = points.map((point) => point[0]);
    const ys = points.map((point) => point[1]);
    const centreX = (Math.min(...xs) + Math.max(...xs)) / 2;
    const centreY = (Math.min(...ys) + Math.max(...ys)) / 2;
    const reach = Math.max(
      1.4,
      Math.max(...xs) - Math.min(...xs),
      Math.max(...ys) - Math.min(...ys),
    );
    // Physics (x, y, z) is Three.js (x, z, −y).
    return {
      position: [centreX + reach * 1.1, 2.2, -centreY + reach * 1.6],
      target: [centreX, 0.7, -centreY],
    } as const;
  }
}
