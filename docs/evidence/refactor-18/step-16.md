# Refactor 18 — Step 16 evidence

Date: 2026-12-06.
Branch: `refactor-18`, after step 10 (16A) and after step 20 (16B). The
change is in the package and in four Portal labels. No engine file, no bundle
and no contract changed.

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

## 4. The change (16B)

- `recipe-playback.ts` holds the stage table of a model: `recipeStages` takes
  the id and the length of each stage, in order. `stageAt` gives the stage of
  a time and the seconds since its start, and `stageSpan` gives the start and
  the end of a run of stages. A start is summed on a microsecond grid, so it
  is the number that the model wrote by hand before (2.4 + 16 is 18.4).
- Each of the six models reads its stages from its table. The time limits of
  its stages are no longer in its code, and the timeline of its view comes
  from the same table. The sub-steps inside one stage stay in the code of
  that stage.
- The latte (F41): `recipes/latte/stages.ts` is the one table of the model
  and of the scenario compiler. The compiler gave the pitcher grasp 1 s and
  the steam stretch 10 s; it now gives the model's 2.6 s and 7.8 s. The
  timeline of the view ended the espresso stage at 20 s; it now ends at
  20.6 s, where the model ends the transfer of the cup.
- The other five recipes have no table that the compiler shares. Their
  compilers take the authored lengths of a real batch, in minutes, and the
  models stay a 60-second view that D5 labels "Modelled".

## 5. Results (16B)

- `recipe-model-ends`: the `samples.json` and `ends.json` of the 20 runs are
  equal before and after 16B.
- The latte run of `workflow-document` (`latteArms`, in microseconds):

  | Code   | Steam stretch starts | Shot ends  | Pour starts |
  | ------ | -------------------- | ---------- | ----------- |
  | Before | 3,400,000            | 19,400,000 | 25,600,000  |
  | After  | 5,000,000            | 21,000,000 | 25,000,000  |

  The longer grasp moves the shot and the stretch later, and the shorter
  stretch lets the pour start 0.6 s earlier. The order that the journey
  checks holds.

- `workflow-branch` passed, and the clone ratchet fell by one copy (639).
- On the branch with steps 16B, 19 and 21 (`output/journeys/branch-final`),
  17 journeys passed and none failed, in 893 s: the 10 recipe browser
  journeys of step 8 that are still in the index (`siphon-browser` is not),
  `recipe-model-ends`, `workflow-document`, `workflow-branch` and their
  inputs. The samples of `recipe-model-ends` there are equal to the samples
  before 16B.
- The latte E2E files (`bakery-workflow-draft`,
  `custom-scenario-floor-sweep`, `kitchen-schedule-slack`,
  `bakery-workflow-agent`) passed with the new latte timing
  ([step 19](step-19.md)).
