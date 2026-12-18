import * as THREE from "three";
import type { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { fridgeOpenings } from "@kiji-kinetics/production-simulation/floor/openings";
import { floorPlanWorkspace } from "./floor-plan-workspace";
import { block, finish } from "./spatial/furniture-parts";
import { disposeObject } from "../scene/dispose";
import fridgeUrl from "../../../../../assets/bakery-mujoco/hoshizaki-rt-120snj/hoshizaki-rt-120snj.glb?url";

// RT-120SNJ-S drawing D38193 gives 440 mm leaves and 350/351 mm clear openings.
// The reused cabinet and the two track depths are visual approximations.
const tracks = {
  fujii: {
    width: 0.43,
    offset: 0.202,
    travel: 0.404,
    inner: 0.26,
    outer: 0.301,
    thickness: 0.033,
  },
  hoshizaki: {
    width: 0.44,
    offset: 0.196,
    travel: 0.35,
    inner: 0.253,
    outer: 0.286,
    thickness: 0.024,
  },
} as const;

export async function slidingFridge(
  parent: THREE.Group,
  loader: GLTFLoader,
  style: keyof typeof tracks,
) {
  const track = tracks[style];
  const centre = (track.inner + track.outer) / 2;
  const { scene } = await loader.loadAsync(fridgeUrl);
  for (const id of ["rt_door_left", "rt_door_right"]) {
    const door = scene.getObjectByName(id);
    if (!door) throw new Error("Missing fridge front " + id);
    door.removeFromParent();
    door.traverse(disposeObject);
  }
  parent.add(scene);
  const steel = finish(0xb6c4c9, 0.54, 0.29);
  const edge = finish(0x52626a, 0.58, 0.35);
  const recess = finish(0x19272c, 0.16, 0.38);
  for (const y of [0.144, 0.739]) {
    block(
      parent,
      edge,
      0.844,
      0.022,
      track.outer - track.inner + track.thickness,
      0.131,
      y,
      centre,
      0.003,
    );
    for (const z of [track.inner, track.outer]) {
      block(
        parent,
        steel,
        0.84,
        0.008,
        0.006,
        0.131,
        y < 0.4 ? y + 0.012 : y - 0.012,
        z,
      );
    }
  }
  for (const side of [-1, 1]) {
    const panel = new THREE.Group();
    panel.name = side < 0 ? "slider-left" : "slider-right";
    panel.position.set(
      0.131 + side * track.offset,
      0.441,
      side < 0 ? track.inner : track.outer,
    );
    parent.add(panel);
    block(panel, edge, track.width, 0.57, track.thickness, 0, 0, 0, 0.005);
    const face = track.thickness / 2;
    block(
      panel,
      steel,
      track.width - 0.006,
      0.562,
      track.thickness - 0.002,
      0,
      0,
      0.002,
      0.004,
    );
    const x = side * (track.width / 2 - 0.046);
    block(panel, edge, 0.038, 0.175, 0.003, x, 0.132, face + 0.002, 0.003);
    block(panel, recess, 0.026, 0.162, 0.002, x, 0.132, face + 0.004, 0.002);
    block(
      panel,
      steel,
      0.005,
      0.154,
      0.004,
      x + side * 0.01,
      0.132,
      face + 0.005,
      0.002,
    );
  }
}

export function syncFridgeDoors(stations: ReadonlyMap<string, THREE.Group>) {
  const plan = floorPlanWorkspace.getActivePlan();
  const track =
    plan === "nihonbashi-duke-scala" ? tracks.hoshizaki : tracks.fujii;
  for (const fridge of fridgeOpenings(plan)) {
    const side = fridge.station === "stage" ? -1 : 1;
    const panel = stations
      .get(fridge.station)
      ?.getObjectByName(side < 0 ? "slider-left" : "slider-right");
    if (!panel) continue;
    const progress = floorPlanWorkspace.progress(fridge);
    panel.position.x = 0.131 + side * (track.offset - track.travel * progress);
  }
}
