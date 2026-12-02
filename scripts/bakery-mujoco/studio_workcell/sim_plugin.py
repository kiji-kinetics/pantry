"""Simulation-side MuJoCo Studio plugin for the Filament PBR Bakery Workcell.

Builds an open-sided Omniverse-style bakery workcell in Python using MjSpec:
- Open 3-side inspection layout keeping only the iconic rear subway-tile wall
- Compact retail ceiling rail (2.65 m standard retail ceiling, 2.66 m portal
  frame under 2.80 m slab, or 2.96 m shallow ceiling pocket with 2.38 m drop)
- Ultra-compact flat-folding dual-X motorized scissor Z-lift (9 cm collapsed,
  0.48 m open / 0.70 m pocket drop) on each cobot carriage so every cobot
  adjusts working height independently and folds flat above head height
- Multiple real cobot models (UR5e, FANUC CRX-10iA/L, FAIRINO FR10, DOBOT CR10)
  with Filament PBR finishes (Matte White, Brushed Steel, Anodized Black Metal,
  Factory Default) in both 3-Finish Lineup and Active 8-DOF Workcell modes

Offline Studio preview only (Plan 42B keeps production controllers in Rust).
"""

from __future__ import annotations

import dataclasses
import math
import os
import pathlib
import struct
import tempfile
import zlib

import bakery_orchestrator as bo
import messages as user_messages
import mujoco
from mujoco.studio import messages
from mujoco.studio import plugin
import numpy as np

WORKSPACE_DIR = pathlib.Path(os.path.abspath(__file__)).parent
REPO_ROOT = WORKSPACE_DIR.parents[2]
OVEN_DIR = REPO_ROOT / 'assets/bakery-mujoco/maruzen-mbco-4me'
OVEN_MODEL_XML = OVEN_DIR / 'model.xml'
TRAY_MODEL_XML = OVEN_DIR / 'tray_model.xml'
OVEN_VISUAL_ASSETS_XML = OVEN_DIR / 'visual_assets.xml'
ROBOTS_DIR = REPO_ROOT / 'assets/bakery-robots'
GRIPPER_XML = REPO_ROOT / 'assets/bakery-mujoco/fr10-workcell/gripper.xml'
UR5E_GRIPPER_XML = ROBOTS_DIR / 'universal-robots-ur5e/tooling/gripper.xml'
SCENE_XML = WORKSPACE_DIR / 'scene.xml'

# Workcell layout coordinates (meters, Z-up, oven front faces -Y).
OVEN_POS = (0.58, 0.16, 0.85)
OVEN_RAIL2_WORLD = (OVEN_POS[0] - 0.09, OVEN_POS[1] - 0.14, OVEN_POS[2] + 0.2655)
PREP_TABLE_POS = (-0.88, -0.22, 0.0)
PREP_CRADLE_TOP_Z = 0.925  # 75 mm stainless tray staging cradle on 0.85 m prep table (clears 40 mm adapter!)
PREP_TRAY_WORLD = (-0.64, -0.26, PREP_CRADLE_TOP_Z + 0.0005)
ARM_BASE_POS = (-0.08, -0.78, 0.78)
COOLING_RACK_POS = (1.56, 0.14, 0.0)
COOLING_SLOT7_TOP_Z = 0.24 + 7 * 0.145 + 0.004  # 1.259 m top surface of Slot #7 collision ledges
COOLING_SLOT7_WORLD = (COOLING_RACK_POS[0], 0.02, COOLING_SLOT7_TOP_Z + 0.0005)

# Ceiling gantry structural extents along X and compact retail flat-scissor Z-lift specs
GANTRY_X_MIN = -1.62
GANTRY_X_MAX = 2.12
RAIL_TRAVEL_RANGE = (-1.15, 1.82)
SCISSOR_COLLAPSED_H = 0.090  # Collapsed dual-X scissor stack height (9.0 cm!)
LIFT_MAX_OPEN_M = 0.48  # Compact 2.65 m retail open rail: 0.00..0.48 m scissor drop
LIFT_MAX_POCKET_M = 0.70  # Shallow 2.96 m retail ceiling pocket: 0.00..0.70 m scissor drop
LIFT_STAGE_STROKE = LIFT_MAX_OPEN_M  # Legacy alias
LIFT_MAX_M = LIFT_MAX_OPEN_M
LIFT_MAX_VEL = 0.34  # Smooth vertical scissor lift speed (m/s)
DROP_CEILING_Z = 2.38  # Shallow retail drop ceiling plane (m)
SLAB_Z = 2.96  # Standard Tokyo 1F RC structural slab height for shallow pocket (m)
POCKET_RAIL_Z = 2.73  # Stowed cobot flange Z inside the 58 cm shallow ceiling void (m)
SLOT_HALF_Y = 0.41  # Half-width of continuous full-length ceiling slot (0.82 m wide)
DOOR_OPEN_RAD = math.radians(84.0)  # Hinged flush ceiling door open angle
BAY_X_RANGES = (
    (-1.62, -0.10),  # Bay 0: Left / Prep station
    (-0.10, 1.10),   # Bay 1: Mid / Oven station
    (1.10, 2.12),    # Bay 2: Right / Cooling Rack station
)

STATION_RAIL_X = {
    'prep': -0.46,  # PREP_TRAY_WORLD[0] (-0.64) + 0.18 m zero-deadzone lateral offset
    'oven': 0.67,   # OVEN_RAIL2_WORLD[0] (+0.49) + 0.18 m zero-deadzone lateral offset
    'rack': 1.74,   # COOLING_SLOT7_WORLD[0] (+1.56) + 0.18 m zero-deadzone lateral offset
}
LINEUP_STATIONS = (
    ('white', -0.96, 'Matte White'),
    ('steel', 0.56, 'Brushed Steel'),
    ('anodized_black', 1.64, 'Anodized Black'),
)
MIXED_FLEET_SLUGS = (
    'universal-robots-ur5e',
    'fanuc-crx10ial',
    'fairino-fr10',
)

ARM_SERVO_SPECS = (
    (620.0, 62.0, 220.0),
    (680.0, 72.0, 260.0),
    (480.0, 54.0, 180.0),
    (220.0, 26.0, 80.0),
    (170.0, 20.0, 60.0),
    (130.0, 16.0, 45.0),
)
RAIL_SERVO_KP = 4500.0
RAIL_SERVO_KV = 440.0
RAIL_SERVO_FMAX = 1500.0
LIFT_SERVO_KP = 12000.0
LIFT_SERVO_KV = 920.0
LIFT_SERVO_FMAX = 3200.0


@dataclasses.dataclass(frozen=True)
class RobotDef:
  slug: str
  label: str
  xml: pathlib.Path
  joints: tuple[str, ...]
  bodies: tuple[str, ...]
  base_body: str
  shoulder_body: str
  flange_body: str
  flange_pos: tuple[float, float, float]
  gripper_xml: pathlib.Path
  adjacent_excludes: tuple[tuple[str, str], ...]
  inv_seeds_deg: tuple[tuple[float, ...], ...]
  stow_deg: tuple[float, ...]  # Compact flat ceiling-stow joint pose (open rail)
  slot_stow_deg: tuple[float, ...]  # Narrow parallel-to-rail fold for recessed ceiling slot
  work_flange_z_m: float  # Preferred working flange Z height when deployed
  ped_seeds_deg: tuple[tuple[float, ...], ...]
  home_ped_deg: tuple[float, ...]


ROBOT_DEFS: dict[str, RobotDef] = {
    'fairino-fr10': RobotDef(
        slug='fairino-fr10',
        label='FAIRINO FR10',
        xml=ROBOTS_DIR / 'fairino-fr10/robot.xml',
        joints=tuple(f'fairino-fr10__j{i}' for i in range(1, 7)),
        bodies=(
            'fairino-fr10__shoulder_link',
            'fairino-fr10__upperarm_link',
            'fairino-fr10__forearm_link',
            'fairino-fr10__wrist1_link',
            'fairino-fr10__wrist2_link',
            'fairino-fr10__wrist3_link',
        ),
        base_body='fairino-fr10__base_link',
        shoulder_body='fairino-fr10__shoulder_link',
        flange_body='fairino-fr10__wrist3_link',
        flange_pos=(0.0, 0.0, 0.106),
        gripper_xml=GRIPPER_XML,
        adjacent_excludes=(),
        inv_seeds_deg=(
            (-70.0, -65.0, -102.0, -15.0, 70.0, 90.0),
            (-55.0, -50.0, -108.0, -25.0, 55.0, 90.0),
            (-78.0, -76.0, -96.0, -8.0, 78.0, 90.0),
        ),
        # Compact overhead ceiling stow aligned with working J1 branch (min Z ~ 2.00 m)
        stow_deg=(-58.0, -8.0, -148.0, -25.0, 58.0, 90.0),
        # Narrow parallel-to-rail flat fold (relZ [-0.335, +0.100], fits 2.65m retail & 2.38m pocket doors!)
        slot_stow_deg=(-28.0, -8.0, 155.0, 40.0, -40.0, 130.0),
        work_flange_z_m=2.08,
        ped_seeds_deg=(
            (22.0, -78.0, 96.0, -108.0, -90.0, -68.0),
            (68.0, -68.0, 82.0, -104.0, -90.0, -20.0),
            (125.0, -72.0, 96.0, -114.0, -90.0, 35.0),
        ),
        home_ped_deg=(12.0, -76.0, 98.0, -112.0, -90.0, 0.0),
    ),
    'fanuc-crx10ial': RobotDef(
        slug='fanuc-crx10ial',
        label='FANUC CRX-10iA/L',
        xml=ROBOTS_DIR / 'fanuc-crx10ial/robot.xml',
        joints=tuple(f'fanuc-crx10ial__J{i}' for i in range(1, 7)),
        bodies=tuple(f'fanuc-crx10ial__J{i}_link' for i in range(1, 7)),
        base_body='fanuc-crx10ial__base_link',
        shoulder_body='fanuc-crx10ial__J1_link',
        flange_body='fanuc-crx10ial__fanuc_flange',
        flange_pos=(0.0, 0.0, 0.0),
        gripper_xml=GRIPPER_XML,
        adjacent_excludes=(
            ('fanuc-crx10ial__base_link', 'fanuc-crx10ial__J1_link'),
            ('fanuc-crx10ial__J1_link', 'fanuc-crx10ial__J2_link'),
            ('fanuc-crx10ial__J2_link', 'fanuc-crx10ial__J3_link'),
            ('fanuc-crx10ial__J3_link', 'fanuc-crx10ial__J4_link'),
            ('fanuc-crx10ial__J4_link', 'fanuc-crx10ial__J5_link'),
            ('fanuc-crx10ial__J5_link', 'fanuc-crx10ial__J6_link'),
        ),
        inv_seeds_deg=(
            (-85.0, -30.0, -30.0, 45.0, -15.0, 135.0),
            (-90.0, -40.0, -25.0, 45.0, -15.0, 135.0),
            (-75.0, -20.0, -40.0, 35.0, -20.0, 145.0),
        ),
        # Compact overhead ready pose on continuous zero-contact J3 branch (+88 -> +20 -> -35)
        stow_deg=(-85.0, -72.0, 20.0, 45.0, -15.0, 135.0),
        # Continuous zero-contact flat fold (relZ [-0.325, +0.068], relY [-0.095, +0.337], fits 2.65m & 2.38m!)
        slot_stow_deg=(0.0, -92.0, 88.0, 90.0, -150.0, 135.0),
        work_flange_z_m=2.08,
        ped_seeds_deg=(
            (65.0, 15.0, -15.0, 0.0, 0.0, 0.0),
            (110.0, 25.0, -25.0, 0.0, 0.0, 0.0),
            (30.0, 10.0, -10.0, 0.0, 0.0, 0.0),
        ),
        home_ped_deg=(75.0, 10.0, -15.0, 0.0, 5.0, 0.0),
    ),
    'universal-robots-ur5e': RobotDef(
        slug='universal-robots-ur5e',
        label='Universal Robots UR5e',
        xml=ROBOTS_DIR / 'universal-robots-ur5e/robot.xml',
        joints=(
            'universal-robots-ur5e__shoulder_pan_joint',
            'universal-robots-ur5e__shoulder_lift_joint',
            'universal-robots-ur5e__elbow_joint',
            'universal-robots-ur5e__wrist_1_joint',
            'universal-robots-ur5e__wrist_2_joint',
            'universal-robots-ur5e__wrist_3_joint',
        ),
        bodies=(
            'universal-robots-ur5e__shoulder_link',
            'universal-robots-ur5e__upper_arm_link',
            'universal-robots-ur5e__forearm_link',
            'universal-robots-ur5e__wrist_1_link',
            'universal-robots-ur5e__wrist_2_link',
            'universal-robots-ur5e__wrist_3_link',
        ),
        base_body='universal-robots-ur5e__base_link_inertia',
        shoulder_body='universal-robots-ur5e__shoulder_link',
        flange_body='universal-robots-ur5e__tool0',
        flange_pos=(0.0, 0.0, 0.0),
        gripper_xml=UR5E_GRIPPER_XML,
        adjacent_excludes=(
            ('universal-robots-ur5e__shoulder_link', 'universal-robots-ur5e__upper_arm_link'),
            ('universal-robots-ur5e__upper_arm_link', 'universal-robots-ur5e__forearm_link'),
            ('universal-robots-ur5e__forearm_link', 'universal-robots-ur5e__wrist_1_link'),
            ('universal-robots-ur5e__wrist_1_link', 'universal-robots-ur5e__wrist_2_link'),
            ('universal-robots-ur5e__wrist_2_link', 'universal-robots-ur5e__wrist_3_link'),
        ),
        inv_seeds_deg=(
            (110.0, -68.0, -92.0, -20.0, 70.0, 90.0),
            (95.0, -52.0, -104.0, -24.0, 85.0, 90.0),
            (-70.0, -112.0, 92.0, -160.0, -70.0, -90.0),
        ),
        # Compact overhead ceiling stow aligned with working J1 branch (min Z ~ 2.14 m)
        stow_deg=(110.0, -25.0, -148.0, -25.0, 70.0, 90.0),
        # Narrow parallel-to-rail flat fold (relZ [-0.325, +0.060], fits 2.65m retail & 2.38m pocket doors!)
        slot_stow_deg=(125.0, -14.0, 152.0, 65.0, 0.0, 90.0),
        work_flange_z_m=2.02,
        ped_seeds_deg=(
            (-150.0, -78.0, 96.0, -108.0, -90.0, -68.0),
            (-110.0, -68.0, 82.0, -104.0, -90.0, -20.0),
            (40.0, -78.0, 96.0, -108.0, -90.0, -68.0),
        ),
        home_ped_deg=(-155.0, -76.0, 98.0, -112.0, -90.0, 0.0),
    ),
    'dobot-cr10': RobotDef(
        slug='dobot-cr10',
        label='DOBOT CR10',
        xml=ROBOTS_DIR / 'dobot-cr10/robot.xml',
        joints=tuple(f'dobot-cr10__joint{i}' for i in range(1, 7)),
        bodies=tuple(f'dobot-cr10__Link{i}' for i in range(1, 7)),
        base_body='dobot-cr10__base_link',
        shoulder_body='dobot-cr10__Link1',
        flange_body='dobot-cr10__flange',
        flange_pos=(0.0, 0.0, 0.0),
        gripper_xml=GRIPPER_XML,
        adjacent_excludes=(),
        inv_seeds_deg=(
            (-30.0, 50.0, -108.0, 55.0, 30.0, 90.0),
            (-55.0, 42.0, -115.0, 72.0, 55.0, 90.0),
            (15.0, -20.0, -100.0, 30.0, 75.0, 90.0),
        ),
        # Compact overhead ceiling stow aligned with working J1/J2 branch (min Z ~ 2.07 m)
        stow_deg=(-45.0, 65.0, -145.0, 0.0, 0.0, 90.0),
        # Narrow parallel-to-rail flat fold (8mm collision-safe margin, fits 2.65m retail & shallow pocket!)
        slot_stow_deg=(-148.0, -77.0, -156.0, 135.0, -30.0, 0.0),
        work_flange_z_m=2.08,
        ped_seeds_deg=(
            (110.0, 20.0, 95.0, -25.0, -90.0, 0.0),
            (150.0, 15.0, 85.0, -15.0, -90.0, 0.0),
            (60.0, 25.0, 90.0, -25.0, -90.0, 0.0),
        ),
        home_ped_deg=(100.0, 15.0, 95.0, -20.0, -90.0, 0.0),
    ),
}

# Curated Filament PBR finish palettes: role -> (rgba, metallic, roughness)
FINISH_PALETTES: dict[str, dict[str, tuple[tuple[float, float, float, float], float, float]]] = {
    'white': {
        'body': ((0.95, 0.95, 0.94, 1.0), 0.04, 0.25),
        'cap': ((0.89, 0.90, 0.91, 1.0), 0.16, 0.22),
        'joint': ((0.76, 0.78, 0.81, 1.0), 0.84, 0.26),
        'trim': ((0.18, 0.19, 0.21, 1.0), 0.10, 0.56),
        'accent': ((0.82, 0.84, 0.86, 1.0), 0.65, 0.24),
        'gripper_body': ((0.90, 0.91, 0.92, 1.0), 0.18, 0.26),
        'gripper_fork': ((0.82, 0.84, 0.87, 1.0), 0.88, 0.22),
    },
    'steel': {
        'body': ((0.72, 0.75, 0.80, 1.0), 0.95, 0.22),
        'cap': ((0.85, 0.88, 0.92, 1.0), 0.96, 0.14),
        'joint': ((0.44, 0.47, 0.52, 1.0), 0.90, 0.28),
        'trim': ((0.12, 0.13, 0.15, 1.0), 0.15, 0.52),
        'accent': ((0.66, 0.70, 0.75, 1.0), 0.92, 0.18),
        'gripper_body': ((0.56, 0.60, 0.65, 1.0), 0.90, 0.26),
        'gripper_fork': ((0.84, 0.86, 0.90, 1.0), 0.95, 0.16),
    },
    'anodized_black': {
        'body': ((0.10, 0.11, 0.13, 1.0), 0.82, 0.26),
        'cap': ((0.20, 0.21, 0.24, 1.0), 0.86, 0.20),
        'joint': ((0.15, 0.16, 0.19, 1.0), 0.88, 0.22),
        'trim': ((0.04, 0.04, 0.05, 1.0), 0.10, 0.55),
        'accent': ((0.44, 0.41, 0.36, 1.0), 0.85, 0.24),
        'gripper_body': ((0.12, 0.13, 0.15, 1.0), 0.80, 0.28),
        'gripper_fork': ((0.76, 0.78, 0.81, 1.0), 0.90, 0.22),
    },
    'factory': {
        'body': ((0.91, 0.92, 0.94, 1.0), 0.22, 0.24),
        'cap': ((0.42, 0.63, 0.78, 1.0), 0.10, 0.30),
        'joint': ((0.25, 0.27, 0.31, 1.0), 0.65, 0.28),
        'trim': ((0.08, 0.09, 0.10, 1.0), 0.10, 0.56),
        'accent': ((0.82, 0.16, 0.14, 1.0), 0.15, 0.30),
        'gripper_body': ((0.14, 0.38, 0.42, 1.0), 0.35, 0.30),
        'gripper_fork': ((0.76, 0.79, 0.81, 1.0), 0.86, 0.24),
    },
}


def _write_rgb_png(path: pathlib.Path, rgb: np.ndarray) -> None:
  """Write an 8-bit RGB PNG using stdlib zlib (zero PIL dependency)."""
  h, w, _ = rgb.shape
  u8 = np.clip(np.rint(np.clip(rgb, 0.0, 1.0) * 255.0), 0, 255).astype(np.uint8)
  raw = b''.join(b'\x00' + u8[y].tobytes() for y in range(h))

  def chunk(tag: bytes, payload: bytes) -> bytes:
    return (
        struct.pack('>I', len(payload))
        + tag
        + payload
        + struct.pack('>I', zlib.crc32(tag + payload) & 0xFFFFFFFF)
    )

  ihdr = struct.pack('>IIBBBBB', w, h, 8, 2, 0, 0, 0)
  path.write_bytes(
      b'\x89PNG\r\n\x1a\n'
      + chunk(b'IHDR', ihdr)
      + chunk(b'IDAT', zlib.compress(raw, 6))
      + chunk(b'IEND', b'')
  )


def _ensure_procedural_textures() -> dict[str, pathlib.Path]:
  """Generate cached architectural cubemap IBL and PBR surface PNGs in TMPDIR."""
  tex_dir = pathlib.Path(tempfile.gettempdir()) / 'seams_pantry_studio_workcell_tex_v2'
  tex_dir.mkdir(parents=True, exist_ok=True)
  paths = {
      'ibl': tex_dir / 'bakery_ibl_cube.png',
      'floor': tex_dir / 'bakery_floor_tiles.png',
      'subway': tex_dir / 'bakery_wall_subway.png',
      'tape': tex_dir / 'zone_tape_hazard.png',
  }

  if not paths['ibl'].is_file():
    n = 128
    u = np.linspace(-1.0, 1.0, n, dtype=np.float32)
    v = np.linspace(-1.0, 1.0, n, dtype=np.float32)
    uu, vv = np.meshgrid(u, v)

    def make_wall(base_top, base_bot, softbox_rect=None, softbox_col=None):
      t = np.clip(0.5 - 0.5 * vv, 0.0, 1.0)[..., None]
      img = base_bot * (1.0 - t) + base_top * t
      if softbox_rect is not None and softbox_col is not None:
        u0, u1, v0, v1 = softbox_rect
        du = np.maximum(0.0, np.maximum(u0 - uu, uu - u1))
        dv = np.maximum(0.0, np.maximum(v0 - vv, vv - v1))
        mask = np.exp(-((du * 12.0) ** 2 + (dv * 12.0) ** 2))[..., None]
        img = np.clip(img * (1.0 - 0.85 * mask) + softbox_col * mask, 0.0, 1.0)
      return img

    face_r = make_wall(
        np.array([0.52, 0.50, 0.48], dtype=np.float32),
        np.array([0.22, 0.23, 0.25], dtype=np.float32),
        (-0.55, 0.55, -0.55, -0.05),
        np.array([1.0, 0.94, 0.84], dtype=np.float32),
    )
    face_l = make_wall(
        np.array([0.58, 0.64, 0.72], dtype=np.float32),
        np.array([0.24, 0.26, 0.30], dtype=np.float32),
        (-0.68, 0.68, -0.62, 0.12),
        np.array([0.92, 0.96, 1.0], dtype=np.float32),
    )
    face_u = np.full((n, n, 3), np.array([0.36, 0.38, 0.41], dtype=np.float32))
    for cy in (-0.56, 0.0, 0.56):
      du = np.maximum(0.0, np.abs(uu) - 0.72)
      dv = np.maximum(0.0, np.abs(vv - cy) - 0.13)
      bay = np.exp(-((du * 18.0) ** 2 + (dv * 22.0) ** 2))[..., None]
      face_u = np.clip(
          face_u + bay * np.array([0.85, 0.84, 0.80], dtype=np.float32),
          0.0,
          1.0,
      )
    face_d = np.full((n, n, 3), np.array([0.30, 0.31, 0.33], dtype=np.float32))
    face_f = make_wall(
        np.array([0.48, 0.50, 0.54], dtype=np.float32),
        np.array([0.20, 0.21, 0.23], dtype=np.float32),
        (-0.65, 0.65, -0.60, -0.15),
        np.array([0.96, 0.97, 1.0], dtype=np.float32),
    )
    face_b = make_wall(
        np.array([0.56, 0.58, 0.62], dtype=np.float32),
        np.array([0.24, 0.25, 0.27], dtype=np.float32),
        (-0.75, 0.75, -0.58, 0.05),
        np.array([1.0, 0.98, 0.95], dtype=np.float32),
    )
    cube_strip = np.vstack([face_r, face_l, face_u, face_d, face_f, face_b])
    _write_rgb_png(paths['ibl'], cube_strip)

  if not paths['floor'].is_file():
    rng = np.random.default_rng(4242)
    n = 512
    tile_px = n // 4
    img = np.zeros((n, n, 3), dtype=np.float32)
    base = np.array([0.64, 0.65, 0.67], dtype=np.float32)
    grout = np.array([0.32, 0.33, 0.35], dtype=np.float32)
    for ty in range(4):
      for tx in range(4):
        shade = float(rng.uniform(-0.025, 0.025))
        y0, y1 = ty * tile_px, (ty + 1) * tile_px
        x0, x1 = tx * tile_px, (tx + 1) * tile_px
        img[y0:y1, x0:x1] = base + shade
    noise = rng.normal(0.0, 0.012, size=(n, n, 1)).astype(np.float32)
    img = np.clip(img + noise, 0.0, 1.0)
    for k in range(4):
      p = k * tile_px
      img[p : p + 3, :] = grout
      img[:, p : p + 3] = grout
      img[min(p + 3, n - 1), :] *= 0.92
      img[:, min(p + 3, n - 1)] *= 0.92
    _write_rgb_png(paths['floor'], img)

  if not paths['subway'].is_file():
    rng = np.random.default_rng(7711)
    n = 512
    rows, cols = 16, 8
    rh, cw = n // rows, n // cols
    img = np.full((n, n, 3), np.array([0.89, 0.90, 0.89], dtype=np.float32))
    mortar = np.array([0.66, 0.67, 0.68], dtype=np.float32)
    for r in range(rows):
      y0, y1 = r * rh, (r + 1) * rh
      x_shift = (cw // 2) if (r % 2 == 1) else 0
      for c in range(cols + 1):
        shade = float(rng.uniform(-0.018, 0.018))
        x0 = max(0, c * cw - x_shift)
        x1 = min(n, (c + 1) * cw - x_shift)
        if x1 > x0:
          img[y0:y1, x0:x1] = np.clip(
              np.array([0.89, 0.90, 0.89], dtype=np.float32) + shade, 0.0, 1.0
          )
      img[y0 : y0 + 2, :] = mortar
      for c in range(cols + 1):
        xs = (c * cw - x_shift) % n
        img[y0:y1, xs : min(xs + 2, n)] = mortar
    _write_rgb_png(paths['subway'], img)

  if not paths['tape'].is_file():
    n = 256
    yy, xx = np.mgrid[0:n, 0:n]
    stripe = (((xx + yy) // 32) % 2) == 0
    yellow = np.array([0.92, 0.72, 0.08], dtype=np.float32)
    charcoal = np.array([0.11, 0.12, 0.13], dtype=np.float32)
    img = np.where(stripe[..., None], yellow, charcoal)
    _write_rgb_png(paths['tape'], img)

  return paths


def _add_pd_actuator(
    spec: mujoco.MjSpec,
    name: str,
    target: str,
    kp: float,
    kv: float,
    forcerange: tuple[float, float],
    ctrlrange: tuple[float, float] | None = None,
) -> None:
  gainprm = [0.0] * 10
  gainprm[0] = kp
  biasprm = [0.0] * 10
  biasprm[1] = -kp
  biasprm[2] = -kv
  kwargs = dict(
      name=name,
      target=target,
      trntype=mujoco.mjtTrn.mjTRN_JOINT,
      gaintype=mujoco.mjtGain.mjGAIN_FIXED,
      biastype=mujoco.mjtBias.mjBIAS_AFFINE,
      gainprm=gainprm,
      biasprm=biasprm,
      forcelimited=True,
      forcerange=list(forcerange),
  )
  if ctrlrange is not None:
    kwargs['ctrllimited'] = True
    kwargs['ctrlrange'] = list(ctrlrange)
  spec.add_actuator(**kwargs)


def _add_vel_actuator(
    spec: mujoco.MjSpec,
    name: str,
    target: str,
    kv: float,
    forcerange: tuple[float, float],
    ctrlrange: tuple[float, float],
) -> None:
  gainprm = [0.0] * 10
  gainprm[0] = kv
  biasprm = [0.0] * 10
  biasprm[2] = -kv
  spec.add_actuator(
      name=name,
      target=target,
      trntype=mujoco.mjtTrn.mjTRN_JOINT,
      gaintype=mujoco.mjtGain.mjGAIN_FIXED,
      biastype=mujoco.mjtBias.mjBIAS_AFFINE,
      gainprm=gainprm,
      biasprm=biasprm,
      ctrllimited=True,
      ctrlrange=list(ctrlrange),
      forcelimited=True,
      forcerange=list(forcerange),
  )


def _add_visual_box(parent, name, pos, size, material, quat=None):
  kwargs = dict(
      name=name,
      type=mujoco.mjtGeom.mjGEOM_BOX,
      pos=list(pos),
      size=list(size),
      material=material,
      contype=0,
      conaffinity=0,
      density=0.0,
      mass=0.0,
      group=2,
  )
  if quat is not None:
    kwargs['quat'] = list(quat)
  return parent.add_geom(**kwargs)


def _add_visual_cyl(parent, name, pos, size, material, quat=None):
  kwargs = dict(
      name=name,
      type=mujoco.mjtGeom.mjGEOM_CYLINDER,
      pos=list(pos),
      size=list(size),
      material=material,
      contype=0,
      conaffinity=0,
      density=0.0,
      mass=0.0,
      group=2,
  )
  if quat is not None:
    kwargs['quat'] = list(quat)
  return parent.add_geom(**kwargs)


def _add_croissant_cluster(parent, prefix, base_z, mat_pastry, mat_crust):
  """Add 6 decorative golden croissants on a 400x300 mm baking tray (zero mass)."""
  idx = 0
  for rx in (-0.115, 0.0, 0.115):
    for ry in (-0.068, 0.068):
      idx += 1
      parent.add_geom(
          name=f'{prefix}_croissant_{idx}_mid',
          type=mujoco.mjtGeom.mjGEOM_ELLIPSOID,
          pos=[rx, ry, base_z + 0.017],
          size=[0.042, 0.024, 0.017],
          material=mat_pastry,
          contype=0,
          conaffinity=0,
          density=0.0,
          mass=0.0,
          group=2,
      )
      for sgn, tag in ((-1.0, 'l'), (1.0, 'r')):
        ang = sgn * 0.42
        parent.add_geom(
            name=f'{prefix}_croissant_{idx}_{tag}',
            type=mujoco.mjtGeom.mjGEOM_ELLIPSOID,
            pos=[rx + sgn * 0.036, ry - 0.010, base_z + 0.012],
            quat=[math.cos(ang / 2), 0.0, 0.0, math.sin(ang / 2)],
            size=[0.022, 0.014, 0.012],
            material=mat_crust,
            contype=0,
            conaffinity=0,
            density=0.0,
            mass=0.0,
            group=2,
        )


def _classify_visual_role(slug: str, geom_name: str, rgba: np.ndarray) -> str:
  """Map a cobot visual sub-mesh to a semantic PBR role."""
  r, g, b = float(rgba[0]), float(rgba[1]), float(rgba[2])
  max_c = max(r, g, b)
  if slug == 'universal-robots-ur5e':
    if b > r + 0.12:
      return 'cap'
    if max_c < 0.12:
      return 'trim'
    if max_c < 0.45:
      return 'joint'
    return 'body'
  if slug == 'fanuc-crx10ial':
    if r > 0.75 and g < 0.25 and b < 0.25:
      return 'accent'
    if max_c < 0.16:
      return 'trim'
    if 'base_link' in geom_name or 'J6_link' in geom_name:
      return 'joint'
    return 'body'
  if 'base_link' in geom_name or 'wrist3' in geom_name or 'Link6' in geom_name:
    return 'joint'
  if 'shoulder' in geom_name or 'Link1' in geom_name:
    return 'cap'
  return 'body'


def _prepare_styled_robot(
    rdef: RobotDef, finish_key: str, mat_prefix: str
) -> mujoco.MjSpec:
  """Load a cobot MjSpec, apply Filament PBR finish materials, and attach its gripper."""
  palette = FINISH_PALETTES.get(finish_key, FINISH_PALETTES['white'])
  robot_spec = mujoco.MjSpec.from_file(str(rdef.xml))

  role_rgba: dict[str, tuple[float, float, float, float]] = {}
  for role in ('body', 'cap', 'joint', 'trim', 'accent'):
    rgba, metallic, roughness = palette[role]
    if finish_key == 'factory' and rdef.slug == 'universal-robots-ur5e' and role == 'body':
      rgba, metallic, roughness = ((0.83, 0.85, 0.87, 1.0), 0.88, 0.24)
    elif finish_key == 'factory' and rdef.slug == 'fanuc-crx10ial' and role == 'body':
      rgba, metallic, roughness = ((0.94, 0.95, 0.94, 1.0), 0.06, 0.24)
    role_rgba[role] = rgba
    robot_spec.add_material(
        name=f'{mat_prefix}_{role}',
        rgba=list(rgba),
        metallic=metallic,
        roughness=roughness,
    )

  for g in robot_spec.geoms:
    if '__visual' in g.name:
      role = _classify_visual_role(rdef.slug, g.name, np.asarray(g.rgba))
      g.group = 2
      g.material = f'{mat_prefix}_{role}'
      g.rgba = list(role_rgba[role])
    elif '__collision' in g.name:
      g.group = 3
      g.rgba = [0.25, 0.55, 0.90, 0.40]

  for j in robot_spec.joints:
    j.damping = [4.0, 0.0, 0.0]
    j.armature = 0.05

  for b1, b2 in rdef.adjacent_excludes:
    robot_spec.add_exclude(bodyname1=b1, bodyname2=b2)

  grip_spec = mujoco.MjSpec.from_file(str(rdef.gripper_xml))
  gb_rgba, gb_met, gb_rough = palette['gripper_body']
  gf_rgba, gf_met, gf_rough = palette['gripper_fork']
  gp_rgba = (0.12, 0.13, 0.14, 1.0)
  grip_spec.add_material(name=f'{mat_prefix}_grip_body', rgba=list(gb_rgba), metallic=gb_met, roughness=gb_rough)
  grip_spec.add_material(name=f'{mat_prefix}_grip_fork', rgba=list(gf_rgba), metallic=gf_met, roughness=gf_rough)
  grip_spec.add_material(name=f'{mat_prefix}_grip_pad', rgba=list(gp_rgba), metallic=0.10, roughness=0.58)
  for g in grip_spec.geoms:
    if 'pad' in g.name:
      g.material = f'{mat_prefix}_grip_pad'
      g.rgba = list(gp_rgba)
    elif 'fork' in g.name or 'adapter' in g.name or 'spacer' in g.name or 'mount' in g.name:
      g.material = f'{mat_prefix}_grip_fork'
      g.rgba = list(gf_rgba)
    else:
      g.material = f'{mat_prefix}_grip_body'
      g.rgba = list(gb_rgba)
  for s in grip_spec.sites:
    s.group = 4
    s.rgba = [0.95, 0.25, 0.25, 0.45]

  flange_body = robot_spec.body(rdef.flange_body)
  grip_frame = flange_body.add_frame(pos=list(rdef.flange_pos))
  robot_spec.attach(grip_spec, frame=grip_frame, prefix='grip/')
  return robot_spec


def _quintic(u: float) -> tuple[float, float, float]:
  """Minimum-jerk quintic s(u), s'(u), s''(u) on u in [0, 1]."""
  u = float(np.clip(u, 0.0, 1.0))
  u2 = u * u
  u3 = u2 * u
  s = 10.0 * u3 - 15.0 * u3 * u + 6.0 * u3 * u2
  ds = 30.0 * u2 - 60.0 * u3 + 30.0 * u2 * u2
  d2s = 60.0 * u - 180.0 * u2 + 120.0 * u3
  return s, ds, d2s


def _rail_segment_duration(
    dist_m: float, max_vel: float, max_accel: float
) -> float:
  """Minimum duration for a quintic rail move obeying peak velocity and accel."""
  d = abs(dist_m)
  if d < 1e-4:
    return 0.6
  t_vel = 1.875 * d / max(0.08, max_vel)
  t_acc = math.sqrt(5.77350269 * d / max(0.10, max_accel))
  return max(0.85, t_vel, t_acc)


def _count_arm_contacts(
    model: mujoco.MjModel, data: mujoco.MjData, arm_prefix: str = 'arm/'
) -> int:
  """Count active penetration contacts involving any arm or gripper geom."""
  count = 0
  for i in range(data.ncon):
    con = data.contact[i]
    if con.dist >= -5e-4:
      continue
    g1 = mujoco.mj_id2name(model, mujoco.mjtObj.mjOBJ_GEOM, con.geom1) or ''
    g2 = mujoco.mj_id2name(model, mujoco.mjtObj.mjOBJ_GEOM, con.geom2) or ''
    if g1.startswith(arm_prefix) or g2.startswith(arm_prefix):
      if g1.startswith('tray/') or g2.startswith('tray/'):
        continue
      count += 1
  return count


def _orientation_error(cur_xmat: np.ndarray, target_xdir: np.ndarray) -> np.ndarray:
  """Exact SO(3) world-frame rotation error aligning tool +X to target_xdir and +Z up."""
  des_x = np.asarray(target_xdir, dtype=np.float64)
  des_x = des_x / max(1e-9, float(np.linalg.norm(des_x)))
  des_z = np.array([0.0, 0.0, 1.0], dtype=np.float64)
  des_y = np.cross(des_z, des_x)
  des_y /= max(1e-9, float(np.linalg.norm(des_y)))
  des_z = np.cross(des_x, des_y)
  r_des = np.column_stack((des_x, des_y, des_z))
  r_err = r_des @ cur_xmat.reshape(3, 3).T
  q_err = np.zeros(4, dtype=np.float64)
  mujoco.mju_mat2Quat(q_err, r_err.flatten())
  if q_err[0] < 0.0:
    q_err *= -1.0
  w_err = np.zeros(3, dtype=np.float64)
  mujoco.mju_quat2Vel(w_err, q_err, 1.0)
  return w_err


def _solve_arm_ik(
    model: mujoco.MjModel,
    joint_ids: list[int],
    site_id: int,
    q_seeds: list[np.ndarray],
    target_pos: np.ndarray,
    target_xdir: np.ndarray | None = None,
    rail_jnt_id: int = -1,
    rail_x: float = 0.0,
    lift_jnt_ids: list[int] | None = None,
    lift_ext_m: float = 0.0,
    door_rad: float = math.radians(96.0),
    iters: int = 160,
    ref_q: np.ndarray | None = None,
    arm_prefix: str = 'arm/',
) -> np.ndarray:
  """Multi-seed collision-checked damped least-squares IK with exact SO(3) error."""
  d = mujoco.MjData(model)
  qpos_adrs = [int(model.jnt_qposadr[j]) for j in joint_ids]
  dof_adrs = [int(model.jnt_dofadr[j]) for j in joint_ids]
  q_low = np.array([model.jnt_range[j, 0] for j in joint_ids], dtype=np.float64)
  q_high = np.array([model.jnt_range[j, 1] for j in joint_ids], dtype=np.float64)

  tray_jid = mujoco.mj_name2id(model, mujoco.mjtObj.mjOBJ_JOINT, 'tray/tray_free')
  if tray_jid >= 0:
    tadr = int(model.jnt_qposadr[tray_jid])
    d.qpos[tadr : tadr + 3] = (0.0, 0.0, -5.0)
    d.qpos[tadr + 3 : tadr + 7] = (1.0, 0.0, 0.0, 0.0)
  door_jid = mujoco.mj_name2id(
      model, mujoco.mjtObj.mjOBJ_JOINT, 'oven/mbco4_door_hinge'
  )
  if door_jid >= 0:
    d.qpos[int(model.jnt_qposadr[door_jid])] = door_rad
  if rail_jnt_id >= 0:
    d.qpos[int(model.jnt_qposadr[rail_jnt_id])] = rail_x
  if lift_jnt_ids:
    max_stroke = sum(float(model.jnt_range[ljid, 1]) for ljid in lift_jnt_ids)
    per_stage = float(np.clip(lift_ext_m, 0.0, max_stroke)) / float(len(lift_jnt_ids))
    for ljid in lift_jnt_ids:
      d.qpos[int(model.jnt_qposadr[ljid])] = per_stage

  jacp = np.zeros((3, model.nv), dtype=np.float64)
  jacr = np.zeros((3, model.nv), dtype=np.float64)

  best_q = np.clip(q_seeds[0].copy(), q_low + 0.04, q_high - 0.04)
  best_score = float('inf')

  for seed in q_seeds:
    q = np.clip(seed.copy(), q_low + 0.04, q_high - 0.04)
    for _ in range(iters):
      for k, adr in enumerate(qpos_adrs):
        d.qpos[adr] = q[k]
      mujoco.mj_kinematics(model, d)
      mujoco.mj_comPos(model, d)

      pos_err = target_pos - d.site_xpos[site_id]
      if target_xdir is not None:
        rot_err = _orientation_error(d.site_xmat[site_id], target_xdir)
        err = np.concatenate([pos_err, rot_err])
      else:
        rot_err = np.zeros(3)
        err = pos_err

      p_norm = float(np.linalg.norm(pos_err))
      r_norm = float(np.linalg.norm(rot_err))
      if p_norm < 1.5e-3 and r_norm < 8e-3:
        break

      mujoco.mj_jacSite(model, d, jacp, jacr, site_id)
      if target_xdir is not None:
        J = np.vstack([jacp[:, dof_adrs], jacr[:, dof_adrs]])
      else:
        J = jacp[:, dof_adrs]

      lam = 0.045
      dq = J.T @ np.linalg.solve(J @ J.T + (lam**2) * np.eye(J.shape[0]), err)
      step_norm = float(np.linalg.norm(dq))
      if step_norm > 0.25:
        dq *= 0.25 / step_norm
      q = np.clip(q + 0.70 * dq, q_low + 0.04, q_high - 0.04)

    for k, adr in enumerate(qpos_adrs):
      d.qpos[adr] = q[k]
    mujoco.mj_forward(model, d)
    pos_err = target_pos - d.site_xpos[site_id]
    p_norm = float(np.linalg.norm(pos_err))
    r_norm = (
        float(np.linalg.norm(_orientation_error(d.site_xmat[site_id], target_xdir)))
        if target_xdir is not None
        else 0.0
    )
    contacts = _count_arm_contacts(model, d, arm_prefix=arm_prefix)
    ref_pen = 0.02 * float(np.linalg.norm(q - ref_q)) if ref_q is not None else 0.0
    score = p_norm + 0.25 * r_norm + 5.0 * contacts + ref_pen
    if score < best_score:
      best_score = score
      best_q = q.copy()

  return best_q


class SimPlugin(plugin.SimPlugin):
  """Builds and drives the Omniverse-style Filament PBR Bakery Workcell."""

  # Filament lighting & post-processing parameters (preserved across reloads).
  exposure: float = 0.45
  ibl_intensity: float = 30000.0
  bay_intensity: float = 28000.0
  bloom_enabled: bool = True
  bloom_strength: float = 0.18
  ssao_enabled: bool = True
  tone_mapping: str = 'aces'
  pastry_load: bool = True

  # Structural robot, finish & zero-pillar Option A1/A2 retail ceiling gantry configuration.
  scene_mode: str = 'workcell'  # 'finish_lineup' or 'workcell'
  robot_model: str = 'fairino-fr10'
  cobot_finish: str = 'anodized_black'
  gantry_finish: str = 'white'
  mount_mode: str = 'ceiling_rail'
  ceiling_enclosure: str = 'direct_ceiling'  # 'direct_ceiling' (Option A1 default), 'rear_cframe' (Option A2), 'open_gantry' (Option D ref), 'bay_doors'/'flush_doors'/'shadow_slot' (Option E)
  portal_frame: bool = False
  rail_height_m: float = 2.38  # Cobot flange Z in fixed-rail 2.65 m retail mode
  rail_y_m: float = -0.84

  # Live workcell actuator controls.
  door_deg: float = 0.0
  handle_deg: float = 0.0
  fan_rad_s: float = 0.0
  damper_deg: float = 0.0
  robot_mode: str = 'bakery_orchestrator'
  manual_joints_deg: tuple[float, ...] = (-65.0, -65.0, -100.0, -15.0, 65.0, 90.0)
  clamp_open_mm: float = 28.0
  show_ghost_path: bool = True
  ghost_progress: float = 0.55
  rail_mode: str = 'sequential'
  rail_max_accel: float = 0.60
  rail_max_vel: float = 0.55
  manual_rail_x: float = 0.58
  manual_lift_m: float = 0.28
  lineup_motion: str = 'staggered'
  lineup_lifts_m: tuple[float, float, float] = (0.00, 0.22, 0.34)
  ceiling_xray: bool = False

  # Cached runtime handles & precomputed planned trajectory (rebuilt on PostModel).
  spec: mujoco.MjSpec | None = None
  _pending_tray_stage: str | None = None
  _active_rdef_slug: str = 'fairino-fr10'
  _arm_jnt_ids: list[int] = []
  _arm_act_ids: list[int] = []
  _arm_dof_adrs: list[int] = []
  _arm_body_ids: list[int] = []
  _lift_jnt_ids: list[int] = []
  _lift_act_ids: list[int] = []
  _lift_dof_adrs: list[int] = []
  _scissor_jnt_ids: list[int] = []
  _scissor_act_ids: list[int] = []
  _clamp_act_ids: list[int] = []
  # Lineup multi-arm handles: (jids, aids, dofs, lift_jids, lift_aids, lift_dofs, scis_jids, scis_aids, body_ids, q_stow, q_drop, q_ready, q_a, q_b, work_lift)
  _lineup_arms: list[tuple] = []
  _lineup_lift_cmds: list[float] = [0.0, 0.22, 0.34]
  # Articulated recessed pocket doors: (x0, x1, f_jid, r_jid, f_aid, r_aid)
  _door_bays: list[tuple[float, float, int, int, int, int]] = []
  _doors_open_flags: tuple[bool, bool, bool] = (False, False, False)
  _applied_xray: bool | None = None
  _rail_jnt_id: int = -1
  _rail_act_id: int = -1
  _rail_qpos_adr: int = -1
  _rail_dof_adr: int = -1
  _ee_site_id: int = -1
  # Waypoints: name -> (rail_x, lift_ext_m, arm_q)
  _waypoints: dict[str, tuple[float, float, np.ndarray]] = {}
  # Schedule: (label, dur, rx0, rx1, lift0, lift1, q0, q1, rail_locked)
  _schedule: list[tuple] = []
  _schedule_total_s: float = 12.0
  _planned_ee_pts: list[tuple[float, float, float]] = []
  _planned_ee_mats: list[tuple[float, ...]] = []
  _planned_arm_pts: list[list[tuple[float, float, float]]] = []
  _planned_carriage_pts: list[tuple[float, float, float]] = []
  _rail_cmd_x: float = 0.0
  _rail_cmd_v: float = 0.0
  _lift_cmd_m: float = 0.0
  _last_rail_a: float = 0.0
  _last_phase_label: str = 'Initializing'
  _last_rail_locked: bool = True
  _last_telemetry_t: float = -1.0
  # Plan 24 physics-verified bakery cobot orchestrator state
  _orch: bo.BakeryTaskOrchestrator | None = None
  _orch_plan: list[bo.OrchestratorPhase] = []
  _orch_task: str = 'full_bake_cycle'
  _orch_loop: bool = True
  _orch_start_t: float = 0.0
  _orch_total_s: float = 0.0
  _pending_orch_task: tuple[str, bool] | None = None
  _orch_oven_verified: bool = False
  _orch_rack_verified: bool = False
  _last_receipt_summary: str = 'Running full_bake_cycle'

  def _is_fixed_rail(self) -> bool:
    return self.ceiling_enclosure in ('rear_cframe', 'direct_ceiling')

  def _is_pocket(self) -> bool:
    return self.ceiling_enclosure in ('bay_doors', 'flush_doors', 'shadow_slot') and (
        self.scene_mode == 'finish_lineup' or self.mount_mode == 'ceiling_rail'
    )

  def _eff_rail_z(self) -> float:
    return POCKET_RAIL_Z if self._is_pocket() else float(self.rail_height_m)

  def _eff_lift_max(self) -> float:
    if self._is_fixed_rail():
      return 0.002
    return LIFT_MAX_POCKET_M if self._is_pocket() else LIFT_MAX_OPEN_M

  def _eff_scissor_link_len(self) -> float:
    # 2 tiers x L x sin(70 deg) > (SCISSOR_COLLAPSED_H + lift_max)
    return 0.42 if self._is_pocket() else 0.31

  def _eff_slab_z(self) -> float:
    if self._is_pocket():
      return SLAB_Z + 0.14 if self.portal_frame else SLAB_Z
    if self._is_fixed_rail():
      return self._eff_rail_z() + 0.27  # 2.38 + 0.27 = 2.65 m standard Tokyo 1F retail ceiling!
    if self.portal_frame:
      return self._eff_rail_z() + 0.38  # Open air gap above compact portal frame (e.g. 2.80 m retail slab)
    return self._eff_rail_z() + 0.23  # Flush 23 cm overhead rail+scissor stack -> 2.65 m retail ceiling!

  def _gantry_material_names(self) -> tuple[str, str, str]:
    """Return (cladding_mat, core_mat, hanger_mat) for the selected gantry finish."""
    if self.gantry_finish == 'white':
      return ('mat_gantry_white', 'mat_ss_frame', 'mat_gantry_white')
    if self.gantry_finish == 'anodized_black':
      return ('mat_gantry_black', 'mat_dark_anodized', 'mat_gantry_black')
    return ('mat_kitchen_stainless', 'mat_dark_anodized', 'mat_dark_anodized')

  def _add_gantry_beam_structure(self, world: mujoco.MjsBody) -> None:
    """Build the 3.64 m overhead ceiling rail (exposed OR inside the ceiling pocket void)."""
    ry = float(self.rail_y_m)
    zm = self._eff_rail_z()
    x_mid = 0.5 * (GANTRY_X_MIN + GANTRY_X_MAX)
    x_half = 0.5 * (GANTRY_X_MAX - GANTRY_X_MIN)
    mat_clad, mat_core, mat_hanger = self._gantry_material_names()

    # Ultra-slim 10 cm flush rail beam sitting strictly at Z = zm + 0.135 .. zm + 0.228
    # (Total overhead stack from retail ceiling down to stowed flange = ONLY 23 cm!)
    _add_visual_box(
        world, 'gantry_beam_core', (x_mid, ry, zm + 0.184), (x_half, 0.088, 0.036), mat_core
    )
    _add_visual_box(
        world, 'gantry_beam_top_cap', (x_mid, ry, zm + 0.224), (x_half + 0.02, 0.104, 0.008), mat_clad
    )
    _add_visual_box(
        world, 'gantry_beam_front_fascia', (x_mid, ry - 0.094, zm + 0.184), (x_half, 0.008, 0.038), mat_clad
    )
    _add_visual_box(
        world, 'gantry_beam_rear_fascia', (x_mid, ry + 0.094, zm + 0.184), (x_half, 0.008, 0.038), mat_clad
    )
    for side, dy in (('front', -0.098), ('rear', 0.098)):
      _add_visual_box(
          world, f'gantry_drip_lip_{side}', (x_mid, ry + dy, zm + 0.146), (x_half, 0.010, 0.006), 'mat_ss_frame'
      )
    _add_visual_box(
        world, 'gantry_ptfe_seal_band', (x_mid, ry, zm + 0.146), (x_half - 0.04, 0.028, 0.004), 'mat_cobot_pearl'
    )
    for side, dy in (('front', -0.068), ('rear', 0.068)):
      _add_visual_box(
          world, f'gantry_linear_rail_{side}', (x_mid, ry + dy, zm + 0.136), (x_half - 0.04, 0.012, 0.011), 'mat_chrome_rail'
      )

    # Low-profile rear cable energy chain tucked alongside beam (no extra height!)
    _add_visual_box(
        world, 'gantry_cable_tray', (x_mid, ry + 0.138, zm + 0.172), (x_half - 0.08, 0.032, 0.006), 'mat_dark_anodized'
    )
    n_links = 24
    for idx in range(n_links):
      lx = GANTRY_X_MIN + 0.14 + (GANTRY_X_MAX - GANTRY_X_MIN - 0.28) * (
          idx / float(n_links - 1)
      )
      _add_visual_box(
          world, f'gantry_drag_link_{idx:02d}', (lx, ry + 0.138, zm + 0.192), (0.032, 0.022, 0.012), 'mat_dark_anodized'
      )

    # Compact low-profile end drive servo (+X end) and idler block (-X end)
    _add_visual_box(
        world, 'gantry_drive_gearbox', (GANTRY_X_MAX + 0.055, ry, zm + 0.184), (0.055, 0.086, 0.044), 'mat_ss_frame'
    )
    _add_visual_cyl(
        world,
        'gantry_drive_servo',
        (GANTRY_X_MAX + 0.18, ry, zm + 0.184),
        (0.038, 0.072),
        'mat_dark_anodized',
        quat=(0.70710678, 0.0, 0.70710678, 0.0),
    )
    _add_visual_cyl(
        world,
        'gantry_drive_cap',
        (GANTRY_X_MAX + 0.26, ry, zm + 0.184),
        (0.032, 0.012),
        'mat_gantry_amber',
        quat=(0.70710678, 0.0, 0.70710678, 0.0),
    )
    _add_visual_box(
        world, 'gantry_idler_block', (GANTRY_X_MIN - 0.042, ry, zm + 0.184), (0.042, 0.088, 0.044), 'mat_dark_anodized'
    )
    for tag, ex in (('left', GANTRY_X_MIN + 0.24), ('right', GANTRY_X_MAX - 0.18)):
      _add_visual_box(
          world, f'gantry_endstop_{tag}', (ex, ry, zm + 0.130), (0.016, 0.078, 0.012), 'mat_gantry_amber'
      )

    if self.ceiling_enclosure == 'rear_cframe':
      self._add_rear_cframe_structure(world)
    elif self.ceiling_enclosure == 'direct_ceiling':
      self._add_direct_ceiling_structure(world)
    elif self.portal_frame:
      self._add_portal_frame_structure(world)
    else:
      # Flush ceiling mount plates bolted straight to retail ceiling slab (ZERO tall hangers!)
      z_ceil = self._eff_slab_z()
      for idx, hx in enumerate((-1.50, -0.35, 0.85, 1.90), 1):
        _add_visual_box(
            world, f'gantry_hanger_ceil_plate_{idx}', (hx, ry, z_ceil - 0.005), (0.11, 0.135, 0.008), 'mat_ss_frame'
        )
        _add_visual_box(
            world, f'gantry_sway_strut_{idx}', (hx, ry + 0.94, z_ceil - 0.022), (0.026, 0.94, 0.018), mat_hanger
        )

    world.add_geom(
        name='gantry_beam_col',
        type=mujoco.mjtGeom.mjGEOM_BOX,
        pos=[x_mid, ry, zm + 0.184],
        size=[x_half, 0.096, 0.046],
        contype=1,
        conaffinity=1,
        group=3,
        rgba=[0.25, 0.55, 0.90, 0.35],
    )

  def _add_rear_cframe_structure(self, world: mujoco.MjsBody) -> None:
    """Option A2: Hidden Rear-Wall C-Frame (ZERO front pillars, ZERO ceiling anchors, 2.65 m fit!)."""
    ry_front = float(self.rail_y_m)
    ry_wall = 0.99
    y_mid = 0.5 * (ry_front + ry_wall)
    y_half = 0.5 * (ry_wall - ry_front)
    zm = self._eff_rail_z()
    z_top = zm + 0.186
    x_l, x_r = -1.78, 2.26
    x_mid = 0.5 * (x_l + x_r)
    x_half = 0.5 * (x_r - x_l)

    # Welded 150x100 mm dark-steel C-frame spines HIDDEN inside the rear tiled wall (visible via Wall X-Ray!)
    for side, px in (('left', x_l), ('right', x_r)):
      _add_visual_box(world, f'cframe_steel_col_{side}', (px, 0.99, 0.5 * z_top), (0.052, 0.042, 0.5 * z_top), 'mat_portal_steel')
      _add_visual_box(world, f'cframe_steel_gusset_{side}', (px, 0.80, z_top - 0.14), (0.042, 0.16, 0.11), 'mat_portal_steel')
      # Flat 10 mm steel C-frame baseplate shoes sliding cleanly underneath prep bench / speed rack
      _add_visual_box(world, f'cframe_floor_shoe_{side}', (px, 0.48, 0.008), (0.088, 0.52, 0.008), 'mat_portal_baseplate')
      _add_visual_box(world, f'cframe_floor_rib_{side}', (px, 0.72, 0.032), (0.016, 0.28, 0.024), 'mat_portal_steel')
      # Architectural tile + plaster pilaster skin hiding each rear steel column cleanly (supports live X-Ray!)
      _add_visual_box(world, f'cframe_wall_skin_tile_{side}', (px, 0.96, 0.86), (0.098, 0.068, 0.86), 'mat_cframe_tile_skin')
      _add_visual_box(world, f'cframe_wall_skin_plaster_{side}', (px, 0.96, 2.16), (0.098, 0.068, 0.49), 'mat_cframe_plaster_skin')
      _add_visual_box(world, f'cframe_wall_oak_trim_{side}', (px, 0.892, 1.66), (0.104, 0.012, 0.025), 'mat_warm_oak')
      # Slim matte-white & oak cantilevered overhead arms extending forward from the rear wall
      _add_visual_box(world, f'cframe_cantilever_{side}', (px, y_mid, z_top + 0.008), (0.044, y_half + 0.05, 0.050), 'mat_gantry_white')
      _add_visual_box(world, f'cframe_cantilever_oak_{side}', (px, y_mid, z_top - 0.044), (0.046, y_half + 0.04, 0.008), 'mat_warm_oak')

    # Architectural matte-white & warm-oak light valence cladding along front of the fixed rail
    _add_visual_box(world, 'cframe_valence_front', (x_mid, ry_front - 0.104, z_top + 0.006), (x_half, 0.014, 0.056), 'mat_gantry_white')
    _add_visual_box(world, 'cframe_valence_oak_lip', (x_mid, ry_front - 0.110, z_top - 0.046), (x_half, 0.018, 0.010), 'mat_warm_oak')
    _add_visual_box(world, 'cframe_led_cove', (x_mid, ry_front - 0.088, z_top - 0.052), (x_half - 0.14, 0.012, 0.004), 'mat_led_bay')

  def _add_direct_ceiling_structure(self, world: mujoco.MjsBody) -> None:
    """Option A1: Direct Ceiling Fixed Rail (ZERO floor pillars, ZERO rear wall furring, RC slab bolts)."""
    ry = float(self.rail_y_m)
    zm = self._eff_rail_z()
    z_top = zm + 0.186
    z_ceil = self._eff_slab_z()
    x_l, x_r = GANTRY_X_MIN - 0.08, GANTRY_X_MAX + 0.28
    x_mid = 0.5 * (x_l + x_r)
    x_half = 0.5 * (x_r - x_l)

    # Flush RC-slab stainless ceiling anchor plates (4 bolted pads right against the 2.65 m concrete slab!)
    for idx, hx in enumerate((-1.45, -0.30, 0.85, 1.95), 1):
      _add_visual_box(world, f'direct_ceil_plate_{idx}', (hx, ry, z_ceil - 0.008), (0.12, 0.14, 0.008), 'mat_ss_frame')
      _add_visual_box(world, f'direct_ceil_riser_{idx}', (hx, ry, 0.5 * (z_top + 0.04 + z_ceil)), (0.055, 0.095, 0.5 * (z_ceil - (z_top + 0.04))), 'mat_gantry_white')
      for bx in (-0.085, 0.085):
        for by in (-0.100, 0.100):
          _add_visual_cyl(world, f'direct_bolt_{idx}_{bx:+.2f}_{by:+.2f}', (hx + bx, ry + by, z_ceil - 0.018), (0.008, 0.008), 'mat_dark_anodized')

    # Clean matte-white & oak architectural light valence around the floating rail (zero columns anywhere!)
    _add_visual_box(world, 'direct_valence_front', (x_mid, ry - 0.104, z_top + 0.006), (x_half, 0.014, 0.056), 'mat_gantry_white')
    _add_visual_box(world, 'direct_valence_rear', (x_mid, ry + 0.104, z_top + 0.006), (x_half, 0.014, 0.056), 'mat_gantry_white')
    _add_visual_box(world, 'direct_valence_oak_lip', (x_mid, ry - 0.110, z_top - 0.046), (x_half, 0.018, 0.010), 'mat_warm_oak')
    _add_visual_box(world, 'direct_led_cove', (x_mid, ry - 0.088, z_top - 0.052), (x_half - 0.14, 0.012, 0.004), 'mat_led_bay')

  def _add_portal_frame_structure(self, world: mujoco.MjsBody) -> None:
    """Build compact retail 4-post steel portal frame on floor baseplates (zero ceiling anchors)."""
    ry_front = float(self.rail_y_m)
    ry_rear = 0.86
    y_mid = 0.5 * (ry_front + ry_rear)
    y_half = 0.5 * (ry_rear - ry_front)
    zm = self._eff_rail_z()
    z_top = zm + 0.184  # Compact 2.60 m portal arch in open retail mode!
    col_r = 0.048  # Slim 96 x 96 mm architectural steel RHS tubing

    if self.gantry_finish == 'white':
      mat_col = 'mat_gantry_white'
    elif self.gantry_finish == 'anodized_black':
      mat_col = 'mat_gantry_black'
    else:
      mat_col = 'mat_portal_steel'

    x_portal_l = GANTRY_X_MIN - 0.36  # -1.98 m (clears all 4 flat-folded cobots at Prep station)
    x_portal_r = GANTRY_X_MAX + 0.36  # +2.38 m
    for side, px in (('left', x_portal_l), ('right', x_portal_r)):
      for end, py in (('front', ry_front), ('rear', ry_rear)):
        _add_visual_box(
            world, f'portal_col_{side}_{end}', (px, py, 0.5 * z_top), (col_r, col_r, 0.5 * z_top), mat_col
        )
        world.add_geom(
            name=f'portal_col_phys_{side}_{end}',
            type=mujoco.mjtGeom.mjGEOM_BOX,
            pos=[px, py, 0.5 * z_top],
            size=[col_r, col_r, 0.5 * z_top],
            contype=1,
            conaffinity=1,
            group=3,
            rgba=[0.95, 0.55, 0.15, 0.35],
        )
        _add_visual_box(
            world, f'portal_plate_{side}_{end}', (px, py, 0.012), (0.140, 0.140, 0.012), 'mat_portal_baseplate'
        )
        _add_visual_box(
            world, f'portal_gusset_{side}_{end}', (px, py, 0.060), (col_r + 0.024, col_r + 0.024, 0.040), 'mat_portal_baseplate'
        )
        for bx in (-0.100, 0.100):
          for by in (-0.100, 0.100):
            _add_visual_cyl(
                world,
                f'portal_bolt_{side}_{end}_{bx:+.2f}_{by:+.2f}',
                (px + bx, py + by, 0.026),
                (0.010, 0.010),
                'mat_gantry_amber',
            )

      _add_visual_box(
          world, f'portal_crossbeam_{side}', (px, y_mid, z_top), (col_r, y_half + col_r, 0.046), mat_col
      )
      q_diag_f = (math.cos(math.radians(45.0) / 2.0), math.sin(math.radians(45.0) / 2.0), 0.0, 0.0)
      q_diag_b = (math.cos(math.radians(-45.0) / 2.0), math.sin(math.radians(-45.0) / 2.0), 0.0, 0.0)
      _add_visual_box(
          world, f'portal_knee_{side}_f', (px, ry_front + 0.20, z_top - 0.20), (0.026, 0.24, 0.026), mat_col, quat=q_diag_f
      )
      _add_visual_box(
          world, f'portal_knee_{side}_b', (px, ry_rear - 0.20, z_top - 0.20), (0.026, 0.24, 0.026), mat_col, quat=q_diag_b
      )
      _add_visual_box(
          world, f'portal_rail_clamp_{side}', (px, ry_front, z_top), (0.090, 0.112, 0.062), 'mat_portal_baseplate'
      )

    x_mid = 0.5 * (x_portal_l + x_portal_r)
    x_half = 0.5 * (x_portal_r - x_portal_l)
    _add_visual_box(world, 'portal_front_header', (x_mid, ry_front, z_top + 0.056), (x_half, 0.054, 0.028), mat_col)
    _add_visual_box(world, 'portal_rear_tie', (x_mid, ry_rear, z_top), (x_half, 0.040, 0.042), mat_col)

    # Show raw retail concrete ceiling slab above compact portal frame with unmistakable open air gap!
    if not self._is_pocket():
      slab_z = self._eff_slab_z()
      _add_visual_box(
          world, 'portal_overhead_slab', (0.22, -0.36, slab_z + 0.035), (2.40, 1.42, 0.035), 'mat_raw_concrete'
      )

  def _add_ceiling_pocket_enclosure(
      self, spec: mujoco.MjSpec, world: mujoco.MjsBody
  ) -> None:
    """Build continuous 3.64 m recessed ceiling slot, drop ceiling, slab & motorized flush doors."""
    if not self._is_pocket():
      return
    ry = float(self.rail_y_m)
    z_drop = DROP_CEILING_Z
    z_slab = SLAB_Z
    y_slot_f = ry - SLOT_HALF_Y
    y_slot_b = ry + SLOT_HALF_Y
    x_ceil_mid = 0.22
    x_ceil_half = 2.40
    y_front_edge = -1.78
    y_rear_edge = 1.05

    # Upper exposed concrete structural slab (raised slightly when portal_frame=True to show zero slab contact!)
    z_slab_vis = (z_slab + 0.18) if self.portal_frame else (z_slab + 0.04)
    _add_visual_box(
        world, 'pocket_concrete_slab', (x_ceil_mid, -0.36, z_slab_vis), (x_ceil_half, 1.42, 0.04), 'mat_raw_concrete'
    )

    # Matte-white drop ceiling plane split around the continuous full-length slot
    y_rear_mid = 0.5 * (y_slot_b + y_rear_edge)
    y_rear_half = 0.5 * (y_rear_edge - y_slot_b)
    _add_visual_box(
        world, 'drop_ceil_rear', (x_ceil_mid, y_rear_mid, z_drop), (x_ceil_half, y_rear_half, 0.020), 'mat_drop_ceiling'
    )
    y_front_mid = 0.5 * (y_front_edge + y_slot_f)
    y_front_half = 0.5 * (y_slot_f - y_front_edge)
    _add_visual_box(
        world, 'drop_ceil_front', (x_ceil_mid, y_front_mid, z_drop), (x_ceil_half, y_front_half, 0.020), 'mat_drop_ceiling_front'
    )

    # End soffit caps outside the 3.64 m slot travel (X < -1.62 and X > +2.02)
    x_left_mid = 0.5 * ((x_ceil_mid - x_ceil_half) + GANTRY_X_MIN)
    x_left_half = 0.5 * (GANTRY_X_MIN - (x_ceil_mid - x_ceil_half))
    x_right_mid = 0.5 * (GANTRY_X_MAX + (x_ceil_mid + x_ceil_half))
    x_right_half = 0.5 * ((x_ceil_mid + x_ceil_half) - GANTRY_X_MAX)
    _add_visual_box(world, 'drop_ceil_end_left', (x_left_mid, ry, z_drop), (x_left_half, SLOT_HALF_Y, 0.020), 'mat_drop_ceiling')
    _add_visual_box(world, 'drop_ceil_end_right', (x_right_mid, ry, z_drop), (x_right_half, SLOT_HALF_Y, 0.020), 'mat_drop_ceiling')

    # Dark architectural trough liner walls inside the 0.84 m ceiling void (front wall supports live X-Ray!)
    void_h_mid = 0.5 * (z_drop + z_slab)
    void_h_half = 0.5 * (z_slab - z_drop)
    x_slot_mid = 0.5 * (GANTRY_X_MIN + GANTRY_X_MAX)
    x_slot_half = 0.5 * (GANTRY_X_MAX - GANTRY_X_MIN)
    _add_visual_box(
        world, 'pocket_liner_front', (x_slot_mid, y_slot_f - 0.012, void_h_mid), (x_slot_half, 0.012, void_h_half), 'mat_pocket_front'
    )
    _add_visual_box(
        world, 'pocket_liner_rear', (x_slot_mid, y_slot_b + 0.012, void_h_mid), (x_slot_half, 0.012, void_h_half), 'mat_pocket_liner'
    )
    _add_visual_box(
        world, 'pocket_liner_right', (GANTRY_X_MAX + 0.012, ry, void_h_mid), (0.012, SLOT_HALF_Y + 0.012, void_h_half), 'mat_pocket_liner'
    )
    # Brushed slot reveal trim along bottom edges of the full-length slot
    _add_visual_box(world, 'slot_trim_front', (x_slot_mid, y_slot_f, z_drop - 0.022), (x_slot_half, 0.012, 0.006), 'mat_slot_trim')
    _add_visual_box(world, 'slot_trim_rear', (x_slot_mid, y_slot_b, z_drop - 0.022), (x_slot_half, 0.012, 0.006), 'mat_slot_trim')

    if self.ceiling_enclosure not in ('flush_doors', 'bay_doors'):
      return

    bays = [(GANTRY_X_MIN, GANTRY_X_MAX)] if self.ceiling_enclosure == 'flush_doors' else list(BAY_X_RANGES)
    leaf_w = SLOT_HALF_Y - 0.006  # 0.354 m per leaf (clean 12 mm center shadow reveal)
    for b_idx, (x0, x1) in enumerate(bays):
      bx_mid = 0.5 * (x0 + x1)
      bx_half = 0.5 * (x1 - x0) - 0.005  # 10 mm architectural bay reveal
      # Front hinged leaf (hinge along y_slot_f; 0 = flush closed, -84 deg = open downward)
      f_body = world.add_body(name=f'pocket_door_{b_idx}_front', pos=[bx_mid, y_slot_f, z_drop - 0.010])
      f_body.mass = 2.5
      f_body.ipos = [0.0, 0.5 * leaf_w, 0.0]
      f_body.inertia = [0.04, 0.08, 0.08]
      f_body.add_joint(
          name=f'pocket_door_{b_idx}_front_hinge',
          type=mujoco.mjtJoint.mjJNT_HINGE,
          axis=[1.0, 0.0, 0.0],
          limited=True,
          range=[-1.52, 0.02],
          damping=3.5,
          armature=0.05,
      )
      _add_visual_box(f_body, f'pocket_door_{b_idx}_front_leaf', (0.0, 0.5 * leaf_w, 0.0), (bx_half, 0.5 * leaf_w, 0.010), 'mat_hatch_door')
      _add_visual_box(f_body, f'pocket_door_{b_idx}_front_lip', (0.0, leaf_w - 0.004, -0.006), (bx_half, 0.005, 0.005), 'mat_slot_trim')
      _add_pd_actuator(
          spec,
          f'pocket_door_{b_idx}_front_act',
          f'pocket_door_{b_idx}_front_hinge',
          140.0,
          22.0,
          (-80.0, 80.0),
          (-1.55, 0.08),
      )

      # Rear hinged leaf (hinge along y_slot_b; 0 = flush closed, +84 deg = open downward)
      r_body = world.add_body(name=f'pocket_door_{b_idx}_rear', pos=[bx_mid, y_slot_b, z_drop - 0.010])
      r_body.mass = 2.5
      r_body.ipos = [0.0, -0.5 * leaf_w, 0.0]
      r_body.inertia = [0.04, 0.08, 0.08]
      r_body.add_joint(
          name=f'pocket_door_{b_idx}_rear_hinge',
          type=mujoco.mjtJoint.mjJNT_HINGE,
          axis=[1.0, 0.0, 0.0],
          limited=True,
          range=[-0.02, 1.52],
          damping=3.5,
          armature=0.05,
      )
      _add_visual_box(r_body, f'pocket_door_{b_idx}_rear_leaf', (0.0, -0.5 * leaf_w, 0.0), (bx_half, 0.5 * leaf_w, 0.010), 'mat_hatch_door')
      _add_visual_box(r_body, f'pocket_door_{b_idx}_rear_lip', (0.0, -(leaf_w - 0.004), -0.006), (bx_half, 0.005, 0.005), 'mat_slot_trim')
      _add_pd_actuator(
          spec,
          f'pocket_door_{b_idx}_rear_act',
          f'pocket_door_{b_idx}_rear_hinge',
          140.0,
          22.0,
          (-80.0, 80.0),
          (-0.08, 1.55),
      )

  def _add_telescopic_mast_and_robot(
      self,
      spec: mujoco.MjSpec,
      carriage: mujoco.MjsBody,
      prefix: str,
      mast_prefix: str,
      rdef: RobotDef,
      finish_key: str,
      mat_prefix: str,
      saddle_mat: str,
      led_mat: str,
  ) -> None:
    """Attach either fixed direct-bolted flange (Option A1/A2) OR compact dual-X scissor lift (Option D/E)."""
    is_fixed = self._is_fixed_rail()
    lift_max = self._eff_lift_max()
    link_l = self._eff_scissor_link_len()
    plate_hx = 0.175 if is_fixed else max(0.185, 0.56 * link_l)
    x_pin = -0.48 * link_l
    z_top_pin = 0.105
    z_bot_pin = 0.015

    # Low-profile carriage saddle riding directly on twin linear rails (Z_local = +0.105 .. +0.135)
    _add_visual_box(carriage, f'{mast_prefix}saddle', (0.0, 0.0, 0.118), (plate_hx + 0.010, 0.136, 0.014), saddle_mat)
    for sx in (-0.118, 0.118):
      for sy in (-0.068, 0.068):
        _add_visual_box(
            carriage, f'{mast_prefix}truck_{sx:+.2f}_{sy:+.2f}', (sx, sy, 0.134), (0.042, 0.022, 0.012), 'mat_ss_frame'
        )
    _add_visual_box(carriage, f'{mast_prefix}status_led', (0.0, -0.140, 0.118), (0.130, 0.005, 0.006), led_mat)
    if is_fixed:
      # Solid direct-bolted stainless flange neck (ZERO vertical lift mast, ZERO scissor flex!)
      _add_visual_cyl(carriage, f'{mast_prefix}direct_neck', (0.0, 0.0, 0.056), (0.094, 0.048), 'mat_ss_frame')
    else:
      # Compact horizontal lead-screw + flat brushless Z-drive tucked inside the 10 cm carriage
      _add_visual_cyl(
          carriage,
          f'{mast_prefix}leadscrew',
          (0.0, 0.0, 0.106),
          (0.009, plate_hx - 0.010),
          'mat_chrome_rail',
          quat=(0.70710678, 0.0, 0.70710678, 0.0),
      )
      _add_visual_cyl(
          carriage,
          f'{mast_prefix}z_motor',
          (plate_hx + 0.010, 0.0, 0.106),
          (0.024, 0.036),
          'mat_dark_anodized',
          quat=(0.70710678, 0.0, 0.70710678, 0.0),
      )
      for sy_tag, sy in (('f', -0.120), ('b', 0.120)):
        _add_visual_box(carriage, f'{mast_prefix}top_track_{sy_tag}', (0.0, sy, 0.106), (plate_hx, 0.015, 0.008), 'mat_dark_anodized')
    carriage.add_geom(
        name=f'{mast_prefix}carriage_col',
        type=mujoco.mjtGeom.mjGEOM_BOX,
        pos=[0.0, 0.0, 0.120],
        size=[plate_hx, 0.130, 0.018],
        contype=1,
        conaffinity=1,
        group=3,
        rgba=[0.95, 0.55, 0.15, 0.40],
    )

    # Prismatic Z-lift plate (locked at 0.000..0.002 m in fixed-rail Option A1/A2; 0..lift_max in scissor/pocket)
    plate_name = f'{mast_prefix}lift_plate'
    lift_jname = f'{mast_prefix}lift_z_slide'
    plate = carriage.add_body(name=plate_name, pos=[0.0, 0.0, 0.0])
    plate.mass = 9.0
    plate.ipos = [0.0, 0.0, 0.012]
    plate.inertia = [0.06, 0.06, 0.08]
    plate.add_joint(
        name=lift_jname,
        type=mujoco.mjtJoint.mjJNT_SLIDE,
        axis=[0.0, 0.0, -1.0],
        limited=True,
        range=[0.0, lift_max],
        damping=95.0,
        armature=2.2,
        frictionloss=2.0,
    )
    if not is_fixed:
      _add_visual_box(plate, f'{mast_prefix}bot_plate', (0.0, 0.0, 0.014), (plate_hx, 0.140, 0.009), saddle_mat)
      for sy_tag, sy in (('f', -0.120), ('b', 0.120)):
        _add_visual_box(plate, f'{mast_prefix}bot_track_{sy_tag}', (0.0, sy, 0.022), (plate_hx - 0.004, 0.015, 0.006), 'mat_dark_anodized')
    _add_visual_cyl(plate, f'{mast_prefix}robot_flange', (0.0, 0.0, 0.006), (0.104, 0.009), 'mat_dark_anodized' if is_fixed else 'mat_ss_frame')
    spec.add_exclude(bodyname1=carriage.name, bodyname2=plate_name)
    spec.add_exclude(bodyname1='world', bodyname2=plate_name)
    _add_pd_actuator(
        spec,
        f'{mast_prefix}lift_z_act',
        lift_jname,
        LIFT_SERVO_KP,
        LIFT_SERVO_KV,
        (-LIFT_SERVO_FMAX, LIFT_SERVO_FMAX),
        (-0.30, lift_max + 0.30),
    )

    if is_fixed:
      # Invisible kinematic placeholders keep joint resolution uniform without any scissor visual geometry
      for t in ('t1a', 't1b', 't2a', 't2b'):
        b = carriage.add_body(name=f'{mast_prefix}scis_{t}', pos=[0.0, 0.0, 0.115])
        b.mass = 0.01
        b.inertia = [1e-4, 1e-4, 1e-4]
        jn = f'{mast_prefix}scis_{t}_j'
        b.add_joint(name=jn, type=mujoco.mjtJoint.mjJNT_HINGE, axis=[0.0, 1.0, 0.0], limited=True, range=[-0.1, 0.1])
        _add_pd_actuator(spec, f'{jn}_act', jn, 20.0, 2.0, (-5.0, 5.0), (-0.1, 0.1))
    else:
      # Articulated 2-Tier Dual-X Brushed-Steel Scissor Linkage (Option D ref / Option E pocket)
      def _add_scissor_bar(parent_b, b_name, j_name, pos, bar_cx, y_off, pin_xs):
        b = parent_b.add_body(name=b_name, pos=list(pos))
        b.mass = 0.05
        b.ipos = [bar_cx, 0.0, 0.0]
        b.inertia = [0.001, 0.001, 0.001]
        b.add_joint(
            name=j_name,
            type=mujoco.mjtJoint.mjJNT_HINGE,
            axis=[0.0, 1.0, 0.0],
            limited=True,
            range=[-3.0, 3.0],
            damping=0.4,
            armature=0.01,
        )
        for sgn, stag in ((-1.0, 'f'), (1.0, 'b')):
          _add_visual_box(b, f'{b_name}_bar_{stag}', (bar_cx, sgn * y_off, 0.0), (0.5 * link_l, 0.007, 0.014), 'mat_chrome_rail')
        for p_idx, px_loc in enumerate(pin_xs):
          _add_visual_cyl(
              b,
              f'{b_name}_pin{p_idx}',
              (px_loc, 0.0, 0.0),
              (0.008, 0.140),
              'mat_dark_anodized',
              quat=(0.70710678, 0.70710678, 0.0, 0.0),
          )
        _add_pd_actuator(spec, f'{j_name}_act', j_name, 200.0, 8.0, (-40.0, 40.0), (-3.0, 3.0))
        return b

      t1a = _add_scissor_bar(carriage, f'{mast_prefix}scis_t1a', f'{mast_prefix}scis_t1a_j', (x_pin, 0.0, z_top_pin), 0.5 * link_l, 0.112, (0.0, 0.5 * link_l, link_l))
      _add_scissor_bar(t1a, f'{mast_prefix}scis_t1b', f'{mast_prefix}scis_t1b_j', (0.5 * link_l, 0.0, 0.0), 0.0, 0.128, (-0.5 * link_l, 0.5 * link_l))
      t2a = _add_scissor_bar(plate, f'{mast_prefix}scis_t2a', f'{mast_prefix}scis_t2a_j', (x_pin, 0.0, z_bot_pin), 0.5 * link_l, 0.112, (0.0, 0.5 * link_l))
      _add_scissor_bar(t2a, f'{mast_prefix}scis_t2b', f'{mast_prefix}scis_t2b_j', (0.5 * link_l, 0.0, 0.0), 0.0, 0.128, (0.5 * link_l,))

    # Attach styled inverted cobot cleanly to bottom of flat scissor lift plate
    robot_spec = _prepare_styled_robot(rdef, finish_key, mat_prefix)
    arm_frame = plate.add_frame(pos=[0.0, 0.0, 0.0], quat=[0.0, 1.0, 0.0, 0.0])
    spec.attach(robot_spec, frame=arm_frame, prefix=prefix)

    # Exclude bolted flange + carriage contacts with robot base/shoulder
    for mast_body in (carriage.name, plate_name):
      spec.add_exclude(bodyname1=mast_body, bodyname2=f'{prefix}{rdef.base_body}')
      spec.add_exclude(bodyname1=mast_body, bodyname2=f'{prefix}{rdef.shoulder_body}')

  def _add_ceiling_gantry_single(
      self,
      spec: mujoco.MjSpec,
      world: mujoco.MjsBody,
      rdef: RobotDef,
      finish_key: str,
  ) -> None:
    """Build the 8-DOF ceiling rail (X-rail + motorized Z-lift + 6-DOF inverted cobot)."""
    self._add_gantry_beam_structure(world)
    self._add_ceiling_pocket_enclosure(spec, world)
    ry = float(self.rail_y_m)
    zm = self._eff_rail_z()

    carriage = world.add_body(name='gantry_carriage', pos=[0.0, ry, zm])
    carriage.mass = 22.0
    carriage.ipos = [0.0, 0.0, 0.11]
    carriage.inertia = [0.35, 0.42, 0.48]
    carriage.add_joint(
        name='gantry_rail_slide',
        type=mujoco.mjtJoint.mjJNT_SLIDE,
        axis=[1.0, 0.0, 0.0],
        limited=True,
        range=list(RAIL_TRAVEL_RANGE),
        damping=65.0,
        armature=1.8,
        frictionloss=2.5,
    )
    saddle_mat = 'mat_gantry_white' if self.gantry_finish == 'white' else 'mat_dark_anodized'
    self._add_telescopic_mast_and_robot(
        spec,
        carriage,
        prefix='arm/',
        mast_prefix='gantry_',
        rdef=rdef,
        finish_key=finish_key,
        mat_prefix='cobot',
        saddle_mat=saddle_mat,
        led_mat='mat_gantry_led',
    )

    _add_pd_actuator(
        spec,
        'gantry_rail_act',
        'gantry_rail_slide',
        RAIL_SERVO_KP,
        RAIL_SERVO_KV,
        (-RAIL_SERVO_FMAX, RAIL_SERVO_FMAX),
        (RAIL_TRAVEL_RANGE[0] - 0.15, RAIL_TRAVEL_RANGE[1] + 0.15),
    )
    for idx, (kp, kv, fmax) in enumerate(ARM_SERVO_SPECS):
      _add_pd_actuator(
          spec, f'arm_j{idx + 1}_act', f'arm/{rdef.joints[idx]}', kp, kv, (-fmax, fmax)
      )

  def _add_ceiling_finish_lineup(
      self,
      spec: mujoco.MjSpec,
      world: mujoco.MjsBody,
  ) -> None:
    """Mount 3 inverted cobots side-by-side with independent motorized Z-lift masts."""
    self._add_gantry_beam_structure(world)
    self._add_ceiling_pocket_enclosure(spec, world)
    ry = float(self.rail_y_m)
    zm = self._eff_rail_z()

    slugs = (
        MIXED_FLEET_SLUGS
        if self.robot_model == 'mixed_fleet'
        else (self.robot_model, self.robot_model, self.robot_model)
    )
    saddle_by_finish = {
        'white': 'mat_gantry_white',
        'steel': 'mat_ss_frame',
        'anodized_black': 'mat_gantry_black',
    }
    swatch_by_finish = {
        'white': 'mat_swatch_white',
        'steel': 'mat_swatch_steel',
        'anodized_black': 'mat_swatch_black',
    }

    for idx, ((fin_key, x_pos, _), slug) in enumerate(zip(LINEUP_STATIONS, slugs)):
      rdef = ROBOT_DEFS[slug]
      prefix = f'arm{idx}/'
      mast_prefix = f'lineup_{idx}_'
      car_name = f'lineup_carriage_{idx}'
      carriage = world.add_body(name=car_name, pos=[x_pos, ry, zm])
      self._add_telescopic_mast_and_robot(
          spec,
          carriage,
          prefix=prefix,
          mast_prefix=mast_prefix,
          rdef=rdef,
          finish_key=fin_key,
          mat_prefix=f'fin{idx}',
          saddle_mat=saddle_by_finish[fin_key],
          led_mat=swatch_by_finish[fin_key],
      )
      for j_idx, (kp, kv, fmax) in enumerate(ARM_SERVO_SPECS):
        _add_pd_actuator(
            spec,
            f'arm{idx}_j{j_idx + 1}_act',
            f'{prefix}{rdef.joints[j_idx]}',
            kp,
            kv,
            (-fmax, fmax),
        )

  def build_spec(self) -> mujoco.MjSpec:
    """Build the open-sided Filament PBR Bakery Workcell MjSpec."""
    tex_paths = _ensure_procedural_textures()

    spec = mujoco.MjSpec()
    spec.modelname = 'seams_pantry_bakery_workcell'
    spec.compiler.degree = False
    spec.compiler.autolimits = True
    spec.option.timestep = 0.002
    spec.option.integrator = mujoco.mjtIntegrator.mjINT_IMPLICITFAST

    spec.visual.global_.azimuth = -102.0
    spec.visual.global_.elevation = -14.0
    spec.visual.global_.fovy = 45.0
    spec.visual.global_.offwidth = 1280
    spec.visual.global_.offheight = 720
    spec.visual.quality.shadowsize = 2048
    spec.visual.quality.offsamples = 4
    spec.visual.headlight.active = 0

    # Filament PBR post-processing
    spec.add_text(name='filament.cg.tone_mapping', data=self.tone_mapping)
    spec.add_numeric(name='filament.cg.exposure', data=[float(self.exposure)])
    spec.add_numeric(name='filament.cg.contrast', data=[1.06])
    spec.add_numeric(name='filament.cg.saturation', data=[1.05])
    spec.add_numeric(name='filament.ao.enabled', data=[1.0 if self.ssao_enabled else 0.0])
    spec.add_text(name='filament.ao.quality', data='high')
    spec.add_numeric(name='filament.ao.bent_normals', data=[1.0])
    spec.add_numeric(name='filament.ao.ssct', data=[1.0])
    spec.add_numeric(name='filament.bloom.enabled', data=[1.0 if self.bloom_enabled else 0.0])
    spec.add_numeric(name='filament.bloom.strength', data=[float(self.bloom_strength)])
    spec.add_text(name='filament.bloom.quality', data='medium')
    spec.add_text(name='filament.shadows.type', data='pcf')
    spec.add_numeric(name='filament.shadows.map_size', data=[2048.0])
    spec.add_numeric(name='filament.clear_color', data=[0.74, 0.77, 0.81, 1.0])

    # Textures
    spec.add_texture(
        name='bakery_skybox',
        type=mujoco.mjtTexture.mjTEXTURE_SKYBOX,
        builtin=mujoco.mjtBuiltin.mjBUILTIN_GRADIENT,
        rgb1=[0.84, 0.87, 0.91],
        rgb2=[0.54, 0.57, 0.61],
        width=256,
        height=1536,
    )
    spec.add_texture(
        name='bakery_ibl_cube',
        type=mujoco.mjtTexture.mjTEXTURE_CUBE,
        file=str(tex_paths['ibl']),
        gridsize=[6, 1],
        gridlayout='RLUDFB......',
        colorspace=mujoco.mjtColorSpace.mjCOLORSPACE_SRGB,
    )
    spec.add_texture(
        name='bakery_floor_tex',
        type=mujoco.mjtTexture.mjTEXTURE_2D,
        file=str(tex_paths['floor']),
        colorspace=mujoco.mjtColorSpace.mjCOLORSPACE_SRGB,
    )
    spec.add_texture(
        name='bakery_subway_tex',
        type=mujoco.mjtTexture.mjTEXTURE_2D,
        file=str(tex_paths['subway']),
        colorspace=mujoco.mjtColorSpace.mjCOLORSPACE_SRGB,
    )
    spec.add_texture(
        name='zone_tape_tex',
        type=mujoco.mjtTexture.mjTEXTURE_2D,
        file=str(tex_paths['tape']),
        colorspace=mujoco.mjtColorSpace.mjCOLORSPACE_SRGB,
    )
    ss_hl = OVEN_DIR / 'mbco4-stainless-hl.png'
    ss_orm = OVEN_DIR / 'mbco4-stainless-orm.png'
    if ss_hl.is_file():
      spec.add_texture(
          name='kitchen_ss_hl',
          type=mujoco.mjtTexture.mjTEXTURE_2D,
          file=str(ss_hl),
          colorspace=mujoco.mjtColorSpace.mjCOLORSPACE_SRGB,
      )
    if ss_orm.is_file():
      spec.add_texture(
          name='kitchen_ss_orm',
          type=mujoco.mjtTexture.mjTEXTURE_2D,
          file=str(ss_orm),
          colorspace=mujoco.mjtColorSpace.mjCOLORSPACE_LINEAR,
      )

    # PBR materials
    mat_floor = spec.add_material(
        name='mat_floor_tile',
        rgba=[1.0, 1.0, 1.0, 1.0],
        metallic=0.0,
        roughness=0.26,
        reflectance=0.14,
        texrepeat=[1.25, 1.25],
        texuniform=True,
    )
    mat_floor.textures[mujoco.mjtTextureRole.mjTEXROLE_RGB] = 'bakery_floor_tex'

    mat_subway = spec.add_material(
        name='mat_subway_wall',
        rgba=[1.0, 1.0, 1.0, 1.0],
        metallic=0.0,
        roughness=0.18,
        texrepeat=[1.8, 1.8],
        texuniform=True,
    )
    mat_subway.textures[mujoco.mjtTextureRole.mjTEXROLE_RGB] = 'bakery_subway_tex'

    mat_tape = spec.add_material(
        name='mat_zone_tape',
        rgba=[1.0, 1.0, 1.0, 1.0],
        metallic=0.0,
        roughness=0.38,
        texrepeat=[2.5, 2.5],
        texuniform=True,
    )
    mat_tape.textures[mujoco.mjtTextureRole.mjTEXROLE_RGB] = 'zone_tape_tex'

    mat_ss = spec.add_material(
        name='mat_kitchen_stainless',
        rgba=[0.84, 0.86, 0.89, 1.0],
        metallic=1.0 if ss_orm.is_file() else 0.88,
        roughness=1.0 if ss_orm.is_file() else 0.24,
        texrepeat=[1.6, 1.6],
        texuniform=True,
    )
    if ss_hl.is_file():
      mat_ss.textures[mujoco.mjtTextureRole.mjTEXROLE_RGB] = 'kitchen_ss_hl'
    if ss_orm.is_file():
      mat_ss.textures[mujoco.mjtTextureRole.mjTEXROLE_ORM] = 'kitchen_ss_orm'

    spec.add_material(name='mat_ss_frame', rgba=[0.74, 0.77, 0.80, 1.0], metallic=0.90, roughness=0.28)
    spec.add_material(name='mat_chrome_rail', rgba=[0.88, 0.90, 0.93, 1.0], metallic=0.96, roughness=0.12)
    spec.add_material(name='mat_gantry_white', rgba=[0.94, 0.94, 0.93, 1.0], metallic=0.05, roughness=0.26)
    spec.add_material(name='mat_gantry_black', rgba=[0.10, 0.11, 0.13, 1.0], metallic=0.82, roughness=0.26)
    spec.add_material(name='mat_plaster_wall', rgba=[0.86, 0.85, 0.82, 1.0], metallic=0.0, roughness=0.84)
    spec.add_material(name='mat_dark_anodized', rgba=[0.22, 0.24, 0.28, 1.0], metallic=0.65, roughness=0.30)
    spec.add_material(name='mat_warm_oak', rgba=[0.56, 0.39, 0.24, 1.0], metallic=0.0, roughness=0.52)
    spec.add_material(name='mat_led_bay', rgba=[1.0, 0.97, 0.91, 1.0], metallic=0.0, roughness=0.15, emission=1.0)
    spec.add_material(name='mat_gantry_led', rgba=[0.16, 0.88, 0.76, 1.0], metallic=0.0, roughness=0.12, emission=0.95)
    spec.add_material(name='mat_swatch_white', rgba=[0.98, 0.98, 0.97, 1.0], metallic=0.0, roughness=0.18, emission=0.45)
    spec.add_material(name='mat_swatch_steel', rgba=[0.80, 0.85, 0.92, 1.0], metallic=0.92, roughness=0.16, emission=0.25)
    spec.add_material(name='mat_swatch_black', rgba=[0.24, 0.26, 0.30, 1.0], metallic=0.75, roughness=0.24, emission=0.10)
    spec.add_material(name='mat_gantry_amber', rgba=[0.90, 0.48, 0.10, 1.0], metallic=0.20, roughness=0.32)
    spec.add_material(name='mat_pastry_gold', rgba=[0.82, 0.52, 0.18, 1.0], metallic=0.0, roughness=0.46)
    spec.add_material(name='mat_pastry_crust', rgba=[0.66, 0.36, 0.11, 1.0], metallic=0.0, roughness=0.52)
    spec.add_material(name='mat_aluminum_pan', rgba=[0.76, 0.78, 0.81, 1.0], metallic=0.88, roughness=0.25)
    spec.add_material(name='mat_cobot_pearl', rgba=[0.91, 0.92, 0.94, 1.0], metallic=0.22, roughness=0.24)
    # Recessed ceiling pocket, drop ceiling, flush doors, and live X-Ray cutaway materials
    spec.add_material(name='mat_raw_concrete', rgba=[0.66, 0.68, 0.70, 1.0], metallic=0.0, roughness=0.86)
    spec.add_material(name='mat_drop_ceiling', rgba=[0.93, 0.93, 0.91, 1.0], metallic=0.0, roughness=0.58)
    spec.add_material(name='mat_drop_ceiling_front', rgba=[0.93, 0.93, 0.91, 1.0], metallic=0.0, roughness=0.58)
    spec.add_material(name='mat_hatch_door', rgba=[0.90, 0.91, 0.92, 1.0], metallic=0.05, roughness=0.38)
    spec.add_material(name='mat_pocket_liner', rgba=[0.16, 0.18, 0.21, 1.0], metallic=0.45, roughness=0.44)
    spec.add_material(name='mat_pocket_front', rgba=[0.16, 0.18, 0.21, 1.0], metallic=0.45, roughness=0.44)
    spec.add_material(name='mat_slot_trim', rgba=[0.42, 0.45, 0.50, 1.0], metallic=0.82, roughness=0.26)
    spec.add_material(name='mat_portal_steel', rgba=[0.14, 0.16, 0.19, 1.0], metallic=0.78, roughness=0.28)
    spec.add_material(name='mat_portal_baseplate', rgba=[0.40, 0.43, 0.48, 1.0], metallic=0.86, roughness=0.26)
    mat_cf_tile = spec.add_material(
        name='mat_cframe_tile_skin',
        rgba=[1.0, 1.0, 1.0, 1.0],
        metallic=0.0,
        roughness=0.18,
        texrepeat=[0.4, 1.8],
        texuniform=True,
    )
    mat_cf_tile.textures[mujoco.mjtTextureRole.mjTEXROLE_RGB] = 'bakery_subway_tex'
    spec.add_material(name='mat_cframe_plaster_skin', rgba=[0.88, 0.87, 0.84, 1.0], metallic=0.0, roughness=0.82)

    world = spec.worldbody
    is_pocket = self._is_pocket()
    wall_top_z = self._eff_slab_z()
    light_z = (DROP_CEILING_Z - 0.05) if is_pocket else min(2.84, wall_top_z - 0.06)

    # --- 1. Photometric Lighting Rig & Cubemap IBL ---
    world.add_light(
        name='env_ibl',
        type=mujoco.mjtLightType.mjLIGHT_IMAGE,
        texture='bakery_ibl_cube',
        intensity=float(self.ibl_intensity),
    )
    world.add_light(
        name='bay_key_center',
        type=mujoco.mjtLightType.mjLIGHT_SPOT,
        pos=[0.20, -1.55, light_z],
        dir=[0.04, 0.36, -0.93],
        diffuse=[1.0, 0.97, 0.93],
        intensity=float(self.bay_intensity),
        cutoff=68.0,
        exponent=1.5,
        bulbradius=0.14,
        castshadow=True,
    )
    world.add_light(
        name='bay_oven_accent',
        type=mujoco.mjtLightType.mjLIGHT_SPOT,
        pos=[0.75, -1.20, light_z - 0.02],
        dir=[-0.06, 0.42, -0.90],
        diffuse=[1.0, 0.95, 0.88],
        intensity=float(self.bay_intensity * 0.78),
        cutoff=58.0,
        exponent=1.7,
        bulbradius=0.10,
        castshadow=True,
    )
    world.add_light(
        name='bay_prep_fill',
        type=mujoco.mjtLightType.mjLIGHT_SPOT,
        pos=[-0.95, -1.15, light_z - 0.01],
        dir=[0.05, 0.26, -0.96],
        diffuse=[0.94, 0.97, 1.0],
        intensity=float(self.bay_intensity * 0.72),
        cutoff=64.0,
        exponent=1.5,
        bulbradius=0.12,
        castshadow=False,
    )
    world.add_light(
        name='bay_rack_fill',
        type=mujoco.mjtLightType.mjLIGHT_SPOT,
        pos=[1.55, -1.15, light_z - 0.01],
        dir=[-0.04, 0.28, -0.96],
        diffuse=[0.98, 0.97, 0.95],
        intensity=float(self.bay_intensity * 0.72),
        cutoff=62.0,
        exponent=1.5,
        bulbradius=0.12,
        castshadow=False,
    )
    world.add_light(
        name='side_daylight_fill',
        type=mujoco.mjtLightType.mjLIGHT_DIRECTIONAL,
        pos=[-2.8, -0.6, 2.0],
        dir=[0.80, 0.25, -0.54],
        diffuse=[0.88, 0.93, 1.0],
        intensity=float(self.bay_intensity * 0.35),
        castshadow=False,
    )
    world.add_light(
        name='front_studio_fill',
        type=mujoco.mjtLightType.mjLIGHT_DIRECTIONAL,
        pos=[0.3, -3.6, 2.2],
        dir=[-0.04, 0.86, -0.50],
        diffuse=[1.0, 0.98, 0.96],
        intensity=float(self.bay_intensity * 0.34),
        castshadow=False,
    )
    world.add_light(
        name='oven_chamber_halogen',
        type=mujoco.mjtLightType.mjLIGHT_POINT,
        pos=[OVEN_POS[0] - 0.16, OVEN_POS[1] - 0.10, OVEN_POS[2] + 0.38],
        diffuse=[1.0, 0.82, 0.48],
        intensity=320.0,
        range=0.85,
        bulbradius=0.02,
        castshadow=False,
    )
    if is_pocket or self._is_fixed_rail():
      world.add_light(
          name='ceiling_bounce_fill',
          type=mujoco.mjtLightType.mjLIGHT_DIRECTIONAL,
          pos=[0.2, -2.0, 0.8],
          dir=[0.0, 0.30, 0.95],
          diffuse=[0.98, 0.96, 0.92],
          intensity=float(self.bay_intensity * 0.28),
          castshadow=False,
      )
    if is_pocket:
      for idx, lx in enumerate((-0.65, 0.60, 1.55), 1):
        world.add_light(
            name=f'pocket_void_fill_{idx}',
            type=mujoco.mjtLightType.mjLIGHT_POINT,
            pos=[lx, float(self.rail_y_m) - 0.18, DROP_CEILING_Z + 0.32],
            diffuse=[0.95, 0.97, 1.0],
            intensity=420.0,
            range=2.2,
            bulbradius=0.06,
            castshadow=False,
        )

    # --- 2. Named Cameras for 360-deg Open Inspection (framed for compact retail ceiling!) ---
    world.add_camera(
        name='finish_lineup',
        pos=[0.36, -4.22, 1.54],
        xyaxes=[1.0, 0.0, 0.0, 0.0, 0.02, 0.9998],
    )
    world.add_camera(
        name='hero_3_4',
        pos=[-2.32, -3.76, 1.74],
        xyaxes=[0.85, -0.52, 0.0, 0.05, 0.08, 0.995],
    )
    world.add_camera(
        name='ceiling_void_cutaway',
        pos=[-1.22, -2.92, 2.58 if is_pocket else 2.24],
        xyaxes=[0.84, -0.54, 0.0, 0.03, 0.05, 0.998],
    )
    world.add_camera(
        name='side_profile',
        pos=[-3.52, -0.48, 1.66],
        xyaxes=[0.0, -1.0, 0.0, 0.07, 0.0, 0.997],
    )
    world.add_camera(
        name='oven_closeup',
        pos=[0.66, -1.85, 1.56],
        xyaxes=[0.99, 0.12, 0.0, -0.02, 0.14, 0.990],
    )
    world.add_camera(
        name='cooling_rack_view',
        pos=[2.65, -2.35, 1.82],
        xyaxes=[0.78, 0.62, 0.0, -0.11, 0.14, 0.984],
    )
    world.add_camera(
        name='overhead_bay',
        pos=[0.25, -0.65, 3.85],
        xyaxes=[1.0, 0.0, 0.0, 0.0, 0.97, 0.24],
    )

    # --- 3. Floor, Safety Zone Tape & Back Tiled Wall ONLY (No Side Walls!) ---
    world.add_geom(
        name='bakery_floor',
        type=mujoco.mjtGeom.mjGEOM_PLANE,
        size=[6.0, 6.0, 0.05],
        material='mat_floor_tile',
        contype=1,
        conaffinity=1,
        condim=4,
        friction=[0.7, 0.015, 0.003],
    )

    z_tape = 0.0012
    tape_w = 0.035
    for tname, tpos, tsize in (
        ('zone_tape_front', (0.15, -1.45, z_tape), (1.85, tape_w, 0.0006)),
        ('zone_tape_back', (0.15, 0.88, z_tape), (1.85, tape_w, 0.0006)),
        ('zone_tape_left', (-1.68, -0.285, z_tape), (tape_w, 1.18, 0.0006)),
        ('zone_tape_right', (1.98, -0.285, z_tape), (tape_w, 1.18, 0.0006)),
    ):
      _add_visual_box(world, tname, tpos, tsize, 'mat_zone_tape')

    # Keep ONLY the rear tiled backsplash wall (open left, right, and front for easy 3D inspection!)
    rear_quat = (0.70710678, 0.70710678, 0.0, 0.0)
    wall_half_x = 2.40
    wall_x_mid = 0.22
    _add_visual_box(world, 'wall_rear_kick', (wall_x_mid, 1.03, 0.06), (wall_half_x, 0.012, 0.06), 'mat_ss_frame')
    _add_visual_box(world, 'wall_rear_subway', (wall_x_mid, 1.05, 0.88), (wall_half_x, 0.76, 0.02), 'mat_subway_wall', quat=rear_quat)
    _add_visual_box(world, 'wall_rear_trim', (wall_x_mid, 1.035, 1.66), (wall_half_x, 0.018, 0.025), 'mat_warm_oak')
    upper_h = 0.5 * (wall_top_z - 1.68)
    _add_visual_box(world, 'wall_rear_upper', (wall_x_mid, 1.06, 1.68 + upper_h), (wall_half_x, 0.02, upper_h), 'mat_plaster_wall')
    _add_visual_box(world, 'wall_rear_ceiling_trim', (wall_x_mid, 1.032, wall_top_z - 0.012), (wall_half_x, 0.016, 0.012), 'mat_slot_trim')

    # Commercial stainless canopy exhaust hood over the Maruzen oven
    _add_visual_box(world, 'hood_canopy_body', (0.58, 0.38, 2.08), (0.56, 0.44, 0.14), 'mat_kitchen_stainless')
    _add_visual_box(world, 'hood_canopy_lip', (0.58, 0.38, 1.93), (0.57, 0.45, 0.015), 'mat_ss_frame')
    duct_h = max(0.04, 0.5 * (wall_top_z - 2.22))
    _add_visual_cyl(world, 'hood_duct_riser', (0.58, 0.55, 2.22 + duct_h), (0.11, duct_h), 'mat_ss_frame')

    # Overhead commercial kitchen LED bay fixtures (flush on drop ceiling in pocket mode, or 2.65 m ceiling in open mode)
    led_z = (DROP_CEILING_Z - 0.020) if is_pocket else (wall_top_z - 0.018)
    for b_idx, (bx, by) in enumerate(((-0.75, -0.14), (0.55, -0.14), (1.55, -0.14)), 1):
      _add_visual_box(world, f'ceiling_bay_housing_{b_idx}', (bx, by, led_z), (0.46, 0.09, 0.014), 'mat_dark_anodized')
      _add_visual_box(world, f'ceiling_bay_led_{b_idx}', (bx, by, led_z - 0.016), (0.42, 0.070, 0.005), 'mat_led_bay')

    # --- 4. Stainless Prep Table ---
    px, py, _ = PREP_TABLE_POS
    _add_visual_box(world, 'prep_table_top_vis', (px, py, 0.832), (0.54, 0.36, 0.018), 'mat_kitchen_stainless')
    _add_visual_box(world, 'prep_table_backsplash', (px, py + 0.345, 0.895), (0.54, 0.015, 0.045), 'mat_kitchen_stainless')
    _add_visual_box(world, 'prep_table_undershelf', (px, py, 0.22), (0.49, 0.31, 0.014), 'mat_ss_frame')
    for lx in (-0.49, 0.49):
      for ly in (-0.31, 0.31):
        _add_visual_cyl(world, f'prep_leg_{lx:+.2f}_{ly:+.2f}', (px + lx, py + ly, 0.41), (0.020, 0.41), 'mat_ss_frame')
    world.add_geom(
        name='prep_table_top_col',
        type=mujoco.mjtGeom.mjGEOM_BOX,
        pos=[px, py, 0.832],
        size=[0.54, 0.36, 0.018],
        contype=1,
        conaffinity=1,
        group=3,
        rgba=[0.20, 0.75, 0.35, 0.40],
    )
    _add_visual_box(world, 'prep_silicone_mat', (px - 0.24, py - 0.02, 0.8515), (0.20, 0.16, 0.0015), 'mat_warm_oak')
    _add_visual_cyl(world, 'prep_mixing_bowl', (px - 0.34, py + 0.16, 0.91), (0.10, 0.06), 'mat_ss_frame')

    # Stainless tray staging cradle on right half of prep table (Z_top = 0.900 m, 360 mm open fork tunnel!)
    cx_p, cy_p, _ = PREP_TRAY_WORLD
    cradle_h = PREP_CRADLE_TOP_Z - 0.850  # 0.050 m
    for side, sx in (('l', -0.193), ('r', +0.193)):
      _add_visual_box(world, f'prep_cradle_rail_{side}', (cx_p + sx, cy_p, 0.850 + 0.5 * cradle_h), (0.013, 0.155, 0.5 * cradle_h), 'mat_ss_frame')
      world.add_geom(
          name=f'prep_cradle_rail_col_{side}',
          type=mujoco.mjtGeom.mjGEOM_BOX,
          pos=[cx_p + sx, cy_p, 0.850 + 0.5 * cradle_h],
          size=[0.013, 0.155, 0.5 * cradle_h],
          contype=1,
          conaffinity=1,
          group=3,
          friction=[0.60, 0.015, 0.003],
          rgba=[0.25, 0.55, 0.90, 0.45],
      )
      gx = sx + (-0.015 if side == 'l' else +0.015)
      _add_visual_box(world, f'prep_cradle_guide_{side}', (cx_p + gx, cy_p, PREP_CRADLE_TOP_Z + 0.008), (0.003, 0.152, 0.008), 'mat_ss_frame')
    _add_visual_box(world, 'prep_cradle_stop', (cx_p, cy_p + 0.158, PREP_CRADLE_TOP_Z + 0.010), (0.208, 0.005, 0.012), 'mat_ss_frame')
    world.add_geom(
        name='prep_cradle_stop_col',
        type=mujoco.mjtGeom.mjGEOM_BOX,
        pos=[cx_p, cy_p + 0.158, PREP_CRADLE_TOP_Z + 0.010],
        size=[0.208, 0.005, 0.012],
        contype=1,
        conaffinity=1,
        group=3,
        rgba=[0.25, 0.55, 0.90, 0.45],
    )

    # --- 5. Commercial Stainless Oven Stand ---
    ox, oy, oz = OVEN_POS
    _add_visual_box(world, 'oven_stand_top_vis', (ox, oy, oz - 0.018), (0.40, 0.40, 0.018), 'mat_kitchen_stainless')
    _add_visual_box(world, 'oven_stand_shelf', (ox, oy, 0.18), (0.36, 0.36, 0.012), 'mat_ss_frame')
    for lx in (-0.36, 0.36):
      for ly in (-0.36, 0.36):
        _add_visual_cyl(world, f'oven_stand_leg_{lx:+.2f}_{ly:+.2f}', (ox + lx, oy + ly, 0.415), (0.022, 0.415), 'mat_ss_frame')
    for s_idx, sz in enumerate((0.36, 0.50, 0.64), 1):
      _add_visual_box(world, f'oven_stand_pan_{s_idx}', (ox, oy - 0.02, sz), (0.20, 0.15, 0.004), 'mat_aluminum_pan')
    world.add_geom(
        name='oven_stand_top_col',
        type=mujoco.mjtGeom.mjGEOM_BOX,
        pos=[ox, oy, oz - 0.018],
        size=[0.40, 0.40, 0.018],
        contype=1,
        conaffinity=1,
        group=3,
        rgba=[0.20, 0.75, 0.35, 0.40],
    )

    # --- 6. Baker's Cooling Speed Rack ---
    rx, ry, _ = COOLING_RACK_POS
    for lx in (-0.24, 0.24):
      for ly in (-0.30, 0.30):
        _add_visual_box(world, f'rack_post_{lx:+.2f}_{ly:+.2f}', (rx + lx, ry + ly, 0.88), (0.014, 0.014, 0.82), 'mat_ss_frame')
        world.add_geom(
            name=f'rack_post_col_{lx:+.2f}_{ly:+.2f}',
            type=mujoco.mjtGeom.mjGEOM_BOX,
            pos=[rx + lx, ry + ly, 0.88],
            size=[0.014, 0.014, 0.82],
            contype=1,
            conaffinity=1,
            group=3,
            rgba=[0.20, 0.75, 0.35, 0.35],
        )
        _add_visual_cyl(
            world,
            f'rack_caster_{lx:+.2f}_{ly:+.2f}',
            (rx + lx, ry + ly, 0.032),
            (0.032, 0.014),
            'mat_dark_anodized',
            quat=[0.7071, 0.0, 0.7071, 0.0],
        )
    _add_visual_box(world, 'rack_top_brace_f', (rx, ry - 0.30, 1.69), (0.25, 0.014, 0.014), 'mat_ss_frame')
    _add_visual_box(world, 'rack_top_brace_b', (rx, ry + 0.30, 1.69), (0.25, 0.014, 0.014), 'mat_ss_frame')
    for lvl in range(10):
      lz = 0.24 + lvl * 0.145
      for side, sx in (('l', -0.194), ('r', +0.194)):
        _add_visual_box(world, f'rack_rail_{lvl}_{side}', (rx + sx, ry, lz), (0.013, 0.285, 0.004), 'mat_ss_frame')
        world.add_geom(
            name=f'rack_rail_col_{lvl}_{side}',
            type=mujoco.mjtGeom.mjGEOM_BOX,
            pos=[rx + sx, ry, lz],
            size=[0.013, 0.285, 0.004],
            contype=1,
            conaffinity=1,
            group=3,
            friction=[0.60, 0.015, 0.003],
            rgba=[0.25, 0.55, 0.90, 0.45],
        )
      if lvl == 7:
        # Outer side alignment guides + rear tray stop on target Cooling Rack Slot #7
        for side, gx in (('l', -0.209), ('r', +0.209)):
          _add_visual_box(world, f'rack_slot7_guide_{side}', (rx + gx, ry, lz + 0.012), (0.003, 0.280, 0.010), 'mat_ss_frame')
        _add_visual_box(world, 'rack_slot7_stop', (rx, ry + 0.282, lz + 0.014), (0.208, 0.005, 0.014), 'mat_ss_frame')
      if lvl in (2, 4, 6, 8):
        _add_visual_box(world, f'rack_pan_{lvl}', (rx, ry, lz + 0.008), (0.20, 0.15, 0.004), 'mat_aluminum_pan')
        if self.pastry_load and lvl in (4, 6):
          _add_croissant_cluster(world, f'rack_{lvl}', lz + 0.012, 'mat_pastry_gold', 'mat_pastry_crust')
          for g in list(world.geoms):
            if g.name.startswith(f'rack_{lvl}_croissant_'):
              g.pos = [g.pos[0] + rx, g.pos[1] + ry, g.pos[2]]

    # --- 7. Attach Maruzen MBCO-4ME Oven ---
    oven_spec = mujoco.MjSpec.from_file(str(OVEN_MODEL_XML))
    oven_frame = world.add_frame(pos=list(OVEN_POS))
    spec.attach(oven_spec, frame=oven_frame, prefix='oven/')

    _add_pd_actuator(spec, 'oven_door_act', 'oven/mbco4_door_hinge', 180.0, 14.0, (-85.0, 85.0), (0.0, 1.92))
    _add_pd_actuator(spec, 'oven_handle_act', 'oven/mbco4_handle_latch', 25.0, 1.8, (-12.0, 12.0), (-0.52, 0.52))
    _add_vel_actuator(spec, 'oven_fan_act', 'oven/mbco4_fan_spin', 0.45, (-18.0, 18.0), (-190.0, 190.0))
    _add_pd_actuator(spec, 'oven_damper_act', 'oven/mbco4_damper_hinge', 22.0, 2.0, (-10.0, 10.0), (0.0, 0.785))

    # --- 8. Attach Removable Baking Tray ---
    tray_spec = mujoco.MjSpec.from_file(str(TRAY_MODEL_XML))
    tray_root = tray_spec.worldbody.first_body()
    tray_root.add_freejoint(name='tray_free')
    if self.pastry_load:
      tray_spec.add_material(name='tray_pastry_gold', rgba=[0.84, 0.54, 0.19, 1.0], metallic=0.0, roughness=0.44)
      tray_spec.add_material(name='tray_pastry_crust', rgba=[0.66, 0.36, 0.11, 1.0], metallic=0.0, roughness=0.52)
      _add_croissant_cluster(tray_root, 'tray', 0.003, 'tray_pastry_gold', 'tray_pastry_crust')
    tray_frame = world.add_frame(pos=list(OVEN_RAIL2_WORLD))
    spec.attach(tray_spec, frame=tray_frame, prefix='tray/')

    # --- 9. Mount Cobots (3-Finish Lineup OR Active Single-Arm Workcell) ---
    if self.scene_mode == 'finish_lineup':
      self._add_ceiling_finish_lineup(spec, world)
    else:
      slug = 'fairino-fr10' if self.robot_model == 'mixed_fleet' else self.robot_model
      rdef = ROBOT_DEFS[slug]
      if self.mount_mode == 'ceiling_rail':
        self._add_ceiling_gantry_single(spec, world, rdef, self.cobot_finish)
      else:
        ax, ay, az = ARM_BASE_POS
        _add_visual_box(world, 'robot_pedestal_base', (ax, ay, 0.025), (0.24, 0.24, 0.025), 'mat_dark_anodized')
        _add_visual_cyl(world, 'robot_pedestal_col', (ax, ay, az * 0.5), (0.12, az * 0.5 - 0.02), 'mat_dark_anodized')
        _add_visual_cyl(world, 'robot_pedestal_top', (ax, ay, az - 0.012), (0.145, 0.012), 'mat_ss_frame')
        world.add_geom(
            name='robot_pedestal_phys',
            type=mujoco.mjtGeom.mjGEOM_CYLINDER,
            pos=[ax, ay, az * 0.5],
            size=[0.125, az * 0.5],
            contype=1,
            conaffinity=1,
            group=3,
            rgba=[0.25, 0.55, 0.90, 0.40],
        )
        robot_spec = _prepare_styled_robot(rdef, self.cobot_finish, 'cobot')
        arm_frame = world.add_frame(pos=list(ARM_BASE_POS))
        spec.attach(robot_spec, frame=arm_frame, prefix='arm/')
        for idx, (kp, kv, fmax) in enumerate(ARM_SERVO_SPECS):
          _add_pd_actuator(
              spec, f'arm_j{idx + 1}_act', f'arm/{rdef.joints[idx]}', kp, kv, (-fmax, fmax)
          )

    return spec

  def _build_demo_schedule(self, model: mujoco.MjModel) -> None:
    """Build 8-DOF (X-rail + motorized Z-lift + 6-DOF arm) schedule & ghost curve."""
    wp = self._waypoints
    segs: list[tuple] = []

    if self.mount_mode == 'ceiling_rail':
      rx_prep, l_prep, q_prep = wp['prep_table']
      _, l_prep_app, q_prep_app = wp['prep_approach']
      rx_oven, l_oven, q_oven_mouth = wp['oven_mouth']
      _, l_oven_ins, q_oven_ins = wp['oven_insert']
      rx_rack, l_rack, q_rack = wp['cooling_rack']
      _, l_rack_app, q_rack_app = wp['rack_approach']
      _, l_stow, q_stow = wp['home']

      v_lim = float(self.rail_max_vel)
      a_lim = float(self.rail_max_accel)

      if self.rail_mode == 'sequential':
        t_p2o = _rail_segment_duration(rx_oven - rx_prep, v_lim, a_lim)
        t_o2r = _rail_segment_duration(rx_rack - rx_oven, v_lim, a_lim)
        t_r2p = _rail_segment_duration(rx_prep - rx_rack, v_lim, a_lim)
        if self._is_pocket():
          l_clear = min(0.28, self._eff_lift_max())  # Straight vertical drop out of shallow slot before unfolding!
          _, _, q_ready = wp['ready_high']
          segs = [
              ('Prep: Open Slot & Drop Scissor', 1.1, rx_prep, rx_prep, l_stow, l_clear, q_stow, q_stow, True),
              ('Prep: Unfold High Above Table', 1.3, rx_prep, rx_prep, l_clear, l_clear, q_stow, q_ready, True),
              ('Prep: Lower to Approach', 1.3, rx_prep, rx_prep, l_clear, l_prep_app, q_ready, q_prep_app, True),
              ('Prep: Stage Tray', 1.1, rx_prep, rx_prep, l_prep_app, l_prep, q_prep_app, q_prep, True),
              ('Prep: Retract Clear', 1.0, rx_prep, rx_prep, l_prep, l_prep_app, q_prep, q_prep_app, True),
              ('Prep: Lift High Above Table', 1.3, rx_prep, rx_prep, l_prep_app, l_clear, q_prep_app, q_ready, True),
              ('Prep: Fold Parallel for Slot', 1.3, rx_prep, rx_prep, l_clear, l_clear, q_ready, q_stow, True),
              ('Prep: Retract into Ceiling Void', 1.1, rx_prep, rx_prep, l_clear, l_stow, q_stow, q_stow, True),
              ('Rail Slide Inside Ceiling: Prep -> Oven', t_p2o, rx_prep, rx_oven, l_stow, l_stow, q_stow, q_stow, False),
              ('Oven: Open Slot & Drop Scissor', 1.1, rx_oven, rx_oven, l_stow, l_clear, q_stow, q_stow, True),
              ('Oven: Unfold High Above Door', 1.3, rx_oven, rx_oven, l_clear, l_clear, q_stow, q_ready, True),
              ('Oven: Lower to Mouth', 1.3, rx_oven, rx_oven, l_clear, l_oven, q_ready, q_oven_mouth, True),
              ('Oven: Insert Rail #2', 1.4, rx_oven, rx_oven, l_oven, l_oven_ins, q_oven_mouth, q_oven_ins, True),
              ('Oven: Retract to Mouth', 1.3, rx_oven, rx_oven, l_oven_ins, l_oven, q_oven_ins, q_oven_mouth, True),
              ('Oven: Lift High Above Door', 1.3, rx_oven, rx_oven, l_oven, l_clear, q_oven_mouth, q_ready, True),
              ('Oven: Fold Parallel for Slot', 1.3, rx_oven, rx_oven, l_clear, l_clear, q_ready, q_stow, True),
              ('Oven: Retract into Ceiling Void', 1.1, rx_oven, rx_oven, l_clear, l_stow, q_stow, q_stow, True),
              ('Rail Slide Inside Ceiling: Oven -> Rack', t_o2r, rx_oven, rx_rack, l_stow, l_stow, q_stow, q_stow, False),
              ('Rack: Open Slot & Drop Scissor', 1.1, rx_rack, rx_rack, l_stow, l_clear, q_stow, q_stow, True),
              ('Rack: Unfold High Above Rack', 1.3, rx_rack, rx_rack, l_clear, l_clear, q_stow, q_ready, True),
              ('Rack: Lower to Slot #7', 1.3, rx_rack, rx_rack, l_clear, l_rack_app, q_ready, q_rack_app, True),
              ('Rack: Place Slot #7', 1.2, rx_rack, rx_rack, l_rack_app, l_rack, q_rack_app, q_rack, True),
              ('Rack: Retract Clear', 1.0, rx_rack, rx_rack, l_rack, l_rack_app, q_rack, q_rack_app, True),
              ('Rack: Lift High Above Rack', 1.3, rx_rack, rx_rack, l_rack_app, l_clear, q_rack_app, q_ready, True),
              ('Rack: Fold Parallel for Slot', 1.3, rx_rack, rx_rack, l_clear, l_clear, q_ready, q_stow, True),
              ('Rack: Retract into Ceiling Void', 1.1, rx_rack, rx_rack, l_clear, l_stow, q_stow, q_stow, True),
              ('Rail Return Inside Ceiling: Rack -> Prep', t_r2p, rx_rack, rx_prep, l_stow, l_stow, q_stow, q_stow, False),
          ]
        elif self._is_fixed_rail():
          _, _, q_ready = wp['ready_high']
          q_drop = self._fixed_rail_drop_q(self._active_rdef_slug, q_stow)
          segs = [
              ('Prep: Tilt Shoulder Clear of Rail', 0.65, rx_prep, rx_prep, 0.0, 0.0, q_stow, q_drop, True),
              ('Prep: Unfold Below Fixed Rail', 1.1, rx_prep, rx_prep, 0.0, 0.0, q_drop, q_ready, True),
              ('Prep: Lower Arm to Approach', 1.2, rx_prep, rx_prep, 0.0, 0.0, q_ready, q_prep_app, True),
              ('Prep: Stage Tray', 1.1, rx_prep, rx_prep, 0.0, 0.0, q_prep_app, q_prep, True),
              ('Prep: Retract Clear', 1.0, rx_prep, rx_prep, 0.0, 0.0, q_prep, q_prep_app, True),
              ('Prep: Fold High Above Table', 1.2, rx_prep, rx_prep, 0.0, 0.0, q_prep_app, q_ready, True),
              ('Prep: Fold Elbow Below Rail', 1.1, rx_prep, rx_prep, 0.0, 0.0, q_ready, q_drop, True),
              ('Prep: Tuck Flat Under Rail', 0.65, rx_prep, rx_prep, 0.0, 0.0, q_drop, q_stow, True),
              ('Rail Index: Prep -> Oven (Flat)', t_p2o, rx_prep, rx_oven, 0.0, 0.0, q_stow, q_stow, False),
              ('Oven: Tilt Shoulder Clear of Rail', 0.65, rx_oven, rx_oven, 0.0, 0.0, q_stow, q_drop, True),
              ('Oven: Unfold Below Fixed Rail', 1.1, rx_oven, rx_oven, 0.0, 0.0, q_drop, q_ready, True),
              ('Oven: Approach Mouth', 1.2, rx_oven, rx_oven, 0.0, 0.0, q_ready, q_oven_mouth, True),
              ('Oven: Insert Rail #2', 1.4, rx_oven, rx_oven, 0.0, 0.0, q_oven_mouth, q_oven_ins, True),
              ('Oven: Retract to Mouth', 1.3, rx_oven, rx_oven, 0.0, 0.0, q_oven_ins, q_oven_mouth, True),
              ('Oven: Fold High Above Door', 1.2, rx_oven, rx_oven, 0.0, 0.0, q_oven_mouth, q_ready, True),
              ('Oven: Fold Elbow Below Rail', 1.1, rx_oven, rx_oven, 0.0, 0.0, q_ready, q_drop, True),
              ('Oven: Tuck Flat Under Rail', 0.65, rx_oven, rx_oven, 0.0, 0.0, q_drop, q_stow, True),
              ('Rail Index: Oven -> Rack (Flat)', t_o2r, rx_oven, rx_rack, 0.0, 0.0, q_stow, q_stow, False),
              ('Rack: Tilt Shoulder Clear of Rail', 0.65, rx_rack, rx_rack, 0.0, 0.0, q_stow, q_drop, True),
              ('Rack: Unfold Below Fixed Rail', 1.1, rx_rack, rx_rack, 0.0, 0.0, q_drop, q_ready, True),
              ('Rack: Approach Slot #7', 1.2, rx_rack, rx_rack, 0.0, 0.0, q_ready, q_rack_app, True),
              ('Rack: Place Slot #7', 1.2, rx_rack, rx_rack, 0.0, 0.0, q_rack_app, q_rack, True),
              ('Rack: Retract Clear', 1.0, rx_rack, rx_rack, 0.0, 0.0, q_rack, q_rack_app, True),
              ('Rack: Fold High Above Rack', 1.2, rx_rack, rx_rack, 0.0, 0.0, q_rack_app, q_ready, True),
              ('Rack: Fold Elbow Below Rail', 1.1, rx_rack, rx_rack, 0.0, 0.0, q_ready, q_drop, True),
              ('Rack: Tuck Flat Under Rail', 0.65, rx_rack, rx_rack, 0.0, 0.0, q_drop, q_stow, True),
              ('Rail Return: Rack -> Prep (Flat)', t_r2p, rx_rack, rx_prep, 0.0, 0.0, q_stow, q_stow, False),
          ]
        else:
          l_clear = min(0.28, self._eff_lift_max())
          _, _, q_ready = wp['ready_high']
          segs = [
              ('Prep: Drop Scissor Clear of Rail', 0.8, rx_prep, rx_prep, l_stow, l_clear, q_stow, q_stow, True),
              ('Prep: Unfold High Above Table', 1.2, rx_prep, rx_prep, l_clear, l_clear, q_stow, q_ready, True),
              ('Prep: Lower to Approach', 1.2, rx_prep, rx_prep, l_clear, l_prep_app, q_ready, q_prep_app, True),
              ('Prep: Stage Tray', 1.1, rx_prep, rx_prep, l_prep_app, l_prep, q_prep_app, q_prep, True),
              ('Prep: Retract Clear', 1.0, rx_prep, rx_prep, l_prep, l_prep_app, q_prep, q_prep_app, True),
              ('Prep: Lift High Above Table', 1.2, rx_prep, rx_prep, l_prep_app, l_clear, q_prep_app, q_ready, True),
              ('Prep: Fold Flat Under Rail', 1.2, rx_prep, rx_prep, l_clear, l_clear, q_ready, q_stow, True),
              ('Prep: Collapse Scissor to 9 cm', 0.8, rx_prep, rx_prep, l_clear, l_stow, q_stow, q_stow, True),
              ('Rail Index: Prep -> Oven (Flat)', t_p2o, rx_prep, rx_oven, l_stow, l_stow, q_stow, q_stow, False),
              ('Oven: Drop Scissor Clear of Rail', 0.8, rx_oven, rx_oven, l_stow, l_clear, q_stow, q_stow, True),
              ('Oven: Unfold High Above Door', 1.2, rx_oven, rx_oven, l_clear, l_clear, q_stow, q_ready, True),
              ('Oven: Lower to Mouth', 1.2, rx_oven, rx_oven, l_clear, l_oven, q_ready, q_oven_mouth, True),
              ('Oven: Insert Rail #2', 1.4, rx_oven, rx_oven, l_oven, l_oven_ins, q_oven_mouth, q_oven_ins, True),
              ('Oven: Retract to Mouth', 1.3, rx_oven, rx_oven, l_oven_ins, l_oven, q_oven_ins, q_oven_mouth, True),
              ('Oven: Lift High Above Door', 1.2, rx_oven, rx_oven, l_oven, l_clear, q_oven_mouth, q_ready, True),
              ('Oven: Fold Flat Under Rail', 1.2, rx_oven, rx_oven, l_clear, l_clear, q_ready, q_stow, True),
              ('Oven: Collapse Scissor to 9 cm', 0.8, rx_oven, rx_oven, l_clear, l_stow, q_stow, q_stow, True),
              ('Rail Index: Oven -> Rack (Flat)', t_o2r, rx_oven, rx_rack, l_stow, l_stow, q_stow, q_stow, False),
              ('Rack: Drop Scissor Clear of Rail', 0.8, rx_rack, rx_rack, l_stow, l_clear, q_stow, q_stow, True),
              ('Rack: Unfold High Above Rack', 1.2, rx_rack, rx_rack, l_clear, l_clear, q_stow, q_ready, True),
              ('Rack: Lower to Slot #7', 1.2, rx_rack, rx_rack, l_clear, l_rack_app, q_ready, q_rack_app, True),
              ('Rack: Place Slot #7', 1.2, rx_rack, rx_rack, l_rack_app, l_rack, q_rack_app, q_rack, True),
              ('Rack: Retract Clear', 1.0, rx_rack, rx_rack, l_rack, l_rack_app, q_rack, q_rack_app, True),
              ('Rack: Lift High Above Rack', 1.2, rx_rack, rx_rack, l_rack_app, l_clear, q_rack_app, q_ready, True),
              ('Rack: Fold Flat Under Rail', 1.2, rx_rack, rx_rack, l_clear, l_clear, q_ready, q_stow, True),
              ('Rack: Collapse Scissor to 9 cm', 0.8, rx_rack, rx_rack, l_clear, l_stow, q_stow, q_stow, True),
              ('Rail Return: Rack -> Prep (Flat)', t_r2p, rx_rack, rx_prep, l_stow, l_stow, q_stow, q_stow, False),
          ]
      else:
        t_p2o = max(2.0, _rail_segment_duration(rx_oven - rx_prep, v_lim, a_lim))
        t_o2r = max(1.8, _rail_segment_duration(rx_rack - rx_oven, v_lim, a_lim))
        t_r2p = max(2.4, _rail_segment_duration(rx_prep - rx_rack, v_lim, a_lim))
        segs = [
            ('Prep: Retract Clear', 0.9, rx_prep, rx_prep, l_prep, l_prep_app, q_prep, q_prep_app, True),
            ('Coordinated: Prep -> Oven', t_p2o, rx_prep, rx_oven, l_prep_app, l_oven, q_prep_app, q_oven_mouth, False),
            ('Oven: Insert Rail #2', 1.3, rx_oven, rx_oven, l_oven, l_oven_ins, q_oven_mouth, q_oven_ins, True),
            ('Oven: Retract to Mouth', 1.2, rx_oven, rx_oven, l_oven_ins, l_oven, q_oven_ins, q_oven_mouth, True),
            ('Coordinated: Oven -> Rack', t_o2r, rx_oven, rx_rack, l_oven, l_rack_app, q_oven_mouth, q_rack_app, False),
            ('Rack: Place Slot #7', 1.0, rx_rack, rx_rack, l_rack_app, l_rack, q_rack_app, q_rack, True),
            ('Rack: Retract Clear', 0.9, rx_rack, rx_rack, l_rack, l_rack_app, q_rack, q_rack_app, True),
            ('Coordinated: Rack -> Prep', t_r2p, rx_rack, rx_prep, l_rack_app, l_prep_app, q_rack_app, q_prep_app, False),
            ('Prep: Stage Tray', 0.9, rx_prep, rx_prep, l_prep_app, l_prep, q_prep_app, q_prep, True),
        ]
    else:
      _, _, q_prep = wp['prep_table']
      _, _, q_transit = wp['transit']
      _, _, q_mouth = wp['oven_mouth']
      _, _, q_insert = wp['oven_insert']
      segs = [
          ('Pedestal: Prep -> Transit', 2.4, 0.0, 0.0, 0.0, 0.0, q_prep, q_transit, True),
          ('Pedestal: Transit -> Oven Mouth', 2.2, 0.0, 0.0, 0.0, 0.0, q_transit, q_mouth, True),
          ('Pedestal: Oven Rail #2 Insert', 1.6, 0.0, 0.0, 0.0, 0.0, q_mouth, q_insert, True),
          ('Pedestal: Oven Retract', 1.6, 0.0, 0.0, 0.0, 0.0, q_insert, q_mouth, True),
          ('Pedestal: Oven -> Transit', 2.0, 0.0, 0.0, 0.0, 0.0, q_mouth, q_transit, True),
          ('Pedestal: Transit -> Prep', 2.2, 0.0, 0.0, 0.0, 0.0, q_transit, q_prep, True),
      ]

    self._schedule = segs
    self._schedule_total_s = sum(s[1] for s in segs)

    d_fk = mujoco.MjData(model)
    ee_pts: list[tuple[float, float, float]] = []
    ee_mats: list[tuple[float, ...]] = []
    arm_pts: list[list[tuple[float, float, float]]] = []
    car_pts: list[tuple[float, float, float]] = []
    n_samples = 72
    for idx in range(n_samples):
      t = (idx / float(n_samples - 1)) * self._schedule_total_s
      rx, _, _, lx, _, q, _, _, _ = self._sample_schedule(t)
      if self._rail_qpos_adr >= 0:
        d_fk.qpos[self._rail_qpos_adr] = rx
      if self._lift_jnt_ids:
        per_s = lx / float(len(self._lift_jnt_ids))
        for ljid in self._lift_jnt_ids:
          d_fk.qpos[int(model.jnt_qposadr[ljid])] = per_s
      for k, jid in enumerate(self._arm_jnt_ids):
        d_fk.qpos[int(model.jnt_qposadr[jid])] = q[k]
      mujoco.mj_kinematics(model, d_fk)
      ee_pts.append(tuple(float(v) for v in d_fk.site_xpos[self._ee_site_id]))
      ee_mats.append(tuple(float(v) for v in d_fk.site_xmat[self._ee_site_id]))
      arm_pts.append(
          [tuple(float(v) for v in d_fk.xpos[bid]) for bid in self._arm_body_ids]
          + [ee_pts[-1]]
      )
      if self._rail_qpos_adr >= 0:
        car_pts.append((float(rx), float(self.rail_y_m), self._eff_rail_z() - float(lx)))

    self._planned_ee_pts = ee_pts
    self._planned_ee_mats = ee_mats
    self._planned_arm_pts = arm_pts
    self._planned_carriage_pts = car_pts

  def _sample_schedule(
      self, t_mod: float
  ) -> tuple[float, float, float, float, float, np.ndarray, np.ndarray, str, bool]:
    """Evaluate (rx, rv, ra, lift_m, lift_v, q, qd, label, rail_locked) at t."""
    acc_t = 0.0
    for label, dur, rx0, rx1, l0, l1, q0, q1, locked in self._schedule:
      if t_mod <= acc_t + dur or label == self._schedule[-1][0]:
        u = (t_mod - acc_t) / max(1e-6, dur)
        s, ds, d2s = _quintic(u)
        rx = rx0 + (rx1 - rx0) * s
        rv = (rx1 - rx0) * ds / max(1e-6, dur)
        ra = (rx1 - rx0) * d2s / max(1e-6, dur * dur)
        lx = l0 + (l1 - l0) * s
        lv = (l1 - l0) * ds / max(1e-6, dur)
        q = q0 + (q1 - q0) * s
        qd = (q1 - q0) * ds / max(1e-6, dur)
        return rx, rv, ra, lx, lv, q, qd, label, locked
      acc_t += dur
    last = self._schedule[-1]
    return last[3], 0.0, 0.0, last[5], 0.0, last[7].copy(), np.zeros_like(last[7]), last[0], last[8]

  def _init_kinematics_and_plan(self, model: mujoco.MjModel) -> None:
    """Resolve joint/lift/site IDs and compute smooth IK poses for lineup or workcell."""
    self._lineup_arms = []
    self._door_bays = []
    self._applied_xray = None
    self._arm_jnt_ids = []
    self._arm_act_ids = []
    self._arm_dof_adrs = []
    self._arm_body_ids = []
    self._lift_jnt_ids = []
    self._lift_act_ids = []
    self._lift_dof_adrs = []
    self._scissor_jnt_ids = []
    self._scissor_act_ids = []
    self._clamp_act_ids = []
    self._rail_jnt_id = -1
    self._rail_act_id = -1
    self._rail_qpos_adr = -1
    self._rail_dof_adr = -1
    self._ee_site_id = -1
    self._planned_ee_pts = []
    self._planned_ee_mats = []
    self._planned_arm_pts = []
    self._planned_carriage_pts = []
    self._schedule = []

    if self._is_pocket() and self.ceiling_enclosure in ('flush_doors', 'bay_doors'):
      bays = [(GANTRY_X_MIN, GANTRY_X_MAX)] if self.ceiling_enclosure == 'flush_doors' else list(BAY_X_RANGES)
      for b_idx, (x0, x1) in enumerate(bays):
        fj = mujoco.mj_name2id(model, mujoco.mjtObj.mjOBJ_JOINT, f'pocket_door_{b_idx}_front_hinge')
        rj = mujoco.mj_name2id(model, mujoco.mjtObj.mjOBJ_JOINT, f'pocket_door_{b_idx}_rear_hinge')
        fa = mujoco.mj_name2id(model, mujoco.mjtObj.mjOBJ_ACTUATOR, f'pocket_door_{b_idx}_front_act')
        ra = mujoco.mj_name2id(model, mujoco.mjtObj.mjOBJ_ACTUATOR, f'pocket_door_{b_idx}_rear_act')
        if fj >= 0 and rj >= 0 and fa >= 0 and ra >= 0:
          self._door_bays.append((x0, x1, int(fj), int(rj), int(fa), int(ra)))

    is_pocket = self._is_pocket()
    zm = self._eff_rail_z()
    lift_max = self._eff_lift_max()

    if self.scene_mode == 'finish_lineup':
      slugs = (
          MIXED_FLEET_SLUGS
          if self.robot_model == 'mixed_fleet'
          else (self.robot_model, self.robot_model, self.robot_model)
      )
      ry = float(self.rail_y_m)
      for idx, ((_, x_pos, _), slug) in enumerate(zip(LINEUP_STATIONS, slugs)):
        rdef = ROBOT_DEFS[slug]
        prefix = f'arm{idx}/'
        mp = f'lineup_{idx}_'
        jids = [model.joint(f'{prefix}{j}').id for j in rdef.joints]
        aids = [model.actuator(f'arm{idx}_j{k + 1}_act').id for k in range(6)]
        dofs = [int(model.jnt_dofadr[j]) for j in jids]
        body_ids = [model.body(f'{prefix}{b}').id for b in rdef.bodies]
        lift_jids = [model.joint(f'{mp}lift_z_slide').id]
        lift_aids = [model.actuator(f'{mp}lift_z_act').id]
        lift_dofs = [int(model.jnt_dofadr[j]) for j in lift_jids]
        scis_jids = [model.joint(f'{mp}scis_{t}_j').id for t in ('t1a', 't1b', 't2a', 't2b')]
        scis_aids = [model.actuator(f'{mp}scis_{t}_j_act').id for t in ('t1a', 't1b', 't2a', 't2b')]
        site_id = model.site(f'{prefix}grip/cell_grasp').id
        self._clamp_act_ids.append(model.actuator(f'{prefix}grip/clamp_servo').id)
        seeds = [np.radians(s) for s in rdef.inv_seeds_deg]

        # Working lift extension lowers flange from ceiling (zm) to rdef.work_flange_z_m
        work_lift = float(np.clip(zm - rdef.work_flange_z_m, 0.0, lift_max))
        work_flange_z = zm - work_lift
        z_drop = 0.84 if slug in ('universal-robots-ur5e', 'fanuc-crx10ial') else 0.94
        reach_z = max(1.28 if slug == 'fanuc-crx10ial' else 1.20, work_flange_z - z_drop)
        reach_y = ry + (0.38 if slug == 'fanuc-crx10ial' else 0.42)
        x_tgt = x_pos - 0.04 if slug == 'fanuc-crx10ial' else x_pos - 0.07

        q_a = _solve_arm_ik(
            model,
            jids,
            site_id,
            seeds,
            np.array([x_tgt, reach_y - 0.08, reach_z + 0.12]),
            target_xdir=np.array([0.0, 1.0, 0.0]),
            lift_jnt_ids=lift_jids,
            lift_ext_m=work_lift,
            arm_prefix=prefix,
        )
        q_b = _solve_arm_ik(
            model,
            jids,
            site_id,
            [q_a, *seeds],
            np.array([x_tgt, reach_y + 0.04, reach_z]),
            target_xdir=np.array([0.0, 1.0, 0.0]),
            lift_jnt_ids=lift_jids,
            lift_ext_m=work_lift,
            ref_q=q_a,
            arm_prefix=prefix,
        )
        q_stow = np.radians(rdef.slot_stow_deg)
        q_drop = self._fixed_rail_drop_q(slug, q_stow)
        q_ready = np.radians(rdef.stow_deg)
        self._lineup_arms.append(
            (jids, aids, dofs, lift_jids, lift_aids, lift_dofs, scis_jids, scis_aids, body_ids, q_stow, q_drop, q_ready, q_a, q_b, work_lift)
        )
        if idx == 1:
          self._arm_jnt_ids = jids
          self._arm_act_ids = aids
          self._arm_dof_adrs = dofs
          self._arm_body_ids = body_ids
          self._lift_jnt_ids = lift_jids
          self._lift_act_ids = lift_aids
          self._lift_dof_adrs = lift_dofs
          self._scissor_jnt_ids = scis_jids
          self._scissor_act_ids = scis_aids
          self._ee_site_id = site_id
      return

    # Single-arm Active Workcell mode
    slug = 'fairino-fr10' if self.robot_model == 'mixed_fleet' else self.robot_model
    self._active_rdef_slug = slug
    rdef = ROBOT_DEFS[slug]
    self._arm_jnt_ids = [model.joint(f'arm/{j}').id for j in rdef.joints]
    self._arm_act_ids = [model.actuator(f'arm_j{i}_act').id for i in range(1, 7)]
    self._arm_dof_adrs = [int(model.jnt_dofadr[j]) for j in self._arm_jnt_ids]
    self._arm_body_ids = [model.body(f'arm/{b}').id for b in rdef.bodies]
    self._ee_site_id = model.site('arm/grip/cell_grasp').id
    self._clamp_act_ids = [model.actuator('arm/grip/clamp_servo').id]

    rail_jid = mujoco.mj_name2id(model, mujoco.mjtObj.mjOBJ_JOINT, 'gantry_rail_slide')
    self._rail_jnt_id = int(rail_jid)
    if rail_jid >= 0:
      self._rail_act_id = model.actuator('gantry_rail_act').id
      self._rail_qpos_adr = int(model.jnt_qposadr[rail_jid])
      self._rail_dof_adr = int(model.jnt_dofadr[rail_jid])
      self._lift_jnt_ids = [model.joint('gantry_lift_z_slide').id]
      self._lift_act_ids = [model.actuator('gantry_lift_z_act').id]
      self._lift_dof_adrs = [int(model.jnt_dofadr[j]) for j in self._lift_jnt_ids]
      self._scissor_jnt_ids = [model.joint(f'gantry_scis_{t}_j').id for t in ('t1a', 't1b', 't2a', 't2b')]
      self._scissor_act_ids = [model.actuator(f'gantry_scis_{t}_j_act').id for t in ('t1a', 't1b', 't2a', 't2b')]

    if self.mount_mode == 'ceiling_rail':
      inv_seeds = [np.radians(s) for s in rdef.inv_seeds_deg]
      # Motorized Z-lift automatically lowers each cobot to its optimal height per station!
      lift_oven = float(np.clip(zm - rdef.work_flange_z_m, 0.0, lift_max))
      lift_prep = float(np.clip(zm - (rdef.work_flange_z_m - 0.08), 0.0, lift_max))
      lift_rack = float(np.clip(zm - (rdef.work_flange_z_m + 0.04), 0.0, lift_max))
      lift_stow = 0.0

      rx_oven = STATION_RAIL_X['oven']
      q_insert = _solve_arm_ik(
          model,
          self._arm_jnt_ids,
          self._ee_site_id,
          inv_seeds,
          np.array([OVEN_RAIL2_WORLD[0], OVEN_RAIL2_WORLD[1] - 0.16, OVEN_RAIL2_WORLD[2] + 0.02]),
          target_xdir=np.array([0.0, 1.0, 0.0]),
          rail_jnt_id=self._rail_jnt_id,
          rail_x=rx_oven,
          lift_jnt_ids=self._lift_jnt_ids,
          lift_ext_m=lift_oven,
      )
      q_mouth = _solve_arm_ik(
          model,
          self._arm_jnt_ids,
          self._ee_site_id,
          [q_insert, *inv_seeds],
          np.array([OVEN_RAIL2_WORLD[0], OVEN_RAIL2_WORLD[1] - 0.44, OVEN_RAIL2_WORLD[2] + 0.02]),
          target_xdir=np.array([0.0, 1.0, 0.0]),
          rail_jnt_id=self._rail_jnt_id,
          rail_x=rx_oven,
          lift_jnt_ids=self._lift_jnt_ids,
          lift_ext_m=lift_oven,
          ref_q=q_insert,
      )
      q_stow = np.radians(rdef.slot_stow_deg)

      rx_prep = STATION_RAIL_X['prep']
      q_prep = _solve_arm_ik(
          model,
          self._arm_jnt_ids,
          self._ee_site_id,
          [q_insert, q_mouth, *inv_seeds],
          np.array([PREP_TRAY_WORLD[0], PREP_TRAY_WORLD[1] - 0.04, 0.97]),
          target_xdir=np.array([0.0, 1.0, 0.0]),
          rail_jnt_id=self._rail_jnt_id,
          rail_x=rx_prep,
          lift_jnt_ids=self._lift_jnt_ids,
          lift_ext_m=lift_prep,
          ref_q=q_insert,
      )
      q_prep_app = _solve_arm_ik(
          model,
          self._arm_jnt_ids,
          self._ee_site_id,
          [q_prep, q_mouth, *inv_seeds],
          np.array([PREP_TRAY_WORLD[0], PREP_TRAY_WORLD[1] - 0.16, 1.12]),
          target_xdir=np.array([0.0, 1.0, 0.0]),
          rail_jnt_id=self._rail_jnt_id,
          rail_x=rx_prep,
          lift_jnt_ids=self._lift_jnt_ids,
          lift_ext_m=lift_prep,
          ref_q=q_prep,
      )

      rx_rack = STATION_RAIL_X['rack']
      q_rack = _solve_arm_ik(
          model,
          self._arm_jnt_ids,
          self._ee_site_id,
          [q_insert, q_mouth, *inv_seeds],
          np.array([COOLING_SLOT7_WORLD[0], COOLING_SLOT7_WORLD[1] - 0.06, COOLING_SLOT7_WORLD[2] + 0.02]),
          target_xdir=np.array([0.0, 1.0, 0.0]),
          rail_jnt_id=self._rail_jnt_id,
          rail_x=rx_rack,
          lift_jnt_ids=self._lift_jnt_ids,
          lift_ext_m=lift_rack,
          ref_q=q_insert,
      )
      q_rack_app = _solve_arm_ik(
          model,
          self._arm_jnt_ids,
          self._ee_site_id,
          [q_rack, q_mouth, *inv_seeds],
          np.array([COOLING_SLOT7_WORLD[0], COOLING_SLOT7_WORLD[1] - 0.36, COOLING_SLOT7_WORLD[2] + 0.02]),
          target_xdir=np.array([0.0, 1.0, 0.0]),
          rail_jnt_id=self._rail_jnt_id,
          rail_x=rx_rack,
          lift_jnt_ids=self._lift_jnt_ids,
          lift_ext_m=lift_rack,
          ref_q=q_rack,
      )

      self._waypoints = {
          'home': (rx_oven, lift_stow, q_stow),
          'ready_high': (rx_oven, 0.28, np.radians(rdef.stow_deg)),
          'prep_approach': (rx_prep, lift_prep, q_prep_app),
          'prep_table': (rx_prep, lift_prep, q_prep),
          'transit': (0.0, lift_stow, q_stow),
          'oven_mouth': (rx_oven, lift_oven, q_mouth),
          'oven_insert': (rx_oven, lift_oven, q_insert),
          'rack_approach': (rx_rack, lift_rack, q_rack_app),
          'cooling_rack': (rx_rack, lift_rack, q_rack),
      }
    else:
      q_home = np.radians(rdef.home_ped_deg)
      ped_seeds = [np.radians(s) for s in rdef.ped_seeds_deg]
      q_mouth = _solve_arm_ik(
          model,
          self._arm_jnt_ids,
          self._ee_site_id,
          ped_seeds,
          np.array([OVEN_RAIL2_WORLD[0], OVEN_RAIL2_WORLD[1] - 0.44, OVEN_RAIL2_WORLD[2] + 0.02]),
          target_xdir=np.array([0.0, 1.0, 0.0]),
      )
      q_insert = _solve_arm_ik(
          model,
          self._arm_jnt_ids,
          self._ee_site_id,
          [q_mouth, *ped_seeds],
          np.array([OVEN_RAIL2_WORLD[0], OVEN_RAIL2_WORLD[1] - 0.16, OVEN_RAIL2_WORLD[2] + 0.02]),
          target_xdir=np.array([0.0, 1.0, 0.0]),
          ref_q=q_mouth,
      )
      q_transit = _solve_arm_ik(
          model,
          self._arm_jnt_ids,
          self._ee_site_id,
          [q_mouth, *ped_seeds],
          np.array([-0.04, -0.34, 1.48]),
          target_xdir=np.array([0.10, 0.99, 0.0]),
          ref_q=q_mouth,
      )
      q_prep = _solve_arm_ik(
          model,
          self._arm_jnt_ids,
          self._ee_site_id,
          [q_transit, *ped_seeds],
          np.array([PREP_TRAY_WORLD[0] + 0.18, PREP_TRAY_WORLD[1] - 0.22, 1.08]),
          target_xdir=np.array([-0.45, 0.89, 0.0]),
          ref_q=q_transit,
      )
      self._waypoints = {
          'home': (0.0, 0.0, q_home),
          'prep_table': (0.0, 0.0, q_prep),
          'transit': (0.0, 0.0, q_transit),
          'oven_mouth': (0.0, 0.0, q_mouth),
          'oven_insert': (0.0, 0.0, q_insert),
          'cooling_rack': (0.0, 0.0, q_home),
      }

    self._build_demo_schedule(model)
    self._init_orchestrator(model)

  def _init_orchestrator(self, model: mujoco.MjModel) -> None:
    """Initialize Plan 24 physics-verified bakery cobot orchestrator when on Option A1/A2 FR10."""
    self._orch = None
    self._orch_plan = []
    self._orch_total_s = 0.0
    if (
        self.scene_mode != 'workcell'
        or self.mount_mode != 'ceiling_rail'
        or not self._is_fixed_rail()
        or self._active_rdef_slug != 'fairino-fr10'
        or self._rail_jnt_id < 0
    ):
      return
    rdef = ROBOT_DEFS['fairino-fr10']
    q_stow = np.radians(rdef.slot_stow_deg)
    q_drop = self._fixed_rail_drop_q('fairino-fr10', q_stow)
    q_ready = np.radians(rdef.stow_deg)
    seed_q = np.radians(rdef.inv_seeds_deg[0])
    self._orch = bo.BakeryTaskOrchestrator(
        model=model,
        arm_jnt_ids=self._arm_jnt_ids,
        ee_site_id=self._ee_site_id,
        rail_jnt_id=self._rail_jnt_id,
        q_stow=q_stow,
        q_drop=q_drop,
        q_ready=q_ready,
        prep_tray_pos=PREP_TRAY_WORLD,
        oven_rail2_pos=OVEN_RAIL2_WORLD,
        cooling_slot7_pos=COOLING_SLOT7_WORLD,
        seed_q=seed_q,
    )
    self._orch_plan = self._orch.build_task_plan(self._orch_task, bake_dwell_s=2.5)
    self._orch_total_s = sum(ph.duration_s for ph in self._orch_plan)
    self._rebuild_orch_ghost(model)

  def _rebuild_orch_ghost(self, model: mujoco.MjModel) -> None:
    """Populate translucent 3D planned-path overlay from the active bakery orchestrator plan."""
    if not self._orch_plan or self.robot_mode != 'bakery_orchestrator':
      return
    d_fk = mujoco.MjData(model)
    ee_pts: list[tuple[float, float, float]] = []
    ee_mats: list[tuple[float, ...]] = []
    arm_pts: list[list[tuple[float, float, float]]] = []
    car_pts: list[tuple[float, float, float]] = []
    n_samples = 96
    tot = max(1e-3, self._orch_total_s)
    for idx in range(n_samples):
      t = (idx / float(n_samples - 1)) * tot
      rx, _, q, _, _, _, _, _, _, _ = bo.BakeryTaskOrchestrator.sample_plan(self._orch_plan, t)
      d_fk.qpos[self._rail_qpos_adr] = rx
      for k, jid in enumerate(self._arm_jnt_ids):
        d_fk.qpos[int(model.jnt_qposadr[jid])] = q[k]
      mujoco.mj_kinematics(model, d_fk)
      ee_pts.append(tuple(float(v) for v in d_fk.site_xpos[self._ee_site_id]))
      ee_mats.append(tuple(float(v) for v in d_fk.site_xmat[self._ee_site_id]))
      arm_pts.append(
          [tuple(float(v) for v in d_fk.xpos[bid]) for bid in self._arm_body_ids]
          + [ee_pts[-1]]
      )
      car_pts.append((float(rx), float(self.rail_y_m), self._eff_rail_z()))
    self._planned_ee_pts = ee_pts
    self._planned_ee_mats = ee_mats
    self._planned_arm_pts = arm_pts
    self._planned_carriage_pts = car_pts

  def _apply_orch_servo_gains(self, model: mujoco.MjModel, stiff: bool) -> None:
    """Switch arm PD servos between stiff manipulation gains (Plan 24) and baseline gains."""
    specs = bo.ORCH_ARM_SERVO_SPECS if stiff else ARM_SERVO_SPECS
    for k, aid in enumerate(self._arm_act_ids):
      kp, kv, _ = specs[k]
      model.actuator_gainprm[aid, 0] = kp
      model.actuator_biasprm[aid, 1] = -kp
      model.actuator_biasprm[aid, 2] = -kv

  def _start_orchestrated_task(
      self, model: mujoco.MjModel, data: mujoco.MjData, task: str, loop: bool
  ) -> None:
    """Stage tray/door/arm cleanly and launch a verified Plan 24 bakery cobot task."""
    if self._orch is None:
      return
    self._orch_task = task
    self._orch_loop = bool(loop)
    self._orch_plan = self._orch.build_task_plan(task, bake_dwell_s=2.5)
    self._orch_total_s = sum(ph.duration_s for ph in self._orch_plan)
    self._orch_start_t = float(data.time)
    self._orch_oven_verified = False
    self._orch_rack_verified = False
    self._last_receipt_summary = f'Running {task}...'
    self.robot_mode = 'bakery_orchestrator'
    self._rebuild_orch_ghost(model)

    # Set clean physical starting state for the requested task
    rx0, _, q0, _, clamp0, door0, _, _, _, _ = bo.BakeryTaskOrchestrator.sample_plan(self._orch_plan, 0.0)
    data.qpos[self._rail_qpos_adr] = rx0
    data.qvel[self._rail_dof_adr] = 0.0
    for k, jid in enumerate(self._arm_jnt_ids):
      data.qpos[int(model.jnt_qposadr[jid])] = q0[k]
      data.qvel[self._arm_dof_adrs[k]] = 0.0
    clamp_jid = mujoco.mj_name2id(model, mujoco.mjtObj.mjOBJ_JOINT, 'arm/grip/clamp_opening')
    if clamp_jid >= 0:
      data.qpos[int(model.jnt_qposadr[clamp_jid])] = clamp0
    data.qpos[int(model.jnt_qposadr[model.joint('oven/mbco4_door_hinge').id])] = math.radians(door0)
    if task in ('load_oven', 'full_bake_cycle'):
      self._stage_tray(model, data, 'prep_table')
    elif task == 'unload_to_rack':
      m = bo.measure_tray_state(model, data)
      if m.oven_rail2_touch_n < 2.0:
        self._stage_tray(model, data, 'oven_rail2')
    self._apply_orch_servo_gains(model, stiff=True)
    mujoco.mj_forward(model, data)
    self._rail_cmd_x = rx0
    self._rail_cmd_v = 0.0

  def _stage_tray(self, model: mujoco.MjModel, data: mujoco.MjData, target: str) -> None:
    jid = model.joint('tray/tray_free').id
    qadr = int(model.jnt_qposadr[jid])
    dadr = int(model.jnt_dofadr[jid])
    if target == 'oven_rail2':
      pos = OVEN_RAIL2_WORLD
    elif target == 'cooling_slot7':
      pos = COOLING_SLOT7_WORLD
    else:
      pos = PREP_TRAY_WORLD
    data.qpos[qadr : qadr + 3] = pos
    data.qpos[qadr + 3 : qadr + 7] = (1.0, 0.0, 0.0, 0.0)
    data.qvel[dadr : dadr + 6] = 0.0
    mujoco.mj_forward(model, data)

  def _scissor_angles(self, actual_lift_m: float) -> tuple[float, float, float, float]:
    """Exact analytical 2-tier dual-X scissor angles (t1a, t1b, t2a, t2b) for lift height."""
    if self._is_fixed_rail():
      return (0.0, 0.0, 0.0, 0.0)
    link_l = self._eff_scissor_link_len()
    h = SCISSOR_COLLAPSED_H + float(np.clip(actual_lift_m, 0.0, self._eff_lift_max()))
    s = float(np.clip(h / (2.0 * link_l), 0.08, 0.96))
    theta = math.asin(s)
    return (theta, -2.0 * theta, -theta, 2.0 * theta)

  @staticmethod
  def _fixed_rail_drop_q(slug: str, q_stow: np.ndarray) -> np.ndarray:
    """Shoulder-pitch-first clearance pose so fixed-rail arms clear the overhead beam before unfolding J3."""
    q_drop = q_stow.copy()
    if slug == 'fairino-fr10':
      q_drop[0] = math.radians(-68.0)  # Pivot forward clear of neighboring lineup arm before unfolding
      q_drop[1] -= math.radians(52.0)
      q_drop[2] = math.radians(144.0)  # Avoid dynamic J3 overshoot into upperarm_link during fast fold
    elif slug == 'universal-robots-ur5e':
      q_drop[1] -= math.radians(45.0)
    return q_drop

  @staticmethod
  def _fixed_rail_blend_q(
      u: float,
      q_stow: np.ndarray,
      q_drop: np.ndarray,
      q_ready: np.ndarray,
      q_work: np.ndarray,
  ) -> tuple[np.ndarray, float]:
    """3-stage zero-contact fixed-rail unfold: flat stow -> shoulder tilt -> elbow ready -> work."""
    if u <= 0.25:
      s = _quintic(u / 0.25)[0]
      return (1.0 - s) * q_stow + s * q_drop, 0.0
    if u <= 0.55:
      s = _quintic((u - 0.25) / 0.30)[0]
      return (1.0 - s) * q_drop + s * q_ready, 0.0
    s = _quintic((u - 0.55) / 0.45)[0]
    return (1.0 - s) * q_ready + s * q_work, s

  def _lineup_fixed_deploy_frac(self, idx: int, sim_time: float) -> float:
    """In fixed-rail Option A1/A2 (no Z-lift), blend arms directly between flat fold and work."""
    if self.lineup_motion == 'all_stowed':
      return 0.0
    if self.lineup_motion == 'all_deployed':
      return 1.0
    if self.lineup_motion == 'staggered':
      return 0.0 if idx == 0 else 1.0
    if self.lineup_motion == 'cycle_stow':
      period = 11.0
      phase = ((sim_time + idx * 2.2) % period) / period
      if phase < 0.25:
        return _quintic(phase / 0.25)[0]
      if phase < 0.52:
        return 1.0
      if phase < 0.77:
        return 1.0 - _quintic((phase - 0.52) / 0.25)[0]
      return 0.0
    return 0.0 if idx == 0 else 1.0

  def _set_scissor_qpos(
      self,
      model: mujoco.MjModel,
      data: mujoco.MjData,
      scis_jids: list[int],
      lift_m: float,
  ) -> None:
    if len(scis_jids) != 4:
      return
    for jid, ang in zip(scis_jids, self._scissor_angles(lift_m)):
      data.qpos[int(model.jnt_qposadr[jid])] = ang

  def _drive_scissor_actuators(
      self,
      data: mujoco.MjData,
      scis_aids: list[int],
      actual_lift_m: float,
  ) -> None:
    if len(scis_aids) != 4:
      return
    for aid, ang in zip(scis_aids, self._scissor_angles(actual_lift_m)):
      data.ctrl[aid] = ang

  def _lineup_target_lifts(self, sim_time: float) -> tuple[float, float, float]:
    """Compute per-arm target Z-lift extensions (m) for the 3 lineup cobots."""
    if not self._lineup_arms:
      return (0.0, 0.0, 0.0)
    works = [arm[14] for arm in self._lineup_arms]
    lift_max = self._eff_lift_max()
    if self.lineup_motion == 'all_stowed':
      return (0.0, 0.0, 0.0)
    if self.lineup_motion == 'all_deployed':
      return (works[0], works[1], works[2])
    if self.lineup_motion == 'staggered':
      # Left: Stowed cleanly against ceiling | Mid: Half-extended scissor | Right: Full working depth!
      mid_frac = 0.72 if self._is_pocket() else 0.65
      return (0.0, works[1] * mid_frac, works[2])
    if self.lineup_motion == 'cycle_stow':
      # Smooth phased stow <-> deploy cycle across the 3 arms
      period = 13.0 if self._is_pocket() else 11.0
      out = []
      for idx in range(3):
        phase = ((sim_time + idx * 2.2) % period) / period
        if phase < 0.25:
          u = phase / 0.25
          s, _, _ = _quintic(u)
          out.append(works[idx] * s)
        elif phase < 0.52:
          out.append(works[idx])
        elif phase < 0.77:
          u = (phase - 0.52) / 0.25
          s, _, _ = _quintic(u)
          out.append(works[idx] * (1.0 - s))
        else:
          out.append(0.0)
      return (out[0], out[1], out[2])
    return tuple(float(np.clip(v, 0.0, lift_max)) for v in self.lineup_lifts_m)

  def _lineup_blend_q(
      self, lift_m: float, q_stow: np.ndarray, q_ready: np.ndarray, q_work: np.ndarray
  ) -> tuple[np.ndarray, float]:
    """2-stage unfold (flat parallel stow -> ready -> work) for both shallow pocket & compact open rail."""
    if self._is_pocket():
      if lift_m <= 0.26:
        return q_stow, 0.0
      if lift_m < 0.44:
        s, _, _ = _quintic((lift_m - 0.26) / 0.18)
        return (1.0 - s) * q_stow + s * q_ready, 0.0
      s, _, _ = _quintic(min(1.0, (lift_m - 0.44) / 0.20))
      return (1.0 - s) * q_ready + s * q_work, s
    if lift_m <= 0.18:
      return q_stow, 0.0
    if lift_m < 0.27:
      s, _, _ = _quintic((lift_m - 0.18) / 0.09)
      return (1.0 - s) * q_stow + s * q_ready, 0.0
    s, _, _ = _quintic(min(1.0, (lift_m - 0.27) / 0.10))
    return (1.0 - s) * q_ready + s * q_work, s

  def _apply_ceiling_xray(self, model: mujoco.MjModel) -> None:
    """Toggle front ceiling panel OR rear C-frame tile wall alpha live with zero reload."""
    if self._applied_xray == self.ceiling_xray:
      return
    alpha = 0.16 if self.ceiling_xray else 1.0
    if self._is_pocket():
      for mat_name in ('mat_drop_ceiling_front', 'mat_pocket_front'):
        mid = mujoco.mj_name2id(model, mujoco.mjtObj.mjOBJ_MATERIAL, mat_name)
        if mid >= 0:
          model.mat_rgba[mid, 3] = alpha
      for gname in ('drop_ceil_front', 'pocket_liner_front'):
        gid = mujoco.mj_name2id(model, mujoco.mjtObj.mjOBJ_GEOM, gname)
        if gid >= 0:
          model.geom_rgba[gid, 3] = alpha
    elif self.ceiling_enclosure == 'rear_cframe':
      for mat_name in ('mat_cframe_tile_skin', 'mat_cframe_plaster_skin'):
        mid = mujoco.mj_name2id(model, mujoco.mjtObj.mjOBJ_MATERIAL, mat_name)
        if mid >= 0:
          model.mat_rgba[mid, 3] = alpha
      for side in ('left', 'right'):
        for gname in (f'cframe_wall_skin_tile_{side}', f'cframe_wall_skin_plaster_{side}'):
          gid = mujoco.mj_name2id(model, mujoco.mjtObj.mjOBJ_GEOM, gname)
          if gid >= 0:
            model.geom_rgba[gid, 3] = alpha
    self._applied_xray = self.ceiling_xray

  def _bay_door_is_open(
      self, model: mujoco.MjModel, data: mujoco.MjData, x_pos: float
  ) -> bool:
    """Check whether the door bay covering x_pos is swung open clear of the mast."""
    if not self._door_bays:
      return True
    for x0, x1, fj, rj, _, _ in self._door_bays:
      if (x0 - 0.10) <= x_pos <= (x1 + 0.10):
        fq = abs(float(data.qpos[int(model.jnt_qposadr[fj])]))
        rq = abs(float(data.qpos[int(model.jnt_qposadr[rj])]))
        if min(fq, rq) < math.radians(52.0):
          return False
    return True

  def _drive_pocket_doors(
      self,
      model: mujoco.MjModel,
      data: mujoco.MjData,
      arm_states: list[tuple[float, float, float]],
  ) -> None:
    """Safety-interlocked flush ceiling doors: open before drop, close after fold-in-place."""
    if not self._door_bays:
      self._doors_open_flags = (False, False, False)
      return
    flags: list[bool] = []
    for x0, x1, fj, rj, fa, ra in self._door_bays:
      need_open = False
      for ax, target_l, actual_l in arm_states:
        if (x0 - 0.10) <= ax <= (x1 + 0.10):
          if target_l > 0.03 or actual_l > 0.045:
            need_open = True
            break
      flags.append(need_open)
      data.ctrl[fa] = -DOOR_OPEN_RAD if need_open else 0.0
      data.ctrl[ra] = +DOOR_OPEN_RAD if need_open else 0.0
    if len(flags) == 1:
      self._doors_open_flags = (flags[0], flags[0], flags[0])
    else:
      while len(flags) < 3:
        flags.append(False)
      self._doors_open_flags = (flags[0], flags[1], flags[2])

  @messages.handler
  def on_load_model(self, event: messages.LoadModelEvent) -> bool:
    if event.path:
      return False
    self.spec = self.build_spec()
    watch = [
        str(p)
        for p in (OVEN_MODEL_XML, TRAY_MODEL_XML, OVEN_VISUAL_ASSETS_XML)
        if p.is_file()
    ]
    self.handle.set_model(self.spec, watch=watch)
    return True

  @messages.handler
  def on_post_model(self, event: messages.PostModelEvent) -> None:
    model, data = event.model, event.data
    self._init_kinematics_and_plan(model)

    data.qpos[int(model.jnt_qposadr[model.joint('oven/mbco4_door_hinge').id])] = math.radians(self.door_deg)
    if self.scene_mode == 'finish_lineup':
      targets = self._lineup_target_lifts(float(data.time))
      self._lineup_lift_cmds = list(targets)
      arm_states = []
      for idx, arm in enumerate(self._lineup_arms):
        jids, _, _, lift_jids, _, _, scis_jids, _, _, q_stow, q_drop, q_ready, q_a, _, _ = arm
        l_ext = 0.0 if self._is_fixed_rail() else targets[idx]
        per_s = l_ext / float(len(lift_jids))
        for ljid in lift_jids:
          data.qpos[int(model.jnt_qposadr[ljid])] = per_s
        self._set_scissor_qpos(model, data, scis_jids, l_ext)
        if self._is_fixed_rail():
          u = self._lineup_fixed_deploy_frac(idx, float(data.time))
          q_init, _ = self._fixed_rail_blend_q(u, q_stow, q_drop, q_ready, q_a)
        else:
          q_init, _ = self._lineup_blend_q(l_ext, q_stow, q_ready, q_a)
        for k, jid in enumerate(jids):
          data.qpos[int(model.jnt_qposadr[jid])] = q_init[k]
        arm_states.append((LINEUP_STATIONS[idx][1], l_ext, l_ext))
      # Initialize doors matching initial arm deployment so zero clipping on frame 0
      for x0, x1, fj, rj, _, _ in self._door_bays:
        is_open = any((x0 - 0.10) <= ax <= (x1 + 0.10) and al > 0.04 for ax, _, al in arm_states)
        data.qpos[int(model.jnt_qposadr[fj])] = -DOOR_OPEN_RAD if is_open else 0.0
        data.qpos[int(model.jnt_qposadr[rj])] = +DOOR_OPEN_RAD if is_open else 0.0
      self._apply_ceiling_xray(model)
      mujoco.mj_forward(model, data)
    else:
      if self.robot_mode == 'bakery_orchestrator' and self._orch is not None:
        task, loop = self._pending_orch_task or (self._orch_task, self._orch_loop)
        self._pending_orch_task = None
        self._start_orchestrated_task(model, data, task, loop)
        self._apply_ceiling_xray(model)
      else:
        if self.robot_mode == 'auto_demo' and self._schedule:
          rx0, _, _, l0, _, q0, _, _, _ = self._sample_schedule(0.0)
        elif self.robot_mode in self._waypoints:
          rx0, l0, q0 = self._waypoints[self.robot_mode]
        else:
          rx0, l0, q0 = self._waypoints['oven_mouth' if self.mount_mode == 'ceiling_rail' else 'home']
        arm_q = [data.qpos[int(model.jnt_qposadr[j])] for j in self._arm_jnt_ids]
        if self._rail_qpos_adr >= 0 and abs(data.qpos[self._rail_qpos_adr]) < 1e-5:
          data.qpos[self._rail_qpos_adr] = rx0
        if self._lift_jnt_ids:
          cur_l = sum(float(data.qpos[int(model.jnt_qposadr[j])]) for j in self._lift_jnt_ids)
          if cur_l < 1e-5 and l0 > 0.0:
            for ljid in self._lift_jnt_ids:
              data.qpos[int(model.jnt_qposadr[ljid])] = l0 / float(len(self._lift_jnt_ids))
          self._lift_cmd_m = sum(float(data.qpos[int(model.jnt_qposadr[j])]) for j in self._lift_jnt_ids)
          self._set_scissor_qpos(model, data, self._scissor_jnt_ids, self._lift_cmd_m)
        if np.linalg.norm(arm_q) < 1e-4:
          for k, jid in enumerate(self._arm_jnt_ids):
            data.qpos[int(model.jnt_qposadr[jid])] = q0[k]
        cur_rx = float(data.qpos[self._rail_qpos_adr]) if self._rail_qpos_adr >= 0 else 0.0
        for x0, x1, fj, rj, _, _ in self._door_bays:
          is_open = (x0 - 0.10) <= cur_rx <= (x1 + 0.10) and self._lift_cmd_m > 0.04
          data.qpos[int(model.jnt_qposadr[fj])] = -DOOR_OPEN_RAD if is_open else 0.0
          data.qpos[int(model.jnt_qposadr[rj])] = +DOOR_OPEN_RAD if is_open else 0.0
        self._apply_ceiling_xray(model)
        mujoco.mj_forward(model, data)
        if self._rail_qpos_adr >= 0:
          self._rail_cmd_x = float(data.qpos[self._rail_qpos_adr])
          self._rail_cmd_v = 0.0

    if self._pending_tray_stage:
      self._stage_tray(model, data, self._pending_tray_stage)
      self._pending_tray_stage = None
    self._last_telemetry_t = -1.0

  @messages.handler
  def on_hot_reload(self, event: messages.HotReloadEvent) -> None:
    if self in event.plugins:
      self.handle.reload()

  @messages.handler
  def on_gantry_config(self, snapshot: user_messages.GantryConfig) -> None:
    changed = (
        snapshot.scene_mode != self.scene_mode
        or snapshot.robot_model != self.robot_model
        or snapshot.cobot_finish != self.cobot_finish
        or snapshot.gantry_finish != self.gantry_finish
        or snapshot.mount_mode != self.mount_mode
        or snapshot.ceiling_enclosure != self.ceiling_enclosure
        or snapshot.portal_frame != self.portal_frame
        or abs(snapshot.rail_height_m - self.rail_height_m) > 1e-4
        or abs(snapshot.rail_y_m - self.rail_y_m) > 1e-4
    )
    self.scene_mode = snapshot.scene_mode
    self.robot_model = snapshot.robot_model
    self.cobot_finish = snapshot.cobot_finish
    self.gantry_finish = snapshot.gantry_finish
    self.mount_mode = snapshot.mount_mode
    self.ceiling_enclosure = snapshot.ceiling_enclosure
    self.portal_frame = bool(snapshot.portal_frame)
    self.rail_height_m = float(np.clip(snapshot.rail_height_m, 2.30, 2.75))
    self.rail_y_m = float(np.clip(snapshot.rail_y_m, -0.96, -0.70))
    if changed:
      self.handle.reload()

  @messages.handler
  def on_render_config(self, snapshot: user_messages.RenderLightingConfig) -> None:
    self.exposure = snapshot.exposure
    self.ibl_intensity = snapshot.ibl_intensity
    self.bay_intensity = snapshot.bay_intensity
    self.bloom_enabled = snapshot.bloom_enabled
    self.bloom_strength = snapshot.bloom_strength
    self.ssao_enabled = snapshot.ssao_enabled
    self.tone_mapping = snapshot.tone_mapping
    self.pastry_load = snapshot.pastry_load
    self.handle.reload()

  @messages.handler
  def on_workcell_control(self, snapshot: user_messages.WorkcellControl) -> None:
    sched_dirty = (
        snapshot.rail_mode != self.rail_mode
        or abs(snapshot.rail_max_accel - self.rail_max_accel) > 1e-3
        or abs(snapshot.rail_max_vel - self.rail_max_vel) > 1e-3
    )
    self.door_deg = snapshot.door_deg
    self.handle_deg = snapshot.handle_deg
    self.fan_rad_s = snapshot.fan_rad_s
    self.damper_deg = snapshot.damper_deg
    self.robot_mode = snapshot.robot_mode
    self.manual_joints_deg = snapshot.manual_joints_deg
    self.clamp_open_mm = snapshot.clamp_open_mm
    self.show_ghost_path = snapshot.show_ghost_path
    self.ghost_progress = snapshot.ghost_progress
    self.rail_mode = snapshot.rail_mode
    self.rail_max_accel = float(np.clip(snapshot.rail_max_accel, 0.15, 2.50))
    self.rail_max_vel = float(np.clip(snapshot.rail_max_vel, 0.10, 1.20))
    self.manual_rail_x = float(
        np.clip(snapshot.manual_rail_x, RAIL_TRAVEL_RANGE[0], RAIL_TRAVEL_RANGE[1])
    )
    lift_max = self._eff_lift_max()
    self.manual_lift_m = float(np.clip(snapshot.manual_lift_m, 0.0, lift_max))
    self.lineup_motion = snapshot.lineup_motion
    self.lineup_lifts_m = tuple(
        float(np.clip(v, 0.0, lift_max)) for v in snapshot.lineup_lifts_m
    )
    self.ceiling_xray = bool(snapshot.ceiling_xray)
    if (
        sched_dirty
        and self.scene_mode == 'workcell'
        and self.handle.model is not None
        and self._waypoints
    ):
      self._build_demo_schedule(self.handle.model)

  @messages.handler
  def on_stage_tray(self, event: user_messages.StageTrayEvent) -> None:
    self._pending_tray_stage = event.target

  @messages.handler
  def on_run_bakery_task(self, event: user_messages.RunBakeryTaskEvent) -> None:
    self._pending_orch_task = (event.task, bool(event.loop))
    self._orch_task = event.task
    self._orch_loop = bool(event.loop)
    self.robot_mode = 'bakery_orchestrator'
    if (
        self.scene_mode != 'workcell'
        or self.mount_mode != 'ceiling_rail'
        or self._active_rdef_slug != 'fairino-fr10'
        or not self._is_fixed_rail()
    ):
      self.scene_mode = 'workcell'
      self.robot_model = 'fairino-fr10'
      self.mount_mode = 'ceiling_rail'
      if not self._is_fixed_rail():
        self.ceiling_enclosure = 'direct_ceiling'
      self.handle.reload()

  @messages.handler
  def on_oven_preset(self, event: user_messages.OvenPresetEvent) -> None:
    if event.preset == 'open_load':
      self.door_deg = 102.0
      self.handle_deg = 0.0
      self.fan_rad_s = 0.0
      self.damper_deg = 0.0
      self.robot_mode = 'oven_mouth'
    elif event.preset == 'close_bake':
      self.door_deg = 0.0
      self.handle_deg = 0.0
      self.fan_rad_s = 155.0
      self.damper_deg = 32.0
      self.robot_mode = 'home'

  @messages.handler
  def on_bake(self, event: user_messages.BakeSceneEvent) -> None:
    del event
    if self.spec is None:
      return
    SCENE_XML.write_text(self.spec.to_xml(), encoding='utf-8')
    self.handle.dispatch(messages.LoadModelEvent(path=str(SCENE_XML)))

  def _step_rail_limiter(self, target_x: float, dt: float) -> tuple[float, float, bool]:
    """Online acceleration- and velocity-limited rail command tracker."""
    err = target_x - self._rail_cmd_x
    if abs(err) < 5e-4 and abs(self._rail_cmd_v) < 5e-3:
      self._rail_cmd_x = target_x
      self._rail_cmd_v = 0.0
      return target_x, 0.0, True

    a_lim = float(self.rail_max_accel)
    v_lim = float(self.rail_max_vel)
    v_des = math.copysign(min(v_lim, math.sqrt(2.0 * a_lim * abs(err))), err)
    dv = v_des - self._rail_cmd_v
    max_dv = a_lim * dt
    a_cmd = float(np.clip(dv, -max_dv, max_dv)) / max(1e-6, dt)
    self._rail_cmd_v += a_cmd * dt
    self._rail_cmd_x = float(
        np.clip(
            self._rail_cmd_x + self._rail_cmd_v * dt,
            RAIL_TRAVEL_RANGE[0],
            RAIL_TRAVEL_RANGE[1],
        )
    )
    return self._rail_cmd_x, a_cmd, False

  def _drive_lift_stages(
      self,
      data: mujoco.MjData,
      lift_aids: list[int],
      lift_dofs: list[int],
      lift_target_m: float,
      lift_vel_m_s: float = 0.0,
  ) -> None:
    """Drive flat-scissor prismatic Z-lift with gravity + velocity feedforward."""
    n = max(1, len(lift_aids))
    lift_max = self._eff_lift_max()
    per_pos = float(np.clip(lift_target_m, 0.0, lift_max)) / float(n)
    per_vel = float(lift_vel_m_s) / float(n)
    for aid, dof in zip(lift_aids, lift_dofs):
      ff = (float(data.qfrc_bias[dof]) + LIFT_SERVO_KV * per_vel) / LIFT_SERVO_KP
      data.ctrl[aid] = float(np.clip(per_pos + ff, -0.30, lift_max + 0.30))

  @messages.handler
  def on_pre_step(self, event: messages.PreStepEvent) -> None:
    model, data = event.model, event.data
    dt = float(model.opt.timestep)
    self._apply_ceiling_xray(model)
    if self._pending_tray_stage is not None:
      self._stage_tray(model, data, self._pending_tray_stage)
      self._pending_tray_stage = None

    data.ctrl[model.actuator('oven_door_act').id] = math.radians(self.door_deg)
    data.ctrl[model.actuator('oven_handle_act').id] = math.radians(self.handle_deg)
    data.ctrl[model.actuator('oven_fan_act').id] = float(self.fan_rad_s)
    data.ctrl[model.actuator('oven_damper_act').id] = math.radians(self.damper_deg)
    for caid in self._clamp_act_ids:
      data.ctrl[caid] = float(self.clamp_open_mm / 1000.0)

    lift_max = self._eff_lift_max()

    if self.scene_mode == 'finish_lineup':
      if not self._lineup_arms:
        return
      targets = self._lineup_target_lifts(float(data.time))
      period = 7.0
      omega = 2.0 * math.pi / period
      wave = 0.5 - 0.5 * math.cos(omega * float(data.time))
      dwave = 0.5 * omega * math.sin(omega * float(data.time))

      arm_door_states: list[tuple[float, float, float]] = []
      for idx, arm in enumerate(self._lineup_arms):
        _, aids, dofs, lift_jids, lift_aids, lift_dofs, _, scis_aids, _, q_stow, q_drop, q_ready, q_a, q_b, _ = arm
        ax = LINEUP_STATIONS[idx][1]
        actual_l = sum(float(data.qpos[int(model.jnt_qposadr[j])]) for j in lift_jids)
        arm_door_states.append((ax, targets[idx], actual_l))

        # Safety interlock: wait for bay doors to swing open before dropping out of ceiling void
        eff_target = targets[idx]
        if eff_target > 0.04 and actual_l < 0.08 and not self._bay_door_is_open(model, data, ax):
          eff_target = 0.0

        cur_l = self._lineup_lift_cmds[idx]
        step_dl = float(np.clip(eff_target - cur_l, -LIFT_MAX_VEL * dt, LIFT_MAX_VEL * dt))
        new_l = float(np.clip(cur_l + step_dl, 0.0, lift_max))
        self._lineup_lift_cmds[idx] = new_l
        l_vel = step_dl / max(1e-6, dt)
        self._drive_lift_stages(data, lift_aids, lift_dofs, new_l, l_vel)
        self._drive_scissor_actuators(data, scis_aids, actual_l)

        # Narrow parallel fold -> shoulder tilt -> ready -> smooth work pose (fixed-rail Option A1/A2 OR lifted Option D/E)
        q_work = q_a + (q_b - q_a) * wave
        if self._is_fixed_rail():
          u = self._lineup_fixed_deploy_frac(idx, float(data.time))
          q_t, s_dep = self._fixed_rail_blend_q(u, q_stow, q_drop, q_ready, q_work)
        else:
          q_t, s_dep = self._lineup_blend_q(new_l, q_stow, q_ready, q_work)
        qd_work = (q_b - q_a) * dwave * s_dep
        for k, aid in enumerate(aids):
          kp, kv, _ = ARM_SERVO_SPECS[k]
          ff = (float(data.qfrc_bias[dofs[k]]) + kv * float(qd_work[k])) / kp
          data.ctrl[aid] = float(q_t[k] + ff)

      self._drive_pocket_doors(model, data, arm_door_states)
      self._last_rail_a = 0.0
      self._last_rail_locked = True
      mode_names = {
          'staggered': 'Lineup: Stowed in Ceiling | Mid | Deployed',
          'cycle_stow': 'Lineup: Motorized Fold-in-Place Cycle',
          'all_deployed': 'Lineup: All Deployed (Working Height)',
          'all_stowed': 'Lineup: All Folded Inside Ceiling',
          'manual': 'Lineup: Manual Per-Arm Lift Control',
      }
      self._last_phase_label = mode_names.get(self.lineup_motion, 'Lineup')
      return

    if not self._arm_act_ids:
      return

    qd_target = np.zeros(6, dtype=np.float64)
    lift_target = 0.0
    lift_vel = 0.0
    actual_l = (
        sum(float(data.qpos[int(model.jnt_qposadr[j])]) for j in self._lift_jnt_ids)
        if self._lift_jnt_ids
        else 0.0
    )
    cur_rx = float(data.qpos[self._rail_qpos_adr]) if self._rail_qpos_adr >= 0 else 0.0

    if self._pending_orch_task is not None and self._orch is not None:
      task, loop = self._pending_orch_task
      self._pending_orch_task = None
      self._start_orchestrated_task(model, data, task, loop)

    if self.robot_mode == 'bakery_orchestrator' and self._orch_plan:
      t_local = max(0.0, float(data.time) - self._orch_start_t)
      if self._orch_loop and t_local >= self._orch_total_s + 1.4:
        self._start_orchestrated_task(model, data, self._orch_task, True)
        t_local = 0.0
      rx, rv, q_target, qd_target, clamp_m, door_deg, fan_rad_s, damper_deg, phase_label, _ = (
          bo.BakeryTaskOrchestrator.sample_plan(self._orch_plan, t_local)
      )
      self._apply_orch_servo_gains(model, stiff=True)
      data.ctrl[model.actuator('oven_door_act').id] = math.radians(door_deg)
      data.ctrl[model.actuator('oven_handle_act').id] = 0.0
      data.ctrl[model.actuator('oven_fan_act').id] = float(fan_rad_s)
      data.ctrl[model.actuator('oven_damper_act').id] = math.radians(damper_deg)
      for caid in self._clamp_act_ids:
        data.ctrl[caid] = float(clamp_m)

      rail_ff = (
          float(data.qfrc_bias[self._rail_dof_adr]) + RAIL_SERVO_KV * float(rv)
      ) / RAIL_SERVO_KP
      data.ctrl[self._rail_act_id] = float(
          np.clip(rx + rail_ff, RAIL_TRAVEL_RANGE[0], RAIL_TRAVEL_RANGE[1])
      )
      tau_pay = bo.compute_payload_gravity_ff(
          model, data, self._ee_site_id, self._arm_dof_adrs, carrying=(clamp_m < 0.0)
      )
      for k, aid in enumerate(self._arm_act_ids):
        kp, kv, _ = bo.ORCH_ARM_SERVO_SPECS[k]
        ff = (
            float(data.qfrc_bias[self._arm_dof_adrs[k]])
            + float(tau_pay[k])
            + kv * float(qd_target[k])
        ) / kp
        data.ctrl[aid] = float(q_target[k] + ff)

      self._rail_cmd_x = rx
      self._rail_cmd_v = rv
      self._last_rail_a = 0.0
      self._last_rail_locked = abs(rv) < 1e-3
      self._last_phase_label = phase_label

      # Measure verified physical receipts once settled at target stations
      if (
          not self._orch_oven_verified
          and self._orch_task in ('load_oven', 'full_bake_cycle')
          and (
              phase_label.startswith('Oven: Baking')
              or (self._orch_task == 'load_oven' and t_local >= self._orch_total_s)
          )
      ):
        rec = bo.verify_tray_at_station(
            'load_oven',
            'oven_rail2',
            OVEN_RAIL2_WORLD,
            bo.measure_tray_state(model, data),
            require_oven_touch=True,
        )
        self._orch_oven_verified = True
        st = 'PASS' if rec.passed else 'FAIL'
        self._last_receipt_summary = (
            f'{st}: oven_rail2 ({rec.pos_err_mm:.1f}mm, {rec.oven_rail2_touch_n:.1f}N)'
        )
      if (
          not self._orch_rack_verified
          and self._orch_task in ('unload_to_rack', 'full_bake_cycle')
          and t_local >= self._orch_total_s
      ):
        rec = bo.verify_tray_at_station(
            'unload_to_rack',
            'cooling_rack_slot7',
            COOLING_SLOT7_WORLD,
            bo.measure_tray_state(model, data),
            require_rack_slot7=True,
        )
        self._orch_rack_verified = True
        st = 'PASS' if rec.passed else 'FAIL'
        self._last_receipt_summary = (
            f'{st}: cooling_rack_slot7 ({rec.pos_err_mm:.1f}mm, {rec.rack_slot7_contacts} contacts)'
        )
      return

    if self._arm_act_ids:
      self._apply_orch_servo_gains(model, stiff=False)

    if self.robot_mode == 'auto_demo' and self._schedule:
      t_mod = float(data.time) % max(1e-3, self._schedule_total_s)
      rx, rv, ra, lift_target, lift_vel, q_target, qd_target, phase_label, rail_locked = (
          self._sample_schedule(t_mod)
      )
      self._rail_cmd_x = rx
      self._rail_cmd_v = rv
      self._lift_cmd_m = lift_target
      self._last_rail_a = ra
      self._last_phase_label = phase_label
      self._last_rail_locked = rail_locked
      self._drive_pocket_doors(model, data, [(cur_rx, lift_target, actual_l)])
    elif self.robot_mode == 'stow_in_place':
      # Fold high clear of stations FIRST, then collapse scissor flat AT THE CURRENT X POSITION!
      rx = self._rail_cmd_x
      self._rail_cmd_v = 0.0
      q_stow = self._waypoints['home'][2]
      q_ready = self._waypoints.get('ready_high', self._waypoints['home'])[2]
      cur_q = np.array([float(data.qpos[int(model.jnt_qposadr[j])]) for j in self._arm_jnt_ids])
      if self._is_fixed_rail():
        q_drop = self._fixed_rail_drop_q(self._active_rdef_slug, q_stow)
        lift_target, lift_vel = 0.0, 0.0
        # Fold elbow cleanly below beam (q_drop) before tilting shoulder flat against fixed rail (q_stow)
        if abs(float(cur_q[2] - q_stow[2])) > math.radians(18.0):
          q_target = q_drop
        else:
          q_target = q_stow
      else:
        l_fold = 0.28
        # Lift straight up away from tabletops/oven FIRST, fold cleanly at l_fold, then collapse to 9 cm!
        if self._lift_cmd_m > l_fold + 0.02:
          dl = float(np.clip(l_fold - self._lift_cmd_m, -LIFT_MAX_VEL * dt, LIFT_MAX_VEL * dt))
          self._lift_cmd_m = float(np.clip(self._lift_cmd_m + dl, 0.0, lift_max))
          lift_target, lift_vel = self._lift_cmd_m, dl / max(1e-6, dt)
          # Keep arm gently lifting clear of prep table before swinging into q_ready
          q_target = cur_q if self._lift_cmd_m > l_fold + 0.14 else q_ready
        elif float(np.max(np.abs(cur_q - q_stow))) > math.radians(14.0) and actual_l > 0.04:
          # Hold at clearance height while folding cleanly into narrow parallel q_stow
          lift_target, lift_vel = self._lift_cmd_m, 0.0
          q_target = q_stow
        else:
          dl = float(np.clip(0.0 - self._lift_cmd_m, -LIFT_MAX_VEL * dt, LIFT_MAX_VEL * dt))
          self._lift_cmd_m = float(np.clip(self._lift_cmd_m + dl, 0.0, lift_max))
          lift_target, lift_vel = self._lift_cmd_m, dl / max(1e-6, dt)
          q_target = q_stow
      self._last_rail_a = 0.0
      self._last_rail_locked = True
      self._last_phase_label = f'Folded in Ceiling Here (X={rx:+.2f} m)'
      self._drive_pocket_doors(model, data, [(cur_rx, 0.0, actual_l)])
    elif self.robot_mode in self._waypoints:
      rx_goal, l_goal, q_goal = self._waypoints[self.robot_mode]
      if self._rail_act_id >= 0:
        far_x = abs(rx_goal - self._rail_cmd_x) > 0.04
        if self.rail_mode == 'sequential' and far_x and self._lift_cmd_m > 0.04:
          dl = float(np.clip(0.0 - self._lift_cmd_m, -LIFT_MAX_VEL * dt, LIFT_MAX_VEL * dt))
          self._lift_cmd_m = float(np.clip(self._lift_cmd_m + dl, 0.0, lift_max))
          lift_target, lift_vel = self._lift_cmd_m, dl / max(1e-6, dt)
          rx, ra, locked = self._rail_cmd_x, 0.0, True
          q_target = self._waypoints['home'][2]
          self._last_phase_label = 'Stowing Into Ceiling Before Rail Slide'
          self._drive_pocket_doors(model, data, [(cur_rx, 0.0, actual_l)])
        elif self.rail_mode == 'sequential' and far_x:
          rx, ra, locked = self._step_rail_limiter(rx_goal, dt)
          lift_target, lift_vel = self._lift_cmd_m, 0.0
          q_target = self._waypoints['home'][2]
          self._last_phase_label = f'Sliding Inside Ceiling -> {self.robot_mode}'
          self._drive_pocket_doors(model, data, [(cur_rx, 0.0, actual_l)])
        else:
          rx, ra, locked = self._step_rail_limiter(rx_goal, dt)
          self._drive_pocket_doors(model, data, [(cur_rx, l_goal, actual_l)])
          eff_l_goal = l_goal
          if eff_l_goal > 0.04 and actual_l < 0.08 and not self._bay_door_is_open(model, data, cur_rx):
            eff_l_goal = 0.0
          dl = float(np.clip(eff_l_goal - self._lift_cmd_m, -LIFT_MAX_VEL * dt, LIFT_MAX_VEL * dt))
          self._lift_cmd_m = float(np.clip(self._lift_cmd_m + dl, 0.0, lift_max))
          lift_target, lift_vel = self._lift_cmd_m, dl / max(1e-6, dt)
          q_stow = self._waypoints['home'][2]
          if self._is_pocket() and self._lift_cmd_m < 0.26:
            q_target = q_stow
          else:
            q_target = q_goal
          self._last_phase_label = (
              'Folded Inside Ceiling' if self.robot_mode == 'home' else f'Station: {self.robot_mode}'
          )
        self._last_rail_a = ra
        self._last_rail_locked = locked
      else:
        rx = 0.0
        q_target = q_goal
        self._last_rail_a = 0.0
        self._last_rail_locked = True
        self._last_phase_label = f'Station: {self.robot_mode}'
    else:
      q_target = np.radians(self.manual_joints_deg)
      if self._rail_act_id >= 0:
        rx, ra, locked = self._step_rail_limiter(self.manual_rail_x, dt)
        self._drive_pocket_doors(model, data, [(cur_rx, self.manual_lift_m, actual_l)])
        eff_l_goal = self.manual_lift_m
        if eff_l_goal > 0.04 and actual_l < 0.08 and not self._bay_door_is_open(model, data, cur_rx):
          eff_l_goal = 0.0
        dl = float(np.clip(eff_l_goal - self._lift_cmd_m, -LIFT_MAX_VEL * dt, LIFT_MAX_VEL * dt))
        self._lift_cmd_m = float(np.clip(self._lift_cmd_m + dl, 0.0, lift_max))
        lift_target, lift_vel = self._lift_cmd_m, dl / max(1e-6, dt)
        self._last_rail_a = ra
        self._last_rail_locked = locked
      else:
        rx = 0.0
        self._last_rail_a = 0.0
        self._last_rail_locked = True
      self._last_phase_label = 'Manual Rail + Lift + Joints'

    if self._rail_act_id >= 0:
      rail_ff = (
          float(data.qfrc_bias[self._rail_dof_adr])
          + RAIL_SERVO_KV * float(self._rail_cmd_v)
      ) / RAIL_SERVO_KP
      data.ctrl[self._rail_act_id] = float(
          np.clip(rx + rail_ff, RAIL_TRAVEL_RANGE[0], RAIL_TRAVEL_RANGE[1])
      )
    if self._lift_act_ids:
      self._drive_lift_stages(data, self._lift_act_ids, self._lift_dof_adrs, lift_target, lift_vel)
    if self._scissor_act_ids:
      self._drive_scissor_actuators(data, self._scissor_act_ids, actual_l)

    for k, aid in enumerate(self._arm_act_ids):
      kp, kv, _ = ARM_SERVO_SPECS[k]
      ff = (float(data.qfrc_bias[self._arm_dof_adrs[k]]) + kv * float(qd_target[k])) / kp
      data.ctrl[aid] = float(q_target[k] + ff)

  @messages.handler
  def on_post_step(self, event: messages.PostStepEvent) -> None:
    model, data = event.model, event.data
    if not self._arm_jnt_ids:
      return
    if self._last_telemetry_t >= 0.0 and abs(data.time - self._last_telemetry_t) < 0.03:
      return
    self._last_telemetry_t = float(data.time)

    door_deg = math.degrees(
        float(data.qpos[int(model.jnt_qposadr[model.joint('oven/mbco4_door_hinge').id])])
    )
    handle_deg = math.degrees(
        float(data.qpos[int(model.jnt_qposadr[model.joint('oven/mbco4_handle_latch').id])])
    )
    fan_rad_s = float(
        data.qvel[int(model.jnt_dofadr[model.joint('oven/mbco4_fan_spin').id])]
    )
    damper_deg = math.degrees(
        float(data.qpos[int(model.jnt_qposadr[model.joint('oven/mbco4_damper_hinge').id])])
    )
    touch_n = float(data.sensor('oven/mbco4_rail2_touch').data[0])
    arm_deg = tuple(
        round(math.degrees(float(data.qpos[int(model.jnt_qposadr[j])])), 1)
        for j in self._arm_jnt_ids
    )
    ee_pos = tuple(float(v) for v in data.site_xpos[self._ee_site_id])

    rail_x = float(data.qpos[self._rail_qpos_adr]) if self._rail_qpos_adr >= 0 else 0.0
    rail_v = float(data.qvel[self._rail_dof_adr]) if self._rail_dof_adr >= 0 else 0.0
    rail_a = float(self._last_rail_a) if self._rail_dof_adr >= 0 else 0.0

    if self.scene_mode == 'finish_lineup':
      all_aids = [aid for arm in self._lineup_arms for aid in arm[1]]
      peak_torque = max((abs(float(data.actuator_force[a])) for a in all_aids), default=0.0)
      arm_contacts = sum(
          _count_arm_contacts(model, data, arm_prefix=f'arm{i}/')
          for i in range(len(self._lineup_arms))
      )
      lineup_lifts = tuple(
          sum(float(data.qpos[int(model.jnt_qposadr[j])]) for j in arm[3])
          for arm in self._lineup_arms
      )
      lift_ext = lineup_lifts[1] if len(lineup_lifts) > 1 else 0.0
      flange_z = self._eff_rail_z() - lift_ext
      # Lowest link Z across whichever arm is currently stowed highest (Arm 0 in staggered)
      arm0_bids = self._lineup_arms[0][8] if self._lineup_arms else []
      min_arm_z = min((float(data.xpos[b][2]) for b in arm0_bids), default=flange_z)
    else:
      peak_torque = max(abs(float(data.actuator_force[aid])) for aid in self._arm_act_ids)
      if self.robot_mode == 'bakery_orchestrator':
        # Count unexpected non-tray collisions only (gripper<->tray grasp is intentional)
        arm_contacts = 0
        for ci in range(data.ncon):
          g1 = mujoco.mj_id2name(model, mujoco.mjtObj.mjOBJ_GEOM, data.contact[ci].geom1) or ''
          g2 = mujoco.mj_id2name(model, mujoco.mjtObj.mjOBJ_GEOM, data.contact[ci].geom2) or ''
          if ('arm/' in g1 or 'arm/' in g2) and ('tray/' not in g1 and 'tray/' not in g2):
            arm_contacts += 1
      else:
        arm_contacts = _count_arm_contacts(model, data, arm_prefix='arm/')
      lift_ext = (
          sum(float(data.qpos[int(model.jnt_qposadr[j])]) for j in self._lift_jnt_ids)
          if self._lift_jnt_ids
          else 0.0
      )
      flange_z = self._eff_rail_z() - lift_ext if self._lift_jnt_ids else ARM_BASE_POS[2]
      min_arm_z = min(
          (float(data.xpos[b][2]) for b in self._arm_body_ids),
          default=ee_pos[2],
      )
      min_arm_z = min(min_arm_z, ee_pos[2])
      lineup_lifts = (lift_ext, lift_ext, lift_ext)

    show_ghost = self.show_ghost_path and self.scene_mode == 'workcell' and bool(self._planned_ee_pts)
    if show_ghost:
      if self.robot_mode == 'bakery_orchestrator' and self._orch_total_s > 1e-3:
        gu = float(np.clip((float(data.time) - self._orch_start_t) / self._orch_total_s, 0.0, 1.0))
      elif self.robot_mode == 'auto_demo':
        tot = max(1e-3, self._schedule_total_s)
        gu = ((float(data.time) + 1.4) % tot) / tot
      else:
        gu = float(np.clip(self.ghost_progress, 0.0, 1.0))
      g_idx = min(
          len(self._planned_ee_pts) - 1,
          max(0, int(round(gu * (len(self._planned_ee_pts) - 1)))),
      )
      ghost_ee_pos = self._planned_ee_pts[g_idx]
      ghost_ee_mat = self._planned_ee_mats[g_idx]
      ghost_arm_joints = tuple(self._planned_arm_pts[g_idx])
      ghost_car = (
          self._planned_carriage_pts[g_idx]
          if g_idx < len(self._planned_carriage_pts)
          else None
      )
    else:
      ghost_ee_pos = ee_pos
      ghost_ee_mat = (1.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 1.0)
      ghost_arm_joints = ()
      ghost_car = None

    orch_prog = (
        float(np.clip((float(data.time) - self._orch_start_t) / max(1e-3, self._orch_total_s), 0.0, 1.0))
        if self.robot_mode == 'bakery_orchestrator' and self._orch_plan
        else 0.0
    )
    self.handle.send_to_viewer(
        user_messages.WorkcellTelemetry(
            sim_time=float(data.time),
            scene_mode=self.scene_mode,
            mount_mode=self.mount_mode,
            phase_label=self._last_phase_label,
            orchestrator_task=self._orch_task if self.robot_mode == 'bakery_orchestrator' else 'idle',
            orchestrator_progress=orch_prog,
            last_receipt_summary=self._last_receipt_summary,
            door_deg=door_deg,
            handle_deg=handle_deg,
            fan_rpm=fan_rad_s * 60.0 / (2.0 * math.pi),
            damper_deg=damper_deg,
            rail2_touch_n=touch_n,
            arm_joints_deg=arm_deg,
            ee_pos=ee_pos,
            ceiling_enclosure=self.ceiling_enclosure,
            portal_frame=self.portal_frame,
            doors_open_flags=self._doors_open_flags,
            ceiling_slab_z_m=self._eff_slab_z(),
            lift_max_m=self._eff_lift_max(),
            rail_x_m=rail_x,
            rail_vel_m_s=rail_v,
            rail_accel_m_s2=rail_a,
            rail_locked=self._last_rail_locked,
            lift_ext_m=lift_ext,
            flange_z_m=flange_z,
            min_arm_z_m=min_arm_z,
            lineup_lifts_actual_m=lineup_lifts,
            peak_arm_torque_nm=peak_torque,
            arm_contact_count=arm_contacts,
            path_points=tuple(self._planned_ee_pts) if show_ghost else (),
            ghost_ee_pos=ghost_ee_pos,
            ghost_ee_mat=ghost_ee_mat,
            ghost_arm_joints=ghost_arm_joints if show_ghost else (),
            ghost_carriage_pos=ghost_car if show_ghost else None,
        )
    )
