import * as THREE from "three";

/**
 * The one rule that frees a Three.js object (Refactor 18, step 9): its
 * geometry, its materials and the textures that they hold, a skeleton, and
 * the shadow map of a light. A sprite keeps its geometry, because every
 * sprite shares one. A texture that a cached model shares is uploaded again
 * when a live scene draws it. Use it on each node: `root.traverse(disposeObject)`.
 */
export function disposeObject(object: THREE.Object3D): void {
  if (object instanceof THREE.SkinnedMesh) object.skeleton.dispose();
  if (object instanceof THREE.Light) object.dispose();
  if (object instanceof THREE.Sprite) {
    disposeMaterial(object.material);
    return;
  }
  if (
    !(object instanceof THREE.Mesh) &&
    !(object instanceof THREE.Line) &&
    !(object instanceof THREE.Points)
  )
    return;
  object.geometry.dispose();
  const materials: readonly THREE.Material[] = Array.isArray(object.material)
    ? object.material
    : [object.material];
  for (const material of materials) disposeMaterial(material);
}

/** Frees `root` and every node under it. */
export function disposeTree(root: THREE.Object3D): void {
  root.traverse(disposeObject);
}

/** Frees a material and each texture in its slots or its uniforms. */
function disposeMaterial(material: THREE.Material): void {
  for (const value of Object.values(material))
    if (value instanceof THREE.Texture) value.dispose();
  if (material instanceof THREE.ShaderMaterial)
    for (const uniform of Object.values(material.uniforms))
      if (uniform.value instanceof THREE.Texture) uniform.value.dispose();
  material.dispose();
}
