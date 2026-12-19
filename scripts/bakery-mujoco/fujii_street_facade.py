"""Photo-accurate 4-story exterior architecture & Cycles street renders for Fujii Bldg 102 (mukojima-fujii-102)."""

from __future__ import annotations

import math
from pathlib import Path
from typing import Callable

import bmesh
import bpy
from mathutils import Euler, Matrix

from blender_builder_kit import look_at
from fujii_cycles_kit import (
    add_edge_bevel,
    build_blender_olive_rosemary_planter,
    build_mitered_ribbon_polygon,
    configure_physical_tokyo_sky,
    hex_rgba,
    make_architectural_glass_material,
    make_asphalt_pbr,
    make_corrugated_metal_pbr,
    make_neighbor_materials,
    make_pleated_curtain_material,
    make_porch_tile_pbr,
    make_rc_slate_pbr,
    make_tokyo_address_plate_material,
    make_white_grid_tile_pbr,
    offset_polyline_xz,
)


def _add_curved_half_balcony(
    name: str,
    radius: float,
    height: float,
    origin_three: tuple[float, float, float],
    rot_y: float,
    rc_mat: bpy.types.Material,
    rc_dark: bpy.types.Material,
    rail_mat: bpy.types.Material,
    white_soffit_mat: bpy.types.Material,
    parent: bpy.types.Object,
    add_box: Callable,
    add_cyl: Callable,
    create_empty: Callable,
) -> bpy.types.Object:
    """Build the iconic cantilevered half-cylinder RC 2F landing balcony (exact match to Photos 1 & 3)."""
    grp = create_empty(name, origin_three[0], origin_three[1], origin_three[2], rot_y, parent=parent)
    # Build a clean D-shaped half-cylinder solid (curved front along local +Z, flat back along local -Z)
    bm = bmesh.new()
    segs = 20
    pts_2d: list[tuple[float, float]] = [(-radius, -0.18), (radius, -0.18)]
    for i in range(segs + 1):
        ang = (math.pi * i) / segs
        px = radius * math.cos(ang)
        pz = radius * math.sin(ang)
        pts_2d.append((px, pz))
    # In Blender local coords: X = local_x, Y = -local_z, Z = local_y
    bot_verts = [bm.verts.new((px, -pz, 0.0)) for px, pz in reversed(pts_2d)]
    bm.verts.ensure_lookup_table()
    face = bm.faces.new(bot_verts)
    ext_geom = bmesh.ops.extrude_face_region(bm, geom=[face])
    top_verts = [g for g in ext_geom["geom"] if isinstance(g, bmesh.types.BMVert)]
    bmesh.ops.translate(bm, verts=top_verts, vec=(0.0, 0.0, height))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(f"{name}_body_mesh")
    bm.to_mesh(mesh)
    bm.free()
    mesh.materials.append(rc_mat)
    mesh.polygons.foreach_set("use_smooth", [True] * len(mesh.polygons))
    body_obj = bpy.data.objects.new(f"{name}_body", mesh)
    bpy.context.collection.objects.link(body_obj)
    body_obj.parent = grp
    body_obj.matrix_parent_inverse = Matrix.Identity(4)

    # Crisp dark rim collar + white soffit plate underneath the curved overhang
    bm_rim = bmesh.new()
    rim_r = radius + 0.014
    rpts: list[tuple[float, float]] = [(-rim_r, -0.18), (rim_r, -0.18)]
    for i in range(segs + 1):
        ang = (math.pi * i) / segs
        rpts.append((rim_r * math.cos(ang), rim_r * math.sin(ang)))
    rv_bot = [bm_rim.verts.new((px, -pz, -0.055)) for px, pz in reversed(rpts)]
    bm_rim.verts.ensure_lookup_table()
    rface = bm_rim.faces.new(rv_bot)
    rext = bmesh.ops.extrude_face_region(bm_rim, geom=[rface])
    rtop = [g for g in rext["geom"] if isinstance(g, bmesh.types.BMVert)]
    bmesh.ops.translate(bm_rim, verts=rtop, vec=(0.0, 0.0, 0.058))
    bmesh.ops.recalc_face_normals(bm_rim, faces=bm_rim.faces)
    rmesh = bpy.data.meshes.new(f"{name}_soffit_mesh")
    bm_rim.to_mesh(rmesh)
    bm_rim.free()
    rmesh.materials.append(white_soffit_mat)
    rmesh.polygons.foreach_set("use_smooth", [True] * len(rmesh.polygons))
    rim_obj = bpy.data.objects.new(f"{name}_soffit", rmesh)
    bpy.context.collection.objects.link(rim_obj)
    rim_obj.parent = grp
    rim_obj.matrix_parent_inverse = Matrix.Identity(4)

    # Curved pale silver tubular top guard rail along the curved balcony lip
    rail_r = radius - 0.03
    rail_y = height + 0.10
    for i in range(segs):
        a0 = (math.pi * i) / segs
        a1 = (math.pi * (i + 1)) / segs
        x0, z0 = rail_r * math.cos(a0), rail_r * math.sin(a0)
        x1, z1 = rail_r * math.cos(a1), rail_r * math.sin(a1)
        seg_len = math.hypot(x1 - x0, z1 - z0) + 0.008
        seg_rot = -math.atan2(z1 - z0, x1 - x0)
        add_box(
            f"{name}_rail_{i}",
            (seg_len, 0.028, 0.028),
            ((x0 + x1) * 0.5, rail_y, (z0 + z1) * 0.5),
            rail_mat,
            parent=grp,
            rot_y=seg_rot,
        )
    for post_ang in (0.18, math.pi * 0.5, math.pi - 0.18):
        add_cyl(
            f"{name}_post_{post_ang:.2f}",
            0.012,
            0.012,
            0.12,
            (rail_r * math.cos(post_ang), height + 0.05, rail_r * math.sin(post_ang)),
            rail_mat,
            parent=grp,
            vertices=10,
        )
    return grp


def _add_sliding_window_assembly(
    name: str,
    width: float,
    height: float,
    pos_three: tuple[float, float, float],
    rot_y: float,
    frame_mat: bpy.types.Material,
    curtain_mat: bpy.types.Material,
    glass_mat: bpy.types.Material,
    parent: bpy.types.Object,
    add_box: Callable,
    create_empty: Callable,
    safety_bars: bool = False,
    rail_mat: bpy.types.Material | None = None,
    panes: int = 2,
) -> bpy.types.Object:
    """Build a recessed bronze-framed Japanese sliding aluminum window with pleated curtains & optional safety bars."""
    wg = create_empty(name, pos_three[0], pos_three[1], pos_three[2], rot_y, parent=parent)
    # Proud bronze perimeter frame + sheer pleated curtain + Fresnel glass (never occluded by solid RC body!)
    frame_d = 0.076
    bar_t = 0.048
    add_box(f"{name}_top", (width + bar_t, bar_t, frame_d), (0.0, height * 0.5, 0.030), frame_mat, parent=wg)
    add_box(f"{name}_bot", (width + bar_t, bar_t, frame_d), (0.0, -height * 0.5, 0.030), frame_mat, parent=wg)
    add_box(f"{name}_l", (bar_t, height + bar_t, frame_d), (-width * 0.5, 0.0, 0.030), frame_mat, parent=wg)
    add_box(f"{name}_r", (bar_t, height + bar_t, frame_d), (width * 0.5, 0.0, 0.030), frame_mat, parent=wg)
    add_box(f"{name}_curt", (width - 0.04, height - 0.04, 0.012), (0.0, 0.0, 0.014), curtain_mat, parent=wg)
    add_box(f"{name}_glass", (width - 0.02, height - 0.02, 0.010), (0.0, 0.0, 0.036), glass_mat, parent=wg)
    for p_i in range(1, panes):
        mx = -width * 0.5 + (width * p_i) / panes
        add_box(f"{name}_mull_{p_i}", (0.036, height - 0.02, 0.052), (mx, 0.0, 0.042), frame_mat, parent=wg)
    if safety_bars and rail_mat is not None:
        for b_i, by in enumerate((-height * 0.16, -height * 0.34)):
            add_box(f"{name}_sbar_{b_i}", (width + 0.12, 0.026, 0.026), (0.0, by, 0.115), rail_mat, parent=wg)
            for sx in (-width * 0.44, width * 0.44):
                add_box(f"{name}_sbrk_{b_i}_{sx:.2f}", (0.024, 0.024, 0.09), (sx, by, 0.068), rail_mat, parent=wg)
    return wg


def _add_rooftop_railing_segment(
    name: str,
    p0: tuple[float, float],
    p1: tuple[float, float],
    base_y: float,
    rail_h: float,
    rail_mat: bpy.types.Material,
    parent: bpy.types.Object,
    add_box: Callable,
    add_cyl: Callable,
) -> None:
    """Build a crisp 3-bar Japanese rooftop steel guard railing between XZ points p0 and p1."""
    dx, dz = p1[0] - p0[0], p1[1] - p0[1]
    span = math.hypot(dx, dz)
    if span < 0.05:
        return
    rot_y = -math.atan2(dz, dx)
    cx, cz = (p0[0] + p1[0]) * 0.5, (p0[1] + p1[1]) * 0.5
    for idx, frac in enumerate((0.32, 0.66, 1.0)):
        add_box(
            f"{name}_bar_{idx}",
            (span + 0.02, 0.026 if idx == 2 else 0.018, 0.026 if idx == 2 else 0.018),
            (cx, base_y + rail_h * frac, cz),
            rail_mat,
            parent=parent,
            rot_y=rot_y,
        )
    posts = max(2, int(round(span / 0.85)) + 1)
    for k in range(posts):
        t = k / max(1, posts - 1)
        px = p0[0] + dx * t
        pz = p0[1] + dz * t
        add_cyl(f"{name}_post_{k}", 0.012, 0.012, rail_h, (px, base_y + rail_h * 0.5, pz), rail_mat, parent=parent, vertices=10)


def build_and_render_fujii_street_facade(
    plan: dict,
    plan_dir: Path,
    mats: dict,
    scene: bpy.types.Scene,
    *,
    create_empty: Callable,
    add_three_box: Callable,
    add_three_cylinder: Callable,
    add_three_sphere: Callable,
    add_three_polygon_prism: Callable,
    add_three_polygon_prism_tiled: Callable,
    add_sloped_wall_prism: Callable,
    attach_local: Callable,
    make_material: Callable,
) -> tuple[Path, Path]:
    """Build the photo-accurate 4-story Fujii Bldg 102 exterior + reversible KIJI bakery upgrades and render front & storefront views."""
    for obj in list(bpy.data.objects):
        if obj.name.startswith((
            "storefront_",
            "ext_planter_",
            "menu_",
            "column_column-sw-pier",
            "column_column-se-pier",
            "door_door-front-entry",
            "window_window-east-storefront",
            "window_window-south-storefront",
            "window_fujii_",
            "wall_wall-sw-notch",
            "wall_wall-south-tile-pier",
            "wall_wall-south-storefront",
            "wall_wall-east-storefront",
            "wall_wall-east-ne-solid",
        )):
            bpy.data.objects.remove(obj, do_unlink=True)

    # Physically based materials matched to all 5 Street View angles
    rc_mat = make_rc_slate_pbr("FujiiRCSlate")
    rc_dark = make_material("FujiiRCDark", hex_rgba(0x28333F), roughness=0.78, metallic=0.10)
    rc_bronze = make_material("FujiiBronzeSash", hex_rgba(0x36312C), roughness=0.38, metallic=0.68)
    tile_mat = make_white_grid_tile_pbr("FujiiWhiteGridTile")
    porch_mat = make_porch_tile_pbr("FujiiPorchTile")
    asphalt_mat = make_asphalt_pbr("TokyoAsphalt")
    corrugated_mat = make_corrugated_metal_pbr("FujiiCorrugatedMetal")
    road_line_mat = make_material("RoadMarkingWhite", hex_rgba(0xE8E5DC), roughness=0.80)
    oak_door_mat = make_material("ReversibleOakDoorWrap", hex_rgba(0xB38354), roughness=0.38, coat=0.28)
    walnut_mat = make_material("SignWalnut", hex_rgba(0x483121), roughness=0.44, coat=0.22)
    cream_sign_mat = make_material("SignCream", hex_rgba(0xF6F1E6), roughness=0.42)
    addr_blue_mat = make_tokyo_address_plate_material("TokyoAddressBlue")
    rail_silver_mat = make_material("HandrailSilver", hex_rgba(0xBFC8D0), roughness=0.30, metallic=0.76)
    soffit_light_mat = make_material("BalconySoffitLight", hex_rgba(0xCBD2D8), roughness=0.78)
    nb_mats = make_neighbor_materials()
    curtain_mat = make_pleated_curtain_material("UpperCurtainPleated")
    upper_glass_mat = make_architectural_glass_material(
        "UpperWindowGlass",
        tint_hex=0xDCE8EF,
        fresnel_blend=0.20,
        base_reflect=0.07,
        roughness=0.025,
    )
    clear_picture_glass = make_architectural_glass_material(
        "PictureWindowGlass",
        tint_hex=0xF3FAFC,
        fresnel_blend=0.15,
        base_reflect=0.04,
        roughness=0.012,
    )
    warm_glow_mat = make_material(
        "BakeryWarmGlow",
        hex_rgba(0xFFE9BF),
        roughness=0.2,
        emission_rgba=hex_rgba(0xFFC870),
        emission_strength=7.2,
    )

    ext = create_empty("fujii_exterior_facade", 0.0, 0.0, 0.0)

    # Exact street axes from bakery-room.ts:
    # South street tangent: (-1.05, 3.12) -> (1.40, 3.60)
    # East street tangent:  (1.40, 3.60)  -> (2.52, -1.18)
    s_dx, s_dz = 1.40 - (-1.05), 3.60 - 3.12
    s_len = math.hypot(s_dx, s_dz)
    s_tx, s_tz = s_dx / s_len, s_dz / s_len
    s_nx, s_nz = -s_tz, s_tx
    s_rot_y = -math.atan2(s_dz, s_dx)

    e_dx, e_dz = 1.40 - 2.52, 3.60 - (-1.18)
    e_len = math.hypot(e_dx, e_dz)
    e_rot_y = -math.atan2(e_dz, e_dx)

    # Local group aligned to the south street (origin at left edge of white-tiled wall (-1.05, 0, 3.12)):
    #   local +X = East along south street, local -X = West across porch -> pier -> LEFT STAIRCASE
    #   local +Z = Outward toward south street
    south_grp = create_empty("fujii_south_street_frame", -1.05, 0.0, 3.12, s_rot_y, parent=ext)

    # =========================================================================
    # 1. Corner 6 m Public Tokyo Road, Monolithic Concrete Curb, Ramps & Drain
    # =========================================================================
    add_three_box("road_asphalt", (900.0, 0.08, 900.0), (0.0, -0.09, -200.0), asphalt_mat, parent=ext, world_uv_per_m=0.45)
    add_three_box("road_line_south", (80.0, 0.008, 0.14), (-2.2, -0.046, 1.92), road_line_mat, parent=south_grp)
    add_three_box(
        "road_line_east",
        (260.0, 0.008, 0.14),
        (3.20 - 120.0 * (e_dx / e_len), -0.0445, 0.90 - 120.0 * (e_dz / e_len)),
        road_line_mat,
        parent=ext,
        rot_y=e_rot_y,
    )
    add_three_box("road_stop_bar", (0.34, 0.008, 2.3), (4.25, -0.0445, 3.90), road_line_mat, parent=ext, rot_y=e_rot_y)

    # Continuous monolithic concrete street curb wrapping seamlessly around SE corner down the east frontage
    se_curb_line = [[0.48, 3.418], [1.40, 3.60], [3.10, -3.65]]
    curb_obj = add_edge_bevel(
        add_three_polygon_prism_tiled(
            "street_curb_se_monolith",
            build_mitered_ribbon_polygon(se_curb_line, 0.185, 0.04),
            -0.062,
            0.104,
            nb_mats["concrete_curb"],
            uv_per_m=0.8,
            triangulate=False,
        ),
        width=0.006,
    )
    curb_obj.parent = ext

    # Two textured curb driveway ramp plates along the recessed SW porch lip + storm drain grate beside planter
    for r_i, rx in enumerate((-1.42, -0.66)):
        add_edge_bevel(
            add_three_box(f"street_curb_ramp_{r_i}", (0.58, 0.026, 0.20), (rx, -0.030, 0.58), nb_mats["ramp_plate"], parent=south_grp, rot_x=0.16),
            width=0.003,
        )
    drain_grp = create_empty("street_drain_grate", -0.06, -0.046, 0.84, 0.0, parent=south_grp)
    add_three_box("drain_frame", (0.36, 0.010, 0.24), (0.0, 0.0, 0.0), nb_mats["drain_grate"], parent=drain_grp)
    for bar_i in range(-4, 5):
        add_three_box(f"drain_bar_{bar_i}", (0.012, 0.014, 0.20), (bar_i * 0.036, 0.003, 0.0), rc_dark, parent=drain_grp)

    # =========================================================================
    # 2. 1F Recessed SW White-Tiled Entry Porch + Left Slate-Navy RC Pier
    # =========================================================================
    # Dark-gray 15 cm square tiled floor running continuously across the porch AND left stair entrance (Photo 1!)
    add_three_box("sw_porch_floor", (2.52, 0.07, 1.32), (-1.22, -0.015, -0.18), porch_mat, parent=south_grp, uv_repeat=(2.52 * 1.15, 1.32 * 1.15))
    add_edge_bevel(add_three_box("sw_porch_curb", (2.54, 0.08, 0.12), (-1.22, -0.032, 0.45), nb_mats["concrete_curb"], parent=south_grp), width=0.007)

    # Left slate-navy RC pier separating the recessed porch from the parallel-to-street left staircase (Photo 1 & 2!)
    add_edge_bevel(add_three_box("sw_porch_left_pier", (0.38, 2.74, 0.96), (-1.58, 1.37, -0.18), rc_mat, parent=south_grp, uv_repeat=(0.55, 1.9)), width=0.007)

    # Porch back wall: solid sealed dark utility recess (left), white-tiled mid-panel + vent, oak-wrapped glass entry door (right)
    add_three_box("sw_utility_niche_back", (0.94, 2.74, 0.24), (-1.22, 1.37, -0.94), rc_dark, parent=south_grp)
    add_three_box("sw_utility_side_seal", (0.14, 2.74, 0.72), (-1.42, 1.37, -0.62), rc_dark, parent=south_grp)
    add_three_box("sw_utility_door", (0.48, 2.06, 0.06), (-1.14, 1.03, -0.82), rc_dark, parent=south_grp)
    add_three_box("sw_utility_notice", (0.09, 0.13, 0.01), (-1.18, 1.28, -0.78), cream_sign_mat, parent=south_grp)
    add_three_box("sw_porch_mid_tile_wall", (0.28, 2.70, 0.24), (-0.82, 1.35, -0.78), tile_mat, parent=south_grp, uv_repeat=(0.45, 3.4))
    add_three_box("sw_porch_mid_tile_side", (0.12, 2.70, 0.28), (-0.94, 1.35, -0.84), tile_mat, parent=south_grp, uv_repeat=(0.45, 3.4))
    add_three_box("sw_porch_vent_cap", (0.14, 0.14, 0.03), (-0.82, 0.34, -0.65), rail_silver_mat, parent=south_grp)

    # Reversible upgrade: warm oak-wrapped glass entry door recessed cleanly behind the white-tiled wall
    add_three_box("entry_door_oak_frame_l", (0.085, 2.12, 0.07), (-0.64, 1.06, -0.74), oak_door_mat, parent=south_grp)
    add_three_box("entry_door_oak_frame_r", (0.085, 2.12, 0.07), (-0.04, 1.06, -0.74), oak_door_mat, parent=south_grp)
    add_three_box("entry_door_oak_top", (0.68, 0.11, 0.07), (-0.34, 2.065, -0.74), oak_door_mat, parent=south_grp)
    add_three_box("entry_door_oak_kick", (0.68, 0.32, 0.07), (-0.34, 0.16, -0.74), oak_door_mat, parent=south_grp)
    add_three_box("entry_door_oak_glass", (0.50, 1.65, 0.016), (-0.34, 1.15, -0.74), clear_picture_glass, parent=south_grp)
    add_three_cylinder("entry_door_brass_pull", 0.011, 0.011, 0.40, (-0.57, 1.06, -0.69), mats["brass"], parent=south_grp, vertices=16)

    # White-tiled porch header/lintel band spanning cleanly across the top of the porch
    add_three_box("sw_porch_tile_lintel_front", (1.42, 0.56, 0.14), (-0.70, 2.44, 0.02), tile_mat, parent=south_grp, uv_repeat=(1.78, 0.70))
    add_three_box("sw_porch_tile_back_top", (0.76, 0.58, 0.18), (-0.36, 2.42, -0.74), tile_mat, parent=south_grp, uv_repeat=(1.0, 0.72))
    add_three_box("sw_porch_tile_ceiling", (1.44, 0.08, 0.92), (-0.70, 2.68, -0.36), tile_mat, parent=south_grp, uv_repeat=(1.8, 1.15))

    # Warm porch sconce glow illuminating the white-tiled recessed alcove
    sconce_globe = add_three_sphere("alcove_sconce_globe", 0.052, (-0.82, 2.08, -0.62), warm_glow_mat, parent=south_grp)
    sconce_globe.data.polygons.foreach_set("use_smooth", [True] * len(sconce_globe.data.polygons))
    bpy.ops.object.light_add(type="POINT", location=(-1.62, -2.72, 2.22))
    alcove_pt = bpy.context.active_object
    alcove_pt.name = "AlcoveWarmSconceLight"
    alcove_pt.data.energy = 68.0
    alcove_pt.data.color = hex_rgba(0xFFCF82)[:3]
    alcove_pt.data.shadow_soft_size = 0.22

    # Prominent full-height white-tiled wall directly to the right of the entry door + brass hose bib
    white_wall_poly = [
        [-1.05, 2.34],
        [-0.90, 2.34],
        [-0.90, 2.98],
        [-0.12, 3.14],
        [-0.12, 3.36],
        [-1.05, 3.18],
    ]
    add_edge_bevel(add_three_polygon_prism_tiled("fujii_white_tiled_wall", white_wall_poly, 0.0, 2.74, tile_mat, uv_per_m=1.25, triangulate=False), width=0.004)
    add_three_cylinder("porch_hose_bib", 0.015, 0.015, 0.09, (-1.09, 0.30, 2.96), mats["brass"], parent=ext, axis="X", vertices=12)

    # Built-in angled 2-facet white-tiled corner planter box + branching 3D olive & rosemary flora
    planter_poly = [
        [-1.05, 3.18],
        [-0.12, 3.36],
        [ 0.56, 3.49],
        [ 0.64, 3.84],
        [-0.08, 3.98],
        [-1.05, 3.78],
    ]
    add_edge_bevel(add_three_polygon_prism_tiled("fujii_planter_box", planter_poly, 0.0, 0.72, tile_mat, uv_per_m=1.25, triangulate=False), width=0.005)
    planter_soil_poly = [
        [-0.98, 3.24],
        [-0.12, 3.41],
        [ 0.48, 3.53],
        [ 0.54, 3.78],
        [-0.08, 3.90],
        [-0.98, 3.72],
    ]
    add_three_polygon_prism("fujii_planter_soil", planter_soil_poly, 0.66, 0.07, mats["soil"])
    build_blender_olive_rosemary_planter("fujii_facade_flora", mats["trunk"], parent=ext, high_detail=True)

    # =========================================================================
    # 3. ACCURATE PARALLEL-TO-STREET LEFT EXTERIOR STAIRCASE (Photos 1 & 2!)
    #    Climbs UP FROM RIGHT TO LEFT (-X) parallel to the south street, with:
    #    - 3 bottom tiled entry steps tucked left of the left porch pier
    #    - Iconic cantilevered sloped RC stair wall with vertical notch & 2F block
    #    - Dark corrugated vertical-ribbed metal under-stair cabinet & padlocked door
    #    - Pale silver square steel handrail along the sloped concrete parapet
    #    - Recessed dark 2F landing wall + glowing globe sconce + 3 mailboxes
    #    - Cantilevered curved half-cylinder 2F balcony directly above the stair entry!
    # =========================================================================
    # 3 bottom dark-gray tiled entry steps rising back into the stair landing (Photo 1)
    for st_i in range(3):
        add_three_box(
            f"left_stair_entry_step_{st_i}",
            (0.72, 0.16, 0.30),
            (-2.12, 0.08 + st_i * 0.16, -0.04 - st_i * 0.28),
            porch_mat,
            parent=south_grp,
            uv_repeat=(0.8, 0.35),
        )
    # Main flight steps climbing UP-LEFT behind the parapet wall (visible through the open stair gap)
    for st_i in range(9):
        add_three_box(
            f"left_stair_flight_step_{st_i}",
            (0.24, 0.24, 0.88),
            (-2.55 - st_i * 0.22, 0.60 + st_i * 0.21, -0.45),
            rc_dark,
            parent=south_grp,
        )

    # Iconic cantilevered diagonal RC stair parapet wall with vertical architectural notch & upper 2F landing block!
    left_stair_profile = [
        (-2.46, 0.00),
        (-2.46, 1.46),
        (-4.16, 3.04),
        (-4.16, 2.24),
        (-4.32, 2.24),
        (-4.32, 3.18),
        (-5.26, 3.68),
        (-5.26, 2.12),
        (-4.48, 2.12),
        (-2.46, 0.34),
    ]
    add_edge_bevel(
        add_sloped_wall_prism("left_stair_parapet_rc", left_stair_profile, 0.22, (0.0, 0.0, 0.16), 0.0, rc_mat, parent=south_grp, uv_per_m=0.65),
        width=0.006,
    )

    # Pale silver-gray square steel handrail along BOTH the main sloped stair parapet & upper block (Photo 1!)
    for hr_i, (p0, p1) in enumerate((
        ((-2.46, 1.59), (-4.16, 3.17)),
        ((-4.32, 3.31), (-5.26, 3.81)),
    )):
        hdx, hdy = p1[0] - p0[0], p1[1] - p0[1]
        hlen = math.hypot(hdx, hdy)
        hang = math.atan2(hdy, hdx)
        add_three_box(
            f"left_stair_handrail_{hr_i}",
            (hlen + 0.04, 0.036, 0.036),
            ((p0[0] + p1[0]) * 0.5, (p0[1] + p1[1]) * 0.5, 0.16),
            rail_silver_mat,
            parent=south_grp,
            rot_z_three=hang,
        )
        for t in (0.08, 0.50, 0.92):
            add_three_cylinder(
                f"left_stair_post_{hr_i}_{t:.2f}",
                0.012,
                0.012,
                0.14,
                (p0[0] + hdx * t, p0[1] + hdy * t - 0.06, 0.16),
                rail_silver_mat,
                parent=south_grp,
                vertices=10,
            )

    # Corrugated dark slate-blue vertical metal siding & padlocked cabinet door tucked neatly under the sloped stairs!
    corrugated_profile = [
        (-4.36, 0.00),
        (-2.54, 0.00),
        (-2.54, 0.38),
        (-4.36, 2.04),
    ]
    add_sloped_wall_prism("left_understair_corrugated", corrugated_profile, 0.88, (0.0, 0.0, -0.34), 0.0, corrugated_mat, parent=south_grp, uv_per_m=1.65)
    # Framed padlocked storage door proud by 1.5 cm on the corrugated metal face
    add_three_box("left_understair_door_frame", (0.94, 1.12, 0.035), (-3.80, 0.57, 0.11), rc_dark, parent=south_grp)
    add_three_box("left_understair_door_leaf", (0.86, 1.04, 0.025), (-3.80, 0.57, 0.125), corrugated_mat, parent=south_grp, uv_repeat=(1.45, 1.75))
    add_three_box("left_understair_padlock", (0.045, 0.075, 0.035), (-3.41, 0.68, 0.145), rail_silver_mat, parent=south_grp)

    # Recessed dark 1F/2F stair hall back wall behind the left stairs + glowing sconce + 3 white mailboxes + 2F window
    add_three_box("left_stair_back_wall", (3.65, 5.56, 0.24), (-3.50, 2.78, -1.04), rc_mat, parent=south_grp, uv_repeat=(2.2, 3.4))
    add_three_box("left_stair_alcove_dark", (1.20, 2.15, 0.20), (-4.75, 1.08, -0.82), rc_dark, parent=south_grp)
    add_three_box("left_stair_boundary_wall", (0.18, 1.85, 1.15), (-5.20, 0.92, -0.28), nb_mats["concrete_curb"], parent=south_grp)
    # 3 stacked brushed-steel mailboxes + dark service door + warm glowing globe sconce right below the curved balcony!
    for mb_i in range(3):
        add_three_box(f"left_stair_mailbox_{mb_i}", (0.28, 0.14, 0.06), (-3.68, 3.25 + mb_i * 0.20, -0.90), rail_silver_mat, parent=south_grp)
    add_three_box("left_stair_service_door", (0.72, 2.02, 0.06), (-2.18, 1.65, -0.90), rc_dark, parent=south_grp)
    s_globe = add_three_sphere("left_stair_wall_sconce", 0.058, (-2.20, 2.66, -0.84), warm_glow_mat, parent=south_grp)
    s_globe.data.polygons.foreach_set("use_smooth", [True] * len(s_globe.data.polygons))
    # 2F Nail Salon window recessed behind & left of the curved balcony (Photo 1 & 2)
    _add_sliding_window_assembly(
        "fujii_2f_left_recess_win",
        1.12,
        1.24,
        (-3.26, 4.46, -0.92),
        0.0,
        rc_bronze,
        curtain_mat,
        upper_glass_mat,
        south_grp,
        add_three_box,
        create_empty,
    )
    # Iconic cantilevered curved half-cylinder 2F balcony directly above the left stair entrance (Photo 1 & 2!)
    _add_curved_half_balcony(
        "fujii_2f_left_curved_balcony",
        0.54,
        1.14,
        (-2.14, 2.98, -0.36),
        0.0,
        rc_mat,
        rc_dark,
        rail_silver_mat,
        soffit_light_mat,
        south_grp,
        add_three_box,
        add_three_cylinder,
        create_empty,
    )

    # =========================================================================
    # 4. 1F Monolithic Cast-in-Place SE Corner Shell + Frameless Corner Window
    # =========================================================================
    se_full_line = [[-0.14, 3.296], [1.40, 3.60], [2.53, -1.22]]
    se_win_line = [[-0.12, 3.30], [1.40, 3.60], [2.15, 0.41]]
    se_glass_line = [[-0.10, 3.304], [1.40, 3.60], [2.14, 0.45]]
    ne_pier_line = [[2.14, 0.45], [2.53, -1.22]]

    spandrel_obj = add_edge_bevel(
        add_three_polygon_prism_tiled(
            "fujii_se_rc_spandrel",
            build_mitered_ribbon_polygon(se_full_line, 0.14, -0.10),
            0.0,
            0.92,
            rc_mat,
            uv_per_m=0.65,
            triangulate=False,
        ),
        width=0.005,
    )
    spandrel_obj.parent = ext
    lintel_obj = add_edge_bevel(
        add_three_polygon_prism_tiled(
            "fujii_se_rc_lintel",
            build_mitered_ribbon_polygon(se_full_line, 0.14, -0.10),
            2.18,
            0.56,
            rc_mat,
            uv_per_m=0.65,
            triangulate=False,
        ),
        width=0.005,
    )
    lintel_obj.parent = ext
    ne_pier_obj = add_three_polygon_prism_tiled(
        "east_ne_solid_rc",
        build_mitered_ribbon_polygon(ne_pier_line, 0.14, -0.10),
        0.918,
        1.264,
        rc_mat,
        uv_per_m=0.65,
        triangulate=False,
    )
    ne_pier_obj.parent = ext

    sill_obj = add_edge_bevel(
        add_three_polygon_prism_tiled(
            "fujii_se_sill_frame",
            build_mitered_ribbon_polygon(se_win_line, 0.146, -0.092),
            0.900,
            0.046,
            rc_dark,
            uv_per_m=1.0,
            triangulate=False,
        ),
        width=0.003,
    )
    sill_obj.parent = ext
    head_obj = add_edge_bevel(
        add_three_polygon_prism_tiled(
            "fujii_se_head_frame",
            build_mitered_ribbon_polygon(se_win_line, 0.142, -0.092),
            2.154,
            0.046,
            rc_dark,
            uv_per_m=1.0,
            triangulate=False,
        ),
        width=0.003,
    )
    head_obj.parent = ext

    add_three_box("south_left_jamb", (0.055, 1.24, 0.21), (-0.10, 1.55, 3.304), rc_dark, parent=ext, rot_y=s_rot_y)
    add_three_box("east_right_jamb", (0.055, 1.24, 0.21), (2.14, 1.55, 0.45), rc_dark, parent=ext, rot_y=e_rot_y)
    glass_l_obj = add_three_polygon_prism_tiled(
        "fujii_se_corner_pic_glass",
        build_mitered_ribbon_polygon(se_glass_line, 0.008, -0.008),
        0.944,
        1.212,
        clear_picture_glass,
        uv_per_m=0.5,
    )
    glass_l_obj.parent = ext
    add_three_box("se_corner_glass_seam", (0.007, 1.212, 0.007), (1.40, 1.55, 3.60), rc_dark, parent=ext)

    ew_cx, ew_cz = (1.40 + 2.14) * 0.5, (3.60 + 0.45) * 0.5
    e_win_grp = create_empty("fujii_east_window_wall", ew_cx, 0.0, ew_cz, e_rot_y, parent=ext)

    # Flush Sumida-ku blue enamel address plate at SE miter corner + 2 round wall vents + vertical painted conduit pipe (Photo 3!)
    se_outer_pt = offset_polyline_xz(se_full_line, 0.14)[1]
    add_three_box(
        "tokyo_addr_plate",
        (0.085, 0.44, 0.016),
        (se_outer_pt[0] - 0.058 * s_tx + 0.010 * s_nx, 2.42, se_outer_pt[1] - 0.058 * s_tz + 0.010 * s_nz),
        addr_blue_mat,
        parent=ext,
        rot_y=s_rot_y,
        uv_repeat=(1.0, 1.0),
    )
    for v_i, v_off in enumerate((-1.42, 1.32)):
        add_three_box(f"east_wall_vent_{v_i}", (0.13, 0.13, 0.045), (v_off, 2.42, -0.155), rc_dark, parent=e_win_grp)
    # Painted vertical rainwater/conduit pipe running from 3F roof down along the east wall (Photo 2 & 3!)
    add_three_cylinder("east_downspout_upper", 0.026, 0.026, 5.95, (2.11, 5.45, 1.32), rc_mat, parent=ext, vertices=12)
    add_three_cylinder("east_downspout_lower", 0.026, 0.026, 2.52, (2.30, 1.26, 0.44), rc_mat, parent=ext, vertices=12)

    add_three_polygon_prism("fujii_1f_ceiling", plan["polygon"], 2.68, 0.14, mats["wall_int"])

    # =========================================================================
    # 5. Reversible 1F Bakery Upgrades (Warm 2700K Interior Showcase, Spotlights, KIJI Plaque & A-Frame)
    # =========================================================================
    ew_disp = create_empty("east_window_pastry_ledge", 1.72, 0.0, 1.88, e_rot_y, parent=ext)
    add_three_box("ew_ledge_base", (2.60, 0.90, 0.42), (0.0, 0.45, 0.30), mats["wainscot"], parent=ew_disp)
    add_three_box("ew_ledge_marble", (2.65, 0.04, 0.46), (0.0, 0.92, 0.30), mats["marble"], parent=ew_disp)
    add_three_box("ew_ledge_glass_riser", (2.26, 0.34, 0.38), (0.0, 1.11, 0.30), clear_picture_glass, parent=ew_disp)
    add_three_box("ew_ledge_brass_bar", (2.30, 0.018, 0.40), (0.0, 1.29, 0.30), mats["brass"], parent=ew_disp)
    add_three_box("ew_ledge_led", (2.15, 0.012, 0.025), (0.0, 1.27, 0.24), warm_glow_mat, parent=ew_disp)
    for t_i, tx in enumerate((-0.82, -0.28, 0.28, 0.82)):
        add_three_box(f"ew_pastry_tray_{t_i}", (0.36, 0.014, 0.28), (tx, 0.95, 0.30), mats["brass"], parent=ew_disp)
        for px in (-0.09, 0.0, 0.09):
            for pz in (-0.06, 0.06):
                add_three_box(
                    f"ew_financier_{t_i}_{px}_{pz}",
                    (0.068, 0.032, 0.044),
                    (tx + px, 0.975, 0.30 + pz),
                    mats["pastry_gold"],
                    parent=ew_disp,
                )
        add_three_box(f"ew_ballotin_{t_i}", (0.20, 0.075, 0.13), (tx, 1.15, 0.30), mats["gift_box"], parent=ew_disp)
        add_three_box(f"ew_ballotin_rib_{t_i}", (0.205, 0.078, 0.018), (tx, 1.15, 0.30), mats["brass"], parent=ew_disp)

    for l_i, (lx, lz, energy) in enumerate(((0.52, 2.70, 320.0), (1.35, 1.75, 350.0), (0.70, 0.35, 200.0))):
        bpy.ops.object.light_add(type="AREA", location=(lx, -lz, 2.24))
        int_l = bpy.context.active_object
        int_l.name = f"InteriorBakeryGlow_{l_i}"
        int_l.data.energy = energy
        int_l.data.size = 1.25
        int_l.data.color = hex_rgba(0xFFC56C)[:3]
        int_l.rotation_euler = Euler((0.0, 0.0, 0.0), "XYZ")
    for p_i, (px, pz) in enumerate(((0.62, 2.86), (1.28, 2.08))):
        add_three_cylinder(f"int_pendant_cord_{p_i}", 0.005, 0.005, 0.70, (px, 2.30, pz), rc_dark, parent=ext, vertices=8)
        add_three_cylinder(f"int_pendant_shade_{p_i}", 0.032, 0.125, 0.11, (px, 1.92, pz), mats["brass"], parent=ext, vertices=20)
        add_three_sphere(f"int_pendant_bulb_{p_i}", 0.036, (px, 1.87, pz), warm_glow_mat, parent=ext)

    for sp_i, sp_off in enumerate((-0.42, 0.62)):
        sp_group = create_empty(f"ext_brass_spot_{sp_i}", sp_off, 2.30, -0.22, 0.0, parent=e_win_grp)
        add_three_box(f"ext_spot_base_{sp_i}", (0.055, 0.055, 0.04), (0.0, 0.0, 0.08), mats["brass"], parent=sp_group)
        add_three_cylinder(f"ext_spot_arm_{sp_i}", 0.008, 0.008, 0.15, (0.0, 0.0, 0.0), mats["brass"], parent=sp_group, axis="X", vertices=12)
        add_three_cylinder(f"ext_spot_hood_{sp_i}", 0.030, 0.062, 0.10, (0.0, -0.05, -0.08), mats["brass"], parent=sp_group, vertices=18)
        add_three_sphere(f"ext_spot_bulb_{sp_i}", 0.026, (0.0, -0.09, -0.08), warm_glow_mat, parent=sp_group)

    # Vertical walnut & brass KIJI corner plaque mounted right where the dark vertical plaque sits at the edge of the white-tiled wall
    sign_grp = create_empty("fujii_corner_sign", 0.02, 2.42, 3.45, s_rot_y, parent=ext)
    add_edge_bevel(add_three_box("sign_walnut_back", (0.28, 0.48, 0.036), (0.0, 0.0, 0.0), walnut_mat, parent=sign_grp), width=0.004)
    add_three_box("sign_brass_frame", (0.30, 0.50, 0.022), (0.0, 0.0, -0.008), mats["brass"], parent=sign_grp)
    add_three_box("sign_cream_plaque", (0.20, 0.36, 0.012), (0.0, 0.0, 0.022), cream_sign_mat, parent=sign_grp)
    bpy.ops.object.text_add(location=(0.0, 0.0, 0.0))
    txt = bpy.context.active_object
    txt.name = "fujii_sign_text"
    txt.data.body = "KIJI"
    txt.data.align_x = "CENTER"
    txt.data.align_y = "CENTER"
    txt.data.size = 0.075
    txt.data.extrude = 0.004
    txt.data.space_character = 1.20
    txt.data.materials.append(walnut_mat)
    attach_local(txt, sign_grp, 0.0, 0.02, 0.029, (math.pi * 0.5, 0.0, 0.0))

    # Reversible sidewalk A-frame tucked neatly on the far left beside the corrugated stair cabinet (exact spot from Photo 2!)
    aframe = create_empty("fujii_aframe", -4.75, -0.045, 0.52, 0.16, parent=south_grp)
    for idx, z_sign in enumerate((-1.0, 1.0)):
        add_edge_bevel(add_three_box(f"aframe_panel_{idx}", (0.44, 0.66, 0.026), (0.0, 0.33, z_sign * 0.10), oak_door_mat, parent=aframe, rot_x=z_sign * -0.18), width=0.003)
        add_three_box(f"aframe_card_{idx}", (0.35, 0.48, 0.008), (0.0, 0.35, z_sign * 0.116), cream_sign_mat, parent=aframe, rot_x=z_sign * -0.18)
    add_three_cylinder("aframe_hinge", 0.010, 0.010, 0.46, (0.0, 0.65, 0.0), mats["brass"], parent=aframe, axis="X", vertices=12)
    bpy.ops.object.text_add(location=(0.0, 0.0, 0.0))
    atxt = bpy.context.active_object
    atxt.name = "aframe_menu_text"
    atxt.data.body = "KIJI\n\nFINANCIER\nESPRESSO"
    atxt.data.align_x = "CENTER"
    atxt.data.align_y = "CENTER"
    atxt.data.size = 0.044
    atxt.data.extrude = 0.002
    atxt.data.space_line = 1.25
    atxt.data.materials.append(walnut_mat)
    attach_local(atxt, aframe, 0.0, 0.36, 0.123, (math.pi * 0.5 - 0.18, 0.0, 0.0))

    # =========================================================================
    # 6. ACCURATE RIGHT (EAST) EXTERIOR STAIRCASE + CURVED 2F BALCONY (Photo 3!)
    # =========================================================================
    east_stair_grp = create_empty("fujii_east_stair_frame", 2.023, 0.0, 1.553, e_rot_y, parent=ext)
    # Local +X points SOUTH toward SE corner, local -X points NORTH down side lane, local -Z points OUTWARD EAST.
    # Place outer face of parapet at local z=0.0 (center z=+0.12, thickness=0.24) so it is 100% flush with 1F/3F east RC!
    east_stair_profile = [
        (-2.68, 0.00),
        ( 0.06, 0.00),
        ( 0.06, 4.18),
        (-0.62, 4.18),
        (-2.68, 2.18),
    ]
    add_edge_bevel(
        add_sloped_wall_prism("east_stair_parapet_rc", east_stair_profile, 0.24, (0.0, 0.0, 0.12), 0.0, rc_mat, parent=east_stair_grp, uv_per_m=0.65),
        width=0.006,
    )
    # Pale silver square handrail running along the sloped top of the right stair parapet (Photo 3)
    er_p0, er_p1 = (-0.62, 4.30), (-2.68, 2.30)
    er_dx, er_dy = er_p1[0] - er_p0[0], er_p1[1] - er_p0[1]
    er_len = math.hypot(er_dx, er_dy)
    add_three_box(
        "east_stair_handrail",
        (er_len + 0.06, 0.036, 0.036),
        ((er_p0[0] + er_p1[0]) * 0.5, (er_p0[1] + er_p1[1]) * 0.5, 0.12),
        rail_silver_mat,
        parent=east_stair_grp,
        rot_z_three=math.atan2(er_dy, er_dx),
    )
    # 3 wide concrete entrance steps at the north end of the right staircase + low privacy wing wall with pipe rail (Photo 3!)
    for st_i in range(3):
        add_three_box(
            f"east_stair_entry_step_{st_i}",
            (0.96, 0.18, 0.34),
            (-3.16, 0.09 + st_i * 0.18, 0.08 + st_i * 0.30),
            nb_mats["concrete_curb"],
            parent=east_stair_grp,
        )
    add_edge_bevel(add_three_box("east_stair_low_wing_wall", (0.24, 1.48, 1.32), (-3.76, 0.74, 0.62), rc_mat, parent=east_stair_grp), width=0.006)
    add_three_box("east_stair_wing_rail", (0.032, 0.032, 1.22), (-3.76, 1.60, 0.62), rail_silver_mat, parent=east_stair_grp)
    # Recessed 1F/2F east landing wall (sealed down to ground so open east street never peeks under stairs) + curved balcony
    add_three_box("east_2f_recess_wall", (3.85, 5.56, 0.24), (-1.92, 2.78, 1.04), rc_mat, parent=east_stair_grp, uv_repeat=(2.2, 3.4))
    _add_curved_half_balcony(
        "fujii_2f_east_curved_balcony",
        0.54,
        1.14,
        (-2.05, 3.12, 0.22),
        math.pi,
        rc_mat,
        rc_dark,
        rail_silver_mat,
        soffit_light_mat,
        east_stair_grp,
        add_three_box,
        add_three_cylinder,
        create_empty,
    )

    # =========================================================================
    # 7. FULL 2F + 3F + 4F ROOFTOP MASSING (EXACT 3-FACET BAY FROM PHOTOS 2 & 4!)
    # =========================================================================
    # Align V0 directly with the left-front corner of sw_porch_left_pier (-1.77, +0.28 in south_grp):
    v0 = (-1.05 - 1.77 * s_tx + 0.28 * s_nx, 3.12 - 1.77 * s_tz + 0.28 * s_nz)
    v1 = (-0.98, 3.60)
    v2 = (se_outer_pt[0], se_outer_pt[1])
    v3 = (2.023, 1.553)

    # 2F 3-facet chamfered bay body (y=2.72..5.52)
    f2_poly = [
        [-2.85, -3.55],
        [ 1.38, -3.35],
        [ 2.66, -1.18],
        [ v3[0], v3[1]],
        [ v2[0], v2[1]],
        [ v1[0], v1[1]],
        [ v0[0], v0[1]],
    ]
    add_edge_bevel(add_three_polygon_prism("fujii_2f_body", f2_poly, 2.72, 2.80, rc_mat, world_uv_per_m=0.65), width=0.008)
    add_three_polygon_prism("fujii_2f_soffit_trim", f2_poly, 2.68, 0.05, rc_dark, world_uv_per_m=0.65)

    # 3F FULL-WIDTH body (y=5.52..8.35) — bridges across BOTH the left stairs (Photo 2!) AND the right stairs!
    f3_left_front = (-1.05 - 5.26 * s_tx + 0.27 * s_nx, 3.12 - 5.26 * s_tz + 0.27 * s_nz)
    f3_left_back = (f3_left_front[0] - 5.6 * s_nx, f3_left_front[1] - 5.6 * s_nz)
    # Exact collinear extension along outer east wall to match north end of east staircase (~3.85 m past v3):
    e_unit_x = (2.6563 - se_outer_pt[0]) / math.hypot(2.6563 - se_outer_pt[0], -1.1481 - se_outer_pt[1])
    e_unit_z = (-1.1481 - se_outer_pt[1]) / math.hypot(2.6563 - se_outer_pt[0], -1.1481 - se_outer_pt[1])
    f3_east_north = (se_outer_pt[0] + 6.10 * e_unit_x, se_outer_pt[1] + 6.10 * e_unit_z)
    f3_poly = [
        [f3_left_back[0], f3_left_back[1]],
        [ 1.45, -3.55],
        [f3_east_north[0], f3_east_north[1]],
        [ v2[0], v2[1]],
        [ v1[0], v1[1]],
        [ v0[0], v0[1]],
        [f3_left_front[0], f3_left_front[1]],
    ]
    add_edge_bevel(add_three_polygon_prism("fujii_3f_body", f3_poly, 5.52, 2.84, rc_mat, world_uv_per_m=0.65), width=0.008)
    add_edge_bevel(add_three_polygon_prism("fujii_rooftop_parapet", f3_poly, 8.36, 0.34, rc_mat, world_uv_per_m=0.65), width=0.007)
    penthouse_poly = [
        [-4.20, -2.20],
        [ 1.20, -2.10],
        [ 1.95,  0.40],
        [ 0.90,  2.65],
        [-1.10,  2.55],
        [-4.20,  1.40],
    ]
    add_edge_bevel(add_three_polygon_prism("fujii_4f_penthouse", penthouse_poly, 8.68, 1.35, rc_mat, world_uv_per_m=0.65), width=0.008)

    # Crisp horizontal concrete expansion-joint reveal grooves at 2F/3F floor lines (exact match to Photos 2, 3, 4!)
    groove_line = [v0, v1, v2, v3]
    for g_idx, gy in enumerate((3.14, 5.51, 6.12, 8.34)):
        g_line = [f3_left_front, v0, v1, v2, f3_east_north] if gy >= 5.5 else groove_line
        g_obj = add_three_polygon_prism_tiled(
            f"fujii_floor_groove_{g_idx}",
            build_mitered_ribbon_polygon(g_line, 0.008, -0.014),
            gy,
            0.022,
            rc_dark,
            uv_per_m=1.0,
        )
        g_obj.parent = ext

    # 2F 3-facet continuous ribbon bay windows (y=3.94..5.22) wrapping seamlessly across Facets 1, 2 & 3!
    # Note: for (v0->v1), (v1->v2), (v2->v3), outward normal is (-dz, +dx), which matches local +Z when rot_y = -atan2(dz, dx)!
    bay_facets = ((v0, v1), (v1, v2), (v2, v3))
    for w_i, (p0, p1) in enumerate(bay_facets):
        fdx, fdz = p1[0] - p0[0], p1[1] - p0[1]
        flen = math.hypot(fdx, fdz)
        frot = -math.atan2(fdz, fdx)
        fcx, fcz = (p0[0] + p1[0]) * 0.5, (p0[1] + p1[1]) * 0.5
        ww = max(0.85, flen - 0.14)
        _add_sliding_window_assembly(
            f"fujii_2f_bay_win_{w_i}",
            ww,
            1.28,
            (fcx, 4.58, fcz),
            frot,
            rc_bronze,
            curtain_mat,
            upper_glass_mat,
            ext,
            add_three_box,
            create_empty,
        )

    # 3F windows: matching 3-facet corner windows (Facets 1 & 2), recessed 3F east window + safety bars,
    # small 3F north window, AND the wide 3F window + double safety rails bridging over the left stairs!
    for w_i, (p0, p1) in enumerate(((v0, v1), (v1, v2))):
        fdx, fdz = p1[0] - p0[0], p1[1] - p0[1]
        flen = math.hypot(fdx, fdz)
        frot = -math.atan2(fdz, fdx)
        fcx, fcz = (p0[0] + p1[0]) * 0.5, (p0[1] + p1[1]) * 0.5
        ww = max(0.85, flen - 0.30)
        _add_sliding_window_assembly(
            f"fujii_3f_bay_win_{w_i}",
            ww,
            1.14,
            (fcx, 7.26, fcz),
            frot,
            rc_bronze,
            curtain_mat,
            upper_glass_mat,
            ext,
            add_three_box,
            create_empty,
        )
    # East wall rot_y so local +Z points OUTWARD EAST = -atan2(e_unit_z, e_unit_x)
    east_out_rot = -math.atan2(e_unit_z, e_unit_x)
    _add_sliding_window_assembly(
        "fujii_3f_east_win_front",
        1.52,
        1.16,
        (se_outer_pt[0] + 1.45 * e_unit_x, 7.24, se_outer_pt[1] + 1.45 * e_unit_z),
        east_out_rot,
        rc_bronze,
        curtain_mat,
        upper_glass_mat,
        ext,
        add_three_box,
        create_empty,
        safety_bars=True,
        rail_mat=rail_silver_mat,
    )
    _add_sliding_window_assembly(
        "fujii_3f_east_win_rear",
        0.72,
        1.12,
        (se_outer_pt[0] + 4.35 * e_unit_x, 7.24, se_outer_pt[1] + 4.35 * e_unit_z),
        east_out_rot,
        rc_bronze,
        curtain_mat,
        upper_glass_mat,
        ext,
        add_three_box,
        create_empty,
        panes=1,
    )
    # 3F Left window bridging directly over the left staircase with double silver safety bars (Photo 2!)
    _add_sliding_window_assembly(
        "fujii_3f_left_stair_win",
        1.82,
        1.42,
        (-3.68, 6.96, 0.27),
        0.0,
        rc_bronze,
        curtain_mat,
        upper_glass_mat,
        south_grp,
        add_three_box,
        create_empty,
        safety_bars=True,
        rail_mat=rail_silver_mat,
    )

    # 4F Rooftop 3-bar steel railing wrapping the parapet edge (Photo 2 & 4!)
    roof_pts = [f3_left_front, v0, v1, v2, f3_east_north]
    for r_i in range(len(roof_pts) - 1):
        _add_rooftop_railing_segment(
            f"fujii_roof_rail_{r_i}",
            roof_pts[r_i],
            roof_pts[r_i + 1],
            8.70,
            0.88,
            rail_silver_mat,
            ext,
            add_three_box,
            add_three_cylinder,
        )

    # =========================================================================
    # 8. Contextual Attached West Neighbor (Open 6 m East Street & Clean Sky)
    # =========================================================================
    # Left beige neighbor building tucked flush beyond the left staircase (-X in south_grp)
    nb_left = add_three_box("neighbor_left", (4.0, 8.8, 5.8), (-7.35, 4.4, -2.6), nb_mats["left_siding"], parent=south_grp, uv_repeat=(2.6, 5.6))
    add_edge_bevel(nb_left, width=0.008)
    add_three_box("nb_left_base", (4.04, 0.55, 5.84), (-7.35, 0.275, -2.6), nb_mats["concrete_curb"], parent=south_grp)
    for wy in (2.20, 4.75, 7.20):
        _add_sliding_window_assembly(
            f"nb_left_win_{wy}",
            1.28,
            1.32,
            (-6.32, wy, 0.32),
            0.0,
            nb_mats["dark_al"],
            curtain_mat,
            upper_glass_mat,
            south_grp,
            add_three_box,
            create_empty,
        )

    # =========================================================================
    # 9. Lighting & Dual Street-Level Renders (Full 3F Corner View + 1F Storefront Close-up)
    # =========================================================================
    for obj in list(bpy.data.objects):
        if obj.name in ("KeySun", "StorefrontFill"):
            bpy.data.objects.remove(obj, do_unlink=True)
    configure_physical_tokyo_sky(scene)

    # Render 1: Full 3-story + rooftop corner perspective matching Photo 2!
    bpy.ops.object.camera_add(location=(2.85, -13.60, 2.25))
    front_cam = bpy.context.active_object
    front_cam.name = "CameraFront"
    front_cam.data.lens = 26
    front_cam.data.clip_end = 1000.0
    look_at(front_cam, (-1.10, -2.00, 4.25))
    scene.camera = front_cam

    scene.cycles.samples = 96
    scene.cycles.use_denoising = True
    scene.render.resolution_x = 1600
    scene.render.resolution_y = 1350
    front_png = plan_dir / f"{plan['id']}-front.png"
    scene.render.filepath = str(front_png)
    bpy.ops.render.render(write_still=True)

    # Render 2: Tighter pedestrian eye-level 1F KIJI bakery storefront + left stair view!
    bpy.ops.object.camera_add(location=(2.15, -10.80, 1.72))
    store_cam = bpy.context.active_object
    store_cam.name = "CameraStorefront"
    store_cam.data.lens = 30
    store_cam.data.clip_end = 1000.0
    look_at(store_cam, (-1.05, -2.40, 1.95))
    scene.camera = store_cam

    scene.render.resolution_x = 1600
    scene.render.resolution_y = 1000
    storefront_png = plan_dir / f"{plan['id']}-storefront.png"
    scene.render.filepath = str(storefront_png)
    bpy.ops.render.render(write_still=True)

    return front_png, storefront_png
