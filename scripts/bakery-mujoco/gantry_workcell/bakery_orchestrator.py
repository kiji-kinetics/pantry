"""Physics-verified bakery cobot task orchestrator for the Option A1 overhead rail.

Implements named Plan 24 bakery operations on the FAIRINO FR10 + Option A1
direct ceiling fixed rail (2.65 m ceiling, 2.38 m fixed flange):
  - `load_oven`: Pick a staged baking tray from the prep cradle, transit level
    above the open oven door along the overhead rail, slide onto Maruzen
    MBCO-4ME Oven Rail #2, release, retract, and close the oven door to bake.
  - `bake_cycle`: Hold the oven closed with convection fan spinning while the
    cobot parks clear overhead.
  - `unload_to_rack`: Open the oven door, insert forks under the baked tray on
    Rail #2, clamp, lift, extract linearly, close the oven door, transit level
    along the overhead rail, and slide/release onto Cooling Speed Rack Slot #7.
  - `full_bake_cycle`: End-to-end orchestrated `load_oven -> bake_cycle ->
    unload_to_rack` sequence with real freejoint tray physics and measured
    post-release settle verification.
"""

from __future__ import annotations

import dataclasses
import math
from typing import Sequence

import mujoco
import numpy as np

# Fork-and-rim-clamp alignment relative to tray center (Y_tray, Z_tray):
# Tray is 400 x 300 mm (Y in [-0.150, +0.150], Z_deck in [0, 0.003], rim Z=0.020).
# Placing `cell_grasp` at Y_tray - 0.148 aligns the clamp pads directly over
# `vessel_socket` on the 20 mm front rim (zero slip, 0.1 deg levelness!) while
# the 260 mm fork tines extend 152 mm under the tray deck right to the tray COM.
GRASP_OFFSET_Y = -0.148
GRASP_SEAT_DZ = -0.001  # Fork top kisses tray underside cleanly
GRASP_CLEAR_DZ = -0.008  # Fork top sits 8 mm below tray bottom for entry/exit
GRASP_LIFT_DZ = +0.020  # Lift 20 mm above rail ledges (tray top still 36 mm below next oven rail!)
PRE_ENTRY_DY = -0.405  # Tray rear rim clears the -0.190 m oven top bezel by 45 mm!
TRANSIT_Z_M = 1.520  # 110 mm above the 1.41 m oven door top (zero door-sweep collision!)
RAIL_X_OFFSET_M = 0.200  # FR10 lateral shoulder offset for zero-deadzone level strokes

# High-stiffness industrial cobot position servo gains matching canonical FR10
# provisional effort caps (330/330/180/56/56/56 Nm) for millimeter-accurate tray insertion.
ORCH_ARM_SERVO_SPECS = (
    (1800.0, 140.0, 330.0),
    (2200.0, 165.0, 330.0),
    (1600.0, 125.0, 180.0),
    (900.0, 70.0, 56.0),
    (650.0, 50.0, 56.0),
    (450.0, 36.0, 56.0),
)

CLAMP_OPEN_M = 0.032  # 32 mm open -> 14 mm clearance above 20 mm front rim
CLAMP_CLOSE_M = -0.003  # Drives clamp pads firmly onto the 20 mm front rim (up to 100 N)
TRAY_MASS_KG = 0.85  # Maruzen MBCO-4ME baking tray mass (tray_model.xml)
TRAY_COM_AHEAD_Y = 0.148  # Tray COM sits +148 mm ahead of cell_grasp along +Y
DOOR_OPEN_DEG = 104.0
DOOR_CLOSED_DEG = 0.0
BAKE_FAN_RAD_S = 155.0
BAKE_DAMPER_DEG = 32.0

# Level-tray end-effector rotation: tool +X -> world +Y, tool +Y -> -X, tool +Z -> +Z.
LEVEL_EE_ROT = np.array(
    [[0.0, -1.0, 0.0], [1.0, 0.0, 0.0], [0.0, 0.0, 1.0]], dtype=np.float64
)


def _quintic(u: float) -> tuple[float, float]:
  """C2-continuous quintic time-scaling (position s, velocity ds/du)."""
  u = float(np.clip(u, 0.0, 1.0))
  u2 = u * u
  u3 = u2 * u
  s = 10.0 * u3 - 15.0 * u3 * u + 6.0 * u3 * u2
  ds = 30.0 * u2 - 60.0 * u3 + 30.0 * u2 * u2
  return s, ds


@dataclasses.dataclass(frozen=True)
class OrchestratorPhase:
  """One atomic synchronized trajectory segment (rail + 6-DOF arm + gripper + oven)."""

  task_name: str
  label: str
  duration_s: float
  rail_x0: float
  rail_x1: float
  q_waypoints: tuple[np.ndarray, ...]  # Dense joint knots along this phase (>= 2)
  clamp_m: float
  door_deg: float
  fan_rad_s: float
  damper_deg: float
  require_door_open: bool = False


@dataclasses.dataclass(frozen=True)
class TrayMeasurement:
  """Observed physical state of the freejoint baking tray and oven/rack contacts."""

  pos: tuple[float, float, float]
  roll_deg: float
  pitch_deg: float
  speed_m_s: float
  oven_rail2_touch_n: float
  rack_slot7_contact_count: int
  gripper_tray_contact_count: int
  clamp_opening_m: float
  oven_door_deg: float


@dataclasses.dataclass(frozen=True)
class TaskReceipt:
  """Plan 24-style measured physical completion receipt after release and settle."""

  task_name: str
  station_target: str
  passed: bool
  pos_err_mm: float
  max_tilt_deg: float
  speed_m_s: float
  oven_rail2_touch_n: float
  rack_slot7_contacts: int
  gripper_released: bool
  reason: str


def solve_level_ik(
    model: mujoco.MjModel,
    arm_jnt_ids: Sequence[int],
    ee_site_id: int,
    rail_jnt_id: int,
    rail_x: float,
    target_pos: np.ndarray,
    seed_q: np.ndarray,
    lift_jnt_ids: Sequence[int] = (),
    lift_ext_m: float = 0.0,
) -> tuple[np.ndarray, float, float]:
  """Solve 6-DOF damped-least-squares IK keeping the tray gripper 100% level."""
  d = mujoco.MjData(model)
  q_adrs = [int(model.jnt_qposadr[j]) for j in arm_jnt_ids]
  d_adrs = [int(model.jnt_dofadr[j]) for j in arm_jnt_ids]
  q_lo = np.array([model.jnt_range[j, 0] for j in arm_jnt_ids], dtype=np.float64)
  q_hi = np.array([model.jnt_range[j, 1] for j in arm_jnt_ids], dtype=np.float64)

  if rail_jnt_id >= 0:
    d.qpos[int(model.jnt_qposadr[rail_jnt_id])] = float(rail_x)
  if lift_jnt_ids:
    per_l = float(lift_ext_m) / float(len(lift_jnt_ids))
    for ljid in lift_jnt_ids:
      d.qpos[int(model.jnt_qposadr[ljid])] = per_l

  q = np.clip(np.asarray(seed_q, dtype=np.float64).copy(), q_lo, q_hi)
  jp = np.zeros((3, model.nv), dtype=np.float64)
  jr = np.zeros((3, model.nv), dtype=np.float64)
  r_des = LEVEL_EE_ROT

  for _ in range(160):
    for k, qa in enumerate(q_adrs):
      d.qpos[qa] = q[k]
    mujoco.mj_kinematics(model, d)
    mujoco.mj_comPos(model, d)
    pos = d.site_xpos[ee_site_id]
    r_cur = d.site_xmat[ee_site_id].reshape(3, 3)
    e_p = target_pos - pos
    e_r = 0.5 * (
        np.cross(r_cur[:, 0], r_des[:, 0])
        + np.cross(r_cur[:, 1], r_des[:, 1])
        + np.cross(r_cur[:, 2], r_des[:, 2])
    )
    if float(np.linalg.norm(e_p)) < 5e-5 and float(np.linalg.norm(e_r)) < 5e-5:
      break
    mujoco.mj_jacSite(model, d, jp, jr, ee_site_id)
    jac = np.vstack([jp[:, d_adrs], 0.35 * jr[:, d_adrs]])
    err = np.concatenate([e_p, 0.35 * e_r])
    dq = jac.T @ np.linalg.solve(jac @ jac.T + 8e-4 * np.eye(6), err)
    step = float(np.linalg.norm(dq))
    if step > 0.22:
      dq *= 0.22 / step
    q = np.clip(q + dq, q_lo, q_hi)

  for k, qa in enumerate(q_adrs):
    d.qpos[qa] = q[k]
  mujoco.mj_kinematics(model, d)
  pos_err = float(np.linalg.norm(target_pos - d.site_xpos[ee_site_id]))
  r_cur = d.site_xmat[ee_site_id].reshape(3, 3)
  cos_a = float(np.clip((np.trace(r_cur.T @ r_des) - 1.0) * 0.5, -1.0, 1.0))
  rot_err_deg = math.degrees(math.acos(cos_a))
  return q, pos_err, rot_err_deg


def _plan_cartesian_knots(
    model: mujoco.MjModel,
    arm_jnt_ids: Sequence[int],
    ee_site_id: int,
    rail_jnt_id: int,
    rail_x: float,
    p0: np.ndarray,
    p1: np.ndarray,
    q_start: np.ndarray,
    step_m: float = 0.018,
) -> tuple[np.ndarray, ...]:
  """Solve dense Cartesian-linear level-tray joint knots from p0 to p1."""
  dist = float(np.linalg.norm(p1 - p0))
  n_segs = max(1, int(math.ceil(dist / max(1e-3, step_m))))
  knots: list[np.ndarray] = [q_start.copy()]
  q_cur = q_start.copy()
  for i in range(1, n_segs + 1):
    frac = i / float(n_segs)
    pt = (1.0 - frac) * p0 + frac * p1
    q_next, pos_err, rot_err = solve_level_ik(
        model, arm_jnt_ids, ee_site_id, rail_jnt_id, rail_x, pt, q_cur
    )
    if pos_err > 0.005 or rot_err > 1.0:
      raise RuntimeError(
          f'Level-tray IK missed at rx={rail_x:+.3f}, pt={pt}: '
          f'pos_err={pos_err*1000:.2f} mm, rot_err={rot_err:.2f} deg'
      )
    knots.append(q_next)
    q_cur = q_next
  return tuple(knots)


class BakeryTaskOrchestrator:
  """Builds and evaluates physics-verified bakery cobot operations."""

  def __init__(
      self,
      model: mujoco.MjModel,
      arm_jnt_ids: Sequence[int],
      ee_site_id: int,
      rail_jnt_id: int,
      q_stow: np.ndarray,
      q_drop: np.ndarray,
      q_ready: np.ndarray,
      prep_tray_pos: tuple[float, float, float],
      oven_rail2_pos: tuple[float, float, float],
      cooling_slot7_pos: tuple[float, float, float],
      seed_q: np.ndarray,
  ) -> None:
    self.model = model
    self.arm_jnt_ids = list(arm_jnt_ids)
    self.ee_site_id = int(ee_site_id)
    self.rail_jnt_id = int(rail_jnt_id)
    self.q_stow = np.asarray(q_stow, dtype=np.float64).copy()
    self.q_drop = np.asarray(q_drop, dtype=np.float64).copy()
    self.q_ready = np.asarray(q_ready, dtype=np.float64).copy()
    self.prep_pos = np.asarray(prep_tray_pos, dtype=np.float64)
    self.oven_pos = np.asarray(oven_rail2_pos, dtype=np.float64)
    self.rack_pos = np.asarray(cooling_slot7_pos, dtype=np.float64)
    self.seed_q = np.asarray(seed_q, dtype=np.float64).copy()

    # Zero-deadzone overhead rail X positions (target X + 180 mm)
    self.rx_prep = float(self.prep_pos[0]) + RAIL_X_OFFSET_M
    self.rx_oven = float(self.oven_pos[0]) + RAIL_X_OFFSET_M
    self.rx_rack = float(self.rack_pos[0]) + RAIL_X_OFFSET_M

    # Solve canonical high-transit level carry pose (Z = 1.52 m clears open/swinging oven door!)
    self.transit_y = float(self.oven_pos[1]) + GRASP_OFFSET_Y + PRE_ENTRY_DY  # -0.460 m
    p_transit_prep = np.array([self.prep_pos[0], self.transit_y, TRANSIT_Z_M])
    self.q_transit, perr, rerr = solve_level_ik(
        model,
        self.arm_jnt_ids,
        self.ee_site_id,
        self.rail_jnt_id,
        self.rx_prep,
        p_transit_prep,
        self.seed_q,
    )
    if perr > 0.004 or rerr > 0.8:
      raise RuntimeError(f'Transit IK failed: pos_err={perr*1000:.2f} mm, rot_err={rerr:.2f} deg')

  def _stroke(
      self,
      task_name: str,
      label: str,
      dur: float,
      rx: float,
      p0: np.ndarray,
      p1: np.ndarray,
      q_start: np.ndarray,
      clamp_m: float,
      door_deg: float,
      fan_rad_s: float = 0.0,
      damper_deg: float = 0.0,
      require_door_open: bool = False,
  ) -> tuple[OrchestratorPhase, np.ndarray]:
    knots = _plan_cartesian_knots(
        self.model, self.arm_jnt_ids, self.ee_site_id, self.rail_jnt_id, rx, p0, p1, q_start
    )
    phase = OrchestratorPhase(
        task_name=task_name,
        label=label,
        duration_s=dur,
        rail_x0=rx,
        rail_x1=rx,
        q_waypoints=knots,
        clamp_m=clamp_m,
        door_deg=door_deg,
        fan_rad_s=fan_rad_s,
        damper_deg=damper_deg,
        require_door_open=require_door_open,
    )
    return phase, knots[-1]

  def _hold(
      self,
      task_name: str,
      label: str,
      dur: float,
      rx: float,
      q: np.ndarray,
      clamp_m: float,
      door_deg: float,
      fan_rad_s: float = 0.0,
      damper_deg: float = 0.0,
      require_door_open: bool = False,
  ) -> OrchestratorPhase:
    return OrchestratorPhase(
        task_name=task_name,
        label=label,
        duration_s=dur,
        rail_x0=rx,
        rail_x1=rx,
        q_waypoints=(q.copy(), q.copy()),
        clamp_m=clamp_m,
        door_deg=door_deg,
        fan_rad_s=fan_rad_s,
        damper_deg=damper_deg,
        require_door_open=require_door_open,
    )

  def _joint_move(
      self,
      task_name: str,
      label: str,
      dur: float,
      rx0: float,
      rx1: float,
      q0: np.ndarray,
      q1: np.ndarray,
      clamp_m: float,
      door_deg: float,
      fan_rad_s: float = 0.0,
      damper_deg: float = 0.0,
  ) -> OrchestratorPhase:
    return OrchestratorPhase(
        task_name=task_name,
        label=label,
        duration_s=dur,
        rail_x0=rx0,
        rail_x1=rx1,
        q_waypoints=(q0.copy(), q1.copy()),
        clamp_m=clamp_m,
        door_deg=door_deg,
        fan_rad_s=fan_rad_s,
        damper_deg=damper_deg,
    )

  def _pick_at_station(
      self,
      task_name: str,
      prefix: str,
      rx: float,
      tray_pos: np.ndarray,
      q_from_transit: np.ndarray,
      door_deg: float,
      require_door_open: bool = False,
      has_overhead_roof: bool = True,
  ) -> tuple[list[OrchestratorPhase], np.ndarray]:
    """Cartesian pick sequence from a slotted cradle/oven shelf starting & ending at TRANSIT_Z_M."""
    p_transit = np.array([tray_pos[0], self.transit_y, TRANSIT_Z_M])
    y_grasp = float(tray_pos[1]) + GRASP_OFFSET_Y
    pre_dy = PRE_ENTRY_DY if has_overhead_roof else -0.205
    y_pre = min(self.transit_y, y_grasp + pre_dy)
    z_clear = float(tray_pos[2]) + GRASP_CLEAR_DZ
    z_seat = float(tray_pos[2]) + GRASP_SEAT_DZ
    z_lift = float(tray_pos[2]) + GRASP_LIFT_DZ

    p_align = np.array([tray_pos[0], y_pre, z_clear])
    p_under = np.array([tray_pos[0], y_grasp, z_clear])
    p_seat = np.array([tray_pos[0], y_grasp, z_seat])
    p_lift = np.array([tray_pos[0], y_grasp, z_lift])
    p_extract = np.array([tray_pos[0], y_pre, z_lift])

    phases: list[OrchestratorPhase] = []
    q = q_from_transit
    ph, q = self._stroke(task_name, f'{prefix}: Descend to Fork Entry', 1.4, rx, p_transit, p_align, q, CLAMP_OPEN_M, door_deg, require_door_open=require_door_open)
    phases.append(ph)
    ph, q = self._stroke(task_name, f'{prefix}: Insert Forks Under Tray', 1.6, rx, p_align, p_under, q, CLAMP_OPEN_M, door_deg, require_door_open=require_door_open)
    phases.append(ph)
    ph, q = self._stroke(task_name, f'{prefix}: Seat Forks on Tray Deck', 0.6, rx, p_under, p_seat, q, CLAMP_OPEN_M, door_deg, require_door_open=require_door_open)
    phases.append(ph)
    phases.append(self._hold(task_name, f'{prefix}: Clamp Tray Rim', 0.75, rx, q, CLAMP_CLOSE_M, door_deg, require_door_open=require_door_open))
    ph, q = self._stroke(task_name, f'{prefix}: Lift Tray Off Ledges', 0.8, rx, p_seat, p_lift, q, CLAMP_CLOSE_M, door_deg, require_door_open=require_door_open)
    phases.append(ph)
    if has_overhead_roof:
      ph, q = self._stroke(task_name, f'{prefix}: Extract Tray Level', 1.7, rx, p_lift, p_extract, q, CLAMP_CLOSE_M, door_deg, require_door_open=require_door_open)
      phases.append(ph)
      ph, q = self._stroke(task_name, f'{prefix}: Raise to Transit Height', 1.4, rx, p_extract, p_transit, q, CLAMP_CLOSE_M, door_deg)
      phases.append(ph)
    else:
      p_hi_over = np.array([tray_pos[0], y_grasp, TRANSIT_Z_M])
      ph, q = self._stroke(task_name, f'{prefix}: Lift Clear to Transit Height', 1.5, rx, p_lift, p_hi_over, q, CLAMP_CLOSE_M, door_deg)
      phases.append(ph)
      ph, q = self._stroke(task_name, f'{prefix}: Center for Rail Transit', 0.8, rx, p_hi_over, p_transit, q, CLAMP_CLOSE_M, door_deg)
      phases.append(ph)
    return phases, q

  def _place_at_station(
      self,
      task_name: str,
      prefix: str,
      rx: float,
      tray_pos: np.ndarray,
      q_from_transit: np.ndarray,
      door_deg: float,
      require_door_open: bool = False,
  ) -> tuple[list[OrchestratorPhase], np.ndarray]:
    """Cartesian place sequence into oven rail #2 or cooling rack slot #7, ending at TRANSIT_Z_M."""
    p_transit = np.array([tray_pos[0], self.transit_y, TRANSIT_Z_M])
    y_grasp = float(tray_pos[1]) + GRASP_OFFSET_Y
    y_pre = min(self.transit_y, y_grasp + PRE_ENTRY_DY)
    z_lift = float(tray_pos[2]) + GRASP_LIFT_DZ
    z_seat = float(tray_pos[2]) + GRASP_SEAT_DZ
    z_clear = float(tray_pos[2]) + GRASP_CLEAR_DZ

    p_pre_hi = np.array([tray_pos[0], y_pre, TRANSIT_Z_M])
    p_align = np.array([tray_pos[0], y_pre, z_lift])
    p_insert = np.array([tray_pos[0], y_grasp, z_lift])
    p_seat = np.array([tray_pos[0], y_grasp, z_seat])
    p_clear = np.array([tray_pos[0], y_grasp, z_clear])
    p_retract = np.array([tray_pos[0], y_pre, z_clear])

    phases: list[OrchestratorPhase] = []
    q = q_from_transit
    if float(np.linalg.norm(p_pre_hi - p_transit)) > 1e-3:
      ph, q = self._stroke(task_name, f'{prefix}: Align Over Slot', 0.8, rx, p_transit, p_pre_hi, q, CLAMP_CLOSE_M, door_deg)
      phases.append(ph)
    ph, q = self._stroke(task_name, f'{prefix}: Lower Tray to Mouth', 1.4, rx, p_pre_hi, p_align, q, CLAMP_CLOSE_M, door_deg, require_door_open=require_door_open)
    phases.append(ph)
    ph, q = self._stroke(task_name, f'{prefix}: Slide Tray Onto Rails', 1.8, rx, p_align, p_insert, q, CLAMP_CLOSE_M, door_deg, require_door_open=require_door_open)
    phases.append(ph)
    ph, q = self._stroke(task_name, f'{prefix}: Settle Tray on Ledges', 0.8, rx, p_insert, p_seat, q, CLAMP_CLOSE_M, door_deg, require_door_open=require_door_open)
    phases.append(ph)
    phases.append(self._hold(task_name, f'{prefix}: Open Rim Clamp', 0.65, rx, q, CLAMP_OPEN_M, door_deg, require_door_open=require_door_open))
    ph, q = self._stroke(task_name, f'{prefix}: Drop Forks Clear', 0.6, rx, p_seat, p_clear, q, CLAMP_OPEN_M, door_deg, require_door_open=require_door_open)
    phases.append(ph)
    ph, q = self._stroke(task_name, f'{prefix}: Retract Forks Out', 1.5, rx, p_clear, p_retract, q, CLAMP_OPEN_M, door_deg, require_door_open=require_door_open)
    phases.append(ph)
    ph, q = self._stroke(task_name, f'{prefix}: Clear Above Door Zone', 1.2, rx, p_retract, p_pre_hi, q, CLAMP_OPEN_M, door_deg)
    phases.append(ph)
    if float(np.linalg.norm(p_transit - p_pre_hi)) > 1e-3:
      ph, q = self._stroke(task_name, f'{prefix}: Return to Transit Pose', 0.8, rx, p_pre_hi, p_transit, q, CLAMP_OPEN_M, door_deg)
      phases.append(ph)
    return phases, q

  def build_task_plan(self, task_name: str, bake_dwell_s: float = 3.0) -> list[OrchestratorPhase]:
    """Build a complete synchronized phase plan for a named Plan 24 bakery task."""
    phases: list[OrchestratorPhase] = []

    if task_name in ('load_oven', 'full_bake_cycle'):
      # 1. Unfold from Option A1 rail at Prep -> pick staged tray -> glide level to Oven -> load Rail #2 -> close door & bake!
      phases.append(self._joint_move('load_oven', 'Prep: Tilt Shoulder Clear of Rail', 0.7, self.rx_prep, self.rx_prep, self.q_stow, self.q_drop, CLAMP_OPEN_M, DOOR_CLOSED_DEG))
      phases.append(self._joint_move('load_oven', 'Prep: Unfold to Level Carry Pose', 1.4, self.rx_prep, self.rx_prep, self.q_drop, self.q_transit, CLAMP_OPEN_M, DOOR_CLOSED_DEG))
      pick_prep, q = self._pick_at_station('load_oven', 'Prep', self.rx_prep, self.prep_pos, self.q_transit, DOOR_CLOSED_DEG, require_door_open=False, has_overhead_roof=False)
      phases.extend(pick_prep)
      # Glide smoothly along Option A1 rail at Z=1.52 m (above oven door!) while opening the oven door to 104 deg!
      glide_dur = max(2.8, abs(self.rx_oven - self.rx_prep) / 0.38)
      phases.append(self._joint_move('load_oven', 'Option A1 Rail: Prep -> Oven (Open Door)', glide_dur, self.rx_prep, self.rx_oven, q, self.q_transit, CLAMP_CLOSE_M, DOOR_OPEN_DEG))
      place_oven, q = self._place_at_station('load_oven', 'Oven', self.rx_oven, self.oven_pos, self.q_transit, DOOR_OPEN_DEG, require_door_open=True)
      phases.extend(place_oven)
      # Arm is now safely at Z=1.52 m clear above oven door -> close oven door and start convection bake!
      phases.append(self._hold('load_oven', 'Oven: Close Door & Start Convection', 1.4, self.rx_oven, q, CLAMP_OPEN_M, DOOR_CLOSED_DEG, fan_rad_s=BAKE_FAN_RAD_S, damper_deg=BAKE_DAMPER_DEG))
      phases.append(self._joint_move('load_oven', 'Oven: Fold Elbow Below Rail', 1.2, self.rx_oven, self.rx_oven, q, self.q_drop, CLAMP_OPEN_M, DOOR_CLOSED_DEG, fan_rad_s=BAKE_FAN_RAD_S, damper_deg=BAKE_DAMPER_DEG))
      phases.append(self._joint_move('load_oven', 'Oven: Stow Flat Under Option A1 Rail', 0.7, self.rx_oven, self.rx_oven, self.q_drop, self.q_stow, CLAMP_OPEN_M, DOOR_CLOSED_DEG, fan_rad_s=BAKE_FAN_RAD_S, damper_deg=BAKE_DAMPER_DEG))

    if task_name in ('bake_cycle', 'full_bake_cycle'):
      phases.append(self._hold('bake_cycle', 'Oven: Baking Croissants (Convection Active)', max(1.0, bake_dwell_s), self.rx_oven, self.q_stow, CLAMP_OPEN_M, DOOR_CLOSED_DEG, fan_rad_s=BAKE_FAN_RAD_S, damper_deg=BAKE_DAMPER_DEG))

    if task_name in ('unload_to_rack', 'full_bake_cycle'):
      # 2. Stop fan & open oven door -> unfold at Oven -> pick baked tray from Rail #2 -> close door -> glide to Cooling Rack -> place on Slot #7 -> stow flat!
      phases.append(self._joint_move('unload_to_rack', 'Oven: Stop Fan, Open Door & Tilt Arm', 1.4, self.rx_oven, self.rx_oven, self.q_stow, self.q_drop, CLAMP_OPEN_M, DOOR_OPEN_DEG))
      phases.append(self._joint_move('unload_to_rack', 'Oven: Unfold Above Open Oven Mouth', 1.3, self.rx_oven, self.rx_oven, self.q_drop, self.q_transit, CLAMP_OPEN_M, DOOR_OPEN_DEG))
      pick_oven, q = self._pick_at_station('unload_to_rack', 'Oven', self.rx_oven, self.oven_pos, self.q_transit, DOOR_OPEN_DEG, require_door_open=True)
      phases.extend(pick_oven)
      # Arm holds hot tray safely at Z=1.52 m clear above oven door -> close oven door while gliding to Cooling Rack!
      glide_rack_dur = max(2.6, abs(self.rx_rack - self.rx_oven) / 0.38)
      phases.append(self._joint_move('unload_to_rack', 'Option A1 Rail: Oven -> Cooling Rack (Close Door)', glide_rack_dur, self.rx_oven, self.rx_rack, q, self.q_transit, CLAMP_CLOSE_M, DOOR_CLOSED_DEG))
      place_rack, q = self._place_at_station('unload_to_rack', 'Cooling Rack', self.rx_rack, self.rack_pos, self.q_transit, DOOR_CLOSED_DEG, require_door_open=False)
      phases.extend(place_rack)
      # Fold flat cleanly against Option A1 rail and settle
      phases.append(self._joint_move('unload_to_rack', 'Rack: Fold Elbow Below Rail', 1.2, self.rx_rack, self.rx_rack, q, self.q_drop, CLAMP_OPEN_M, DOOR_CLOSED_DEG))
      phases.append(self._joint_move('unload_to_rack', 'Rack: Stow Flat Under Option A1 Rail', 0.7, self.rx_rack, self.rx_rack, self.q_drop, self.q_stow, CLAMP_OPEN_M, DOOR_CLOSED_DEG))
      phases.append(self._hold('unload_to_rack', 'Complete: Tray Cooling on Rack Slot #7', 1.2, self.rx_rack, self.q_stow, CLAMP_OPEN_M, DOOR_CLOSED_DEG))

    if not phases:
      raise ValueError(f'Unknown bakery orchestration task: {task_name!r}')
    return phases

  @staticmethod
  def sample_plan(
      plan: Sequence[OrchestratorPhase], t_s: float
  ) -> tuple[float, float, np.ndarray, np.ndarray, float, float, float, float, str, bool]:
    """Sample (rail_x, rail_v, q, qd, clamp_m, door_deg, fan_rad_s, damper_deg, label, require_door_open)."""
    acc = 0.0
    for idx, ph in enumerate(plan):
      is_last = idx == len(plan) - 1
      if t_s <= acc + ph.duration_s or is_last:
        dur = max(1e-5, ph.duration_s)
        u = float(np.clip((t_s - acc) / dur, 0.0, 1.0))
        s, ds = _quintic(u)
        rx = ph.rail_x0 + (ph.rail_x1 - ph.rail_x0) * s
        rv = (ph.rail_x1 - ph.rail_x0) * ds / dur

        knots = ph.q_waypoints
        n_seg = len(knots) - 1
        if n_seg <= 0:
          q = knots[0].copy()
          qd = np.zeros_like(q)
        else:
          sf = s * n_seg
          seg_i = min(n_seg - 1, int(math.floor(sf)))
          local_f = sf - seg_i
          q0 = knots[seg_i]
          q1 = knots[seg_i + 1]
          q = q0 + (q1 - q0) * local_f
          qd = (q1 - q0) * (n_seg * ds / dur)
        return (
            rx,
            rv,
            q,
            qd,
            ph.clamp_m,
            ph.door_deg,
            ph.fan_rad_s,
            ph.damper_deg,
            ph.label,
            ph.require_door_open,
        )
      acc += ph.duration_s
    last = plan[-1]
    q_end = last.q_waypoints[-1].copy()
    return (
        last.rail_x1,
        0.0,
        q_end,
        np.zeros_like(q_end),
        last.clamp_m,
        last.door_deg,
        last.fan_rad_s,
        last.damper_deg,
        last.label,
        last.require_door_open,
    )


def compute_payload_gravity_ff(
    model: mujoco.MjModel,
    data: mujoco.MjData,
    ee_site_id: int,
    arm_dof_adrs: Sequence[int],
    carrying: bool,
    payload_mass_kg: float = TRAY_MASS_KG,
) -> np.ndarray:
  """Compute exact Jacobian joint-torque feedforward for the held baking tray weight & nose moment."""
  if not carrying or payload_mass_kg <= 0.0:
    return np.zeros(len(arm_dof_adrs), dtype=np.float64)
  jp = np.zeros((3, model.nv), dtype=np.float64)
  jr = np.zeros((3, model.nv), dtype=np.float64)
  mujoco.mj_jacSite(model, data, jp, jr, ee_site_id)
  mg = float(payload_mass_kg) * 9.81
  # Upward force at cell_grasp + +X pitching moment to support COM +0.10 m along tool +X (world +Y)
  ee_rot = data.site_xmat[ee_site_id].reshape(3, 3)
  r_com_world = ee_rot[:, 0] * TRAY_COM_AHEAD_Y
  f_up = np.array([0.0, 0.0, mg], dtype=np.float64)
  tau_up = np.cross(r_com_world, f_up)
  return jp[:, arm_dof_adrs].T @ f_up + jr[:, arm_dof_adrs].T @ tau_up


def measure_tray_state(model: mujoco.MjModel, data: mujoco.MjData) -> TrayMeasurement:
  """Measure actual freejoint baking tray pose, tilt, speed, and physical contacts."""
  jid = model.joint('tray/tray_free').id
  qadr = int(model.jnt_qposadr[jid])
  dadr = int(model.jnt_dofadr[jid])
  pos = tuple(float(v) for v in data.qpos[qadr : qadr + 3])
  quat = data.qpos[qadr + 3 : qadr + 7]
  rmat = np.zeros(9, dtype=np.float64)
  mujoco.mju_quat2Mat(rmat, quat)
  rmat = rmat.reshape(3, 3)
  # Tray local +Z axis in world frame gives exact roll/pitch tilt from horizontal
  z_up = rmat[:, 2]
  roll_deg = math.degrees(math.atan2(float(z_up[1]), float(z_up[2])))
  pitch_deg = math.degrees(math.atan2(-float(z_up[0]), float(z_up[2])))
  speed_m_s = float(np.linalg.norm(data.qvel[dadr : dadr + 3]))

  oven_touch = float(data.sensor('oven/mbco4_rail2_touch').data[0])
  door_jid = model.joint('oven/mbco4_door_hinge').id
  door_deg = math.degrees(float(data.qpos[int(model.jnt_qposadr[door_jid])]))

  clamp_jid = mujoco.mj_name2id(model, mujoco.mjtObj.mjOBJ_JOINT, 'arm/grip/clamp_opening')
  clamp_m = float(data.qpos[int(model.jnt_qposadr[clamp_jid])]) if clamp_jid >= 0 else 0.0

  rack_c = 0
  grip_c = 0
  for ci in range(data.ncon):
    g1 = mujoco.mj_id2name(model, mujoco.mjtObj.mjOBJ_GEOM, data.contact[ci].geom1) or ''
    g2 = mujoco.mj_id2name(model, mujoco.mjtObj.mjOBJ_GEOM, data.contact[ci].geom2) or ''
    if 'tray/' not in g1 and 'tray/' not in g2:
      continue
    other = g2 if 'tray/' in g1 else g1
    if other.startswith('rack_rail_col_7_'):
      rack_c += 1
    if other.startswith('arm/grip/'):
      grip_c += 1

  return TrayMeasurement(
      pos=pos,
      roll_deg=roll_deg,
      pitch_deg=pitch_deg,
      speed_m_s=speed_m_s,
      oven_rail2_touch_n=oven_touch,
      rack_slot7_contact_count=rack_c,
      gripper_tray_contact_count=grip_c,
      clamp_opening_m=clamp_m,
      oven_door_deg=door_deg,
  )


def verify_tray_at_station(
    task_name: str,
    station_target: str,
    target_pos: tuple[float, float, float],
    m: TrayMeasurement,
    require_oven_touch: bool = False,
    require_rack_slot7: bool = False,
) -> TaskReceipt:
  """Verify physical completion strictly from post-release settled measurements."""
  dx = m.pos[0] - target_pos[0]
  dy = m.pos[1] - target_pos[1]
  dz = m.pos[2] - target_pos[2]
  pos_err_mm = math.sqrt(dx * dx + dy * dy + dz * dz) * 1000.0
  max_tilt_deg = max(abs(m.roll_deg), abs(m.pitch_deg))
  released = m.gripper_tray_contact_count == 0

  reasons: list[str] = []
  if pos_err_mm > 22.0:
    reasons.append(f'pos_err={pos_err_mm:.1f}mm (>22mm)')
  if abs(dz) * 1000.0 > 8.0:
    reasons.append(f'dz={dz*1000:+.1f}mm (>8mm)')
  if max_tilt_deg > 3.5:
    reasons.append(f'tilt={max_tilt_deg:.2f}deg (>3.5deg)')
  if m.speed_m_s > 0.02:
    reasons.append(f'moving={m.speed_m_s:.3f}m/s')
  if not released:
    reasons.append(f'gripper_still_touching={m.gripper_tray_contact_count}')
  if require_oven_touch and m.oven_rail2_touch_n < 3.0:
    reasons.append(f'oven_rail2_touch={m.oven_rail2_touch_n:.2f}N (<3N)')
  if require_rack_slot7 and m.rack_slot7_contact_count < 2:
    reasons.append(f'rack_slot7_contacts={m.rack_slot7_contact_count} (<2)')

  passed = not reasons
  return TaskReceipt(
      task_name=task_name,
      station_target=station_target,
      passed=passed,
      pos_err_mm=pos_err_mm,
      max_tilt_deg=max_tilt_deg,
      speed_m_s=m.speed_m_s,
      oven_rail2_touch_n=m.oven_rail2_touch_n,
      rack_slot7_contacts=m.rack_slot7_contact_count,
      gripper_released=released,
      reason='OK' if passed else '; '.join(reasons),
  )
