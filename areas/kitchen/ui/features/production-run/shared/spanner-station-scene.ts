import * as THREE from "three";
import {
  ROBOTS,
  type RobotModel,
} from "@kiji-kinetics/bakery-model/bakery-robots";
import type { Pose7 } from "@kiji-kinetics/production-simulation/recipes/station-sample";
import { disposeObject } from "../../scene/dispose";
import { loadVisual } from "../../scene/asset-loader";
import { takeOvenTray } from "../../scene/oven-visual";
import { StationScene, type StationPlayback } from "../../scene/station-scene";
import { enableSceneShadows, studioLights } from "../appliance-sample-three";
import mbco4OvenUrl from "../../../../../../assets/bakery-mujoco/maruzen-mbco-4me/maruzen-mbco-4me.glb?url";

export type CameraView = Readonly<{
  position: readonly [number, number, number];
  target: readonly [number, number, number];
}>;

const LATEST_SAMPLE_PLAYBACK: StationPlayback<never> = {
  durationMs: 1,
  interpolate: null,
  jumps: () => true,
};

/** Configures orbit bounds and three-point studio lights for a station canvas. */
export function configureStationStage(
  host: Readonly<{
    orbit: {
      target: THREE.Vector3;
      minDistance: number;
      maxDistance: number;
      maxPolarAngle: number;
      update(): void;
    };
    scene: THREE.Scene;
  }>,
  target: readonly [number, number, number],
  minDistance: number,
  maxDistance: number,
): void {
  host.orbit.target.set(...target);
  host.orbit.minDistance = minDistance;
  host.orbit.maxDistance = maxDistance;
  host.orbit.maxPolarAngle = Math.PI * 0.49;
  host.orbit.update();

  const [hemi, keyLight, rimLight] = studioLights({
    hemi: 1.1,
    keyIntensity: 1.9,
    keyAt: [-1.8, 4.4, 3.6],
    shadow: [0.5, 14],
    shadowExtent: [3.2, 3.2],
    rimIntensity: 0.7,
    rimAt: [2.8, 3.0, -2.0],
  });
  host.scene.add(hemi, keyLight, rimLight);
}

/** Shared Z-up studio scene base for spanner-oven station views (two-arm, loose-tin). */
export abstract class SpannerStationScene<
  Sample,
  Preset extends string,
  Parts extends Readonly<Record<string, THREE.Object3D>>,
> extends StationScene<Sample, Preset, Parts> {
  protected readonly worldRoot: THREE.Group;

  constructor(
    container: HTMLDivElement,
    private readonly presets: Readonly<Record<Preset, CameraView>>,
    initialPreset: Preset,
    options: Readonly<{
      fov: number;
      environment?: "room" | "bakery";
      draw?: () => void;
      minDistance: number;
      maxDistance: number;
    }>,
  ) {
    const view = presets[initialPreset];
    const camera = new THREE.PerspectiveCamera(options.fov, 16 / 9, 0.05, 40);
    camera.position.set(...view.position);
    super(
      {
        view: container,
        camera,
        look: {
          exposure: 1.04,
          background: 0xf4f1ec,
          environmentIntensity: 0.72,
          environment: options.environment ?? "room",
        },
        size: { minHeight: 360 },
        draw: options.draw,
      },
      LATEST_SAMPLE_PLAYBACK as StationPlayback<Sample>,
    );
    configureStationStage(
      this.host,
      view.target,
      options.minDistance,
      options.maxDistance,
    );
    this.worldRoot = createPhysicsWorldRoot(this.host.scene);
  }

  setCameraPreset(preset: Preset): void {
    const view = this.presets[preset];
    this.host.moveCamera(
      new THREE.Vector3(...view.position),
      new THREE.Vector3(...view.target),
      420,
      "cubic",
    );
  }
}

export type RobotPivot = Readonly<{
  object: THREE.Object3D;
  axis: THREE.Vector3;
}>;

export type SceneGeometryItem = Readonly<{
  name: string;
  body: string;
  shape: "box" | "cylinder" | "capsule";
  size: readonly [number, number, number];
  pose: Pose7;
  rgba: readonly [number, number, number, number];
}>;

/** Applies a MuJoCo XYZ + WXYZ pose to a Three.js object inside a Z-up root. */
export function setMjPose(object: THREE.Object3D, pose: Pose7): void {
  object.position.set(pose[0], pose[1], pose[2]);
  object.quaternion.set(pose[4], pose[5], pose[6], pose[3]);
}

/** Creates a Z-up root group inside a Three.js Y-up scene plus a studio floor. */
function createPhysicsWorldRoot(scene: THREE.Scene): THREE.Group {
  const root = new THREE.Group();
  root.rotation.x = -Math.PI / 2;
  scene.add(root);

  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(9, 9),
    new THREE.MeshStandardMaterial({
      color: 0xe6e1d8,
      roughness: 0.92,
      metalness: 0.02,
    }),
  );
  floor.receiveShadow = true;
  floor.position.z = -0.001;
  root.add(floor);
  return root;
}

/** Attaches a loaded robot GLB inside a Z-up base group and returns its 6 pivots. */
export function attachArticulatedRobot(
  parent: THREE.Group,
  visual: THREE.Group,
  robot: RobotModel,
  basePose: Pose7,
  accentColor?: number,
): readonly RobotPivot[] {
  const mount = new THREE.Group();
  setMjPose(mount, basePose);
  const pivots: RobotPivot[] = [];
  for (const joint of ROBOTS[robot].joints) {
    const object = visual.getObjectByName(joint.node);
    if (object === undefined)
      throw new Error(`Robot visual ${robot} missing joint ${joint.node}.`);
    pivots.push({ object, axis: new THREE.Vector3(...joint.axis) });
  }
  enableSceneShadows(visual);
  if (accentColor !== undefined) {
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(0.14, 0.014, 10, 28),
      new THREE.MeshStandardMaterial({
        color: accentColor,
        roughness: 0.4,
        metalness: 0.25,
      }),
    );
    ring.position.z = 0.015;
    mount.add(ring);
  }
  visual.rotation.x = Math.PI / 2;
  mount.add(visual);
  parent.add(mount);
  return pivots;
}

/** Applies 6 joint angles (radians) to a bound robot pivot list. */
export function applyRobotJoints(
  pivots: readonly RobotPivot[],
  joints: readonly [number, number, number, number, number, number],
): void {
  for (let i = 0; i < pivots.length && i < 6; i += 1) {
    const pivot = pivots[i];
    const angle = joints[i];
    if (pivot !== undefined && angle !== undefined) {
      pivot.object.setRotationFromAxisAngle(pivot.axis, angle);
    }
  }
}

/** Loads and attaches the Maruzen MBCO-4ME oven GLB with its open door angle. */
export async function loadMbco4OvenVisual(
  ovenGlbSha256: string,
  signal: AbortSignal,
): Promise<THREE.Group> {
  return loadVisual(mbco4OvenUrl, ovenGlbSha256, signal);
}

export function attachMbco4Oven(
  parent: THREE.Group,
  visual: THREE.Group,
  ovenPose: Pose7,
  doorAngleRad: number,
): void {
  const holder = new THREE.Group();
  setMjPose(holder, ovenPose);
  const door =
    visual.getObjectByName("mbco4_door") ?? visual.getObjectByName("mbco_door");
  if (door !== undefined) door.rotation.y = -doorAngleRad;
  takeOvenTray(visual)?.traverse(disposeObject);
  enableSceneShadows(visual);
  visual.rotation.x = Math.PI / 2;
  holder.add(visual);
  parent.add(holder);
}

function geometryMaterial(item: SceneGeometryItem): THREE.MeshStandardMaterial {
  const name = item.name;
  if (name.includes("cold_contents")) {
    return new THREE.MeshStandardMaterial({
      color: new THREE.Color().setRGB(item.rgba[0], item.rgba[1], item.rgba[2]),
      metalness: 0.04,
      roughness: 0.72,
    });
  }
  if (name.includes("pad_col")) {
    return new THREE.MeshStandardMaterial({
      color: 0x23717b,
      metalness: 0.08,
      roughness: 0.8,
    });
  }
  if (name.includes("beam_col")) {
    return new THREE.MeshStandardMaterial({
      color: 0x2b313a,
      metalness: 0.55,
      roughness: 0.38,
    });
  }
  if (name.includes("mbco4_tray_")) {
    return new THREE.MeshStandardMaterial({
      color: 0xc8cfd4,
      metalness: 0.78,
      roughness: 0.3,
    });
  }
  if (name.includes("table_top") || name.includes("plate")) {
    return new THREE.MeshStandardMaterial({
      color: 0xb8c0c6,
      metalness: 0.72,
      roughness: 0.34,
    });
  }
  return new THREE.MeshStandardMaterial({
    color: 0x9aa4ac,
    metalness: 0.65,
    roughness: 0.38,
  });
}

/** Builds a Three.js group from MuJoCo setup geometry records for one body key. */
export function buildGeometryGroup(
  items: readonly SceneGeometryItem[],
  bodyKey: string,
  filter?: (item: SceneGeometryItem) => boolean,
): THREE.Group {
  const group = new THREE.Group();
  group.name = `${bodyKey}_group`;
  for (const item of items) {
    if (item.body !== bodyKey) continue;
    if (filter !== undefined && !filter(item)) continue;
    let geom: THREE.BufferGeometry;
    if (item.shape === "box") {
      geom = new THREE.BoxGeometry(
        item.size[0] * 2,
        item.size[1] * 2,
        item.size[2] * 2,
      );
    } else if (item.shape === "capsule") {
      geom = new THREE.CapsuleGeometry(item.size[0], item.size[1] * 2, 8, 16);
      geom.rotateX(Math.PI / 2);
    } else {
      geom = new THREE.CylinderGeometry(
        item.size[0],
        item.size[0],
        item.size[1] * 2,
        24,
      );
      geom.rotateX(Math.PI / 2);
    }
    const mesh = new THREE.Mesh(geom, geometryMaterial(item));
    mesh.name = `${item.name}_visual`;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    setMjPose(mesh, item.pose);
    group.add(mesh);
  }
  return group;
}
