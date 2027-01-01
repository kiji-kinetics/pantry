# KIT-01 — Orchestration views

The Simulator page of Kiji Pantry lets an operator play a bakery shift
before it starts. The page shows one simulated run in three synchronized views: the
workflow canvas, the resource timeline and the Three.js bakery. The three views share
one run, one selection and one playback cursor. The run comes from a deterministic
scheduler in the browser. It has named bakers, a shared oven, a cooling rack and up to
two simulated FR10 cold workcells with a human transfer between them. A native MuJoCo
recording can settle a robot task, but no simulated result changes stock, orders or a
device. A Sous Chef agent drives the same page through page commands in the Portal chat.
Saves of scenarios and runs stay with the person, who confirms each one on the page.

## What it does

### The page

- The descriptor `workflow-simulator` (`foundation/ui/route.ts`) has the navigation
  label **Simulator**, the title "Simulator" and the group `kitchen`. It is the
  Simulator entry of the sidebar, under the heading "Gantry". The page code loads on
  demand, so other pages do not load the 3D bundle.
- The page has three workspace kinds (`simulator-state.ts`): `shift`, `rehearsal` and
  `production`.

| Workspace    | Heading                        | What it runs                                                                       |
| ------------ | ------------------------------ | ---------------------------------------------------------------------------------- |
| `shift`      | "Financier morning"            | The financier finishing shift: batches, bakers, stations, a shared oven and a rack |
| `production` | "Financier batches with robot" | Financier batches with gated cold-tray operations on one or two FR10 cells         |
| `rehearsal`  | "Robot tray rehearsal"         | Named trays (A to P) with native operations on the shared cell                     |

- On a wide screen the Simulator is a canvas page (`canvas-chrome.tsx`): the Portal
  draws no sidebar and no top bar, so the scene has the full window. A menu at the
  top left has the way home and the workspace search; the console's tools (search,
  appearance, Ask and the account) are at the top right. On a narrow screen the
  Portal draws its own bar.
- The floor and the production workspace have one frame (`floor-frame.css`), as a
  recipe view has: a header band, one panel at a time as a column beside the scene,
  and a run bar. The scene takes the room that the panel leaves, and the camera
  keeps the whole floor in view when the scene is narrow. On a phone a panel is a
  sheet from the foot of the page, and the bars leave while it is open.
- The header reads as a path: "Simulator / Recipes / <name>". "Recipes" opens the
  Workflow panel on the catalog. The name of the shift opens the same panel; a
  hidden button with the name "Workflow" does the same for a screen reader. The
  header of a production has the same path, and there the arrow beside the name is
  the "Workflow" button. The catalog page of a production has "← Back": it returns
  to the page before it, and from the first page to the floor's Recipes panel. An
  open panel shows the accent on its button.
- The run bar of the floor has the play control, the clock, a rail with one stage
  for each station of the followed batch (a click moves the time to that stage),
  the speed, "Next event" and the timeline. The rail is the rail of a recipe view
  (`production-run/shared/stage-rail.tsx`).
- The panel of a production has one handle that changes its width.
- A drink or bake row of the Workflow catalog shows the photo of the shop product
  that it makes, found by words of the product's name; a row with no such product
  shows its icon.
- A production shows its times as a clock of the time since the run started
  ("12:05", "1:10:49"), not as raw seconds. The saved runs show each run by its
  name, not by its id.
- The Workflow panel opens on the catalog (`workflow-catalog.tsx`): a search field
  and one row of filters with counts ("All", "Drinks", "Bakes", "Robots",
  "Shifts"), which stay in view, then a group for each kind under its name with a
  row for each workflow. A row has a picture, the name and one line that says what
  the workflow does. The search reads the name, that line and the main equipment;
  with no match the panel says "No recipe matches this search." "All" shows every
  group; a filter shows the group of its kind. The row of the workflow on screen
  has the mark "Showing". A row of "Shifts" has a tag (Loop, Shift or Saved),
  because the group holds more than one
  kind. The floor plan's panel and the production workspace show one catalog with
  the same rows in the same order (`catalogRows`). On a production's page, the row
  of that production shows its batches, and the other production and "Financier
  morning" open from the floor. The production workspace's top bar shows the name
  of the view that its panel shows (a recipe form, the café shift or the saved
  runs), or the production's name. A new page of a production's panel opens at its
  top; the catalog opens at the place where the person left it.
- A row of the catalog shows its setup in the panel (`recipe-setup.tsx`): the forms
  of a recipe or the saved runs. The floor,
  the header and the run bar stay in view, and "← Back" returns to the list at the
  place, the search and the filter that the person left. The setup of a financier
  station moves the camera to that station. "Financier batches with robot" opens its own page. To open the tray
  rehearsal, choose More → Robot rehearsal → Multi-tray rehearsal.
- The page of a row starts with a head (`CatalogHead`): the picture of the row at
  64px, the name, and one line with the main equipment, or with what the workflow
  does when the row names no equipment. The setup page of a production's own panel
  has the same head.
- In a setup form, a choice of up to four options shows as cards (`ChoiceCards` in
  `foundation/ui`): one card for each option, with the part of its label in brackets
  as a second line, and a filled mark on the chosen card. Two options sit side by
  side. A choice of more options stays a dropdown, as does each choice of a scenario
  form in a recipe view. A journey chooses a card or a dropdown item with the same
  `chooseOption` helper.
- A number field of a recipe form (`RecipeNumber`) is a box with the value and the
  unit as a quiet mark at its end. The unit is the part in brackets at the end of
  the label ("Coffee dose (g)" shows "Coffee dose" and "g"), so a label of a time
  or a mass names its unit there. The whole label stays the name of the field for
  a screen reader and a journey. A count names the thing that it counts: "Milk tea
  (batches)" shows "Milk tea" and "batches". A unit is one word of up to four
  characters, or of up to seven plain letters; a longer note in brackets stays in
  the label. Words after " · " in the brackets stay in the label too ("Earliest
  task start (s · after 06:00)"). The bakery shift uses this field for its seven
  counts, and the route forms of a production use it for each earliest start. In
  the bakery shift and in a production's panel the box has the look of the fields
  beside it. The cold-cell route and the spanner-oven forms have no number field.
- The sections of the bakery shift form are one column, so a dropdown shows its
  value in a narrow panel. A checkbox of a panel sits beside its words at its own
  size.
- The prepare button of a setup opens the recipe view. This is the one change of
  page between the list and a prepared recipe. The header of the recipe view starts
  with the button "← Back" (its name is "Back to recipes"), where the floor has its
  "Recipes" button. It returns to the panel that prepared the recipe, and the setup
  keeps the values that the person entered. A recipe that a production's own panel
  prepared returns to that production.
- Each change between the floor, a recipe view and a production is one cross-fade
  of 220ms (`changeView` in `foundation/ui`, a view transition of the browser): the
  old page stays on screen until the new page is ready. The page that a person
  opens grows from 98.5% as it appears, and the page that a person leaves with
  "Back" shrinks to 98.5% as it fades. The rest of the Portal does not move.
  Reduced motion, a browser without view transitions and a page that draws no
  frame for 200ms (a covered window) change the page with no fade.
- The catalog of the floor ends with the file field "Open recipe, oven route or
  saved production run" and with the results that a person kept to compare. The
  results stay while the Simulator page is open, across recipe views.
- Details › Inputs: the Scenario and Orders presets, the auto-scale switch, the four
  main fields, and two rows that open a side drawer each: "Order arrivals" (the order
  editor and its JSON) and "More settings" (the other fields of the shift).

- The **Robot rehearsal** item of the **More** menu opens the recording view
  (`physics-replay.tsx`). It plays a native recording alone, with its own recording time.
- The public paths `/workflow-simulator`, `/bakery` and `/floor-plans` open the same
  simulator with a `preview` connection (`workflow-demo.tsx`). That connection has no
  Organisation id and no save transport. `apps/portal/workflow-preview.html` is a dev
  fixture.

### Duke Scala Nihonbashi 1F

The room selector and the `floorPlan=nihonbashi-duke-scala` link open a
bakery fit-out of the former restaurant. The listing gives 33.53 m².
The 5.15 × 6.51 m footprint, 2.65 m ceiling, door swings and fixture
locations are estimates from the plan and nine photos. The counter has a light oak finish and
stands about 820 mm high. A two-tier glass
display follows its rounded front, with a 40 mm inset. Two rails carry the
register. Customers approach from the street side and staff work behind it.
The display pastries illustrate the assortment. They do not track inventory.

Three Hoshizaki RT-120SNJ-S refrigerators support 850 mm worktops.
The staging, portioning and coffee stations hold ingredients, dough and
milk respectively. The fridge menu moves one panel per unit along a bypass
track. The shift and rehearsal use the same opening state. The 1,200 × 600 ×
800 mm cabinet and 350 mm opening follow [drawing D38193](https://www.epoch88.com/wp-content/item_spec/RT-120SNJ-S.pdf).
The track depths are estimates. The separate RT-120SNJ appliance lab
still represents a hinged unit. The coffee machine and grinder move
with the packing bench beside the sink. A Hoshizaki IM-25P ice machine
stands under a stainless worktop at the front end of the prep bench.
The bin opens toward the front counter, perpendicular to the staff aisle. The floor plan reserves the cabinet footprint.
The Cold storage doors menu, floor plan and 3D door control the bin.
The door tilts forward up to 52° and its projection enters the routing
obstacles. The default layout leaves about 679 mm from the open door to
the front counter. Two 560 mm worker envelopes fit on the scoop and
oven-to-checkout routes. The operator blocks access through the side door
during scooping. The simulator does not model ice production or arm reach.
The glass case stays on the fixed counter. Its shelf and lid follow the
same rounded edge. The long side has four stools at 690 mm centres, with
about 280 mm of knee space. The east wall has a 3.6 m oak banquette
with a padded indigo back. Four round 550 mm tables sit at 900 mm centres.
Each has one bench place and one loose stool. The dining furniture moves
as a group. The model shows 12 places including the counter. Up to four
animated customers use the bench. The model does not establish occupancy.
The blue tiled base follows the curve of the worktop. Both straight runs
have the same setback.
A recessed light follows the worktop edge across the front and above
the seats. A second strip under the tiles lights the oak floor along
both sides and around the curved corner. The diffuser
leaves 180 mm above the seats at the lip. The default finishes include
wide natural oak boards, matte indigo lower walls, and ivory cabinets and tables.
The counter stools have blue seat pads and backrest inlays.
The blue wall finish stops at worktop height without a brass rail.
Store interior design includes **Show gantry** for Duke Scala. It starts off.
The browser remembers the choice for this room across changes to the finishes.
The preview shows a beam between the side walls, two rails to the rear wall
and an inverted FR10. It replaces the pendant above the prep bench. The
preview has no effect on shift timing, physics or hardware.
Duke Scala uses warm storefront light, softer shadows and AgX tone mapping
to preserve detail in bright oak and glass. The shift and physics views use
the same light settings. Other rooms use ACES tone mapping.
The smart cutaway and full height show the stainless backsplash, shelf
and illuminated upper cabinets. The brushed steel wraps the rear corner.
The hood spans the 1,100 mm oven bench. The cabinets on both sides leave
a 4 mm joint at the default oven position. The hood top aligns with the
cabinet tops. Its lower edge sits 180 mm
above the cabinet rails. A concealed warm LED strip runs along the two
walls at rail height. The hood has a separate task light. The oven sits
on an 850 mm high stainless steel bench with two sliding cabinet doors.
The cabinet doors are static in the preview. Full height adds the awning, transom,
ceiling and glass baffle. Room and appliance
simulations do not certify construction clearances or utility capacity.

#### Local 3D kitchen layout preview

Start the Portal dev server on 127.0.0.1 port 5285. Run
`python scripts/bakery-robots/duke_clearance.py` with MuJoCo 4.0.0 and NumPy.
Open `/workflow-preview.html?floorPlan=nihonbashi-duke-scala&editKitchen=1`.
Drag a station or fixture in the 3D shift view. The equipment menu also
selects items under the cabinets. Arrow keys move the selection 10 mm.
Shift plus an arrow moves it 100 mm. The customer counter stays fixed.

The galley starts with the oven, prep fridge, portion bench and ice machine
along the left wall. The rack stays at the rear. The sink, dishwasher,
milk fridge and coffee bench face them across the aisle. Saved positions
in the browser override the defaults. The preview stores the two
sinks, ice machine, dishwasher and milk fridge separately in this browser.
The 600 × 650 mm milk fridge carries a stainless worktop and a Maruzen
MIH-02C induction hob. They move together. The hob is a visual model.
Changes to those fixtures apply only to the local layout preview.
MuJoCo checks rectangular floor envelopes and the space in front of each
unit up to 2 m. It reserves space for the side entrance and WC approach.
The dishwasher measures 600 × 650 mm in this model. The translucent panel
shows the estimated 550 mm door projection. These static checks exclude
people, overhead obstacles, utilities, door motion and robot paths.

### Fujii Bldg 102

The 27.84 m² listing plan places the outward-opening entrance beside the
tiled pier. The site visit confirmed that the wall beside the exterior
stairs has no door. The front entrance is the only exterior door.
Both views show the entrance and the restroom door. The entrance leaf
turns 90° outward. Its 0.74 m width, the wall lengths and the
2.65 m ceiling are estimates. Full-height mode adds the exterior stairs,
the upper façade and a ceiling that shades the room. The cutaway omits them.
The second-floor window band has two front panes, one angled corner pane
and two side panes. The first turn is approximately 36° in plan. The
ground-floor drawing gives no angle for the upper floors.
The stairs, curved landings, upper windows, neighbouring buildings and
utility lines are visual estimates from street photos. They remain outside
the shop layout and do not define collision geometry.
In full-height mode, Three.js captures the modelled street once when it
builds the room. Window reflections use that capture and the current camera
angle. The sky, stains and shade under the entrance canopy are illustrative.
The recessed porch extends an estimated 1.4 m from the shop door to the step.
The separate door and vent in the alcove remain clear. A navy noren hangs
over the entry. The tiled pier carries a menu and a round pie sign.
The corner window has clear glass, inset lights at the head and sill, and
illuminated Kiji lettering above it. The planter follows the corner beside the door. The camera fits the workcell
without the street or sky. The equipment views use directional steel reflections.
The scene does not predict daylight at a particular time.

The [local Fujii preview](../../../../scripts/fujii/layout-d/README.md) preserves
the Layout D entrance and a separate sunken kitchen study. The latter assumes
a recess 1.65 m wide with a 27 cm drop. These are photo estimates.
The saved A–F variant keeps the recess, moves the counter 5 cm toward the kitchen
and seats ten at five tables. The lowered FR10 has static reach views and an
80-second transfer replay. The same flat parallel jaws engage matching flared
pockets on the tray and the shortened oven lever. Tray grip and Door grip
pause at contact. The separate lift study compares other pad and tab shapes. The arm carries six
pies from the prep bench to the oven and cooling rack. The replay assumes
a secure grip and compresses the bake to three seconds. The preview also
compares two raised floor layouts and simulates tray transfers in Layout D.
These studies do not change the production shift.

The [shared gantry](../../../../scripts/bakery-robots/gantry/README.md) supplies
the A–F transfer, arm solver, gripper, equipment tabs and separate lift trials.
The [Fujii profile](../../../../scripts/fujii/layout-d/cell.mjs) supplies
the rail and targets. The same transfer runs without a room or browser.
It checks geometric reach and rail travel. The two-arm oven study uses
separate fixed bases and different tools.

Layout D is the default Fujii shift. Fujii stores its interior separately.
The default uses warm white plaster, navy panels and white terrazzo.
The rear walls reach 2.40 m in the smart cutaway. The street tiles stay white.
The listing shows only the restroom basin. The two kitchen sinks have
proposed positions. Each moves and rotates independently. The shelf and spray
move with the double sink. Its position sets the wash route and water reach
estimate. The restroom basin stays fixed. Three Hoshizaki RT-120SNJ
models fit under the prep bench, oven and coffee bar. The sliding fronts,
oven deck and compact rack are design proposals. The oven faces the sinks
and sits 170 mm left of centre with a tray rack to its right. The interior
menu adjusts the oven from 170 mm left to 200 mm right. The rack fits only
at offsets of at least 160 mm. A separate cooling rack stands beside the
350 × 300 mm hand basin. The mixer and hob share a 690 mm bench. A shelf
holds the scale above the 1210 × 648 mm stainless dough surface.
The exterior table has two empty chairs. It is optional visual context
and does not add seats to the shift. The outdoor area is unverified.
The first section starts flush at the entrance. Its pastry display widens to
390 mm toward the cake case. The kitchen face stays parallel to the oven wall.
The checkout and drinks counter share a 600 mm deep glass top. The drinks
counter meets the right wall at 90°. Frameless glass reaches
the ceiling above the stepped navy tiles.
The straight counter runs have rounded joins at the checkout.
The glass display extends 460 mm into the drinks station under the cups.
The burgundy banquette runs 3.27 m from the coffee counter along the angled
window. Three guests sit at 1.09 m centres with 550 × 480 mm pedestal
tables. The seat height is 474 mm and the table height is 730 mm.
These are proposed furniture dimensions. On first use the fitted layout replaces saved
positions for the former Fujii shift furniture. Other rooms keep their edits.

### Three views of one run

| View     | What it shows                                                                                                                                                                                                                     | Where                                                       |
| -------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------- |
| Workflow | The steps with their state, assignment and current wait. A step selects its task                                                                                                                                                  | `docks/` (shift), `production-workspace.tsx`                |
| Timeline | Shift: tabs Batches, Workers and Equipment (one lane for each of the five stations), and a customer-order track. Production: batches, workers, one lane for each workcell, the transfer buffer, native holds and unresolved waits | `docks/playback.tsx`, `equipment-lanes.tsx`, `timeline.tsx` |
| Bakery   | The Three.js scene: stations, oven doors, batch and worker markers, and the recorded robot cell                                                                                                                                   | `scene.ts`, `spatial/`                                      |

- One selection serves all views and the inspector. Its kinds are `batch`, `station`,
  `task` and `resource` (`simulator/selection.ts`). A workcell selection is a `task` or a
  `resource` of the cell. A shared oven cycle is not a selection kind; the oven lane
  names the cycle of each interval.
- One playback owner drives all views (`simulator/playback-state.ts`,
  `playback-controller.ts`, `simulator-playback.ts`). The controls are Play, Pause,
  Next event, Restart, Speed and a seek scrubber. A workflow plays at 30× or 120×
  (default 120×). A recording plays at 0.25×, 0.5×, 1× or 2×, and a workcell
  recording also at 30× and 120×. Each source keeps a paused bookmark.
- A playback update changes only the time and the playback state (`frameUpdated` in
  `route.tsx`). It settles no task and dispatches no work.
- If the scene does not load, the page says "3D unavailable" and the workflow, the
  timeline and the inspector stay usable. The scene follows `prefers-reduced-motion`.
  The camera control is one bar at the foot of the scene: "Whole floor", "Top view",
  a button for each of the batter, oven and packing stations, the label detail, and
  the tools of the room.
- Each station, batch and worker has a one-line label above it (`scene-labels.ts`). Every
  label is an ink chip: black on the light theme and white on the dark theme. A click on
  a label selects its object without opening the Details panel. The selected label gets
  a ring in the selection colour and grows in about 220 ms to show its details: a station shows
  what it holds and its queue, a batch shows its step, its sub-step, its size and its due
  time, and a worker shows its task or "Free". The labels of related objects, such as
  the station of the selected batch, get a thinner ring in the selection colour. The selection
  colour is the theme accent (`--spatial-selected`) in the labels, the floor plan and
  the 3D outline. The label mode **All** opens every label.
- The shift workspace opens one dock at a time: `workflow`, `inputs`, `inspector`,
  `timeline`, `scenarios`, `comparison` or `floorPlan`. Below 760 px a dock is a bottom
  sheet. The production workspace has the panels `workflow`, `author`, `details` and
  `files`, and its timeline opens beside a panel.

### The shift and its inputs

- The financier procedure has seven operations on five stations (`financierOperations`
  in `packages/bakery-model/src/bakery.ts`): stage, portion, bake, cool, demould,
  finishCooling and pack. Stage, portion, demould and pack need a baker.
- The defaults and bounds are in `fields` of the same file:

| Input                                                    | Default                   | Bounds                                    |
| -------------------------------------------------------- | ------------------------- | ----------------------------------------- |
| Workers, batches                                         | 2, 3                      | 1–3, 1–6                                  |
| Trays per batch, pieces per tray                         | 2, 24                     | 1–4, 1–96                                 |
| Oven trays, rack trays                                   | 4, 8                      | 1–6, 1–16                                 |
| Stage, portion, bake, cool, demould, finishCooling, pack | 2, 6, 16, 5, 3, 20, 8 min | 1–60 min each                             |
| Oven load, unload                                        | 60 s each                 | 1–300 s                                   |
| Loading window                                           | 2 min                     | 0–30 min                                  |
| Shift length                                             | 120 min                   | 30–720 min                                |
| Oven outage                                              | 10–30 min                 | Inside the shift, the end after the start |

- Each whole batch must fit in both the oven and the cooling rack. If trays per batch is
  more than the oven trays or the rack trays, the inputs are invalid.
- The presets are **Normal morning**, **One worker** and **Oven breakdown**
  (`DemoPreset` in `simulator/demo.ts`). The **Compare** dock replays the normal shift or
  compares the oven outage. It shows the finish time, late and unfinished batches, order
  fulfilment, the peak wait at the café bar and a table for each batch. A person can pin
  a baseline.
- The café order demand has the rush presets `quiet`, `normal` and `weekend-rush`. On
  the order track a person drags, adds and removes customer orders, and imports or
  exports them as JSON. The custom orders stay in browser `localStorage`
  (`pantry.kitchen.vitrineCustomOrders.v1`).
- The **Scenarios** dock also takes a measured-shift JSON file
  (`docks/measured-shift-import.tsx`). It previews the observed durations. For the
  built-in sample shift only, it stages rounded values in the input draft. An incomplete
  file changes nothing.
- The page labels timings as assumptions, for example "Assumed production timings;
  calibrate with a measured shift." (`production-session.ts`).

### The scheduler

The shift runs on the production engine of KIT-03 (`recipes/bakery/floor-run.ts` in
`packages/production-simulation/src/`). `schedule.ts` in the same folder is a second
planner with the same rules. Only the production and rehearsal workspaces run it, because
the engine has no form for their trays: several trays for one robot cell, successors,
injected faults and the rehearsal procedure. Both are TypeScript with no React, Three.js
or wall clock. The café order demand is a store of the page (`vitrine-demand-store.ts`),
and a stock query takes it as a parameter.

1. Time is whole seconds from the shift start. Intervals are half-open.
2. At each event time the loop settles running tasks and pickups, applies assumed
   recoveries, moves the oven on, checks for an end, dispatches work and then starts an
   oven cycle.
3. Eligible work goes in order of deadline, release time and batch id. By default batch
   _n_ releases at 120·_n_ s and has the deadline 2700 + 1200·_n_ s.
4. A task starts only when all its resources are free, and it reserves them together.
5. The oven gathers whole batches into one cycle. The loading window opens at the first
   load. The oven is full at floor(oven trays / trays per batch) batches. The cycle
   starts when the oven is full, when the window closes or when no batch is still
   upstream. No cycle starts during an oven outage. All members unload before a new
   cycle. The rack holds batches up
   to its tray capacity; another station holds one batch.
6. An outage stops new work on its resource. A bake that runs continues.
7. A run ends `complete`, `horizon` (unfinished work at the shift end) or `blocked` (no
   future event can start the unfinished work). The last two list the unfinished batches.

A task is `queued`, `running`, `completed`, `recovery-required` or `failed`
(`TaskSnapshot`). Its evidence names the source: `assumed-simulation`, `native-recording`
or `injected-failure`. The scheduler has no physical source.

### Workcells, native evidence and the human transfer

- Each robot resource is an explicit instance with capacity 1
  (`recipes/bakery/workcell-instances.ts`): for cell 1 `fr10-1`, `clamp-1`,
  `cold-tray-1`, `source-table-1`, `rack-slot-1`, `maruzen-shelf-3` and `cold-cell-1`.
  Cell 2 has its own set. A tray chain reserves the arm, the tool, the tray, the source,
  the destination and the cell from staging to clearance. The two cells share no
  instance, so they run at the same time.
- A cell takes one robot model. A native operation with no compatible cell is refused. A
  continuation stays in its predecessor's cell. Staging takes 30 s, clearance 15 s.
- A native attempt is pinned to the workflow fingerprint and the operation
  (`attemptId` in `production-workcells.ts`). The scheduler holds the resources at
  `awaiting-evidence` until a recording arrives. The recording must match the request
  exactly. The same recording again is a duplicate with no effect. A different recording
  for a settled attempt is refused.
- A native failure or runner error is `recovery-required`, and all its resources stay
  held. Dependent work does not start. Only an explicit assumed recovery releases the
  holds; a failed prerequisite still blocks its dependants.
- The human transfer (`HUMAN_CELL_TRANSFER` in `human-cell-transfer.ts`) carries one
  tray from `rack-slot-1` through the one-slot `cold-transfer-buffer` to
  `source-table-2`: pickup 10 s, carry 20 s, placement 10 s, all assumed. An
  interrupted transfer keeps its baker, its reservations and the buffer held until an
  assumed recovery. No MuJoCo state crosses between the two cell models.
- MuJoCo runs as WebAssembly in one Web Worker of the page
  (`production-run/engine-jobs.ts`). Jobs run one at a time, at most 2000 steps for each
  call and 125 s of wall time for each job (`STEPS_PER_CALL`, `ENGINE_LIMIT_MS`).
  `BrowserProductionRun` (`browser-production-run.ts`) starts no second run while one
  runs. The scheduler models overlap in logical time.

### Faults and authoring

- `RunFaults` (`recipes/bakery/run-faults.ts`) holds at most one outage, one injected
  failure and one assumed recovery. An outage names a baker or a workcell resource. A
  failure names a stage, clear or transfer task, at most 600 s after its start
  (`MAX_FAILURE_AFTER_SECONDS`). A recovery takes at most 3600 s
  (`MAX_RECOVERY_SECONDS`). Native failures come only from recordings.
- In the production and rehearsal workspaces a person edits tray assignments, the baker,
  prerequisites, earliest starts and manual tasks (at most 60, `MAX_MANUAL_TASKS`). An
  earliest start is before the shift end, and never later than 720 min
  (`MAX_WORKCELL_DISPATCH_SECONDS`). The candidate compiles and previews
  before **Apply**. Apply makes a new run from the shift start; it keeps the previous run
  as the baseline. A cyclic or unsupported graph does not apply.
- A native task after a task with no recording is `blocked`, and its timing stays
  unknown (`workcellTasks` in `workcell-attempt.ts`).
- A card move changes only presentation, not dispatch or the fingerprint.
- The **Rack placement experiment** (`rack-layout-editor.tsx`, `rack-layout.ts`) moves
  the cell-1 rack by X and Y offsets of at most ±600 mm. A solid overlap with the table
  or the robot base blocks Apply. Apply changes the native request layout and clears the
  results of that tray.
- The floor-plan tools move and turn equipment and open or close doors. The plan stays in
  browser storage (`pantry:floor-plan-workspace:v1`, and one key for each Organisation).
- The edit history (Undo, Redo) of the floor plan and the order demand belongs to one
  Organisation. When the page opens for another Organisation, the history is empty.

### Shared scenarios and saved runs

- An admin creates the financier sample (`FINANCIER_SAMPLE_ID`,
  `financier-finishing-cooling-sample`) through entity-plane commands. Repeated setup
  replays the same command ids, so it makes no copies.
- An admin edits one operation duration at a time with the loaded snapshot and the
  operation revision. A stale revision is refused, and the draft stays.
- A **scenario copy** is immutable. It holds the shift inputs, a required timing note and
  the source fingerprint. A **production scenario** also holds the variant, the
  assignments, the manual tasks, the dependencies, the canvas positions and the route.
  The route `cold-racking` has tray assignments on the cold cells. The route `oven-rack`
  has a one-slot oven fixture (`PersistentOvenCell`), an `executionBundleId` and no
  assignments (the id records the build that authored the route; a route of another
  build runs on the present engine, which defines its cell again); it compares its settings with the procedure at 1 oven tray. The Portal
  reads both through the commerce graph route. The scenario picker reads 25 copies at a
  time.
- A scenario loads only when its fingerprint matches the live procedure. Otherwise it is
  `bakery_scenario_stale`, and the page keeps the current run. There is no historical
  replay and no "use latest" fallback.
- A **saved run** is an immutable snapshot in R2. Its id is the SHA-256 of its content.
  It holds the exact requests and the accepted evidence. A reopened run replaces the
  current setup and its accepted results only after the person selects **Use saved
  production run**. A save of a known id returns the stored summary.
- A saved production run names the engine build that made it, and it does not need
  that build. The Portal runs one engine: the build that it pins. **Continue saved
  run** restores the checkpoints of a save of that build. For a save of another build,
  the engine runs the inputs of the save again: its scenario, its cells and each
  command that the engine admitted, to the place where the save stopped. The page says
  so before the run ("An earlier engine made this save…"). After the run it says that
  each task has the times of the saved recording, or it names the first task that
  differs and the count of saved commands that did not apply. The 3D recording of such
  a save shows the new run, not the saved one.
- A run with native artifacts is staged first, private to the admin who uploads it.
  Publication needs each staged artifact. The stage and the publication read the
  stored artifacts with one R2 listing of the run's artifact folder. The server reads
  no engine file. The publication copies each artifact to the published run and then
  removes the staged objects. The owner chose this copy on 9 December 2026, with no
  store by digest and no D1 row: the largest measured save was about 86 MB. Look at
  this choice again when a save is above 100 MB.
- Local files: a production file is `bakery-production-workcells` version 9 on export,
  and an import accepts versions 7, 8 and 9. A rehearsal file is `bakery-rehearsal-run`
  version 4. A file is validated at one boundary and rebuilt through the compiler, so
  stored outcome fields cannot fake a completion.

### Sous Chef on the page

- A Portal turn of an owner or an admin gets 38 page commands, one `bakery_surface_*`
  tool for each (`SURFACE_TOOL_LIST`). FND-09 owns the protocol, and FND-05 owns the
  browser context and the `prepare_context` reveal.

| Group             | Tools (each with the prefix `bakery_surface_`)                                                                                                |
| ----------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| Read              | `inspect`, `read_draft`, `query_tasks`, `inspect_scenario_save`, `inspect_run_save`, `list_saved_runs`                                        |
| View and playback | `control_workspace_view`, `show_production_panel`, `control_baseline`, `control_playback`, `set_view`, `select`, `compare_shift`              |
| Simulation        | `prepare_workcell`, `simulate_workcell`, `stop_simulation`, `accept_candidate`, `discard_candidate`, `run_shift`, `start_production`          |
| Authoring         | `edit_rehearsal`, `edit_production`, `preview_production`, `apply_production`, `prepare_production_control`, `prepare_edit`, `prepare_layout` |
| Floor plan        | `rotate_equipment`, `move_equipment`, `toggle_opening`, `select_floor_plan`, `set_equipment_angle`, `configure_interior`, `reset_floor_plan`  |
| Files and saves   | `file`, `prepare_run_open`, `prepare_run_save`, `prepare_scenario_save`                                                                       |

- A command changes the page as the person's own clicks do. It saves nothing. A
  destructive rehearsal change, a production replacement, a layout proposal, a
  production control and a reviewed edit become a proposal. The person applies it on the
  page (`apply_reviewed_edit` is not a tool command).
- `prepare_run_save` and `prepare_scenario_save` only prepare. The page shows "Review
  shared run save" or "Review and save this scenario" with **Confirm save**. The person
  then sends the normal admin save with `agentEffectId`. Opening a saved run waits for
  **Use saved production run**.
- `bakery_saved_run_read` (`agent-tools/kitchen/saved-runs.ts`) reads saved runs with no
  page: the newest, one exact id, or a list of 8.
- The page refuses a command for an older surface session or epoch, or for a changed
  recording candidate (`stale_surface`). It refuses a command for a changed draft
  (`stale_draft`).

### The shared canvas of a saved appliance run

The `workflow_canvas` room (FND-10) holds the card positions of one saved run of kind
`appliance`. Its document id is `run:<snapshot SHA-256>` (`bakery-canvas-source.ts`).

- The source check reads the run from R2, checks its hash and builds the cards
  (`actors/workflow-canvas-source.ts`). The document holds at most 128 operation ids with
  positions inside `CANVAS_BOUNDS` (x 10–570, y 10–250).
- Members read the canvas and its `workspace_canvas` chat (FND-03). An operator moves and
  undoes, and continues the chat. The agent uses `workflow_canvas_read` and
  `move_object`. A move checks the turn label against each role that reads the room.

### What an agent reads

An agent and the page route of a read use the reads of FND-12 in
`areas/kitchen/server/reads/`. A viewer may use each one. They write nothing.

| Read                          | What it gives                                                                                                                                        |
| ----------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| `recipe_steps.read`           | The published steps of one recipe: the time, the earlier steps, the workers and the equipment of each one (80 steps at most)                         |
| `recipe_proposal.read`        | One proposed change of a recipe: the reason, what it adds, changes and removes, and the steps after it. Only the person who asked for it can read it |
| `kitchen_scenarios.read`      | The saved scenarios, the newest first (40 at most)                                                                                                   |
| `kitchen_scenario.read`       | One scenario: staff, products, batches and the last 12 versions, without the single steps                                                            |
| `kitchen_scenario_costs.read` | What one scenario would cost: staff, energy, waste and lost sales, and if the prices are the prices of the shop                                      |
| `physics_jobs.read`           | The 20 newest server jobs of the robot physics and their states                                                                                      |
| `physics_recording.read`      | The robot cells and the files of one job: the kind, the size and the digest, not the content                                                         |

- `recipe_workflow_read` gives the list of recipes, the last run and the digest for a
  change. `kitchen_floor_layout_read` gives the floors. The reads above do not repeat them.
- A proposal of another person answers `missing`, as an id that does not exist.
- `kitchen_scenario_costs.read` runs the simulator. If the commerce of the shop does not
  answer, it answers `unavailable`. A shop with no commerce gets the default prices, and
  the read says so (`prices: none`).
- A job with no stored chunk for a lease reads as `expired`. The read does not write that
  end: the next submit or the page writes it.

### The saved records of the Simulator

A floor layout, a scenario with its versions, and the link of a product to its recipe
workflow are records that each member reads. Each change of one is an operation (FND-12)
in `areas/kitchen/server/operations/simulator-records.ts` and `product-workflows.ts`: the
docks of the Simulator send it with `requestOperation`, and the agent has it as a tool.
A person without the role is refused by the gate (`organisation_role_insufficient`, 404).

| Operation                         | Capability                      | Lowest role | Level | What it does                                                |
| --------------------------------- | ------------------------------- | ----------- | ----: | ----------------------------------------------------------- |
| `kitchen_floor_layout.save`       | `kitchen.scenario.edit`         | Operator    |     2 | Saves a floor layout document as a new revision             |
| `kitchen_floor_layout.delete`     | `kitchen.scenario.edit`         | Operator    |     2 | Deletes a layout that no saved scenario uses                |
| `kitchen_scenario.save`           | `kitchen.scenario.edit`         | Admin       |     2 | Checks that the shift can run, and saves a new version      |
| `kitchen_scenario.delete`         | `kitchen.scenario.edit`         | Admin       |     2 | Deletes a scenario with each of its versions                |
| `kitchen_scenario.restore`        | `kitchen.scenario.edit`         | Admin       |     1 | Makes the content of an older version the newest version    |
| `kitchen_product_workflow.bind`   | `kitchen.product_workflow.edit` | Admin       |     2 | Links a product at a location to an applied recipe workflow |
| `kitchen_product_workflow.unbind` | `kitchen.product_workflow.edit` | Admin       |     2 | Removes that link                                           |

- **The revision.** A dock gives the revision that it read, and 0 for a record that is
  new, so a second person who changed the record gets `…_stale` (409). The agent gives
  null: the server takes the record of now. The card shows the values of now, and a
  change before the answer gives the person a new card.
- **A save of the same document writes nothing.** The store compares the digest: no
  revision is new, and the answer says `changed: false`. So does a link that stands. A
  delete of a record that is gone answers `deleted: false`.
- **A restore has an undo.** Each version stays, so the restore of the version of before
  gives its content back. A restore runs with no card. Each other step waits for the
  person who asked: the answer of an operation holds no text, so it cannot hold the
  document or the title of before.
- **The cards.** A save names the title before and after, the size of the room and the
  count of the equipment, or the staff and the products of a scenario. A link names the
  product and the recipe. Each name is text of a person: it is the value of its line,
  and never its label.
- **A refusal** has the sentence of the store in its detail, such as the step that the
  shift cannot run or the scenarios that use a layout. The dock shows that sentence in
  the person's language.
- **Not operations.** A run from sales data, a sweep and a cost projection keep nothing:
  they stay routes and read tools. A run from sales data uses the observed sales. The
  estimate of the pieces lost after a sell-out (KIT-05) is a switch that is off by
  default. If it adds pieces, the run is marked `assumed`. A product with no linked workflow
  stays in the result with its units (`unmodelledSkus`). A stored scenario holds no
  buyer data and no order id. The import of a legacy scenario stays a route of the
  page. A saved run of the workspace, the physics summaries and the findings of a
  browser run are results that the browser computed: the page sends them, and no agent
  gives them. A change of a recipe workflow stays a proposal that an owner or an admin
  reviews as a graph on the canvas, with the digests of its document (KIT-03).

## Contracts

- **Portal feature:** `areas/kitchen/ui/features/workflow-simulator/` (route, views,
  docks, `spatial/`), with the page bridge `bakery-surface.ts`. The shared Portal file
  is `features/bakery-surface-effect-bridge.tsx`. `bakery-surface-registry.ts`,
  `bakery-browser-context.ts` and `bakery-workspace-reveal.tsx` are in
  `areas/kitchen/contract/ui/features/`. The Portal chat reads the effect records
  through the port `bakerySurfaceReads` of the Kitchen contract.
- **Scheduler and run model:** `packages/production-simulation/src/recipes/bakery/`
  (`schedule.ts`, `production-workcells.ts`, `workcell-attempt.ts`,
  `workcell-instances.ts`, `workcell-input.ts`, `human-cell-transfer.ts`,
  `run-faults.ts`) and `src/simulator/` (`selection.ts`, `playback-state.ts`,
  `demo.ts`, `production-execution.ts`).
- **Model contracts** in `packages/bakery-model/src/`: `bakery.ts` (settings,
  `bakeryFingerprint`), `bakery-procedure.ts` (the procedure reader),
  `bakery-scenario.ts`, `bakery-production-scenario.ts`, `bakery-run-snapshot.ts`,
  `bakery-surface.ts`, `bakery-surface-view.ts`, `bakery-playback.ts`,
  `bakery-persistent-surface.ts`, `bakery-agent-scenario-save.ts` and
  `bakery-canvas-source.ts`. The canvas document is `packages/workflow-canvas-crdt`
  (`workflow_canvas_crdt.v1`, protocol `workflow_canvas_sync.v2`).
- **Entity plane** (COM-01, COM-02), written by `areas/kitchen/server/bakery/`:
  the types `bakery_procedure`, `bakery_operation` (`operation`, `minutes`),
  `bakery_equipment` (`station`, `capacity_trays`), `bakery_scenario` (type revisions 1
  and 2), `bakery_production_scenario` (1 to 5) and `bakery_production_task` (1 and 2).
  The relationships are `bakery_procedure_operation`, `bakery_operation_equipment`,
  `bakery_operation_next`, `bakery_scenario_procedure`, `bakery_production_procedure`
  and `bakery_production_task_member`. A production scenario keeps the dependencies of
  its tasks in its `task_dependencies` attribute.
- **Procedure reader:** two graph reads at depth 1 with a limit of 100. It needs seven
  operations and five equipment records, and it refuses a cursor, a full page or a
  changed merchant revision between the reads. An oven takes up to `ovenTrays` (6) trays,
  a cooling rack up to `rackTrays` (16), and another station up to `traysPerBatch` (4):
  the largest value of the setting that the capacity becomes.
- **Fingerprint:** `bakeryProcedureKey` covers the type, id and revision of each
  procedure, operation and equipment entity and each relationship, apart from
  `bakery_scenario_procedure`. The procedure reader also drops
  `bakery_production_procedure` before the key. So a scenario save, a production
  scenario save or another copy does not stale a copy.
- **R2** (binding `ARCHIVE`): `bakery-runs/<org>/<sha>` for saved runs,
  `bakery-run-prepared/<org>/<user>/<id>` for staged runs and
  `bakery-run-artifacts/<org>/<user>/<id>/<digest>` for staged artifacts and
  `bakery-run-published/<org>/<sha>/<digest>` for the artifacts of a published run. A
  write uses `etagDoesNotMatch: "*"`.
- **Snapshot kinds** (`bakery-run-snapshot.ts`): `saved` (stored as
  `persistent-production`), `linea-rehearsal`, `eagle-rehearsal`, `bakery-appliance-run`,
  `bakery-orchestration-run` v1–4, `bakery-workcell-experiment` v1–3,
  `bakery-rehearsal-run` v1–4 and `bakery-production-workcells` v3–9. A name has 1 to
  80 characters. A snapshot is at most 16 MiB + 65 KiB (`MAX_RUN_SNAPSHOT_BYTES`). A run
  has at most 512 artifacts of 16 MiB each (`MAX_ARTIFACTS`, `MAX_ARTIFACT_BYTES` in
  `packages/production-simulation/src/saved-run.ts`).
- **Regional D1** (`migrations-regional/0001_current_schema.sql`):
  `bakery_surface_effect_delivery` (`dispatching`, `settled`, `indeterminate`),
  `bakery_surface_timeline_event` (`started`, `settled`, `indeterminate`),
  `bakery_agent_run_save` and `bakery_agent_scenario_save` (`approved`, then `saved`).
  The daily pass of the Organisation deletes an effect 30 days after its last change,
  with its timeline events, unless a save row names it
  (`data/bakery-surface-retention.ts`).
- **Actor SQLite:** the Session keeps each page effect in `actor_outbox`
  (`actors/bakery-surface-effect.ts`). Recovery quarantines an effect that it cannot
  read or repair. A quarantined effect whose page delivery still waits as `dispatching`
  ends as `indeterminate`, with its timeline event. The Organisation Actor keeps the canvas in
  `workflow_canvas`, `workflow_canvas_operation`, `workflow_canvas_request` and
  `workflow_canvas_human_change` (`actors/workflow-canvas.ts`).

Routes under `/v1/control/organisations/:id`. A mutation checks the Origin and the CSRF
token:

| Route                                                                                   | Role     | Purpose                                        |
| --------------------------------------------------------------------------------------- | -------- | ---------------------------------------------- |
| `POST /commerce/bakery/sample`                                                          | Admin    | Create the financier sample                    |
| `POST /commerce/bakery/operation`                                                       | Admin    | Change one operation duration (1–60 min)       |
| `POST /commerce/bakery/scenario`, `POST /commerce/bakery/production-scenario`           | Admin    | Save a scenario copy; may name `agentEffectId` |
| `GET /bakery/runs`, `GET /bakery/runs/:sha`                                             | Viewer   | List (25 a page) and read saved runs           |
| `POST /bakery/runs`                                                                     | Admin    | Save or publish a run                          |
| `POST`, `GET /bakery/runs/prepared/:id`; `POST`, `GET …/prepared/:id/artifacts/:digest` | Admin    | Stage a run and its artifacts                  |
| `GET /bakery/runs/:id/artifacts/:digest`                                                | Viewer   | Read a published artifact                      |
| `GET /collaboration/workflow-canvas/:docId`, `…/socket`, `GET`, `POST …/chat`           | Viewer   | Canvas snapshot, socket and chat               |
| `POST …/workflow-canvas/:docId/move`, `…/undo`, `…/chat/continue`                       | Operator | Move, undo, continue the chat                  |

The page effect routes `GET /chat/surface-effects` and `POST
/chat/surface-effects/:effectId/receipt` belong to FND-05 and FND-09. The agent tools are
in `areas/kitchen/server/agent-tools/bakery/` (`surface.ts`, `handlers.ts`,
`page-effects.ts`) and `agent-tools/kitchen/` (`saved-runs.ts`, `workflow-canvas.ts`).
The capabilities are `workspace.query` (`bakery_saved_run_read`),
`commerce.entity_plane.context` (`workflow_canvas_read`) and
`commerce.workflow_canvas.move` (`move_object`). The page commands use the `surface`
selection and no capability.

## Rules and limits

| Action                                                                      | Viewer           | Operator         | Admin and owner | Agent                                          |
| --------------------------------------------------------------------------- | ---------------- | ---------------- | --------------- | ---------------------------------------------- |
| Open the page, run and compare a shift, play                                | Yes              | Yes              | Yes             | Page commands of an owner or an admin          |
| List and read saved runs and artifacts                                      | Yes              | Yes              | Yes             | `bakery_saved_run_read` with `workspace.query` |
| Create the sample, change a duration                                        | No               | No               | Yes             | No                                             |
| Save a scenario or a run, stage artifacts                                   | No               | No               | Yes             | Prepares only; the person confirms             |
| Read the canvas and its chat                                                | Yes              | Yes              | Yes             | `workflow_canvas_read`                         |
| Move a card, undo, continue the canvas chat                                 | No               | Yes              | Yes             | `move_object`, inside the label rule           |
| Apply an agent proposal on the page (edit, replacement, production control) | No page commands | No page commands | Yes             | Proposal only                                  |
| Dispatch a physical device                                                  | No               | No               | No              | No                                             |

| Time limit                                     | Value                           | Constant                                                                                         |
| ---------------------------------------------- | ------------------------------- | ------------------------------------------------------------------------------------------------ |
| Agent save proposal before the person confirms | 15 min                          | `AGENT_SAVE_PROPOSAL_TTL_MS` (`agent-run-save.ts`), `PROPOSAL_TTL_MS` (`agent-scenario-save.ts`) |
| Page effect deadline; simulation effect        | 20 s; 150 s                     | `SURFACE_EFFECT_TTL_MS`, `SURFACE_SIMULATION_TTL_MS`                                             |
| Repair retries of an effect, then quarantine   | 12, back-off up to 15 min       | `SURFACE_EFFECT_REPAIR_ATTEMPTS`, `SURFACE_EFFECT_MAX_BACKOFF_MS`                                |
| Browser engine job                             | 125 s, 2000 steps for each call | `ENGINE_LIMIT_MS`, `STEPS_PER_CALL`                                                              |

- **Retention.** Saved runs and their published artifacts have no time limit. R2 removes
  a staged run and its staged artifacts 7 days after the upload, with the lifecycle
  rules `refactor-18-d4-prepared` and `refactor-18-d4-artifacts` of the bucket
  `pantry-archive-apac`. The rules are settings of the bucket, not code: a new archive
  bucket needs them. The Organisation purge erases the four D1 tables
  (`areas/kitchen/server/data/purge-entries.ts`) and the R2 objects of the four
  prefixes (`foundation/tenancy/data/purge-catalogue.ts`).
  An unsaved draft stays in page memory only.
- **Information flow.** A saved-run read and a canvas read enter the turn under the
  `saved_bakery_run` label, which all four roles read. A canvas move passes the exit
  check of FND-07. A page command receipt carries no source label. A shared chat carries
  no Kitchen page, and a canvas chat prompt has no page (FND-09). File bytes stay in the
  browser, and the Kitchen state is at most 16 KiB.
- **No commerce or device effect.** The page calls only the bakery routes above and the
  page effect routes. None of them writes `production_batch`, stock, orders, Cases or
  task receipts. An imported recording is unauthenticated
  simulation evidence and grants no robot authority.
- **Out of scope:** mobile carriers, navigation and collision avoidance; a mixed-recipe
  oven; mid-run edits and branches; an optimizing solver; multi-site scheduling; CAD
  import; food safety, shelf life or doneness from simulation output.
- **KIT-02** owns the physics: MuJoCo cells, the native runner, recordings, checkpoints
  and the equipment models. This spec owns how the run uses their evidence.
- **KIT-03** owns the recipe workflows in `features/production-run/` (latte,
  the three financier stages and the café shift) and the
  `workflow_draft` room. They run on the production engine, as the floor shift does,
  and not on `schedule.ts`.
- **Plan 24** owns physical bake runs, the Bakes page with its hand bakes, `BakeRunActor`,
  dispatch and receipts. PRT-01 gives the views of that page. The Three.js bakery does not show a physical run. **DEV-01** owns devices.
- **FND-09** owns the tool catalogue and the page effect protocol. **FND-05** owns the
  browser context and the reveal. **FND-10** owns rooms. **FND-07** owns labels.
  **COM-01** and **COM-02** own the entity plane.

## Open work

- The Portal has no client of the `workflow_canvas` room. Only the server side and the
  E2E journeys use it. A canvas for a procedure source is not built: the code accepts
  only `run:` identities.
- Calibration is open: no real shift, observed bake or transfer trial has arrived. The
  labels "Simulation · Assumed timings" and "Recorded simulation · Uncalibrated" are not
  built; the page uses the shorter texts above.
- One spatial view of both cells and the buffer, parallel browser workers, other handoff
  routes, new manipulation skills and automatic recovery planning are not built.
- Chat parity is partial: the recording view has no chat file import or export, and no
  page command opens a saved scenario. The full signed-in release journey (setup,
  simulate, accept, save, reopen, Stop, revoked access) has not run on both model routes.
- Two-member editing of a scenario and the cross-member walkthrough are deferred. A
  standalone shift-scenario JSON file is not built. Old scenarios do not replay against
  an older procedure revision.
- Only the Organisation purge deletes a saved run and its published artifacts.

## Sources

- Plan 42,
  Plan 42E and
  Plan 42F. Where they differ from the code,
  this spec follows the code. Background: Plan 24 (removed while shop hardware is deferred).
- Evidence in the archive: the
  [status ledger](https://github.com/seams-tech/pantry-history/blob/2cf5676a714978ce2887a78523b1b0f6c87a53a8/docs/evidence/plan-42-release-readiness.md),
  [integrated acceptance](https://github.com/seams-tech/pantry-history/blob/2cf5676a714978ce2887a78523b1b0f6c87a53a8/docs/evidence/plan-42-integrated-acceptance.md),
  [browser acceptance](https://github.com/seams-tech/pantry-history/blob/2cf5676a714978ce2887a78523b1b0f6c87a53a8/docs/evidence/plan-42-browser-acceptance.md),
  [shared saves](https://github.com/seams-tech/pantry-history/blob/2cf5676a714978ce2887a78523b1b0f6c87a53a8/docs/evidence/plan-42-shared-production-saves.md),
  [42E playback](https://github.com/seams-tech/pantry-history/blob/2cf5676a714978ce2887a78523b1b0f6c87a53a8/docs/evidence/plan-42E-playback-2026-09-27.md),
  [42E scenario files](https://github.com/seams-tech/pantry-history/blob/2cf5676a714978ce2887a78523b1b0f6c87a53a8/docs/evidence/plan-42E-scenario-files-2026-10-01.md),
  [42F two cells](https://github.com/seams-tech/pantry-history/blob/2cf5676a714978ce2887a78523b1b0f6c87a53a8/docs/evidence/plan-42F-two-cell-scheduling-2026-10-01.md),
  [42F human transfer](https://github.com/seams-tech/pantry-history/blob/2cf5676a714978ce2887a78523b1b0f6c87a53a8/docs/evidence/plan-42F-human-transfer-2026-10-01.md),
  [42E/F closeout](https://github.com/seams-tech/pantry-history/blob/2cf5676a714978ce2887a78523b1b0f6c87a53a8/docs/evidence/plan-42EF-closeout-2026-10-01.md),
  [calibration intake](https://github.com/seams-tech/pantry-history/blob/2cf5676a714978ce2887a78523b1b0f6c87a53a8/docs/evidence/plan-42-physical-calibration.md).
- E2E journeys in `workers/platform/tests/e2e/`: `bakery-runs.test.ts`,
  `bakery-run-artifacts.test.ts`, `bakery-appliance-runs.test.ts`,
  `bakery-agent-canvas.test.ts`, `bakery-procedure-access.test.ts`,
  `bakery-surface-quarantine.test.ts`, `canvas-chat-signals.test.ts` and
  `chat-kitchen-observation.test.ts`.
- Journeys in `scripts/`, indexed in `scripts/production-simulation/journeys.json`. In
  `production-simulation/`: `verify-two-cell-journey.mjs`,
  `verify-two-cell-workspace-browser.js`, `verify-batch-journey.mjs`,
  `verify-recovery-journey.mjs` and `verify-comparison-matches-run.mjs`. In
  `bakery-robots/`: the journeys whose owner in the
  index is Plan 42E or Plan 42F, for example `verify-production-authoring.mjs`,
  `verify-cell-robot-bindings.mjs`, `verify-chat-production-browser.js` and
  `verify-rehearsal-faults-browser.js`.
