import { afterAll, beforeAll, expect, it } from "vitest";

import regressions from "./simulation/regressions.json" with { type: "json" };
import {
  describeFailure,
  runSeed,
  shrinkSeed,
  type SeedRun,
} from "./simulation/run.ts";
import {
  createCafeTemplate,
  removeCafeTemplate,
  type CafeTemplate,
} from "./simulation/world.ts";

const SEEDS = 30;
const TIMEOUT_MS = 600_000;

let template: CafeTemplate;

beforeAll(async () => {
  template = await createCafeTemplate();
}, TIMEOUT_MS);

afterAll(() => removeCafeTemplate(template));

async function expectPass(run: SeedRun): Promise<void> {
  if (run.failure === null) return;
  expect.fail(describeFailure(await shrinkSeed(template, run)));
}

it.each(regressions)(
  "keeps the fix that seed $seed found: $found",
  async ({ seed, keep }) =>
    expectPass(await runSeed(template, seed, keep && new Set(keep))),
  TIMEOUT_MS,
);

it(
  "gives the same log for the same seed",
  async () => {
    const first = await runSeed(template, "same");
    const second = await runSeed(template, "same");
    expect(second.log).toEqual(first.log);
    expect(first.injected.length).toBeGreaterThan(0);
  },
  TIMEOUT_MS,
);

it(
  `keeps every order, payment and stock rule for ${SEEDS} seeds of faults`,
  async () => {
    const reached = new Set<string>();
    for (let seed = 1; seed <= SEEDS; seed += 1) {
      const run = await runSeed(template, String(seed));
      await expectPass(run);
      for (const state of run.outcomes.keys()) reached.add(state);
    }
    expect([...reached]).toEqual(
      expect.arrayContaining([
        "order cancelled",
        "order fulfilled",
        "payment partially_refunded",
        "payment refunded",
        "refund succeeded",
        "unplaced capture_unplaced",
      ]),
    );
  },
  TIMEOUT_MS,
);
