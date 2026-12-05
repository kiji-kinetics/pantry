# Refactor 18 — Step 16 evidence

Date: 2026-12-06.
Branch: `refactor-18`, after step 10. The change is in the package and in four
Portal labels. No engine file, no bundle and no contract changed.

All runs were on one Mac. No time in this file is a reference measurement.

## 1. The fault (F26)

Six recipe playback models (latte, financier bake, financier batter,
financier pack, ginger tea and black sesame) gave the sample of each step from
the time alone. `stepBatch` stopped at an outcome but did not keep it. A
caller that stepped an ended run again got samples past the end, and a failed
run then read "none" and later "completed".

## 2. The change (16A)

- `recipes/recipe-playback.ts` is new. `RecipePlayback` advances the steps of
  one run and keeps the end: once a sample has an outcome, each later call
  gives that sample again. Each of the six models gives the sample of a step
  number and calls the kernel.
- The six models shared four copies of `clamp`, `smoothstep`, `lerp` and
  `lerpVec3` each. They import them from the kernel module now.
- D5: a reading that a formula made says "Modelled". The four recipe views
  that said "Measured" (latte, black sesame, financier batter, ginger tea) say
  "Modelled" in English and "モデル値" in Japanese.

## 3. Journey

`recipe-model-ends` is new. It runs each model with each of its checks (20
runs, 11 of them fail) until the run ends, and records a digest of all the
samples. It then steps each ended run 3,000 more times, as a view that keeps
its timer can do.

| Code                       | Runs | Failed runs | Runs that change after the end | Failed runs that later read "completed" |
| -------------------------- | ---- | ----------- | ------------------------------ | --------------------------------------- |
| Before (branch at step 10) | 20   | 11          | 20                             | 9                                       |
| After (16A)                | 20   | 11          | 0                              | 0                                       |

The `samples.json` of the two runs are equal: each of the 20 runs gives the
same samples, step for step, up to its end. The journey fails on the old code
and passes on the new code.

The recipe browser journeys of step 8 passed with the change (see
[step 10](step-10.md), run of 10e).

## 4. Not done (16B)

- A stage table as data for each model: the models still derive the phase from
  time limits in code.
- One timing table for the scenario compiler and the model of each recipe
  (F41).
