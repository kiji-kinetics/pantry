import * as THREE from "three";
import {
  ROBOTS,
  type RobotModel,
} from "@kiji-kinetics/bakery-model/bakery-robots";
import { loadVisual, preloadVisual } from "./asset-loader";
import fr10Url from "../../../../../assets/bakery-robots/fairino-fr10/robot.glb?url";
import fr5Url from "../../../../../assets/bakery-robots/fairino-fr5/robot.glb?url";
import fanucUrl from "../../../../../assets/bakery-robots/fanuc-crx10ial/robot.glb?url";
import dobotUrl from "../../../../../assets/bakery-robots/dobot-cr10/robot.glb?url";
import ur5eUrl from "../../../../../assets/bakery-robots/universal-robots-ur5e/robot.glb?url";
const ROBOT_URLS = {
  "fairino-fr10": fr10Url,
  "fairino-fr5": fr5Url,
  "fanuc-crx10ial": fanucUrl,
  "universal-robots-ur5e": ur5eUrl,
  "dobot-cr10": dobotUrl,
};

export function preloadRobotVisual(robot: RobotModel): void {
  preloadVisual(ROBOT_URLS[robot], ROBOTS[robot].glbSha256);
}

export async function loadRobotVisual(
  robot: RobotModel,
  signal: AbortSignal,
): Promise<THREE.Group> {
  const visual = await loadVisual(
    ROBOT_URLS[robot],
    ROBOTS[robot].glbSha256,
    signal,
  );
  if (robot === "fairino-fr5" || robot === "fairino-fr10") {
    visual.traverse(finishFairinoLink);
  }
  return visual;
}

// The CAD export has one mesh per link. Paint the existing end faces in
// link-local metres so the finishes move with the six verified joint frames.
function finishFairinoLink(node: THREE.Object3D): void {
  if (
    !(node instanceof THREE.Mesh) ||
    !(node.material instanceof THREE.MeshStandardMaterial)
  )
    return;
  const geometry: THREE.BufferGeometry = node.geometry;
  const bounds = geometry.boundingBox;
  if (bounds === null) return;
  const position = geometry.getAttribute("position");
  // A narrow texture keeps the paint edges sharp across long CAD triangles.
  const link = node.parent?.name.split("__").pop();
  const axis = link === "wrist1_link" || link === "wrist2_link" ? "z" : "y";
  const low = bounds.min[axis];
  const span = bounds.max[axis] - low;
  const uv = new THREE.BufferAttribute(new Float32Array(position.count * 2), 2);
  for (let i = 0; i < position.count; i += 1) {
    const value = axis === "z" ? position.getZ(i) : position.getY(i);
    uv.setXY(i, (value - low) / span, 0.5);
  }
  geometry.setAttribute("uv", uv);
  const width = 512;
  const pixels = new Uint8Array(width * 4);
  const enamel = 0xe2e7eb;
  const cap = 0x416883;
  const seal = 0x243343;
  const steel = 0x8999a7;
  for (let i = 0; i < width; i += 1) {
    const offset = (span * (i + 0.5)) / width;
    const fromEnd = span - offset;
    let color = enamel;
    switch (link) {
      case "base_link":
        if (offset < 0.021) color = steel;
        if (fromEnd < 0.004) color = seal;
        break;
      case "shoulder_link":
      case "upperarm_link":
        if (fromEnd < 0.006) color = cap;
        if (offset < 0.004) color = seal;
        break;
      case "forearm_link":
      case "wrist1_link":
        if (offset < 0.006) color = cap;
        break;
      case "wrist2_link":
        if (fromEnd < 0.006) color = cap;
        break;
      case "wrist3_link":
        color = fromEnd < 0.012 ? steel : seal;
        break;
    }
    pixels.set([color >> 16, (color >> 8) & 255, color & 255, 255], i * 4);
  }
  const map = new THREE.DataTexture(pixels, width, 1);
  map.colorSpace = THREE.SRGBColorSpace;
  map.magFilter = THREE.LinearFilter;
  map.needsUpdate = true;
  node.material.map = map;
  node.material.color.set(0xffffff);
  node.material.roughness = 0.31;
  node.material.metalness = link === "wrist3_link" ? 0.76 : 0.14;
}
