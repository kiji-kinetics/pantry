import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import {
  block,
  finish,
} from "../../../areas/kitchen/ui/features/workflow-simulator/spatial/furniture-parts.ts";
import {
  buildArticulatedCustomerVisitor,
  buildArticulatedHumanWorker,
  poseArticulatedHumanWorker,
} from "../../../areas/kitchen/ui/features/workflow-simulator/spatial/human-worker-figure.ts";
import { ensureLivingAssetsLoaded } from "../../../areas/kitchen/ui/features/workflow-simulator/spatial/living-asset-loader.ts";
import { properties } from "./properties.mjs";
import espresso from "../../../assets/bakery-mujoco/victoria-arduino-e1-prima/victoria-arduino-e1-prima.glb?url";
import grinder from "../../../assets/bakery-mujoco/miicoffee-df64-gen2/miicoffee-df64-gen2.glb?url";
import register from "../../../assets/bakery-mujoco/square-register-2g/square-register-2g.glb?url";
import refrigerator from "../../../assets/bakery-mujoco/hoshizaki-rt-120snj/hoshizaki-rt-120snj.glb?url";
import dishwasher from "../../../assets/bakery-mujoco/winterhalter-uc-l/winterhalter-uc-l.glb?url";
import basin from "../../../assets/bakery-mujoco/maruzen-hmhs-054/maruzen-hmhs-054.glb?url";
import induction from "../../../assets/bakery-mujoco/maruzen-mih-02c/maruzen-mih-02c.glb?url";
import mixer from "../../../assets/bakery-mujoco/aicohsha-kpl9000s/aicohsha-kpl9000s.glb?url";
import scale from "../../../assets/bakery-mujoco/ohaus-ranger-3000/ohaus-r31pe6.glb?url";

const steel = finish(0xadb7ba, 0.58, 0.31);
const navy = finish(0x1c3445);
const wood = finish(0xc99b6b);
const halfTurn = Math.PI;
const quarter = Math.PI / 2;

function person(parent, index, x, z, facing, sitting, worker = false) {
  const coats = [0xb47140, 0x476a58, 0x8d463a, 0x576f9a, 0x82653c, 0xba7255];
  const actor = worker
    ? buildArticulatedHumanWorker(index, 0x26394a)
    : buildArticulatedCustomerVisitor(index + 4, coats[index]);
  poseArticulatedHumanWorker(actor, {
    facingYawRad: facing,
    walking: false,
    working: false,
    carrying: false,
    phase: index * 1.4,
    sitting,
    dtSeconds: 0,
    lookAtYawRad: 0.075,
    lookAtPitchRad: sitting ? 0.14 : 0.04,
  });
  actor.root.position.set(x, 0, z);
  parent.add(actor.root);
}

function occupy(fit, seki) {
  const row = fit.getObjectByName("Window seating");
  person(row, 0, -0.49, 0.03, 0, true);
  person(row, 1, -0.49, 1.05, halfTurn, true);
  person(row, 2, 0.49, 0.03, 0, true);
  person(
    fit,
    3,
    seki ? 6.72 : 3.69,
    seki ? 0.98 : 2.35,
    seki ? -quarter : quarter,
    false,
  );
  person(
    fit,
    4,
    seki ? 9.87 : 1.47,
    seki ? 2.12 : 1.03,
    seki ? quarter : halfTurn,
    false,
  );
  person(
    fit,
    0,
    seki ? 5.17 : 5.25,
    seki ? 1.91 : 1.62,
    seki ? quarter : -quarter,
    false,
    true,
  );
  person(
    fit,
    1,
    seki ? 1.67 : 8.96,
    seki ? 1.92 : 2.16,
    seki ? -quarter : quarter,
    false,
    true,
  );
}

function loaves(fit, seki) {
  const shelf = new THREE.Group();
  shelf.name = "Self-service bread";
  shelf.position.set(seki ? 10.74 : 1.32, 0, seki ? 1.87 : 0.55);
  shelf.rotation.y = seki ? -quarter : 0;
  fit.add(shelf);
  block(shelf, navy, 1.48, 0.73, 0.45, 0, 0.375, 0, 0.018);
  const crust = finish(0xb96322),
    score = finish(0xf3c686);
  for (const height of [0.76, 1.08]) {
    block(shelf, wood, 1.55, 0.046, 0.48, 0, height, 0, 0.015);
    for (const side of [-1, 1])
      block(shelf, wood, 0.035, 0.34, 0.47, side * 0.752, height - 0.16, 0);
    for (let i = -4; i <= 4; i++) {
      const x = 0.16 * i;
      const loaf = new THREE.Mesh(new THREE.SphereGeometry(1, 20, 14), crust);
      loaf.position.set(x, height + 0.07, 0);
      loaf.scale.set(0.066, 0.065, 0.182);
      shelf.add(loaf);
      for (const z of [-0.078, 0, 0.078]) {
        const slash = new THREE.Mesh(new THREE.SphereGeometry(1, 12, 6), score);
        slash.scale.set(0.048, 0.009, 0.012);
        slash.position.set(x, height + 0.133 - Math.abs(z) * 0.08, z);
        slash.rotation.y = -0.42;
        shelf.add(slash);
      }
    }
  }
}

async function place(parent, url, x, y, z, yaw) {
  const { scene } = await new GLTFLoader().loadAsync(url);
  scene.rotation.y = yaw;
  const bounds = new THREE.Box3().setFromObject(scene, true);
  const center = bounds.getCenter(new THREE.Vector3());
  scene.position.set(x - center.x, y - bounds.min.y, z - center.z);
  parent.add(scene);
  return scene;
}

function storage(fit, seki) {
  const station = fit.getObjectByName("Wash station");
  for (const x of [-0.32, 0.32]) {
    block(station, navy, 0.4, 0.46, 0.38, x, 0.25, 0.03, 0.02);
    block(station, steel, 0.42, 0.034, 0.4, x, 0.49, 0.03);
  }
  const pantry = new THREE.Group();
  pantry.name = "Freezer and ingredients";
  pantry.position.set(seki ? 0.94 : 8.89, 0, seki ? 0.47 : 1.22);
  pantry.rotation.y = seki ? 0 : halfTurn;
  fit.add(pantry);
  block(pantry, steel, 0.644, 0.844, 0.62, 0, 0.425, 0, 0.012);
  for (const y of [0.31, 0.58]) {
    block(pantry, navy, 0.57, 0.025, 0.045, 0, y, 0.321);
  }
  block(pantry, steel, 0.65, 0.036, 0.64, 0, 0.857, 0);
  for (const x of [-0.26, 0.26])
    block(pantry, steel, 0.025, 0.94, 0.025, x, 1.32, -0.26);
  for (const y of [1.28, 1.72]) {
    block(pantry, wood, 0.63, 0.032, 0.37, 0, y, -0.12);
    for (const x of [-0.19, 0, 0.19]) {
      block(
        pantry,
        finish(0xe3d6b8),
        0.165,
        0.218,
        0.25,
        x,
        y + 0.13,
        -0.129,
        0.01,
      );
      block(pantry, navy, 0.17, 0.02, 0.26, x, y + 0.24, -0.129);
    }
  }
}

export async function furnish(fit, site) {
  const seki = site === properties.seki;
  const bar = fit.getObjectByName("Proposed counter");
  const wash = fit.getObjectByName("Wash station");
  const dough = new THREE.Group();
  dough.name = "Dough bench";
  dough.position.set(seki ? 0.93 : 9.69, 0, seki ? 1.63 : 2.67);
  dough.rotation.y = seki ? quarter : -quarter;
  fit.add(dough);
  block(dough, wood, 1.21, 0.046, 0.65, 0, 0.828, 0, 0.008);
  loaves(fit, seki);
  storage(fit, seki);
  await Promise.all([
    ensureLivingAssetsLoaded(),
    place(bar, espresso, -0.797, 0.905, 0, halfTurn),
    place(bar, grinder, -0.403, 0.905, 0, halfTurn),
    place(bar, register, 0.76, 1.35, 0, halfTurn),
    place(dough, refrigerator, 0, 0, 0, 0),
    place(dough, mixer, -0.419, 0.853, 0.021, 0),
    place(dough, scale, 0.4, 0.853, -0.05, 0),
    place(wash, dishwasher, seki ? 1.035 : -1.04, 0, 0, 0),
    place(wash, basin, seki ? -0.966 : -1.638, 0.52, -0.045, 0),
    place(
      fit,
      induction,
      seki ? 0.94 : 8.89,
      0.88,
      seki ? 0.47 : 1.22,
      seki ? 0 : halfTurn,
    ),
  ]);
  occupy(fit, seki);
}
