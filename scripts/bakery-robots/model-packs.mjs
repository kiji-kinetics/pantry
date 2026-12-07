// Refactor 16 step 11: the model packs of a runtime bundle. The pack format
// and the index belong to packages/production-simulation/src/native/model-packs.ts.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join, posix, resolve, sep } from "node:path";
import { writePack } from "../../packages/production-simulation/src/native/model-packs.ts";

/**
 * The model files of assets.json, and the grinder models that the espresso
 * and pour-over cells read, and the files of the component packs, in packs
 * (Refactor 16, step 11): one pack for
 * each robot folder and one for each appliance with meshes, with every file
 * that its models name, and a core pack for the rest. A file that models of
 * two packs name goes to the core pack. Visuals stay out: Three.js fetches
 * and checks each GLB itself.
 */
export function modelPacks(root) {
  const manifest = JSON.parse(
    readFileSync(
      join(root, "assets/bakery-mujoco/fr10-workcell/native/assets.json"),
      "utf8",
    ),
  );
  const paths = new Set(
    Object.keys(manifest).filter((asset) => !asset.endsWith(".glb")),
  );
  paths.add("assets/bakery-mujoco/fr10-workcell/native/assets.json");
  // The files of the curated component packs (Plan 107 Phase 5): a composed
  // workcell reads its parts from them. A robot's meshes stay in the pack of
  // that robot; the model files of the parts go to the core pack.
  const components = JSON.parse(
    readFileSync(
      join(root, "crates/bakery-native/component-packs.json"),
      "utf8",
    ),
  );
  for (const pack of components.packs)
    for (const { path } of pack.files) paths.add(path);
  for (const extraWorkcell of [
    "assets/bakery-mujoco/gantry-workcell/manifest.json",
    "assets/bakery-mujoco/gantry-workcell/native.xml",
    "assets/bakery-mujoco/gantry-workcell/setup.json",
    "assets/bakery-mujoco/two-arm-workcell/manifest.json",
    "assets/bakery-mujoco/two-arm-workcell/native.xml",
    "assets/bakery-mujoco/two-arm-workcell/setup.json",
  ]) {
    paths.add(extraWorkcell);
  }
  const contents = new Map();
  for (const path of paths) {
    const sourcePath = resolve(root, path);
    if (!sourcePath.startsWith(`${root}${sep}`))
      throw new Error("Asset manifest contains a path outside the repository.");
    contents.set(path, readFileSync(sourcePath));
  }
  contents.set(
    "assets/bakery-mujoco/victoria-arduino-e1-prima/visual.sha256",
    Buffer.from(
      `${digest(
        readFileSync(
          resolve(
            root,
            "assets/bakery-mujoco/victoria-arduino-e1-prima/victoria-arduino-e1-prima.glb",
          ),
        ),
      )}\n`,
    ),
  );
  contents.set(
    "assets/bakery-mujoco/wpm-kd-330x/visual.sha256",
    Buffer.from(
      `${digest(
        readFileSync(
          resolve(root, "assets/bakery-mujoco/wpm-kd-330x/wpm-kd-330x.glb"),
        ),
      )}\n`,
    ),
  );
  const own = (path) => {
    if (path.startsWith("assets/bakery-mujoco/gantry-workcell/"))
      return "gantry-workcell";
    if (path.startsWith("assets/bakery-mujoco/two-arm-workcell/"))
      return "two-arm-workcell";
    const robot =
      /^assets\/bakery-mujoco\/fr10-workcell\/native\/([a-z0-9-]+)\//u.exec(
        path,
      );
    if (robot) return robot[1];
    const appliance =
      /^assets\/bakery-mujoco\/([a-z0-9-]+)\/native\.xml$/u.exec(path);
    return appliance ? appliance[1] : null;
  };
  // Each model and the files that it names, relative to its folder, go to
  // the model's pack. A file that two packs claim goes to the core pack.
  const owner = new Map();
  const claim = (path, name) => {
    const known = owner.get(path);
    owner.set(path, known === undefined || known === name ? name : "core");
  };
  for (const [path, bytes] of contents) {
    const name = path.endsWith(".xml") ? own(path) : null;
    if (
      name === null ||
      name === "gantry-workcell" ||
      name === "two-arm-workcell"
    )
      continue;
    const names = [...bytes.toString("utf8").matchAll(/\bfile="([^"]+)"/gu)];
    if (!path.includes("/fr10-workcell/") && names.length === 0) continue;
    claim(path, name);
    for (const [, file] of names) {
      const referenced = posix.normalize(posix.join(posix.dirname(path), file));
      if (!contents.has(referenced))
        throw new Error(`${path} names ${file}, which no pack holds.`);
      claim(referenced, name);
    }
  }
  for (const path of contents.keys()) {
    if (owner.has(path)) continue;
    // The setup files beside a robot's models (and gantry/two-arm workcells) belong to its pack.
    owner.set(
      path,
      (path.includes("/fr10-workcell/native/") ||
        path.startsWith("assets/bakery-mujoco/gantry-workcell/") ||
        path.startsWith("assets/bakery-mujoco/two-arm-workcell/")) &&
        own(path) !== null
        ? own(path)
        : "core",
    );
  }
  const groups = new Map();
  for (const [path, name] of [...owner].sort(([a], [b]) => (a < b ? -1 : 1))) {
    if (!groups.has(name)) groups.set(name, []);
    groups.get(name).push({ path, bytes: contents.get(path) });
  }
  return [...groups].map(([name, files]) => ({
    name,
    file: `models-${name}.pack`,
    paths: files.map(({ path }) => path),
    bytes: writePack(files),
  }));
}

function digest(bytes) {
  return createHash("sha256").update(bytes).digest("hex");
}
