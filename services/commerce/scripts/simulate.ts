import { registerHooks } from "node:module";

import { runSimulationCommand } from "@kiji-kinetics/std/simulation/command";

const WORKERS_MODULE = new URL(
  "../tests/cloudflare-workers-module.ts",
  import.meta.url,
).href;

registerHooks({
  resolve: (specifier, context, next) =>
    specifier === "cloudflare:workers"
      ? { url: WORKERS_MODULE, shortCircuit: true }
      : next(specifier, context),
});

await runSimulationCommand(
  async () =>
    (await import("../tests/simulation/run.ts")).openOrdersSimulation(),
  process.argv.slice(2),
);
