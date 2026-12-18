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
import hashlib
import json
import math
import os
import pathlib
import subprocess
import sys
import tempfile
import time
import xml.etree.ElementTree as ET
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
from export_native_appliances import strip_visual_meshes  # noqa: E402
import gantry_scene as gs  # noqa: E402

DEFAULT_NATIVE_BINARY = REPO_ROOT / "crates/bakery-native/target/release/bakery-native"
DEFAULT_SETUP_JSON = REPO_ROOT / "assets/bakery-mujoco/gantry-workcell/setup.json"


def deterministic_seed(tier: str, episode: int, salt: int = 20261214) -> int:
    """Process-independent 32-bit CRN seed (replaces randomized Python hash())."""
    digest = hashlib.sha256(f"{tier}:{episode}:{salt}".encode("utf-8")).digest()
    return int.from_bytes(digest[:4], "big")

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


def sample_perturbation(tier: str, seed: int, episode: int = 0) -> Perturbation:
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
    fault = "closed_door" if (episode % 2 == 0) else "dead_gripper"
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

    # Match the native GantryEngine schema (mocap obstacle, parked extra trays,
    # and all 4 rail touch sensors) so the production Rust controller loads this
    # perturbed high-fi model directly without a second Python controller.
    obs_body = spec.worldbody.add_body(
        name="gantry_rack_obstacle",
        pos=list(eng.OBSTACLE_PARKED_POS),
        mocap=True,
    )
    obs_body.add_geom(
        name="gantry_rack_obstacle_box",
        type=mujoco.mjtGeom.mjGEOM_BOX,
        size=[0.18, 0.12, 0.045],
        contype=1,
        conaffinity=1,
        rgba=[0.78, 0.28, 0.22, 1.0],
    )
    for extra_idx, prefix in enumerate(eng.TRAY_PREFIXES[1:], start=1):
        extra_spec = mujoco.MjSpec.from_file(str(gs.TRAY_MODEL_XML))
        extra_root = extra_spec.worldbody.first_body()
        extra_root.add_freejoint(name="tray_free")
        extra_frame = spec.worldbody.add_frame(pos=list(eng.TRAY_PARK_POSITIONS[extra_idx]))
        spec.attach(extra_spec, frame=extra_frame, prefix=prefix)
    oven_body = spec.body("oven/mbco4_oven")
    for rail_num, rz in ((1, 0.185), (3, 0.345), (4, 0.425)):
        site_name = f"oven/mbco4_rail{rail_num}_touch_site"
        oven_body.add_site(
            name=site_name,
            type=mujoco.mjtGeom.mjGEOM_BOX,
            pos=[-0.09, -0.14, rz],
            size=[0.205, 0.152, 0.0035],
            group=4,
            rgba=[0.15, 0.80, 0.85, 0.35],
        )
        spec.add_sensor(
            name=f"oven/mbco4_rail{rail_num}_touch",
            type=mujoco.mjtSensor.mjSENS_TOUCH,
            objtype=mujoco.mjtObj.mjOBJ_SITE,
            objname=site_name,
        )

    return spec


def write_episode_xml(spec: mujoco.MjSpec, out_path: pathlib.Path) -> None:
    """Compile and export a perturbed high-fi MjSpec to collision-only XML for bakery-native."""
    original = spec.compile()
    xml = ET.fromstring(spec.to_xml())

    # Bake compiled inertias so stripping purely visual geoms preserves exact dynamics.
    for body_el in xml.iter("body"):
        bname = body_el.get("name")
        if not bname:
            continue
        bid = mujoco.mj_name2id(original, mujoco.mjtObj.mjOBJ_BODY, bname)
        if bid <= 0:
            continue
        if body_el.find("inertial") is None:
            mass = float(original.body_mass[bid])
            ipos = original.body_ipos[bid]
            iquat = original.body_iquat[bid]
            inertia = original.body_inertia[bid]
            if mass > 0.0 and np.all(inertia > 0.0):
                inertial = ET.Element(
                    "inertial",
                    {
                        "pos": " ".join(f"{v:.17g}" for v in ipos),
                        "quat": " ".join(f"{v:.17g}" for v in iquat),
                        "mass": f"{mass:.17g}",
                        "diaginertia": " ".join(f"{v:.17g}" for v in inertia),
                    },
                )
                body_el.insert(0, inertial)

    strip_visual_meshes(xml, original)
    for parent in list(xml.iter()):
        for child in list(parent):
            if child.tag in ("light", "camera"):
                parent.remove(child)
            elif child.tag == "geom":
                gname = child.get("name")
                gid = mujoco.mj_name2id(original, mujoco.mjtObj.mjOBJ_GEOM, gname) if gname else -1
                if gid >= 0 and original.geom_contype[gid] == 0 and original.geom_conaffinity[gid] == 0:
                    parent.remove(child)

    used_meshes = {g.get("mesh") for g in xml.iter("geom") if g.get("mesh")}
    asset = xml.find("asset")
    if asset is not None:
        for item in list(asset):
            if item.tag == "mesh" and item.get("name") not in used_meshes:
                asset.remove(item)
            elif item.tag in ("material", "texture"):
                asset.remove(item)
    for geom in xml.iter("geom"):
        geom.attrib.pop("material", None)
    for visual in list(xml.findall("visual")):
        xml.remove(visual)

    fr10_dir = REPO_ROOT / "assets/bakery-robots/fairino-fr10"
    for mesh in xml.findall("./asset/mesh"):
        source = mesh.get("file")
        if source is None:
            continue
        resolved = pathlib.Path(os.path.normpath(fr10_dir / source))
        if not resolved.exists():
            raise FileNotFoundError(f"Missing collision mesh: {resolved}")
        mesh.set("file", str(resolved))
        mesh.set(
            "content_type",
            "model/stl" if resolved.suffix.lower() == ".stl" else "model/obj",
        )

    out_path.write_text(ET.tostring(xml, encoding="unicode") + "\n", encoding="utf-8")


def run_episode(
    pert: Perturbation,
    *,
    compliant_mode: bool,
    export_rollout_fps: int = 0,
    native_binary: pathlib.Path = DEFAULT_NATIVE_BINARY,
) -> dict[str, Any]:
    """Run one 500 Hz high-fi full_bake_cycle episode via the production Rust controller."""
    if not native_binary.exists():
        raise FileNotFoundError(
            f"Missing bakery-native binary at {native_binary}. "
            "Build it first or pass --native-binary / BAKERY_NATIVE_BINARY."
        )
    spec = build_highfi_gantry_spec(pert)
    with tempfile.TemporaryDirectory(prefix="gantry-gauntlet-") as tmp:
        tmp_dir = pathlib.Path(tmp)
        xml_path = tmp_dir / "episode.xml"
        req_path = tmp_dir / "request.json"
        out_path = tmp_dir / "result.json"
        write_episode_xml(spec, xml_path)
        req_payload = {
            "xmlPath": str(xml_path),
            "setupPath": str(DEFAULT_SETUP_JSON),
            "tier": pert.tier,
            "seed": pert.seed,
            "compliantMode": compliant_mode,
            "optionA2": False,
            "trayDxM": pert.tray_dx_m,
            "trayDyM": pert.tray_dy_m,
            "trayYawRad": pert.tray_yaw_rad,
            "trayDzWarpM": pert.tray_dz_warp_m,
            "massScale": pert.mass_scale,
            "delaySteps": pert.delay_steps,
            "midTransitBumpN": pert.mid_transit_bump_n,
            "fault": pert.fault,
            "exportRolloutFps": export_rollout_fps,
        }
        req_path.write_text(json.dumps(req_payload, indent=2) + "\n", encoding="utf-8")
        proc = subprocess.run(
            [
                str(native_binary),
                "--root",
                str(REPO_ROOT),
                "--output",
                str(out_path),
                "gantry-gauntlet",
                str(req_path),
            ],
            capture_output=True,
            text=True,
            check=False,
        )
        if proc.returncode != 0:
            raise RuntimeError(
                f"bakery-native gantry-gauntlet failed (code {proc.returncode}):\n"
                f"STDOUT: {proc.stdout}\nSTDERR: {proc.stderr}"
            )
        return json.loads(out_path.read_text(encoding="utf-8"))


def main() -> int:
    parser = argparse.ArgumentParser(description="Kiji Gantry High-Fi Offline T0-T4 CRN Gauntlet")
    parser.add_argument("--tiers", default="T0,T1,T2,T3,T4", help="Comma-separated tiers to run.")
    parser.add_argument("--episodes", type=int, default=2, help="Episodes per tier (CRN paired).")
    parser.add_argument(
        "--native-binary",
        type=pathlib.Path,
        default=pathlib.Path(os.environ.get("BAKERY_NATIVE_BINARY", str(DEFAULT_NATIVE_BINARY))),
        help="Path to bakery-native release binary.",
    )
    parser.add_argument("--out-json", type=pathlib.Path, help="Output JSON report path.")
    parser.add_argument("--export-rollout", type=pathlib.Path, help="Write T0 60 Hz rollout JSON for Cycles replay.")
    parser.add_argument(
        "--require-baseline",
        action="store_true",
        help="Also require baseline_stiff ablation episodes to pass for exit code 0.",
    )
    args = parser.parse_args()

    t0_wall = time.perf_counter()
    tiers = [t.strip() for t in args.tiers.split(",") if t.strip()]
    if args.episodes < 1 or not tiers or set(tiers) - {"T0", "T1", "T2", "T3", "T4"}:
        parser.error("Choose one or more tiers T0–T4 and a positive episode count.")
    results: list[dict[str, Any]] = []
    rollout_payload = None

    for tier in tiers:
        n_eps = 1 if tier == "T0" else args.episodes
        for ep in range(n_eps):
            seed = deterministic_seed(tier, ep)
            pert = sample_perturbation(tier, seed, ep)
            for compliant in (False, True):
                want_rollout = args.export_rollout is not None and tier == "T0" and compliant and rollout_payload is None
                res = run_episode(
                    pert,
                    compliant_mode=compliant,
                    export_rollout_fps=60 if want_rollout else 0,
                    native_binary=args.native_binary,
                )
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

    required = (
        results
        if args.require_baseline
        else [result for result in results if result["controller"] == "compliant_admittance"]
    )
    report = {
        "wall_time_s": round(time.perf_counter() - t0_wall, 2),
        "required_controller": "all" if args.require_baseline else "compliant_admittance",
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
    return 0 if required and all(result["passed"] for result in required) else 1


if __name__ == "__main__":
    raise SystemExit(main())
