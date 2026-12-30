import * as THREE from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import {
  block,
  cylinder,
  finish,
} from "../../workflow-simulator/spatial/furniture-parts.ts";
import { steel } from "./finishes.mjs";

const jacket = finish(0x19212a, 0.1, 0.54);
const anodized = finish(0x405064, 0.67, 0.3);
const brass = finish(0xd89a48, 0.74, 0.29);
const pitch = 0.025;
const radius = 0.055;
const anchor = 0.81;
const count = 46;

// Each carriage takes up a fixed length of cable carrier. The return bend
// travels half the carriage displacement, so links roll over without stretching.
export class CableCarrier {
  constructor(beam, side) {
    this.side = side;
    const run = new THREE.Group();
    run.name = "Cable carrier";
    run.position.set(0, 0.257, 0.14);
    run.scale.x = side;
    beam.add(run);
    block(run, anodized, 0.96, 0.012, 0.063, 1.255, -0.02, 0);
    block(run, jacket, 0.05, 0.035, 0.06, anchor - 0.02, 0, 0);
    this.bracket = new THREE.Group();
    beam.add(this.bracket);
    block(this.bracket, anodized, 0.048, 0.262, 0.012, 0, 0.236, 0.184);
    block(this.bracket, anodized, 0.048, 0.025, 0.079, 0, 0.115, 0.15);
    block(
      this.bracket,
      jacket,
      0.035,
      0.035,
      0.077,
      -side * 0.012,
      0.367,
      0.15,
    );
    for (const x of [0.82, 1.24, 1.67]) {
      block(run, steel, 0.034, 0.05, 0.087, x, -0.045, -0.038);
    }
    this.links = new THREE.InstancedMesh(
      new RoundedBoxGeometry(pitch - 0.001, 0.027, 0.044, 1, 0.004),
      jacket,
      count,
    );
    this.pins = new THREE.InstancedMesh(
      new THREE.CylinderGeometry(0.004, 0.004, 0.046, 10).rotateX(Math.PI / 2),
      brass,
      count,
    );
    this.pose = new THREE.Matrix4();
    for (const mesh of [this.links, this.pins]) {
      mesh.frustumCulled = false;
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      run.add(mesh);
    }
  }

  update(railX) {
    this.bracket.position.x = railX;
    const turn = Math.PI * radius;
    const lower = (pitch * count - turn + this.side * railX - anchor) / 2;
    for (let i = 0; i < count; i++) {
      const s = (i + 0.5) * pitch - lower;
      const angle = THREE.MathUtils.clamp(s / radius, 0, Math.PI);
      const straight = Math.min(s, 0, turn - s);
      const x = anchor + lower + straight + radius * Math.sin(angle);
      this.pose.makeRotationZ(angle);
      this.pose.setPosition(x, radius * (1 - Math.cos(angle)), 0);
      this.links.setMatrixAt(i, this.pose);
      this.pins.setMatrixAt(i, this.pose);
    }
    this.links.instanceMatrix.needsUpdate = true;
    this.pins.instanceMatrix.needsUpdate = true;
  }

  dispose() {
    this.links.dispose();
    this.pins.dispose();
  }
}

// The lead and strain reliefs are fixed to the rotating tool, clear of the jaws.
export function dressTool(tool) {
  const path = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0.04, -0.126, 0),
    new THREE.Vector3(0.065, -0.13, 0),
    new THREE.Vector3(0.074, -0.17, -0.006),
    new THREE.Vector3(0.066, -0.215, -0.008),
    new THREE.Vector3(0.047, -0.226, 0.002),
    new THREE.Vector3(0.044, -0.249, 0.009),
  ]);
  tool.add(
    new THREE.Mesh(new THREE.TubeGeometry(path, 28, 0.0034, 10), jacket),
  );
  cylinder(tool, brass, 0.007, 0.012, 0.051, -0.126, 0).rotation.z =
    Math.PI / 2;
  cylinder(tool, steel, 0.007, 0.014, 0.044, -0.237, 0.009);
  cylinder(tool, anodized, 0.008, 0.008, 0.044, -0.23, 0.009);
  block(tool, anodized, 0.052, 0.094, 0.003, 0, -0.195, -0.027);
  for (const x of [-0.019, 0.019]) {
    for (const y of [-0.156, -0.233]) {
      cylinder(tool, steel, 0.0034, 0.002, x, y, -0.029).rotation.x =
        Math.PI / 2;
    }
  }
  for (const x of [-0.054, 0.054]) {
    for (const y of [-0.286, -0.256]) {
      cylinder(tool, steel, 0.0048, 0.003, x, y, -0.011).rotation.x =
        Math.PI / 2;
      cylinder(tool, jacket, 0.0022, 0.001, x, y, -0.013).rotation.x =
        Math.PI / 2;
    }
  }
}
