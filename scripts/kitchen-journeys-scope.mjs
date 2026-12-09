#!/usr/bin/env node
// Decides which sets of Kitchen journeys a CI run needs. The five long browser
// journeys (the set kitchen-long of scripts/production-simulation/journeys.json)
// take about 57 minutes on a runner with no graphics card. They run only when a
// file that they load changed (owner's decision, 29 November 2026).
//
//   node scripts/kitchen-journeys-scope.mjs --base <commit>   decide for base..HEAD
//   node scripts/kitchen-journeys-scope.mjs                   no base: all sets
//   node scripts/kitchen-journeys-scope.mjs --explain <path>  classify one path
//
// Each changed path gets one of three answers:
//   kitchen       in a Kitchen folder, or in the module graph of the journeys
//   outside       in a folder that the journeys load only through that graph
//   unclassified  anything else, for example package.json or a deleted source
// One path that is not "outside" runs the long journeys. An error does too: the
// workflow runs every set when this script gives no answer.
import { execFileSync } from "node:child_process";
import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const INDEX = "scripts/production-simulation/journeys.json";

/** The journeys, the physics, the models and what the journeys start. */
const KITCHEN = [
  ".github/",
  "apps/portal/public/bakery-physics/",
  "apps/portal/vite.config.ts",
  "apps/portal/workflow-preview.html",
  "areas/kitchen/",
  "assets/",
  "crates/bakery-native/",
  "crates/cobot-protocol/",
  "packages/bakery-model/",
  "packages/bakery-workflow/",
  "packages/production-simulation/",
  "repo-binaries.json",
  "scripts/bakery-mujoco/",
  "scripts/bakery-robots/",
  "scripts/kitchen-journeys-scope.mjs",
  "scripts/production-simulation/",
  // The bundler drops this one; the dev server loads it.
  "packages/type-utils/",
  // oven-authoring-browser saves through the built Commerce fixture Worker.
  "packages/commerce-contracts/",
  "packages/commerce-query-sqlite/",
  "services/commerce/",
];

/**
 * The physics, the models and the journeys themselves. The quick tier of
 * scripts/ci-scope.mjs runs the Kitchen sets only for a change of these or of
 * a Kitchen file in the module graph. Another Kitchen file, for example an
 * inventory route, has Platform journeys, and a shared Portal component waits
 * for the full run.
 */
const PHYSICS = [
  "apps/portal/public/bakery-physics/",
  "apps/portal/workflow-preview.html",
  "assets/",
  "crates/bakery-native/",
  "crates/cobot-protocol/",
  "packages/bakery-model/",
  "packages/bakery-workflow/",
  "packages/production-simulation/",
  "repo-binaries.json",
  "scripts/bakery-mujoco/",
  "scripts/bakery-robots/",
  "scripts/kitchen-journeys-scope.mjs",
  "scripts/production-simulation/",
];

/** The journeys load a file of these only when the module graph holds it. */
const OUTSIDE =
  /^(?:apps\/[^/]+\/src\/|apps\/[^/]+\/[^/]+\.html$|(?:areas|foundation|integrations|packages|surfaces|workers|services|crates|scripts|docs|recipes)\/|[^/]+\.md$|knip\.json$|\.gitignore$)/u;
/** These steer a build or an install, whatever folder holds them. */
const BUILD_FILE =
  /(?:^|\/)(?:package\.json|tsconfig[^/]*\.json|Cargo\.(?:toml|lock)|vite\.config\.[^/]+|[^/]+\.(?:wasm|glb|woff2))$/u;
/** A deleted file is in no graph, so only these are known to be outside. */
const DELETED_OUTSIDE =
  /^(?:docs|recipes|workers|crates)\/|\.md$|\.test\.tsx?$/u;

/** The programs of the journeys. Their imports are part of the graph. */
const PROGRAMS = [
  "scripts/production-simulation/run-journeys.mjs",
  "scripts/production-simulation/serve-oven-authoring.mjs",
  "scripts/bakery-robots/browser-acceptance.mjs",
];

const index = JSON.parse(readFileSync(join(root, INDEX), "utf8"));
const binaries = JSON.parse(
  readFileSync(join(root, "repo-binaries.json"), "utf8"),
);

/** The answer for base..HEAD. scripts/ci-scope.mjs calls it for a tiered run. */
export async function decideKitchen(base, { physicsOnly = false } = {}) {
  if (base === undefined || base === "")
    return { long: true, reason: "the run names no base commit" };
  let changes;
  try {
    changes = changesSince(base);
  } catch (error) {
    return {
      long: true,
      reason: `the base ${base} cannot be read: ${error.message.split("\n")[0]}`,
    };
  }
  // The quick tier needs the graph only for a Kitchen file outside the
  // physics folders. Its job then installs no package for most runs.
  if (
    physicsOnly &&
    !changes.some(({ path }) => path.startsWith("areas/kitchen/"))
  )
    changes = changes.filter(({ path }) => inPhysics(path, new Set()));
  const graph = changes.length > 0 ? await moduleGraph() : new Set();
  for (const change of changes) {
    const kind = classify(change, graph);
    if (physicsOnly && !inPhysics(change.path, graph)) continue;
    if (kind !== "outside")
      return { long: true, reason: `${change.path} is ${kind}` };
  }
  return {
    long: false,
    reason: `no ${physicsOnly ? "Kitchen physics" : "Kitchen"} change since ${base.slice(0, 8)}`,
  };
}

function inPhysics(path, graph) {
  return (
    PHYSICS.some((prefix) => path.startsWith(prefix)) ||
    (graph.has(path) && path.startsWith("areas/kitchen/"))
  );
}

function classify({ path, deleted }, graph) {
  if (graph.has(path) || KITCHEN.some((prefix) => path.startsWith(prefix)))
    return "kitchen";
  if (deleted) return DELETED_OUTSIDE.test(path) ? "outside" : "unclassified";
  if (BUILD_FILE.test(path)) return "unclassified";
  return OUTSIDE.test(path) ? "outside" : "unclassified";
}

function changesSince(base) {
  const git = (...args) =>
    execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();
  const from = git("merge-base", base, "HEAD");
  // With no rename detection, a moved file is a deleted and an added file.
  const lines = git(
    "diff",
    "--name-status",
    "--no-renames",
    "-z",
    from,
    "HEAD",
  );
  const parts = lines.split("\0").filter(Boolean);
  const changes = [];
  for (let at = 0; at + 1 < parts.length; at += 2)
    changes.push({ deleted: parts[at] === "D", path: parts[at + 1] });
  return changes;
}

/** Every source file that the long journeys and their programs load. */
async function moduleGraph() {
  const platform = createRequire(join(root, "workers/platform/package.json"));
  try {
    platform.resolve("esbuild");
  } catch {
    // The scope job of CI installs the packages only when a run needs the graph.
    execFileSync("pnpm", ["install", "--frozen-lockfile"], {
      cwd: root,
      stdio: ["ignore", process.stderr, process.stderr],
    });
  }
  const { build } = platform("esbuild");
  const result = await build({
    absWorkingDir: root,
    entryPoints: [...new Set([...pageEntries(), ...PROGRAMS])],
    bundle: true,
    write: false,
    metafile: true,
    outdir: "unused",
    // A CSS entry and the CSS of a page entry that imports it would share
    // one output name; the hash keeps them apart. Nothing is written.
    entryNames: "[dir]/[name]-[hash]",
    format: "esm",
    platform: "node",
    packages: "bundle",
    conditions: ["module", "browser", "development"],
    jsx: "automatic",
    logLevel: "silent",
    loader: ASSET_LOADERS,
    plugins: [{ name: "packages-outside", setup: keepPackagesOut }],
  });
  const files = Object.keys(result.metafile.inputs);
  if (files.length < 300)
    throw new Error(`The module graph has only ${files.length} files.`);
  return new Set(files);
}

const ASSET_LOADERS = Object.fromEntries(
  [
    ".wasm",
    ".woff2",
    ".svg",
    ".png",
    ".webp",
    ".jpg",
    ".glb",
    ".onnx",
    ".sql",
  ].map((extension) => [extension, "empty"]),
);

// A package of the registry is fixed by the lock file, and an address that
// esbuild does not know (cloudflare:workers) is no file. The packages of this
// repository are links, and esbuild reads them as source files.
function keepPackagesOut(context) {
  context.onResolve({ filter: /.*/ }, async (found) => {
    if (found.kind === "entry-point" || found.pluginData === "resolved") return;
    // Vite's forms "./model.glb?url" and "./worker.ts?worker" name the file.
    const answer = await context.resolve(found.path.replace(/\?.*$/u, ""), {
      importer: found.importer,
      resolveDir: found.resolveDir,
      kind: found.kind,
      pluginData: "resolved",
    });
    const relativePath = /^[./]/u.test(found.path);
    if (answer.errors.length > 0 && inR2(found))
      return { path: found.path, external: true };
    if (answer.errors.length > 0)
      return relativePath ? undefined : { path: found.path, external: true };
    if (answer.path.includes("/node_modules/"))
      return { path: found.path, external: true };
    return answer;
  });
}

/**
 * A large file that R2 holds and git does not. The job that decides fetches
 * none of them, and a change of one is a change of repo-binaries.json.
 */
function inR2({ path, resolveDir }) {
  const file = relative(root, resolve(resolveDir, path.replace(/\?.*$/u, "")));
  return (
    Object.hasOwn(binaries.files, file) ||
    Object.keys(binaries.folders).some((folder) => file.startsWith(folder))
  );
}

/** The page of the journeys, and each source file that a journey names. */
function pageEntries() {
  const texts = [
    ...index.journeys
      .filter((journey) => longJourneys().includes(journey.id))
      .map((journey) => journey.file),
    "scripts/bakery-robots/simulator-navigation.js",
    "scripts/lib/browser-journey.mjs",
  ].map((file) => readFileSync(join(root, file), "utf8"));
  const page = readFileSync(
    join(root, "apps/portal/workflow-preview.html"),
    "utf8",
  );
  const entries = [...page.matchAll(/src="\/(src\/[^"]+)"/gu)].map(
    ([, path]) => `apps/portal/${path}`,
  );
  for (const text of texts)
    for (const [found] of text.matchAll(
      /(?:(?:apps|areas|foundation|packages|surfaces)\/[\w./-]+|\/src\/[\w./-]+)\.(?:tsx?|css|m?js)\b/gu,
    )) {
      const path = found.startsWith("/src/") ? `apps/portal${found}` : found;
      if (existsSync(join(root, path))) entries.push(path);
    }
  return entries.map((path) => relative(root, join(root, path)));
}

function longJourneys() {
  return setsNamed("kitchen-long-").flatMap((name) => index.sets[name]);
}

export function setsNamed(prefix) {
  return Object.keys(index.sets).filter((name) => name.startsWith(prefix));
}

function report({ long, reason }) {
  const sets = [
    ...setsNamed("ci-"),
    ...(long ? setsNamed("kitchen-long-") : []),
  ];
  const line = long
    ? `Long Kitchen browser journeys: run (${reason}).`
    : `Long Kitchen browser journeys: not run: ${reason}.`;
  console.log(line);
  console.log(`Sets: ${sets.join(", ")}`);
  if (process.env.GITHUB_OUTPUT)
    appendFileSync(
      process.env.GITHUB_OUTPUT,
      `long=${long}\nsets=${JSON.stringify(sets)}\nreason=${reason}\n`,
    );
  if (process.env.GITHUB_STEP_SUMMARY) {
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${line}\n`);
    console.log(`::notice title=Kitchen journeys::${line}`);
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { values } = parseArgs({
    options: { base: { type: "string" }, explain: { type: "string" } },
  });
  if (values.explain !== undefined) {
    const graph = await moduleGraph();
    console.log(classify({ path: values.explain, deleted: false }, graph));
  } else report(await decideKitchen(values.base));
}
