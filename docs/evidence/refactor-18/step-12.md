# Refactor 18 — Step 12 evidence (part 1)

Date: 2026-12-06.
Branch: `refactor-18-rust`, after step 11. This part fixes the refused change
of F6 and makes one grinder module (F38). The rest of step 12 is not done
(section 4). Like step 11, it changes the controller source hash, and the
browser runtime is not rebuilt.

## 1. The faults

- F6: a refused `prepare` on a busy cell restored the cell from its
  checkpoint with segment number 0 (`host.rs`). The cell refuses a busy
  change in `idle()`, before it writes anything, so the restore was needless,
  and the next segment of the running operation got number 0 again.
- F38: the command shell of the three station cells is one `StationHost`
  since `e9846a9f5` (2026-12-04, after the review). The grinder was still in
  two files: the espresso and the pour-over cells each opened it, restored it
  and checked its dose with their own copy.

## 2. The change

- `host.rs`: a refused `prepare` restores the state before it only when the
  cell wrote something (the digest of its checkpoint changed), and then with
  the segment number of its operation.
- `station_grinder.rs` opens the grinder of a station at its dial, restores
  it from a checkpoint and checks the end of a dose. The espresso and the
  pour-over cells call it; each refusal keeps its text. The dose timing of
  each station stays in its cell, because the two stations purge at
  different steps.
- `verify-persistent-oven-cell.mjs` (`oven-native`, `spanner-oven-native`):
  each paused operation opens in a new host, refuses a removal, and advances.
  The journey asserts that the next segment follows the last one.

## 3. Results

- On the step 11 engine, `spanner-oven-native` with the new case fails: the
  segment after the refused change has number 0, not 1.
- After the fix, 22 native journeys pass. The 12 refusals in the two oven
  journeys reply "The cell is executing an operation", and the next segment
  has number 1. Compared with the step 11 run (masked identity), every file is
  equal except timings, sizes, the commit and the new `busyRefusals` field.
- The grinder: the espresso journey with the `option-o-lagom-casa` grinder,
  the pour-over journey with the `fellow-opus-2` grinder, and the default
  espresso and pour-over journeys ran before and after the module. Only
  `artifactBytes`, `saveBytes` and `wallSeconds` differ.
- Checks: `cargo build --release` and `cargo check --all-targets` with no
  warning, no clippy finding in the changed files, `check-clones`.

## 4. What step 12 still needs

- `Stage` for the robot cell (empty, idle, executing, held, recovering)
  instead of `held`, `grip_disabled`, `resting` and `running`.
- `advance` keeps the operation in the cell until `finish` is complete. A
  journey for it needs a fault that makes `finish` fail.
- One `Hand` type for each appliance lab (F9).
- The segment number in every checkpoint, with one rule (F39).
