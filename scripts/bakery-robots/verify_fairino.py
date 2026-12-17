"""Repeatable MuJoCo 4.0.0 geometry, collision, and loaded-dynamics acceptance suite for FAIRINO FR5 & FR10.

Run via:
  scripts/bakery-robots/.venv/bin/python scripts/bakery-robots/verify_fairino.py fairino-fr5
  scripts/bakery-robots/.venv/bin/python scripts/bakery-robots/verify_fairino.py fairino-fr10
  node scripts/bakery-robots/verify-arm-glb.mjs fairino-fr5
  node scripts/bakery-robots/verify-arm-glb.mjs fairino-fr10
"""

from __future__ import annotations

import argparse
import hashlib
import json
import math
import struct
import xml.etree.ElementTree as ET
from pathlib import Path

import mujoco
import numpy as np

from prepare import ASSETS, FAIRINO_FLANGE_D6, ROBOTS, SERVO_KP, SERVO_KV, RobotSpec, joint_dynamics

ROOT = Path(__file__).resolve().parents[2]
VENDOR_MESHES = ASSETS / "vendor/fairino/meshes"

REFERENCE_POSES = (
    ("home", (0.0, -1.15, 1.65, -2.07, -1.5708, 0.0)),
    ("reach_high", (0.45, -0.75, 1.15, -1.70, -1.25, 0.60)),
    ("reach_side", (-0.85, -1.35, 1.85, -1.95, 1.10, -0.95)),
)


def read_stl_tris(path: Path) -> np.ndarray:
    data = path.read_bytes()
    n_tri = struct.unpack("<I", data[80:84])[0]
    tris = np.empty((n_tri, 3, 3), dtype=np.float64)
    off = 84
    for i in range(n_tri):
        vals = struct.unpack_from("<12fH", data, off)
        tris[i, 0], tris[i, 1], tris[i, 2] = vals[3:6], vals[6:9], vals[9:12]
        off += 50
    return tris


def stl_unit_inertia(tris: np.ndarray) -> tuple[float, np.ndarray, np.ndarray]:
    v0, v1, v2 = tris[:, 0, :], tris[:, 1, :], tris[:, 2, :]
    vol6 = np.einsum("ij,ij->i", v0, np.cross(v1, v2))
    vol = float(np.sum(vol6) / 6.0)
    if vol < 0:
        vol6 = -vol6
        vol = -vol
    com = np.sum((vol6[:, None] / 24.0) * (v0 + v1 + v2), axis=0) / vol
    p0, p1, p2 = v0 - com, v1 - com, v2 - com
    s = p0 + p1 + p2
    w = (vol6 / 6.0) / 20.0
    C = (
        np.einsum("i,ij,ik->jk", w, s, s)
        + np.einsum("i,ij,ik->jk", w, p0, p0)
        + np.einsum("i,ij,ik->jk", w, p1, p1)
        + np.einsum("i,ij,ik->jk", w, p2, p2)
    )
    return vol, com, np.trace(C) * np.eye(3) - C


def build_acceptance_xml(spec: RobotSpec, payload_kg: float | None, obstacle: bool = False) -> ET.Element:
    root = ET.Element("mujoco", model=f"{spec.slug}-acceptance")
    ET.SubElement(root, "include", file="../robot.xml")
    ET.SubElement(
        root,
        "option",
        timestep="0.002",
        integrator="implicitfast",
        cone="elliptic",
        impratio="10",
        gravity="0 0 -9.81",
    )
    world = ET.SubElement(root, "worldbody")
    ET.SubElement(world, "light", pos="1 -2 3", dir="-0.2 0.5 -1")
    ET.SubElement(
        world,
        "geom",
        name="floor",
        type="plane",
        size="3 3 0.1",
        pos="0 0 -0.005",
        rgba="0.83 0.85 0.82 1",
    )
    if obstacle:
        # Place a rigid test block overlapping the forearm at the home pose
        ET.SubElement(
            world,
            "geom",
            name="acceptance_obstacle",
            type="box",
            pos="-0.24 -0.10 0.56" if spec.slug == "fairino-fr5" else "-0.38 -0.16 0.82",
            size="0.12 0.12 0.12",
            contype="1",
            conaffinity="1",
            condim="4",
            rgba="0.85 0.25 0.20 0.7",
        )
    metadata = json.loads((ASSETS / spec.slug / "joints.json").read_text())
    actuators = ET.SubElement(root, "actuator")
    for idx, jmeta in enumerate(metadata["joint_order"]):
        effort = jmeta["source_effort_nm"]
        ET.SubElement(
            actuators,
            "position",
            name=f"{jmeta['node']}__servo",
            joint=jmeta["node"],
            kp=str(SERVO_KP[idx]),
            kv=str(SERVO_KV[idx]),
            forcelimited="true",
            forcerange=f"-{effort} {effort}",
        )
    if payload_kg is not None and payload_kg > 0:
        # Attach rigid payload 60 mm beyond flange (matching UR5e/FANUC acceptance fixtures)
        # Note: MjSpec attaches this cleanly; in XML we use a welded-body sibling or attach via MjSpec.
        pass
    return root


def compile_acceptance_model(spec: RobotSpec, payload_kg: float, obstacle_pos: list[float] | None = None) -> tuple[mujoco.MjModel, str]:
    metadata = json.loads((ASSETS / spec.slug / "joints.json").read_text())
    mjspec = mujoco.MjSpec.from_file(str(ASSETS / spec.slug / "robot.xml"))
    mjspec.option.timestep = 0.002
    mjspec.option.integrator = mujoco.mjtIntegrator.mjINT_IMPLICITFAST
    mjspec.option.cone = mujoco.mjtCone.mjCONE_ELLIPTIC
    mjspec.option.impratio = 10.0
    mjspec.option.gravity = [0.0, 0.0, -9.81]
    mjspec.worldbody.add_geom(
        name="floor",
        type=mujoco.mjtGeom.mjGEOM_PLANE,
        size=[3.0, 3.0, 0.1],
        pos=[0.0, 0.0, -0.005],
        rgba=[0.83, 0.85, 0.82, 1.0],
    )
    if payload_kg > 0.0:
        flange = mjspec.body(f"{spec.slug}__flange")
        pb = flange.add_body(name="acceptance_payload", pos=[0.0, 0.0, 0.06])
        # Rigid 120 mm cube representing total attached tooling + payload mass
        side = 0.12
        i_cube = payload_kg * (side * side) / 6.0
        pb.mass = payload_kg
        pb.ipos = [0.0, 0.0, 0.0]
        pb.inertia = [i_cube, i_cube, i_cube]
        pb.explicitinertial = True
        pb.add_geom(
            name="acceptance_payload_visual",
            type=mujoco.mjtGeom.mjGEOM_BOX,
            size=[side / 2, side / 2, side / 2],
            contype=0,
            conaffinity=0,
            mass=0.0,
            rgba=[0.85, 0.55, 0.20, 0.85],
        )
    if obstacle_pos is not None:
        mjspec.worldbody.add_geom(
            name="acceptance_obstacle",
            type=mujoco.mjtGeom.mjGEOM_BOX,
            pos=obstacle_pos,
            size=[0.12, 0.12, 0.12],
            contype=1,
            conaffinity=1,
            condim=4,
            rgba=[0.85, 0.25, 0.20, 0.7],
        )
    for idx, jmeta in enumerate(metadata["joint_order"]):
        effort = float(jmeta["source_effort_nm"])
        act = mjspec.add_actuator(name=f"{jmeta['node']}__servo", target=jmeta["node"])
        act.set_to_position(kp=SERVO_KP[idx], kv=SERVO_KV[idx])
        act.trntype = mujoco.mjtTrn.mjTRN_JOINT
        act.forcelimited = True
        act.forcerange = [-effort, effort]
    model = mjspec.compile()
    return model, mjspec.to_xml()


def quintic(u: float) -> tuple[float, float]:
    u = float(np.clip(u, 0.0, 1.0))
    s = 10 * u**3 - 15 * u**4 + 6 * u**5
    ds = 30 * u**2 - 60 * u**3 + 30 * u**4
    return s, ds


def step_pd_ff(
    model: mujoco.MjModel,
    data: mujoco.MjData,
    q_target: np.ndarray,
    qd_target: np.ndarray,
) -> None:
    for i in range(6):
        kp = float(model.actuator_gainprm[i, 0])
        kv = float(-model.actuator_biasprm[i, 2])
        ff = float(data.qfrc_bias[i]) + kv * float(qd_target[i])
        data.ctrl[i] = float(q_target[i]) + ff / kp
    mujoco.mj_step(model, data)


def run_case(
    spec: RobotSpec,
    case_name: str,
    payload_kg: float,
    metadata: dict,
    acc_dir: Path,
) -> dict:
    model, xml_text = compile_acceptance_model(spec, payload_kg)
    (acc_dir / f"{case_name}.xml").write_text(xml_text, encoding="utf-8")
    data = mujoco.MjData(model)

    q_home = np.array(metadata["home_rad"], dtype=np.float64)
    delta = np.array([0.45, 0.18, -0.22, 0.25, 0.35, 0.50], dtype=np.float64)
    q_goal = q_home + delta
    flange_sid = model.site(f"{spec.slug}__flange").id
    wrist3_bid = model.body(f"{spec.slug}__wrist3_link").id

    data.qpos[:6] = q_home
    data.qvel[:6] = 0.0
    mujoco.mj_forward(model, data)

    sig = mujoco.mjtState.mjSTATE_INTEGRATION
    init_state = np.empty(mujoco.mj_stateSize(model, sig))
    mujoco.mj_getState(model, data, init_state, sig)
    (acc_dir / f"{case_name}-initial-state.json").write_text(
        json.dumps({"state": init_state.tolist()}, indent=2) + "\n", encoding="utf-8"
    )

    dt = float(model.opt.timestep)
    total_steps = 6000  # 12.0 s
    checkpoint_step = 2000  # 4.0 s
    checkpoint_state: np.ndarray | None = None

    peak_speed = np.zeros(6)
    peak_torque = np.zeros(6)
    peak_tracking = 0.0
    disturbance_peak = 0.0
    warnings_total = 0
    trace = []

    # Schedule:
    # 0.0-4.0s: quintic move q_home -> q_goal
    # 4.0-6.0s: hold at q_goal (with 30 N lateral wrist disturbance at 4.50-4.65s)
    # 6.0-10.0s: quintic move q_goal -> q_home
    # 10.0-12.0s: settle hold at q_home
    def target_at(t: float) -> tuple[np.ndarray, np.ndarray]:
        if t < 4.0:
            s, ds = quintic(t / 4.0)
            return q_home + s * delta, (ds / 4.0) * delta
        if t < 6.0:
            return q_goal, np.zeros(6)
        if t < 10.0:
            s, ds = quintic((t - 6.0) / 4.0)
            return q_goal - s * delta, -(ds / 4.0) * delta
        return q_home, np.zeros(6)

    for step in range(total_steps):
        t = step * dt
        q_t, qd_t = target_at(t)
        data.xfrc_applied[:] = 0.0
        in_dist = 4.50 <= t < 4.65
        if in_dist:
            data.xfrc_applied[wrist3_bid, 1] = 30.0  # 30 N lateral force on wrist
        step_pd_ff(model, data, q_t, qd_t)
        warnings_total += int(np.sum(data.warning.number))
        err = float(np.max(np.abs(data.qpos[:6] - q_t)))
        if 4.50 <= t <= 5.50:
            disturbance_peak = max(disturbance_peak, err)
        else:
            peak_tracking = max(peak_tracking, err)
        peak_speed = np.maximum(peak_speed, np.abs(data.qvel[:6]))
        peak_torque = np.maximum(peak_torque, np.abs(data.actuator_force[:6]))

        if step == checkpoint_step - 1:
            checkpoint_state = np.empty(mujoco.mj_stateSize(model, sig))
            mujoco.mj_getState(model, data, checkpoint_state, sig)
            (acc_dir / f"{case_name}-checkpoint.json").write_text(
                json.dumps({"step": checkpoint_step, "state": checkpoint_state.tolist()}, indent=2) + "\n",
                encoding="utf-8",
            )

        if step % 25 == 0:  # 240 samples at 20 Hz over 12s
            mujoco.mj_fwdPosition(model, data)
            trace.append(
                {
                    "step": step,
                    "time_s": round(t, 4),
                    "joints": [float(v) for v in data.qpos[:6]],
                    "flange_m": [float(v) for v in data.site_xpos[flange_sid]],
                }
            )

    data.xfrc_applied[:] = 0.0
    settled_err = float(np.max(np.abs(data.qpos[:6] - q_home)))
    hold_torque = [float(v) for v in data.actuator_force[:6]]
    final_qpos = data.qpos[:6].copy()
    (acc_dir / f"{case_name}-trace.json").write_text(json.dumps(trace, indent=2) + "\n", encoding="utf-8")

    # Verify exact checkpoint restoration in a fresh MjData instance
    assert checkpoint_state is not None
    data_res = mujoco.MjData(model)
    mujoco.mj_setState(model, data_res, checkpoint_state, sig)
    mujoco.mj_forward(model, data_res)
    for step in range(checkpoint_step, total_steps):
        t = step * dt
        q_t, qd_t = target_at(t)
        data_res.xfrc_applied[:] = 0.0
        if 4.50 <= t < 4.65:
            data_res.xfrc_applied[wrist3_bid, 1] = 30.0
        step_pd_ff(model, data_res, q_t, qd_t)
    resume_diff = float(np.max(np.abs(data_res.qpos[:6] - final_qpos)))

    # Unpowered gravity drop check (0.2 s with actuators disabled)
    data_grav = mujoco.MjData(model)
    data_grav.qpos[:6] = q_home
    data_grav.qvel[:6] = 0.0
    mujoco.mj_forward(model, data_grav)
    model_unpow, _ = compile_acceptance_model(spec, payload_kg)
    model_unpow.actuator_forcerange[:] = 0.0
    data_unpow = mujoco.MjData(model_unpow)
    data_unpow.qpos[:6] = q_home
    mujoco.mj_forward(model_unpow, data_unpow)
    for _ in range(100):  # 0.2 s
        mujoco.mj_step(model_unpow, data_unpow)
    unpowered_motion = float(abs(data_unpow.qpos[1] - q_home[1]))

    speed_limits = np.array([j["source_velocity_rad_s"] for j in metadata["joint_order"]])
    effort_caps = np.array([j["source_effort_nm"] for j in metadata["joint_order"]])
    speed_ok = bool(np.all(peak_speed <= speed_limits + 1e-9))
    torque_ok = bool(np.all(peak_torque <= effort_caps + 1e-6))

    return {
        "case": case_name,
        "payload_kg": payload_kg,
        "seconds": total_steps * dt,
        "engine_warnings": warnings_total,
        "hold_torque_nm": hold_torque,
        "peak_torque_nm": [float(v) for v in peak_torque],
        "peak_torque_pct_cap": [round(float(100.0 * peak_torque[i] / effort_caps[i]), 1) for i in range(6)],
        "peak_speed_rad_s": [float(v) for v in peak_speed],
        "peak_speed_pct_limit": [round(float(100.0 * peak_speed[i] / speed_limits[i]), 1) for i in range(6)],
        "peak_tracking_error_rad": peak_tracking,
        "disturbance_peak_error_rad": disturbance_peak,
        "settled_error_rad": settled_err,
        "resume_max_difference": resume_diff,
        "unpowered_shoulder_motion_rad": unpowered_motion,
        "within_speed_limits": speed_ok,
        "within_effort_caps": torque_ok,
        "passed": (
            warnings_total == 0
            and settled_err < 0.002
            and resume_diff < 1e-10
            and unpowered_motion > 0.005
            and speed_ok
            and torque_ok
        ),
    }


def verify_robot(slug: str, output: Path | None) -> None:
    if mujoco.__version__ != "4.0.0":
        raise RuntimeError(f"Expected MuJoCo 4.0.0, got {mujoco.__version__}")
    spec = next(r for r in ROBOTS if r.slug == slug)
    rdir = ASSETS / slug
    acc_dir = rdir / "acceptance" if output is None else output / slug
    acc_dir.mkdir(parents=True, exist_ok=True)
    metadata = json.loads((rdir / "joints.json").read_text())
    fidelity = json.loads((rdir / "fidelity.json").read_text())
    col_manifest = json.loads((rdir / "meshes/collision/manifest.json").read_text())

    model = mujoco.MjModel.from_xml_path(str(rdir / "robot.xml"))
    data = mujoco.MjData(model)

    # 1. Geometry, inertial, and STL validation report
    total_mass = float(np.sum(model.body_mass[1:]))
    inertia_checks = []
    tree = ET.parse(rdir / "robot.xml").getroot()
    corr_map = {c["link"]: c for c in fidelity["inertial_corrections"]}
    for body_el in tree.iter("body"):
        bname = body_el.get("name")
        link = bname.split("__", 1)[1]
        if link == "flange":
            continue
        inert_el = body_el.find("inertial")
        mass = float(inert_el.get("mass"))
        fi = [float(x) for x in inert_el.get("fullinertia").split()]
        I_prep = np.array([[fi[0], fi[3], fi[4]], [fi[3], fi[1], fi[5]], [fi[4], fi[5], fi[2]]])
        ev = np.sort(np.linalg.eigvalsh(I_prep))
        pd = bool(ev[0] > 0)
        tri = bool(ev[0] + ev[1] >= ev[2] - 1e-12)
        tris = read_stl_tris(VENDOR_MESHES / spec.source_name / f"{link}.STL")
        vol, _, I_unit = stl_unit_inertia(tris)
        I_stl = I_unit * (mass / vol)
        frob_prep = float(np.linalg.norm(I_prep / np.trace(I_prep) - I_stl / np.trace(I_stl)))
        frob_src = None
        if link in corr_map:
            si = corr_map[link]["source_inertia_kg_m2"]
            I_src = np.array([
                [si["ixx"], si["ixy"], si["ixz"]],
                [si["ixy"], si["iyy"], si["iyz"]],
                [si["ixz"], si["iyz"], si["izz"]],
            ])
            frob_src = float(np.linalg.norm(I_src / np.trace(I_src) - I_stl / np.trace(I_stl)))
        inertia_checks.append(
            {
                "link": link,
                "mass_kg": mass,
                "positive_definite": pd,
                "triangle_inequality": tri,
                "frob_norm_inertia_vs_stl_prepared": round(frob_prep, 4),
                "frob_norm_inertia_vs_stl_unrotated_source": round(frob_src, 4) if frob_src is not None else None,
            }
        )

    # Check collision hull vertex bounds (<=64)
    hull_verts = {}
    for mid in range(model.nmesh):
        mname = model.mesh(mid).name
        if mname.endswith("__collision"):
            gadr = int(model.mesh_graphadr[mid])
            hull_verts[mname] = int(model.mesh_graph[gadr]) if gadr >= 0 else -1
    max_hull_verts = max(hull_verts.values())

    # Check explicit flange frame matches nominal d6
    data.qpos[:] = metadata["home_rad"]
    mujoco.mj_forward(model, data)
    w3 = data.body(f"{slug}__wrist3_link")
    fl = data.site(f"{slug}__flange")
    d6 = FAIRINO_FLANGE_D6[spec.source_name]
    flange_err = float(np.linalg.norm(fl.xpos - (w3.xpos + w3.xmat.reshape(3, 3) @ [0, 0, d6])))

    # Reference poses for Three.js GLB cross-format verification
    ref_poses = []
    cad_links = [
        f"{slug}__{link}"
        for link in ("base_link", "shoulder_link", "upperarm_link", "forearm_link", "wrist1_link", "wrist2_link", "wrist3_link")
    ]
    for label, angles in REFERENCE_POSES:
        data.qpos[:] = angles
        mujoco.mj_forward(model, data)
        links_mat = {}
        for lname in cad_links:
            b = data.body(lname)
            m4 = np.eye(4)
            m4[:3, :3] = b.xmat.reshape(3, 3)
            m4[:3, 3] = b.xpos
            links_mat[lname] = m4.tolist()
        ref_poses.append({"pose": label, "angles": list(angles), "links": links_mat})
    (acc_dir / "reference-poses.json").write_text(json.dumps(ref_poses, indent=2) + "\n", encoding="utf-8")

    # Self-collision check: zero contacts at home/upright, real self-collision caught when folded into base/shoulder
    data.qpos[:] = metadata["home_rad"]
    mujoco.mj_forward(model, data)
    home_contacts = [c.dist for c in data.contact[: data.ncon] if c.dist < 0]

    # Search for a guaranteed folded self-collision inside valid joint limits
    self_col_found = None
    for j2_deg in (-90, -45, 0, 45):
        for j3_deg in (-160, -150, 150, 160):
            for j4_deg in (-180, -90, 0, 90):
                for j5_deg in (-120, 0, 120):
                    data.qpos[:] = np.radians([0, j2_deg, j3_deg, j4_deg, j5_deg, 0])
                    mujoco.mj_forward(model, data)
                    for c in range(data.ncon):
                        con = data.contact[c]
                        if con.dist < -0.002:
                            g1 = model.geom(con.geom1).name.split("__")[1]
                            g2 = model.geom(con.geom2).name.split("__")[1]
                            self_col_found = {
                                "pair": sorted([g1, g2]),
                                "penetration_mm": round(float(-con.dist * 1000.0), 2),
                                "pose_deg": [0, j2_deg, j3_deg, j4_deg, j5_deg, 0],
                            }
                            break
                    if self_col_found:
                        break
                if self_col_found:
                    break
            if self_col_found:
                break
        if self_col_found:
            break

    geometry_report = {
        "robot": slug,
        "mujoco": mujoco.__version__,
        "total_mass_kg": round(total_mass, 4),
        "flange_d6_m": d6,
        "flange_frame_error_m": flange_err,
        "collision_hulls": len(hull_verts),
        "max_hull_vertices": max_hull_verts,
        "contact_excludes": int(model.nexclude),
        "home_self_contacts": len(home_contacts),
        "self_collision_detection_verified": self_col_found,
        "prepared_com_issues": len(fidelity["prepared_issues"]),
        "collider_volume_summary": {
            link: {
                "hulls": len(info["parts"]),
                "single_hull_inflation": info["single_hull_inflation"],
                "decomposed_inflation": info["decomposed_inflation"],
            }
            for link, info in col_manifest["links"].items()
        },
        "inertia_checks": inertia_checks,
        "passed": (
            flange_err < 1e-12
            and max_hull_verts <= 64
            and model.nexclude == 1
            and len(home_contacts) == 0
            and len(fidelity["prepared_issues"]) == 0
            and all(c["positive_definite"] and c["triangle_inequality"] for c in inertia_checks)
        ),
    }
    (acc_dir / "geometry-report.json").write_text(json.dumps(geometry_report, indent=2) + "\n", encoding="utf-8")

    # 2. Physics acceptance: unloaded (0 kg) + rated payload (5 kg FR5 / 10 kg FR10)
    unloaded = run_case(spec, "unloaded", 0.0, metadata, acc_dir)
    loaded = run_case(spec, "loaded", float(spec.payload_kg), metadata, acc_dir)

    # 3. Obstacle contact check: shallow ~6 mm overlap against forearm top surface at home pose
    data.qpos[:] = metadata["home_rad"]
    mujoco.mj_forward(model, data)
    forearm_pos = data.body(f"{slug}__forearm_link").xipos.copy()
    obs_pos = (forearm_pos + np.array([0.0, 0.0, 0.165])).tolist()
    obs_model, obs_xml = compile_acceptance_model(spec, 0.0, obstacle_pos=obs_pos)
    (acc_dir / "obstacle.xml").write_text(obs_xml, encoding="utf-8")
    obs_data = mujoco.MjData(obs_model)
    obs_data.qpos[:6] = metadata["home_rad"]
    mujoco.mj_forward(obs_model, obs_data)
    peak_obs_force = 0.0
    obs_warnings = 0
    for _ in range(50):
        step_pd_ff(obs_model, obs_data, np.array(metadata["home_rad"]), np.zeros(6))
        obs_warnings += int(np.sum(obs_data.warning.number))
        for c in range(obs_data.ncon):
            con = obs_data.contact[c]
            n1 = obs_model.geom(con.geom1).name
            n2 = obs_model.geom(con.geom2).name
            if "acceptance_obstacle" in (n1, n2):
                f6 = np.zeros(6)
                mujoco.mj_contactForce(obs_model, obs_data, c, f6)
                peak_obs_force = max(peak_obs_force, float(abs(f6[0])))

    # 4. Worst-case horizontal static gravity torque envelope check
    env_spec = mujoco.MjSpec.from_file(str(rdir / "robot.xml"))
    env_spec.option.gravity = [0.0, 0.0, -9.81]
    fl_b = env_spec.body(f"{slug}__flange")
    pb = fl_b.add_body(name="env_payload", pos=[0.0, 0.0, 0.0])
    pb.mass = 1e-6
    pb.inertia = [1e-6, 1e-6, 1e-6]
    pb.explicitinertial = True
    env_m = env_spec.compile()
    env_d = mujoco.MjData(env_m)
    pbid = env_m.body("env_payload").id
    effort_caps = np.array([j["source_effort_nm"] for j in metadata["joint_order"]])
    envelope_cases = [
        ("unloaded_0kg", 0.0, 0.0),
        ("bakery_tray_clamp_4.5kg_250mm", 4.5, 0.25),
        (f"rated_{int(spec.payload_kg)}kg_0mm", float(spec.payload_kg), 0.0),
        (f"rated_{int(spec.payload_kg)}kg_150mm", float(spec.payload_kg), 0.15),
        (f"rated_{int(spec.payload_kg)}kg_300mm", float(spec.payload_kg), 0.30),
    ]
    static_envelope = []
    for label, m_kg, cog_z in envelope_cases:
        env_m.body_mass[pbid] = max(m_kg, 1e-9)
        env_m.body_ipos[pbid] = [0.0, 0.0, cog_z]
        mujoco.mj_setConst(env_m, env_d)
        worst = np.zeros(6)
        for j4 in (0.0, -math.pi / 2, math.pi / 2):
            for j5 in (0.0, -math.pi / 2, math.pi / 2):
                env_d.qpos[:6] = [0.0, 0.0, 0.0, j4, j5, 0.0]
                env_d.qvel[:] = 0.0
                mujoco.mj_forward(env_m, env_d)
                worst = np.maximum(worst, np.abs(env_d.qfrc_bias[:6]))
        static_envelope.append(
            {
                "condition": label,
                "peak_static_torque_nm": [round(float(v), 2) for v in worst],
                "pct_provisional_cap": [round(float(100.0 * worst[i] / effort_caps[i]), 1) for i in range(6)],
                "within_provisional_cap": bool(np.all(worst <= effort_caps + 1e-6)),
            }
        )

    physics_report = {
        "robot": slug,
        "mujoco": mujoco.__version__,
        "payload_kg": float(spec.payload_kg),
        "control": "Assumed PD servos with ideal model bias + velocity feed-forward; provisional effort caps",
        "disturbance": "30 N lateral wrist force for 0.15 s",
        "joint_dynamics": [
            {"joint": f"j{i + 1}", "damping": d, "armature": a, "frictionloss": f}
            for i, (d, a, f) in enumerate(joint_dynamics(spec))
        ],
        "cases": [unloaded, loaded],
        "obstacle_peak_normal_force_n": round(peak_obs_force, 2),
        "obstacle_warnings": obs_warnings,
        "static_horizontal_envelope": static_envelope,
        "passed": (
            geometry_report["passed"]
            and unloaded["passed"]
            and loaded["passed"]
            and peak_obs_force > 50.0
            and obs_warnings == 0
            and all(e["within_provisional_cap"] for e in static_envelope)
        ),
    }
    (acc_dir / "physics-report.json").write_text(json.dumps(physics_report, indent=2) + "\n", encoding="utf-8")
    print(
        f"[{slug}] geometry={geometry_report['passed']} unloaded={unloaded['passed']} "
        f"loaded({spec.payload_kg:.0f}kg)={loaded['passed']} "
        f"loaded_peak_J2={loaded['peak_torque_nm'][1]:.1f}Nm "
        f"settled_err={loaded['settled_error_rad']*1000:.4f}mrad "
        f"resume_diff={loaded['resume_max_difference']:.2e} "
        f"obs_force={peak_obs_force:.1f}N -> PASSED={physics_report['passed']}"
    )
    if not physics_report["passed"]:
        raise RuntimeError(f"Acceptance failed for {slug}: {json.dumps(physics_report, indent=2)}")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("models", nargs="+", choices=("fairino-fr5", "fairino-fr10"))
    parser.add_argument("--output", type=Path, help="Write a report folder per robot.")
    args = parser.parse_args()
    for slug in args.models:
        verify_robot(slug, args.output)


if __name__ == "__main__":
    main()
