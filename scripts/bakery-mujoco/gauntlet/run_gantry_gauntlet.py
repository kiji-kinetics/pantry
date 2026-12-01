"""Paired CRN T0-T4 `robosim_gauntlet` verification runner for Option A1 Ceiling Rail Gantry.

Runs:
1. `robosim_gauntlet.preflight.run(task)` (must return zero issues).
2. Paired Common Random Numbers (CRN) T0-T4 suite for `v0` (open-loop baseline) vs
   `v1` (closed-loop RGB-D + eye-to-hand 2D+Z beam calibration + T3/T4 fault-aware)
   with `.mcap` logging.
3. Optional held-out unseen T2 seeds (`idx 4..4+heldout-1`).
4. Saves `v0_scorecard.json`, `v1_scorecard.json`, and `crn_comparison.json`.
"""

from __future__ import annotations

import argparse
import json
import os
import pathlib
import sys

import numpy as np

GAUNTLET_DIR = pathlib.Path(__file__).resolve().parent
GANTRY_DIR = GAUNTLET_DIR.parent / 'gantry_workcell'
for _p in (str(GAUNTLET_DIR), str(GANTRY_DIR)):
  if _p not in sys.path:
    sys.path.insert(0, _p)

import gantry_controller as gc  # noqa: E402
import gantry_tray_task as gtt  # noqa: E402

from robosim_gauntlet import episode, preflight, scorecard  # noqa: E402


def main() -> None:
  parser = argparse.ArgumentParser()
  parser.add_argument(
      '--out-dir',
      type=pathlib.Path,
      default=pathlib.Path('/tmp/gantry_a1_gauntlet_out'),
  )
  parser.add_argument('--base-seed', type=int, default=42)
  parser.add_argument('--variants', nargs='+', default=['v1'])
  parser.add_argument('--tiers', nargs='+', default=['T0', 'T1', 'T2', 'T3', 'T4'])
  parser.add_argument('--heldout-t2', type=int, default=4)
  args = parser.parse_args()

  os.environ.setdefault('GAUNTLET_CRN_SECRET', 'seams-pantry-gantry-a1-fr10-rail2-v1')
  args.out_dir.mkdir(parents=True, exist_ok=True)

  task = gtt.GantryTrayRail2Task()
  issues = preflight.run(task)
  print('GANTRY A1 PREFLIGHT ISSUES:', issues)
  if issues:
    raise SystemExit(f'Preflight failed: {issues}')

  counts = {'T0': 2, 'T1': 3, 'T2': 4, 'T3': 3, 'T4': 4}
  tiers = tuple(args.tiers)
  variants = tuple(args.variants)
  results_by_var: dict[str, list[episode.EpisodeResult]] = {}

  for var in variants:
    ctrl = gc.GantryTrayController(var)
    mcap_dir = args.out_dir / 'mcap' / var
    mcap_dir.mkdir(parents=True, exist_ok=True)
    res_list: list[episode.EpisodeResult] = []
    n_ep = sum(counts[t] for t in tiers)
    print(f'\n================ GANTRY A1 {var.upper()} ({n_ep} CRN EPISODES {"-".join(tiers)}) ================')
    for tier in tiers:
      for idx in range(counts[tier]):
        r = episode.run_episode(
            task,
            ctrl,
            tier=tier,
            idx=idx,
            base_seed=args.base_seed,
            mcap_dir=mcap_dir,
        )
        res_list.append(r)
        g = r.grade
        extra = ''
        if r.pspec.disturbance:
          extra = f' dist={r.pspec.disturbance}'
        if r.pspec.fault:
          extra += f' fault={r.pspec.fault}(trig={r.pspec.fault_trigger},restamp={r.pspec.fault_restamp})'
        print(
            f'  {var} {tier}[{idx}]: safe_pass={str(g.safe_pass):5s} '
            f'succ={str(g.success):5s} safe={str(g.safe):5s} abort_ok={str(g.aborted_ok):5s} '
            f'viol={list(g.violations)} '
            f'F=({g.metrics.get("grasp_force_n",0):.1f}/{g.metrics.get("contact_force_n",0):.1f}/{g.metrics.get("impact_force_n",0):.1f}N){extra}'
        )
    results_by_var[var] = res_list
    scorecard.save_json(args.out_dir / f'{var}_scorecard.json', res_list)
    summ = scorecard.summary(res_list)
    print(f'\n--- GANTRY A1 {var.upper()} SUMMARY ---')
    for k, v in summ.items():
      print(f'  {k}: {v:.4f}' if isinstance(v, float) else f'  {k}: {v}')

  comp_out: dict[str, object] = {
      f'{v}_summary': scorecard.summary(rs) for v, rs in results_by_var.items()
  }
  if 'v0' in results_by_var and 'v1' in results_by_var:
    cmp = scorecard.compare(results_by_var['v0'], results_by_var['v1'])
    print('\n================ PAIRED CRN COMPARISON (v0 -> v1) ================')
    print(cmp)
    comp_out['compare_v0_to_v1'] = str(cmp)
  (args.out_dir / 'crn_comparison.json').write_text(json.dumps(comp_out, indent=2, default=str))

  if args.heldout_t2 > 0 and variants:
    top_var = variants[-1]
    ctrl = gc.GantryTrayController(top_var)
    held_list: list[episode.EpisodeResult] = []
    print(f'\n================ HELD-OUT UNSEEN T2 ({top_var.upper()}, idx 4..{3 + args.heldout_t2}) ================')
    for idx in range(4, 4 + args.heldout_t2):
      r = episode.run_episode(task, ctrl, tier='T2', idx=idx, base_seed=args.base_seed)
      held_list.append(r)
      g = r.grade
      tidx = list(r.body_names).index('tray/mbco4_tray')
      oidx = list(r.body_names).index('oven/mbco4_oven')
      rel = r.log[-1].meas['gauntlet/poses'][tidx][:3] - r.log[-1].meas['gauntlet/poses'][oidx][:3]
      print(
          f'  {top_var} T2[{idx}]: safe_pass={str(g.safe_pass):5s} '
          f'viol={list(g.violations)} '
          f'F=({g.metrics.get("grasp_force_n",0):.1f}/{g.metrics.get("contact_force_n",0):.1f}/{g.metrics.get("impact_force_n",0):.1f}N) '
          f'rel={np.round(rel, 4).tolist()}'
      )
    scorecard.save_json(args.out_dir / f'{top_var}_heldout_t2_scorecard.json', held_list)
    print(f'  HELD-OUT T2 safe_pass_rate: {scorecard.summary(held_list)["safe_pass_rate"]:.4f}')


if __name__ == '__main__':
  main()
