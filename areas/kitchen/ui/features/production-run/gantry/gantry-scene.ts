import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import {
  GANTRY_GLB_SHA256,
  type GantryTrayCount,
  type PersistentGantryCell,
} from "@kiji-kinetics/bakery-model/bakery-physics";
import type { GantrySample } from "@kiji-kinetics/production-simulation/recipes/gantry/sample";
import { disposePhysicsObject } from "../../workflow-simulator/spatial/physics-model";
import { SceneHost } from "../scene-host";
import {
  enableSceneShadows as enableShadows,
  studioLights,
} from "../appliance-sample-three";
import {
  MjcfKinematicsRig,
  type MjcfKinematicsBody,
  type MjcfPose7,
  type MjcfVec3,
} from "../shared/mjcf-kinematics";
import rawKinematics from "./gantry-kinematics.generated.json";

export type GantryCameraPreset = "overview" | "oven" | "rack" | "overhead";

export type GantrySetup = Readonly<{
  mount: "option-a1" | "option-a2";
  mode: "full-bake-cycle" | "load-oven" | "unload-to-rack";
  fault: "none" | "closed-door" | "blocked-rack" | "lost-grip";
  trayCount: GantryTrayCount;
  visualGlbSha256: string;
}>;

const TRAY_NODES = [
  "tray__mbco4_tray",
  "tray2__mbco4_tray",
  "tray3__mbco4_tray",
  "tray4__mbco4_tray",
] as const;
const TRAY_CHANNELS = ["tray", "tray2", "tray3", "tray4"] as const;
const PARKED_POSE: MjcfPose7 = [0, 20, 0.0005, 1, 0, 0, 0];

const GANTRY_KINEMATICS = rawKinematics as unknown as Readonly<{
  schemaVersion: number;
  sourceNativeXmlSha256: string;
  initialStowJoints: readonly [number, number, number, number, number, number];
  prepTrayPos: MjcfVec3;
  ovenRail2Pos: MjcfVec3;
  ovenRailPositions: readonly [MjcfVec3, MjcfVec3, MjcfVec3, MjcfVec3];
  coolingSlotPositions: readonly [MjcfVec3, MjcfVec3, MjcfVec3, MjcfVec3];
  obstacleBlockedPos: MjcfVec3;
  bodies: readonly MjcfKinematicsBody[];
}>;

const CAMERA_PRESETS: Readonly<
  Record<
    GantryCameraPreset,
    Readonly<{
      position: readonly [number, number, number];
      target: readonly [number, number, number];
    }>
  >
> = {
  overview: { position: [-2.15, 2.02, 4.55], target: [0.32, 1.48, -0.05] },
  oven: { position: [0.52, 1.62, 2.38], target: [0.46, 1.24, -0.02] },
  rack: { position: [2.65, 1.72, 2.55], target: [1.35, 1.28, -0.02] },
  overhead: { position: [0.35, 3.95, 2.85], target: [0.35, 1.15, -0.05] },
};

export function setupFromGantryCell(cell: PersistentGantryCell): GantrySetup {
  return {
    mount: cell.station.mount,
    mode: cell.station.mode,
    fault: cell.station.fault,
    trayCount: cell.station.trayCount,
    visualGlbSha256: cell.visualGlbSha256 || GANTRY_GLB_SHA256,
  };
}

function poseAt(pos: MjcfVec3): MjcfPose7 {
  return [pos[0], pos[1], pos[2], 1, 0, 0, 0];
}

function blockedRackPosition(trayCount: GantryTrayCount): MjcfVec3 {
  if (trayCount === 1) return GANTRY_KINEMATICS.obstacleBlockedPos;
  // Multi-tray shifts place onto Cooling Rack Slot #5 first (index 0).
  const slot = GANTRY_KINEMATICS.coolingSlotPositions[0];
  return [slot[0], slot[1], slot[2] + 0.055];
}

/** Prepared gantry sample at `t = 0 s` before the run starts. */
export function initialGantrySample(cell: PersistentGantryCell): GantrySample {
  const unload = cell.station.mode === "unload-to-rack";
  const count = cell.station.trayCount;
  const trays: [MjcfPose7, MjcfPose7, MjcfPose7, MjcfPose7] = [
    PARKED_POSE,
    PARKED_POSE,
    PARKED_POSE,
    PARKED_POSE,
  ];
  const ovenRailTouchN: [number, number, number, number] = [0, 0, 0, 0];
  if (unload) {
    if (count === 1) {
      trays[0] = poseAt(GANTRY_KINEMATICS.ovenRail2Pos);
      ovenRailTouchN[1] = 8.3;
    } else {
      for (let i = 0; i < count; i++) {
        trays[i] = poseAt(GANTRY_KINEMATICS.ovenRailPositions[i]!);
        ovenRailTouchN[i] = 8.3;
      }
    }
  } else {
    trays[0] = poseAt(GANTRY_KINEMATICS.prepTrayPos);
  }
  return {
    step: 0,
    railX: unload ? 0.69 : -0.44,
    joints: GANTRY_KINEMATICS.initialStowJoints,
    clampM: 0.032,
    doorRad: 0,
    fanRad: 0,
    damperRad: 0,
    tray: trays[0],
    trays,
    trayCount: count,
    activeTrayIndex: unload ? count - 1 : 0,
    trayTiltDeg: 0,
    traySpeedMS: 0,
    ovenRail2TouchN: ovenRailTouchN[1],
    ovenRailTouchN,
    rackSlot7Contacts: 0,
    rackSlotContacts: [0, 0, 0, 0],
    unexpectedArmContacts: 0,
    control: {
      phase: "prepared",
      task: "idle",
      elapsedS: null,
    },
    outcome: null,
  };
}

export class GantryScene {
  private readonly host: SceneHost;
  private readonly nodes = new Map<string, THREE.Object3D>();
  private readonly trayNodes: (THREE.Object3D | null)[] = [
    null,
    null,
    null,
    null,
  ];
  private readonly rig = new MjcfKinematicsRig(GANTRY_KINEMATICS.bodies);
  private readonly scalars: Record<string, number> = {
    railX: 0,
    j1: 0,
    j2: 0,
    j3: 0,
    j4: 0,
    j5: 0,
    j6: 0,
    clampM: 0,
    doorRad: 0,
    fanRad: 0,
    damperRad: 0,
  };
  private readonly poses: Record<string, MjcfPose7> = {
    tray: PARKED_POSE,
    tray2: PARKED_POSE,
    tray3: PARKED_POSE,
    tray4: PARKED_POSE,
  };
  private optionA1Mount: THREE.Object3D | null = null;
  private optionA2Mount: THREE.Object3D | null = null;
  private obstacleMesh: THREE.Mesh | null = null;
  private root: THREE.Object3D | null = null;
  private latest: GantrySample | null = null;
  private mountOverride: "option-a1" | "option-a2";
  private disposed = false;

  constructor(
    container: HTMLDivElement,
    private readonly setup: GantrySetup,
  ) {
    this.mountOverride = setup.mount;
    const camera = new THREE.PerspectiveCamera(36, 16 / 9, 0.05, 40);
    const preset = CAMERA_PRESETS.overview;
    camera.position.set(...preset.position);

    this.host = new SceneHost({
      view: container,
      camera,
      look: {
        exposure: 1.04,
        background: 0xf4f1ec,
        environmentIntensity: 0.72,
      },
      size: { minHeight: 360 },
    });
    this.host.orbit.target.set(...preset.target);
    this.host.orbit.minDistance = 0.9;
    this.host.orbit.maxDistance = 10.5;
    this.host.orbit.maxPolarAngle = Math.PI * 0.49;
    this.host.orbit.update();

    const [hemi, keyLight, rimLight] = studioLights({
      hemi: 1.1,
      keyIntensity: 1.9,
      keyAt: [-1.8, 4.4, 3.6],
      shadow: [0.5, 14],
      shadowExtent: [3.2, 3.2],
      rimIntensity: 0.7,
      rimAt: [2.8, 3.0, -2.0],
    });
    this.host.scene.add(hemi, keyLight, rimLight);
    this.host.requestFrame();
  }

  async load(): Promise<void> {
    const loader = new GLTFLoader();
    const url = `/bakery-physics/visuals/${this.setup.visualGlbSha256}.glb`;
    const gltf = await loader.loadAsync(url);
    if (this.disposed) {
      disposePhysicsObject(gltf.scene);
      return;
    }

    enableShadows(gltf.scene);
    gltf.scene.traverse((obj) => {
      if (obj.name) this.nodes.set(obj.name, obj);
    });
    this.optionA1Mount = this.nodes.get("option_a1_mount") ?? null;
    this.optionA2Mount = this.nodes.get("option_a2_mount") ?? null;

    const world = this.nodes.get("mujoco_world") ?? gltf.scene;

    // Clone the primary PBR croissant tray into Trays #2–#4 (zero extra GLB bytes)
    // so multi-tray shifts render all four physical freejoint trays simultaneously.
    const primaryTray = this.nodes.get(TRAY_NODES[0]) ?? null;
    this.trayNodes[0] = primaryTray;
    if (primaryTray !== null) {
      const parent = primaryTray.parent ?? world;
      for (let i = 1; i < TRAY_NODES.length; i++) {
        const clone = primaryTray.clone(true);
        clone.name = TRAY_NODES[i]!;
        clone.visible = false;
        parent.add(clone);
        this.nodes.set(clone.name, clone);
        this.trayNodes[i] = clone;
      }
    }

    // In multi-tray shifts, clear decorative pans on Cooling Rack Slots #6 and #8
    // so live physical baked trays settle visibly on open Slots #5–#8.
    if (this.setup.trayCount > 1) {
      for (const [name, obj] of this.nodes) {
        if (
          name === "rack_pan_6" ||
          name === "rack_pan_8" ||
          name.startsWith("rack_6_croissant_")
        ) {
          obj.visible = false;
        }
      }
    }

    // Show the physical rack obstacle during blocked-rack fault checks.
    if (this.setup.fault === "blocked-rack") {
      const geo = new THREE.BoxGeometry(0.36, 0.24, 0.09);
      const mat = new THREE.MeshStandardMaterial({
        color: 0xc83e32,
        roughness: 0.35,
        metalness: 0.2,
      });
      const box = new THREE.Mesh(geo, mat);
      box.position.set(...blockedRackPosition(this.setup.trayCount));
      box.castShadow = true;
      box.receiveShadow = true;
      world.add(box);
      this.obstacleMesh = box;
    }

    this.root = gltf.scene;
    this.host.scene.add(gltf.scene);
    this.applyMount(this.mountOverride);
    if (this.latest !== null) this.applySample(this.latest);
    this.host.requestFrame();
  }

  setMount(mount: "option-a1" | "option-a2"): void {
    this.mountOverride = mount;
    this.applyMount(mount);
    this.host.requestFrame();
  }

  setFrame(sample: GantrySample): void {
    this.latest = sample;
    if (this.root !== null) {
      this.applySample(sample);
      this.host.requestFrame();
    }
  }

  setSamples(samples: readonly GantrySample[]): void {
    const last = samples.at(-1);
    if (last !== undefined) this.setFrame(last);
  }

  setCameraPreset(preset: GantryCameraPreset): void {
    const view = CAMERA_PRESETS[preset];
    this.host.moveCamera(
      new THREE.Vector3(...view.position),
      new THREE.Vector3(...view.target),
      420,
      "cubic",
    );
  }

  dispose(): void {
    this.disposed = true;
    if (this.obstacleMesh !== null) {
      this.obstacleMesh.geometry.dispose();
      (this.obstacleMesh.material as THREE.Material).dispose();
      this.obstacleMesh = null;
    }
    this.host.dispose();
  }

  private applyMount(mount: "option-a1" | "option-a2"): void {
    if (this.optionA1Mount !== null) {
      this.optionA1Mount.visible = mount === "option-a1";
    }
    if (this.optionA2Mount !== null) {
      this.optionA2Mount.visible = mount === "option-a2";
    }
  }

  private applySample(sample: GantrySample): void {
    const j = sample.joints;
    this.scalars.railX = sample.railX;
    this.scalars.j1 = j[0];
    this.scalars.j2 = j[1];
    this.scalars.j3 = j[2];
    this.scalars.j4 = j[3];
    this.scalars.j5 = j[4];
    this.scalars.j6 = j[5];
    this.scalars.clampM = sample.clampM;
    this.scalars.doorRad = sample.doorRad;
    this.scalars.fanRad = sample.fanRad;
    this.scalars.damperRad = sample.damperRad;
    for (let i = 0; i < TRAY_CHANNELS.length; i++) {
      const pose = sample.trays[i] ?? PARKED_POSE;
      this.poses[TRAY_CHANNELS[i]!] = pose;
      const node = this.trayNodes[i];
      if (node !== null && node !== undefined) {
        // Hide trays beyond trayCount or still parked off-stage at Y = +20 m.
        node.visible = i < sample.trayCount && pose[1] < 5.0;
      }
    }
    this.rig.evaluate({ scalars: this.scalars, poses: this.poses });
    this.rig.applyTo(this.nodes);
  }
}
