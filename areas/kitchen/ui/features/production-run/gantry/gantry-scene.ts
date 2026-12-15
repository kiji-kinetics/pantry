import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import {
  GANTRY_GLB_SHA256,
  type PersistentGantryCell,
} from "@kiji-kinetics/bakery-model/bakery-physics";
import type { GantryTrayCount } from "@kiji-kinetics/bakery-model/bakery-cell-definition";
import type { GantrySample } from "@kiji-kinetics/production-simulation/recipes/gantry/sample";
import {
  createStationPostPipeline,
  type StationPostPipeline,
  type VisualQualityTier,
} from "../../scene/bakery-post";
import {
  buildSteamPlumeGroup,
  updateSteamPlumeGroup,
} from "../../scene/oven-visual";
import { StationScene, type StationPlayback } from "../../scene/station-scene";
import { enableSceneShadows as enableShadows } from "../appliance-sample-three";
import { configureStationStage } from "../shared/spanner-station-scene";
import {
  MjcfKinematicsRig,
  type MjcfKinematicsBody,
  type MjcfPose7,
  type MjcfVec3,
} from "../shared/mjcf-kinematics";
import { GantryTelemetryTablet } from "./gantry-telemetry-tablet";
import rawKinematics from "./gantry-kinematics.generated.json";

export type { VisualQualityTier };

export type GantryCameraPreset =
  | "overview"
  | "oven"
  | "rack"
  | "overhead"
  | "gripper"
  | "threshold"
  | "wrist";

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
const DEFAULT_FOV = 36;

// Raw proofed dough -> golden egg-washed Maillard crust palette
const RAW_GOLD_COLOR = new THREE.Color(0xebd29e);
const BAKED_GOLD_COLOR = new THREE.Color(0xc97622);
const RAW_CRUST_COLOR = new THREE.Color(0xdcb878);
const BAKED_CRUST_COLOR = new THREE.Color(0x9a4d14);

const LED_IDLE_COLOR = new THREE.Color(0x24e0c0);
const LED_ACTIVE_COLOR = new THREE.Color(0xf59e0b);
const LED_FAULT_COLOR = new THREE.Color(0xef4444);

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

type StaticCameraPreset = Exclude<GantryCameraPreset, "gripper" | "wrist">;

const CAMERA_PRESETS: Readonly<
  Record<
    StaticCameraPreset,
    Readonly<{
      position: readonly [number, number, number];
      target: readonly [number, number, number];
      fov: number;
    }>
  >
> = {
  overview: {
    position: [-2.15, 2.02, 4.55],
    target: [0.32, 1.48, -0.05],
    fov: DEFAULT_FOV,
  },
  oven: {
    position: [0.52, 1.62, 2.38],
    target: [0.46, 1.24, -0.02],
    fov: DEFAULT_FOV,
  },
  rack: {
    position: [2.65, 1.72, 2.55],
    target: [1.35, 1.28, -0.02],
    fov: DEFAULT_FOV,
  },
  overhead: {
    position: [0.35, 3.95, 2.85],
    target: [0.35, 1.15, -0.05],
    fov: DEFAULT_FOV,
  },
  threshold: {
    position: [0.34, 1.22, 1.28],
    target: [0.49, 1.13, -0.14],
    fov: 28,
  },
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
  const slot = GANTRY_KINEMATICS.coolingSlotPositions[0];
  return [slot[0], slot[1], slot[2] + 0.055];
}

function lerpPose7(a: MjcfPose7, b: MjcfPose7, u: number): MjcfPose7 {
  // Never interpolate across an off-stage park teleport (Y >= 5 m).
  if (a[1] >= 5.0 || b[1] >= 5.0) return b;
  const lerp = THREE.MathUtils.lerp;
  const qa = new THREE.Quaternion(a[4], a[5], a[6], a[3]);
  const qb = new THREE.Quaternion(b[4], b[5], b[6], b[3]);
  qa.slerp(qb, u);
  return [
    lerp(a[0], b[0], u),
    lerp(a[1], b[1], u),
    lerp(a[2], b[2], u),
    qa.w,
    qa.x,
    qa.y,
    qa.z,
  ];
}

function interpolateGantrySample(
  a: GantrySample,
  b: GantrySample,
  u: number,
): GantrySample {
  if (u <= 0) return a;
  if (u >= 1) return b;
  const lerp = THREE.MathUtils.lerp;
  const trays: readonly [MjcfPose7, MjcfPose7, MjcfPose7, MjcfPose7] = [
    lerpPose7(a.trays[0], b.trays[0], u),
    lerpPose7(a.trays[1], b.trays[1], u),
    lerpPose7(a.trays[2], b.trays[2], u),
    lerpPose7(a.trays[3], b.trays[3], u),
  ];
  const wristForceN =
    a.wristForceN !== undefined && b.wristForceN !== undefined
      ? ([
          lerp(a.wristForceN[0], b.wristForceN[0], u),
          lerp(a.wristForceN[1], b.wristForceN[1], u),
          lerp(a.wristForceN[2], b.wristForceN[2], u),
        ] as const)
      : b.wristForceN;
  const wristTorqueNm =
    a.wristTorqueNm !== undefined && b.wristTorqueNm !== undefined
      ? ([
          lerp(a.wristTorqueNm[0], b.wristTorqueNm[0], u),
          lerp(a.wristTorqueNm[1], b.wristTorqueNm[1], u),
          lerp(a.wristTorqueNm[2], b.wristTorqueNm[2], u),
        ] as const)
      : b.wristTorqueNm;
  return {
    ...b,
    railX: lerp(a.railX, b.railX, u),
    joints: [
      lerp(a.joints[0], b.joints[0], u),
      lerp(a.joints[1], b.joints[1], u),
      lerp(a.joints[2], b.joints[2], u),
      lerp(a.joints[3], b.joints[3], u),
      lerp(a.joints[4], b.joints[4], u),
      lerp(a.joints[5], b.joints[5], u),
    ],
    clampM: lerp(a.clampM, b.clampM, u),
    doorRad: lerp(a.doorRad, b.doorRad, u),
    fanRad: lerp(a.fanRad, b.fanRad, u),
    damperRad: lerp(a.damperRad, b.damperRad, u),
    tray: trays[b.activeTrayIndex] ?? trays[0],
    trays,
    trayTiltDeg: lerp(a.trayTiltDeg, b.trayTiltDeg, u),
    traySpeedMS: lerp(a.traySpeedMS, b.traySpeedMS, u),
    ovenRail2TouchN: lerp(a.ovenRail2TouchN, b.ovenRail2TouchN, u),
    ovenRailTouchN: [
      lerp(a.ovenRailTouchN[0], b.ovenRailTouchN[0], u),
      lerp(a.ovenRailTouchN[1], b.ovenRailTouchN[1], u),
      lerp(a.ovenRailTouchN[2], b.ovenRailTouchN[2], u),
      lerp(a.ovenRailTouchN[3], b.ovenRailTouchN[3], u),
    ],
    ...(wristForceN !== undefined ? { wristForceN } : {}),
    ...(wristTorqueNm !== undefined ? { wristTorqueNm } : {}),
    ...(a.peakTorqueRatio !== undefined && b.peakTorqueRatio !== undefined
      ? { peakTorqueRatio: lerp(a.peakTorqueRatio, b.peakTorqueRatio, u) }
      : {}),
  };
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

const PLAYBACK: StationPlayback<GantrySample> = {
  durationMs: 36,
  interpolate: interpolateGantrySample,
  jumps: (shown, samples) => {
    const first = samples[0];
    if (first === undefined) return true;
    return (
      first.step < shown.step ||
      first.step - shown.step > 120 ||
      first.trayCount !== shown.trayCount
    );
  },
};

type GantryParts = Readonly<{ visual: THREE.Group }>;

type TrayPastryBinding = Readonly<{
  goldMaterials: readonly THREE.MeshStandardMaterial[];
  crustMaterials: readonly THREE.MeshStandardMaterial[];
  pastryMeshes: readonly THREE.Object3D[];
}>;

export class GantryScene extends StationScene<
  GantrySample,
  GantryCameraPreset,
  GantryParts
> {
  private readonly nodes = new Map<string, THREE.Object3D>();
  private readonly trayNodes: (THREE.Object3D | null)[] = [
    null,
    null,
    null,
    null,
  ];
  private readonly trayPastries: (TrayPastryBinding | null)[] = [
    null,
    null,
    null,
    null,
  ];
  private readonly dragLinks: THREE.Object3D[] = [];
  private readonly ovenLamps: THREE.MeshStandardMaterial[] = [];
  private readonly ovenReadouts: THREE.MeshStandardMaterial[] = [];
  private readonly rig = new MjcfKinematicsRig(GANTRY_KINEMATICS.bodies);
  private readonly post: StationPostPipeline;
  private readonly ovenLight: THREE.PointLight;
  private readonly valencePrepLight: THREE.PointLight;
  private readonly valenceOvenLight: THREE.PointLight;
  private readonly steamPlume: ReturnType<typeof buildSteamPlumeGroup>;
  private readonly tablet: GantryTelemetryTablet;
  private readonly tmpPos = new THREE.Vector3();
  private readonly tmpQuat = new THREE.Quaternion();
  private readonly tmpForward = new THREE.Vector3();
  private readonly tmpUp = new THREE.Vector3();
  private readonly tmpCamTarget = new THREE.Vector3();
  private readonly tmpCamPos = new THREE.Vector3();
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
  private gripperNode: THREE.Object3D | null = null;
  private statusLedMaterial: THREE.MeshStandardMaterial | null = null;
  private mountOverride: "option-a1" | "option-a2";
  private activeCameraPreset: GantryCameraPreset = "overview";
  private visualTier: VisualQualityTier = "inspection";
  private bakeProgress = 0;
  private hasBaked = false;
  private lastSampleStep = -1;
  private dragBaseY = -0.702;
  private dragBaseZ = 2.572;

  constructor(
    container: HTMLDivElement,
    private readonly setup: GantrySetup,
    initialTier: VisualQualityTier = "inspection",
  ) {
    const camera = new THREE.PerspectiveCamera(DEFAULT_FOV, 16 / 9, 0.03, 40);
    const preset = CAMERA_PRESETS.overview;
    camera.position.set(...preset.position);
    super(
      {
        view: container,
        camera,
        look: {
          exposure: 1.02,
          background: 0xf2efe9,
          environmentIntensity: 0.64,
          environment: "bakery",
        },
        size: { minHeight: 360 },
        draw: () => this.renderWithPost(),
      },
      PLAYBACK,
    );
    this.mountOverride = setup.mount;
    this.visualTier = initialTier;
    this.hasBaked = setup.mode === "unload-to-rack";
    this.bakeProgress = setup.mode === "unload-to-rack" ? 1 : 0;
    this.post = createStationPostPipeline(
      this.host.renderer,
      this.host.scene,
      this.host.camera,
      initialTier,
    );

    configureStationStage(this.host, preset.target, 0.45, 10.5);

    // Practical state-driven lighting matching the bright Tokyo pâtisserie shell
    this.ovenLight = new THREE.PointLight(0xff9436, 0.45, 2.4, 1.7);
    this.ovenLight.name = "gantry_oven_halogen";
    this.ovenLight.position.set(0.49, 1.22, -0.06);
    this.host.scene.add(this.ovenLight);

    this.valencePrepLight = new THREE.PointLight(0xfff7ea, 0.45, 3.2, 1.8);
    this.valencePrepLight.position.set(-0.62, 2.42, 0.52);
    this.host.scene.add(this.valencePrepLight);

    this.valenceOvenLight = new THREE.PointLight(0xfff4e2, 0.42, 3.2, 1.8);
    this.valenceOvenLight.position.set(0.58, 2.42, 0.48);
    this.host.scene.add(this.valenceOvenLight);

    // Subtle rising vapour plume at upper oven mouth (Showcase tier only)
    this.steamPlume = buildSteamPlumeGroup("gantry_oven_steam", 4);
    this.steamPlume.group.position.set(0.49, 1.38, 0.18);
    this.steamPlume.group.userData.excludeFromAo = true;
    for (const wisp of this.steamPlume.wisps) {
      wisp.userData.excludeFromAo = true;
    }
    this.host.scene.add(this.steamPlume.group);

    // Diegetic wall-mounted telemetry tablet on tiled backsplash
    const mountTag =
      setup.mount === "option-a1" ? "OPTION A1 · CEILING" : "OPTION A2 · C-FRAME";
    this.tablet = new GantryTelemetryTablet(mountTag);
    this.host.scene.add(this.tablet.group);

    this.host.requestFrame();
  }

  private renderWithPost(): void {
    this.post.render(this.host.camera);
  }

  getVisualTier(): VisualQualityTier {
    return this.post.getTier();
  }

  setVisualTier(tier: VisualQualityTier): void {
    this.visualTier = tier;
    this.post.setTier(tier);
    this.tablet.setVisible(tier !== "low-gpu");
    if (tier !== "showcase") {
      this.steamPlume.group.visible = false;
    }
    this.host.requestFrame();
  }

  protected async loadParts(): Promise<GantryParts> {
    const url = `/bakery-physics/visuals/${this.setup.visualGlbSha256}.glb`;
    return { visual: (await new GLTFLoader().loadAsync(url)).scene };
  }

  protected attach(parts: GantryParts): void {
    const visual = parts.visual;
    enableShadows(visual);
    this.dragLinks.length = 0;
    this.ovenLamps.length = 0;
    this.ovenReadouts.length = 0;

    visual.traverse((obj) => {
      if (obj.name) this.nodes.set(obj.name, obj);
      if (obj.name.startsWith("gantry_drag_link_")) {
        this.dragLinks.push(obj);
      }
      if (obj instanceof THREE.Mesh) {
        this.upgradeMeshMaterials(obj);
      }
    });
    this.dragLinks.sort((a, b) => a.name.localeCompare(b.name));
    if (this.dragLinks.length > 0) {
      const first = this.dragLinks[0]!;
      this.dragBaseY = first.position.y;
      this.dragBaseZ = first.position.z;
    }

    this.optionA1Mount = this.nodes.get("option_a1_mount") ?? null;
    this.optionA2Mount = this.nodes.get("option_a2_mount") ?? null;
    this.gripperNode = this.nodes.get("arm__grip__cell_gripper") ?? null;

    const statusLed = this.nodes.get("gantry_status_led");
    if (statusLed instanceof THREE.Mesh) {
      const src = statusLed.material;
      if (src instanceof THREE.MeshStandardMaterial) {
        const cloned = src.clone();
        cloned.emissive.copy(LED_IDLE_COLOR);
        cloned.emissiveIntensity = 1.4;
        statusLed.material = cloned;
        this.statusLedMaterial = cloned;
      }
    }

    const world = this.nodes.get("mujoco_world") ?? visual;

    // Clone the primary PBR croissant tray into Trays #2–#4 (zero extra GLB bytes)
    // so multi-tray shifts render all four physical freejoint trays simultaneously.
    const primaryTray = this.nodes.get(TRAY_NODES[0]) ?? null;
    this.trayNodes[0] = primaryTray;
    if (primaryTray !== null) {
      this.trayPastries[0] = this.bindTrayPastries(primaryTray);
      const parent = primaryTray.parent ?? world;
      for (let i = 1; i < TRAY_NODES.length; i++) {
        const clone = primaryTray.clone(true);
        clone.name = TRAY_NODES[i]!;
        clone.visible = false;
        parent.add(clone);
        this.nodes.set(clone.name, clone);
        this.trayNodes[i] = clone;
        this.trayPastries[i] = this.bindTrayPastries(clone);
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
    }

    this.host.scene.add(visual);
    this.applyMount(this.mountOverride);
    this.applyBakeVisuals(this.bakeProgress);
  }

  private upgradeMeshMaterials(mesh: THREE.Mesh): void {
    const mat = mesh.material;
    if (!(mat instanceof THREE.MeshStandardMaterial)) return;
    const name = mat.name;

    // Lightweight Fresnel glazing for the oven door window (zero extra render pass)
    if (
      mat.transparent ||
      mat.opacity < 0.96 ||
      name.includes("glass") ||
      name.includes("window")
    ) {
      const glass = new THREE.MeshPhysicalMaterial({
        color: 0xe6eef4,
        roughness: 0.06,
        metalness: 0.05,
        clearcoat: 1.0,
        clearcoatRoughness: 0.04,
        transparent: true,
        opacity: 0.24,
        depthWrite: false,
      });
      glass.name = name || "oven_glass_fresnel";
      mesh.material = glass;
      mesh.castShadow = false;
      mesh.userData.excludeFromAo = true;
      return;
    }

    if (name.includes("halo_led")) {
      const cloned = mat.clone();
      cloned.emissive.setHex(0xffc96b);
      cloned.emissiveIntensity = 2.0;
      mesh.material = cloned;
      mesh.castShadow = false;
      mesh.userData.excludeFromAo = true;
    } else if (name.includes("chamber_lamp")) {
      const cloned = mat.clone();
      cloned.emissive.setHex(0xffd28a);
      cloned.emissiveIntensity = 1.6;
      mesh.material = cloned;
      this.ovenLamps.push(cloned);
    } else if (
      name.includes("red_display") ||
      name.includes("green_display") ||
      name.includes("amber_indicator")
    ) {
      const cloned = mat.clone();
      cloned.emissive.copy(cloned.color);
      cloned.emissiveIntensity = 1.3;
      mesh.material = cloned;
      this.ovenReadouts.push(cloned);
    }
  }

  private bindTrayPastries(trayRoot: THREE.Object3D): TrayPastryBinding {
    const goldMaterials: THREE.MeshStandardMaterial[] = [];
    const crustMaterials: THREE.MeshStandardMaterial[] = [];
    const pastryMeshes: THREE.Object3D[] = [];
    trayRoot.traverse((node) => {
      if (!(node instanceof THREE.Mesh)) return;
      if (
        !node.name.includes("croissant") &&
        !node.name.includes("pastry")
      ) {
        return;
      }
      pastryMeshes.push(node);
      const src = node.material;
      if (!(src instanceof THREE.MeshStandardMaterial)) return;
      const cloned = src.clone();
      node.material = cloned;
      if (src.name.includes("crust") || node.name.endsWith("_l") || node.name.endsWith("_r")) {
        crustMaterials.push(cloned);
      } else {
        goldMaterials.push(cloned);
      }
    });
    return { goldMaterials, crustMaterials, pastryMeshes };
  }

  private applyBakeVisuals(progress: number): void {
    const u = Math.max(0, Math.min(1, progress));
    const scaleZ = 1.0 + 0.1 * u;
    const goldRough = THREE.MathUtils.lerp(0.62, 0.36, u);
    const crustRough = THREE.MathUtils.lerp(0.66, 0.42, u);
    for (const binding of this.trayPastries) {
      if (binding === null) continue;
      for (const m of binding.goldMaterials) {
        m.color.copy(RAW_GOLD_COLOR).lerp(BAKED_GOLD_COLOR, u);
        m.roughness = goldRough;
      }
      for (const m of binding.crustMaterials) {
        m.color.copy(RAW_CRUST_COLOR).lerp(BAKED_CRUST_COLOR, u);
        m.roughness = crustRough;
      }
      for (const mesh of binding.pastryMeshes) {
        mesh.scale.z = scaleZ;
      }
    }
  }

  private updateDragChain(railX: number): void {
    const count = this.dragLinks.length;
    if (count === 0) return;
    const xAnchor = -1.48;
    const xEnd = Math.max(xAnchor + 0.25, railX + 0.14);
    const loopR = 0.022;
    // Lower stationary span + semicircular rolling turn + upper moving span
    const bendX = 0.5 * (xAnchor + xEnd);
    const lowerLen = Math.max(0.05, bendX - xAnchor);
    const turnLen = Math.PI * loopR;
    const upperLen = Math.max(0.05, xEnd - bendX);
    const totalLen = lowerLen + turnLen + upperLen;

    for (let i = 0; i < count; i += 1) {
      const link = this.dragLinks[i]!;
      const s = (i / Math.max(1, count - 1)) * totalLen;
      if (s <= lowerLen) {
        link.position.set(xAnchor + s, this.dragBaseY, this.dragBaseZ - loopR);
        link.rotation.set(0, 0, 0);
      } else if (s <= lowerLen + turnLen) {
        const theta = ((s - lowerLen) / turnLen) * Math.PI;
        link.position.set(
          bendX + Math.sin(theta) * loopR,
          this.dragBaseY,
          this.dragBaseZ - Math.cos(theta) * loopR,
        );
        link.rotation.set(0, -theta, 0);
      } else {
        const d = s - lowerLen - turnLen;
        link.position.set(
          bendX + d,
          this.dragBaseY,
          this.dragBaseZ + loopR,
        );
        link.rotation.set(0, 0, 0);
      }
    }
  }

  private setCameraFov(fov: number): void {
    if (
      this.host.camera instanceof THREE.PerspectiveCamera &&
      Math.abs(this.host.camera.fov - fov) > 0.05
    ) {
      this.host.camera.fov = fov;
      this.host.camera.updateProjectionMatrix();
    }
  }

  private updateTrackingCamera(immediate: boolean): void {
    if (
      this.activeCameraPreset !== "gripper" &&
      this.activeCameraPreset !== "wrist"
    ) {
      return;
    }
    if (this.gripperNode === null) return;
    this.gripperNode.updateWorldMatrix(true, false);
    this.gripperNode.getWorldPosition(this.tmpPos);
    this.gripperNode.getWorldQuaternion(this.tmpQuat);

    if (this.activeCameraPreset === "gripper") {
      this.setCameraFov(26);
      this.tmpCamTarget.copy(this.tmpPos);
      this.tmpCamPos.set(
        this.tmpPos.x - 0.56,
        this.tmpPos.y + 0.24,
        this.tmpPos.z + 0.88,
      );
      if (immediate) {
        this.host.camera.position.copy(this.tmpCamPos);
        this.host.orbit.target.copy(this.tmpCamTarget);
      } else {
        this.host.camera.position.lerp(this.tmpCamPos, 0.22);
        this.host.orbit.target.lerp(this.tmpCamTarget, 0.26);
      }
      this.host.orbit.update();
      return;
    }

    // Eye-in-hand wrist camera mounted just behind/above the gripper palm
    this.setCameraFov(46);
    this.tmpForward.set(1, 0, 0).applyQuaternion(this.tmpQuat).normalize();
    this.tmpUp.set(0, 0, 1).applyQuaternion(this.tmpQuat).normalize();
    this.tmpCamPos
      .copy(this.tmpPos)
      .addScaledVector(this.tmpForward, -0.05)
      .addScaledVector(this.tmpUp, 0.14);
    this.tmpCamTarget
      .copy(this.tmpPos)
      .addScaledVector(this.tmpForward, 0.42)
      .addScaledVector(this.tmpUp, -0.04);
    if (immediate) {
      this.host.camera.position.copy(this.tmpCamPos);
      this.host.orbit.target.copy(this.tmpCamTarget);
    } else {
      this.host.camera.position.lerp(this.tmpCamPos, 0.35);
      this.host.orbit.target.lerp(this.tmpCamTarget, 0.35);
    }
    this.host.orbit.update();
  }

  setMount(mount: "option-a1" | "option-a2"): void {
    this.mountOverride = mount;
    this.applyMount(mount);
    this.host.requestFrame();
  }

  setCameraPreset(preset: GantryCameraPreset): void {
    this.activeCameraPreset = preset;
    if (preset === "gripper" || preset === "wrist") {
      this.host.stopCameraMove();
      this.updateTrackingCamera(true);
      this.host.requestFrame();
      return;
    }
    const view = CAMERA_PRESETS[preset];
    this.setCameraFov(view.fov);
    this.host.moveCamera(
      new THREE.Vector3(...view.position),
      new THREE.Vector3(...view.target),
      420,
      "cubic",
    );
  }

  private applyMount(mount: "option-a1" | "option-a2"): void {
    if (this.optionA1Mount !== null) {
      this.optionA1Mount.visible = mount === "option-a1";
    }
    if (this.optionA2Mount !== null) {
      this.optionA2Mount.visible = mount === "option-a2";
    }
  }

  protected show(sample: GantrySample, now: number): void {
    if (sample.step < this.lastSampleStep) {
      this.hasBaked = this.setup.mode === "unload-to-rack";
      this.bakeProgress = this.hasBaked ? 1 : 0;
    }
    this.lastSampleStep = sample.step;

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
        node.visible = i < sample.trayCount && pose[1] < 5.0;
      }
    }
    this.rig.evaluate({ scalars: this.scalars, poses: this.poses });
    this.rig.applyTo(this.nodes);
    this.updateDragChain(sample.railX);

    // State-driven oven lighting, bake browning, status LED & telemetry tablet
    const isBaking =
      sample.control.task === "bake-cycle" ||
      sample.control.phase.startsWith("Oven: Baking");
    const isUnload = sample.control.task === "unload-to-rack";
    if (isBaking) {
      this.hasBaked = true;
      this.bakeProgress = Math.min(1, this.bakeProgress + 0.045);
    } else if (isUnload || sample.outcome?.kind === "completed") {
      this.hasBaked = true;
      this.bakeProgress = 1;
    }
    this.applyBakeVisuals(this.bakeProgress);

    const doorOpen = Math.min(1, Math.max(0, sample.doorRad / 1.8));
    if (sample.outcome?.kind === "failed") {
      this.ovenLight.color.setHex(0xff5238);
      this.ovenLight.intensity = 0.65;
    } else if (isBaking) {
      this.ovenLight.color.setHex(0xff8a24);
      this.ovenLight.intensity = 1.35 + doorOpen * 0.65;
    } else {
      this.ovenLight.color.setHex(0xffa44a);
      this.ovenLight.intensity = 0.35 + doorOpen * 1.15;
    }

    const lampIntensity = isBaking ? 2.4 : doorOpen > 0.04 ? 1.8 : 0.6;
    for (const lamp of this.ovenLamps) {
      lamp.emissiveIntensity = lampIntensity;
    }
    const readoutIntensity = sample.control.task === "idle" ? 0.8 : 1.7;
    for (const readout of this.ovenReadouts) {
      readout.emissiveIntensity = readoutIntensity;
    }

    if (this.statusLedMaterial !== null) {
      if (sample.outcome?.kind === "failed") {
        this.statusLedMaterial.emissive.copy(LED_FAULT_COLOR);
        this.statusLedMaterial.emissiveIntensity = 2.2;
      } else if (sample.control.task !== "idle") {
        this.statusLedMaterial.emissive.copy(LED_ACTIVE_COLOR);
        this.statusLedMaterial.emissiveIntensity = 1.8;
      } else {
        this.statusLedMaterial.emissive.copy(LED_IDLE_COLOR);
        this.statusLedMaterial.emissiveIntensity = 1.4;
      }
    }

    this.tablet.update(sample, now);
    this.updateTrackingCamera(false);
  }

  protected override animate(now: number, _playing: boolean): void {
    const sample = this.shown;
    if (sample === null) return;
    const doorOpen = Math.min(1, Math.max(0, sample.doorRad / 1.8));
    const showSteam =
      this.visualTier === "showcase" && this.hasBaked && doorOpen > 0.08;
    updateSteamPlumeGroup(
      this.steamPlume,
      showSteam ? Math.min(1, doorOpen * 1.1) : 0,
      now * 0.001,
      false,
    );
    if (
      this.activeCameraPreset === "gripper" ||
      this.activeCameraPreset === "wrist"
    ) {
      this.updateTrackingCamera(false);
    }
  }

  protected override release(): void {
    this.post.dispose();
    this.tablet.dispose();
  }
}
