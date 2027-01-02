# KIT-02 — Physics and equipment models

Kitchen in Kiji Pantry simulates robot cells and bakery appliances with MuJoCo 4.0.0.
One Rust engine, `crates/bakery-native`, holds the controllers and the MuJoCo state. It
runs as a native binary for the Node journeys and as WebAssembly in one Web Worker of the
Portal page. TypeScript plans the schedule of the run. Rust plans each arm path by
inverse kinematics, runs the controllers and steps physics. The engine records
samples, events and one outcome, and it writes checkpoints from which a run resumes
exactly. The Portal plays the recordings in Three.js. The Platform Worker runs no physics:
a server job runs the same engine in a container, in bounded chunks.
The engine builds are content-addressed bundles that the Portal serves, and a lint ties
the pinned bundle to the engine source. Every result is simulation evidence only: it
grants no hardware authority, and its coefficients are uncalibrated.

## What it does

### Who owns what

| Responsibility                                             | Where it runs                                         | Owner                                    |
| ---------------------------------------------------------- | ----------------------------------------------------- | ---------------------------------------- |
| Dependencies, schedule, resources, evidence acceptance     | Browser TypeScript                                    | KIT-01, KIT-03                           |
| Robot and appliance controllers, MuJoCo steps, checkpoints | Wasm in one Web Worker; native binary for journeys    | This spec                                |
| A server job: the engine and the native runner             | One container for each job; its Actor on the Platform | This spec                                |
| Workflow canvas, timeline and 3D playback                  | Browser; Three.js on WebGL                            | KIT-01, this spec for the physics scenes |
| Authorization, chat effects, saved runs                    | Platform                                              | KIT-01, FND-09                           |

### Robot transfers

- Five arms loaded from `assets/bakery-robots/robots.json` (`Robot` in
  `crates/bakery-native/src/robot.rs`, `ROBOT_IDS` in
  `packages/bakery-model/src/bakery-robots.ts`): `fairino-fr10`, `fairino-fr5`,
  `fanuc-crx10ial`, `universal-robots-ur5e` and `dobot-cr10`.
  `prepare` selects `fairino-fr10` when a request names no arm.
- Three tasks (`BakeryTask` in `artifact.rs`) move one cold tray with a hypothetical
  parallel-jaw clamp: 600 × 400 mm, or 400 × 300 mm in the MBCO-4ME `spanner-oven`
  cells:

| Task            | Source support | Destination site                                                 |
| --------------- | -------------- | ---------------------------------------------------------------- |
| `table-to-rack` | `table_top`    | `rack_tray_center` on two rack rails                             |
| `table-to-oven` | `table_top`    | `mbco_slot_<1..5>` (default shelf 3 of MBCO-5E; 1–3 of MBCO-4ME) |
| `oven-to-table` | Selected shelf | `source_tray_center` on `table_top`                              |

- A request selects the case: `nominal`, `blocked`, `unreachable`, `slip` or
  `closed-door`. `closed-door` is valid only for oven loading, and `oven-to-table`
  needs `nominal`. The run and attempt ids are 1–80 characters of `[A-Za-z0-9_-]`.
- A test-only `speedRatingScale` (above 0, below 1) lowers every rated joint speed, so
  that a journey can prove `joint-speed`. A production request has none.
- The physics step is 1 ms or 2 ms. The controller sets a new servo target every 10 ms
  (100 Hz), and the recorder takes samples at 30 Hz (`transfer.rs`).
- The request also sets the load: ingredient mass 0–4 kg (default 1 kg), an offset of at
  most ±100 mm forward and ±60 mm lateral, and a clamp force of 20–100 N (default 100 N).
  MuJoCo computes the combined tray inertia again before the run.
- A standalone nominal `table-to-rack` request can move the rack by whole millimetres,
  −600 to +600 on each horizontal axis. Zero offsets give the fixed layout.
- The fixture cells are `separate`, `combined`, `combined-blocked-rack`,
  `combined-unreachable-rack` and `pan-staging` (`PHYSICS_CELLS` in
  `packages/bakery-model/src/bakery-physics.ts`). The model hash names the robot, the
  cell and the SHA-256 of the asset list.
- The plan checks reach, contacts and static load at each path target before the arm
  moves (`walk` in `transfer.rs`). Then the arm moves through actuator dynamics and
  real contacts. The tray is a free body.
- A placement passes when the tray is within 10 mm and 5° of the target, moves slower
  than 0.02 m/s and 0.05 rad/s, touches each support of the task and no clamp geometry
  (`placement_with` in `transfer.rs`). A tray 25 mm out of the grip for 60 ms is a lost
  grasp.
- An outcome is `completed`, `failed`, `execution-error` or `recovered` (the end of a
  persistent-cell recovery). A failure names its reason:
  `unreachable`, `destination-blocked`, `door-obstructed`, `collision`, `joint-limit`,
  `joint-speed`, `actuator-limit`, `lost-grasp` or `placement-failed`. It also gives the
  tray disposition: `source`, `gripped`, `destination` or `unknown`.

### Robot limits

Each operation reports margins against the robot's rated limits (`limits.rs`): the peak
joint speed, the time at the torque clamp, the peak penetration and the peak slip. A
joint above its rated speed fails the operation with `joint-speed`. The other limits warn:

| Warning        | Bound                              | Constant              |
| -------------- | ---------------------------------- | --------------------- |
| `penetration`  | 1 mm                               | `PENETRATION_BOUND_M` |
| `slip`         | 10 mm                              | `SLIP_BOUND_M`        |
| `torque-clamp` | 50 ms at the clamp without a break | `CLAMP_BOUND_S`       |

A joint with no rated value in the repository reports `no-rated-value`. The CR10 effort
values come from a vendor simulation file, so they are not a rating.

### Continuation and handoffs

- A transfer can pause at a phase boundary. The pending checkpoint (`Prefix` in
  `artifact.rs`) holds the full MuJoCo integration state, the controller progress with
  its limit measurements, and the recorded samples and events. A resume in a new
  process gives the same samples, events and outcome.
- Only a successful nominal oven loading hands off. The handoff holds the loading
  result and its recording, with a SHA-256 digest that detects corruption. Retrieval
  continues from that state. It never sets a new pose or chooses a new IK branch.
- A finished retrieval gives a sequence file: the loading recording, the retrieval
  recording and the handoff digest (`bakery-physics-sequence`).
- In the `combined` fixture, retrieval can hand off to a rack transfer. The rack
  sequence file (`bakery-physics-rack-sequence`) holds the loading, retrieval and
  racking recordings and the digest of each handoff.
- A failed or pending predecessor cannot hand off. A terminal recording cannot resume.

### Persistent cells and the host protocol

- `serve` (native) and `bakery_cell_command` (`browser.rs`, Wasm) answer one JSON
  protocol (`host.rs`). The commands are `program`, `define`, `appliance`, `espresso`,
  `pour-over`, `open`, `prepare`, `commit`, `discard`, `start`, `recover`, `advance`,
  `export`, `observe` and `dispose`. A refused command changes nothing.
- A persistent robot cell is `persistent-rack/1`, `persistent-oven-rack/1`,
  `persistent-spanner-oven-rack/1` or `persistent-pan-staging/1` (`CellFixture` in
  `cell.rs`). Its world is never reset. A carrier is admitted to the source table and
  removed after release. Host protocol v7 (`define`) parameterizes persistent cells
  with `ingredients`, `clampForceN`, `rackXMm`/`rackYMm` (on rack and combined
  oven-rack cells), `ovenShelf` (`1..=5` on MBCO-5E; `1..=4` on MBCO-4ME, where shelf
  4 physically collides with the oven roof), `robot` (all 5 arms on `pan-staging` and
  `pour-over`), `timestep` (`0.001` or `0.002`), and externalized `EspressoRecipeParams`
  / `PourOverRecipeParams`. An idle cell offers a settled hold (`cold-cell-rest.1`)
  after it rests for one second (500 steps at 2 ms). The hold is qualified against four
  hours (7,200,000 steps) of ordinary advancement.
- The engine keeps the phase of each cell in one union (`CellPhase` in `state.ts`):
  `idle`, `held`, `dispatched`, `started`, `running`, `ended` and `faulted`.
  `cellStep` (`cell-phase.ts`) is the one function that changes a cell. A save and a
  host reply keep the stored shape of a cell (`hold`, `attempt`, `pending` and
  `prepared`), so the digests of a save do not change.
- A pause, a recovery and a save take the run only where each cell is settled
  (`cell-settled.ts`): no boundary change is prepared, and the cell is at the run time
  or a settled hold keeps one state through it. An unsettled run refuses with
  `boundary_unsettled` and the cell.
- The controller loads an operation at `start`, and the first segment names the
  checkpoint from before the start. Between the two the cell is `started`. A save
  takes the controller's export there: the same step with the operation loaded
  (`loadedCell`). The save reads as `running` from that checkpoint, and the restored
  controller names it as the predecessor of the next segment.
- An execution host (`execution-host.ts`) holds one session (`host-session.ts`):
  `empty`, `live` or `faulted`. `sessionStep` is the one function that takes a session
  and a request. The host runs one request at a time in the order of arrival, on any
  transport. `dispose` and `artifact` are valid in each state. A fault ends the run:
  each later request except those two refuses with `host_faulted` and the fault, and
  `dispose` closes the cells. A cell that does not close stays named
  (`cells_not_closed`) until a later `dispose` closes it. A refused `begin` closes each
  cell that it opened.
- A recording pack that the artifact queue cannot take waits in the host. The drive
  hands the run back, and the next drive or save refuses with `recording_queue_limit`
  until the caller stores the queue. It is not a physics fault. The limit (4 MiB)
  counts the packs that wait behind the first: an empty queue takes one pack of any
  size up to the pack limit (16 MiB), so a refusal always ends.
- A failed operation holds the cell. The cell refuses new work until an explicit
  `recover` command, which ends with the `recovered` outcome. A recovery records the
  events `carrier-removed` and `recovery-completed`. The arm is back when, for one
  second, its grasp point is within 10 mm of the ready pose, each joint is slower than
  0.001 rad/s (`ARM_REST_RADPS` in `transfer.rs`) and the clamp is open. The limit
  allows the slow creep of a joint that friction holds still.
- A recovery that fails releases what it held: the human in place, a worker who has
  not finished, and the place on the destination. The failed task keeps its own held
  claims and its reservation. If the carrier is still in the cell, a new `recover`
  command starts the next attempt (`nextAttemptId`: `@2`, then `@3`), and the host
  view offers the recovery form again (`contents` of a `recovery-failed` view). A
  recovery that fails after the human removed the carrier has no exit yet.
- Espresso and pour-over station cells (`espresso_cell.rs`, `pour_over_cell.rs`) can
  include a coffee grinder.
- A one-shot command runs as a host program in bounded calls (`program.rs`): `run`,
  `load`, `cycle`, `oven-handoff`, `unload`, `rack` or `comparison`. A finished program
  gives the same bytes as the command line. `comparison` runs its rack transfer on a new
  persistent rack cell, as the first transfer of a production run does.
- Every checkpoint is one envelope (`checkpoint.rs`, schema 1): kind, engine identity,
  payload and the SHA-256 of the canonical payload. The kinds are
  `rack-cell-checkpoint`, `espresso-cell-checkpoint`, `pour-over-cell-checkpoint` and
  `appliance-checkpoint`. The engine opens only an envelope of its own identity.

### Composed workcells

- The engine composes a workcell at runtime (Plan 107, Phase 5). A composed cell
  is the persistent fixture `persistent-composed/1`: it has no baked scene, and
  `define` takes a layout (`workcell_layout.v1`, `bakery-workcell-layout.ts`). The
  layout names the robot and its base, the gripper, the source table, an optional
  rack, an optional oven with a fixed or an articulated door, at most 8 box
  obstacles, 0 to 6 carrier slots, and the intents of each skill. The cell frame
  is Z-up in metres; the forks enter a carrier along +x, so the oven mouth and
  the rack face −x. A layout holds no MJCF and no mesh path: an unknown field is
  refused.
- `compose.rs` builds the model from the curated packs of
  `crates/bakery-native/component-packs.json` with the `mjSpec` API (`mj.rs`
  holds each unsafe call). The manifest has 13 packs: the five robots, three
  grippers, the steel table and rack, the Maruzen MBCO-5E, its tray, the
  pour-over station, and the list of the baked scenes, so each baked model hash
  stays the same. The manifest is compiled into the engine, and its SHA-256
  (`BAKERY_COMPONENT_PACKS_HASH`) is the engine's pin of every model input. A
  layout names each pack by id and digest; a pack or a digest outside the
  manifest is refused before a file is read. `node
scripts/bakery-robots/component-packs.mjs --write` writes the manifest and its
  TypeScript contract (`bakery-component-packs.ts`); `pnpm lint:component-packs`
  checks both.
- The model hash of a composed cell is `sha256("composed-cell-v1:mujoco-4.0.0:" +
the sorted pack digests + ":" + the canonical layout)`. It covers the skill
  table, so a start cannot send other intents than those of a skill.
- The engine checks the compiled model: at most 96 bodies, 400 geometries and
  2,000 kg; the floor of a cell is ±2.5 m by ±2 m with a ceiling of 2.5 m; the
  robot base stays within ±1 m; a rail height is 0.45 to 1.05 m; a door angle is
  0 to 110°.
- A start names the intents of one skill: zero or more `open_door`, then at most
  one `pick_from_site` with its `place_at_site`; or one `pour_curve` for a
  composed pour-over station. A site is `table`, `rack/1` or `oven/1` to
  `oven/5`. TypeScript gives the intent; Rust plans and runs the motion.
- `planner.rs` first checks the direct move. When the layout blocks it, the
  planner searches a path with RRT-Connect (at most 4 seeds share 4,000 nodes),
  shortens it (at most 200 tries) and gives each straight part a smooth time law.
  The search keeps the tool level and holds 20 mm from each box obstacle. The
  seed is the SHA-256 of the model hash, the intents and the name of the move, so
  the same request gives the same path on one build. No path ends the start with
  `unreachable`, and the cell does not change. The checks of `limits.rs` still
  fail or warn the operation. A composed transfer has 180 s, a door operation
  120 s.
- A sample of a composed cell has the pose of each carrier slot (`carriers`) and
  the angle of an articulated door (`door`). A parked carrier lies below the
  floor. A composed cell offers no settled hold, as the oven cells offer none: it
  steps while it is idle.
- `workcellLayoutFromFloorLayout` derives a layout from a `FloorLayoutDocument`:
  the frame of the floor's `robot-cell`, the nearest `stage`,
  `station-cooling-rack` and `station-oven`, and each other footprint in reach as
  a box obstacle. It takes positions only: it does not check the rotation of the
  oven, the rack or the table. `workcellPresentation` gives the poses and the
  display geometry that the engine reports for the cell (the journey holds the
  two within 1e-6 m), so the Portal places each part from the layout alone.

### Server jobs

- A server job (Plan 107, Phase 4) runs a schedule with real MuJoCo cells and no
  open page. Its target is a target of `kitchen_schedule_run` (a preset or an
  applied workflow) or a saved floor layout (the reach check below). An
  operator, an administrator or an owner starts it with
  `POST …/kitchen/simulation-jobs`, with **Verify on server** in the Simulator
  drawer "Import from Pantry data", or the agent starts it with
  `kitchen_physics_verify`.
- **The reach check** (Plan 107, Phase 5; target `{ kind: "layout", layoutId }`)
  runs the robot of a saved floor layout in a composed workcell (see "Composed
  workcells"). `reachCheckLayout` (`recipes/workcell-reach-check.ts`) derives the
  layout of the cell from the floor: the FAIRINO FR10 with the fork clamp at the
  floor's `robot-cell`, the nearest `stage` as the table, the nearest
  `station-oven` and `station-cooling-rack`, each other footprint within 2 m as
  a box obstacle, and the oven door fixed open. The box for the chiller station
  is 1.833 m high across the whole footprint, including the rack. Other boxes
  default to 0.9 m. The check uses the relative angle within ±180°. The job's first
  chunk has the start `workcell`: the container composes the cell and compiles
  the check's schedule on it (`reachCheckScenario`): one tray from the table to
  the middle shelf of the oven (`oven-loading`), and one tray from the table to the
  rack (`rack-transfer`). A floor with no robot cell, no stage, or no oven and no
  rack starts no job (`simulation_target_invalid` with the reason). A workcell
  that the engine refuses fails the job with `container_refused` and the engine's
  words in `errorDetail`. A completed job names the first task that failed in
  `failedTask`; `null` means that each carry passed. The Portal has the check in
  the drawer "Custom floor layouts & scenario sweeps" (**Check the robot's
  reach**), where a custom layout can take a robot cell with a table and a rack.
  The drawer saves the floor of `customFloorLayout`
  (`packages/bakery-model/src/bakery-floor-layout.ts`): its robot cell turns by
  −90° and stands 1.4 m behind the deck oven, with the table and the rack beside
  the oven's narrow side, so no footprint overlaps and the cell gets the
  placements that `server-mujoco-job` proves. A room under 4 m deep has no room
  for it: the server refuses the floor, and the drawer shows the reason. A reach
  check has no saved run. An operator deletes a layout in the same drawer
  (the operation `kitchen_floor_layout.delete`, at the revision that the list
  showed), and the agent asks for the same operation, which waits on a card of
  the person who asked (KIT-01, "The saved records of the Simulator"); a layout
  that a saved scenario uses is refused (`floor_layout_in_use`, with the
  scenarios' names). A deleted layout's earlier jobs keep their recordings, and a new
  reach check of it is refused (`simulation_target_not_found`).
- The server compiles the scenario and names a cell configuration for each cell
  by its model hash (`curatedCellConfigurations` in
  `areas/kitchen/server/bakery/schedule-target.ts`): one of the four fixed robot
  cells with one of the five robots. A schedule with no robot cell is refused
  (`physics_no_native_cell`), and so is a cell of another model
  (`physics_cell_unknown`). A preset takes its model hash from
  `workcellModelHash`, so the hash follows each release of the model assets.
- The job's container (`BakerySimulationContainer`, image
  `services/bakery-simulation/Dockerfile`, no internet) holds the job server
  (`services/bakery-simulation/server.mjs`): the production engine in Node, with
  the `headless` backend, and the native runner `bakery-native serve`. The job
  server answers `GET /health` and `POST /v1/chunk` on port 8080. The x86-64
  release of MuJoCo needs a CPU with AVX. Docker on an Apple Mac emulates amd64
  without AVX, so the engine stops there with "Illegal instruction". Test the arm64
  image on a Mac, or run the amd64 engine under QEMU with `-cpu max`.
- A chunk (`runSimulationChunk` in `simulation-job.ts`) starts or continues the
  run, drives it for its wall-time budget, accepts each review that the run waits
  for, pauses at a settled boundary and takes a save. Its reply is one JSON line
  for each artifact of the save, then the result: the snapshot, the saved
  document, the summary of each finished native operation, the identity of the
  build and the static scene of each robot cell.
- `SimulationJobActor` (one for each job) runs one step at each alarm
  (`runSimulationJobStep` in `areas/kitchen/server/simulation/job-runner.ts`): one
  chunk, each artifact to R2 by its digest, the run document, the summaries with
  `provenance: "container_verified"`, then the progress and a new lease to D1.
  A summary of a server job replaces a `browser_reported` summary of the same
  key; a later browser report does not replace it.
- The end of a job (its last chunk, a fault, a cancel or a lost lease) tells the
  chats that watch for it (`physics_job.ended`, "An event watch" in FND-12).
- The container keeps the run between two chunks. A container that does not hold
  the run answers `session_lost`, and the Actor sends the last save: the document
  and its cell checkpoints. A chunk that fails writes no state: the Actor tries
  again after 5 s, and the lease ends a job that makes no progress.
- The job stops with `engine_build_differs` when the controller source of the
  container is not the source of the pinned browser bundle: its summaries would
  have keys that no schedule run reads.
- `simulation-job.machine.ts` owns `kitchen_simulation_job.state`: `queued`,
  `running`, `completed`, `failed`, `cancelled` and `expired`. A submit, a read
  and a step expire each job whose lease ended (`expireLostSimulationJobs`). No
  cron exists for it.
- A submit reserves wall seconds in `kitchen_simulation_quota_usage` in the batch
  that inserts the job; each end releases the reservation and adds the used
  seconds. A submit above the limit of concurrent jobs or the monthly limit gets
  `429` (`simulation_job_running`, `simulation_quota_exhausted`).
- The stored run of a job is `input.json`, `run.json` (the last save), `scenes.json`
  and `artifacts/<digest>` under `bakery-sim-jobs-ephemeral/<orgId>/<jobId>/`. The
  Portal plays its robot operations from the stored samples with no engine
  (`job-recording-player.tsx`): one scene for each cell of the run,
  `spatial/recorded-cell-scene.ts` for a fixed cell and
  `spatial/composed-cell-scene.ts` for a composed cell. An operator saves the run
  of a schedule as a saved run (`POST …/simulation-jobs/:jobId/save`), through the
  publish path of the saved runs. R2 removes the stored run of a job after 90 days,
  with the lifecycle rule `plan-107-simulation-jobs` of the bucket
  `pantry-archive-apac`. The rule is a setting of the bucket, not code: a new archive
  bucket needs it.

### Equipment models

The appliance registry has one data-driven source, `assets/bakery-mujoco/appliances.json`
(schema version 2), holding each appliance's family, XML path, thermal/motor/service
descriptors, safety bounds, and optional `fixture` joint actuator config.
`crates/bakery-native` loads `appliances.json` (and `assets/bakery-robots/robots.json`
plus `joints.json`) at runtime from the verified model pack; `scripts/bakery-robots/appliance-registry.mjs`
generates the TypeScript `ApplianceName` union and updates the appliance entries of
`assets.json`. It has 33 models:

| Kind                          | Model names                                                                                                                        |
| ----------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| Espresso machines             | `la-marzocco-linea-classic-s-2g`, `victoria-arduino-eagle-one-2g`, `victoria-arduino-e1-prima`                                     |
| Hobs and stove                | `maruzen-mih-02c`, `vollrath-59500p`, `panasonic-kz-ck1402`, `rinnai-rsb-150pj`                                                    |
| Cold storage, ice             | `hoshizaki-rt-120snj`, `hitachi-r-hws47xl`, `hoshizaki-im-35p`, `hoshizaki-im-25p`                                                 |
| Ovens                         | `maruzen-mbco-5e`, `maruzen-mbco-4me`                                                                                              |
| Mixers, blender, grinder      | `aicoh-ms-30`, `aicohsha-kpl9000s`, `hobart-hl200`, `vitamix-quiet-one`, `waring-wsg60`                                            |
| Milk mixer, scale, dishwasher | `severin-sm-3587`, `ohaus-ranger-3000`, `winterhalter-uc-l`                                                                        |
| Coffee grinders               | `option-o-lagom-casa`, `timemore-bricks-01s`, `fellow-opus-2`, `miicoffee-df64-gen2`                                               |
| Pastry                        | `pastry-bench`                                                                                                                     |
| Fixtures and POS              | `maruzen-bps30-12b`, `maruzen-bs2-126n`, `maruzen-hmhs-054`, `sugico-to-600n`, `square-register-2g`, `star-mcp31lb`, `star-mjd36m` |

- An appliance request runs one `Program` (`appliances.rs`), for example `bake`,
  `preheat`, `planetary`, `blend`, `grind`, `hob-power`, `refrigerate`, `make-ice`,
  `weigh`, `wash`, `espresso-shot`, `press-dough-block` or `set-actuator` (for articulated
  fixtures and POS units). The controller lives in `appliance_run.rs` and its process
  modules (`appliance_descriptors.rs`, `appliance_fixture.rs`, `appliance_thermal.rs`,
  `appliance_motors.rs`, `appliance_services.rs`, `appliance_espresso.rs`,
  `appliance_pastry.rs`).
- Mechanics are MuJoCo contacts, joints and motors: vessel support, door obstruction,
  interlocks, stalls and removable parts. Heat, temperature, mixing and washing are
  explicit process state with descriptor-driven assumed coefficients.
- Each model folder has a GLB for Three.js and a `native.xml` with MJCF bodies. The
  collision shapes are separate from the GLB: MuJoCo primitives, and convex mesh parts
  in the MS-30, HL200 and UC-L. Units are metres, kilograms, seconds and radians.
  Physics uses a Z-up frame, and the Portal converts it to the Y-up scene.
- A new appliance that matches an existing family needs only a descriptor entry in
  `appliances.json` and its model folder (plus an asset hash rebuild), with no new Rust
  `match` arm.
- The café's main oven is the Maruzen MBCO-4ME: four 400 × 300 mm trays at an 80 mm
  rail pitch, single-phase 200 V, 3.1 kW. The financier bake station
  (`recipes/financier-bake/model.ts`) puts one Matsunaga 8-cavity mould on each tray.
  One mould bakes on shelf 2, two on shelves 1 and 3, and three on shelves 1 to 3
  (`financierTrayShelves`). No tray goes on shelf 4, 65 mm under the roof. A tray rack
  beside the oven has a tier at the height of each of shelves 1 to 3. The MuJoCo proof of
  the station moves one tray through the `spanner-oven` cell and bakes the whole batch
  in `maruzen-mbco-4me`. The pie, sesame and canvas recipes also use the MBCO-4ME.
- `ovenPreheatActions` and `ovenBakeActions` (`appliance-execution.ts`) take the
  oven. A preheat allows 18 s and then, for each kelvin of rise, 4.5 s on the MBCO-4ME
  and 2.2 s on the MBCO-5E. The thermal model holds 55 °C after about 138 s and 73 s.

### Two-arm pie tray exchange

The [overhead preview](../../../../scripts/bakery-robots/gantry/README.md#watch-the-overhead-exchange)
solves the poses of two inverted FR10 arms on separate carriages.
One operates the oven latch and loads the fresh tray. The other unloads the baked tray.
Both use flat parallel jaws. In the Portal, select **Recipes → Robots → Two-arm overhead gantry**.
The [Rust controller](../../../../crates/bakery-native/src/native/overhead.rs) runs as a bounded `overhead` job in the native host or the Portal's WebAssembly worker.
The model pack holds the shared workcell and joint targets. The engine resolves contacts and computes new poses at run time.
The independent Python reference uses the sibling Kiji Reflex checkout for comparison only.
One MuJoCo model advances both rail carriages, twelve arm joints, the jaws, two trays, six tins and the passive door and handle.
The 500 Hz motion targets feed bounded servos. MuJoCo advances at 4 kHz and records the measured poses at 100 Hz.
Each jaw motor has a 100 N force limit and an estimated 20 ms response time constant.
Each pad compresses along the jaw axis and flexes vertically under load. The squeeze ramp starts after contact on both sides.
The tray bends at two damped joints. Both the contact geometry and the replay move with the three tray sections.
Each arm samples vertical force and tab displacement at 500 Hz with 10 ms of latency. The simulated force reading includes noise and drift.
Projected tab movement can increase squeeze from 72 to 95 N per pad. Measured slip of 0.65 mm stops the simulation.
The collision and release checks use the solved contact forces. The Portal can replay the last second before a stop at quarter speed.
Adjacent motions overlap during free travel. At pickup, both pads must sustain at least 40 N for 40 ms before lift.
The controller separates jaw squeeze from vertical tray force. Each arm filters its own load and applies compensation at the combined mass centre.
The heavy tray scenario adds 750 g to the fresh tray and changes its inertia. The baked tray stays unchanged.
Two heavy tray cases reduce friction at the fresh tab to test grip adjustment and excessive slip.
The steel supports use a 3 ms contact response. The Portal reports the highest combined force at each destination over all solver steps.
The off-centre load leaves the right tin empty. Its mass and inertia change, and the pastry collision shape is inactive.
The unloader can reopen, measure the tab offset and retry one missed oven pickup if both rails support the tray.
The simulated wrist camera supplies noisy horizontal offsets at 50 Hz with a 40 ms delay. It uses geometry, without image processing.
The controller needs three to five fresh readings with at most 0.25 mm spread. It reserves 0.15 mm of the 3 mm correction limit for uncertainty.
A 2 mm depth error tests recovery. A 6 mm error stops the pickup. A blocked camera stops the retry with the jaws open.
The baked tray expands from 20 °C to a uniform 180 °C or to 120, 160 and 180 °C from front to rear.
Both models preserve mass and adjust the wrist at both stations. The misaligned cases displace the hot tray in two directions.
Cooling starts as the front clears the oven. At 100 Hz, each section exchanges heat with its rim, adjacent deck and room air.
The rack takes heat from each section in proportion to its measured support impulse. The rack warms as the sheet cools.
The deck and rim cool separately on each side. Differences in contraction change each end's rest angles for bending and twist.
The [conditioning study](../../../../scripts/bakery-robots/gantry/README.md#prior-cycles-and-permanent-shape) heats a restrained-cooling test tray and rapidly cools opposite corners while it is held flat.
Only strain above the assumed yield threshold changes its unloaded shape. The exporter carries the permanent angles and hardening through twelve cycles.
The Portal can exchange the tray after one or twelve prior cycles. The cold inspection slider displays the retained shapes without changing playback.
MuJoCo solves the gripper and support forces on the preconditioned tray. The 3D model shows the actual rotations, while the two diagrams magnify displacement.
Heat transfer and fold properties are estimates. In-plane dimensions remain fixed during transfer. The model excludes local buckling and fatigue failure.
The replay shows the torque that the pads apply about the tray’s front-to-back axis and the support force under each half.
Each simulated gripper has a pivot that lets both jaws follow the tab. The controller samples pivot torque at 500 Hz.
It adjusts the angle in proportion to the load on the supports. It holds the target in flight and recentres after the jaws clear the tab.
The magnitude of filtered pivot torque must stay below 0.12 N·m for the 40 ms grip check and throughout set-down confirmation and release.
Two stress tests add a local bracket bend to the twelve-cycle tray. A 0.25° bend permits pickup. A 1° bend stops the arm before lift.
These bends are separate inputs. The heat model predicts the deformation of the tray panels only.
The gripper camera shows the actual and commanded angles at 40× scale. The 3D scene retains the measured angles.
Each side must transfer at least 10% of the tray weight to the destination before the gripper can release.
The replay shows upward forces at the source, gripper and destination. Each arm can pause at the measured pickup and set-down.
The controller checks destination contact, residual pad load, tilt and vertical speed for 40 ms before it reduces squeeze.
It repeats these checks throughout the 90 ms release ramp. A rack 1 mm too low tests partial support while the jaws remain closed.
The [exchange guide](../../../../scripts/bakery-robots/gantry/README.md#watch-the-overhead-exchange) gives the thresholds and fault cases.
The station tops, legs, lower decks and rack shelves use the same dimensions in the scene and the collision model.
The model includes the studio floor and rear wall. The lighting and visible steam are rendering effects.
The Portal renders brushed metal, enamel, rubber, glass, sealed flooring and pastry with separate surface properties.
On supported GPUs a single HDR capture of the stationary workcell supplies indirect light and reflections. Moving objects do not appear in that capture.
The door angle controls the warm light outside the oven. Tray position and height control contact shadows at the table and rack.
Surface wear affects appearance only. The heat map still uses the simulated section temperatures.
The Portal streams those poses while the job runs. Closing the viewer terminates the worker. Blender can read an exported recording.
The study checks contact pairs, minimum arm clearance, grip, tilt and final supports.
The drive, sensor and compliance parameters are estimates. The [offline fitter](../../../../scripts/bakery-robots/gantry/fit_grip.py) can compare them with bench measurements.
This study leaves the native fork-clamp engine unchanged.
The [Taito environments](../../../../scripts/bakery-robots/gantry/README.md#compare-the-two-taito-properties)
place the same rail at Seki Kensetsu and Averu Sasaki 1. Each room has an estimated shell
and a proposed café. The rail rotates with the kitchen. The arms keep the same local coordinates.
The local comparison shows both plans at the same scale, window details and street views.
The proposed bakery has four seats, a bread shelf, a staffed counter and static figures.
The room study does not model customer flow or staff safety.
The [Blender export](../../../../scripts/bakery-robots/gantry/README.md#render-the-shops-in-blender)
keeps the 24 fps overhead exchange and bakes the visitor and staff poses into static meshes.
The browser uses the bakery environment map, brushed steel, ceramic tiles in the studio and textured pastry.
The Cycles scenes add work lights, a chamber light, surface relief, coated enamel and camera cuts for visual review.

The [local handoff study](../../../../scripts/bakery-robots/gantry/README.md#watch-the-two-arm-shelf-handoff)
uses the two fixed FR10 arms with rim grippers. Six free tin bodies replace
the two uniform loads in memory. The loader waits for the unloader to clear
the open oven before it enters. Both trays must stay on their two supports with no jaw contact for the last 0.25 seconds.
The Three.js view replays the MuJoCo poses.
The study leaves the native fixture and production recipes unchanged.

### Ceiling gantry workcell

- The Plan 24 ceiling gantry cell (`persistent-gantry-bake/1`, `gantry_cell.rs`,
  `gantry_control.rs`, `native/gantry.rs`) runs an inverted FAIRINO FR10 on an overhead
  X-rail (Option A1 direct ceiling or Option A2 rear-wall C-frame) transferring 1–4 freejoint
  trays between the prep cradle, Maruzen MBCO-4ME convection oven Rails #1–#4, and Cooling
  Speed Rack Slots #5–#8 at 500 Hz (`dt = 0.002 s`) in MuJoCo 4.0.0.
- The native MJCF (`assets/bakery-mujoco/gantry-workcell/native.xml`, exported by
  `scripts/bakery-mujoco/gantry_workcell/export_native_gantry.py`) uses an elliptic friction
  cone (`cone="elliptic"`, `impratio="10"`, `noslip_iterations="0"` for browser WASM budget;
  offline high-fi sweeps add `noslip_iterations="3"`), joint-scaled FR10
  harmonic-drive armature/damping/frictionloss (`J1..J6`), material-differentiated contact
  pairs (aluminum tray deck vs stainless rails `μ = 0.24`, `solref = [0.003, 0.90]`; high-temp
  silicone clamp pads vs tray rims `μ = 1.05`, `solref = [0.007, 1.0]`; stainless forks vs deck
  `μ = 0.32`), and a 6-axis wrist F/T sensor (`arm/grip/wrist_force`, `arm/grip/wrist_torque`
  on `arm/grip/cell_grasp`). All friction, damping, compliance and lag values are uncalibrated
  simulation assumptions.
- `native/gantry.rs` applies a first-order actuator bandwidth filter (`τ = 6 ms`), bounded
  Cartesian admittance compliance during rail insertion, seating, clamping and withdrawal
  phases (`±3.5 mm` X, `±2.5 mm` Y, `±0.8 mm` Z to protect Rail #4's 14 mm headroom), and
  analytical structural pitch compliance coupling differentiating Option A1 direct anchors
  from Option A2 cantilever stiffness. Both filter and admittance state serialize into cell
  checkpoints so restored runs produce identical segment digests. The same snapshot
  restores both after an interrupted advance. The native journey interrupts a batch
  after 13 steps and compares its retry with 32 uninterrupted steps.
- The Portal, native host and offline trials use the same Rust step for door checks,
  contact checks, tray loss and placement. Each phase declares its control mode and
  transfer direction. A tray must touch its assigned oven rail at two or more points
  and register at least 3 N. On a blocked transfer, contacts determine the tray
  location. A batch with trays in different places has location `unknown`.
  The recipe and engine reject a blocked rack for a load-only operation.
- The production schedule uses separate load and unload cells. The scheduler holds
  the idle cell at its staged state under `gantry-staged.1` for up to 20 minutes
  per hold. The cells exchange tray quantities through the workflow. They do not
  share a continuous physical state. Use the accelerated full cycle to check
  continuous motion through the 2.5 s dwell.
- `define` accepts optional `payloadMassG` (`200..=2500`, default 850 g; rescales tray mass
  and inertia via `mj_setConst`) and optional `doorActuation` (`"motorized"` default;
  `"robot-arm"` opt-in empty-handed handle sweep synchronized with `oven_door_act` and
  `oven_handle_act`). Each sample reports quantized `wristForceN`, `wristTorqueNm` and
  `peakTorqueRatio`.
- The Portal renders the pinned beveled visual GLB (`apps/portal/public/bakery-physics/visuals/<sha>.glb`,
  built from Blender hero assemblies in `scripts/bakery-mujoco/gantry_workcell/build_gantry_hero_visuals.py`
  with a purely visual `silicone_cream` food-grade ivory silicone cobot skin, 6 terracotta rotary
  joint seals, espresso base/wrist3 housings, warm-amber collar LED halos, normal maps, and
  `KHR_materials_clearcoat`/`KHR_materials_emissive_strength`/`KHR_materials_sheen`)
  via `GantryScene` (`gantry-scene.ts`) using shared warm bakery PMREM lighting and post-processing
  (`scene/bakery-post.ts`: `Inspection` default with GTAO + ACES, `Showcase` adding selective bloom
  and oven steam plumes, and `Low GPU` direct fallback), live 3D backsplash telemetry
  (`gantry-telemetry-tablet.ts`), Maillard pastry browning, and rolling overhead drag-chain
  kinematics.
- Offline-only verification (`verify_highfi_gauntlet.py`) adds 6 independent freejoint
  croissants on parchment (`μ = 0.38`), a 6-link flexible cobot dress-pack umbilical, and
  paired Common Random Numbers T0–T4 sweeps. Python derives repeatable seeds with
  SHA-256 and builds the models. Rust applies the disturbances and checks each
  step. A failed episode makes the command exit with code 1.
  `render_cycles_replay.py` and
  `synth_foley_audio.py` render path-traced Cycles showcase replays with telemetry-driven
  mechanical foley strictly outside the browser runtime budget.

### The browser engine

- `engine-jobs.ts` keeps one engine worker for each page. "Run in browser", the agent's
  `simulate_workcell`, the robot comparison and the espresso pages use it. A second job
  fetches and compiles nothing again.
- The worker (`execution-worker.ts`) runs only bytes that its manifest names, and it
  checks each SHA-256. A job runs in calls of 2000 steps and reports its step. Stop
  ends it at a step boundary and keeps the worker.
- An engine worker that does not answer ends after 125 s (`ENGINE_LIMIT_MS`): a job
  fails, and the open of a production run (`run-session.ts`) fails with "Run again".
  A run that a person leaves during its open ends its worker at once.
- The runtime bundle keeps its models in packs (`models.json`, `models-core.pack` and
  one pack for each robot and each appliance with meshes). A command that needs a file
  that is not mounted gets `"missing": "<path>"`, and the worker mounts that pack.
- Results of the robot cells are reused (`native/result-cache.ts`). The key is a chain
  over the engine, the opening command and each later command. A hit returns the
  stored reply. A restored cell must give the same checkpoint digest, or the run stops
  with a fault. The store is memory (256 MiB) and then the origin private file system
  (1 GiB, org-partitioned folder `satyr-physics-results/<organisationId>`) in `opfs-result-files.ts`.

### Recordings in the Portal

- The factory view uses the MBCO-4ME for morning shifts, financiers, pies
  and fruit pastries. The power model splits 3.1 kW across L1 and L2. The door,
  chamber lamp and displays follow the station state. Steam is illustrative.
  The trays and appliance indicators turn with the station.
- The Three.js loader applies separate finishes to the FAIRINO FR5 and FR10
  housings, covers, seals and flanges. These colours are illustrative. The
  loader keeps the CAD geometry, joint frames and recorded poses unchanged.

- The parser in `bakery-physics.ts` validates a whole file before it replaces any
  state: size, schema, model binding, finite values, step order, normalized quaternions
  and exactly one terminal outcome. A rejected file leaves the current run unchanged.
- One transfer has exactly one pickup before a placement. A success ends with a
  placement and a failure ends with a failure event at the terminal step.
- A pending checkpoint is not evidence, and an import refuses it. Playback and seek
  only move a cursor over the recorded samples (`simulator/playback-state.ts`), which
  imports no engine.
- `spatial/physics-model.ts` maps the recorded joints and poses into the scene and
  interpolates between samples. `scene/scene-host.ts` owns the renderer, the
  camera, the resize and the dispose of the physics scenes.
- `spatial/recorded-cell-scene.ts` plays one robot cell from the samples of a
  stored run (a server job). It draws the cell from the scene of the recording.
- `spatial/composed-cell-scene.ts` draws a composed workcell from its layout
  alone, with `workcellPresentation`: the rule that gives the poses of the MuJoCo
  bodies. Each fixed part is a solid at the pose of its body. Before a recording
  exists the first carrier rests on the table. A frame of a recording moves the
  arm, the gripper, each carrier slot (`carriers` of a sample; a parked carrier
  is not shown) and the door (`door` of a sample).

### Builds, pins and the R2 rule

- A runtime bundle (`apps/portal/public/bakery-physics/bundles/<sha>`) holds the
  loader, the Wasm and the model packs. Its id is the SHA-256 of its descriptor. An
  execution bundle (`executions/<sha>`) holds `production-engine.mjs` for one runtime
  bundle. Visuals are `visuals/<sha>.glb`.
- `browser-physics-asset.ts` pins the runtime bundle (`BAKERY_BROWSER_BUNDLE`) and the
  retained espresso builds (`BAKERY_APPLIANCE_BUILDS`). `execution-manifest.generated.ts`
  pins the execution bundle. Its host protocol is 7 (`HOST_PROTOCOL_VERSION`). The
  Portal client starts only this bundle (`openExecutionWorker`).
- `build.rs` hashes its `controller_files` into `BAKERY_CONTROLLER_SOURCE_HASH`, and the
  runner and runtime hashes follow. A request, a recording and a checkpoint carry this
  identity. A checkpoint restores only on the bundle that made it.
- A saved run does not pin a build (Refactor 16, step 8). The host takes three origins
  (`execution-host.ts`): a scenario, a snapshot of its own build, and a replay. For a
  replay (`replay.ts`) the engine starts the saved scenario again, gives each admitted
  command of the save to the run at the time of its admission, releases a pause that a
  later execution continued from, and stops where the save stopped. A decision on a
  task (an inspection or a recovery) waits for its condition, up to the time of the
  next timed command. During a replay the host refuses a command and a save
  (`replaying`). The reply carries a report: the commands, the commands that the
  engine refused, and the first task whose start, completion or failure has another
  time than in the saved recording.
- A cell definition names the build and the model of the controller that made it. For
  a scenario or a replay with a definition of another build, the controller defines
  the same cell again (`define`), the cell keeps the inputs of the saved definition
  (its run name, its load, its clamp force) and takes the pins of the present build,
  and the scenario takes the model of the new definition (`rebindScenario`). The
  `began` reply returns the definitions.
- `pnpm lint:physics-bundle` (`scripts/check-physics-bundle.mjs`) needs no MuJoCo. It
  fails when the source hash differs from `controllerSourceHash` of the pin, when the
  two pins disagree, when a named runtime bundle or file is missing or has another
  length, when a pinned file has another SHA-256, or when the execution sources do not
  build the pinned bundle again. It also fails when the pinned `execution.json` is
  missing or differs from the pin, when a crate `.rs` file other than `main.rs` and
  `browser.rs` is not in the `controller_files` list of `build.rs`, and when a file
  allows `unsafe_code` outside the modules `mj` and `browser`. Under Refactor 16
  step 9B (D1 option d), it refuses any tracked engine bundle file in git, refuses
  any bundle directory on disk missing from `repo-binaries.json`, and verifies that
  each bundle named by a Platform test fixture is present in `repo-binaries.json`.
- `pnpm lint:appliance-registry` refuses a generated list that differs from the table.
  `pnpm lint:journey-index` refuses a journey file with no row in
  `scripts/production-simulation/journeys.json`.
- Large files are in the R2 bucket `pantry-repo-binaries-apac` (`repo-binaries.json`),
  not in git. For this subsystem, R2 holds the folders `assets/bakery-mujoco/`,
  `assets/bakery-robots/`, `assets/bakery-rooms/`, `assets/bakery-living/`,
  `docs/equipment/`, and all runtime and execution bundles under
  `apps/portal/public/bakery-physics/bundles/` and `executions/`. Git tracks no file
  in `bundles/` or `executions/`, and keeps only the static 3D visuals under
  `apps/portal/public/bakery-physics/visuals/`. Run
  `node scripts/repo-binaries.mjs fetch` before a Portal build, a Kitchen build or a
  physics journey.
- A production upload of the Platform refuses a Portal build that lacks a bundle that
  a manifest names, or that has a changed file (`requirePhysicsBundles` in
  `scripts/check-physics-dist.mjs`, called by `scripts/run-worker.mjs`).
- `apps/portal/public/_headers` gives `Cache-Control: public, max-age=31536000,
immutable` to the bundle, execution and visual folders.

### Calibration

All timings, masses, forces and layouts are assumptions; the physical calibration
worksheet was removed while shop hardware is deferred. Examples from the code: the
human transfer takes 10 s pickup, 20 s carry and 10 s placement
(`human-cell-transfer.ts`), and the source and rack fixtures sit at (1.31, −0.50, 0.78)
and (1.05, 0.50, 0.79) m in each model frame (`workcell-instances.ts`).
`shift-metrics.ts` compares a run with 12 assumed reference bands. It labels the result
"Assumed timings / Uncalibrated". A change to geometry, payload or contact parameters
needs new native requests and recordings; an old recording is never reinterpreted.

## Contracts

| Contract                   | Version or kind                                                                                    | Where                                                                                        |
| -------------------------- | -------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| Transfer request           | `schemaVersion` 7, `source: "local-simulation"`                                                    | `artifact.rs` `Request`; `PhysicsRequest` in `bakery-physics.ts`                             |
| Recording                  | `bakery-physics-recording` 4                                                                       | `recording.rs`; the parser reads 2, 3 and 4, and request versions 3 to 7 in a version 4 file |
| Pending checkpoint, result | `bakery-native-checkpoint` 2, `bakery-native-result`                                               | `artifact.rs` `Artifact`                                                                     |
| Loading handoff            | `bakery-physics-handoff` 3                                                                         | `handoff.rs`                                                                                 |
| Return and rack artifacts  | `bakery-native-return-checkpoint` 2, `bakery-native-rack-handoff`, `bakery-native-rack-checkpoint` | `handoff.rs`, `rack.rs`                                                                      |
| Sequence                   | `bakery-physics-sequence` 2                                                                        | `handoff.rs`; the parser reads 1 and 2                                                       |
| Rack sequence              | `bakery-physics-rack-sequence` 2                                                                   | `rack.rs`; `bakery-physics.ts`                                                               |
| Margins                    | `schemaVersion` 1                                                                                  | `limits.rs` `Margins`                                                                        |
| Checkpoint envelope        | `schema` 1                                                                                         | `checkpoint.rs`                                                                              |
| Appliance recording        | `bakery-appliance-recording`                                                                       | `appliance_run.rs`; `bakery-appliance-protocol.ts`                                           |
| Execution manifest         | `schemaVersion` 1, protocol 7, cell checkpoint schema 4                                            | `execution-manifest.generated.ts`, `execution-bundle.ts`                                     |
| Job chunk protocol         | `protocolVersion` 1                                                                                | `simulation-job.ts` (`parseSimulationChunkRequest`, `parseSimulationChunkLine`)              |
| Server job API             | `KitchenSimulationJob`, `KitchenSimulationQuota`                                                   | `packages/kitchen-control-api/src/simulation-jobs.ts`                                        |

- **Rust crate:** `crates/bakery-native` (`Cargo.toml`, `build.rs`, `src/`, `Dockerfile`,
  `README.md`). `src/native/` holds the three MuJoCo worlds: `transfer`, `appliance` and
  `station`. `mj.rs` is the only file with raw MuJoCo pointers. `ik.rs` and `servo.rs`
  serve the transfer world and the pour-over station; the appliance world uses
  neither. The CLI (`main.rs`) has `prepare`, `run`, `resume`, `load`,
  `unload`, `rack`, `cycle`, `appliance`, `prepare-cell`, `cell`,
  `prepare-espresso-cell`, `prepare-pour-over-cell` and `serve`.
- **TypeScript packages:** `packages/bakery-model/src/` (`bakery-physics.ts`,
  `bakery-robots.ts`, `bakery-appliance-protocol.ts`, `bakery-appliance-workflow.ts`,
  `bakery-checkpoint.ts`) and `packages/production-simulation/src/` (`native/`,
  `execution-bundle.ts`, `execution-entry.ts`, `execution-host.ts`,
  `simulator/browser-physics-asset.ts`, `simulator/browser-physics-task.ts`,
  `simulator/appliance-runtime.ts`).
- **Portal:** `areas/kitchen/ui/features/production-run/` (`engine-jobs.ts`,
  `engine-programs.ts`, `execution-client.ts`, `execution-worker.ts`,
  `opfs-result-files.ts`, `retained-appliance-worker.ts`, `scene-host.ts`) and
  `features/workflow-simulator/` (`physics-replay.tsx`, `browser-production-run.ts`,
  `spatial/physics-model.ts`).
- **Build and asset scripts:** `scripts/bakery-robots/` (`build-browser.mjs`,
  `install-native-sdk.mjs`, `package-native.mjs`, `build_native_assets.py`,
  `appliance-registry.mjs`, `retain-appliance-builds.mjs`, `requirements-physics.txt`),
  `scripts/production-simulation/build-execution-bundle.mjs`, `scripts/bakery-mujoco/`
  (the visual builders `build_*_visuals.py`, `appliance_spec_builder.py` with one JSON
  file for each appliance in `specs/`, and the appliance labs) and
  `scripts/repo-binaries.mjs`.
- **Static paths:** `/bakery-physics/bundles/<sha>/`, `/bakery-physics/executions/<sha>/`
  and `/bakery-physics/visuals/<sha>.glb` in the Portal assets, with no sign-in.
- **Server jobs:** `areas/kitchen/server/simulation/` (`jobs.ts`, the one writer of
  the tables; `simulation-job.machine.ts`; `job-runner.ts`; `job-commands.ts`;
  `container.ts`), `workers/platform/src/actors/simulation-job.ts`,
  `services/bakery-simulation/` (`server.mjs`, `Dockerfile`) and
  `scripts/production-simulation/build-simulation-server.mjs`, which stages the
  image folder; `scripts/run-worker.mjs` runs it before a Platform deploy.
- **Tables:** `kitchen_simulation_job`, `kitchen_simulation_quota` (the limits of
  one Organisation; the Platform operator sets a row, no page writes it) and
  `kitchen_simulation_quota_usage` in the regional D1. The purge catalogue erases
  them and the R2 root `bakery-sim-jobs-ephemeral`.
- **Routes:** `GET` and `POST …/kitchen/simulation-jobs`, `GET …/simulation-jobs/:jobId`,
  `POST …/:jobId/cancel`, `POST …/:jobId/save`, `GET …/:jobId/recording` and
  `GET …/:jobId/artifacts/:digest`. Every member reads; an operator or a higher
  role starts, cancels and saves.
- **Agent tool:** `kitchen_physics_verify` (capability `kitchen.physics.run`), with
  the actions `submit`, `status` and `cancel`.
- The KIT-01 artifact routes read no engine file: a staged run needs no bundle on
  the server. The engine itself owns no Actor SQLite table.

## Rules and limits

| Limit                                               | Value                      | Constant                                                         |
| --------------------------------------------------- | -------------------------- | ---------------------------------------------------------------- |
| Solver steps for one transfer, planning included    | 6,000,000                  | `SOLVER_BUDGET` (`transfer.rs`)                                  |
| One JSON artifact or program output                 | 16 MiB                     | `read_json` (`artifact.rs`), `program.rs`, `host.rs`             |
| One native cell journey output                      | 128 MiB                    | `main.rs`                                                        |
| Recording import; request import                    | 16 MiB; 4096 bytes         | `MAX_RECORDING_BYTES`, `MAX_REQUEST_BYTES`                       |
| Browser job and run open wall time; job steps       | 125 s; 2000                | `ENGINE_LIMIT_MS`, `STEPS_PER_CALL`                              |
| Result cache                                        | 256 MiB memory, 1 GiB disk | `MEMORY_BYTES`, `DISK_BYTES` (`opfs-result-files.ts`)            |
| Wasm memory                                         | 512 MiB at most            | `-sMAXIMUM_MEMORY` (`build-browser.mjs`)                         |
| Rest of a comparison cell                           | 1000 calls of 32 steps     | `REST_CALLS`, `REST_CALL_STEPS` (`program.rs`)                   |
| Wall time of one chunk of a server job              | 20 s                       | `DEFAULT_CHUNK_MS` (`job-runner.ts`)                             |
| Lease of a server job                               | 120 s                      | `SIMULATION_JOB_LEASE_MS`                                        |
| Server jobs of one shop at a time; one job; a month | 1; 300 s; 3,600 s          | `DEFAULT_SIMULATION_QUOTA` (`jobs.ts`)                           |
| Run time of one server job                          | 12 h                       | `MAX_SIMULATION_JOB_MICROSECONDS`                                |
| Chunk request of a job server                       | 256 MiB                    | `MAX_REQUEST_BYTES` (`server.mjs`)                               |
| Reply of a job server; one line of it               | 512 MiB; about 32 MiB      | `MAX_REPLY_BYTES`, `MAX_REPLY_LINE_CHARACTERS` (`job-runner.ts`) |

- **Who runs physics.** Each person who can open a Kitchen page runs jobs in their own
  browser. An operator, an administrator or an owner runs a server job, inside the
  limits of the shop; the agent does so with `kitchen.physics.run` for a person of
  such a role. The agent starts a job only through `bakery_surface_simulate_workcell` on an
  owner's or admin's open page (KIT-01). `bakery_surface_prepare_workcell`,
  `bakery_surface_start_production` and `bakery_surface_apply_production` prepare
  native requests and run no job.
- **Evidence.** A recording, checkpoint or handoff is unauthenticated local evidence. A
  digest detects corruption only. Simulation never completes physical production,
  stock or a device task, and it grants no robot authority.
- **Versions.** The engine refuses every MuJoCo version except 4.0.0 (`require_version`
  in `mj.rs`). The browser build needs Emscripten 4.0.10. It refuses a bundle file that
  names a local path (`refuseLocalPaths`). Rust reads only its current contracts. The
  Portal converts an old recording only at import.
- **Retention.** A saved run and an authored route need no bundle but the pinned one.
  By Refactor 16 step 8B (D7), Portal assets and `repo-binaries.json` retain at most
  two runtime bundles and two execution bundles: the current pin and the previous
  production release (`check-physics-bundle.mjs`). A saved espresso rehearsal
  continues only on the runtime bundle of the current or previous release
  (`BAKERY_APPLIANCE_BUILDS`, `retain-appliance-builds.mjs`); older rehearsal saves
  require a new rehearsal. The lint and the production upload refuse a build that lacks
  a bundle that a retained execution manifest names. The result cache is per browser
  origin and can be lost.
- **Cost.** An idle Organisation costs nothing here: no cron, no alarm and no
  container exists without a job. The browser engine loads only when a person or
  the agent starts a job. A server job runs in one `standard-2` container (1 vCPU,
  6 GiB): one wall second costs $0.0000358, a 300 s job $0.011 and the monthly
  limit of 3,600 s $0.13. The job's Actor writes about 4 rows and D1 about 3 rows
  for each chunk, and both end with the job. `KITCHEN_SIMULATION_CHUNK_MS` shortens
  a chunk for a test run.
- **Schedules with no open page** (Refactor 16 step 10). A browser run in a managed
  workspace stores the summary of each native operation one time
  (`POST …/bakery/physics-summaries`, operator or higher), as one immutable R2 object
  under `bakery-workflows/<org>/physics-summaries/`. The agent tool
  `kitchen_schedule_run` (capability `kitchen.schedule.run`) runs a schedule in the
  Worker with a recorded executor and no physics engine. A native task with a stored
  summary takes its recorded time and is `verified`. A task with none takes its
  declared time and is `not_verified`. The result counts the verified steps by who
  measured them: `verifiedOnServer` (a server job) and `reportedByBrowser`.
- **Schedule feedback.** `OvenWorkspace` can put the results of the appliance physics
  (simulated minimums, recovery delays and rework allowances) back into a schedule
  (`appliance-schedule-feedback.ts`).
- **Out of scope:** fluid flow, heat transfer as physics, baking chemistry, mixing
  quality; hot tray handling; door actuation and latch forces; hardware drivers and
  dispatch; depth sensors; robot learning; mobile robots.
- **KIT-01** owns the scheduler that consumes this evidence, the workcell resources,
  evidence acceptance, the saved runs and the page commands. **KIT-03** owns the recipe
  workflows and the production engine (`engine.ts`) that drives the persistent cells.
- **Plan 24** owns the physical bake path. Its cobot controller simulator
  (`crates/bakery-native/controller/`, binary `cobot-controller`) stays outside the
  engine identity. **DEV-01** owns devices.
- **FND-11** owns the contract rules. The R2 rule belongs to Plan 92 (ENG-02).

## Open work

- **Physical calibration.** No measurement exists. The "Actual / evidence" columns of the
  worksheet are empty, and no tolerance is agreed. Door and latch forces, payload and
  tool parameters, hot handling and door actuation need separate evidence.
- **Plan 42B M3 and M4.** Physical material and tooling handoffs beyond the cold proxy,
  financier handoff validation, parameter sensitivity, the integrated fault and timeout
  matrix, production executor timeouts, host power loss, and performance on operator
  devices are open.
- **Plan 60A.** Exact manuals, supplied-unit revisions and missing interface dimensions
  are deferred. Each appliance keeps its calibration gaps, for example door axes of the
  RT-120SNJ, HL200 and MS-30 travel and drive ratios, and the Vollrath and WSG60
  dimension conflicts. Robot load qualification is deferred.
- **Server jobs.** A workflow with a station cell (espresso, pour-over, gantry,
  two-arm, loose tin) or with a cell of a custom load or rack place has no server
  job: the server knows only the fixed robot cells, and the composed cell of a
  reach check. One summary stands for each
  transfer of one model and skill, although the first transfer of a new cell is
  shorter than the later ones (14,750 and 18,250 steps on the FR10 rack cell). One
  job is measured on the production instance type: a reach check (95.8 simulated
  seconds) used 19 wall seconds on a cold `standard-2` container, against 3.2 s on
  a Mac. A warm job is not measured (Plan 107).
- **Composed workcells.** A person reaches a composed cell through the reach
  check of a server job only: no page of the Simulator composes the cell of a
  browser run from a floor. A carry from an oven shelf to the rack is marginal
  (a searched path with many parts can slip the tray past its bound), and a
  carry from the oven to the table is out of reach in the journey's custom
  layout, so the reach check carries each tray from the table. A composed cell
  has one rack level and the fork gripper. In the FR5 desk cell of Plan 160 a low
  rack (rails at 0.50 m) stands before the oven mouth, and the carry from each of
  four oven shelves to the rack completes. The FANUC CRX-10iA/L sags under the
  present servo gains and cannot load an oven in a composed cell. The derivation
  from a floor does not check the rotation of the oven, the rack or the table.
- **Depth.** Depth recordings with observed frames are not built.
- **CI.** The `bakery-physics` job tests the pinned bundle. It does not build the
  Emscripten bundle again.

## Sources

- Plan 42B (Plan 60A and the
  calibration worksheet were removed while shop hardware is deferred). Where they differ
  from the code, this spec follows the code. Background:
  `crates/bakery-native/README.md`.
- Evidence in the archive:
  [status ledger](https://github.com/seams-tech/pantry-history/blob/2cf5676a714978ce2887a78523b1b0f6c87a53a8/docs/evidence/plan-42-release-readiness.md),
  [FR10 workcell](https://github.com/seams-tech/pantry-history/blob/2cf5676a714978ce2887a78523b1b0f6c87a53a8/docs/evidence/plan-42B-fr10-workcell-readiness.md),
  [tray transfer](https://github.com/seams-tech/pantry-history/blob/2cf5676a714978ce2887a78523b1b0f6c87a53a8/docs/evidence/plan-42B-fr10-tray-transfer.md),
  [physics replay](https://github.com/seams-tech/pantry-history/blob/2cf5676a714978ce2887a78523b1b0f6c87a53a8/docs/evidence/plan-42B-physics-replay.md),
  [oven loading](https://github.com/seams-tech/pantry-history/blob/2cf5676a714978ce2887a78523b1b0f6c87a53a8/docs/evidence/plan-42B-maruzen-oven-loading.md),
  [recording integrity](https://github.com/seams-tech/pantry-history/blob/2cf5676a714978ce2887a78523b1b0f6c87a53a8/docs/evidence/plan-42B-recording-integrity.md),
  [native continuation](https://github.com/seams-tech/pantry-history/blob/2cf5676a714978ce2887a78523b1b0f6c87a53a8/docs/evidence/plan-42B-native-continuation.md),
  [oven cycle](https://github.com/seams-tech/pantry-history/blob/2cf5676a714978ce2887a78523b1b0f6c87a53a8/docs/evidence/plan-42B-oven-cycle.md),
  [timeout recovery](https://github.com/seams-tech/pantry-history/blob/2cf5676a714978ce2887a78523b1b0f6c87a53a8/docs/evidence/plan-42B-timeout-recovery.md),
  [native boundary](https://github.com/seams-tech/pantry-history/blob/2cf5676a714978ce2887a78523b1b0f6c87a53a8/docs/evidence/refactor-5-native-boundary.md),
  [combined fixture](https://github.com/seams-tech/pantry-history/blob/2cf5676a714978ce2887a78523b1b0f6c87a53a8/docs/evidence/refactor-5-combined-fixture.md),
  [browser bundles](https://github.com/seams-tech/pantry-history/blob/2cf5676a714978ce2887a78523b1b0f6c87a53a8/docs/evidence/bakery-browser-asset-bundles.md),
  [60A mechanical acceptance](https://github.com/seams-tech/pantry-history/blob/2cf5676a714978ce2887a78523b1b0f6c87a53a8/docs/evidence/plan-60A-mechanical-acceptance.md),
  [60A Blender polish](https://github.com/seams-tech/pantry-history/blob/2cf5676a714978ce2887a78523b1b0f6c87a53a8/docs/evidence/plan-60A-blender-polish.md),
  [appliance execution](https://github.com/seams-tech/pantry-history/blob/2cf5676a714978ce2887a78523b1b0f6c87a53a8/docs/evidence/appliance-rust-browser-execution.md),
  [coffee machines](https://github.com/seams-tech/pantry-history/blob/2cf5676a714978ce2887a78523b1b0f6c87a53a8/docs/evidence/coffee-machines-release-20261018.md),
  [calibration intake](https://github.com/seams-tech/pantry-history/blob/2cf5676a714978ce2887a78523b1b0f6c87a53a8/docs/evidence/plan-42-physical-calibration.md)
  and [Refactor 16 step 9](https://github.com/seams-tech/pantry-history/blob/2cf5676a714978ce2887a78523b1b0f6c87a53a8/docs/evidence/refactor-16/step-9.md).
  The plans link each other record.
- Journeys in `scripts/`, indexed in `scripts/production-simulation/journeys.json`: the
  rows whose owner is Plan 42B, Plan 60A or Refactor 16. Examples:
  `bakery-robots/verify-native.mjs`, `verify-browser-linkage.mjs`,
  `verify-ingredient-loads.mjs`, `verify-ur5e-rack-browser.js`,
  `production-simulation/verify-host-programs.mjs`,
  `verify-physics-result-cache.mjs`, `verify-comparison-matches-run.mjs`,
  `verify-engine-jobs-browser.js`, `verify-espresso-journey.mjs` and
  `verify-pastry-bench-browser.js`. For the server jobs:
  `verify-server-mujoco-job.mjs` (the job server with the native runner, and the
  reach check) and `verify-server-mujoco-job-browser.js` (the Portal player). For
  the composed workcells: `verify-runtime-mjspec-workcell-journey.mjs` (native
  and Wasm) and `verify-runtime-mjspec-workcell-browser.js` (the Portal scene
  against the poses of MuJoCo), and the FR5 desk cell of Plan 160:
  `verify-fr5-desk-cell-journey.mjs`. Also `bakery-robots/verify-timeout-recovery.mjs`
  and `production-simulation/verify-persistent-oven-cell.mjs`. The appliance labs are in
  `scripts/bakery-mujoco/` (`verify_rust_appliances.py` and the other `verify_rust_*`
  files). The CI job `bakery-physics` in `.github/workflows/pantry.yml` runs the
  sets `ci-1` to `ci-11`. For a Kitchen change in the tier `affected` it also runs the sets
  `kitchen-long-1` to `kitchen-long-7`. Run the set `kitchen-long` on a Mac before a Kitchen release.
- E2E journeys in `workers/platform/tests/e2e/`: `bakery-runs.test.ts` reads a native
  recording through the shared parser, and `server-mujoco-container-job.test.ts`
  follows server jobs from Slack and from the control API.
