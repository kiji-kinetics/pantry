#!/usr/bin/env node
import { execFileSync } from "node:child_process";
import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const INDEX = "scripts/production-simulation/journeys.json";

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
  "packages/type-utils/",
  "packages/commerce-contracts/",
  "packages/commerce-query-sqlite/",
  "services/commerce/",
];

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

const OUTSIDE =
  /^(?:apps\/[^/]+\/src\/|apps\/[^/]+\/[^/]+\.html$|(?:areas|foundation|integrations|packages|surfaces|workers|services|crates|scripts|docs|recipes)\/|[^/]+\.md$|knip\.json$|\.gitignore$)/u;
const BUILD_FILE =
  /(?:^|\/)(?:package\.json|tsconfig[^/]*\.json|Cargo\.(?:toml|lock)|vite\.config\.[^/]+|[^/]+\.(?:wasm|glb|woff2))$/u;
const DELETED_OUTSIDE =
  /^(?:docs|recipes|workers|crates)\/|\.md$|\.test\.tsx?$/u;

const PROGRAMS = [
  "scripts/production-simulation/run-journeys.mjs",
  "scripts/production-simulation/serve-oven-authoring.mjs",
  "scripts/bakery-robots/browser-acceptance.mjs",
];

const index = JSON.parse(readFileSync(join(root, INDEX), "utf8"));
const binaries = JSON.parse(
  readFileSync(join(root, "repo-binaries.json"), "utf8"),
);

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

async function moduleGraph() {
  const platform = createRequire(join(root, "workers/platform/package.json"));
  try {
    platform.resolve("esbuild");
  } catch {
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

function keepPackagesOut(context) {
  context.onResolve({ filter: /.*/ }, async (found) => {
    if (found.kind === "entry-point" || found.pluginData === "resolved") return;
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

function inR2({ path, resolveDir }) {
  const file = relative(root, resolve(resolveDir, path.replace(/\?.*$/u, "")));
  return (
    Object.hasOwn(binaries.files, file) ||
    Object.keys(binaries.folders).some((folder) => file.startsWith(folder))
  );
}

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
