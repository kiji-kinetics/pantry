#!/usr/bin/env node
// The unused-code ratchet (Refactor 17, step A0.8).
//
// knip reads the import graph from the entry files in knip.json. It reports a
// file that no entry reaches, and an export that no other file imports. The
// baseline scripts/unused-ratchet.json holds the known ones.
//
//   A new unused file is refused. Delete it, or import it.
//   A new unused export is refused. Remove the `export`, or delete the code.
//   A new unused dependency of a package.json is refused. Remove its line.
//   An entry that is gone must leave the baseline, so that it cannot come back.
//
// knip is wrong for a file that only a tool starts: a new Worker, a new page
// with its own HTML file, a new config. Add that file to the entry list of its
// workspace in knip.json. Do not add it to the baseline.
//
// knip does not judge a file that a generator writes, such as
// foundation/authority/generated/ (generate-actions.ts of workers/platform):
// the generator decides its exports, and a hand edit is lost at the next run.
// Its folder is in the ignore list of knip.json.
//
// knip does not judge the exports of an entry file. Each file in the
// `exports` map of a workspace package is such an entry, so an export there
// with no importer is not in the list above. scripts/check-entry-exports.mjs
// (`pnpm lint:entry-exports`) judges them.
//
// A package in foundation/ is a module of the Worker, not an entry for others.
// knip.json sets `includeEntryExports` for foundation/*, so an export there
// with no importer is in the list above, by name, as before its move.
//
// An export that something outside the import graph reads at run time, such
// as a browser check script or a lint that reads the source text, carries a
// `@public` tag in its doc comment, with the reader.
//
//   node scripts/check-unused.mjs            check
//   node scripts/check-unused.mjs --update   drop the entries that are gone
//   node scripts/check-unused.mjs --init     write the baseline from the tree
//   node scripts/check-unused.mjs --report   print the totals for each folder

import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { format } from "prettier";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const baselinePath = join(root, "scripts/unused-ratchet.json");
const mode = process.argv[2] ?? "check";

if (!["check", "--update", "--init", "--report"].includes(mode)) {
  console.error(`Unknown argument ${mode}.`);
  process.exit(2);
}

const current = scanTree();

if (mode === "--report") {
  printReport(current);
  process.exit(0);
}

if (mode === "--init") {
  await writeBaseline(current);
  console.log(
    `Wrote ${counted(current, "unused")} to scripts/unused-ratchet.json.`,
  );
  process.exit(0);
}

if (!existsSync(baselinePath)) {
  console.error(
    "scripts/unused-ratchet.json is missing. Run node scripts/check-unused.mjs --init.",
  );
  process.exit(1);
}

const baseline = JSON.parse(readFileSync(baselinePath, "utf8"));
const added = difference(current, baseline);
const gone = difference(baseline, current);
const addedCount = total(added);
const goneCount = total(gone);

if (mode === "--update") {
  const next = difference(baseline, gone);
  await writeBaseline(next);
  console.log(
    `Dropped ${goneCount} entries. The baseline holds ${counted(next, "unused")}.`,
  );
  if (addedCount > 0) {
    console.error(
      `${addedCount} new entries are not in the baseline. --update does not add an entry.`,
    );
    process.exit(1);
  }
  process.exit(0);
}

let failed = false;
if (added.files.length > 0) {
  failed = true;
  console.error(`${added.files.length} new files that no entry file reaches:`);
  for (const file of added.files) console.error(`  ${file}`);
  console.error(
    "Delete the file or import it. If a tool starts the file, add it to the entry list of its workspace in knip.json.",
  );
}
if (added.exports.length > 0) {
  failed = true;
  console.error(
    `${added.exports.length} new exports that no other file imports:`,
  );
  for (const entry of added.exports) console.error(`  ${entry}`);
  console.error(
    "Remove the `export`, or delete the code if nothing in its file uses it.",
  );
}
if (added.dependencies.length > 0) {
  failed = true;
  console.error(
    `${added.dependencies.length} new dependencies that no file of their package imports:`,
  );
  for (const entry of added.dependencies) console.error(`  ${entry}`);
  console.error(
    "Remove the line from the package.json and run pnpm install. If a tool starts the package by name, add it to ignoreDependencies in knip.json.",
  );
}
if (goneCount > 0) {
  failed = true;
  console.error(
    `${goneCount} entries of the baseline are gone. Run node scripts/check-unused.mjs --update.`,
  );
}
if (failed) process.exit(1);
console.log(`${counted(current, "known unused")}. No new one.`);

// An export entry is "<file>#<name>", and a dependency entry is
// "<package.json>#<package>". A value and a type of one name in one
// file are one entry.
function scanTree() {
  const files = new Set();
  const exports = new Set();
  const dependencies = new Set();
  for (const issue of runKnip()) {
    if (issue.files?.length > 0) files.add(issue.file);
    for (const entry of entriesOf(issue, ["exports", "types"]))
      exports.add(entry);
    for (const entry of entriesOf(issue, ["dependencies", "devDependencies"]))
      dependencies.add(entry);
  }
  return {
    files: [...files].sort(),
    exports: [...exports].sort(),
    dependencies: [...dependencies].sort(),
  };
}

function runKnip() {
  const run = spawnSync(
    join(root, "node_modules/.bin/knip"),
    [
      "--no-progress",
      "--no-config-hints",
      "--no-exit-code",
      "--reporter",
      "json",
    ],
    { cwd: root, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 },
  );
  if (run.status !== 0 || !run.stdout.trimStart().startsWith("{")) {
    console.error(run.stdout + run.stderr);
    console.error("knip failed. Run pnpm install, then read knip.json.");
    process.exit(2);
  }
  return JSON.parse(run.stdout).issues;
}

function entriesOf(issue, kinds) {
  const entries = [];
  for (const kind of kinds) {
    for (const item of issue[kind] ?? []) {
      entries.push(`${issue.file}#${item.name}`);
    }
  }
  return entries;
}

function without(list, removed) {
  const set = new Set(removed);
  return list.filter((entry) => !set.has(entry));
}

function difference(left, right) {
  return {
    files: without(left.files, right.files),
    exports: without(left.exports, right.exports),
    dependencies: without(left.dependencies, right.dependencies),
  };
}

function total({ files, exports, dependencies }) {
  return files.length + exports.length + dependencies.length;
}

function counted({ files, exports, dependencies }, state) {
  return `${files.length} ${state} files, ${exports.length} ${state} exports and ${dependencies.length} ${state} dependencies`;
}

async function writeBaseline(entries) {
  const text = JSON.stringify(entries);
  writeFileSync(baselinePath, await format(text, { parser: "json" }));
}

function printReport(entries) {
  const { files, exports, dependencies } = entries;
  const folders = new Map();
  for (const entry of exports) {
    const folder = entry.split("/").slice(0, 2).join("/");
    folders.set(folder, (folders.get(folder) ?? 0) + 1);
  }
  console.log(`${counted(entries, "unused")}.`);
  for (const file of files) console.log(`  file ${file}`);
  for (const entry of dependencies) console.log(`  dependency ${entry}`);
  for (const [folder, n] of [...folders].sort((a, b) => b[1] - a[1])) {
    console.log(`${String(n).padStart(5)} exports  ${folder}`);
  }
}
