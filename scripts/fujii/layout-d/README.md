# Fujii 102 · Layout D

For another site, start with the [shared gantry](../../bakery-robots/gantry/README.md).
The [Fujii profile](cell.mjs) keeps the A–F dimensions.

Fetch the models with `node scripts/repo-binaries.mjs fetch` from the repository root.
After you install the workspace packages, run these commands from this directory.

```sh
node sweep.mjs
node serve.mjs
```

The [Layout D entrance](http://127.0.0.1:3217/workflow-preview.html?floorPlan=mukojima-fujii-102&view=Cafe&queue=empty)
shows the angled pastry display and rounded coffee counter. The [sunken kitchen](http://127.0.0.1:3217/workflow-preview.html?floorPlan=mukojima-fujii-102&site=a&view=Kitchen)
uses the estimated 27 cm drop. The two options share the same preview server.

The repository binary store preserves the [entrance reference](../../../assets/fujii-102/layout-d.png)
and [editable Blender scene](../../../assets/fujii-102/layout-d.blend).
The reference shows the register over the dessert case. The later interactive
study moves it over the pie case and adds coffee tools.

Open the [street view](http://127.0.0.1:3217/workflow-preview.html?floorPlan=mukojima-fujii-102&view=Exterior&queue=empty).
Select Frontage for the entrance or Porch for a plan without the canopy.
The sweep calculates oven clearance for the preview. Rerun it after a change to the counter geometry.
The preview adds the furniture study and camera controls to the local Portal.
The porch depth of 1.4 m is an estimate from the site photo.

## Option A tray transfer

[Play the transfer](http://127.0.0.1:3217/workflow-preview.html?floorPlan=mukojima-fujii-102&gantry=stack&view=Transfer&queue=empty&replay=play).
Use the time slider to inspect the pickup, oven shelf 3 and cooling shelf 3.
The Gantry camera shows the overhead rail. Rail looks down on the tray turn.
The replay uses a 400 × 300 mm tray, an inverted FR10 and a fork at a fixed offset.
It solves the six joint angles for a level tray and moves the carriage along the rail.
The oven starts open. Its door moves independently. The bake time is illustrative.
The model assumes that the tray stays on the fork. It does not simulate grip forces,
thermal effects or staff interaction. The poses are for the preview only.

## Option C · Cooling rack beside the oven

[Play the side transfer](http://127.0.0.1:3217/workflow-preview.html?floorPlan=mukojima-fujii-102&gantry=oven&view=Loader&queue=empty&replay=play).
Select Handle for a close view of the latch or Rail for the two axes.
The ceiling supports a fixed 1.72 m rail. A trolley moves along it.
A cross slide gives the inverted FR10 up to 210 mm of front-to-back travel.
The pickup is at the right end of the dough bench to clear the door swing.
The proposed retractable clamp follows the handle through a 100° door swing.
The fork turns the raw tray once and keeps the baked tray level on the lateral move to shelf 3.
The preview assumes the oven door stays open after release. It does not model latch
forces, the mass of the tool, or contact dynamics. The cycle duration includes a
three-second bake placeholder and does not predict throughput.

## Option C · Oven on the left

[Play the straight tray route](http://127.0.0.1:3217/workflow-preview.html?floorPlan=mukojima-fujii-102&gantry=line&view=Line&queue=empty&replay=play).
Select Bench for the overhead camera. The oven and hood move to the left bay.
The middle bench holds the raw tray. The portable hob occupies the left end
of the dough bench. The freezer, ice machine, drawers and rack stay in place.
The same two fingers operate the raised latch and move the tray without a turn.
The lever carries a swivel that keeps its pickup tab level during the 90° door cycle.
The tray and swivel use the same guided socket. A single pair of flat pads
opens to 76 mm and closes to 44 mm. Only the separate lift experiment
compares pad shapes and ribbed tabs.

Inspect the [tray](http://127.0.0.1:3217/workflow-preview.html?floorPlan=mukojima-fujii-102&gantry=line&view=Gripper&queue=empty&at=14.8)
or the [latch](http://127.0.0.1:3217/workflow-preview.html?floorPlan=mukojima-fujii-102&gantry=line&view=Latch&queue=empty&at=1.4).
The model assumes a rigid grip at the tray edge. It does not calculate slip, tipping torque,
temperature, latch effort, mounting loads or staff separation.

## Free tray lift study

[Compare the contacts](http://127.0.0.1:3217/workflow-preview.html?floorPlan=mukojima-fujii-102&gantry=line&physics=lift&view=Lift&queue=empty&replay=play).
Use Python 3.11 with MuJoCo 4.0.0 and NumPy 1.26.4.
Run `python lift.py` in `scripts/bakery-robots/gantry` to generate the lift files before you open this view.
The local server reads the generated results. Each file supplies 100 samples per second.
The player runs at one third speed. Use the comparison button to change the tips.
Use the selectors above the timeline for jaw force and the coefficient of friction.

The six unbaked pies use 455 g each from docs/recipes/pies.md. The recipe's
batch size differs from this six-pie load. The model uses the 850 g tray inertia from
the gantry workcell, with a 40 g adapter and six 25 g tins as estimates.
Each pie and tin forms one rigid body. The tray and all six tins move freely.
The fingers close together under a force limit. The wrist follows a prescribed
50 mm lift, 300 ms hold and 590 mm withdrawal. Only contact supports the load.
The withdrawal continues after grip loss to expose the failure mode.

The solver uses an elliptic friction cone, a 0.25 ms step and a 1.5 ms contact time
constant. The 18 primary cases vary force per jaw, fingertip friction and tip geometry.
Six more cases halve the step and vary the contact response. Eight cases vary the
effective inertia of the prescribed stage. The nominal armature of 100 kg is a
numerical approximation to a stiff drive. It is not a measured robot parameter.
The table in lift-results/summary.json reports end-of-lift values at 1.30 seconds.
Tab offset measures displacement of the tab centre relative to the jaws, including
rotation. A moment with no contact does not necessarily mean permanent grip loss.
The simplified shapes exclude tray and food deformation, flexible pads, a full
robot drive model and detailed obstacles after a fall. Use this for design comparison.

### Locking tab comparison

The lift study defaults to the locking tab. Select Ribbed tab to replay the
original geometry. Both use the same mass, inertia, fingertip shapes and motion.
Each 19 × 28 mm flat pad seats in a 19.5 × 29.5 mm pocket. The front and
back walls have a 2 mm straight section and a flared mouth to guide the pad.
The pad enters as the jaw closes.
No joint or weld holds the tab. The jaw synchronisation constraint only couples the fingers.

Each run of `python lift.py` now produces 32 cases per tab. The first 32 rows
of the summary are the locking tab. The next 32 are matched ribbed cases.
The minimum retained count uses tin-base positions relative to the tray.
Peak offset includes play and rotation. The contact count is sampled at
100 Hz, so it can miss shorter separations. The results assume aligned entry.
They do not cover food residue, heat expansion, adapter strength or off-centre pickup.

### Tray placement study

Run `python alignment.py` after `python lift.py`. The placement selector in
the Lift view uses the guided locking tab, flat pads, 100 N per jaw and friction 0.6.
Each trial starts with a 35 mm approach. The player starts at jaw closure.
In alignment.csv, positive X moves the tray right, positive Y moves it away
from the gripper and positive Z raises the supporting rails. Yaw is rotation
about the tray centre. Each tin starts at the same position relative to the tray.
The 195 trials include 48 signed combinations. The 24 extra runs in
alignment-sensitivity.csv halve the timestep and vary the contact response.

For comparison, a pass requires a jaw gap between 43 and 45 mm throughout the
lift, less than 1 mm tab offset and less than 2 degrees of tilt. All six tins
must stay on the tray and the far edge must finish more than 40 mm above
its nominal height. The flat pad trials at 100 N per jaw and friction 0.6 passed with a 1 mm
offset away from the gripper. The 2 mm trial failed. These results are samples,
not an installation tolerance. These are study criteria. A partial grip can still carry
a tray. This model does not establish equipment tolerances or failure rates.

## Fujii 102 site visit

Open the [estimated room](http://127.0.0.1:3217/workflow-preview.html?floorPlan=mukojima-fujii-102&site=survey&view=Recess).
Select Site views to change the camera or enter revised dimensions in centimetres.
The URL retains the values. The site view hides the proposed kitchen and seating.
The other Layout D previews keep their previous level floor and equipment positions.

IMG_5635–5638, 5644, 5662, 5666, 5669–5671 show a lower tiled strip at the west wall.
The existing model places the inside faces of the toilet partition and entrance return
4.62 m apart. The working scale assumes roughly 25 mm mosaic courses and a 500 mm
square cover. The drain, cover, step and services are approximate landmarks. The
short right-side door serves storage under the stairs. No equipment fit, plumbing
route or gantry motion has been validated against this new floor.

## Layout A · Recess retained

[Customer](http://127.0.0.1:3217/workflow-preview.html?floorPlan=mukojima-fujii-102&site=a&view=Customer) ·
[Staff](http://127.0.0.1:3217/workflow-preview.html?floorPlan=mukojima-fujii-102&site=a&view=Staff) ·
[Counter section](http://127.0.0.1:3217/workflow-preview.html?floorPlan=mukojima-fujii-102&site=a&view=Section).
The 1.65 m estimate places the long timber edge about a quarter of the door width
inside the opening when projected from the west jamb. The jamb and door positions
are approximate. Use width=145 for the original estimate or width=183 to align
with the centre of the door. Neither the plan nor the photo gives an exact dimension.
A uses a 1.22 m prep surface, a 1 m pie display and [five tables with nine seats](http://127.0.0.1:3217/workflow-preview.html?floorPlan=mukojima-fujii-102&site=a&view=Seating).
Two tables follow the rear partition. The three window tables share a bench.
The entrance table has no aisle chair.
The 0.85 m counter is on the upper floor. Both cameras use 1.55 m eye heights.
This is a static equipment study. It assumes concealed services and a parked robot.
Door movements, working clearances and service routes have not been validated.

## Diagonal counter · level floor
[Four tables](http://127.0.0.1:3217/workflow-preview.html?floorPlan=mukojima-fujii-102&site=diagonal&view=Room&tables=4) ·
[Five tables](http://127.0.0.1:3217/workflow-preview.html?floorPlan=mukojima-fujii-102&site=diagonal&view=Room&tables=5).
The study assumes a flush deck over the 1.65 m recess and concealed services. The panel compares the stove at the end with the sketch position and allows 20 cm of extra chair travel. Both layouts seat ten.

## Transverse counter · level floor
[Top view](http://127.0.0.1:3217/workflow-preview.html?floorPlan=mukojima-fujii-102&site=across&view=Room).
Use the same server as the diagonal study. The rear sink follows the angled wall.
The open dough bench spans the drain. Check service access and the hatch position on site.

## Saved A–F layout · Sunken kitchen
[Entrance](http://127.0.0.1:3217/workflow-preview.html?floorPlan=mukojima-fujii-102&site=stations&shift=5&width=165&drop=27&view=Entry) ·
[Plan](http://127.0.0.1:3217/workflow-preview.html?floorPlan=mukojima-fujii-102&site=stations&shift=5&width=165&drop=27&view=Room) ·
[Blender scene](../../../assets/fujii-102/sunken/Fujii-sunken.blend) ·
[Counter section](../../../assets/fujii-102/sunken/Section.png)

The five tables seat ten. The customer floor remains 27 cm above the kitchen.
The 1.65 m recess width and 27 cm drop are photo estimates.
The counter projects 5 cm over the recess. The register turns 40° toward the entrance.
The two menu faces share a curved oak corner. A glass panel separates the double sink from the rear seats.
The [gantry view](http://127.0.0.1:3217/workflow-preview.html?floorPlan=mukojima-fujii-102&site=stations&shift=5&view=Gantry)
parks the FR10 on a 2.24 m rail. The arm base is 2.23 m above the kitchen floor.
At the estimated 27 cm drop, the ceiling supports extend 42 cm.
Choose Prep, Oven or Rack to inspect the gripper at the pickup stand, oven shelf 3
or cooling shelf 3. The oven view sets the door to 100 degrees.
The rounded display carries the register.
The espresso station and double sink follow it toward the rear.
The left wall has a refrigerated dough bench, induction hob and compact fridge.
The ice maker stays under the cooling rack. The dishwasher stays beside the toilet.

### Sunken kitchen transfer

[Play the side cutaway](http://127.0.0.1:3217/workflow-preview.html?floorPlan=mukojima-fujii-102&site=stations&shift=5&width=165&drop=27&view=Side&replay=play)
or [inspect the oven approach](http://127.0.0.1:3217/workflow-preview.html?floorPlan=mukojima-fujii-102&site=stations&shift=5&view=Transfer&at=28).
The Side camera hides the sink. Transfer looks along the aisle. Track looks down.
[Latch](http://127.0.0.1:3217/workflow-preview.html?floorPlan=mukojima-fujii-102&site=stations&shift=5&view=Latch&at=1) shows the door from the hinge area.
These four views preserve the playback time. Other views reset the trial.
Use the transfer button and time slider while the bakery shift is at its start.

The FR10 uses flat parallel pads and a locking tab on both the tray and the latch.
Use [Tray grip](http://127.0.0.1:3217/workflow-preview.html?floorPlan=mukojima-fujii-102&site=stations&shift=5&view=Tray%20grip)
and [Door grip](http://127.0.0.1:3217/workflow-preview.html?floorPlan=mukojima-fujii-102&site=stations&shift=5&view=Door%20grip)
to inspect the same flat jaws at both contacts. The replay shows the gap between pads.
This is a generic gripper model. It does not represent a qualified commercial part.
The 220 mm lever starts at 0.58 rad on a 100 mm spacer. The trolley stays
1.10 m toward prep from the tray centre during insertion. The wrist clears
the latch from above before it descends. The gripper opens the door to 100°, takes the six-pie tray
from the raised pickup stand at 17 s and lifts it above the door. It sets the
tray on oven shelf 3 at 29.4 s. The oven closes for a three-second simulated
bake. The arm opens it again, removes the tray and sets it on cooling shelf 3
at 66.5 s. The door closes by 80 s.

The preview prescribes the latch, jaw and tray motions. It assumes that the grip
holds. It does not simulate slipping, motor loads, thermal effects, control faults
or moving staff. The camera cutaway has no effect on the physical layout.
