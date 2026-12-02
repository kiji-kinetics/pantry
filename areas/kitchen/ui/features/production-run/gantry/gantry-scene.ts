import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import {
  GANTRY_GLB_SHA256,
  type PersistentGantryCell,
} from "@kiji-kinetics/bakery-model/bakery-physics";
import type { GantrySample } from "@kiji-kinetics/production-simulation/recipes/gantry/sample";
import { disposePhysicsObject } from "../../workflow-simulator/spatial/physics-model";
import { SceneHost } from "../scene-host";
import {
  enableSceneShadows as enableShadows,
  studioLights,
} from "../appliance-sample-three";

export type GantryCameraPreset = "overview" | "oven" | "rack" | "overhead";

export type GantrySetup = Readonly<{
  mount: "option-a1" | "option-a2";
  mode: "full-bake-cycle" | "load-oven" | "unload-to-rack";
  fault: "none" | "closed-door" | "blocked-rack" | "lost-grip";
  visualGlbSha256: string;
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

const SQRT1_2 = Math.SQRT1_2;
const AXIS_X = new THREE.Vector3(1, 0, 0);
const AXIS_Y = new THREE.Vector3(0, 1, 0);
const AXIS_Z = new THREE.Vector3(0, 0, 1);
const AXIS_NEG_Z = new THREE.Vector3(0, 0, -1);

const Q_ID = new THREE.Quaternion(0, 0, 0, 1);
const Q_INV_X = new THREE.Quaternion(1, 0, 0, 0); // MuJoCo [0, 1, 0, 0]
const Q_POS_X90 = new THREE.Quaternion(SQRT1_2, 0, 0, SQRT1_2); // MuJoCo [0.70711, 0.70711, 0, 0]
const Q_NEG_X90 = new THREE.Quaternion(-SQRT1_2, 0, 0, SQRT1_2); // MuJoCo [0.70711, -0.70711, 0, 0]
const Q_GRIPPER = new THREE.Quaternion(SQRT1_2, 0, SQRT1_2, 0); // MuJoCo [0, 0.70711, 0, 0.70711]

const OVEN_POS = new THREE.Vector3(0.58, 0.16, 0.85);
const OBSTACLE_BLOCKED_POS = new THREE.Vector3(1.56, 0.02, 1.3145);

const INITIAL_STOW_JOINTS: readonly [
  number,
  number,
  number,
  number,
  number,
  number,
] = [
  (-28 * Math.PI) / 180,
  (-8 * Math.PI) / 180,
  (155 * Math.PI) / 180,
  (40 * Math.PI) / 180,
  (-40 * Math.PI) / 180,
  (130 * Math.PI) / 180,
];

export function setupFromGantryCell(cell: PersistentGantryCell): GantrySetup {
  return {
    mount: cell.station.mount,
    mode: cell.station.mode,
    fault: cell.station.fault,
    visualGlbSha256: cell.visualGlbSha256 || GANTRY_GLB_SHA256,
  };
}

/** Prepared gantry sample at `t = 0 s` before the run starts. */
export function initialGantrySample(cell: PersistentGantryCell): GantrySample {
  const unload = cell.station.mode === "unload-to-rack";
  return {
    step: 0,
    railX: unload ? 0.69 : -0.44,
    joints: INITIAL_STOW_JOINTS,
    clampM: 0.032,
    doorRad: 0,
    fanRad: 0,
    damperRad: 0,
    tray: unload
      ? [0.49, 0.02, 1.1155, 1, 0, 0, 0]
      : [-0.64, -0.26, 0.9255, 1, 0, 0, 0],
    trayTiltDeg: 0,
    traySpeedMS: 0,
    ovenRail2TouchN: unload ? 8.3 : 0,
    rackSlot7Contacts: 0,
    unexpectedArmContacts: 0,
    control: {
      phase: "prepared",
      task: "idle",
      elapsedS: null,
    },
    outcome: null,
  };
}

function stepTransform(
  parentPos: THREE.Vector3,
  parentQuat: THREE.Quaternion,
  localPos: readonly [number, number, number],
  localQuat: THREE.Quaternion,
  hingeAxis: THREE.Vector3 | null,
  hingeAngle: number,
  slideAxis: THREE.Vector3 | null,
  slideDist: number,
  outPos: THREE.Vector3,
  outQuat: THREE.Quaternion,
  tmpVec: THREE.Vector3,
  tmpQuat: THREE.Quaternion,
): void {
  tmpVec.set(localPos[0], localPos[1], localPos[2]).applyQuaternion(parentQuat);
  outPos.copy(parentPos).add(tmpVec);
  outQuat.copy(parentQuat).multiply(localQuat);
  if (hingeAxis !== null && hingeAngle !== 0) {
    tmpQuat.setFromAxisAngle(hingeAxis, hingeAngle);
    outQuat.multiply(tmpQuat);
  }
  if (slideAxis !== null && slideDist !== 0) {
    tmpVec.copy(slideAxis).multiplyScalar(slideDist).applyQuaternion(outQuat);
    outPos.add(tmpVec);
  }
}

export class GantryScene {
  private readonly host: SceneHost;
  private readonly nodes = new Map<string, THREE.Object3D>();
  private optionA1Mount: THREE.Object3D | null = null;
  private optionA2Mount: THREE.Object3D | null = null;
  private obstacleMesh: THREE.Mesh | null = null;
  private root: THREE.Object3D | null = null;
  private latest: GantrySample | null = null;
  private mountOverride: "option-a1" | "option-a2";
  private disposed = false;

  // Scratch vectors/quaternions for zero-GC FK updates.
  private readonly p0 = new THREE.Vector3();
  private readonly q0 = new THREE.Quaternion();
  private readonly p1 = new THREE.Vector3();
  private readonly q1 = new THREE.Quaternion();
  private readonly tmpV = new THREE.Vector3();
  private readonly tmpQ = new THREE.Quaternion();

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

    // Show the physical Rack Slot #7 obstacle during blocked-rack fault checks.
    const world = this.nodes.get("mujoco_world") ?? gltf.scene;
    if (this.setup.fault === "blocked-rack") {
      const geo = new THREE.BoxGeometry(0.36, 0.24, 0.09);
      const mat = new THREE.MeshStandardMaterial({
        color: 0xc83e32,
        roughness: 0.35,
        metalness: 0.2,
      });
      const box = new THREE.Mesh(geo, mat);
      box.position.copy(OBSTACLE_BLOCKED_POS);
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

  private setNode(
    name: string,
    pos: THREE.Vector3,
    quat: THREE.Quaternion,
  ): void {
    const node = this.nodes.get(name);
    if (node === undefined) return;
    node.position.copy(pos);
    node.quaternion.copy(quat);
  }

  private applySample(sample: GantrySample): void {
    const j = sample.joints;

    // 1. Overhead carriage + lift plate + inverted FAIRINO FR10 kinematic chain
    this.p0.set(sample.railX, -0.84, 2.38);
    this.q0.copy(Q_ID);
    this.setNode("gantry_carriage", this.p0, this.q0);
    this.setNode("gantry_lift_plate", this.p0, this.q0);

    // base_link (inverted 180 deg around X)
    stepTransform(
      this.p0,
      this.q0,
      [0, 0, 0],
      Q_INV_X,
      null,
      0,
      null,
      0,
      this.p1,
      this.q1,
      this.tmpV,
      this.tmpQ,
    );
    this.setNode("arm__fairino-fr10__base_link", this.p1, this.q1);

    // shoulder_link (J1)
    stepTransform(
      this.p1,
      this.q1,
      [0, 0, 0],
      Q_ID,
      AXIS_Z,
      j[0],
      null,
      0,
      this.p0,
      this.q0,
      this.tmpV,
      this.tmpQ,
    );
    this.setNode("arm__fairino-fr10__shoulder_link", this.p0, this.q0);

    // upperarm_link (J2)
    stepTransform(
      this.p0,
      this.q0,
      [0, 0, 0.18],
      Q_POS_X90,
      AXIS_Z,
      j[1],
      null,
      0,
      this.p1,
      this.q1,
      this.tmpV,
      this.tmpQ,
    );
    this.setNode("arm__fairino-fr10__upperarm_link", this.p1, this.q1);

    // forearm_link (J3)
    stepTransform(
      this.p1,
      this.q1,
      [-0.7, 0, 0],
      Q_ID,
      AXIS_Z,
      j[2],
      null,
      0,
      this.p0,
      this.q0,
      this.tmpV,
      this.tmpQ,
    );
    this.setNode("arm__fairino-fr10__forearm_link", this.p0, this.q0);

    // wrist1_link (J4)
    stepTransform(
      this.p0,
      this.q0,
      [-0.586, 0, 0],
      Q_ID,
      AXIS_Z,
      j[3],
      null,
      0,
      this.p1,
      this.q1,
      this.tmpV,
      this.tmpQ,
    );
    this.setNode("arm__fairino-fr10__wrist1_link", this.p1, this.q1);

    // wrist2_link (J5)
    stepTransform(
      this.p1,
      this.q1,
      [0, 0, 0.159],
      Q_POS_X90,
      AXIS_Z,
      j[4],
      null,
      0,
      this.p0,
      this.q0,
      this.tmpV,
      this.tmpQ,
    );
    this.setNode("arm__fairino-fr10__wrist2_link", this.p0, this.q0);

    // wrist3_link (J6)
    stepTransform(
      this.p0,
      this.q0,
      [0, 0, 0.114],
      Q_NEG_X90,
      AXIS_Z,
      j[5],
      null,
      0,
      this.p1,
      this.q1,
      this.tmpV,
      this.tmpQ,
    );
    this.setNode("arm__fairino-fr10__wrist3_link", this.p1, this.q1);

    // cell_gripper
    stepTransform(
      this.p1,
      this.q1,
      [0, 0, 0.106],
      Q_GRIPPER,
      null,
      0,
      null,
      0,
      this.p0,
      this.q0,
      this.tmpV,
      this.tmpQ,
    );
    this.setNode("arm__grip__cell_gripper", this.p0, this.q0);

    // cell_upper_jaw (clamp_opening slide Z)
    stepTransform(
      this.p0,
      this.q0,
      [0, 0, 0],
      Q_ID,
      null,
      0,
      AXIS_Z,
      sample.clampM,
      this.p1,
      this.q1,
      this.tmpV,
      this.tmpQ,
    );
    this.setNode("arm__grip__cell_upper_jaw", this.p1, this.q1);

    // 2. Oven door, handle, convection fan, damper
    stepTransform(
      OVEN_POS,
      Q_ID,
      [-0.34, -0.338, 0.316],
      Q_ID,
      AXIS_NEG_Z,
      sample.doorRad,
      null,
      0,
      this.p0,
      this.q0,
      this.tmpV,
      this.tmpQ,
    );
    this.setNode("oven__mbco4_door", this.p0, this.q0);

    stepTransform(
      this.p0,
      this.q0,
      [0.486, -0.012, -0.01],
      Q_ID,
      null,
      0,
      null,
      0,
      this.p1,
      this.q1,
      this.tmpV,
      this.tmpQ,
    );
    this.setNode("oven__mbco4_handle", this.p1, this.q1);

    stepTransform(
      OVEN_POS,
      Q_ID,
      [-0.09, 0.05, 0.315],
      Q_ID,
      AXIS_Y,
      sample.fanRad,
      null,
      0,
      this.p0,
      this.q0,
      this.tmpV,
      this.tmpQ,
    );
    this.setNode("oven__mbco4_fan", this.p0, this.q0);

    stepTransform(
      OVEN_POS,
      Q_ID,
      [-0.075, 0.275, 0.567],
      Q_ID,
      AXIS_X,
      sample.damperRad,
      null,
      0,
      this.p0,
      this.q0,
      this.tmpV,
      this.tmpQ,
    );
    this.setNode("oven__mbco4_damper", this.p0, this.q0);

    // 3. Live MuJoCo freejoint baking tray pose [x, y, z, qw, qx, qy, qz]
    const t = sample.tray;
    this.p0.set(t[0], t[1], t[2]);
    this.q0.set(t[4], t[5], t[6], t[3]).normalize();
    this.setNode("tray__mbco4_tray", this.p0, this.q0);
  }
}
