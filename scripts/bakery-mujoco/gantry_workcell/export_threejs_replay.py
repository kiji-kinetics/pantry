"""Export the Kiji Gantry MuJoCo workcell and Plan 24 `full_bake_cycle` to Three.js.

Produces a compact, static-hostable Three.js 3D replay bundle directly from the
compiled MuJoCo 4.0 `gantry_workcell` model and 500 Hz physics rollout:
  - `gantry-scene.glb`: Self-contained glTF 2.0 binary containing all visual
    meshes, PBR materials, embedded compressed textures, Option A1 Direct
    Ceiling mount (`option_a1_mount`), and Option A2 Rear-Wall C-Frame mount
    (`option_a2_mount`), under a single Y-up root node (`mujoco_world`).
  - `gantry-frames.bin`: Little-endian Float32Array of shape
    `[frameCount, bodyCount, 7]` (`px, py, pz, qx, qy, qz, qw` in native
    MuJoCo world coordinates) sampled at 30 Hz from a verified 500 Hz rollout.
  - `gantry-replay.json`: Playback metadata, bilingual (EN/JA) phase timeline,
    camera presets, and post-release settled verification metrics.

Zero third-party dependencies beyond `mujoco` and `numpy`.
"""

from __future__ import annotations

import argparse
import json
import math
import os
import pathlib
import struct
import sys
import zlib
from typing import Any

import mujoco
import numpy as np

WORKSPACE_DIR = pathlib.Path(os.path.abspath(__file__)).parent
if str(WORKSPACE_DIR) not in sys.path:
  sys.path.insert(0, str(WORKSPACE_DIR))

import gantry_scene as gs

# Optional Studio imports (only needed for full --replay rollout export, not --portal-glb)
try:
  import messages as user_messages  # type: ignore
  from mujoco.studio import messages  # type: ignore
  import sim_plugin as sp  # type: ignore
except Exception:
  user_messages = None
  messages = None
  sp = None

# glTF 2.0 constants
GLTF_MAGIC = 0x46546C67
GLTF_VERSION = 2
CHUNK_JSON = 0x4E4F534A
CHUNK_BIN = 0x004E4942
ARRAY_BUFFER = 34962
ELEMENT_ARRAY_BUFFER = 34963
COMP_UNSIGNED_SHORT = 5123
COMP_UNSIGNED_INT = 5125
COMP_FLOAT = 5126

# Bodies animated during `full_bake_cycle` (fixed order matching frames.bin)
DYNAMIC_BODY_NAMES: tuple[str, ...] = (
    'gantry_carriage',
    'gantry_lift_plate',
    'arm/fairino-fr10__base_link',
    'arm/fairino-fr10__shoulder_link',
    'arm/fairino-fr10__upperarm_link',
    'arm/fairino-fr10__forearm_link',
    'arm/fairino-fr10__wrist1_link',
    'arm/fairino-fr10__wrist2_link',
    'arm/fairino-fr10__wrist3_link',
    'arm/grip/cell_gripper',
    'arm/grip/cell_upper_jaw',
    'oven/mbco4_door',
    'oven/mbco4_handle',
    'oven/mbco4_fan',
    'oven/mbco4_damper',
    'tray/mbco4_tray',
)

# High-level bilingual chapters mapped from orchestrator phase labels
CHAPTER_MAP: tuple[tuple[str, str, str, str, str], ...] = (
    ('prep', 'Prep:', 'Prep Pick', '仕込み台からピック', 'prep'),
    ('transit_oven', 'Prep -> Oven', 'Rail Transit', 'レール搬送', 'transit'),
    ('oven_load', 'Oven:', 'Oven Load (Rail #2)', 'オーブン搬入（2段目）', 'oven'),
    ('bake', 'Baking Croissants', 'Convection Bake', 'コンベクション焼成', 'bake'),
    ('oven_unload', 'Oven:', 'Oven Unload', 'オーブン搬出', 'oven'),
    ('transit_rack', 'Oven -> Cooling Rack', 'Rail to Rack', 'ラックへ搬送', 'transit'),
    ('rack_place', 'Cooling Rack:', 'Cooling Rack (Slot #7)', '冷却ラック収納（7段目）', 'rack'),
    ('stow', 'Rack:', 'Ceiling Stow', '天井レールへ格納', 'stow'),
)


class _DummyHandle:
  def __init__(self) -> None:
    self.telemetry = None

  def send_to_viewer(self, msg) -> None:
    self.telemetry = msg

  def load_model(self, _spec) -> None:
    pass


def _encode_png_bytes(img_u8: np.ndarray) -> bytes:
  """Encode an HxWx3 or HxWx4 uint8 array as a PNG byte string using zlib."""
  h, w, c = img_u8.shape
  color_type = 2 if c == 3 else 6
  raw = b''.join(b'\x00' + img_u8[y].tobytes() for y in range(h))

  def chunk(tag: bytes, payload: bytes) -> bytes:
    return (
        struct.pack('>I', len(payload))
        + tag
        + payload
        + struct.pack('>I', zlib.crc32(tag + payload) & 0xFFFFFFFF)
    )

  ihdr = struct.pack('>IIBBBBB', w, h, 8, color_type, 0, 0, 0)
  return (
      b'\x89PNG\r\n\x1a\n'
      + chunk(b'IHDR', ihdr)
      + chunk(b'IDAT', zlib.compress(raw, 6))
      + chunk(b'IEND', b'')
  )


def _downsample_image(img_u8: np.ndarray, max_dim: int = 384) -> np.ndarray:
  """Area-average downsample an HxWxC uint8 image cleanly using NumPy."""
  h, w, c = img_u8.shape
  if max(h, w) <= max_dim:
    return img_u8
  scale = max_dim / float(max(h, w))
  nh = max(2, int(round(h * scale)))
  nw = max(2, int(round(w * scale)))
  ys = np.linspace(0, h - 1, nh)
  xs = np.linspace(0, w - 1, nw)
  y0 = np.floor(ys).astype(np.int32)
  x0 = np.floor(xs).astype(np.int32)
  y1 = np.minimum(y0 + 1, h - 1)
  x1 = np.minimum(x0 + 1, w - 1)
  fy = (ys - y0)[:, None, None]
  fx = (xs - x0)[None, :, None]
  f = img_u8.astype(np.float32)
  top = f[y0][:, x0] * (1.0 - fx) + f[y0][:, x1] * fx
  bot = f[y1][:, x0] * (1.0 - fx) + f[y1][:, x1] * fx
  out = top * (1.0 - fy) + bot * fy
  return np.clip(np.rint(out), 0, 255).astype(np.uint8)


def _safe_gltf_node_name(mj_name: str) -> str:
  """Return a Three.js PropertyBinding-safe node name (no '/' or '.' characters)."""
  return mj_name.replace('/', '__').replace('.', '_')


def _mj_quat_to_gltf(q: np.ndarray) -> list[float]:
  """Convert MuJoCo quaternion (w, x, y, z) to glTF (x, y, z, w)."""
  norm = float(np.linalg.norm(q))
  if norm < 1e-12:
    return [0.0, 0.0, 0.0, 1.0]
  qn = q / norm
  return [float(qn[1]), float(qn[2]), float(qn[3]), float(qn[0])]


def _build_box_geometry(
    sx: float, sy: float, sz: float, uv_scale: tuple[float, float] | None = None
) -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray]:
  """Build a micro-beveled box in [-s, +s] with world-scaled UVs for edge speculars."""
  ru, rv = uv_scale if uv_scale is not None else (1.0, 1.0)
  min_s = min(sx, sy, sz)
  # Apply a crisp 1.5–2.4 mm chamfer on structural solids; keep ultra-thin sheets flat.
  b = min(0.0024, 0.16 * min_s) if min_s >= 0.004 else 0.0
  if b <= 0.0:
    faces = [
        ((1, 0, 0), [(sx, -sy, -sz), (sx, sy, -sz), (sx, sy, sz), (sx, -sy, sz)], 2 * sy, 2 * sz),
        ((-1, 0, 0), [(-sx, sy, -sz), (-sx, -sy, -sz), (-sx, -sy, sz), (-sx, sy, sz)], 2 * sy, 2 * sz),
        ((0, 1, 0), [(sx, sy, -sz), (-sx, sy, -sz), (-sx, sy, sz), (sx, sy, sz)], 2 * sx, 2 * sz),
        ((0, -1, 0), [(-sx, -sy, -sz), (sx, -sy, -sz), (sx, -sy, sz), (-sx, -sy, sz)], 2 * sx, 2 * sz),
        ((0, 0, 1), [(-sx, -sy, sz), (sx, -sy, sz), (sx, sy, sz), (-sx, sy, sz)], 2 * sx, 2 * sy),
        ((0, 0, -1), [(-sx, sy, -sz), (sx, sy, -sz), (sx, -sy, -sz), (-sx, -sy, -sz)], 2 * sx, 2 * sy),
    ]
    verts, norms, uvs, idx = [], [], [], []
    for fi, (n, corners, w_span, h_span) in enumerate(faces):
      u_max = (w_span * ru) if uv_scale is not None else 1.0
      v_max = (h_span * rv) if uv_scale is not None else 1.0
      f_uvs = [(0.0, v_max), (u_max, v_max), (u_max, 0.0), (0.0, 0.0)]
      base = fi * 4
      for c_pt, c_uv in zip(corners, f_uvs):
        verts.append(c_pt)
        norms.append(n)
        uvs.append(c_uv)
      idx.extend([base, base + 1, base + 2, base, base + 2, base + 3])
    return (
        np.asarray(verts, dtype=np.float32),
        np.asarray(norms, dtype=np.float32),
        np.asarray(uvs, dtype=np.float32),
        np.asarray(idx, dtype=np.uint16),
    )

  ix, iy, iz = sx - b, sy - b, sz - b
  verts: list[tuple[float, float, float]] = []
  norms: list[tuple[float, float, float]] = []
  uvs: list[tuple[float, float]] = []
  idx: list[int] = []

  def _push_quad(p0, p1, p2, p3, n0, n1=None, n2=None, n3=None, w_span=1.0, h_span=1.0):
    base = len(verts)
    u_max = (w_span * ru) if uv_scale is not None else 1.0
    v_max = (h_span * rv) if uv_scale is not None else 1.0
    qs = [(p0, n0, (0.0, v_max)), (p1, n1 or n0, (u_max, v_max)), (p2, n2 or n0, (u_max, 0.0)), (p3, n3 or n0, (0.0, 0.0))]
    for pt, nm, uv in qs:
      verts.append(pt)
      norms.append(nm)
      uvs.append(uv)
    idx.extend([base, base + 1, base + 2, base, base + 2, base + 3])

  def _push_tri(p0, p1, p2, n0, n1, n2):
    base = len(verts)
    for pt, nm in ((p0, n0), (p1, n1), (p2, n2)):
      verts.append(pt)
      norms.append(nm)
      uvs.append((0.5, 0.5))
    idx.extend([base, base + 1, base + 2])

  # 6 inset main faces (crisp flat normals)
  _push_quad((sx, -iy, -iz), (sx, iy, -iz), (sx, iy, iz), (sx, -iy, iz), (1, 0, 0), w_span=2 * iy, h_span=2 * iz)
  _push_quad((-sx, iy, -iz), (-sx, -iy, -iz), (-sx, -iy, iz), (-sx, iy, iz), (-1, 0, 0), w_span=2 * iy, h_span=2 * iz)
  _push_quad((ix, sy, -iz), (-ix, sy, -iz), (-ix, sy, iz), (ix, sy, iz), (0, 1, 0), w_span=2 * ix, h_span=2 * iz)
  _push_quad((-ix, -sy, -iz), (ix, -sy, -iz), (ix, -sy, iz), (-ix, -sy, iz), (0, -1, 0), w_span=2 * ix, h_span=2 * iz)
  _push_quad((-ix, -iy, sz), (ix, -iy, sz), (ix, iy, sz), (-ix, iy, sz), (0, 0, 1), w_span=2 * ix, h_span=2 * iy)
  _push_quad((-ix, iy, -sz), (ix, iy, -sz), (ix, -iy, -sz), (-ix, -iy, -sz), (0, 0, -1), w_span=2 * ix, h_span=2 * iy)

  # 12 edge chamfers (45-deg normals) + 8 corner triangles
  s2 = 1.0 / math.sqrt(2.0)
  s3 = 1.0 / math.sqrt(3.0)
  # Edges parallel to Z (4)
  for ex, ey, qpts in (
      (1, -1, [(sx, -iy, -iz), (sx, -iy, iz), (ix, -sy, iz), (ix, -sy, -iz)]),
      (1, 1, [(ix, sy, -iz), (ix, sy, iz), (sx, iy, iz), (sx, iy, -iz)]),
      (-1, 1, [(-sx, iy, -iz), (-sx, iy, iz), (-ix, sy, iz), (-ix, sy, -iz)]),
      (-1, -1, [(-ix, -sy, -iz), (-ix, -sy, iz), (-sx, -iy, iz), (-sx, -iy, -iz)]),
  ):
    _push_quad(*qpts, (ex * s2, ey * s2, 0.0), w_span=b * 1.4, h_span=2 * iz)
  # Edges parallel to X (4)
  for ey, ez, qpts in (
      (-1, 1, [(-ix, -sy, iz), (ix, -sy, iz), (ix, -iy, sz), (-ix, -iy, sz)]),
      (1, 1, [(ix, sy, iz), (-ix, sy, iz), (-ix, iy, sz), (ix, iy, sz)]),
      (-1, -1, [(-ix, -iy, -sz), (ix, -iy, -sz), (ix, -sy, -iz), (-ix, -sy, -iz)]),
      (1, -1, [(ix, iy, -sz), (-ix, iy, -sz), (-ix, sy, -iz), (ix, sy, -iz)]),
  ):
    _push_quad(*qpts, (0.0, ey * s2, ez * s2), w_span=2 * ix, h_span=b * 1.4)
  # Edges parallel to Y (4)
  for ex, ez, qpts in (
      (1, 1, [(sx, -iy, iz), (sx, iy, iz), (ix, iy, sz), (ix, -iy, sz)]),
      (-1, 1, [(-sx, iy, iz), (-sx, -iy, iz), (-ix, -iy, sz), (-ix, iy, sz)]),
      (1, -1, [(ix, -iy, -sz), (ix, iy, -sz), (sx, iy, -iz), (sx, -iy, -iz)]),
      (-1, -1, [(-ix, iy, -sz), (-ix, -iy, -sz), (-sx, -iy, -iz), (-sx, iy, -iz)]),
  ):
    _push_quad(*qpts, (ex * s2, 0.0, ez * s2), w_span=2 * iy, h_span=b * 1.4)
  # 8 corner triangles
  for ex in (-1, 1):
    for ey in (-1, 1):
      for ez in (-1, 1):
        px = (ex * sx, ey * iy, ez * iz)
        py = (ex * ix, ey * sy, ez * iz)
        pz = (ex * ix, ey * iy, ez * sz)
        cn = (ex * s3, ey * s3, ez * s3)
        if ex * ey * ez > 0:
          _push_tri(px, py, pz, cn, cn, cn)
        else:
          _push_tri(px, pz, py, cn, cn, cn)

  return (
      np.asarray(verts, dtype=np.float32),
      np.asarray(norms, dtype=np.float32),
      np.asarray(uvs, dtype=np.float32),
      np.asarray(idx, dtype=np.uint16),
  )


def _build_cylinder_geometry(
    radius: float, half_len: float, segs: int = 24
) -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray]:
  """Build a Z-aligned cylinder with separate smooth side and flat cap normals."""
  verts, norms, uvs, idx = [], [], [], []
  ang = np.linspace(0.0, 2.0 * math.pi, segs, endpoint=False)
  ca, sa = np.cos(ang), np.sin(ang)

  # Side ring vertices (bottom + top)
  for i in range(segs):
    u = i / float(segs)
    verts.append((radius * ca[i], radius * sa[i], -half_len))
    norms.append((ca[i], sa[i], 0.0))
    uvs.append((u, 1.0))
    verts.append((radius * ca[i], radius * sa[i], half_len))
    norms.append((ca[i], sa[i], 0.0))
    uvs.append((u, 0.0))
  for i in range(segs):
    ni = (i + 1) % segs
    b0, t0 = 2 * i, 2 * i + 1
    b1, t1 = 2 * ni, 2 * ni + 1
    idx.extend([b0, b1, t1, b0, t1, t0])

  # Top cap (+Z)
  top_center = len(verts)
  verts.append((0.0, 0.0, half_len))
  norms.append((0.0, 0.0, 1.0))
  uvs.append((0.5, 0.5))
  top_ring = len(verts)
  for i in range(segs):
    verts.append((radius * ca[i], radius * sa[i], half_len))
    norms.append((0.0, 0.0, 1.0))
    uvs.append((0.5 + 0.5 * ca[i], 0.5 + 0.5 * sa[i]))
  for i in range(segs):
    ni = (i + 1) % segs
    idx.extend([top_center, top_ring + i, top_ring + ni])

  # Bottom cap (-Z)
  bot_center = len(verts)
  verts.append((0.0, 0.0, -half_len))
  norms.append((0.0, 0.0, -1.0))
  uvs.append((0.5, 0.5))
  bot_ring = len(verts)
  for i in range(segs):
    verts.append((radius * ca[i], radius * sa[i], -half_len))
    norms.append((0.0, 0.0, -1.0))
    uvs.append((0.5 + 0.5 * ca[i], 0.5 + 0.5 * sa[i]))
  for i in range(segs):
    ni = (i + 1) % segs
    idx.extend([bot_center, bot_ring + ni, bot_ring + i])

  return (
      np.asarray(verts, dtype=np.float32),
      np.asarray(norms, dtype=np.float32),
      np.asarray(uvs, dtype=np.float32),
      np.asarray(idx, dtype=np.uint16),
  )


def _build_ellipsoid_geometry(
    rx: float, ry: float, rz: float, stacks: int = 10, slices: int = 16
) -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray]:
  """Build a smooth ellipsoid mesh for croissants and spherical details."""
  verts, norms, uvs, idx = [], [], [], []
  for st in range(stacks + 1):
    phi = math.pi * st / float(stacks)
    sp, cp = math.sin(phi), math.cos(phi)
    for sl in range(slices + 1):
      theta = 2.0 * math.pi * sl / float(slices)
      st_h, ct_h = math.sin(theta), math.cos(theta)
      ux, uy, uz = sp * ct_h, sp * st_h, cp
      verts.append((rx * ux, ry * uy, rz * uz))
      nx, ny, nz = ux / max(1e-6, rx), uy / max(1e-6, ry), uz / max(1e-6, rz)
      nlen = math.sqrt(nx * nx + ny * ny + nz * nz)
      norms.append((nx / nlen, ny / nlen, nz / nlen))
      uvs.append((sl / float(slices), st / float(stacks)))
  stride = slices + 1
  for st in range(stacks):
    for sl in range(slices):
      a = st * stride + sl
      b = a + 1
      c = a + stride
      d = c + 1
      if st > 0:
        idx.extend([a, c, b])
      if st < stacks - 1:
        idx.extend([b, c, d])
  return (
      np.asarray(verts, dtype=np.float32),
      np.asarray(norms, dtype=np.float32),
      np.asarray(uvs, dtype=np.float32),
      np.asarray(idx, dtype=np.uint16),
  )


def _extract_mujoco_mesh(
    model: mujoco.MjModel, mid: int
) -> tuple[np.ndarray, np.ndarray, np.ndarray | None, np.ndarray]:
  """Extract deduplicated (verts, normals, uvs, indices) from a compiled MuJoCo mesh."""
  v_adr = int(model.mesh_vertadr[mid])
  n_adr = int(model.mesh_normaladr[mid])
  t_adr = int(model.mesh_texcoordadr[mid])
  t_num = int(model.mesh_texcoordnum[mid])
  f_adr = int(model.mesh_faceadr[mid])
  f_num = int(model.mesh_facenum[mid])

  faces_v = model.mesh_face[f_adr : f_adr + f_num]
  faces_n = model.mesh_facenormal[f_adr : f_adr + f_num]
  has_uv = t_num > 0
  faces_t = model.mesh_facetexcoord[f_adr : f_adr + f_num] if has_uv else None

  # Deduplicate by (vertex_id, quantized normal value, quantized uv value) so flat-exported
  # OBJ face corners sharing identical normals merge cleanly while sharp creases stay crisp.
  flat_v = faces_v.reshape(-1)
  raw_n = model.mesh_normal[n_adr + faces_n.reshape(-1)]
  q_n = np.rint(raw_n * 200.0).astype(np.int32)
  if has_uv and faces_t is not None:
    raw_t = model.mesh_texcoord[t_adr + faces_t.reshape(-1)]
    q_t = np.rint(raw_t * 2000.0).astype(np.int32)
    keys = np.column_stack([flat_v, q_n, q_t])
  else:
    keys = np.column_stack([flat_v, q_n])

  _, first_idx, inv = np.unique(keys, axis=0, return_index=True, return_inverse=True)
  verts = model.mesh_vert[v_adr + flat_v[first_idx]].astype(np.float32)
  norms = raw_n[first_idx].astype(np.float32)
  n_len = np.linalg.norm(norms, axis=1, keepdims=True)
  norms = np.where(n_len > 1e-8, norms / np.maximum(n_len, 1e-8), np.array([0.0, 0.0, 1.0], dtype=np.float32))

  uvs: np.ndarray | None = None
  if has_uv and faces_t is not None:
    uvs = model.mesh_texcoord[t_adr + faces_t.reshape(-1)[first_idx]].astype(np.float32).copy()

  idx_dtype = np.uint16 if len(verts) <= 65535 else np.uint32
  indices = inv.astype(idx_dtype)
  return verts, norms, uvs, indices


class GltfBuilder:
  """Minimal zero-dependency glTF 2.0 binary (.glb) packager."""

  def __init__(self) -> None:
    self.bin_data = bytearray()
    self.buffer_views: list[dict[str, Any]] = []
    self.accessors: list[dict[str, Any]] = []
    self.images: list[dict[str, Any]] = []
    self.textures: list[dict[str, Any]] = []
    self.samplers: list[dict[str, Any]] = [
        {'magFilter': 9729, 'minFilter': 9987, 'wrapS': 10497, 'wrapT': 10497}
    ]
    self.materials: list[dict[str, Any]] = []
    self.meshes: list[dict[str, Any]] = []
    self.nodes: list[dict[str, Any]] = []
    self.extensions_used: set[str] = set()
    self._tex_cache: dict[tuple[int, int, int, bytes], int] = {}
    self._mat_cache: dict[Any, int] = {}
    self._mesh_cache: dict[Any, int] = {}

  def _align4(self) -> None:
    rem = len(self.bin_data) & 3
    if rem:
      self.bin_data.extend(b'\x00' * (4 - rem))

  def add_buffer_view(self, raw: bytes, target: int | None = None) -> int:
    self._align4()
    offset = len(self.bin_data)
    self.bin_data.extend(raw)
    bv: dict[str, Any] = {'buffer': 0, 'byteOffset': offset, 'byteLength': len(raw)}
    if target is not None:
      bv['target'] = target
    idx = len(self.buffer_views)
    self.buffer_views.append(bv)
    return idx

  def add_accessor(
      self,
      arr: np.ndarray,
      comp_type: int,
      acc_type: str,
      target: int,
      include_minmax: bool = False,
  ) -> int:
    bv = self.add_buffer_view(arr.tobytes(), target=target)
    acc: dict[str, Any] = {
        'bufferView': bv,
        'componentType': comp_type,
        'count': int(arr.shape[0]),
        'type': acc_type,
    }
    if include_minmax and arr.size > 0:
      acc['min'] = [float(x) for x in arr.min(axis=0)]
      acc['max'] = [float(x) for x in arr.max(axis=0)]
    idx = len(self.accessors)
    self.accessors.append(acc)
    return idx

  def add_png_texture(self, img_u8: np.ndarray, max_dim: int = 384) -> int:
    small = _downsample_image(img_u8, max_dim=max_dim)
    png_bytes = _encode_png_bytes(small)
    key = (small.shape[0], small.shape[1], small.shape[2], png_bytes)
    if key in self._tex_cache:
      return self._tex_cache[key]
    bv = self.add_buffer_view(png_bytes)
    img_idx = len(self.images)
    self.images.append({'bufferView': bv, 'mimeType': 'image/png'})
    tex_idx = len(self.textures)
    self.textures.append({'sampler': 0, 'source': img_idx})
    self._tex_cache[key] = tex_idx
    return tex_idx

  def get_material_for_geom(self, model: mujoco.MjModel, gi: int) -> int:
    mid = int(model.geom_matid[gi])
    if mid >= 0:
      mname = mujoco.mj_id2name(model, mujoco.mjtObj.mjOBJ_MATERIAL, mid) or f'mat_{mid}'
      rgba = [float(x) for x in model.mat_rgba[mid]]
      met = float(model.mat_metallic[mid])
      rough = float(model.mat_roughness[mid])
      emiss = float(model.mat_emission[mid])
      rgb_tid = int(model.mat_texid[mid, int(mujoco.mjtTextureRole.mjTEXROLE_RGB)])
      orm_tid = int(model.mat_texid[mid, int(mujoco.mjtTextureRole.mjTEXROLE_ORM)])
      nrm_tid = int(model.mat_texid[mid, int(mujoco.mjtTextureRole.mjTEXROLE_NORMAL)])
      # MuJoCo default -1 means unspecified metallic/roughness
      if met < 0.0:
        met = 0.05
      if rough < 0.0:
        rough = 0.55
      # Deduplicate identical materials across A1/A2 models by value + texture content
      rgb_max = 1024 if ('control_panel' in mname or 'membrane' in mname or 'nameplate' in mname) else 512
      rgb_tex_idx = self._embed_mj_texture(model, rgb_tid, max_dim=rgb_max) if rgb_tid >= 0 else -1
      orm_tex_idx = self._embed_mj_texture(model, orm_tid, max_dim=512) if orm_tid >= 0 else -1
      nrm_tex_idx = self._embed_mj_texture(model, nrm_tid, max_dim=512) if nrm_tid >= 0 else -1
      # If an ORM texture is absent on a material flagged met=1/rough=1, keep realistic brushed steel
      if orm_tex_idx < 0 and met >= 0.99 and rough >= 0.99:
        met, rough = 0.88, 0.24
      key = (
          mname,
          round(rgba[0], 3), round(rgba[1], 3), round(rgba[2], 3), round(rgba[3], 3),
          round(met, 3), round(rough, 3), round(emiss, 3),
          rgb_tex_idx, orm_tex_idx, nrm_tex_idx,
      )
      if key in self._mat_cache:
        return self._mat_cache[key]
      pbr: dict[str, Any] = {
          'baseColorFactor': rgba,
          'metallicFactor': float(np.clip(met, 0.0, 1.0)),
          'roughnessFactor': float(np.clip(rough, 0.04, 1.0)),
      }
      if rgb_tex_idx >= 0:
        pbr['baseColorTexture'] = {'index': rgb_tex_idx}
      if orm_tex_idx >= 0:
        pbr['metallicRoughnessTexture'] = {'index': orm_tex_idx}
      mat: dict[str, Any] = {'name': mname, 'pbrMetallicRoughness': pbr}
      if nrm_tex_idx >= 0:
        mat['normalTexture'] = {'index': nrm_tex_idx, 'scale': 0.85}
      if orm_tex_idx >= 0:
        mat['occlusionTexture'] = {'index': orm_tex_idx}
      extensions: dict[str, Any] = {}
      if emiss > 1e-3:
        mat['emissiveFactor'] = [min(1.0, rgba[0]), min(1.0, rgba[1]), min(1.0, rgba[2])]
        strength = round(max(1.0, emiss * 2.2), 3)
        if strength > 1.0:
          extensions['KHR_materials_emissive_strength'] = {'emissiveStrength': strength}
          self.extensions_used.add('KHR_materials_emissive_strength')
      if 'subway' in mname or 'cframe_tile' in mname or 'chrome' in mname:
        extensions['KHR_materials_clearcoat'] = {
            'clearcoatFactor': 0.45 if 'chrome' not in mname else 0.35,
            'clearcoatRoughnessFactor': 0.12,
        }
        self.extensions_used.add('KHR_materials_clearcoat')
      if (
          ('cobot_body' in mname or 'cobot_cap' in mname or 'cobot_seal' in mname)
          and met < 0.05
          and rough > 0.45
      ):
        extensions['KHR_materials_sheen'] = {
            'sheenColorFactor': [0.98, 0.94, 0.86] if 'seal' not in mname else [0.58, 0.34, 0.24],
            'sheenRoughnessFactor': 0.68,
        }
        self.extensions_used.add('KHR_materials_sheen')
      if extensions:
        mat['extensions'] = extensions
      if rgba[3] < 0.98:
        mat['alphaMode'] = 'BLEND'
        mat['doubleSided'] = True
      idx = len(self.materials)
      self.materials.append(mat)
      self._mat_cache[key] = idx
      return idx

    rgba = [float(x) for x in model.geom_rgba[gi]]
    key = ('raw', round(rgba[0], 3), round(rgba[1], 3), round(rgba[2], 3), round(rgba[3], 3))
    if key in self._mat_cache:
      return self._mat_cache[key]
    mat = {
        'name': f'raw_{len(self.materials)}',
        'pbrMetallicRoughness': {
            'baseColorFactor': rgba,
            'metallicFactor': 0.12,
            'roughnessFactor': 0.45,
        },
    }
    if rgba[3] < 0.98:
      mat['alphaMode'] = 'BLEND'
    idx = len(self.materials)
    self.materials.append(mat)
    self._mat_cache[key] = idx
    return idx

  def _embed_mj_texture(self, model: mujoco.MjModel, tid: int, max_dim: int = 384) -> int:
    if tid < 0 or int(model.tex_type[tid]) != int(mujoco.mjtTexture.mjTEXTURE_2D):
      return -1
    adr = int(model.tex_adr[tid])
    w = int(model.tex_width[tid])
    h = int(model.tex_height[tid])
    c = int(model.tex_nchannel[tid])
    if c not in (3, 4):
      return -1
    img = model.tex_data[adr : adr + w * h * c].reshape(h, w, c)
    return self.add_png_texture(img, max_dim=max_dim)

  def add_mesh(
      self,
      name: str,
      verts: np.ndarray,
      norms: np.ndarray,
      uvs: np.ndarray | None,
      indices: np.ndarray,
      mat_idx: int,
      cache_key: Any | None = None,
  ) -> int:
    if cache_key is not None and cache_key in self._mesh_cache:
      return self._mesh_cache[cache_key]
    pos_acc = self.add_accessor(verts, COMP_FLOAT, 'VEC3', ARRAY_BUFFER, include_minmax=True)
    nrm_acc = self.add_accessor(norms, COMP_FLOAT, 'VEC3', ARRAY_BUFFER)
    attrs: dict[str, int] = {'POSITION': pos_acc, 'NORMAL': nrm_acc}
    if uvs is not None:
      attrs['TEXCOORD_0'] = self.add_accessor(uvs, COMP_FLOAT, 'VEC2', ARRAY_BUFFER)
    idx_comp = COMP_UNSIGNED_SHORT if indices.dtype == np.uint16 else COMP_UNSIGNED_INT
    idx_acc = self.add_accessor(indices, idx_comp, 'SCALAR', ELEMENT_ARRAY_BUFFER)
    mesh_idx = len(self.meshes)
    self.meshes.append({
        'name': name,
        'primitives': [{'attributes': attrs, 'indices': idx_acc, 'material': mat_idx}],
    })
    if cache_key is not None:
      self._mesh_cache[cache_key] = mesh_idx
    return mesh_idx

  def add_node(
      self,
      name: str,
      translation: list[float] | None = None,
      rotation: list[float] | None = None,
      mesh: int | None = None,
      children: list[int] | None = None,
  ) -> int:
    node: dict[str, Any] = {'name': name}
    if translation is not None:
      node['translation'] = translation
    if rotation is not None:
      node['rotation'] = rotation
    if mesh is not None:
      node['mesh'] = mesh
    if children:
      node['children'] = children
    idx = len(self.nodes)
    self.nodes.append(node)
    return idx

  def write_glb(self, path: pathlib.Path) -> None:
    self._align4()
    gltf: dict[str, Any] = {
        'asset': {'version': '2.0', 'generator': 'Kiji Gantry MuJoCo Three.js Exporter'},
        'scene': 0,
        'scenes': [{'name': 'kiji_gantry', 'nodes': [0]}],
        'nodes': self.nodes,
        'meshes': self.meshes,
        'materials': self.materials,
        'accessors': self.accessors,
        'bufferViews': self.buffer_views,
        'buffers': [{'byteLength': len(self.bin_data)}],
    }
    if self.textures:
      gltf['samplers'] = self.samplers
      gltf['images'] = self.images
      gltf['textures'] = self.textures
    if self.extensions_used:
      gltf['extensionsUsed'] = sorted(self.extensions_used)

    json_bytes = json.dumps(gltf, separators=(',', ':')).encode('utf-8')
    pad_j = (4 - (len(json_bytes) & 3)) & 3
    json_bytes += b' ' * pad_j

    total_len = 12 + 8 + len(json_bytes) + 8 + len(self.bin_data)
    if total_len > 8 * 1024 * 1024:
      raise RuntimeError(
          f'Portal GLB exceeded 8 MiB budget: {total_len / (1024 * 1024):.2f} MiB'
      )
    header = struct.pack('<III', GLTF_MAGIC, GLTF_VERSION, total_len)
    j_chunk = struct.pack('<II', len(json_bytes), CHUNK_JSON) + json_bytes
    b_chunk = struct.pack('<II', len(self.bin_data), CHUNK_BIN) + bytes(self.bin_data)
    path.write_bytes(header + j_chunk + b_chunk)


def _add_geom_node(
    builder: GltfBuilder,
    model: mujoco.MjModel,
    gi: int,
    model_tag: str,
) -> int | None:
  """Convert a single visual MuJoCo geom into a glTF node (in parent body local frame)."""
  gname = mujoco.mj_id2name(model, mujoco.mjtObj.mjOBJ_GEOM, gi) or f'geom_{gi}'
  gtype = int(model.geom_type[gi])
  size = model.geom_size[gi]
  pos = [float(x) for x in model.geom_pos[gi]]
  quat = _mj_quat_to_gltf(model.geom_quat[gi])
  mat_idx = builder.get_material_for_geom(model, gi)

  # Compute world-meter UV tiling when the MuJoCo material uses texuniform
  uv_scale: tuple[float, float] | None = None
  matid = int(model.geom_matid[gi])
  if matid >= 0 and int(model.mat_texuniform[matid]):
    uv_scale = (float(model.mat_texrepeat[matid, 0]), float(model.mat_texrepeat[matid, 1]))

  if gtype == mujoco.mjtGeom.mjGEOM_MESH:
    mid = int(model.geom_dataid[gi])
    cache_key = ('mesh', model_tag, mid, mat_idx)
    if cache_key in builder._mesh_cache:
      mesh_idx = builder._mesh_cache[cache_key]
    else:
      verts, norms, uvs, indices = _extract_mujoco_mesh(model, mid)
      mesh_idx = builder.add_mesh(gname, verts, norms, uvs, indices, mat_idx, cache_key=cache_key)
    return builder.add_node(gname, translation=pos, rotation=quat, mesh=mesh_idx)

  if gtype == mujoco.mjtGeom.mjGEOM_BOX:
    sx, sy, sz = float(size[0]), float(size[1]), float(size[2])
    cache_key = ('box', round(sx, 5), round(sy, 5), round(sz, 5), uv_scale, mat_idx)
    if cache_key in builder._mesh_cache:
      mesh_idx = builder._mesh_cache[cache_key]
    else:
      verts, norms, uvs, indices = _build_box_geometry(sx, sy, sz, uv_scale=uv_scale)
      mesh_idx = builder.add_mesh(gname, verts, norms, uvs, indices, mat_idx, cache_key=cache_key)
    return builder.add_node(gname, translation=pos, rotation=quat, mesh=mesh_idx)

  if gtype == mujoco.mjtGeom.mjGEOM_CYLINDER:
    rad, hlen = float(size[0]), float(size[1])
    segs = 48 if ('seal_ring' in gname or 'halo_led' in gname) else 24
    cache_key = ('cyl', round(rad, 5), round(hlen, 5), segs, mat_idx)
    if cache_key in builder._mesh_cache:
      mesh_idx = builder._mesh_cache[cache_key]
    else:
      verts, norms, uvs, indices = _build_cylinder_geometry(rad, hlen, segs=segs)
      mesh_idx = builder.add_mesh(gname, verts, norms, uvs, indices, mat_idx, cache_key=cache_key)
    return builder.add_node(gname, translation=pos, rotation=quat, mesh=mesh_idx)

  if gtype == mujoco.mjtGeom.mjGEOM_ELLIPSOID:
    rx, ry, rz = float(size[0]), float(size[1]), float(size[2])
    cache_key = ('ell', round(rx, 5), round(ry, 5), round(rz, 5), mat_idx)
    if cache_key in builder._mesh_cache:
      mesh_idx = builder._mesh_cache[cache_key]
    else:
      verts, norms, uvs, indices = _build_ellipsoid_geometry(rx, ry, rz)
      mesh_idx = builder.add_mesh(gname, verts, norms, uvs, indices, mat_idx, cache_key=cache_key)
    return builder.add_node(gname, translation=pos, rotation=quat, mesh=mesh_idx)

  if gtype == mujoco.mjtGeom.mjGEOM_SPHERE:
    r = float(size[0])
    cache_key = ('sph', round(r, 5), mat_idx)
    if cache_key in builder._mesh_cache:
      mesh_idx = builder._mesh_cache[cache_key]
    else:
      verts, norms, uvs, indices = _build_ellipsoid_geometry(r, r, r)
      mesh_idx = builder.add_mesh(gname, verts, norms, uvs, indices, mat_idx, cache_key=cache_key)
    return builder.add_node(gname, translation=pos, rotation=quat, mesh=mesh_idx)

  if gtype == mujoco.mjtGeom.mjGEOM_PLANE:
    # Finite architectural tiled floor plinth under the bakery workcell
    sx, sy, sz = 2.40, 1.55, 0.025
    verts, norms, uvs, indices = _build_box_geometry(sx, sy, sz, uv_scale=uv_scale)
    mesh_idx = builder.add_mesh(gname, verts, norms, uvs, indices, mat_idx)
    return builder.add_node(gname, translation=[0.22, -0.35, -sz], rotation=[0.0, 0.0, 0.0, 1.0], mesh=mesh_idx)

  return None


def _classify_phase(label: str, idx_so_far: int) -> tuple[str, str, str, str]:
  """Map an orchestrator phase label to (chapter_key, en_label, ja_label, station)."""
  if 'Baking Croissants' in label:
    return ('bake', 'Convection Bake (180°C)', 'コンベクション焼成', 'bake')
  if 'Prep -> Oven' in label:
    return ('transit_oven', 'Overhead Rail: Prep → Oven', '天井レール搬送：仕込み台 → オーブン', 'transit')
  if 'Oven -> Cooling Rack' in label:
    return ('transit_rack', 'Overhead Rail: Oven → Rack', '天井レール搬送：オーブン → 冷却ラック', 'transit')
  if label.startswith('Prep:'):
    return ('prep', 'Pick Tray from Prep Table', '仕込み台からトレイをピック', 'prep')
  if label.startswith('Cooling Rack:'):
    return ('rack_place', 'Place on Cooling Rack Slot #7', '冷却ラック7段目へ収納', 'rack')
  if label.startswith('Rack:') or label.startswith('Complete:'):
    return ('stow', 'Fold Flat Under Ceiling Rail', '天井レール下へフラット格納', 'stow')
  if label.startswith('Oven:'):
    if idx_so_far == 0:
      return ('oven_load', 'Load Tray onto Oven Rail #2', 'オーブン2段目へ搬入', 'oven')
    return ('oven_unload', 'Unload Baked Tray from Oven', '焼成トレイをオーブンから搬出', 'oven')
  return ('work', label, label, 'work')


def export_replay(out_dir: pathlib.Path, fps: int = 30) -> dict[str, Any]:
  """Run verified 500 Hz `full_bake_cycle` and write GLB + binary frames + JSON metadata."""
  out_dir.mkdir(parents=True, exist_ok=True)

  # 1. Build Option A1 (primary) and Option A2 (fallback) models for structural toggle
  cfg_a1 = gs.GantrySceneConfig(
      scene_mode='workcell',
      robot_model='fairino-fr10',
      cobot_finish='silicone_cream',
      gantry_finish='white',
      mount_mode='ceiling_rail',
      ceiling_enclosure='direct_ceiling',
  )
  cfg_a2 = gs.GantrySceneConfig(
      scene_mode='workcell',
      robot_model='fairino-fr10',
      cobot_finish='silicone_cream',
      gantry_finish='white',
      mount_mode='ceiling_rail',
      ceiling_enclosure='rear_cframe',
  )
  m_a2 = gs.build_gantry_workcell_spec(cfg_a2).compile()

  # 2. Run the real 500 Hz MuJoCo SimPlugin `full_bake_cycle` and verify receipts
  plugin = sp.SimPlugin()
  plugin._handle = _DummyHandle()
  plugin.scene_mode = 'workcell'
  plugin.robot_model = 'fairino-fr10'
  plugin.cobot_finish = 'silicone_cream'
  plugin.gantry_finish = 'white'
  plugin.ceiling_enclosure = 'direct_ceiling'
  plugin.robot_mode = 'bakery_orchestrator'

  spec = plugin.build_spec()
  model = spec.compile()
  data = mujoco.MjData(model)
  plugin.on_post_model(messages.PostModelEvent(model=model, data=data))
  plugin.on_run_bakery_task(user_messages.RunBakeryTaskEvent(task='full_bake_cycle', loop=False))

  dyn_body_ids = [
      mujoco.mj_name2id(model, mujoco.mjtObj.mjOBJ_BODY, bname) for bname in DYNAMIC_BODY_NAMES
  ]
  if any(bid < 0 for bid in dyn_body_ids):
    missing = [n for n, bid in zip(DYNAMIC_BODY_NAMES, dyn_body_ids) if bid < 0]
    raise RuntimeError(f'Missing dynamic bodies in compiled model: {missing}')

  dt = float(model.opt.timestep)
  sample_stride = max(1, int(round((1.0 / float(fps)) / dt)))
  actual_fps = 1.0 / (sample_stride * dt)
  total_steps = int(round((plugin._orch_total_s + 0.8) / dt))

  frames_list: list[np.ndarray] = []
  phase_events: list[tuple[float, str]] = []
  last_label = ''
  max_bad_contacts = 0
  oven_receipt_summary = ''

  for step_i in range(total_steps):
    plugin.on_pre_step(messages.PreStepEvent(model=model, data=data))
    mujoco.mj_step(model, data)
    plugin.on_post_step(messages.PostStepEvent(model=model, data=data))
    if not np.all(np.isfinite(data.qpos)):
      raise RuntimeError(f'Non-finite qpos at step {step_i}')
    bad = sp._count_arm_contacts(model, data)
    if bad > max_bad_contacts:
      max_bad_contacts = bad
    if plugin._orch_oven_verified and not oven_receipt_summary:
      oven_receipt_summary = plugin._last_receipt_summary

    if step_i % sample_stride == 0:
      t_now = step_i * dt
      if plugin._last_phase_label != last_label:
        last_label = plugin._last_phase_label
        phase_events.append((t_now, last_label))
      row = np.empty((len(dyn_body_ids), 7), dtype=np.float32)
      for k, bid in enumerate(dyn_body_ids):
        row[k, 0:3] = data.xpos[bid]
        q = data.xquat[bid]
        row[k, 3:7] = (q[1], q[2], q[3], q[0])  # glTF / Three.js (x, y, z, w)
      frames_list.append(row)

  if max_bad_contacts > 0 or not plugin._orch_oven_verified or not plugin._orch_rack_verified:
    raise RuntimeError(
        f'Physics verification failed before export: bad_contacts={max_bad_contacts}, '
        f'oven={plugin._orch_oven_verified}, rack={plugin._orch_rack_verified}, '
        f'receipt={plugin._last_receipt_summary}'
    )

  frames_arr = np.stack(frames_list, axis=0).astype(np.float32)  # [F, B, 7]
  duration_sec = float((frames_arr.shape[0] - 1) / actual_fps)

  # Build condensed chapter timeline for UI scrubber & bilingual captions
  raw_chapters: list[dict[str, Any]] = []
  seen_bake = False
  for i, (t_start, label) in enumerate(phase_events):
    t_end = phase_events[i + 1][0] if i + 1 < len(phase_events) else duration_sec
    if 'Baking Croissants' in label:
      seen_bake = True
    key, en, ja, station = _classify_phase(label, 1 if seen_bake else 0)
    if raw_chapters and raw_chapters[-1]['key'] == key:
      raw_chapters[-1]['endSec'] = round(t_end, 2)
    else:
      raw_chapters.append({
          'key': key,
          'station': station,
          'startSec': round(t_start, 2),
          'endSec': round(t_end, 2),
          'labelEn': en,
          'labelJa': ja,
      })

  # 3. Build self-contained glTF 2.0 binary (`gantry-scene.glb`)
  # Node 0 is `mujoco_world` rotating MuJoCo Z-up -> Three.js Y-up (-90 deg about X).
  builder = GltfBuilder()
  root_node_idx = builder.add_node(
      'mujoco_world',
      rotation=[-0.7071067811865475, 0.0, 0.0, 0.7071067811865476],
      children=[],
  )
  root_children: list[int] = []

  dyn_set = set(dyn_body_ids)
  static_children: list[int] = []
  a1_children: list[int] = []
  a2_children: list[int] = []

  # Static world & oven chassis geoms from Option A1 model
  for gi in range(model.ngeom):
    if int(model.geom_group[gi]) in (3, 4):
      continue
    bid = int(model.geom_bodyid[gi])
    if bid in dyn_set:
      continue
    gname = mujoco.mj_id2name(model, mujoco.mjtObj.mjOBJ_GEOM, gi) or f'geom_{gi}'
    # Skip opaque ceiling slab and floating ceiling light housings that occlude top-down orbit
    if (
        gname in ('ceiling_slab_vis', 'wall_rear_ceiling_trim')
        or gname.startswith('ceiling_bay_')
    ):
      continue
    n_idx = _add_geom_node(builder, model, gi, 'a1')
    if n_idx is None:
      continue
    # Transform static non-world body geoms (e.g. oven/mbco4_oven) into world frame
    if bid != 0:
      b_pos = model.body_pos[bid]
      b_quat = model.body_quat[bid]
      # Compose body world pose with geom local pose via mj_forward frame 0
      # (oven/mbco4_oven is fixed to world at OVEN_POS with identity quat)
      g_world_pos = np.zeros(3)
      mujoco.mju_rotVecQuat(g_world_pos, model.geom_pos[gi], b_quat)
      g_world_pos += b_pos
      g_world_quat = np.zeros(4)
      mujoco.mju_mulQuat(g_world_quat, b_quat, model.geom_quat[gi])
      builder.nodes[n_idx]['translation'] = [float(x) for x in g_world_pos]
      builder.nodes[n_idx]['rotation'] = _mj_quat_to_gltf(g_world_quat)

    if gname.startswith('direct_'):
      a1_children.append(n_idx)
    else:
      static_children.append(n_idx)

  # Option A2 Hidden Rear-Wall C-Frame geoms (toggleable in Three.js!)
  for gi in range(m_a2.ngeom):
    if int(m_a2.geom_group[gi]) in (3, 4):
      continue
    gname = mujoco.mj_id2name(m_a2, mujoco.mjtObj.mjOBJ_GEOM, gi) or ''
    if not gname.startswith('cframe_'):
      continue
    n_idx = _add_geom_node(builder, m_a2, gi, 'a2')
    if n_idx is not None:
      a2_children.append(n_idx)

  root_children.append(builder.add_node('static_bakery', children=static_children))
  root_children.append(builder.add_node('option_a1_mount', children=a1_children))
  root_children.append(builder.add_node('option_a2_mount', children=a2_children))

  # Dynamic body nodes directly under `mujoco_world`, initialized to frame 0 pose
  safe_body_names = [_safe_gltf_node_name(bname) for bname in DYNAMIC_BODY_NAMES]
  for k, (bname, safe_name, bid) in enumerate(zip(DYNAMIC_BODY_NAMES, safe_body_names, dyn_body_ids)):
    body_geom_nodes: list[int] = []
    for gi in range(model.ngeom):
      if int(model.geom_bodyid[gi]) != bid:
        continue
      if int(model.geom_group[gi]) in (3, 4):
        continue
      n_idx = _add_geom_node(builder, model, gi, 'a1')
      if n_idx is not None:
        body_geom_nodes.append(n_idx)
    f0 = frames_arr[0, k]
    b_node = builder.add_node(
        safe_name,
        translation=[float(f0[0]), float(f0[1]), float(f0[2])],
        rotation=[float(f0[3]), float(f0[4]), float(f0[5]), float(f0[6])],
        children=body_geom_nodes,
    )
    root_children.append(b_node)

  builder.nodes[root_node_idx]['children'] = root_children

  glb_path = out_dir / 'gantry-scene.glb'
  frames_path = out_dir / 'gantry-frames.bin'
  meta_path = out_dir / 'gantry-replay.json'

  builder.write_glb(glb_path)
  frames_path.write_bytes(frames_arr.tobytes())

  # Camera presets in Three.js Y-up world coordinates: (x_mj, z_mj, -y_mj)
  meta = {
      'version': 1,
      'sceneFile': 'gantry-scene.glb',
      'framesFile': 'gantry-frames.bin',
      'fps': round(actual_fps, 3),
      'frameCount': int(frames_arr.shape[0]),
      'durationSec': round(duration_sec, 3),
      'bodies': safe_body_names,
      'chapters': raw_chapters,
      'heroTimeSec': round(
          next((c['startSec'] + 2.8 for c in raw_chapters if c['key'] == 'oven_load'), 15.35),
          2,
      ),
      'cameraPresets': {
          'overview': {'pos': [-2.15, 2.02, 4.55], 'target': [0.32, 1.48, -0.05]},
          'oven': {'pos': [0.52, 1.62, 2.38], 'target': [0.46, 1.24, -0.02]},
          'rack': {'pos': [2.65, 1.72, 2.55], 'target': [1.35, 1.28, -0.02]},
          'overhead': {'pos': [0.35, 3.95, 2.85], 'target': [0.35, 1.15, -0.05]},
      },
      'metrics': {
          'unexpectedContacts': int(max_bad_contacts),
          'ovenReceipt': oven_receipt_summary,
          'rackReceipt': plugin._last_receipt_summary,
      },
  }
  meta_path.write_text(json.dumps(meta, indent=2) + '\n', encoding='utf-8')

  print(
      f'Exported Kiji Gantry Three.js replay to {out_dir}:\n'
      f'  gantry-scene.glb:   {glb_path.stat().st_size / (1024 * 1024):.2f} MB '
      f'({len(builder.meshes)} meshes, {len(builder.materials)} mats, {len(builder.textures)} textures)\n'
      f'  gantry-frames.bin:  {frames_path.stat().st_size / 1024:.1f} KB '
      f'({frames_arr.shape[0]} frames x {frames_arr.shape[1]} bodies @ {actual_fps:.1f} Hz, {duration_sec:.1f} s)\n'
      f'  gantry-replay.json: {meta_path.stat().st_size / 1024:.1f} KB '
      f'({len(raw_chapters)} chapters)\n'
      f'  verified: contacts={max_bad_contacts} | {oven_receipt_summary} | {plugin._last_receipt_summary}'
  )
  return meta


def export_portal_glb(glb_path: pathlib.Path) -> pathlib.Path:
  """Export ONLY the standalone Portal visual GLB (Option A1 + A2 + dynamic nodes)."""
  cfg_a1 = gs.GantrySceneConfig(
      scene_mode='workcell',
      robot_model='fairino-fr10',
      ceiling_enclosure='direct_ceiling',
      pastry_load=True,
  )
  cfg_a2 = gs.GantrySceneConfig(
      scene_mode='workcell',
      robot_model='fairino-fr10',
      ceiling_enclosure='rear_cframe',
      pastry_load=True,
  )
  model = gs.build_gantry_workcell_spec(cfg_a1).compile()
  m_a2 = gs.build_gantry_workcell_spec(cfg_a2).compile()
  data = mujoco.MjData(model)
  mujoco.mj_forward(model, data)

  dyn_body_ids = [
      mujoco.mj_name2id(model, mujoco.mjtObj.mjOBJ_BODY, bname)
      for bname in DYNAMIC_BODY_NAMES
  ]
  builder = GltfBuilder()
  root_node_idx = builder.add_node(
      'mujoco_world',
      rotation=[-0.7071067811865475, 0.0, 0.0, 0.7071067811865476],
      children=[],
  )
  root_children: list[int] = []
  dyn_set = set(dyn_body_ids)
  static_children: list[int] = []
  a1_children: list[int] = []
  a2_children: list[int] = []

  for gi in range(model.ngeom):
    if int(model.geom_group[gi]) in (3, 4):
      continue
    bid = int(model.geom_bodyid[gi])
    if bid in dyn_set:
      continue
    gname = mujoco.mj_id2name(model, mujoco.mjtObj.mjOBJ_GEOM, gi) or f'geom_{gi}'
    if gname in ('ceiling_slab_vis', 'wall_rear_ceiling_trim') or gname.startswith('ceiling_bay_'):
      continue
    n_idx = _add_geom_node(builder, model, gi, 'a1')
    if n_idx is None:
      continue
    if bid != 0:
      b_pos = model.body_pos[bid]
      b_quat = model.body_quat[bid]
      g_world_pos = np.zeros(3)
      mujoco.mju_rotVecQuat(g_world_pos, model.geom_pos[gi], b_quat)
      g_world_pos += b_pos
      g_world_quat = np.zeros(4)
      mujoco.mju_mulQuat(g_world_quat, b_quat, model.geom_quat[gi])
      builder.nodes[n_idx]['translation'] = [float(x) for x in g_world_pos]
      builder.nodes[n_idx]['rotation'] = _mj_quat_to_gltf(g_world_quat)
    if gname.startswith('direct_'):
      a1_children.append(n_idx)
    else:
      static_children.append(n_idx)

  for gi in range(m_a2.ngeom):
    if int(m_a2.geom_group[gi]) in (3, 4):
      continue
    gname = mujoco.mj_id2name(m_a2, mujoco.mjtObj.mjOBJ_GEOM, gi) or ''
    if not gname.startswith('cframe_'):
      continue
    n_idx = _add_geom_node(builder, m_a2, gi, 'a2')
    if n_idx is not None:
      a2_children.append(n_idx)

  root_children.append(builder.add_node('static_bakery', children=static_children))
  root_children.append(builder.add_node('option_a1_mount', children=a1_children))
  root_children.append(builder.add_node('option_a2_mount', children=a2_children))

  for bname, bid in zip(DYNAMIC_BODY_NAMES, dyn_body_ids):
    body_geom_nodes: list[int] = []
    for gi in range(model.ngeom):
      if int(model.geom_bodyid[gi]) != bid or int(model.geom_group[gi]) in (3, 4):
        continue
      n_idx = _add_geom_node(builder, model, gi, 'a1')
      if n_idx is not None:
        body_geom_nodes.append(n_idx)
    b_node = builder.add_node(
        _safe_gltf_node_name(bname),
        translation=[float(x) for x in data.xpos[bid]],
        rotation=_mj_quat_to_gltf(data.xquat[bid]),
        children=body_geom_nodes,
    )
    root_children.append(b_node)

  builder.nodes[root_node_idx]['children'] = root_children
  glb_path.parent.mkdir(parents=True, exist_ok=True)
  builder.write_glb(glb_path)
  print(
      f'Exported Portal GLB: {glb_path} ({glb_path.stat().st_size / (1024 * 1024):.2f} MiB, '
      f'{len(builder.meshes)} meshes, {len(builder.materials)} mats, {len(builder.textures)} textures, '
      f'ext={sorted(builder.extensions_used)})'
  )
  return glb_path


def main() -> int:
  parser = argparse.ArgumentParser(description='Export Kiji Gantry Three.js 3D replay bundle.')
  parser.add_argument(
      '--out-dir',
      help='Directory where gantry-scene.glb, gantry-frames.bin, and gantry-replay.json are written.',
  )
  parser.add_argument(
      '--portal-glb',
      help='Export ONLY the standalone Portal visual GLB to this path (no studio runtime needed).',
  )
  parser.add_argument('--fps', type=int, default=30, help='Trajectory sample rate in Hz (default 30).')
  args = parser.parse_args()
  if args.portal_glb:
    export_portal_glb(pathlib.Path(args.portal_glb).resolve())
    return 0
  if not args.out_dir:
    parser.error('Provide either --portal-glb or --out-dir')
  export_replay(pathlib.Path(args.out_dir).resolve(), fps=args.fps)
  return 0


if __name__ == '__main__':
  raise SystemExit(main())
