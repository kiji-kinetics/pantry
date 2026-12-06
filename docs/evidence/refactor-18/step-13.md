# Refactor 18 — Step 13 evidence

Date: 2026-12-06.
Branch: `refactor-18-rust`, after step 12. Part 1 types the gantry phase,
puts the gantry checkpoint into the envelope, checks its fields on a restore
and rolls a failed advance back (F8). Part 2 moves the gantry arm onto the
shared arm, solver and servo code (F37). Like steps 11 and 12, the step
changes the controller source hash, and the browser runtime is not rebuilt.

## 1. The faults

- F8: the gantry cell kept the label of its last phase (`last_label`) and
  fired its oven receipt on `starts_with("Oven: Baking")`. A renamed label
  lost the receipt with no compile error. A restore took the saved fields
  with no check that they agree, and a failed `Advance` left the cell part
  way through the advance, at no checkpoint.
- F37: the gantry repeated the damped least-squares solver of `ik.rs` and
  the servo law of `servo.rs` in its own copies (`native/gantry.rs`). Its
  checkpoint was plain JSON outside the envelope (Refactor 16, steps 6B and
  6D), with no engine identity and no digest of its payload.

## 2. The change

Part 1:

- `gantry_control.rs`: `PhaseTask` (load-oven, bake-cycle, unload-to-rack)
  replaces the task name, and `PlanSample::phase` is the index of the phase
  in the plan. The wire keeps the task and phase labels.
- `gantry_cell.rs`: the running bake holds `phase` (the index of the phase of
  its last step) in place of `last_label`. A phase event fires when the index
  changes, and the oven receipt fires in the phase whose task is
  `BakeCycle`. The named oven and rack receipts of the report come from their
  lists, so the checkpoint holds each receipt once.
- The checkpoint is a `gantry-cell-checkpoint` envelope (`checkpoint.rs`),
  with the engine identity and the SHA-256 of its payload.
- A restore refuses a checkpoint whose fields disagree: a running bake that
  is not prepared, a phase that is not the plan phase of its last step, more
  operation steps than cell steps, a tray outside the station, or a rack
  receipt before the end of the plan.
- `advance` keeps the engine state and the cell fields before it. A failed
  advance puts them back, so the cell stays at its last checkpoint.
- `Outcome::Completed` boxes its measurements (clippy `large_enum_variant`),
  and `gantry_cell.rs` and `gantry_control.rs` are formatted with `rustfmt`.
- `verify-gantry-cell-journey.mjs`: the restore case also runs the same load
  with no export. After the restore, the cell reports the phase of the export,
  and the segments of the restored load must equal those of the load with no
  export. Each completed run records its largest receipt error and tray tilt.

Part 2:

- `servo.rs`: `Arm::bind_names` binds six named joints and actuators, and
  `Arm::bind` uses it. `command` takes the proportional gains of the arm and
  an optional joint torque (a velocity feed-forward). The transfer world, the
  pour-over station and the gauntlet pass `GAINS` and no torque, so their
  arithmetic is the same.
- `native/gantry.rs`: the arm is an `Arm`. `solve_level_ik` runs `ik::solve`
  with the level grip as a row-major rotation and the gantry's own limits
  (160 iterations, tolerance 5e-5, damping 8e-4), and keeps its error check.
  `step_with_control` runs `servo::command` with the gantry gains, the
  velocity feed-forward and the tray as a `Payload` at its centre.
  `payload_gravity_ff` and the gantry's copy of the solver are deleted, and
  the file is formatted with `rustfmt`. A step ends with `servo::settle`, so
  the gantry now also refuses a MuJoCo warning and an actuator force outside
  its range (all 17 gantry actuators declare one). The rail keeps its own
  servo: it is a prismatic axis, not an arm joint.
- `mj.rs`: `site_bodyid`, for the body of the grip site.

## 3. Results

- The restore proof passes on the step 12 engine and on the part 1 engine:
  the load is exported at step 2,560, inside the phase "Prep: Seat Forks on
  Tray Deck", and the 304 segments after the restore equal those of the load
  with no export.
- `gantry-cell` on the step 12 engine and on the part 1 engine: the summary
  is equal byte for byte (the outcomes, the receipts, the phase events and a
  digest of every segment of the 8 runs, with the digests in the segments
  left out). Compared with masked identity, all 10 files are equal.
- No journey can make an advance fail, so the rollback has no proof. No
  journey can make a checkpoint whose fields disagree: the envelope digest
  refuses a changed payload, and a JavaScript copy of its canonical number
  form is not reliable. The checks guard against an engine fault.
- Part 2 changes the gantry motion a little. The same full bake ran on the
  part 1 engine and on the part 2 engine in lockstep, with 1 tray (26,138
  samples) and with 4 trays (90,162 samples). The largest differences: 0.0005
  rad in an arm joint, 0.008 mm on the rail, 0.26 mm at the clamp, 0.37 mm in
  a tray position and 0.13° of tray tilt. In `gantry-cell` every outcome,
  receipt count and bake time is the same; the largest receipt error changes
  by at most 0.04 mm (6.76 mm to 6.79 mm with 4 trays), and the largest tray
  tilt by less than 0.001°. The restore proof passes on the part 2 engine.
- The 22 native journeys and `appliance-hand` pass on the part 2 engine.
  Compared with the step 12 run (masked identity), 1,339 files are equal. The
  other 13 differ in timings, sizes and the commit, and `gantry-cell` has
  its new fields (the restore reference, the export phase, the receipt
  errors). The transfer, rack and pour-over journeys, which share
  `servo::command`, keep equal samples. The final engine (with
  `servo::settle`) gives `gantry-cell` results equal byte for byte to the
  part 2 run.
- The three journeys that need Python `mujoco` (`ur5e-payload-envelope`,
  `loose-tin-tray-limits` and `ingredient-loads`) failed in the earlier runs
  of steps 11 and 12 only because this Mac had no Python `mujoco`. They pass
  on the final engine with a Python 3.11 venv that `uv pip install --offline`
  filled from the local uv cache (`requirements-physics.txt`). `arm-python`
  needs Blender's `bpy`, which is not in the cache; it did not run.
- Checks: `cargo build --release` and `cargo check --all-targets` with no
  warning, no clippy finding in the changed files, `rustfmt --check` on the
  three gantry files and the changed shared files.

## 4. The browser rebuild

The owner allowed the toolchain downloads on 2026-12-06. Emscripten 4.0.10
and the pinned MuJoCo 4.0.0 source (`ac60eae3`) built the browser engine of
steps 11 to 13:

- Runtime bundle
  `68daa49e4ed9485815969231fcedef33ac29e5f104215ce3c647198729e43808`
  (`build-browser.mjs --install-portal`) and execution bundle
  `7f350ff5457e2dc71b647b341455828483bf2af609946d78876ce5b744c4587c`
  (`build-execution-bundle.mjs --install-portal`). The execution bundle
  replaces `9341f01e` of step 21, which was never uploaded. The checkpoint
  schema stays 4.
- `check-physics-bundle.mjs`: the controller source hash of the native build,
  the pins and the rebuilt execution worker agree. Its only errors are that
  the new bundles (and the old local folder of `9341f01e`) are not yet in
  `repo-binaries.json`; the R2 upload writes them.
- `browser-linkage` passes again: the native and the browser engines have one
  controller source hash.
- 28 Wasm and dual-backend journeys pass (`two-cell`, `pause-after-start`,
  `host-session`, `batch-cycles`, the oven and spanner Wasm journeys,
  `recovery-wasm`, `live-appliance-move`, `recipe-appliance-wasm`,
  `canvas-appliance-report`, `cell-definitions`, `oven-engine`, `financier`,
  `oven-financier`, `playback-fidelity`, `idle-contacts`, `engine-cell`,
  `espresso`, `pour-over`, `host-programs`, `comparison-matches-run`,
  `robot-limits` and the three `recurring-recovery` journeys).
- The CI sets `ci` (37 journeys, `gantry-bake-browser` included) and
  `kitchen-long` (7 journeys) pass against a Portal dev server of this
  branch, and so do `pour-over-browser`, `cafe-shift-grinders-browser`,
  `appliance-report-browser`, `live-appliance-move-browser` and
  `pastry-bench-browser`.

## 5. Release

- The two new bundles are in R2 since 2026-12-06. `9341f01e` was not
  uploaded; nothing names it.
- Steps 11 to 13 run in production since the Platform release of 2026-12-06
  (`dev` at `568874eba`). Production serves the runtime `68daa49e` and the
  execution bundle `7f350ff5`; their files equal the build.
