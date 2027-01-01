import { execFile } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";

import { afterAll, beforeAll, expect, it } from "vitest";

import {
  explainFailure,
  type SeedRun,
  type SimulationTarget,
} from "./target.ts";

const TIMEOUT_MS = 600_000;

export function simulationSuite(
  suite: Readonly<{
    open: () => Promise<SimulationTarget>;
    script: readonly string[];
    regressions: readonly Readonly<{
      seed: string;
      keep?: readonly string[];
      found: string;
    }>[];
    rules: string;
    seeds: number;
    reaches: readonly string[];
  }>,
): void {
  let target: SimulationTarget;

  beforeAll(async () => {
    target = await suite.open();
  }, TIMEOUT_MS);

  afterAll(() => target.close());

  const expectPass = async (run: SeedRun): Promise<void> => {
    if (run.failure === null) return;
    expect.fail(await explainFailure(target, run));
  };

  if (suite.regressions.length > 0)
    it.each(suite.regressions)(
      "keeps the fix that seed $seed found: $found",
      async ({ seed, keep }) =>
        expectPass(await target.play(seed, keep && new Set(keep))),
      TIMEOUT_MS,
    );

  it(
    "gives the same log for the same seed in each process",
    async () => {
      const directory = mkdtempSync(join(tmpdir(), "simulation-log-"));
      const logOfProcess = async (name: string): Promise<string> => {
        const log = join(directory, `${name}.log`);
        await promisify(execFile)(
          process.execPath,
          [...suite.script, "--seed", "same", "--log", log],
          { maxBuffer: 10_000_000 },
        );
        return readFileSync(log, "utf8");
      };
      try {
        const [first, second] = await Promise.all([
          logOfProcess("first"),
          logOfProcess("second"),
        ]);
        const here = await target.play("same");
        expect(second).toBe(first);
        expect(first).toBe(`${here.log.join("\n")}\n`);
        expect(here.injected.length).toBeGreaterThan(0);
      } finally {
        rmSync(directory, { recursive: true, force: true });
      }
    },
    TIMEOUT_MS,
  );

  it(
    `keeps ${suite.rules} for ${suite.seeds} seeds of faults`,
    async () => {
      const reached = new Set<string>();
      for (let seed = 1; seed <= suite.seeds; seed += 1) {
        const run = await target.play(String(seed));
        await expectPass(run);
        for (const state of run.outcomes.keys()) reached.add(state);
      }
      expect([...reached]).toEqual(expect.arrayContaining([...suite.reaches]));
    },
    TIMEOUT_MS,
  );
}
