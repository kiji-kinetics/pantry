"""Headless physics verification for the Option A1/A2 ceiling gantry & Plan 24 orchestrator.

Verifies:
1. Option A1 (`direct_ceiling`) and Option A2 (`rear_cframe`) 3-Finish Lineup
   motions and all 4 cobot models in single-arm mode compile and step with zero
   unexpected arm contacts and zero NaNs.
2. End-to-end Plan 24 `SimPlugin` tray tasks (`load_oven`, `unload_to_rack`,
   `full_bake_cycle`) execute with real freejoint tray physics, zero unexpected
   arm contacts, and verified post-release settled receipts.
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
import numpy as np
import sim_plugin as sp


class _DummyHandle:
  def __init__(self) -> None:
    self.telemetry = None

  def send_to_viewer(self, msg) -> None:
    self.telemetry = msg

  def load_model(self, _spec) -> None:
    pass


def _make_plugin() -> sp.SimPlugin:
  p = sp.SimPlugin()
  p._handle = _DummyHandle()
  return p


def _step_and_check_clean(p: sp.SimPlugin, duration_s: float) -> tuple[int, bool]:
  spec = p.build_spec()
  model = spec.compile()
  data = mujoco.MjData(model)
  p.on_post_model(messages.PostModelEvent(model=model, data=data))
  max_bad = 0
  steps = int(round(duration_s / model.opt.timestep))
  for _ in range(steps):
    p.on_pre_step(messages.PreStepEvent(model=model, data=data))
    mujoco.mj_step(model, data)
    p.on_post_step(messages.PostStepEvent(model=model, data=data))
    if not np.all(np.isfinite(data.qpos)) or not np.all(np.isfinite(data.qvel)):
      return max_bad, False
    bad = sp._count_arm_contacts(model, data)
    if bad > max_bad:
      max_bad = bad
  return max_bad, True


def verify_gantry_configurations() -> list[str]:
  failures: list[str] = []
  for enc in ('direct_ceiling', 'rear_cframe'):
    for motion in ('staggered', 'all_stowed', 'all_deployed', 'cycle_stow'):
      p = _make_plugin()
      p.scene_mode = 'finish_lineup'
      p.robot_model = 'mixed_fleet'
      p.ceiling_enclosure = enc
      p.lineup_motion = motion
      bad, finite = _step_and_check_clean(p, 0.4)
      tag = f'lineup[{enc}/{motion}]'
      if not finite or bad > 0:
        failures.append(f'{tag}: finite={finite}, bad_contacts={bad}')
      else:
        print(f'PASS {tag}: bad_contacts=0')

    for slug in ('fairino-fr10', 'universal-robots-ur5e', 'fanuc-crx10ial', 'dobot-cr10'):
      p = _make_plugin()
      p.scene_mode = 'workcell'
      p.robot_model = slug
      p.ceiling_enclosure = enc
      p.robot_mode = 'auto_demo'
      bad, finite = _step_and_check_clean(p, 0.4)
      tag = f'workcell[{enc}/{slug}]'
      if not finite or bad > 0:
        failures.append(f'{tag}: finite={finite}, bad_contacts={bad}')
      else:
        print(f'PASS {tag}: bad_contacts=0')
  return failures


def verify_orchestrator_task(task: str) -> list[str]:
  p = _make_plugin()
  p.scene_mode = 'workcell'
  p.robot_model = 'fairino-fr10'
  p.ceiling_enclosure = 'direct_ceiling'
  p.robot_mode = 'bakery_orchestrator'
  spec = p.build_spec()
  model = spec.compile()
  data = mujoco.MjData(model)
  p.on_post_model(messages.PostModelEvent(model=model, data=data))
  p.on_run_bakery_task(user_messages.RunBakeryTaskEvent(task=task, loop=False))

  # Run full task plus 1.0 s post-release settle margin.
  total_steps = int(round((p._orch_total_s + 1.0) / model.opt.timestep))
  max_bad = 0
  for _ in range(total_steps):
    p.on_pre_step(messages.PreStepEvent(model=model, data=data))
    mujoco.mj_step(model, data)
    p.on_post_step(messages.PostStepEvent(model=model, data=data))
    if not np.all(np.isfinite(data.qpos)) or not np.all(np.isfinite(data.qvel)):
      return [f'orch[{task}]: non-finite state detected']
    bad = sp._count_arm_contacts(model, data)
    if bad > max_bad:
      max_bad = bad

  failures: list[str] = []
  if max_bad > 0:
    failures.append(f'orch[{task}]: max_bad_contacts={max_bad}')
  if 'PASS' not in p._last_receipt_summary:
    failures.append(f'orch[{task}]: missing PASS receipt ({p._last_receipt_summary})')
  if task in ('load_oven', 'full_bake_cycle') and not p._orch_oven_verified:
    failures.append(f'orch[{task}]: oven verification did not pass')
  if task in ('unload_to_rack', 'full_bake_cycle') and not p._orch_rack_verified:
    failures.append(f'orch[{task}]: cooling rack verification did not pass')

  if not failures:
    print(f'PASS orch[{task}]: bad_contacts=0 | {p._last_receipt_summary}')
  return failures


def main() -> int:
  failures = verify_gantry_configurations()
  for task in ('load_oven', 'unload_to_rack', 'full_bake_cycle'):
    failures.extend(verify_orchestrator_task(task))
  if failures:
    print('FAILURES:')
    for f in failures:
      print(' -', f)
    return 1
  print('ALL GANTRY & PLAN 24 ORCHESTRATOR CHECKS PASSED')
  return 0


if __name__ == '__main__':
  raise SystemExit(main())
