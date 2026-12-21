# Fujii 102 · Layout D

Fetch the models with `node scripts/repo-binaries.mjs fetch` from the repository root.
After you install the workspace packages, run these commands from this directory.

```sh
node sweep.mjs
node serve.mjs
```

Open the [street view](http://127.0.0.1:3217/workflow-preview.html?floorPlan=mukojima-fujii-102&view=Exterior&queue=empty).
Select Frontage for the entrance or Porch for a plan without the canopy.
The sweep calculates oven clearance for the preview. Rerun it after a change to the counter geometry.
The preview adds the furniture study and camera controls to the local Portal.
The porch depth of 1.4 m is an estimate from the site photo.
