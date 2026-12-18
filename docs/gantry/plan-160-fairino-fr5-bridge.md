# Plan 160 — A real FAIRINO FR5 behind the shop gateway

Status: proposed on 15 December 2026. Phase 1 is done (15 December 2026): the FR5
desk cell completes each move in simulation
([evidence](../evidence/plan-160-desk-cell.md)). No arm is bought; the owner buys it
in a few months. The decisions `D1–D6` wait for the owner; each has a default.

Connects to: [DEV-01 — Devices](../specs/areas/devices/01-devices.md),
[KIT-02 — Physics and equipment models](../specs/areas/kitchen/02-physics-and-equipment-models.md),
AD-046 in [ENG-01](../specs/engineering/01-decision-log.md), the gateway README
(`services/shop-gateway/README.md`), the controller protocol (`crates/cobot-protocol`)
and the controller simulator (`crates/bakery-native/controller/README.md`).

Owner: Devices (`crates/shop-gateway` and the two new crates of this plan). Kitchen
keeps the bake runs (`areas/kitchen/server/bakes/`); this plan changes no Kitchen code
before Phase 5.

## Goal

Pantry drives cobots only in simulation today. The gateway's `cobot` adapter talks to
`cobot-controller`, a program that answers like two FAIRINO FR10 controllers and a deck
oven. No line of Pantry has moved a real arm.

With this plan:

- One real FAIRINO FR5 on a desk takes the same named tasks as the simulated FR10s,
  through the same gateway, the same protocol and the same Devices page.
- A bake run moves real mould groups between real (mock) shelves, with the second arm
  and the oven still simulated.
- Faults of a real arm (emergency stop, collision, a lost grip, a pulled cable) reach
  the Bakes page as the holds that the simulator already proves.
- The FR5's real move times show how far the MuJoCo model is from the arm.

The desk cell is the test bed for Kiji Gantry before an arm enters a kitchen.

## Economics

- **Hardware.** The FR5 is about ¥750,000 before tax at MISUMI Japan (about ¥825,000
  with tax), seen on 15 December 2026. A US reseller's kit has the arm, the control box,
  the button box with the emergency stop and the power cable; the MISUMI kit is not
  checked. A gripper, a rigid stand and the mock fixtures cost more; their prices are
  not checked.
- **Why the FR5 and not a cheaper arm.** The FR5 is in Pantry's robot catalog, with a
  MuJoCo model. One FAIRINO SDK runs the FR3, FR5 and FR10, so code that works on the
  desk works on the FR10 of the bake cell. The FR3 costs only about ¥30,000 less.
- **Platform cost.** None. The plan adds no message to the gateway protocol, no cron,
  no alarm, no poll and no queue. The bridge runs on the shop computer and talks to the
  controller on the LAN. An Organisation with no arm writes nothing new.
- **Model cost.** None. The bridge is plain code.

## Rules

- **Named tasks only (AD-046).** Pantry and the gateway send named tasks. Joint angles,
  speeds, taught points, the collision level, the safety zones and the emergency stop
  stay on the FAIRINO controller. `crates/fairino` has no function for a safety setting
  or a raw motion, so the bridge cannot call one.
- **Pantry's `stop` is not an emergency stop.** The emergency stop is the hardware
  button box on the controller. Each test has a person at that button.
- **The client knows nothing of Pantry.** `crates/fairino` speaks to a FAIRINO
  controller and names no Pantry message, as `crates/iot-sensors` does for LoRaWAN.
  Only the bridge maps its events to `crates/cobot-protocol`.
- **No retry.** The bridge never runs a move again. An outcome that it cannot prove is
  `indeterminate`, and a person settles it on the Bakes page. After a restart or a lost
  link, the bridge reads the controller's state; it does not start a program.
- **One protocol.** The bridge uses the types of `crates/cobot-protocol`. If the real
  arm needs a new field or fault code, the crate, the simulator and the bridge change in
  one commit.
- **Safety in Japan.** A robot with a motor above 80 W needs a fence, or a risk
  assessment for collaborative work, when employees work near it (労働安全衛生規則
  第150条の4). The desk cell has no employee near it. A move into a kitchen needs its
  own assessment and is not in this plan.

## Facts from the code (`d0656c871`)

- `crates/cobot-protocol` defines the wire: the gateway sends `hello`, `submit`,
  `status`, `pause`, `resume` and `stop`; a controller sends `hello`, `task`, `control`,
  `clock`, `fault`, `fault_cleared` and `observed`. Each controller line has a
  `sequence` that only rises and a monotonic `clockMs`.
- `CobotTask` has two kinds: `move_mould_group` (from a place to a place; a place is a
  station and a shelf) and `bake`. The stations are `cold_rack` (12 shelves), `oven`
  (4) and `cooling_rack` (12).
- The gateway's adapter (`crates/shop-gateway/src/cobot.rs`) reads the controller
  addresses from `cobots.json`, journals each dispatch before the `submit`, and after a
  reconnect asks `status` for each open task. It never submits again.
- A bake run needs two active cobots with the `move_mould_group` capability and one oven
  with `bake` at the kitchen location (`areas/kitchen/server/bakes/run-start.ts`).
  `MOVE_SECONDS` (38.5 s load, 40 s unload) come from the FR10 physics cases.
- The simulator keeps one world for its three devices
  (`crates/bakery-native/controller/sim.rs`). Its oven refuses a `bake` with no group on
  an oven shelf (`oven_empty`), and it refuses a move while the oven door is in use.
  A real arm outside that world would make the simulated oven refuse.
- Shadow mode exists (S5 in `areas/kitchen/server/bakes/run.ts`). A shadow run sends
  nothing. The controller runs the bake from its own program, the controller reports
  each move as `observed`, and the run matches it to its plan with the time difference.
- In the robot comparison of the Rehearsal tools, the FR5 completes table to rack but
  finds no continuous path table to oven in the standard layout. The FR10 completes
  both.

## FAIRINO facts

From FAIRINO's documentation (`fairino-doc-en.readthedocs.io`) and the Python SDK
source (`FAIR-INNOVATION/fairino-python-sdk`, `Robot.py`, SDK V2.3.2 for controller
software V4.0.2), read on 15 December 2026. Phase 2 confirms each fact on the arm.

- **Network.** The controller is `192.168.58.2` by default. Commands are XML-RPC at
  `http://<ip>:20003`. The state comes from the CNDE stream on TCP 20005 (a binary
  little-endian frame, every 4 to 1,000 ms; the SDK uses 8 ms). A Lua file goes up on
  TCP 20010. Port 8080 carries a documented text command protocol, and port 8083 a
  legacy state frame.
- **SDKs.** C++, C#, Python and Java, all Apache-2.0. There is no Rust SDK, but the
  Python source shows each XML-RPC method, port and frame.
- **Programs.** `ProgramLoad`, `ProgramRun`, `ProgramPause`, `ProgramResume`,
  `ProgramStop`, `GetProgramState` (1 stopped, 2 running, 3 paused), `LuaUpload`,
  `GetLuaList`. A caller passes values with `SetSysVarValue(id, value)` (ids 1 to 20)
  or with CNDE input registers, which a Lua program reads; a program writes back
  through output registers.
- **State.** The CNDE frame has the program state, the robot mode, the error
  `main_code` and `sub_code`, the emergency stop, the collision state, the TCP pose and
  the gripper state. `GetGripperMotionDone` gives 0 moving, 1 done with no object,
  2 done with an object, 3 object dropped (3 since V4.0.1). `ResetAllError` clears only
  the errors that allow a reset.
- **Safety.** The collision level (1 to 10), the speed limits, 8 safety walls and the
  emergency stop types are set in the WebApp, behind a safety password (the default is
  `12345678`). Some SDK calls also change safety values (`SetAnticollision`,
  `SetCollisionStrategy`, `SetLimitPositive`, `SetPowerLimit` and others).
- **Grippers.** `SetGripperConfig` supports Robotiq 2F-85, Huiling, Tianji, DH Robotics
  PGI-140 and Zhixing CTPM2F20. The tool flange has 4 × M6 holes and an M12 8-pin
  connector with I/O, RS485 and 24 V / 1.5 A.
- **Simulation.** FAIRINO SimMachine is the controller software as a VirtualBox VM or
  a Docker image (`fairino_simmachine`, a privileged container on an Ubuntu host, WebApp
  at `192.168.58.2`). The documentation does not say that the SDK calls work against
  it; it runs the same controller software, so they likely do.
- **The FR5.** 5 kg payload, 922 mm reach, ±0.02 mm repeatability, about 22 kg, IP54.
  Its control box (AC MINI) takes 100–240 V AC, 10 A, single phase, and is
  245 × 180 × 44.5 mm.
- **Versions.** The controller software is V4.0.2 (27 November 2026). V4.0.0 added
  optional TLS to the commands; V4.0.1 added the gripper value 3. No compatibility table
  of SDK and controller versions exists.

## Design

```text
Pantry ──socket── shop gateway ──cobots.json──┬── fairino-controller ──LAN── FR5 controller
                  (cobot adapter, no change)  │      (this plan)
                                              └── cobot-controller (simulated FR10 + oven)
```

- **`crates/fairino`**: a client library for one FAIRINO controller: XML-RPC calls on
  port 20003 for the programs, the system variables and the errors, and the CNDE state
  stream on port 20005. Only the calls that this plan needs; no safety and no motion
  call. No Pantry names.
- **`fairino-controller`** (a binary in a crate of its own): one device on one TCP port.
  It answers the gateway with the lines of `crates/cobot-protocol`, as the simulator
  does. The gateway does not change: `cobots.json` points `cobot-1` at it.
- **Places are taught points.** Each place (`cold_rack` shelf 3, for example) is a
  point taught at the teach pendant and named on the controller. A move runs one Lua
  program, `kiji_move_mould_group.lua`, which the bridge loads with `ProgramLoad`. The
  bridge writes the group, the source and the destination to system variables before
  `ProgramRun`. The bridge refuses a place with no taught point (`invalid_place`).
- **States.** A program that runs is `running`, with a phase that the program writes to
  an output register (pick, carry, place). A program that ends with the gripper open at
  the destination is `completed` with `carrierAt: destination`. Gripper value 3 (object
  dropped) raises `GRIP_LOST`. The emergency stop raises `ESTOP`, and the collision
  state raises `ARM_STOP`. A controller error during a move raises a `fault` with the
  main and sub code, and ends the task `indeterminate` with the last known `carrierAt`.
- **Hello.** `kind: cobot`, `model: FAIRINO FR5`, the controller's serial and software
  version, and the capability `move_mould_group` revision 1.
- **Sequence and clock.** The bridge keeps its last sequence in a state file, so the
  sequence rises across a restart. `clockMs` is the bridge's monotonic clock.
- **Mixed cell.** `cobot-controller` gets an option `--external cobot-1=<host>:<port>`.
  It then serves only `cobot-2` and the oven, reads the bridge's lines, moves a group in
  its world when the real move completes, and holds the oven door while the real arm is
  in an oven move. The bake run then sees two cobots and an oven, as today.

## Phases

0. **Buy and set up (the owner).** Get a quote with the gripper of `D2`, a rigid stand
   and the delivery time. Bolt the stand to the floor or to a heavy table; the arm
   weighs about 22 kg. Change the WebApp password and the safety password from their
   defaults. Set the collision level and a reduced speed for the desk. Print the mock
   fixtures from Phase 1 (a cold rack, an oven box with a door, a cooling rack) at full
   size, with light mould groups.
1. **The desk cell in simulation. Done on 15 December 2026.** Make an FR5 layout of
   the cold rack, the oven and the cooling rack that completes the load and the
   unload in MuJoCo. Record its nominal move times and the fixture positions to copy
   to the desk. This needs no arm. Result: a composed workcell with the cold table
   and the oven 1.15 m in front of the arm and a low cooling rack (rails at 0.50 m)
   before the oven mouth. Each of the four shelves completes both moves; the slowest
   load takes 53.7 s and the slowest unload 29.5 s. Each fixture can move 20 mm. The
   journey is `scripts/production-simulation/verify-fr5-desk-cell-journey.mjs`. The
   simulated tool is the fork clamp, not a model of a real gripper.
2. **The client library.** `crates/fairino` with the program calls, the system
   variables, the errors and the CNDE stream. First install SimMachine on a Linux
   computer and check that it answers the SDK calls. Prove the library against
   SimMachine with a script that reads the state, uploads and runs one Lua program,
   pauses, resumes and stops it; then repeat the script on the arm. Write the confirmed
   facts into the section above. This phase can start before the arm arrives.
3. **Shadow mode on the real arm.** `fairino-controller` reports `hello`, `clock`,
   faults and `observed` moves. A person starts the taught bake program at the pendant;
   a Pantry shadow run at the desk location matches each move. Pantry sends nothing to
   the arm. This is the first contact of Pantry with a real arm.
4. **Dispatch in the mixed cell.** The bridge accepts `submit`, `status`, `pause`,
   `resume` and `stop`. The simulator gets `--external`. A real bake run loads and
   unloads real mould groups with the FR5, while the simulated FR10 and oven do their
   part. Then the faults: press the emergency stop in a move, block the arm until its
   collision detection stops it, pull a group from the gripper, pull the network cable.
   Each ends as a hold that a person settles.
5. **Real times.** Compare the FR5's observed seconds with the Phase 1 nominal times.
   If a bake run must plan with the times of the arm that it uses, `MOVE_SECONDS`
   comes from the device model instead of the FR10 constant.
6. **Specs.** DEV-01 (the bridge, its setup and its limits), AD-046 (the repository
   now holds a bridge to a real controller), KIT-02 (the FR5 desk cell), and the
   gateway README.

Phases 1 and 2 need no Pantry release. Phase 3 is the first phase that a person sees in
the Portal.

## Before the arm arrives

The owner buys the arm in a few months. Most of the work needs no arm:

| Phase | Without the arm                                                           | Waits for the arm                                                |
| ----- | ------------------------------------------------------------------------- | ---------------------------------------------------------------- |
| 0     | The quote and the delivery time; the mock fixtures from Phase 1           | The stand, the passwords, the safety values                      |
| 1     | All of it: done                                                           | Nothing                                                          |
| 2     | `crates/fairino`, proven against SimMachine                               | The same script on the arm                                       |
| 3     | `fairino-controller` and a shadow run against SimMachine                  | The shadow run on the arm                                        |
| 4     | `--external` in the simulator, dispatch and the fault paths on SimMachine | The physical faults: the button, a block, a pulled tray or cable |
| 5     | Nothing                                                                   | All of it                                                        |
| 6     | The specs of the code that exists                                         | The limits that the arm shows                                    |

SimMachine needs an x86-64 Ubuntu computer: a VirtualBox VM, or the privileged
Docker image on an Ubuntu host. The owner's Mac is arm64: an x86-64 VM does not run
on it, and the Docker image under emulation is not tested. A small
x86-64 computer that later becomes the shop computer, or a rented x86-64 cloud
machine, can run it; neither price is checked. Without SimMachine, Phases 2 to 4
can only run against a fake controller, which proves little.

## Proof

- Phase 1: the MuJoCo recording of the FR5 desk cell, with the load and the unload
  completed.
- Phase 2: the log of the script on the arm, with the controller's software version.
- Phases 3 and 4: a journey that runs the bridge against SimMachine, with a shadow run
  and a dispatched bake run in the mixed cell; and on the real arm, a video and the
  run's page with its receipts. The evidence goes to `docs/evidence/plan-160-desk-cell.md`.
- Phase 5: a table of nominal and observed seconds for each move, plus the calibration
  evidence below recorded in `docs/evidence/plan-160-desk-cell.md`.

## Hardware calibration and acceptance gate (Phase 5)

The MuJoCo ceiling gantry model (`crates/bakery-native/src/native/gantry.rs`,
`scripts/bakery-mujoco/gantry_workcell/export_native_gantry.py`) uses explicitly marked
uncalibrated assumptions until physical hardware arrives. Per AD-046, the FAIRINO
controller runs taught Lua programs on hardware rather than Rust's 500 Hz loop; calibration
therefore validates clearances, cycle times, contact forces, tray/pastry slip, and mount
deflection before kitchen sign-off:

| Quantity / parameter | Current uncalibrated assumption | Measurement procedure on hardware | Acceptance error bound |
| --- | --- | --- | --- |
| Move cycle time (load / unload) | Nominal quintic plan (`~24.6 s` load, `~24.4 s` unload, 1 tray) | Shadow-mode `observed` timestamps from CNDE across 10 repeats | `<= ±5%` or `<= 1.5 s` per transfer |
| TCP trajectory & final placement | `<= 22 mm` receipt gate (`~1.6–2.7 mm` nominal sim) | Dial indicator / optical fixture check on shelf stop & CNDE TCP pose | `<= 3.0 mm` position, `<= 1.0°` tilt |
| Friction: aluminum tray on stainless rail (`mu_rail`) | `0.24` (`export_native_gantry.py`) | Incline / pull-scale breakaway & sliding test (cold and hot rail) | Measured `mu` plugged into MuJoCo; slip within `±15%` |
| Friction: silicone clamp pad on rim (`mu_pad`) & forks (`mu_fork`) | `1.05` pad, `0.32` fork | Pull-out force test at nominal clamp closure (`100 N`) | Slip onset force within `±15%` of sim |
| Pastry-on-parchment slip (`mu_pastry`) | `0.38` (`verify_highfi_gauntlet.py`) | 10-cycle laminated dough / dummy mass drift check on parchment | Max drift `<= 10 mm`, zero spills across 10 cycles |
| Joint dynamics & command lag | `FR10_HARMONIC_JOINT_DYNAMICS`, `ACTUATOR_LAG_TAU_S = 6 ms` | CNDE 8 ms joint position/torque log vs. commanded Lua trajectory | Peak joint tracking lag within `±20 ms`, torque ratio within `±15%` |
| Wrist F/T contact spikes (insertion / seating) | Admittance deadband `2.5 N`, peak contact `< 35 N` | Wrist F/T log during 10 nominal and `±3 mm` offset insertions | Peak contact force within `±25%` and below FAIRINO collision trip |
| Structural mount compliance (Option A1 / A2) | `1/1.8e6` (A1) and `1/2.2e5` (A2) `rad/(N·m)` | Static load + emergency-stop braking deflection dial/laser gauge at carriage | Measured tip deflection within `±20%` of model, roof clearance `>= 8 mm` |

## Not in this plan

- A dexterous hand. A parallel gripper does the mould-group moves.
- LeRobot or imitation learning on the FR5.
- An arm in the café kitchen, a second real arm, a real oven, or the FR10.
- Any raw motion, jog or teach command from the Portal.

## Decisions for the owner

- **D1. Buy the FR5 now?** Recommended: yes, after a quote that includes the gripper
  and the stand. The cost is about ¥825,000 with tax plus those parts. Default: wait for
  the quote, then buy.
- **D2. Which gripper?** Recommended: the DH Robotics PGI-140 with custom fingers
  that carry the forks, if its datasheet gives at least the stroke and the force of
  the simulated tool (a 40 mm clamp stroke and up to 100 N). The controller supports
  it natively, and it is the usual low-cost choice. The Robotiq 2F-85 is the
  alternative with the most users. No price is checked. Tool and load must stay
  under the FR5's 5 kg: the simulated tool, tray and ingredients are 4.5 kg.
  Default: the PGI-140, after a check of its datasheet with the quote.
- **D3. The bridge as its own program, or inside the gateway?** Recommended: its own
  program, as the simulator is. The gateway stays unchanged, and a crash of the bridge
  does not stop the printer or the sensors. The cost is one more service on the shop
  computer. Default: its own program.
- **D4. Which client?** Recommended: our own Rust client for XML-RPC and CNDE, with
  the Apache-2.0 Python SDK as its reference. The gateway and the simulator are Rust,
  and the shop computer needs no Python runtime. The cost is about 20 calls and one
  binary frame to write. The alternative, the Python SDK in a second process, is faster
  to start but adds a runtime to each shop computer. Default: the Rust client.
- **D5. Mixed cell, or a new single-arm task?** Recommended: the mixed cell. It needs
  no protocol change and no Kitchen change, and it tests the real bake run. The cost is
  the `--external` option in the simulator. Default: the mixed cell.
- **D6. Where does the arm stand?** Recommended: on a desk in the office, with no
  employee near it. The cost is the space for the arm, the stand and the fixtures.
  Default: the office.
