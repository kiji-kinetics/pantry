#!/usr/bin/env node
import { execFileSync } from "node:child_process";
import { appendFileSync, existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

import { decideKitchen, setsNamed } from "./kitchen-journeys-scope.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const E2E = "workers/platform/tests/e2e/";
const index = JSON.parse(
  readFileSync(join(root, "workers/platform/tests/e2e-journeys.json"), "utf8"),
);
const groups = Object.entries(index.groups).filter(
  ([name]) => name !== "about",
);
const noJourney = index.noJourney.expressions.map(
  (source) => new RegExp(source, "u"),
);
const DOCUMENT = /^(?:docs|recipes|output|\.agents|\.codex|\.claude)\/|\.md$/u;
const WASM_BUILD =
  /^(?:crates\/bakery-native\/|scripts\/bakery-robots\/(?:build-browser|build-paths|model-packs|check-asset-sizes)\.mjs$|Cargo\.lock$)/u;
const TIERS = ["quick", "affected", "full"];
const SHARD_SECONDS = 100;
const MAX_SHARDS = 8;
const MAX_ROBOT_SHARDS = 3;
const MUJOCO_MARKER =
  /SIMULATION_CONTAINER_ADAPTERS|adapters\/cobot\/|`cobot\//u;
const FILE_START_SECONDS = 5;
const OTHER_FILE_SECONDS = 4;

const journeys = readdirSync(join(root, E2E))
  .filter((name) => name.endsWith(".test.ts"))
  .map((name) => name.slice(0, -".test.ts".length))
  .sort();
const robots = new Set(index.robots.journeys);

function matches(pattern, name) {
  return pattern.endsWith("*")
    ? name.startsWith(pattern.slice(0, -1))
    : pattern === name;
}

function journeysOf(patterns) {
  return journeys.filter((name) =>
    patterns.some((pattern) => matches(pattern, name)),
  );
}

function indexFaults() {
  const faults = [];
  const patterns = [
    ...groups.flatMap(([name, group]) =>
      group.journeys.map((pattern) => [`group ${name}`, pattern]),
    ),
    ...index.smoke.journeys.map((name) => ["smoke", name]),
    ...index.drawnPages.journeys.map((name) => ["drawnPages", name]),
    ...Object.keys(index.seconds)
      .filter((name) => name !== "about")
      .map((name) => ["seconds", name]),
  ];
  for (const [owner, pattern] of patterns)
    if (journeysOf([pattern]).length === 0)
      faults.push(`${owner}: "${pattern}" matches no journey file.`);
  for (const name of index.smoke.journeys)
    if (name.endsWith("*")) faults.push(`smoke: "${name}" is a pattern.`);
  for (const name of journeys)
    if (!groups.some(([, group]) => journeysOf(group.journeys).includes(name)))
      faults.push(
        `${E2E}${name}.test.ts is in no group of tests/e2e-journeys.json.`,
      );
  for (const [name, group] of groups)
    for (const path of group.paths)
      if (!existsSync(join(root, path)))
        faults.push(`group ${name}: the path ${path} does not exist.`);
  if (!index.smoke.journeys.includes("idle-tenant-cost"))
    faults.push("smoke: idle-tenant-cost must run before every release.");
  const mujoco = journeysThatStartMujoco();
  for (const name of robots)
    if (!journeys.includes(name))
      faults.push(`robots: "${name}" matches no journey file.`);
    else if (!mujoco.has(name))
      faults.push(
        `robots: ${name} starts no MuJoCo program; take it out of the list.`,
      );
  for (const name of mujoco)
    if (!robots.has(name))
      faults.push(
        `${E2E}${name}.test.ts starts a MuJoCo program; add it to robots in tests/e2e-journeys.json.`,
      );
  return faults;
}

let sources = null;
function e2eSources() {
  sources ??= new Map(
    readdirSync(join(root, E2E))
      .filter((name) => name.endsWith(".ts"))
      .map((name) => [name, readFileSync(join(root, E2E, name), "utf8")]),
  );
  return sources;
}

function journeysThatLoad(file) {
  const loaders = new Map();
  for (const [name, text] of e2eSources())
    for (const [, loaded] of text.matchAll(/from\s+"\.\/([\w.-]+)"/gu)) {
      const target = loaded.endsWith(".ts") ? loaded : `${loaded}.ts`;
      loaders.set(target, [...(loaders.get(target) ?? []), name]);
    }
  const seen = new Set([file]);
  for (const current of seen)
    for (const loader of loaders.get(current) ?? []) seen.add(loader);
  return [...seen]
    .filter((name) => name.endsWith(".test.ts"))
    .map((name) => name.slice(0, -".test.ts".length));
}

function journeysThatStartMujoco() {
  const found = new Set();
  for (const [name, text] of e2eSources())
    if (MUJOCO_MARKER.test(text))
      for (const journey of journeysThatLoad(name)) found.add(journey);
  return found;
}

function select({ path, deleted }) {
  if (path.startsWith(E2E)) {
    const file = path.slice(E2E.length);
    if (file.endsWith(".test.ts"))
      return { names: deleted ? [] : [file.slice(0, -".test.ts".length)] };
    const names = deleted || file.includes("/") ? [] : journeysThatLoad(file);
    return names.length > 0 ? { names } : { all: true };
  }
  if (index.everyJourney.paths.some((prefix) => path.startsWith(prefix)))
    return { all: true };
  if (index.drawnPages.paths.some((prefix) => path.startsWith(prefix)))
    return {
      names: journeysOf(index.drawnPages.journeys),
      group: "drawnPages",
    };
  if (noJourney.some((expression) => expression.test(path)))
    return { names: [] };
  let found;
  for (const [name, group] of groups)
    for (const prefix of group.paths)
      if (path.startsWith(prefix) && prefix.length > (found?.length ?? 0))
        found = { name, length: prefix.length, group };
  if (found)
    return { names: journeysOf(found.group.journeys), group: found.name };
  return { core: true };
}

function changesSince(base) {
  const git = (...args) =>
    execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();
  const from = git("merge-base", base, "HEAD");
  const parts = git("diff", "--name-status", "--no-renames", "-z", from, "HEAD")
    .split("\0")
    .filter(Boolean);
  const changes = [];
  for (let at = 0; at + 1 < parts.length; at += 2)
    changes.push({ deleted: parts[at] === "D", path: parts[at + 1] });
  return changes;
}

function seconds(names) {
  let total = 0;
  for (const name of names)
    total += FILE_START_SECONDS + (index.seconds[name] ?? OTHER_FILE_SECONDS);
  return total;
}

function shardsFor(names, max) {
  const size = Math.max(SHARD_SECONDS, ...names.map((name) => seconds([name])));
  const count = Math.min(max, Math.max(1, Math.ceil(seconds(names) / size)));
  return Array.from({ length: count }, (_, at) => at + 1);
}

function lane(names, all, max) {
  return {
    count: names.length,
    files:
      names.length === all.length
        ? ""
        : names.map((name) => `tests/e2e/${name}.test.ts`).join(" "),
    shards: names.length === 0 ? [] : shardsFor(names, max),
  };
}

function recentCommit() {
  return (
    execFileSync("git", ["log", "-1", "--since=25 hours ago", "--format=%H"], {
      cwd: root,
      encoding: "utf8",
    }).trim() !== ""
  );
}

function requestedTier({ event, tier, base }) {
  if (event === "schedule") return recentCommit() ? "full" : "none";
  if (event !== "workflow_dispatch") return "full";
  if (TIERS.includes(tier)) return tier;
  return base ? "quick" : "full";
}

async function decide(options) {
  const notes = [];
  let tier = requestedTier(options);
  let changes = null;
  if (tier === "none")
    return {
      tier,
      code: false,
      names: [],
      sets: [],
      long: false,
      wasmBuild: false,
      notes: ["No commit in the last 25 hours: the nightly run tests nothing."],
    };
  if (tier !== "full") {
    try {
      if (!options.base) throw new Error("the run names no base commit");
      changes = changesSince(options.base);
    } catch (error) {
      notes.push(
        `The tier ${tier} became full: ${error.message.split("\n")[0]}.`,
      );
      tier = "full";
    }
  }
  if (changes === null) {
    const kitchen = await decideKitchen(options.base);
    notes.push(`Long Kitchen journeys: ${kitchen.reason}.`);
    return {
      tier,
      code: true,
      names: journeys,
      sets: [
        ...setsNamed("ci-"),
        ...(kitchen.long ? setsNamed("kitchen-long-") : []),
      ],
      long: kitchen.long,
      wasmBuild: true,
      notes,
    };
  }

  const code = changes.some(({ path }) => !DOCUMENT.test(path));
  if (!code) {
    notes.push(
      `Only documents changed in ${changes.length} files: the lints run.`,
    );
    return {
      tier,
      code,
      names: [],
      sets: [],
      long: false,
      wasmBuild: false,
      notes,
    };
  }
  const chosen = new Set(index.smoke.journeys);
  const reasons = new Map();
  let all = null;
  let core = null;
  for (const change of changes) {
    const answer = select(change);
    if (answer.all) all ??= change.path;
    else if (answer.core) core ??= change.path;
    else {
      for (const name of answer.names) chosen.add(name);
      if (answer.group && !reasons.has(answer.group))
        reasons.set(answer.group, change.path);
    }
  }
  for (const [group, path] of reasons)
    notes.push(`The group ${group} runs: ${path} changed.`);
  if (core !== null)
    notes.push(
      tier === "affected"
        ? `Every journey runs: ${core} is a core change.`
        : `${core} is a core change: the tier quick adds no journey for it.`,
    );
  if (all !== null) notes.push(`Every journey runs: ${all} changed.`);
  const names =
    all !== null || (core !== null && tier === "affected")
      ? journeys
      : journeys.filter((name) => chosen.has(name));

  const kitchen = await decideKitchen(options.base, {
    physicsOnly: tier === "quick",
  });
  const long = kitchen.long && tier === "affected";
  const sets = kitchen.long
    ? [...setsNamed("ci-"), ...(long ? setsNamed("kitchen-long-") : [])]
    : [];
  notes.push(
    kitchen.long
      ? `Kitchen sets run (${kitchen.reason}): ${sets.join(", ")}.`
      : `No Kitchen set runs: ${kitchen.reason}.`,
  );
  const wasmBuild = changes.some(({ path }) => WASM_BUILD.test(path));
  if (wasmBuild) {
    notes.push("Emscripten WASM physics build check runs.");
  }
  return { tier, code, names, sets, long, wasmBuild, notes };
}

function report(options, { tier, code, names, sets, long, wasmBuild, notes }) {
  const every = names.length === journeys.length;
  const edge = lane(
    names.filter((name) => !robots.has(name)),
    journeys.filter((name) => !robots.has(name)),
    MAX_SHARDS,
  );
  const robot = lane(
    names.filter((name) => robots.has(name)),
    journeys.filter((name) => robots.has(name)),
    MAX_ROBOT_SHARDS,
  );
  const head = execFileSync("git", ["rev-parse", "HEAD"], {
    cwd: root,
    encoding: "utf8",
  }).trim();
  const title =
    `Tier ${tier}, commit ${head.slice(0, 8)}` +
    (options.base && tier !== "full"
      ? `, since ${options.base.slice(0, 8)}`
      : "") +
    `: ${names.length} of ${journeys.length} Platform journeys, ` +
    `${edge.count} in ${edge.shards.length} edge shards and ` +
    `${robot.count} in ${robot.shards.length} robot shards, ` +
    `Kitchen sets: ${sets.join(", ") || "none"}.`;
  console.log(title);
  for (const note of notes) console.log(note);
  if (!every && names.length > 0) console.log(`Journeys: ${names.join(" ")}`);
  if (process.env.GITHUB_OUTPUT)
    appendFileSync(
      process.env.GITHUB_OUTPUT,
      [
        `tier=${tier}`,
        `code=${code}`,
        `journey_files=${edge.files}`,
        `journey_shards=${JSON.stringify(edge.shards)}`,
        `journey_shard_count=${edge.shards.length}`,
        `robot_files=${robot.files}`,
        `robot_shards=${JSON.stringify(robot.shards)}`,
        `robot_shard_count=${robot.shards.length}`,
        `kitchen_sets=${JSON.stringify(sets)}`,
        `kitchen_long=${long}`,
        `wasm_build=${wasmBuild}`,
        `title=${title}`,
        "",
      ].join("\n"),
    );
  if (process.env.GITHUB_STEP_SUMMARY) {
    appendFileSync(
      process.env.GITHUB_STEP_SUMMARY,
      [`**${title}**`, "", ...notes.map((note) => `- ${note}`), ""].join("\n"),
    );
    console.log(`::notice title=CI scope::${title}`);
  }
}

const { values } = parseArgs({
  options: {
    base: { type: "string" },
    check: { type: "boolean" },
    event: { type: "string" },
    explain: { type: "string" },
    tier: { type: "string" },
  },
});
if (values.check) {
  const faults = indexFaults();
  for (const fault of faults) console.error(fault);
  if (faults.length > 0) process.exit(1);
  console.log(`The journey index holds all ${journeys.length} journeys.`);
} else if (values.explain !== undefined) {
  const answer = select({ path: values.explain, deleted: false });
  console.log(
    answer.all
      ? "every journey"
      : answer.core
        ? "core"
        : `${answer.group ?? "no group"}: ${answer.names.length} journeys`,
  );
} else {
  const faults = indexFaults();
  const options = {
    base: values.base ?? "",
    event: values.event ?? "workflow_dispatch",
    tier: faults.length > 0 ? "full" : (values.tier ?? ""),
  };
  for (const fault of faults) console.error(fault);
  report(options, await decide(options));
}
