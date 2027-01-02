import * as THREE from "three";
import { GLTFExporter } from "three/addons/exporters/GLTFExporter.js";
import { exchange, duration } from "./exchange.mjs";

function exportMaterial(material) {
  const surface = new THREE.MeshStandardMaterial({
    color: material.color,
    map: material.map,
    emissive: material.emissive ?? 0,
    emissiveIntensity: material.emissiveIntensity ?? 0,
    side: THREE.DoubleSide,
    vertexColors: material.vertexColors,
    metalness: material.metalness ?? 0,
    metalnessMap: material.metalnessMap ?? null,
    roughness: material.roughness ?? 0.64,
    roughnessMap: material.roughnessMap ?? null,
    transparent: material.transparent,
    opacity: material.opacity,
  });
  surface.name = material.name || "Finish " + material.color.getHexString();
  return surface;
}
function poseGeometry(mesh) {
  const geometry = mesh.geometry.clone();
  const point = new THREE.Vector3();
  const positions = geometry.attributes.position;
  for (let i = 0; i < positions.count; i++) {
    mesh.getVertexPosition(i, point);
    positions.setXYZ(i, point.x, point.y, point.z);
  }
  geometry.deleteAttribute("skinIndex");
  geometry.deleteAttribute("skinWeight");
  geometry.morphAttributes = {};
  geometry.computeVertexNormals();
  return geometry;
}
function copyTree(node, objects, materials) {
  let part;
  if (node.isMesh) {
    if (node.name === "Contact shadow") return;
    if (node.material.side === THREE.BackSide || node.material.opacity === 0)
      return;
    if (!materials.has(node.material))
      materials.set(node.material, exportMaterial(node.material));
    part = new THREE.Mesh(
      node.isSkinnedMesh ? poseGeometry(node) : node.geometry,
      materials.get(node.material),
    );
  } else if (node.isLine || node.isSprite || node.isBone) return;
  else part = new THREE.Group();
  objects.set(node, part);
  part.name = node.name || "Detail";
  part.position.copy(node.position);
  part.quaternion.copy(node.quaternion);
  part.scale.copy(node.scale);
  for (const child of node.children) {
    if (!child.visible) continue;
    const item = copyTree(child, objects, materials);
    if (item) part.add(item);
  }
  return part;
}
function record(scene, objects) {
  const channels = [];
  for (const arm of [scene.loader, scene.unloader]) {
    channels.push([arm.trolley, "position", []]);
    channels.push([arm.head, "quaternion", []]);
    for (const joint of arm.joints) channels.push([joint, "quaternion", []]);
    for (const { jaw, pad } of arm.fingers) {
      channels.push([jaw, "position", []]);
      channels.push([pad, "position", []]);
      channels.push([pad, "scale", []]);
    }
  }
  for (const tray of [scene.fresh, scene.baked]) {
    for (const item of tray.bodies) {
      channels.push([item, "position", []]);
      channels.push([item, "quaternion", []]);
    }
    for (const end of tray.ends) channels.push([end, "quaternion", []]);
  }
  const { door, handle, swivel } = scene.latch;
  for (const part of [door, handle, swivel])
    channels.push([part, "quaternion", []]);
  const times = [];
  for (let frame = 0; frame <= duration * 24; frame++) {
    const time = frame / 24;
    scene.show(exchange(time));
    times.push(time);
    for (const [object, key, values] of channels)
      values.push(...object[key].toArray());
  }
  const tracks = [];
  for (const [object, key, values] of channels) {
    const Track =
      key === "quaternion"
        ? THREE.QuaternionKeyframeTrack
        : THREE.VectorKeyframeTrack;
    tracks.push(new Track(objects.get(object).uuid + "." + key, times, values));
  }
  return new THREE.AnimationClip("Kiji exchange", duration, tracks);
}
export async function exportBakery(scene, site) {
  const source = scene.room.room;
  source.updateMatrixWorld(true);
  scene.room.floor.name = "Oak floor";
  scene.room.roof.name = "Ceiling";
  const objects = new Map();
  const root = copyTree(source, objects, new Map());
  const clip = record(scene, objects);
  const data = await new GLTFExporter().parseAsync(root, {
    binary: true,
    animations: [clip],
    trs: true,
  });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([data], { type: "model/gltf-binary" }));
  a.download = site + ".glb";
  a.click();
  URL.revokeObjectURL(a.href);
}
