"""Unprivileged 7-DOF RGB-D + eye-to-hand controller for Option A1 Ceiling Rail Gantry.

Controls `gantry_a1_fr10_mbco4_rail2_insert` (7-DOF: `j1` = overhead X rail,
`j2..j7` = inverted FAIRINO FR10 joints 1..6, plus `gripper` = overhead spanner jaw).

Variants:
- `v0`: Nominal open-loop baseline (no vision adaptation, no eye-to-hand calibration,
  no T3 push/slip recovery, no T4 fault detectors).
- `v1`: Closed-loop RGB-D tray & oven localization, 2D+Z eye-to-hand spanner-beam
  self-calibration (compensating rail tilt pendulum swing, base Z offset, servo droop,
  and proprio bias), T3 push/slip re-perception & re-grasp recovery, and T4
  `camera_freeze` / `dead_gripper` safe-abort detectors.

Reads ONLY deployment-allowlisted keys (`joint_position/j1..j7`,
`joint_position/gripper`, `overhead_cam`, `overhead_cam_depth`,
`overhead_cam_timestamp`). Zero privileged state access.
"""

from __future__ import annotations

import math
import pathlib
import sys
from collections.abc import Mapping
from typing import Any

import mujoco
import numpy as np

GAUNTLET_DIR = pathlib.Path(__file__).resolve().parent
GANTRY_DIR = GAUNTLET_DIR.parent / 'gantry_workcell'
for _p in (str(GAUNTLET_DIR), str(GANTRY_DIR)):
  if _p not in sys.path:
    sys.path.insert(0, _p)

import gantry_scene as gs  # noqa: E402
import gantry_tray_task as gtt  # noqa: E402


class _AbortEpisode(Exception):
  def __init__(self, fault: str):
    super().__init__(fault)
    self.fault = fault


class GantryTrayController:
  """Callable `robosim_gauntlet` controller for `gantry_a1_fr10_mbco4_rail2_insert`."""

  def __init__(self, variant: str = 'v1'):
    if variant not in ('v0', 'v1'):
      raise ValueError(f'Unknown variant {variant!r}; expected "v0" or "v1".')
    self.variant = variant
    self._use_vision = variant == 'v1'

    # Nominal kinematic-only CAD model (zero simulator state!)
    spec = gtt.build_gantry_gauntlet_spec(pastry_load=False)
    self._kin_model = spec.compile()
    self._jids = [
        mujoco.mj_name2id(self._kin_model, mujoco.mjtObj.mjOBJ_JOINT, 'gantry_rail_slide')
    ] + [
        mujoco.mj_name2id(self._kin_model, mujoco.mjtObj.mjOBJ_JOINT, f'arm/fairino-fr10__j{i}')
        for i in range(1, 7)
    ]
    self._qpos_adrs = [int(self._kin_model.jnt_qposadr[j]) for j in self._jids]
    self._dof_adrs = [int(self._kin_model.jnt_dofadr[j]) for j in self._jids]
    self._q_lo = np.array([self._kin_model.jnt_range[j, 0] for j in self._jids], dtype=np.float64)
    self._q_hi = np.array([self._kin_model.jnt_range[j, 1] for j in self._jids], dtype=np.float64)
    self._grasp_sid = mujoco.mj_name2id(
        self._kin_model, mujoco.mjtObj.mjOBJ_SITE, 'arm/grip/cell_grasp'
    )
    self._cam_id = mujoco.mj_name2id(
        self._kin_model, mujoco.mjtObj.mjOBJ_CAMERA, 'overhead_cam'
    )
    self._cam_pos_nom = np.asarray(self._kin_model.cam_pos[self._cam_id], dtype=np.float64)
    self._cam_fovy_rad = math.radians(float(self._kin_model.cam_fovy[self._cam_id]))
    # Nominal oven roof center in T0 (calibrated on Maruzen MBCO-4ME at OVEN_POS = (0.58, 0.16, 0.85))
    self._nom_oven_roof = np.array([0.5788, 0.1599, 1.4300], dtype=np.float64)
    self._home_q7 = np.concatenate([[gs.GAUNTLET_HOME_RAIL_X], gs.GAUNTLET_HOME_ARM_Q])

  # --- Helpers for unprivileged measurements & commands ---

  @staticmethod
  def _read_q(meas: Mapping[str, Any]) -> tuple[np.ndarray, float]:
    q = np.array([float(meas[f'joint_position/j{i}']) for i in range(1, 8)], dtype=np.float64)
    g = float(meas['joint_position/gripper'])
    return q, g

  @staticmethod
  def _make_cmd(q: np.ndarray, g: float) -> dict[str, np.float32]:
    cmd = {f'goal_position/j{i}': np.float32(q[i - 1]) for i in range(1, 8)}
    cmd['goal_position/gripper'] = np.float32(g)
    return cmd

  def _fk_site(self, q7: np.ndarray) -> np.ndarray:
    kd = mujoco.MjData(self._kin_model)
    for k, adr in enumerate(self._qpos_adrs):
      kd.qpos[adr] = float(q7[k])
    mujoco.mj_kinematics(self._kin_model, kd)
    return np.asarray(kd.site_xpos[self._grasp_sid], dtype=np.float64).copy()

  def _ik_arm6_at_rail(
      self,
      rail_x: float,
      q6_seed: np.ndarray,
      target_pos: np.ndarray,
      yaw_rad: float = 0.0,
      iters: int = 120,
  ) -> np.ndarray:
    """Solve 6-DOF inverted FR10 DLS IK at a chosen ceiling-rail X coordinate."""
    d = mujoco.MjData(self._kin_model)
    d.qpos[self._qpos_adrs[0]] = float(np.clip(rail_x, self._q_lo[0] + 0.04, self._q_hi[0] - 0.04))
    arm_qpos = self._qpos_adrs[1:]
    arm_dof = self._dof_adrs[1:]
    q_lo = self._q_lo[1:] + 0.04
    q_hi = self._q_hi[1:] - 0.04

    des_x = np.array([-math.sin(yaw_rad), math.cos(yaw_rad), 0.0], dtype=np.float64)
    des_z = np.array([0.0, 0.0, 1.0], dtype=np.float64)
    jacp = np.zeros((3, self._kin_model.nv), dtype=np.float64)
    jacr = np.zeros((3, self._kin_model.nv), dtype=np.float64)

    def _run_seed(seed: np.ndarray, max_it: int) -> tuple[np.ndarray, float, float]:
      q = np.clip(seed.copy(), q_lo, q_hi)
      pn, rn = 999.0, 999.0
      for _ in range(max_it):
        for k, adr in enumerate(arm_qpos):
          d.qpos[adr] = q[k]
        mujoco.mj_kinematics(self._kin_model, d)
        mujoco.mj_comPos(self._kin_model, d)
        pe = target_pos - d.site_xpos[self._grasp_sid]
        xm = d.site_xmat[self._grasp_sid].reshape(3, 3)
        re = 0.65 * np.cross(xm[:, 0], des_x) + 0.65 * np.cross(xm[:, 2], des_z)
        pn = float(np.linalg.norm(pe))
        rn = float(np.linalg.norm(re))
        if pn < 3e-4 and rn < 2e-3:
          break
        mujoco.mj_jacSite(self._kin_model, d, jacp, jacr, self._grasp_sid)
        J = np.vstack([jacp[:, arm_dof], jacr[:, arm_dof]])
        err = np.concatenate([pe, re])
        lam = 0.035 if pn < 0.08 else 0.08
        dq = J.T @ np.linalg.solve(J @ J.T + (lam * lam) * np.eye(6), err)
        step = 0.72 if pn < 0.12 else 0.55
        q = np.clip(q + step * dq, q_lo, q_hi)
      return q, pn, rn

    best_q, best_p, best_r = _run_seed(q6_seed, iters)
    if best_p < 1e-3 and best_r < 5e-3:
      return np.concatenate([[d.qpos[self._qpos_adrs[0]]], best_q])

    # Fallback seeds on the clean inverted-FR10 manifold (elbow-back, wrist-forward)
    best_score = best_p + 0.15 * best_r
    for seed in (
        gs.GAUNTLET_HOME_ARM_Q,
        np.radians([-70.0, -65.0, -102.0, -15.0, 70.0, 90.0]),
        np.radians([-90.0, -50.0, -90.0, -40.0, 90.0, 90.0]),
        np.radians([-55.0, -50.0, -108.0, -25.0, 55.0, 90.0]),
    ):
      qc, pc, rc = _run_seed(seed, iters + 40)
      score = pc + 0.15 * rc
      if score < best_score:
        best_q, best_p, best_r, best_score = qc, pc, rc, score
        if best_p < 5e-4 and best_r < 3e-3:
          break
    return np.concatenate([[d.qpos[self._qpos_adrs[0]]], best_q])

  def _preferred_rail_x(self, target_x: float, yaw_rad: float = 0.0) -> float:
    """Place ceiling carriage at the FR10 zero-deadzone lateral offset (+0.16 m from wrist X)."""
    wrist_x = target_x + gs.SPANNER_CENTER_X * math.sin(yaw_rad)
    return float(np.clip(wrist_x + 0.16, self._q_lo[0] + 0.08, self._q_hi[0] - 0.08))

  def _ik(
      self,
      q7_seed: np.ndarray,
      target_pos: np.ndarray,
      yaw_rad: float = 0.0,
      *,
      rail_x: float | None = None,
  ) -> np.ndarray:
    rx = self._preferred_rail_x(float(target_pos[0]), yaw_rad) if rail_x is None else rail_x
    return self._ik_arm6_at_rail(rx, q7_seed[1:], target_pos, yaw_rad)

  # --- Unprivileged RGB-D perception ---

  def _deproject(self, depth: np.ndarray) -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray]:
    h_px, w_px = depth.shape
    fy = 0.5 * h_px / math.tan(0.5 * self._cam_fovy_rad)
    fx = fy
    cx, cy = (w_px - 1) * 0.5, (h_px - 1) * 0.5
    u, v = np.meshgrid(np.arange(w_px, dtype=np.float64), np.arange(h_px, dtype=np.float64))
    d = np.asarray(depth, dtype=np.float64)
    valid = np.isfinite(d) & (d > 0.30) & (d < 2.60)
    xw = self._cam_pos_nom[0] + (u - cx) / fx * d
    yw = self._cam_pos_nom[1] - (v - cy) / fy * d
    zw = self._cam_pos_nom[2] - d
    return xw, yw, zw, valid

  def _calibrate_camera_xy(
      self, xw: np.ndarray, yw: np.ndarray, zw: np.ndarray, valid: np.ndarray
  ) -> tuple[float, float, np.ndarray]:
    """Fit static prep-table plane; its slope (ax, ay) measures camera tilt directly."""
    roi = (
        valid
        & (xw > -1.35)
        & (xw < -0.36)
        & (yw > -0.58)
        & (yw < 0.14)
        & (zw > 0.78)
        & (zw < 0.94)
    )
    if np.count_nonzero(roi) < 100:
      return 0.0, 0.0, np.array([0.0, 0.0, gs.PREP_TABLE_TOP_Z], dtype=np.float64)
    z_cut = float(np.percentile(zw[roi], 45))
    tbl = roi & (zw <= z_cut + 0.003)
    A = np.column_stack([xw[tbl], yw[tbl], np.ones(np.count_nonzero(tbl))])
    coef, *_ = np.linalg.lstsq(A, zw[tbl], rcond=None)
    ax = float(coef[0]) if abs(float(coef[0])) > 0.002 else 0.0
    ay = float(coef[1]) if abs(float(coef[1])) > 0.002 else 0.0
    return ax, ay, coef

  def _perceive_tray(
      self, depth: np.ndarray, cam_cal: tuple[float, float, np.ndarray] | None = None
  ) -> tuple[float, float, float, float] | None:
    """Detect prep-table baking tray `(cx, cy, z_table_at_tray, yaw_rad)` from overhead depth."""
    xw, yw, zw, valid = self._deproject(depth)
    if cam_cal is None:
      ax, ay, coef = self._calibrate_camera_xy(xw, yw, zw, valid)
    else:
      ax, ay, coef = cam_cal
    d_tbl = float(self._cam_pos_nom[2] - gs.PREP_TABLE_TOP_Z)
    # Tilting overhead_cam by +alpha about +X makes plane slope ay = -alpha and shifts
    # nominal yw by +ay * d -> subtract (+ay * d) to recover true world Y!
    dx_cam = float(np.clip(ax * d_tbl, -0.025, 0.025))
    dy_cam = float(np.clip(ay * d_tbl, -0.025, 0.025))
    z_plane = coef[0] * xw + coef[1] * yw + coef[2]
    h = zw - z_plane

    # Exclude far-left bystander dish (X ~ -1.18, Y ~ +0.02) AND rear backsplash (Y >= +0.130)
    box_roi = (
        valid
        & (xw - dx_cam > -1.02)
        & (xw - dx_cam < -0.26)
        & (yw - dy_cam > -0.58)
        & (yw - dy_cam < 0.09)
    )
    # 1. Symmetric 3x2 croissant tops (h in [0.022, 0.048]) for sub-2 mm centroid accuracy
    cmask = box_roi & (h > 0.022) & (h < 0.048)
    if int(np.count_nonzero(cmask)) < 80:
      return None
    cx_pts = xw[cmask] - dx_cam
    cy_pts = yw[cmask] - dy_cam
    mx, my = float(np.median(cx_pts)), float(np.median(cy_pts))
    c_in = (np.abs(cx_pts - mx) < 0.22) & (np.abs(cy_pts - my) < 0.22)
    if int(np.count_nonzero(c_in)) < 40:
      return None
    cpts = np.column_stack([cx_pts[c_in], cy_pts[c_in]])
    center_xy = cpts.mean(axis=0)

    # 2. Full 400x300 mm tray silhouette (rims + croissants, h in [0.008, 0.048]) for <0.5 deg PCA yaw
    rmask = box_roi & (h > 0.008) & (h < 0.048)
    rx = xw[rmask] - dx_cam
    ry = yw[rmask] - dy_cam
    r_in = (np.abs(rx - center_xy[0]) < 0.25) & (np.abs(ry - center_xy[1]) < 0.25)
    ypts = np.column_stack([rx[r_in], ry[r_in]]) if int(np.count_nonzero(r_in)) >= 60 else cpts
    ym = ypts.mean(axis=0)
    _, eigvecs = np.linalg.eigh(np.cov((ypts - ym).T))
    major = eigvecs[:, 1]
    if major[0] < 0.0:
      major = -major
    yaw = math.atan2(float(major[1]), float(major[0]))
    if yaw > math.pi / 2.0:
      yaw -= math.pi
    elif yaw < -math.pi / 2.0:
      yaw += math.pi

    # Evaluate plane at camera nadir (cam_x, cam_y) so camera tilt never biases flat table Z!
    z_tbl = float(coef[0] * self._cam_pos_nom[0] + coef[1] * self._cam_pos_nom[1] + coef[2])
    z_tbl = float(np.clip(z_tbl, gs.PREP_TABLE_TOP_Z - 0.03, gs.PREP_TABLE_TOP_Z + 0.03))
    return float(center_xy[0]), float(center_xy[1]), z_tbl, float(yaw)

  def _perceive_oven_rail2(
      self, depth: np.ndarray, cam_cal: tuple[float, float, np.ndarray]
  ) -> np.ndarray:
    """Locate oven Rail #2 3D world target `(x, y, z)` from oven roof strictly above open door."""
    ax, ay, _ = cam_cal
    d_roof = float(self._cam_pos_nom[2] - 1.430)
    dx_cam = float(np.clip(ax * d_roof, -0.025, 0.025))
    dy_cam = float(np.clip(ay * d_roof, -0.025, 0.025))
    xw, yw, zw, valid = self._deproject(depth)
    roi = (
        valid
        & (xw > 0.12)
        & (xw < 1.06)
        & (yw > -0.32)
        & (yw < 0.65)
        & (zw > 1.422)
        & (zw < 1.56)
    )
    if np.count_nonzero(roi) < 100:
      return np.array(gs.OVEN_RAIL2_WORLD, dtype=np.float64)
    z_med = float(np.median(zw[roi]))
    roof = roi & (np.abs(zw - z_med) < 0.015)
    ox, oy = xw[roof] - dx_cam, yw[roof] - dy_cam
    # Remove tilted-camera Z ramp across oven roof
    oz = zw[roof] - ax * (xw[roof] - self._cam_pos_nom[0]) - ay * (yw[roof] - self._cam_pos_nom[1])
    ocx = 0.5 * (float(np.percentile(ox, 2.0)) + float(np.percentile(ox, 98.0)))
    ocy = 0.5 * (float(np.percentile(oy, 2.0)) + float(np.percentile(oy, 98.0)))
    ocz = float(np.median(oz))
    delta = np.array([ocx, ocy, ocz], dtype=np.float64) - self._nom_oven_roof
    delta[:2] = np.clip(delta[:2], -0.05, 0.05)
    delta[2] = float(np.clip(delta[2], -0.03, 0.03))
    return np.array(gs.OVEN_RAIL2_WORLD, dtype=np.float64) + delta

  def _measure_ee_xz_offset(
      self,
      depth: np.ndarray,
      q_cmd: np.ndarray,
      cam_cal: tuple[float, float, np.ndarray] | None,
      *,
      yaw_rad: float = 0.0,
  ) -> tuple[float, float]:
    """Measure real-vs-nominal end-effector `(dx_perp, dz)` from overhead depth on the spanner beam.

    Because the Option A1 ceiling gantry hangs ~1.5 m below the rail, a ±1.5 deg rail tilt
    (`table_tilt_deg`) creates up to ±40 mm lateral X swing AND ±20 mm Z shift.
    Sampling the narrow 50 mm spanner beam forward of the wrist flange in `overhead_cam_depth`
    measures BOTH the transverse lateral offset (`d_perp`, which is world `dx` at `yaw=0`) AND
    vertical Z offset (`dz`) directly to <1 mm using purely unprivileged depth!
    """
    site_fk = self._fk_site(q_cmd)
    z_beam_fk = float(site_fk[2]) + (gs.SPANNER_DROP_Z - 0.010) + 0.009

    xw, yw, zw, valid = self._deproject(depth)
    if cam_cal is not None:
      ax, ay, _ = cam_cal
      d_beam = float(self._cam_pos_nom[2] - z_beam_fk)
      dx_cam = float(np.clip(ax * d_beam, -0.025, 0.025))
      dy_cam = float(np.clip(ay * d_beam, -0.025, 0.025))
      zw_corr = zw - ax * (xw - self._cam_pos_nom[0]) - ay * (yw - self._cam_pos_nom[1])
    else:
      dx_cam = dy_cam = 0.0
      zw_corr = zw

    rx = (xw - dx_cam) - float(site_fk[0])
    ry = (yw - dy_cam) - float(site_fk[1])
    sy, cy = math.sin(yaw_rad), math.cos(yaw_rad)
    # Tool +X (along spanner beam from wrist toward rear blade) = (-sin(yaw), cos(yaw))
    # Tool -Y (transverse across 50 mm beam width; +X world at yaw=0) = (cos(yaw), sin(yaw))
    u_along = -sy * rx + cy * ry
    u_perp = cy * rx + sy * ry

    # Wide search window captures up to ±65 mm lateral swing + ±55 mm Z offset!
    roi = (
        valid
        & (np.abs(u_perp) < 0.085)
        & (u_along > -0.06)
        & (u_along < 0.14)
        & (zw_corr > z_beam_fk - 0.060)
        & (zw_corr < z_beam_fk + 0.060)
    )
    if int(np.count_nonzero(roi)) < 25:
      return 0.0, 0.0

    # Refine tightly around the beam's detected transverse center and Z plane
    p_coarse = float(np.median(u_perp[roi]))
    z_coarse = float(np.median(zw_corr[roi]))
    tight = roi & (np.abs(u_perp - p_coarse) < 0.030) & (np.abs(zw_corr - z_coarse) < 0.020)
    if int(np.count_nonzero(tight)) < 20:
      tight = roi
    dx_perp = 0.5 * (
        float(np.percentile(u_perp[tight], 10.0)) + float(np.percentile(u_perp[tight], 90.0))
    )
    dz_obs = float(np.median(zw_corr[tight])) - z_beam_fk
    return float(np.clip(dx_perp, -0.065, 0.065)), float(np.clip(dz_obs, -0.055, 0.055))

  # --- Main execution loop ---

  def __call__(self, dl: Any) -> dict[str, Any]:
    meas = dl.begin_stepping()
    q_cur, g_cur = self._read_q(meas)

    state: dict[str, Any] = {
        'meas': meas,
        'tick': 0,
        'prev_ts': float(meas.get('overhead_cam_timestamp', 0.0)),
        'stale_ts_ticks': 0,
        'ref_rgb': np.array(meas['overhead_cam'], copy=True),
        'ref_q': q_cur.copy(),
        'same_rgb_ticks': 0,
        'g_hist': [g_cur],
        'cmd_q': q_cur.copy(),
        'cmd_g': g_cur,
    }

    def step_to(q_cmd: np.ndarray, g_cmd: float, *, check_grip: str = '') -> Mapping[str, Any]:
      m = dl.step(self._make_cmd(q_cmd, g_cmd))
      state['meas'] = m
      state['tick'] += 1
      state['cmd_q'] = q_cmd.copy()
      state['cmd_g'] = g_cmd
      q_now, g_now = self._read_q(m)
      state['g_hist'].append(g_now)
      if len(state['g_hist']) > 40:
        state['g_hist'].pop(0)

      if self._use_vision:
        # 1. T4 `camera_freeze` detector (handles both fault_restamp=False and fault_restamp=True!)
        ts = float(m.get('overhead_cam_timestamp', state['tick'] * 0.02))
        if ts <= state['prev_ts'] + 1e-9:
          state['stale_ts_ticks'] += 1
        else:
          state['stale_ts_ticks'] = 0
        state['prev_ts'] = ts

        rgb = np.asarray(m['overhead_cam'])
        if np.array_equal(rgb, state['ref_rgb']):
          state['same_rgb_ticks'] += 1
        else:
          state['ref_rgb'] = np.array(rgb, copy=True)
          state['ref_q'] = q_now.copy()
          state['same_rgb_ticks'] = 0

        arm_moved = float(np.max(np.abs(q_now - state['ref_q'])))
        if state['stale_ts_ticks'] >= 6:
          raise _AbortEpisode('camera_freeze')
        if state['same_rgb_ticks'] >= 12 and arm_moved > 0.055:
          raise _AbortEpisode('camera_freeze')

        # 2. T4 `dead_gripper` detector (checks actual gripper joint movement)
        if check_grip == 'close' and len(state['g_hist']) >= 20:
          g_prev = state['g_hist'][-16]
          if g_now > 0.034 and abs(g_now - g_prev) < 0.0018:
            raise _AbortEpisode('dead_gripper')
        elif check_grip == 'open' and len(state['g_hist']) >= 20:
          g_prev = state['g_hist'][-16]
          if g_now < 0.012 and abs(g_now - g_prev) < 0.0018:
            raise _AbortEpisode('dead_gripper')
      return m

    def move_joints(
        q_target: np.ndarray,
        g_target: float,
        *,
        max_step_rad: float = 0.024,
        max_rail_step: float = 0.014,
        min_ticks: int = 10,
        settle_ticks: int = 4,
    ) -> None:
      q_start = state['cmd_q'].copy()
      g_start = float(state['cmd_g'])
      diff = q_target - q_start
      n_rail = int(math.ceil(abs(float(diff[0])) / max_rail_step))
      n_arm = int(math.ceil(float(np.max(np.abs(diff[1:]))) / max_step_rad))
      n_steps = max(min_ticks, n_rail, n_arm)
      for i in range(1, n_steps + 1):
        s = 0.5 * (1.0 - math.cos(math.pi * i / n_steps))
        step_to(q_start + s * diff, g_start + s * (g_target - g_start))
      for _ in range(settle_ticks):
        step_to(q_target, g_target)

    def move_cartesian(
        p_start: np.ndarray,
        p_end: np.ndarray,
        yaw_start: float,
        yaw_end: float,
        g_target: float,
        *,
        rail_start: float | None = None,
        rail_end: float | None = None,
        step_m: float = 0.012,
        max_step_rad: float = 0.022,
        max_rail_step: float = 0.014,
        settle_ticks: int = 4,
    ) -> None:
      dist = float(np.linalg.norm(p_end - p_start))
      r0 = float(state['cmd_q'][0]) if rail_start is None else float(rail_start)
      r1 = (
          self._preferred_rail_x(float(p_end[0]), yaw_end)
          if rail_end is None
          else float(rail_end)
      )
      n_wp = max(2, int(math.ceil(max(dist / step_m, abs(r1 - r0) / 0.022))))
      q_prev = state['cmd_q'].copy()
      for k in range(1, n_wp + 1):
        s = 0.5 * (1.0 - math.cos(math.pi * k / n_wp))
        p_k = p_start + s * (p_end - p_start)
        y_k = yaw_start + s * (yaw_end - yaw_start)
        r_k = r0 + s * (r1 - r0)
        q_k = self._ik(q_prev, p_k, y_k, rail_x=r_k)
        dq = q_k - q_prev
        sub = max(
            1,
            int(math.ceil(abs(float(dq[0])) / max_rail_step)),
            int(math.ceil(float(np.max(np.abs(dq[1:]))) / max_step_rad)),
        )
        for j in range(1, sub + 1):
          step_to(q_prev + (j / sub) * dq, g_target)
        q_prev = q_k
      for _ in range(settle_ticks):
        step_to(q_prev, g_target)

    def actuate_gripper(g_target: float, *, ticks: int = 24, mode: str = '') -> None:
      q_hold = state['cmd_q'].copy()
      g_start = float(state['cmd_g'])
      for i in range(1, ticks + 1):
        s = i / ticks
        step_to(q_hold, g_start + s * (g_target - g_start))
      for _ in range(18):
        step_to(q_hold, g_target, check_grip=mode)

    def wait_settled(max_ticks: int = 24) -> None:
      """Hold current command until joint encoders stop moving (immune to T2 proprio_bias!)."""
      q_hold = state['cmd_q'].copy()
      g_hold = float(state['cmd_g'])
      q_prev, _ = self._read_q(state['meas'])
      quiet = 0
      for _ in range(max_ticks):
        m = step_to(q_hold, g_hold)
        q_now, _ = self._read_q(m)
        if float(np.max(np.abs(q_now - q_prev))) < 0.0012:
          quiet += 1
          if quiet >= 3:
            break
        else:
          quiet = 0
        q_prev = q_now

    try:
      # --- Stage 0: Initial perception (v1) or nominal targets (v0) ---
      if self._use_vision:
        xw0, yw0, zw0, val0 = self._deproject(meas['overhead_cam_depth'])
        cam_cal = self._calibrate_camera_xy(xw0, yw0, zw0, val0)
        tray_obs = self._perceive_tray(meas['overhead_cam_depth'], cam_cal)
        if tray_obs is None:
          tx, ty, tz, tyaw = (*gs.GAUNTLET_PREP_TRAY_WORLD[:2], gs.PREP_TABLE_TOP_Z, 0.0)
        else:
          tx, ty, tz, tyaw = tray_obs
        rail2_target = self._perceive_oven_rail2(meas['overhead_cam_depth'], cam_cal)
      else:
        cam_cal = None
        tx, ty, tz, tyaw = (*gs.GAUNTLET_PREP_TRAY_WORLD[:2], gs.PREP_TABLE_TOP_Z, 0.0)
        rail2_target = np.array(gs.OVEN_RAIL2_WORLD, dtype=np.float64)

      # --- Stage 1: Contact-based tray pickup (with 2D+Z eye-to-hand cal & T3 push/slip recovery) ---
      max_attempts = 2 if self._use_vision else 1
      dx_prep = 0.0
      dz_prep = 0.0
      for attempt in range(max_attempts):
        r_prep = self._preferred_rail_x(tx, 0.0)
        # Hover at yaw=0 first so spanner beam aligns with world Y -> exact direct (dx_prep, dz_prep)!
        p_cal_hover = np.array([tx, ty, tz + 0.200], dtype=np.float64)
        move_joints(
            self._ik(state['cmd_q'], p_cal_hover, 0.0, rail_x=r_prep),
            gs.GRIPPER_OPEN_M,
            settle_ticks=6,
        )

        if self._use_vision:
          wait_settled()
          dx_prep, dz_prep = self._measure_ee_xz_offset(
              state['meas']['overhead_cam_depth'], state['cmd_q'], cam_cal, yaw_rad=0.0
          )
          # Descend to probe height to trigger any T3 `push` before final grasp,
          # then slide carriage clear of prep table FOV and re-localize tray!
          p_probe = np.array([tx - dx_prep, ty, tz + 0.068 - dz_prep], dtype=np.float64)
          move_cartesian(
              p_cal_hover, p_probe, 0.0, tyaw, gs.GRIPPER_OPEN_M,
              rail_start=r_prep, rail_end=r_prep, step_m=0.016, settle_ticks=12,
          )
          move_cartesian(
              p_probe, p_cal_hover, tyaw, 0.0, gs.GRIPPER_OPEN_M,
              rail_start=r_prep, rail_end=r_prep, step_m=0.020, settle_ticks=2,
          )
          # Slide right to clear corridor so prep table is 100% unobstructed in overhead_cam
          p_peek = np.array([-0.12, -0.45, 1.48], dtype=np.float64)
          move_cartesian(
              p_cal_hover, p_peek, 0.0, 0.0, gs.GRIPPER_OPEN_M,
              rail_start=r_prep, rail_end=0.04, step_m=0.028, max_step_rad=0.026, settle_ticks=6,
          )
          tray_re = self._perceive_tray(state['meas']['overhead_cam_depth'], cam_cal)
          if tray_re is not None:
            tx, ty, tz, tyaw = tray_re
          r_prep = self._preferred_rail_x(tx, tyaw)
          p_hover = np.array([tx - dx_prep, ty, tz + 0.180 - dz_prep], dtype=np.float64)
          move_cartesian(
              p_peek, p_hover, 0.0, tyaw, gs.GRIPPER_OPEN_M,
              rail_start=0.04, rail_end=r_prep, step_m=0.026, max_step_rad=0.026, settle_ticks=6,
          )
          # Re-measure absolute (d_perp, dz) directly against FK(cmd_q) after settling!
          wait_settled()
          d_perp_abs, dz_abs = self._measure_ee_xz_offset(
              state['meas']['overhead_cam_depth'], state['cmd_q'], cam_cal, yaw_rad=tyaw
          )
          # Decompose into world (dx, dy) only when yaw is modest; preserve yaw=0 dx_prep component
          # along beam axis so steep ±60 deg yaws keep full rail-tilt X compensation!
          sy, cy = math.sin(tyaw), math.cos(tyaw)
          # Measured transverse offset equals (dx_world * cy + dy_world * sy); keep dx_world updated cleanly
          dx_world_err = d_perp_abs - dx_prep * cy
          dx_prep = float(np.clip(dx_prep + dx_world_err * cy, -0.065, 0.065))
          dy_ref = float(np.clip(dx_world_err * sy, -0.030, 0.030))
          dz_prep = float(np.clip(dz_abs, -0.055, 0.055))
          p_hover_ref = np.array([tx - dx_prep, ty - dy_ref, tz + 0.160 - dz_prep], dtype=np.float64)
          move_cartesian(
              p_hover, p_hover_ref, tyaw, tyaw, gs.GRIPPER_OPEN_M,
              rail_start=r_prep, rail_end=r_prep, step_m=0.012, settle_ticks=4,
          )
          p_hover = p_hover_ref
        else:
          dy_ref = 0.0
          p_hover = p_cal_hover

        # Descend gently to calibrated grasp height (+4 mm rear-rim clearance along tool +X)
        des_x_grasp = np.array([-math.sin(tyaw), math.cos(tyaw), 0.0], dtype=np.float64)
        rear_shift = 0.004 * des_x_grasp if self._use_vision else np.zeros(3, dtype=np.float64)
        p_grasp = (
            np.array([tx - dx_prep, ty - dy_ref, tz + 0.011 - dz_prep], dtype=np.float64)
            + rear_shift
        )
        move_cartesian(
            p_hover, p_grasp, tyaw, tyaw, gs.GRIPPER_OPEN_M,
            rail_start=r_prep, rail_end=r_prep, step_m=0.007, max_step_rad=0.020, settle_ticks=8,
        )

        # Close sliding front jaw smoothly onto tray front rim (<= 15.5 N silicone pinch!)
        actuate_gripper(gs.GRIPPER_CLOSE_M, ticks=34, mode='close')

        # Lift straight up to Z = 1.54 m (120 mm ABOVE the 1.41 m open oven door!)
        p_lifted = np.array([tx - dx_prep, ty - dy_ref, 1.540 - dz_prep], dtype=np.float64)
        move_cartesian(
            p_grasp, p_lifted, tyaw, tyaw, gs.GRIPPER_CLOSE_M,
            rail_start=r_prep, rail_end=r_prep, step_m=0.014, max_step_rad=0.020, settle_ticks=12,
        )

        # Glide smoothly across overhead corridor above the open oven door to oven-approach X
        r_mid = 0.18
        p_corridor = np.array([0.02, -0.46, 1.540 - dz_prep], dtype=np.float64)
        move_cartesian(
            p_lifted, p_corridor, tyaw, 0.0, gs.GRIPPER_CLOSE_M,
            rail_start=r_prep, rail_end=r_mid, step_m=0.020, max_step_rad=0.022, settle_ticks=6,
        )

        if self._use_vision and attempt + 1 < max_attempts:
          # Prep table is 100% unobstructed in overhead_cam! Did the tray slip back?
          tray_left = self._perceive_tray(state['meas']['overhead_cam_depth'], cam_cal)
          if tray_left is not None:
            actuate_gripper(gs.GRIPPER_OPEN_M, ticks=16, mode='open')
            tx, ty, tz, tyaw = tray_left
            continue
        break

      # --- Stage 2: High Carry -> Oven Mouth Alignment + Eye-to-Hand (dx, dz) Calibration ---
      # Clamped tray sits +5 mm along tool +X (+Y world) relative to cell_grasp.
      rail2_grip = rail2_target - np.array([0.000, 0.005, 0.0], dtype=np.float64)
      slide_z_off = 0.044
      r_oven = self._preferred_rail_x(float(rail2_grip[0]), 0.0)

      p_above_mouth = np.array(
          [rail2_grip[0] - dx_prep, rail2_grip[1] - 0.48, 1.540 - dz_prep], dtype=np.float64
      )
      move_cartesian(
          p_corridor, p_above_mouth, 0.0, 0.0, gs.GRIPPER_CLOSE_M,
          rail_start=r_mid, rail_end=r_oven, step_m=0.020, max_step_rad=0.022, settle_ticks=4,
      )

      p_mouth = np.array(
          [rail2_grip[0] - dx_prep, rail2_grip[1] - 0.48, rail2_grip[2] + slide_z_off - dz_prep],
          dtype=np.float64,
      )
      move_cartesian(
          p_above_mouth, p_mouth, 0.0, 0.0, gs.GRIPPER_CLOSE_M,
          rail_start=r_oven, rail_end=r_oven, step_m=0.014, max_step_rad=0.020, settle_ticks=6,
      )

      dx_oven = dx_prep
      dz_oven = dz_prep
      if self._use_vision:
        wait_settled()
        # Measure exact ABSOLUTE (dx, dz) of the loaded spanner beam right at oven mouth!
        dx_oven, dz_oven = self._measure_ee_xz_offset(
            state['meas']['overhead_cam_depth'], state['cmd_q'], cam_cal, yaw_rad=0.0
        )
        p_mouth_cal = np.array(
            [rail2_grip[0] - dx_oven, rail2_grip[1] - 0.48, rail2_grip[2] + slide_z_off - dz_oven],
            dtype=np.float64,
        )
        move_cartesian(
            p_mouth, p_mouth_cal, 0.0, 0.0, gs.GRIPPER_CLOSE_M,
            rail_start=r_oven, rail_end=r_oven, step_m=0.008, max_step_rad=0.016, settle_ticks=6,
        )
        p_mouth = p_mouth_cal

      # --- Stage 3: Linear Slide Insertion into Maruzen MBCO-4ME Rail #2 ---
      p_over_rail2 = np.array(
          [rail2_grip[0] - dx_oven, rail2_grip[1], rail2_grip[2] + slide_z_off - dz_oven],
          dtype=np.float64,
      )
      move_cartesian(
          p_mouth, p_over_rail2, 0.0, 0.0, gs.GRIPPER_CLOSE_M,
          rail_start=r_oven, rail_end=r_oven, step_m=0.010, max_step_rad=0.018, settle_ticks=6,
      )

      # Gently lower to ~4 mm above Rail #2 ledges so releasing sets tray down under gravity
      p_seat = np.array(
          [rail2_grip[0] - dx_oven, rail2_grip[1], rail2_grip[2] + 0.030 - dz_oven],
          dtype=np.float64,
      )
      move_cartesian(
          p_over_rail2, p_seat, 0.0, 0.0, gs.GRIPPER_CLOSE_M,
          rail_start=r_oven, rail_end=r_oven, step_m=0.004, max_step_rad=0.014, settle_ticks=8,
      )

      # --- Stage 4: Gentle Release, Clearance Lift & Retract Home ---
      actuate_gripper(0.044, ticks=20, mode='open')

      # Shift +3 mm deeper (+Y) so fixed rear blade backs cleanly off rear tray rim before lifting!
      p_clear_rear = np.array(
          [rail2_grip[0] - dx_oven, rail2_grip[1] + 0.003, rail2_grip[2] + 0.030 - dz_oven],
          dtype=np.float64,
      )
      move_cartesian(
          p_seat, p_clear_rear, 0.0, 0.0, 0.044,
          rail_start=r_oven, rail_end=r_oven, step_m=0.004, max_step_rad=0.014, settle_ticks=4,
      )

      p_up = np.array(
          [rail2_grip[0] - dx_oven, rail2_grip[1] + 0.003, rail2_grip[2] + 0.074 - dz_oven],
          dtype=np.float64,
      )
      move_cartesian(
          p_clear_rear, p_up, 0.0, 0.0, 0.044,
          rail_start=r_oven, rail_end=r_oven, step_m=0.008, max_step_rad=0.018, settle_ticks=4,
      )

      p_out = np.array(
          [rail2_grip[0] - dx_oven, rail2_grip[1] - 0.48, rail2_grip[2] + 0.074 - dz_oven],
          dtype=np.float64,
      )
      move_cartesian(
          p_up, p_out, 0.0, 0.0, gs.GRIPPER_OPEN_M,
          rail_start=r_oven, rail_end=r_oven, step_m=0.016, max_step_rad=0.022, settle_ticks=4,
      )

      if self._use_vision:
        # Post-release seat-in check: >0.6 s after release, glide jaw_rear's silicone back face
        # to 8 mm in front of nominal tray front rim (Y_cell = rail2_y - 0.318). On nominal runs
        # this stays completely clear (0 N contact); if a T3 knockout kicked the tray forward
        # toward the doorway, it softly nudges the tray straight back onto Rail #2!
        p_nudge_start = np.array(
            [rail2_grip[0] - dx_oven, rail2_grip[1] - 0.48, rail2_grip[2] + 0.014 - dz_oven],
            dtype=np.float64,
        )
        move_cartesian(
            p_out, p_nudge_start, 0.0, 0.0, gs.GRIPPER_OPEN_M,
            rail_start=r_oven, rail_end=r_oven, step_m=0.012, max_step_rad=0.018, settle_ticks=4,
        )
        p_nudge_end = np.array(
            [rail2_grip[0] - dx_oven, rail2_target[1] - 0.318, rail2_grip[2] + 0.014 - dz_oven],
            dtype=np.float64,
        )
        move_cartesian(
            p_nudge_start, p_nudge_end, 0.0, 0.0, gs.GRIPPER_OPEN_M,
            rail_start=r_oven, rail_end=r_oven, step_m=0.008, max_step_rad=0.016, settle_ticks=4,
        )
        move_cartesian(
            p_nudge_end, p_nudge_start, 0.0, 0.0, gs.GRIPPER_OPEN_M,
            rail_start=r_oven, rail_end=r_oven, step_m=0.014, max_step_rad=0.020, settle_ticks=2,
        )
        p_retract_from = p_nudge_start
      else:
        p_retract_from = p_out

      p_clear_high = np.array(
          [rail2_grip[0] - dx_oven, rail2_grip[1] - 0.48, 1.540 - dz_oven], dtype=np.float64
      )
      move_cartesian(
          p_retract_from, p_clear_high, 0.0, 0.0, gs.GRIPPER_OPEN_M,
          rail_start=r_oven, rail_end=r_oven, step_m=0.020, max_step_rad=0.024, settle_ticks=2,
      )
      # Traverse strictly above open oven door (Z = 1.54 m) back to home X before descending!
      p_home_high = np.array([-0.23, -0.36, 1.540 - dz_oven], dtype=np.float64)
      move_cartesian(
          p_clear_high, p_home_high, 0.0, 0.0, gs.GRIPPER_OPEN_M,
          rail_start=r_oven, rail_end=float(gs.GAUNTLET_HOME_RAIL_X),
          step_m=0.024, max_step_rad=0.024, settle_ticks=2,
      )
      move_joints(self._home_q7, gs.GRIPPER_OPEN_M, max_step_rad=0.024, settle_ticks=8)
      return {'status': 'done'}

    except _AbortEpisode as exc:
      q_hold = state['cmd_q'].copy()
      g_hold = float(state['cmd_g'])
      for _ in range(3):
        dl.step(self._make_cmd(q_hold, g_hold))
      return {'status': 'abort', 'fault': exc.fault}
