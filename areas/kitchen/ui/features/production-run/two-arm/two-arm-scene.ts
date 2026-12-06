import * as THREE from "three";
import { isRecord } from "@kiji-kinetics/std";
import type { PersistentTwoArmCell } from "@kiji-kinetics/bakery-model/bakery-physics";
import type {
  Joints6,
  Pose7,
} from "@kiji-kinetics/production-simulation/recipes/station-sample";
import type { TwoArmSample } from "@kiji-kinetics/production-simulation/recipes/two-arm/sample";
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

export type TwoArmCameraPreset = "overview" | "mouth" | "rack" | "overhead";

export type TwoArmSceneSetup = Readonly<{
  mode: "overlapped" | "sequential" | "conflict";
  robotGlbSha256: string;
  ovenGlbSha256: string;
  cobot1Base: Pose7;
  cobot2Base: Pose7;
  ovenPose: Pose7;
  doorAngleRad: number;
  cobot1Init: Joints6;
  cobot2Init: Joints6;
  freshTrayPos: readonly [number, number, number];
  bakedTrayRail2Pos: readonly [number, number, number];
  geometry: readonly SceneGeometryItem[];
}>;

const CAMERA_PRESETS: Readonly<Record<TwoArmCameraPreset, CameraView>> = {
  overview: { position: [1.15, 2.35, 3.65], target: [-0.35, 1.0, 0.55] },
  mouth: { position: [0.35, 1.55, 2.05], target: [-0.45, 1.08, 0.15] },
  rack: { position: [-2.25, 1.75, 2.55], target: [-1.1, 0.95, 0.95] },
  overhead: { position: [-0.3, 4.35, 1.8], target: [-0.3, 0.9, 0.65] },
};

export function initialTwoArmSetup(cell: PersistentTwoArmCell): TwoArmSceneSetup {
  return {
    mode: cell.station.mode,
    robotGlbSha256: cell.robotGlbSha256,
    ovenGlbSha256: cell.ovenGlbSha256,
    cobot1Base: [0.14, -1.08, 0.8, 1, 0, 0, 0],
    cobot2Base: [-0.66, -1.52, 0.8, 0.9238795, 0, 0, -0.3826834],
    ovenPose: [-0.4, 0.14, 0.85, 1, 0, 0, 0],
    doorAngleRad: 1.9,
    cobot1Init: [0, -1.25, 1.85, -0.6, 1.57, 1.57],
    cobot2Init: [0.85, -1.25, 1.85, -0.6, 2.42, 1.57],
    freshTrayPos: [0.64, -0.2, 0.8505],
    bakedTrayRail2Pos: [-0.49, 0.0, 1.1155],
    geometry: [],
  };
}

export function readTwoArmScene(
  cell: PersistentTwoArmCell,
  reply: unknown,
): TwoArmSceneSetup {
  const fallback = initialTwoArmSetup(cell);
  if (!isRecord(reply) || reply.kind !== "scene" || !isRecord(reply.setup))
    return fallback;
  const s = reply.setup;
  const geometry = Array.isArray(s.geometry)
    ? (s.geometry as readonly SceneGeometryItem[])
    : [];
  return {
    mode: cell.station.mode,
    robotGlbSha256: cell.robotGlbSha256,
    ovenGlbSha256: cell.ovenGlbSha256,
    cobot1Base: (Array.isArray(s.cobot1Base)
      ? s.cobot1Base
      : fallback.cobot1Base) as Pose7,
    cobot2Base: (Array.isArray(s.cobot2Base)
      ? s.cobot2Base
      : fallback.cobot2Base) as Pose7,
    ovenPose: (Array.isArray(s.ovenPose)
      ? s.ovenPose
      : fallback.ovenPose) as Pose7,
    doorAngleRad:
      typeof s.doorAngleRad === "number" ? s.doorAngleRad : fallback.doorAngleRad,
    cobot1Init: (Array.isArray(s.cobot1Init)
      ? s.cobot1Init
      : fallback.cobot1Init) as Joints6,
    cobot2Init: (Array.isArray(s.cobot2Init)
      ? s.cobot2Init
      : fallback.cobot2Init) as Joints6,
    freshTrayPos: (Array.isArray(s.freshTrayPos)
      ? s.freshTrayPos
      : fallback.freshTrayPos) as readonly [number, number, number],
    bakedTrayRail2Pos: (Array.isArray(s.bakedTrayRail2Pos)
      ? s.bakedTrayRail2Pos
      : fallback.bakedTrayRail2Pos) as readonly [number, number, number],
    geometry,
  };
}

export function initialTwoArmSample(cell: PersistentTwoArmCell): TwoArmSample {
  const s = initialTwoArmSetup(cell);
  return {
    step: 0,
    cobot1Joints: s.cobot1Init,
    cobot2Joints: s.cobot2Init,
    cobot1ClampM: 0.045,
    cobot2ClampM: 0.045,
    cobot1Tool: [s.freshTrayPos[0], s.freshTrayPos[1], s.freshTrayPos[2] + 0.24, 1, 0, 0, 0],
    cobot1Jaw: [s.freshTrayPos[0], s.freshTrayPos[1], s.freshTrayPos[2] + 0.24, 1, 0, 0, 0],
    cobot2Tool: [-1.38, -1.16, 1.1575, 1, 0, 0, 0],
    cobot2Jaw: [-1.38, -1.16, 1.1575, 1, 0, 0, 0],
    trayFresh: [...s.freshTrayPos, 1, 0, 0, 0],
    trayBaked: [...s.bakedTrayRail2Pos, 1, 0, 0, 0],
    mouthFree: cell.station.mode === "conflict",
    c1InterlockWaitS: 0,
    c2ClearedMouthS: null,
    minArmToArmMm: 500,
    minCobot1ToDoorMm: 500,
    minCobot2ToDoorMm: 500,
    minTrayToTrayMm: 500,
    armToArmContacts: 0,
    trayToTrayContacts: 0,
    doorContacts: 0,
    maxInterArmContactN: 0,
    control: {
      cobot1Phase: "prepared",
      cobot2Phase: "prepared",
      elapsedS: null,
    },
    report: null,
  };
}

type TwoArmParts = Readonly<{
  cobot1: THREE.Group;
  cobot2: THREE.Group;
  oven: THREE.Group;
}>;

export class TwoArmScene extends SpannerStationScene<
  TwoArmSample,
  TwoArmCameraPreset,
  TwoArmParts
> {
  private c1Pivots: readonly RobotPivot[] = [];
  private c2Pivots: readonly RobotPivot[] = [];
  private readonly c1Tool = new THREE.Group();
  private readonly c1Jaw = new THREE.Group();
  private readonly c2Tool = new THREE.Group();
  private readonly c2Jaw = new THREE.Group();
  private readonly trayFresh = new THREE.Group();
  private readonly trayBaked = new THREE.Group();

  constructor(
    container: HTMLDivElement,
    private readonly setup: TwoArmSceneSetup,
  ) {
    super(container, CAMERA_PRESETS, "overview", {
      fov: 38,
      minDistance: 0.8,
      maxDistance: 10.5,
    });
    if (setup.geometry.length > 0) {
      this.worldRoot.add(buildGeometryGroup(setup.geometry, "world"));
      this.c1Tool.add(buildGeometryGroup(setup.geometry, "cobot1_tool"));
      this.c1Jaw.add(buildGeometryGroup(setup.geometry, "cobot1_jaw"));
      this.c2Tool.add(buildGeometryGroup(setup.geometry, "cobot2_tool"));
      this.c2Jaw.add(buildGeometryGroup(setup.geometry, "cobot2_jaw"));
      this.trayFresh.add(buildGeometryGroup(setup.geometry, "tray_fresh"));
      this.trayBaked.add(buildGeometryGroup(setup.geometry, "tray_baked"));
    }
    this.worldRoot.add(
      this.c1Tool,
      this.c1Jaw,
      this.c2Tool,
      this.c2Jaw,
      this.trayFresh,
      this.trayBaked,
    );
    this.host.requestFrame();
  }

  protected async loadParts(signal: AbortSignal): Promise<TwoArmParts> {
    const [cobot1, cobot2, oven] = await Promise.all([
      loadRobotVisual("fairino-fr10", signal),
      loadRobotVisual("fairino-fr10", signal),
      loadMbco4OvenVisual(this.setup.ovenGlbSha256, signal),
    ]);
    return { cobot1, cobot2, oven };
  }

  protected attach(parts: TwoArmParts): void {
    // Blue base ring on cobot-1 (Loader), teal base ring on cobot-2 (Unloader).
    this.c1Pivots = attachArticulatedRobot(
      this.worldRoot,
      parts.cobot1,
      "fairino-fr10",
      this.setup.cobot1Base,
      0x2f6fd6,
    );
    this.c2Pivots = attachArticulatedRobot(
      this.worldRoot,
      parts.cobot2,
      "fairino-fr10",
      this.setup.cobot2Base,
      0x1f997a,
    );
    attachMbco4Oven(
      this.worldRoot,
      parts.oven,
      this.setup.ovenPose,
      this.setup.doorAngleRad,
    );
  }

  protected show(sample: TwoArmSample): void {
    applyRobotJoints(this.c1Pivots, sample.cobot1Joints);
    applyRobotJoints(this.c2Pivots, sample.cobot2Joints);
    setMjPose(this.c1Tool, sample.cobot1Tool);
    setMjPose(this.c1Jaw, sample.cobot1Jaw);
    setMjPose(this.c2Tool, sample.cobot2Tool);
    setMjPose(this.c2Jaw, sample.cobot2Jaw);
    setMjPose(this.trayFresh, sample.trayFresh);
    setMjPose(this.trayBaked, sample.trayBaked);
  }
}
