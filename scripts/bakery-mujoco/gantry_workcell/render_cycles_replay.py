"""Blender 5.2 Cycles Photorealistic Replay Renderer for Kiji Gantry Simulations.

Imports the pinned Kiji Gantry Portal GLB (beveled hero meshes, Maruzen MBCO-4ME
oven with decals/membrane, FR10 arm, oak wainscoting, glazed subway tile, exposed
concrete) into headless Blender, upgrades shaders for physical Cycles path
tracing (anisotropic brushed stainless, refractive double-pane glass IOR 1.52,
glazed ceramic clearcoat, flaky laminated pastry subsurface + Maillard browning,
AgX tone mapping, 180-deg shutter motion blur, and f/2.8 tracking DoF), adds
the sunlit Tokyo 1F boutique patisserie storefront daylight architecture, and
replays either:
  - an offline high-fi rollout JSON from `verify_highfi_gauntlet.py` (with 6
    independent dynamic freejoint croissants and 6-segment hanging dress-pack), or
  - a `bakery-native` Portal recording JSON.

Usage (inside Blender 5.2+):
  /Applications/Blender.app/Contents/MacOS/Blender --background \
    --python scripts/bakery-mujoco/gantry_workcell/render_cycles_replay.py -- \
    --rollout /tmp/highfi_rollout.json \
    --out-dir /tmp/cycles_out \
    --mode clip --start-s 12.0 --duration-s 4.0 --fps 30 --samples 32
"""

from __future__ import annotations

import argparse
import json
import math
import pathlib
import subprocess
import sys
from typing import Any

import bmesh
import bpy
from mathutils import Euler, Quaternion, Vector

SCRIPT_DIR = pathlib.Path(__file__).resolve().parent
REPO_ROOT = SCRIPT_DIR.parents[2]
DEFAULT_GLB = (
    REPO_ROOT
    / "apps/portal/public/bakery-physics/visuals"
    / "753e1737af01503d49ba33276c25c7089f8cf8d6dc2e263bcb6d93088dbd92d7.glb"
)
HERO_OBJ_DIR = REPO_ROOT / "assets/bakery-mujoco/gantry-workcell/hero_meshes"


def _parse_args() -> argparse.Namespace:
    argv = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
    ap = argparse.ArgumentParser(description="Render photorealistic Cycles replay of Kiji Gantry rollout.")
    ap.add_argument("--rollout", type=pathlib.Path, required=True, help="High-fi rollout JSON from verify_highfi_gauntlet.py")
    ap.add_argument("--glb", type=pathlib.Path, default=DEFAULT_GLB, help="Pinned Portal GLB asset")
    ap.add_argument("--out-dir", type=pathlib.Path, required=True, help="Output directory for frames/stills/MP4")
    ap.add_argument("--mount", choices=("option-a1", "option-a2"), default="option-a1")
    ap.add_argument("--mode", choices=("stills", "clip", "full"), default="clip")
    ap.add_argument("--start-s", type=float, default=12.5, help="Clip start time (seconds) for --mode clip")
    ap.add_argument("--duration-s", type=float, default=4.0, help="Clip duration (seconds) for --mode clip")
    ap.add_argument("--fps", type=int, default=30, help="Output framerate")
    ap.add_argument("--width", type=int, default=1280, help="Render width")
    ap.add_argument("--height", type=int, default=720, help="Render height")
    ap.add_argument("--samples", type=int, default=32, help="Cycles samples per pixel")
    ap.add_argument("--out-mp4", type=pathlib.Path, default=None, help="Optional silent H.264 MP4 output path")
    ap.add_argument("--save-blend", type=pathlib.Path, default=None, help="Optional .blend inspection dump")
    ap.add_argument("--skip-existing", action="store_true", help="Skip already-rendered PNG frames for resumable renders")
    return ap.parse_args(argv)


def _configure_cycles(scene: bpy.types.Scene, width: int, height: int, samples: int, fps: int) -> None:
    scene.render.engine = "CYCLES"
    scene.render.resolution_x = width
    scene.render.resolution_y = height
    scene.render.resolution_percentage = 100
    scene.render.fps = fps
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGB"
    scene.render.use_motion_blur = True
    scene.render.motion_blur_shutter = 0.5
    scene.render.use_persistent_data = True

    # Prefer Metal GPU on macOS (or OPTIX/CUDA on Linux/Windows), else CPU
    prefs = bpy.context.preferences.addons["cycles"].preferences
    chosen_backend = None
    for backend in ("METAL", "OPTIX", "CUDA", "HIP"):
        try:
            prefs.compute_device_type = backend
            prefs.refresh_devices()
            gpu_devs = [d for d in prefs.devices if d.type == backend]
            if gpu_devs:
                for d in prefs.devices:
                    d.use = d.type == backend
                chosen_backend = backend
                break
        except Exception:
            continue
    scene.cycles.device = "GPU" if chosen_backend else "CPU"
    scene.cycles.samples = samples
    scene.cycles.use_adaptive_sampling = True
    scene.cycles.adaptive_threshold = 0.035
    scene.cycles.use_denoising = True
    try:
        scene.cycles.denoiser = "OPENIMAGEDENOISE"
    except Exception:
        pass
    scene.cycles.max_bounces = 6
    scene.cycles.diffuse_bounces = 2
    scene.cycles.glossy_bounces = 3
    scene.cycles.transmission_bounces = 5
    scene.cycles.transparent_max_bounces = 5
    scene.cycles.sample_clamp_indirect = 8.0

    # AgX filmic tone mapping tuned for bright Tokyo patisserie interior
    for vt in ("AgX", "Filmic", "Standard"):
        try:
            scene.view_settings.view_transform = vt
            break
        except Exception:
            continue
    for lk in ("AgX - Medium High Contrast", "AgX - Base Contrast", "Medium High Contrast", "None"):
        try:
            scene.view_settings.look = lk
            break
        except Exception:
            continue
    scene.view_settings.exposure = -0.28
    scene.view_settings.gamma = 1.0
    print(f"[cycles] device={scene.cycles.device} ({chosen_backend or 'CPU'}) samples={samples} {width}x{height}@{fps}fps view={scene.view_settings.view_transform}")


def _clear_default_scene() -> None:
    bpy.ops.wm.read_factory_settings(use_empty=True)


def _set_input(node: bpy.types.Node, names: tuple[str, ...], value: Any) -> None:
    for n in names:
        if n in node.inputs:
            node.inputs[n].default_value = value
            return


def _find_principled(mat: bpy.types.Material) -> bpy.types.Node | None:
    if not mat.use_nodes or not mat.node_tree:
        return None
    for n in mat.node_tree.nodes:
        if n.type == "BSDF_PRINCIPLED":
            return n
    return None


def _add_silicone_micrograin(
    mat: bpy.types.Material,
    bsdf: bpy.types.Node,
    *,
    scale: float = 650.0,
    strength: float = 0.032,
) -> None:
    """Attach UV-free 3D object-space fine micro-pebble grain for molded LSR silicone."""
    nt = mat.node_tree
    if nt is None or "Normal" not in bsdf.inputs or bsdf.inputs["Normal"].is_linked:
        return
    coord = nt.nodes.new("ShaderNodeTexCoord")
    noise = nt.nodes.new("ShaderNodeTexNoise")
    noise.inputs["Scale"].default_value = scale
    noise.inputs["Detail"].default_value = 4.0
    noise.inputs["Roughness"].default_value = 0.55
    bump = nt.nodes.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value = strength
    bump.inputs["Distance"].default_value = 0.0004
    nt.links.new(coord.outputs["Object"], noise.inputs["Vector"])
    nt.links.new(noise.outputs["Fac"], bump.inputs["Height"])
    nt.links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])


def _upgrade_materials() -> dict[str, bpy.types.Material]:
    """Elevates imported glTF materials to Cycles physical shaders."""
    special: dict[str, bpy.types.Material] = {}
    for mat in bpy.data.materials:
        bsdf = _find_principled(mat)
        if bsdf is None:
            continue
        lname = mat.name.lower()

        if "double_glazing" in lname or "glass" in lname:
            # Physical double-pane borosilicate oven glass (refractive + crisp reflection)
            _set_input(bsdf, ("Base Color",), (0.94, 0.97, 0.96, 1.0))
            _set_input(bsdf, ("Metallic",), 0.0)
            _set_input(bsdf, ("Roughness",), 0.025)
            _set_input(bsdf, ("IOR",), 1.52)
            _set_input(bsdf, ("Transmission Weight", "Transmission"), 0.88)
            _set_input(bsdf, ("Alpha",), 0.42)
            _set_input(bsdf, ("Coat Weight",), 0.45)
            _set_input(bsdf, ("Coat Roughness",), 0.02)
        elif any(tok in lname for tok in ("stainless", "ss_frame", "grip_fork", "baking_aluminum", "polished_trim")):
            _set_input(bsdf, ("Metallic",), 0.94)
            _set_input(bsdf, ("Anisotropic",), 0.62)
            _set_input(bsdf, ("Anisotropic Rotation",), 0.25)
            if not bsdf.inputs["Roughness"].is_linked:
                _set_input(bsdf, ("Roughness",), 0.22 if "polished" not in lname else 0.10)
            _set_input(bsdf, ("Coat Weight",), 0.12)
            _set_input(bsdf, ("Coat Roughness",), 0.15)
        elif "subway" in lname or "tile" in lname:
            # Glazed ceramic subway tiles
            _set_input(bsdf, ("Coat Weight",), 0.78)
            _set_input(bsdf, ("Coat Roughness",), 0.055)
        elif "oak" in lname or "wainscot" in lname:
            # Matte natural Japanese white oak oil finish
            _set_input(bsdf, ("Coat Weight",), 0.18)
            _set_input(bsdf, ("Coat Roughness",), 0.32)
        elif "croissant" in lname or "pastry" in lname:
            # Flaky laminated golden pastry with subtle egg-wash sheen + subsurface
            _set_input(bsdf, ("Subsurface Weight",), 0.14)
            _set_input(bsdf, ("Subsurface Scale",), 0.006)
            _set_input(bsdf, ("Roughness",), 0.44)
            _set_input(bsdf, ("Coat Weight",), 0.34)
            _set_input(bsdf, ("Coat Roughness",), 0.22)
            special["croissant"] = mat
        elif "chamber_lamp" in lname:
            _set_input(bsdf, ("Emission Color",), (1.0, 0.74, 0.36, 1.0))
            _set_input(bsdf, ("Emission Strength",), 16.0)
            special["chamber_lamp"] = mat
        elif "led_cove" in lname:
            _set_input(bsdf, ("Emission Color",), (1.0, 0.94, 0.84, 1.0))
            _set_input(bsdf, ("Emission Strength",), 6.0)
        elif "status_led" in lname or "gantry_status" in lname:
            _set_input(bsdf, ("Emission Color",), (0.18, 0.88, 0.52, 1.0))
            _set_input(bsdf, ("Emission Strength",), 8.0)
            special["status_led"] = mat
        elif "halo_led" in lname:
            # Warm cream-amber cobot collar LED ring (base + wrist3)
            _set_input(bsdf, ("Base Color",), (1.0, 0.90, 0.66, 1.0))
            _set_input(bsdf, ("Metallic",), 0.0)
            _set_input(bsdf, ("Roughness",), 0.16)
            _set_input(bsdf, ("Coat Weight",), 0.55)
            _set_input(bsdf, ("Coat Roughness",), 0.06)
            _set_input(bsdf, ("Emission Color",), (1.0, 0.78, 0.38, 1.0))
            _set_input(bsdf, ("Emission Strength",), 14.0)
            special["cobot_halo_led"] = mat
        elif "cobot_seal" in lname:
            # Terracotta / chestnut food-grade silicone rotary joint seal rings
            _set_input(bsdf, ("Base Color",), (0.175, 0.046, 0.020, 1.0))
            _set_input(bsdf, ("Metallic",), 0.0)
            _set_input(bsdf, ("Roughness",), 0.46)
            _set_input(bsdf, ("Subsurface Weight",), 0.06)
            _set_input(bsdf, ("Subsurface Scale",), 0.004)
            _set_input(bsdf, ("Sheen Weight",), 0.14)
            _set_input(bsdf, ("Sheen Roughness",), 0.58)
            _add_silicone_micrograin(mat, bsdf, scale=750.0, strength=0.028)
        elif "cobot_body" in lname or "cobot_cap" in lname:
            # Warm buttercream ivory soft-touch food-grade silicone cobot skin
            _set_input(bsdf, ("Base Color",), (0.76, 0.65, 0.49, 1.0))
            _set_input(bsdf, ("Metallic",), 0.0)
            _set_input(bsdf, ("Roughness",), 0.62)
            _set_input(bsdf, ("Subsurface Weight",), 0.15)
            _set_input(bsdf, ("Subsurface Scale",), 0.008)
            _set_input(bsdf, ("Sheen Weight",), 0.28)
            _set_input(bsdf, ("Sheen Roughness",), 0.68)
            _set_input(bsdf, ("Sheen Tint",), (1.0, 0.95, 0.86, 1.0))
            _add_silicone_micrograin(mat, bsdf, scale=650.0, strength=0.032)
        elif "cobot_joint" in lname:
            # Deep matte roasted espresso base pedestal & wrist3 collar housing
            _set_input(bsdf, ("Base Color",), (0.040, 0.018, 0.012, 1.0))
            _set_input(bsdf, ("Metallic",), 0.0)
            _set_input(bsdf, ("Roughness",), 0.48)
            _set_input(bsdf, ("Sheen Weight",), 0.06)
            _set_input(bsdf, ("Sheen Roughness",), 0.60)
            _add_silicone_micrograin(mat, bsdf, scale=700.0, strength=0.024)
        elif "grip_body" in lname:
            # Deep matte espresso gripper actuator housing matching wrist3
            _set_input(bsdf, ("Base Color",), (0.046, 0.022, 0.014, 1.0))
            _set_input(bsdf, ("Metallic",), 0.12)
            _set_input(bsdf, ("Roughness",), 0.42)
            _set_input(bsdf, ("Coat Weight",), 0.08)
        elif "grip_pad" in lname or "elastomer" in lname:
            _set_input(bsdf, ("Roughness",), 0.72)
            _set_input(bsdf, ("Metallic",), 0.0)
    return special


def _make_simple_mat(
    name: str,
    color: tuple[float, float, float, float],
    roughness: float = 0.5,
    metallic: float = 0.0,
    emission: tuple[float, float, float] | None = None,
    emission_strength: float = 0.0,
    coat: float = 0.0,
) -> bpy.types.Material:
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    bsdf = _find_principled(mat)
    assert bsdf is not None
    _set_input(bsdf, ("Base Color",), color)
    _set_input(bsdf, ("Roughness",), roughness)
    _set_input(bsdf, ("Metallic",), metallic)
    _set_input(bsdf, ("Coat Weight",), coat)
    if emission is not None and emission_strength > 0.0:
        _set_input(bsdf, ("Emission Color",), (*emission, 1.0))
        _set_input(bsdf, ("Emission Strength",), emission_strength)
    return mat


def _add_box(name: str, size: tuple[float, float, float], loc: tuple[float, float, float], mat: bpy.types.Material) -> bpy.types.Object:
    mesh = bpy.data.meshes.new(name)
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, vec=Vector(size), verts=bm.verts)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    obj.location = Vector(loc)
    obj.data.materials.append(mat)
    bpy.context.scene.collection.objects.link(obj)
    return obj


def _build_tablet_screen_mat() -> bpy.types.Material:
    """Builds a crisp dark-slate live telemetry UI texture for the wall tablet."""
    w, h = 512, 320
    img = bpy.data.images.new("kiji_tablet_ui", width=w, height=h, alpha=False)
    buf = [0.0] * (w * h * 4)
    for y in range(h):
        for x in range(w):
            # Dark obsidian slate background
            r, g, b = 0.045, 0.065, 0.088
            # Subtle 32px technical grid
            if x % 32 == 0 or y % 32 == 0:
                r, g, b = 0.075, 0.105, 0.135
            # Top emerald/amber status header bar (top of image = high y in Blender)
            if y > h - 42:
                r, g, b = 0.065, 0.095, 0.125
                if 20 <= x <= 140 and h - 28 <= y <= h - 14:
                    r, g, b = 0.18, 0.85, 0.56  # Live emerald badge
                elif w - 130 <= x <= w - 20 and h - 28 <= y <= h - 14:
                    r, g, b = 0.92, 0.68, 0.24  # Oven temp pill
            # Three crisp KPI card frames along bottom
            elif 18 <= y <= 92 and ((18 <= x <= 162) or (178 <= x <= 334) or (350 <= x <= 494)):
                r, g, b = 0.070, 0.098, 0.130
                if y in (18, 92) or x in (18, 162, 178, 334, 350, 494):
                    r, g, b = 0.18, 0.30, 0.38
                elif 34 <= y <= 50 and ((34 <= x <= 115) or (194 <= x <= 285) or (366 <= x <= 445)):
                    r, g, b = 0.86, 0.92, 0.96
            # Live rail-touch (emerald) & wrist-force (cyan) & tilt (amber) waveforms
            elif 110 <= y <= h - 58 and 20 <= x <= w - 20:
                u = (x - 20) / float(w - 40)
                y_rail = 148 + 38 * math.sin(u * 9.5) * math.exp(-((u - 0.55) ** 2) * 5.0) + 18 * math.sin(u * 24.0)
                y_wrist = 188 + 26 * math.cos(u * 7.0) + 14 * math.sin(u * 18.0)
                y_tilt = 228 + 10 * math.sin(u * 13.0)
                if abs(y - y_rail) <= 2.2:
                    r, g, b = 0.16, 0.92, 0.58
                elif abs(y - y_wrist) <= 2.2:
                    r, g, b = 0.22, 0.78, 0.96
                elif abs(y - y_tilt) <= 1.8:
                    r, g, b = 0.96, 0.72, 0.24
            idx = (y * w + x) * 4
            buf[idx] = r
            buf[idx + 1] = g
            buf[idx + 2] = b
            buf[idx + 3] = 1.0
    img.pixels.foreach_set(buf)
    img.pack()

    mat = bpy.data.materials.new(name="arch_tablet_screen")
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = _find_principled(mat)
    assert bsdf is not None and nt is not None
    tex = nt.nodes.new("ShaderNodeTexImage")
    tex.image = img
    _set_input(bsdf, ("Roughness",), 0.08)
    _set_input(bsdf, ("Coat Weight",), 0.88)
    _set_input(bsdf, ("Coat Roughness",), 0.03)
    _set_input(bsdf, ("Emission Strength",), 1.8)
    nt.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
    if "Emission Color" in bsdf.inputs:
        nt.links.new(tex.outputs["Color"], bsdf.inputs["Emission Color"])
    return mat


def _build_tokyo_patisserie_architecture(scene: bpy.types.Scene) -> dict[str, bpy.types.Object]:
    """Adds sunlit Tokyo 1F boutique patisserie architectural enclosure & lights."""
    mat_rc = _make_simple_mat("arch_rc_concrete", (0.76, 0.75, 0.72, 1.0), roughness=0.78)
    mat_plaster = _make_simple_mat("arch_warm_plaster", (0.94, 0.92, 0.88, 1.0), roughness=0.68)
    mat_mullion = _make_simple_mat("arch_storefront_mullion", (0.95, 0.94, 0.91, 1.0), roughness=0.35, coat=0.25)
    mat_bezel = _make_simple_mat("arch_tablet_bezel", (0.12, 0.13, 0.15, 1.0), roughness=0.28, metallic=0.85)
    mat_screen = _build_tablet_screen_mat()

    # 2.65 m exposed architectural RC concrete ceiling slab
    _add_box("arch_rc_ceiling_slab", (7.6, 5.4, 0.12), (0.35, -0.5, 2.71), mat_rc)
    # Right side warm plaster wall (x = +3.25)
    _add_box("arch_right_wall", (0.14, 5.4, 2.75), (3.25, -0.5, 1.375), mat_plaster)
    # Extended rear warm ceiling soffit & left storefront mullion posts (leaving huge daylight aperture at x=-2.25)
    for y_post in (-2.2, -1.0, 0.2):
        _add_box(f"arch_mullion_{y_post:+.1f}", (0.07, 0.07, 2.65), (-2.25, y_post, 1.325), mat_mullion)
    _add_box("arch_storefront_transom", (0.08, 4.4, 0.08), (-2.25, -0.8, 2.25), mat_mullion)
    _add_box("arch_storefront_kick", (0.08, 4.4, 0.24), (-2.25, -0.8, 0.12), mat_mullion)

    # Diegetic wall-mounted telemetry tablet on tiled backsplash (matches Three.js GantryTelemetryTablet)
    _add_box("arch_telemetry_tablet_bezel", (0.36, 0.020, 0.23), (-0.08, 0.56, 1.38), mat_bezel)
    # Planar UV-mapped screen facing -Y toward the camera
    scr_mesh = bpy.data.meshes.new("arch_telemetry_tablet_screen")
    bm = bmesh.new()
    hw, hh = 0.165, 0.100
    v0 = bm.verts.new((-hw, 0.0, -hh))
    v1 = bm.verts.new((hw, 0.0, -hh))
    v2 = bm.verts.new((hw, 0.0, hh))
    v3 = bm.verts.new((-hw, 0.0, hh))
    face = bm.faces.new((v0, v1, v2, v3))
    uv_layer = bm.loops.layers.uv.new("UVMap")
    uvs = ((0.0, 0.0), (1.0, 0.0), (1.0, 1.0), (0.0, 1.0))
    for loop, uv in zip(face.loops, uvs):
        loop[uv_layer].uv = uv
    bm.to_mesh(scr_mesh)
    bm.free()
    scr_mesh.materials.append(mat_screen)
    scr_obj = bpy.data.objects.new("arch_telemetry_tablet_screen", scr_mesh)
    scr_obj.location = Vector((-0.08, 0.548, 1.38))
    scene.collection.objects.link(scr_obj)

    # Bright sunlit sky world shader (Tokyo morning daylight bounce through left storefront)
    world = bpy.data.worlds.new("TokyoPatisserieWorld")
    scene.world = world
    world.use_nodes = True
    nt = world.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputWorld")
    bg = nt.nodes.new("ShaderNodeBackground")
    bg.inputs["Color"].default_value = (0.94, 0.96, 1.0, 1.0)
    bg.inputs["Strength"].default_value = 0.65
    nt.links.new(bg.outputs["Background"], out.inputs["Surface"])

    # 1. Warm Tokyo morning Sun casting subtle diagonal shafts from left storefront
    sun_data = bpy.data.lights.new("TokyoMorningSun", type="SUN")
    sun_data.energy = 3.2
    sun_data.color = (1.0, 0.96, 0.89)
    sun_data.angle = math.radians(3.5)
    sun_obj = bpy.data.objects.new("TokyoMorningSun", sun_data)
    sun_obj.rotation_euler = Euler((math.radians(52.0), math.radians(14.0), math.radians(-58.0)), "XYZ")
    scene.collection.objects.link(sun_obj)

    # 2. Huge soft storefront daylight portal (left window fill, 5600 K)
    win_data = bpy.data.lights.new("StorefrontDaylightPortal", type="AREA")
    win_data.shape = "RECTANGLE"
    win_data.size = 3.4
    win_data.size_y = 2.1
    win_data.energy = 260.0
    win_data.color = (0.96, 0.98, 1.0)
    win_obj = bpy.data.objects.new("StorefrontDaylightPortal", win_data)
    win_obj.location = Vector((-2.15, -0.75, 1.45))
    win_obj.rotation_euler = Euler((math.radians(82.0), 0.0, math.radians(-84.0)), "XYZ")
    scene.collection.objects.link(win_obj)

    # 3. Recessed warm architectural gallery downlights along the 2.65 m RC slab (3800 K)
    for idx, x_pos in enumerate((-0.75, 0.55, 1.65)):
        dl = bpy.data.lights.new(f"PatisserieDownlight_{idx}", type="AREA")
        dl.shape = "DISK"
        dl.size = 0.42
        dl.energy = 58.0
        dl.color = (1.0, 0.93, 0.82)
        dl_obj = bpy.data.objects.new(f"PatisserieDownlight_{idx}", dl)
        dl_obj.location = Vector((x_pos, -0.55, 2.58))
        dl_obj.rotation_euler = Euler((math.radians(14.0), 0.0, 0.0), "XYZ")
        scene.collection.objects.link(dl_obj)

    # 4. Soft camera-side boutique bounce fill (prevents dark shadows on stainless fronts)
    fill = bpy.data.lights.new("BoutiqueBounceFill", type="AREA")
    fill.shape = "RECTANGLE"
    fill.size = 2.8
    fill.size_y = 1.6
    fill.energy = 68.0
    fill.color = (1.0, 0.97, 0.93)
    fill_obj = bpy.data.objects.new("BoutiqueBounceFill", fill)
    fill_obj.location = Vector((0.35, -2.85, 1.65))
    fill_obj.rotation_euler = Euler((math.radians(74.0), 0.0, 0.0), "XYZ")
    scene.collection.objects.link(fill_obj)

    # 5. Maruzen MBCO-4ME interior 2700 K halogen chamber light (tucked at real upper chamber lamp)
    oven_lt = bpy.data.lights.new("OvenHalogenLamp", type="POINT")
    oven_lt.energy = 28.0
    oven_lt.color = (1.0, 0.68, 0.28)
    oven_lt.shadow_soft_size = 0.022
    oven_lt_obj = bpy.data.objects.new("OvenHalogenLamp", oven_lt)
    oven_lt_obj.location = Vector((0.49, 0.05, 1.382))
    scene.collection.objects.link(oven_lt_obj)

    return {"oven_light": oven_lt_obj}


def _import_hero_obj_mesh(obj_path: pathlib.Path, name: str, mat: bpy.types.Material) -> bpy.types.Object:
    before = set(bpy.data.objects)
    bpy.ops.wm.obj_import(filepath=str(obj_path), forward_axis="Y", up_axis="Z")
    added = [o for o in bpy.data.objects if o not in before and o.type == "MESH"]
    if not added:
        raise RuntimeError(f"Failed to import mesh from {obj_path}")
    obj = added[0]
    obj.name = name
    obj.data.materials.clear()
    obj.data.materials.append(mat)
    for extra in added[1:]:
        bpy.data.objects.remove(extra, do_unlink=True)
    return obj


def _create_dynamic_overlays(
    frames: list[dict[str, Any]],
    croissant_mat: bpy.types.Material | None,
    world_root: bpy.types.Object | None,
) -> dict[str, bpy.types.Object]:
    """Creates independent dynamic croissants and dress-pack cable links when present."""
    pose0 = frames[0].get("poses", {})
    dyn_objs: dict[str, bpy.types.Object] = {}

    if "dyn_pastry_1" in pose0:
        src_croissant = bpy.data.objects.get("tray/tray_croissant_1")
        base_mesh = src_croissant.data.copy() if src_croissant is not None else None
        src_quat = src_croissant.rotation_quaternion.copy() if src_croissant is not None else Quaternion((1.0, 0.0, 0.0, 0.0))
        # Give active dynamic croissants their own material so Maillard browning animates cleanly
        active_mat = _make_simple_mat(
            "cycles_active_croissant",
            (0.84, 0.68, 0.40, 1.0),
            roughness=0.40,
            coat=0.38,
        )
        bsdf = _find_principled(active_mat)
        if bsdf is not None:
            _set_input(bsdf, ("Subsurface Weight",), 0.14)
            _set_input(bsdf, ("Subsurface Scale",), 0.006)
            _set_input(bsdf, ("Coat Roughness",), 0.22)
        if base_mesh is not None:
            base_mesh.materials.clear()
            base_mesh.materials.append(active_mat)

        # Hide static tray-parented croissants so the 6 freejoint croissants take over
        for obj in bpy.data.objects:
            if "tray_croissant_" in obj.name:
                obj.hide_render = True
                obj.hide_viewport = True

        for i in range(1, 7):
            key = f"dyn_pastry_{i}"
            empty = bpy.data.objects.new(key, None)
            empty.rotation_mode = "QUATERNION"
            if world_root is not None:
                empty.parent = world_root
            bpy.context.scene.collection.objects.link(empty)
            if base_mesh is not None:
                vis = bpy.data.objects.new(f"{key}_vis", base_mesh)
                vis.parent = empty
                vis.rotation_mode = "QUATERNION"
                vis.rotation_quaternion = src_quat.copy()
                vis.location = Vector((0.0, -0.002, 0.0))
                vis.scale = Vector((1.0, 1.0, 1.0))
                bpy.context.scene.collection.objects.link(vis)
            dyn_objs[key] = empty
        dyn_objs["_active_croissant_mat"] = active_mat  # type: ignore[assignment]

    if "dress_pack_seg_0" in pose0:
        hose_mat = _make_simple_mat("cycles_dress_pack_hose", (0.10, 0.11, 0.13, 1.0), roughness=0.52)
        bm = bmesh.new()
        bmesh.ops.create_cone(
            bm,
            cap_ends=True,
            cap_tris=False,
            segments=18,
            radius1=0.011,
            radius2=0.011,
            depth=0.11,
        )
        hose_mesh = bpy.data.meshes.new("dress_pack_link_mesh")
        bm.to_mesh(hose_mesh)
        bm.free()
        hose_mesh.materials.append(hose_mat)
        for i in range(6):
            key = f"dress_pack_seg_{i}"
            empty = bpy.data.objects.new(key, None)
            empty.rotation_mode = "QUATERNION"
            bpy.context.scene.collection.objects.link(empty)
            seg = bpy.data.objects.new(f"{key}_vis", hose_mesh)
            seg.parent = empty
            seg.location = Vector((0.0, 0.0, -0.055))
            bpy.context.scene.collection.objects.link(seg)
            dyn_objs[key] = empty

    return dyn_objs


def _build_body_map(dyn_objs: dict[str, bpy.types.Object]) -> dict[str, bpy.types.Object]:
    by_name = {obj.name: obj for obj in bpy.data.objects}
    mapping: dict[str, bpy.types.Object] = dict(dyn_objs)
    for obj in bpy.data.objects:
        if obj.name in mapping:
            continue
        mapping[obj.name] = obj
    # Also resolve MuJoCo slash names (arm/grip/cell_gripper -> arm__grip__cell_gripper)
    resolved: dict[str, bpy.types.Object] = dict(mapping)
    for k, v in list(by_name.items()):
        resolved[k.replace("__", "/")] = v
    return resolved


def _apply_frame_poses(
    frame_data: dict[str, Any],
    body_map: dict[str, bpy.types.Object],
    frame_no: int,
    special_mats: dict[str, bpy.types.Material],
    oven_light: bpy.types.Object,
    bake_progress: float,
    world_root: bpy.types.Object | None,
) -> None:
    q_world = world_root.matrix_world.to_quaternion() if world_root is not None else Quaternion((1.0, 0.0, 0.0, 0.0))
    q_world_inv = q_world.inverted()

    poses = frame_data.get("poses", {})
    for mj_name, p7 in poses.items():
        glb_name = mj_name.replace("/", "__")
        obj = body_map.get(mj_name) or body_map.get(glb_name)
        if obj is None:
            continue
        obj.rotation_mode = "QUATERNION"
        p_mj = Vector((p7[0], p7[1], p7[2]))
        q_mj = Quaternion((p7[3], p7[4], p7[5], p7[6]))
        if world_root is not None and obj.parent == world_root:
            # GLB children live in mujoco_world's rotated local axes (x, -z, y)
            obj.location = q_world_inv @ p_mj
            obj.rotation_quaternion = q_world_inv @ q_mj @ q_world
        else:
            obj.location = p_mj
            obj.rotation_quaternion = q_mj
        obj.keyframe_insert(data_path="location", frame=frame_no)
        obj.keyframe_insert(data_path="rotation_quaternion", frame=frame_no)

    # Animate oven interior halogen brightness + Maillard pastry browning + oven spring
    phase = str(frame_data.get("phase", ""))
    door_rad = float(frame_data.get("doorRad", 0.0))
    fan_rad_s = abs(float(frame_data.get("fanRadS", 0.0)))
    is_baking = "Baking" in phase or fan_rad_s > 20.0
    oven_energy = 54.0 if is_baking else (42.0 if door_rad > 0.15 else 18.0)
    oven_light.data.energy = oven_energy
    oven_light.data.keyframe_insert(data_path="energy", frame=frame_no)

    if "croissant" in special_mats:
        bsdf = _find_principled(special_mats["croissant"])
        if bsdf is not None and not bsdf.inputs["Base Color"].is_linked:
            # Interpolate pale raw proofed butter dough -> rich caramelized golden brown
            raw_col = (0.86, 0.74, 0.48)
            baked_col = (0.58, 0.30, 0.11)
            c = tuple(raw_col[i] + (baked_col[i] - raw_col[i]) * bake_progress for i in range(3))
            bsdf.inputs["Base Color"].default_value = (*c, 1.0)
            bsdf.inputs["Base Color"].keyframe_insert(data_path="default_value", frame=frame_no)
    for i in range(1, 7):
        vis = bpy.data.objects.get(f"dyn_pastry_{i}_vis")
        if vis is not None:
            s = 1.0 + 0.05 * bake_progress
            vis.scale = Vector((s, s, s))
            vis.keyframe_insert(data_path="scale", frame=frame_no)


def _setup_cameras(scene: bpy.types.Scene, target_obj: bpy.types.Object | None) -> dict[str, bpy.types.Object]:
    cameras: dict[str, bpy.types.Object] = {}
    specs = {
        "hero_3_4": {
            "loc": (-1.58, -3.05, 1.74),
            "look_at": (0.38, -0.15, 1.40),
            "lens": 30.0,
            "fstop": 4.5,
            "track": None,
        },
        "macro_threshold": {
            "loc": (1.28, -1.36, 1.30),
            "look_at": (0.49, -0.12, 1.14),
            "lens": 55.0,
            "fstop": 2.8,
            "track": target_obj,
        },
        "rack_angle": {
            "loc": (0.68, -2.35, 1.60),
            "look_at": (1.28, 0.02, 1.24),
            "lens": 38.0,
            "fstop": 3.5,
            "track": None,
        },
    }
    for name, cfg in specs.items():
        cam_data = bpy.data.cameras.new(name)
        cam_data.lens = cfg["lens"]
        cam_data.clip_start = 0.05
        cam_data.clip_end = 50.0
        cam_data.dof.use_dof = True
        cam_data.dof.aperture_fstop = cfg["fstop"]
        cam_obj = bpy.data.objects.new(name, cam_data)
        cam_obj.location = Vector(cfg["loc"])
        direction = Vector(cfg["look_at"]) - cam_obj.location
        cam_obj.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
        if cfg["track"] is not None:
            cam_data.dof.focus_object = cfg["track"]
        else:
            cam_data.dof.focus_distance = direction.length
        scene.collection.objects.link(cam_obj)
        cameras[name] = cam_obj
    scene.camera = cameras["hero_3_4"]
    return cameras


def _encode_mp4(frames_dir: pathlib.Path, fps: int, out_mp4: pathlib.Path) -> None:
    out_mp4.parent.mkdir(parents=True, exist_ok=True)
    subprocess.run(
        [
            "ffmpeg",
            "-y",
            "-framerate",
            str(fps),
            "-i",
            str(frames_dir / "frame_%04d.png"),
            "-c:v",
            "libx264",
            "-preset",
            "medium",
            "-crf",
            "18",
            "-pix_fmt",
            "yuv420p",
            "-movflags",
            "+faststart",
            str(out_mp4),
        ],
        check=True,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.PIPE,
    )


def main() -> None:
    args = _parse_args()
    rollout = json.loads(args.rollout.read_text(encoding="utf-8"))
    frames = rollout.get("frames", [])
    if not frames:
        raise RuntimeError(f"No rollout frames found in {args.rollout}")

    _clear_default_scene()
    scene = bpy.context.scene
    _configure_cycles(scene, args.width, args.height, args.samples, args.fps)

    # Import pinned Portal GLB (exact MuJoCo Z-up alignment via glTF importer)
    bpy.ops.import_scene.gltf(filepath=str(args.glb))

    # Toggle Option A1 vs Option A2 ceiling mount visibility
    hide_mount = "option_a2_mount" if args.mount == "option-a1" else "option_a1_mount"
    for obj in bpy.data.objects:
        if obj.name == hide_mount or (obj.parent and obj.parent.name == hide_mount):
            obj.hide_render = True
            obj.hide_viewport = True

    special_mats = _upgrade_materials()
    arch = _build_tokyo_patisserie_architecture(scene)
    world_root = bpy.data.objects.get("mujoco_world")
    dyn_objs = _create_dynamic_overlays(frames, special_mats.get("croissant"), world_root)
    active_c_mat = dyn_objs.pop("_active_croissant_mat", None)
    if active_c_mat is not None:
        special_mats["croissant"] = active_c_mat  # type: ignore[assignment]
    body_map = _build_body_map(dyn_objs)
    gripper_obj = body_map.get("arm__grip__cell_gripper") or body_map.get("arm/grip/cell_gripper")
    cameras = _setup_cameras(scene, gripper_obj)

    # Compute bake progress along the rollout (0 before Baking, 0->1 across Baking, 1 after)
    bake_indices = [i for i, f in enumerate(frames) if "Baking" in str(f.get("phase", ""))]
    bake_start = bake_indices[0] if bake_indices else len(frames)
    bake_end = bake_indices[-1] if bake_indices else len(frames)

    def bake_frac(idx: int) -> float:
        if idx <= bake_start:
            return 0.0
        if idx >= bake_end:
            return 1.0
        return (idx - bake_start) / max(1, bake_end - bake_start)

    args.out_dir.mkdir(parents=True, exist_ok=True)
    times = [float(f["t"]) for f in frames]

    def nearest_idx(t_sec: float) -> int:
        # Binary search nearest frame in rollout
        lo, hi = 0, len(times) - 1
        while lo < hi:
            mid = (lo + hi) // 2
            if times[mid] < t_sec:
                lo = mid + 1
            else:
                hi = mid
        return lo

    if args.mode == "stills":
        # Render 3 representative hero stills (oven insertion, oven macro threshold, rack placement)
        still_plan = [
            ("still_01_hero_oven_insert.png", 14.2, "hero_3_4"),
            ("still_02_macro_threshold.png", 15.6, "macro_threshold"),
            ("still_03_rack_place.png", 44.5, "rack_angle"),
        ]
        scene.render.use_motion_blur = False
        for fname, t_sec, cam_name in still_plan:
            idx = nearest_idx(t_sec)
            _apply_frame_poses(frames[idx], body_map, 1, special_mats, arch["oven_light"], bake_frac(idx), world_root)
            scene.frame_set(1)
            scene.camera = cameras[cam_name]
            out_png = args.out_dir / fname
            scene.render.filepath = str(out_png)
            bpy.ops.render.render(write_still=True)
            print(f"[cycles] wrote {out_png} (t={times[idx]:.2f}s, cam={cam_name}, phase={frames[idx].get('phase')})")
    else:
        t0 = 0.0 if args.mode == "full" else args.start_s
        t1 = times[-1] if args.mode == "full" else min(times[-1], args.start_s + args.duration_s)
        n_out = max(2, int(round((t1 - t0) * args.fps)))
        frames_dir = args.out_dir / "frames"
        frames_dir.mkdir(parents=True, exist_ok=True)

        # Keyframe every output frame for crisp 180-deg shutter motion blur
        for fno in range(1, n_out + 1):
            t_cur = t0 + (fno - 1) / float(args.fps)
            idx = nearest_idx(t_cur)
            _apply_frame_poses(frames[idx], body_map, fno, special_mats, arch["oven_light"], bake_frac(idx), world_root)

        scene.frame_start = 1
        scene.frame_end = n_out
        if args.save_blend:
            args.save_blend.parent.mkdir(parents=True, exist_ok=True)
            bpy.ops.wm.save_as_mainfile(filepath=str(args.save_blend))

        # Multi-angle storyboard camera selector
        def camera_for_time(t_sec: float, fno: int) -> bpy.types.Object:
            if args.mode == "full":
                if t_sec < 13.0:
                    return cameras["hero_3_4"]
                if t_sec < 20.0:
                    return cameras["macro_threshold"]
                if t_sec < 29.8:
                    return cameras["hero_3_4"]
                if t_sec < 36.2:
                    return cameras["macro_threshold"]
                return cameras["rack_angle"]
            cut_frame = max(2, int(round(n_out * 0.55)))
            return cameras["hero_3_4"] if fno < cut_frame else cameras["macro_threshold"]

        for fno in range(1, n_out + 1):
            frame_path = frames_dir / f"frame_{fno:04d}.png"
            if args.skip_existing and frame_path.exists() and frame_path.stat().st_size > 1024:
                continue
            t_cur = t0 + (fno - 1) / float(args.fps)
            scene.frame_set(fno)
            scene.camera = camera_for_time(t_cur, fno)
            scene.render.filepath = str(frame_path)
            bpy.ops.render.render(write_still=True)

        if args.out_mp4:
            _encode_mp4(frames_dir, args.fps, args.out_mp4)
            print(f"[cycles] encoded {n_out} frames ({t0:.1f}s..{t1:.1f}s) -> {args.out_mp4} ({args.out_mp4.stat().st_size / 1024:.1f} KiB)")


if __name__ == "__main__":
    main()
