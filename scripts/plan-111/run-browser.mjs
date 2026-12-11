#!/usr/bin/env node
// Runs a sheet multiplayer journey (Plan 111) in real browsers against an
// isolated local Worker with its own D1. The Portal is served from source.
//
//   node scripts/plan-111/run-browser.mjs [--journey <file>] [--entry <path>]
//     [--artifacts <folder>] [--cli <playwright_cli.sh>]
//
// A journey file holds one `async (page) => { … }` function for the
// Playwright CLI. It opens a second browser context for each more person.
import { spawn, spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdirSync, openSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { prepareFixtureState } from "../lib/fixture-worker.mjs";
import { sleep } from "../../packages/std/src/index.ts";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "../..");
const WORKER = "http://127.0.0.1:8811";
const PORTAL = "http://127.0.0.1:3111";

const { values: args } = parseArgs({
  options: {
    journey: { type: "string", default: join(here, "browser-costs.js") },
    entry: { type: "string", default: "/kitchen-preview.html?page=costs" },
    artifacts: {
      type: "string",
      default: join(root, "output/playwright/plan-111"),
    },
    cli: {
      type: "string",
      default: join(homedir(), ".codex/skills/playwright/scripts/playwright_cli.sh"),
    },
  },
});
const artifacts = resolve(args.artifacts);
mkdirSync(artifacts, { recursive: true });
const runId = randomUUID().slice(0, 8);
const session = `plan111-${runId}`;
const persistence = join(root, "tmp", `plan111-browser-${runId}`);
mkdirSync(persistence, { recursive: true });
const config = join(here, "wrangler.jsonc");

/** Starts a server in its own process group, with its output in a log. */
function start(name, command, commandArgs) {
  const log = openSync(join(artifacts, `${name}.log`), "w");
  return spawn(command, commandArgs, {
    cwd: root,
    detached: true,
    stdio: ["ignore", log, log],
  });
}

function stop(child) {
  try {
    process.kill(-child.pid, "SIGTERM");
  } catch {
    // The server ended already.
  }
}

async function ready(url, child) {
  for (let attempt = 0; attempt < 300; attempt += 1) {
    if (child.exitCode !== null) throw new Error(`The server ended: ${url}`);
    try {
      await fetch(url);
      return;
    } catch {
      await sleep(200);
    }
  }
  throw new Error(`The server did not become ready: ${url}`);
}

function cli(name, command) {
  const result = spawnSync(
    "bash",
    [args.cli, "--session", session, ...command],
    { cwd: root, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 },
  );
  const output = `${result.stdout}${result.stderr}`;
  writeFileSync(join(artifacts, `${name}.log`), output);
  if (result.status !== 0 || output.includes("### Error"))
    throw new Error(`${name} failed:\n${output.slice(0, 3000)}`);
  return output;
}

const servers = [];
let opened = false;
let failed = false;
try {
  prepareFixtureState({
    config,
    persistence,
    log: join(artifacts, "fixture-state.log"),
  });
  const worker = start("worker", "node", [
    join(here, "sheet-provider.mjs"),
    config,
    persistence,
    "8811",
  ]);
  servers.push(worker);
  const portal = start("portal", "pnpm", [
    "--filter",
    "@kiji-kinetics/portal",
    "exec",
    "vite",
    "--config",
    join(here, "vite.config.ts"),
  ]);
  servers.push(portal);
  await ready(`${WORKER}/test/health`, worker);
  await ready(`${PORTAL}${args.entry}`, portal);
  const fixtures = await (
    await fetch(`${WORKER}/test/setup`, { method: "POST" })
  ).json();
  cli("open", ["open", `${PORTAL}${args.entry}`]);
  opened = true;
  const journey = readFileSync(resolve(args.journey), "utf8")
    .trim()
    .replace(/;$/u, "")
    .replaceAll("JOURNEY_FIXTURES", JSON.stringify(fixtures))
    .replaceAll("JOURNEY_ARTIFACTS", JSON.stringify(artifacts));
  const output = cli("journey", ["run-code", journey]);
  const start_ = output.indexOf("### Result\n") + "### Result\n".length;
  const result = JSON.parse(
    output.slice(start_, output.indexOf("\n### Ran Playwright code", start_)),
  );
  const evidence = {
    backend: "isolated local production Worker routing and D1",
    identity: "independent browser contexts with real control sessions",
    journey: result,
  };
  writeFileSync(
    join(artifacts, "results.json"),
    `${JSON.stringify(evidence, null, 2)}\n`,
  );
  console.log(JSON.stringify(evidence, null, 2));
  if (result.result !== "passed") throw new Error("The journey did not pass");
} catch (error) {
  failed = true;
  console.error(error);
} finally {
  try {
    if (opened) cli("close", ["close"]);
  } catch (error) {
    console.error(error);
  }
  for (const server of servers.reverse()) stop(server);
}
process.exit(failed ? 1 : 0);
