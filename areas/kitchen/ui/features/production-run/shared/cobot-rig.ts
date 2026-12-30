import * as THREE from "three";
import { ROBOTS } from "@kiji-kinetics/bakery-model/bakery-robots";
import {
  fr10Links,
  fr10PoseIk,
  fr10ToolKinematics,
  fr10WristIk,
  type Fr10Link,
  type JointVector,
  type Pose7,
  type Vec3,
} from "@kiji-kinetics/production-simulation/kinematics/fr10";
import { enableSceneShadows, lerpVec3 } from "../appliance-sample-three";

export type Fr10Pivot = Readonly<{
  object: THREE.Object3D;
  axis: THREE.Vector3;
}>;

type Fr10Arm = Readonly<{
  solve(tool: Vec3, wristPitch?: number): JointVector;
  forward(
    joints: JointVector,
  ): Readonly<{ joints: JointVector; gripper: Pose7 }>;
}>;

type Fr10PoseArm = Readonly<{
  solve(tool: Vec3, yaw?: number, pitch?: number, roll?: number): JointVector;
  forward(
    joints: JointVector,
  ): Readonly<{ joints: JointVector; gripper: Pose7 }>;
}>;

export function fr10Arm(
  base: Vec3,
  solve: (base: Vec3) => Fr10Arm["solve"] = fr10WristIk,
  forward: (
    links: readonly Fr10Link[],
  ) => Fr10Arm["forward"] = fr10ToolKinematics,
): Fr10Arm {
  return { forward: forward(fr10Links(base)), solve: solve(base) };
}

export function fr10PoseArm(base: Vec3, tipOffsetM = 0.082): Fr10PoseArm {
  return {
    forward: fr10ToolKinematics(fr10Links(base)),
    solve: fr10PoseIk(base, tipOffsetM),
  };
}

type CobotPose = Readonly<{
  toolZUp: Vec3;
  wristPitchRad: number;
  fingerOpeningM: number;
  wristYawRad?: number;
  wristRollRad?: number;
}>;

export function lerpCobot<Cobot extends CobotPose>(
  a: Cobot,
  b: Cobot,
  u: number,
): Cobot {
  const lerp = THREE.MathUtils.lerp;
  return {
    ...b,
    toolZUp: lerpVec3(a.toolZUp, b.toolZUp, u),
    wristPitchRad: lerp(a.wristPitchRad, b.wristPitchRad, u),
    fingerOpeningM: lerp(a.fingerOpeningM, b.fingerOpeningM, u),
    ...(a.wristYawRad !== undefined && b.wristYawRad !== undefined
      ? { wristYawRad: lerp(a.wristYawRad, b.wristYawRad, u) }
      : {}),
    ...(a.wristRollRad !== undefined && b.wristRollRad !== undefined
      ? { wristRollRad: lerp(a.wristRollRad, b.wristRollRad, u) }
      : {}),
  };
}

export function fr10Pivots(
  visual: THREE.Object3D,
  skipMissing = false,
): Fr10Pivot[] {
  const pivots: Fr10Pivot[] = [];
  for (const joint of ROBOTS["fairino-fr10"].joints) {
    const object = visual.getObjectByName(joint.node);
    if (object === undefined) {
      if (skipMissing) {
        continue;
      }
      throw new Error("Robot visual has an incompatible joint hierarchy.");
    }
    pivots.push({ object, axis: new THREE.Vector3(...joint.axis) });
  }
  return pivots;
}

export function mountFr10Visual(
  robot: THREE.Object3D,
  visual: THREE.Object3D,
): Fr10Pivot[] {
  const pivots = fr10Pivots(visual);
  enableSceneShadows(visual);
  visual.rotation.x = Math.PI / 2;
  robot.add(visual);
  return pivots;
}

function poseFr10Joints(
  arm: Pick<Fr10Arm, "forward">,
  pivots: readonly Fr10Pivot[],
  gripper: THREE.Object3D,
  joints: JointVector,
): void {
  const fk = arm.forward(joints);
  for (const [index, pivot] of pivots.entries()) {
    const angle = fk.joints[index];
    if (angle !== undefined) {
      pivot.object.quaternion.setFromAxisAngle(pivot.axis, angle);
    }
  }
  gripper.position.set(fk.gripper[0], fk.gripper[1], fk.gripper[2]);
  gripper.quaternion.set(
    fk.gripper[4],
    fk.gripper[5],
    fk.gripper[6],
    fk.gripper[3],
  );
}

export function reachFr10(
  arm: Fr10Arm,
  pivots: readonly Fr10Pivot[],
  gripper: THREE.Object3D,
  tool: Vec3,
  wristPitch: number,
): void {
  poseFr10Joints(arm, pivots, gripper, arm.solve(tool, wristPitch));
}

export function reachFr10Pose(
  arm: Fr10PoseArm,
  pivots: readonly Fr10Pivot[],
  gripper: THREE.Object3D,
  cobot: CobotPose,
  defaultYaw = -Math.PI / 2,
): void {
  poseFr10Joints(
    arm,
    pivots,
    gripper,
    arm.solve(
      cobot.toolZUp,
      cobot.wristYawRad ?? defaultYaw,
      cobot.wristPitchRad,
      cobot.wristRollRad ?? 0,
    ),
  );
}

export function openFr10Fingers(
  leftFinger: THREE.Object3D,
  rightFinger: THREE.Object3D,
  openingM: number,
): void {
  leftFinger.position.set(0, 0.014 + openingM, 0);
  rightFinger.position.set(0, -0.014 - openingM, 0);
}

export function buildPaddedGripper(
  gripper: THREE.Object3D,
  leftFinger: THREE.Object3D,
  rightFinger: THREE.Object3D,
  fingers: Readonly<{ barX: number; padY: number }>,
): void {
  const bodyMat = new THREE.MeshStandardMaterial({
    color: 0x1e242b,
    roughness: 0.36,
    metalness: 0.55,
  });
  const padMat = new THREE.MeshStandardMaterial({
    color: 0x1a5661,
    roughness: 0.45,
    metalness: 0.15,
  });

  const palm = new THREE.Mesh(
    new THREE.BoxGeometry(0.065, 0.088, 0.044),
    bodyMat,
  );
  palm.position.set(0.025, 0, 0);
  gripper.add(palm);

  const fingerGeo = new THREE.BoxGeometry(0.072, 0.012, 0.026);
  const padGeo = new THREE.BoxGeometry(0.048, 0.006, 0.024);
  for (const [finger, side] of [
    [leftFinger, -1],
    [rightFinger, 1],
  ] as const) {
    const bar = new THREE.Mesh(fingerGeo, bodyMat);
    bar.position.set(fingers.barX, 0, 0);
    const pad = new THREE.Mesh(padGeo, padMat);
    pad.position.set(0.082, side * fingers.padY, 0);
    finger.add(bar, pad);
  }
}
