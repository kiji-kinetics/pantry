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
