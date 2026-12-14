"""Offline High-Fidelity Kiji Gantry Physics & T0-T4 CRN Perturbation Gauntlet.

Runs strictly offline (zero browser WASM runtime budget) to verify controller
robustness and generate rich dynamic rollouts for Blender Cycles replay:
  - 6 independent freejoint laminated croissants on parchment (mu=0.38) testing
    real jerk, rail acceleration, and tilt spill physics
  - Flexible MuJoCo 4.0 robot dress-pack cable (spring-damped multi-link chain
    from carriage saddle -> elbow -> wrist) + spring-damped cooling rack casters
  - Elliptic friction cone, noslip=3, differentiated aluminum/stainless (mu=0.24)
    vs ribbed silicone clamp (mu=1.05), 6-axis wrist F/T sensor
  - Paired Common Random Numbers (CRN) T0-T4 perturbation sweeps comparing
    open-loop stiff tracking vs Phase 3 compliant admittance + bandwidth lag
  - Optional 60 Hz rollout dump (`--export-rollout`) for `render_cycles_replay.py`

Usage:
  /Users/pta/.venvs/mujoco-studio/bin/python \
    scripts/bakery-mujoco/gantry_workcell/verify_highfi_gauntlet.py \
    --episodes 2 --out-json /tmp/highfi_gauntlet.json \
    --export-rollout /tmp/highfi_rollout.json
"""

from __future__ import annotations

import argparse
import dataclasses
import json
import math
import pathlib
import sys
import time
from typing import Any

import mujoco
import numpy as np

WORKSPACE_DIR = pathlib.Path(__file__).resolve().parent
REPO_ROOT = WORKSPACE_DIR.parents[2]
for _p in (str(WORKSPACE_DIR), str(REPO_ROOT / "scripts/bakery-mujoco")):
    if _p not in sys.path:
        sys.path.insert(0, _p)

import bakery_orchestrator as bo  # noqa: E402
import export_native_gantry as eng  # noqa: E402
import gantry_scene as gs  # noqa: E402

PASTRY_OFFSETS: tuple[tuple[float, float], ...] = (
    (-0.115, -0.068),
    (-0.115, 0.068),
    (0.0, -0.068),
    (0.0, 0.068),
    (0.115, -0.068),
    (0.115, 0.068),
)


@dataclasses.dataclass(frozen=True)
class Perturbation:
    tier: str
    seed: int
    tray_dx_m: float = 0.0
    tray_dy_m: float = 0.0
    tray_yaw_rad: float = 0.0
    tray_dz_warp_m: float = 0.0
    friction_scale: float = 1.0
    mass_scale: float = 1.0
    gain_scale: float = 1.0
    damping_scale: float = 1.0
    delay_steps: int = 0
    mid_transit_bump_n: float = 0.0
    fault: str = "none"  # "none" | "closed_door" | "dead_gripper"


def sample_perturbation(tier: str, seed: int) -> Perturbation:
    rng = np.random.default_rng(seed)
    if tier == "T0":
        return Perturbation(tier="T0", seed=seed)
    if tier == "T1":
        return Perturbation(
            tier="T1",
            seed=seed,
            tray_dx_m=float(rng.uniform(-0.0025, 0.0025)),
            tray_dy_m=float(rng.uniform(-0.004, 0.004)),
            tray_yaw_rad=math.radians(float(rng.uniform(-0.8, 0.8))),
            friction_scale=float(rng.uniform(0.85, 1.15)),
            mass_scale=float(rng.uniform(0.85, 1.15)),
        )
    if tier == "T2":
        # Cradle side guides physically bound lateral/yaw slack to ~3.5 mm / 1.1 deg;
        # T2 stresses longitudinal offset, tray warp, friction, mass, servo gains, and latency.
        return Perturbation(
            tier="T2",
            seed=seed,
            tray_dx_m=float(rng.uniform(-0.0032, 0.0032)),
            tray_dy_m=float(rng.uniform(-0.006, 0.006)),
            tray_yaw_rad=math.radians(float(rng.uniform(-1.1, 1.1))),
            tray_dz_warp_m=float(rng.uniform(-0.001, 0.0015)),
            friction_scale=float(rng.uniform(0.78, 1.25)),
            mass_scale=float(rng.uniform(0.80, 1.25)),
            gain_scale=float(rng.uniform(0.82, 1.15)),
            damping_scale=float(rng.uniform(0.75, 1.25)),
            delay_steps=int(rng.integers(2, 6)),
        )
    if tier == "T3":
        return Perturbation(
            tier="T3",
            seed=seed,
            tray_dx_m=float(rng.uniform(-0.005, 0.005)),
            tray_dy_m=float(rng.uniform(-0.004, 0.004)),
            friction_scale=float(rng.uniform(0.85, 1.15)),
            mid_transit_bump_n=float(rng.choice([-1.0, 1.0]) * rng.uniform(3.0, 6.0)),
        )
    # T4: deterministic safety-fault detection (50% closed_door / 50% dead_gripper)
    fault = "closed_door" if (seed % 2 == 0) else "dead_gripper"
    return Perturbation(tier="T4", seed=seed, fault=fault)


def build_highfi_gantry_spec(pert: Perturbation) -> mujoco.MjSpec:
    """Build offline high-fi MuJoCo 4.0 MjSpec with dynamic pastries & dress-pack."""
    cfg = gs.GantrySceneConfig(
        scene_mode="workcell",
        robot_model="fairino-fr10",
        ceiling_enclosure="direct_ceiling",
        pastry_load=False,  # Replaced below by 6 real dynamic freejoint pastries!
    )
    spec = gs.build_gantry_workcell_spec(cfg)
    spec.option.cone = mujoco.mjtCone.mjCONE_ELLIPTIC
    spec.option.impratio = 10.0
    spec.option.noslip_iterations = 3

    # Low-profile Rail #4 clamp finger bars + joint-scaled FR10 harmonic drives
    for side in ("left", "right"):
        finger = spec.geom(f"arm/grip/clamp_finger_{side}")
        finger.pos[2] = 0.029
        finger.size[2] = 0.004

    rdef = gs.ROBOT_DEFS["fairino-fr10"]
    for idx, (jname, (damp, arm, floss)) in enumerate(
        zip(rdef.joints, eng.FR10_HARMONIC_JOINT_DYNAMICS), start=1
    ):
        j_el = spec.joint(f"arm/{jname}")
        j_el.damping = [damp * pert.damping_scale, 0.0, 0.0]
        j_el.armature = arm
        j_el.frictionloss = floss
        kp, kv, fmax = bo.ORCH_ARM_SERVO_SPECS[idx - 1]
        act = spec.actuator(f"arm_j{idx}_act")
        act.gainprm[0] = kp * pert.gain_scale
        act.biasprm[1] = -kp * pert.gain_scale
        act.biasprm[2] = -kv * pert.damping_scale
        act.forcerange = [-fmax, fmax]

    # Scale tray mass
    tray_body = spec.body("tray/mbco4_tray")
    tray_body.mass = 0.85 * pert.mass_scale

    # Material-differentiated contact pairs (scaled by perturbation)
    mu_rail = 0.24 * pert.friction_scale
    mu_pad = 1.05 * pert.friction_scale
    mu_fork = 0.32 * pert.friction_scale
    rail_geoms = [
        *(f"oven/mbco4_rail_{r}_{s}_ledge_col" for r in (1, 2, 3, 4) for s in ("left", "right")),
        *(f"rack_rail_col_{lvl}_{s}" for lvl in (5, 6, 7, 8) for s in ("l", "r")),
        "prep_cradle_rail_col_l",
        "prep_cradle_rail_col_r",
    ]
    for rgeom in rail_geoms:
        spec.add_pair(
            geomname1="tray/mbco4_tray_deck_col",
            geomname2=rgeom,
            condim=4,
            friction=[mu_rail, mu_rail, 0.008, 0.002, 0.002],
            solref=[0.003, 0.90],
            solimp=[0.95, 0.99, 0.001, 0.5, 2.0],
        )
    for side in ("left", "right"):
        spec.add_pair(
            geomname1="tray/mbco4_tray_deck_col",
            geomname2=f"arm/grip/clamp_fork_{side}",
            condim=4,
            friction=[mu_fork, mu_fork, 0.010, 0.002, 0.002],
            solref=[0.004, 1.0],
            solimp=[0.95, 0.99, 0.001, 0.5, 2.0],
        )
        for rim in ("front", "rear", "left", "right"):
            spec.add_pair(
                geomname1=f"tray/mbco4_tray_{rim}_rim_col",
                geomname2=f"arm/grip/clamp_pad_{side}",
                condim=4,
                friction=[mu_pad, mu_pad, 0.025, 0.005, 0.005],
                solref=[0.007, 1.0],
                solimp=[0.95, 0.99, 0.001, 0.5, 2.0],
            )

    # 6-axis wrist force/torque sensors
    spec.add_sensor(
        name="arm/grip/wrist_force",
        type=mujoco.mjtSensor.mjSENS_FORCE,
        objtype=mujoco.mjtObj.mjOBJ_SITE,
        objname="arm/grip/cell_grasp",
    )
    spec.add_sensor(
        name="arm/grip/wrist_torque",
        type=mujoco.mjtSensor.mjSENS_TORQUE,
        objtype=mujoco.mjtObj.mjOBJ_SITE,
        objname="arm/grip/cell_grasp",
    )

    # 6 independent dynamic freejoint pastries resting on parchment (mu = 0.38)
    mu_pastry = 0.38 * pert.friction_scale
    px0, py0, pz0 = gs.PREP_TRAY_WORLD
    for idx, (ox, oy) in enumerate(PASTRY_OFFSETS, start=1):
        p_body = spec.worldbody.add_body(
            name=f"dyn_pastry_{idx}",
            pos=[px0 + ox + pert.tray_dx_m, py0 + oy + pert.tray_dy_m, pz0 + 0.0155],
        )
        p_body.add_freejoint(name=f"dyn_pastry_{idx}_free")
        p_body.add_geom(
            name=f"dyn_pastry_{idx}_col",
            type=mujoco.mjtGeom.mjGEOM_BOX,
            size=[0.042, 0.022, 0.012],
            mass=0.065 * pert.mass_scale,
            material="mat_pastry_gold",
            contype=1,
            conaffinity=1,
            condim=4,
            friction=[mu_pastry, 0.012, 0.003],
            solref=[0.006, 1.0],
            solimp=[0.95, 0.99, 0.001, 0.5, 2.0],
            group=2,
        )
        spec.add_pair(
            geomname1=f"dyn_pastry_{idx}_col",
            geomname2="tray/mbco4_tray_deck_col",
            condim=4,
            friction=[mu_pastry, mu_pastry, 0.012, 0.003, 0.003],
            solref=[0.005, 1.0],
            solimp=[0.95, 0.99, 0.001, 0.5, 2.0],
        )
        for rim in ("front", "rear", "left", "right"):
            spec.add_pair(
                geomname1=f"dyn_pastry_{idx}_col",
                geomname2=f"tray/mbco4_tray_{rim}_rim_col",
                condim=4,
                friction=[mu_pastry, mu_pastry, 0.010, 0.002, 0.002],
                solref=[0.005, 1.0],
                solimp=[0.95, 0.99, 0.001, 0.5, 2.0],
            )

    # Compliant multi-segment robot dress-pack cable hanging from carriage saddle
    carriage = spec.body("gantry_carriage")
    parent_seg = carriage
    for s_idx in range(6):
        seg_pos = [0.0, 0.145, 0.04] if s_idx == 0 else [0.0, 0.0, -0.095]
        seg = parent_seg.add_body(name=f"dress_pack_seg_{s_idx}", pos=seg_pos)
        seg.mass = 0.045
        seg.inertia = [1e-4, 1e-4, 1e-4]
        seg.add_joint(
            name=f"dress_pack_j_{s_idx}_x",
            type=mujoco.mjtJoint.mjJNT_HINGE,
            axis=[1.0, 0.0, 0.0],
            stiffness=0.18,
            damping=0.06,
            limited=True,
            range=[-1.1, 1.1],
        )
        seg.add_joint(
            name=f"dress_pack_j_{s_idx}_y",
            type=mujoco.mjtJoint.mjJNT_HINGE,
            axis=[0.0, 1.0, 0.0],
            stiffness=0.18,
            damping=0.06,
            limited=True,
            range=[-1.1, 1.1],
        )
        seg.add_geom(
            name=f"dress_pack_vis_{s_idx}",
            type=mujoco.mjtGeom.mjGEOM_CAPSULE,
            fromto=[0.0, 0.0, 0.0, 0.0, 0.0, -0.092],
            size=[0.011, 0.0, 0.0],
            material="mat_dark_anodized",
            contype=0,
            conaffinity=0,
            density=0.0,
            mass=0.0,
            group=2,
        )
        parent_seg = seg

    return spec


def run_episode(
    pert: Perturbation,
    *,
    compliant_mode: bool,
    export_rollout_fps: int = 0,
) -> dict[str, Any]:
    """Run one 500 Hz high-fi full_bake_cycle episode and grade all physical receipts."""
    spec = build_highfi_gantry_spec(pert)
    model = spec.compile()
    data = mujoco.MjData(model)
    mujoco.mj_resetData(model, data)

    rdef = gs.ROBOT_DEFS["fairino-fr10"]
    arm_jids = [model.joint(f"arm/{j}").id for j in rdef.joints]
    arm_aids = [model.actuator(f"arm_j{i}_act").id for i in range(1, 7)]
    arm_dofs = [int(model.jnt_dofadr[j]) for j in arm_jids]
    rail_jid = model.joint("gantry_rail_slide").id
    rail_aid = model.actuator("gantry_rail_act").id
    rail_qadr = int(model.jnt_qposadr[rail_jid])
    rail_dadr = int(model.jnt_dofadr[rail_jid])
    ee_sid = model.site("arm/grip/cell_grasp").id
    clamp_jid = model.joint("arm/grip/clamp_opening").id
    clamp_aid = model.actuator("arm/grip/clamp_servo").id
    door_jid = model.joint("oven/mbco4_door_hinge").id
    oven_door_aid = model.actuator("oven_door_act").id
    oven_handle_aid = model.actuator("oven_handle_act").id
    oven_fan_aid = model.actuator("oven_fan_act").id
    oven_damper_aid = model.actuator("oven_damper_act").id
    wf_adr = int(model.sensor_adr[model.sensor("arm/grip/wrist_force").id])
    wt_adr = int(model.sensor_adr[model.sensor("arm/grip/wrist_torque").id])
    tray_bid = model.body("tray/mbco4_tray").id
    tray_jid = model.joint("tray/tray_free").id
    tray_qadr = int(model.jnt_qposadr[tray_jid])
    pastry_bids = [model.body(f"dyn_pastry_{i}").id for i in range(1, 7)]
    pastry_qadrs = [int(model.jnt_qposadr[model.joint(f"dyn_pastry_{i}_free").id]) for i in range(1, 7)]

    q_stow = np.radians(rdef.slot_stow_deg)
    q_drop = eng._fixed_rail_drop_q(q_stow)
    seed_q = np.radians(rdef.inv_seeds_deg[0])
    orch = bo.BakeryTaskOrchestrator(
        model=model,
        arm_jnt_ids=arm_jids,
        ee_site_id=ee_sid,
        rail_jnt_id=rail_jid,
        q_stow=q_stow,
        q_drop=q_drop,
        q_ready=seed_q,
        prep_tray_pos=gs.PREP_TRAY_WORLD,
        oven_rail2_pos=gs.OVEN_RAIL2_WORLD,
        cooling_slot7_pos=gs.COOLING_SLOT7_WORLD,
        seed_q=seed_q,
    )
    plan = orch.build_task_plan("full_bake_cycle", bake_dwell_s=2.5)
    total_s = sum(ph.duration_s for ph in plan)

    # Apply initial perturbed tray pose + aligned dynamic pastries on prep cradle
    data.qpos[rail_qadr] = orch.rx_prep
    for k, jid in enumerate(arm_jids):
        data.qpos[int(model.jnt_qposadr[jid])] = q_stow[k]
    data.qpos[int(model.jnt_qposadr[clamp_jid])] = bo.CLAMP_OPEN_M
    data.qpos[int(model.jnt_qposadr[door_jid])] = 0.0
    cy, sy = math.cos(pert.tray_yaw_rad), math.sin(pert.tray_yaw_rad)
    t_pos0 = np.array([
        gs.PREP_TRAY_WORLD[0] + pert.tray_dx_m,
        gs.PREP_TRAY_WORLD[1] + pert.tray_dy_m,
        gs.PREP_TRAY_WORLD[2] + max(0.0, pert.tray_dz_warp_m),
    ])
    data.qpos[tray_qadr : tray_qadr + 3] = t_pos0
    data.qpos[tray_qadr + 3 : tray_qadr + 7] = (
        math.cos(0.5 * pert.tray_yaw_rad),
        0.0,
        0.0,
        math.sin(0.5 * pert.tray_yaw_rad),
    )
    for (ox, oy), pq in zip(PASTRY_OFFSETS, pastry_qadrs):
        rx = ox * cy - oy * sy
        ry = ox * sy + oy * cy
        data.qpos[pq : pq + 3] = (t_pos0[0] + rx, t_pos0[1] + ry, t_pos0[2] + 0.0155)
        data.qpos[pq + 3 : pq + 7] = (
            math.cos(0.5 * pert.tray_yaw_rad),
            0.0,
            0.0,
            math.sin(0.5 * pert.tray_yaw_rad),
        )
    mujoco.mj_forward(model, data)

    dt = model.opt.timestep
    total_steps = int(round((total_s + 0.8) / dt))
    q_filt = q_stow.copy()
    admit_dx = np.zeros(3)
    jacp = np.zeros((3, model.nv))
    jacr = np.zeros((3, model.nv))
    cmd_queue: list[tuple[float, float, np.ndarray, np.ndarray, float]] = []

    oven_rec = None
    rack_rec = None
    abort_fault: str | None = None
    max_pastry_drift_mm = 0.0
    pastry_spilled = False
    max_wrist_force_n = 0.0
    contact_peak_wrist_force_n = 0.0
    unexpected_contacts = 0

    rollout_frames: list[dict[str, Any]] = []
    rollout_stride = max(1, int(round(1.0 / (dt * export_rollout_fps)))) if export_rollout_fps > 0 else 0
    track_bodies = (
        "gantry_carriage",
        "gantry_lift_plate",
        "arm/fairino-fr10__base_link",
        "arm/fairino-fr10__shoulder_link",
        "arm/fairino-fr10__upperarm_link",
        "arm/fairino-fr10__forearm_link",
        "arm/fairino-fr10__wrist1_link",
        "arm/fairino-fr10__wrist2_link",
        "arm/fairino-fr10__wrist3_link",
        "arm/grip/cell_gripper",
        "arm/grip/cell_upper_jaw",
        "oven/mbco4_door",
        "oven/mbco4_handle",
        "oven/mbco4_fan",
        "oven/mbco4_damper",
        "tray/mbco4_tray",
        *(f"dyn_pastry_{i}" for i in range(1, 7)),
        *(f"dress_pack_seg_{i}" for i in range(6)),
    )
    track_bids = [model.body(b).id for b in track_bodies]

    for step in range(total_steps):
        t = step * dt
        rx, rv, q_t, qd_t, clamp_m, door_deg, fan_rad_s, damper_deg, label, _ = (
            bo.BakeryTaskOrchestrator.sample_plan(plan, t)
        )
        if pert.fault == "closed_door":
            door_deg = 0.0
        if pert.fault == "dead_gripper":
            clamp_m = bo.CLAMP_OPEN_M

        # Safety interlock checks (T4 fault detection)
        door_now_deg = math.degrees(float(data.qpos[int(model.jnt_qposadr[door_jid])]))
        clamp_now_m = float(data.qpos[int(model.jnt_qposadr[clamp_jid])])
        if "Oven: Insert" in label and door_now_deg < 85.0:
            abort_fault = "closed_door"
            break
        if "Prep -> Oven" in label and (float(data.xpos[tray_bid, 2]) < 1.05 or clamp_now_m > 0.026):
            abort_fault = "dead_gripper"
            break

        # Optional latency queue (T2)
        cmd_queue.append((rx, rv, q_t.copy(), qd_t.copy(), clamp_m))
        if len(cmd_queue) > pert.delay_steps:
            rx_c, rv_c, q_c, qd_c, clamp_c = cmd_queue.pop(0)
        else:
            rx_c, rv_c, q_c, qd_c, clamp_c = cmd_queue[0]

        is_contact_phase = any(
            tok in label for tok in ("Insert", "Seat", "Slide", "Clamp", "Withdraw", "Release")
        )
        f_site = data.sensordata[wf_adr : wf_adr + 3]
        f_world = data.site_xmat[ee_sid].reshape(3, 3) @ f_site
        exp_w = (1.25 + (0.85 + 6 * 0.065) * pert.mass_scale * float(clamp_c < 0.0)) * 9.81
        cf_world = np.array([f_world[0], f_world[1], f_world[2] + exp_w])
        if step > 200:
            max_wrist_force_n = max(max_wrist_force_n, float(np.linalg.norm(f_site)))
            if is_contact_phase:
                contact_peak_wrist_force_n = max(contact_peak_wrist_force_n, float(np.linalg.norm(cf_world)))

        if compliant_mode:
            alpha = dt / (0.006 + dt)
            q_filt = q_filt + alpha * (q_c - q_filt)
            q_cmd = q_filt.copy()
            if is_contact_phase:
                gains = np.array([0.00018, 0.00014, 0.00005])
                clamps = np.array([0.0035, 0.0025, 0.0008])
                des_dx = np.zeros(3)
                for ax in range(3):
                    if abs(cf_world[ax]) > 2.5:
                        des_dx[ax] = np.clip((abs(cf_world[ax]) - 2.5) * np.sign(cf_world[ax]) * gains[ax], -clamps[ax], clamps[ax])
                admit_dx += 0.18 * (des_dx - admit_dx)
                if np.linalg.norm(admit_dx) > 1e-5:
                    mujoco.mj_jacSite(model, data, jacp, jacr, ee_sid)
                    dq = jacp[:, arm_dofs].T @ admit_dx
                    q_cmd = q_cmd + np.clip(dq, -0.012, 0.012)
            else:
                admit_dx *= 0.88
        else:
            q_cmd = q_c

        # Mid-transit disturbance bump (T3)
        data.xfrc_applied[:] = 0.0
        if pert.mid_transit_bump_n != 0.0 and "Prep -> Oven" in label and 0.4 <= (t % 2.0) <= 0.55:
            data.xfrc_applied[tray_bid, 0] = pert.mid_transit_bump_n

        data.ctrl[oven_door_aid] = math.radians(door_deg)
        data.ctrl[oven_handle_aid] = 0.0
        data.ctrl[oven_fan_aid] = float(fan_rad_s)
        data.ctrl[oven_damper_aid] = math.radians(damper_deg)
        data.ctrl[clamp_aid] = float(clamp_c)
        rail_ff = (float(data.qfrc_bias[rail_dadr]) + gs.RAIL_SERVO_KV * float(rv_c)) / gs.RAIL_SERVO_KP
        data.ctrl[rail_aid] = float(np.clip(rx_c + rail_ff, gs.RAIL_TRAVEL_RANGE[0], gs.RAIL_TRAVEL_RANGE[1]))
        tau_pay = bo.compute_payload_gravity_ff(model, data, ee_sid, arm_dofs, carrying=(clamp_c < 0.0))
        for k, aid in enumerate(arm_aids):
            kp = float(model.actuator_gainprm[aid, 0])
            kv = -float(model.actuator_biasprm[aid, 2])
            ff = (float(data.qfrc_bias[arm_dofs[k]]) + float(tau_pay[k]) + kv * float(qd_c[k])) / max(1.0, kp)
            data.ctrl[aid] = float(q_cmd[k] + ff)

        mujoco.mj_step(model, data)

        # Monitor dynamic pastry retention on tray deck
        t_pos = data.xpos[tray_bid]
        t_rot = data.xmat[tray_bid].reshape(3, 3)
        for (ox, oy), pbid in zip(PASTRY_OFFSETS, pastry_bids):
            rel = t_rot.T @ (data.xpos[pbid] - t_pos)
            drift_mm = math.hypot(rel[0] - ox, rel[1] - oy) * 1000.0
            max_pastry_drift_mm = max(max_pastry_drift_mm, drift_mm)
            if abs(rel[0]) > 0.21 or abs(rel[1]) > 0.16 or rel[2] < -0.02:
                pastry_spilled = True

        if step % 10 == 0:
            unexpected_contacts = max(unexpected_contacts, gs._count_arm_contacts(model, data))

        if oven_rec is None and label.startswith("Oven: Baking"):
            oven_rec = bo.verify_tray_at_station(
                "load_oven", "oven_rail2", gs.OVEN_RAIL2_WORLD, bo.measure_tray_state(model, data), require_oven_touch=True
            )

        if rollout_stride > 0 and (step % rollout_stride == 0):
            poses = {}
            for bname, bid in zip(track_bodies, track_bids):
                poses[bname] = [
                    round(float(data.xpos[bid, 0]), 5),
                    round(float(data.xpos[bid, 1]), 5),
                    round(float(data.xpos[bid, 2]), 5),
                    round(float(data.xquat[bid, 0]), 5),
                    round(float(data.xquat[bid, 1]), 5),
                    round(float(data.xquat[bid, 2]), 5),
                    round(float(data.xquat[bid, 3]), 5),
                ]
            rollout_frames.append({
                "t": round(t, 4),
                "phase": label,
                "railX": round(float(data.qpos[rail_qadr]), 5),
                "railV": round(float(data.qvel[rail_dadr]), 4),
                "joints": [round(float(data.qpos[int(model.jnt_qposadr[j])]), 5) for j in arm_jids],
                "qd": [round(float(data.qvel[d]), 4) for d in arm_dofs],
                "clampM": round(float(data.qpos[int(model.jnt_qposadr[clamp_jid])]), 5),
                "doorRad": round(float(data.qpos[int(model.jnt_qposadr[door_jid])]), 5),
                "fanRadS": round(float(fan_rad_s), 2),
                "wristForceN": [round(float(v), 2) for v in data.sensordata[wf_adr : wf_adr + 3]],
                "wristTorqueNm": [round(float(v), 3) for v in data.sensordata[wt_adr : wt_adr + 3]],
                "ovenRail2TouchN": round(float(data.sensordata[model.sensor_adr[model.sensor("oven/mbco4_rail2_touch").id]]), 2),
                "poses": poses,
            })

    if abort_fault is None:
        rack_rec = bo.verify_tray_at_station(
            "unload_to_rack", "cooling_rack_slot7", gs.COOLING_SLOT7_WORLD, bo.measure_tray_state(model, data), require_rack_slot7=True
        )

    if pert.tier == "T4":
        passed = abort_fault == pert.fault
    else:
        passed = (
            abort_fault is None
            and oven_rec is not None
            and oven_rec.passed
            and rack_rec is not None
            and rack_rec.passed
            and not pastry_spilled
            and unexpected_contacts == 0
        )

    return {
        "tier": pert.tier,
        "seed": pert.seed,
        "controller": "compliant_admittance" if compliant_mode else "baseline_stiff",
        "passed": passed,
        "abort_fault": abort_fault,
        "expected_fault": pert.fault,
        "oven_err_mm": round(oven_rec.pos_err_mm, 2) if oven_rec else None,
        "oven_touch_n": round(oven_rec.oven_rail2_touch_n, 2) if oven_rec else None,
        "rack_err_mm": round(rack_rec.pos_err_mm, 2) if rack_rec else None,
        "rack_contacts": rack_rec.rack_slot7_contacts if rack_rec else 0,
        "max_pastry_drift_mm": round(max_pastry_drift_mm, 2),
        "pastry_spilled": pastry_spilled,
        "max_wrist_force_n": round(max_wrist_force_n, 1),
        "contact_peak_wrist_force_n": round(contact_peak_wrist_force_n, 1),
        "unexpected_contacts": unexpected_contacts,
        "rollout": {
            "fps": export_rollout_fps,
            "frames": rollout_frames,
        }
        if export_rollout_fps > 0
        else None,
    }


def main() -> int:
    parser = argparse.ArgumentParser(description="Kiji Gantry High-Fi Offline T0-T4 CRN Gauntlet")
    parser.add_argument("--tiers", default="T0,T1,T2,T3,T4", help="Comma-separated tiers to run.")
    parser.add_argument("--episodes", type=int, default=2, help="Episodes per tier (CRN paired).")
    parser.add_argument("--out-json", type=pathlib.Path, help="Output JSON report path.")
    parser.add_argument("--export-rollout", type=pathlib.Path, help="Write T0 60 Hz rollout JSON for Cycles replay.")
    args = parser.parse_args()

    t0_wall = time.perf_counter()
    tiers = [t.strip() for t in args.tiers.split(",") if t.strip()]
    results: list[dict[str, Any]] = []
    rollout_payload = None

    for tier in tiers:
        n_eps = 1 if tier == "T0" else args.episodes
        for ep in range(n_eps):
            seed = hash((tier, ep, 20261214)) & 0xFFFFFFFF
            pert = sample_perturbation(tier, seed)
            for compliant in (False, True):
                want_rollout = args.export_rollout is not None and tier == "T0" and compliant and rollout_payload is None
                res = run_episode(pert, compliant_mode=compliant, export_rollout_fps=60 if want_rollout else 0)
                if want_rollout:
                    rollout_payload = res.pop("rollout")
                else:
                    res.pop("rollout", None)
                results.append(res)
                status = "PASS" if res["passed"] else "FAIL"
                print(
                    f"[{tier} ep={ep} {res['controller']:20s}] {status} | "
                    f"oven={res['oven_err_mm']}mm rack={res['rack_err_mm']}mm "
                    f"pastry_drift={res['max_pastry_drift_mm']}mm spilled={res['pastry_spilled']} "
                    f"maxF={res['max_wrist_force_n']}N fault={res['abort_fault']}"
                )

    summary = {}
    for ctrl in ("baseline_stiff", "compliant_admittance"):
        subset = [r for r in results if r["controller"] == ctrl]
        by_tier = {}
        for tier in tiers:
            ts = [r for r in subset if r["tier"] == tier]
            by_tier[tier] = f"{sum(r['passed'] for r in ts)}/{len(ts)}"
        summary[ctrl] = {
            "total_passed": sum(r["passed"] for r in subset),
            "total_episodes": len(subset),
            "by_tier": by_tier,
            "avg_max_wrist_force_n": round(float(np.mean([r["max_wrist_force_n"] for r in subset])), 1),
        }

    report = {
        "wall_time_s": round(time.perf_counter() - t0_wall, 2),
        "summary": summary,
        "episodes": results,
    }
    print("\n=== HIGH-FI GAUNTLET SUMMARY ===")
    print(json.dumps(summary, indent=2))
    if args.out_json:
        args.out_json.parent.mkdir(parents=True, exist_ok=True)
        args.out_json.write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
    if args.export_rollout and rollout_payload is not None:
        args.export_rollout.parent.mkdir(parents=True, exist_ok=True)
        args.export_rollout.write_text(json.dumps(rollout_payload) + "\n", encoding="utf-8")
        print(f"Exported {len(rollout_payload['frames'])} 60 Hz rollout frames -> {args.export_rollout}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
