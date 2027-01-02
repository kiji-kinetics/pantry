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

## Watch the overhead exchange

In the Portal, open **Simulator → Recipes → Robots → Two-arm overhead gantry**.
Choose **Oven exchange** and select **Run exchange**. The Portal runs the Rust engine in a WebAssembly worker.
The worker loads the pinned overhead model and FR10 collision meshes on demand. No Python process, saved replay or robot connection is needed.
Select **Heavy fresh tray** to add 750 g to the tray and scale its inertia with its mass.
The complete fresh load changes from 2.33 kg to 3.08 kg. The baked load stays at 2.255 kg.
Two more cases use the same 3.08 kg tray. **Heavy tray · reduced friction** halves the tab friction coefficient from 0.60 to 0.30.
**Heavy tray · severe slip** lowers it to 0.05. The gripper stops as the tab slides down between the pads.
These are simulated friction values. The latch and the baked tray retain their usual contact properties.
Select **Off-centre load** to leave the right tin empty. The fresh tray, two pies and three tins weigh 1.875 kg.
The missing 455 g pie moves the mass centre 29 mm to the left. The empty tin remains free to move.
Its mass and inertia use an estimated 25 g metal disk and wall of uniform thickness. The engine disables the pastry collision shape.
**Retry pickup** places the baked tray 2 mm too deep. **Tray 6 mm too deep** exceeds the correction limit and stops the exchange.
**Hot baked tray** starts at 180 °C. **Hot tray · misaligned** adds a 0.8 mm lateral offset and a 1.5 mm depth error.
**Uneven heat · misaligned tray** uses the same offsets. Select **Heat map** on any heated run to follow the deck, rim and rack.
**Restrained cooling** repeats the same pickup after one or twelve prior heat cycles. Both cases open with the heat map on.
After the run, use the purple slider to inspect the cold, unloaded tray after each cycle. Zero shows the original flat sheet.
The slider changes the inspection only. Use the replay time to see how the gripper, rails and rack change the loaded shape.
Use **Unloader · Set-down** to inspect the first transfer of weight to the rack. Seek forward to see the supported tray cool.
**Warped tab** adds a 0.25° bend at the pickup bracket after twelve heat cycles. The bend is a separate test input.
Select **Review alignment** to see the head roll as the pads close. The green line shows measured roll. The dashed amber line shows the target.
The diagram magnifies angles 40 times. The values and 3D motion use the true angles.
At 14.00 s the oven rails still support the tray. At 22.16 s both sides of the rack should carry the load.
**Bent tab** increases the bend to 1°. The gripper must stop before lift even when both pads reach the required force.
**Retry pickup · blocked camera** hides the tab after a miss. The jaws stay open and the tray stays on the oven rails.
The other fault scenarios show a missed latch, a wrist collision, a low rack and a missing rack.
With **Cooling rack 1 mm too low**, the tray touches the rack while the gripper still carries part of its weight.
**Follow** tracks the latch and trays from their measured poses. The camera changes with replay time, including when you seek.
Select **Loader** or **Unloader** for a close view from beside that gripper.
**Gap** measures the distance between the two contact faces, including the displacement of the spring-backed inserts.
**Compression** shows the travel of each insert. **Squeeze** shows the net reaction along each jaw axis.
**Pad flex** shows the mean downward movement of both inserts relative to the jaws.
**Tab drop** measures how far the tab sits below the midpoint of the two pad faces along the pad axis.
It excludes the motion of the inserts in their springs. A negative value means the tab is above the midpoint.
**Tray bow** shows how far the deck centre moves from the line between its two ends, measured normal to the centre panel.
On narrow screens, select **Grip details** to see these readings.
**Lift** shows the upward force that both pads apply to the tray. A negative value means the pads press down.
**Sensor** shows the simulated lift reading during a tray grasp. It reads zero outside the grasp.
The contact calculation resolves the normal and friction forces in world coordinates before it adds them.
**Assist** shows the equivalent upward force that the controller requests through the joint drives.
**Roll** shows the torque from pad contacts about the tray’s front-to-back axis, in newton-metres.
The controller resolves each force at its contact point. The sum includes friction and forces on the tab lips.
At rest, the missing pie 120 mm from the centre changes the required roll torque by about 0.54 N·m.
**L/R** shows the upward reaction under each half of the tray, viewed from the tab.
**Peak support** reports the highest combined force on the oven rails and on the rack, in that order.
Each peak uses all 4,000 solver steps per second. The 100 Hz display can miss a short impulse.
The latch can load the pads without adding tray weight.
Each bar shows the share of upward force from the original surface, the pads and the destination, in that order.
Surface readings include only upward normal forces. The bar excludes downward pressure and controller assistance.
After the calculation finishes, select **Pickup** or **Set-down** on either arm.
The close view pauses at the sample where the pads and surface share the load most equally. Select **Play** to continue at quarter speed.
After a successful retry, **Review retry** replays the missed grip, wrist correction and second grip at quarter speed.
Drag to orbit or scroll to zoom. Select **Follow** to resume tracking or **Overview** to see both arms.
The slip case follows the loader. Other faults and browsers with reduced motion start in **Overview**.
If the exchange stops after motion starts, select **Review last second** to replay the final second at quarter speed.
Use **¼×** to inspect a pickup or release at quarter speed. This changes playback only. Closing the viewer stops the calculation.

In the Portal the cable carriers roll with the measured carriages. Their links keep a fixed pitch around each return bend.
The carrier links, wiring, fasteners and pastry finish are visual details. They add no mass or collision surfaces to MuJoCo.

### Rebuild and verify

Run from the Pantry root. After a change to the motion or equipment, regenerate the input model and the 500 Hz setpoints.
The [exporter](overhead_cell.py) uses [the physics dependencies](../requirements-physics.txt) and Node.js.
Build the [native runner](../../../crates/bakery-native/README.md) and refresh the Portal runtime and execution bundles after the export.

```sh
scripts/bakery-robots/.venv/bin/python scripts/bakery-robots/gantry/overhead_cell.py
cargo build --release --locked --bin bakery-native --manifest-path crates/bakery-native/Cargo.toml
out=output/gantry/check-$(date +%Y%m%d-%H%M%S)
node scripts/production-simulation/run-journeys.mjs --id overhead-exchange --output "$out"
cp "$out/overhead-exchange/overhead.json" output/gantry/overhead.json
```

The last command supplies the separate Blender and shop preview. For this preview, run the following commands.

```sh
cd scripts/bakery-robots/gantry
../../../apps/portal/node_modules/.bin/vite
```

[Play the cycle](http://127.0.0.1:3298/?play) or [inspect the exchange](http://127.0.0.1:3298/).

Two inverted FR10 arms share a 3.84 m rail at a mount height of 2.23 m.
The loader grips the adapter on the right-hinged oven, turns the latch and opens the door 100°.
The unloader takes three baked pies to the rack. The loader lifts three fresh pies over the open door,
sets them on the shelf, withdraws and closes the door. Both arms use the same flat parallel jaws.
The unloading arm mounts at a half turn to keep its base joint in range.

[The motion program](exchange.mjs) supplies joint and carriage targets at 500 Hz.
[The native controller](../../../crates/bakery-native/src/native/overhead.rs) advances both arms, both trays, six tins and the door in [one MuJoCo model](overhead_cell.py).
The arms move separate loads. They share the Reflex velocity limits, 6 ms filter and measured motion checks.
The lift sensor samples at 500 Hz. It has a 10 ms delay and bounded noise with a standard deviation of 1.2 N.
These estimates follow the Reflex force sensor preset. The simulated bias changes by +0.01 N/s on the loader and −0.01 N/s on the unloader.
Each arm uses a separate seeded noise sequence. It filters the delayed lift reading with a 40 ms time constant.
The upper limit is 125% of its tray weight.
The controller applies that force at the current combined mass centre of the tray and all three tins.
This converts the lever arm into a wrist moment. No timed payload ramp or attachment constraint carries the tray.
When the destination bears at least 88% of the weight and tilt is below 0.04°, the arm can relieve residual pressure.
This adjustment integrates the difference between the support force and the weight while both pads remain loaded.
The controller knows the model masses. The release and collision checks use solved contacts independently of sensor noise.

The tray has a 110 mm centre section and two 95 mm end sections. Each end can bend and twist relative to the centre.
The estimated bending stiffness is 1,200 N·m/rad with 1.4 N·m·s/rad damping. For twist, the values are 850 N·m/rad and 1.8 N·m·s/rad.
The tab moves with the front section. The model distributes the sheet mass by volume and includes all three sections in the wrist load.
The Portal and Blender replay both rotations at true scale. The three sections approximate sheet deformation. They do not resolve dents or local buckling.
The prep table, oven rails and rack use a 3 ms contact response with an initial MuJoCo impedance of 0.90.
This reduces the sensitivity of the peak load to small changes in the order of edge contacts. The tins retain their own 1.5 ms response.

During free travel, adjacent wrist and rail movements overlap around selected waypoints.
The third number at each of these waypoints gives the blend time on each side in seconds.
The arms still stop to close the jaws, seat the tray and release it.

#### Unloader correction at the oven

If the jaws close on the edges of the pocket, the gap can exceed the expected 43–45 mm range even with force on both pads.
The unloader can retry once when the gap is at least 45 mm. It reserves 0.15 mm of the 3 mm correction limit for measurement error.
The oven rails must carry the stationary tray for 40 ms before the jaws reopen. Both sides must keep contact throughout the retry.
The unloader allows 350 ms to reopen. It measures the tab centre relative to the pad faces before and after opening.
The simulated wrist camera samples the horizontal offset at 50 Hz with a 40 ms delay.
Each axis has up to 0.08 mm of repeatable noise. The camera rounds each reading to the nearest 0.05 mm.
During reopening, the camera needs 75 mm of clearance. In the blocked case it gets no new readings after the miss.
The arm averages three to five readings from the latest 100 ms of available data. It stops if fewer than three remain.
It also stops if the diagonal of the rectangle enclosing those readings exceeds 0.25 mm. The replay calls this distance the spread.
These are simulated sensor settings. The model uses geometry to generate readings and does not process camera images.
The controller adjusts the rail and wrist over 350 ms and closes the jaws over 500 ms. It verifies the grip before lift.
The correction blends out after the vertical lift. The unloader uses 1.2 seconds of its final idle time.
The loader continues on its own path. Both arms and all collision checks share the same clock throughout.
The retry applies only to the initial oven pickup. It cannot override the slip, collision or release stops.

#### Hot tray geometry

The uniform model starts at 180 °C. The uneven model starts at 120 °C at the front, 160 °C in the centre and 180 °C at the rear.
The [ASM aluminium data hosted by NIST](https://materialsdata.nist.gov/bitstream/handle/11115/179/Properties%20of%20Wrought%20Aluminum.pdf?isAllowed=y&sequence=3) lists 24.5 µm/(m·K) for alloy 6063 over 20–200 °C.
This alloy is a proxy. At a uniform 180 °C the scale factor of 1.00392 increases the 400 × 300 mm deck to 401.57 × 301.18 mm.
The model scales the contact surfaces, tab and bend locations before MuJoCo computes inertia.
The sheet density changes to preserve mass. The pies and tins remain separate bodies.
The controller accounts for the tab shift at both stations. Each section expands from its joint. The cooler front expands less than the rear.
The model keeps these initial in-plane dimensions and the material stiffness throughout the short exchange.

#### Cooling and bending

As the leading edge clears the oven, the controller updates the temperature of each deck section and folded rim every 10 ms.
Each section now has left and right halves. Heat flows along the deck, across it and between each half and its rim.
Exposed metal loses heat to 22 °C air. The loss increases with measured tray speed. The display averages both sides for each section.
The centre has less exposed area under the tins. The model does not solve heat transfer inside the food.
The [Hydro 6063 data sheet](https://www.hydro.com/Document/Doc/Hydro%20EN%20AW%206063.PDF?docId=7823#page=2) gives 901 J/(kg·K) and 201 W/(m·K) for T6 at room temperature.
These values approximate the sheet over the whole temperature range. The [cooling inputs](exchange.mjs) are estimates.
The air coefficient starts at 12 W/(m²·K), within the [typical free convection range](https://pages.mtu.edu/~fmorriso/cm3120/typical_values_heat_transfer_coefficient.pdf).
The flow to the rack depends on each half's upward contact impulse divided by the weight impulse over the same interval.
At full support the assumed conductance is 2.5 W/K. The rack takes up this heat with a capacity of 1,000 J/K and loses heat to air at 4 W/K.

The model estimates curvature from the difference in thermal strain between deck and rim over a 17 mm height.
It averages the neighbouring curvatures over 102.5 mm to set each hinge's unloaded angle. MuJoCo solves the actual angles under gravity, grip and rack forces.
The side view magnifies vertical displacement 150 times. Green and blue show the left and right edges. The dashed line shows the centre under heat alone.
Twist is the absolute difference between the front and rear left-to-right height drops over the nominal 400 mm width. Rolling the whole tray does not count.

#### Prior cycles and permanent shape

The [conditioning model](tray_heat.py) simulates a deliberately severe fixture test. Each cycle heats an unloaded tray in 180 °C air for 15 minutes.
A flat restraint then holds it for 40 seconds. Two 22 °C contacts cool the front left and rear right corners at 22 and 14 W/K.
It cools without the restraint for 30 minutes. The inspection requires every region to return within 0.1 °C of the room.
Air coefficients for heating, restraint and final cooling are 38, 12 and 18 W/(m²·K). During restraint the solver takes 0.25 s steps. Otherwise it takes 1 s steps.

At each folded edge, the flat restraint opposes thermal curvature and any previous permanent angle.
Only mismatch above the estimated yield angle produces a permanent change. The threshold falls from 8 mrad at 22 °C to 2.8 mrad at 180 °C.
Excess angle relaxes with a 24 s time constant. The threshold increases by 0.22 mrad per mrad of accumulated permanent rotation.
These are illustrative fold parameters. The [ASM temperature data](https://materialsdata.nist.gov/bitstream/handle/11115/179/Properties%20of%20Wrought%20Aluminum.pdf?isAllowed=y&sequence=3#page=43) describe tensile specimens, not this tray.
Do not use the results to predict tray life. Cycle count alone does not cause deformation.

The exporter saves the twelve cold shapes in the model inputs. The Python reference repeats the selected conditioning history.
The 39.5 s MuJoCo exchange starts with the selected permanent angles. It adds reversible bending and twist due to heat and contact.
The supports can flatten a twisted tray without erasing its unloaded shape. The cold inspection drawing magnifies vertical displacement 800 times.
Each run starts from its selected history. Replaying the exchange does not add cycles. The transfer itself does not add permanent strain.

The two carriages translate independently. Each FR10 has six driven joints with the model's inertias, collision hulls and effort caps.
The jaws grip the tabs by contact. Each jaw uses a MuJoCo force actuator limited to ±100 N.
Each 160 g finger has a 120 g jaw and a 40 g moving insert. The model assumes a 350 kN/m spring,
190 N·s/m of damping and 0.7 mm of travel along the jaw axis.
Vertical flex has a separate 30 kN/m spring, 65 N·s/m of damping and ±1.5 mm of travel.
Both motions move the same contact face in MuJoCo and the replay.
Each finger slows near the 44 mm tab. When both inserts register at least 5 N, the 80 ms squeeze ramp starts.
Both pads must sustain at least 40 N for 40 ms before the arm can lift or turn the latch.
The simulated gripper has a pivot along the tab's front-to-back axis. Both linked jaws turn together.
The guide uses 0.30 kg of the existing 1.05 kg tool mass. Its assumed stiffness is 650 N·m/rad and damping is 1.9 N·m·s/rad.
The drive limits torque to ±2.4 N·m and the target angle to ±0.008 rad. The joint stops are at ±0.012 rad.
At 500 Hz the controller filters the pivot motor torque with a 12 ms time constant.
When both pads register 5 N inside the grip window, the controller adjusts the target to reduce torque.
The rate is 0.08 rad/s per N·m times the fraction of the weight on the supports, limited to 0.035 rad/s.
In flight the target stays fixed so that the gripper can carry an off-centre load.
For tray pickup the filtered torque must stay below 0.12 N·m in magnitude throughout the 40 ms grip check.
At set-down this limit applies throughout the support check and squeeze reduction. The head returns to centre after the gap exceeds 55 mm.
The controller has no input for tab angle or prior damage. The pivot and its limits are design assumptions that need bench measurements.
The tray grip starts at 72 N per pad. The controller samples tab displacement with the same 10 ms delay as the lift sensor.
The controller projects the last 10 ms of downward travel over the 30 ms sensor and motor response interval.
As the largest projected drop grows from 0.10 to 0.35 mm, the squeeze command rises linearly from 72 to 95 N per pad.
The controller retains the extra squeeze until the tray has support. The latch uses a separate 95 N grip.
The centred pad has 0.75 mm of vertical clearance in the pocket. A measured drop of 0.65 mm stops the simulation.
Only measured displacement can trigger this stop. The margin is provisional and does not establish a hardware safety limit.
Both arms load the pads slowly over the first 2 mm of lift.
The arms slow before the far edge touches down. The final wrist target leaves 0.2 mm for the pads to recover.
Each half of the tray must transfer at least 10% of its weight to the destination.
Together the two halves must transfer within 10% of the tray weight.
The magnitude of the vertical pad force must stay below 10% of that weight.
Tilt must stay below 0.1° and vertical speed below 5 mm/s.
After 40 ms of stable support the controller reduces the current squeeze command to 12 N over 90 ms.
If support changes outside those limits, the controller restores the grip command and restarts the check.
The jaws can open only after the full 130 ms check.
If the check fails, the simulation stops with the gripper closed. These thresholds are simulation assumptions.
The estimated first-order motor response reaches 63% of a force change in 20 ms.
The model uses 1,250 N·s/m of jaw damping. These values need measurement on the gripper.
The renderer and MuJoCo share the positions and dimensions of the station tops, legs, lower decks and rack shelves.
The floor and rear wall also participate in collision checks. The brackets, lamps and foot pads are visual details.

In the Portal, window light casts soft shadows. The oven light spills onto the gripper as the door opens.
The studio captures a high dynamic range (HDR) view of the lit workcell once before playback on supported GPUs.
The capture excludes both arms, the oven door and the trays so they leave no stationary reflections.
The renderer filters this view by surface roughness to approximate indirect light and reflections.
It also darkens nearby surfaces that block ambient light. Software rendering uses the bakery HDR environment and smaller shadow maps.
The shelf and prep table show a soft contact shadow that tracks the tray position and fades as it rises.
The renderer applies ACES filmic tone mapping at a fixed exposure to preserve highlights during camera changes.

The colour textures use sRGB. The linear surface textures store height in red and roughness in green.
All three tray sections share one set of coordinates for scratches, marks from tins and heat discolouration.
Wear is illustrative and stays fixed during playback. It does not change the MuJoCo contact parameters or the thermal model.
The steam effect follows the door angle and replay time. It is independent of the tray heat model.

The door and spring-loaded handle have no motors. The handle adapter stays level through a joint constraint.
The fresh load is 2.330 kg. The baked load is 2.255 kg. Both include a 40 g tab. The tin spacing is 120 mm.

At 4,000 steps per second, the simulation checks actual arm clearance, contact pairs, grip and tray tilt.
It rejects unexpected contact, a gap outside the 43–45 mm grip window, arm clearance below 15 mm or tilt above 2°.
The tray must stay supported after release for the last 0.25 seconds. Tin movement and final placement must remain within 10 mm.
Rust returns 100 measured samples each second. The Portal streams those samples directly. Blender reads the exported recording.
The overlay shows the current tilt and load transfer of each tray. Blender checks the export against measured positions at eight points in the cycle.

[The native and browser check](../../production-simulation/verify-overhead-journey.mjs) covers interrupted runs, eleven successful exchanges and ten faults.
It checks that the pad torque during carry agrees with the difference in rail reactions after release for the off-centre load.
The faults cover overlapping carriages, wrist contact, a 10 mm gap between carriages, a missed latch, a 6 mm pickup error, a blocked camera, a bent tab, excessive slip, a low rack and a missing rack.
The check compares the raw force peaks from both engines for each successful exchange. The allowed difference is less than 2 N per destination.
The [independent reference](verify_overhead.py) runs the sibling Reflex controller at 4 and 8 kHz.
It also tests a shelf 60 mm above the landing surface, a jaw command delayed by 130 ms and a rack that ends 5 mm beyond the tray centre.
To repeat it, run `PYTHONPATH=../kiji-reflex/src scripts/bakery-robots/.venv/bin/python scripts/bakery-robots/gantry/verify_overhead.py` from the repository root.
A failed check stops the simulation. It does not attempt automatic recovery.

Servo gains, friction, spring preload, rail mass and drive limits are estimates. The collision checks cover the modeled workcell.
The surrounding shops, people, oven airflow and latch locking mechanism remain outside this study.
The native fork-clamp cell and the fixed-arm rim-gripper model use different equipment.

### Compare bench measurements with the model

Run `python scripts/bakery-robots/gantry/fit_grip.py measurements.csv` on a recording. Use one header per file, with the columns in the order shown.

| CSV header                    | Measurement                                                                  | Result                                                 |
| ----------------------------- | ---------------------------------------------------------------------------- | ------------------------------------------------------ |
| `force_n,deflection_mm`       | Settled force and deflection for one pad, along one axis                     | Spring stiffness in N/m                                |
| `moment_nm,bend_mrad`         | Settled moment and change in angle across one tray section joint             | Bending stiffness in N·m/rad                           |
| `time_s,reference_n,sensor_n` | Synchronized reference and sensor forces with several load changes and holds | Delay, gain, bias, linear drift and residual RMS noise |

Use at least three loads for a stiffness fit. The offset and root mean square (RMS) error use the displacement column's units.
Use uniform timestamps at 50 Hz or faster for the sensor fit. The delay resolution is one sample. Use a long recording to assess slow drift.
The fitter reports estimates only. Check the fit on a separate recording before changing the model. A simulated trace cannot calibrate physical hardware.

## Watch the two-arm shelf handoff

Use the installed workspace, model assets and Python environment from the checks above.
From the repository root, run the following commands.

```sh
python scripts/bakery-robots/gantry/handoff.py
cd scripts/bakery-robots/gantry
../../../apps/portal/node_modules/.bin/vite
```

Open the [fixed-arm replay](http://127.0.0.1:3298/?fixed&play) or [pause at the exchange](http://127.0.0.1:3298/?fixed).
Use the chapter buttons to inspect the lift, shelf clearance, insertion and final positions.
Drag to orbit. Use the wheel to zoom. The camera buttons restore preset views.

The two fixed FR10 arms exchange access to shelf 2. Each arm grips its own tray by the rims.
The oven starts open. Arm 1 stages three fresh pies. Arm 2 removes three baked pies and carries them to the rack.
Arm 1 waits for Arm 2 to clear the entrance before it inserts the fresh tray.
This test excludes direct gripper-to-gripper transfer, oven door operation, baking and pie assembly.

The script loads the existing cell in memory. Each tin and its pie form one independent rigid body.
The fresh tray weighs 2.29 kg. The baked tray weighs 2.215 kg with an assumed loss of 25 g per pie.
These trays have no locking tabs. A 130 mm tin pitch caused contact with an upper ledge.
The replay uses 120 mm between centres.

MuJoCo advances at 500 Hz. The script checks contact pairs at every step.
It measures tray-relative tin displacement at 50 Hz and final placement against the target centres.
It rejects unexpected contacts or a displacement or placement error above 10 mm.
Both trays must touch both destination rails without pad contact throughout the last 0.25 seconds.
That tolerance is a simulation check. It does not establish safe limits for equipment.
The script writes the frames, contact pairs and measurements to `output/gantry/handoff.json`.

## Compare the two Taito properties

Start the local preview as described above. Select a site at the lower left.
[Shin-Okachimachi](http://127.0.0.1:3298/?site=seki) and
[Asakusa](http://127.0.0.1:3298/?site=averu) use the same overhead exchange.
**Shell** hides the proposed furniture, signs and robots. **Bakery** restores them.
The site links retain the selected camera and layout. In the top view, cyan lines show glazing.
Gold lines show doors or the shutter. The stair and shared hall sit outside the Seki tenancy.

- **Seki Kensetsu.** The original flyer shows 36.383 m² inside the plan and 35.324 m² in the particulars.
  The traced outline covers about 34.82 m². The flyer gives a 3.123 m ceiling, 1.19 m entrance and 1.586 m passage.
  The model estimates the unmarked offsets and the 1.12 m rise from photographs of the former café.
- **Averu Sasaki 1.** The broker brief lists 36.42 m². The red outline scales to about 10.1 × 3.72 m before the two recesses.
  We assumed 3 m to the ceiling. The plan shows a west shutter marked W2115, north glazing and southeast services.
  The window widths, shaft sizes and column locations are approximate. The glass entrance is a proposal.

[Compare the two shops](http://127.0.0.1:3298/compare.html) at the same scale.
Select **Windows** for the glazed cutaways and **Street** for the proposed façades.
The top view places the street at the bottom. It hides the beam to show the arms.
Each proposal has two tables, four seats, a self-service bread shelf and a staffed pie and coffee counter.
The two staff and five customers show one possible occupancy. They do not simulate a queue.
The equipment includes the espresso machine, grinder, register, pie case, dough bench, refrigerator, mixer, scale,
hob, freezer, ingredient shelves, sinks, hand basin, dishwasher, bins and two-arm oven station.
The furniture and utility locations are proposals. The people do not participate in the robot collision checks.

Confirm dimensions, utilities, toilet provision, structural support and permissions on site.
The model excludes the upper floors and adjacent tenancies. The room views do not constitute an installation or permit plan.

## Render the shops in Blender

The local preview exports the complete shop with 51 motion channels at 24 fps.
The GLB file carries base colour, metalness and roughness textures. Blender computes its own contact shadows and reflections.
The people retain their poses. The arms, grippers, oven, trays and six tins follow the overhead replay.
Use Blender 5.2 with Cycles. The production render used Metal on macOS.
The lettering and film captions use the macOS Georgia and Arial fonts.

Start the preview. Open [Seki](http://127.0.0.1:3298/?site=seki&blender)
and [Averu](http://127.0.0.1:3298/?site=averu&blender).
Save the two downloads as `seki.glb` and `averu.glb` under `output/gantry/blender/`.
Run this from the repository root.

```sh
set -e
blender=/Applications/Blender.app/Contents/MacOS/Blender
src=scripts/bakery-robots/gantry
out=output/gantry/blender
for shop in seki averu; do
  "$blender" -b --factory-startup --python-exit-code 1 -P "$src/render_shop.py" -- "$out/$shop.glb"
  "$blender" -b "$out/$shop.blend" --python-exit-code 1 -P "$src/shop_views.py"
  "$blender" -b "$out/Kiji-$shop.blend" --python-exit-code 1 -P "$src/film.py" -- "$shop" --direct
  "$blender" -b "$out/$shop.blend" --python-exit-code 1 -P "$src/film.py" -- "$shop" --visit
  "$blender" -b "$out/$shop.blend" --python-exit-code 1 -P "$src/film.py" -- "$shop"
done
sh "$src/finish-film.sh"
```

Open the files in `Models/` for the full-speed camera sequence. Each file starts with a two-second customer view.
Frames 0–948 contain the 39.5-second exchange. Use the timeline markers to examine each operation.
The shorter MP4 cuts between shops and plays the exchange at four times speed.
The decorative surfaces, menu and light placement are design proposals. They do not change the physics model.
