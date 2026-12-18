import { extrudeFloorPolygon } from "./floor-plan-geometry";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import * as THREE from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";

export function finish(color: number, metalness = 0, roughness = 0.48) {
  return new THREE.MeshStandardMaterial({ color, metalness, roughness });
}
export function block(
  parent: THREE.Group,
  material: THREE.Material,
  w: number,
  h: number,
  d: number,
  x: number,
  y: number,
  z: number,
  r = 0.002,
) {
  const mesh = new THREE.Mesh(new RoundedBoxGeometry(w, h, d, 2, r), material);
  mesh.position.set(x, y, z);
  parent.add(mesh);
  return mesh;
}

export function slab(
  parent: THREE.Group,
  poly: readonly (readonly [number, number])[],
  low: number,
  high: number,
  mat: THREE.Material,
) {
  const mesh = new THREE.Mesh(extrudeFloorPolygon(poly, high - low), mat);
  mesh.position.y = low;
  parent.add(mesh);
  return mesh;
}

/** Keep each building independently cullable. Its window frames and balcony
 * rails need one draw per finish, including in the six reflection views. */
export function batchStaticBoxes(block: THREE.Group): void {
  const batches = new Map<THREE.Material, THREE.BufferGeometry[]>();
  block.updateMatrixWorld(true);
  const inverse = block.matrixWorld.clone().invert();
  for (const node of block.getObjectsByProperty("isMesh", true)) {
    if (
      !(node instanceof THREE.Mesh) ||
      node.name !== "" ||
      !(node.geometry instanceof THREE.BoxGeometry) ||
      !(node.material instanceof THREE.Material)
    )
      continue;
    const batch = batches.get(node.material) ?? [];
    node.geometry.applyMatrix4(
      new THREE.Matrix4().multiplyMatrices(inverse, node.matrixWorld),
    );
    batch.push(node.geometry);
    batches.set(node.material, batch);
    node.removeFromParent();
  }
  for (const [material, parts] of batches) {
    const geometry = mergeGeometries(parts);
    for (const part of parts) part.dispose();
    block.add(new THREE.Mesh(geometry, material));
  }
}

export function cylinder(
  group: THREE.Group,
  material: THREE.Material,
  radius: number,
  height: number,
  x: number,
  y: number,
  z: number,
) {
  const mesh = new THREE.Mesh(
    new THREE.CylinderGeometry(radius, radius, height, 24),
    material,
  );
  mesh.position.set(x, y, z);
  group.add(mesh);
  return mesh;
}

// Equal arc-length spacing keeps the joints even around curved counters.
export function tiledFront(
  parent: THREE.Group,
  edge: THREE.Curve<THREE.Vector3>,
  base: number,
  height: number,
  rows: number,
  finish: "navy" | "celadon",
) {
  const staggered = finish === "navy";
  const width = edge.getLength();
  const count = Math.round(width / (staggered ? 0.1 : 0.047));
  const pitch = width / count;
  const rise = height / rows;
  const glaze = new THREE.MeshPhysicalMaterial({
    color: staggered ? 0x1b344e : 0x598970,
    roughness: 0.3,
    clearcoat: 0.58,
    clearcoatRoughness: 0.19,
  });
  glaze.name = finish + " glazed tile";
  const joint = staggered ? 0.004 : 0.002;
  const tileWidth = pitch - joint;
  const tiles = new THREE.InstancedMesh(
    new RoundedBoxGeometry(tileWidth, rise - joint, 0.021, 2, 0.0025),
    glaze,
    count * rows + (staggered ? Math.floor(rows / 2) : 0),
  );
  const transform = new THREE.Matrix4();
  const shade = new THREE.Color();
  let index = 0;
  for (let row = 0; row < rows; row++) {
    const stagger = staggered ? row % 2 : 0;
    for (let col = 0; col < count + stagger; col++) {
      const start = Math.max(0, col - stagger / 2);
      const end = Math.min(count, col + 1 - stagger / 2);
      const u = (start + end) / (2 * count);
      const tangent = edge.getTangentAt(u);
      const centre = edge.getPointAt(u);
      transform.makeRotationY(-Math.atan2(tangent.z, tangent.x));
      const span = (end - start) * pitch - joint;
      transform.scale(new THREE.Vector3(span / tileWidth, 1, 1));
      transform.setPosition(centre.x, base + rise * (row + 0.5), centre.z);
      tiles.setMatrixAt(index, transform);
      // A repeatable variation in the fired glaze.
      const tone = 0.94 + 0.1 * Math.sin(17.31 * index + row);
      tiles.setColorAt(index, shade.setRGB(tone, tone, tone));
      index++;
    }
  }
  tiles.name = finish + "-counter-tiles";
  parent.add(tiles);
}
