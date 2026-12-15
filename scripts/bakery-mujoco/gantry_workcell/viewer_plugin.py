"""Viewer-side Dear ImGui & 3D Ghost Planned-Path plugin for Ceiling Gantry Workcell.

Provides aligned Dear ImGui controls for:
- Option A1 Direct Ceiling Fixed Rail and Option A2 Hidden Rear-Wall C-Frame
- Plan 24 cobot bakery task dispatch (`full_bake_cycle`, `load_oven`, `unload_to_rack`)
- Cobot models (Mixed Fleet, UR5e, FANUC CRX-10iA/L, FAIRINO FR10, DOBOT CR10)
  and Filament PBR finishes (Matte White, Brushed Steel, Anodized Black Metal)
"""

from __future__ import annotations

import os
import pathlib
import sys

WORKSPACE_DIR = pathlib.Path(os.path.abspath(__file__)).parent
if str(WORKSPACE_DIR) not in sys.path:
  sys.path.insert(0, str(WORKSPACE_DIR))

import messages as user_messages
import mujoco
from mujoco.studio import messages
from mujoco.studio import plugin
from mujoco.studio.app import plugins as app_plugins
import numpy as np

imgui = app_plugins.imgui
SCENE_MODES = (
    ('finish_lineup', 'Finish Lineup (White | Steel | Black)'),
    ('workcell', 'Active Workcell (Single Arm)'),
)
LINEUP_MOTIONS = (
    ('staggered', 'Staggered (Stowed | Mid | Deployed)'),
    ('cycle_stow', 'Animated Stow <-> Deploy Cycle'),
    ('all_deployed', 'All Deployed (Working Height)'),
    ('all_stowed', 'All Stowed (Ceiling Clear)'),
    ('manual', 'Manual Per-Arm Heights'),
)
ROBOT_MODELS = (
    ('mixed_fleet', 'Mixed Fleet (UR5e | CRX | FR10)'),
    ('universal-robots-ur5e', 'Universal Robots UR5e'),
    ('fanuc-crx10ial', 'FANUC CRX-10iA/L'),
    ('fairino-fr10', 'FAIRINO FR10'),
    ('dobot-cr10', 'DOBOT CR10'),
)
COBOT_FINISHES = (
    ('silicone_cream', 'Silicone Skin (Cream)'),
    ('white', 'Matte White (Food Epoxy)'),
    ('steel', 'Brushed Steel (Unpainted)'),
    ('anodized_black', 'Anodized Black Metal'),
    ('factory', 'Factory Default'),
)
GANTRY_FINISHES = (
    ('white', 'Matte White & Oak'),
    ('steel', 'Brushed Steel'),
    ('anodized_black', 'Anodized Black Metal'),
)
MOUNT_MODES = (
    ('ceiling_rail', 'Overhead Rail (Ceiling / C-Frame)'),
    ('floor_pedestal', 'Floor Pedestal (6-DOF)'),
)
CEILING_ENCLOSURES = (
    ('direct_ceiling', 'Option A1: Direct Ceiling Rail (2.65m, 0 Pillars)'),
    ('rear_cframe', 'Option A2: Hidden Rear C-Frame (2.65m, 0 Pillars)'),
    ('open_gantry', 'Option D [Rejected Ref]: Dual-X Scissor (2.65m)'),
    ('bay_doors', 'Option E: 3-Bay Flush Doors (2.96m Slab)'),
    ('flush_doors', 'Option E: Full-Length Doors (2.96m Slab)'),
    ('shadow_slot', 'Option E: Open Shadow Slot (2.96m Slab)'),
)
RAIL_MODES = (
    ('sequential', 'Sequential (Stow -> Index -> Work)'),
    ('coordinated', 'Coordinated (Rail + Lift + Arm)'),
)
ROBOT_MODES = (
    ('bakery_orchestrator', 'Bakery Orchestrator (Plan 24 Physics)'),
    ('auto_demo', 'Auto Demo (Kinematic 3-Station)'),
    ('stow_in_place', 'Stow in Place (Fold Straight Up Here)'),
    ('home', 'Ceiling Stow (Oven Park)'),
    ('prep_table', 'Prep Table Staging'),
    ('oven_mouth', 'Oven Mouth Approach'),
    ('oven_insert', 'Oven Rail #2 Insert'),
    ('cooling_rack', 'Cooling Rack (Slot #7)'),
    ('manual', 'Manual Rail + Lift + Joints'),
)
TONE_MAPPINGS = ('aces', 'pbr_neutral', 'filmic')


def _short_path(path: pathlib.Path) -> str:
  home = pathlib.Path.home()
  return (
      '~/' + str(path.relative_to(home))
      if path.is_relative_to(home)
      else str(path)
  )


def _make_sphere(
    pos: np.ndarray, radius: float, rgba: tuple[float, float, float, float]
) -> mujoco.MjvGeom:
  geom = mujoco.MjvGeom()
  mujoco.mjv_initGeom(
      geom,
      int(mujoco.mjtGeom.mjGEOM_SPHERE),
      np.array([radius, 0.0, 0.0], dtype=np.float64),
      np.asarray(pos, dtype=np.float64),
      np.eye(3, dtype=np.float64).flatten(),
      np.array(rgba, dtype=np.float32),
  )
  return geom


def _make_connector(
    geom_type: int,
    width: float,
    p0: np.ndarray,
    p1: np.ndarray,
    rgba: tuple[float, float, float, float],
) -> mujoco.MjvGeom:
  geom = mujoco.MjvGeom()
  mujoco.mjv_initGeom(
      geom,
      geom_type,
      np.zeros(3, dtype=np.float64),
      np.zeros(3, dtype=np.float64),
      np.eye(3, dtype=np.float64).flatten(),
      np.array(rgba, dtype=np.float32),
  )
  mujoco.mjv_connector(
      geom,
      geom_type,
      float(width),
      np.asarray(p0, dtype=np.float64),
      np.asarray(p1, dtype=np.float64),
  )
  return geom


def _make_box(
    pos: np.ndarray,
    mat: np.ndarray,
    size: tuple[float, float, float],
    rgba: tuple[float, float, float, float],
) -> mujoco.MjvGeom:
  geom = mujoco.MjvGeom()
  mujoco.mjv_initGeom(
      geom,
      int(mujoco.mjtGeom.mjGEOM_BOX),
      np.array(size, dtype=np.float64),
      np.asarray(pos, dtype=np.float64),
      np.asarray(mat, dtype=np.float64).flatten(),
      np.array(rgba, dtype=np.float32),
  )
  return geom


class ViewerPlugin(plugin.ViewerPlugin):
  """Bakery Workcell Inspector: Ceiling Gantry, Motorized Lift & Finishes."""

  # Class-level defaults survive --hot_reload swaps without losing live state.
  panel_open: bool = True

  # Robot, finish & structural mount settings (default: Option A1 Direct Ceiling Rail + FR10 Orchestrator!)
  scene_mode_idx: int = 1
  robot_model_idx: int = 3
  cobot_finish_idx: int = 2
  gantry_finish_idx: int = 0
  mount_mode_idx: int = 0
  ceiling_enclosure_idx: int = 0
  portal_frame: bool = False
  rail_height_m: float = 2.38
  rail_y_m: float = -0.84

  # Motorized flat-scissor height & lineup controls
  lineup_motion_idx: int = 0
  lineup_lift_0: float = 0.00
  lineup_lift_1: float = 0.22
  lineup_lift_2: float = 0.34
  manual_lift_m: float = 0.28
  ceiling_xray: bool = False

  # Filament PBR lighting settings
  exposure: float = 0.45
  ibl_intensity: float = 30000.0
  bay_intensity: float = 28000.0
  bloom_enabled: bool = True
  bloom_strength: float = 0.18
  ssao_enabled: bool = True
  tone_mapping_idx: int = 0
  pastry_load: bool = True

  # Oven, ceiling rail & robot live control settings
  door_deg: float = 96.0
  handle_deg: float = 0.0
  fan_rad_s: float = 95.0
  damper_deg: float = 18.0
  robot_mode_idx: int = 0
  rail_mode_idx: int = 0
  rail_max_accel: float = 0.60
  rail_max_vel: float = 0.55
  manual_rail_x: float = 0.58
  manual_j1: float = -65.0
  manual_j2: float = -65.0
  manual_j3: float = -100.0
  manual_j4: float = -15.0
  manual_j5: float = 65.0
  manual_j6: float = 90.0
  clamp_open_mm: float = 28.0

  # Ghost planned-path overlay settings
  show_ghost_path: bool = True
  ghost_opacity: float = 0.40
  ghost_progress: float = 0.55

  telemetry: user_messages.WorkcellTelemetry = user_messages.WorkcellTelemetry()

  @messages.handler
  def on_telemetry(self, snapshot: user_messages.WorkcellTelemetry) -> None:
    self.telemetry = snapshot

  def _send_gantry(self) -> None:
    self.viewer.send_to_sim(
        user_messages.GantryConfig(
            scene_mode=SCENE_MODES[self.scene_mode_idx][0],
            robot_model=ROBOT_MODELS[self.robot_model_idx][0],
            cobot_finish=COBOT_FINISHES[self.cobot_finish_idx][0],
            gantry_finish=GANTRY_FINISHES[self.gantry_finish_idx][0],
            mount_mode=MOUNT_MODES[self.mount_mode_idx][0],
            ceiling_enclosure=CEILING_ENCLOSURES[self.ceiling_enclosure_idx][0],
            portal_frame=self.portal_frame,
            rail_height_m=self.rail_height_m,
            rail_y_m=self.rail_y_m,
        )
    )

  def _send_lighting(self) -> None:
    self.viewer.send_to_sim(
        user_messages.RenderLightingConfig(
            exposure=self.exposure,
            ibl_intensity=self.ibl_intensity,
            bay_intensity=self.bay_intensity,
            bloom_enabled=self.bloom_enabled,
            bloom_strength=self.bloom_strength,
            ssao_enabled=self.ssao_enabled,
            tone_mapping=TONE_MAPPINGS[self.tone_mapping_idx],
            pastry_load=self.pastry_load,
        )
    )

  def _send_control(self) -> None:
    self.viewer.send_to_sim(
        user_messages.WorkcellControl(
            door_deg=self.door_deg,
            handle_deg=self.handle_deg,
            fan_rad_s=self.fan_rad_s,
            damper_deg=self.damper_deg,
            robot_mode=ROBOT_MODES[self.robot_mode_idx][0],
            manual_joints_deg=(
                self.manual_j1,
                self.manual_j2,
                self.manual_j3,
                self.manual_j4,
                self.manual_j5,
                self.manual_j6,
            ),
            clamp_open_mm=self.clamp_open_mm,
            show_ghost_path=self.show_ghost_path,
            ghost_progress=self.ghost_progress,
            rail_mode=RAIL_MODES[self.rail_mode_idx][0],
            rail_max_accel=self.rail_max_accel,
            rail_max_vel=self.rail_max_vel,
            manual_rail_x=self.manual_rail_x,
            manual_lift_m=self.manual_lift_m,
            lineup_motion=LINEUP_MOTIONS[self.lineup_motion_idx][0],
            lineup_lifts_m=(
                self.lineup_lift_0,
                self.lineup_lift_1,
                self.lineup_lift_2,
            ),
            ceiling_xray=self.ceiling_xray,
        )
    )

  @messages.handler
  def on_update(self, event: messages.UpdateEvent) -> None:
    """Populate translucent ghost planned-path, arm, and carriage extra_geoms."""
    del event
    self.viewer.extra_geoms.clear()
    t = self.telemetry
    if (
        not self.show_ghost_path
        or t.scene_mode != 'workcell'
        or self.viewer.data is None
    ):
      return

    pts = t.path_points
    if len(pts) < 2:
      return

    alpha = float(np.clip(self.ghost_opacity, 0.08, 0.90))
    n_seg = len(pts) - 1
    for i in range(n_seg):
      frac = i / max(1, n_seg - 1)
      rgba = (
          0.10 + 0.12 * frac,
          0.78 + 0.16 * frac,
          0.95 - 0.35 * frac,
          alpha * 0.80,
      )
      self.viewer.extra_geoms.append(
          _make_connector(
              int(mujoco.mjtGeom.mjGEOM_CAPSULE),
              0.0065,
              np.array(pts[i]),
              np.array(pts[i + 1]),
              rgba,
          )
      )

    if t.ghost_carriage_pos is not None:
      gc = np.array(t.ghost_carriage_pos, dtype=np.float64)
      self.viewer.extra_geoms.append(
          _make_box(
              gc,
              np.eye(3, dtype=np.float64),
              (0.11, 0.11, 0.020),
              (0.18, 0.88, 0.92, alpha * 0.48),
          )
      )

    g_joints = t.ghost_arm_joints
    if len(g_joints) >= 2:
      link_radii = (0.042, 0.034, 0.028, 0.022, 0.020, 0.015)
      for i in range(len(g_joints) - 1):
        p0 = np.array(g_joints[i])
        p1 = np.array(g_joints[i + 1])
        if np.linalg.norm(p1 - p0) < 1e-4:
          continue
        r = link_radii[min(i, len(link_radii) - 1)]
        self.viewer.extra_geoms.append(
            _make_connector(
                int(mujoco.mjtGeom.mjGEOM_CAPSULE),
                r,
                p0,
                p1,
                (0.16, 0.84, 0.96, alpha * 0.48),
            )
        )
        self.viewer.extra_geoms.append(
            _make_sphere(p0, r * 1.10, (0.28, 0.90, 1.0, alpha * 0.58))
        )

    g_pos = np.array(t.ghost_ee_pos, dtype=np.float64)
    g_mat = np.array(t.ghost_ee_mat, dtype=np.float64).reshape(3, 3)
    fwd = g_mat[:, 0]
    self.viewer.extra_geoms.append(
        _make_box(
            g_pos + 0.14 * fwd,
            g_mat,
            (0.15, 0.20, 0.010),
            (0.20, 0.92, 0.68, alpha * 0.42),
        )
    )
    self.viewer.extra_geoms.append(
        _make_connector(
            int(mujoco.mjtGeom.mjGEOM_ARROW),
            0.009,
            g_pos,
            g_pos + 0.18 * fwd,
            (0.18, 0.96, 0.62, min(0.95, alpha * 1.45)),
        )
    )

  def _begin_form_table(self, table_id: str) -> bool:
    flags = int(imgui.TableFlags.SizingStretchProp) | int(
        imgui.TableFlags.NoPadOuterX
    )
    if not imgui.BeginTable(table_id, 2, flags):
      return False
    imgui.TableSetupColumn('Label', int(imgui.TableColumnFlags.WidthFixed))
    imgui.TableSetupColumn(
        'Control', int(imgui.TableColumnFlags.WidthStretch), 1.0
    )
    return True

  def _row_label(self, text: str) -> None:
    imgui.TableNextRow()
    imgui.TableNextColumn()
    imgui.AlignTextToFramePadding()
    imgui.TextUnformatted(text)
    imgui.TableNextColumn()
    imgui.SetNextItemWidth(-1)

  @messages.handler
  def on_build_gui(self, event: messages.BuildGuiEvent) -> None:
    """Build the aligned Dear ImGui control panel for the Bakery Workcell."""
    del event
    if not self.panel_open:
      reopen_flags = (
          int(imgui.WindowFlags.NoTitleBar)
          | int(imgui.WindowFlags.AlwaysAutoResize)
          | int(imgui.WindowFlags.NoSavedSettings)
      )
      imgui.SetNextWindowPos(
          imgui.Vec2(16.0, 44.0), int(imgui.Cond.FirstUseEver)
      )
      expanded_reopen, _ = imgui.Begin(
          '###ReopenBakeryWorkcell', True, reopen_flags
      )
      try:
        if expanded_reopen and imgui.Button('Open Gantry Controls'):
          self.panel_open = True
      finally:
        imgui.End()
      return

    imgui.SetNextWindowSize(
        imgui.Vec2(370.0, 620.0), int(imgui.Cond.FirstUseEver)
    )
    expanded, self.panel_open = imgui.Begin(
        'Kiji Gantry & Motorized Lift###BakeryWorkcellWindow', self.panel_open
    )
    try:
      if not expanded:
        return
      imgui.TextUnformatted(f'Workspace: {_short_path(WORKSPACE_DIR)}')
      imgui.SetItemTooltip(
          'Edit messages.py, sim_plugin.py,\nor viewer_plugin.py to hot-reload.'
      )
      imgui.Separator()

      # --- Section 0: Plan 24 Bakery Cobot Operations ---
      if imgui.CollapsingHeader(
          'Bakery Operations (Plan 24 Tasks)###OrchHeader',
          int(imgui.TreeNodeFlags.DefaultOpen),
      ):
        t_orch = self.telemetry
        if imgui.Button('Full Bake Cycle (Prep -> Oven -> Rack)##btn_orch_full'):
          self.scene_mode_idx = 1
          self.robot_model_idx = 3
          self.mount_mode_idx = 0
          self.robot_mode_idx = 0
          self._send_gantry()
          self._send_control()
          self.viewer.send_to_sim(
              user_messages.RunBakeryTaskEvent(task='full_bake_cycle', loop=True)
          )
        if imgui.Button('Put Tray in Oven##btn_orch_load'):
          self.scene_mode_idx = 1
          self.robot_model_idx = 3
          self.mount_mode_idx = 0
          self.robot_mode_idx = 0
          self._send_gantry()
          self._send_control()
          self.viewer.send_to_sim(
              user_messages.RunBakeryTaskEvent(task='load_oven', loop=False)
          )
        imgui.SameLine()
        if imgui.Button('Unload -> Cooling Rack##btn_orch_unload'):
          self.scene_mode_idx = 1
          self.robot_model_idx = 3
          self.mount_mode_idx = 0
          self.robot_mode_idx = 0
          self._send_gantry()
          self._send_control()
          self.viewer.send_to_sim(
              user_messages.RunBakeryTaskEvent(task='unload_to_rack', loop=False)
          )
        imgui.TextUnformatted(f'Task: {t_orch.orchestrator_task} ({int(t_orch.orchestrator_progress * 100):3d}%)')
        imgui.ProgressBar(float(np.clip(t_orch.orchestrator_progress, 0.0, 1.0)), imgui.Vec2(-1.0, 0.0))
        imgui.TextUnformatted(f'Receipt: {t_orch.last_receipt_summary}')

      # --- Section 1: Zero-Pillar Retail Architecture & Mount Controls ---
      if imgui.CollapsingHeader(
          'Retail Gantry Architecture (2.65m)###LiftHeader',
      ):
        gantry_changed = False
        ctrl_changed = False
        is_lineup = SCENE_MODES[self.scene_mode_idx][0] == 'finish_lineup'
        is_ceiling = is_lineup or MOUNT_MODES[self.mount_mode_idx][0] == 'ceiling_rail'
        encl_key = CEILING_ENCLOSURES[self.ceiling_enclosure_idx][0]
        is_fixed = encl_key in ('rear_cframe', 'direct_ceiling')
        is_pocket = is_ceiling and encl_key in ('bay_doors', 'flush_doors', 'shadow_slot')
        has_xray = encl_key == 'rear_cframe' or is_pocket
        lift_max = 0.0 if is_fixed else (0.70 if is_pocket else 0.48)

        if is_ceiling:
          if imgui.Button('Option A1: Ceiling Rail##btn_a1'):
            self.ceiling_enclosure_idx = 0
            self.portal_frame = False
            gantry_changed = True
          imgui.SameLine()
          if imgui.Button('Option A2: Rear C-Frame##btn_a2'):
            self.ceiling_enclosure_idx = 1
            self.portal_frame = False
            gantry_changed = True
          if imgui.Button('Option E: 3-Bay Doors##btn_bay'):
            self.ceiling_enclosure_idx = 3
            self.portal_frame = False
            gantry_changed = True
          imgui.SameLine()
          if imgui.Button('Option D [Rejected]##btn_d_ref'):
            self.ceiling_enclosure_idx = 2
            self.portal_frame = False
            gantry_changed = True

          if self._begin_form_table('##slot_tbl'):
            self._row_label('Architecture:')
            c, self.ceiling_enclosure_idx = imgui.Combo(
                '##ceiling_encl',
                self.ceiling_enclosure_idx,
                [lbl for _, lbl in CEILING_ENCLOSURES],
            )
            gantry_changed |= c

            if not is_fixed:
              self._row_label('Support Frame:')
              c, self.portal_frame = imgui.Checkbox(
                  '4-Post Floor Portal Frame##portal_chk',
                  self.portal_frame,
              )
              gantry_changed |= c

            if has_xray:
              self._row_label('Structure X-Ray:')
              xray_lbl = (
                  'Tile Wall X-Ray (Show Hidden C-Frame)##xray_chk'
                  if encl_key == 'rear_cframe'
                  else 'Ceiling X-Ray Cutaway##xray_chk'
              )
              c, self.ceiling_xray = imgui.Checkbox(xray_lbl, self.ceiling_xray)
              ctrl_changed |= c
            imgui.EndTable()

        if is_lineup:
          if imgui.Button('Stow All##btn_stow_all'):
            self.lineup_motion_idx = 3
            self.lineup_lift_0 = self.lineup_lift_1 = self.lineup_lift_2 = 0.0
            ctrl_changed = True
          imgui.SameLine()
          if imgui.Button('Staggered##btn_stagger'):
            self.lineup_motion_idx = 0
            ctrl_changed = True
          imgui.SameLine()
          if imgui.Button('Deploy All##btn_dep_all'):
            self.lineup_motion_idx = 2
            ctrl_changed = True
          imgui.SameLine()
          if imgui.Button('Cycle##btn_cyc'):
            self.lineup_motion_idx = 1
            ctrl_changed = True

          if self._begin_form_table('##lineup_lift_tbl'):
            self._row_label('Pose Preset:')
            c, self.lineup_motion_idx = imgui.Combo(
                '##lineup_motion',
                self.lineup_motion_idx,
                [lbl for _, lbl in LINEUP_MOTIONS],
            )
            ctrl_changed |= c

            if lift_max > 0.01:
              self._row_label('Left Drop (m):')
              c, self.lineup_lift_0 = imgui.SliderFloat(
                  '##lift_0', min(self.lineup_lift_0, lift_max), 0.0, lift_max, '%.2f'
              )
              if c:
                self.lineup_motion_idx = 4
                ctrl_changed = True

              self._row_label('Mid Drop (m):')
              c, self.lineup_lift_1 = imgui.SliderFloat(
                  '##lift_1', min(self.lineup_lift_1, lift_max), 0.0, lift_max, '%.2f'
              )
              if c:
                self.lineup_motion_idx = 4
                ctrl_changed = True

              self._row_label('Right Drop (m):')
              c, self.lineup_lift_2 = imgui.SliderFloat(
                  '##lift_2', min(self.lineup_lift_2, lift_max), 0.0, lift_max, '%.2f'
              )
              if c:
                self.lineup_motion_idx = 4
                ctrl_changed = True
            imgui.EndTable()

        if self._begin_form_table('##gantry_tbl'):
          if not is_lineup:
            self._row_label('Mount Mode:')
            c, self.mount_mode_idx = imgui.Combo(
                '##mount_mode',
                self.mount_mode_idx,
                [lbl for _, lbl in MOUNT_MODES],
            )
            gantry_changed |= c

          if is_ceiling:
            if not is_pocket:
              self._row_label('Flange Z (m):')
              c, self.rail_height_m = imgui.SliderFloat(
                  '##rail_z', self.rail_height_m, 2.30, 2.75, '%.2f'
              )
              imgui.SetItemTooltip('Stowed flange Z; ceiling sits +23 cm above (2.42 -> 2.65 m).')
              gantry_changed |= c

            self._row_label('Rail Aisle Y (m):')
            c, self.rail_y_m = imgui.SliderFloat(
                '##rail_y', self.rail_y_m, -0.96, -0.70, '%.2f'
            )
            gantry_changed |= c

          if not is_lineup and is_ceiling:
            self._row_label('Rail Policy:')
            c, self.rail_mode_idx = imgui.Combo(
                '##rail_policy',
                self.rail_mode_idx,
                [lbl for _, lbl in RAIL_MODES],
            )
            ctrl_changed |= c

            self._row_label('Max Accel (m/s2):')
            c, self.rail_max_accel = imgui.SliderFloat(
                '##rail_accel', self.rail_max_accel, 0.15, 2.50, '%.2f'
            )
            ctrl_changed |= c

            self._row_label('Max Speed (m/s):')
            c, self.rail_max_vel = imgui.SliderFloat(
                '##rail_vel', self.rail_max_vel, 0.15, 1.20, '%.2f'
            )
            ctrl_changed |= c
          imgui.EndTable()

        if gantry_changed:
          self._send_gantry()
        if ctrl_changed:
          self._send_control()

      # --- Section 2: Cobot Models & Finishes ---
      if imgui.CollapsingHeader(
          'Cobot Models & Finishes###FinishHeader',
          int(imgui.TreeNodeFlags.DefaultOpen),
      ):
        gantry_changed = False
        is_lineup = SCENE_MODES[self.scene_mode_idx][0] == 'finish_lineup'

        if self._begin_form_table('##finish_tbl'):
          self._row_label('Scene Mode:')
          c, self.scene_mode_idx = imgui.Combo(
              '##scene_mode',
              self.scene_mode_idx,
              [lbl for _, lbl in SCENE_MODES],
          )
          gantry_changed |= c

          self._row_label('Cobot Model:')
          c, self.robot_model_idx = imgui.Combo(
              '##robot_model',
              self.robot_model_idx,
              [lbl for _, lbl in ROBOT_MODELS],
          )
          gantry_changed |= c

          if not is_lineup:
            self._row_label('Cobot Finish:')
            c, self.cobot_finish_idx = imgui.Combo(
                '##cobot_finish',
                self.cobot_finish_idx,
                [lbl for _, lbl in COBOT_FINISHES],
            )
            gantry_changed |= c

          self._row_label('Rail Finish:')
          c, self.gantry_finish_idx = imgui.Combo(
              '##gantry_finish',
              self.gantry_finish_idx,
              [lbl for _, lbl in GANTRY_FINISHES],
          )
          gantry_changed |= c
          imgui.EndTable()

        if imgui.Button('3-Finish Lineup##btn_lineup'):
          self.scene_mode_idx = 0
          gantry_changed = True
        imgui.SameLine()
        if imgui.Button('White##btn_white'):
          self.scene_mode_idx = 1
          self.cobot_finish_idx = 0
          self.gantry_finish_idx = 1
          if self.robot_model_idx == 0:
            self.robot_model_idx = 2
          gantry_changed = True
        imgui.SameLine()
        if imgui.Button('Steel##btn_steel'):
          self.scene_mode_idx = 1
          self.cobot_finish_idx = 1
          self.gantry_finish_idx = 0
          if self.robot_model_idx == 0:
            self.robot_model_idx = 1
          gantry_changed = True
        imgui.SameLine()
        if imgui.Button('Black##btn_black'):
          self.scene_mode_idx = 1
          self.cobot_finish_idx = 2
          self.gantry_finish_idx = 2
          if self.robot_model_idx == 0:
            self.robot_model_idx = 3
          gantry_changed = True

        if gantry_changed:
          self._send_gantry()

      # --- Section 3: Robot Motion & Planned Path (Workcell mode) ---
      if SCENE_MODES[self.scene_mode_idx][0] == 'workcell':
        if imgui.CollapsingHeader(
            'Robot & Planned Path###RobotHeader',
            int(imgui.TreeNodeFlags.DefaultOpen),
        ):
          ctrl_changed = False
          is_ceiling = MOUNT_MODES[self.mount_mode_idx][0] == 'ceiling_rail'
          if self._begin_form_table('##robot_tbl'):
            self._row_label('Arm Mode:')
            c, self.robot_mode_idx = imgui.Combo(
                '##robot_mode',
                self.robot_mode_idx,
                [lbl for _, lbl in ROBOT_MODES],
            )
            ctrl_changed |= c

            self._row_label('Fork Clamp (mm):')
            c, self.clamp_open_mm = imgui.SliderFloat(
                '##clamp_mm', self.clamp_open_mm, 0.0, 40.0, '%.1f'
            )
            ctrl_changed |= c

            self._row_label('Ghost Path:')
            c, self.show_ghost_path = imgui.Checkbox(
                'Show planned overlay##ghost_chk', self.show_ghost_path
            )
            ctrl_changed |= c

            self._row_label('Ghost Opacity:')
            _, self.ghost_opacity = imgui.SliderFloat(
                '##ghost_alpha', self.ghost_opacity, 0.10, 0.85, '%.2f'
            )

            if ROBOT_MODES[self.robot_mode_idx][0] not in ('bakery_orchestrator', 'auto_demo'):
              self._row_label('Ghost Scrub:')
              c, self.ghost_progress = imgui.SliderFloat(
                  '##ghost_prog', self.ghost_progress, 0.0, 1.0, '%.2f'
              )
              ctrl_changed |= c

            if ROBOT_MODES[self.robot_mode_idx][0] == 'manual':
              if is_ceiling:
                self._row_label('Rail X (m):')
                c, self.manual_rail_x = imgui.SliderFloat(
                    '##manual_rail_x', self.manual_rail_x, -1.15, 1.82, '%.2f'
                )
                ctrl_changed |= c

                lift_max = 0.70 if CEILING_ENCLOSURES[self.ceiling_enclosure_idx][0] != 'open_gantry' else 0.48
                self._row_label('Scissor Drop (m):')
                c, self.manual_lift_m = imgui.SliderFloat(
                    '##manual_lift_m', min(self.manual_lift_m, lift_max), 0.0, lift_max, '%.2f'
                )
                ctrl_changed |= c

              for attr, lbl, lo, hi in (
                  ('manual_j1', 'Joint 1 (deg):', -170.0, 170.0),
                  ('manual_j2', 'Joint 2 (deg):', -240.0, 60.0),
                  ('manual_j3', 'Joint 3 (deg):', -155.0, 155.0),
                  ('manual_j4', 'Joint 4 (deg):', -240.0, 60.0),
                  ('manual_j5', 'Joint 5 (deg):', -170.0, 170.0),
                  ('manual_j6', 'Joint 6 (deg):', -170.0, 170.0),
              ):
                self._row_label(lbl)
                c, val = imgui.SliderFloat(
                    f'##{attr}', getattr(self, attr), lo, hi, '%.1f'
                )
                if c:
                  setattr(self, attr, val)
                  ctrl_changed = True
            imgui.EndTable()

          if imgui.Button('Stow in Place (Here)##btn_work_stow'):
            self.robot_mode_idx = 2
            ctrl_changed = True
          imgui.SameLine()
          if imgui.Button('Bakery Orchestrator##btn_work_orch'):
            self.robot_mode_idx = 0
            ctrl_changed = True

          if ctrl_changed:
            self._send_control()

      # --- Section 4: Maruzen MBCO-4ME Convection Oven ---
      if imgui.CollapsingHeader('Maruzen MBCO-4ME Oven###OvenHeader'):
        oven_changed = False
        if self._begin_form_table('##oven_tbl'):
          self._row_label('Door Angle (deg):')
          c, self.door_deg = imgui.SliderFloat(
              '##door_deg', self.door_deg, 0.0, 110.0, '%.1f'
          )
          oven_changed |= c

          self._row_label('Latch Handle (deg):')
          c, self.handle_deg = imgui.SliderFloat(
              '##handle_deg', self.handle_deg, -29.0, 29.0, '%.1f'
          )
          oven_changed |= c

          self._row_label('Y-Fan (rad/s):')
          c, self.fan_rad_s = imgui.SliderFloat(
              '##fan_rad_s', self.fan_rad_s, -190.0, 190.0, '%.0f'
          )
          oven_changed |= c

          self._row_label('Auto Damper (deg):')
          c, self.damper_deg = imgui.SliderFloat(
              '##damper_deg', self.damper_deg, 0.0, 45.0, '%.1f'
          )
          oven_changed |= c
          imgui.EndTable()

        if oven_changed:
          self._send_control()

        if imgui.Button('Open & Load##preset_open'):
          self.door_deg = 102.0
          self.fan_rad_s = 0.0
          self.damper_deg = 0.0
          self.robot_mode_idx = 5
          self.viewer.send_to_sim(
              user_messages.OvenPresetEvent(preset='open_load')
          )
        imgui.SameLine()
        if imgui.Button('Close & Bake##preset_bake'):
          self.door_deg = 0.0
          self.fan_rad_s = 155.0
          self.damper_deg = 32.0
          self.robot_mode_idx = 3
          self.viewer.send_to_sim(
              user_messages.OvenPresetEvent(preset='close_bake')
          )

        if imgui.Button('Tray -> Prep##stage_table'):
          self.viewer.send_to_sim(
              user_messages.StageTrayEvent(target='prep_table')
          )
        imgui.SameLine()
        if imgui.Button('Tray -> Oven #2##stage_rail'):
          self.viewer.send_to_sim(
              user_messages.StageTrayEvent(target='oven_rail2')
          )
        imgui.SameLine()
        if imgui.Button('Tray -> Rack #7##stage_rack'):
          self.viewer.send_to_sim(
              user_messages.StageTrayEvent(target='cooling_slot7')
          )

      # --- Section 5: Filament PBR Lighting & Look ---
      if imgui.CollapsingHeader('Filament PBR Lighting###LightHeader'):
        light_changed = False
        if self._begin_form_table('##light_tbl'):
          self._row_label('Tone Mapping:')
          c, self.tone_mapping_idx = imgui.Combo(
              '##tone_map', self.tone_mapping_idx, list(TONE_MAPPINGS)
          )
          light_changed |= c

          self._row_label('Exposure (EV):')
          c, self.exposure = imgui.SliderFloat(
              '##exposure', self.exposure, -1.0, 1.0, '%.2f'
          )
          light_changed |= c

          self._row_label('IBL Cubemap:')
          c, self.ibl_intensity = imgui.SliderFloat(
              '##ibl_int', self.ibl_intensity, 4000.0, 45000.0, '%.0f'
          )
          light_changed |= c

          self._row_label('Bay Lights (cd):')
          c, self.bay_intensity = imgui.SliderFloat(
              '##bay_int', self.bay_intensity, 4000.0, 45000.0, '%.0f'
          )
          light_changed |= c

          self._row_label('Bloom Strength:')
          c, self.bloom_strength = imgui.SliderFloat(
              '##bloom_str', self.bloom_strength, 0.0, 0.60, '%.2f'
          )
          light_changed |= c

          self._row_label('Post Effects:')
          c1, self.bloom_enabled = imgui.Checkbox(
              'Bloom##bloom_chk', self.bloom_enabled
          )
          imgui.SameLine()
          c2, self.ssao_enabled = imgui.Checkbox(
              'SSAO##ssao_chk', self.ssao_enabled
          )
          light_changed |= c1 or c2

          self._row_label('Pastry Load:')
          c, self.pastry_load = imgui.Checkbox(
              'Show croissants##pastry_chk', self.pastry_load
          )
          light_changed |= c
          imgui.EndTable()

        if light_changed:
          self._send_lighting()

      # --- Section 6: Live Telemetry ---
      imgui.Separator()
      t = self.telemetry
      imgui.TextUnformatted(f'Time: {t.sim_time:6.2f} s  |  {t.phase_label}')
      if t.ceiling_enclosure == 'direct_ceiling':
        support_txt = 'Option A1: Direct RC Ceiling Anchors (0 Pillars)'
      elif t.ceiling_enclosure == 'rear_cframe':
        support_txt = 'Option A2: Hidden Rear C-Frame (0 Ceiling Bolts)'
      elif t.portal_frame:
        support_txt = 'Floor Portal Frame (0 Ceiling Bolts)'
      else:
        support_txt = 'Ceiling Slab Anchors'
      imgui.TextUnformatted(
          f'Support: {support_txt}  |  Room Ceiling: {t.ceiling_slab_z_m:.2f} m'
      )
      if t.ceiling_enclosure in ('bay_doors', 'flush_doors'):
        d0, d1, d2 = t.doors_open_flags
        lbl = lambda b: 'OPEN' if b else 'CLOSED'
        if t.ceiling_enclosure == 'flush_doors':
          imgui.TextUnformatted(f'Ceiling Flush Doors: {lbl(d0)} (Full 3.6m Slot)')
        else:
          imgui.TextUnformatted(
              f'Bay Doors: L={lbl(d0)} | M={lbl(d1)} | R={lbl(d2)}'
          )
      elif t.ceiling_enclosure == 'shadow_slot':
        imgui.TextUnformatted('Ceiling Slot: Open Shadow Trough (No Doors)')
      if t.scene_mode == 'finish_lineup':
        if t.lift_max_m < 0.01:
          imgui.TextUnformatted(
              f'Fixed Rail Flange Z: {t.flange_z_m:.2f} m (Zero Z-Lift Flex)'
          )
        else:
          l0, l1, l2 = t.lineup_lifts_actual_m
          imgui.TextUnformatted(
              f'Mast Drops: L={l0:.2f} m | M={l1:.2f} m | R={l2:.2f} m'
          )
        imgui.TextUnformatted(
            f'Stowed Arm Height: {t.min_arm_z_m:.2f} m above floor'
        )
      elif t.mount_mode == 'ceiling_rail':
        lock_txt = 'LOCKED' if t.rail_locked else 'MOVING'
        accel_ok = (
            'CAUTION (>1.0 m/s2)'
            if abs(t.rail_accel_m_s2) > 1.0
            else 'OK (<=1.0 m/s2)'
        )
        imgui.TextUnformatted(
            f'Rail X: {t.rail_x_m:+.2f} m | Mast Drop: {t.lift_ext_m:.2f} m '
            f'(Flange Z={t.flange_z_m:.2f} m)'
        )
        imgui.TextUnformatted(
            f'Rail Vel: {t.rail_vel_m_s:+.2f} m/s ({lock_txt}) | '
            f'Accel: {t.rail_accel_m_s2:+.2f} m/s2 ({accel_ok})'
        )
        imgui.TextUnformatted(f'Lowest Arm Z: {t.min_arm_z_m:.2f} m')
      imgui.TextUnformatted(
          f'Peak Arm Torque: {t.peak_arm_torque_nm:5.1f} Nm | '
          f'Arm Contacts: {t.arm_contact_count}'
      )

      imgui.Separator()
      if imgui.Button('Bake to scene.xml###BakeBtn'):
        self.viewer.send_to_sim(user_messages.BakeSceneEvent())
      imgui.SetItemTooltip(
          'Export the Python workcell spec\nto scene.xml in this workspace.'
      )
    finally:
      imgui.End()
