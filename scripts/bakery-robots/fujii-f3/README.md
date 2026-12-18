# Fujii 102 · Layout F3

[Gate view](http://127.0.0.1:3212/workflow-preview.html?floorPlan=mukojima-fujii-102&view=Gate) · [Bench view](http://127.0.0.1:3212/workflow-preview.html?floorPlan=mukojima-fujii-102&view=Bench)

Select Prep to put the induction hob and pan on the supported lift-up extension. The 72 mm bevel continues down the navy tiled end support. Select Service to put the hob on the upper shelf and the empty pan on the lower shelf. The fixed worktop is 1620 mm long. With the steel lid closed, the combined worktop is approximately 2360 mm long. The two surfaces meet at 850 mm above the floor with a 1.5 mm joint. The simulated hinge pins sit 14 mm below the surface and move outward as the lid lifts. The Joint view shows the closed seam. This is a concept for a concealed hinge, not a specified hardware product.

In Service mode the top lifts before the 922 mm brick-faced gate swings inward. The opening is approximately 658 mm wide at the support ledge. The gate stays closed in Prep mode. Close the gate to return to Prep. The gate has a recessed warm light at the base and a simulated feed through the lower hinge. The model represents the light visually. It does not specify the electrical installation.

The oven is at the white entrance pier. With the door at 100 degrees the model leaves only 169 mm from the door to the window side. This is a local layout study. It does not validate equipment installation, hardware, loads, access or staff routes.

## Run the local preview

From the repository root, install dependencies with `pnpm install` and fetch the model assets with `node scripts/repo-binaries.mjs fetch`. Run `node scripts/bakery-robots/fujii-f3/serve.mjs`. Set `PORT` to use another port.

The preview uses a Vite plugin to load the TypeScript fragments into the existing simulator. It depends on the source structure of this branch. It leaves the production default unchanged.

Run `node scripts/bakery-robots/fujii-f3/measure.mjs` to check the oven sweep against the saved dimensions and the Maruzen model. The inspection file contains the default placements measured in the preview.

The Join view shows the shared 45-degree edge in plan. The glass, closed gate and bench sit flush at 850 mm. The glass and gate have a 4 mm operating joint. The coffee station and navy brickwork remain at 922 mm.

The straight counter moved 75 mm toward the rear wall. The cream bench extends to its tiled face and the three tables are evenly spaced. The diagonal display is now 467 mm deep and holds two rows on each level. The kitchen side moved 120 mm toward the sink. The light strip continues below the oven and the post next to the gate. The lid has a 72 mm corner cut at 45 degrees. Select Wash to inspect the double sink. Drag it or use the rotation handle. Rotate sink turns it to the next quarter turn. Sink to corner restores the double sink. The sink controls use the angled walls and the rotated sink footprint. The measured plan and oven gauge use the saved default positions.

Select Basin to inspect the small hand basin. Use Rotate basin or drag it. Basin to wall returns it to its position beside the double sink.
