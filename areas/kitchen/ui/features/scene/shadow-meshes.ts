import * as THREE from "three";

const FLOOR_SURFACE_NAMES = new Set([
  "storefront-sidewalk-apron",
  "storefront-street-gutter",
  "fujii-corner-road",
  "fujii-corner-road-line",
]);

/** Enables shadow casting and receiving on all opaque meshes under `root`. */
export function enableShadowMeshes(root: THREE.Object3D): void {
  root.traverse((node) => {
    if (!(node instanceof THREE.Mesh)) return;
    if (node.userData.excludeFromAo === true) return;
    const materials: readonly THREE.Material[] = Array.isArray(node.material)
      ? node.material
      : [node.material];
    const isTransparent = materials.some(
      (mat) => mat.transparent && mat.opacity < 0.85,
    );
    const isFloorSurface =
      node.name.startsWith("zone:") || FLOOR_SURFACE_NAMES.has(node.name);
    if (!isTransparent && !isFloorSurface) {
      node.castShadow = true;
    }
    node.receiveShadow = true;
  });
}

/** Retain the GLB's brushed grain and packed roughness/metal maps. */
export function prepareStationVisual(root: THREE.Object3D): void {
  enableShadowMeshes(root);
  const finishes = new Map<
    THREE.MeshStandardMaterial,
    THREE.MeshPhysicalMaterial
  >();
  for (const node of root.getObjectsByProperty("isMesh", true)) {
    if (!(node instanceof THREE.Mesh)) continue;
    const source = node.material;
    if (
      !(source instanceof THREE.MeshStandardMaterial) ||
      source instanceof THREE.MeshPhysicalMaterial ||
      !node.geometry.hasAttribute("uv") ||
      !/stainless|folded edge steel|champagne satin front fascia/i.test(
        source.name,
      )
    )
      continue;
    let finish = finishes.get(source);
    if (finish === undefined) {
      finish = new THREE.MeshPhysicalMaterial({
        name: source.name,
        color: source.color,
        map: source.map,
        normalMap: source.normalMap,
        normalScale: source.normalScale,
        metalnessMap: source.metalnessMap,
        roughnessMap: source.roughnessMap,
        aoMap: source.aoMap,
        side: source.side,
        metalness: source.metalness,
        roughness: source.roughness * 0.8,
        anisotropy: 0.55,
        anisotropyRotation: Math.PI / 2,
      });
      finishes.set(source, finish);
    }
    node.material = finish;
  }
}
