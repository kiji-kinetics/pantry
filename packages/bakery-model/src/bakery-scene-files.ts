import { isRecord } from "@kiji-kinetics/std";

const ASSETS = "assets/bakery-mujoco/fr10-workcell/native";

const SCENE_STEMS: Readonly<Record<string, string>> = {
  "persistent-rack/1": "table-to-rack-nominal",
  "persistent-oven-rack/1": "combined-nominal",
  "persistent-spanner-oven-rack/1": "spanner-oven-combined-nominal",
  "persistent-pan-staging/1": "pan-staging-nominal",
  "persistent-loose-tin/1": "spanner-oven-nominal",
  "persistent-pour-over/1": "pour-over-station",
};

export const SCENE_ASSET_LIST = `${ASSETS}/assets.json`;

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

export function robotVisualAsset(robot: string): string {
  return `assets/bakery-robots/${robot}/robot.glb`;
}
