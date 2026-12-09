# Refactor 18 — D7 measurement

Date: 2026-12-09. Source: `dev` at `f7901586c`, runtime `68daa49e` and
execution bundle `7f350ff5` (the bundles of production). The owner said "Do
D7 with your recommendations" on 2026-12-09.

## 1. Why a local measurement

Production had no saved run on 2026-12-09 (04:13 UTC): no row in
`bakery_agent_run_save` or `bakery_agent_scenario_save`, and no object under
`bakery-runs/`, `bakery-run-prepared/`, `bakery-run-artifacts/` or
`bakery-run-published/` of `pantry-archive-apac`. A save that a headless
journey writes has the same shape as the save that the Portal stages
(`{ kind, document, artifacts }`, each artifact with its digest and byte
length), and it comes from the same engine, so its size does not depend on
the place.

## 2. What ran

`node scripts/production-simulation/run-journeys.mjs --id <ids> --output <dir>`
with 14 journeys. 12 passed. `espresso` and `pour-over` did not start: they
need the native binary `crates/bakery-native/target/release/bakery-native`,
which the worktree did not build. `six-hour-shift`, `recipe-appliance-wasm`,
`workflow-branch` and `host-session` passed but write no saved-run file.

## 3. Results

102 saved-run files in 8 journeys, 48 of them with artifacts. The largest save
of each journey:

| Journey                   | Saves | Largest save: artifacts | Its bytes | Largest artifact | Its document |
| ------------------------- | ----- | ----------------------- | --------- | ---------------- | ------------ |
| `oven-financier`          | 11    | 95                      | 85.7 MB   | 2.40 MB          | 0.13 MB      |
| `morning-shift`           | 4     | 21                      | 40.5 MB   | 2.37 MB          | 7.88 MB      |
| `financier-cold-handling` | 3     | 10                      | 19.7 MB   | 2.37 MB          | 0.95 MB      |
| `batch-cycles`            | 7     | 7                       | 13.2 MB   | 2.39 MB          | 0.04 MB      |
| `bakery-shift`            | 3     | 8                       | 12.9 MB   | 2.41 MB          | 1.26 MB      |
| `oven-engine`             | 17    | 5                       | 8.2 MB    | 2.34 MB          | 0.06 MB      |
| `two-cell`                | 4     | 3                       | 1.4 MB    | 1.42 MB          | 0.05 MB      |
| `financier`               | 53    | 0                       | 0         | —                | 0.03 MB      |

- The artifacts are recording packs (about 2.4 MB each at most) and rack-cell
  checkpoints (a few kB).
- The one finished server job in production (2026-12-07) has 10 artifacts
  and 15.8 MB, in the same range.
- Repeats: the 48 saves hold 458 MB of artifacts, of which 361 MB are
  different digests. A store by digest for each Organisation would keep 21%
  less, at about 0.015 USD for each GB and month.

## 4. Result for D7

- No save is above 100 MB, so the copy of D4 stays. The largest save copies
  95 artifacts in about 190 R2 calls of the 10,000 that one request may make,
  one artifact at a time in memory.
- No D1 row and no store by digest. The 21% of repeated bytes cost less than
  0.01 USD for each month at the measured sizes.
- Not measured: the espresso and pour-over recordings, a save of a six-hour
  shift (its run document alone is 10.8 MB), and a real save in production.

## 5. The measurement script

Run it on the output folder of `run-journeys.mjs`:
`node measure-saves.mjs <output folder>`.

```js
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

const root = process.argv[2];
const rows = [];
function walk(dir, journey) {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    const st = statSync(path);
    if (st.isDirectory()) {
      if (!["executions", "runtimes", "journey-logs"].includes(name))
        walk(path, journey ?? name);
      continue;
    }
    if (!name.endsWith(".json") || st.size < 200) continue;
    let save;
    try {
      save = JSON.parse(readFileSync(path, "utf8"));
    } catch {
      continue;
    }
    if (!Array.isArray(save?.artifacts) || save.document === undefined)
      continue;
    const sizes = save.artifacts.map((a) => a.byteLength);
    rows.push({
      journey,
      file: path.slice(root.length + 1),
      artifacts: sizes.length,
      bytes: sizes.reduce((a, b) => a + b, 0),
      largest: Math.max(0, ...sizes),
      document: Buffer.byteLength(JSON.stringify(save.document)),
    });
  }
}
walk(root);
for (const row of rows.sort((a, b) => b.bytes - a.bytes))
  console.log(JSON.stringify(row));
```
