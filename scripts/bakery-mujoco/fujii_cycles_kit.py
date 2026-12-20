"""High-fidelity Cycles PBR shaders, bevels, physical sky, and procedural botanical olive/rosemary flora for Fujii Bldg 102."""

from __future__ import annotations

import math
from typing import Sequence

import bmesh
import bpy
import numpy as np
from mathutils import Euler, Matrix, Vector


def srgb_to_linear(c: float) -> float:
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def hex_rgba(hex_val: int, alpha: float = 1.0) -> tuple[float, float, float, float]:
    sr = ((hex_val >> 16) & 0xFF) / 255.0
    sg = ((hex_val >> 8) & 0xFF) / 255.0
    sb = (hex_val & 0xFF) / 255.0
    return (srgb_to_linear(sr), srgb_to_linear(sg), srgb_to_linear(sb), alpha)


def hex_srgb_vec(hex_val: int) -> np.ndarray:
    return np.array(
        [
            ((hex_val >> 16) & 0xFF) / 255.0,
            ((hex_val >> 8) & 0xFF) / 255.0,
            (hex_val & 0xFF) / 255.0,
            1.0,
        ],
        dtype=np.float32,
    )


def create_packed_srgb_image(name: str, pixels_rgba: np.ndarray) -> bpy.types.Image:
    h, w, _ = pixels_rgba.shape
    img = bpy.data.images.new(name=name, width=w, height=h, alpha=False)
    img.colorspace_settings.name = "sRGB"
    img.pixels.foreach_set(pixels_rgba.ravel())
    img.pack()
    return img


def create_packed_noncolor_image(name: str, gray_2d: np.ndarray) -> bpy.types.Image:
    h, w = gray_2d.shape
    rgba = np.empty((h, w, 4), dtype=np.float32)
    rgba[:, :, 0] = gray_2d
    rgba[:, :, 1] = gray_2d
    rgba[:, :, 2] = gray_2d
    rgba[:, :, 3] = 1.0
    img = bpy.data.images.new(name=name, width=w, height=h, alpha=False)
    img.colorspace_settings.name = "Non-Color"
    img.pixels.foreach_set(rgba.ravel())
    img.pack()
    return img


def add_edge_bevel(obj: bpy.types.Object, width: float = 0.006, segments: int = 2) -> bpy.types.Object:
    """Attach a crisp architectural angle bevel so concrete & masonry edges catch daylight highlights."""
    if obj.type != "MESH":
        return obj
    mod = obj.modifiers.new(name="ArchBevel", type="BEVEL")
    mod.width = width
    mod.segments = segments
    mod.limit_method = "ANGLE"
    mod.angle_limit = math.radians(30.0)
    mod.miter_outer = "MITER_ARC"
    return obj


def _segment_outward_normal_xz(p0: Sequence[float], p1: Sequence[float]) -> tuple[float, float]:
    dx = p1[0] - p0[0]
    dz = p1[1] - p0[1]
    length = math.hypot(dx, dz)
    if length < 1e-6:
        return (0.0, 1.0)
    # In Three.js XZ (+X east, +Z south), for south->east CCW facade polylines, (-dz/L, +dx/L) points outward.
    return (-dz / length, dx / length)


def _intersect_lines_xz(
    a0: tuple[float, float],
    a1: tuple[float, float],
    b0: tuple[float, float],
    b1: tuple[float, float],
) -> tuple[float, float]:
    ax, az = a1[0] - a0[0], a1[1] - a0[1]
    bx, bz = b1[0] - b0[0], b1[1] - b0[1]
    det = ax * bz - az * bx
    if abs(det) < 1e-8:
        return a1
    t = ((b0[0] - a0[0]) * bz - (b0[1] - a0[1]) * bx) / det
    return (a0[0] + t * ax, a0[1] + t * az)


def offset_polyline_xz(polyline_xz: Sequence[Sequence[float]], offset: float) -> list[list[float]]:
    """Offset an open 2D XZ polyline cleanly along its outward normal with exact mitered corner intersections."""
    segs: list[tuple[tuple[float, float], tuple[float, float]]] = []
    for i in range(len(polyline_xz) - 1):
        p0, p1 = polyline_xz[i], polyline_xz[i + 1]
        nx, nz = _segment_outward_normal_xz(p0, p1)
        segs.append(((p0[0] + offset * nx, p0[1] + offset * nz), (p1[0] + offset * nx, p1[1] + offset * nz)))
    pts: list[list[float]] = [[segs[0][0][0], segs[0][0][1]]]
    for i in range(len(segs) - 1):
        ix, iz = _intersect_lines_xz(segs[i][0], segs[i][1], segs[i + 1][0], segs[i + 1][1])
        pts.append([ix, iz])
    pts.append([segs[-1][1][0], segs[-1][1][1]])
    return pts


def build_mitered_ribbon_polygon(
    polyline_xz: Sequence[Sequence[float]],
    d_out: float,
    d_in: float,
) -> list[list[float]]:
    """Return a clockwise XZ polygon ribbon spanning [d_in, d_out] around polyline_xz with exact mitered corners."""
    inner = offset_polyline_xz(polyline_xz, d_in)
    outer = offset_polyline_xz(polyline_xz, d_out)
    return inner + list(reversed(outer))


def make_pbr_material(
    name: str,
    rgba: tuple[float, float, float, float] = (1.0, 1.0, 1.0, 1.0),
    roughness: float = 0.7,
    metallic: float = 0.0,
    coat: float = 0.0,
    coat_roughness: float = 0.16,
    subsurface: float = 0.0,
    albedo_image: bpy.types.Image | None = None,
    roughness_image: bpy.types.Image | None = None,
    bump_image: bpy.types.Image | None = None,
    bump_strength: float = 0.25,
    bump_distance: float = 0.006,
    proc_noise_scale: float = 0.0,
    proc_noise_detail: float = 8.0,
    proc_bump_strength: float = 0.0,
    proc_bump_distance: float = 0.003,
) -> bpy.types.Material:
    mat = bpy.data.materials.new(name)
    nodes = mat.node_tree.nodes
    links = mat.node_tree.links
    bsdf = nodes["Principled BSDF"]
    bsdf.inputs["Base Color"].default_value = rgba
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metallic
    if coat > 0.0 and "Coat Weight" in bsdf.inputs:
        bsdf.inputs["Coat Weight"].default_value = coat
        bsdf.inputs["Coat Roughness"].default_value = coat_roughness
    if subsurface > 0.0 and "Subsurface Weight" in bsdf.inputs:
        bsdf.inputs["Subsurface Weight"].default_value = subsurface
        if "Subsurface Scale" in bsdf.inputs:
            bsdf.inputs["Subsurface Scale"].default_value = 0.008

    if albedo_image is not None:
        tex_a = nodes.new("ShaderNodeTexImage")
        tex_a.image = albedo_image
        links.new(tex_a.outputs["Color"], bsdf.inputs["Base Color"])

    if roughness_image is not None:
        tex_r = nodes.new("ShaderNodeTexImage")
        tex_r.image = roughness_image
        links.new(tex_r.outputs["Color"], bsdf.inputs["Roughness"])

    normal_socket = None
    if bump_image is not None and bump_strength > 0.0:
        tex_b = nodes.new("ShaderNodeTexImage")
        tex_b.image = bump_image
        bump = nodes.new("ShaderNodeBump")
        bump.inputs["Strength"].default_value = bump_strength
        bump.inputs["Distance"].default_value = bump_distance
        links.new(tex_b.outputs["Color"], bump.inputs["Height"])
        normal_socket = bump.outputs["Normal"]

    if proc_noise_scale > 0.0 and proc_bump_strength > 0.0:
        tex_coord = nodes.new("ShaderNodeTexCoord")
        noise = nodes.new("ShaderNodeTexNoise")
        noise.inputs["Scale"].default_value = proc_noise_scale
        noise.inputs["Detail"].default_value = proc_noise_detail
        noise.inputs["Roughness"].default_value = 0.65
        links.new(tex_coord.outputs["Object"], noise.inputs["Vector"])

        proc_bump = nodes.new("ShaderNodeBump")
        proc_bump.inputs["Strength"].default_value = proc_bump_strength
        proc_bump.inputs["Distance"].default_value = proc_bump_distance
        links.new(noise.outputs["Fac"], proc_bump.inputs["Height"])
        if normal_socket is not None:
            links.new(normal_socket, proc_bump.inputs["Normal"])
        normal_socket = proc_bump.outputs["Normal"]

    if normal_socket is not None:
        links.new(normal_socket, bsdf.inputs["Normal"])

    return mat


def make_architectural_glass_material(
    name: str,
    tint_hex: int = 0xF0F9FC,
    fresnel_blend: float = 0.14,
    base_reflect: float = 0.04,
    roughness: float = 0.015,
    reflection_hex: int = 0xE6F2FA,
) -> bpy.types.Material:
    """Thin Fresnel architectural glass: clear interior view with realistic sky/street glancing reflections."""
    mat = bpy.data.materials.new(name)
    nodes = mat.node_tree.nodes
    links = mat.node_tree.links
    nodes.clear()

    out = nodes.new("ShaderNodeOutputMaterial")
    mix = nodes.new("ShaderNodeMixShader")
    trans = nodes.new("ShaderNodeBsdfTransparent")
    trans.inputs["Color"].default_value = hex_rgba(tint_hex)
    glossy = nodes.new("ShaderNodeBsdfGlossy")
    glossy.inputs["Color"].default_value = hex_rgba(reflection_hex)
    glossy.inputs["Roughness"].default_value = roughness

    lw = nodes.new("ShaderNodeLayerWeight")
    lw.inputs["Blend"].default_value = fresnel_blend
    mul_add = nodes.new("ShaderNodeMath")
    mul_add.operation = "MULTIPLY_ADD"
    mul_add.use_clamp = True
    mul_add.inputs[1].default_value = 0.82
    mul_add.inputs[2].default_value = base_reflect

    links.new(lw.outputs["Fresnel"], mul_add.inputs[0])
    links.new(mul_add.outputs["Value"], mix.inputs["Fac"])
    links.new(trans.outputs["BSDF"], mix.inputs[1])
    links.new(glossy.outputs["BSDF"], mix.inputs[2])
    links.new(mix.outputs["Shader"], out.inputs["Surface"])
    return mat


def make_white_grid_tile_pbr(name_prefix: str = "FujiiWhiteGridTile") -> bpy.types.Material:
    """1986 10 cm glazed white ceramic square grid tiles with recessed dark grout bump & roughness."""
    size = 1024
    yy, xx = np.mgrid[0:size, 0:size]
    step = 128
    gx = xx % step
    gy = yy % step
    dist_edge = np.minimum(np.minimum(gx, step - gx), np.minimum(gy, step - gy))
    grout = dist_edge < 4
    bevel = (dist_edge >= 4) & (dist_edge < 9)

    albedo = np.broadcast_to(hex_srgb_vec(0xEDF0F2), (size, size, 4)).copy()
    tile_r = yy // step
    tile_c = xx // step
    rng = np.random.default_rng(1986)
    per_tile = rng.uniform(-0.018, 0.014, size=(8, 8)).astype(np.float32)
    tile_shift = per_tile[tile_r, tile_c]
    speck = rng.uniform(-0.008, 0.008, size=(size, size)).astype(np.float32)
    albedo[:, :, 0] = np.clip(albedo[:, :, 0] + tile_shift + speck, 0.0, 1.0)
    albedo[:, :, 1] = np.clip(albedo[:, :, 1] + tile_shift + speck, 0.0, 1.0)
    albedo[:, :, 2] = np.clip(albedo[:, :, 2] + tile_shift * 0.8 + speck, 0.0, 1.0)
    albedo[bevel, :3] *= 0.96
    albedo[grout] = hex_srgb_vec(0x434D58)

    # Height map: recessed dark grout (0.12), soft chamfer bevel (0.55..0.92), slightly crowned tile glaze (0.95..1.0)
    height = np.full((size, size), 0.96, dtype=np.float32)
    cx = (gx - step * 0.5) / (step * 0.5)
    cy = (gy - step * 0.5) / (step * 0.5)
    height -= 0.04 * (cx * cx + cy * cy)
    height[bevel] = 0.25 + (dist_edge[bevel] - 4.0) * 0.14
    height[grout] = 0.10 + rng.uniform(-0.03, 0.03, size=int(grout.sum())).astype(np.float32)
    height = np.clip(height, 0.0, 1.0)

    # Roughness: glossy glaze (0.16) on tile faces vs matte cement grout (0.88)
    rough = np.full((size, size), 0.18, dtype=np.float32) + rng.uniform(-0.02, 0.02, size=(size, size)).astype(np.float32)
    rough[bevel] = 0.30
    rough[grout] = 0.88
    rough = np.clip(rough, 0.05, 0.98)

    return make_pbr_material(
        name_prefix,
        roughness=0.22,
        coat=0.65,
        coat_roughness=0.08,
        albedo_image=create_packed_srgb_image(f"tex_{name_prefix}_albedo", albedo),
        roughness_image=create_packed_noncolor_image(f"tex_{name_prefix}_rough", rough),
        bump_image=create_packed_noncolor_image(f"tex_{name_prefix}_bump", height),
        bump_strength=0.45,
        bump_distance=0.004,
    )


def make_rc_slate_pbr(name_prefix: str = "FujiiRCSlate") -> bpy.types.Material:
    """1986 matte slate-navy painted RC with realistic coarse sprayed-stucco (fukitsuke) pebble-dash relief."""
    size = 1024
    yy, xx = np.mgrid[0:size, 0:size]
    albedo = np.broadcast_to(hex_srgb_vec(0x415060), (size, size, 4)).copy()
    rng = np.random.default_rng(4070)
    # Subtle natural outdoor weathering mottle + crisp mineral speckle
    mottle = 0.008 * np.sin(xx * 0.011 + yy * 0.008) * np.cos(yy * 0.014 - xx * 0.007)
    fine = rng.uniform(-0.024, 0.024, size=(size, size)).astype(np.float32)
    albedo[:, :, :3] = np.clip(albedo[:, :, :3] + (mottle + fine)[..., None], 0.0, 1.0)

    rough = np.clip(0.84 + 0.05 * np.sin(xx * 0.018 + yy * 0.015) + rng.uniform(-0.04, 0.04, size=(size, size)), 0.74, 0.96).astype(np.float32)

    mat = make_pbr_material(
        name_prefix,
        roughness=0.86,
        albedo_image=create_packed_srgb_image(f"tex_{name_prefix}_albedo", albedo),
        roughness_image=create_packed_noncolor_image(f"tex_{name_prefix}_rough", rough),
    )
    # Two-octave 3D sprayed-stucco (fukitsuke) relief: coarse pebble-dash + fine grit
    nodes = mat.node_tree.nodes
    links = mat.node_tree.links
    bsdf = nodes["Principled BSDF"]
    tc = nodes.new("ShaderNodeTexCoord")

    n_coarse = nodes.new("ShaderNodeTexNoise")
    n_coarse.inputs["Scale"].default_value = 62.0
    n_coarse.inputs["Detail"].default_value = 6.0
    n_coarse.inputs["Roughness"].default_value = 0.62
    links.new(tc.outputs["Object"], n_coarse.inputs["Vector"])

    n_fine = nodes.new("ShaderNodeTexNoise")
    n_fine.inputs["Scale"].default_value = 240.0
    n_fine.inputs["Detail"].default_value = 10.0
    n_fine.inputs["Roughness"].default_value = 0.72
    links.new(tc.outputs["Object"], n_fine.inputs["Vector"])

    b_coarse = nodes.new("ShaderNodeBump")
    b_coarse.inputs["Strength"].default_value = 0.24
    b_coarse.inputs["Distance"].default_value = 0.005
    links.new(n_coarse.outputs["Fac"], b_coarse.inputs["Height"])

    b_fine = nodes.new("ShaderNodeBump")
    b_fine.inputs["Strength"].default_value = 0.16
    b_fine.inputs["Distance"].default_value = 0.0025
    links.new(n_fine.outputs["Fac"], b_fine.inputs["Height"])
    links.new(b_coarse.outputs["Normal"], b_fine.inputs["Normal"])
    links.new(b_fine.outputs["Normal"], bsdf.inputs["Normal"])
    return mat


def make_corrugated_metal_pbr(name: str = "FujiiCorrugatedMetal") -> bpy.types.Material:
    """Dark slate-blue vertical corrugated metal siding (波板) for the under-stair storage enclosure."""
    size = 512
    yy, xx = np.mgrid[0:size, 0:size]
    # 16 crisp vertical sinusoidal corrugations per tile (~3.5 cm rib pitch)
    wave = 0.5 + 0.5 * np.sin((xx / size) * 16.0 * 2.0 * math.pi)
    albedo = np.broadcast_to(hex_srgb_vec(0x364758), (size, size, 4)).copy()
    albedo[:, :, :3] = np.clip(albedo[:, :, :3] * (0.84 + 0.24 * wave)[..., None], 0.0, 1.0)
    height = wave.astype(np.float32)
    rough = np.full((size, size), 0.44, dtype=np.float32) + (0.08 * (1.0 - wave)).astype(np.float32)
    return make_pbr_material(
        name,
        roughness=0.46,
        metallic=0.38,
        coat=0.14,
        albedo_image=create_packed_srgb_image(f"tex_{name}_albedo", albedo),
        roughness_image=create_packed_noncolor_image(f"tex_{name}_rough", rough),
        bump_image=create_packed_noncolor_image(f"tex_{name}_bump", height),
        bump_strength=0.65,
        bump_distance=0.012,
    )


def make_clinic_blade_sign_material(name: str = "NeighborClinicBladeSign") -> bpy.types.Material:
    """Muted cream vertical clinic signboard (吉江歯科 style) down the east side street."""
    w, h = 160, 512
    img = np.broadcast_to(hex_srgb_vec(0xEAE7DF), (h, w, 4)).copy()
    # Thin charcoal border + 4 stylized dark vertical kanji glyph blocks down the sign
    img[:10, :] = hex_srgb_vec(0x404850)
    img[h - 10:, :] = hex_srgb_vec(0x404850)
    img[:, :10] = hex_srgb_vec(0x404850)
    img[:, w - 10:] = hex_srgb_vec(0x404850)
    for gy in (48, 158, 268, 378):
        img[gy:gy + 76, 36:w - 36] = hex_srgb_vec(0x2F3B42)
        img[gy + 16:gy + 60, 52:w - 52] = hex_srgb_vec(0xEAE7DF)
        img[gy + 28:gy + 48, 42:w - 42] = hex_srgb_vec(0x2F3B42)
    return make_pbr_material(
        name,
        roughness=0.42,
        coat=0.22,
        albedo_image=create_packed_srgb_image(f"tex_{name}", img),
    )


def make_porch_tile_pbr(name_prefix: str = "FujiiPorchTile") -> bpy.types.Material:
    """Dark slate-gray 15 cm square exterior porcelain porch tiles with recessed dark grout."""
    size = 512
    yy, xx = np.mgrid[0:size, 0:size]
    step = 64
    gx = xx % step
    gy = yy % step
    grout = (gx < 3) | (gy < 3)

    albedo = np.broadcast_to(hex_srgb_vec(0x4D555E), (size, size, 4)).copy()
    rng = np.random.default_rng(2088)
    per_tile = rng.uniform(-0.022, 0.022, size=(8, 8)).astype(np.float32)
    albedo[:, :, :3] = np.clip(albedo[:, :, :3] + per_tile[yy // step, xx // step][..., None], 0.0, 1.0)
    albedo[grout] = hex_srgb_vec(0x2B3138)

    height = np.full((size, size), 0.90, dtype=np.float32)
    height[grout] = 0.18
    rough = np.full((size, size), 0.56, dtype=np.float32)
    rough[grout] = 0.90

    return make_pbr_material(
        name_prefix,
        roughness=0.58,
        coat=0.18,
        coat_roughness=0.32,
        albedo_image=create_packed_srgb_image(f"tex_{name_prefix}_albedo", albedo),
        roughness_image=create_packed_noncolor_image(f"tex_{name_prefix}_rough", rough),
        bump_image=create_packed_noncolor_image(f"tex_{name_prefix}_bump", height),
        bump_strength=0.32,
        bump_distance=0.004,
    )


def make_asphalt_pbr(name_prefix: str = "TokyoAsphalt") -> bpy.types.Material:
    """Realistic Tokyo corner road asphalt with mineral aggregate grain & micro-gravel bump."""
    size = 1024
    yy, xx = np.mgrid[0:size, 0:size]
    rng = np.random.default_rng(6006)
    albedo = np.broadcast_to(hex_srgb_vec(0x363B40), (size, size, 4)).copy()
    grain = rng.uniform(-0.045, 0.045, size=(size, size)).astype(np.float32)
    broad = 0.022 * np.sin(xx * 0.015 + yy * 0.009) * np.cos(yy * 0.021)
    albedo[:, :, :3] = np.clip(albedo[:, :, :3] + (grain + broad)[..., None], 0.0, 1.0)
    # Bright mineral aggregate flecks scattered across tarmac
    flecks = rng.random(size=(size, size)) > 0.965
    albedo[flecks, :3] = np.clip(albedo[flecks, :3] + 0.12, 0.0, 1.0)

    rough = np.clip(0.86 + 0.06 * np.sin(xx * 0.02) + rng.uniform(-0.05, 0.05, size=(size, size)), 0.74, 0.96).astype(np.float32)

    return make_pbr_material(
        name_prefix,
        roughness=0.88,
        albedo_image=create_packed_srgb_image(f"tex_{name_prefix}_albedo", albedo),
        roughness_image=create_packed_noncolor_image(f"tex_{name_prefix}_rough", rough),
        proc_noise_scale=240.0,
        proc_noise_detail=10.0,
        proc_bump_strength=0.22,
        proc_bump_distance=0.004,
    )


def make_tokyo_address_plate_material(name: str = "TokyoAddressBlue") -> bpy.types.Material:
    """Enamel Sumida-ku blue address plate (向島一丁目 11) with crisp white vertical graphic glyphs."""
    w, h = 128, 512
    img = np.broadcast_to(hex_srgb_vec(0x164486), (h, w, 4)).copy()
    # Thin white enamel border + crisp minimalist white horizontal glyph bands down the plate
    img[10:18, 12:w - 12] = hex_srgb_vec(0xF4F7FA)
    img[h - 18:h - 10, 12:w - 12] = hex_srgb_vec(0xF4F7FA)
    for gy, gh in ((56, 36), (112, 34), (168, 16), (206, 36), (264, 34), (332, 22), (390, 56)):
        img[gy:gy + gh, 36:w - 36] = hex_srgb_vec(0xF4F7FA)
        # Subtle inner dark cutout to read as Japanese kanji/numerals at street distance
        if gh >= 32:
            img[gy + 9:gy + gh - 9, 48:w - 48] = hex_srgb_vec(0x164486)
    return make_pbr_material(
        name,
        roughness=0.24,
        coat=0.60,
        coat_roughness=0.10,
        albedo_image=create_packed_srgb_image(f"tex_{name}", img),
    )


def make_pleated_curtain_material(name: str = "UpperCurtainPleated") -> bpy.types.Material:
    """Soft vertical-pleated off-white linen curtain behind 2F residential bay windows."""
    mat = bpy.data.materials.new(name)
    nodes = mat.node_tree.nodes
    links = mat.node_tree.links
    bsdf = nodes["Principled BSDF"]
    bsdf.inputs["Base Color"].default_value = hex_rgba(0xD8DDE2)
    bsdf.inputs["Roughness"].default_value = 0.86
    if "Subsurface Weight" in bsdf.inputs:
        bsdf.inputs["Subsurface Weight"].default_value = 0.16

    tc = nodes.new("ShaderNodeTexCoord")
    wave = nodes.new("ShaderNodeTexWave")
    wave.wave_type = "BANDS"
    wave.bands_direction = "X"
    wave.inputs["Scale"].default_value = 18.0
    wave.inputs["Distortion"].default_value = 0.8
    bump = nodes.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value = 0.35
    bump.inputs["Distance"].default_value = 0.015

    links.new(tc.outputs["Object"], wave.inputs["Vector"])
    links.new(wave.outputs["Fac"], bump.inputs["Height"])
    links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])
    return mat


def make_neighbor_materials() -> dict[str, bpy.types.Material]:
    """Muted Tokyo residential/commercial neighbor textures matching Street View."""
    # Left neighbor: warm beige horizontal panel cladding
    size = 512
    yy, xx = np.mgrid[0:size, 0:size]
    left_img = np.broadcast_to(hex_srgb_vec(0xCFC9BD), (size, size, 4)).copy()
    seam_h = (yy % 48) < 3
    seam_v = (xx % 128) < 2
    left_img[seam_h | seam_v] = hex_srgb_vec(0x9C968B)
    left_bump = np.full((size, size), 0.90, dtype=np.float32)
    left_bump[seam_h | seam_v] = 0.25

    # Right neighbor: pale cream vertical-brick Tokyo tile
    right_img = np.broadcast_to(hex_srgb_vec(0xDFDDD5), (size, size, 4)).copy()
    r_grout = ((yy % 24) < 2) | ((xx % 64) < 2)
    right_img[r_grout] = hex_srgb_vec(0xA8A49B)
    right_bump = np.full((size, size), 0.90, dtype=np.float32)
    right_bump[r_grout] = 0.25

    return {
        "left_siding": make_pbr_material(
            "NeighborLeftSiding",
            roughness=0.78,
            albedo_image=create_packed_srgb_image("tex_neighbor_left", left_img),
            bump_image=create_packed_noncolor_image("tex_neighbor_left_bump", left_bump),
            bump_strength=0.25,
            bump_distance=0.005,
        ),
        "right_tile": make_pbr_material(
            "NeighborRightTile",
            roughness=0.68,
            coat=0.14,
            albedo_image=create_packed_srgb_image("tex_neighbor_right", right_img),
            bump_image=create_packed_noncolor_image("tex_neighbor_right_bump", right_bump),
            bump_strength=0.28,
            bump_distance=0.004,
        ),
        "concrete_curb": make_pbr_material(
            "TokyoConcreteCurb",
            rgba=hex_rgba(0x93969A),
            roughness=0.84,
            proc_noise_scale=95.0,
            proc_bump_strength=0.16,
            proc_bump_distance=0.004,
        ),
        "ramp_plate": make_pbr_material(
            "TokyoCurbRampPlate",
            rgba=hex_rgba(0x52483C),
            roughness=0.58,
            metallic=0.48,
            proc_noise_scale=120.0,
            proc_bump_strength=0.22,
            proc_bump_distance=0.003,
        ),
        "drain_grate": make_pbr_material(
            "TokyoDrainGrate",
            rgba=hex_rgba(0x646B72),
            roughness=0.38,
            metallic=0.82,
        ),
        "dark_al": make_pbr_material(
            "NeighborDarkAluminum",
            rgba=hex_rgba(0x2B3137),
            roughness=0.34,
            metallic=0.78,
        ),
        "clinic_sign": make_pbr_material(
            "NeighborClinicSign",
            rgba=hex_rgba(0xEDEAE2),
            roughness=0.45,
            coat=0.25,
        ),
    }


def _add_bmesh_tapered_branch(
    bm: bmesh.types.BMesh,
    p0: Vector,
    p1: Vector,
    r0: float,
    r1: float,
    sides: int = 7,
) -> None:
    vec = p1 - p0
    length = vec.length
    if length < 1e-4:
        return
    z_axis = vec.normalized()
    ref = Vector((1.0, 0.0, 0.0)) if abs(z_axis.x) < 0.85 else Vector((0.0, 1.0, 0.0))
    x_axis = z_axis.cross(ref).normalized()
    y_axis = z_axis.cross(x_axis).normalized()

    ring0 = []
    ring1 = []
    for k in range(sides):
        ang = (2.0 * math.pi * k) / sides
        ca, sa = math.cos(ang), math.sin(ang)
        radial = x_axis * ca + y_axis * sa
        ring0.append(bm.verts.new(p0 + radial * r0))
        ring1.append(bm.verts.new(p1 + radial * r1))
    for k in range(sides):
        kn = (k + 1) % sides
        bm.faces.new((ring0[k], ring0[kn], ring1[kn], ring1[k]))
    bm.faces.new(tuple(ring1))


def _add_bmesh_arched_leaf(
    bm: bmesh.types.BMesh,
    origin: Vector,
    rot_mat: Matrix,
    width: float,
    length: float,
) -> None:
    """Add a 6-vertex, 4-triangle arched botanical leaf blade in Blender world coords."""
    w = width * 0.5
    local_pts = (
        Vector((0.0, 0.0, 0.0)),
        Vector((-w, length * 0.34, length * 0.05)),
        Vector(( w, length * 0.34, length * 0.05)),
        Vector((-w * 0.76, length * 0.70, length * 0.02)),
        Vector(( w * 0.76, length * 0.70, length * 0.02)),
        Vector((0.0, length, -length * 0.07)),
    )
    vs = [bm.verts.new(origin + rot_mat @ pt) for pt in local_pts]
    bm.faces.new((vs[0], vs[2], vs[1]))
    bm.faces.new((vs[1], vs[2], vs[4]))
    bm.faces.new((vs[1], vs[4], vs[3]))
    bm.faces.new((vs[3], vs[4], vs[5]))


def build_blender_olive_rosemary_planter(
    name_prefix: str,
    trunk_mat: bpy.types.Material,
    parent: bpy.types.Object | None = None,
    high_detail: bool = True,
) -> list[bpy.types.Object]:
    """Build real branching woody stems + ~1,000+ arched 3D olive & rosemary leaves in Blender bmesh."""
    rng = np.random.default_rng(1986102)
    created: list[bpy.types.Object] = []

    olive_mid_mat = make_pbr_material(
        f"{name_prefix}_OliveMid",
        rgba=hex_rgba(0x4E6C43),
        roughness=0.42,
        coat=0.10,
        coat_roughness=0.35,
        subsurface=0.24,
    )
    olive_sage_mat = make_pbr_material(
        f"{name_prefix}_OliveSage",
        rgba=hex_rgba(0x7B9471),
        roughness=0.46,
        coat=0.08,
        coat_roughness=0.40,
        subsurface=0.26,
    )
    rosemary_mat = make_pbr_material(
        f"{name_prefix}_RosemaryDeep",
        rgba=hex_rgba(0x2F4F2D),
        roughness=0.44,
        coat=0.12,
        coat_roughness=0.32,
        subsurface=0.20,
    )

    # Convert Three.js (x, y, z) -> Blender (x, -z, y)
    def t2b(pt: Sequence[float]) -> Vector:
        return Vector((pt[0], -pt[2], pt[1]))

    bm_wood = bmesh.new()
    bm_olive_mid = bmesh.new()
    bm_olive_sage = bmesh.new()
    bm_rosemary = bmesh.new()

    tips: list[tuple[Vector, bool, float]] = []

    # 1. Miniature gnarled olive tree on the left-center of the corner planter
    base_pt = t2b((-0.55, 0.70, 3.59))
    mid_pt = t2b((-0.57, 0.93, 3.57))
    _add_bmesh_tapered_branch(bm_wood, base_pt, mid_pt, 0.022, 0.015, sides=8)

    olive_limbs = (
        (-0.74, 1.12, 3.50),
        (-0.60, 1.25, 3.55),
        (-0.40, 1.13, 3.63),
        (-0.65, 1.07, 3.70),
        (-0.46, 1.02, 3.47),
    )
    for limb_three in olive_limbs:
        limb = t2b(limb_three)
        _add_bmesh_tapered_branch(bm_wood, mid_pt, limb, 0.012, 0.0055, sides=6)
        tips.append((limb, True, 0.135))
        for _ in range(3 if high_detail else 2):
            sub = limb + Vector((
                float(rng.uniform(-0.08, 0.08)),
                float(rng.uniform(-0.07, 0.07)),
                float(rng.uniform(0.03, 0.10)),
            ))
            _add_bmesh_tapered_branch(bm_wood, limb, sub, 0.005, 0.0022, sides=5)
            tips.append((sub, True, 0.095))

    # 2. Dense Mediterranean rosemary & herb stems filling the entire front-right planter angle
    herb_bases = (
        (-0.88, 0.71, 3.60),
        (-0.78, 0.71, 3.72),
        (-0.62, 0.71, 3.78),
        (-0.46, 0.71, 3.80),
        (-0.34, 0.71, 3.68),
        (-0.24, 0.71, 3.76),
        (-0.14, 0.71, 3.62),
        (-0.08, 0.71, 3.82),
        ( 0.04, 0.71, 3.76),
        ( 0.14, 0.71, 3.66),
        ( 0.24, 0.71, 3.72),
        ( 0.36, 0.71, 3.68),
        ( 0.45, 0.71, 3.62),
        (-0.48, 0.71, 3.54),
        (-0.26, 0.71, 3.52),
        (-0.02, 0.71, 3.54),
        ( 0.20, 0.71, 3.54),
    )
    for base_three in herb_bases:
        hb = t2b(base_three)
        for _ in range(5 if high_detail else 3):
            tip = hb + Vector((
                float(rng.uniform(-0.09, 0.09)),
                float(rng.uniform(-0.08, 0.08)),
                float(rng.uniform(0.11, 0.27)),
            ))
            _add_bmesh_tapered_branch(bm_wood, hb, tip, 0.0055, 0.002, sides=5)
            tips.append((tip, False, 0.10))

    # 3. Populate lush arched 3D olive & rosemary leaves around every twig tip
    olive_per_tip = 44 if high_detail else 28
    herb_per_tip = 24 if high_detail else 15
    for tip_pos, is_olive, radius in tips:
        count = olive_per_tip if is_olive else herb_per_tip
        for _ in range(count):
            theta = float(rng.uniform(0.0, 2.0 * math.pi))
            phi = float(rng.uniform(-0.42, 0.48) * math.pi)
            rad = (float(rng.random()) ** (1.0 / 3.0)) * radius
            cp = math.cos(phi)
            pos = Vector((
                tip_pos.x + rad * cp * math.cos(theta),
                tip_pos.y + rad * cp * math.sin(theta),
                max(0.735, tip_pos.z + rad * math.sin(phi) * 0.72),
            ))
            pitch = float(rng.uniform(-0.55, 0.55)) + (0.12 if is_olive else 0.42)
            yaw = theta + float(rng.uniform(-0.45, 0.45))
            roll = float(rng.uniform(-0.45, 0.45))
            rot_m = Euler((pitch, roll, yaw), "XYZ").to_matrix()

            if is_olive:
                width = float(rng.uniform(0.020, 0.030))
                length = float(rng.uniform(0.058, 0.092))
                target_bm = bm_olive_sage if rng.random() > 0.52 else bm_olive_mid
            else:
                width = float(rng.uniform(0.011, 0.018))
                length = float(rng.uniform(0.048, 0.080))
                target_bm = bm_rosemary if rng.random() > 0.30 else bm_olive_mid
            _add_bmesh_arched_leaf(target_bm, pos, rot_m, width, length)

    def _finalize(bm: bmesh.types.BMesh, obj_name: str, mat: bpy.types.Material) -> bpy.types.Object:
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        mesh = bpy.data.meshes.new(f"{obj_name}_mesh")
        bm.to_mesh(mesh)
        bm.free()
        mesh.materials.append(mat)
        mesh.polygons.foreach_set("use_smooth", [True] * len(mesh.polygons))
        obj = bpy.data.objects.new(obj_name, mesh)
        bpy.context.collection.objects.link(obj)
        if parent is not None:
            obj.parent = parent
            obj.matrix_parent_inverse = Matrix.Identity(4)
        return obj

    created.append(_finalize(bm_wood, f"{name_prefix}_stems", trunk_mat))
    created.append(_finalize(bm_olive_mid, f"{name_prefix}_leaves_olive_mid", olive_mid_mat))
    created.append(_finalize(bm_olive_sage, f"{name_prefix}_leaves_olive_sage", olive_sage_mat))
    created.append(_finalize(bm_rosemary, f"{name_prefix}_leaves_rosemary", rosemary_mat))
    return created


def configure_physical_tokyo_sky(scene: bpy.types.Scene) -> None:
    """Configure Blender 5.2 MULTIPLE_SCATTERING physical Nishita sky + AgX Medium High Contrast."""
    scene.view_settings.view_transform = "AgX"
    scene.view_settings.look = "AgX - Medium High Contrast"
    scene.view_settings.exposure = -0.55

    world = bpy.data.worlds.new("TokyoAfternoonSky")
    scene.world = world
    nodes = world.node_tree.nodes
    links = world.node_tree.links
    nodes.clear()

    out = nodes.new("ShaderNodeOutputWorld")
    bg = nodes.new("ShaderNodeBackground")
    bg.inputs["Strength"].default_value = 0.13

    sky = nodes.new("ShaderNodeTexSky")
    sky.sky_type = "MULTIPLE_SCATTERING"
    sky.sun_disc = True
    sky.sun_size = math.radians(4.5)
    sky.sun_intensity = 0.38
    sky.sun_elevation = math.radians(29.0)
    # 128 deg places soft Tokyo afternoon sun grazing obliquely across the corner & casting stair parapet shadows
    sky.sun_rotation = math.radians(128.0)
    sky.air_density = 1.35
    sky.aerosol_density = 2.45
    sky.ozone_density = 1.15

    links.new(sky.outputs["Color"], bg.inputs["Color"])
    links.new(bg.outputs["Background"], out.inputs["Surface"])
