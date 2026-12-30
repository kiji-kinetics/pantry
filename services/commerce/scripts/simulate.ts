import { writeFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { parseArgs } from "node:util";

import type { SeedRun } from "../tests/simulation/run.ts";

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

const { values } = parseArgs({
  options: {
    seed: { type: "string" },
    keep: { type: "string" },
    from: { type: "string", default: "1" },
    seeds: { type: "string", default: "100" },
    log: { type: "string" },
  },
});

const { createCafeTemplate, removeCafeTemplate } =
  await import("../tests/simulation/world.ts");
const { describeFailure, runSeed, shrinkSeed } =
  await import("../tests/simulation/run.ts");

const started = performance.now();
const template = await createCafeTemplate();
try {
  if (values.seed === undefined)
    await runMany(Number(values.from), Number(values.seeds));
  else {
    const keep =
      values.keep === undefined ? undefined : new Set(values.keep.split(","));
    const run = await runSeed(template, values.seed, keep);
    if (values.log === undefined) console.log(run.log.join("\n"));
    else writeFileSync(values.log, `${run.log.join("\n")}\n`);
    console.log(
      run.failure === null
        ? `Seed ${run.seed} passed after ${run.steps} steps`
        : `Seed ${run.seed} failed: ${run.failure.message}`,
    );
    if (run.failure !== null) process.exitCode = 1;
  }
} finally {
  removeCafeTemplate(template);
}

async function runMany(from: number, seeds: number): Promise<void> {
  let steps = 0;
  let faults = 0;
  const reached = new Map<string, number>();
  const failed: SeedRun[] = [];
  for (let seed = from; seed < from + seeds; seed += 1) {
    const run = await runSeed(template, String(seed));
    steps += run.steps;
    faults += run.injected.length;
    for (const [state, amount] of run.outcomes)
      reached.set(state, (reached.get(state) ?? 0) + amount);
    if (run.failure === null) continue;
    failed.push(run);
    console.log(`Seed ${run.seed} failed: ${run.failure.message}`);
  }
  const seconds = ((performance.now() - started) / 1_000).toFixed(1);
  console.log(
    `${seeds} seeds, ${steps} steps, ${faults} faults, ${failed.length} failed, ${seconds} s`,
  );
  console.log(
    [...reached]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([state, amount]) => `${state}: ${amount}`)
      .join("\n"),
  );
  const first = failed[0];
  if (first === undefined) return;
  process.exitCode = 1;
  console.log(describeFailure(await shrinkSeed(template, first)));
}
