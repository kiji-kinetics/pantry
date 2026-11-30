"""Simulation-side MuJoCo Studio plugin for the Option A1/A2 Ceiling Gantry Workcell.

Drives the Filament PBR retail bakery workcell built by `gantry_scene.py` and
executes physics-verified Plan 24 cobot tray operations (`load_oven`,
`bake_cycle`, `unload_to_rack`, `full_bake_cycle`) via `bakery_orchestrator.py`.

Offline Studio preview only (Plan 42B keeps production controllers in Rust).
"""

from __future__ import annotations

import math
import os
import pathlib
import sys

WORKSPACE_DIR = pathlib.Path(os.path.abspath(__file__)).parent
if str(WORKSPACE_DIR) not in sys.path:
  sys.path.insert(0, str(WORKSPACE_DIR))

import bakery_orchestrator as bo
import gantry_scene as gs
from gantry_scene import (
    ARM_BASE_POS,
    ARM_SERVO_SPECS,
    BAY_X_RANGES,
    COOLING_SLOT7_WORLD,
    DOOR_OPEN_RAD,
    GANTRY_X_MAX,
    GANTRY_X_MIN,
    LIFT_MAX_VEL,
    LIFT_SERVO_KP,
    LIFT_SERVO_KV,
    LINEUP_STATIONS,
    MIXED_FLEET_SLUGS,
    OVEN_MODEL_XML,
    OVEN_RAIL2_WORLD,
    OVEN_VISUAL_ASSETS_XML,
    PREP_TRAY_WORLD,
    RAIL_SERVO_KP,
    RAIL_SERVO_KV,
    RAIL_TRAVEL_RANGE,
    ROBOT_DEFS,
    SCENE_XML,
    SCISSOR_COLLAPSED_H,
    STATION_RAIL_X,
    TRAY_MODEL_XML,
    _count_arm_contacts,
    _quintic,
    _rail_segment_duration,
    _solve_arm_ik,
)
import messages as user_messages
import mujoco
from mujoco.studio import messages
from mujoco.studio import plugin
import numpy as np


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


  def _scene_config(self) -> gs.GantrySceneConfig:
    return gs.GantrySceneConfig(
        exposure=self.exposure,
        ibl_intensity=self.ibl_intensity,
        bay_intensity=self.bay_intensity,
        bloom_enabled=self.bloom_enabled,
        bloom_strength=self.bloom_strength,
        ssao_enabled=self.ssao_enabled,
        tone_mapping=self.tone_mapping,
        pastry_load=self.pastry_load,
        scene_mode=self.scene_mode,
        robot_model=self.robot_model,
        cobot_finish=self.cobot_finish,
        gantry_finish=self.gantry_finish,
        mount_mode=self.mount_mode,
        ceiling_enclosure=self.ceiling_enclosure,
        portal_frame=self.portal_frame,
        rail_height_m=self.rail_height_m,
        rail_y_m=self.rail_y_m,
    )

  def _is_fixed_rail(self) -> bool:
    return self._scene_config().is_fixed_rail()

  def _is_pocket(self) -> bool:
    return self._scene_config().is_pocket()

  def _eff_rail_z(self) -> float:
    return self._scene_config().eff_rail_z()

  def _eff_lift_max(self) -> float:
    return self._scene_config().eff_lift_max()

  def _eff_scissor_link_len(self) -> float:
    return self._scene_config().eff_scissor_link_len()

  def _eff_slab_z(self) -> float:
    return self._scene_config().eff_slab_z()

  def build_spec(self) -> mujoco.MjSpec:
    """Build the open-sided Filament PBR Ceiling Gantry Workcell MjSpec."""
    return gs.build_gantry_workcell_spec(self._scene_config())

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
