// The model files that a packaged native runner reads: the asset list of the
// robot cells and the manifests of the gantry and two-arm workcells, with
// each file that they name except the Three.js visuals. The native package
// (package-native.mjs) and the image of the simulation job server
// (scripts/production-simulation/build-simulation-server.mjs) hold these files.
import { readFileSync } from "node:fs";
import { join } from "node:path";

const MANIFESTS = [
  "assets/bakery-mujoco/fr10-workcell/native/assets.json",
  "assets/bakery-mujoco/gantry-workcell/manifest.json",
  "assets/bakery-mujoco/two-arm-workcell/manifest.json",
];

/** Each file of a native package, as a path from the repository root. */
export function nativePackageFiles(root) {
  const files = new Set(MANIFESTS);
  for (const [index, manifest] of MANIFESTS.entries())
    for (const file of Object.keys(
      JSON.parse(readFileSync(join(root, manifest), "utf8")),
    ))
      if (index === 0 || !file.endsWith(".glb")) files.add(file);
  return [...files];
}
