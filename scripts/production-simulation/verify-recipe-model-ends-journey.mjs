// Refactor 18, step 16 (F26): six recipe playback models had no end state.
// `stepBatch` stopped at an outcome but did not keep it, so a caller that
// stepped an ended run again got samples past the end: a failed batter or bake
// run then read "none" and later "completed".
//
// The journey runs each of the six models with each of its checks until the
// run ends, and records a digest of all the samples. It then steps the ended
// run again and records what the model gives. The digests are the evidence
// that a change of the model code keeps the samples: run the journey on the
// old code and on the new code and compare `samples.json`.
//
// Usage: tsx scripts/production-simulation/verify-recipe-model-ends-journey.mjs <fresh output dir>
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { canonicalJson, sha256Hex } from "../../packages/std/src/index.ts";
import { LatteSimulationEngine } from "../../packages/production-simulation/src/recipes/latte/model.ts";
import {
  DEFAULT_FINANCIER_BAKE_RECIPE,
  FinancierBakeSimulationEngine,
} from "../../packages/production-simulation/src/recipes/financier-bake/model.ts";
import {
  DEFAULT_FINANCIER_BATTER_RECIPE,
  FinancierBatterSimulationEngine,
} from "../../packages/production-simulation/src/recipes/financier-batter/model.ts";
import {
  DEFAULT_FINANCIER_PACK_RECIPE,
  FinancierPackSimulationEngine,
} from "../../packages/production-simulation/src/recipes/financier-pack/model.ts";
import {
  DEFAULT_GINGER_TEA_COBOT_RECIPE,
  GingerTeaSimulationEngine,
} from "../../packages/production-simulation/src/recipes/ginger-tea/model.ts";
import {
  BlackSesameCobotSimulationEngine,
  DEFAULT_BLACK_SESAME_COBOT_RECIPE,
} from "../../packages/production-simulation/src/recipes/black-sesame/model.ts";

const out = process.argv[2];
if (!out) throw new Error("Give a fresh output directory.");
mkdirSync(out, { recursive: true });

const LATTE = {
  revision: 1,
  appliance: "linea",
  milkG: 180,
  targetMilkC: 62,
  check: "none",
};

const MODELS = [
  {
    recipe: "latte",
    make: (check) => new LatteSimulationEngine({ ...LATTE, check }),
    checks: ["none", "overheated-milk", "low-steam-pressure"],
  },
  {
    recipe: "financier-bake",
    make: (check) =>
      new FinancierBakeSimulationEngine({
        ...DEFAULT_FINANCIER_BAKE_RECIPE,
        check,
      }),
    checks: [
      "none",
      "carrier-handoff-recovery",
      "cell-2-restage-recovery",
      "under-preheated",
      "over-baked",
    ],
  },
  {
    recipe: "financier-batter",
    make: (check) =>
      new FinancierBatterSimulationEngine({
        ...DEFAULT_FINANCIER_BATTER_RECIPE,
        check,
      }),
    checks: ["none", "burnt-butter", "guard-interlock"],
  },
  {
    recipe: "financier-pack",
    make: (check) =>
      new FinancierPackSimulationEngine({
        ...DEFAULT_FINANCIER_PACK_RECIPE,
        check,
      }),
    checks: ["none", "warm-demould", "underweight-box"],
  },
  {
    recipe: "ginger-tea",
    make: (check) =>
      new GingerTeaSimulationEngine({
        ...DEFAULT_GINGER_TEA_COBOT_RECIPE,
        check,
      }),
    checks: ["none", "late-straining-hold", "dropped-pan-recovery"],
  },
  {
    recipe: "black-sesame",
    make: (check) =>
      new BlackSesameCobotSimulationEngine({
        ...DEFAULT_BLACK_SESAME_COBOT_RECIPE,
        check,
      }),
    checks: ["none", "overweight-unreconciled", "enclosure-interlock"],
  },
];

// A view steps the model a few steps per frame; the journey does the same.
const STEPS_PER_CALL = 7;
const MAX_STEPS = 200_000;
// A failed bake reads "completed" after about 160 more calls on the old code.
const CALLS_AFTER_END = 3_000;

const samples = [];
const ends = [];
for (const model of MODELS) {
  for (const check of model.checks) {
    const engine = model.make(check);
    const run = [engine.initialSample()];
    let end = null;
    while (end === null && run.length < MAX_STEPS) {
      const batch = engine.stepBatch(STEPS_PER_CALL);
      assert.ok(batch.length > 0, `${model.recipe}/${check}: an empty batch`);
      run.push(...batch);
      end = batch[batch.length - 1].outcome;
    }
    assert.ok(end !== null, `${model.recipe}/${check}: no outcome`);
    samples.push({
      recipe: model.recipe,
      check,
      steps: run.length,
      outcome: end.kind,
      digest: await sha256Hex(canonicalJson(run)),
    });
    // The run ended: a view that steps it again must keep reading its end.
    const endSample = canonicalJson(run[run.length - 1]);
    const outcomesAfterEnd = new Set();
    let sameEnd = true;
    for (let call = 0; call < CALLS_AFTER_END; call++) {
      const again = engine.stepBatch(STEPS_PER_CALL);
      for (const sample of again) {
        outcomesAfterEnd.add(sample.outcome?.kind ?? "none");
        if (canonicalJson(sample) !== endSample) sameEnd = false;
      }
    }
    ends.push({
      recipe: model.recipe,
      check,
      outcome: end.kind,
      outcomesAfterEnd: [...outcomesAfterEnd].sort(),
      sameEnd,
    });
  }
}

writeFileSync(
  resolve(out, "samples.json"),
  `${JSON.stringify(samples, null, 2)}\n`,
);
writeFileSync(resolve(out, "ends.json"), `${JSON.stringify(ends, null, 2)}\n`);
const changed = ends.filter((end) => !end.sameEnd);
const failed = samples.filter((sample) => sample.outcome === "failed");
console.log(
  `recipe models: ${samples.length} runs, ${failed.length} failed runs, ${changed.length} runs changed after their end`,
);
assert.ok(failed.length > 0, "no check made a run fail");
assert.deepEqual(
  changed.map(
    (end) =>
      `${end.recipe}/${end.check}: ${end.outcome}, then ${end.outcomesAfterEnd.join(" and ")}`,
  ),
  [],
  "a run that ended must keep its end",
);
