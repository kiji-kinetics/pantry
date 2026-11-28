"""Shared message definitions between sim_plugin.py and viewer_plugin.py.

Standalone MuJoCo Studio preview workspace for the upgraded Maruzen MBCO-4ME
convection oven and ceiling-rail cobot bakery workcell. Supports:
- Ceiling-hugged overhead gantry rail (default 2.62 m stowed flange height)
- Independent motorized 3-stage telescoping Z-lift masts (0.00..0.78 m stroke)
  for each cobot arm so every arm adjusts height and stows cleanly at the ceiling
- Multiple cobot models (UR5e, FANUC CRX-10iA/L, FAIRINO FR10, DOBOT CR10)
- Live Filament PBR finishes (Matte White, Brushed Steel, Anodized Black Metal,
  Factory Default) in both 3-Finish Lineup and Active 8-DOF Workcell modes
(offline visualization only; production controllers remain in crates/bakery-native).
"""

from __future__ import annotations

import dataclasses

from mujoco.studio import messages


@dataclasses.dataclass(frozen=True)
class RenderLightingConfig(messages.Snapshot):
  """UI -> sim: Filament PBR lighting & post-processing parameters."""

  exposure: float = 0.45
  ibl_intensity: float = 30000.0
  bay_intensity: float = 28000.0
  bloom_enabled: bool = True
  bloom_strength: float = 0.18
  ssao_enabled: bool = True
  tone_mapping: str = 'aces'
  pastry_load: bool = True


@dataclasses.dataclass(frozen=True)
class GantryConfig(messages.Snapshot):
  """UI -> sim: structural robot, finish, ceiling slot, and gantry configuration."""

  scene_mode: str = 'finish_lineup'  # 'finish_lineup' or 'workcell'
  robot_model: str = 'mixed_fleet'  # 'mixed_fleet', 'universal-robots-ur5e', 'fanuc-crx10ial', 'fairino-fr10', 'dobot-cr10'
  cobot_finish: str = 'anodized_black'  # 'white', 'steel', 'anodized_black', 'factory'
  gantry_finish: str = 'steel'  # 'steel', 'white', 'anodized_black'
  mount_mode: str = 'ceiling_rail'  # 'ceiling_rail' or 'floor_pedestal'
  ceiling_enclosure: str = 'bay_doors'  # 'bay_doors', 'flush_doors', 'shadow_slot', 'open_gantry'
  portal_frame: bool = False  # True = free-standing 4-post floor steel frame (zero ceiling anchors)
  rail_height_m: float = 2.62  # Stowed ceiling flange height in open_gantry mode (m)
  rail_y_m: float = -0.84  # Overhead rail aisle Y coordinate (m)


@dataclasses.dataclass(frozen=True)
class WorkcellControl(messages.Snapshot):
  """UI -> sim: live oven actuators, robot/rail/lift controls, and ghost overlay."""

  door_deg: float = 96.0
  handle_deg: float = 0.0
  fan_rad_s: float = 95.0
  damper_deg: float = 18.0
  robot_mode: str = 'auto_demo'
  manual_joints_deg: tuple[float, ...] = (-65.0, -65.0, -100.0, -15.0, 65.0, 90.0)
  clamp_open_mm: float = 28.0
  show_ghost_path: bool = True
  ghost_progress: float = 0.55
  rail_mode: str = 'sequential'  # 'sequential' or 'coordinated'
  rail_max_accel: float = 0.60  # Peak rail acceleration limit (m/s^2)
  rail_max_vel: float = 0.55  # Peak rail velocity limit (m/s)
  manual_rail_x: float = 0.58  # Manual X rail target (m)
  manual_lift_m: float = 0.84  # Manual Z telescopic lift extension (0=stowed..max m)
  # Per-arm motorized height control in 3-Finish Lineup mode
  lineup_motion: str = 'staggered'  # 'staggered', 'cycle_stow', 'all_deployed', 'all_stowed', 'manual'
  lineup_lifts_m: tuple[float, float, float] = (0.00, 0.62, 0.84)
  ceiling_xray: bool = False  # Translucent front ceiling cutaway to inspect folded arms in void


@dataclasses.dataclass(frozen=True)
class StageTrayEvent(messages.Event):
  """UI -> sim: place the baking tray cleanly on oven rail #2 or prep table."""

  target: str = 'oven_rail2'  # 'oven_rail2' or 'prep_table'


@dataclasses.dataclass(frozen=True)
class OvenPresetEvent(messages.Event):
  """UI -> sim: apply a coordinated oven + robot visual preset."""

  preset: str = 'open_load'  # 'open_load' or 'close_bake'


@dataclasses.dataclass(frozen=True)
class BakeSceneEvent(messages.Event):
  """UI -> sim: bake the current Python MjSpec to scene.xml on user request."""


@dataclasses.dataclass(frozen=True)
class WorkcellTelemetry(messages.Snapshot):
  """sim -> UI: live workcell state + planned trajectory for extra_geoms."""

  sim_time: float = 0.0
  scene_mode: str = 'finish_lineup'
  mount_mode: str = 'ceiling_rail'
  phase_label: str = 'Initializing'
  door_deg: float = 0.0
  handle_deg: float = 0.0
  fan_rpm: float = 0.0
  damper_deg: float = 0.0
  rail2_touch_n: float = 0.0
  arm_joints_deg: tuple[float, ...] = (0.0, 0.0, 0.0, 0.0, 0.0, 0.0)
  ee_pos: tuple[float, float, float] = (0.0, 0.0, 0.0)
  # Overhead ceiling gantry X + motorized Z-lift + recessed pocket door telemetry
  ceiling_enclosure: str = 'bay_doors'
  portal_frame: bool = False
  doors_open_flags: tuple[bool, bool, bool] = (False, True, True)
  lift_max_m: float = 1.05
  rail_x_m: float = 0.0
  rail_vel_m_s: float = 0.0
  rail_accel_m_s2: float = 0.0
  rail_locked: bool = True
  lift_ext_m: float = 0.0
  flange_z_m: float = 3.00
  min_arm_z_m: float = 2.74
  lineup_lifts_actual_m: tuple[float, float, float] = (0.0, 0.0, 0.0)
  peak_arm_torque_nm: float = 0.0
  arm_contact_count: int = 0
  # Planned 3D trajectory points (N x 3) for translucent ghost path overlay.
  path_points: tuple[tuple[float, float, float], ...] = ()
  ghost_ee_pos: tuple[float, float, float] = (0.49, -0.35, 1.13)
  ghost_ee_mat: tuple[float, ...] = (1.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 1.0)
  ghost_arm_joints: tuple[tuple[float, float, float], ...] = ()
  ghost_carriage_pos: tuple[float, float, float] | None = None
