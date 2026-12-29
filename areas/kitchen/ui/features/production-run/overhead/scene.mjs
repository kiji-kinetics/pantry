import * as THREE from "three";
import {
  SpannerStationScene,
  loadMbco4OvenVisual,
  setMjPose,
} from "../shared/spanner-station-scene.ts";
import { loadRobotVisual } from "../../scene/robot-visual.ts";
import { takeOvenTray } from "../../scene/oven-visual.ts";
import { disposeObject } from "../../scene/dispose.ts";
import {
  block,
  cylinder,
  finish,
} from "../../workflow-simulator/spatial/furniture-parts.ts";
import { ovenGlbSha256 } from "../../../../../../assets/bakery-mujoco/two-arm-workcell/setup.json";
import { steel, studio, lightCell } from "./finishes.mjs";
import { makePie } from "./pie.mjs";
import { ParallelGripper } from "../../../../../../scripts/bakery-robots/gantry/gripper.mjs";
import {
  gripInterface,
  ovenLever,
  parallelClock,
} from "../../../../../../scripts/bakery-robots/gantry/transfer.mjs";
import { cell } from "../../../../../../scripts/bakery-robots/gantry/exchange.mjs";

const gripper = new ParallelGripper({ THREE, block, finish });

const navy = finish(0x213449, 0.45, 0.36);
const enamel = finish(0xe2e7e8, 0.23, 0.32);
const views = {
  overview: { position: [1.5, 3.02, 5.61], target: [0, 1.31, 0.32] },
  mouth: { position: [-0.69, 1.72, 1.86], target: [0, 1.27, 0.32] },
  rack: { position: [-2.32, 1.95, 2.02], target: [-0.9, 1.1, 0.1] },
  overhead: { position: [0, 5.8, 0.44], target: [0, 1, 0.4] },
  latch: { position: [-1.07, 1.55, 1.13], target: [-0.08, 1.28, 0.39] },
};
function group(parent, name) {
  const node = new THREE.Group();
  node.name = name;
  parent.add(node);
  return node;
}
function rail(parent, ceiling) {
  const beam = group(parent, "Beam");
  const { left, right, height, z } = cell.rail;
  beam.position.set((left + right) / 2, height, z);
  const length = right - left;
  for (let i = -9; i <= 9; i++) {
    const head = cylinder(beam, navy, 0.006, 0.003, i * 0.2, 0.206, 0.097);
    head.rotation.x = Math.PI / 2;
  }
  block(beam, enamel, length, 0.092, 0.192, 0, 0.184, 0);
  for (const sign of [-1, 1]) {
    block(beam, navy, length, 0.018, 0.025, 0, 0.137, sign * 0.072);
    block(beam, steel, length, 0.012, 0.009, 0, 0.178, sign * 0.097);
    const x = sign * (length / 2 - 0.13);
    const post = ceiling - height - 0.23;
    block(beam, steel, 0.086, post, 0.09, x, 0.23 + post / 2, 0);
    block(beam, navy, 0.18, 0.018, 0.2, x, ceiling - height - 0.01, 0);
    block(
      beam,
      navy,
      0.026,
      0.115,
      0.21,
      sign * (length / 2 - 0.013),
      0.178,
      0,
    );
  }
  return beam;
}
function carriage(parent, robot, name, color) {
  const trolley = group(parent, name);
  trolley.position.set(0, cell.rail.height, cell.rail.z);
  block(trolley, navy, 0.35, 0.025, 0.24, 0, 0.115, 0);
  block(
    trolley,
    finish(color, 0.26, 0.28),
    0.3,
    0.055,
    0.22,
    0,
    0.076,
    0,
    0.008,
  );
  block(trolley, steel, 0.224, 0.049, 0.212, 0, 0.0245, 0);
  const indicator = new THREE.MeshStandardMaterial({
    color: 0xdcfff1,
    emissive: 0x6de0c7,
    emissiveIntensity: 1.5,
  });
  block(trolley, navy, 0.082, 0.025, 0.005, 0, 0.076, 0.112);
  block(trolley, indicator, 0.062, 0.007, 0.003, 0, 0.076, 0.116);
  for (const x of [-0.123, 0.123]) {
    const screw = cylinder(trolley, steel, 0.007, 0.004, x, 0.076, 0.111);
    screw.rotation.x = Math.PI / 2;
  }
  trolley.add(robot);
  robot.rotation.x = Math.PI;
  const joints = [];
  for (let i = 1; i <= 6; i++)
    joints.push(robot.getObjectByName("fairino-fr10__j" + i));
  const mount = gripper.mountTool(joints.at(-1), parallelClock);
  const fingers = gripper.parallelHead(
    mount.tool,
    mount.seat,
    mount.steel,
    mount.dark,
    mount.orange,
  );
  return { trolley, joints, fingers, seat: mount.seat };
}
function move(arm, loads, a, b, u) {
  arm.trolley.position.x = THREE.MathUtils.lerp(a.rail, b.rail, u);
  for (const [i, joint] of arm.joints.entries()) {
    joint.rotation.set(0, THREE.MathUtils.lerp(a.angles[i], b.angles[i], u), 0);
  }
  for (const [i, finger] of arm.fingers.entries()) {
    const stroke = THREE.MathUtils.lerp(a.jaws[i], b.jaws[i], u);
    finger.jaw.position.x = finger.side * (0.05 - stroke);
  }
  for (const [i, body] of loads.entries()) {
    setMjPose(body, a.poses[i]);
    body.quaternion.normalize();
    if (u === 0) continue;
    setMjPose(nextPose, b.poses[i]);
    nextPose.quaternion.normalize();
    body.position.lerp(nextPose.position, u);
    body.quaternion.slerp(nextPose.quaternion, u);
  }
}
function tray(parent, baked) {
  const carrier = group(parent, baked ? "Baked" : "Fresh");
  const pan = group(carrier, "Tray");
  pan.rotation.x = Math.PI / 2;
  block(pan, steel, 0.4, 0.003, 0.3, 0, 0.0015, 0);
  for (const sign of [-1, 1]) {
    block(pan, steel, 0.4, 0.019, 0.004, 0, 0.0115, sign * 0.148);
    block(pan, steel, 0.004, 0.019, 0.292, sign * 0.198, 0.0115, 0);
  }
  block(pan, steel, 0.114, 0.022, 0.006, 0, 0.012, 0.151);
  gripper
    .addGripTab(pan)
    .position.set(0, gripInterface.tabHeight, gripInterface.tabDistance);
  const bodies = [carrier];
  for (let i = 0; i < 3; i++) {
    const pie = makePie(baked);
    pie.name = carrier.name + " pie " + (i + 1);
    parent.add(pie);
    bodies.push(pie);
  }
  return bodies;
}

const nextPose = new THREE.Object3D();

function station(parent, name, [x, y, z], width, depth) {
  const stand = group(parent, name);
  stand.position.set(x, 0, z);
  block(stand, steel, width, 0.048, depth, 0, y - 0.024, 0, 0.006);
  block(stand, navy, width - 0.02, 0.009, depth - 0.02, 0, y - 0.05, 0);
  for (const sign of [-1, 1]) {
    for (const side of [-1, 1]) {
      const legX = sign * (width / 2 - 0.044);
      const legZ = side * (depth / 2 - 0.046);
      block(stand, steel, 0.043, y - 0.103, 0.043, legX, (y + 0.007) / 2, legZ);
      cylinder(stand, steel, 0.014, 0.04, legX, 0.036, legZ);
      cylinder(stand, navy, 0.026, 0.018, legX, 0.009, legZ);
    }
  }
  block(stand, steel, width - 0.055, 0.026, depth - 0.06, 0, 0.17, 0);
  return stand;
}
function fitOven(parent, model) {
  takeOvenTray(model)?.traverse(disposeObject);
  // Mirror the oven only. This layout uses a right-hand hinge.
  model.scale.x = -1;
  model.position.set(-0.09, 0.85, -0.14);
  parent.add(model);
  const lamp = new THREE.PointLight(0xff9d3e, 0.55, 0.51, 1.65);
  lamp.position.set(-0.09, 1.32, 0.02);
  parent.add(lamp);
  const door = model.getObjectByName("mbco4_door");
  const handle = model.getObjectByName("mbco4_handle");
  const swivel = gripper.gripLever(handle, ovenLever);
  return { door, handle, swivel };
}
export class OverheadScene extends SpannerStationScene {
  constructor(container, replay, site = null) {
    super(container, views, "overview", {
      fov: 35,
      environment: "bakery",
      minDistance: 0.32,
      maxDistance: site ? 65 : 19,
    });
    lightCell(this.host, site);
    if (!site) studio(this.worldRoot);
    this.replay = replay;
    this.site = site;
    this.empty = false;
    this.root = group(this.host.scene, "Rail frame");
    this.beam = rail(this.root, site?.height ?? 2.7);
    const loads = group(this.root, "Tray contact replay");
    loads.rotation.x = -Math.PI / 2;
    this.fresh = tray(loads, false);
    this.baked = tray(loads, true);
    this.prep = station(
      this.root,
      "Prep",
      [cell.targets.Prep[0], cell.targets.Prep[1], -0.13],
      0.85,
      0.61,
    );
    this.stand = station(
      this.root,
      "Oven base",
      [-0.09, 0.85, -0.14],
      0.84,
      0.72,
    );
    this.rack = station(
      this.root,
      "Cooling rack",
      cell.targets.Rack,
      0.53,
      0.37,
    );
    for (const side of [-1, 1]) {
      for (const z of [-0.155, 0.155])
        block(this.rack, navy, 0.024, 0.79, 0.024, 0.244 * side, 0.616, z);
    }
    for (let i = 1; i <= 4; i++)
      block(this.rack, steel, 0.465, 0.015, 0.33, 0, 1.02 - i * 0.162, 0);
    if (!site) this.setCameraPreset("overview");
  }
  setCameraPreset(view) {
    this.host.resize();
    this.view = view;
    if (this.beam) this.beam.visible = view !== "overhead";
    const { target, position } = views[view];
    const center = new THREE.Vector3(...target);
    const eye = new THREE.Vector3(...position);
    const scale = Math.max(1, 1.37 / this.host.camera.aspect);
    this.host.moveCamera(
      eye.sub(center).multiplyScalar(scale).add(center),
      center,
      380,
    );
  }
  async loadParts(signal) {
    const [one, two, oven] = await Promise.all([
      loadRobotVisual("fairino-fr10", signal),
      loadRobotVisual("fairino-fr10", signal),
      loadMbco4OvenVisual(ovenGlbSha256, signal),
    ]);
    return { one, two, oven };
  }
  attach({ one, two, oven }) {
    this.loader = carriage(this.root, one, "Loader", 0x315bb0);
    this.unloader = carriage(this.root, two, "Unloader", 0x148979);
    // Bolt the unloading arm to its carriage a half turn around its downward base axis.
    two.rotation.set(Math.PI, -Math.PI, 0, "YXZ");
    this.oven = oven;
    this.latch = fitOven(this.root, oven);
    this.root.traverse(enableShadow);
  }
  show(frame) {
    const { frames, hz } = this.replay;
    const cursor = THREE.MathUtils.clamp(frame.time * hz, 0, frames.length - 1);
    const index = Math.floor(cursor);
    const a = frames[index];
    const b = frames[Math.min(index + 1, frames.length - 1)];
    const u = cursor - index;
    move(this.loader, this.fresh, a.loader, b.loader, u);
    move(this.unloader, this.baked, a.unloader, b.unloader, u);
    const { door, handle, swivel } = this.latch;
    const [hinge, latch, adapter] = a.oven;
    const [nextHinge, nextLatch, nextAdapter] = b.oven;
    door.rotation.y = -THREE.MathUtils.lerp(hinge, nextHinge, u);
    handle.rotation.z = THREE.MathUtils.lerp(latch, nextLatch, u);
    swivel.rotation.z =
      THREE.MathUtils.lerp(adapter, nextAdapter, u) - ovenLever.rest;
  }
}
function enableShadow(node) {
  if (node.isMesh) node.castShadow = node.receiveShadow = true;
}
