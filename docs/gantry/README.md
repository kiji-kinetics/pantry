# Kiji Gantry

Develop and test the robot workflow independently of any lease. Use each property as a test environment.
The project lives in Pantry. The single-arm replay runs with Node.js alone, without the Portal, a browser or a property model.

## Run the reference cycle

From the repository root, run the two profiles with the same code.

```sh
mkdir -p output/gantry
node scripts/bakery-robots/gantry/replay.mjs > output/gantry/example.json
node scripts/bakery-robots/gantry/replay.mjs scripts/fujii/layout-d/cell.mjs > output/gantry/fujii.json
```

The example uses a hypothetical level kitchen. Fujii preserves the recessed floor as a comparison case.
Each replay returns 4,001 frames. Check the tray at prep at 17 seconds, in the closed oven at 43 seconds and on the rack at 80 seconds.
The three-second bake represents elapsed time only. Do not use it to forecast output.

## What belongs where

| Owner | Keep here | Change when |
| --- | --- | --- |
| [Shared simulator](../../scripts/bakery-robots/gantry/README.md) | Arm motion, gripper, oven interface and transfer sequence | The robot, equipment or task changes |
| [Property profile](../../scripts/fujii/layout-d/cell.mjs) | Floor reference, rail, tray positions, carriage offsets and transit coordinates | The room or station positions change |
| [Room preview](../../scripts/fujii/layout-d/README.md) | Walls, utilities, equipment meshes, people, cameras and the transform from rail to room coordinates | A property needs a visual check |
| [Pie recipe](../../packages/production-simulation/src/recipes/bakery/pie.ts) | Ingredients, quantities, process order and assumed durations | The product or process changes |

Keep one copy of each robot behavior. Never add a property name to the motion rules.
For a different oven, model its hinge and handle before you reuse the door motion.
The current transfer expects the oven, rack and prep bench in that order along the rail.

## Evaluate a property

1. Copy [the example](../../scripts/bakery-robots/gantry/example.mjs) into the property folder. Record the source, date and uncertainty of each dimension beside it.
2. Use one local floor reference. Follow the [coordinate guide](../../scripts/bakery-robots/gantry/README.md#check-a-new-site). Apply the room rotation and floor drop once.
3. Run the candidate and both references. Vary uncertain heights and positions across their estimated ranges. Keep failed trials.
4. Check the full path in the room, including the door swing, hood, pipes, staff route and access for maintenance.
5. Save the commit, profile, assumptions, replay and closest contacts together under `output/gantry/<site>/<run>/`. Share the evidence separately if others need it.

Report reach, room clearance and grip retention separately. Mark each as passed, failed or untested.
A replay checks geometric reach and rail travel. It assumes that the jaws hold the tray.
The [lift trials](../../scripts/bakery-robots/gantry/README.md#keep-the-experiments-separate) test contact under specified loads.
No result here approves a physical installation. Archive a rejected property as a reference and continue on the level example.

## Proposed milestones for coordinated pie assembly

A coordination policy defines which arm may act, which station it owns and when it must wait.
Use the same policy across properties. Keep equipment differences explicit.

| Milestone | Demonstration | Completion check |
| --- | --- | --- |
| 1. Establish the oven baseline | Run the existing fixed-arm swap in sequence and with overlap. Disable the access rule in a separate simulation. | Both normal runs finish. The conflict run detects contact. A restored run matches the original cycle time. |
| 2. Schedule six pies | Assign the shell, filling, lid and egg wash steps to two arms. Compare sequential work with overlap at separate stations. | Trace each tray. Prevent simultaneous use of an arm, tray or shared scale. Test a delayed ingredient. |
| 3. Prove the handoff | Model the fixture, tools and tray positions. Choose two three-pie trays or one six-pie tray. | Verify mass, grip, placement and clearance for the chosen carrier. Both arms agree on who owns it. |
| 4. Connect assembly to the oven | Admit only a complete tray. Reserve the oven entrance for one arm. Release it after withdrawal. | Run two batches through bake and cool. Block the rack and interrupt a grip. Recover without a lost or duplicate tray. |
| 5. Compare properties | Run the same integrated job on the reference profiles and the next candidate. | Report finished pies, wait times, contacts, minimum clearance and failed cases by site. |

The recipe uses three pies per tray. The rail animation carries six. The fixed arms use rim grippers.
Keep these results separate until the handoff test connects them. The recipe times are estimates, not measured robot speeds.
