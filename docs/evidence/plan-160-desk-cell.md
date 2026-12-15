# Plan 160 — evidence of the FR5 desk cell

[Plan 160](../gantry/plan-160-fairino-fr5-bridge.md) collects its proof here, one
section for each phase. Phase 1 is in simulation; the later phases add the runs on
SimMachine and on the arm.

## Phase 1 — the desk cell in simulation (15 December 2026)

Result: an FR5 with the fork-clamp tool completes a load and an unload on each of
the four oven shelves of a bake run, in one persistent MuJoCo cell. Each fixture can
move 20 mm along each floor axis and both moves still complete.

Run it again:

```sh
MUJOCO_DIR=<MuJoCo 4.0.0 SDK> cargo build --locked --release --manifest-path crates/bakery-native/Cargo.toml
node scripts/production-simulation/verify-fr5-desk-cell-journey.mjs <new output directory>
```

The journey (row `fr5-desk-cell` of `scripts/production-simulation/journeys.json`,
CI set `ci-8`) takes about 25 s on a Mac. It writes `fr5-desk-cell.json` (the layout,
the places, the seconds, the margins and the tolerance results) and
`recording.json.gz` (the joints and the tray at 10 Hz). Model hash of the run:
`2ac4d7248af1906cd78e3293cfb30085744995ef4c672d5c69e8fa179b31ffe0`.

### The layout

The cell is a composed workcell (`workcell_layout.v1`). The robot base is the origin;
+x is the direction in which the forks enter a tray. All values are in metres.

| Part         | Centre on the floor | Notes                                                    |
| ------------ | ------------------- | -------------------------------------------------------- |
| FR5          | (0, 0)              | On a pedestal; the base flange is 0.75 m above the floor |
| Cold table   | (1.15, −0.50)       | Top at 0.80 m; the tray overhangs its front edge         |
| Deck oven    | (1.15, 0.275)       | MBCO-5E model, mouth towards the arm, door fixed open    |
| Cooling rack | (0.30, 0.50)        | Rails at 0.50 m, between the arm and the oven mouth      |

The low cooling rack is the result of the search. A rack at table height beside the
table or the oven has no free place in the FR5's reach: the three fixtures stand in
front of the arm, and the oven is 0.9 m wide. A tray leaves the oven above the low
rack and then goes down onto it.

### The places to copy to the desk

The tray centre at each place, relative to the robot base (x, y, z). These are the
points to teach at the pendant (Phase 3) and to build the mock fixtures around.

| Place        | x     | y      | z      |
| ------------ | ----- | ------ | ------ |
| Cold table   | 0.890 | −0.500 | 0.051  |
| Oven shelf 1 | 1.137 | 0.375  | −0.125 |
| Oven shelf 2 | 1.137 | 0.375  | −0.037 |
| Oven shelf 3 | 1.137 | 0.375  | 0.051  |
| Oven shelf 4 | 1.137 | 0.375  | 0.139  |
| Cooling rack | 0.300 | 0.500  | −0.239 |

The mock oven needs only these shelves and a mouth that the forks pass. It does not
need the 0.9 m body of the MBCO-5E.

### The moves

One cell runs the four cycles in order: a person puts a tray on the table, the arm
loads it, the arm unloads it onto the cooling rack, and a person takes it away. A
load after the first starts at the cooling rack, so it includes the return to the
table.

| Shelf | Load (s) | Unload (s) | Warnings           |
| ----- | -------- | ---------- | ------------------ |
| 1     | 38.5     | 29.5       | `slip` on the load |
| 2     | 48.5     | 29.1       | `slip` on the load |
| 3     | 53.7     | 28.9       | none               |
| 4     | 47.1     | 29.0       | none               |

- The slowest load is 53.7 s and the slowest unload 29.5 s. A bake run plans today
  with the FR10 times: 38.5 s and 40 s (`MOVE_SECONDS` in `run-start.ts`). Phase 5
  decides if the plan takes the times of the arm that it uses.
- The highest joint speed is 70% of the rated speed (the load) and 19% (the unload).
  No move reaches the torque clamp or the penetration bound.
- `slip` means that the tray moved more than 10 mm in the grip
  (`SLIP_BOUND_M`). It is a warning, not a failure: the tray still reached its place
  within 10 mm and 5°. The two low shelves show it; shelves 3 and 4 do not.

### The tolerance

Each fixture moved −20 mm and +20 mm along x and along y, one at a time, gives a
completed load and unload on shelf 3: 12 of 12 layouts. One table move (−20 mm in x)
adds a `slip` warning. In the search before the journey, 42 of 45 combined moves of
the oven and the rack (each ±20 mm) completed. The three failures put the oven 20 mm
nearer to the table and the rack 20 mm farther from it, together.

### The load

The model carries a 2.0 kg tray with 1 kg of ingredients, with a clamp force of
100 N. The simulated tool weighs 1.5 kg. Tool and load are 4.5 kg, against the FR5's
5 kg payload.

The simulated tool is a parallel jaw: two 260 mm forks under the tray and a clamp
that closes 40 mm onto the rim with up to 100 N. A real gripper for decision `D2`
needs at least that stroke and force, and the forks on its fingers.
