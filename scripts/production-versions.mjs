#!/usr/bin/env node
// Prints what production runs: for each production Worker the live version,
// the commit of its release stamp (scripts/release-stamp.mjs) and how many
// commits `origin/dev` is ahead of it. It only reads: Cloudflare through
// `wrangler deployments status` and `wrangler versions view`, git through a
// fetch of `origin/dev`.
//
//   node scripts/production-versions.mjs [--json]
import { execFile, spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import { promisify } from "node:util";
import { WORKER_NAMES, wranglerEnvironment } from "./worker-environment.mjs";
import { parseReleaseStamp } from "./release-stamp.mjs";

const root = resolve(import.meta.dirname, "..");
const platformDirectory = resolve(root, "workers/platform");
const wranglerBin = resolve(
  dirname(
    createRequire(resolve(platformDirectory, "package.json")).resolve(
      "wrangler/package.json",
    ),
  ),
  "bin/wrangler.js",
);
const run = promisify(execFile);

const options = process.argv.slice(2);
const unknown = options.filter((option) => option !== "--json");
if (unknown.length > 0)
  throw new Error(`Unsupported option: ${unknown.join(", ")}. Only --json.`);

const dev = readOriginDev();
const names = Object.values(WORKER_NAMES).map((worker) => worker.production);
// The first read alone: it renews an expired Wrangler sign-in one time. The
// other reads then run together.
const first = await readWorker(names[0]);
const rest = await Promise.all(names.slice(1).map(readWorker));
const workers = [first, ...rest];

if (options.includes("--json")) {
  console.log(JSON.stringify({ originDev: dev, workers }, null, 2));
} else {
  console.log(
    `origin/dev is ${dev.commit.slice(0, 12)}${dev.fetched ? "" : " (the fetch failed: this is the local copy)"}\n`,
  );
  printTable(
    ["Worker", "Version", "Uploaded (UTC)", "Commit", "CI run", "origin/dev"],
    workers.flatMap(workerRows),
  );
  if (workers.some((worker) => worker.versions?.some(hasNoStamp)))
    console.log(
      "\nnot recorded: the version has no release stamp. It is older than the stamp, or its upload did not go through scripts/release-stamp.mjs.",
    );
}

/** The live deployment of one Worker, with the stamp of each version. */
async function readWorker(name) {
  try {
    const deployment = await wrangler(["deployments", "status"], name);
    const versions = await Promise.all(
      deployment.versions.map(async function readVersion(live) {
        const version = await wrangler(
          ["versions", "view", live.version_id],
          name,
        );
        const stamp = parseReleaseStamp(version.annotations);
        return {
          id: live.version_id,
          percentage: live.percentage,
          uploaded: version.metadata.created_on,
          tag: version.annotations?.["workers/tag"] ?? null,
          stamp,
          ...(stamp === null ? {} : { originDev: devDistance(stamp.commit) }),
        };
      }),
    );
    return { name, deployed: deployment.created_on, versions };
  } catch (error) {
    const text = `${error.stderr ?? ""}${error.stdout ?? ""}` || error.message;
    return { name, error: firstErrorLine(text) };
  }
}

async function wrangler(command, name) {
  const { stdout } = await run(
    process.execPath,
    [wranglerBin, ...command, "--name", name, "--env", "production", "--json"],
    {
      cwd: platformDirectory,
      env: wranglerEnvironment("production"),
      maxBuffer: 16 * 1024 * 1024,
    },
  );
  return JSON.parse(stdout);
}

function firstErrorLine(text) {
  const lines = text.split("\n").map((line) => line.trim());
  return (
    lines.find((line) => /error/iu.test(line)) ??
    lines.find(Boolean) ??
    "the read failed"
  );
}

/** The tip of `origin/dev`, fetched now when the remote answers. */
function readOriginDev() {
  const fetched = git(["fetch", "--quiet", "origin", "dev"]).status === 0;
  const tip = git(["rev-parse", "refs/remotes/origin/dev"]);
  if (tip.status !== 0) throw new Error("This clone has no origin/dev");
  return { commit: tip.stdout.trim(), fetched };
}

/** How far `origin/dev` is from a commit of a stamp. */
function devDistance(commit) {
  if (git(["cat-file", "-e", `${commit}^{commit}`]).status !== 0)
    return { known: false };
  const range = `${commit}...refs/remotes/origin/dev`;
  const [behind, ahead] = git(["rev-list", "--left-right", "--count", range])
    .stdout.trim()
    .split(/\s+/u)
    .map(Number);
  // `behind` counts the commits of the release that origin/dev lacks.
  return { known: true, ahead, notOnDev: behind };
}

function git(args) {
  return spawnSync("git", args, { cwd: root, encoding: "utf8" });
}

function hasNoStamp(version) {
  return version.stamp === null;
}

function workerRows(worker) {
  if (worker.error !== undefined)
    return [[worker.name, "not read", "", worker.error, "", ""]];
  return worker.versions.map(function versionRow(version) {
    const share = version.percentage === 100 ? "" : ` ${version.percentage}%`;
    return [
      worker.name,
      `${version.id.slice(0, 8)}${share}`,
      version.uploaded.slice(0, 16).replace("T", " "),
      commitText(version.stamp),
      version.stamp === null ? "" : (version.stamp.ciRun ?? "none"),
      version.stamp === null ? "" : distanceText(version.originDev),
    ];
  });
}

function commitText(stamp) {
  if (stamp === null) return "not recorded";
  const marks = [
    ...(stamp.dirty ? ["dirty"] : []),
    ...(stamp.unpushed ? ["unpushed"] : []),
  ];
  return [stamp.commit.slice(0, 12), ...marks].join(" ");
}

function distanceText(distance) {
  if (!distance.known) return "commit not in this clone";
  const ahead =
    distance.ahead === 0 ? "the same" : `${distance.ahead} commit(s) ahead`;
  return distance.notOnDev === 0
    ? ahead
    : `${ahead}; ${distance.notOnDev} commit(s) of the release are not on origin/dev`;
}

function printTable(header, rows) {
  const widths = header.map((title, column) =>
    Math.max(title.length, ...rows.map((row) => row[column].length)),
  );
  for (const row of [header, ...rows])
    console.log(
      row
        .map((cell, column) => cell.padEnd(widths[column]))
        .join("  ")
        .trimEnd(),
    );
}
