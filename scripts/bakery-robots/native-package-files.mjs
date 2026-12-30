import { readFileSync } from "node:fs";
import { join } from "node:path";

const MANIFESTS = [
  "assets/bakery-mujoco/fr10-workcell/native/assets.json",
  "assets/bakery-mujoco/gantry-workcell/manifest.json",
  "assets/bakery-mujoco/two-arm-workcell/manifest.json",
  "assets/bakery-mujoco/overhead-workcell/manifest.json",
];

const COMPONENT_PACKS = "crates/bakery-native/component-packs.json";

export function nativePackageFiles(root) {
  const files = new Set(MANIFESTS);
  for (const [index, manifest] of MANIFESTS.entries())
    for (const file of Object.keys(
      JSON.parse(readFileSync(join(root, manifest), "utf8")),
    ))
      if (index === 0 || !file.endsWith(".glb")) files.add(file);
  const { packs } = JSON.parse(
    readFileSync(join(root, COMPONENT_PACKS), "utf8"),
  );
  for (const pack of packs) for (const file of pack.files) files.add(file.path);
  return [...files];
}
