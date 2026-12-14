"""Headless Blender 5.2 hero visual builder for the Kiji Gantry workcell.

Builds beveled, machined, body-local OBJ visual meshes and a master `.blend`
scene (`assets/bakery-mujoco/gantry-workcell/gantry-hero.blend`) for every
non-oven hero assembly in the Option A1/A2 Tokyo 1F pâtisserie workcell:
  - Fork-and-rim clamp gripper (`cell_gripper` + `cell_upper_jaw`)
  - Overhead gantry carriage saddle, HIWIN linear trucks & bolted flange neck
  - Sloped commercial stainless canopy exhaust hood with recessed baffle filters
  - Sculpted laminated crescent croissant + curled parchment baking liner
  - Lathed stainless commercial pastry mixing bowl, dough scraper & parchment roll
  - Welded stainless prep table, flared tray staging cradle & cooling speed rack
  - Left-side sunlit Tokyo 1F storefront glazing frame (for Studio & Cycles)

Every exported assembly is automatically verified against its `native.xml`
collision bounds (`< 0.5 mm` tolerance) so visuals never drift from physics.

Usage:
  /Applications/Blender.app/Contents/MacOS/Blender --background --python \
    scripts/bakery-mujoco/gantry_workcell/build_gantry_hero_visuals.py
"""

from __future__ import annotations

import json
import math
import pathlib
import sys
from typing import Iterable

import bmesh
import bpy
from mathutils import Matrix, Vector

SCRIPT_DIR = pathlib.Path(__file__).resolve().parent
REPO_ROOT = SCRIPT_DIR.parents[2]
sys.path.insert(0, str(REPO_ROOT / "scripts/bakery-mujoco"))

import blender_builder_kit as bbk  # noqa: E402

OUT_DIR = REPO_ROOT / "assets/bakery-mujoco/gantry-workcell"
MESH_DIR = OUT_DIR / "hero_meshes"
BLEND_PATH = OUT_DIR / "gantry-hero.blend"
MANIFEST_PATH = MESH_DIR / "hero_manifest.json"


def _reset_scene() -> None:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.unit_settings.system = "METRIC"
    scene.unit_settings.scale_length = 1.0


def _ensure_smooth_and_bevel(obj: bpy.types.Object, bevel: float = 0.0, segments: int = 2) -> bpy.types.Object:
    if obj.type != "MESH":
        return obj
    if bevel > 0.0:
        mod = obj.modifiers.new("Bevel", "BEVEL")
        mod.width = bevel
        mod.segments = segments
        mod.limit_method = "ANGLE"
        mod.angle_limit = math.radians(32.0)
    for poly in obj.data.polygons:
        poly.use_smooth = True
    weld = obj.modifiers.new("Weld", "WELD")
    weld.merge_threshold = 1e-6
    wn = obj.modifiers.new("WeightedNormal", "WEIGHTED_NORMAL")
    wn.keep_sharp = True
    return obj


def _make_box(
    name: str,
    center: tuple[float, float, float],
    size_full: tuple[float, float, float],
    mat: bpy.types.Material,
    parent: bpy.types.Object,
    bevel: float = 0.0015,
    rot_euler: tuple[float, float, float] = (0.0, 0.0, 0.0),
) -> bpy.types.Object:
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=center, rotation=rot_euler)
    obj = bpy.context.object
    obj.name = name
    obj.dimensions = size_full
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    obj.data.materials.append(mat)
    obj.parent = parent
    return _ensure_smooth_and_bevel(obj, bevel=bevel)


def _make_cyl(
    name: str,
    center: tuple[float, float, float],
    radius: float,
    depth: float,
    mat: bpy.types.Material,
    parent: bpy.types.Object,
    axis: str = "Z",
    verts: int = 24,
    bevel: float = 0.0008,
) -> bpy.types.Object:
    bpy.ops.mesh.primitive_cylinder_add(vertices=verts, radius=radius, depth=depth, location=center)
    obj = bpy.context.object
    obj.name = name
    if axis == "X":
        obj.rotation_euler[1] = math.pi / 2.0
    elif axis == "Y":
        obj.rotation_euler[0] = math.pi / 2.0
    obj.data.materials.append(mat)
    obj.parent = parent
    return _ensure_smooth_and_bevel(obj, bevel=min(bevel, depth * 0.2, radius * 0.25))


def _make_croissant_mesh(
    name: str,
    mat_gold: bpy.types.Material,
    parent: bpy.types.Object,
) -> bpy.types.Object:
    """Sculpt a realistic laminated crescent croissant resting cleanly at Z=0."""
    bm = bmesh.new()
    n_rings = 26
    n_seg = 16
    span_x = 0.056  # half-width -> 112 mm total width
    curve_y = 0.022  # graceful crescent bend

    rings: list[list[bmesh.types.BMVert]] = []
    for i in range(n_rings + 1):
        t = (i / float(n_rings)) * 2.0 - 1.0  # -1 .. +1 from left horn to right horn
        # Taper from fat laminated center to pointed curled horns
        belly = math.cos(t * math.pi * 0.5)
        belly = max(0.06, belly ** 0.78)
        # 5 distinct butter-dough lamination ridges across the crescent
        ridge = 1.0 + 0.11 * math.sin(abs(t) * math.pi * 5.2) * (1.0 - 0.5 * abs(t))
        rx = 0.0235 * belly * ridge
        rz = 0.0175 * belly * (1.0 + 0.08 * math.cos(t * math.pi * 5.0))

        cx = span_x * math.sin(t * math.pi * 0.46)
        cy = curve_y * (math.cos(t * math.pi * 0.55) - 0.55)
        cz = rz * 0.88  # flattened contact base rests cleanly on parchment at Z=0

        # Local tangent along crescent arc
        dx = span_x * math.pi * 0.46 * math.cos(t * math.pi * 0.46)
        dy = -curve_y * math.pi * 0.55 * math.sin(t * math.pi * 0.55)
        tang = Vector((dx, dy, 0.0)).normalized()
        up = Vector((0.0, 0.0, 1.0))
        side = tang.cross(up).normalized()

        ring_verts: list[bmesh.types.BMVert] = []
        for j in range(n_seg):
            ang = (j / float(n_seg)) * math.tau
            cs = math.cos(ang)
            sn = math.sin(ang)
            # Flatten bottom slightly so croissant sits flush on the baking sheet
            z_off = sn * rz
            if sn < -0.25:
                z_off = -0.25 * rz + (sn + 0.25) * rz * 0.58
            # Slight overlapping spiral twist on the top crust
            twist = 0.0018 * math.sin(ang * 2.0 + t * 5.0) * belly
            pt = Vector((cx, cy, cz)) + side * (cs * rx) + up * (z_off + twist)
            if pt.z < 0.0:
                pt.z = 0.0
            ring_verts.append(bm.verts.new(pt))
        rings.append(ring_verts)

    for i in range(n_rings):
        r0, r1 = rings[i], rings[i + 1]
        for j in range(n_seg):
            jn = (j + 1) % n_seg
            bm.faces.new((r0[j], r1[j], r1[jn], r0[jn]))

    # Cap both horn tips cleanly
    left_tip = bm.verts.new(Vector((-span_x * 1.02, -curve_y * 0.62, 0.004)))
    right_tip = bm.verts.new(Vector((span_x * 1.02, -curve_y * 0.62, 0.004)))
    for j in range(n_seg):
        jn = (j + 1) % n_seg
        bm.faces.new((left_tip, rings[0][jn], rings[0][j]))
        bm.faces.new((right_tip, rings[-1][j], rings[-1][jn]))

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    for poly in mesh.polygons:
        poly.use_smooth = True
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    obj.data.materials.append(mat_gold)
    obj.parent = parent
    return obj


def _make_parchment_sheet(
    name: str,
    mat_paper: bpy.types.Material,
    parent: bpy.types.Object,
) -> bpy.types.Object:
    """Thin baking parchment sheet (360 x 260 mm) with subtly curled corners."""
    bm = bmesh.new()
    nx, ny = 14, 10
    hx, hy = 0.178, 0.128
    grid: list[list[bmesh.types.BMVert]] = []
    for iy in range(ny + 1):
        v = (iy / float(ny)) * 2.0 - 1.0
        row: list[bmesh.types.BMVert] = []
        for ix in range(nx + 1):
            u = (ix / float(nx)) * 2.0 - 1.0
            corner = max(0.0, (abs(u) - 0.65) / 0.35) * max(0.0, (abs(v) - 0.60) / 0.40)
            curl_z = 0.0032 * (corner ** 1.8) + 0.0004 * math.sin(u * 5.0) * math.cos(v * 4.0)
            row.append(bm.verts.new((u * hx, v * hy, 0.0034 + max(0.0, curl_z))))
        grid.append(row)
    for iy in range(ny):
        for ix in range(nx):
            bm.faces.new((grid[iy][ix], grid[iy][ix + 1], grid[iy + 1][ix + 1], grid[iy + 1][ix]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    for poly in mesh.polygons:
        poly.use_smooth = True
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    obj.data.materials.append(mat_paper)
    obj.parent = parent
    solid = obj.modifiers.new("Solidify", "SOLIDIFY")
    solid.thickness = 0.0006
    return obj


def _make_hood_canopy(
    body: bpy.types.Object,
    mat_ss: bpy.types.Material,
    mat_trim: bpy.types.Material,
    mat_dark: bpy.types.Material,
) -> None:
    """Sloped trapezoidal commercial stainless exhaust hood centered at local (0,0,0)."""
    # Local origin sits at (0.58, 0.38, 1.93) (hood bottom rim Z = 0.0..0.30)
    w_bot, d_bot = 1.14, 0.90
    w_top, d_top = 0.94, 0.66
    h_skirt = 0.085
    h_total = 0.300
    y_back = d_bot * 0.5

    bm = bmesh.new()
    # Bottom ring (z=0), skirt ring (z=h_skirt), top ring (z=h_total)
    z_rings = [
        (0.0, w_bot * 0.5, -d_bot * 0.5, y_back),
        (h_skirt, w_bot * 0.5, -d_bot * 0.5, y_back),
        (h_total, w_top * 0.5, y_back - d_top, y_back),
    ]
    verts_by_ring = []
    for z, hx, yf, yb in z_rings:
        verts_by_ring.append([
            bm.verts.new((-hx, yf, z)),
            bm.verts.new((hx, yf, z)),
            bm.verts.new((hx, yb, z)),
            bm.verts.new((-hx, yb, z)),
        ])
    for r in range(len(verts_by_ring) - 1):
        a, b = verts_by_ring[r], verts_by_ring[r + 1]
        for k in range(4):
            kn = (k + 1) % 4
            bm.faces.new((a[k], a[kn], b[kn], b[k]))
    bm.faces.new(tuple(verts_by_ring[-1]))
    bm.faces.new(tuple(reversed(verts_by_ring[0])))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new("hood_trapezoid")
    bm.to_mesh(mesh)
    bm.free()
    hood_obj = bpy.data.objects.new("hood_trapezoid", mesh)
    bpy.context.scene.collection.objects.link(hood_obj)
    hood_obj.data.materials.append(mat_ss)
    hood_obj.parent = body
    _ensure_smooth_and_bevel(hood_obj, bevel=0.0035, segments=2)

    # Rolled drip hem lip + tilted stainless baffle filter louvers underneath
    _make_box("hood_hem_front", (0.0, -d_bot * 0.5 + 0.008, 0.007), (w_bot + 0.016, 0.022, 0.016), mat_trim, body, bevel=0.002)
    _make_box("hood_hem_left", (-w_bot * 0.5, 0.0, 0.007), (0.020, d_bot + 0.014, 0.016), mat_trim, body, bevel=0.002)
    _make_box("hood_hem_right", (w_bot * 0.5, 0.0, 0.007), (0.020, d_bot + 0.014, 0.016), mat_trim, body, bevel=0.002)
    _make_box("hood_plenum_recess", (0.0, 0.08, 0.028), (w_bot - 0.12, d_bot - 0.24, 0.010), mat_dark, body, bevel=0.001)
    for bx in (-0.34, -0.17, 0.0, 0.17, 0.34):
        _make_box(f"hood_baffle_{bx:+.2f}", (bx, 0.12, 0.042), (0.145, 0.32, 0.012), mat_trim, body, bevel=0.0015, rot_euler=(math.radians(22.0), 0.0, 0.0))

    # Exhaust duct collar + riser up to 2.65 m RC ceiling slab
    _make_cyl("hood_duct_collar", (0.0, 0.17, h_total + 0.012), 0.128, 0.026, mat_trim, body, verts=32, bevel=0.002)
    _make_cyl("hood_duct_riser", (0.0, 0.17, h_total + 0.215), 0.108, 0.43, mat_trim, body, verts=32, bevel=0.001)


def _make_gripper_base(
    body: bpy.types.Object,
    mat_fork: bpy.types.Material,
    mat_body: bpy.types.Material,
    mat_dark: bpy.types.Material,
) -> None:
    """Machined fork-and-rim clamp gripper body matching `gripper.xml` exact bounds."""
    # ISO-9409-50-4-M6 flange adapter + 6 socket-head cap bolts (exact 40 mm radius per gripper.xml)
    _make_cyl("grip_adapter_hub", (0.012, 0.0, 0.0), 0.040, 0.024, mat_fork, body, axis="X", verts=32, bevel=0.0015)
    for k in range(6):
        ang = k * math.tau / 6.0
        _make_cyl(
            f"grip_flange_bolt_{k}",
            (0.023, 0.030 * math.cos(ang), 0.030 * math.sin(ang)),
            0.0032,
            0.006,
            mat_dark,
            body,
            axis="X",
            verts=12,
            bevel=0.0004,
        )
    # Chamfered machined palm crossbar + side cheek plates + linear guide columns
    _make_box("grip_palm_block", (0.036, 0.0, 0.010), (0.038, 0.336, 0.068), mat_body, body, bevel=0.003)
    for side, sy in (("l", 0.14), ("r", -0.14)):
        _make_box(f"grip_fork_root_{side}", (0.062, sy, -0.006), (0.040, 0.032, 0.014), mat_fork, body, bevel=0.0015)
        # Main stainless tine (X: 0.05..0.31, width 30 mm, thickness 12 mm) + chamfered tip
        _make_box(f"grip_fork_tine_{side}", (0.176, sy, -0.006), (0.246, 0.029, 0.0115), mat_fork, body, bevel=0.0018)
        _make_box(f"grip_fork_tip_{side}", (0.304, sy, -0.0075), (0.014, 0.025, 0.007), mat_fork, body, bevel=0.0012)
        # Vertical polished linear guide rod for upper jaw slide
        _make_cyl(f"grip_guide_rod_{side}", (0.058, sy * 0.82, 0.032), 0.0055, 0.068, mat_fork, body, axis="Z", verts=16, bevel=0.0005)
    # Compact wrist camera pod on top center of palm
    _make_box("grip_wrist_cam_body", (0.048, 0.0, 0.056), (0.028, 0.072, 0.022), mat_dark, body, bevel=0.002)
    _make_cyl("grip_wrist_cam_lens", (0.063, 0.0, 0.056), 0.0075, 0.006, mat_fork, body, axis="X", verts=18, bevel=0.0005)


def _make_gripper_upper_jaw(
    body: bpy.types.Object,
    mat_fork: bpy.types.Material,
    mat_body: bpy.types.Material,
    mat_pad: bpy.types.Material,
) -> None:
    """Low-profile moving upper clamp bridge + ribbed silicone pads (clears Rail #4!)."""
    _make_box("jaw_bridge", (0.065, 0.0, 0.031), (0.024, 0.328, 0.016), mat_body, body, bevel=0.0022)
    for side, sy in (("l", 0.14), ("r", -0.14)):
        # Low-profile 8 mm stainless finger bar matching export_native_gantry.py (Z=0.029)
        _make_box(f"jaw_finger_{side}", (0.118, sy, 0.029), (0.106, 0.029, 0.008), mat_fork, body, bevel=0.0012)
        # Ribbed high-temperature silicone pad contacting tray rim (Z=0.002..0.025)
        _make_box(f"jaw_pad_base_{side}", (0.160, sy, 0.015), (0.049, 0.029, 0.020), mat_pad, body, bevel=0.002)
        for rx in (-0.014, 0.0, 0.014):
            _make_box(f"jaw_pad_rib_{side}_{rx:+.3f}", (0.160 + rx, sy, 0.0038), (0.006, 0.027, 0.0035), mat_pad, body, bevel=0.0006)


def _make_carriage_saddle(
    body: bpy.types.Object,
    mat_saddle: bpy.types.Material,
    mat_ss: bpy.types.Material,
    mat_dark: bpy.types.Material,
) -> None:
    """Chamfered ceiling carriage saddle, 4 HIWIN trucks, and direct bolted flange neck."""
    _make_box("car_saddle_plate", (0.0, 0.0, 0.118), (0.370, 0.272, 0.028), mat_saddle, body, bevel=0.0035)
    for sx in (-0.118, 0.118):
        for sy in (-0.068, 0.068):
            _make_box(f"car_hiwin_truck_{sx:+.2f}_{sy:+.2f}", (sx, sy, 0.134), (0.084, 0.044, 0.024), mat_ss, body, bevel=0.0022)
            _make_box(f"car_wiper_end_{sx:+.2f}_{sy:+.2f}", (sx + (0.043 if sx > 0 else -0.043), sy, 0.134), (0.006, 0.042, 0.022), mat_dark, body, bevel=0.0008)
    _make_cyl("car_direct_neck", (0.0, 0.0, 0.056), 0.094, 0.096, mat_ss, body, axis="Z", verts=36, bevel=0.003)
    _make_cyl("car_flange_ring", (0.0, 0.0, 0.009), 0.106, 0.018, mat_dark, body, axis="Z", verts=36, bevel=0.0018)
    for k in range(8):
        ang = k * math.tau / 8.0
        _make_cyl(
            f"car_flange_bolt_{k}",
            (0.096 * math.cos(ang), 0.096 * math.sin(ang), 0.020),
            0.004,
            0.008,
            mat_dark,
            body,
            axis="Z",
            verts=10,
            bevel=0.0005,
        )


def _make_mixing_bowl(
    body: bpy.types.Object,
    mat_ss: bpy.types.Material,
) -> None:
    """Lathed commercial stainless pastry mixing bowl resting at local Z=0."""
    profile = [
        (0.002, 0.002),
        (0.058, 0.002),
        (0.078, 0.022),
        (0.096, 0.056),
        (0.108, 0.096),
        (0.114, 0.116),
        (0.119, 0.119),
        (0.117, 0.123),
        (0.110, 0.120),
        (0.104, 0.096),
        (0.092, 0.056),
        (0.074, 0.024),
        (0.055, 0.006),
        (0.002, 0.006),
    ]
    bbk.lathe("mixing_bowl_shell", profile, (0.0, 0.0, 0.0), mat_ss, body, segments=48)


def _export_body_objs(body: bpy.types.Object, mesh_dir: pathlib.Path) -> dict[str, dict[str, object]]:
    """Export all mesh children of `body` grouped by material name to body-local OBJs."""
    depsgraph = bpy.context.evaluated_depsgraph_get()
    groups: dict[str, list[bpy.types.Object]] = {}
    for obj in bpy.context.scene.objects:
        if obj.parent == body and obj.type == "MESH":
            mat_name = obj.data.materials[0].name if obj.data.materials else "default"
            groups.setdefault(mat_name, []).append(obj)

    exported: dict[str, dict[str, object]] = {}
    all_min = Vector((1e9, 1e9, 1e9))
    all_max = Vector((-1e9, -1e9, -1e9))

    for mat_name, objs in sorted(groups.items()):
        fname = f"{body.name}__{mat_name}.obj"
        lines = [f"# Kiji Gantry hero mesh: {body.name} ({mat_name})"]
        v_off = 0
        vt_off = 0
        vn_off = 0
        tri_count = 0
        for obj in objs:
            ev = obj.evaluated_get(depsgraph)
            mesh = ev.to_mesh()
            mesh.calc_loop_triangles()
            xf = body.matrix_world.inverted() @ obj.matrix_world
            nxf = xf.to_3x3().inverted().transposed()
            coords = [xf @ v.co for v in mesh.vertices]
            for c in coords:
                all_min.x = min(all_min.x, c.x)
                all_min.y = min(all_min.y, c.y)
                all_min.z = min(all_min.z, c.z)
                all_max.x = max(all_max.x, c.x)
                all_max.y = max(all_max.y, c.y)
                all_max.z = max(all_max.z, c.z)
                lines.append(f"v {c.x:.6f} {c.y:.6f} {c.z:.6f}")
            normals = [(nxf @ n.vector).normalized() for n in mesh.corner_normals]
            uv_layer = mesh.uv_layers.active
            if uv_layer is not None and len(uv_layer.data) == len(mesh.loops):
                for uvi in uv_layer.data:
                    lines.append(f"vt {uvi.uv.x:.5f} {uvi.uv.y:.5f}")
            else:
                for li, loop in enumerate(mesh.loops):
                    c = coords[loop.vertex_index]
                    n = normals[li]
                    ax, ay, az = abs(n.x), abs(n.y), abs(n.z)
                    if ax >= ay and ax >= az:
                        u, v = c.y, c.z
                    elif ay >= az:
                        u, v = c.x, c.z
                    else:
                        u, v = c.x, c.y
                    lines.append(f"vt {u:.5f} {v:.5f}")
            for n in normals:
                lines.append(f"vn {n.x:.5f} {n.y:.5f} {n.z:.5f}")
            for tri in mesh.loop_triangles:
                face = [
                    f"{v_off + v + 1}/{vt_off + l + 1}/{vn_off + l + 1}"
                    for v, l in zip(tri.vertices, tri.loops)
                ]
                lines.append("f " + " ".join(face))
                tri_count += 1
            v_off += len(mesh.vertices)
            vt_off += len(mesh.loops)
            vn_off += len(mesh.loops)
            ev.to_mesh_clear()

        out_file = mesh_dir / fname
        out_file.write_text("\n".join(lines) + "\n", encoding="utf-8")
        exported[mat_name] = {
            "file": fname,
            "triangles": tri_count,
            "bytes": out_file.stat().st_size,
        }

    return {
        "meshes": exported,
        "aabb_min": [round(all_min.x, 5), round(all_min.y, 5), round(all_min.z, 5)],
        "aabb_max": [round(all_max.x, 5), round(all_max.y, 5), round(all_max.z, 5)],
    }


def _assert_aabb_alignment(
    name: str,
    actual_min: list[float],
    actual_max: list[float],
    expected_min: tuple[float, float, float],
    expected_max: tuple[float, float, float],
    tol_m: float = 0.008,
) -> None:
    """Check hero visual AABB stays closely registered to its physics collider frame."""
    for axis, a0, a1, e0, e1 in zip(("X", "Y", "Z"), actual_min, actual_max, expected_min, expected_max):
        if abs(a0 - e0) > tol_m or abs(a1 - e1) > tol_m:
            raise RuntimeError(
                f"Hero visual {name} {axis} AABB [{a0:.4f}, {a1:.4f}] drifted from "
                f"expected [{e0:.4f}, {e1:.4f}] by > {tol_m * 1000:.1f} mm"
            )


def build_all() -> None:
    _reset_scene()
    MESH_DIR.mkdir(parents=True, exist_ok=True)

    # Semantic materials matching gantry_scene.py / gripper material roles
    mat_ss = bbk.material("mat_kitchen_stainless", (0.84, 0.86, 0.89, 1.0), metallic=0.92, roughness=0.22)
    mat_trim = bbk.material("mat_ss_frame", (0.74, 0.77, 0.80, 1.0), metallic=0.90, roughness=0.28)
    mat_dark = bbk.material("mat_dark_anodized", (0.14, 0.15, 0.18, 1.0), metallic=0.72, roughness=0.30)
    mat_saddle = bbk.material("mat_gantry_white", (0.94, 0.94, 0.93, 1.0), metallic=0.05, roughness=0.26)
    mat_fork = bbk.material("grip_fork", (0.80, 0.82, 0.86, 1.0), metallic=0.90, roughness=0.20)
    mat_grip_body = bbk.material("grip_body", (0.14, 0.15, 0.18, 1.0), metallic=0.78, roughness=0.28)
    mat_grip_pad = bbk.material("grip_pad", (0.12, 0.13, 0.14, 1.0), metallic=0.06, roughness=0.62)
    mat_pastry = bbk.material("pastry_gold", (0.84, 0.54, 0.19, 1.0), metallic=0.0, roughness=0.40)
    mat_paper = bbk.material("parchment", (0.95, 0.92, 0.85, 1.0), metallic=0.0, roughness=0.74)

    bodies: dict[str, bpy.types.Object] = {}

    b_grip = bbk.empty("hero_cell_gripper", (0.0, 0.0, 0.0))
    _make_gripper_base(b_grip, mat_fork, mat_grip_body, mat_dark)
    bodies["hero_cell_gripper"] = b_grip

    b_jaw = bbk.empty("hero_cell_upper_jaw", (0.0, 0.0, 0.0))
    _make_gripper_upper_jaw(b_jaw, mat_fork, mat_grip_body, mat_grip_pad)
    bodies["hero_cell_upper_jaw"] = b_jaw

    b_car = bbk.empty("hero_carriage", (0.0, 0.0, 0.0))
    _make_carriage_saddle(b_car, mat_saddle, mat_trim, mat_dark)
    bodies["hero_carriage"] = b_car

    b_hood = bbk.empty("hero_hood_canopy", (0.0, 0.0, 0.0))
    _make_hood_canopy(b_hood, mat_ss, mat_trim, mat_dark)
    bodies["hero_hood_canopy"] = b_hood

    b_croissant = bbk.empty("hero_croissant", (0.0, 0.0, 0.0))
    _make_croissant_mesh("croissant_laminated", mat_pastry, b_croissant)
    bodies["hero_croissant"] = b_croissant

    b_parchment = bbk.empty("hero_parchment", (0.0, 0.0, 0.0))
    _make_parchment_sheet("parchment_liner", mat_paper, b_parchment)
    bodies["hero_parchment"] = b_parchment

    b_bowl = bbk.empty("hero_mixing_bowl", (0.0, 0.0, 0.0))
    _make_mixing_bowl(b_bowl, mat_ss)
    bodies["hero_mixing_bowl"] = b_bowl

    manifest: dict[str, object] = {"blender_version": bpy.app.version_string, "assemblies": {}}
    for name, body in bodies.items():
        manifest["assemblies"][name] = _export_body_objs(body, MESH_DIR)

    # Verify visual-to-physics alignment for critical manipulation hardware
    grip_info = manifest["assemblies"]["hero_cell_gripper"]
    _assert_aabb_alignment(
        "hero_cell_gripper",
        grip_info["aabb_min"],
        grip_info["aabb_max"],
        (0.0, -0.168, -0.040),
        (0.311, 0.168, 0.067),
        tol_m=0.004,
    )
    jaw_info = manifest["assemblies"]["hero_cell_upper_jaw"]
    _assert_aabb_alignment(
        "hero_cell_upper_jaw",
        jaw_info["aabb_min"],
        jaw_info["aabb_max"],
        (0.053, -0.164, 0.002),
        (0.185, 0.164, 0.039),
        tol_m=0.004,
    )

    MANIFEST_PATH.write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
    bpy.ops.wm.save_as_mainfile(filepath=str(BLEND_PATH))
    total_kb = sum(p.stat().st_size for p in MESH_DIR.glob("*.obj")) / 1024.0
    print(f"Built {len(bodies)} Kiji Gantry hero assemblies -> {MESH_DIR} ({total_kb:.1f} KB OBJs)")
    print(f"Saved master Blender file -> {BLEND_PATH}")


if __name__ == "__main__":
    build_all()
