import * as THREE from "three";
import { ROBOTS } from "@kiji-kinetics/bakery-model/bakery-robots";
import { disposeObject } from "../../scene/dispose";
import { loadRobotVisual } from "../../scene/robot-visual";
import { enableShadowMeshes } from "../../scene/shadow-meshes";
import { batchStaticBoxes, block, cylinder, finish } from "./furniture-parts";

// Duke Scala wall-span study, in room metres. The bridge stops short of the hood.
const left = -2.462;
const right = -0.48;
const bridgeZ = -0.552;
const mountX = -1.785;
const mountY = 2.348;

export function addDukeGantry(root: THREE.Group, onVisualLoaded?: () => void) {
  const frame = new THREE.Group();
  frame.name = "duke-gantry";
  const linen = finish(0xe0cdb2, 0.12, 0.36);
  const ivory = finish(0xefe7d8, 0.13, 0.31);
  const steel = finish(0xb3bcc2, 0.65, 0.32);
  const gasket = finish(0x534e47);
  const light = new THREE.MeshStandardMaterial({
    emissive: 0xffe7bd,
    emissiveIntensity: 2,
  });
  block(frame, ivory, 4.86, 0.165, 0.16, 0, 2.515, 2.34, 0.012);
  block(frame, light, 4.66, 0.006, 0.022, 0, 2.43, 2.34);
  for (const sign of [-1, 1]) {
    block(frame, linen, 0.02, 0.214, 0.246, sign * 2.505, 2.508, 2.34);
    block(frame, linen, 0.094, 0.183, 0.189, sign * 2.449, 2.515, 2.34, 0.009);
  }
  for (const x of [left, right]) {
    const inward = x === left ? 1 : -1;
    block(frame, linen, 0.106, 0.104, 5.36, x, 2.54, -0.42, 0.014);
    block(frame, steel, 0.005, 0.036, 5.32, x + inward * 0.053, 2.54, -0.42);
    block(
      frame,
      linen,
      0.232,
      0.146,
      0.02,
      x === left ? x + 0.066 : x,
      2.54,
      -3.185,
    );
    block(
      frame,
      linen,
      0.128,
      0.12,
      0.13,
      x === left ? x + 0.013 : x,
      2.54,
      -3.115,
      0.01,
    );
    block(
      frame,
      linen,
      0.083,
      0.113,
      0.302,
      x + inward * 0.088,
      2.54,
      bridgeZ,
      0.012,
    );
    for (const z of [-1.78, 1.34]) {
      block(frame, gasket, 0.06, 0.065, 0.046, x + inward * 0.084, 2.54, z);
    }
  }
  const mid = (left + right) / 2;
  const span = right - left - 0.14;
  block(frame, ivory, span, 0.088, 0.208, mid, 2.536, bridgeZ, 0.007);
  block(frame, light, span - 0.18, 0.006, 0.035, mid, 2.49, bridgeZ - 0.03);
  for (const side of [-1, 1]) {
    const guideZ = bridgeZ + side * 0.068;
    block(frame, steel, span - 0.08, 0.022, 0.024, mid, 2.484, guideZ);
    for (const offset of [-0.12, 0.12]) {
      block(frame, steel, 0.08, 0.046, 0.055, mountX + offset, 2.468, guideZ);
    }
  }
  block(frame, ivory, 0.37, 0.028, 0.272, mountX, 2.431, bridgeZ, 0.006);
  cylinder(frame, steel, 0.096, 0.07, mountX, mountY + 0.035, bridgeZ);
  batchStaticBoxes(frame);
  enableShadowMeshes(frame);
  root.add(frame);
  void addArm(root, frame, onVisualLoaded).catch(reportArmError);
}

function reportArmError(error: unknown) {
  console.error("Unable to load the Duke Scala gantry arm", error);
}

async function addArm(
  root: THREE.Group,
  frame: THREE.Group,
  onVisualLoaded?: () => void,
) {
  const arm = await loadRobotVisual(
    "fairino-fr10",
    new AbortController().signal,
  );
  if (root.userData.disposed) {
    arm.traverse(disposeObject);
    return;
  }
  arm.name = "duke-gantry-arm";
  arm.position.set(mountX, mountY, bridgeZ);
  arm.rotation.x = Math.PI;
  // Inverted FR10 with the tool vertical above the prep tray.
  const angles = [-1.87, -1.04, -1.42, -1.5 * Math.PI + 2.46, -Math.PI / 2, 0];
  for (const [index, joint] of ROBOTS["fairino-fr10"].joints.entries()) {
    arm
      .getObjectByName(joint.node)
      ?.setRotationFromAxisAngle(
        new THREE.Vector3(...joint.axis),
        angles[index]!,
      );
  }
  const wrist = arm.getObjectByName("fairino-fr10__end_link_frame");
  if (!wrist) throw new Error("FR10 wrist frame missing");
  const tool = new THREE.Group();
  tool.position.copy(wrist.getWorldPosition(new THREE.Vector3()));
  tool.position.y -= 0.106;
  const black = finish(0x283039);
  const metal = finish(0xbcc5cc, 0.55);
  cylinder(tool, black, 0.038, 0.036, 0, -0.018, 0);
  block(tool, metal, 0.064, 0.068, 0.119, 0, -0.067, 0, 0.007);
  block(tool, black, 0.061, 0.015, 0.115, 0, -0.107, 0);
  for (const sign of [-1, 1]) {
    block(tool, metal, 0.04, 0.058, 0.013, 0, -0.138, sign * 0.045);
    block(tool, black, 0.036, 0.03, 0.008, 0, -0.159, sign * 0.036);
  }
  enableShadowMeshes(tool);
  frame.add(arm, tool);
  onVisualLoaded?.();
}
