import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { StationScene, type StationPlayback } from "../../scene/station-scene";
import { loadRobotVisual } from "../../scene/robot-visual";
import ohausScaleUrl from "../../../../../../assets/bakery-mujoco/ohaus-ranger-3000/ohaus-r31pe6.glb?url";
import coolingRackUrl from "../models/cooling-rack-16.glb?url";
import washSinkUrl from "../models/wash-sink.glb?url";
import {
  GINGER_TEA_GEOMETRY,
  type GingerTeaCobotSample,
  type GingerTeaHobModel,
} from "@kiji-kinetics/production-simulation/recipes/ginger-tea/model";
import {
  addWorkcellBench,
  addWorkcellLights,
  enableSceneShadows as enableShadows,
  inductionCoilGlow,
  inductionHobUrl,
  lerpVec3,
  ScalePan,
} from "../appliance-sample-three";
import {
  buildWorkcellGripper,
  fr10PoseArm,
  lerpCobot,
  mountFr10Visual,
  openFr10Fingers,
  reachFr10Pose,
  type Fr10Pivot,
} from "../shared/cobot-rig";

export type GingerTeaCameraPreset =
  "station" | "pan-staging" | "hob-straining" | "sink-service";

type Vec3 = readonly [number, number, number];

const CAMERA_PRESETS: Readonly<
  Record<
    GingerTeaCameraPreset,
    Readonly<{
      position: Vec3;
      target: Vec3;
    }>
  >
> = {
  station: {
    position: [0.02, 0.94, 1.58],
    target: [0.02, 0.16, 0.22],
  },
  "pan-staging": {
    position: [-0.24, 0.68, 1.02],
    target: [-0.14, 0.14, 0.24],
  },
  "hob-straining": {
    position: [0.34, 0.62, 0.88],
    target: [0.34, 0.16, 0.22],
  },
  "sink-service": {
    position: [0.04, 0.72, 1.24],
    target: [0.0, 0.12, 0.28],
  },
};

const ROBOT_BASE_ZUP: Vec3 = GINGER_TEA_GEOMETRY.robotBaseZUp;
const ARM = fr10PoseArm(ROBOT_BASE_ZUP, 0.082);

function interpolateSample(
  a: GingerTeaCobotSample,
  b: GingerTeaCobotSample,
  u: number,
): GingerTeaCobotSample {
  if (u <= 0) return a;
  if (u >= 1) return b;
  const lerp = THREE.MathUtils.lerp;
  const lv3 = (v1: Vec3, v2: Vec3): Vec3 => lerpVec3(v1, v2, u);
  return {
    ...b,
    timeS: lerp(a.timeS, b.timeS, u),
    panStaging: {
      ...b.panStaging,
      trayPosZUp: lv3(a.panStaging.trayPosZUp, b.panStaging.trayPosZUp),
      panBPosZUp: lv3(a.panStaging.panBPosZUp, b.panStaging.panBPosZUp),
      panBTiltRad: lerp(a.panStaging.panBTiltRad, b.panStaging.panBTiltRad, u),
    },
    scale: {
      ...b.scale,
      displayedG: lerp(a.scale.displayedG, b.scale.displayedG, u),
      panDeflectionM: lerp(a.scale.panDeflectionM, b.scale.panDeflectionM, u),
      gingerG: lerp(a.scale.gingerG, b.scale.gingerG, u),
      teaG: lerp(a.scale.teaG, b.scale.teaG, u),
      sugarG: lerp(a.scale.sugarG, b.scale.sugarG, u),
      weighBowlPosZUp: lv3(a.scale.weighBowlPosZUp, b.scale.weighBowlPosZUp),
      weighBowlTiltRad: lerp(
        a.scale.weighBowlTiltRad,
        b.scale.weighBowlTiltRad,
        u,
      ),
    },
    hobStation: {
      ...b.hobStation,
      panAPosZUp: lv3(a.hobStation.panAPosZUp, b.hobStation.panAPosZUp),
      panATiltRad: lerp(a.hobStation.panATiltRad, b.hobStation.panATiltRad, u),
      panAMassG: lerp(a.hobStation.panAMassG, b.hobStation.panAMassG, u),
      panATempC: lerp(a.hobStation.panATempC, b.hobStation.panATempC, u),
      evaporatedG: lerp(a.hobStation.evaporatedG, b.hobStation.evaporatedG, u),
    },
    straining: {
      ...b.straining,
      strainerPosZUp: lv3(
        a.straining.strainerPosZUp,
        b.straining.strainerPosZUp,
      ),
      retainedSolidsG: lerp(
        a.straining.retainedSolidsG,
        b.straining.retainedSolidsG,
        u,
      ),
      strainedMassG: lerp(
        a.straining.strainedMassG,
        b.straining.strainedMassG,
        u,
      ),
    },
    finishing: {
      ...b.finishing,
      milkAddedG: lerp(a.finishing.milkAddedG, b.finishing.milkAddedG, u),
      sugarAddedG: lerp(a.finishing.sugarAddedG, b.finishing.sugarAddedG, u),
      panBMassG: lerp(a.finishing.panBMassG, b.finishing.panBMassG, u),
      panBTempC: lerp(a.finishing.panBTempC, b.finishing.panBTempC, u),
      servedMassG: lerp(a.finishing.servedMassG, b.finishing.servedMassG, u),
    },
    cobot: lerpCobot(a.cobot, b.cobot, u),
  };
}

const PLAYBACK: StationPlayback<GingerTeaCobotSample> = {
  durationMs: 55,
  interpolate: interpolateSample,
};

type GingerTeaParts = Readonly<{
  hob: THREE.Group;
  scale: THREE.Group;
  rack: THREE.Group;
  sink: THREE.Group;
  robot: THREE.Group;
}>;

export class GingerTeaScene extends StationScene<
  GingerTeaCobotSample,
  GingerTeaCameraPreset,
  GingerTeaParts
> {
  private readonly zUpRoot = new THREE.Group();
  private readonly robot = new THREE.Group();
  private readonly gripper = new THREE.Group();
  private readonly leftFinger = new THREE.Mesh();
  private readonly rightFinger = new THREE.Mesh();
  private pivots: readonly Fr10Pivot[] = [];

  private readonly scalePan = new ScalePan();

  // Dynamic process visuals
  private readonly sinkWaterStream: THREE.Mesh<
    THREE.CylinderGeometry,
    THREE.MeshStandardMaterial
  >;
  private readonly coilGlowMesh: THREE.Mesh<
    THREE.RingGeometry,
    THREE.MeshBasicMaterial
  >;
  private readonly weighBowlGroup = new THREE.Group();
  private readonly weighBowlContents: THREE.Mesh<
    THREE.CylinderGeometry,
    THREE.MeshStandardMaterial
  >;
  private readonly panAGroup = new THREE.Group();
  private readonly panALidGroup = new THREE.Group();
  private readonly panALiquidMesh: THREE.Mesh<
    THREE.CylinderGeometry,
    THREE.MeshStandardMaterial
  >;
  private readonly panInsertTrayGroup = new THREE.Group();
  private readonly panBGroup = new THREE.Group();
  private readonly panBLiquidMesh: THREE.Mesh<
    THREE.CylinderGeometry,
    THREE.MeshStandardMaterial
  >;
  private readonly strainerGroup = new THREE.Group();
  private readonly strainerSolidsMesh: THREE.Mesh<
    THREE.SphereGeometry,
    THREE.MeshStandardMaterial
  >;
  private readonly strainPourStream: THREE.Mesh<
    THREE.CylinderGeometry,
    THREE.MeshStandardMaterial
  >;
  private readonly servicePourStream: THREE.Mesh<
    THREE.CylinderGeometry,
    THREE.MeshStandardMaterial
  >;
  private readonly cupALiquidMesh: THREE.Mesh<
    THREE.CylinderGeometry,
    THREE.MeshStandardMaterial
  >;
  private readonly cupBLiquidMesh: THREE.Mesh<
    THREE.CylinderGeometry,
    THREE.MeshStandardMaterial
  >;

  constructor(
    view: HTMLElement,
    private readonly hobModel: GingerTeaHobModel,
  ) {
    const camera = new THREE.PerspectiveCamera(34, 1, 0.04, 18);
    super(
      {
        view,
        camera,
        renderer: { antialias: true, powerPreference: "high-performance" },
        look: {
          exposure: 1.12,
          background: 0x161412,
          environmentIntensity: null,
          outputColorSpace: THREE.SRGBColorSpace,
        },
        attach: "replace",
        size: { style: false },
      },
      PLAYBACK,
    );

    this.host.startAt(CAMERA_PRESETS.station, {
      minDistance: 0.3,
      maxDistance: 3.4,
    });

    addWorkcellLights(this.scene, 1.15);
    // Stainless bench starts flush at X = -0.36 right beside wash-sink (X = [-0.96, -0.36])
    addWorkcellBench(this.scene, {
      width: 1.22,
      x: 0.25,
      floor: 4.6,
      robotBase: ROBOT_BASE_ZUP,
    });

    const stainlessMat = new THREE.MeshStandardMaterial({
      color: 0xd4d9de,
      metalness: 0.88,
      roughness: 0.22,
      side: THREE.DoubleSide,
    });
    const darkHandleMat = new THREE.MeshStandardMaterial({
      color: 0x24282c,
      roughness: 0.45,
      metalness: 0.2,
    });

    // Sink tap water stream directly beneath tap outlet (-0.66, 0.298, 0.218)
    this.sinkWaterStream = new THREE.Mesh(
      new THREE.CylinderGeometry(0.0045, 0.006, 0.36, 16),
      new THREE.MeshStandardMaterial({
        color: 0xa8d8ff,
        transparent: true,
        opacity: 0.72,
        roughness: 0.08,
      }),
    );
    this.sinkWaterStream.position.set(-0.66, 0.115, 0.218);
    this.sinkWaterStream.visible = false;
    this.scene.add(this.sinkWaterStream);

    // Induction coil glow aligned flush on hob surface (shifted Z_yup = 0.10 to match hobRoot)
    this.coilGlowMesh = inductionCoilGlow(
      GINGER_TEA_GEOMETRY.hobRootXY[0],
      this.hobModel,
    );
    this.coilGlowMesh.position.z += -GINGER_TEA_GEOMETRY.hobRootXY[1] - 0.18;
    this.scene.add(this.coilGlowMesh);

    // Heatproof resting pad cleanly in front of the hob (X = +0.22, Z = +0.40)
    const corkPad = new THREE.Mesh(
      new THREE.CylinderGeometry(0.105, 0.105, 0.012, 36),
      new THREE.MeshStandardMaterial({
        color: 0x8a5e3b,
        roughness: 0.78,
      }),
    );
    corkPad.position.set(
      GINGER_TEA_GEOMETRY.corkPadPanZUp[0],
      0.006,
      -GINGER_TEA_GEOMETRY.corkPadPanZUp[1],
    );
    corkPad.receiveShadow = true;
    this.scene.add(corkPad);

    // Small stainless spice/tea weigh bowl on the Ohaus Ranger 3000 scale pan
    const bowlWall = new THREE.Mesh(
      new THREE.CylinderGeometry(0.046, 0.038, 0.046, 28, 1, true),
      stainlessMat,
    );
    bowlWall.position.y = 0.023;
    const bowlBase = new THREE.Mesh(
      new THREE.CylinderGeometry(0.038, 0.038, 0.004, 28),
      stainlessMat,
    );
    bowlBase.position.y = 0.002;
    const bowlTab = new THREE.Mesh(
      new THREE.BoxGeometry(0.016, 0.026, 0.016),
      darkHandleMat,
    );
    // Rear handle lug at +Y_zup = -Z_yup (`-0.052`)
    bowlTab.position.set(0, 0.028, -0.052);
    this.weighBowlContents = new THREE.Mesh(
      new THREE.CylinderGeometry(0.04, 0.036, 0.024, 24),
      new THREE.MeshStandardMaterial({ color: 0xd4a85c, roughness: 0.65 }),
    );
    this.weighBowlContents.position.y = 0.014;
    this.weighBowlContents.visible = false;
    this.weighBowlGroup.add(
      bowlWall,
      bowlBase,
      bowlTab,
      this.weighBowlContents,
    );
    enableShadows(this.weighBowlGroup);
    this.scene.add(this.weighBowlGroup);

    // Pan A (200 mm lidded ginger/tea extraction saucepan; handle riveted outside `-X` wall)
    const panAWall = new THREE.Mesh(
      new THREE.CylinderGeometry(0.095, 0.086, 0.056, 40, 1, true),
      stainlessMat,
    );
    panAWall.position.y = 0.028;
    const panABottom = new THREE.Mesh(
      new THREE.CylinderGeometry(0.086, 0.086, 0.005, 40),
      stainlessMat,
    );
    panABottom.position.y = 0.0025;
    const panAHandle = new THREE.Mesh(
      new THREE.CylinderGeometry(0.009, 0.01, 0.16, 16),
      darkHandleMat,
    );
    panAHandle.rotation.z = Math.PI / 2;
    panAHandle.position.set(-0.174, 0.038, 0);

    const lidDisc = new THREE.Mesh(
      new THREE.CylinderGeometry(0.096, 0.096, 0.005, 36),
      stainlessMat,
    );
    const lidKnob = new THREE.Mesh(
      new THREE.CylinderGeometry(0.018, 0.014, 0.018, 20),
      darkHandleMat,
    );
    lidKnob.position.y = 0.011;
    this.panALidGroup.add(lidDisc, lidKnob);
    this.panALidGroup.position.y = 0.058;

    this.panALiquidMesh = new THREE.Mesh(
      new THREE.CylinderGeometry(0.084, 0.082, 0.032, 36),
      new THREE.MeshStandardMaterial({
        color: 0x8a3b12,
        roughness: 0.18,
        metalness: 0.04,
        transparent: true,
        opacity: 0.92,
      }),
    );
    this.panALiquidMesh.position.y = 0.018;
    this.panAGroup.add(
      panAWall,
      panABottom,
      panAHandle,
      this.panALiquidMesh,
      this.panALidGroup,
    );
    enableShadows(this.panAGroup);
    this.scene.add(this.panAGroup);

    // Rigid pan-staging tray + 200 mm circular insert ring + rear grip lip
    const trayPlate = new THREE.Mesh(
      new THREE.BoxGeometry(0.32, 0.008, 0.24),
      new THREE.MeshStandardMaterial({
        color: 0xb0b8c0,
        metalness: 0.72,
        roughness: 0.3,
      }),
    );
    trayPlate.position.y = 0.004;
    const insertRing = new THREE.Mesh(
      new THREE.RingGeometry(0.088, 0.112, 40),
      new THREE.MeshStandardMaterial({
        color: 0x3b424a,
        metalness: 0.55,
        roughness: 0.38,
        side: THREE.DoubleSide,
      }),
    );
    insertRing.rotation.x = -Math.PI / 2;
    insertRing.position.y = 0.009;
    const trayRearLip = new THREE.Mesh(
      new THREE.BoxGeometry(0.12, 0.018, 0.012),
      darkHandleMat,
    );
    trayRearLip.position.set(0, 0.012, -0.115);
    this.panInsertTrayGroup.add(trayPlate, insertRing, trayRearLip);
    enableShadows(this.panInsertTrayGroup);
    this.scene.add(this.panInsertTrayGroup);

    // Pan B (200 mm receiving saucepan / serving vessel; handle riveted outside `+X` wall)
    const panBWall = new THREE.Mesh(
      new THREE.CylinderGeometry(0.095, 0.086, 0.056, 40, 1, true),
      stainlessMat,
    );
    panBWall.position.y = 0.028;
    const panBBottom = new THREE.Mesh(
      new THREE.CylinderGeometry(0.086, 0.086, 0.005, 40),
      stainlessMat,
    );
    panBBottom.position.y = 0.0025;
    const panBHandle = new THREE.Mesh(
      new THREE.CylinderGeometry(0.009, 0.01, 0.16, 16),
      darkHandleMat,
    );
    panBHandle.rotation.z = Math.PI / 2;
    panBHandle.position.set(0.174, 0.038, 0);

    this.panBLiquidMesh = new THREE.Mesh(
      new THREE.CylinderGeometry(0.084, 0.082, 0.034, 36),
      new THREE.MeshStandardMaterial({
        color: 0xb87338,
        roughness: 0.2,
        metalness: 0.04,
      }),
    );
    this.panBLiquidMesh.position.y = 0.018;
    this.panBLiquidMesh.visible = false;
    this.panBGroup.add(panBWall, panBBottom, panBHandle, this.panBLiquidMesh);
    enableShadows(this.panBGroup);
    this.scene.add(this.panBGroup);

    // Fine mesh tea strainer
    const strainerRim = new THREE.Mesh(
      new THREE.TorusGeometry(0.048, 0.004, 12, 32),
      stainlessMat,
    );
    strainerRim.rotation.x = Math.PI / 2;
    const strainerBasket = new THREE.Mesh(
      new THREE.SphereGeometry(
        0.046,
        24,
        16,
        0,
        Math.PI * 2,
        Math.PI / 2,
        Math.PI / 2,
      ),
      new THREE.MeshStandardMaterial({
        color: 0xc2c9d0,
        metalness: 0.7,
        roughness: 0.35,
        side: THREE.DoubleSide,
      }),
    );
    const strainerHandle = new THREE.Mesh(
      new THREE.BoxGeometry(0.095, 0.005, 0.012),
      stainlessMat,
    );
    strainerHandle.position.set(0.095, 0, 0);
    this.strainerSolidsMesh = new THREE.Mesh(
      new THREE.SphereGeometry(0.028, 18, 12),
      new THREE.MeshStandardMaterial({
        color: 0x5c2c12,
        roughness: 0.65,
      }),
    );
    this.strainerSolidsMesh.scale.set(1, 0.45, 1);
    this.strainerSolidsMesh.position.y = -0.018;
    this.strainerSolidsMesh.visible = false;
    this.strainerGroup.add(
      strainerRim,
      strainerBasket,
      strainerHandle,
      this.strainerSolidsMesh,
    );
    enableShadows(this.strainerGroup);
    this.scene.add(this.strainerGroup);

    // Straining pour stream emerging cleanly from tilted Pan A spout -> Strainer -> Pan B
    this.strainPourStream = new THREE.Mesh(
      new THREE.CylinderGeometry(0.005, 0.0075, 0.115, 16),
      new THREE.MeshStandardMaterial({
        color: 0x8c3b14,
        roughness: 0.16,
        transparent: true,
        opacity: 0.88,
      }),
    );
    this.strainPourStream.position.set(
      GINGER_TEA_GEOMETRY.strainPourLipZUp[0],
      0.092,
      -GINGER_TEA_GEOMETRY.strainPourLipZUp[1],
    );
    this.strainPourStream.visible = false;
    this.scene.add(this.strainPourStream);

    // Two porcelain service cups at front-right (X = +0.52 and +0.62, Z = +0.38)
    const cupMat = new THREE.MeshStandardMaterial({
      color: 0xfaf6ee,
      roughness: 0.2,
      side: THREE.DoubleSide,
    });
    const makeCup = (x: number) => {
      const group = new THREE.Group();
      group.position.set(x, 0.0, 0.38);
      const body = new THREE.Mesh(
        new THREE.CylinderGeometry(0.038, 0.032, 0.082, 28, 1, true),
        cupMat,
      );
      body.position.y = 0.041;
      const base = new THREE.Mesh(
        new THREE.CylinderGeometry(0.032, 0.032, 0.005, 28),
        cupMat,
      );
      base.position.y = 0.0025;
      const liquid = new THREE.Mesh(
        new THREE.CylinderGeometry(0.035, 0.03, 0.068, 28),
        new THREE.MeshStandardMaterial({
          color: 0xb87338,
          roughness: 0.2,
          metalness: 0.04,
        }),
      );
      liquid.position.y = 0.036;
      liquid.visible = false;
      group.add(body, base, liquid);
      enableShadows(group);
      this.scene.add(group);
      return liquid;
    };
    this.cupALiquidMesh = makeCup(GINGER_TEA_GEOMETRY.cupACenterXY[0]);
    this.cupBLiquidMesh = makeCup(GINGER_TEA_GEOMETRY.cupBCenterXY[0]);

    this.servicePourStream = new THREE.Mesh(
      new THREE.CylinderGeometry(0.005, 0.0075, 0.11, 16),
      new THREE.MeshStandardMaterial({
        color: 0xc88d55,
        roughness: 0.2,
      }),
    );
    this.servicePourStream.position.set(0.52, 0.092, 0.38);
    this.servicePourStream.visible = false;
    this.scene.add(this.servicePourStream);

    // Z-up root hosting FAIRINO FR10 upright at ROBOT_BASE_ZUP and flush parallel gripper
    this.zUpRoot.rotation.x = -Math.PI / 2;
    this.robot.position.set(...ROBOT_BASE_ZUP);
    buildWorkcellGripper(this.gripper, this.leftFinger, this.rightFinger);
    this.zUpRoot.add(this.robot, this.gripper);
    this.scene.add(this.zUpRoot);

    this.host.requestFrame();
  }

  protected async loadParts(signal: AbortSignal): Promise<GingerTeaParts> {
    const loader = new GLTFLoader();
    const [hob, scale, rack, sink, robot] = await Promise.all([
      loader.loadAsync(inductionHobUrl(this.hobModel)),
      loader.loadAsync(ohausScaleUrl),
      loader.loadAsync(coolingRackUrl),
      loader.loadAsync(washSinkUrl),
      loadRobotVisual("fairino-fr10", signal),
    ]);
    return {
      hob: hob.scene,
      scale: scale.scene,
      rack: rack.scene,
      sink: sink.scene,
      robot,
    };
  }

  protected attach(parts: GingerTeaParts): void {
    // 1. Wash sink at far left (X = [-0.96, -0.36], flush with bench left edge)
    const sinkRoot = parts.sink;
    sinkRoot.position.set(-0.66, -0.82, 0.18);
    enableShadows(sinkRoot);
    this.scene.add(sinkRoot);

    // 2. Clean pan staging rack behind sink (Shelf 9 at Y_world = +0.154, zero sink overlap)
    const rackRoot = parts.rack;
    rackRoot.position.set(-0.66, -0.82, -0.44);
    enableShadows(rackRoot);
    this.scene.add(rackRoot);

    // 3. Ohaus Ranger 3000 bench scale (X = -0.14, Z = +0.14, cleanly spaced left of hob)
    const scaleRoot = parts.scale;
    scaleRoot.position.set(
      GINGER_TEA_GEOMETRY.scaleRootXY[0],
      0,
      -GINGER_TEA_GEOMETRY.scaleRootXY[1],
    );
    enableShadows(scaleRoot);
    this.scalePan.bind(scaleRoot);
    this.scene.add(scaleRoot);

    // 4. Induction hob (X = +0.22, Z = +0.10, cleanly behind cork resting pad)
    const hobRoot = parts.hob;
    hobRoot.position.set(
      GINGER_TEA_GEOMETRY.hobRootXY[0],
      0,
      -GINGER_TEA_GEOMETRY.hobRootXY[1],
    );
    enableShadows(hobRoot);
    this.scene.add(hobRoot);

    // 5. FAIRINO FR10 Cobot mounted upright via mountFr10Visual inside Z-up robot root
    this.pivots = mountFr10Visual(this.robot, parts.robot);
  }

  setCameraPreset(preset: GingerTeaCameraPreset): void {
    this.host.moveCameraTo(CAMERA_PRESETS[preset], 420, "smooth");
  }

  protected show(sample: GingerTeaCobotSample): void {
    // 1. FAIRINO FR10 exact 6-DOF pose IK & flush parallel gripper
    reachFr10Pose(ARM, this.pivots, this.gripper, sample.cobot);
    openFr10Fingers(
      this.leftFinger,
      this.rightFinger,
      sample.cobot.fingerOpeningM,
    );

    // 2. Wash sink tap stream
    this.sinkWaterStream.visible = sample.sink.tapActive;

    // 3. Ohaus scale weighing pan & spice/tea weigh bowl
    this.scalePan.deflect(sample.scale.panDeflectionM);
    const [wbx, wby, wbz] = sample.scale.weighBowlPosZUp;
    const bowlOnScale =
      Math.hypot(
        wbx - GINGER_TEA_GEOMETRY.scalePanZUp[0],
        wby - GINGER_TEA_GEOMETRY.scalePanZUp[1],
      ) < 0.01;
    this.weighBowlGroup.position.set(
      wbx,
      wbz - (bowlOnScale ? sample.scale.panDeflectionM : 0),
      -wby,
    );
    this.weighBowlGroup.rotation.set(0, 0, -sample.scale.weighBowlTiltRad);
    const hasWeighItem =
      (sample.phase === "weigh-and-simmer-ginger" &&
        sample.scale.gingerG > 1 &&
        sample.hobStation.panAMassG < 410) ||
      (sample.phase === "extract-tea" && sample.scale.teaG > 0.5);
    this.weighBowlContents.visible = hasWeighItem;
    if (hasWeighItem) {
      this.weighBowlContents.material.color.setHex(
        sample.phase === "extract-tea" ? 0x3b2214 : 0xd4a85c,
      );
    }

    // 4. Induction hob coil glow & Pan A
    this.coilGlowMesh.material.opacity = sample.hobStation.coilActive
      ? 0.55 + 0.25 * Math.sin(sample.timeS * 8)
      : 0.0;
    const [pax, pay, paz] = sample.hobStation.panAPosZUp;
    this.panAGroup.position.set(pax, paz, -pay);
    this.panAGroup.rotation.set(0, 0, -sample.hobStation.panATiltRad);
    this.panALidGroup.visible = sample.hobStation.panALidSeated;
    const panAFillRatio = THREE.MathUtils.clamp(
      sample.hobStation.panAMassG / 465,
      0,
      1,
    );
    this.panALiquidMesh.visible = panAFillRatio > 0.02;
    if (this.panALiquidMesh.visible) {
      const rScale = THREE.MathUtils.lerp(0.92, 1.0, panAFillRatio);
      this.panALiquidMesh.scale.set(
        rScale,
        Math.max(0.08, panAFillRatio),
        rScale,
      );
      this.panALiquidMesh.position.y = 0.004 + 0.015 * panAFillRatio;
    }

    // 5. Rigid pan-staging tray insert & Pan B (tilts +Z so -X rim pours left into cups)
    const [tx, ty, tz] = sample.panStaging.trayPosZUp;
    this.panInsertTrayGroup.position.set(tx, tz, -ty);
    const [pbx, pby, pbz] = sample.panStaging.panBPosZUp;
    this.panBGroup.position.set(pbx, pbz, -pby);
    this.panBGroup.rotation.set(0, 0, sample.panStaging.panBTiltRad);
    const panBFillRatio = THREE.MathUtils.clamp(
      sample.finishing.panBMassG / 580,
      0,
      1,
    );
    this.panBLiquidMesh.visible = panBFillRatio > 0.02;
    if (this.panBLiquidMesh.visible) {
      const rScale = THREE.MathUtils.lerp(0.92, 1.0, panBFillRatio);
      this.panBLiquidMesh.scale.set(
        rScale,
        Math.max(0.08, panBFillRatio),
        rScale,
      );
      this.panBLiquidMesh.position.y = 0.004 + 0.016 * panBFillRatio;
    }
    const isMilkColor = sample.finishing.milkAddedG > 10;
    this.panBLiquidMesh.material.color.setHex(
      isMilkColor ? 0xc88d55 : 0x8e3b14,
    );

    // 6. Fine mesh strainer & straining pour stream
    const [sx, sy, sz] = sample.straining.strainerPosZUp;
    this.strainerGroup.position.set(sx, sz, -sy);
    this.strainerSolidsMesh.visible = sample.straining.retainedSolidsG > 2;
    this.strainPourStream.visible =
      sample.phase === "strain-and-inspect" &&
      sample.hobStation.pouringRateGS > 0;

    // 7. Service cups & pour stream tracking Pan B's tilted -X lip
    const servingStream =
      sample.phase === "finish-and-serve" &&
      sample.hobStation.pouringRateGS > 0;
    this.servicePourStream.visible = servingStream;
    if (servingStream) {
      const t = sample.panStaging.panBTiltRad;
      const lipX =
        pbx +
        GINGER_TEA_GEOMETRY.panBLipLocalXZ[0] * Math.cos(t) -
        GINGER_TEA_GEOMETRY.panBLipLocalXZ[1] * Math.sin(t);
      const lipZ =
        pbz +
        GINGER_TEA_GEOMETRY.panBLipLocalXZ[0] * Math.sin(t) +
        GINGER_TEA_GEOMETRY.panBLipLocalXZ[1] * Math.cos(t);
      const streamBottom = 0.035;
      const streamTop = lipZ - 0.012;
      const streamH = Math.max(0.025, streamTop - streamBottom);
      this.servicePourStream.position.set(
        lipX,
        streamBottom + streamH / 2,
        -pby,
      );
      this.servicePourStream.scale.set(1, streamH / 0.11, 1);
    }

    const cupAFill = THREE.MathUtils.clamp(
      sample.finishing.servedMassG / 285,
      0,
      1,
    );
    const cupBFill = THREE.MathUtils.clamp(
      (sample.finishing.servedMassG - 285) / 285,
      0,
      1,
    );
    for (const [cupMesh, fill] of [
      [this.cupALiquidMesh, cupAFill],
      [this.cupBLiquidMesh, cupBFill],
    ] as const) {
      cupMesh.visible = fill > 0.02;
      if (cupMesh.visible) {
        const rScale = THREE.MathUtils.lerp(0.88, 1.0, fill);
        cupMesh.scale.set(rScale, Math.max(0.08, fill), rScale);
        cupMesh.position.y = 0.005 + 0.034 * fill;
        cupMesh.material.color.setHex(0xc88d55);
      }
    }
  }
}
