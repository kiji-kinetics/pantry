import * as THREE from "three";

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

export function disposeTree(root: THREE.Object3D): void {
  root.traverse(disposeObject);
}

function disposeMaterial(material: THREE.Material): void {
  for (const value of Object.values(material))
    if (value instanceof THREE.Texture) value.dispose();
  if (material instanceof THREE.ShaderMaterial)
    for (const uniform of Object.values(material.uniforms))
      if (uniform.value instanceof THREE.Texture) uniform.value.dispose();
  material.dispose();
}
