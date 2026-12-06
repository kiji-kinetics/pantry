import * as THREE from "three";
import { isRecord } from "@kiji-kinetics/std";
import type { PersistentLooseTinCell } from "@kiji-kinetics/bakery-model/bakery-physics";
import type { LooseTinSample } from "@kiji-kinetics/production-simulation/recipes/loose-tin/sample";
import type { Pose7 } from "@kiji-kinetics/production-simulation/recipes/station-sample";
import { loadRobotVisual } from "../../scene/robot-visual";
import {
  SpannerStationScene,
  applyRobotJoints,
  attachArticulatedRobot,
  attachMbco4Oven,
  buildGeometryGroup,
  loadMbco4OvenVisual,
  setMjPose,
  type CameraView,
  type RobotPivot,
  type SceneGeometryItem,
} from "../shared/spanner-station-scene";

export type LooseTinCameraPreset = "overview" | "tray" | "oven" | "overhead";

export type LooseTinSceneSetup = Readonly<{
  robot: PersistentLooseTinCell["robot"];
  regime: "financier" | "tall-mould";
  tinFriction: number;
  speedScale: number;
  ovenGlbSha256: string;
  robotBase: Pose7;
  ovenPose: Pose7;
  doorAngleRad: number;
  geometry: readonly SceneGeometryItem[];
}>;

const CAMERA_PRESETS: Readonly<Record<LooseTinCameraPreset, CameraView>> = {
  overview: { position: [1.35, 1.95, 2.55], target: [0.05, 1.0, 0.25] },
  tray: { position: [0.55, 1.42, 1.12], target: [0.35, 0.9, 0.15] },
  oven: { position: [0.35, 1.48, 1.85], target: [-0.45, 1.08, 0.05] },
  overhead: { position: [0.05, 3.55, 1.25], target: [0.05, 0.9, 0.2] },
};

const ZERO_POSE: Pose7 = [0, 0, 0, 1, 0, 0, 0];

export function initialLooseTinSetup(
  cell: PersistentLooseTinCell,
): LooseTinSceneSetup {
  return {
    robot: cell.robot,
    regime: cell.station.regime,
    tinFriction: cell.station.tinFriction,
    speedScale: cell.station.speedScale,
    ovenGlbSha256: cell.ovenGlbSha256,
    robotBase: [0.02, -0.92, 0.8, 1, 0, 0, 0],
    ovenPose: [-0.4, 0.14, 0.85, 1, 0, 0, 0],
    doorAngleRad: 1.9,
    geometry: [],
  };
}

export function readLooseTinScene(
  cell: PersistentLooseTinCell,
  reply: unknown,
): LooseTinSceneSetup {
  const fallback = initialLooseTinSetup(cell);
  if (!isRecord(reply) || reply.kind !== "scene" || !isRecord(reply.setup))
    return fallback;
  const s = reply.setup;
  const fixture = isRecord(s.fixture) ? s.fixture : null;
  const geometry = Array.isArray(s.geometry)
    ? (s.geometry as readonly SceneGeometryItem[])
    : [];
  return {
    robot: cell.robot,
    regime: cell.station.regime,
    tinFriction: cell.station.tinFriction,
    speedScale: cell.station.speedScale,
    ovenGlbSha256: cell.ovenGlbSha256,
    robotBase: (Array.isArray(s.robotBase)
      ? s.robotBase
      : fallback.robotBase) as Pose7,
    ovenPose: (fixture !== null && Array.isArray(fixture.pose)
      ? fixture.pose
      : fallback.ovenPose) as Pose7,
    doorAngleRad:
      fixture !== null && typeof fixture.doorAngle === "number"
        ? fixture.doorAngle
        : fallback.doorAngleRad,
    geometry,
  };
}

export function initialLooseTinSample(): LooseTinSample {
  return {
    step: 0,
    joints: [0, -1.25, 1.85, -0.6, 1.57, 1.57],
    clampM: 0.045,
    tool: ZERO_POSE,
    jaw: ZERO_POSE,
    tray: [0.44, -0.1, 0.8505, 1, 0, 0, 0],
    tins: [
      ZERO_POSE,
      ZERO_POSE,
      ZERO_POSE,
      ZERO_POSE,
      ZERO_POSE,
      ZERO_POSE,
      ZERO_POSE,
      ZERO_POSE,
    ],
    maxTinSlipMm: 0,
    finalMaxSlipMm: 0,
    maxTinTiltDeg: 0,
    maxTrayTiltDeg: 0,
    maxTrayAccelMps2: 0,
    rimImpactSteps: 0,
    tippedCount: 0,
    ejectedCount: 0,
    trayPlacedErrMm: 0,
    safeCarry: true,
    control: { phase: "prepared", elapsedS: null },
    report: null,
  };
}

type LooseTinParts = Readonly<{
  robot: THREE.Group;
  oven: THREE.Group;
}>;

export class LooseTinScene extends SpannerStationScene<
  LooseTinSample,
  LooseTinCameraPreset,
  LooseTinParts
> {
  private pivots: readonly RobotPivot[] = [];
  private readonly tool = new THREE.Group();
  private readonly jaw = new THREE.Group();
  private readonly tray = new THREE.Group();
  private readonly tinMeshes: THREE.Mesh[] = [];

  constructor(
    container: HTMLDivElement,
    private readonly setup: LooseTinSceneSetup,
  ) {
    super(container, CAMERA_PRESETS, "overview", {
      fov: 36,
      minDistance: 0.45,
      maxDistance: 9.0,
    });
    if (setup.geometry.length > 0) {
      this.worldRoot.add(
        buildGeometryGroup(
          setup.geometry,
          "world",
          (item) => !item.name.startsWith("mbco4_"),
        ),
      );
      this.tool.add(buildGeometryGroup(setup.geometry, "tool"));
      this.jaw.add(buildGeometryGroup(setup.geometry, "jaw"));
      this.tray.add(
        buildGeometryGroup(
          setup.geometry,
          "tray",
          (item) => item.name !== "cold_contents",
        ),
      );
    }

    const isTall = setup.regime === "tall-mould";
    for (let i = 0; i < 8; i += 1) {
      let geom: THREE.BufferGeometry;
      if (isTall) {
        geom = new THREE.CylinderGeometry(0.018, 0.018, 0.048, 20);
        geom.rotateX(Math.PI / 2);
      } else {
        geom = new THREE.BoxGeometry(0.076, 0.048, 0.022);
      }
      const shade = i % 2 === 0 ? 1.0 : 0.9;
      const color = isTall
        ? new THREE.Color(0.58 * shade, 0.28 * shade, 0.14 * shade)
        : new THREE.Color(0.84 * shade, 0.54 * shade, 0.18 * shade);
      const mesh = new THREE.Mesh(
        geom,
        new THREE.MeshStandardMaterial({
          color,
          roughness: 0.42,
          metalness: 0.32,
        }),
      );
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      this.tinMeshes.push(mesh);
      this.worldRoot.add(mesh);
    }

    this.worldRoot.add(this.tool, this.jaw, this.tray);
    this.host.requestFrame();
  }

  protected async loadParts(signal: AbortSignal): Promise<LooseTinParts> {
    const [robot, oven] = await Promise.all([
      loadRobotVisual(this.setup.robot, signal),
      loadMbco4OvenVisual(this.setup.ovenGlbSha256, signal),
    ]);
    return { robot, oven };
  }

  protected attach(parts: LooseTinParts): void {
    this.pivots = attachArticulatedRobot(
      this.worldRoot,
      parts.robot,
      this.setup.robot,
      this.setup.robotBase,
    );
    attachMbco4Oven(
      this.worldRoot,
      parts.oven,
      this.setup.ovenPose,
      this.setup.doorAngleRad,
    );
  }

  protected show(sample: LooseTinSample): void {
    applyRobotJoints(this.pivots, sample.joints);
    setMjPose(this.tool, sample.tool);
    setMjPose(this.jaw, sample.jaw);
    setMjPose(this.tray, sample.tray);
    for (let i = 0; i < this.tinMeshes.length; i += 1) {
      const mesh = this.tinMeshes[i];
      const pose = sample.tins[i];
      if (mesh !== undefined && pose !== undefined) {
        setMjPose(mesh, pose);
      }
    }
  }
}
