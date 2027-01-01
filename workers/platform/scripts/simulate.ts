import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { runSimulationCommand } from "@kiji-kinetics/std/simulation/command";
import type { SimulationTarget } from "@kiji-kinetics/std/simulation";
import { runnerImport } from "vite";

import config from "../vitest.config.ts";

const [name = "", ...args] = process.argv.slice(2);
const run = fileURLToPath(
  new URL(`../tests/simulation/${name}/run.ts`, import.meta.url),
);
if (name === "" || !existsSync(run))
  throw new Error("Name a folder of workers/platform/tests/simulation");
const { module } = await runnerImport<{
  openSimulation: () => Promise<SimulationTarget>;
}>(run, { ...config, configFile: false, logLevel: "error" });
await runSimulationCommand(module.openSimulation, args);
