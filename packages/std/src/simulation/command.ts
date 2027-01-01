import { writeFileSync } from "node:fs";
import { parseArgs } from "node:util";

import {
  explainFailure,
  type SeedRun,
  type SimulationTarget,
} from "./target.ts";

export async function runSimulationCommand(
  open: () => Promise<SimulationTarget>,
  args: readonly string[],
): Promise<void> {
  const { values } = parseArgs({
    args: [...args],
    options: {
      seed: { type: "string" },
      keep: { type: "string" },
      from: { type: "string", default: "1" },
      seeds: { type: "string", default: "100" },
      log: { type: "string" },
    },
  });
  const target = await open();
  try {
    if (values.seed === undefined)
      await runMany(target, Number(values.from), Number(values.seeds));
    else await runOne(target, values.seed, values.keep, values.log);
  } finally {
    target.close();
  }
}

async function runOne(
  target: SimulationTarget,
  seed: string,
  keep: string | undefined,
  log: string | undefined,
): Promise<void> {
  const run = await target.play(
    seed,
    keep === undefined ? undefined : new Set(keep.split(",")),
  );
  if (log === undefined) console.log(run.log.join("\n"));
  else writeFileSync(log, `${run.log.join("\n")}\n`);
  if (run.failure === null) {
    console.log(`Seed ${run.seed} passed after ${run.steps} steps`);
    return;
  }
  console.log(`Seed ${run.seed} failed: ${run.failure.message}`);
  process.exitCode = 1;
}

async function runMany(
  target: SimulationTarget,
  from: number,
  seeds: number,
): Promise<void> {
  const startedAt = process.uptime();
  let steps = 0;
  let faults = 0;
  const reached = new Map<string, number>();
  const failed: SeedRun[] = [];
  for (let seed = from; seed < from + seeds; seed += 1) {
    const run = await target.play(String(seed));
    steps += run.steps;
    faults += run.injected.length;
    for (const [state, amount] of run.outcomes)
      reached.set(state, (reached.get(state) ?? 0) + amount);
    if (run.failure === null) continue;
    failed.push(run);
    console.log(`Seed ${run.seed} failed: ${run.failure.message}`);
  }
  const seconds = (process.uptime() - startedAt).toFixed(1);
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
  console.log(await explainFailure(target, first));
}
