import * as THREE from "three";
import { addFigureInkLines, applyFigureCelLook } from "./figure-cel-look";
import {
  WORKER_ACCENT_HEX,
  pickVisitorPalette,
  pickWorkerHair,
  type FigureModel,
} from "./figure-palettes";
import { buildContactShadowPad } from "./floor-plan-fixtures";
import {
  cloneOwnedLivingSubtree,
  withLivingAssets,
  type LivingAssetTemplates,
} from "./living-asset-loader";

export type HumanWorkerPoseOptions = Readonly<{
  facingYawRad: number;
  walking: boolean;
  working: boolean;
  carrying: boolean;
  phase: number;
  /** Seated posture for café benches (hips ~-1.46 rad, knees ~+1.46 rad, pelvis lowered to bench height). */
  sitting?: boolean;
  /**
   * Real-time step in seconds for smooth pose transitions (~180 ms settle).
   * Pass `0` to snap immediately; omit to use wall-clock elapsed time since the previous call.
   */
  dtSeconds?: number;
  /** Disables pose smoothing and ambient idle motion when reduced motion is active. */
  reducedMotion?: boolean;
  /** Local head/neck glance yaw offset in radians (clamped to ±0.45 rad). */
  lookAtYawRad?: number;
  /** Local head/neck glance pitch offset in radians; positive tilts downward (clamped to ±0.25 rad). */
  lookAtPitchRad?: number;
}>;

export type ArticulatedHumanWorker = Readonly<{
  root: THREE.Group;
  pelvisGroup: THREE.Group;
  spinePivot: THREE.Group;
  neckPivot: THREE.Group;
  leftHipPivot: THREE.Group;
  rightHipPivot: THREE.Group;
  leftKneePivot: THREE.Group;
  rightKneePivot: THREE.Group;
  leftAnklePivot: THREE.Group;
  rightAnklePivot: THREE.Group;
  leftShoulderPivot: THREE.Group;
  rightShoulderPivot: THREE.Group;
  leftElbowPivot: THREE.Group;
  rightElbowPivot: THREE.Group;
  leftWristPivot: THREE.Group;
  rightWristPivot: THREE.Group;
  carriedItemGroup: THREE.Group;
}>;

const PELVIS_REST_Y = 0.84;
/**
 * Seated pelvis pivot heights per `FigureModel`, calibrated to the café bench
 * cushion top (`0.438 + 0.072 / 2 = 0.474 m` in `floor-plan-fixtures.ts`).
 * Male A (`pelvis = 0.9357 m`) is 18.8 mm taller than Female B (`0.9169 m`), so
 * each model drops to sit directly on the cushion with soles flat at `y = 0`.
 */
const SIT_PELVIS_Y_BY_MODEL: readonly [number, number] = [0.534, 0.544];
/**
 * Carry prop offsets in `spinePivot` space per `FigureModel`.
 * Male A (`right_shoulder_y = 1.2937`, `carry_shift_y = +0.0187 m` vs `1.275 m`)
 * and Female B (`right_shoulder_y = 1.2736`, `carry_shift_y = -0.0014 m`) align
 * both mixing bowls and ballotin boxes squarely between the skinned hands.
 */
const CARRY_BASE_Y = 0.125;
const CARRY_BASE_Z = 0.335;
const CARRY_OFFSET_BY_MODEL: readonly [
  readonly [number, number, number],
  readonly [number, number, number],
] = [
  [0, CARRY_BASE_Y + 0.0187, CARRY_BASE_Z],
  [0, CARRY_BASE_Y - 0.0014, CARRY_BASE_Z],
];
/** Exponential damping time constants (~180 ms to 95% settle for limbs, ~165 ms for yaw). */
const POSE_DAMP_TAU_SECONDS = 0.06;
const YAW_DAMP_TAU_SECONDS = 0.055;
/** Natural anatomical bounds for local head/neck glances. */
const MAX_LOOK_YAW_RAD = 0.45;
const MAX_LOOK_PITCH_RAD = 0.25;

const IDENTITY_QUAT = new THREE.Quaternion();
const TMP_QUAT_A = new THREE.Quaternion();
const TMP_QUAT_B = new THREE.Quaternion();
const TMP_TARGET_QUAT = new THREE.Quaternion();
const TMP_EULER = new THREE.Euler(0, 0, 0, "XYZ");
const TMP_VEC = new THREE.Vector3();
const TMP_CARRY_TARGET = new THREE.Vector3();
const X_AXIS = new THREE.Vector3(1, 0, 0);

const BLINK_DURATION_MIN_MS = 120;
const BLINK_DURATION_MAX_MS = 140;
const BLINK_INTERVAL_MIN_MS = 3200;
const BLINK_INTERVAL_MAX_MS = 5500;
const ANIMATION_ACTIVE_WINDOW_MS = 250;

const CHEF_ONLY_MESHES = ["chef_apron", "chef_toque"] as const;

const VISITOR_ONLY_MESHES = ["customer_scarf"] as const;

type BoundBone = Readonly<{
  bone: THREE.Bone;
  restPos: THREE.Vector3;
  restQuat: THREE.Quaternion;
  worldBindQuat: THREE.Quaternion;
  worldBindQuatInv: THREE.Quaternion;
  parentWorldBindQuatInv: THREE.Quaternion;
}>;

/**
 * A figure keeps the skin of its file. The accent colours the apron or the
 * scarf. Patissiers 0 and 1 keep the shirt and the hair of the file; extra
 * staff (`workerIndex >= 2`) get a warm hair tint from `figure-palettes.ts`. A
 * visitor gets a coat, scarf, and hair colour from `figure-palettes.ts`, so it
 * looks like another person than the patissier of the same file.
 */
type FigureAppearanceSpec = Readonly<{
  role: "patissier" | "visitor";
  model: FigureModel;
  accentColor: number | string;
  blinkSeed: number;
  coat?: Readonly<{ color: number | string; trimColor: number | string }>;
  hair?: number | string;
}>;

type RigController = {
  syncFromPivots: (phase?: number, disableBlink?: boolean) => void;
};

type FigurePoseState = {
  readonly idlePhaseOffset: number;
  readonly idleTempo: number;
  readonly carryOffset: readonly [number, number, number];
  readonly sitPelvisY: number;
  initialized: boolean;
  wasCarrying: boolean;
  lastPoseMs: number;
  currentYawRad: number;
};

const rigControllers = new WeakMap<ArticulatedHumanWorker, RigController>();
const poseStates = new WeakMap<ArticulatedHumanWorker, FigurePoseState>();

function nowMillis(): number {
  return typeof performance !== "undefined" ? performance.now() : Date.now();
}

function wrapAngleDelta(rad: number): number {
  return Math.atan2(Math.sin(rad), Math.cos(rad));
}

/** Deterministic pseudo-random float in [0, 1) for staggered per-figure blink timing. */
function blinkHash(seed: number): number {
  const x = Math.sin(seed * 127.1 + 311.7) * 43758.5453123;
  return x - Math.floor(x);
}

/** Forward pitch (Y-up X rotation) for `apron_front` from the forward-most thigh. */
function apronFrontPitchRad(leftHipX: number, rightHipX: number): number {
  const forwardHipX = Math.min(leftHipX, rightHipX, 0);
  // Gentle forward drape in walk (~0.90x), ramping to 1.0x for deep seated hip flexion.
  const follow =
    0.9 + 0.1 * Math.min(Math.max((-forwardHipX - 0.45) / 0.7, 0), 1);
  return forwardHipX * follow;
}

function blendPivotEuler(
  pivot: THREE.Group,
  x: number,
  y: number,
  z: number,
  alpha: number,
  snap: boolean,
): void {
  TMP_EULER.set(x, y, z, "XYZ");
  TMP_TARGET_QUAT.setFromEuler(TMP_EULER);
  if (snap) {
    pivot.quaternion.copy(TMP_TARGET_QUAT);
  } else {
    pivot.quaternion.slerp(TMP_TARGET_QUAT, alpha);
  }
}

function createFigurePoseState(
  model: FigureModel,
  role: FigureAppearanceSpec["role"],
  userData: Record<string, unknown>,
): FigurePoseState {
  const index =
    typeof userData.workerIndex === "number"
      ? userData.workerIndex
      : typeof userData.customerIndex === "number"
        ? userData.customerIndex + 7
        : 0;
  // Irrational golden-angle phase spacing + subtle tempo offset prevent lockstep breathing.
  const idlePhaseOffset = index * 2.39996 + (role === "visitor" ? 1.17 : 0);
  const idleTempo = 0.92 + ((index * 37) % 5) * 0.04;
  return {
    idlePhaseOffset,
    idleTempo,
    carryOffset: CARRY_OFFSET_BY_MODEL[model],
    sitPelvisY: SIT_PELVIS_Y_BY_MODEL[model],
    initialized: false,
    wasCarrying: false,
    lastPoseMs: nowMillis(),
    currentYawRad: 0,
  };
}

function applyPoseQuatToBone(
  bound: BoundBone,
  poseQuat: THREE.Quaternion,
): void {
  bound.bone.quaternion
    .copy(bound.restQuat)
    .multiply(bound.worldBindQuatInv)
    .multiply(poseQuat)
    .multiply(bound.worldBindQuat);
}

function mountRiggedFigureFromTemplates(
  figure: ArticulatedHumanWorker,
  spec: FigureAppearanceSpec,
  templates: LivingAssetTemplates,
): void {
  const humanScene = templates.humanScenes[spec.model];
  const sourceArmature = humanScene.getObjectByName("human_armature");
  if (!sourceArmature) return;

  const armature = cloneOwnedLivingSubtree(sourceArmature);
  armature.position.set(0, 0, 0);
  armature.quaternion.identity();
  armature.scale.setScalar(1);
  armature.updateMatrixWorld(true);

  const bones = new Map<string, BoundBone>();
  const skinnedMeshes: THREE.SkinnedMesh[] = [];

  armature.traverse((node) => {
    if (node instanceof THREE.Bone) {
      const worldBindQuat = new THREE.Quaternion();
      node.getWorldQuaternion(worldBindQuat);
      const parentWorldBindQuat = new THREE.Quaternion();
      if (node.parent) node.parent.getWorldQuaternion(parentWorldBindQuat);
      bones.set(node.name, {
        bone: node,
        restPos: node.position.clone(),
        restQuat: node.quaternion.clone(),
        worldBindQuat,
        worldBindQuatInv: worldBindQuat.clone().invert(),
        parentWorldBindQuatInv: parentWorldBindQuat.invert(),
      });
    }
    if (node instanceof THREE.SkinnedMesh) {
      skinnedMeshes.push(node);
    }
  });
  const linedMeshes = applyFigureCelLook(armature, {
    accent: spec.accentColor,
    ...(spec.coat === undefined
      ? {}
      : { jacket: spec.coat.color, trim: spec.coat.trimColor }),
    ...(spec.hair === undefined ? {} : { hair: spec.hair }),
  });

  const isChef = spec.role === "patissier";
  for (const name of CHEF_ONLY_MESHES) {
    const part = armature.getObjectByName(name);
    if (part) part.visible = isChef;
  }
  for (const name of VISITOR_ONLY_MESHES) {
    const part = armature.getObjectByName(name);
    if (part) part.visible = !isChef;
  }
  const faceOpen = armature.getObjectByName("mesh_face");
  const faceBlink = armature.getObjectByName("mesh_face_blink");
  const lashInk = armature.getObjectByName("mesh_lash_ink");
  if (faceBlink !== undefined) faceBlink.visible = false;
  addFigureInkLines(linedMeshes);

  const propName = isChef ? "prop_chef_vessel" : "prop_visitor_ballotin";
  const propTemplate = humanScene.getObjectByName(propName);
  if (propTemplate && figure.carriedItemGroup.children.length === 0) {
    const propClone = cloneOwnedLivingSubtree(propTemplate);
    propClone.position.set(0, 0, 0);
    propClone.quaternion.identity();
    figure.carriedItemGroup.add(propClone);
  }

  const jointPairs: ReadonlyArray<readonly [string, THREE.Group]> = [
    ["pelvis", figure.pelvisGroup],
    ["spine", figure.spinePivot],
    ["left_hip", figure.leftHipPivot],
    ["right_hip", figure.rightHipPivot],
    ["left_knee", figure.leftKneePivot],
    ["right_knee", figure.rightKneePivot],
    ["left_ankle", figure.leftAnklePivot],
    ["right_ankle", figure.rightAnklePivot],
    ["left_shoulder", figure.leftShoulderPivot],
    ["right_shoulder", figure.rightShoulderPivot],
    ["left_elbow", figure.leftElbowPivot],
    ["right_elbow", figure.rightElbowPivot],
    ["left_wrist", figure.leftWristPivot],
    ["right_wrist", figure.rightWristPivot],
  ];

  const pelvisBound = bones.get("pelvis");
  const neckBound = bones.get("neck");
  const headBound = bones.get("head");
  const apronFrontBound = bones.get("apron_front");

  let isBlinking = false;
  let lastPhase: number | null = null;
  let lastPhaseChangeMs: number | null = null;
  let blinkStep = spec.blinkSeed * 31 + 7;
  let nextBlinkStartMs: number | null = null;
  let blinkEndMs = 0;

  const nextBlinkIntervalMs = (): number => {
    blinkStep += 1;
    return (
      BLINK_INTERVAL_MIN_MS +
      blinkHash(blinkStep) * (BLINK_INTERVAL_MAX_MS - BLINK_INTERVAL_MIN_MS)
    );
  };

  const nextBlinkDurationMs = (): number => {
    blinkStep += 1;
    return (
      BLINK_DURATION_MIN_MS +
      blinkHash(blinkStep) * (BLINK_DURATION_MAX_MS - BLINK_DURATION_MIN_MS)
    );
  };

  const setBlinking = (closed: boolean): void => {
    if (closed === isBlinking) return;
    isBlinking = closed;
    if (faceOpen !== undefined) faceOpen.visible = !closed;
    if (faceBlink !== undefined) faceBlink.visible = closed;
    if (lashInk !== undefined) lashInk.visible = !closed;
  };

  const updateBlink = (
    phase: number | undefined,
    disableBlink: boolean,
  ): void => {
    if (faceOpen === undefined || faceBlink === undefined) return;
    if (disableBlink || phase === undefined || phase === 0) {
      lastPhase = phase ?? null;
      lastPhaseChangeMs = null;
      nextBlinkStartMs = null;
      setBlinking(false);
      return;
    }
    const nowMs = nowMillis();
    if (lastPhase === null) {
      lastPhase = phase;
      setBlinking(false);
      return;
    }
    if (phase !== lastPhase) {
      lastPhase = phase;
      lastPhaseChangeMs = nowMs;
    }
    const animating =
      lastPhaseChangeMs !== null &&
      nowMs - lastPhaseChangeMs < ANIMATION_ACTIVE_WINDOW_MS;
    if (!animating) {
      nextBlinkStartMs = null;
      setBlinking(false);
      return;
    }
    if (nextBlinkStartMs === null) {
      nextBlinkStartMs =
        nowMs +
        600 +
        blinkHash(spec.blinkSeed * 17 + 3) * (BLINK_INTERVAL_MAX_MS - 600);
      blinkEndMs = nextBlinkStartMs + nextBlinkDurationMs();
    }
    if (nowMs >= blinkEndMs) {
      nextBlinkStartMs = nowMs + nextBlinkIntervalMs();
      blinkEndMs = nextBlinkStartMs + nextBlinkDurationMs();
    }
    setBlinking(nowMs >= nextBlinkStartMs && nowMs < blinkEndMs);
  };

  const syncFromPivots = (phase?: number, disableBlink = false): void => {
    for (const [boneName, pivot] of jointPairs) {
      const bound = bones.get(boneName);
      if (bound !== undefined) {
        applyPoseQuatToBone(bound, pivot.quaternion);
      }
    }
    if (pelvisBound !== undefined) {
      TMP_VEC.set(
        figure.pelvisGroup.position.x,
        figure.pelvisGroup.position.y - PELVIS_REST_Y,
        figure.pelvisGroup.position.z,
      ).applyQuaternion(pelvisBound.parentWorldBindQuatInv);
      pelvisBound.bone.position.copy(pelvisBound.restPos).add(TMP_VEC);
    }
    if (apronFrontBound !== undefined) {
      const leftHipX = TMP_EULER.setFromQuaternion(
        figure.leftHipPivot.quaternion,
        "XYZ",
      ).x;
      const rightHipX = TMP_EULER.setFromQuaternion(
        figure.rightHipPivot.quaternion,
        "XYZ",
      ).x;
      const pitch = apronFrontPitchRad(leftHipX, rightHipX);
      TMP_QUAT_A.setFromAxisAngle(X_AXIS, pitch);
      applyPoseQuatToBone(apronFrontBound, TMP_QUAT_A);
    }
    // Distribute neckPivot rotation organically between cervical neck (40%) and skull base (60%)
    if (neckBound !== undefined) {
      TMP_QUAT_A.slerpQuaternions(
        IDENTITY_QUAT,
        figure.neckPivot.quaternion,
        0.4,
      );
      applyPoseQuatToBone(neckBound, TMP_QUAT_A);
    }
    if (headBound !== undefined) {
      TMP_QUAT_B.slerpQuaternions(
        IDENTITY_QUAT,
        figure.neckPivot.quaternion,
        0.6,
      );
      applyPoseQuatToBone(headBound, TMP_QUAT_B);
    }
    updateBlink(phase, disableBlink);
    armature.updateMatrixWorld(true);
    for (const sm of skinnedMeshes) {
      sm.skeleton.update();
    }
  };

  figure.root.add(armature);
  rigControllers.set(figure, { syncFromPivots });
  syncFromPivots();
}

function buildRiggedFigure(
  name: string,
  userData: Record<string, unknown>,
  spec: FigureAppearanceSpec,
): ArticulatedHumanWorker {
  const root = new THREE.Group();
  root.name = name;
  root.userData = userData;

  const pelvisGroup = new THREE.Group();
  pelvisGroup.name = "pelvis";
  pelvisGroup.position.set(0, PELVIS_REST_Y, 0);
  root.add(pelvisGroup);

  const buildLegPivots = (side: -1 | 1) => {
    const hipPivot = new THREE.Group();
    hipPivot.name = side < 0 ? "left-hip" : "right-hip";
    hipPivot.position.set(side * 0.086, -0.02, 0);

    const kneePivot = new THREE.Group();
    kneePivot.name = side < 0 ? "left-knee" : "right-knee";
    kneePivot.position.set(0, -0.37, 0.004);
    hipPivot.add(kneePivot);

    const anklePivot = new THREE.Group();
    anklePivot.name = side < 0 ? "left-ankle" : "right-ankle";
    anklePivot.position.set(0, -0.365, -0.004);
    kneePivot.add(anklePivot);

    pelvisGroup.add(hipPivot);
    return { hipPivot, kneePivot, anklePivot };
  };

  const leftLeg = buildLegPivots(-1);
  const rightLeg = buildLegPivots(1);

  const spinePivot = new THREE.Group();
  spinePivot.name = "spine";
  spinePivot.position.set(0, 0.05, 0);
  pelvisGroup.add(spinePivot);

  const neckPivot = new THREE.Group();
  neckPivot.name = "neck";
  neckPivot.position.set(0, 0.445, 0.004);
  spinePivot.add(neckPivot);

  const buildArmPivots = (side: -1 | 1) => {
    const shoulderPivot = new THREE.Group();
    shoulderPivot.name = side < 0 ? "left-shoulder" : "right-shoulder";
    shoulderPivot.position.set(side * 0.172, 0.385, -0.006);

    const elbowPivot = new THREE.Group();
    elbowPivot.name = side < 0 ? "left-elbow" : "right-elbow";
    elbowPivot.position.set(side * 0.008, -0.25, 0.002);
    shoulderPivot.add(elbowPivot);

    const wristPivot = new THREE.Group();
    wristPivot.name = side < 0 ? "left-wrist" : "right-wrist";
    wristPivot.position.set(side * 0.002, -0.22, 0.01);
    elbowPivot.add(wristPivot);

    spinePivot.add(shoulderPivot);
    return { shoulderPivot, elbowPivot, wristPivot };
  };

  const leftArm = buildArmPivots(-1);
  const rightArm = buildArmPivots(1);

  const poseState = createFigurePoseState(spec.model, spec.role, userData);

  const carriedItemGroup = new THREE.Group();
  carriedItemGroup.name = "carried-vessel";
  carriedItemGroup.position.set(...poseState.carryOffset);
  carriedItemGroup.visible = false;
  spinePivot.add(carriedItemGroup);

  root.add(buildContactShadowPad(0.46, 0.44, 0.24));

  const figure: ArticulatedHumanWorker = {
    root,
    pelvisGroup,
    spinePivot,
    neckPivot,
    leftHipPivot: leftLeg.hipPivot,
    rightHipPivot: rightLeg.hipPivot,
    leftKneePivot: leftLeg.kneePivot,
    rightKneePivot: rightLeg.kneePivot,
    leftAnklePivot: leftLeg.anklePivot,
    rightAnklePivot: rightLeg.anklePivot,
    leftShoulderPivot: leftArm.shoulderPivot,
    rightShoulderPivot: rightArm.shoulderPivot,
    leftElbowPivot: leftArm.elbowPivot,
    rightElbowPivot: rightArm.elbowPivot,
    leftWristPivot: leftArm.wristPivot,
    rightWristPivot: rightArm.wristPivot,
    carriedItemGroup,
  };

  poseStates.set(figure, poseState);

  withLivingAssets((templates) => {
    mountRiggedFigureFromTemplates(figure, spec, templates);
  });

  return figure;
}

export function buildArticulatedHumanWorker(
  workerIndex: number,
  accentColor?: number | string,
): ArticulatedHumanWorker {
  let resolvedIndex = workerIndex;
  let resolvedAccent = accentColor;
  if (
    typeof accentColor === "number" &&
    Number.isInteger(accentColor) &&
    accentColor >= 0 &&
    accentColor < 64 &&
    workerIndex > 0xff
  ) {
    resolvedIndex = accentColor;
    resolvedAccent = workerIndex;
  }
  const safeIndex = Math.max(0, Math.floor(Math.abs(resolvedIndex)));
  const model: FigureModel = safeIndex % 2 === 0 ? 0 : 1;
  const accent =
    resolvedAccent ??
    WORKER_ACCENT_HEX[safeIndex % WORKER_ACCENT_HEX.length] ??
    0x3f72af;
  const hair = pickWorkerHair(safeIndex, model);

  return buildRiggedFigure(
    `human-worker-${safeIndex}`,
    {
      figureKind: "human-patissier",
      workerIndex: safeIndex,
    },
    {
      role: "patissier",
      model,
      accentColor: accent,
      blinkSeed: safeIndex,
      ...(hair === undefined ? {} : { hair }),
    },
  );
}

export function poseArticulatedHumanWorker(
  figure: ArticulatedHumanWorker,
  options: HumanWorkerPoseOptions,
): void {
  let state = poseStates.get(figure);
  if (state === undefined) {
    state = createFigurePoseState(0, "patissier", figure.root.userData);
    poseStates.set(figure, state);
  }

  const nowMs = nowMillis();
  const reduced = options.reducedMotion === true;
  const explicitSnap =
    options.dtSeconds !== undefined &&
    (!Number.isFinite(options.dtSeconds) || options.dtSeconds <= 0);
  let dt = 0;
  if (options.dtSeconds !== undefined) {
    dt = Number.isFinite(options.dtSeconds)
      ? Math.max(0, options.dtSeconds)
      : 0;
  } else if (state.initialized) {
    dt = Math.max(0, (nowMs - state.lastPoseMs) / 1000);
  }
  state.lastPoseMs = nowMs;

  const snap = !state.initialized || reduced || explicitSnap;
  const poseAlpha = snap
    ? 1
    : dt <= 0
      ? 0
      : 1 - Math.exp(-dt / POSE_DAMP_TAU_SECONDS);
  const yawAlpha = snap
    ? 1
    : dt <= 0
      ? 0
      : 1 - Math.exp(-dt / YAW_DAMP_TAU_SECONDS);

  if (snap) {
    state.currentYawRad = options.facingYawRad;
  } else if (yawAlpha > 0) {
    state.currentYawRad +=
      wrapAngleDelta(options.facingYawRad - state.currentYawRad) * yawAlpha;
  }
  figure.root.rotation.y = state.currentYawRad;
  figure.carriedItemGroup.visible = options.carrying;

  const sitting = options.sitting === true && !options.walking;
  const cycle = options.phase;
  const sinA = Math.sin(cycle);
  const cosA = Math.cos(cycle);
  const idlePhase = cycle * state.idleTempo + state.idlePhaseOffset;
  const breath = reduced ? 0 : Math.sin(idlePhase * 0.55);
  const sway = reduced ? 0 : Math.sin(idlePhase * 0.32);
  const twist = reduced ? 0 : Math.sin(idlePhase * 0.23);

  const lookYaw = reduced
    ? 0
    : THREE.MathUtils.clamp(
        options.lookAtYawRad ?? 0,
        -MAX_LOOK_YAW_RAD,
        MAX_LOOK_YAW_RAD,
      );
  const lookPitch = reduced
    ? 0
    : THREE.MathUtils.clamp(
        options.lookAtPitchRad ?? 0,
        -MAX_LOOK_PITCH_RAD,
        MAX_LOOK_PITCH_RAD,
      );

  let targetPelvisY = PELVIS_REST_Y;
  if (sitting) {
    targetPelvisY = state.sitPelvisY;
    blendPivotEuler(figure.pelvisGroup, 0, twist * 0.015, 0, poseAlpha, snap);

    blendPivotEuler(figure.leftHipPivot, -1.46, 0.05, 0, poseAlpha, snap);
    blendPivotEuler(figure.rightHipPivot, -1.46, -0.05, 0, poseAlpha, snap);
    blendPivotEuler(figure.leftKneePivot, 1.46, 0, 0, poseAlpha, snap);
    blendPivotEuler(figure.rightKneePivot, 1.46, 0, 0, poseAlpha, snap);
    blendPivotEuler(figure.leftAnklePivot, 0.02, 0, 0, poseAlpha, snap);
    blendPivotEuler(figure.rightAnklePivot, 0.02, 0, 0, poseAlpha, snap);

    blendPivotEuler(
      figure.spinePivot,
      0.03 + breath * 0.012,
      twist * 0.024,
      sway * 0.015,
      poseAlpha,
      snap,
    );
    blendPivotEuler(
      figure.neckPivot,
      0.03 + breath * 0.008 + lookPitch,
      lookYaw,
      -sway * 0.01,
      poseAlpha,
      snap,
    );
  } else if (options.walking) {
    const stride = sinA * 0.42;
    const leftLift = Math.max(0, cosA);
    const rightLift = Math.max(0, -cosA);

    targetPelvisY = PELVIS_REST_Y - Math.abs(sinA) * 0.018;
    blendPivotEuler(figure.pelvisGroup, 0, stride * 0.12, 0, poseAlpha, snap);

    blendPivotEuler(figure.leftHipPivot, -stride, 0, 0, poseAlpha, snap);
    blendPivotEuler(figure.rightHipPivot, stride, 0, 0, poseAlpha, snap);

    blendPivotEuler(
      figure.leftKneePivot,
      0.08 + leftLift * 0.56,
      0,
      0,
      poseAlpha,
      snap,
    );
    blendPivotEuler(
      figure.rightKneePivot,
      0.08 + rightLift * 0.56,
      0,
      0,
      poseAlpha,
      snap,
    );

    blendPivotEuler(
      figure.leftAnklePivot,
      -leftLift * 0.22 + stride * 0.18,
      0,
      0,
      poseAlpha,
      snap,
    );
    blendPivotEuler(
      figure.rightAnklePivot,
      -rightLift * 0.22 - stride * 0.18,
      0,
      0,
      poseAlpha,
      snap,
    );

    blendPivotEuler(
      figure.spinePivot,
      options.carrying ? 0.08 : 0.05,
      -stride * 0.16,
      sinA * 0.025,
      poseAlpha,
      snap,
    );
    blendPivotEuler(
      figure.neckPivot,
      0.04 + lookPitch,
      stride * 0.08 + lookYaw,
      0,
      poseAlpha,
      snap,
    );
  } else {
    targetPelvisY = PELVIS_REST_Y;
    blendPivotEuler(
      figure.pelvisGroup,
      0,
      options.working ? 0 : twist * 0.02,
      0,
      poseAlpha,
      snap,
    );

    blendPivotEuler(figure.leftHipPivot, -0.03, 0, 0, poseAlpha, snap);
    blendPivotEuler(figure.rightHipPivot, 0.03, 0, 0, poseAlpha, snap);
    blendPivotEuler(figure.leftKneePivot, 0.06, 0, 0, poseAlpha, snap);
    blendPivotEuler(figure.rightKneePivot, 0.06, 0, 0, poseAlpha, snap);
    blendPivotEuler(figure.leftAnklePivot, -0.03, 0, 0, poseAlpha, snap);
    blendPivotEuler(figure.rightAnklePivot, -0.03, 0, 0, poseAlpha, snap);

    blendPivotEuler(
      figure.spinePivot,
      (options.working ? 0.11 : 0.03) + breath * 0.013,
      options.working ? sinA * 0.06 : twist * 0.03,
      sway * (options.working ? 0.012 : 0.02),
      poseAlpha,
      snap,
    );
    blendPivotEuler(
      figure.neckPivot,
      (options.working ? 0.16 : 0.04) + breath * 0.008 + lookPitch,
      (options.working ? cosA * 0.08 : 0) + lookYaw,
      options.working ? 0 : -sway * 0.012,
      poseAlpha,
      snap,
    );
  }

  if (snap) {
    figure.pelvisGroup.position.y = targetPelvisY;
  } else {
    figure.pelvisGroup.position.y = THREE.MathUtils.lerp(
      figure.pelvisGroup.position.y,
      targetPelvisY,
      poseAlpha,
    );
  }

  if (options.carrying) {
    const carryBob = reduced ? 0 : Math.sin(cycle * 2) * 0.03;
    blendPivotEuler(
      figure.leftShoulderPivot,
      -0.42 + carryBob,
      0.18,
      0.08,
      poseAlpha,
      snap,
    );
    blendPivotEuler(
      figure.rightShoulderPivot,
      -0.42 - carryBob,
      -0.18,
      -0.08,
      poseAlpha,
      snap,
    );
    blendPivotEuler(figure.leftElbowPivot, -1.02, 0.24, 0, poseAlpha, snap);
    blendPivotEuler(figure.rightElbowPivot, -1.02, -0.24, 0, poseAlpha, snap);
    blendPivotEuler(figure.leftWristPivot, 0.15, 0, -0.25, poseAlpha, snap);
    blendPivotEuler(figure.rightWristPivot, 0.15, 0, 0.25, poseAlpha, snap);

    TMP_CARRY_TARGET.set(
      state.carryOffset[0],
      state.carryOffset[1] + carryBob * 0.2,
      state.carryOffset[2],
    );
    if (snap || !state.wasCarrying) {
      figure.carriedItemGroup.position.copy(TMP_CARRY_TARGET);
    } else {
      figure.carriedItemGroup.position.lerp(TMP_CARRY_TARGET, poseAlpha);
    }
  } else if (options.working && !options.walking) {
    const leftReach = reduced ? 0 : Math.sin(cycle) * 0.16;
    const rightReach = reduced ? 0 : Math.cos(cycle * 1.3) * 0.18;
    blendPivotEuler(
      figure.leftShoulderPivot,
      -0.48 + leftReach * 0.5,
      0.16,
      0.06,
      poseAlpha,
      snap,
    );
    blendPivotEuler(
      figure.rightShoulderPivot,
      -0.52 + rightReach * 0.5,
      -0.16,
      -0.06,
      poseAlpha,
      snap,
    );
    blendPivotEuler(
      figure.leftElbowPivot,
      -0.88 - leftReach * 0.4,
      0.18,
      0,
      poseAlpha,
      snap,
    );
    blendPivotEuler(
      figure.rightElbowPivot,
      -0.92 - rightReach * 0.4,
      -0.18,
      0,
      poseAlpha,
      snap,
    );
    blendPivotEuler(
      figure.leftWristPivot,
      0.12,
      leftReach * 0.3,
      0,
      poseAlpha,
      snap,
    );
    blendPivotEuler(
      figure.rightWristPivot,
      0.12,
      -rightReach * 0.3,
      0,
      poseAlpha,
      snap,
    );
  } else if (options.walking) {
    const armSwing = sinA * 0.34;
    blendPivotEuler(
      figure.leftShoulderPivot,
      armSwing - 0.08,
      0,
      0.05,
      poseAlpha,
      snap,
    );
    blendPivotEuler(
      figure.rightShoulderPivot,
      -armSwing - 0.08,
      0,
      -0.05,
      poseAlpha,
      snap,
    );
    blendPivotEuler(
      figure.leftElbowPivot,
      -0.28 - Math.max(0, -armSwing) * 0.35,
      0,
      0,
      poseAlpha,
      snap,
    );
    blendPivotEuler(
      figure.rightElbowPivot,
      -0.28 - Math.max(0, armSwing) * 0.35,
      0,
      0,
      poseAlpha,
      snap,
    );
    blendPivotEuler(figure.leftWristPivot, 0, 0, 0, poseAlpha, snap);
    blendPivotEuler(figure.rightWristPivot, 0, 0, 0, poseAlpha, snap);
  } else if (sitting) {
    blendPivotEuler(
      figure.leftShoulderPivot,
      -0.24 + breath * 0.012,
      0.1,
      0.08 + breath * 0.008,
      poseAlpha,
      snap,
    );
    blendPivotEuler(
      figure.rightShoulderPivot,
      -0.24 + breath * 0.012,
      -0.1,
      -0.08 - breath * 0.008,
      poseAlpha,
      snap,
    );
    blendPivotEuler(figure.leftElbowPivot, -1.1, 0.14, 0, poseAlpha, snap);
    blendPivotEuler(figure.rightElbowPivot, -1.1, -0.14, 0, poseAlpha, snap);
    blendPivotEuler(figure.leftWristPivot, 0.14, 0, -0.08, poseAlpha, snap);
    blendPivotEuler(figure.rightWristPivot, 0.14, 0, 0.08, poseAlpha, snap);
  } else {
    blendPivotEuler(
      figure.leftShoulderPivot,
      -0.12 + breath * 0.015,
      0.06,
      0.05 + breath * 0.01,
      poseAlpha,
      snap,
    );
    blendPivotEuler(
      figure.rightShoulderPivot,
      -0.12 + breath * 0.015,
      -0.06,
      -0.05 - breath * 0.01,
      poseAlpha,
      snap,
    );
    blendPivotEuler(
      figure.leftElbowPivot,
      -0.34 - breath * 0.012,
      0.08,
      0,
      poseAlpha,
      snap,
    );
    blendPivotEuler(
      figure.rightElbowPivot,
      -0.34 - breath * 0.012,
      -0.08,
      0,
      poseAlpha,
      snap,
    );
    blendPivotEuler(figure.leftWristPivot, 0, 0, 0, poseAlpha, snap);
    blendPivotEuler(figure.rightWristPivot, 0, 0, 0, poseAlpha, snap);
  }

  state.initialized = true;
  state.wasCarrying = options.carrying;
  rigControllers
    .get(figure)
    ?.syncFromPivots(options.phase, reduced || explicitSnap);
}

export function createPosedHumanWorkerGroup(
  workerIndex: number,
  options: HumanWorkerPoseOptions,
  accentColor?: number | string,
): THREE.Group {
  const figure = buildArticulatedHumanWorker(workerIndex, accentColor);
  poseArticulatedHumanWorker(figure, { ...options, dtSeconds: 0 });
  return figure.root;
}

export function buildArticulatedCustomerVisitor(
  customerIndex: number,
  coatColor?: number | string,
): ArticulatedHumanWorker {
  const safeIndex = Math.max(0, Math.floor(Math.abs(customerIndex)));
  const palette = pickVisitorPalette(safeIndex, coatColor);

  return buildRiggedFigure(
    `customer-visitor-${safeIndex}`,
    {
      figureKind: "customer-visitor",
      customerIndex: safeIndex,
    },
    {
      role: "visitor",
      model: palette.model,
      accentColor: palette.scarfColor,
      blinkSeed: safeIndex + 17,
      coat: { color: palette.coatColor, trimColor: palette.trimColor },
      hair: palette.hairColor,
    },
  );
}
