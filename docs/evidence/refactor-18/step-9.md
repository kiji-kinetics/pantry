# Refactor 18 — Step 9 evidence

Date: 2026-12-05.
Branch: `refactor-18`, from `dev` at `3486f17d2`, then rebased on `dev` at
`f1bd0a55f` (steps 15 and 22) and at `0ca8cf8a4` (step 17).
The change is in the Portal only. No engine file and no contract changed.

All runs were on one Mac. No time in this file is a reference measurement.

## 1. One scene life (F15)

`scene/scene-life.ts` is new. `SceneLife` has the states idle, loading, ready,
unavailable and disposed. One function, `stepSceneLife`, takes a life and an
event (load, loaded, fail, dispose) and returns the next life. Nothing leaves
disposed.

- `SceneController` holds the life of the bakery scene that it mounts. Its
  listener hears each change, the dispose included, and `status` reads it.
  The production workspace no longer keeps `sceneMounted`: it mounts a scene
  when the status is idle or disposed.
- The production session, the simulator state and the recording views take
  the type `SceneLife`. Before this step, `session.scene` stayed "ready"
  after the workspace disposed its scene: the workspace stopped its listener
  first. Now the workspace disposes the scene first, so the session reads
  "disposed", and the next mount starts at "loading".
- `PhysicsSceneHost` reports `SceneLife` values; "empty" is now "idle".
- A journey helper waited for "not loading". A scene is now "idle" before its
  mount, so the helper waits for "ready" or "unavailable".

## 2. One base for the 12 station scenes (F24, F45)

`scene/station-scene.ts` is new. `StationScene` owns the renderer through
`SceneHost`, the scene life, the load guard, the batch play, the textures that
the station makes and the dispose. A station builds its fixed parts in its
constructor, loads its models in `loadParts`, places them in `attach` and
shows a sample in `show`.

One rule for every station:

- A sample is kept at once and shown once the scene is ready. Before, some
  stations applied a frame before their models loaded and some did not.
- A dispose during a load frees the models of that load, and they never enter
  the scene. Before, four stations returned without a free (black sesame,
  ginger tea, café shift, and the gantry, which freed only the root node).
- A later load replaces an earlier one. The espresso rehearsal loads a second
  machine visual this way. The café shift swaps its machine and grinder
  visuals through the same guard.
- The batch play is one function. A station gives its interpolation (or none,
  for a stepwise play) and its rule for a jump: one sample, a step back, a
  long gap or the end of the run shows the last sample at once.
- Effects that move on time (steam, drops, bubbles, the oven glow) run in
  `animate`, at each frame of a ready scene.

The stations moved one at a time: ginger tea, black sesame, Financier bake,
batter and pack, latte, pour-over, siphon, café shift, espresso, gantry and
pastry bench. `playSampleBatch` and the copies of the batch play are gone.

## 3. One dispose rule (F45)

`scene/dispose.ts` is new. `disposeObject` frees the geometry, the materials
and each texture in a material slot or uniform, a skeleton, and the shadow map
of a light. A sprite keeps its geometry, because every sprite shares one. It
replaces `disposePhysicsObject` (no textures) and the `disposeObjects` copy in
`BakeryScene`. The espresso display texture (F45) is now registered and
freed.

## 4. One owner of a renderer (F35)

`BakeryScene` now uses `SceneHost`. Before, it built its own renderer, orbit
controls, resize observer and frames, and drew at once on each change; now the
host draws on demand and joins requests into one frame. `SceneHost` gained
three options for it: a scene that the page made first (the floor plan needs
it), a hold of the size while the layout moves, and `drawNow` for the frame
before the fade-in. `SceneHost.dispose` now also gives the WebGL context back
to the browser, as `BakeryScene` did.

`PhysicsSceneHost` owns no renderer: its scenes use `SceneHost`. So one class
now owns a renderer.

## 5. One import direction (F35)

`areas/kitchen/ui/features/scene/` is new and holds the code that both
features need for 3D: `scene-host`, `canvas-resize`, `scene-life`,
`station-scene`, `dispose`, `asset-loader`, `robot-visual`, `oven-visual` and
`shadow-meshes`. `areas/kitchen/ui/features/shared/` holds `file-download` and
`simulator-words`. Neither folder imports a feature.

`pnpm lint:kitchen-ui-imports` is new. The Simulator page may import the run
feature, not the reverse. `scripts/kitchen-ui-imports-ratchet.json` lists the
run files that still import a Simulator file:

| Imports from `production-run` to `workflow-simulator` | Files | Imports |
| ----------------------------------------------------- | ----: | ------: |
| Before this step                                      |    32 |      64 |
| After this step (the ratchet)                         |    15 |      28 |

The rest are the floor plan, the factory view, the run panels and the docks.
They need their own move (see "Not done").

## 6. Journey

`station-scenes-browser` is new. For each of the 12 stations it holds the
parse of the models, lets the station draw a frame, disposes it during the
load, and then lets the models arrive. A second scene of the station loads,
draws and is disposed. It reads the renderer's own count of live textures.

"Left" is the renderer's count of live textures after the dispose (during
the load / when ready). "Context" is true when the WebGL context was given
back. The step 8 column comes from the same journey with the step 8 code of
`areas/kitchen/ui/features`, on a new dev server.

| Station          | Step 9: left | Step 9: context | Step 8: left | Step 8: context |
| ---------------- | -----------: | --------------- | -----------: | --------------- |
| Black sesame     |      1* / 1* | given back      |       2 / 14 | kept            |
| Café shift       |       0 / 1* | given back      |       1 / 18 | kept            |
| Financier bake   |        0 / 0 | given back      |        1 / 3 | kept            |
| Financier batter |      1* / 1* | given back      |        2 / 4 | kept            |
| Financier pack   |        0 / 0 | given back      |        1 / 1 | kept            |
| Gantry           |        0 / 0 | given back      |        1 / 9 | kept            |
| Ginger tea       |        0 / 0 | given back      |        1 / 2 | kept            |
| Latte            |        0 / 0 | given back      |        1 / 1 | kept            |
| Espresso         |        0 / 0 | given back      |        3 / 3 | kept            |
| Pastry bench     |        0 / 0 | given back      |        1 / 3 | kept            |
| Pour-over        |      1* / 1* | given back      |        3 / 3 | kept            |
| Siphon           |      1* / 1* | given back      |        7 / 7 | kept            |

\* A glass material (transmission): three.js keeps one render target for it
inside the renderer (`WebGLRenderStates`), and `renderer.dispose()` does not
free it. The context loss frees it. The journey allows this one texture only
for a scene with a glass material.

In each case the models that arrived after the dispose did not enter the
scene, the scene read "disposed", and the live geometries returned to zero.
Before this step, a station kept its shadow maps, the textures of its
materials and of its models, and its WebGL context.

## 7. Checks

- `tsrs --noEmit` passes for `apps/portal`.
- `pnpm lint:source`, the journey index check and `git diff --check` pass.
- The copy ratchet fell from 688 copies (11,877 lines) to 673 copies (11,586
  lines). The batch play copies are gone, and the Financier bake and batter
  stations share one host setup.
- `scene.ts` fell from 2,969 to 2,937 lines.
- After the rebases, the copy ratchet holds 665 copies (11,427 lines).

## 8. Journeys

All runs used the step 9 code on a new dev server.

| Run                                                    | Journeys                | Result                         |     Time |
| ------------------------------------------------------ | ----------------------- | ------------------------------ | -------: |
| Every browser journey and its inputs                   | 81                      | 72 passed, 6 failed, 3 skipped | 67.0 min |
| The failed, the skipped and the stations               | 26 (20 asked, 6 inputs) | 26 passed                      | 31.7 min |
| `robot-selection-artifacts`                            | 2                       | 2 passed                       |  0.5 min |
| Rebased on `f1bd0a55f`: every browser journey          | 81                      | 81 passed                      | 66.6 min |
| Rebased on `0ca8cf8a4`: the scene and station journeys | 21 (17 asked, 4 inputs) | 21 passed                      | 16.2 min |

The 6 failures of the first run, and what changed:

- `pour-over-browser` found a fault of this step. The time of an animation
  frame can be a little before the time of the batch start. The batch index
  was then below zero, and the station showed no sample. The old copies of
  the batch play skipped such a frame. The base class now starts the play at
  the first sample. All 12 station journeys then passed again.
- `scene-lighting-browser` called the private `render` of `BakeryScene`. It
  now calls `host.drawNow()`.
- `oven-workspace-browser` imported `disposePhysicsObject`. It and
  `playback-fidelity` now use `disposeObject`.
- `artifact-storage-browser` failed since step 5A: it passed a bundle to
  `openExecutionWorker`, which now takes an abort signal. The argument had no
  effect before; it is gone. The 2 journeys that need it were skipped, and
  passed in the second run.
- `browser-linkage` needs `MUJOCO_DIR`; with the SDK set, it and the skipped
  `spatial-events-browser` passed.
- `robot-selection-artifacts` compares the browser recording with a native
  recording from the native binary of this worktree, which was older than the
  Rust change of step 4. A journey of the second run built the binary again, and the check then
  passed.

Step 22 ran no browser journey, so the first rebased run ran all of them on
the merged code. Its first try stopped at the engine bundle of step 22, which
the worktree did not have; after `repo-binaries fetch` all 81 passed. Step 17
changed the recipe models that the stations play, so the second rebase ran the
scene and station journeys again.

The first run used a folder outside the checkout; the journeys that find the
checkout through `/output/` in that path failed, so I stopped it and ran again.

## 9. Not done and not checked

- 28 imports in 15 files of `production-run` still import
  `workflow-simulator` (the plan's Deferred list).
- A station now shows no sample before its models load. Before, some
  stations moved their fixed parts during the load.
- The layout motion of the Simulator page (the rail collapse) was not checked
  by eye; no journey checks the fade.
