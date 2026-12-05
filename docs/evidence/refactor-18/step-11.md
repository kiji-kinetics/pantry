# Refactor 18 — Step 11 evidence

Date: 2026-12-06.
Branch: `refactor-18-rust`, after step 21 (`refactor-18` at `563fa7082`). The
change is in the Rust engine `crates/bakery-native` and in two journey
scripts. It changes the controller source hash, so the pinned browser runtime
(`d8164210eeba…`) no longer matches the source. The browser bundle is not
rebuilt: the Emscripten 4.0.10 folder on this machine has no `emcc`, and the
MuJoCo 4.0.0 source has no git data for the pin check. Both need downloads.
`pnpm lint:physics-bundle` refuses this branch until a new runtime bundle and
a new execution bundle are built and uploaded.

## 1. The faults (F7, F10, F11, F46, F47)

- F7: a transfer phase was a name (`&'static str`), and the control loop
  compared the name with `"lift"`, `"transfer"`, `"settled"`,
  `"recovery_settled"` and `"human_handling"`. A renamed phase lost its rule
  with no compile error. Each phase also held two flags, `closed` and
  `carrying`, which permit a carrying jaw that is open.
- F10: the espresso cell had two tables of step thresholds, one in `advance`
  and one in `restore`.
- F11: the pour-over controller kept `carrying`, `grip` and `clock_zero` beside
  its phase. `Drain` used `clock_zero.unwrap_or(step)`, so a brew with no
  detected pour never timed out in the drain.
- F46: `handoff::continue_loaded`, `rack::continue_returned` and `tray_parked`
  had no caller. `closed_loop.rs`, `door.rs` and `perception.rs` (2,931 lines)
  served only the `bakery-gauntlet` binary, but they were part of the engine
  identity.
- F47: `gantry_cell.rs` held seven unit tests.

## 2. The change

- `transfer.rs`: `PhaseKind` names the 31 phases, and `PhaseKind::label` gives
  the wire label, which is the old name. `Grip` is `Open`, `Closed` or
  `Carrying`. The control loop matches `PhaseKind`; the plan on the wire keeps
  its `name`, `closed` and `carrying` fields. The three spanner plans share
  `spanner_seat_and_grasp`, beside `spanner_place_and_release`.
- `espresso_cell.rs`: `Phase::steps` and `Phase::offset` are the one table;
  `advance` and `restore` read it.
- `pour_over_control.rs`: the phases after the lift hold the grip that the lift
  measured (`Transfer`, `Tare`, `Pour`, `Rest` and `Return`), and
  `Phase::carrying` replaces the `carrying` field. `Drain { since }` holds the
  start of its clock: the recipe clock's zero, or the step that entered the
  drain when no pour was detected. The aim functions take the grip as a
  parameter and cannot fail. `clock_zero` stays: it is the recipe clock of the
  brew, which the report reads after the drain.
- `host.rs`: `Reply::Failed { message, missing }` replaces the hand-written
  JSON of a failed command. The wire shape is the same.
- `closed_loop.rs`, `door.rs` and `perception.rs` moved to `gauntlet/`. They are
  modules of the `bakery-gauntlet` binary and are out of `controller_files`.
- The three functions with no caller and the type `CycleOutput` are deleted.
- The unit tests of `gantry_cell.rs` are deleted. The new journey
  `verify-gantry-cell-journey.mjs` (`gantry-cell`, native) replaces them: the
  nominal shift with 1 and 4 trays, a 4-tray unload, the three declared faults
  and a restore after the engine process is lost. Each run records a digest of
  its segments.

## 3. Results

- The same 31 native journeys ran before the change (on `563fa7082`) and
  after it, on this Mac with the native SDK. Before: 28 passed, 3 failed and
  1 was skipped. After: the same 27 passed, and the new `gantry-cell` passed.
  The 3 failures and the skip are the same in both runs: this Mac has no
  Python `mujoco` module (`ur5e-payload-envelope`, `loose-tin-tray-limits`,
  and `ingredient-loads`, which needs the first) and no Blender `bpy` module
  (`arm-python`).
- `browser-linkage` passed before and fails after. It asserts that the native
  build and the pinned browser runtime have one controller source hash, and
  the browser runtime is not rebuilt (section 4).
- The comparison (`scripts/production-simulation/compare-journey-outputs.mjs`)
  reads each output file of the two runs, opens each recording pack and each
  JSON string, and masks every SHA-256 digest: the controller hashes, the
  bundle and run identities, the checkpoint digests and the digest file
  names. Of 1,397 files in 25 journey folders, 1,374 are equal. The other 23:
  - 15 files of 9 journeys hold timings, compressed sizes, output paths or
    profiler shares (`wallSeconds`, `driveMs`, `recordingBytes`,
    `p95Milliseconds`, `percentOfActive`, the `sample` text of
    `step-profile`). The recordings in the same folders are equal after they
    are inflated.
  - 8 files of `pour-over`: the paused checkpoint holds the grip in its phase
    (`phase.grip`) and no `carrying` or `grip` field. The grip has the same
    value, and every other field of the controller is equal. The 6 brews have
    equal results; only their wall time and compressed save size differ.
- `gantry-cell` ran on the old engine (built from `563fa7082`) and on the new
  one. The artifacts are equal byte for byte: the outcomes, the receipts, the
  advances and a digest of every segment of the 7 runs (with the digests in
  the segments left out).
- `spanner_seat_and_grasp` came after the main run. `spanner-oven-native`
  (the load, retrieve and rack plans of the spanner) ran again on the final
  engine: 99 of 99 files equal.
- The phases of `transfer.rs` were also compared in the source: each of the
  79 phases has the same label, target, time and grip as before (27
  carrying, 8 closed, 44 open).
- Checks: `cargo build --release` (every binary) and `cargo check
--all-targets` with no warning; `rustfmt --check` on each changed file that
  was formatted before; clippy finds nothing new in the changed files (its 24
  findings are in other files); `pnpm lint:source`, with `check-clones` and
  the journey index.

## 4. What waits

- The browser runtime and execution bundles: repair the Wasm toolchain
  (Emscripten 4.0.10 and the pinned MuJoCo 4.0.0 git source need downloads),
  run `build-browser.mjs` and `build-execution-bundle.mjs`, and upload both
  to R2. The browser journeys of the Kitchen then run again on the new
  runtime. Steps 12 and 13 change the same identity, so one rebuild after
  them is cheaper than one for each step.
