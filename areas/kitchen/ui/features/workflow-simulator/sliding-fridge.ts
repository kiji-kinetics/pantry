import { APPLIANCE_FOOTPRINTS } from "@kiji-kinetics/production-simulation/floor/appliance-catalogue";
import * as THREE from "three";
import type { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { coldStorageOpenings } from "@kiji-kinetics/production-simulation/floor/openings";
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
  const { scene } = await loader.loadAsync(fridgeUrl);
  for (const id of ["rt_door_left", "rt_door_right"]) {
    const door = scene.getObjectByName(id);
    if (!door) throw new Error("Missing fridge front " + id);
    door.removeFromParent();
    door.traverse(disposeObject);
  }
  parent.add(scene);
  slidingFront(parent, track, 0.131, 0.844);
}

type DoorTrack = Readonly<{
  width: number;
  offset: number;
  inner: number;
  outer: number;
  thickness: number;
}>;

function slidingFront(
  parent: THREE.Group,
  track: DoorTrack,
  centreX: number,
  span: number,
) {
  const centre = (track.inner + track.outer) / 2;
  const steel = finish(0xb6c4c9, 0.54, 0.29);
  const edge = finish(0x52626a, 0.58, 0.35);
  const recess = finish(0x19272c, 0.16, 0.38);
  for (const y of [0.144, 0.739]) {
    block(
      parent,
      edge,
      span,
      0.022,
      track.outer - track.inner + track.thickness,
      centreX,
      y,
      centre,
      0.003,
    );
    for (const z of [track.inner, track.outer]) {
      block(
        parent,
        steel,
        span - 0.004,
        0.008,
        0.006,
        centreX,
        y < 0.4 ? y + 0.012 : y - 0.012,
        z,
      );
    }
  }
  for (const side of [-1, 1]) {
    const panel = new THREE.Group();
    panel.name = side < 0 ? "slider-left" : "slider-right";
    panel.position.set(
      centreX + side * track.offset,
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

export function ovenStorageBench(parent: THREE.Group, height: number) {
  const bench = new THREE.Group();
  bench.name = "duke-oven-bench";
  parent.add(bench);
  const steel = finish(0xbecacc, 0.5, 0.32);
  const plinth = finish(0x364149, 0.42, 0.42);
  block(bench, plinth, 1, 0.1, 0.72, 0, 0.05, -0.025);
  block(bench, steel, 1.08, 0.7, 0.75, 0, 0.45, -0.04, 0.006);
  for (const x of [-0.525, 0.525]) {
    block(bench, steel, 0.03, 0.7, 0.075, x, 0.45, 0.3725);
  }
  block(bench, steel, 1.02, 0.034, 0.075, 0, 0.117, 0.3725);
  block(bench, steel, 1.02, 0.05, 0.075, 0, 0.775, 0.3725);
  slidingFront(
    bench,
    {
      width: 0.526,
      offset: 0.24,
      inner: 0.352,
      outer: 0.388,
      thickness: 0.024,
    },
    0,
    1.02,
  );
  const { halfWidth, halfDepth } = APPLIANCE_FOOTPRINTS.bake;
  block(
    bench,
    steel,
    halfWidth * 2,
    0.05,
    halfDepth * 2,
    0,
    height - 0.025,
    0,
    0.006,
  ).name = "duke-worktop-bake";
}

export function syncFridgeDoors(stations: ReadonlyMap<string, THREE.Group>) {
  const plan = floorPlanWorkspace.getActivePlan();
  const track =
    plan === "nihonbashi-duke-scala" ? tracks.hoshizaki : tracks.fujii;
  for (const fridge of coldStorageOpenings(plan)) {
    if (fridge.kind !== "slider") continue;
    const side = fridge.station === "stage" ? -1 : 1;
    const panel = stations
      .get(fridge.station)
      ?.getObjectByName(side < 0 ? "slider-left" : "slider-right");
    if (!panel) continue;
    const progress = floorPlanWorkspace.progress(fridge);
    panel.position.x = 0.131 + side * (track.offset - track.travel * progress);
  }
}
