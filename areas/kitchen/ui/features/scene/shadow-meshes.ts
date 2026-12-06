import * as THREE from "three";

const FLOOR_SURFACE_NAMES = new Set([
  "storefront-sidewalk-apron",
  "storefront-street-gutter",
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
