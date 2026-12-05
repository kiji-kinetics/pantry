# Refactor 18 — Step 12 evidence (parts 1 to 3)

Date: 2026-12-06.
Branch: `refactor-18-rust`, after step 11. Part 1 fixes the refused change of
F6 and makes one grinder module (F38). Part 2 gives the robot cell one
`Stage` and keeps the operation when its end fails (F6). Part 3 gives every
checkpoint one rule for the segment number (F39). F9 is not done (section 4). Like step 11, it changes the controller source hash, and the
browser runtime is not rebuilt.

## 1. The faults

- F6: a refused `prepare` on a busy cell restored the cell from its
  checkpoint with segment number 0 (`host.rs`). The cell refuses a busy
  change in `idle()`, before it writes anything, so the restore was needless,
  and the next segment of the running operation got number 0 again.
- F6, the lifecycle: the robot cell kept `held`, `resting` and `running` as
  three fields. Four of their combinations are stages; the types permitted
  the others. `advance` took the operation out of the cell before `finish`, so an
  error in `finish` lost the operation.
- F39: three rules for the segment number. A station checkpoint held the
  number of the next segment and refused a restore with another number. The
  gantry checkpoint held it, and a restore wrote the given number over it.
  The robot cell checkpoint had no number, and a restore took any number.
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
- `cell.rs`: `Stage` is `Idle { resting }`, `Executing`, `Held` or
  `Recovering`; an empty cell is an idle cell whose slot is inactive.
  `Stage::next` is the one transition: a start, a recovery or the end of an
  operation, and a refusal leaves the stage as it was. The checkpoint keeps
  its fields (`held`, `resting`, `operation`); a restore refuses a held or
  executing checkpoint that also holds a rest. `advance`, `bounded` and
  `pause` work on the operation in the cell, and `finish` puts the stage,
  the slot, the servo and the recorded segments back when a step of the end
  fails.
- One rule for the segment number (F39): the checkpoint of an operation
  holds the number of its next segment, and a restore names the same number
  or is refused; an idle checkpoint has number 0. The robot cell's saved
  operation has `sequence`, and a pause raises the number before it seals, as
  the stations do; the gantry checks the number instead of writing over it.
  The envelope binds each checkpoint to the engine that wrote it, so the
  schema version stays 4.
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
- The stage: the same 22 native journeys pass. Compared with the part 1 run
  (masked identity), 1,340 files are equal, all 105 files of each oven
  journey included; the other 11 differ only in timings, sizes, the output
  path and the commit.
- The segment rule: the same 22 native journeys pass. Compared with the
  part 2 run (masked identity), 1,281 files are equal. In the other 70, the
  saved operation has the new `sequence` field (86 times, always added,
  never changed), and timings, the checkpoint size and the commit differ.
  `persistent-cell` has a new case: a paused operation restored with the
  next number plus one is refused ("The segment number differs from the
  checkpoint"). Before part 3, the robot cell took any number.
- Checks: `cargo build --release` and `cargo check --all-targets` with no
  warning, no clippy finding in the changed files, `check-clones`.

## 4. What step 12 still needs

- No journey makes `finish` fail, so the rollback of `finish` has no proof.
  It needs a declared fault in the engine.
- One `Hand` type for each appliance lab (F9). Only Wasm journeys move an
  appliance vessel (`live-appliance-move`, `recipe-appliance-wasm`,
  `canvas-appliance-report`), so the samples can be compared only after the
  browser runtime is rebuilt. Do it with that rebuild.
- The gantry checkpoint is still outside the envelope; step 13 moves it.
