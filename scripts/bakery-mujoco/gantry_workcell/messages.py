"""Shared message definitions between sim_plugin.py and viewer_plugin.py.

Standalone MuJoCo Studio preview workspace for the Maruzen MBCO-4ME convection
oven, Option A1/A2 zero-pillar ceiling-rail cobot gantry, and Plan 24 bakery
cobot task orchestrator. Supports:
- Option A1 Direct Ceiling Fixed Rail (2.65 m retail ceiling, 0 pillars) and
  Option A2 Hidden Rear-Wall C-Frame (strict-lease fallback)
- Plan 24 physics-verified tray operations (`load_oven`, `bake_cycle`,
  `unload_to_rack`, `full_bake_cycle`) with freejoint tray physics
- Multiple cobot models (UR5e, FANUC CRX-10iA/L, FAIRINO FR10, DOBOT CR10)
- Live Filament PBR finishes (Matte White, Brushed Steel, Anodized Black Metal,
  Factory Default) in both Active Workcell and 3-Finish Lineup modes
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
  """UI -> sim: structural robot, finish, zero-pillar Option A1/A2 rail, and gantry config."""

  scene_mode: str = 'workcell'  # 'finish_lineup' or 'workcell'
  robot_model: str = 'fairino-fr10'  # 'mixed_fleet', 'universal-robots-ur5e', 'fanuc-crx10ial', 'fairino-fr10', 'dobot-cr10'
  cobot_finish: str = 'silicone_cream'  # 'silicone_cream', 'white', 'steel', 'anodized_black', 'factory'
  gantry_finish: str = 'white'  # 'white', 'steel', 'anodized_black'
  mount_mode: str = 'ceiling_rail'  # 'ceiling_rail' or 'floor_pedestal'
  # 'direct_ceiling' (Option A1 default), 'rear_cframe' (Option A2 lease fallback), 'open_gantry' (Option D ref), 'bay_doors'/'flush_doors'/'shadow_slot' (Option E)
  ceiling_enclosure: str = 'direct_ceiling'
  portal_frame: bool = False  # True = 4-post floor steel frame (legacy Option A)
  rail_height_m: float = 2.38  # Cobot flange Z in fixed-rail 2.65 m retail mode
  rail_y_m: float = -0.84  # Overhead rail aisle Y coordinate (m)


@dataclasses.dataclass(frozen=True)
class WorkcellControl(messages.Snapshot):
  """UI -> sim: live oven actuators, robot/rail/scissor-lift controls, and ghost overlay."""

  door_deg: float = 0.0
  handle_deg: float = 0.0
  fan_rad_s: float = 0.0
  damper_deg: float = 0.0
  robot_mode: str = 'bakery_orchestrator'
  manual_joints_deg: tuple[float, ...] = (-65.0, -65.0, -100.0, -15.0, 65.0, 90.0)
  clamp_open_mm: float = 28.0
  show_ghost_path: bool = True
  ghost_progress: float = 0.55
  rail_mode: str = 'sequential'  # 'sequential' or 'coordinated'
  rail_max_accel: float = 0.60  # Peak rail acceleration limit (m/s^2)
  rail_max_vel: float = 0.55  # Peak rail velocity limit (m/s)
  manual_rail_x: float = 0.58  # Manual X rail target (m)
  manual_lift_m: float = 0.28  # Manual Z flat-scissor lift drop (0=collapsed 9cm..max m)
  # Per-arm motorized height control in 3-Finish Lineup mode
  lineup_motion: str = 'staggered'  # 'staggered', 'cycle_stow', 'all_deployed', 'all_stowed', 'manual'
  lineup_lifts_m: tuple[float, float, float] = (0.00, 0.22, 0.34)
  ceiling_xray: bool = False  # Translucent front ceiling cutaway to inspect folded arms in void


@dataclasses.dataclass(frozen=True)
class StageTrayEvent(messages.Event):
  """UI -> sim: place the baking tray cleanly on prep cradle, oven rail #2, or rack slot #7."""

  target: str = 'oven_rail2'  # 'prep_table', 'oven_rail2', or 'cooling_slot7'


@dataclasses.dataclass(frozen=True)
class RunBakeryTaskEvent(messages.Event):
  """UI -> sim: dispatch a named Plan 24 cobot bakery operation with physical verification."""

  task: str = 'full_bake_cycle'  # 'full_bake_cycle', 'load_oven', 'unload_to_rack'
  loop: bool = False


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
  scene_mode: str = 'workcell'
  mount_mode: str = 'ceiling_rail'
  phase_label: str = 'Initializing'
  orchestrator_task: str = 'full_bake_cycle'
  orchestrator_progress: float = 0.0
  last_receipt_summary: str = 'Ready'
  door_deg: float = 0.0
  handle_deg: float = 0.0
  fan_rpm: float = 0.0
  damper_deg: float = 0.0
  rail2_touch_n: float = 0.0
  arm_joints_deg: tuple[float, ...] = (0.0, 0.0, 0.0, 0.0, 0.0, 0.0)
  ee_pos: tuple[float, float, float] = (0.0, 0.0, 0.0)
  # Overhead ceiling gantry X + fixed-rail Option A1/A2 & pocket telemetry
  ceiling_enclosure: str = 'direct_ceiling'
  portal_frame: bool = False
  doors_open_flags: tuple[bool, bool, bool] = (False, False, False)
  lift_max_m: float = 0.0
  ceiling_slab_z_m: float = 2.65
  rail_x_m: float = 0.0
  rail_vel_m_s: float = 0.0
  rail_accel_m_s2: float = 0.0
  rail_locked: bool = True
  lift_ext_m: float = 0.0
  flange_z_m: float = 2.38
  min_arm_z_m: float = 2.05
  lineup_lifts_actual_m: tuple[float, float, float] = (0.0, 0.0, 0.0)
  peak_arm_torque_nm: float = 0.0
  arm_contact_count: int = 0
  # Planned 3D trajectory points (N x 3) for translucent ghost path overlay.
  path_points: tuple[tuple[float, float, float], ...] = ()
  ghost_ee_pos: tuple[float, float, float] = (0.49, -0.35, 1.13)
  ghost_ee_mat: tuple[float, ...] = (1.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 1.0)
  ghost_arm_joints: tuple[tuple[float, float, float], ...] = ()
  ghost_carriage_pos: tuple[float, float, float] | None = None
