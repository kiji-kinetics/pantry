import * as THREE from "three";
import {
  SpannerStationScene,
  loadMbco4OvenVisual,
  setMjPose,
} from "../shared/spanner-station-scene.ts";
import { loadRobotVisual } from "../../scene/robot-visual.ts";
import { prepareStationVisual } from "../../scene/shadow-meshes.ts";
import { createStationPostPipeline } from "../../scene/bakery-post.ts";
import {
  buildSteamPlumeGroup,
  updateSteamPlumeGroup,
  takeOvenTray,
} from "../../scene/oven-visual.ts";
import { disposeObject } from "../../scene/dispose.ts";
import {
  block,
  cylinder,
  finish,
} from "../../workflow-simulator/spatial/furniture-parts.ts";
import { ovenGlbSha256 } from "../../../../../../assets/bakery-mujoco/two-arm-workcell/setup.json";
import { studio, lightCell } from "./finishes.mjs";
import {
  coatLink,
  enamel,
  freshSheet,
  seasonedSheet,
  steel,
  toolFinish,
} from "./surfaces.mjs";
import {
  captureWorkcell,
  footShadow,
  followTray,
  trayShadow,
} from "./workcell-light.mjs";
import { CableCarrier, dressTool } from "./hardware.mjs";
import { makePie, makeTin } from "./pie.mjs";
import { ParallelGripper } from "../../../../../../scripts/bakery-robots/gantry/gripper.mjs";
import {
  easeStep,
  forkOffset,
  gripInterface,
  ovenLever,
  parallelClock,
} from "../../../../../../scripts/bakery-robots/gantry/transfer.mjs";
import {
  cell,
  hotTray,
  unevenTray,
  tabRolls,
  stations,
  wallZ,
} from "../../../../../../scripts/bakery-robots/gantry/exchange.mjs";

const gripper = new ParallelGripper({ THREE, block, finish: toolFinish });

const navy = finish(0x213449, 0.45, 0.36);
const frameSteel = steel.clone();
frameSteel.color.setHex(0xa6b1b8);
frameSteel.roughness = 0.56;
frameSteel.metalness = 0.86;
frameSteel.anisotropy = 0;

const views = {
  overview: { position: [1.32, 2.68, 5.07], target: [0.04, 1.42, 0.34] },
  mouth: { position: [-0.69, 1.72, 1.86], target: [0, 1.27, 0.32] },
  rack: { position: [-2.32, 1.95, 2.02], target: [-0.9, 1.1, 0.1] },
  overhead: { position: [0, 5.8, 0.44], target: [0, 1, 0.4] },
  latch: { position: [-0.91, 1.53, 1.32], target: [-0.14, 1.25, 0.36] },
};
function tracksMotion(view) {
  return view === "follow" || view === "loader" || view === "unloader";
}

function followGrip(scene, arm) {
  const { camera, orbit } = scene.host;
  const head = arm.head;
  const reach = forkOffset - gripInterface.tabDistance;
  const target = head.localToWorld(orbit.target.set(0, 0, reach));
  const side = arm === scene.loader ? 1 : -1;
  const eye = head.localToWorld(
    camera.position.set(0.245 * side, 0.185, reach - 0.165),
  );
  eye
    .sub(target)
    .multiplyScalar(Math.max(1, 1.15 / camera.aspect))
    .add(target);
}

function followExchange(scene, time) {
  const { camera, orbit } = scene.host;
  const target = orbit.target;
  const offset = camera.position;
  let fit = 1.22;
  if (scene.view === "loader" || scene.view === "unloader") {
    followGrip(scene, scene[scene.view]);
    return;
  }
  const nextGrip = scene.retried ? 15.65 : 14.55;
  const rackExit = scene.retried ? 23.7 : 22.5;
  if (time >= 12.95 && time < nextGrip) {
    followGrip(scene, scene.unloader);
    return;
  }
  if (time >= nextGrip && time < 16.55) {
    followGrip(scene, scene.loader);
    return;
  }
  if (time < 3.4 || (time >= 35.5 && time < 38)) {
    scene.latch.swivel.getWorldPosition(target);
    offset.set(-0.59, 0.25, 0.53);
  } else if (time >= 11.65 && time < 12.95) {
    scene.baked.carrier.getWorldPosition(target);
    target.y += 0.055;
    offset.set(0.31, 0.22, 1.14);
  } else if (time >= 16.55 && time < 19) {
    target.set(0, 1.34, 0.25);
    offset.set(0.22 - 0.44 * easeStep(time, 16.55, 19), 2.84, 3.18);
    fit = 1.73;
  } else if (time >= 19 && time < rackExit) {
    scene.baked.carrier.getWorldPosition(target);
    target.y += 0.04;
    offset.set(0.62, 0.49, 0.69);
  } else if (time >= rackExit && time < 28) {
    scene.fresh.carrier.getWorldPosition(target);
    target.y += 0.06;
    offset.set(-0.53, 0.34, 1.04);
  } else {
    target.set(...views.overview.target);
    offset.set(...views.overview.position).sub(target);
    const opening = easeStep(time, 3.4, 11.65);
    const closing = easeStep(time, 28, 35.5);
    offset.x -= 1.65 * (opening - closing);
    fit = 1.63;
  }
  offset.multiplyScalar(Math.max(1, fit / camera.aspect)).add(target);
}

function group(parent, name) {
  const node = new THREE.Group();
  node.name = name;
  parent.add(node);
  return node;
}
function rail(parent, ceiling, site) {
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
    if (!site) {
      const span = z - wallZ;
      block(
        beam,
        steel,
        0.15,
        0.108,
        span + 0.16,
        x,
        ceiling - height + 0.054,
        (0.16 - span) / 2,
      );
      block(beam, navy, 0.25, 0.24, 0.018, x, ceiling - height, -span + 0.009);
      for (const side of [-1, 1]) {
        cylinder(
          beam,
          steel,
          0.009,
          0.012,
          x + side * 0.068,
          ceiling - height - 0.024,
          0.072,
        );
      }
    }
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
  robot.traverse(coatLink);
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
  dressTool(mount.tool);
  const fingers = gripper.parallelHead(
    mount.tool,
    mount.seat,
    mount.steel,
    mount.dark,
    mount.orange,
  );
  return {
    trolley,
    joints,
    head: fingers[0].jaw.parent,
    fingers: fingers.reverse(),
    seat: mount.seat,
  };
}
function move(arm, loads, a, b, u) {
  arm.trolley.position.x = THREE.MathUtils.lerp(a.rail, b.rail, u);
  arm.chain?.update(arm.trolley.position.x);
  for (const [i, joint] of arm.joints.entries()) {
    joint.rotation.set(0, THREE.MathUtils.lerp(a.angles[i], b.angles[i], u), 0);
  }
  arm.head.rotation.z = THREE.MathUtils.lerp(a.trim, b.trim, u);
  for (const [i, finger] of arm.fingers.entries()) {
    const stroke = THREE.MathUtils.lerp(a.jaws[i], b.jaws[i], u);
    finger.jaw.position.x = finger.side * (0.05 - stroke);
    const travel = THREE.MathUtils.lerp(a.compression[i], b.compression[i], u);
    finger.pad.scale.x = 1 - Math.max(0, travel) / gripInterface.padThickness;
    finger.pad.position.y = THREE.MathUtils.lerp(a.shear[i], b.shear[i], u);
  }
  for (const [i, end] of loads.ends.entries()) {
    end.rotation.set(
      THREE.MathUtils.lerp(a.bend[i], b.bend[i], u),
      0,
      -THREE.MathUtils.lerp(a.twist[i], b.twist[i], u),
      "XYZ",
    );
  }
  for (const [i, body] of loads.bodies.entries()) {
    setMjPose(body, a.poses[i]);
    body.quaternion.normalize();
    if (u === 0) continue;
    setMjPose(nextPose, b.poses[i]);
    nextPose.quaternion.normalize();
    body.position.lerp(nextPose.position, u);
    body.quaternion.slerp(nextPose.quaternion, u);
  }
}
function traySection(parent, depth, z, { deck, rim }) {
  const sheet = block(parent, deck, 0.4, 0.003, depth, 0, 0.0015, z, 0);
  const { position, uv } = sheet.geometry.attributes;
  for (let i = 0; i < position.count; i++) {
    uv.setXY(
      i,
      0.5 + position.getX(i) / 0.4,
      0.5 - (z + position.getZ(i)) / 0.3,
    );
  }
  for (const side of [-1, 1]) {
    block(parent, rim, 0.004, 0.019, depth, side * 0.198, 0.0115, z, 0);
  }
}

function trayMaterials(sheet) {
  return { deck: sheet.clone(), rim: steel.clone() };
}

function tray(parent, baked, emptyRight, profile, tabRoll) {
  const carrier = group(parent, baked ? "Baked" : "Fresh");
  const [front, centre, rear] = profile?.scales ?? [1, 1, 1];
  carrier.scale.setScalar(centre);
  const sheet = baked ? seasonedSheet : freshSheet;
  const materials = [
    trayMaterials(sheet),
    trayMaterials(sheet),
    trayMaterials(sheet),
  ];
  const pan = group(carrier, "Tray");
  pan.rotation.x = Math.PI / 2;
  traySection(pan, 0.11, 0, materials[1]);
  const ends = [];
  for (const side of [1, -1]) {
    const pivot = group(pan, side === 1 ? "Front bend" : "Rear bend");
    const material = side === 1 ? materials[0] : materials[2];
    pivot.scale.setScalar((side === 1 ? front : rear) / centre);
    pivot.position.set(0, 0.0015, side * 0.055);
    ends.push(pivot);
    const end = group(pivot, "Tray end");
    end.position.copy(pivot.position).negate();
    traySection(end, 0.095, side * 0.1025, material);
    block(end, material.rim, 0.4, 0.019, 0.004, 0, 0.0115, side * 0.148);
    const lip = cylinder(end, steel, 0.0019, 0.396, 0, 0.019, side * 0.148);
    lip.rotation.z = Math.PI / 2;
    if (side === 1) {
      block(end, material.rim, 0.114, 0.022, 0.006, 0, 0.012, 0.151);
      const tab = gripper.addGripTab(end);
      tab.position.set(0, gripInterface.tabHeight, gripInterface.tabDistance);
      tab.rotation.z = -tabRoll;
    }
  }
  const bodies = [carrier];
  for (let i = 0; i < 3; i++) {
    const empty = emptyRight && i === 2;
    const pie = empty ? makeTin() : makePie(baked, i);
    pie.name = carrier.name + (empty ? " empty tin" : " pie " + (i + 1));
    parent.add(pie);
    bodies.push(pie);
  }
  return { carrier, bodies, ends, materials };
}

const nextPose = new THREE.Object3D();

function station(parent, name, { x, z, parts }) {
  const stand = group(parent, name);
  stand.position.set(x, 0, z);
  const [top] = parts;
  const [width, , depth] = top.size;
  for (const part of parts) {
    block(
      stand,
      part === top ? steel : frameSteel,
      ...part.size,
      ...part.center,
      part === top ? 0.006 : 0.002,
    );
    if (!part.name.includes("_leg_")) continue;
    const [legX, , legZ] = part.center;
    footShadow(stand, legX, legZ);
    cylinder(stand, steel, 0.014, 0.04, legX, 0.036, legZ);
    cylinder(stand, navy, 0.026, 0.018, legX, 0.009, legZ);
    cylinder(stand, navy, 0.022, 0.012, legX, 0.057, legZ);
  }
  block(
    stand,
    navy,
    width - 0.02,
    0.009,
    depth - 0.02,
    0,
    top.center[1] - 0.026,
    0,
  );
  return stand;
}

function fitOven(parent, model, highQuality) {
  takeOvenTray(model)?.traverse(disposeObject);
  prepareStationVisual(model);
  model.scale.x = -1;
  for (const panel of model.getObjectsByProperty("isMesh", true)) {
    if (!panel.material.name.endsWith("_display")) continue;
    panel.geometry.computeBoundingBox();
    const { min, max } = panel.geometry.boundingBox;
    panel.position.x += min.x + max.x;
    panel.scale.x = -1;
  }
  model.position.set(-0.09, 0.85, -0.14);
  parent.add(model);
  const lamp = new THREE.SpotLight(0xffad60, 0.85, 0.62, 1.27, 0.6, 2);
  lamp.position.set(-0.262, 0.351, 0.235);
  lamp.target.position.set(-0.07, 0.3, 0.1);
  lamp.castShadow = true;
  lamp.shadow.mapSize.setScalar(highQuality ? 1024 : 512);
  lamp.shadow.radius = 2.6;
  lamp.shadow.camera.near = 0.01;
  lamp.shadow.camera.far = lamp.distance;
  lamp.shadow.normalBias = 0.0007;
  model.add(lamp, lamp.target);
  const spill = new THREE.PointLight(0xffa555, 0, 0.66, 2);
  spill.position.set(0, 1.37, 0.18);
  parent.add(spill);
  const steam = buildSteamPlumeGroup("Oven opening", 3);
  steam.group.position.set(-0.085, 1.345, 0.245);
  parent.add(steam.group);
  const door = model.getObjectByName("mbco4_door");
  const handle = model.getObjectByName("mbco4_handle");
  const swivel = gripper.gripLever(handle, ovenLever);
  return { door, handle, swivel, steam, spill };
}
export class OverheadScene extends SpannerStationScene {
  constructor(container, replay, site = null) {
    super(container, views, "overview", {
      fov: 35,
      minHeight: 1,
      environment: "bakery",
      draw: () => this.post.render(),
      minDistance: 0.32,
      maxDistance: site ? 65 : 19,
    });
    const { renderer, scene, camera } = this.host;
    this.post = createStationPostPipeline(
      renderer,
      scene,
      camera,
      site ? "low-gpu" : "inspection",
      {
        enableBloom: false,
        gtao: {
          radius: 0.096,
          thickness: 0.058,
          blendIntensity: 0.94,
          samples: 12,
        },
      },
    );
    this.reducedMotion = window.matchMedia(
      "(prefers-reduced-motion: reduce)",
    ).matches;
    lightCell(this.host, site, this.post.supportsPostFx);
    if (!site) studio(this.worldRoot, wallZ);
    this.replay = replay;
    this.site = site;
    this.empty = false;
    this.root = group(this.host.scene, "Rail frame");
    this.beam = rail(this.root, site?.height ?? 2.7, site);
    this.trayGroup = group(this.root, "Tray contact replay");
    this.trayGroup.rotation.x = -Math.PI / 2;
    this.fresh = tray(
      this.trayGroup,
      false,
      replay?.scenario === "off-centre",
      null,
      0,
    );
    const tabRoll = tabRolls[replay?.scenario] ?? 0;
    let profile = null;
    if (replay?.scenario === "hot-tray" || replay?.scenario === "hot-offset") {
      profile = hotTray;
    }
    if (
      replay?.scenario === "uneven-heat" ||
      replay?.scenario === "cycle-1" ||
      replay?.scenario === "cycle-12" ||
      tabRoll !== 0
    )
      profile = unevenTray;
    this.baked = tray(this.trayGroup, true, false, profile, tabRoll);
    const prep = station(this.root, "Prep", stations.prep);
    this.prepShadow = trayShadow(prep, stations.prep.parts[0]);
    station(this.root, "Oven base", stations.stand);
    if (replay?.scenario !== "missing-rack") {
      const rack = station(this.root, "Cooling rack", stations.rack);
      this.rackShadow = trayShadow(rack, stations.rack.parts[0]);
      if (replay?.scenario === "low-rack") rack.position.y -= 0.001;
    }
    if (!site) this.setCameraPreset("overview");
  }
  heatMap = false;
  heatColor(celsius) {
    const heat = THREE.MathUtils.clamp((celsius - 105) / 75, 0, 1);
    return `hsl(${238 + heat * 164}, 82%, 53%)`;
  }
  setHeatMap(enabled) {
    this.heatMap = enabled;
    for (const section of this.baked.materials) {
      for (const [material, finish] of [
        [section.deck, seasonedSheet],
        [section.rim, steel],
      ]) {
        material.color.copy(finish.color);
        material.metalness = enabled ? 0.08 : finish.metalness;
        material.roughness = enabled ? 0.94 : finish.roughness;
      }
    }
    this.drawHeat();
    this.host.requestFrame();
  }
  drawHeat() {
    if (!this.heatMap || !this.thermal) return;
    for (const [i, { deck, rim }] of this.baked.materials.entries()) {
      deck.color.setStyle(this.heatColor(this.thermal.deckC[i]));
      rim.color.setStyle(this.heatColor(this.thermal.rimC[i]));
    }
  }
  release() {
    this.loader?.chain?.dispose();
    this.unloader?.chain?.dispose();
    this.post.dispose();
  }
  setCameraPreset(view) {
    this.host.resize();
    this.host.stopCameraMove();
    this.view = view;
    if (view === null) return;
    this.beam.visible = view !== "overhead";
    if (tracksMotion(view)) {
      if (this.shown) followExchange(this, this.shown.time);
      this.host.requestFrame();
      return;
    }
    const { target, position } = views[view];
    const center = new THREE.Vector3(...target);
    const eye = new THREE.Vector3(...position);
    const fit = view === "overview" ? 1.63 : 1.32;
    const scale = Math.max(1, fit / this.host.camera.aspect);
    this.host.moveCamera(
      eye.sub(center).multiplyScalar(scale).add(center),
      center,
      this.reducedMotion ? 1 : 250,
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
    two.rotation.set(Math.PI, -Math.PI, 0, "YXZ");
    if (!this.site) {
      this.loader.chain = new CableCarrier(this.beam, 1);
      this.unloader.chain = new CableCarrier(this.beam, -1);
    }
    this.oven = oven;
    this.latch = fitOven(this.root, oven, this.post.supportsPostFx);
    this.root.traverse(finishEquipment);
    if (!this.site && this.post.supportsPostFx) {
      const moving = [
        this.trayGroup,
        this.loader.trolley,
        this.unloader.trolley,
        this.latch.door,
      ];
      captureWorkcell(this.host, moving);
    }
    this.root.visible = false;
  }
  show(frame) {
    this.root.visible = true;
    const { frames, hz } = this.replay;
    const cursor = THREE.MathUtils.clamp(frame.time * hz, 0, frames.length - 1);
    const index = Math.floor(cursor);
    const a = frames[index];
    this.thermal = a.thermal;
    this.drawHeat();
    this.retried = a.recovery.kind !== "none";
    const b = frames[Math.min(index + 1, frames.length - 1)];
    const u = cursor - index;
    move(this.loader, this.fresh, a.loader, b.loader, u);
    move(this.unloader, this.baked, a.unloader, b.unloader, u);
    followTray(this.prepShadow, this.fresh.carrier);
    if (this.rackShadow) followTray(this.rackShadow, this.baked.carrier);
    const { door, handle, swivel, steam, spill } = this.latch;
    const [hinge, latch, adapter] = a.oven;
    const [nextHinge, nextLatch, nextAdapter] = b.oven;
    door.rotation.y = -THREE.MathUtils.lerp(hinge, nextHinge, u);
    const opening = THREE.MathUtils.smoothstep(-door.rotation.y, 0.03, 0.45);
    spill.intensity = 0.064 * opening;
    const remaining = 1 - THREE.MathUtils.smoothstep(frame.time, 4, 10);
    updateSteamPlumeGroup(
      steam,
      opening * remaining,
      frame.time,
      this.reducedMotion,
    );
    handle.rotation.z = THREE.MathUtils.lerp(latch, nextLatch, u);
    swivel.rotation.z =
      THREE.MathUtils.lerp(adapter, nextAdapter, u) - ovenLever.rest;
    if (tracksMotion(this.view)) followExchange(this, frame.time);
  }
}
function finishEquipment(node) {
  if (!node.isMesh) return;
  if (node.material.name === "mbco4_double_glazing") {
    node.material.opacity = 0.19;
    node.material.color.setHex(0x88a9ae);
    node.material.roughness = 0.072;
  }
  if (node.material.transparent) return;
  node.castShadow = true;
  node.receiveShadow = true;
  if (node.material.name === "mbco4_chamber_lamp") {
    node.material.emissive.setHex(0xffc279);
    node.material.emissiveIntensity = 3;
  }
  if (node.material.name === "mbco4_chamber_stainless") {
    node.material.roughness = 0.74;
    node.material.metalness = 0.72;
  }
  if (node.material.name.endsWith("_stainless")) {
    node.material.bumpMap = steel.bumpMap;
    node.material.bumpScale = 0.00008;
  }
}
