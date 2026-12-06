# Refactor 16 — Step 16 Evidence (Builders as data)

Date: 2026-12-06
Branch: `feat/refactor-16-step-16` (from `origin/dev` at `3b3ccdef4`)
Pinned runtime bundle: unchanged (zero edits to Rust engine or the 22 pinned `assets.json` `native.xml` digests)

## 1. Shared Builder Libraries and `$BLENDER` Path

1. **Single Blender path owner (`scripts/bakery-mujoco/blender_paths.py`):**
   - Reads `BLENDER` from the environment with `/Applications/Blender.app/Contents/MacOS/Blender` as its single default constant (`DEFAULT_BLENDER_BIN`).
   - Re-exported by `appliance_physics_kit.py` (`BLENDER_BIN`, `blender_bin`, `blender_command_hint`, `run_blender`).
   - Replaced hardcoded `/Applications/Blender.app/Contents/MacOS/Blender` strings across all 8 physics builder README templates, `scripts/bakery-mujoco/README.md`, `scripts/bakery-robots/build_living_assets.py`, and `scripts/bakery-robots/build_workcell_visuals.py` with `${BLENDER:-/Applications/Blender.app/Contents/MacOS/Blender}`.

2. **Dedicated visual mesh export (`scripts/bakery-mujoco/blender_mesh_export.py`):**
   - Extracted `export_visual_meshes`, `objects_for_body`, `convert_curves`, `_extract_material_pbr_layers`, and `_sanitize_xml_id` out of `build_oven_visuals.py`.
   - Removed duplicate `write_xml` definitions in `build_oven_visuals.py` and `prepare_model.py`, consolidating XML writing into `appliance_physics_kit.write_xml`.
   - Extended `appliance_physics_kit.prepare_blender_assembly` with optional `remove_objects` and `pre_export_hook`.

3. **Shared Blender modeling & studio kit (`scripts/bakery-mujoco/blender_builder_kit.py`):**
   - Consolidated `material`, `empty`, `finish`, `box`, `cylinder`, `tube`, `rounded_rectangle`, `frame`, `mesh_object`, `loft_z`, `lathe`, `arc_points`, `expand_profile_with_support_loops`, `clean_mesh_object`, `text`, `boolean_cut`, `prepare_meshes`, `look_at`, `area_light`, `enable_metal_gpu`, `export_rest_glb`, and `write_rgba_png`.
   - Rewired all 30 previously unconverted `build_*.py` scripts (29 visual builders + `build_floor_plan_rooms.py`), `victoria_arduino_kit.py`, and `inspect_eagle_one.py` onto the shared kit, removing cross-imports from `build_oven_visuals.py`, `build_mixer_visuals.py`, `build_lagom_casa_visuals.py`, `build_quiet_one_visuals.py`, and `build_milk_mixer_visuals.py`.

## 2. Data-Driven Appliance Builder and Geometry-Derived Density/Inertia

- Added `scripts/bakery-mujoco/appliance_spec_builder.py` plus declarative JSON description files for all 35 modeled appliances under `scripts/bakery-mujoco/specs/<appliance>.json`.
- Added `compute_geom_volume` and `compute_uniform_density` to `appliance_physics_kit.py` supporting `box`, `cylinder` (including `fromto`), `capsule` (including `fromto`), `sphere`, and `ellipsoid`.
- `appliance_spec_builder.py` emits **zero `<inertial>` tags**: each body's primitive collision geoms receive geometry-derived `density` (`target_mass_kg / sum(geom_volumes)`), and visual meshes remain `density="0" mass="0"`. MuJoCo 4.0.0 computes exact body mass, CoM, and positive-definite inertia tensors directly from geometry and density.

## 3. Before vs. After Measures

| Measure | Before (2026-11-28) | After (2026-12-06) |
| --- | ---: | ---: |
| `build_*.py` scripts importing shared kits | 38 / 68 | **68 / 68** |
| Scripts cross-importing `build_oven_visuals` / `build_mixer_visuals` | 31+ | **0** |
| Hardcoded `/Applications/Blender.app` paths without `$BLENDER` | 12 files | **1 default constant** (`blender_paths.py`) |
| `write_xml` definitions in `scripts/bakery-mujoco/` | 3 | **1** (`appliance_physics_kit.py`) |
| Dedicated mesh-export module | No (in `build_oven_visuals.py`) | **Yes** (`blender_mesh_export.py`) |
| Hand-typed `<inertial>` tags emitted by spec builder | 35 / 35 appliances | **0 / 35 appliances** |
| **Lines for a new appliance (physics model, median)** | **864 lines** (Python, min 530, mean 970, max 1,747) | **193 lines** (JSON spec, min 84, e.g. `wpm-zd-17od.json` = 147, `wpm-kd-330x.json` = 178) — **78% reduction** |

## 4. Verification

1. **MuJoCo 4.0.0 declarative spec verification (all 35 appliances):**
   - Command: `python scripts/bakery-mujoco/appliance_spec_builder.py --verify-all`
   - Result: **35 / 35 passed** with **0 `<inertial>` tags**, `max_mass_error_kg <= 1.00e-07`, positive-definite inertia tensors satisfying the triangle inequality on every body, exact `(nq, nv, nu, nsensor)` + joint + actuator name parity against `assets/bakery-mujoco/*/native.xml`, and stable 0.25 s gravity settle (zero NaN/Inf).
2. **Python syntax check:**
   - Command: `python3 -m py_compile scripts/bakery-mujoco/*.py`
   - Result: **0 errors** across all 111 top-level Python files.
3. **Live Blender 5.2.2 LTS export via `$BLENDER` override:**
   - Verified `BLENDER=/Applications/Blender.app/Contents/MacOS/Blender` invoking `run_blender` -> `prepare_blender_assembly` -> `blender_mesh_export.export_visual_meshes` on `maruzen-bps30-12b.blend`: exported 4 bodies and 9 OBJ meshes cleanly.
4. **Static lints & pinned appliance journeys:**
   - `pnpm lint:static` (including `lint:appliance-registry`, `lint:physics-bundle`, `lint:file-size`, `lint:layers`, `lint:layers-page`, `lint:journey-index`) passed with zero regressions.
   - Zero edits to the 22 pinned `native.xml` files in `assets.json`; existing appliance runtime journeys remain bit-for-bit unchanged.
