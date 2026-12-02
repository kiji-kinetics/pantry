"""Build Blender .blend, exported .glb and Cycles preview renders for the candidate shop floor plans."""

from __future__ import annotations

import json
import math
import subprocess
import sys
from pathlib import Path

import bpy
import numpy as np
from mathutils import Euler, Matrix, Vector

REPO_ROOT = Path(__file__).resolve().parents[2]
OUTPUT_DIR = REPO_ROOT / "assets" / "bakery-rooms"
MODELS_DIR = REPO_ROOT / "apps" / "portal" / "src" / "features" / "production-run" / "models"
MUJOCO_DIR = REPO_ROOT / "assets" / "bakery-mujoco"

# Per-room gallery interior presets matching docs & Portal studio renders
PLAN_PRESET_MAP = {
    "asakusabashi-t101940": "kuramae-artisan",
    "kinshicho-6992842011": "noix-parisien",
    "yokogawa-215128041": "kuramae-artisan",
    "machiya-sun-reve": "kuramae-artisan",
}

WALL_PALETTES = {
    "limewash-hinoki": {
        "exterior": 0xF2ECDD,
        "interior": 0xE9E1CF,
        "wainscot": 0xCBA776,
        "plinth": 0x3B3834,
        "column": 0x9B9689,
        "cap": 0xB89362,
        "roughness": 0.76,
    },
    "parisian-boiserie": {
        "exterior": 0xF7F3E9,
        "interior": 0xEFE9DC,
        "wainscot": 0xE5DECB,
        "plinth": 0x2F3330,
        "column": 0xDCD5C5,
        "cap": 0xB08D4F,
        "roughness": 0.68,
    },
    "board-concrete": {
        "exterior": 0xD5D7D2,
        "interior": 0xC8CBC4,
        "wainscot": 0xB89668,
        "plinth": 0x282B29,
        "column": 0x7E837C,
        "cap": 0x424744,
        "roughness": 0.82,
    },
    "juraku-lattice": {
        "exterior": 0xE3D7C3,
        "interior": 0xD8CAB2,
        "wainscot": 0x7A573D,
        "plinth": 0x2C241E,
        "column": 0x614733,
        "cap": 0x5C422E,
        "roughness": 0.80,
    },
}

FIXTURE_PALETTES = {
    "blackened-steel": {
        "frame": 0x2A2F2D,
        "frame_metal": 0.68,
        "frame_rough": 0.36,
        "brass": 0xC59B52,
        "door": 0x9C7A52,
    },
    "aged-brass": {
        "frame": 0x9E7B42,
        "frame_metal": 0.78,
        "frame_rough": 0.32,
        "brass": 0xD4AD63,
        "door": 0x7C5C3C,
    },
    "natural-oak": {
        "frame": 0xA88254,
        "frame_metal": 0.15,
        "frame_rough": 0.58,
        "brass": 0xC8CFD1,
        "door": 0xB89264,
    },
}

STATION_MODELS = {
    "station-scale": "scale",
    "station-mixer": "mixer",
    "station-sesame-prep": "sesame",
    "station-hob": "hob",
    "station-oven": "oven",
    "station-chiller": "chiller",
    "station-wash": "wash",
    "station-beverage-bar": "beverage",
    "pour-over-cell": "pourover",
}


# Geometry, placements and interior presets come directly from the Portal's TypeScript modules.
def load_floor_plans() -> tuple[list[dict], dict, dict]:
    source = """
import { BAKERY_FLOOR_PLANS, BAKERY_FLOOR_PLAN_ORDER } from './packages/production-simulation/src/floor/bakery-room.ts';
import { DEFAULT_ROOM_APPLIANCE_LAYOUTS } from './packages/production-simulation/src/floor/appliance-catalogue.ts';
import { splitWallByWindows } from './packages/production-simulation/src/floor/architecture.ts';
import { STORE_INTERIOR_PRESETS } from './apps/portal/src/features/workflow-simulator/store-interior-design.ts';
const plans = [];
for (const id of BAKERY_FLOOR_PLAN_ORDER) {
  const spec = BAKERY_FLOOR_PLANS[id];
  const wallSegments = [];
  for (const wall of spec.walls) {
    const subs = splitWallByWindows(wall, spec.windows);
    subs.forEach((segment, subIdx) => {
      wallSegments.push({
        id: `${wall.id}:${subIdx}`,
        wallId: wall.id,
        kind: segment.kind,
        x0: segment.x0,
        z0: segment.z0,
        x1: segment.x1,
        z1: segment.z1,
        thickness: wall.thickness,
        exterior: wall.exterior,
        rawWallHeight: wall.height,
        sillHeight: segment.kind === 'sill' ? segment.sillHeight : null,
        segHeight: segment.kind === 'sill' ? segment.sillHeight : segment.height,
      });
    });
  }
  plans.push({ ...spec, wallSegments });
}
process.stdout.write(JSON.stringify({
  plans,
  placements: DEFAULT_ROOM_APPLIANCE_LAYOUTS,
  presets: STORE_INTERIOR_PRESETS,
}));
"""
    result = subprocess.run(
        ["node", "--input-type=module", "-e", source],
        cwd=REPO_ROOT,
        check=True,
        capture_output=True,
        text=True,
    )
    data = json.loads(result.stdout)
    return data["plans"], data["placements"], data["presets"]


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


def create_packed_image(name: str, pixels_rgba: np.ndarray) -> bpy.types.Image:
    h, w, _ = pixels_rgba.shape
    img = bpy.data.images.new(name=name, width=w, height=h, alpha=False)
    img.colorspace_settings.name = "sRGB"
    img.pixels.foreach_set(pixels_rgba.ravel())
    img.pack()
    return img


def make_floor_texture(floor_id: str) -> bpy.types.Image:
    size = 512
    yy, xx = np.mgrid[0:size, 0:size]
    img = np.zeros((size, size, 4), dtype=np.float32)

    if floor_id == "herringbone-oak":
        img[:, :] = hex_srgb_vec(0xC9A474)
        mod = size // 4
        stave = mod // 3
        mr = yy // mod
        mc = xx // mod
        horiz = ((mr + mc) % 2) == 0
        sub_r = (yy % mod) // stave
        sub_c = (xx % mod) // stave
        idx = np.where(horiz, mr * 7 + mc * 3 + sub_r, mr * 5 + mc * 11 + sub_c) % 4
        tones = [
            hex_srgb_vec(0xCFA978),
            hex_srgb_vec(0xC29B6A),
            hex_srgb_vec(0xD6B384),
            hex_srgb_vec(0xBA9260),
        ]
        for k, col in enumerate(tones):
            img[idx == k] = col
        grain = 0.024 * np.sin(np.where(horiz, xx * 0.18, yy * 0.18) + idx * 1.7)
        img[:, :, :3] = np.clip(img[:, :, :3] + grain[..., None], 0.0, 1.0)
        edge_h = horiz & (((yy % stave) < 3) | ((xx % mod) < 3))
        edge_v = (~horiz) & (((xx % stave) < 3) | ((yy % mod) < 3))
        img[edge_h | edge_v] = hex_srgb_vec(0x6E4B28)
    elif floor_id == "limestone-checker":
        img[:, :] = hex_srgb_vec(0xEAE4D5)
        tile = size // 2
        tx = xx % tile
        ty = yy % tile
        grout = (tx < 3) | (ty < 3)
        img[grout] = hex_srgb_vec(0xB8B0A0)
        dx = np.minimum(tx, tile - tx)
        dy = np.minimum(ty, tile - ty)
        cabochon = (dx + dy) < 38
        img[cabochon] = hex_srgb_vec(0x353836)
    elif floor_id == "terrazzo-stone":
        img[:, :] = hex_srgb_vec(0xE3DDD1)
        rng = np.random.default_rng(4201)
        chip_cols = [
            hex_srgb_vec(0x9E9587),
            hex_srgb_vec(0x6F6A63),
            hex_srgb_vec(0xC48768),
            hex_srgb_vec(0xF5F1E9),
            hex_srgb_vec(0x838F82),
            hex_srgb_vec(0xB89F78),
            hex_srgb_vec(0x54504A),
        ]
        for i in range(620):
            cx = int(rng.integers(5, size - 5))
            cy = int(rng.integers(5, size - 5))
            rx = int(rng.integers(2, 7))
            ry = int(rng.integers(2, 6))
            mask = ((xx - cx) ** 2) / max(1, rx * rx) + ((yy - cy) ** 2) / max(1, ry * ry) <= 1.0
            img[mask] = chip_cols[i % len(chip_cols)]
        divider = ((xx % (size // 2)) < 2) | ((yy % (size // 2)) < 2)
        img[divider] = hex_srgb_vec(0xB8A684)
    else:
        img[:, :] = hex_srgb_vec(0xC4B9A5)

    return create_packed_image(f"tex_floor_{floor_id}", img)


def make_zone_tile_texture(zone_kind: str) -> bpy.types.Image:
    size = 256
    yy, xx = np.mgrid[0:size, 0:size]
    base_map = {
        "wet": (0xC9D5D8, 0x8F9DA1, 64),
        "toilet": (0xDDD7CB, 0xACA496, 64),
        "corridor": (0xC7CBC2, 0x969B91, 128),
        "closet": (0xCBBFA9, 0x9C8F79, 128),
    }
    base_hex, grout_hex, step = base_map.get(zone_kind, (0xCCCCCC, 0x999999, 64))
    img = np.broadcast_to(hex_srgb_vec(base_hex), (size, size, 4)).copy()
    grout = ((xx % step) < 3) | ((yy % step) < 3)
    img[grout] = hex_srgb_vec(grout_hex)
    return create_packed_image(f"tex_zone_{zone_kind}", img)


def make_sidewalk_texture() -> bpy.types.Image:
    size = 512
    yy, xx = np.mgrid[0:size, 0:size]
    img = np.broadcast_to(hex_srgb_vec(0xCEC9BF), (size, size, 4)).copy()
    row_h = size // 4
    col_w = size // 2
    row = yy // row_h
    stagger_x = (xx + (row % 2) * (col_w // 2)) % size
    joint = ((yy % row_h) < 5) | ((stagger_x % col_w) < 5)
    img[joint] = hex_srgb_vec(0x8D8980)
    rng = np.random.default_rng(771)
    speck = rng.uniform(-0.025, 0.025, size=(size, size, 1)).astype(np.float32)
    img[:, :, :3] = np.clip(img[:, :, :3] + speck, 0.0, 1.0)
    return create_packed_image("tex_sidewalk_granite", img)


def make_wainscot_texture(wall_material: str, base_hex: int) -> bpy.types.Image:
    size = 256
    yy, xx = np.mgrid[0:size, 0:size]
    img = np.broadcast_to(hex_srgb_vec(base_hex), (size, size, 4)).copy()
    if wall_material == "parisian-boiserie":
        border = (xx < 10) | (xx > size - 11) | (yy < 14) | (yy > size - 15)
        mould = (
            ((xx >= 28) & (xx <= 33) & (yy >= 28) & (yy <= size - 29))
            | ((xx >= size - 34) & (xx <= size - 29) & (yy >= 28) & (yy <= size - 29))
            | ((yy >= 28) & (yy <= 33) & (xx >= 28) & (xx <= size - 29))
            | ((yy >= size - 34) & (yy <= size - 29) & (xx >= 28) & (xx <= size - 29))
        )
        img[border, :3] = np.clip(img[border, :3] * 0.94, 0.0, 1.0)
        img[mould, :3] = np.clip(img[mould, :3] * 0.85, 0.0, 1.0)
    else:
        slat_w = 16
        groove = (xx % slat_w) < 4
        img[groove, :3] = img[groove, :3] * 0.72
    return create_packed_image(f"tex_wainscot_{wall_material}", img)


def make_rc_stucco_texture(base_hex: int) -> bpy.types.Image:
    size = 512
    yy, xx = np.mgrid[0:size, 0:size]
    img = np.broadcast_to(hex_srgb_vec(base_hex), (size, size, 4)).copy()
    rng = np.random.default_rng(1974)
    fine = rng.uniform(-0.022, 0.022, size=(size, size, 1)).astype(np.float32)
    wave = 0.012 * np.sin(xx * 0.04) * np.cos(yy * 0.03)
    img[:, :, :3] = np.clip(img[:, :, :3] + fine + wave[..., None], 0.0, 1.0)
    # Subtle horizontal formwork / slab reveal lines
    seam = ((yy % 128) < 2) | ((xx % 256) < 1)
    img[seam, :3] = img[seam, :3] * 0.90
    return create_packed_image(f"tex_rc_stucco_{base_hex:06x}", img)


def make_asphalt_texture() -> bpy.types.Image:
    size = 512
    img = np.broadcast_to(hex_srgb_vec(0x3B3E42), (size, size, 4)).copy()
    rng = np.random.default_rng(20107)
    speck = rng.uniform(-0.055, 0.055, size=(size, size, 1)).astype(np.float32)
    coarse = rng.uniform(-0.02, 0.02, size=(size // 4, size // 4, 1)).astype(np.float32)
    coarse_up = np.repeat(np.repeat(coarse, 4, axis=0), 4, axis=1)
    img[:, :, :3] = np.clip(img[:, :, :3] + speck + coarse_up, 0.0, 1.0)
    return create_packed_image("tex_tokyo_asphalt", img)


def make_awning_texture(base_hex: int, trim_hex: int) -> bpy.types.Image:
    size = 256
    yy, xx = np.mgrid[0:size, 0:size]
    img = np.broadcast_to(hex_srgb_vec(base_hex), (size, size, 4)).copy()
    rib = ((xx % 8) < 2)
    weave = ((yy % 4) < 1)
    img[rib, :3] = img[rib, :3] * 0.92
    img[weave, :3] = img[weave, :3] * 0.97
    # Subtle woven highlight thread near seam
    trim = (yy < 10)
    img[trim] = hex_srgb_vec(trim_hex)
    return create_packed_image(f"tex_awning_{base_hex:06x}", img)


def make_signboard_texture(text: str, bg_hex: int = 0xF5EEDF, fg_hex: int = 0x3A2C23) -> bpy.types.Image:
    w, h = 512, 128
    img = np.broadcast_to(hex_srgb_vec(bg_hex), (h, w, 4)).copy()
    fg = hex_srgb_vec(fg_hex)
    # Crisp architectural double hairline frame border (3D vector text renders on top)
    img[7:10, 10 : w - 10] = fg
    img[h - 10 : h - 7, 10 : w - 10] = fg
    img[7 : h - 7, 10:13] = fg
    img[7 : h - 7, w - 13 : w - 10] = fg
    return create_packed_image(f"tex_signboard_{text or 'PURIN'}", img)


def make_blue_plaque_texture() -> bpy.types.Image:
    w, h = 128, 96
    img = np.broadcast_to(hex_srgb_vec(0xEAF2F7), (h, w, 4)).copy()
    blue = hex_srgb_vec(0x4A89B8)
    dark = hex_srgb_vec(0x2B4D6B)
    img[h - 32 : h, :] = blue
    img[0:4, :] = blue
    img[:, 0:4] = blue
    img[:, w - 4 : w] = blue
    for row_y in (46, 30, 16):
        img[row_y : row_y + 4, 16 : w - 16] = dark
    return create_packed_image("tex_hata_blue_plaque", img)


def make_grey_mosaic_tile_texture(base_hex: int = 0x9FA6AE) -> bpy.types.Image:
    size = 512
    yy, xx = np.mgrid[0:size, 0:size]
    tile = 32
    tr = yy // tile
    tc = xx // tile
    img = np.broadcast_to(hex_srgb_vec(base_hex), (size, size, 4)).copy()
    rng = np.random.default_rng(198810)
    per_tile = rng.uniform(-0.026, 0.026, size=(size // tile, size // tile, 1)).astype(np.float32)
    img[:, :, :3] = np.clip(img[:, :, :3] + per_tile[tr, tc], 0.0, 1.0)
    grout = ((xx % tile) < 3) | ((yy % tile) < 3)
    img[grout] = hex_srgb_vec(0x6D737B)
    return create_packed_image(f"tex_grey_mosaic_{base_hex:06x}", img)


def make_brown_brick_texture() -> bpy.types.Image:
    size = 512
    yy, xx = np.mgrid[0:size, 0:size]
    row_h = 32
    col_w = 96
    row = yy // row_h
    stagger_x = (xx + (row % 2) * (col_w // 2)) % size
    col = stagger_x // col_w
    img = np.broadcast_to(hex_srgb_vec(0x8D725D), (size, size, 4)).copy()
    rng = np.random.default_rng(32101)
    tone = rng.uniform(-0.045, 0.045, size=(size // row_h + 1, size // col_w + 2, 1)).astype(np.float32)
    img[:, :, :3] = np.clip(img[:, :, :3] + tone[row, col], 0.0, 1.0)
    mortar = ((yy % row_h) < 3) | ((stagger_x % col_w) < 3)
    img[mortar] = hex_srgb_vec(0x5E4B3E)
    return create_packed_image("tex_yokogawa_left_brick", img)


def make_white_tile_texture() -> bpy.types.Image:
    size = 512
    yy, xx = np.mgrid[0:size, 0:size]
    tile = 64
    img = np.broadcast_to(hex_srgb_vec(0xECEEF0), (size, size, 4)).copy()
    rng = np.random.default_rng(32102)
    speck = rng.uniform(-0.014, 0.014, size=(size, size, 1)).astype(np.float32)
    img[:, :, :3] = np.clip(img[:, :, :3] + speck, 0.0, 1.0)
    grout = ((xx % tile) < 3) | ((yy % tile) < 3)
    img[grout] = hex_srgb_vec(0xBCC2C8)
    return create_packed_image("tex_yokogawa_right_white_tile", img)


def make_terracotta_tile_texture() -> bpy.types.Image:
    size = 512
    yy, xx = np.mgrid[0:size, 0:size]
    tile = 128
    tx = xx // tile
    ty = yy // tile
    tones = (0xB86344, 0xC26F4F, 0xAD5B3D, 0xBF6948, 0xB45F40)
    img = np.zeros((size, size, 4), dtype=np.float32)
    for row in range(size // tile):
        for col in range(size // tile):
            color = hex_srgb_vec(tones[(row * 3 + col * 2) % len(tones)])
            mask = (ty == row) & (tx == col)
            img[mask] = color
    rng = np.random.default_rng(77110)
    speck = rng.uniform(-0.024, 0.024, size=(size, size, 1)).astype(np.float32)
    img[:, :, :3] = np.clip(img[:, :, :3] + speck, 0.0, 1.0)
    grout = ((xx % tile) < 5) | ((yy % tile) < 5)
    img[grout] = hex_srgb_vec(0xDDD0BE)
    return create_packed_image("tex_terracotta_threshold_tile", img)


def make_jp_address_plate_texture() -> bpy.types.Image:
    w, h = 128, 192
    img = np.broadcast_to(hex_srgb_vec(0x1E5E9E), (h, w, 4)).copy()
    white = hex_srgb_vec(0xF6F8FA)
    img[0:5, :] = white
    img[h - 5 : h, :] = white
    img[:, 0:5] = white
    img[:, w - 5 : w] = white
    img[h - 42 : h - 38, 12 : w - 12] = white
    return create_packed_image("tex_jp_address_plate_2_10", img)


def make_material(
    name: str,
    rgba: tuple[float, float, float, float],
    roughness: float = 0.7,
    metallic: float = 0.0,
    coat: float = 0.0,
    coat_roughness: float = 0.2,
    alpha: float = 1.0,
    emission_rgba: tuple[float, float, float, float] | None = None,
    emission_strength: float = 0.0,
    image: bpy.types.Image | None = None,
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
    if alpha < 1.0:
        if "Alpha" in bsdf.inputs:
            bsdf.inputs["Alpha"].default_value = alpha
        if hasattr(mat, "surface_render_method"):
            mat.surface_render_method = "BLENDED"
    if emission_rgba is not None and emission_strength > 0.0:
        if "Emission Color" in bsdf.inputs:
            bsdf.inputs["Emission Color"].default_value = emission_rgba
            bsdf.inputs["Emission Strength"].default_value = emission_strength
    if image is not None:
        tex_node = nodes.new("ShaderNodeTexImage")
        tex_node.image = image
        links.new(tex_node.outputs["Color"], bsdf.inputs["Base Color"])
    return mat


def project_box_uvs(
    obj: bpy.types.Object,
    size_three: tuple[float, float, float],
    repeat_uv: tuple[float, float] | None = None,
    world_pos_three: tuple[float, float, float] | None = None,
    world_uv_per_m: float | None = None,
) -> None:
    mesh = obj.data
    if mesh is None or not mesh.uv_layers:
        return
    uv_layer = mesh.uv_layers.active.data
    sx = max(0.01, size_three[0])
    sy = max(0.01, size_three[1])
    sz = max(0.01, size_three[2])
    ru = max(0.25, repeat_uv[0]) if repeat_uv is not None else 1.0
    rv = max(0.25, repeat_uv[1]) if repeat_uv is not None else 1.0

    for poly in mesh.polygons:
        nx, ny, nz = poly.normal.x, poly.normal.y, poly.normal.z
        for loop_idx in poly.loop_indices:
            vert = mesh.vertices[mesh.loops[loop_idx].vertex_index].co
            if abs(nz) > 0.7:
                if world_uv_per_m is not None and world_pos_three is not None:
                    uv_layer[loop_idx].uv = (
                        (world_pos_three[0] + vert.x) * world_uv_per_m,
                        (world_pos_three[2] - vert.y) * world_uv_per_m,
                    )
                else:
                    uv_layer[loop_idx].uv = ((vert.x / sx + 0.5) * ru, (vert.y / sz + 0.5) * rv)
            elif abs(ny) >= abs(nx):
                uv_layer[loop_idx].uv = ((vert.x / sx + 0.5) * ru, (vert.z / sy + 0.5) * rv)
            else:
                side_ru = max(0.25, ru * (sz / sx))
                uv_layer[loop_idx].uv = ((vert.y / sz + 0.5) * side_ru, (vert.z / sy + 0.5) * rv)


def create_empty(name: str, tx: float, ty: float, tz: float, rot_y: float = 0.0, parent=None) -> bpy.types.Object:
    bpy.ops.object.empty_add(type="PLAIN_AXES", location=(tx, -tz, ty), rotation=(0.0, 0.0, rot_y))
    obj = bpy.context.active_object
    obj.name = name
    if parent is not None:
        obj.parent = parent
    return obj


def attach_local(
    obj: bpy.types.Object,
    parent: bpy.types.Object | None,
    lx: float,
    ly: float,
    lz: float,
    rot_euler: tuple[float, float, float] = (0.0, 0.0, 0.0),
) -> bpy.types.Object:
    if parent is not None:
        obj.parent = parent
        obj.matrix_parent_inverse = Matrix.Identity(4)
    obj.location = (lx, -lz, ly)
    obj.rotation_euler = Euler(rot_euler, "XYZ")
    return obj


def add_three_box(
    name: str,
    size_three: tuple[float, float, float],
    pos_three: tuple[float, float, float],
    mat: bpy.types.Material,
    parent: bpy.types.Object | None = None,
    rot_y: float = 0.0,
    rot_x: float = 0.0,
    rot_z_three: float = 0.0,
    uv_repeat: tuple[float, float] | None = None,
    world_uv_per_m: float | None = None,
) -> bpy.types.Object:
    sx, sy, sz = size_three
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=(0.0, 0.0, 0.0))
    obj = bpy.context.active_object
    obj.name = name
    obj.data.name = f"{name}_mesh"
    obj.scale = (max(0.001, sx), max(0.001, sz), max(0.001, sy))
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    if uv_repeat is not None or world_uv_per_m is not None:
        project_box_uvs(obj, size_three, repeat_uv=uv_repeat, world_pos_three=pos_three, world_uv_per_m=world_uv_per_m)
    obj.data.materials.append(mat)
    attach_local(obj, parent, pos_three[0], pos_three[1], pos_three[2], (rot_x, -rot_z_three, rot_y))
    return obj


def add_three_cylinder(
    name: str,
    r_top: float,
    r_bot: float,
    height: float,
    pos_three: tuple[float, float, float],
    mat: bpy.types.Material,
    parent: bpy.types.Object | None = None,
    vertices: int = 18,
    scale_three: tuple[float, float, float] = (1.0, 1.0, 1.0),
    axis: str = "Y",
    rot_z_three: float = 0.0,
) -> bpy.types.Object:
    bpy.ops.mesh.primitive_cone_add(
        vertices=vertices,
        radius1=max(0.001, r_bot),
        radius2=max(0.0005, r_top),
        depth=max(0.001, height),
        location=(0.0, 0.0, 0.0),
    )
    obj = bpy.context.active_object
    obj.name = name
    obj.data.name = f"{name}_mesh"
    obj.scale = (scale_three[0], scale_three[2], scale_three[1])
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    obj.data.materials.append(mat)
    rot_euler = (0.0, -rot_z_three, 0.0)
    if axis == "X":
        rot_euler = (0.0, math.pi * 0.5, 0.0)
    elif axis == "DOWN":
        rot_euler = (math.pi, 0.0, 0.0)
    attach_local(obj, parent, pos_three[0], pos_three[1], pos_three[2], rot_euler)
    return obj


def add_three_sphere(
    name: str,
    radius: float,
    pos_three: tuple[float, float, float],
    mat: bpy.types.Material,
    parent: bpy.types.Object | None = None,
    scale_three: tuple[float, float, float] = (1.0, 1.0, 1.0),
) -> bpy.types.Object:
    bpy.ops.mesh.primitive_uv_sphere_add(
        segments=20,
        ring_count=14,
        radius=radius,
        location=(0.0, 0.0, 0.0),
    )
    obj = bpy.context.active_object
    obj.name = name
    obj.data.name = f"{name}_mesh"
    obj.scale = (scale_three[0], scale_three[2], scale_three[1])
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    obj.data.materials.append(mat)
    attach_local(obj, parent, pos_three[0], pos_three[1], pos_three[2])
    return obj


def add_three_torus(
    name: str,
    major_r: float,
    minor_r: float,
    pos_three: tuple[float, float, float],
    mat: bpy.types.Material,
    parent: bpy.types.Object | None = None,
    plane: str = "XZ",
) -> bpy.types.Object:
    bpy.ops.mesh.primitive_torus_add(
        major_radius=major_r,
        minor_radius=minor_r,
        major_segments=24,
        minor_segments=10,
        location=(0.0, 0.0, 0.0),
    )
    obj = bpy.context.active_object
    obj.name = name
    obj.data.name = f"{name}_mesh"
    obj.data.materials.append(mat)
    rot_euler = (0.0, 0.0, 0.0) if plane == "XZ" else (0.0, math.pi * 0.5, 0.0)
    attach_local(obj, parent, pos_three[0], pos_three[1], pos_three[2], rot_euler)
    return obj


def import_glb_at(
    filepath: Path,
    parent_empty: bpy.types.Object,
    local_xyz: tuple[float, float, float] = (0.0, 0.0, 0.0),
    rot_z: float = 0.0,
    scale_xyz: tuple[float, float, float] = (1.0, 1.0, 1.0),
) -> None:
    if not filepath.exists():
        return
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=str(filepath))
    imported = [o for o in bpy.data.objects if o not in before]
    roots = [o for o in imported if o.parent is None]
    for r in roots:
        r.parent = parent_empty
        r.location = (
            r.location.x * scale_xyz[0] + local_xyz[0],
            r.location.y * scale_xyz[1] + local_xyz[1],
            r.location.z * scale_xyz[2] + local_xyz[2],
        )
        r.rotation_euler = Euler((r.rotation_euler.x, r.rotation_euler.y, r.rotation_euler.z + rot_z), "XYZ")
        r.scale = (r.scale.x * scale_xyz[0], r.scale.y * scale_xyz[1], r.scale.z * scale_xyz[2])


def add_station_assembly(sid: str, skind: str, x: float, z: float, rot_y: float, mats: dict) -> None:
    station_root = create_empty(f"station_{sid}", x, 0.0, z, rot_y)

    counter_z = 0.902
    table_steel = MODELS_DIR / "prep-table-steel.glb"
    table_maple = MODELS_DIR / "prep-table-maple.glb"
    rack_glb = MODELS_DIR / "cooling-rack-16.glb"
    sink_glb = MODELS_DIR / "wash-sink.glb"

    if skind == "scale":
        import_glb_at(table_maple, station_root)
        import_glb_at(MUJOCO_DIR / "ohaus-ranger-3000" / "ohaus-r31pe6.glb", station_root, (-0.36, 0.05, counter_z))
    elif skind == "mixer":
        import_glb_at(table_steel, station_root)
        import_glb_at(MUJOCO_DIR / "aicohsha-kpl9000s" / "aicohsha-kpl9000s.glb", station_root, (0.0, -0.02, counter_z))
    elif skind == "sesame":
        import_glb_at(table_maple, station_root)
        import_glb_at(MUJOCO_DIR / "waring-wsg60" / "waring-wsg60.glb", station_root, (-0.42, 0.06, counter_z))
        import_glb_at(MUJOCO_DIR / "vitamix-quiet-one" / "vitamix-quiet-one.glb", station_root, (0.04, 0.04, counter_z))
    elif skind == "hob":
        import_glb_at(table_steel, station_root)
        import_glb_at(
            MUJOCO_DIR / "maruzen-mih-02c" / "maruzen-mih-02c.glb",
            station_root,
            (-0.36, -0.06, counter_z),
            scale_xyz=(0.82, 0.82, 0.82),
        )
        import_glb_at(MUJOCO_DIR / "vollrath-59500p" / "vollrath-59500p.glb", station_root, (0.02, -0.02, counter_z))
        import_glb_at(MUJOCO_DIR / "rinnai-rsb-150pj" / "rinnai-rsb-150pj.glb", station_root, (0.38, -0.04, counter_z))
    elif skind == "oven":
        import_glb_at(table_steel, station_root, scale_xyz=(1.0, 1.25, 1.0))
        import_glb_at(MUJOCO_DIR / "maruzen-mbco-4me" / "maruzen-mbco-4me.glb", station_root, (0.0, 0.0, counter_z))
    elif skind == "chiller":
        import_glb_at(MUJOCO_DIR / "hitachi-r-hws47xl" / "hitachi-r-hws47xl.glb", station_root, (-0.38, 0.0, 0.0))
        import_glb_at(rack_glb, station_root, (0.38, 0.0, 0.0))
    elif skind == "wash":
        import_glb_at(MUJOCO_DIR / "winterhalter-uc-l" / "winterhalter-uc-l.glb", station_root, (-0.62, 0.0, 0.0))
        import_glb_at(MUJOCO_DIR / "maruzen-bs2-126n" / "maruzen-bs2-126n.glb", station_root, (0.26, 0.0, 0.0))
        import_glb_at(MUJOCO_DIR / "sugico-to-600n" / "sugico-to-600n.glb", station_root, (0.26, 0.22, 0.80))
        import_glb_at(MUJOCO_DIR / "maruzen-bps30-12b" / "maruzen-bps30-12b.glb", station_root, (0.26, 0.15, 1.42))
        import_glb_at(MUJOCO_DIR / "maruzen-hmhs-054" / "maruzen-hmhs-054.glb", station_root, (1.12, 0.06, 0.45))
    elif skind == "beverage":
        import_glb_at(table_maple, station_root)
        import_glb_at(MUJOCO_DIR / "wpm-kd-330x" / "wpm-kd-330x.glb", station_root, (-0.34, -0.02, counter_z))
        import_glb_at(MUJOCO_DIR / "wpm-zd-17od" / "wpm-zd-17od.glb", station_root, (-0.04, -0.04, counter_z))
        import_glb_at(MUJOCO_DIR / "option-o-lagom-casa" / "option-o-lagom-casa.glb", station_root, (0.18, -0.04, counter_z))
        import_glb_at(MUJOCO_DIR / "severin-sm-3587" / "severin-sm-3587.glb", station_root, (0.42, -0.06, counter_z))
        import_glb_at(MUJOCO_DIR / "hoshizaki-im-25p" / "hoshizaki-im-25p.glb", station_root, (0.94, -0.02, 0.0))
        add_three_box(f"{sid}_cobot_base", (0.14, 0.44, 0.14), (-0.26, counter_z + 0.22, 0.0), mats["frame"], parent=station_root)
        add_three_box(f"{sid}_cobot_arm", (0.32, 0.07, 0.07), (-0.16, counter_z + 0.42, 0.0), mats["steel"], parent=station_root)
    elif skind == "pourover":
        import_glb_at(table_maple, station_root, scale_xyz=(0.76, 0.88, 1.0))
        add_three_box(f"{sid}_cobot_base", (0.14, 0.44, 0.14), (-0.22, counter_z + 0.22, 0.0), mats["frame"], parent=station_root)
        add_three_box(f"{sid}_cobot_arm", (0.36, 0.07, 0.07), (0.0, counter_z + 0.42, 0.0), mats["steel"], parent=station_root)


def build_window_opening(win: dict, mats: dict) -> None:
    win_id = win["id"]
    x0, z0, x1, z1 = win["x0"], win["z0"], win["x1"], win["z1"]
    sill = win["sillHeight"]
    head = win["headHeight"]
    panels = max(1, win["panels"])
    dx = x1 - x0
    dz = z1 - z0
    span = math.hypot(dx, dz)
    if span < 1e-3:
        return
    gh = max(0.28, head - sill)
    rot_y = -math.atan2(dz, dx)
    group = create_empty(f"window_{win_id}", (x0 + x1) * 0.5, sill + gh * 0.5, (z0 + z1) * 0.5, rot_y)

    has_transom = gh > 0.95 and not (win.get("storefront") and int(win.get("panels", 1)) == 1)
    transom_y = gh * 0.24 if has_transom else gh * 0.5
    lower_top_y = transom_y - 0.012 if has_transom else gh * 0.5 - 0.016
    lower_bot_y = -gh * 0.5 + 0.016
    sash_h = max(0.18, lower_top_y - lower_bot_y)
    sash_cy = (lower_top_y + lower_bot_y) * 0.5

    for idx, y_off in enumerate((-gh * 0.5, gh * 0.5)):
        add_three_box(f"window_{win_id}_rail_{idx}", (span + 0.03, 0.032, 0.056), (0.0, y_off, 0.0), mats["frame"], parent=group)
    for idx, x_off in enumerate((-span * 0.5, span * 0.5)):
        add_three_box(f"window_{win_id}_jamb_{idx}", (0.032, gh + 0.032, 0.056), (x_off, 0.0, 0.0), mats["frame"], parent=group)

    if has_transom:
        add_three_box(f"window_{win_id}_transom", (span + 0.02, 0.024, 0.05), (0.0, transom_y, 0.0), mats["frame"], parent=group)
        tg_h = max(0.12, gh * 0.5 - transom_y - 0.02)
        add_three_box(
            f"window_{win_id}_transom_glass",
            (span - 0.02, tg_h, 0.014),
            (0.0, transom_y + 0.012 + tg_h * 0.5, 0.0),
            mats["glass"],
            parent=group,
        )

    bay_w = span / panels
    for i in range(panels):
        hinge_left = (i % 2) == 0
        hinge_offset = i * bay_w + 0.014 if hinge_left else (i + 1) * bay_w - 0.014
        sash_w = max(0.14, bay_w - 0.024)
        cx = (hinge_offset - span * 0.5) + (sash_w * 0.5 if hinge_left else -sash_w * 0.5)
        add_three_box(f"window_{win_id}_pane_{i}", (sash_w - 0.036, sash_h - 0.036, 0.014), (cx, sash_cy, 0.0), mats["glass"], parent=group)
        for r_idx, sy in enumerate((-sash_h * 0.5 + 0.012, sash_h * 0.5 - 0.012)):
            add_three_box(f"window_{win_id}_srail_{i}_{r_idx}", (sash_w, 0.024, 0.036), (cx, sash_cy + sy, 0.0), mats["frame"], parent=group)
        for s_idx, sx in enumerate((cx - sash_w * 0.5 + 0.012, cx + sash_w * 0.5 - 0.012)):
            add_three_box(f"window_{win_id}_sstile_{i}_{s_idx}", (0.024, sash_h, 0.036), (sx, sash_cy, 0.0), mats["frame"], parent=group)
        latch_x = cx + sash_w * 0.5 - 0.028 if hinge_left else cx - sash_w * 0.5 + 0.028
        add_three_box(f"window_{win_id}_latch_{i}", (0.012, 0.09, 0.048), (latch_x, sash_cy, 0.0), mats["brass"], parent=group)


def door_closed_angle_three(door: dict) -> float:
    open_ang = math.atan2(door["leafZ"] - door["hingeZ"], door["leafX"] - door["hingeX"])
    return open_ang + door["swingRad"]


def build_door_opening(door: dict, mats: dict) -> None:
    did = door["id"]
    hx, hz = door["hingeX"], door["hingeZ"]
    width = door["width"]
    dh = door["height"]
    closed_three = door_closed_angle_three(door)
    rot_y = -closed_three

    frame_cx = hx + math.cos(closed_three) * width * 0.5
    frame_cz = hz + math.sin(closed_three) * width * 0.5
    frame_group = create_empty(f"door_{did}", frame_cx, dh * 0.5, frame_cz, rot_y)

    for idx, x_sign in enumerate((-1.0, 1.0)):
        add_three_box(f"door_{did}_jamb_{idx}", (0.028, dh + 0.02, 0.072), (x_sign * width * 0.5, 0.0, 0.0), mats["frame"], parent=frame_group)
    add_three_box(f"door_{did}_header", (width + 0.04, 0.032, 0.074), (0.0, dh * 0.5, 0.0), mats["frame"], parent=frame_group)
    add_three_box(f"door_{did}_threshold", (width, 0.008, 0.06), (0.0, -dh * 0.5 + 0.004, 0.0), mats["brass"], parent=frame_group)

    if "toilet" in did:
        add_three_box(f"door_{did}_leaf", (width - 0.012, dh - 0.016, 0.042), (0.0, 0.0, 0.0), mats["door"], parent=frame_group)
        add_three_box(f"door_{did}_lever", (0.09, 0.018, 0.09), (width * 0.36, -0.06, 0.0), mats["brass"], parent=frame_group)
    else:
        stile_w = 0.065
        top_rail_h = 0.065
        bot_rail_h = 0.22
        glass_w = max(0.12, width - stile_w * 2.0)
        glass_h = max(0.2, dh - top_rail_h - bot_rail_h)
        for sign, suffix in ((-1.0, "left"), (1.0, "right")):
            add_three_box(
                f"door_{did}_stile_{suffix}",
                (stile_w, dh - 0.016, 0.044),
                (sign * (width * 0.5 - stile_w * 0.5), 0.0, 0.0),
                mats["frame"],
                parent=frame_group,
            )
        add_three_box(f"door_{did}_rail_top", (glass_w, top_rail_h, 0.044), (0.0, dh * 0.5 - top_rail_h * 0.5, 0.0), mats["frame"], parent=frame_group)
        add_three_box(f"door_{did}_rail_bot", (glass_w, bot_rail_h, 0.044), (0.0, -dh * 0.5 + bot_rail_h * 0.5, 0.0), mats["door"], parent=frame_group)
        add_three_box(
            f"door_{did}_glass",
            (glass_w, glass_h, 0.014),
            (0.0, -dh * 0.5 + bot_rail_h + glass_h * 0.5, 0.0),
            mats["glass"],
            parent=frame_group,
        )
        for z_sign, z_lbl in ((-1.0, "in"), (1.0, "out")):
            add_three_cylinder(
                f"door_{did}_pull_{z_lbl}",
                0.009,
                0.009,
                0.34,
                (width * 0.38, -0.02, z_sign * 0.036),
                mats["brass"],
                parent=frame_group,
                vertices=12,
            )


def build_plumbing_fixture(fix: dict, mats: dict) -> None:
    fid = fix["id"]
    fkind = fix["kind"]
    w = abs(fix["x1"] - fix["x0"])
    d = abs(fix["z1"] - fix["z0"])
    cx = (fix["x0"] + fix["x1"]) * 0.5
    cz = (fix["z0"] + fix["z1"]) * 0.5
    h = fix["height"]

    if fkind == "sink-counter":
        group = create_empty(f"fixture_{fid}", cx, 0.0, cz)
        body_h = max(0.2, h - 0.12)
        add_three_box(f"{fid}_toekick", (w - 0.04, 0.09, d - 0.05), (0.0, 0.045, -0.01), mats["plinth"], parent=group)
        add_three_box(f"{fid}_body", (w, body_h, d - 0.02), (0.0, 0.09 + body_h * 0.5, 0.0), mats["steel"], parent=group)
        add_three_box(f"{fid}_deck", (w + 0.016, 0.036, d + 0.016), (0.0, h - 0.014, 0.0), mats["steel"], parent=group)

        for idx, x_sign in enumerate((-0.24, 0.24)):
            add_three_box(
                f"{fid}_door_{idx}",
                (w * 0.44, body_h - 0.06, 0.012),
                (w * x_sign, 0.09 + body_h * 0.5, d * 0.5 - 0.006),
                mats["steel"],
                parent=group,
            )
            add_three_box(
                f"{fid}_pull_{idx}",
                (0.014, 0.16, 0.022),
                (w * (x_sign * 0.35), 0.09 + body_h * 0.58, d * 0.5 + 0.008),
                mats["brass"],
                parent=group,
            )

        add_three_box(f"{fid}_splash", (w + 0.01, 0.16, 0.028), (0.0, h + 0.08, -d * 0.5 + 0.014), mats["steel"], parent=group)
        add_three_cylinder(
            f"{fid}_utensil_rail",
            0.006,
            0.006,
            w * 0.78,
            (0.0, h + 0.12, -d * 0.5 + 0.042),
            mats["brass"],
            parent=group,
            axis="X",
            vertices=12,
        )

        basin_w = min(w * 0.36, 0.48)
        basin_d = d * 0.64
        for idx, x_sign in enumerate((-0.22, 0.18)):
            add_three_box(f"{fid}_rim_{idx}", (basin_w + 0.03, 0.012, basin_d + 0.03), (w * x_sign, h + 0.006, 0.02), mats["steel"], parent=group)
            add_three_box(f"{fid}_basin_{idx}", (basin_w, 0.016, basin_d), (w * x_sign, h + 0.01, 0.02), mats["basin"], parent=group)
            add_three_cylinder(
                f"{fid}_strainer_{idx}",
                0.028,
                0.028,
                0.018,
                (w * x_sign, h + 0.012, 0.02),
                mats["steel"],
                parent=group,
                vertices=14,
            )

        add_three_cylinder(f"{fid}_faucet_stem", 0.014, 0.018, 0.28, (-w * 0.02, h + 0.14, -d * 0.35), mats["steel"], parent=group)
        add_three_cylinder(f"{fid}_faucet_spring", 0.021, 0.021, 0.13, (-w * 0.02, h + 0.19, -d * 0.35), mats["brass"], parent=group)
        add_three_box(f"{fid}_faucet_arm", (0.022, 0.022, 0.19), (-w * 0.02, h + 0.29, -d * 0.255), mats["steel"], parent=group)
        add_three_cylinder(
            f"{fid}_faucet_nozzle",
            0.004,
            0.022,
            0.055,
            (-w * 0.02, h + 0.25, -d * 0.16),
            mats["brass"],
            parent=group,
            axis="DOWN",
            vertices=14,
        )
        for idx, h_sign in enumerate((-1.0, 1.0)):
            add_three_box(
                f"{fid}_lever_{idx}",
                (0.06, 0.012, 0.016),
                (-w * 0.02 + h_sign * 0.055, h + 0.06, -d * 0.34),
                mats["brass"],
                parent=group,
            )

        drain_w = min(w * 0.62, 0.82)
        add_three_box(f"{fid}_drain", (drain_w, 0.006, 0.16), (0.0, 0.004, d * 0.5 + 0.18), mats["basin"], parent=group)
        add_three_box(
            f"{fid}_wash_water",
            (basin_w * 0.92, 0.006, basin_d * 0.92),
            (-w * 0.22, h + 0.02, 0.02),
            mats["water"],
            parent=group,
        )
        for m in range(3):
            add_three_box(
                f"{fid}_mould_{m}",
                (0.18, 0.007, 0.22),
                (w * 0.34, h + 0.014 + m * 0.012, 0.02),
                mats["basin"],
                parent=group,
                rot_z_three=0.08,
            )

    elif fkind == "toilet":
        facing = fix.get("facing", "south")
        rot_y = (
            math.pi
            if facing == "north"
            else (math.pi * 0.5 if facing == "east" else (-math.pi * 0.5 if facing == "west" else 0.0))
        )
        group = create_empty(f"fixture_{fid}", cx, 0.0, cz, rot_y)
        tank_h = h * 0.82
        add_three_box(f"{fid}_tank", (0.36, tank_h, 0.17), (0.0, tank_h * 0.5, -0.20), mats["ceramic"], parent=group)
        add_three_box(f"{fid}_flush", (0.14, 0.075, 0.012), (0.0, tank_h + 0.12, -0.275), mats["brass"], parent=group)
        add_three_cylinder(
            f"{fid}_bowl",
            0.175,
            0.135,
            0.40,
            (0.0, 0.20, 0.06),
            mats["ceramic"],
            parent=group,
            scale_three=(0.95, 1.0, 1.18),
        )
        add_three_cylinder(
            f"{fid}_lid",
            0.18,
            0.18,
            0.028,
            (0.0, 0.415, 0.06),
            mats["ceramic"],
            parent=group,
            scale_three=(0.95, 1.0, 1.18),
        )
        add_three_cylinder(
            f"{fid}_minisink",
            0.11,
            0.088,
            0.036,
            (0.0, tank_h + 0.016, -0.20),
            mats["ceramic"],
            parent=group,
            scale_three=(1.15, 1.0, 0.68),
        )
        add_three_cylinder(f"{fid}_minifaucet", 0.009, 0.011, 0.085, (0.0, tank_h + 0.058, -0.245), mats["brass"], parent=group, vertices=12)

    elif fkind == "pipe-shaft":
        shaft_h = max(h, 2.25)
        add_three_box(f"fixture_{fid}", (w + 0.004, shaft_h, d + 0.004), (cx, shaft_h * 0.5, cz), mats["column"])
        add_three_box(f"fixture_{fid}_plinth", (w + 0.02, 0.09, d + 0.02), (cx, 0.045, cz), mats["plinth"])
        add_three_box(f"fixture_{fid}_cap", (w + 0.018, 0.024, d + 0.018), (cx, shaft_h + 0.012, cz), mats["cap"])


def build_floor_plan_stair(stair: dict, max_rise: float, mats: dict) -> None:
    sid = stair["id"]
    group = create_empty(f"stair_{sid}", 0.0, 0.0, 0.0)
    total_steps = 10
    total_rise = min(stair["riseHeight"], max_rise)
    step_h = total_rise / total_steps

    lower_count = 4
    lower_span_x = stair["x1"] - stair["turnSplitX"]
    lower_run = lower_span_x / lower_count
    lower_depth_z = stair["z1"] - stair["lowerTopZ"]
    lower_cz = (stair["lowerTopZ"] + stair["z1"]) * 0.5
    for i in range(lower_count):
        h = step_h * (i + 1)
        cx = stair["x1"] - lower_run * (i + 0.5)
        add_three_box(
            f"{sid}_lower_riser_{i}",
            (lower_run - 0.004, h, lower_depth_z - 0.008),
            (cx, h * 0.5, lower_cz),
            mats["column"],
            parent=group,
        )
        add_three_box(
            f"{sid}_lower_tread_{i}",
            (lower_run + 0.012, 0.024, lower_depth_z),
            (cx, h + 0.012, lower_cz),
            mats["wainscot"],
            parent=group,
        )
        add_three_box(
            f"{sid}_lower_nosing_{i}",
            (0.014, 0.01, lower_depth_z - 0.01),
            (cx + lower_run * 0.5 + 0.002, h + 0.02, lower_cz),
            mats["brass"],
            parent=group,
        )

    winder_w = stair["turnSplitX"] - stair["x0"]
    winder_d = stair["z1"] - stair["lowerTopZ"]
    for w_idx in range(3):
        h = step_h * (lower_count + 1 + w_idx)
        z_max = (
            stair["z1"]
            if w_idx == 0
            else (stair["z1"] - winder_d * 0.34 if w_idx == 1 else stair["z1"] - winder_d * 0.66)
        )
        x_max = (
            stair["turnSplitX"]
            if w_idx == 0
            else (stair["x0"] + winder_w * 0.78 if w_idx == 1 else stair["x0"] + winder_w * 0.96)
        )
        tier_w = x_max - stair["x0"]
        tier_d = z_max - stair["lowerTopZ"]
        cx = (stair["x0"] + x_max) * 0.5
        cz = (stair["lowerTopZ"] + z_max) * 0.5
        add_three_box(
            f"{sid}_winder_body_{w_idx}",
            (tier_w - 0.006, h, tier_d - 0.006),
            (cx, h * 0.5, cz),
            mats["column"],
            parent=group,
        )
        add_three_box(
            f"{sid}_winder_cap_{w_idx}",
            (tier_w, 0.024, tier_d),
            (cx, h + 0.012, cz),
            mats["wainscot"],
            parent=group,
        )

    upper_count = 3
    upper_span_z = stair["lowerTopZ"] - stair["z0"]
    upper_run = upper_span_z / upper_count
    upper_cx = (stair["x0"] + stair["turnSplitX"]) * 0.5
    for i in range(upper_count):
        h = step_h * (lower_count + 3 + i + 1)
        cz = stair["lowerTopZ"] - upper_run * (i + 0.5)
        add_three_box(
            f"{sid}_upper_riser_{i}",
            (winder_w - 0.008, h, upper_run - 0.004),
            (upper_cx, h * 0.5, cz),
            mats["column"],
            parent=group,
        )
        add_three_box(
            f"{sid}_upper_tread_{i}",
            (winder_w, 0.024, upper_run + 0.012),
            (upper_cx, h + 0.012, cz),
            mats["wainscot"],
            parent=group,
        )
        add_three_box(
            f"{sid}_upper_nosing_{i}",
            (winder_w - 0.01, 0.01, 0.014),
            (upper_cx, h + 0.02, cz + upper_run * 0.5 + 0.002),
            mats["brass"],
            parent=group,
        )

    rail_h = min(0.86, max_rise * 0.62)
    corner_y = step_h * (lower_count + 2)
    newel_h = corner_y + rail_h
    add_three_cylinder(
        f"{sid}_newel",
        0.02,
        0.022,
        newel_h,
        (stair["turnSplitX"], newel_h * 0.5, stair["lowerTopZ"]),
        mats["frame"],
        parent=group,
        vertices=12,
    )
    end_post_h = total_rise + rail_h
    add_three_cylinder(
        f"{sid}_end_post",
        0.018,
        0.02,
        end_post_h,
        (stair["turnSplitX"], end_post_h * 0.5, stair["z0"] + 0.04),
        mats["frame"],
        parent=group,
        vertices=12,
    )


def build_overhead_and_hood(plan: dict, lighting_style: str, oven_pose: dict, mats: dict) -> None:
    w = plan["width"]
    d = plan["depth"]
    ceiling_h = plan["ceilingHeight"]
    fixture_y = 2.28
    cord_h = max(0.28, ceiling_h - fixture_y)
    main_zones = [z for z in plan["zones"] if z["kind"] == "main"]
    has_voids = bool(plan.get("voids")) and len(main_zones) > 0

    def span_for_z(pz: float) -> tuple[float, float]:
        if not has_voids:
            return (-w * 0.5, w * 0.5)
        matching = [z for z in main_zones if min(z["z0"], z["z1"]) - 0.05 <= pz <= max(z["z0"], z["z1"]) + 0.05]
        pool = matching if matching else main_zones
        return (
            min(min(z["x0"], z["x1"]) for z in pool),
            max(max(z["x0"], z["x1"]) for z in pool),
        )

    rear_z = -d * 0.08
    front_lamp_z = d * 0.28
    rear_min_x, rear_max_x = span_for_z(rear_z)
    front_min_x, front_max_x = span_for_z(front_lamp_z)
    rear_cx = (rear_min_x + rear_max_x) * 0.5
    rear_span_w = rear_max_x - rear_min_x
    front_cx = (front_min_x + front_max_x) * 0.5
    front_span_w = front_max_x - front_min_x
    pendant_positions = [
        (rear_cx - rear_span_w * 0.24, rear_z),
        (rear_cx + rear_span_w * 0.22, rear_z),
        (front_cx - front_span_w * 0.22, front_lamp_z),
        (front_cx + front_span_w * 0.18, front_lamp_z),
    ]
    for i, (px, pz) in enumerate(pendant_positions):
        lamp = create_empty(f"overhead_lamp_{i}", px, fixture_y, pz)
        add_three_cylinder(f"lamp_{i}_rosette", 0.042, 0.048, 0.018, (0.0, cord_h, 0.0), mats["brass"], parent=lamp)
        add_three_cylinder(f"lamp_{i}_cord", 0.005, 0.005, cord_h, (0.0, cord_h * 0.5, 0.0), mats["frame"], parent=lamp, vertices=8)
        if lighting_style == "atelier-track":
            add_three_box(f"lamp_{i}_bar", (0.72, 0.03, 0.046), (0.0, 0.0, 0.0), mats["frame"], parent=lamp)
            add_three_box(f"lamp_{i}_caps", (0.74, 0.018, 0.052), (0.0, 0.008, 0.0), mats["brass"], parent=lamp)
            add_three_box(f"lamp_{i}_glow", (0.66, 0.014, 0.034), (0.0, -0.017, 0.0), mats["bulb"], parent=lamp)
        else:
            add_three_cylinder(f"lamp_{i}_collar", 0.028, 0.048, 0.07, (0.0, 0.045, 0.0), mats["brass"], parent=lamp)
            add_three_cylinder(f"lamp_{i}_shade", 0.025, 0.17, 0.14, (0.0, -0.02, 0.0), mats["shade_glass"], parent=lamp, vertices=24)
            add_three_torus(f"lamp_{i}_rim", 0.17, 0.006, (0.0, -0.09, 0.0), mats["brass"], parent=lamp, plane="XZ")
            add_three_sphere(f"lamp_{i}_bulb", 0.042, (0.0, -0.045, 0.0), mats["bulb"], parent=lamp)

    hood = create_empty("canopy_exhaust_hood", oven_pose["x"], 2.12, oven_pose["z"], oven_pose["rotY"])
    add_three_box("hood_lower_skirt", (1.60, 0.13, 1.06), (0.0, -0.045, 0.0), mats["steel"], parent=hood)
    add_three_box("hood_upper_plenum", (1.44, 0.13, 0.92), (0.0, 0.08, 0.0), mats["steel"], parent=hood)
    add_three_box("hood_baffle", (1.38, 0.032, 0.36), (0.0, -0.05, -0.20), mats["basin"], parent=hood, rot_x=0.38)
    add_three_box("hood_task_strip", (1.16, 0.016, 0.06), (0.0, -0.105, 0.28), mats["bulb"], parent=hood)
    add_three_cylinder("hood_spiral_duct", 0.18, 0.19, 0.46, (0.0, 0.36, -0.16), mats["steel"], parent=hood, vertices=20)
    for r_idx, ry in enumerate((0.22, 0.38, 0.52)):
        add_three_torus(f"hood_collar_{r_idx}", 0.192, 0.009, (0.0, ry, -0.16), mats["basin"], parent=hood, plane="XZ")
    for rx_i, rx in enumerate((-0.64, 0.64)):
        for rz_i, rz in enumerate((-0.38, 0.38)):
            add_three_cylinder(f"hood_rod_{rx_i}_{rz_i}", 0.008, 0.008, 0.44, (rx, 0.35, rz), mats["frame"], parent=hood, vertices=8)
    add_three_box("hood_brass_trim", (1.62, 0.022, 1.08), (0.0, -0.11, 0.0), mats["brass"], parent=hood)


def build_storefront_furnishings(placements: dict, mats: dict, display_pies: bool = False) -> None:
    # 1. Customer bench
    bench_pose = placements["decor-bench"]
    bench = create_empty("decor_bench", bench_pose["x"], 0.0, bench_pose["z"], bench_pose["rotY"])
    add_three_box("bench_deck", (1.12, 0.042, 0.42), (0.0, 0.38, 0.0), mats["wainscot"], parent=bench)
    add_three_box("bench_trim", (1.13, 0.016, 0.43), (0.0, 0.365, 0.0), mats["brass"], parent=bench)
    add_three_box("bench_cushion", (1.06, 0.072, 0.38), (0.0, 0.438, 0.0), mats["leather"], parent=bench)
    for idx, sx in enumerate((-0.34, -0.17, 0.0, 0.17, 0.34)):
        add_three_box(f"bench_seam_{idx}", (0.008, 0.076, 0.384), (sx, 0.438, 0.0), mats["leather_seam"], parent=bench)
    add_three_box("bench_backrest", (1.06, 0.18, 0.045), (0.0, 0.65, 0.175), mats["wainscot"], parent=bench)
    add_three_cylinder("bench_bolster", 0.048, 0.048, 1.02, (0.0, 0.63, 0.135), mats["leather"], parent=bench, axis="X")
    for idx, bx in enumerate((-0.42, 0.42)):
        add_three_cylinder(f"bench_post_{idx}", 0.012, 0.012, 0.24, (bx, 0.52, 0.175), mats["brass"], parent=bench, vertices=10)
    for lx_i, lx in enumerate((-0.48, 0.48)):
        for lz_i, lz in enumerate((-0.16, 0.16)):
            add_three_cylinder(f"bench_leg_{lx_i}_{lz_i}", 0.02, 0.015, 0.36, (lx, 0.18, lz), mats["frame"], parent=bench, vertices=12)
            add_three_cylinder(f"bench_foot_{lx_i}_{lz_i}", 0.016, 0.016, 0.055, (lx, 0.028, lz), mats["brass"], parent=bench, vertices=12)
    add_three_cylinder("bench_stretcher", 0.01, 0.01, 0.96, (0.0, 0.12, 0.0), mats["brass"], parent=bench, axis="X", vertices=10)

    # 2. Pastry vitrine showcase
    vit_pose = placements["decor-vitrine"]
    vitrine = create_empty("decor_vitrine", vit_pose["x"], 0.0, vit_pose["z"], vit_pose["rotY"])
    add_three_box("vitrine_base", (1.12, 0.76, 0.50), (0.0, 0.38, 0.0), mats["wainscot"], parent=vitrine, uv_repeat=(1.5, 1.0))
    add_three_box("vitrine_plinth", (1.135, 0.065, 0.515), (0.0, 0.032, 0.0), mats["brass"], parent=vitrine)
    add_three_box("vitrine_collar", (1.13, 0.018, 0.51), (0.0, 0.752, 0.0), mats["brass"], parent=vitrine)
    add_three_box("vitrine_marble_top", (1.16, 0.038, 0.54), (0.0, 0.779, 0.0), mats["marble"], parent=vitrine)
    add_three_box("vitrine_glass_hood", (1.08, 0.42, 0.45), (0.0, 1.01, 0.0), mats["glass"], parent=vitrine)
    for cx_i, cx in enumerate((-0.54, 0.54)):
        for cz_i, cz in enumerate((-0.225, 0.225)):
            add_three_box(f"vitrine_post_{cx_i}_{cz_i}", (0.016, 0.43, 0.016), (cx, 1.01, cz), mats["brass"], parent=vitrine)
    add_three_box("vitrine_top_frame", (1.11, 0.022, 0.47), (0.0, 1.222, 0.0), mats["brass"], parent=vitrine)
    add_three_box("vitrine_led", (1.02, 0.01, 0.028), (0.0, 1.206, 0.16), mats["bulb"], parent=vitrine)
    add_three_box("vitrine_mid_shelf", (1.04, 0.014, 0.36), (0.0, 0.99, 0.0), mats["marble"], parent=vitrine)

    loose_idx = 0
    for t_idx, tx in enumerate((-0.34, 0.0, 0.34)):
        add_three_box(f"vitrine_tray_{t_idx}", (0.27, 0.012, 0.31), (tx, 0.804, 0.0), mats["brass"], parent=vitrine)
        for pz in (-0.105, -0.035, 0.035, 0.105):
            for px in (-0.072, 0.072):
                if loose_idx < 12:
                    add_three_box(
                        f"vitrine_financier_{loose_idx}",
                        (0.072, 0.026, 0.042),
                        (tx + px, 0.824, pz),
                        mats["pastry_gold"],
                        parent=vitrine,
                    )
                loose_idx += 1

    if display_pies:
        led_2700k = make_material(
            "VitrineLED2700K",
            hex_rgba(0xFFE5AB),
            roughness=0.2,
            emission_rgba=hex_rgba(0xFFBD58),
            emission_strength=6.5,
        )
        add_three_box("vitrine_led_lower", (1.0, 0.01, 0.024), (0.0, 0.98, 0.14), led_2700k, parent=vitrine)
        crust_mat = make_material(
            "GoldenPieCrust",
            hex_rgba(0xD98A2F),
            roughness=0.38,
            metallic=0.04,
            coat=0.28,
            coat_roughness=0.30,
        )
        crust_rim_mat = make_material("GoldenPieCrustRim", hex_rgba(0xC57422), roughness=0.44, metallic=0.03)
        filling_mat = make_material("GoldenPieFilling", hex_rgba(0xA43F1C), roughness=0.22, coat=0.65, coat_roughness=0.16)
        stand_mat = make_material("PiePedestalPorcelain", hex_rgba(0xF7F1E6), roughness=0.20, coat=0.55, coat_roughness=0.18)

        for p_idx, (px, py, pz, rad) in enumerate(((-0.31, 0.998, 0.01, 0.11), (0.0, 0.998, 0.02, 0.12), (0.31, 0.998, 0.01, 0.105))):
            pie = create_empty(f"vitrine_golden_pie_{p_idx}", px, py, pz, parent=vitrine)
            add_three_cylinder(f"pie_foot_{p_idx}", rad * 0.44, rad * 0.56, 0.036, (0.0, 0.018, 0.0), mats["brass"], parent=pie, vertices=18)
            add_three_cylinder(f"pie_plate_{p_idx}", rad * 1.12, rad * 1.04, 0.014, (0.0, 0.042, 0.0), stand_mat, parent=pie, vertices=22)
            add_three_cylinder(f"pie_dish_{p_idx}", rad * 0.98, rad * 0.84, 0.042, (0.0, 0.070, 0.0), crust_rim_mat, parent=pie, vertices=22)
            add_three_cylinder(f"pie_fill_{p_idx}", rad * 0.88, rad * 0.88, 0.012, (0.0, 0.092, 0.0), filling_mat, parent=pie, vertices=20)
            add_three_sphere(f"pie_dome_{p_idx}", rad * 0.92, (0.0, 0.088, 0.0), crust_mat, parent=pie, scale_three=(1.0, 0.34, 1.0))
            add_three_torus(f"pie_crimp_{p_idx}", rad * 0.93, 0.013, (0.0, 0.094, 0.0), crust_rim_mat, parent=pie, plane="XZ")
            for s_idx, off in enumerate((-0.045, 0.0, 0.045)):
                add_three_box(f"pie_lat_a_{p_idx}_{s_idx}", (rad * 1.56, 0.008, 0.014), (0.0, 0.116, off), crust_rim_mat, parent=pie)
                add_three_box(f"pie_lat_b_{p_idx}_{s_idx}", (0.014, 0.008, rad * 1.56), (off, 0.119, 0.0), crust_rim_mat, parent=pie)
    else:
        box_idx = 0
        for bz in (-0.075, 0.075):
            for bx in (-0.36, -0.12, 0.12, 0.36):
                if box_idx < 3:
                    add_three_box(f"vitrine_ballotin_{box_idx}", (0.185, 0.072, 0.125), (bx, 1.036, bz), mats["gift_box"], parent=vitrine)
                    add_three_box(f"vitrine_ribbon_x_{box_idx}", (0.189, 0.076, 0.018), (bx, 1.036, bz), mats["brass"], parent=vitrine)
                    add_three_box(f"vitrine_ribbon_z_{box_idx}", (0.018, 0.076, 0.129), (bx, 1.036, bz), mats["brass"], parent=vitrine)
                box_idx += 1

    import_glb_at(
        MUJOCO_DIR / "square-register-2g" / "square-register-2g.glb",
        vitrine,
        (0.32, -0.02, 1.233),
        scale_xyz=(0.82, 0.82, 0.82),
    )
    import_glb_at(
        MUJOCO_DIR / "star-mcp31lb" / "star-mcp31lb.glb",
        vitrine,
        (0.48, 0.08, 1.233),
        scale_xyz=(0.86, 0.86, 0.86),
    )

    # 3. Interior olive tree planter
    plt_pose = placements["decor-planter"]
    planter = create_empty("decor_planter", plt_pose["x"], 0.0, plt_pose["z"], plt_pose["rotY"])
    add_three_cylinder("planter_saucer", 0.155, 0.15, 0.028, (0.0, 0.014, 0.0), mats["brass"], parent=planter)
    add_three_cylinder("planter_pot", 0.19, 0.142, 0.40, (0.0, 0.22, 0.0), mats["ceramic"], parent=planter, vertices=22)
    add_three_torus("planter_rim", 0.186, 0.016, (0.0, 0.42, 0.0), mats["ceramic"], parent=planter, plane="XZ")
    add_three_cylinder("planter_soil", 0.174, 0.174, 0.02, (0.0, 0.41, 0.0), mats["soil"], parent=planter)
    add_three_cylinder("planter_trunk", 0.022, 0.034, 0.64, (0.0, 0.71, 0.0), mats["trunk"], parent=planter, vertices=12)
    add_three_cylinder("planter_branch_l", 0.012, 0.018, 0.24, (-0.06, 0.88, 0.03), mats["trunk"], parent=planter, rot_z_three=0.48, vertices=10)
    add_three_cylinder("planter_branch_r", 0.012, 0.018, 0.22, (0.065, 0.91, -0.02), mats["trunk"], parent=planter, rot_z_three=-0.45, vertices=10)
    add_three_sphere("planter_crown_main", 0.21, (0.0, 1.10, 0.0), mats["leaf"], parent=planter, scale_three=(1.05, 0.88, 1.05))
    add_three_sphere("planter_crown_l", 0.15, (-0.12, 0.97, 0.06), mats["leaf_silver"], parent=planter)
    add_three_sphere("planter_crown_r", 0.145, (0.125, 1.01, -0.05), mats["leaf_silver"], parent=planter)
    add_three_sphere("planter_crown_top", 0.13, (0.02, 1.24, 0.03), mats["leaf"], parent=planter)


def build_exterior_threshold(plan: dict, mats: dict) -> None:
    w = plan["width"]
    d = plan["depth"]
    front_z = d * 0.5
    has_south_opening = any(abs(dr["hingeZ"] - front_z) < 0.3 for dr in plan["doors"]) or any(
        abs(win["z0"] - front_z) < 0.3 for win in plan["windows"]
    )
    if not has_south_opening:
        foyer_door = next(
            (dr for dr in plan["doors"] if dr["id"] in ("door-storefront-double", "door-front-entry")),
            plan["doors"][0] if plan["doors"] else None,
        )
        foyer_zone = next((z for z in plan["zones"] if z["id"] == "entry-foyer"), None)
        ext_north_z = min(foyer_zone["z0"], foyer_zone["z1"]) if foyer_zone else -d * 0.3
        ext_min_x = 0.47
        ext_max_x = w * 0.5
        ext_center_x = (ext_min_x + ext_max_x) * 0.5
        apron_w = (ext_max_x - ext_min_x) + 0.28
        apron_d = 0.82
        apron_z = ext_north_z - 0.14 - apron_d * 0.5
        group = create_empty("storefront_threshold", 0.0, 0.0, 0.0)
        add_three_box(
            "storefront_sidewalk_apron",
            (apron_w, 0.068, apron_d),
            (ext_center_x, -0.052, apron_z),
            mats["sidewalk"],
            parent=group,
            uv_repeat=(apron_w * 0.9, apron_d * 0.9),
        )
        add_three_box(
            "storefront_street_curb",
            (apron_w + 0.04, 0.076, 0.11),
            (ext_center_x, -0.044, apron_z - apron_d * 0.5 - 0.055),
            mats["curb"],
            parent=group,
        )
        door_w = foyer_door["width"] if foyer_door else 0.74
        mat_cx = (foyer_door["hingeX"] - door_w * 0.5) if foyer_door else 1.16
        mat_z = (foyer_door["hingeZ"] if foyer_door else -1.44) - 0.24
        mat_w = max(0.54, door_w - 0.04)
        mat_d = 0.28
        add_three_box("storefront_mat_frame", (mat_w + 0.024, 0.005, mat_d + 0.024), (mat_cx, 0.005, mat_z), mats["brass"], parent=group)
        add_three_box("storefront_mat_body", (mat_w, 0.007, mat_d), (mat_cx, 0.0065, mat_z), mats["coir_mat"], parent=group)
        menu_board = create_empty(
            "storefront_menu_board",
            ext_max_x - 0.24,
            0.004,
            (foyer_door["hingeZ"] if foyer_door else -1.44) - 0.62,
            -0.35,
            parent=group,
        )
        for idx, z_sign in enumerate((-1.0, 1.0)):
            add_three_box(
                f"menu_panel_{idx}",
                (0.36, 0.54, 0.02),
                (0.0, 0.29, z_sign * 0.085),
                mats["wainscot"],
                parent=menu_board,
                rot_x=z_sign * -0.18,
            )
            add_three_box(
                f"menu_card_{idx}",
                (0.29, 0.39, 0.006),
                (0.0, 0.30, z_sign * 0.098),
                mats["ceramic"],
                parent=menu_board,
                rot_x=z_sign * -0.18,
            )
        return

    front_zones = (
        [z for z in plan["zones"] if abs(max(z["z0"], z["z1"]) - front_z) < 0.05]
        if plan.get("voids")
        else []
    )
    front_min_x = min(min(z["x0"], z["x1"]) for z in front_zones) if front_zones else -w * 0.5
    front_max_x = max(max(z["x0"], z["x1"]) for z in front_zones) if front_zones else w * 0.5
    front_center_x = (front_min_x + front_max_x) * 0.5
    apron_w = (front_max_x - front_min_x) + 0.44
    apron_d = 0.92
    apron_z = front_z + 0.14 + apron_d * 0.5
    curb_z = front_z + 0.14 + apron_d + 0.055

    group = create_empty("storefront_threshold", 0.0, 0.0, 0.0)
    add_three_box(
        "storefront_sidewalk_apron",
        (apron_w, 0.068, apron_d),
        (front_center_x, -0.052, apron_z),
        mats["sidewalk"],
        parent=group,
        uv_repeat=(apron_w * 0.9, apron_d * 0.9),
    )
    add_three_box("storefront_street_curb", (apron_w + 0.04, 0.076, 0.11), (front_center_x, -0.044, curb_z), mats["curb"], parent=group)
    add_three_box("storefront_street_gutter", (apron_w + 0.04, 0.022, 0.14), (front_center_x, -0.078, curb_z + 0.11), mats["plinth"], parent=group)
    add_three_box("storefront_boundary_strip", (apron_w - 0.16, 0.003, 0.016), (front_center_x, -0.0165, front_z + 0.165), mats["brass"], parent=group)

    front_door = next(
        (dr for dr in plan["doors"] if dr["id"] in ("door-storefront-double", "door-front-entry")),
        plan["doors"][0] if plan["doors"] else None,
    )
    door_w = front_door["width"] if front_door else 0.88
    door_center_x = (
        front_door["hingeX"] + math.cos(door_closed_angle_three(front_door)) * (door_w * 0.5)
        if front_door
        else -w * 0.28
    )

    step_w = door_w + 0.26
    step_d = 0.38
    step_z = front_z + 0.26
    add_three_box("storefront_entry_step", (step_w, 0.018, step_d), (door_center_x, -0.011, step_z), mats["curb"], parent=group)
    add_three_box(
        "storefront_step_nosing",
        (step_w + 0.006, 0.006, 0.016),
        (door_center_x, -0.002, step_z + step_d * 0.5 - 0.006),
        mats["brass"],
        parent=group,
    )

    mat_w = max(0.48, door_w - 0.06)
    mat_d = 0.26
    mat_z = step_z - 0.01
    add_three_box("storefront_mat_frame", (mat_w + 0.024, 0.005, mat_d + 0.024), (door_center_x, -0.001, mat_z), mats["brass"], parent=group)
    add_three_box("storefront_mat_body", (mat_w, 0.007, mat_d), (door_center_x, 0.0005, mat_z), mats["coir_mat"], parent=group)
    for idx, r_off in enumerate((-0.08, -0.04, 0.0, 0.04, 0.08)):
        add_three_box(
            f"storefront_mat_rib_{idx}",
            (mat_w - 0.03, 0.002, 0.01),
            (door_center_x, 0.0045, mat_z + r_off),
            mats["plinth"],
            parent=group,
        )

    is_jewel_box = bool((plan.get("exteriorFacade") or {}).get("jewelBoxFrame"))

    if is_jewel_box:
        tc_w = (front_max_x - front_min_x) + 0.20
        tc_d = 0.72
        tc_z = front_z + 0.04 + tc_d * 0.5
        tc_mat = make_material(
            "TerracottaThresholdTile",
            (1.0, 1.0, 1.0, 1.0),
            roughness=0.44,
            metallic=0.02,
            coat=0.24,
            coat_roughness=0.34,
            image=make_terracotta_tile_texture(),
        )
        add_three_box(
            "storefront_terracotta_threshold",
            (tc_w, 0.020, tc_d),
            (front_center_x, -0.008, tc_z),
            tc_mat,
            parent=group,
            uv_repeat=(max(2.0, tc_w / 0.48), 1.5),
        )
        add_three_box(
            "storefront_terracotta_brass_edge",
            (tc_w + 0.016, 0.008, 0.022),
            (front_center_x, 0.001, tc_z + tc_d * 0.5 + 0.004),
            mats["brass"],
            parent=group,
        )

        # Heavy weighted planter box + freestanding full-height cedar slat screen + tall 2.35 m olive tree
        # Anchored purely into the weighted planter (zero holes/tape on the landlord's grey tile)
        tc_pot_mat = make_material("TerracottaOlivePot", hex_rgba(0xB66041), roughness=0.58, coat=0.14, coat_roughness=0.46)
        cedar_mat = make_material("CedarScreenTimber", hex_rgba(0x875A38), roughness=0.52, metallic=0.04, coat=0.14, coat_roughness=0.38)
        screen_frame_mat = make_material("CedarScreenFrameBronze", hex_rgba(0x2F231C), roughness=0.40, metallic=0.42)

        screen_cx = front_max_x + 0.01  # x = 0.50, centered cleanly in front of the grey-tiled pier (0.28..0.72)
        olive_root = create_empty("storefront_stair_olive_tree", screen_cx, 0.002, front_z + 0.42, 0.0, parent=group)

        # 1. Heavy weighted rectangular terracotta planter box (0.50 x 0.46 x 0.42 m) with bronze plinth & brass rim
        add_three_box("ext_planter_plinth", (0.48, 0.05, 0.38), (0.0, 0.025, 0.0), screen_frame_mat, parent=olive_root)
        add_three_box("ext_planter_box", (0.52, 0.42, 0.42), (0.0, 0.26, 0.0), tc_pot_mat, parent=olive_root)
        add_three_box("ext_planter_rim", (0.545, 0.026, 0.445), (0.0, 0.475, 0.0), mats["brass"], parent=olive_root)
        add_three_box("ext_planter_soil", (0.46, 0.024, 0.36), (0.0, 0.462, 0.0), mats["soil"], parent=olive_root)

        # 2. Freestanding full-height cedar slat screen rising from the back of the weighted planter (y = 0.46..2.68)
        scr_w = 0.48
        scr_y0 = 0.46
        scr_y1 = 2.68
        scr_h = scr_y1 - scr_y0
        scr_cy = (scr_y0 + scr_y1) * 0.5
        scr_z = -0.175  # sits cleanly at front_z + 0.245, just in front of the grey tile pier (front_z + 0.22)
        add_three_box("ext_screen_post_l", (0.028, scr_h, 0.036), (-scr_w * 0.5, scr_cy, scr_z), screen_frame_mat, parent=olive_root)
        add_three_box("ext_screen_post_r", (0.028, scr_h, 0.036), (scr_w * 0.5, scr_cy, scr_z), screen_frame_mat, parent=olive_root)
        add_three_box("ext_screen_top_rail", (scr_w + 0.032, 0.034, 0.040), (0.0, scr_y1, scr_z), screen_frame_mat, parent=olive_root)
        for ry in (0.98, 1.88, 2.40):
            add_three_box(f"ext_screen_cross_{int(ry*100)}", (scr_w - 0.02, 0.018, 0.018), (0.0, ry, scr_z - 0.008), screen_frame_mat, parent=olive_root)

        # 7 vertical warm cedar slats (leaving a clean framed cutout around the blue 2-10 address plate at y = 1.40..1.72)
        slat_n = 7
        for s_i in range(slat_n):
            sx = -scr_w * 0.5 + 0.045 + (scr_w - 0.09) * (s_i / (slat_n - 1))
            if abs(sx) < 0.11:
                # Split center slats cleanly below and above the blue 2-10 Sumida address plate
                low_h = 1.39 - scr_y0
                add_three_box(f"ext_screen_slat_low_{s_i}", (0.038, low_h, 0.022), (sx, scr_y0 + low_h * 0.5, scr_z + 0.006), cedar_mat, parent=olive_root)
                hi_h = scr_y1 - 1.73
                add_three_box(f"ext_screen_slat_hi_{s_i}", (0.038, hi_h, 0.022), (sx, 1.73 + hi_h * 0.5, scr_z + 0.006), cedar_mat, parent=olive_root)
            else:
                add_three_box(f"ext_screen_slat_{s_i}", (0.038, scr_h - 0.02, 0.022), (sx, scr_cy, scr_z + 0.006), cedar_mat, parent=olive_root)
        # Brass reveal frame around the exposed 2-10 address plate window
        add_three_box("ext_plate_cutout_t", (0.23, 0.014, 0.026), (0.0, 1.73, scr_z + 0.008), mats["brass"], parent=olive_root)
        add_three_box("ext_plate_cutout_b", (0.23, 0.014, 0.026), (0.0, 1.39, scr_z + 0.008), mats["brass"], parent=olive_root)

        # 3. Full-height sculptural 2.35 m olive tree growing out of the weighted planter in front of the cedar screen
        add_three_cylinder("ext_olive_trunk_main", 0.030, 0.046, 1.15, (-0.02, 1.02, 0.03), mats["trunk"], parent=olive_root, vertices=14)
        add_three_cylinder("ext_olive_trunk_upper", 0.018, 0.030, 0.62, (0.02, 1.62, 0.02), mats["trunk"], parent=olive_root, rot_z_three=-0.16, vertices=12)
        add_three_cylinder("ext_olive_branch_l1", 0.012, 0.020, 0.44, (-0.11, 1.34, 0.06), mats["trunk"], parent=olive_root, rot_z_three=0.52, vertices=10)
        add_three_cylinder("ext_olive_branch_r1", 0.012, 0.020, 0.42, (0.11, 1.46, 0.01), mats["trunk"], parent=olive_root, rot_z_three=-0.48, vertices=10)
        add_three_cylinder("ext_olive_branch_l2", 0.010, 0.016, 0.36, (-0.09, 1.84, 0.04), mats["trunk"], parent=olive_root, rot_z_three=0.42, vertices=10)

        foliage_clusters = (
            ("ext_olive_leaf_0", 0.24, (-0.17, 1.48, 0.08), mats["leaf_silver"], (1.12, 0.78, 1.02)),
            ("ext_olive_leaf_1", 0.26, (0.02, 1.68, 0.05), mats["leaf"], (1.10, 0.85, 1.04)),
            ("ext_olive_leaf_2", 0.23, (0.19, 1.62, 0.02), mats["leaf_silver"], (1.02, 0.82, 1.00)),
            ("ext_olive_leaf_3", 0.25, (-0.12, 1.92, 0.07), mats["leaf"], (1.06, 0.84, 0.98)),
            ("ext_olive_leaf_4", 0.24, (0.11, 2.02, 0.04), mats["leaf_silver"], (1.08, 0.82, 1.00)),
            ("ext_olive_leaf_5", 0.22, (-0.01, 2.22, 0.05), mats["leaf"], (1.12, 0.76, 1.00)),
            ("ext_olive_leaf_6", 0.16, (0.14, 2.26, 0.03), mats["leaf_silver"], (1.00, 0.78, 0.96)),
        )
        for fname, frad, fpos, fmat, fscale in foliage_clusters:
            leaf_obj = add_three_sphere(fname, frad, fpos, fmat, parent=olive_root, scale_three=fscale)
            for poly in leaf_obj.data.polygons:
                poly.use_smooth = True
    else:
        planter_xs = (
            (front_min_x + 0.28, front_center_x - 0.18)
            if front_zones and door_center_x > front_center_x
            else (
                (min(front_max_x - 0.85, 0.25), front_max_x - 0.22)
                if front_zones
                else ((-w * 0.34, -0.18) if door_center_x > 0 else (0.25, w * 0.36))
            )
        )
        for i, px in enumerate(planter_xs):
            side = "left" if i == 0 else "right"
            p_group = create_empty(f"storefront_planter_{side}", px, -0.018, front_z + 0.33, parent=group)
            add_three_cylinder(f"ext_planter_{side}_ring", 0.145, 0.14, 0.022, (0.0, 0.011, 0.0), mats["brass"], parent=p_group)
            add_three_cylinder(f"ext_planter_{side}_pot", 0.168, 0.132, 0.28, (0.0, 0.155, 0.0), mats["ceramic"], parent=p_group, vertices=20)
            add_three_cylinder(f"ext_planter_{side}_soil", 0.152, 0.152, 0.018, (0.0, 0.288, 0.0), mats["soil"], parent=p_group)
            add_three_sphere(f"ext_planter_{side}_dome", 0.165, (0.0, 0.40, 0.0), mats["leaf"], parent=p_group, scale_three=(1.06, 0.82, 1.06))
            add_three_sphere(f"ext_planter_{side}_top", 0.11, (0.03, 0.50, 0.02), mats["leaf_silver"], parent=p_group)

    menu_x = (
        front_center_x + 0.06
        if is_jewel_box
        else (
            front_center_x + 0.02
            if front_zones and door_center_x <= front_center_x
            else (0.24 if door_center_x > 0 else -0.45)
        )
    )
    menu_rot = -0.20 if is_jewel_box else (0.24 if door_center_x > front_center_x else -0.24)
    menu_y = 0.002 if is_jewel_box else -0.018
    menu_z = front_z + 0.52 if is_jewel_box else front_z + 0.64
    menu_board = create_empty("storefront_menu_board", menu_x, menu_y, menu_z, menu_rot, parent=group)
    for idx, z_sign in enumerate((-1.0, 1.0)):
        add_three_box(
            f"menu_panel_{idx}",
            (0.40, 0.62, 0.022),
            (0.0, 0.33, z_sign * 0.095),
            mats["wainscot"],
            parent=menu_board,
            rot_x=z_sign * -0.18,
        )
        add_three_box(
            f"menu_card_{idx}",
            (0.33, 0.45, 0.006),
            (0.0, 0.34, z_sign * 0.109),
            mats["ceramic"],
            parent=menu_board,
            rot_x=z_sign * -0.18,
        )
    if is_jewel_box:
        txt_dark = make_material("MenuBoardInkDark", hex_rgba(0x2F231C), roughness=0.45)
        txt_accent = make_material("MenuBoardInkTerracotta", hex_rgba(0x9D4A26), roughness=0.45)
        menu_font = None
        for fp in ("/System/Library/Fonts/Supplemental/Futura.ttc", "/System/Library/Fonts/Helvetica.ttc"):
            if Path(fp).exists():
                menu_font = bpy.data.fonts.load(fp)
                break
        for line_i, (body, ly, lsize, lmat) in enumerate(
            (
                ("PURIN", 0.48, 0.026, txt_accent),
                ("Fresh Pies", 0.38, 0.044, txt_dark),
                ("at 11:00", 0.31, 0.046, txt_accent),
                ("Baked daily", 0.22, 0.024, txt_dark),
            )
        ):
            # Front face sits at local Three (0, ly, +0.114) tilted -0.18 rad around X
            dz_tilt = (ly - 0.34) * math.sin(0.18)
            bpy.ops.object.text_add(location=(0.0, -(0.115 - dz_tilt), ly), rotation=(math.pi * 0.5 - 0.18, 0.0, 0.0))
            t_obj = bpy.context.active_object
            t_obj.name = f"menu_text_{line_i}"
            t_obj.data.body = body
            t_obj.data.align_x = "CENTER"
            t_obj.data.align_y = "CENTER"
            t_obj.data.size = lsize
            t_obj.data.extrude = 0.0015
            if menu_font is not None:
                t_obj.data.font = menu_font
            t_obj.data.materials.append(lmat)
            t_obj.parent = menu_board
            t_obj.matrix_parent_inverse = Matrix.Identity(4)
    add_three_cylinder("menu_hinge_rod", 0.01, 0.01, 0.42, (0.0, 0.63, 0.0), mats["brass"], parent=menu_board, axis="X", vertices=12)


def move_hierarchy_to_collection(root_obj: bpy.types.Object, target_col: bpy.types.Collection) -> None:
    stack = [root_obj]
    while stack:
        obj = stack.pop()
        for c in list(obj.users_collection):
            c.objects.unlink(obj)
        if obj.name not in target_col.objects:
            target_col.objects.link(obj)
        stack.extend(obj.children)


def build_exterior_facade(plan: dict, mats: dict) -> bpy.types.Collection | None:
    facade = plan.get("exteriorFacade")
    if not facade:
        return None

    scene = bpy.context.scene
    ext_col = bpy.data.collections.new("ExteriorFacade")
    scene.collection.children.link(ext_col)

    w = plan["width"]
    d = plan["depth"]
    front_z = d * 0.5
    ceiling_h = plan["ceilingHeight"]
    lintel_top_y = float(facade.get("lintelTopY", 2.86))
    cladding_hex = int(facade.get("claddingColor", 0xDDD4C2))
    cladding_style = facade.get("claddingStyle", "rc-stucco")
    shutter_hex = int(facade.get("shutterColor", 0x3B3530))

    front_zones = (
        [z for z in plan["zones"] if abs(max(z["z0"], z["z1"]) - front_z) < 0.05]
        if plan.get("voids")
        else []
    )
    front_min_x = min(min(z["x0"], z["x1"]) for z in front_zones) if front_zones else -w * 0.5
    front_max_x = max(max(z["x0"], z["x1"]) for z in front_zones) if front_zones else w * 0.5
    front_cx = (front_min_x + front_max_x) * 0.5
    front_w = front_max_x - front_min_x
    has_center_post = any(wall["id"] == "wall-south-center-post" for wall in plan["walls"])

    cladding_img = (
        make_grey_mosaic_tile_texture(cladding_hex)
        if cladding_style == "grey-mosaic-tile"
        else make_rc_stucco_texture(cladding_hex)
    )
    asphalt_img = make_asphalt_texture()

    facade_mats = {
        "rc": make_material(
            "FacadeCladding",
            (1.0, 1.0, 1.0, 1.0),
            roughness=0.52 if cladding_style == "grey-mosaic-tile" else 0.84,
            metallic=0.04 if cladding_style == "grey-mosaic-tile" else 0.02,
            coat=0.22 if cladding_style == "grey-mosaic-tile" else 0.0,
            image=cladding_img,
        ),
        "rc_shadow": make_material(
            "FacadeRCShadow",
            hex_rgba(0x757B84 if cladding_style == "grey-mosaic-tile" else 0xB8B09E),
            roughness=0.82,
            metallic=0.04,
        ),
        "rc_recess": make_material(
            "FacadeRCRecess",
            hex_rgba(0xC5C9CE if cladding_style == "grey-mosaic-tile" else 0xC9C1B0),
            roughness=0.84,
            metallic=0.02,
        ),
        "maroon_steel": make_material("FacadeMaroonSteel", hex_rgba(0x933532), roughness=0.42, metallic=0.32),
        "stair_steel": make_material("FacadeStairSteel", hex_rgba(0x2F343B), roughness=0.54, metallic=0.46),
        "stair_well_dark": make_material("FacadeStairwellDark", hex_rgba(0x3B4047), roughness=0.86, metallic=0.04),
        "shutter": make_material("FacadeShutterSteel", hex_rgba(shutter_hex), roughness=0.44, metallic=0.48),
        "dark_frame": make_material("FacadeDarkFrame", hex_rgba(0x2A2927), roughness=0.38, metallic=0.55),
        "white_steel": make_material("FacadeWhiteSteel", hex_rgba(0xF1F2F0), roughness=0.38, metallic=0.25),
        "upper_glass": make_material(
            "FacadeUpperGlass",
            hex_rgba(0x323D45),
            roughness=0.06,
            metallic=0.18,
            coat=1.0,
            coat_roughness=0.04,
        ),
        "ceiling": make_material("InteriorCeilingWhite", hex_rgba(0xF6F2E8), roughness=0.78, metallic=0.0),
        "asphalt": make_material("TokyoAsphaltRoad", (1.0, 1.0, 1.0, 1.0), roughness=0.82, metallic=0.03, image=asphalt_img),
        "road_line": make_material("TokyoRoadWhiteLine", hex_rgba(0xF3F2EC), roughness=0.72, metallic=0.0),
        "grate": make_material("DrainGrateSteel", hex_rgba(0x5A5D60), roughness=0.52, metallic=0.58),
        "pole": make_material("UtilityPoleConcrete", hex_rgba(0x9A9B98), roughness=0.86, metallic=0.04),
        "neighbor_dark": make_material("NeighborModernDark", hex_rgba(0x454341), roughness=0.68, metallic=0.12),
        "neighbor_brick": make_material(
            "NeighborBrownBrick",
            (1.0, 1.0, 1.0, 1.0),
            roughness=0.76,
            metallic=0.04,
            image=make_brown_brick_texture(),
        ),
        "neighbor_white_tile": make_material(
            "NeighborWhiteTile",
            (1.0, 1.0, 1.0, 1.0),
            roughness=0.44,
            coat=0.25,
            image=make_white_tile_texture(),
        ),
        "plaque": make_material("HataBluePlaque", (1.0, 1.0, 1.0, 1.0), roughness=0.32, coat=0.4, image=make_blue_plaque_texture()),
        "address_plate": make_material(
            "JPAddressPlate210",
            (1.0, 1.0, 1.0, 1.0),
            roughness=0.28,
            coat=0.45,
            image=make_jp_address_plate_texture(),
        ),
    }

    root = create_empty("exterior_facade_root", 0.0, 0.0, 0.0)

    # 1. Full-height interior enclosure (ceiling & upper side/rear walls) so glass view has zero sky leak
    upper_h = max(0.2, ceiling_h - 1.24)
    upper_cy = 1.24 + upper_h * 0.5
    if plan.get("voids"):
        for zone in plan["zones"]:
            zw = abs(zone["x1"] - zone["x0"])
            zd = abs(zone["z1"] - zone["z0"])
            zcx = (zone["x0"] + zone["x1"]) * 0.5
            zcz = (zone["z0"] + zone["z1"]) * 0.5
            add_three_box(
                f"ext_interior_ceiling_{zone['id']}",
                (zw + 0.16, 0.14, zd + 0.16),
                (zcx, ceiling_h + 0.07, zcz),
                facade_mats["ceiling"],
                parent=root,
            )
        for wall in plan["walls"]:
            if not wall.get("exterior"):
                continue
            if abs(wall["z0"] - front_z) < 0.05 and abs(wall["z1"] - front_z) < 0.05:
                continue
            dx = wall["x1"] - wall["x0"]
            dz = wall["z1"] - wall["z0"]
            wlen = math.hypot(dx, dz)
            if wlen < 0.05:
                continue
            rot_y = -math.atan2(dz, dx)
            is_north = abs(dz) < 0.05 and (wall["z0"] + wall["z1"]) * 0.5 < -d * 0.4
            h_up = max(0.15, ceiling_h - 2.30) if is_north else upper_h
            cy_up = (2.30 + h_up * 0.5) if is_north else upper_cy
            add_three_box(
                f"ext_upper_{wall['id']}",
                (wlen + 0.12, h_up, wall["thickness"]),
                ((wall["x0"] + wall["x1"]) * 0.5, cy_up, (wall["z0"] + wall["z1"]) * 0.5),
                mats["wall_int"],
                parent=root,
                rot_y=rot_y,
            )
    else:
        add_three_box("ext_interior_ceiling", (w + 0.16, 0.14, d + 0.16), (0.0, ceiling_h + 0.07, 0.0), facade_mats["ceiling"], parent=root)
        add_three_box("ext_upper_wall_west", (0.16, upper_h, d + 0.12), (-w * 0.5, upper_cy, 0.0), mats["wall_int"], parent=root)
        add_three_box("ext_upper_wall_east", (0.16, upper_h, d + 0.12), (w * 0.5, upper_cy, 0.0), mats["wall_int"], parent=root)
        add_three_box("ext_upper_wall_north", (w + 0.16, max(0.15, ceiling_h - 2.30), 0.16), (0.0, 2.30 + max(0.15, ceiling_h - 2.30) * 0.5, -d * 0.5), mats["wall_int"], parent=root)

    # 2. Full-height 1F exterior piers, plinth, lintel & jewel-box surround (or shutter housing)
    is_jewel_box = bool(facade.get("jewelBoxFrame"))
    jewel_timber_mat = make_material("JewelBoxTimber", hex_rgba(0x875A38), roughness=0.52, metallic=0.04, coat=0.16, coat_roughness=0.38)
    jewel_bronze_mat = make_material("JewelBoxBronze", hex_rgba(0x2F231C), roughness=0.40, metallic=0.38)
    lantern_2700k_mat = make_material(
        "LanternGlobe2700K",
        hex_rgba(0xFFE9BA),
        roughness=0.16,
        emission_rgba=hex_rgba(0xFFBC57),
        emission_strength=8.5,
    )

    pier_depth = 0.26 if is_jewel_box else 0.24
    pier_z = front_z + 0.03
    pier_mat = jewel_timber_mat if is_jewel_box else facade_mats["rc"]
    if has_center_post:
        pier_specs = (
            ("west", front_min_x + 0.10, 0.22),
            ("center", 0.0, 0.17),
            ("east", front_max_x - 0.10, 0.22),
        )
    else:
        pier_specs = (
            ("west", front_min_x + 0.12, 0.24),
            ("east", front_max_x - 0.12, 0.24),
        )
    for label, px, pw in pier_specs:
        add_three_box(
            f"ext_1f_pier_{label}",
            (pw, lintel_top_y, pier_depth),
            (px, lintel_top_y * 0.5, pier_z),
            pier_mat,
            parent=root,
            uv_repeat=(max(0.35, pw * 1.4), 2.2 if cladding_style == "grey-mosaic-tile" else 1.5),
        )
        add_three_box(
            f"ext_1f_pier_plinth_{label}",
            (pw + 0.016, 0.12, pier_depth + 0.016),
            (px, 0.06, pier_z),
            jewel_bronze_mat if is_jewel_box else mats["plinth"],
            parent=root,
        )

    lintel_bot_y = 2.40 if is_jewel_box else 2.42
    lintel_h = max(0.28, lintel_top_y - lintel_bot_y)
    add_three_box(
        "ext_1f_lintel_beam",
        (front_w + 0.10, lintel_h, 0.30 if is_jewel_box else 0.26),
        (front_cx, lintel_bot_y + lintel_h * 0.5, front_z + 0.05 if is_jewel_box else front_z + 0.04),
        pier_mat,
        parent=root,
        uv_repeat=(front_w * 0.85, 0.55),
    )
    if is_jewel_box:
        # Deep espresso-bronze jewel-box outer casing cleanly separating the warm bay from cool grey apartment tile
        add_three_box("ext_jewelbox_crown", (front_w + 0.16, 0.06, 0.36), (front_cx, lintel_top_y + 0.02, front_z + 0.07), jewel_bronze_mat, parent=root)
        add_three_box("ext_jewelbox_casing_w", (0.06, lintel_top_y + 0.04, 0.34), (front_min_x - 0.02, lintel_top_y * 0.5, front_z + 0.06), jewel_bronze_mat, parent=root)
        add_three_box("ext_jewelbox_casing_e", (0.06, lintel_top_y + 0.04, 0.34), (front_max_x + 0.02, lintel_top_y * 0.5, front_z + 0.06), jewel_bronze_mat, parent=root)

        # 24 vertical fluted honey-walnut timber slats across the upper fascia transom
        for s_idx in range(24):
            sx = front_min_x + 0.08 + ((front_w - 0.16) * (s_idx + 0.5)) / 24.0
            add_three_box(f"ext_jewelbox_slat_{s_idx}", (0.032, lintel_h - 0.05, 0.024), (sx, lintel_bot_y + lintel_h * 0.5, front_z + 0.205), jewel_timber_mat, parent=root)

        # Brushed champagne-brass inner jewel-box reveal framing the 2.38 m full-height clear glass
        open_w = front_w - 0.42
        open_h = 2.38
        add_three_box("ext_jewelbox_brass_top", (open_w + 0.06, 0.032, 0.20), (front_cx, open_h + 0.015, front_z + 0.06), mats["brass"], parent=root)
        add_three_box("ext_jewelbox_brass_w", (0.032, open_h, 0.20), (front_min_x + 0.23, open_h * 0.5, front_z + 0.06), mats["brass"], parent=root)
        add_three_box("ext_jewelbox_brass_e", (0.032, open_h, 0.20), (front_max_x - 0.23, open_h * 0.5, front_z + 0.06), mats["brass"], parent=root)

        # 3 recessed 2700K soffit downlights + twin 2700K frosted-glass globe pendants right behind the glass
        for d_idx, lx in enumerate((front_min_x + 0.52, front_cx, front_max_x - 0.52)):
            add_three_cylinder(f"ext_jewelbox_downlight_{d_idx}", 0.045, 0.045, 0.012, (lx, lintel_bot_y - 0.004, front_z + 0.12), lantern_2700k_mat, parent=root, vertices=16)

        for p_idx, px in enumerate((-0.76, -0.10)):
            add_three_cylinder(f"ext_lantern_cord_{p_idx}", 0.006, 0.006, 0.54, (px, 2.28, front_z - 0.36), mats["brass"], parent=root, vertices=8)
            add_three_cylinder(f"ext_lantern_cap_{p_idx}", 0.034, 0.024, 0.042, (px, 2.02, front_z - 0.36), mats["brass"], parent=root, vertices=14)
            add_three_sphere(f"ext_lantern_globe_{p_idx}", 0.098, (px, 1.92, front_z - 0.36), lantern_2700k_mat, parent=root)

        # Real Cycles 2700K warm lantern point lights illuminating the golden pie showcase & terracotta threshold
        for l_name, l_pos_three, l_energy, l_radius in (
            ("LanternGlowWindow", (-0.43, 1.82, front_z - 0.42), 180.0, 0.28),
            ("LanternGlowVitrine", (-0.43, 1.18, front_z - 0.48), 75.0, 0.18),
            ("LanternGlowThreshold", (front_cx, 2.26, front_z + 0.36), 55.0, 0.24),
        ):
            bpy.ops.object.light_add(type="POINT", location=(l_pos_three[0], -l_pos_three[2], l_pos_three[1]))
            l_obj = bpy.context.active_object
            l_obj.name = l_name
            l_obj.data.energy = l_energy
            l_obj.data.color = (1.0, 0.74, 0.40)
            l_obj.data.shadow_soft_size = l_radius
            l_obj.parent = root
            l_obj.matrix_parent_inverse = Matrix.Identity(4)

        # Projecting perpendicular brass-and-cream blade sign on the right jewel-box edge
        blade_x = front_max_x + 0.02
        blade_y = 2.22
        blade_z = front_z + 0.42
        add_three_box("ext_blade_bracket_top", (0.024, 0.024, 0.44), (blade_x, blade_y + 0.13, blade_z - 0.04), mats["brass"], parent=root)
        add_three_box("ext_blade_bracket_bot", (0.024, 0.024, 0.44), (blade_x, blade_y - 0.13, blade_z - 0.04), mats["brass"], parent=root)
        add_three_box("ext_blade_panel", (0.032, 0.24, 0.38), (blade_x, blade_y, blade_z + 0.02), mats["ceramic"], parent=root)
        add_three_box("ext_blade_frame_t", (0.038, 0.016, 0.39), (blade_x, blade_y + 0.12, blade_z + 0.02), mats["brass"], parent=root)
        add_three_box("ext_blade_frame_b", (0.038, 0.016, 0.39), (blade_x, blade_y - 0.12, blade_z + 0.02), mats["brass"], parent=root)

    if facade.get("neighborContext") == "hata-kinshi-2-10-7":
        add_three_box(
            "ext_1f_slab_joint",
            (11.6, 0.024, 0.29),
            (0.0, lintel_top_y, front_z + 0.05),
            facade_mats["rc_shadow"],
            parent=root,
        )

    if facade.get("shutterBox") and not is_jewel_box:
        shutter_h = 0.27
        if has_center_post:
            add_three_box(
                "ext_shutter_housing_west",
                (2.44, shutter_h, 0.22),
                (-1.31, 2.15 + shutter_h * 0.5, front_z + 0.05),
                facade_mats["shutter"],
                parent=root,
            )
            add_three_box(
                "ext_shutter_housing_east",
                (2.44, shutter_h, 0.22),
                (1.31, 2.15 + shutter_h * 0.5, front_z + 0.05),
                facade_mats["shutter"],
                parent=root,
            )
            for side, cx in (("west", -1.31), ("east", 1.31)):
                add_three_box(
                    f"ext_shutter_slot_{side}",
                    (2.38, 0.022, 0.04),
                    (cx, 2.152, front_z + 0.11),
                    facade_mats["dark_frame"],
                    parent=root,
                )
        else:
            bay_clear = max(1.2, front_w - 0.44)
            add_three_box(
                "ext_shutter_housing_single",
                (bay_clear, shutter_h, 0.22),
                (front_cx, 2.15 + shutter_h * 0.5, front_z + 0.05),
                facade_mats["shutter"],
                parent=root,
            )
            add_three_box(
                "ext_shutter_slot_single",
                (bay_clear - 0.06, 0.022, 0.04),
                (front_cx, 2.152, front_z + 0.11),
                facade_mats["dark_frame"],
                parent=root,
            )

    # 3. Sloped bakery canvas awning, valance, cream fascia sign & brass wall sconces
    aw = facade.get("awning")
    if aw:
        aw_color = int(aw.get("color", 0x4B3B31))
        aw_trim = int(aw.get("trimColor", 0xF4ECDC))
        aw_proj = float(aw.get("projection", 0.84))
        aw_top_y = float(aw.get("topY", 2.58))
        aw_front_y = float(aw.get("frontDropY", 2.24))
        aw_val_h = float(aw.get("valanceHeight", 0.22))
        aw_w = front_w - 0.18
        dy = aw_top_y - aw_front_y
        slope_len = math.hypot(aw_proj, dy)
        slope_pitch = math.atan2(dy, aw_proj)
        wall_face_z = front_z + 0.15

        aw_mat = make_material(
            "FacadeAwningCanvas",
            (1.0, 1.0, 1.0, 1.0),
            roughness=0.86,
            metallic=0.02,
            image=make_awning_texture(aw_color, aw_trim),
        )
        aw_solid_mat = make_material("FacadeAwningSolid", hex_rgba(aw_color), roughness=0.86, metallic=0.02)
        trim_mat = make_material("FacadeAwningTrim", hex_rgba(aw_trim), roughness=0.55, metallic=0.04)
        sign_mat = make_material(
            "FacadeSignboardEnamel",
            (1.0, 1.0, 1.0, 1.0),
            roughness=0.34,
            coat=0.35,
            image=make_signboard_texture(aw.get("signText", "PURIN")),
        )

        # Sloped top canvas roof (positive rot_x tilts south/-Y front edge downward)
        add_three_box(
            "ext_awning_roof",
            (aw_w, 0.036, slope_len),
            (front_cx, (aw_top_y + aw_front_y) * 0.5, wall_face_z + aw_proj * 0.5),
            aw_mat,
            parent=root,
            rot_x=slope_pitch,
            uv_repeat=(aw_w * 1.6, 1.0),
        )
        valance_z = wall_face_z + aw_proj
        add_three_box(
            "ext_awning_valance",
            (aw_w, aw_val_h, 0.026),
            (front_cx, aw_front_y - aw_val_h * 0.5, valance_z),
            aw_solid_mat,
            parent=root,
        )
        add_three_box(
            "ext_awning_valance_trim",
            (aw_w + 0.008, 0.022, 0.030),
            (front_cx, aw_front_y - aw_val_h + 0.022, valance_z + 0.003),
            trim_mat,
            parent=root,
        )
        # Sloped trapezoidal canvas end cheeks matching exact awning pitch
        import bmesh

        for side, sx in (("west", front_cx - aw_w * 0.5 + 0.015), ("east", front_cx + aw_w * 0.5 - 0.015)):
            bm = bmesh.new()
            t = 0.014
            y_back_bl = -wall_face_z
            y_front_bl = -valance_z
            z_bot = aw_front_y - aw_val_h
            z_front_top = aw_front_y
            z_back_top = aw_top_y
            pts = [
                (sx - t, y_back_bl, z_bot),
                (sx - t, y_front_bl, z_bot),
                (sx - t, y_front_bl, z_front_top),
                (sx - t, y_back_bl, z_back_top),
                (sx + t, y_back_bl, z_bot),
                (sx + t, y_front_bl, z_bot),
                (sx + t, y_front_bl, z_front_top),
                (sx + t, y_back_bl, z_back_top),
            ]
            verts = [bm.verts.new(p) for p in pts]
            bm.faces.new((verts[0], verts[1], verts[2], verts[3]))
            bm.faces.new((verts[7], verts[6], verts[5], verts[4]))
            bm.faces.new((verts[0], verts[4], verts[5], verts[1]))
            bm.faces.new((verts[1], verts[5], verts[6], verts[2]))
            bm.faces.new((verts[2], verts[6], verts[7], verts[3]))
            bm.faces.new((verts[3], verts[7], verts[4], verts[0]))
            bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
            mesh = bpy.data.meshes.new(f"ext_awning_cheek_{side}_mesh")
            bm.to_mesh(mesh)
            bm.free()
            cheek_obj = bpy.data.objects.new(f"ext_awning_cheek_{side}", mesh)
            cheek_obj.data.materials.append(aw_solid_mat)
            bpy.context.scene.collection.objects.link(cheek_obj)
            cheek_obj.parent = root
            cheek_obj.matrix_parent_inverse = Matrix.Identity(4)

        # Centered matte cream signboard panel + crisp 3D extruded architectural lettering
        sign_y = aw_front_y - aw_val_h * 0.44
        sign_w = min(1.68, aw_w * 0.58)
        add_three_box(
            "ext_awning_sign_board",
            (sign_w, 0.165, 0.018),
            (front_cx, sign_y, valance_z + 0.016),
            sign_mat,
            parent=root,
            uv_repeat=(1.0, 1.0),
        )
        sign_text_mat = make_material("FacadeSignText", hex_rgba(0x3A2C23), roughness=0.35, metallic=0.12)
        bpy.ops.object.text_add(location=(front_cx, -(valance_z + 0.028), sign_y), rotation=(math.pi * 0.5, 0.0, 0.0))
        text_obj = bpy.context.active_object
        text_obj.name = "ext_awning_sign_text"
        text_obj.data.body = (aw.get("signText", "PURIN")).upper()
        text_obj.data.align_x = "CENTER"
        text_obj.data.align_y = "CENTER"
        text_obj.data.size = 0.108 if sign_w < 1.55 else 0.112
        text_obj.data.space_character = 1.32 if sign_w < 1.55 else 1.38
        text_obj.data.extrude = 0.004
        for candidate_font in (
            "/System/Library/Fonts/Supplemental/Futura.ttc",
            "/System/Library/Fonts/Supplemental/Optima.ttc",
            "/System/Library/Fonts/Helvetica.ttc",
        ):
            if Path(candidate_font).exists():
                text_obj.data.font = bpy.data.fonts.load(candidate_font)
                break
        text_obj.data.materials.append(sign_text_mat)
        text_obj.parent = root
        text_obj.matrix_parent_inverse = Matrix.Identity(4)
        # Brass mounting frame & gooseneck exterior sconces along the fascia above awning
        sconce_xs = (front_cx - 1.95, front_cx, front_cx + 1.95) if front_w >= 4.2 else (front_cx - 0.82, front_cx + 0.82)
        for idx, lx in enumerate(sconce_xs):
            add_three_cylinder(f"ext_sconce_base_{idx}", 0.042, 0.042, 0.024, (lx, lintel_top_y - 0.15, wall_face_z + 0.01), mats["brass"], parent=root, axis="Y")
            add_three_box(f"ext_sconce_arm_{idx}", (0.02, 0.02, 0.34), (lx, lintel_top_y - 0.14, wall_face_z + 0.17), mats["brass"], parent=root)
            add_three_cylinder(f"ext_sconce_shade_{idx}", 0.045, 0.115, 0.095, (lx, lintel_top_y - 0.21, wall_face_z + 0.33), mats["brass"], parent=root)
            add_three_sphere(f"ext_sconce_bulb_{idx}", 0.036, (lx, lintel_top_y - 0.25, wall_face_z + 0.33), mats["bulb"], parent=root)

    # 4. Authentic upper facade architecture
    if facade.get("upperFacadeStyle") == "balcony-and-windows":
        f2_bot = lintel_top_y
        f2_top = 5.58
        f2_h = f2_top - f2_bot
        f2_z = front_z + 0.04

        # Left side solid wall & balcony framing (-5.8..-2.55), center pier (-0.22..+0.18), right wall (+0.18..+5.65)
        add_three_box("ext_2f_wall_far_west", (3.25, f2_h, 0.26), (-4.175, f2_bot + f2_h * 0.5, f2_z), facade_mats["rc"], parent=root, uv_repeat=(1.8, 1.4))
        add_three_box("ext_2f_balcony_divider", (0.40, f2_h, 0.28), (-0.02, f2_bot + f2_h * 0.5, f2_z), facade_mats["rc"], parent=root, uv_repeat=(0.4, 1.4))
        add_three_box("ext_2f_balcony_head", (2.38, 0.42, 0.28), (-1.38, f2_top - 0.21, f2_z), facade_mats["rc"], parent=root, uv_repeat=(1.2, 0.3))
        add_three_box("ext_2f_balcony_slab", (2.40, 0.18, 0.85), (-1.38, f2_bot + 0.09, f2_z - 0.28), facade_mats["rc_recess"], parent=root)
        add_three_box("ext_2f_balcony_back", (2.42, f2_h, 0.20), (-1.38, f2_bot + f2_h * 0.5, f2_z - 0.68), facade_mats["rc_recess"], parent=root)
        # Seal left & right side return walls of the 2F balcony recess cleanly behind front facade plane
        add_three_box("ext_2f_balcony_side_west", (0.16, f2_h - 0.04, 0.68), (-2.54, f2_bot + f2_h * 0.5, f2_z - 0.36), facade_mats["rc_recess"], parent=root)
        add_three_box("ext_2f_balcony_side_east", (0.16, f2_h - 0.04, 0.68), (-0.23, f2_bot + f2_h * 0.5, f2_z - 0.36), facade_mats["rc_recess"], parent=root)
        # Recessed dark-framed 2F balcony sliding terrace door
        add_three_box("ext_2f_balc_door_frame", (1.95, 1.98, 0.08), (-1.38, f2_bot + 1.15, f2_z - 0.57), facade_mats["dark_frame"], parent=root)
        add_three_box("ext_2f_balc_door_glass", (1.82, 1.84, 0.02), (-1.38, f2_bot + 1.15, f2_z - 0.55), facade_mats["upper_glass"], parent=root)
        add_three_box("ext_2f_balc_door_mullion", (0.045, 1.88, 0.07), (-1.38, f2_bot + 1.15, f2_z - 0.55), facade_mats["dark_frame"], parent=root)
        # Authentic Hata Bldg 2F horizontal bar steel balcony railing
        add_three_box("ext_2f_rail_top", (2.34, 0.042, 0.05), (-1.38, f2_bot + 1.06, f2_z + 0.05), facade_mats["dark_frame"], parent=root)
        for r_idx, ry in enumerate((0.28, 0.48, 0.68, 0.88)):
            add_three_box(f"ext_2f_rail_bar_{r_idx}", (2.34, 0.022, 0.026), (-1.38, f2_bot + ry, f2_z + 0.05), facade_mats["dark_frame"], parent=root)
        for p_idx, px in enumerate((-2.48, -1.75, -1.00, -0.28)):
            add_three_box(f"ext_2f_rail_post_{p_idx}", (0.032, 0.94, 0.036), (px, f2_bot + 0.59, f2_z + 0.05), facade_mats["dark_frame"], parent=root)

        # Right 2F flat cream-beige wall plane with two recessed horizontal sliding windows
        add_three_box("ext_2f_right_sill_wall", (5.48, 0.92, 0.26), (2.92, f2_bot + 0.46, f2_z), facade_mats["rc"], parent=root, uv_repeat=(2.6, 0.6))
        add_three_box("ext_2f_right_head_wall", (5.48, 0.68, 0.26), (2.92, f2_top - 0.34, f2_z), facade_mats["rc"], parent=root, uv_repeat=(2.6, 0.5))
        for w_idx, (wx0, wx1) in enumerate(((0.32, 2.02), (2.42, 3.55), (4.05, 5.15))):
            w_cx = (wx0 + wx1) * 0.5
            w_span = wx1 - wx0
            wy_bot = f2_bot + 0.92
            wy_h = f2_h - 0.92 - 0.68
            wy_cy = wy_bot + wy_h * 0.5
            add_three_box(f"ext_2f_win_frame_{w_idx}", (w_span, wy_h, 0.14), (w_cx, wy_cy, f2_z - 0.04), facade_mats["dark_frame"], parent=root)
            add_three_box(f"ext_2f_win_glass_{w_idx}", (w_span - 0.10, wy_h - 0.10, 0.02), (w_cx, wy_cy, f2_z - 0.02), facade_mats["upper_glass"], parent=root)
            add_three_box(f"ext_2f_win_mid_{w_idx}", (0.04, wy_h - 0.06, 0.09), (w_cx, wy_cy, f2_z - 0.01), facade_mats["dark_frame"], parent=root)
            add_three_box(f"ext_2f_win_sill_{w_idx}", (w_span + 0.08, 0.045, 0.10), (w_cx, wy_bot - 0.015, f2_z + 0.14), facade_mats["rc_shadow"], parent=root)
        # Solid wall piers between the 2F right windows
        for p_idx, (px0, px1) in enumerate(((0.18, 0.32), (2.02, 2.42), (3.55, 4.05), (5.15, 5.66))):
            wy_bot = f2_bot + 0.92
            wy_h = f2_h - 0.92 - 0.68
            add_three_box(
                f"ext_2f_right_pier_{p_idx}",
                (px1 - px0, wy_h, 0.26),
                ((px0 + px1) * 0.5, wy_bot + wy_h * 0.5, f2_z),
                facade_mats["rc"],
                parent=root,
                uv_repeat=(0.4, 0.8),
            )

        # Lower 3F facade band (so top of frame shows continuous 4-story Hata Bldg architecture)
        add_three_box("ext_3f_slab_joint", (11.6, 0.026, 0.29), (0.0, f2_top, f2_z + 0.01), facade_mats["rc_shadow"], parent=root)
        add_three_box("ext_3f_lower_band", (11.5, 1.35, 0.26), (-0.05, f2_top + 0.675, f2_z), facade_mats["rc"], parent=root, uv_repeat=(5.0, 0.7))

    elif facade.get("upperFacadeStyle") == "tiled-balcony-and-stairs":
        # Authentic 1988 La Bertie Kinshi Koen (ラ・ベルティ錦糸公園) 5F silver-grey mosaic tile + maroon steel trim
        f2_bot = lintel_top_y
        f2_top = 5.62
        f2_h = f2_top - f2_bot
        f2_z = front_z + 0.05
        pier_cx = 0.50
        pier_w = 0.44

        # Signature continuous vertical grey-tiled pier spine rising from 1F through 2F–3F
        add_three_box(
            "ext_yokogawa_center_spine",
            (pier_w, 7.20 - lintel_top_y, 0.32),
            (pier_cx, lintel_top_y + (7.20 - lintel_top_y) * 0.5, f2_z + 0.03),
            facade_mats["rc"],
            parent=root,
            uv_repeat=(0.5, 3.6),
        )
        # Continuous west edge tiled trim column
        add_three_box(
            "ext_yokogawa_west_edge",
            (0.20, 7.20 - lintel_top_y, 0.28),
            (front_min_x + 0.10, lintel_top_y + (7.20 - lintel_top_y) * 0.5, f2_z),
            facade_mats["rc"],
            parent=root,
            uv_repeat=(0.3, 3.6),
        )

        # 2F left recessed balcony loggia (x = -2.25 .. +0.28)
        balc_w = 2.48
        balc_cx = -0.96
        add_three_box("ext_2f_balc_slab", (balc_w, 0.16, 0.88), (balc_cx, f2_bot + 0.08, f2_z - 0.32), facade_mats["rc_recess"], parent=root)
        add_three_box("ext_2f_balc_back", (balc_w + 0.12, f2_h, 0.22), (balc_cx, f2_bot + f2_h * 0.5, f2_z - 0.72), facade_mats["rc_recess"], parent=root)
        add_three_box("ext_2f_balc_side_w", (0.14, f2_h, 0.72), (front_min_x + 0.09, f2_bot + f2_h * 0.5, f2_z - 0.36), facade_mats["rc_recess"], parent=root)
        add_three_box("ext_2f_balc_side_e", (0.14, f2_h, 0.72), (0.30, f2_bot + f2_h * 0.5, f2_z - 0.36), facade_mats["rc_recess"], parent=root)
        # 2F aluminum sliding terrace window inside balcony recess
        add_three_box("ext_2f_balc_win_frame", (1.82, 1.88, 0.08), (balc_cx, f2_bot + 1.16, f2_z - 0.60), facade_mats["dark_frame"], parent=root)
        add_three_box("ext_2f_balc_win_glass", (1.70, 1.76, 0.02), (balc_cx, f2_bot + 1.16, f2_z - 0.58), facade_mats["upper_glass"], parent=root)
        add_three_box("ext_2f_balc_win_mid", (0.04, 1.80, 0.07), (balc_cx, f2_bot + 1.16, f2_z - 0.57), facade_mats["dark_frame"], parent=root)
        # 2F lower parapet + signature maroon-red steel horizontal rail & bottom edge coping
        add_three_box("ext_2f_balc_parapet", (balc_w, 0.44, 0.16), (balc_cx, f2_bot + 0.26, f2_z + 0.04), facade_mats["rc"], parent=root, uv_repeat=(2.2, 0.45))
        add_three_box("ext_2f_balc_maroon_soffit", (balc_w + 0.04, 0.065, 0.19), (balc_cx, f2_bot + 0.025, f2_z + 0.045), facade_mats["maroon_steel"], parent=root)
        add_three_box("ext_2f_balc_rail_top", (balc_w - 0.04, 0.042, 0.045), (balc_cx, f2_bot + 1.02, f2_z + 0.06), facade_mats["maroon_steel"], parent=root)
        add_three_box("ext_2f_balc_rail_mid", (balc_w - 0.04, 0.024, 0.028), (balc_cx, f2_bot + 0.74, f2_z + 0.06), facade_mats["maroon_steel"], parent=root)
        for p_idx, px in enumerate((-2.06, -1.32, -0.60, 0.14)):
            add_three_box(f"ext_2f_balc_post_{p_idx}", (0.032, 0.58, 0.036), (px, f2_bot + 0.74, f2_z + 0.06), facade_mats["maroon_steel"], parent=root)

        # 2F right cantilevered grey-tiled stair landing parapet box (x = +0.72 .. +2.25)
        stair_box_w = 1.54
        stair_box_cx = 1.48
        add_three_box(
            "ext_2f_stair_landing_box",
            (stair_box_w, 1.32, 0.26),
            (stair_box_cx, f2_bot + 0.68, f2_z + 0.14),
            facade_mats["rc"],
            parent=root,
            uv_repeat=(1.5, 1.25),
        )
        add_three_box(
            "ext_2f_stair_landing_soffit_trim",
            (stair_box_w + 0.04, 0.06, 0.30),
            (stair_box_cx, f2_bot + 0.02, f2_z + 0.14),
            facade_mats["maroon_steel"],
            parent=root,
        )
        add_three_box(
            "ext_2f_stair_landing_underside",
            (stair_box_w, 0.12, 1.45),
            (stair_box_cx, f2_bot + 0.06, f2_z - 0.56),
            facade_mats["rc_recess"],
            parent=root,
        )
        # Upper stairwell open shadow bay between 2F landing parapet and 3F landing box
        add_three_box(
            "ext_2f_stairwell_back",
            (stair_box_w + 0.10, 4.40, 0.18),
            (stair_box_cx, f2_bot + 2.20, f2_z - 1.35),
            facade_mats["stair_well_dark"],
            parent=root,
        )
        add_three_box(
            "ext_2f_stairwell_east_wall",
            (0.16, 4.40, 1.60),
            (w * 0.5 - 0.06, f2_bot + 2.20, f2_z - 0.62),
            facade_mats["rc_recess"],
            parent=root,
        )

        # 3F lower grey-tiled balcony parapet & cantilevered 3F stair landing box (authentic 5F rhythm)
        add_three_box("ext_3f_balc_maroon_soffit", (balc_w + 0.06, 0.06, 0.22), (balc_cx, f2_top + 0.02, f2_z + 0.06), facade_mats["maroon_steel"], parent=root)
        add_three_box(
            "ext_3f_balc_parapet",
            (balc_w, 1.18, 0.22),
            (balc_cx, f2_top + 0.62, f2_z + 0.04),
            facade_mats["rc"],
            parent=root,
            uv_repeat=(2.2, 1.1),
        )
        add_three_box("ext_3f_balc_back", (balc_w + 0.12, 1.60, 0.20), (balc_cx, f2_top + 0.80, f2_z - 0.72), facade_mats["rc_recess"], parent=root)
        add_three_box("ext_3f_balc_rail", (balc_w - 0.04, 0.036, 0.04), (balc_cx, f2_top + 1.36, f2_z + 0.06), facade_mats["maroon_steel"], parent=root)
        add_three_box(
            "ext_3f_stair_landing_box",
            (stair_box_w, 1.28, 0.26),
            (stair_box_cx, f2_top + 0.66, f2_z + 0.14),
            facade_mats["rc"],
            parent=root,
            uv_repeat=(1.5, 1.2),
        )
        add_three_box(
            "ext_3f_stair_landing_trim",
            (stair_box_w + 0.04, 0.06, 0.30),
            (stair_box_cx, f2_top + 0.02, f2_z + 0.14),
            facade_mats["maroon_steel"],
            parent=root,
        )

    # 5. Authentic neighboring 1F bays & street context
    if facade.get("neighborContext") == "hata-kinshi-2-10-7":
        # Left neighbor bay (Room 101 Coffee Tommy edge + brown awning return)
        add_three_box("ext_left_neighbor_wall", (3.10, lintel_top_y, 0.26), (-4.28, lintel_top_y * 0.5, front_z + 0.03), facade_mats["rc"], parent=root, uv_repeat=(1.6, 1.5))
        add_three_box("ext_left_neighbor_glass", (1.95, 1.95, 0.06), (-4.20, 1.12, front_z + 0.14), facade_mats["upper_glass"], parent=root)
        add_three_box("ext_left_neighbor_frame", (2.06, 2.06, 0.09), (-4.20, 1.12, front_z + 0.12), facade_mats["dark_frame"], parent=root)
        add_three_box("ext_left_neighbor_awning", (2.35, 0.42, 0.78), (-4.18, 2.34, front_z + 0.52), make_material("NeighborAwningBrown", hex_rgba(0x5A493E), roughness=0.88), parent=root)

        # Far-left Tokyo concrete utility pole (placed cleanly outside storefront line)
        add_three_cylinder("ext_tokyo_utility_pole", 0.105, 0.145, 7.4, (-3.65, 3.65, front_z + 1.05), facade_mats["pole"], parent=root, vertices=18)
        add_three_box("ext_pole_crossarm", (0.72, 0.06, 0.06), (-3.65, 5.45, front_z + 1.05), facade_mats["dark_frame"], parent=root)

        # Right intermediate broad cream pier with Hata Bldg's real blue-and-white building plaque
        add_three_box("ext_right_broad_pier", (1.16, lintel_top_y, 0.26), (3.31, lintel_top_y * 0.5, front_z + 0.03), facade_mats["rc"], parent=root, uv_repeat=(0.8, 1.5))
        add_three_box("ext_right_broad_plinth", (1.18, 0.12, 0.28), (3.31, 0.06, front_z + 0.03), mats["plinth"], parent=root)
        add_three_box("ext_hata_blue_plaque", (0.34, 0.25, 0.016), (3.34, 1.42, front_z + 0.17), facade_mats["plaque"], parent=root, uv_repeat=(1.0, 1.0))
        add_three_box("ext_hata_intercom", (0.14, 0.20, 0.032), (3.00, 1.38, front_z + 0.17), facade_mats["dark_frame"], parent=root)

        # Right recessed building stairwell doorway bay & end pier
        add_three_box("ext_right_entry_lintel", (1.36, 0.58, 0.26), (4.55, lintel_top_y - 0.29, front_z + 0.03), facade_mats["rc"], parent=root)
        add_three_box("ext_right_entry_fascia", (1.36, 0.20, 0.28), (4.55, 2.24, front_z + 0.05), facade_mats["dark_frame"], parent=root)
        add_three_box("ext_right_entry_recess", (1.34, 2.15, 0.18), (4.55, 1.08, front_z - 0.28), facade_mats["dark_frame"], parent=root)
        add_three_box("ext_right_entry_glass", (1.16, 1.98, 0.02), (4.55, 1.08, front_z - 0.18), facade_mats["upper_glass"], parent=root)
        add_three_box("ext_right_end_pier", (0.46, lintel_top_y, 0.26), (5.44, lintel_top_y * 0.5, front_z + 0.03), facade_mats["rc"], parent=root)

        # Taller dark charcoal-brown neighboring modern building + street shrub at far right
        add_three_box("ext_far_right_building", (3.6, 7.2, 2.4), (7.48, 3.60, front_z - 0.90), facade_mats["neighbor_dark"], parent=root)
        add_three_sphere("ext_far_right_shrub_1", 0.42, (6.05, 0.44, front_z + 0.55), mats["leaf"], parent=root, scale_three=(1.1, 1.2, 0.9))
        add_three_sphere("ext_far_right_shrub_2", 0.34, (6.55, 0.38, front_z + 0.62), mats["leaf_silver"], parent=root)

    elif facade.get("neighborContext") == "la-bertie-yokogawa-3-2-10":
        # 1. Light grey square-tiled threshold strip directly under the 1F storefront bay (replaced by terracotta in jewel-box mode)
        if not is_jewel_box:
            add_three_box(
                "ext_yokogawa_tile_threshold",
                (front_w + 0.46, 0.022, 0.44),
                (front_cx + 0.12, -0.009, front_z + 0.22),
                facade_mats["neighbor_white_tile"],
                parent=root,
                uv_repeat=(3.2, 0.5),
            )

        # 2. Grey-tiled right intermediate pier (x = +0.28 .. +0.72) with blue 2-10 address plate & mailboxes
        pier_cx = 0.50
        add_three_box(
            "ext_yokogawa_1f_right_pier",
            (0.44, lintel_top_y, 0.32),
            (pier_cx, lintel_top_y * 0.5, front_z + 0.06),
            facade_mats["rc"],
            parent=root,
            uv_repeat=(0.5, 2.4),
        )
        add_three_box(
            "ext_yokogawa_1f_right_plinth",
            (0.46, 0.12, 0.34),
            (pier_cx, 0.06, front_z + 0.06),
            mats["plinth"],
            parent=root,
        )
        # Authentic blue Japanese block address plate "2-10" on front of the grey-tiled right pier
        add_three_box(
            "ext_yokogawa_address_plate",
            (0.18, 0.27, 0.016),
            (pier_cx, 1.56, front_z + 0.228),
            facade_mats["address_plate"],
            parent=root,
            uv_repeat=(1.0, 1.0),
        )
        plate_text_mat = make_material("AddressPlateTextWhite", hex_rgba(0xF8FAF8), roughness=0.30)
        bpy.ops.object.text_add(location=(pier_cx, -(front_z + 0.240), 1.54), rotation=(math.pi * 0.5, 0.0, 0.0))
        plate_txt = bpy.context.active_object
        plate_txt.name = "ext_yokogawa_address_text"
        plate_txt.data.body = "2-10"
        plate_txt.data.align_x = "CENTER"
        plate_txt.data.align_y = "CENTER"
        plate_txt.data.size = 0.058
        plate_txt.data.extrude = 0.0025
        plate_txt.data.materials.append(plate_text_mat)
        plate_txt.parent = root
        plate_txt.matrix_parent_inverse = Matrix.Identity(4)

        # Wall-mounted black apartment mailbox bank inside the stair alcove (Photo 7)
        for m_row in range(2):
            for m_col in range(2):
                add_three_box(
                    f"ext_yokogawa_mailbox_{m_row}_{m_col}",
                    (0.08, 0.18, 0.22),
                    (0.73, 1.02 + m_row * 0.21, front_z - 0.18 - m_col * 0.26),
                    facade_mats["dark_frame"],
                    parent=root,
                )

        # 3. Right-hand outdoor steel staircase climbing straight to 2F inside the SE void (x = +0.72 .. +2.25)
        stair_x0 = 0.74
        stair_x1 = 2.18
        stair_w = stair_x1 - stair_x0
        stair_cx = (stair_x0 + stair_x1) * 0.5
        stair_start_z = front_z + 0.02
        stair_run = 3.55
        stair_rise = lintel_top_y
        step_count = 14
        step_d = stair_run / step_count
        step_h = stair_rise / step_count

        # Recessed stairwell walls enclosing the outdoor staircase cleanly
        add_three_box(
            "ext_yokogawa_stair_west_wall",
            (0.14, lintel_top_y, 4.48),
            (0.62, lintel_top_y * 0.5, front_z - 2.24),
            facade_mats["rc_recess"],
            parent=root,
        )
        add_three_box(
            "ext_yokogawa_stair_east_wall",
            (0.16, lintel_top_y, 4.55),
            (2.22, lintel_top_y * 0.5, front_z - 2.20),
            facade_mats["rc_recess"],
            parent=root,
        )
        add_three_box(
            "ext_yokogawa_stair_back_wall",
            (1.70, lintel_top_y, 0.16),
            (1.42, lintel_top_y * 0.5, front_z - 4.42),
            facade_mats["stair_well_dark"],
            parent=root,
        )
        # Stair treads & risers + under-stair sloped stringer
        for i in range(step_count):
            y_top = step_h * (i + 1)
            cz = stair_start_z - step_d * (i + 0.5)
            add_three_box(
                f"ext_yokogawa_step_tread_{i}",
                (stair_w, 0.045, step_d + 0.02),
                (stair_cx, y_top - 0.02, cz),
                facade_mats["stair_steel"],
                parent=root,
            )
            add_three_box(
                f"ext_yokogawa_step_riser_{i}",
                (stair_w, step_h, 0.024),
                (stair_cx, y_top - step_h * 0.5, cz + step_d * 0.5),
                facade_mats["stair_well_dark"],
                parent=root,
            )
        # Signature maroon-red steel stair stringer, sloped handrail & balusters (Photos 5, 6, 7, 8)
        rail_len = math.hypot(stair_run, stair_rise)
        rail_pitch = math.atan2(stair_rise, stair_run)
        add_three_box(
            "ext_yokogawa_stair_stringer",
            (0.06, 0.22, rail_len),
            (stair_x0 + 0.08, stair_rise * 0.5 - 0.05, stair_start_z - stair_run * 0.5),
            facade_mats["maroon_steel"],
            parent=root,
            rot_x=rail_pitch,
        )
        add_three_box(
            "ext_yokogawa_stair_handrail",
            (0.048, 0.048, rail_len),
            (stair_x0 + 0.08, stair_rise * 0.5 + 0.88, stair_start_z - stair_run * 0.5),
            facade_mats["maroon_steel"],
            parent=root,
            rot_x=rail_pitch,
        )
        add_three_box(
            "ext_yokogawa_stair_handrail_mid",
            (0.028, 0.028, rail_len),
            (stair_x0 + 0.08, stair_rise * 0.5 + 0.48, stair_start_z - stair_run * 0.5),
            facade_mats["maroon_steel"],
            parent=root,
            rot_x=rail_pitch,
        )
        for b_idx in range(7):
            frac = (b_idx + 0.5) / 7.0
            bz = stair_start_z - frac * stair_run
            by = frac * stair_rise + 0.44
            add_three_box(
                f"ext_yokogawa_stair_baluster_{b_idx}",
                (0.028, 0.88, 0.028),
                (stair_x0 + 0.08, by, bz),
                facade_mats["maroon_steel"],
                parent=root,
            )

        # 4. Left neighbor: warm brown-brick 2F Tokyo residence with recessed 1F carport & 2F window/balcony
        add_three_box(
            "ext_left_brick_house_upper",
            (3.60, 4.30, 2.20),
            (-4.08, 4.75, front_z - 0.92),
            facade_mats["neighbor_brick"],
            parent=root,
            uv_repeat=(2.7, 2.9),
        )
        add_three_box(
            "ext_left_brick_house_pier_e",
            (0.56, 2.68, 0.42),
            (-2.55, 1.34, front_z - 0.03),
            facade_mats["neighbor_brick"],
            parent=root,
            uv_repeat=(0.45, 1.8),
        )
        add_three_box(
            "ext_left_brick_house_pier_w",
            (0.72, 2.68, 0.42),
            (-5.42, 1.34, front_z - 0.03),
            facade_mats["neighbor_brick"],
            parent=root,
            uv_repeat=(0.55, 1.8),
        )
        add_three_box(
            "ext_left_brick_carport_back",
            (3.40, 2.65, 0.24),
            (-4.00, 1.32, front_z - 1.15),
            facade_mats["stair_well_dark"],
            parent=root,
        )
        add_three_box(
            "ext_left_brick_carport_side_e",
            (0.18, 2.65, 1.25),
            (-2.68, 1.32, front_z - 0.58),
            facade_mats["stair_well_dark"],
            parent=root,
        )
        add_three_box(
            "ext_left_brick_carport_side_w",
            (0.18, 2.65, 1.25),
            (-5.18, 1.32, front_z - 0.58),
            facade_mats["stair_well_dark"],
            parent=root,
        )
        # 2F window & balcony on left brown-brick neighbor
        add_three_box("ext_left_brick_2f_frame", (1.42, 1.16, 0.12), (-3.85, 3.65, front_z + 0.16), facade_mats["dark_frame"], parent=root)
        add_three_box("ext_left_brick_2f_glass", (1.30, 1.04, 0.02), (-3.85, 3.65, front_z + 0.20), facade_mats["upper_glass"], parent=root)
        add_three_box("ext_left_brick_2f_mid", (0.04, 1.08, 0.08), (-3.85, 3.65, front_z + 0.21), facade_mats["dark_frame"], parent=root)
        add_three_box("ext_left_brick_balc_rail", (2.60, 0.04, 0.04), (-3.85, 5.55, front_z + 0.24), facade_mats["dark_frame"], parent=root)

        # Authentic Tokyo concrete utility pole right on the left property line (Photos 5, 6, 7, 8)
        add_three_cylinder("ext_tokyo_utility_pole", 0.10, 0.135, 7.6, (-2.38, 3.75, front_z + 0.56), facade_mats["pole"], parent=root, vertices=18)
        add_three_box("ext_pole_band_1", (0.28, 0.05, 0.28), (-2.38, 2.85, front_z + 0.56), facade_mats["dark_frame"], parent=root)
        add_three_box("ext_pole_crossarm", (0.78, 0.06, 0.06), (-2.38, 5.85, front_z + 0.56), facade_mats["dark_frame"], parent=root)

        # 5. Right neighbor: bright white square-tiled 3F building with 1F grey shutter & AC outdoor unit
        add_three_box(
            "ext_right_white_bldg_body",
            (3.60, 6.80, 2.20),
            (4.12, 3.40, front_z - 0.90),
            facade_mats["neighbor_white_tile"],
            parent=root,
            uv_repeat=(2.4, 4.4),
        )
        add_three_box("ext_right_bldg_shutter", (2.15, 2.20, 0.08), (4.25, 1.12, front_z + 0.18), facade_mats["rc_shadow"], parent=root)
        add_three_box("ext_right_bldg_2f_balc", (2.55, 0.95, 0.18), (4.15, 3.35, front_z + 0.22), facade_mats["neighbor_white_tile"], parent=root, uv_repeat=(1.6, 0.6))
        add_three_box("ext_right_bldg_2f_win", (1.95, 1.25, 0.08), (4.15, 4.45, front_z + 0.17), facade_mats["upper_glass"], parent=root)
        add_three_box("ext_right_bldg_2f_rail", (2.55, 0.04, 0.04), (4.15, 4.05, front_z + 0.28), facade_mats["dark_frame"], parent=root)
        # Street-level white AC condenser unit next to right neighbor shutter (Photo 5, 7, 8)
        add_three_box("ext_right_ac_unit", (0.76, 0.62, 0.32), (2.78, 0.31, front_z + 0.38), facade_mats["white_steel"], parent=root)
        add_three_box("ext_right_ac_grille", (0.42, 0.42, 0.014), (2.68, 0.31, front_z + 0.545), facade_mats["dark_frame"], parent=root)

        # 6. Authentic white Tokyo pedestrian guardrail segment offset to right (keeps shop entry clear!)
        gr_z = front_z + 1.08
        add_three_box("ext_street_guardrail_beam", (1.95, 0.24, 0.055), (2.75, 0.56, gr_z), facade_mats["white_steel"], parent=root)
        for gp_idx, gpx in enumerate((1.92, 3.58)):
            add_three_cylinder(f"ext_street_guardrail_post_{gp_idx}", 0.042, 0.042, 0.72, (gpx, 0.34, gr_z), facade_mats["white_steel"], parent=root, vertices=14)
        # Street asphalt manhole cover at left-front (Photo 8)
        add_three_cylinder("ext_street_manhole", 0.32, 0.32, 0.008, (-1.85, -0.015, front_z + 1.95), facade_mats["grate"], parent=root, vertices=24)

    # 6. Flush dark-grey Tokyo asphalt roadway + drainage trench + crisp white pedestrian lane line
    if facade.get("streetStyle") == "asphalt-white-line":
        add_three_box(
            "ext_tokyo_asphalt_road",
            (20.0, 0.06, 12.0),
            (0.0, -0.048, front_z + 6.08),
            facade_mats["asphalt"],
            parent=root,
            uv_repeat=(10.0, 6.0),
        )
        add_three_box(
            "ext_street_drain_grate",
            (11.4, 0.008, 0.16),
            (0.0, -0.017, front_z + 0.22),
            facade_mats["grate"],
            parent=root,
        )
        add_three_box(
            "ext_white_pedestrian_line",
            (18.0, 0.005, 0.11),
            (0.0, -0.016, front_z + 1.24),
            facade_mats["road_line"],
            parent=root,
        )

    # 7. Warm interior bakery showcase fill light so glass windows glow welcomingly from the street
    bpy.ops.object.light_add(type="AREA", location=(front_cx, -(front_z - 0.85), 2.38))
    showcase_light = bpy.context.active_object
    showcase_light.name = "FrontShowcaseFill"
    showcase_light.data.shape = "RECTANGLE"
    showcase_light.data.size = min(4.4, max(2.1, front_w - 0.24))
    showcase_light.data.size_y = 1.6
    showcase_light.data.energy = 210.0 if front_w >= 4.0 else 175.0
    showcase_light.data.color = hex_rgba(0xFFE6BE)[:3]
    showcase_light.rotation_euler = Euler((math.radians(8), 0.0, 0.0), "XYZ")
    showcase_light.parent = root

    move_hierarchy_to_collection(root, ext_col)
    return ext_col


def build_plan(plan: dict, placements: dict, presets: dict) -> dict:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.unit_settings.system = "METRIC"
    scene.unit_settings.scale_length = 1.0

    preset_id = PLAN_PRESET_MAP.get(plan["id"], "kuramae-artisan")
    design = presets[preset_id]["design"]
    wall_pal = WALL_PALETTES[design["wallMaterial"]]
    fix_pal = FIXTURE_PALETTES[design["fixtureFinish"]]
    floor_id = design["floorMaterial"]
    is_stone_floor = floor_id in ("terrazzo-stone", "limestone-checker")

    floor_img = make_floor_texture(floor_id)
    wainscot_img = make_wainscot_texture(design["wallMaterial"], wall_pal["wainscot"])
    sidewalk_img = make_sidewalk_texture()

    mats = {
        "slab": make_material("SubSlab", hex_rgba(wall_pal["plinth"]), roughness=0.85, metallic=0.08),
        "main": make_material(
            "FloorMain",
            (1.0, 1.0, 1.0, 1.0),
            roughness=0.34 if is_stone_floor else 0.48,
            metallic=0.04,
            coat=0.44 if is_stone_floor else 0.34,
            coat_roughness=0.16 if is_stone_floor else 0.26,
            image=floor_img,
        ),
        "wet": make_material("FloorWet", (1.0, 1.0, 1.0, 1.0), roughness=0.44, coat=0.36, image=make_zone_tile_texture("wet")),
        "toilet": make_material("FloorToilet", (1.0, 1.0, 1.0, 1.0), roughness=0.48, coat=0.30, image=make_zone_tile_texture("toilet")),
        "corridor": make_material("FloorCorridor", (1.0, 1.0, 1.0, 1.0), roughness=0.56, coat=0.20, image=make_zone_tile_texture("corridor")),
        "closet": make_material("FloorCloset", (1.0, 1.0, 1.0, 1.0), roughness=0.58, coat=0.18, image=make_zone_tile_texture("closet")),
        "wall_ext": make_material("WallExterior", hex_rgba(wall_pal["exterior"]), roughness=wall_pal["roughness"], metallic=0.02),
        "wall_int": make_material("WallInterior", hex_rgba(wall_pal["interior"]), roughness=wall_pal["roughness"], metallic=0.02),
        "wainscot": make_material(
            "WallWainscot",
            (1.0, 1.0, 1.0, 1.0),
            roughness=0.44,
            metallic=0.05,
            coat=0.28,
            coat_roughness=0.34,
            image=wainscot_img,
        ),
        "plinth": make_material("BaseboardPlinth", hex_rgba(wall_pal["plinth"]), roughness=0.56, metallic=0.20),
        "cap": make_material("WallCapRail", hex_rgba(wall_pal["cap"]), roughness=0.44, metallic=0.16),
        "column": make_material("ColumnRC", hex_rgba(wall_pal["column"]), roughness=0.62, metallic=0.08),
        "frame": make_material("StorefrontFrame", hex_rgba(fix_pal["frame"]), roughness=fix_pal["frame_rough"], metallic=fix_pal["frame_metal"]),
        "brass": make_material("AccentBrass", hex_rgba(fix_pal["brass"]), roughness=0.25, metallic=0.85),
        "glass": make_material("ArchitecturalGlass", hex_rgba(0xDFF3FB, 0.24), roughness=0.04, metallic=0.06, coat=1.0, coat_roughness=0.04, alpha=0.24),
        "door": make_material("DoorLeaf", hex_rgba(fix_pal["door"]), roughness=0.50, metallic=0.12),
        "steel": make_material("BrushedSteel", hex_rgba(0xE4EAEC), roughness=0.24, metallic=0.84, coat=0.22, coat_roughness=0.28),
        "basin": make_material("SinkBasin", hex_rgba(0x6F7B80), roughness=0.28, metallic=0.80),
        "ceramic": make_material("GlazedCeramic", hex_rgba(0xF8F7F2), roughness=0.14, metallic=0.04, coat=0.72, coat_roughness=0.12),
        "marble": make_material("CalacattaMarble", hex_rgba(0xF5F2EB), roughness=0.20, metallic=0.04, coat=0.54, coat_roughness=0.18),
        "water": make_material("WashWater", hex_rgba(0x7DD3FC, 0.72), roughness=0.06, metallic=0.06, coat=0.95, coat_roughness=0.05, alpha=0.72),
        "leather": make_material("CognacLeather", hex_rgba(0x8F5233), roughness=0.40, metallic=0.05, coat=0.18, coat_roughness=0.42),
        "leather_seam": make_material("LeatherSeam", hex_rgba(0x5C321D), roughness=0.55),
        "pastry_gold": make_material("FinancierGold", hex_rgba(0xD8953B), roughness=0.42, metallic=0.06),
        "gift_box": make_material("BallotinBox", hex_rgba(0x22362B), roughness=0.38, metallic=0.08),
        "bulb": make_material(
            "WarmLampBulb",
            hex_rgba(0xFFF5DB),
            roughness=0.18,
            emission_rgba=hex_rgba(0xFFD074),
            emission_strength=2.2,
        ),
        "shade_glass": make_material("HolophaneShade", hex_rgba(0xFCF6E8, 0.68), roughness=0.18, alpha=0.68),
        "soil": make_material("PlanterSoil", hex_rgba(0x3B2C20), roughness=0.90),
        "trunk": make_material("OliveTrunk", hex_rgba(0x6B5038), roughness=0.76),
        "leaf": make_material("OliveFoliage", hex_rgba(0x5C7753), roughness=0.62),
        "leaf_silver": make_material("OliveSilverLeaf", hex_rgba(0x788F6E), roughness=0.58),
        "sidewalk": make_material("GraniteSidewalk", (1.0, 1.0, 1.0, 1.0), roughness=0.68, metallic=0.04, coat=0.12, image=sidewalk_img),
        "curb": make_material("GraniteCurb", hex_rgba(0xA8A39A), roughness=0.56, metallic=0.06, coat=0.14),
        "coir_mat": make_material("WelcomeCoirMat", hex_rgba(0x332E2A), roughness=0.92, metallic=0.02),
    }

    w = plan["width"]
    d = plan["depth"]
    ceiling_h = plan["ceilingHeight"]

    # 1. Sub-slab
    if plan.get("voids"):
        for zone in plan["zones"]:
            zw = abs(zone["x1"] - zone["x0"])
            zd = abs(zone["z1"] - zone["z0"])
            cx = (zone["x0"] + zone["x1"]) * 0.5
            cz = (zone["z0"] + zone["z1"]) * 0.5
            add_three_box(
                f"floor_slab_{zone['id']}",
                (zw + 0.24, 0.08, zd + 0.24),
                (cx, -0.052, cz),
                mats["slab"],
            )
    else:
        add_three_box("floor_slab", (w + 0.28, 0.08, d + 0.28), (0.0, -0.052, 0.0), mats["slab"])

    # 2. Floor zones (including Ebisu northeast alcove) + brass wet threshold strip
    for zone in plan["zones"]:
        zid = zone["id"]
        zkind = zone["kind"]
        zw = abs(zone["x1"] - zone["x0"])
        zd = abs(zone["z1"] - zone["z0"])
        cx = (zone["x0"] + zone["x1"]) * 0.5
        cz = (zone["z0"] + zone["z1"]) * 0.5
        rep = 0.85 if zkind == "main" else 1.25
        add_three_box(
            f"zone_{zid}",
            (zw - 0.008, 0.022, zd - 0.008),
            (cx, -0.006, cz),
            mats[zkind],
            world_uv_per_m=rep,
        )
        if zkind == "wet":
            add_three_box(
                f"zone_{zid}_brass_strip",
                (zw - 0.04, 0.006, 0.022),
                (cx, 0.006, max(zone["z0"], zone["z1"])),
                mats["brass"],
            )

    # 3. Smart-cutaway walls with baseboard plinth, wainscot, brass dado rail & top cap
    for seg in plan["wallSegments"]:
        wid = seg["id"]
        dx = seg["x1"] - seg["x0"]
        dz = seg["z1"] - seg["z0"]
        length = math.hypot(dx, dz)
        if length < 1e-3:
            continue
        is_ext = seg["exterior"]
        sill_only = seg["kind"] == "sill"
        is_ns = abs(dz) > abs(dx)
        is_backdrop = (not is_ext) or (abs(dz) < 0.05 and (seg["z0"] + seg["z1"]) * 0.5 < -1.1)

        h = seg["segHeight"]
        if not sill_only:
            if is_backdrop and seg["rawWallHeight"] >= 1.0:
                h = min(ceiling_h, 2.35)
            elif seg["rawWallHeight"] >= 1.0:
                h = 1.28

        # Tiny 1.5 mm separation on N-S walls prevents Cycles coplanar Z-fighting at corners
        h_adj = h - (0.0015 if is_ns else 0.0)
        thick = seg["thickness"] - (0.0015 if is_ns else 0.0)
        rot_y = -math.atan2(dz, dx)
        w_group = create_empty(f"wall_{wid}", (seg["x0"] + seg["x1"]) * 0.5, 0.0, (seg["z0"] + seg["z1"]) * 0.5, rot_y)

        add_three_box(f"wall_{wid}_body", (length, h_adj, thick), (0.0, h_adj * 0.5, 0.0), mats["wall_ext" if is_ext else "wall_int"], parent=w_group)
        if h_adj >= 0.25:
            add_three_box(f"wall_{wid}_plinth", (length + 0.002, 0.08, thick + 0.012), (0.0, 0.04, 0.0), mats["plinth"], parent=w_group)
        if (not sill_only) and h_adj >= 0.95:
            wh = min(0.76, h_adj - 0.14)
            add_three_box(
                f"wall_{wid}_wainscot",
                (max(0.04, length - 0.024), wh, thick + 0.010),
                (0.0, 0.085 + wh * 0.5, 0.0),
                mats["wainscot"],
                parent=w_group,
                uv_repeat=(length * 1.4, 1.0),
            )
            add_three_box(
                f"wall_{wid}_dado",
                (max(0.04, length - 0.014), 0.018, thick + 0.020),
                (0.0, 0.085 + wh + 0.009, 0.0),
                mats["brass"],
                parent=w_group,
            )
        if h_adj >= 0.12:
            add_three_box(f"wall_{wid}_cap", (length + 0.006, 0.022, thick + 0.016), (0.0, h_adj + 0.011, 0.0), mats["cap"], parent=w_group)

    # 4. Structural RC columns & pilasters with plinth and cap collar
    for col in plan["columns"]:
        cid = col["id"]
        cw = abs(col["x1"] - col["x0"])
        cd = abs(col["z1"] - col["z0"])
        cx = (col["x0"] + col["x1"]) * 0.5
        cz = (col["z0"] + col["z1"]) * 0.5
        col_h = col.get("height", ceiling_h)
        ch = min(col_h, min(ceiling_h, 2.35) if cz < 0 else 2.25) + 0.004
        add_three_box(f"column_{cid}", (cw + 0.004, ch, cd + 0.004), (cx, ch * 0.5, cz), mats["column"])
        add_three_box(f"column_{cid}_plinth", (cw + 0.022, 0.09, cd + 0.022), (cx, 0.045, cz), mats["plinth"])
        add_three_box(f"column_{cid}_cap", (cw + 0.020, 0.024, cd + 0.020), (cx, ch + 0.012, cz), mats["cap"])

    # 5. Windows & doors
    for win in plan["windows"]:
        build_window_opening(win, mats)
    for door in plan["doors"]:
        build_door_opening(door, mats)

    # 6. Plumbing fixtures (sink-counter, toilet, pipe-shaft) & staircases
    for fix in plan["fixtures"]:
        build_plumbing_fixture(fix, mats)
    for stair in plan.get("stairs", []):
        build_floor_plan_stair(stair, 1.72, mats)

    # 7. Exterior storefront sidewalk apron, curb, welcome mat, planters & menu board
    build_exterior_threshold(plan, mats)

    # 8. Overhead lighting & stainless canopy ventilation hood
    build_overhead_and_hood(plan, design["lightingStyle"], placements["station-oven"], mats)

    # 9. Storefront furnishings (customer bench, pastry vitrine, interior olive planter)
    is_jewel_box = bool((plan.get("exteriorFacade") or {}).get("jewelBoxFrame"))
    build_storefront_furnishings(placements, mats, display_pies=is_jewel_box)

    # 10. Kitchen & café equipment stations
    for station_id, model in STATION_MODELS.items():
        pose = placements[station_id]
        add_station_assembly(station_id, model, pose["x"], pose["z"], pose["rotY"], mats)

    plan_dir = OUTPUT_DIR / plan["id"]
    plan_dir.mkdir(parents=True, exist_ok=True)
    glb_path = plan_dir / f"{plan['id']}.glb"
    blend_path = plan_dir / f"{plan['id']}.blend"

    # Export clean room + equipment GLB before adding Cycles studio lights & cameras
    bpy.ops.export_scene.gltf(
        filepath=str(glb_path),
        export_format="GLB",
        export_yup=True,
        export_apply=True,
    )

    # Warm studio environment & key/fill lighting for Cycles renders
    world = bpy.data.worlds.new("StudioWorld")
    scene.world = world
    bg = world.node_tree.nodes["Background"]
    bg.inputs["Color"].default_value = hex_rgba(0xF3F0EA)
    bg.inputs["Strength"].default_value = 1.05

    bpy.ops.object.light_add(type="SUN", location=(4.8, -6.4, 8.8))
    sun = bpy.context.active_object
    sun.name = "KeySun"
    sun.data.energy = 3.4
    sun.data.color = hex_rgba(0xFFF6E8)[:3]
    sun.data.angle = math.radians(4.5)
    sun.rotation_euler = Euler((math.radians(40), math.radians(16), math.radians(-30)), "XYZ")

    bpy.ops.object.light_add(type="AREA", location=(-3.2, -5.8, 5.2))
    fill = bpy.context.active_object
    fill.name = "StorefrontFill"
    fill.data.energy = 140.0
    fill.data.size = 4.5
    fill.data.color = hex_rgba(0xE8F3FF)[:3]
    fill_dir = Vector((0.0, -0.3, 0.8)) - fill.location
    fill.rotation_euler = fill_dir.to_track_quat("-Z", "Y").to_euler()

    iso_scale = max(1.0, max(w, d) / 8.2)
    bpy.ops.object.camera_add(location=(6.1 * iso_scale, -8.3 * iso_scale, 6.7 * iso_scale))
    iso_cam = bpy.context.active_object
    iso_cam.name = "CameraIso"
    iso_cam.data.lens = 35
    direction = Vector((0.0, -0.45, 0.55)) - iso_cam.location
    iso_cam.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
    scene.camera = iso_cam

    scene.render.engine = "CYCLES"
    scene.cycles.samples = 32
    scene.cycles.use_denoising = True
    scene.render.resolution_x = 1200
    scene.render.resolution_y = 900
    scene.render.resolution_percentage = 100

    iso_png = plan_dir / f"{plan['id']}-iso.png"
    scene.render.filepath = str(iso_png)
    bpy.ops.render.render(write_still=True)

    bpy.ops.object.camera_add(location=(0.0, -0.62, 10.5), rotation=(0.0, 0.0, 0.0))
    top_cam = bpy.context.active_object
    top_cam.name = "CameraTop"
    top_cam.data.type = "ORTHO"
    top_cam.data.ortho_scale = max(w + 1.4, (d + 2.1) * (1200.0 / 900.0))
    scene.camera = top_cam

    top_png = plan_dir / f"{plan['id']}-top.png"
    scene.render.filepath = str(top_png)
    bpy.ops.render.render(write_still=True)

    front_png: Path | None = None
    ext_col = build_exterior_facade(plan, mats)
    if ext_col is not None:
        facade = plan["exteriorFacade"]
        # Hide cutaway-only floating curb/apron when flush Tokyo asphalt road is active
        hidden_cutaway: list[bpy.types.Object] = []
        if facade.get("streetStyle") == "asphalt-white-line":
            for obj_name in ("storefront_sidewalk_apron", "storefront_street_curb", "storefront_street_gutter"):
                obj = bpy.data.objects.get(obj_name)
                if obj is not None:
                    obj.hide_render = True
                    obj.hide_viewport = True
                    hidden_cutaway.append(obj)

        # Make storefront glass crystal-clear architectural display glass during the street-level front render
        glass_bsdf = mats["glass"].node_tree.nodes["Principled BSDF"]
        orig_glass_alpha = glass_bsdf.inputs["Alpha"].default_value
        glass_bsdf.inputs["Alpha"].default_value = 0.11

        # Bright crisp Tokyo morning daylight & soft sky backdrop for the street-level front view
        bg.inputs["Color"].default_value = hex_rgba(0xDCE7F2)
        bg.inputs["Strength"].default_value = 1.15
        sun.data.energy = 4.2
        sun.rotation_euler = Euler((math.radians(48), math.radians(14), math.radians(-26)), "XYZ")

        front_z = d * 0.5
        if facade.get("neighborContext") == "la-bertie-yokogawa-3-2-10":
            cam_pos_blender = Vector((1.05, -(front_z + 8.15), 1.72))
            cam_target_blender = Vector((0.02, -front_z, 2.38))
        else:
            cam_pos_blender = Vector((1.35, -(front_z + 7.25), 1.62))
            cam_target_blender = Vector((0.08, -front_z, 2.02))
        bpy.ops.object.camera_add(location=tuple(cam_pos_blender))
        front_cam = bpy.context.active_object
        front_cam.name = "CameraFront"
        front_cam.data.lens = 28
        front_dir = cam_target_blender - front_cam.location
        front_cam.rotation_euler = front_dir.to_track_quat("-Z", "Y").to_euler()
        scene.camera = front_cam

        scene.cycles.samples = 48
        scene.render.resolution_x = 1400
        scene.render.resolution_y = 900
        front_png = plan_dir / f"{plan['id']}-front.png"
        scene.render.filepath = str(front_png)
        bpy.ops.render.render(write_still=True)

        # Restore cutaway studio defaults for saved .blend preview while keeping ExteriorFacade collection
        glass_bsdf.inputs["Alpha"].default_value = orig_glass_alpha
        for obj in hidden_cutaway:
            obj.hide_render = False
            obj.hide_viewport = False
        ext_col.hide_render = True
        ext_col.hide_viewport = True
        bg.inputs["Color"].default_value = hex_rgba(0xF3F0EA)
        bg.inputs["Strength"].default_value = 1.05

    scene.camera = iso_cam
    bpy.ops.wm.save_as_mainfile(filepath=str(blend_path))
    blend_backup = blend_path.with_suffix(".blend1")
    if blend_backup.exists():
        blend_backup.unlink()

    mesh_count = sum(1 for o in scene.objects if o.type == "MESH")
    entry = {
        "id": plan["id"],
        "label": plan["label"],
        "interior_preset": preset_id,
        "area_sqm": plan["areaSqm"],
        "width_m": w,
        "depth_m": d,
        "mesh_count": mesh_count,
        "blend": str(blend_path.relative_to(REPO_ROOT)),
        "glb": str(glb_path.relative_to(REPO_ROOT)),
        "iso_render": str(iso_png.relative_to(REPO_ROOT)),
        "top_render": str(top_png.relative_to(REPO_ROOT)),
    }
    if front_png is not None:
        entry["front_render"] = str(front_png.relative_to(REPO_ROOT))
    return entry


def main() -> None:
    OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
    argv = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
    only_ids: set[str] = set()
    i = 0
    while i < len(argv):
        if argv[i] == "--plan" and i + 1 < len(argv):
            only_ids.add(argv[i + 1])
            i += 2
        else:
            i += 1
    plans, placements, presets = load_floor_plans()
    manifest_path = OUTPUT_DIR / "manifest.json"
    existing_by_id: dict[str, dict] = {}
    if only_ids and manifest_path.exists():
        for entry in json.loads(manifest_path.read_text(encoding="utf-8")):
            existing_by_id[entry["id"]] = entry
    built_by_id: dict[str, dict] = dict(existing_by_id)
    for plan in plans:
        if only_ids and plan["id"] not in only_ids:
            continue
        built_by_id[plan["id"]] = build_plan(plan, placements[plan["id"]], presets)
    manifest = [built_by_id[plan["id"]] for plan in plans if plan["id"] in built_by_id]
    manifest_path.write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
    print("Built floor plan rooms:", json.dumps(manifest, indent=2))


if __name__ == "__main__":
    main()
