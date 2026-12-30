#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { wranglerEnvironment } from "./worker-environment.mjs";

const root = resolve(import.meta.dirname, "..");

const RELEASE_ALLOW_VARIABLE = "PANTRY_RELEASE_ALLOW";

const EXCEPTIONS = {
  dirty: { mark: "dirty" },
  unpushed: { mark: "unpushed" },
};

const NO_CI_MARK = "ci:none";

const CI_WORKFLOW = "pantry.yml";
const SHORT_COMMIT_LENGTH = 12;

function readReleaseSource({ cwd = root, env = process.env } = {}) {
  const commit = git(cwd, ["rev-parse", "HEAD"]);
  return {
    commit,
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
