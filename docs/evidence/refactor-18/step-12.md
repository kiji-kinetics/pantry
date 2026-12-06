# Refactor 18 — Step 12 evidence (parts 1 to 4)

Date: 2026-12-06.
Branch: `refactor-18-rust`, after step 11. Part 1 fixes the refused change of
F6 and makes one grinder module (F38). Part 2 gives the robot cell one
`Stage` and keeps the operation when its end fails (F6). Part 3 gives every
checkpoint one rule for the segment number (F39). Part 4 gives the appliance
lab one hand (F9). Like step 11, it changes the controller source hash, and
the browser runtime is not rebuilt.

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
- F9: the appliance lab kept its hand in two fields (`hand` and
  `held_part`), and a vessel on a drive socket (the blenders, the milk
  frother and the grinder cups) had a second hand in `Vessel`. Grasp, move
  and release chose one of the two hands by the name of the lab. The types
  permitted both hands to hold, and a restore accepted that. A grasp of the
  dishwasher rack while the hand held a part was accepted: the part stayed in
  the air with the last force of the hand (0.55 m above the floor, 3 s later).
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
- One hand (F9): `Hand::Holding` holds its part (`HeldPart`: the vessel of
  the lab or a dishwasher part) and the pose target; `held_part` and
  `Vessel.hand` are gone. `Vessel::apply` reads the hand of the lab. Grasp,
  move, release and engage use the one hand, and a release takes the force of
  the hand off the part that it held. A grasp while the hand holds a
  dishwasher part is refused. A restore refuses a held vessel in a mixer, a
  wash part outside the dishwasher and a held vessel that is coupled. A
  planetary mixer keeps `attachment_holds` for its tools, and its hand stays
  released.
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
- The hand: the new native journey `appliance-hand`
  (`verify-appliance-hand-journey.mjs`) sends 15 appliance requests in 8
  cases. A blender jar, a milk jug and a grinder catch cup move 7 cm away,
  come back and couple to the drive; a dishwasher bowl goes into the rack and
  is loaded; a mixer beater leaves its coupling and couples again; a
  portafilter leaves its group; a held jar continues in a new engine process
  at its lifted height; and 7 requests are refused. For the 14 requests
  that both engines accept, the summary on the part 3 engine and on the new
  one is equal byte for byte: the outcomes, the refusals and a digest of
  every body pose in every sample. Two runs on the part 3 engine were equal
  byte for byte. In the recordings only the hand fields differ: 236 samples
  have no `controller.vessel.hand`, and each of the 14 checkpoints holds the
  hand once, with its part. In the 4 checkpoints with a held part, the pose
  and the part are the same as before.
- The new refusal case (a grasp of the rack while the bowl is held) fails on
  the part 3 engine: the grasp was accepted, and the bowl stayed at 0.55 m.
- The same 22 native journeys and `appliance-hand` pass. Compared with the
  part 3 run (masked identity), 1,337 files are equal. The other 14 differ in
  timings, sizes and the commit, and 3 espresso checkpoints have no
  `held_part`.
- Checks: `cargo build --release` and `cargo check --all-targets` with no
  warning, no clippy finding in the changed files, `check-clones`.

## 4. What waits

- No journey makes `finish` fail, so the rollback of `finish` has no proof.
  It needs a declared fault in the engine.
- The gantry checkpoint is still outside the envelope; step 13 moves it.
