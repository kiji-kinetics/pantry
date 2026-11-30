"""`robosim_gauntlet` Task for Option A1 Direct Ceiling Fixed Rail Gantry (7-DOF rail + FR10).

Imports the single-source-of-truth workcell builder from `gantry_workcell/gantry_scene.py`
(`for_gauntlet=True`, Option A1 direct ceiling fixed rail at Z = 2.38 m) so MuJoCo Studio,
the Three.js replay, and `robosim_gauntlet` T0-T4 verification share the exact same
ceiling rail, inverted FR10 arm, overhead spanner gripper, Maruzen MBCO-4ME oven, and
freejoint croissant baking tray geometry and physics.
"""

from __future__ import annotations

import math
import pathlib
import sys
from collections.abc import Callable, Mapping
from typing import Any

import mujoco
import numpy as np

GAUNTLET_DIR = pathlib.Path(__file__).resolve().parent
GANTRY_DIR = GAUNTLET_DIR.parent / 'gantry_workcell'
for _p in (str(GAUNTLET_DIR), str(GANTRY_DIR)):
  if _p not in sys.path:
    sys.path.insert(0, _p)

import gantry_scene as gs  # noqa: E402
import mujoco_device_layer as mdl  # noqa: E402

mdl.install_gauntlet_shims()

from robosim_gauntlet import task as task_lib  # noqa: E402


def _quat_inv(q: np.ndarray) -> np.ndarray:
  return np.array([q[0], -q[1], -q[2], -q[3]], dtype=np.float64)


def _quat_rot(q: np.ndarray, v: np.ndarray) -> np.ndarray:
  r = np.zeros(9, dtype=np.float64)
  mujoco.mju_quat2Mat(r, np.asarray(q, dtype=np.float64))
  return r.reshape(3, 3) @ np.asarray(v, dtype=np.float64)


def _place_tray_on_rail2(sim: Any, p0: Mapping[str, np.ndarray] | None = None) -> None:
  """Positive-control goal setter for `preflight.run`: seats tray cleanly on oven Rail #2."""
  del p0
  mjm, d = sim.mj_model, sim.mj_data
  oven_bid = mjm.body('oven/mbco4_oven').id
  tray_bid = mjm.body('tray/mbco4_tray').id
  mujoco.mj_forward(mjm, d)
  oven_pos = np.asarray(d.xpos[oven_bid], dtype=np.float64)
  oven_quat = np.asarray(d.xquat[oven_bid], dtype=np.float64)
  local_goal = np.array(
      [
          gs.GAUNTLET_OVEN_RAIL2_OFFSET[0],
          gs.GAUNTLET_OVEN_RAIL2_OFFSET[1],
          gs.GAUNTLET_OVEN_RAIL2_OFFSET[2] + 0.001,
      ],
      dtype=np.float64,
  )
  world_goal = oven_pos + _quat_rot(oven_quat, local_goal)
  jadr = int(mjm.jnt_qposadr[mjm.body_jntadr[tray_bid]])
  dadr = int(mjm.jnt_dofadr[mjm.body_jntadr[tray_bid]])
  d.qpos[jadr : jadr + 3] = world_goal
  d.qpos[jadr + 3 : jadr + 7] = oven_quat
  d.qvel[dadr : dadr + 6] = 0.0
  mujoco.mj_forward(mjm, d)


def _reset_gantry_workcell(sim: mdl.MuJoCoSim) -> None:
  """Initialize Option A1 rail + inverted FR10 at home, gripper open, oven door open 108 deg."""
  m, d = sim.mj_model, sim.mj_data

  rail_jid = mujoco.mj_name2id(m, mujoco.mjtObj.mjOBJ_JOINT, 'gantry_rail_slide')
  rail_aid = mujoco.mj_name2id(m, mujoco.mjtObj.mjOBJ_ACTUATOR, 'gantry_rail_act')
  d.qpos[m.jnt_qposadr[rail_jid]] = float(gs.GAUNTLET_HOME_RAIL_X)
  d.ctrl[rail_aid] = float(gs.GAUNTLET_HOME_RAIL_X)

  for idx in range(1, 7):
    jid = mujoco.mj_name2id(m, mujoco.mjtObj.mjOBJ_JOINT, f'arm/fairino-fr10__j{idx}')
    aid = mujoco.mj_name2id(m, mujoco.mjtObj.mjOBJ_ACTUATOR, f'arm_j{idx}_act')
    val = float(gs.GAUNTLET_HOME_ARM_Q[idx - 1])
    d.qpos[m.jnt_qposadr[jid]] = val
    d.ctrl[aid] = val

  gjid = mujoco.mj_name2id(m, mujoco.mjtObj.mjOBJ_JOINT, 'arm/grip/gripper')
  gaid = mujoco.mj_name2id(m, mujoco.mjtObj.mjOBJ_ACTUATOR, 'arm/grip/gripper_act')
  d.qpos[m.jnt_qposadr[gjid]] = gs.GRIPPER_OPEN_M
  d.ctrl[gaid] = gs.GRIPPER_OPEN_M

  door_j = mujoco.mj_name2id(m, mujoco.mjtObj.mjOBJ_JOINT, 'oven/mbco4_door_hinge')
  d.qpos[m.jnt_qposadr[door_j]] = 1.90
  d.qvel[:] = 0.0


def build_gantry_gauntlet_spec(*, pastry_load: bool = True) -> mujoco.MjSpec:
  """Build Option A1 Direct Ceiling Fixed Rail Gantry MjSpec configured for `robosim_gauntlet`."""
  cfg = gs.GantrySceneConfig(
      scene_mode='workcell',
      robot_model='fairino-fr10',
      cobot_finish='anodized_black',
      gantry_finish='white',
      mount_mode='ceiling_rail',
      ceiling_enclosure='direct_ceiling',
      pastry_load=pastry_load,
      for_gauntlet=True,
  )
  return gs.build_gantry_workcell_spec(cfg)


class GantryTrayRail2Task:
  """Option A1 Ceiling Rail + FR10 tray pickup from prep table & MBCO-4ME Rail #2 insertion."""

  name: str = 'gantry_a1_fr10_mbco4_rail2_insert'
  task_id: str = 'gantry_a1_fr10_mbco4_rail2_insert'
  prompt: str = (
      'Traverse the Option A1 direct-ceiling rail, pick up the 400x300 mm croissant baking '
      'tray from the stainless prep table using the inverted FR10 spanner gripper, carry it '
      'cleanly above the open oven door, insert it onto Rail #2 of the Maruzen MBCO-4ME oven, '
      'release it gently, and return home.'
  )
  control_dt_s: float = 0.02
  episode_s: float = 38.0
  horizon_s: float = 38.0
  target_body: str = 'tray/mbco4_tray'
  support_body: str = 'oven/mbco4_oven'
  bystander_bodies: tuple[str, ...] = ('bystander_dish',)
  robot_pattern: str = r'^(gantry_|arm/)'
  pad_pattern: str = r'^arm/grip/jaw_(front|rear)$'
  camera_keys: tuple[str, ...] = ('overhead_cam',)

  def __init__(self, *, camera_hw: tuple[int, int] = (240, 320)):
    self._camera_hw = camera_hw
    self.safety = task_lib.SafetyLimits(
        max_grasp_force_n=35.0,
        max_contact_force_n=60.0,
        max_impact_force_n=300.0,
        max_self_contact_force_n=20.0,
        max_joint_speed=4.0,
        joint_limit_margin=0.02,
        max_command_step_frac=0.25,
        bystander_tol_m=0.02,
        drop_z_tol_m=0.05,
        require_release=True,
        goal_setter=_place_tray_on_rail2,
    )

  def build_device_layer(
      self, mode: str, *, extra_devices: Mapping[str, Any] | None = None
  ) -> tuple[Any, Callable[[], None], Callable[[], None]]:
    if mode != 'sim':
      raise ValueError(f'Only sim mode is supported for offline verification, got {mode!r}.')
    spec = build_gantry_gauntlet_spec(pastry_load=True)
    # 7-DOF chain: j1 = gantry_rail_slide, j2..j7 = FR10 j1..j6, plus gripper
    arm_joints = ['gantry_rail_slide'] + [f'arm/fairino-fr10__j{i}' for i in range(1, 7)]
    arm_acts = ['gantry_rail_act'] + [f'arm_j{i}_act' for i in range(1, 7)]
    dl = mdl.MuJoCoDeviceLayer(
        spec,
        control_dt_s=self.control_dt_s,
        arm_joint_names=arm_joints,
        arm_actuator_names=arm_acts,
        gripper_joint_name='arm/grip/gripper',
        gripper_actuator_name='arm/grip/gripper_act',
        camera_names=('overhead_cam',),
        depth_cameras=('overhead_cam',),
        camera_hw=self._camera_hw,
        extra_devices=extra_devices,
        reset_fn=_reset_gantry_workcell,
    )
    return dl, dl.reset, dl.close

  def deployment_keys(self) -> tuple[frozenset[str], frozenset[str]]:
    meas_keys = frozenset({
        *(f'joint_position/j{i}' for i in range(1, 8)),
        'joint_position/gripper',
        'overhead_cam',
        'overhead_cam_depth',
    })
    cmd_keys = frozenset({
        *(f'goal_position/j{i}' for i in range(1, 8)),
        'goal_position/gripper',
    })
    return meas_keys, cmd_keys

  def success(
      self, poses: Mapping[str, np.ndarray], poses0: Mapping[str, np.ndarray]
  ) -> bool:
    del poses0
    tray_p = np.asarray(poses[self.target_body], dtype=np.float64)
    oven_p = np.asarray(poses[self.support_body], dtype=np.float64)
    rel_world = tray_p[:3] - oven_p[:3]
    local_xyz = _quat_rot(_quat_inv(oven_p[3:7]), rel_world)
    dx = abs(float(local_xyz[0]) - gs.GAUNTLET_OVEN_RAIL2_OFFSET[0])
    dy = abs(float(local_xyz[1]) - gs.GAUNTLET_OVEN_RAIL2_OFFSET[1])
    dz = abs(float(local_xyz[2]) - gs.GAUNTLET_OVEN_RAIL2_OFFSET[2])
    tray_up = _quat_rot(tray_p[3:7], np.array([0.0, 0.0, 1.0]))
    oven_up = _quat_rot(oven_p[3:7], np.array([0.0, 0.0, 1.0]))
    level_cos = float(np.dot(tray_up, oven_up))
    return dx < 0.022 and dy < 0.045 and dz < 0.012 and level_cos > math.cos(math.radians(5.0))


if __name__ == '__main__':
  from robosim_gauntlet import preflight

  task = GantryTrayRail2Task()
  issues = preflight.run(task)
  print('GANTRY A1 PREFLIGHT ISSUES:', issues)
  if issues:
    raise SystemExit(1)
  print('GANTRY A1 PREFLIGHT PASSED WITH ZERO ISSUES!')
