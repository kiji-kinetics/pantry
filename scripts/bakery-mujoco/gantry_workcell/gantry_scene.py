"""Shared MuJoCo 4.0 MjSpec builder for the Option A1/A2 Ceiling Gantry Workcell.

Builds the open-sided Filament PBR retail bakery workcell in Python using MjSpec:
- Option A1 Direct Ceiling Fixed Rail (2.65 m standard retail ceiling, 0 pillars)
- Option A2 Hidden Rear-Wall C-Frame (strict-lease fallback, 0 front pillars)
- Optional Option D/E reference rails and shallow ceiling pocket enclosures
- Multi-cobot support (FAIRINO FR10, UR5e, FANUC CRX-10iA/L, DOBOT CR10) with
  Filament PBR finishes in both Active Workcell and 3-Finish Lineup modes
- Reuses shared procedural texture, actuator, and visual helpers from
  `studio_workcell/workcell_scene.py` without duplicating them.

Offline preview and verification only (Plan 42B keeps production controllers in Rust).
"""

from __future__ import annotations

import dataclasses
import importlib.util
import math
import os
import pathlib
import sys

import mujoco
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
HERO_MESH_DIR = REPO_ROOT / 'assets/bakery-mujoco/gantry-workcell/hero_meshes'
SCENE_XML = WORKSPACE_DIR / 'scene.xml'

# Workcell layout coordinates (meters, Z-up, oven front faces -Y).
OVEN_POS = (0.58, 0.16, 0.85)
OVEN_RAIL2_WORLD = (OVEN_POS[0] - 0.09, OVEN_POS[1] - 0.14, OVEN_POS[2] + 0.2655)
PREP_TABLE_POS = (-0.88, -0.22, 0.0)
PREP_TABLE_TOP_Z = 0.850
PREP_CRADLE_TOP_Z = 0.925  # 75 mm stainless tray staging cradle on 0.85 m prep table (clears 40 mm adapter!)
PREP_TRAY_WORLD = (-0.64, -0.26, PREP_CRADLE_TOP_Z + 0.0005)
GAUNTLET_PREP_TRAY_WORLD = (-0.64, -0.22, PREP_TABLE_TOP_Z + 0.0005)
GAUNTLET_BYSTANDER_POS = (-1.18, 0.02, PREP_TABLE_TOP_Z + 0.0355)
GAUNTLET_OVEN_RAIL2_OFFSET = (-0.0900, -0.1400, 0.2650)
GAUNTLET_HOME_RAIL_X = -0.10
GAUNTLET_HOME_ARM_Q = np.radians([-78.0, -56.0, -96.0, -28.0, 78.0, 90.0])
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
    (620.0, 62.0, 330.0),
    (680.0, 72.0, 330.0),
    (480.0, 54.0, 180.0),
    (220.0, 26.0, 56.0),
    (170.0, 20.0, 56.0),
    (130.0, 16.0, 56.0),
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
        flange_body='fairino-fr10__flange',
        flange_pos=(0.0, 0.0, 0.0),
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
    'silicone_cream': {
        'body': ((0.76, 0.65, 0.49, 1.0), 0.0, 0.64),
        'cap': ((0.76, 0.65, 0.49, 1.0), 0.0, 0.62),
        'joint': ((0.042, 0.019, 0.012, 1.0), 0.0, 0.50),
        'trim': ((0.032, 0.015, 0.010, 1.0), 0.0, 0.56),
        'accent': ((0.18, 0.048, 0.021, 1.0), 0.0, 0.48),
        'gripper_body': ((0.048, 0.023, 0.015, 1.0), 0.14, 0.44),
        'gripper_fork': ((0.82, 0.84, 0.87, 1.0), 0.92, 0.22),
    },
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



def _load_shared_workcell_scene():
  """Load sibling `studio_workcell/workcell_scene.py` without polluting `sys.path`."""
  mod_name = '_pantry_shared_workcell_scene'
  if mod_name in sys.modules:
    return sys.modules[mod_name]
  ws_path = WORKSPACE_DIR.parent / 'studio_workcell' / 'workcell_scene.py'
  spec = importlib.util.spec_from_file_location(mod_name, ws_path)
  if spec is None or spec.loader is None:
    raise ImportError(f'Unable to load shared workcell_scene from {ws_path}')
  mod = importlib.util.module_from_spec(spec)
  sys.modules[mod_name] = mod
  spec.loader.exec_module(mod)
  return mod


_SHARED_SCENE = _load_shared_workcell_scene()
_write_rgb_png = _SHARED_SCENE._write_rgb_png
_ensure_procedural_textures = _SHARED_SCENE.ensure_procedural_textures
_add_pd_actuator = _SHARED_SCENE.add_pd_actuator
_add_vel_actuator = _SHARED_SCENE.add_vel_actuator
_add_visual_box = _SHARED_SCENE._add_visual_box
_add_visual_cyl = _SHARED_SCENE._add_visual_cyl
_add_croissant_cluster = _SHARED_SCENE._add_croissant_cluster
_build_spanner_gripper_spec = _SHARED_SCENE._build_spanner_gripper_spec
FR10_GAUNTLET_SERVO_PARAMS = _SHARED_SCENE.FR10_SERVO_PARAMS
SPANNER_CENTER_X = _SHARED_SCENE.SPANNER_CENTER_X
SPANNER_DROP_Z = _SHARED_SCENE.SPANNER_DROP_Z
GRIPPER_OPEN_M = _SHARED_SCENE.GRIPPER_OPEN_M
GRIPPER_CLOSE_M = _SHARED_SCENE.GRIPPER_CLOSE_M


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
    rdef: RobotDef, finish_key: str, mat_prefix: str, *, use_spanner: bool = False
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

  if finish_key == 'silicone_cream' and rdef.slug == 'fairino-fr10':
    # Purely visual (group=2, contype=0, mass=0) food-grade silicone rotary joint
    # seals (terracotta) and warm-amber halo LED collars measured against FR10 STLs.
    robot_spec.add_material(
        name=f'{mat_prefix}_seal',
        rgba=[0.18, 0.048, 0.021, 1.0],
        metallic=0.0,
        roughness=0.48,
    )
    robot_spec.add_material(
        name=f'{mat_prefix}_halo_led',
        rgba=[1.0, 0.80, 0.42, 1.0],
        metallic=0.0,
        roughness=0.18,
        emission=2.6,
    )
    silicone_collars: tuple[tuple[str, str, tuple[float, float, float], tuple[float, float], str], ...] = (
        ('fairino-fr10__base_link', 'base_halo_led', (0.0, 0.0, 0.0750), (0.0772, 0.0040), f'{mat_prefix}_halo_led'),
        ('fairino-fr10__shoulder_link', 'j1_seal_ring', (0.0, 0.0, 0.0865), (0.0776, 0.0072), f'{mat_prefix}_seal'),
        ('fairino-fr10__upperarm_link', 'j2_seal_ring', (0.0, 0.0, 0.0920), (0.0782, 0.0080), f'{mat_prefix}_seal'),
        ('fairino-fr10__forearm_link', 'j3_seal_ring', (0.0, 0.0, 0.1070), (0.0608, 0.0072), f'{mat_prefix}_seal'),
        ('fairino-fr10__wrist1_link', 'j4_seal_ring', (0.0, 0.0, 0.1095), (0.0472, 0.0058), f'{mat_prefix}_seal'),
        ('fairino-fr10__wrist2_link', 'j5_seal_ring', (0.0, 0.0, 0.0645), (0.0472, 0.0058), f'{mat_prefix}_seal'),
        ('fairino-fr10__wrist3_link', 'j6_seal_ring', (0.0, 0.0, 0.0640), (0.0472, 0.0052), f'{mat_prefix}_seal'),
        ('fairino-fr10__wrist3_link', 'wrist_halo_led', (0.0, 0.0, 0.0732), (0.0462, 0.0038), f'{mat_prefix}_halo_led'),
    )
    for bname, gname, pos, size, mname in silicone_collars:
      _add_visual_cyl(robot_spec.body(bname), f'fairino-fr10__{gname}', pos, size, mname)

  if rdef.slug not in ('fairino-fr10', 'fairino-fr5'):
    for j in robot_spec.joints:
      j.damping = [6.0, 0.0, 0.0] if use_spanner else [4.0, 0.0, 0.0]
      j.armature = 0.06 if use_spanner else 0.05

  if use_spanner:
    for b in robot_spec.bodies:
      if b.name and b.name != 'world':
        b.gravcomp = 1.0

  for b1, b2 in rdef.adjacent_excludes:
    robot_spec.add_exclude(bodyname1=b1, bodyname2=b2)

  if use_spanner:
    grip_spec = _build_spanner_gripper_spec()
    for b in grip_spec.bodies:
      if b.name and b.name != 'world':
        b.gravcomp = 1.0
  else:
    grip_spec = mujoco.MjSpec.from_file(str(rdef.gripper_xml))
    gb_rgba, gb_met, gb_rough = palette['gripper_body']
    gf_rgba, gf_met, gf_rough = palette['gripper_fork']
    gp_rgba = (0.12, 0.13, 0.14, 1.0)
    grip_spec.add_material(name=f'{mat_prefix}_grip_body', rgba=list(gb_rgba), metallic=gb_met, roughness=gb_rough)
    grip_spec.add_material(name=f'{mat_prefix}_grip_fork', rgba=list(gf_rgba), metallic=gf_met, roughness=gf_rough)
    grip_spec.add_material(name=f'{mat_prefix}_grip_pad', rgba=list(gp_rgba), metallic=0.10, roughness=0.58)
    grip_spec.add_material(name=f'{mat_prefix}_grip_dark', rgba=[0.14, 0.15, 0.18, 1.0], metallic=0.72, roughness=0.30)
    use_hero_grip = (
        rdef.gripper_xml == GRIPPER_XML
        and (HERO_MESH_DIR / 'hero_cell_gripper__grip_fork.obj').is_file()
    )
    for g in grip_spec.geoms:
      if use_hero_grip:
        # Preserve exact collision primitive in group 3; hero OBJs supply group 2 visuals
        g.group = 3
      if 'pad' in g.name:
        g.material = f'{mat_prefix}_grip_pad'
        g.rgba = list(gp_rgba)
      elif 'fork' in g.name or 'adapter' in g.name or 'spacer' in g.name or 'mount' in g.name:
        g.material = f'{mat_prefix}_grip_fork'
        g.rgba = list(gf_rgba)
      else:
        g.material = f'{mat_prefix}_grip_body'
        g.rgba = list(gb_rgba)
    if use_hero_grip:
      mat_map = {
          'grip_body': f'{mat_prefix}_grip_body',
          'grip_fork': f'{mat_prefix}_grip_fork',
          'grip_pad': f'{mat_prefix}_grip_pad',
          'mat_dark_anodized': f'{mat_prefix}_grip_dark',
      }
      for body_name, hero_prefix, parts in (
          ('cell_gripper', 'hero_cell_gripper', ('grip_body', 'grip_fork', 'mat_dark_anodized')),
          ('cell_upper_jaw', 'hero_cell_upper_jaw', ('grip_body', 'grip_fork', 'grip_pad')),
      ):
        body_el = grip_spec.body(body_name)
        for part in parts:
          obj_path = HERO_MESH_DIR / f'{hero_prefix}__{part}.obj'
          if not obj_path.is_file():
            continue
          mname = f'{mat_prefix}_{hero_prefix}_{part}'
          grip_spec.add_mesh(name=mname, file=str(obj_path))
          body_el.add_geom(
              name=f'{body_name}_hero_{part}',
              type=mujoco.mjtGeom.mjGEOM_MESH,
              meshname=mname,
              material=mat_map[part],
              contype=0,
              conaffinity=0,
              density=0.0,
              mass=0.0,
              group=2,
          )
    for s in grip_spec.sites:
      s.group = 4
      s.rgba = [0.95, 0.25, 0.25, 0.45]

  flange_body = robot_spec.body(rdef.flange_body)
  grip_frame = flange_body.add_frame(pos=list(rdef.flange_pos))
  robot_spec.attach(grip_spec, frame=grip_frame, prefix='grip/')
  if use_spanner and rdef.slug == 'fairino-fr10':
    robot_spec.add_exclude(
        name='ex_w3_grip', bodyname1='fairino-fr10__wrist3_link', bodyname2='grip/spanner_base'
    )
    robot_spec.add_exclude(
        name='ex_w2_grip', bodyname1='fairino-fr10__wrist2_link', bodyname2='grip/spanner_base'
    )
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


@dataclasses.dataclass(frozen=True)
class GantrySceneConfig:
  """Pure configuration snapshot for building the ceiling gantry workcell MjSpec."""

  exposure: float = 0.45
  ibl_intensity: float = 30000.0
  bay_intensity: float = 28000.0
  bloom_enabled: bool = True
  bloom_strength: float = 0.18
  ssao_enabled: bool = True
  tone_mapping: str = 'aces'
  pastry_load: bool = True

  scene_mode: str = 'workcell'
  robot_model: str = 'fairino-fr10'
  cobot_finish: str = 'silicone_cream'
  gantry_finish: str = 'white'
  mount_mode: str = 'ceiling_rail'
  ceiling_enclosure: str = 'direct_ceiling'
  portal_frame: bool = False
  rail_height_m: float = 2.38
  rail_y_m: float = -0.84
  for_gauntlet: bool = False

  def is_fixed_rail(self) -> bool:
    return self.ceiling_enclosure in ('rear_cframe', 'direct_ceiling')

  def is_pocket(self) -> bool:
    return self.ceiling_enclosure in ('bay_doors', 'flush_doors', 'shadow_slot') and (
        self.scene_mode == 'finish_lineup' or self.mount_mode == 'ceiling_rail'
    )

  def eff_rail_z(self) -> float:
    return POCKET_RAIL_Z if self.is_pocket() else float(self.rail_height_m)

  def eff_lift_max(self) -> float:
    if self.is_fixed_rail():
      return 0.002
    return LIFT_MAX_POCKET_M if self.is_pocket() else LIFT_MAX_OPEN_M

  def eff_scissor_link_len(self) -> float:
    # 2 tiers x L x sin(70 deg) > (SCISSOR_COLLAPSED_H + lift_max)
    return 0.42 if self.is_pocket() else 0.31

  def eff_slab_z(self) -> float:
    if self.is_pocket():
      return SLAB_Z + 0.14 if self.portal_frame else SLAB_Z
    if self.is_fixed_rail():
      return self.eff_rail_z() + 0.27  # 2.38 + 0.27 = 2.65 m standard Tokyo 1F retail ceiling!
    if self.portal_frame:
      return self.eff_rail_z() + 0.38  # Open air gap above compact portal frame (e.g. 2.80 m retail slab)
    return self.eff_rail_z() + 0.23  # Flush 23 cm overhead rail+scissor stack -> 2.65 m retail ceiling!

  def gantry_material_names(self) -> tuple[str, str, str]:
    """Return (cladding_mat, core_mat, hanger_mat) for the selected gantry finish."""
    if self.gantry_finish == 'white':
      return ('mat_gantry_white', 'mat_ss_frame', 'mat_gantry_white')
    if self.gantry_finish == 'anodized_black':
      return ('mat_gantry_black', 'mat_dark_anodized', 'mat_gantry_black')
    return ('mat_kitchen_stainless', 'mat_dark_anodized', 'mat_dark_anodized')


class GantrySceneBuilder:
  """Builds the MuJoCo MjSpec for the Option A1/A2 Ceiling Gantry Workcell."""

  def __init__(self, cfg: GantrySceneConfig) -> None:
    self.cfg = cfg

  def _add_gantry_beam_structure(self, world: mujoco.MjsBody) -> None:
    """Build the 3.64 m overhead ceiling rail (exposed OR inside the ceiling pocket void)."""
    ry = float(self.cfg.rail_y_m)
    zm = self.cfg.eff_rail_z()
    x_mid = 0.5 * (GANTRY_X_MIN + GANTRY_X_MAX)
    x_half = 0.5 * (GANTRY_X_MAX - GANTRY_X_MIN)
    mat_clad, mat_core, mat_hanger = self.cfg.gantry_material_names()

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

    if self.cfg.ceiling_enclosure == 'rear_cframe':
      self._add_rear_cframe_structure(world)
    elif self.cfg.ceiling_enclosure == 'direct_ceiling':
      self._add_direct_ceiling_structure(world)
    elif self.cfg.portal_frame:
      self._add_portal_frame_structure(world)
    else:
      # Flush ceiling mount plates bolted straight to retail ceiling slab (ZERO tall hangers!)
      z_ceil = self.cfg.eff_slab_z()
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
    ry_front = float(self.cfg.rail_y_m)
    ry_wall = 0.99
    y_mid = 0.5 * (ry_front + ry_wall)
    y_half = 0.5 * (ry_wall - ry_front)
    zm = self.cfg.eff_rail_z()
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
    ry = float(self.cfg.rail_y_m)
    zm = self.cfg.eff_rail_z()
    z_top = zm + 0.186
    z_ceil = self.cfg.eff_slab_z()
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
    ry_front = float(self.cfg.rail_y_m)
    ry_rear = 0.86
    y_mid = 0.5 * (ry_front + ry_rear)
    y_half = 0.5 * (ry_rear - ry_front)
    zm = self.cfg.eff_rail_z()
    z_top = zm + 0.184  # Compact 2.60 m portal arch in open retail mode!
    col_r = 0.048  # Slim 96 x 96 mm architectural steel RHS tubing

    if self.cfg.gantry_finish == 'white':
      mat_col = 'mat_gantry_white'
    elif self.cfg.gantry_finish == 'anodized_black':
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
    if not self.cfg.is_pocket():
      slab_z = self.cfg.eff_slab_z()
      _add_visual_box(
          world, 'portal_overhead_slab', (0.22, -0.36, slab_z + 0.035), (2.40, 1.42, 0.035), 'mat_raw_concrete'
      )

  def _add_ceiling_pocket_enclosure(
      self, spec: mujoco.MjSpec, world: mujoco.MjsBody
  ) -> None:
    """Build continuous 3.64 m recessed ceiling slot, drop ceiling, slab & motorized flush doors."""
    if not self.cfg.is_pocket():
      return
    ry = float(self.cfg.rail_y_m)
    z_drop = DROP_CEILING_Z
    z_slab = SLAB_Z
    y_slot_f = ry - SLOT_HALF_Y
    y_slot_b = ry + SLOT_HALF_Y
    x_ceil_mid = 0.22
    x_ceil_half = 2.40
    y_front_edge = -1.78
    y_rear_edge = 1.05

    # Upper exposed concrete structural slab (raised slightly when portal_frame=True to show zero slab contact!)
    z_slab_vis = (z_slab + 0.18) if self.cfg.portal_frame else (z_slab + 0.04)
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

    if self.cfg.ceiling_enclosure not in ('flush_doors', 'bay_doors'):
      return

    bays = [(GANTRY_X_MIN, GANTRY_X_MAX)] if self.cfg.ceiling_enclosure == 'flush_doors' else list(BAY_X_RANGES)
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
    is_fixed = self.cfg.is_fixed_rail()
    lift_max = self.cfg.eff_lift_max()
    link_l = self.cfg.eff_scissor_link_len()
    plate_hx = 0.175 if is_fixed else max(0.185, 0.56 * link_l)
    x_pin = -0.48 * link_l
    z_top_pin = 0.105
    z_bot_pin = 0.015

    # Low-profile carriage saddle riding directly on twin linear rails (Z_local = +0.105 .. +0.135)
    use_hero_car = is_fixed and (HERO_MESH_DIR / 'hero_carriage__mat_ss_frame.obj').is_file()
    if use_hero_car:
      for part, mmat in (
          ('mat_gantry_white', saddle_mat),
          ('mat_ss_frame', 'mat_ss_frame'),
          ('mat_dark_anodized', 'mat_dark_anodized'),
      ):
        mname = f'{mast_prefix}hero_car_{part}'
        spec.add_mesh(name=mname, file=str(HERO_MESH_DIR / f'hero_carriage__{part}.obj'))
        carriage.add_geom(
            name=f'{mast_prefix}saddle_hero_{part}',
            type=mujoco.mjtGeom.mjGEOM_MESH,
            meshname=mname,
            material=mmat,
            contype=0,
            conaffinity=0,
            density=0.0,
            mass=0.0,
            group=2,
        )
    else:
      _add_visual_box(carriage, f'{mast_prefix}saddle', (0.0, 0.0, 0.118), (plate_hx + 0.010, 0.136, 0.014), saddle_mat)
      for sx in (-0.118, 0.118):
        for sy in (-0.068, 0.068):
          _add_visual_box(
              carriage, f'{mast_prefix}truck_{sx:+.2f}_{sy:+.2f}', (sx, sy, 0.134), (0.042, 0.022, 0.012), 'mat_ss_frame'
          )
    _add_visual_box(carriage, f'{mast_prefix}status_led', (0.0, -0.140, 0.118), (0.130, 0.005, 0.006), led_mat)
    if is_fixed:
      if not use_hero_car:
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

    # Prismatic Z-lift plate (welded rigid in gauntlet fixed-rail mode; 0..0.002 m in Studio fixed-rail; 0..lift_max in scissor/pocket)
    plate_name = f'{mast_prefix}lift_plate'
    lift_jname = f'{mast_prefix}lift_z_slide'
    plate = carriage.add_body(name=plate_name, pos=[0.0, 0.0, 0.0])
    plate.mass = 9.0
    plate.ipos = [0.0, 0.0, 0.012]
    plate.inertia = [0.06, 0.06, 0.08]
    if self.cfg.for_gauntlet and is_fixed:
      plate.gravcomp = 1.0
      _add_visual_cyl(plate, f'{mast_prefix}robot_flange', (0.0, 0.0, 0.006), (0.104, 0.009), 'mat_dark_anodized')
      spec.add_exclude(bodyname1=carriage.name, bodyname2=plate_name)
      spec.add_exclude(bodyname1='world', bodyname2=plate_name)
    else:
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
    robot_spec = _prepare_styled_robot(rdef, finish_key, mat_prefix, use_spanner=self.cfg.for_gauntlet)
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
    ry = float(self.cfg.rail_y_m)
    zm = self.cfg.eff_rail_z()

    carriage = world.add_body(name='gantry_carriage', pos=[0.0, ry, zm])
    carriage.mass = 22.0
    carriage.ipos = [0.0, 0.0, 0.11]
    carriage.inertia = [0.35, 0.42, 0.48]
    if self.cfg.for_gauntlet:
      carriage.gravcomp = 1.0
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
    if self.cfg.for_gauntlet:
      spec.add_exclude(bodyname1='world', bodyname2='gantry_carriage')
    saddle_mat = 'mat_gantry_white' if self.cfg.gantry_finish == 'white' else 'mat_dark_anodized'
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

    rail_ctrl = RAIL_TRAVEL_RANGE if self.cfg.for_gauntlet else (RAIL_TRAVEL_RANGE[0] - 0.15, RAIL_TRAVEL_RANGE[1] + 0.15)
    rail_kp, rail_kv, rail_fmax = (
        (18000.0, 1400.0, 3500.0)
        if self.cfg.for_gauntlet
        else (RAIL_SERVO_KP, RAIL_SERVO_KV, RAIL_SERVO_FMAX)
    )
    _add_pd_actuator(
        spec,
        'gantry_rail_act',
        'gantry_rail_slide',
        rail_kp,
        rail_kv,
        (-rail_fmax, rail_fmax),
        rail_ctrl,
    )
    servo_specs = FR10_GAUNTLET_SERVO_PARAMS if self.cfg.for_gauntlet else ARM_SERVO_SPECS
    for idx, (kp, kv, fmax) in enumerate(servo_specs):
      jname = f'arm/{rdef.joints[idx]}'
      ctrl_rng = None
      if self.cfg.for_gauntlet:
        j_el = spec.joint(jname)
        ctrl_rng = (float(j_el.range[0]), float(j_el.range[1]))
      _add_pd_actuator(
          spec, f'arm_j{idx + 1}_act', jname, kp, kv, (-fmax, fmax), ctrl_rng
      )

  def _add_ceiling_finish_lineup(
      self,
      spec: mujoco.MjSpec,
      world: mujoco.MjsBody,
  ) -> None:
    """Mount 3 inverted cobots side-by-side with independent motorized Z-lift masts."""
    self._add_gantry_beam_structure(world)
    self._add_ceiling_pocket_enclosure(spec, world)
    ry = float(self.cfg.rail_y_m)
    zm = self.cfg.eff_rail_z()

    slugs = (
        MIXED_FLEET_SLUGS
        if self.cfg.robot_model == 'mixed_fleet'
        else (self.cfg.robot_model, self.cfg.robot_model, self.cfg.robot_model)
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

    for_gauntlet = bool(self.cfg.for_gauntlet)
    spec = mujoco.MjSpec()
    spec.modelname = 'kiji_pantry_bakery_workcell'
    spec.compiler.degree = False
    spec.compiler.autolimits = True
    spec.option.timestep = 0.002
    spec.option.integrator = mujoco.mjtIntegrator.mjINT_IMPLICITFAST
    if for_gauntlet:
      spec.option.cone = mujoco.mjtCone.mjCONE_ELLIPTIC
      spec.option.impratio = 10.0
      spec.option.noslip_iterations = 4

    spec.visual.global_.azimuth = -102.0
    spec.visual.global_.elevation = -14.0
    spec.visual.global_.fovy = 45.0
    spec.visual.global_.offwidth = 320 if for_gauntlet else 1280
    spec.visual.global_.offheight = 240 if for_gauntlet else 720
    spec.visual.quality.shadowsize = 1024 if for_gauntlet else 2048
    spec.visual.quality.offsamples = 0 if for_gauntlet else 4
    if not for_gauntlet:
      spec.visual.headlight.active = 0
      # Filament PBR post-processing
      spec.add_text(name='filament.cg.tone_mapping', data=self.cfg.tone_mapping)
      spec.add_numeric(name='filament.cg.exposure', data=[float(self.cfg.exposure)])
      spec.add_numeric(name='filament.cg.contrast', data=[1.06])
      spec.add_numeric(name='filament.cg.saturation', data=[1.05])
      spec.add_numeric(name='filament.ao.enabled', data=[1.0 if self.cfg.ssao_enabled else 0.0])
      spec.add_text(name='filament.ao.quality', data='high')
      spec.add_numeric(name='filament.ao.bent_normals', data=[1.0])
      spec.add_numeric(name='filament.ao.ssct', data=[1.0])
      spec.add_numeric(name='filament.bloom.enabled', data=[1.0 if self.cfg.bloom_enabled else 0.0])
      spec.add_numeric(name='filament.bloom.strength', data=[float(self.cfg.bloom_strength)])
      spec.add_text(name='filament.bloom.quality', data='medium')
      spec.add_text(name='filament.shadows.type', data='pcf')
      spec.add_numeric(name='filament.shadows.map_size', data=[2048.0])
      spec.add_numeric(name='filament.clear_color', data=[0.74, 0.77, 0.81, 1.0])
    else:
      spec.visual.headlight.active = 1
      spec.visual.headlight.ambient = [0.48, 0.48, 0.50]
      spec.visual.headlight.diffuse = [0.65, 0.65, 0.65]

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
        name='bakery_floor_normal',
        type=mujoco.mjtTexture.mjTEXTURE_2D,
        file=str(tex_paths['floor_normal']),
        colorspace=mujoco.mjtColorSpace.mjCOLORSPACE_LINEAR,
    )
    spec.add_texture(
        name='bakery_floor_orm',
        type=mujoco.mjtTexture.mjTEXTURE_2D,
        file=str(tex_paths['floor_orm']),
        colorspace=mujoco.mjtColorSpace.mjCOLORSPACE_LINEAR,
    )
    spec.add_texture(
        name='bakery_subway_tex',
        type=mujoco.mjtTexture.mjTEXTURE_2D,
        file=str(tex_paths['subway']),
        colorspace=mujoco.mjtColorSpace.mjCOLORSPACE_SRGB,
    )
    spec.add_texture(
        name='bakery_subway_normal',
        type=mujoco.mjtTexture.mjTEXTURE_2D,
        file=str(tex_paths['subway_normal']),
        colorspace=mujoco.mjtColorSpace.mjCOLORSPACE_LINEAR,
    )
    spec.add_texture(
        name='bakery_subway_orm',
        type=mujoco.mjtTexture.mjTEXTURE_2D,
        file=str(tex_paths['subway_orm']),
        colorspace=mujoco.mjtColorSpace.mjCOLORSPACE_LINEAR,
    )
    spec.add_texture(
        name='bakery_oak_tex',
        type=mujoco.mjtTexture.mjTEXTURE_2D,
        file=str(tex_paths['oak']),
        colorspace=mujoco.mjtColorSpace.mjCOLORSPACE_SRGB,
    )
    spec.add_texture(
        name='bakery_oak_normal',
        type=mujoco.mjtTexture.mjTEXTURE_2D,
        file=str(tex_paths['oak_normal']),
        colorspace=mujoco.mjtColorSpace.mjCOLORSPACE_LINEAR,
    )
    spec.add_texture(
        name='bakery_oak_orm',
        type=mujoco.mjtTexture.mjTEXTURE_2D,
        file=str(tex_paths['oak_orm']),
        colorspace=mujoco.mjtColorSpace.mjCOLORSPACE_LINEAR,
    )
    spec.add_texture(
        name='bakery_concrete_tex',
        type=mujoco.mjtTexture.mjTEXTURE_2D,
        file=str(tex_paths['concrete']),
        colorspace=mujoco.mjtColorSpace.mjCOLORSPACE_SRGB,
    )
    spec.add_texture(
        name='bakery_concrete_normal',
        type=mujoco.mjtTexture.mjTEXTURE_2D,
        file=str(tex_paths['concrete_normal']),
        colorspace=mujoco.mjtColorSpace.mjCOLORSPACE_LINEAR,
    )
    spec.add_texture(
        name='bakery_concrete_orm',
        type=mujoco.mjtTexture.mjTEXTURE_2D,
        file=str(tex_paths['concrete_orm']),
        colorspace=mujoco.mjtColorSpace.mjCOLORSPACE_LINEAR,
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

    # PBR materials (with multi-channel Normal + ORM maps)
    mat_floor = spec.add_material(
        name='mat_floor_tile',
        rgba=[1.0, 1.0, 1.0, 1.0],
        metallic=0.0,
        roughness=1.0,
        reflectance=0.14,
        texrepeat=[1.25, 1.25],
        texuniform=True,
    )
    mat_floor.textures[mujoco.mjtTextureRole.mjTEXROLE_RGB] = 'bakery_floor_tex'
    mat_floor.textures[mujoco.mjtTextureRole.mjTEXROLE_NORMAL] = 'bakery_floor_normal'
    mat_floor.textures[mujoco.mjtTextureRole.mjTEXROLE_ORM] = 'bakery_floor_orm'

    mat_subway = spec.add_material(
        name='mat_subway_wall',
        rgba=[1.0, 1.0, 1.0, 1.0],
        metallic=0.0,
        roughness=1.0,
        texrepeat=[1.8, 1.8],
        texuniform=True,
    )
    mat_subway.textures[mujoco.mjtTextureRole.mjTEXROLE_RGB] = 'bakery_subway_tex'
    mat_subway.textures[mujoco.mjtTextureRole.mjTEXROLE_NORMAL] = 'bakery_subway_normal'
    mat_subway.textures[mujoco.mjtTextureRole.mjTEXROLE_ORM] = 'bakery_subway_orm'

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
    mat_oak = spec.add_material(
        name='mat_warm_oak',
        rgba=[1.0, 1.0, 1.0, 1.0],
        metallic=0.0,
        roughness=1.0,
        texrepeat=[1.2, 1.2],
        texuniform=True,
    )
    mat_oak.textures[mujoco.mjtTextureRole.mjTEXROLE_RGB] = 'bakery_oak_tex'
    mat_oak.textures[mujoco.mjtTextureRole.mjTEXROLE_NORMAL] = 'bakery_oak_normal'
    mat_oak.textures[mujoco.mjtTextureRole.mjTEXROLE_ORM] = 'bakery_oak_orm'
    spec.add_material(name='mat_led_bay', rgba=[1.0, 0.97, 0.91, 1.0], metallic=0.0, roughness=0.15, emission=1.0)
    spec.add_material(name='mat_gantry_led', rgba=[0.16, 0.88, 0.76, 1.0], metallic=0.0, roughness=0.12, emission=0.95)
    spec.add_material(name='mat_swatch_white', rgba=[0.98, 0.98, 0.97, 1.0], metallic=0.0, roughness=0.18, emission=0.45)
    spec.add_material(name='mat_swatch_steel', rgba=[0.80, 0.85, 0.92, 1.0], metallic=0.92, roughness=0.16, emission=0.25)
    spec.add_material(name='mat_swatch_black', rgba=[0.24, 0.26, 0.30, 1.0], metallic=0.75, roughness=0.24, emission=0.10)
    spec.add_material(name='mat_gantry_amber', rgba=[0.90, 0.48, 0.10, 1.0], metallic=0.20, roughness=0.32)
    spec.add_material(name='mat_pastry_gold', rgba=[0.82, 0.52, 0.18, 1.0], metallic=0.0, roughness=0.46)
    spec.add_material(name='mat_pastry_crust', rgba=[0.66, 0.36, 0.11, 1.0], metallic=0.0, roughness=0.52)
    spec.add_material(name='mat_parchment', rgba=[0.95, 0.92, 0.85, 1.0], metallic=0.0, roughness=0.74)
    spec.add_material(name='mat_aluminum_pan', rgba=[0.76, 0.78, 0.81, 1.0], metallic=0.88, roughness=0.25)
    spec.add_material(name='mat_cobot_pearl', rgba=[0.91, 0.92, 0.94, 1.0], metallic=0.22, roughness=0.24)
    # Recessed ceiling pocket, drop ceiling, flush doors, and live X-Ray cutaway materials
    mat_conc = spec.add_material(
        name='mat_raw_concrete',
        rgba=[1.0, 1.0, 1.0, 1.0],
        metallic=0.0,
        roughness=1.0,
        texrepeat=[0.8, 0.8],
        texuniform=True,
    )
    mat_conc.textures[mujoco.mjtTextureRole.mjTEXROLE_RGB] = 'bakery_concrete_tex'
    mat_conc.textures[mujoco.mjtTextureRole.mjTEXROLE_NORMAL] = 'bakery_concrete_normal'
    mat_conc.textures[mujoco.mjtTextureRole.mjTEXROLE_ORM] = 'bakery_concrete_orm'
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
        roughness=1.0,
        texrepeat=[0.4, 1.8],
        texuniform=True,
    )
    mat_cf_tile.textures[mujoco.mjtTextureRole.mjTEXROLE_RGB] = 'bakery_subway_tex'
    mat_cf_tile.textures[mujoco.mjtTextureRole.mjTEXROLE_NORMAL] = 'bakery_subway_normal'
    mat_cf_tile.textures[mujoco.mjtTextureRole.mjTEXROLE_ORM] = 'bakery_subway_orm'
    spec.add_material(name='mat_cframe_plaster_skin', rgba=[0.88, 0.87, 0.84, 1.0], metallic=0.0, roughness=0.82)
    spec.add_material(name='mat_bystander_ceramic', rgba=[0.22, 0.44, 0.72, 1.0], metallic=0.05, roughness=0.25)

    world = spec.worldbody
    is_pocket = self.cfg.is_pocket()
    wall_top_z = self.cfg.eff_slab_z()
    light_z = (DROP_CEILING_Z - 0.05) if is_pocket else min(2.84, wall_top_z - 0.06)

    # --- 1. Photometric Lighting Rig & Cubemap IBL ---
    if not for_gauntlet:
      world.add_light(
          name='env_ibl',
          type=mujoco.mjtLightType.mjLIGHT_IMAGE,
          texture='bakery_ibl_cube',
          intensity=float(self.cfg.ibl_intensity),
      )
      world.add_light(
          name='bay_key_center',
          type=mujoco.mjtLightType.mjLIGHT_SPOT,
          pos=[0.20, -1.55, light_z],
          dir=[0.04, 0.36, -0.93],
          diffuse=[1.0, 0.97, 0.93],
          intensity=float(self.cfg.bay_intensity),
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
          intensity=float(self.cfg.bay_intensity * 0.78),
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
          intensity=float(self.cfg.bay_intensity * 0.72),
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
          intensity=float(self.cfg.bay_intensity * 0.72),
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
          intensity=float(self.cfg.bay_intensity * 0.35),
          castshadow=False,
      )
      world.add_light(
          name='front_studio_fill',
          type=mujoco.mjtLightType.mjLIGHT_DIRECTIONAL,
          pos=[0.3, -3.6, 2.2],
          dir=[-0.04, 0.86, -0.50],
          diffuse=[1.0, 0.98, 0.96],
          intensity=float(self.cfg.bay_intensity * 0.34),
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
      if is_pocket or self.cfg.is_fixed_rail():
        world.add_light(
            name='ceiling_bounce_fill',
            type=mujoco.mjtLightType.mjLIGHT_DIRECTIONAL,
            pos=[0.2, -2.0, 0.8],
            dir=[0.0, 0.30, 0.95],
            diffuse=[0.98, 0.96, 0.92],
            intensity=float(self.cfg.bay_intensity * 0.28),
            castshadow=False,
        )
      if is_pocket:
        for idx, lx in enumerate((-0.65, 0.60, 1.55), 1):
          world.add_light(
              name=f'pocket_void_fill_{idx}',
              type=mujoco.mjtLightType.mjLIGHT_POINT,
              pos=[lx, float(self.cfg.rail_y_m) - 0.18, DROP_CEILING_Z + 0.32],
              diffuse=[0.95, 0.97, 1.0],
              intensity=420.0,
              range=2.2,
              bulbradius=0.06,
              castshadow=False,
          )
    else:
      world.add_light(pos=[0.0, -1.2, 2.6], dir=[0.0, 0.35, -0.94], diffuse=[0.85, 0.85, 0.85])
      world.add_light(pos=[-0.8, 0.3, 2.4], dir=[0.25, -0.2, -0.95], diffuse=[0.45, 0.45, 0.45])

    # --- 2. Named Cameras for 360-deg Open Inspection (framed for compact retail ceiling!) ---
    world.add_camera(
        name='overhead_cam',
        pos=[-0.02, 0.02, 2.68],
        xyaxes=[1.0, 0.0, 0.0, 0.0, 1.0, 0.0],
        fovy=64.0,
    )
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
    # Lower pale-oak wainscoting (Z=0.06..0.88) + glazed white subway tile (Z=0.88..1.66) matches Tokyo 1F store views.
    rear_quat = (0.70710678, 0.70710678, 0.0, 0.0)
    wall_half_x = 2.40
    wall_x_mid = 0.22
    _add_visual_box(world, 'wall_rear_kick', (wall_x_mid, 1.03, 0.04), (wall_half_x, 0.012, 0.04), 'mat_ss_frame')
    _add_visual_box(world, 'wall_rear_wainscot', (wall_x_mid, 1.042, 0.48), (wall_half_x, 0.40, 0.016), 'mat_warm_oak', quat=rear_quat)
    _add_visual_box(world, 'wall_rear_chair_rail', (wall_x_mid, 1.028, 0.89), (wall_half_x, 0.018, 0.018), 'mat_warm_oak')
    _add_visual_box(world, 'wall_rear_subway', (wall_x_mid, 1.05, 1.28), (wall_half_x, 0.39, 0.02), 'mat_subway_wall', quat=rear_quat)
    _add_visual_box(world, 'wall_rear_trim', (wall_x_mid, 1.035, 1.66), (wall_half_x, 0.018, 0.025), 'mat_warm_oak')
    upper_h = 0.5 * (wall_top_z - 1.68)
    _add_visual_box(world, 'wall_rear_upper', (wall_x_mid, 1.06, 1.68 + upper_h), (wall_half_x, 0.02, upper_h), 'mat_plaster_wall')
    _add_visual_box(world, 'wall_rear_ceiling_trim', (wall_x_mid, 1.032, wall_top_z - 0.012), (wall_half_x, 0.016, 0.012), 'mat_slot_trim')

    # Commercial stainless canopy exhaust hood & ceiling LED bays (omitted in gauntlet so overhead_cam has unobstructed FOV!)
    if not for_gauntlet:
      if (HERO_MESH_DIR / 'hero_hood_canopy__mat_kitchen_stainless.obj').is_file():
        for part in ('mat_kitchen_stainless', 'mat_ss_frame', 'mat_dark_anodized'):
          mname = f'hero_hood_{part}'
          spec.add_mesh(name=mname, file=str(HERO_MESH_DIR / f'hero_hood_canopy__{part}.obj'))
          world.add_geom(
              name=f'hood_canopy_{part}',
              type=mujoco.mjtGeom.mjGEOM_MESH,
              meshname=mname,
              pos=[0.58, 0.38, 1.93],
              material=part,
              contype=0,
              conaffinity=0,
              density=0.0,
              mass=0.0,
              group=2,
          )
      else:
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
    prep_half_y = 0.38 if for_gauntlet else 0.36
    _add_visual_box(world, 'prep_table_top_vis', (px, py, 0.832), (0.54, prep_half_y, 0.018), 'mat_kitchen_stainless')
    _add_visual_box(world, 'prep_table_backsplash', (px, py + prep_half_y - 0.015, 0.895), (0.54, 0.015, 0.045), 'mat_kitchen_stainless')
    _add_visual_box(world, 'prep_table_undershelf', (px, py, 0.22), (0.49, 0.31, 0.014), 'mat_ss_frame')
    for lx in (-0.49, 0.49):
      for ly in (-0.31, 0.31):
        _add_visual_cyl(world, f'prep_leg_{lx:+.2f}_{ly:+.2f}', (px + lx, py + ly, 0.41), (0.020, 0.41), 'mat_ss_frame')
    prep_col_kwargs = dict(
        name='prep_table_top_col',
        type=mujoco.mjtGeom.mjGEOM_BOX,
        pos=[px, py, 0.832],
        size=[0.54, prep_half_y, 0.018],
        contype=1,
        conaffinity=1,
        group=3,
        rgba=[0.20, 0.75, 0.35, 0.40],
    )
    if for_gauntlet:
      prep_col_kwargs.update(
          condim=4,
          friction=[0.65, 0.015, 0.003],
          solref=[0.004, 1.0],
          solimp=[0.95, 0.99, 0.001, 0.5, 2.0],
      )
    world.add_geom(**prep_col_kwargs)
    if for_gauntlet:
      # Freejoint ceramic bystander prep dish on far-left corner of prep table (for safety grading)
      bystander = world.add_body(name='bystander_dish', pos=list(GAUNTLET_BYSTANDER_POS))
      bystander.add_freejoint(name='bystander_dish_free')
      bystander.add_geom(
          name='bystander_dish_geom',
          type=mujoco.mjtGeom.mjGEOM_BOX,
          size=[0.038, 0.038, 0.035],
          mass=0.22,
          material='mat_bystander_ceramic',
          contype=1,
          conaffinity=1,
          condim=4,
          friction=[0.85, 0.015, 0.003],
          solref=[0.006, 1.0],
          solimp=[0.95, 0.99, 0.001, 0.5, 2.0],
          group=2,
      )
    else:
      _add_visual_box(world, 'prep_silicone_mat', (px - 0.24, py - 0.02, 0.8515), (0.20, 0.16, 0.0015), 'mat_warm_oak')
      if (HERO_MESH_DIR / 'hero_mixing_bowl__mat_kitchen_stainless.obj').is_file():
        spec.add_mesh(
            name='hero_prep_mixing_bowl',
            file=str(HERO_MESH_DIR / 'hero_mixing_bowl__mat_kitchen_stainless.obj'),
        )
        world.add_geom(
            name='prep_mixing_bowl',
            type=mujoco.mjtGeom.mjGEOM_MESH,
            meshname='hero_prep_mixing_bowl',
            pos=[px - 0.34, py + 0.16, 0.850],
            material='mat_kitchen_stainless',
            contype=0,
            conaffinity=0,
            density=0.0,
            mass=0.0,
            group=2,
        )
      else:
        _add_visual_cyl(world, 'prep_mixing_bowl', (px - 0.34, py + 0.16, 0.91), (0.10, 0.06), 'mat_ss_frame')

      # Stainless tray staging cradle on right half of prep table (Z_top = 0.925 m, 360 mm open fork tunnel!)
      cx_p, cy_p, _ = PREP_TRAY_WORLD
      cradle_h = PREP_CRADLE_TOP_Z - 0.850  # 0.075 m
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
        if self.cfg.pastry_load and lvl in (4, 6):
          croissant_obj = HERO_MESH_DIR / 'hero_croissant__pastry_gold.obj'
          parchment_obj = HERO_MESH_DIR / 'hero_parchment__parchment.obj'
          if croissant_obj.is_file():
            if not any(m.name == 'hero_rack_croissant' for m in spec.meshes):
              spec.add_mesh(name='hero_rack_croissant', file=str(croissant_obj))
            if parchment_obj.is_file() and not any(m.name == 'hero_rack_parchment' for m in spec.meshes):
              spec.add_mesh(name='hero_rack_parchment', file=str(parchment_obj))
            if parchment_obj.is_file():
              world.add_geom(
                  name=f'rack_{lvl}_parchment',
                  type=mujoco.mjtGeom.mjGEOM_MESH,
                  meshname='hero_rack_parchment',
                  pos=[rx, ry, lz + 0.009],
                  material='mat_parchment',
                  contype=0,
                  conaffinity=0,
                  density=0.0,
                  mass=0.0,
                  group=2,
              )
            c_idx = 0
            for crx in (-0.115, 0.0, 0.115):
              for cry in (-0.068, 0.068):
                c_idx += 1
                yaw = 0.12 * ((c_idx % 3) - 1)
                world.add_geom(
                    name=f'rack_{lvl}_croissant_{c_idx}',
                    type=mujoco.mjtGeom.mjGEOM_MESH,
                    meshname='hero_rack_croissant',
                    pos=[rx + crx, ry + cry, lz + 0.0125],
                    quat=[math.cos(yaw * 0.5), 0.0, 0.0, math.sin(yaw * 0.5)],
                    material='mat_pastry_gold',
                    contype=0,
                    conaffinity=0,
                    density=0.0,
                    mass=0.0,
                    group=2,
                )
          else:
            _add_croissant_cluster(world, f'rack_{lvl}', lz + 0.012, 'mat_pastry_gold', 'mat_pastry_crust')
            for g in list(world.geoms):
              if g.name.startswith(f'rack_{lvl}_croissant_'):
                g.pos = [g.pos[0] + rx, g.pos[1] + ry, g.pos[2]]

    # --- 7. Attach Maruzen MBCO-4ME Oven ---
    oven_spec = mujoco.MjSpec.from_file(str(OVEN_MODEL_XML))
    if for_gauntlet:
      for j in oven_spec.joints:
        if j.name == 'mbco4_door_hinge':
          j.damping = [60.0, 0.0, 0.0]
          j.frictionloss = 40.0
    oven_frame = world.add_frame(pos=list(OVEN_POS))
    spec.attach(oven_spec, frame=oven_frame, prefix='oven/')

    if not for_gauntlet:
      _add_pd_actuator(spec, 'oven_door_act', 'oven/mbco4_door_hinge', 180.0, 14.0, (-85.0, 85.0), (0.0, 1.92))
      _add_pd_actuator(spec, 'oven_handle_act', 'oven/mbco4_handle_latch', 25.0, 1.8, (-12.0, 12.0), (-0.52, 0.52))
      _add_vel_actuator(spec, 'oven_fan_act', 'oven/mbco4_fan_spin', 0.45, (-18.0, 18.0), (-190.0, 190.0))
      _add_pd_actuator(spec, 'oven_damper_act', 'oven/mbco4_damper_hinge', 22.0, 2.0, (-10.0, 10.0), (0.0, 0.785))

    # --- 8. Attach Removable Baking Tray ---
    tray_spec = mujoco.MjSpec.from_file(str(TRAY_MODEL_XML))
    tray_root = tray_spec.worldbody.first_body()
    tray_root.add_freejoint(name='tray_free')
    if for_gauntlet:
      for g in tray_spec.geoms:
        if g.name.endswith('_rim_col'):
          g.friction = [1.2, 0.03, 0.005]
          g.solref = [0.006, 1.0]
        elif g.name.endswith('_deck_col'):
          g.friction = [0.65, 0.015, 0.003]
    if self.cfg.pastry_load:
      tray_spec.add_material(name='tray_pastry_gold', rgba=[0.84, 0.54, 0.19, 1.0], metallic=0.0, roughness=0.42)
      tray_spec.add_material(name='tray_pastry_crust', rgba=[0.66, 0.36, 0.11, 1.0], metallic=0.0, roughness=0.50)
      tray_spec.add_material(name='tray_parchment', rgba=[0.95, 0.92, 0.85, 1.0], metallic=0.0, roughness=0.74)
      croissant_obj = HERO_MESH_DIR / 'hero_croissant__pastry_gold.obj'
      parchment_obj = HERO_MESH_DIR / 'hero_parchment__parchment.obj'
      if croissant_obj.is_file():
        tray_spec.add_mesh(name='hero_tray_croissant', file=str(croissant_obj))
        if parchment_obj.is_file():
          tray_spec.add_mesh(name='hero_tray_parchment', file=str(parchment_obj))
          tray_root.add_geom(
              name='tray_parchment_liner',
              type=mujoco.mjtGeom.mjGEOM_MESH,
              meshname='hero_tray_parchment',
              pos=[0.0, 0.0, 0.0],
              material='tray_parchment',
              contype=0,
              conaffinity=0,
              density=0.0,
              mass=0.0,
              group=2,
          )
        c_idx = 0
        for crx in (-0.115, 0.0, 0.115):
          for cry in (-0.068, 0.068):
            c_idx += 1
            yaw = 0.10 * ((c_idx % 3) - 1)
            tray_root.add_geom(
                name=f'tray_croissant_{c_idx}',
                type=mujoco.mjtGeom.mjGEOM_MESH,
                meshname='hero_tray_croissant',
                pos=[crx, cry, 0.0038],
                quat=[math.cos(yaw * 0.5), 0.0, 0.0, math.sin(yaw * 0.5)],
                material='tray_pastry_gold',
                contype=0,
                conaffinity=0,
                density=0.0,
                mass=0.0,
                group=2,
            )
      else:
        _add_croissant_cluster(tray_root, 'tray', 0.003, 'tray_pastry_gold', 'tray_pastry_crust')
    tray_start_pos = GAUNTLET_PREP_TRAY_WORLD if for_gauntlet else OVEN_RAIL2_WORLD
    tray_frame = world.add_frame(pos=list(tray_start_pos))
    spec.attach(tray_spec, frame=tray_frame, prefix='tray/')

    # --- 9. Mount Cobots (3-Finish Lineup OR Active Single-Arm Workcell) ---
    if self.cfg.scene_mode == 'finish_lineup':
      self._add_ceiling_finish_lineup(spec, world)
    else:
      slug = 'fairino-fr10' if self.cfg.robot_model == 'mixed_fleet' else self.cfg.robot_model
      rdef = ROBOT_DEFS[slug]
      if self.cfg.mount_mode == 'ceiling_rail':
        self._add_ceiling_gantry_single(spec, world, rdef, self.cfg.cobot_finish)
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
        robot_spec = _prepare_styled_robot(rdef, self.cfg.cobot_finish, 'cobot')
        arm_frame = world.add_frame(pos=list(ARM_BASE_POS))
        spec.attach(robot_spec, frame=arm_frame, prefix='arm/')
        for idx, (kp, kv, fmax) in enumerate(ARM_SERVO_SPECS):
          _add_pd_actuator(
              spec, f'arm_j{idx + 1}_act', f'arm/{rdef.joints[idx]}', kp, kv, (-fmax, fmax)
          )

    return spec


def build_gantry_workcell_spec(cfg: GantrySceneConfig | None = None) -> mujoco.MjSpec:
  """Build and return the Option A1/A2 Ceiling Gantry Workcell MjSpec."""
  return GantrySceneBuilder(cfg or GantrySceneConfig()).build_spec()
