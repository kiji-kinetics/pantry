import * as THREE from "three";
import { crust } from "./finishes.mjs";

const fresh = crust(false);
const baked = crust(true);
const tinMetal = new THREE.MeshStandardMaterial({
  color: 0xb4bcc0,
  metalness: 0.84,
  roughness: 0.27,
  side: THREE.DoubleSide,
});
// A narrow contact shadow under the tin fills the sub-pixel gap that screen-space
// occlusion misses. The shadow travels with the measured tin, including slip.
function contactMaterial() {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 128;
  const ctx = canvas.getContext("2d");
  const shade = ctx.createRadialGradient(64, 64, 40, 64, 64, 64);
  shade.addColorStop(0, "rgba(18,12,7,.68)");
  shade.addColorStop(0.34, "rgba(18,12,7,.42)");
  shade.addColorStop(0.58, "rgba(18,12,7,.13)");
  shade.addColorStop(1, "rgba(18,12,7,0)");
  ctx.fillStyle = shade;
  ctx.fillRect(0, 0, 128, 128);
  return new THREE.MeshBasicMaterial({
    map: new THREE.CanvasTexture(canvas),
    transparent: true,
    depthWrite: false,
  });
}
const contact = contactMaterial();
const footprint = new THREE.PlaneGeometry(0.126, 0.126);
const tinWall = new THREE.CylinderGeometry(0.048, 0.045, 0.033, 144, 1, true);
const tinBase = new THREE.CircleGeometry(0.0455, 144);
const wall = tinWall.attributes.position;
for (let i = 0; i < wall.count; i++) {
  const phase = Math.atan2(wall.getZ(i), wall.getX(i));
  const flute = 1 + 0.009 * Math.cos(36 * phase);
  wall.setX(i, wall.getX(i) * flute);
  wall.setZ(i, wall.getZ(i) * flute);
}
tinWall.computeVertexNormals();

export function makeTin() {
  const pie = new THREE.Group();
  const tin = new THREE.Mesh(tinWall, tinMetal);
  const lip = new THREE.Mesh(
    new THREE.TorusGeometry(0.048, 0.0012, 8, 64),
    tinMetal,
  );
  lip.position.z = 0.0325;
  pie.add(lip);
  tin.rotation.x = Math.PI / 2;
  tin.position.z = 0.0165;
  const base = new THREE.Mesh(tinBase, tinMetal);
  base.position.z = 0.0005;
  base.receiveShadow = true;
  tin.receiveShadow = true;
  tin.castShadow = true;
  lip.castShadow = true;
  const shade = new THREE.Mesh(footprint, contact);
  shade.position.z = 0.00035;
  pie.add(tin, base, shade);
  return pie;
}

export function makePie(cooked, index = 0) {
  const pie = makeTin();
  const pastry = cooked ? baked : fresh;
  // Turn each pastry inside the tin, keeping the body pose and tin axis intact.
  const top = new THREE.Group();
  top.rotation.z = [0.04, -0.17, 0.21][index];
  pie.add(top);
  const lid = new THREE.Mesh(new THREE.SphereGeometry(0.054, 80, 36), pastry);
  const dome = lid.geometry.attributes.position;
  const angle = index * 2.3;
  for (let i = 0; i < dome.count; i++) {
    const x = dome.getX(i);
    const y = dome.getY(i);
    const ripple =
      0.00046 *
        Math.sin(240 * x + index + 2 * Math.sin(y * 126)) *
        Math.cos(197 * y) +
      0.00032 * Math.sin(77 * y + index) * Math.cos(105 * x + index);
    dome.setZ(i, dome.getZ(i) * 0.16 + ripple);
    const u = x * Math.cos(angle) - y * Math.sin(angle);
    const v = x * Math.sin(angle) + y * Math.cos(angle);
    lid.geometry.attributes.uv.setXY(i, 0.5 + u / 0.11, 0.5 + v / 0.11);
  }
  lid.geometry.computeVertexNormals();
  lid.position.z = 0.031;
  top.add(lid);
  const crimp = new THREE.TorusGeometry(0.053, 0.0046, 10, 144);
  const points = crimp.attributes.position;
  for (let i = 0; i < points.count; i++) {
    const phase = Math.atan2(points.getY(i), points.getX(i));
    const pinch = Math.cos(24 * phase + index + 0.25 * Math.sin(5 * phase));
    const radius = 0.985 + 0.015 * pinch;
    points.setXY(i, points.getX(i) * radius, points.getY(i) * radius);
    points.setZ(i, points.getZ(i) + 0.00165 * pinch);
    crimp.attributes.uv.setXY(
      i,
      0.5 + points.getX(i) / 0.114,
      0.5 + points.getY(i) / 0.114,
    );
  }
  crimp.computeVertexNormals();
  const rim = new THREE.Mesh(crimp, pastry);
  rim.position.z = 0.033;
  top.add(rim);
  const slit = new THREE.MeshStandardMaterial({
    color: cooked ? 0x713110 : 0xb87b41,
  });
  for (const offset of [-0.012, 0, 0.012]) {
    const vent = new THREE.Mesh(new THREE.SphereGeometry(0.009, 12, 8), slit);
    vent.position.set(offset, 0, 0.03955 - Math.abs(offset) * 0.016);
    vent.scale.set(0.18, 1, 0.13);
    vent.rotation.z = -0.48;
    top.add(vent);
  }
  for (const part of top.children) part.castShadow = true;
  return pie;
}
