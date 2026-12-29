import * as THREE from "three";
import { crust } from "./finishes.mjs";

const fresh = crust(false);
const baked = crust(true);
const tinMetal = new THREE.MeshStandardMaterial({
  color: 0xb4bcc0,
  metalness: 0.84,
  roughness: 0.27,
});
const tinWall = new THREE.CylinderGeometry(0.048, 0.045, 0.033, 144);
const wall = tinWall.attributes.position;
for (let i = 0; i < wall.count; i++) {
  const phase = Math.atan2(wall.getZ(i), wall.getX(i));
  const flute = 1 + 0.009 * Math.cos(36 * phase);
  wall.setX(i, wall.getX(i) * flute);
  wall.setZ(i, wall.getZ(i) * flute);
}
tinWall.computeVertexNormals();

export function makePie(cooked) {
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
  pie.add(tin);
  const pastry = cooked ? baked : fresh;
  const lid = new THREE.Mesh(new THREE.SphereGeometry(0.054, 40, 16), pastry);
  const dome = lid.geometry.attributes.position;
  for (let i = 0; i < dome.count; i++) {
    const x = dome.getX(i);
    const y = dome.getY(i);
    const ripple =
      0.00045 * Math.sin(240 * x + 2 * Math.sin(y * 126)) * Math.cos(197 * y);
    dome.setZ(i, dome.getZ(i) * 0.16 + ripple);
    lid.geometry.attributes.uv.setXY(i, 0.5 + x / 0.11, 0.5 + y / 0.11);
  }
  lid.geometry.computeVertexNormals();
  lid.position.z = 0.031;
  pie.add(lid);
  const crimp = new THREE.TorusGeometry(0.053, 0.0046, 10, 144);
  const points = crimp.attributes.position;
  for (let i = 0; i < points.count; i++) {
    const phase = Math.atan2(points.getY(i), points.getX(i));
    points.setZ(i, points.getZ(i) + 0.0015 * Math.cos(24 * phase));
  }
  crimp.computeVertexNormals();
  const rim = new THREE.Mesh(crimp, pastry);
  rim.position.z = 0.033;
  pie.add(rim);
  const slit = new THREE.MeshStandardMaterial({
    color: cooked ? 0x713110 : 0xb87b41,
  });
  for (const offset of [-0.012, 0, 0.012]) {
    const vent = new THREE.Mesh(new THREE.SphereGeometry(0.009, 12, 8), slit);
    vent.position.set(offset, 0, 0.03955 - Math.abs(offset) * 0.016);
    vent.scale.set(0.18, 1, 0.13);
    vent.rotation.z = -0.48;
    pie.add(vent);
  }
  for (const part of pie.children) part.castShadow = true;
  return pie;
}
