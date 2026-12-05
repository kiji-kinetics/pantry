# Refactor 18 — Step 17 evidence: one scenario builder module

Date: 2026-12-05.
Branch: `plan-107`, rebased onto `dev` at `f1bd0a55f`.
Step 17 closes the scenario-helper part of F42 (`mass`, `lot`, `input`, `move`,
`task` and sibling builder helpers across the bakery recipe compilers).

All runs were on one Mac. No time in this file is a reference measurement.

## 1. Shared module

`packages/production-simulation/src/recipes/bakery/scenario-builder.ts` (289
lines) holds the shared scenario builder primitives:

- Quantities and durations: `mass`, `count`, `seconds`, `readMass`, `readCount`,
  `readPositiveDuration`.
- Identifiers, holders and claims: `taskKey`, `lotKey`, `claim`,
  `carrierHolder`, `storageHolder`.
- Material flow: `pool`, `input`, `lotOutput`, `exitOutput`, `pushExit`.
- Carriers: `acquire`, `release`, `move`, `moveDuration` (kept separate from
  `move` so seconds and microsecond `TickDuration` values cannot mix).
- Executors and tasks: `declaredExecutor`, `attendedExecutor`, `buildTask`.
- Common scenario entries: `massProduct`, `capacityResource`,
  `materialStorage`, `openingStock`, `readColdCell`.

The five F42 files now import from `./scenario-builder.ts`:

- `tea-process.ts` (`-57` lines): keeps `teaStrainTiming` and the tea-specific
  wrappers (`lot`, `loss`, `task`) on top of `scenario-builder.ts`, and
  re-exports the existing entry helpers for tea callers so no package entry
  export breaks.
- `black-sesame.ts` (`-106` lines)
- `pie.ts` (`-78` lines)
- `financier-preparation.ts` (`-58` lines)
- `financier-production.ts` (`-108` lines)

Five sibling recipe files that shared the same helper copies also moved onto
`./scenario-builder.ts`:

- `ginger-decoction.ts` (`-11` lines)
- `latte.ts` (`-40` lines)
- `siphon.ts` (`-33` lines)
- `espresso.ts` (`-26` lines)
- `pour-over.ts` (`-21` lines)

Net change across `packages/production-simulation`: 10 files changed
(`+224 / -761`) plus `scenario-builder.ts` (`+289`), for `-248` lines total.

## 2. Before-vs-after scenario digests

All 27 compiled scenarios (25 standalone admitted scenarios plus the 2 shift
workflow fragments) were compiled before and after the refactor with the same
defined persistent cells and compared with `diff -u`: **0 bytes changed across
all 27 scenarios.**

| Case | Scenario id | Workflows | Tasks | Admitted / canonical SHA-256 (first 16 hex) | Parity |
| --- | --- | ---: | ---: | --- | --- |
| `financier-preparation-hazelnut` | `financier-preparation` | 1 | 13 | `0933843a9408e8e2` | Equal |
| `financier-preparation-coffee` | `financier-preparation` | 1 | 12 | `4e082a0047065519` | Equal |
| `financier-preparation-matcha` | `financier-preparation` | 1 | 12 | `8c6df379d8cb9a75` | Equal |
| `financier-preparation-black-sesame` | `financier-preparation` | 1 | 13 | `d92da0673d5f1451` | Equal |
| `financier-recipe-manual` | `financier-recipe` | 3 | 39 | `4c6a6496af6059a7` | Equal |
| `financier-recipe-multi-wave` | `financier-recipe` | 7 | 126 | `fb9bb90d34cc1a24` | Equal |
| `financier-recipe-cold-cell` | `financier-recipe` | 3 | 42 | `8d3b090706911a6f` | Equal |
| `black-sesame-skip-manual` | `black-sesame-milk` | 2 | 26 | `c439fa784f129176` | Equal |
| `black-sesame-skip-cold-cell` | `black-sesame-milk` | 2 | 29 | `266ec90764495850` | Equal |
| `black-sesame-refresh-excess-cold-cell` | `black-sesame-milk` | 2 | 33 | `b97e83bda0e3e1bb` | Equal |
| `pie-full` | `pies` | 5 | 64 | `d5c5bcfe23e3d63d` | Equal |
| `pie-prep` | `pies` | 3 | 24 | `ea69926ec7617e33` | Equal |
| `pie-assembly` | `pies` | 2 | 40 | `96d9ba4f22f574cc` | Equal |
| `ginger-black-tea` | `ginger-black-tea` | 1 | 17 | `f41657c42669a613` | Equal |
| `ginger-milk-tea` | `ginger-milk-tea` | 2 | 29 | `1becbd2034a649c6` | Equal |
| `mixed-tea` | `mixed-tea` | 3 | 43 | `91b99f5a2fae22c3` | Equal |
| `afternoon-prep` | `afternoon-prep` | 6 | 64 | `3585709bfedf5dac` | Equal |
| `morning-shift` | `bakery-shift` | 17 | 258 | `cdecc6d5f0c7723e` | Equal |
| `six-hour-shift` | `bakery-shift` | 17 | 258 | `ff129e0d2c3920d1` | Equal |
| `latte` | `latte-service` | 1 | 8 | `2d0bd90283a5ae4f` | Equal |
| `siphon` | `siphon-service` | 1 | 6 | `9f12a4ab0f1caf01` | Equal |
| `espresso` | `espresso-service` | 1 | 1 | `6727bb50fa32c345` | Equal |
| `espresso-shift` (fragment) | `espresso-service` | 1 | 3 | `cc40944449de96a7` | Equal |
| `pour-over` | `pour-over-service` | 1 | 1 | `de03a8d20168ba23` | Equal |
| `pour-over-shift` (fragment) | `pour-over-service` | 1 | 5 | `1179cc95029a2723` | Equal |
| `financier-floor` | `financier` | 3 | 33 | `a7d54344862c479e` | Equal |
| `cafe-shift` | `cafe-shift` | 4 | 40 | `197417436e3a2392` | Equal |

## 3. Journeys and checks

| Check | Result |
| --- | --- |
| `workflow-document` (9 recipes on Wasm MuJoCo) | Passed (264.2 s) |
| `floor-run` (30 cases vs planner) | Passed (0.5 s) |
| `financier` | Passed (5.4 s) |
| `black-sesame` | Passed (0.6 s) |
| `black-sesame-cold-handling` | Passed (10.7 s) |
| `financier-cold-handling` | Passed (8.6 s) |
| `ginger-tea` | Passed (0.4 s) |
| `ginger-milk-tea` | Passed (20.3 s) |
| `bakery-shift` | Passed (6.6 s) |
| `check:types` (`production-simulation`, `bakery-workflow`, `platform`, `portal`) | Passed |
| `lint:clones` (ratchet lowered by 5 copies / 116 lines: 685 → 680, 11,834 → 11,718) | Passed |
| `lint:unused`, `lint:entry-exports`, `lint:physics-bundle`, `lint:kitchen-dom`, `lint:layers`, `lint:file-size`, `lint:runtime-boundary`, `lint:journey-index`, `lint:doc-links`, `lint:plan-numbers` | Passed |

## 4. Clone ratchet reduction

Four file pairs dropped in `scripts/clones-ratchet.json`:

- `black-sesame.ts = financier-production.ts`: removed (`-1` copy, `-24` lines)
- `black-sesame.ts = pie.ts`: removed (`-2` copies, `-43` lines)
- `black-sesame.ts = tea-process.ts`: removed (`-1` copy, `-18` lines)
- `latte.ts = siphon.ts`: reduced from 2 copies (48 lines) to 1 copy (17 lines)
