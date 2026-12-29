#!/usr/bin/env node
// The release stamp: each production version of a Worker names the commit that
// it runs. Wrangler stores the stamp as the tag and the message of the version,
// and `node scripts/production-versions.mjs` reads it back from production.
//
// The stamp is true only for a build of that commit and nothing else, so the
// guard here refuses an upload from a tree with a change that is not committed
// and from a commit that is on no branch of `origin`. `PANTRY_RELEASE_ALLOW`
// lets a named exception through, and the stamp then records the exception.
//
// The guard also reads the passed run of the workflow Pantry on the commit. A
// commit with no such run gets a warning and the mark `ci:none` in its stamp.
// It is not refused: the person who releases judges the CI result (a red job
// Lints does not hold a release).
//
//   node scripts/release-stamp.mjs     prints the stamp of the checkout; the
//                                      exit code is 1 when an upload is refused
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { wranglerEnvironment } from "./worker-environment.mjs";

const root = resolve(import.meta.dirname, "..");

/** A comma list of the exceptions that an upload may have. */
const RELEASE_ALLOW_VARIABLE = "PANTRY_RELEASE_ALLOW";

/**
 * Each exception, by the name that `PANTRY_RELEASE_ALLOW` takes. The mark is
 * the word that the version message carries for it.
 */
const EXCEPTIONS = {
  dirty: { mark: "dirty" },
  unpushed: { mark: "unpushed" },
};

/** The mark of a stamp whose commit has no passed CI run. */
const NO_CI_MARK = "ci:none";

const CI_WORKFLOW = "pantry.yml";
const SHORT_COMMIT_LENGTH = 12;

/**
 * Reads the source of a release from git and from GitHub: the commit, each
 * path that differs from it, each branch of `origin` that holds it, and its
 * passed run of the workflow Pantry.
 */
function readReleaseSource({ cwd = root, env = process.env } = {}) {
  const commit = git(cwd, ["rev-parse", "HEAD"]);
  return {
    commit,
    // An untracked file that git does not ignore can enter a build, so it
    // counts. A build output is ignored, so it does not.
    dirtyPaths: lines(git(cwd, ["status", "--porcelain"])).map(statusPath),
    originBranches: lines(
      git(cwd, [
        "for-each-ref",
        "--contains",
        commit,
        "--format=%(refname:short)",
        "refs/remotes/origin",
      ]),
    ),
    ci: readCiRun(commit, { cwd, env }),
  };
}

/**
 * The passed run of the workflow Pantry on exactly this commit. The runbook
 * asks for one before each release. The person still chooses the tier and the
 * base of the run: this read does not judge them.
 */
function readCiRun(commit, { cwd, env }) {
  const args = [
    "run",
    "list",
    "--commit",
    commit,
    "--workflow",
    CI_WORKFLOW,
    "--json",
    "databaseId,conclusion,status,displayTitle",
  ];
  let result = spawnSync("gh", args, { cwd, env, encoding: "utf8" });
  // A Cloudflare sign-in in its own XDG_CONFIG_HOME hides the GitHub sign-in.
  if (result.status !== 0 && env.XDG_CONFIG_HOME && !env.GH_CONFIG_DIR) {
    const { XDG_CONFIG_HOME: _hidden, ...plain } = env;
    result = spawnSync("gh", args, { cwd, env: plain, encoding: "utf8" });
  }
  if (result.error || result.status !== 0) {
    const reason = (result.error?.message ?? result.stderr ?? "").trim();
    return { state: "unread", reason: reason.split("\n")[0] };
  }
  const runs = JSON.parse(result.stdout);
  const passed = runs.find((run) => run.conclusion === "success");
  if (passed !== undefined)
    return {
      state: "passed",
      runId: String(passed.databaseId),
      title: passed.displayTitle,
    };
  return {
    state: "none",
    runs: runs.map(
      (run) => `${run.databaseId} ${run.conclusion || run.status}`,
    ),
  };
}

/** Each reason why this source may not be uploaded, with its exception name. */
function releaseSourceProblems(source) {
  const problems = [];
  const short = shortCommit(source.commit);
  if (source.dirtyPaths.length > 0)
    problems.push({
      exception: "dirty",
      text: `${source.dirtyPaths.length} path(s) differ from the commit ${short} (${source.dirtyPaths.slice(0, 3).join(", ")}${source.dirtyPaths.length > 3 ? ", ..." : ""})`,
    });
  if (source.originBranches.length === 0)
    problems.push({
      exception: "unpushed",
      text: `the commit ${short} is on no branch of origin (push it, or run git fetch if another clone pushed it)`,
    });
  return problems;
}

/** One line on the CI state of the source. It never refuses an upload. */
function ciLine(source) {
  const short = shortCommit(source.commit);
  const { ci } = source;
  if (ci.state === "passed")
    return `CI run ${ci.runId} passed on this commit: "${ci.title}"`;
  const fact =
    ci.state === "none"
      ? `the commit ${short} has no passed run of the workflow Pantry (${ci.runs.length === 0 ? "no run" : `runs: ${ci.runs.join(", ")}`})`
      : `the CI runs of ${short} were not read (${ci.reason || "gh failed"})`;
  return `WARNING: ${fact}; the stamp records ${NO_CI_MARK}`;
}

/**
 * The tag and the message of a version. The API reference of Cloudflare
 * allows 100 bytes for a tag and cuts a message at 1,000 bytes. The longest
 * tag has 18 characters and the longest message 77.
 *
 *   tag      3e0eab262e50                      (with -dirty for a changed tree)
 *   message  commit <40 characters> ci:<run>   (then dirty, unpushed)
 */
function releaseStamp(source) {
  const dirty = source.dirtyPaths.length > 0;
  const marks = [
    source.ci.state === "passed" ? `ci:${source.ci.runId}` : NO_CI_MARK,
    ...(dirty ? [EXCEPTIONS.dirty.mark] : []),
    ...(source.originBranches.length === 0 ? [EXCEPTIONS.unpushed.mark] : []),
  ];
  return {
    tag: `${shortCommit(source.commit)}${dirty ? "-dirty" : ""}`,
    message: ["commit", source.commit, ...marks].join(" "),
  };
}

/**
 * Reads a stamp back from the annotations of a version. Null for a version
 * that has none: an upload from before the stamp, or one that did not go
 * through `uploadProductionWorker`.
 */
export function parseReleaseStamp(annotations) {
  const match = /^commit ([0-9a-f]{40})((?: \S+)*)$/u.exec(
    annotations?.["workers/message"] ?? "",
  );
  if (match === null) return null;
  const marks = match[2].split(" ").filter(Boolean);
  const run = marks.find((mark) => /^ci:\d+$/u.test(mark));
  return {
    commit: match[1],
    ciRun: run === undefined ? null : run.slice("ci:".length),
    dirty: marks.includes(EXCEPTIONS.dirty.mark),
    unpushed: marks.includes(EXCEPTIONS.unpushed.mark),
  };
}

/** The exceptions that `PANTRY_RELEASE_ALLOW` names. */
function allowedReleaseExceptions(env = process.env) {
  const names = (env[RELEASE_ALLOW_VARIABLE] ?? "")
    .split(",")
    .map((name) => name.trim())
    .filter(Boolean);
  const unknown = names.filter((name) => !(name in EXCEPTIONS));
  if (unknown.length > 0)
    throw new Error(
      `${RELEASE_ALLOW_VARIABLE}: unknown exception ${unknown.join(", ")}; select from ${Object.keys(EXCEPTIONS).join(", ")}`,
    );
  return new Set(names);
}

/**
 * Prints the stamp of the checkout and returns it with the problems that no
 * exception covers. An upload calls it with `refuse`, and it then throws on
 * such a problem. A dry run only prints it, because a dry run uploads nothing.
 */
export function checkReleaseSource({
  label,
  refuse,
  cwd = root,
  env = process.env,
}) {
  const allowed = allowedReleaseExceptions(env);
  const source = readReleaseSource({ cwd, env });
  const stamp = releaseStamp(source);
  const problems = releaseSourceProblems(source);
  const refused = problems.filter((problem) => !allowed.has(problem.exception));
  console.log(
    `release stamp: ${label}: tag ${stamp.tag}, message "${stamp.message}"`,
  );
  console.log(`release guard: ${ciLine(source)}`);
  for (const problem of problems) {
    const state = refused.includes(problem)
      ? refuse
        ? "refused"
        : "an upload refuses this"
      : `allowed by ${RELEASE_ALLOW_VARIABLE}`;
    console.log(`release guard: ${problem.text}: ${state}`);
  }
  if (refuse && refused.length > 0)
    throw new Error(refusalText(label, refused));
  return { stamp, refused };
}

function refusalText(label, refused) {
  const names = [...new Set(refused.map((problem) => problem.exception))];
  return `${label}: the release guard refuses this upload: ${refused.map((problem) => problem.text).join("; ")}. Correct the source, or set ${RELEASE_ALLOW_VARIABLE}=${names.join(",")}: the version then records the exception.`;
}

/**
 * Runs `wrangler deploy` for a production Worker and returns its exit code.
 * Each production upload goes through here, so each version carries the stamp
 * and no upload passes the guard. `args` are the Wrangler arguments from
 * `deploy` on; with `--dry-run` nothing is uploaded and nothing is refused.
 */
export function uploadProductionWorker({ label, directory, args }) {
  const reserved = args.filter((arg) => /^--(tag|message)(=|$)/u.test(arg));
  if (reserved.length > 0)
    throw new Error(
      `${label}: ${reserved.join(", ")} is forbidden; the release stamp sets the tag and the message`,
    );
  const { stamp } = checkReleaseSource({
    label,
    refuse: !args.includes("--dry-run"),
  });
  const result = spawnSync(
    "pnpm",
    [
      "exec",
      "wrangler",
      ...args,
      "--tag",
      stamp.tag,
      "--message",
      stamp.message,
    ],
    {
      cwd: directory,
      stdio: "inherit",
      env: wranglerEnvironment("production"),
    },
  );
  if (result.error) throw result.error;
  return result.status ?? 1;
}

function shortCommit(commit) {
  return commit.slice(0, SHORT_COMMIT_LENGTH);
}

function git(cwd, args) {
  const result = spawnSync("git", args, { cwd, encoding: "utf8" });
  if (result.error) throw result.error;
  if (result.status !== 0)
    throw new Error(`git ${args[0]} failed: ${result.stderr.trim()}`);
  return result.stdout.trimEnd();
}

/** The path of one line of `git status --porcelain`. */
function statusPath(line) {
  return line.slice(3);
}

function lines(text) {
  return text.split("\n").filter(Boolean);
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
) {
  const { refused } = checkReleaseSource({ label: "checkout", refuse: false });
  if (refused.length > 0) {
    console.error(refusalText("checkout", refused));
    process.exitCode = 1;
  }
}
