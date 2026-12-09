import { isRecord } from "@kiji-kinetics/std";

/**
 * The files of a robot cell's static scene among the model assets: the setup
 * of its fixture (the robot base, the fixture pose and the geometry) and the
 * asset list, which names the robot visual. A host that holds the model
 * files reads them for a cell (the browser worker from its mounted packs,
 * the job server of a container from its package). The Portal draws the
 * scene of a recording from these values, with no engine
 * (`parsePersistentPhysicsScene`).
 */

const ASSETS = "assets/bakery-mujoco/fr10-workcell/native";

const SCENE_STEMS: Readonly<Record<string, string>> = {
  "persistent-rack/1": "table-to-rack-nominal",
  "persistent-oven-rack/1": "combined-nominal",
  "persistent-spanner-oven-rack/1": "spanner-oven-combined-nominal",
  "persistent-pan-staging/1": "pan-staging-nominal",
  "persistent-loose-tin/1": "spanner-oven-nominal",
  "persistent-pour-over/1": "pour-over-station",
};

/** The asset list: it gives the digest of each robot visual. */
export const SCENE_ASSET_LIST = `${ASSETS}/assets.json`;

/**
 * The setup file of the scene of a persistent cell with a robot, from the
 * root of the model assets; null for a cell that has no such file (a
 * composed workcell, a station with no robot or an unknown definition).
 */
export function sceneSetupFile(definition: unknown): string | null {
  if (
    !isRecord(definition) ||
    typeof definition.fixture !== "string" ||
    typeof definition.robot !== "string" ||
    !/^[a-z0-9-]+$/u.test(definition.robot)
  )
    return null;
  const stem = SCENE_STEMS[definition.fixture];
  return stem === undefined
    ? null
    : `${ASSETS}/${definition.robot}/${stem}.json`;
}

/** The key of a robot's visual in the asset list. */
export function robotVisualAsset(robot: string): string {
  return `assets/bakery-robots/${robot}/robot.glb`;
}
