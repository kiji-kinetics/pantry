# Kiji Gantry · Transfer simulator

See the [project guide and milestones](../../../docs/gantry/README.md) for the property test procedure.

Start with [example.mjs](example.mjs). This example assumes a level floor.
The [Fujii profile](../../fujii/layout-d/cell.mjs) uses the lower kitchen floor as its height reference.
The room, cameras, furniture and people belong to the host simulator.

## Check a new site

1. Copy the example into the new site's folder. Keep the station order along the rail as oven, rack, prep.
2. Set the rail ends, height, depth and parked position in metres. X follows the rail. Y points up. Positive Z points out of the oven.
3. Set each target to the centre of a seated tray. Each offset adds to the target X to locate the carriage.
4. Set the transit height and depth for motion above the door and in front of the equipment.
5. Run the replay from the repository root. Replace the profile path with the new file.

```sh
mkdir -p output/gantry
node scripts/bakery-robots/gantry/replay.mjs > output/gantry/example.json
node scripts/bakery-robots/gantry/replay.mjs scripts/fujii/layout-d/cell.mjs > output/gantry/fujii.json
```

Each file contains 4,001 frames at 50 Hz. At 17 seconds the jaws grip the six-pie tray.
At 43 seconds the tray sits in the closed oven. At 80 seconds it rests on the rack with the oven closed.
The replay stops if the arm cannot reach a pose or the carriage extends beyond the rail.

## Connect a 3D scene

Call `sampleCycle(cell, seconds)` from [transfer.mjs](transfer.mjs).
Apply the six joint angles in radians, carriage X, door angle in degrees,
latch angle in radians, jaw closure from 0 to 1, tray position and browning.
Transform the whole assembly into room coordinates once.
Use [gripper.mjs](gripper.mjs) for the flat jaws and matching tray and latch tabs.
The [Fujii player](../../fujii/layout-d/pit-transfer.ts) shows the scene bindings.

This scripted cycle assumes an inverted FR10, the same oven hinge and lever,
a level tray and a secure grip. A different oven needs a new handle path.
Check the actual room meshes, door swing, joint limits and load separately.
The replay does not control hardware.

## Keep the experiments separate

- **Grip physics.** Install [the physics dependencies](../requirements-physics.txt).
  In this directory run `python lift.py`, then `python alignment.py`.
  The files in `lift-results/` cover lift and placement errors on a test bench.
  The [preview](../../fujii/layout-d/README.md) can replay those trials.
- **Two arms.** The [coupled model](../two_arm_workcell.py) and
  [schedule](../../../packages/production-simulation/src/recipes/bakery/two-arm-bake.ts)
  coordinate two fixed FR10 arms at one oven. One removes a baked tray.
  The other loads a fresh tray. They use rim grippers. The model tests sequential
  and overlapping work with a shared oven access rule.
- **Multiple trays.** The [native gantry recipe](../../../packages/production-simulation/src/recipes/bakery/gantry-bake.ts)
  uses a different fork clamp. Its results do not validate the flat jaws.
- **Pie production.** The [pie recipe](../../../packages/production-simulation/src/recipes/bakery/pie.ts)
  describes production steps. The two arms do not yet form, fill or seal the pies.

## Repeat the coordination studies

Run these commands from the repository root. The assembly study uses Node.js 24 and the installed Pantry workspace packages.
The oven check needs the native release binary and model assets. Give it a fresh output directory each time.
For the lift comparison, use Python with [the physics dependencies](../requirements-physics.txt).

```sh
mkdir -p output/gantry
node scripts/production-simulation/verify-two-arm-cell-journey.mjs "output/gantry/oven-$(date +%Y%m%d-%H%M%S)"
node scripts/bakery-robots/gantry/assembly.mjs > output/gantry/assembly.json
python scripts/bakery-robots/gantry/compare_loads.py > output/gantry/loads.json
```

The oven check writes `report.json` with the sequential, overlapping, conflict and restore results.
The [assembly study](assembly.mjs) compiles the steak and pepper recipe. It changes only the in-memory simulation.
Arm A prepares each tray and lines the tins. Arm B fills the shells, fits the lids and applies egg wash.
Both arms share one scale. The second tray can start before the first finishes. Both must finish before the baker loads the oven.
The run stops at inspection. The delayed case holds the fill steps until 360 seconds. Each timeline uses seconds from the start.

The [lift comparison](compare_loads.py) uses the same tray and tab with three pies (2.33 kg total) or six (3.77 kg).
It tests flat jaws at 100 N per jaw with a friction coefficient of 0.6. Depth errors are −0.5, 0, +0.5 and +1 mm.
Positive depth points away from the gripper. The result shows the initial count, retained count, tilt and tab offset.
A pass applies only to the simulated case.
