# Refactor 18 — Step 13 evidence (part 1)

Date: 2026-12-06.
Branch: `refactor-18-rust`, after step 12. Part 1 types the gantry phase,
puts the gantry checkpoint into the envelope, checks its fields on a restore
and rolls a failed advance back (F8). Like steps 11 and 12, it changes the
controller source hash, and the browser runtime is not rebuilt.

## 1. The faults

- F8: the gantry cell kept the label of its last phase (`last_label`) and
  fired its oven receipt on `starts_with("Oven: Baking")`. A renamed label
  lost the receipt with no compile error. A restore took the saved fields
  with no check that they agree, and a failed `Advance` left the cell part
  way through the advance, at no checkpoint.
- F37, the checkpoint: the gantry checkpoint was plain JSON outside the
  envelope (Refactor 16, step 6D), with no engine identity and no digest of
  its payload.

## 2. The change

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
  and the three gantry files are formatted with `rustfmt`.
- `verify-gantry-cell-journey.mjs`: the restore case also runs the same load
  with no export. After the restore, the cell reports the phase of the export,
  and the segments of the restored load must equal those of the load with no
  export. Each completed run records its largest receipt error and tray tilt.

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
- Checks: `cargo build --release` and `cargo check --all-targets` with no
  warning, no clippy finding in the changed files, `rustfmt --check` on the
  three gantry files.

## 4. What waits

- Part 2: the gantry arm on `ik.rs` and `servo.rs` (F37). It changes the
  gantry motion.
- The browser runtime and execution bundles (see step 11).
