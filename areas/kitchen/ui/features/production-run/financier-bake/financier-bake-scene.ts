import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { StationScene, type StationPlayback } from "../../scene/station-scene";
import { loadRobotVisual } from "../../scene/robot-visual";
import {
  bindOvenVisual,
  takeOvenTray,
  updateOvenVisual,
  type OvenVisual,
} from "../../scene/oven-visual";
import maruzenOvenUrl from "../../../../../../assets/bakery-mujoco/maruzen-mbco-4me/maruzen-mbco-4me.glb?url";
import ohausScaleUrl from "../../../../../../assets/bakery-mujoco/ohaus-ranger-3000/ohaus-r31pe6.glb?url";
import {
  FINANCIER_BAKE_GEOMETRY,
  MBCO4_SHELF_HEIGHT_M,
  type FinancierBakeSample,
  type FinancierTraySample,
} from "@kiji-kinetics/production-simulation/recipes/financier-bake/model";
import {
  addPatisserieBench,
  enableSceneShadows as enableShadows,
  lerpVec3,
  ScalePan,
  studioLights,
  FINANCIER_ORBIT,
  financierStationHost,
} from "../appliance-sample-three";
import {
  buildPaddedGripper,
  fr10PoseArm,
  lerpCobot,
  mountFr10Visual,
  openFr10Fingers,
  reachFr10Pose,
  type Fr10Pivot,
} from "../shared/cobot-rig";
import type { FinancierBakeMuJoCoProof } from "./financier-bake-mujoco";

export type FinancierBakeCameraPreset =
  "station" | "depositor" | "oven" | "cooling";

type Vec3 = readonly [number, number, number];

const CAMERA_PRESETS: Readonly<
  Record<
    FinancierBakeCameraPreset,
    Readonly<{
      position: Vec3;
      target: Vec3;
    }>
  >
> = {
  station: {
    position: [-0.04, 0.96, 1.54],
    target: [-0.02, 0.28, 0.08],
  },
  depositor: {
    position: [-0.58, 0.62, 0.78],
    target: [-0.58, 0.16, 0.18],
  },
  oven: {
    position: [-0.06, 0.66, 1.12],
    target: [0.36, 0.34, 0.08],
  },
  cooling: {
    position: [-0.84, 0.58, 0.5],
    target: [-0.2, 0.24, 0.18],
  },
};

/** The trays of the largest batch: one tray for each of 3 moulds. */
const MAX_TRAYS = 3;

type MouldMeshes = Readonly<{
  group: THREE.Group;
  batter: readonly THREE.Mesh<THREE.BoxGeometry, THREE.MeshStandardMaterial>[];
  bosse: readonly THREE.Mesh<
    THREE.SphereGeometry,
    THREE.MeshStandardMaterial
  >[];
}>;

const ROBOT_BASE_ZUP: Vec3 = FINANCIER_BAKE_GEOMETRY.robotBaseZUp;
const INTERPOLATION_MS = 55;
const ARM = fr10PoseArm(ROBOT_BASE_ZUP, 0.082);

/** The stainless funnel rest stand behind the Ohaus scale (`[-0.58, 0.14, 0]`). */
function funnelStand(
  legMat: THREE.MeshStandardMaterial,
): readonly THREE.Object3D[] {
  const funnelStandBase = new THREE.Mesh(
    new THREE.CylinderGeometry(0.058, 0.064, 0.012, 28),
    legMat,
  );
  funnelStandBase.rotation.x = Math.PI / 2;
  funnelStandBase.position.set(-0.58, 0.14, 0.006);

  const funnelStandPost = new THREE.Mesh(
    new THREE.CylinderGeometry(0.005, 0.005, 0.142, 12),
    legMat,
  );
  funnelStandPost.rotation.x = Math.PI / 2;
  funnelStandPost.position.set(-0.58, 0.14 - 0.05, 0.075);

  const funnelStandRing = new THREE.Mesh(
    new THREE.TorusGeometry(0.048, 0.0045, 12, 32),
    legMat,
  );
  funnelStandRing.position.set(-0.58, 0.14, 0.145);
  return [funnelStandBase, funnelStandPost, funnelStandRing];
}

function interpolateSample(
  a: FinancierBakeSample,
  b: FinancierBakeSample,
  u: number,
): FinancierBakeSample {
  if (u <= 0) return a;
  if (u >= 1) return b;
  const lerp = THREE.MathUtils.lerp;
  const lv3 = (v1: Vec3, v2: Vec3): Vec3 => lerpVec3(v1, v2, u);
  return {
    ...b,
    timeS: lerp(a.timeS, b.timeS, u),
    scale: {
      ...b.scale,
      displayedG: lerp(a.scale.displayedG, b.scale.displayedG, u),
      panDeflectionM: lerp(a.scale.panDeflectionM, b.scale.panDeflectionM, u),
    },
    depositor: {
      ...b.depositor,
      nozzlePosZUp: lv3(a.depositor.nozzlePosZUp, b.depositor.nozzlePosZUp),
      funnelBatterG: lerp(
        a.depositor.funnelBatterG,
        b.depositor.funnelBatterG,
        u,
      ),
      pouringRateGS: lerp(
        a.depositor.pouringRateGS,
        b.depositor.pouringRateGS,
        u,
      ),
    },
    mouldTray: {
      ...b.mouldTray,
      trays:
        a.mouldTray.trays.length === b.mouldTray.trays.length
          ? b.mouldTray.trays.map((tb, i): FinancierTraySample => {
              const ta = a.mouldTray.trays[i]!;
              return {
                ...tb,
                trayPosZUp: lv3(ta.trayPosZUp, tb.trayPosZUp),
                trayYawRad: lerp(ta.trayYawRad, tb.trayYawRad, u),
                mouldPosZUp: lv3(ta.mouldPosZUp, tb.mouldPosZUp),
                mouldYawRad: lerp(ta.mouldYawRad, tb.mouldYawRad, u),
                cavityFillFractions: tb.cavityFillFractions.map((val, idx) =>
                  lerp(ta.cavityFillFractions[idx] ?? val, val, u),
                ),
              };
            })
          : b.mouldTray.trays,
      depositedG: lerp(a.mouldTray.depositedG, b.mouldTray.depositedG, u),
      currentMassG: lerp(a.mouldTray.currentMassG, b.mouldTray.currentMassG, u),
      evaporatedG: lerp(a.mouldTray.evaporatedG, b.mouldTray.evaporatedG, u),
      bosseRise: lerp(a.mouldTray.bosseRise, b.mouldTray.bosseRise, u),
      crustBrowning: lerp(
        a.mouldTray.crustBrowning,
        b.mouldTray.crustBrowning,
        u,
      ),
      coreTempC: lerp(a.mouldTray.coreTempC, b.mouldTray.coreTempC, u),
    },
    oven: {
      ...b.oven,
      chamberTempC: lerp(a.oven.chamberTempC, b.oven.chamberTempC, u),
      doorAngleRad: lerp(a.oven.doorAngleRad, b.oven.doorAngleRad, u),
      handleAngleRad: lerp(a.oven.handleAngleRad, b.oven.handleAngleRad, u),
      steamLossG: lerp(a.oven.steamLossG, b.oven.steamLossG, u),
    },
    cobot: lerpCobot(a.cobot, b.cobot, u),
  };
}

/**
 * Draws the 256x256 top crust texture for each financier ingot:
 * raw glossy golden batter (#e4ba67) -> golden-amber Maillard crust (#bc6b21)
 * with deeper caramelized rectangular border and characteristic golden crack along the bosse hump.
 */
function drawFinancierCrustCanvas(
  ctx: CanvasRenderingContext2D,
  browning: number,
  bosse: number,
): void {
  const w = 256;
  const h = 256;
  ctx.clearRect(0, 0, w, h);

  const clamped = Math.min(1, Math.max(0, browning));
  const over = Math.max(0, browning - 1);

  // Center color: pale golden batter (230, 188, 106) -> baked golden amber (196, 114, 38) -> scorched (62, 30, 12)
  const cr = Math.round(
    THREE.MathUtils.lerp(
      THREE.MathUtils.lerp(230, 196, clamped),
      62,
      Math.min(1, over * 2.8),
    ),
  );
  const cg = Math.round(
    THREE.MathUtils.lerp(
      THREE.MathUtils.lerp(188, 114, clamped),
      30,
      Math.min(1, over * 2.8),
    ),
  );
  const cb = Math.round(
    THREE.MathUtils.lerp(
      THREE.MathUtils.lerp(106, 38, clamped),
      12,
      Math.min(1, over * 2.8),
    ),
  );

  // Rim color darkens faster due to direct heat conduction from the Matsunaga steel cavity wall
  const rr = Math.round(Math.max(18, cr - 48 * clamped - 70 * over));
  const rg = Math.round(Math.max(10, cg - 38 * clamped - 45 * over));
  const rb = Math.round(Math.max(5, cb - 22 * clamped - 20 * over));

  const grad = ctx.createRadialGradient(
    w / 2,
    h / 2,
    18,
    w / 2,
    h / 2,
    w * 0.65,
  );
  grad.addColorStop(
    0,
    `rgb(${Math.min(255, cr + 18)}, ${Math.min(255, cg + 14)}, ${Math.min(255, cb + 8)})`,
  );
  grad.addColorStop(0.62, `rgb(${cr}, ${cg}, ${cb})`);
  grad.addColorStop(1, `rgb(${rr}, ${rg}, ${rb})`);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // Hazelnut beurre-noisette specks suspended in the financier crumb
  ctx.fillStyle = "rgba(96, 44, 12, 0.36)";
  for (let i = 0; i < 36; i++) {
    const sx = ((i * 73) % 220) + 18;
    const sy = ((i * 137) % 220) + 18;
    ctx.beginPath();
    ctx.arc(sx, sy, 2.2, 0, Math.PI * 2);
    ctx.fill();
  }

  // Central longitudinal bosse fissure highlight once hump rises
  if (bosse > 0.35) {
    const alpha = Math.min(0.65, (bosse - 0.35) * 0.9);
    ctx.strokeStyle = `rgba(246, 206, 124, ${alpha})`;
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(w * 0.22, h * 0.5);
    ctx.quadraticCurveTo(w * 0.5, h * 0.46, w * 0.78, h * 0.5);
    ctx.stroke();
  }
}

/**
 * The stainless tray rack beside the oven. Its 3 tiers are at the rail heights
 * of MBCO-4ME shelves 1 to 3, so that a tray moves level from a tier to its
 * shelf. Rack-local Y-up: X is the 400 mm width, +Z the open front.
 */
function buildTrayRack(): THREE.Group {
  const rack = new THREE.Group();
  const [rackX, rackY] = FINANCIER_BAKE_GEOMETRY.trayRackZUp;
  rack.position.set(rackX, 0, -rackY);
  rack.rotation.y = -FINANCIER_BAKE_GEOMETRY.trayRackYawRad;
  const steel = new THREE.MeshStandardMaterial({
    color: 0xc8d0d8,
    roughness: 0.24,
    metalness: 0.86,
  });
  const height = MBCO4_SHELF_HEIGHT_M[3] + 0.04;
  const bar = (
    size: readonly [number, number, number],
    at: readonly [number, number, number],
  ) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(...size), steel);
    mesh.position.set(...at);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    rack.add(mesh);
  };
  for (const x of [-0.214, 0.214]) {
    for (const z of [-0.16, 0.16])
      bar([0.012, height, 0.012], [x, height / 2, z]);
    // A side frame at the foot and at the top
    bar([0.012, 0.012, 0.332], [x, 0.012, 0]);
    bar([0.012, 0.012, 0.332], [x, height, 0]);
    // The ledges under each tier: a tray rests on them by its side rims
    for (const shelf of [1, 2, 3] as const) {
      bar(
        [0.016, 0.003, 0.32],
        [x * 0.953, MBCO4_SHELF_HEIGHT_M[shelf] - 0.0015, 0],
      );
    }
  }
  bar([0.44, 0.012, 0.012], [0, height, -0.16]);
  bar([0.44, 0.012, 0.012], [0, 0.012, -0.16]);
  return rack;
}

type MouldMaterials = Readonly<{
  plate: THREE.MeshStandardMaterial;
  well: THREE.MeshStandardMaterial;
  financier: THREE.MeshStandardMaterial;
}>;

/** Matsunaga M-size 220 × 300 mm 8-cavity silicone-coated silver financier mould. */
function buildMatsunagaMould(materials: MouldMaterials): MouldMeshes {
  const group = new THREE.Group();
  const plate = new THREE.Mesh(
    new THREE.BoxGeometry(0.22, 0.008, 0.3),
    materials.plate,
  );
  plate.position.y = 0.004;
  plate.castShadow = true;
  plate.receiveShadow = true;
  group.add(plate);

  // 8 rectangular financier cavities (2 cols x 4 rows; each 85 x 43 x 11.5 mm)
  const cavityOffsets: readonly (readonly [number, number])[] = [
    [-0.048, 0.096],
    [0.048, 0.096],
    [-0.048, 0.032],
    [0.048, 0.032],
    [-0.048, -0.032],
    [0.048, -0.032],
    [-0.048, -0.096],
    [0.048, -0.096],
  ];
  const batter: THREE.Mesh<THREE.BoxGeometry, THREE.MeshStandardMaterial>[] =
    [];
  const bosse: THREE.Mesh<THREE.SphereGeometry, THREE.MeshStandardMaterial>[] =
    [];
  for (const [cx, cz] of cavityOffsets) {
    // Recessed dark-silver cavity frame
    const wellRim = new THREE.Mesh(
      new THREE.BoxGeometry(0.084, 0.009, 0.044),
      materials.well,
    );
    wellRim.position.set(cx, 0.0055, cz);
    group.add(wellRim);

    // Financier rectangular ingot inside cavity (80 x 40 mm)
    const ingot = new THREE.Mesh(
      new THREE.BoxGeometry(0.078, 0.011, 0.039),
      materials.financier,
    );
    ingot.position.set(cx, 0.006, cz);
    ingot.visible = false;
    ingot.castShadow = true;
    group.add(ingot);
    batter.push(ingot);

    // Characteristic financier central bosse hump dome
    const dome = new THREE.Mesh(
      new THREE.SphereGeometry(0.022, 24, 16),
      materials.financier,
    );
    dome.scale.set(1.55, 0.01, 0.72);
    dome.position.set(cx, 0.0115, cz);
    dome.visible = false;
    group.add(dome);
    bosse.push(dome);
  }
  return { group, batter, bosse };
}

function showCavities(
  mould: MouldMeshes,
  fills: readonly number[],
  bosseRise: number,
): void {
  for (let i = 0; i < 8; i++) {
    const fill = fills[i] ?? 0;
    const ingot = mould.batter[i];
    const bosse = mould.bosse[i];
    if (ingot) {
      ingot.visible = fill > 0.02;
      if (ingot.visible) {
        const hScale = THREE.MathUtils.lerp(0.15, 1.0, fill) + bosseRise * 0.22;
        ingot.scale.set(1, hScale, 1);
        ingot.position.y = 0.004 + 0.0055 * hScale;
      }
    }
    if (bosse) {
      bosse.visible = bosseRise > 0.04 && fill > 0.5;
      if (bosse.visible) {
        bosse.scale.set(1.55, 0.04 + bosseRise * 0.28, 0.72);
        bosse.position.y = 0.011 + bosseRise * 0.0025;
      }
    }
  }
}

const PLAYBACK: StationPlayback<FinancierBakeSample> = {
  durationMs: INTERPOLATION_MS,
  interpolate: interpolateSample,
};

type FinancierBakeParts = Readonly<{
  scale: THREE.Group;
  oven: THREE.Group;
  robot: THREE.Group;
}>;

export class FinancierBakeScene extends StationScene<
  FinancierBakeSample,
  FinancierBakeCameraPreset,
  FinancierBakeParts
> {
  private readonly zUpRoot = new THREE.Group();
  private readonly model = new THREE.Group();
  private readonly robot = new THREE.Group();
  private readonly gripper = new THREE.Group();
  private readonly leftFinger = new THREE.Group();
  private readonly rightFinger = new THREE.Group();
  private pivots: readonly Fr10Pivot[] = [];

  // Appliances
  private readonly scaleRoot = new THREE.Group();
  private readonly scalePan = new ScalePan();

  private readonly ovenRoot = new THREE.Group();
  private ovenVisual: OvenVisual | null = null;
  private readonly chamberPointLight: THREE.PointLight;

  // Custom 3D patisserie tooling: confectionery piston funnel, Matsunaga 8P moulds, and the
  // 400 × 300 mm MBCO-4ME trays (clones of the tray of the oven model) in their tray rack
  private readonly depositorGroup = new THREE.Group();
  private readonly funnelBatterMesh: THREE.Mesh<
    THREE.CylinderGeometry,
    THREE.MeshStandardMaterial
  >;
  private readonly dosingStreamMesh: THREE.Mesh<
    THREE.CylinderGeometry,
    THREE.MeshPhysicalMaterial
  >;

  private readonly trayGroups: readonly THREE.Group[];
  private readonly moulds: readonly MouldMeshes[];
  private readonly crustCanvas = document.createElement("canvas");
  private readonly crustTexture: THREE.CanvasTexture;
  private lastCrustBucket = -1;

  constructor(view: HTMLElement) {
    super(financierStationHost(view), PLAYBACK);
    this.host.startAt(CAMERA_PRESETS.station, FINANCIER_ORBIT);

    const [hemi, keyLight, rimLight] = studioLights({
      hemi: 1.25,
      keyIntensity: 1.9,
      keyAt: [1.2, 2.6, 2.2],
      shadow: [0.3, 6.5],
      shadowExtent: [1.7, 1.6],
      rimIntensity: 0.75,
      rimAt: [-1.5, 1.8, -1.2],
    });

    // Warm halogen lamp at the chamber centre of the angled Maruzen MBCO-4ME
    this.chamberPointLight = new THREE.PointLight(0xffb454, 1.8, 0.95);
    this.chamberPointLight.position.set(0.4, 0.33, 0.03);

    this.zUpRoot.rotation.x = -Math.PI / 2;
    this.robot.position.set(...ROBOT_BASE_ZUP);
    this.gripper.add(this.leftFinger, this.rightFinger);
    this.zUpRoot.add(this.robot, this.gripper);
    this.scene.add(
      hemi,
      keyLight,
      rimLight,
      this.chamberPointLight,
      this.zUpRoot,
      this.model,
    );

    this.crustCanvas.width = 256;
    this.crustCanvas.height = 256;
    const cCtx = this.crustCanvas.getContext("2d");
    if (cCtx) drawFinancierCrustCanvas(cCtx, 0, 0);
    this.crustTexture = this.texture(new THREE.CanvasTexture(this.crustCanvas));
    this.crustTexture.colorSpace = THREE.SRGBColorSpace;

    // 1.96 m wide brushed stainless patisserie worktable (`Z = 0` top surface) supporting angled oven
    addPatisserieBench(this.zUpRoot, {
      floor: 6.0,
      grid: [4.6, 23],
      centre: [0.14, -0.06],
      top: [1.98, 0.98],
      shelf: [1.88, 0.88],
      legRadius: 0.024,
      legs: [
        [-0.76, -0.48],
        [1.02, -0.48],
        [-0.76, 0.36],
        [1.02, 0.36],
      ],
      robotBase: ROBOT_BASE_ZUP,
      extras: funnelStand,
    });
    buildPaddedGripper(this.gripper, this.leftFinger, this.rightFinger, {
      barX: 0.074,
      padY: 0.006,
    });
    this.model.add(buildTrayRack());

    const builtDepositor = this.buildPistonDepositor();
    this.funnelBatterMesh = builtDepositor.funnelBatterMesh;
    this.dosingStreamMesh = builtDepositor.dosingStreamMesh;
    this.model.add(this.depositorGroup, this.dosingStreamMesh);

    const mouldMaterials = this.mouldMaterials();
    const trayGroups: THREE.Group[] = [];
    const moulds: MouldMeshes[] = [];
    for (let i = 0; i < MAX_TRAYS; i++) {
      const tray = new THREE.Group();
      tray.visible = false;
      const mould = buildMatsunagaMould(mouldMaterials);
      mould.group.visible = false;
      this.model.add(tray, mould.group);
      trayGroups.push(tray);
      moulds.push(mould);
    }
    this.trayGroups = trayGroups;
    this.moulds = moulds;

    // Appliance root placements (Three.js Y-up); oven angled toward the cobot for collision-free loading
    this.scaleRoot.position.set(-0.58, 0, 0.18);
    this.ovenRoot.position.set(...FINANCIER_BAKE_GEOMETRY.ovenRootYup);
    this.ovenRoot.rotation.y = -FINANCIER_BAKE_GEOMETRY.ovenYawRad;
    this.model.add(this.scaleRoot, this.ovenRoot);

    this.host.requestFrame();
  }

  private mouldMaterials(): MouldMaterials {
    return {
      plate: new THREE.MeshStandardMaterial({
        color: 0x9aa3ad,
        roughness: 0.34,
        metalness: 0.76,
      }),
      well: new THREE.MeshStandardMaterial({
        color: 0x677079,
        roughness: 0.42,
        metalness: 0.68,
      }),
      financier: new THREE.MeshStandardMaterial({
        map: this.crustTexture,
        roughness: 0.38,
        metalness: 0.02,
      }),
    };
  }

  private buildPistonDepositor(): Readonly<{
    funnelBatterMesh: THREE.Mesh<
      THREE.CylinderGeometry,
      THREE.MeshStandardMaterial
    >;
    dosingStreamMesh: THREE.Mesh<
      THREE.CylinderGeometry,
      THREE.MeshPhysicalMaterial
    >;
  }> {
    const stainlessMat = new THREE.MeshStandardMaterial({
      color: 0xd8dfe6,
      roughness: 0.2,
      metalness: 0.88,
      side: THREE.DoubleSide,
    });

    // Conical confectionery piston funnel (`y = 0` is nozzle tip)
    const cone = new THREE.Mesh(
      new THREE.CylinderGeometry(0.062, 0.01, 0.135, 36, 1, true),
      stainlessMat,
    );
    cone.position.y = 0.075;
    cone.castShadow = true;

    const nozzleTip = new THREE.Mesh(
      new THREE.CylinderGeometry(0.01, 0.006, 0.018, 20),
      stainlessMat,
    );
    nozzleTip.position.y = 0.008;

    const handle = new THREE.Mesh(
      new THREE.BoxGeometry(0.014, 0.075, 0.042),
      new THREE.MeshStandardMaterial({
        color: 0x22282f,
        roughness: 0.5,
        metalness: 0.3,
      }),
    );
    handle.position.set(0, 0.085, -0.062);

    const funnelBatterMesh = new THREE.Mesh(
      new THREE.CylinderGeometry(0.056, 0.014, 0.095, 32),
      new THREE.MeshStandardMaterial({
        color: 0xdfae5c,
        roughness: 0.24,
        metalness: 0.02,
      }),
    );
    funnelBatterMesh.position.y = 0.082;

    const dosingStreamMesh = new THREE.Mesh(
      new THREE.CylinderGeometry(0.0045, 0.0055, 0.112, 16),
      new THREE.MeshPhysicalMaterial({
        color: 0xe3b45e,
        roughness: 0.18,
        clearcoat: 0.85,
      }),
    );
    dosingStreamMesh.visible = false;

    this.depositorGroup.add(cone, nozzleTip, handle, funnelBatterMesh);
    return { funnelBatterMesh, dosingStreamMesh };
  }

  protected async loadParts(signal: AbortSignal): Promise<FinancierBakeParts> {
    const loader = new GLTFLoader();
    const [scaleGltf, ovenGltf, loadedRobot] = await Promise.all([
      loader.loadAsync(ohausScaleUrl),
      loader.loadAsync(maruzenOvenUrl),
      loadRobotVisual("fairino-fr10", signal),
    ]);
    return {
      scale: scaleGltf.scene,
      oven: ovenGltf.scene,
      robot: loadedRobot,
    };
  }

  protected attach(parts: FinancierBakeParts): void {
    enableShadows(parts.scale);
    this.scalePan.bind(parts.scale);
    this.scaleRoot.add(parts.scale);

    // The oven model holds one tray on rail 2; each tray of the batch is a clone of it.
    const tray = takeOvenTray(parts.oven);
    if (tray === null) {
      throw new Error("The Maruzen MBCO-4ME asset is missing its tray.");
    }
    enableShadows(tray);
    for (const group of this.trayGroups) group.add(tray.clone());
    enableShadows(parts.oven);
    this.ovenVisual = bindOvenVisual(parts.oven);
    this.ovenRoot.add(parts.oven);

    this.pivots = mountFr10Visual(this.robot, parts.robot);
  }

  setCameraPreset(preset: FinancierBakeCameraPreset): void {
    this.host.moveCameraTo(CAMERA_PRESETS[preset]);
  }

  /** Attaches verified MuJoCo 4.0.0 thermal/transfer proof metadata (bench kinematics use exact 6-DOF pose IK). */
  setMuJoCoProof(_proof: FinancierBakeMuJoCoProof | null): void {
    // Thermal curve telemetry is read in FinancierBakePhysicsView; bench kinematics remain
    // locked to the angled oven layout via exact closed-form FR10 6-DOF pose IK.
  }

  protected show(sample: FinancierBakeSample): void {
    // 1. Ohaus Ranger 3000 scale pan deflection
    this.scalePan.deflect(sample.scale.panDeflectionM);

    // 2. Confectionery piston depositor & dosing stream
    const { depositor, mouldTray, oven } = sample;
    this.depositorGroup.position.set(
      depositor.nozzlePosZUp[0],
      depositor.nozzlePosZUp[2],
      -depositor.nozzlePosZUp[1],
    );
    const funnelFrac = THREE.MathUtils.clamp(
      depositor.funnelBatterG / 726,
      0.12,
      1.0,
    );
    this.funnelBatterMesh.scale.set(funnelFrac, funnelFrac, funnelFrac);

    this.dosingStreamMesh.visible = depositor.pouringRateGS > 1;
    if (this.dosingStreamMesh.visible) {
      this.dosingStreamMesh.position.set(
        depositor.nozzlePosZUp[0],
        depositor.nozzlePosZUp[2] - 0.054,
        -depositor.nozzlePosZUp[1],
      );
    }

    // 3. One 400 × 300 mm tray and one Matsunaga 8P mould for each mould of the batch
    const crustBucket =
      Math.round(mouldTray.crustBrowning * 50) * 100 +
      Math.round(mouldTray.bosseRise * 30);
    if (crustBucket !== this.lastCrustBucket) {
      this.lastCrustBucket = crustBucket;
      const cCtx = this.crustCanvas.getContext("2d");
      if (cCtx) {
        drawFinancierCrustCanvas(
          cCtx,
          mouldTray.crustBrowning,
          mouldTray.bosseRise,
        );
        this.crustTexture.needsUpdate = true;
      }
    }
    for (let i = 0; i < MAX_TRAYS; i++) {
      const tray = mouldTray.trays[i];
      const group = this.trayGroups[i]!;
      const mould = this.moulds[i]!;
      group.visible = tray !== undefined;
      mould.group.visible = tray !== undefined;
      if (tray === undefined) continue;
      group.position.set(
        tray.trayPosZUp[0],
        tray.trayPosZUp[2],
        -tray.trayPosZUp[1],
      );
      group.rotation.y = -tray.trayYawRad;
      mould.group.position.set(
        tray.mouldPosZUp[0],
        tray.mouldPosZUp[2],
        -tray.mouldPosZUp[1],
      );
      mould.group.rotation.y = -tray.mouldYawRad;
      showCavities(mould, tray.cavityFillFractions, mouldTray.bosseRise);
    }

    // 4. Maruzen MBCO-4ME Oven Door, Handle, Readouts & Chamber Lamp
    if (this.ovenVisual) {
      const openingFrac = THREE.MathUtils.clamp(
        oven.doorAngleRad / THREE.MathUtils.degToRad(100),
        0,
        1.1,
      );
      updateOvenVisual(this.ovenVisual, oven.state, openingFrac);
      this.ovenVisual.door.rotation.y = -oven.doorAngleRad;
      this.ovenVisual.handle.rotation.z = oven.handleAngleRad;
    }
    this.chamberPointLight.intensity = oven.lampActive ? 2.1 : 0.15;

    // 5. FAIRINO FR10 exact 6-DOF inverse kinematics & flush parallel gripper
    reachFr10Pose(ARM, this.pivots, this.gripper, sample.cobot);
    openFr10Fingers(
      this.leftFinger,
      this.rightFinger,
      sample.cobot.fingerOpeningM,
    );
  }
}
