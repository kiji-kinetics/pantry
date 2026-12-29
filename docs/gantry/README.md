# Kiji Gantry

Develop and test the robot workflow independently of any lease. Use each property as a test environment.
The project lives in Pantry. The single-arm replay runs with Node.js alone, without the Portal, a browser or a property model.

In the Portal, select **Simulator → Recipes → Robots → Two-arm overhead gantry → Run exchange**.

[Watch the overhead exchange](../../scripts/bakery-robots/gantry/README.md#watch-the-overhead-exchange)
to inspect two rail-mounted arms, parallel jaws and the oven latch. The overhead study runs both inverted arms and their separate loads in one MuJoCo model.
The fixed-arm replay tests the two arms together with different grippers.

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

The recipe and the overhead exchange use three pies per tray. The single-arm replay carries six. The fixed arms use rim grippers.
Keep these results separate until the handoff test connects them. The recipe times are estimates, not measured robot speeds.

## First results and next steps

Milestones 1 and 2 passed in separate simulations. Milestone 3 has lift results and a [3D shelf handoff](../../scripts/bakery-robots/gantry/README.md#watch-the-two-arm-shelf-handoff).
The two fixed arms move separate three-pie trays. A direct exchange at the prep fixture remains open.
Use the [repeatable checks](../../scripts/bakery-robots/gantry/README.md#repeat-the-coordination-studies) to reproduce them.

| Test | Result | Limit |
| --- | --- | --- |
| Fixed arms at one oven | The swap took 46.7 s in sequence and 29.6 s with overlap. The shared access rule prevented contact. | The model uses rim grippers and a prepared oven. |
| Two trays of three pies | Assembly took 910 s in sequence and 755 s with overlap. A six-minute delay in access to the filling increased the latter to 960 s. | The scheduler uses assumed recipe durations. It does not simulate how the arms move. |
| Flat jaws on a 400 × 300 mm tray | All eight lifts retained all tins. Maximum tilt was 1.088° for three pies and 1.120° for six. | The tray starts level. Only depth varies. The study excludes heat, rotation errors and a physical handoff. |

Start with **two three-pie trays** for the handoff. The recipe already tracks each tray and assigns each to an oven shelf.
The three-pie test uses one centred row on a full-size tray. The lighter load alone does not establish a larger tolerance.

1. Model one shared prep fixture. Give each tray a unique identity and record which arm or fixture supports it.
2. Test pickup of the first tray while the second stays on the bench. Check both shelf heights and the open door.
3. Interrupt the pickup before the grip seats. Require the tray to stay supported and block the next arm until recovery.
4. Repeat on the level profile and Fujii. Record which differences require changes to the room, tools or policy.
