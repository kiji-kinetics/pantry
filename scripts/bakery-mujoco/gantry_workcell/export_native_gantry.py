"""Export the Option A1/A2 Ceiling Gantry MuJoCo 4.0 native workcell for Rust/WASM.

Produces collision-only MuJoCo XML + verified initial state + manifest under
`assets/bakery-mujoco/gantry-workcell/`:
  - `native.xml`: Minimal collision-only MJCF for `crates/bakery-native` (native
    and Emscripten WASM), reusing the shared FAIRINO FR10 STL collision meshes.
  - `setup.json`: Verified starting integration state, joint seeds, station
    coordinates, and the SHA-256 of the Portal PBR visual GLB.
  - `manifest.json`: SHA-256 pin for `native.xml`, `setup.json`, referenced
    collision meshes, and the visual GLB.
"""

from __future__ import annotations

import hashlib
import json
import math
import os
import pathlib
import sys
import xml.etree.ElementTree as ET

import mujoco
import numpy as np

WORKSPACE_DIR = pathlib.Path(os.path.abspath(__file__)).parent
REPO_ROOT = WORKSPACE_DIR.parents[2]
for _p in (str(WORKSPACE_DIR), str(REPO_ROOT / "scripts/bakery-mujoco")):
  if _p not in sys.path:
    sys.path.insert(0, _p)

import bakery_orchestrator as bo  # noqa: E402
from export_native_appliances import strip_visual_meshes  # noqa: E402
import gantry_scene as gs  # noqa: E402

OUTPUT_DIR = REPO_ROOT / "assets/bakery-mujoco/gantry-workcell"
VISUAL_GLB_SHA256 = (
    "753e1737af01503d49ba33276c25c7089f8cf8d6dc2e263bcb6d93088dbd92d7"
)
# Expected canonical FAIRINO FR10 harmonic-drive parameters inherited directly from
# `assets/bakery-robots/fairino-fr10/robot.xml` (uncalibrated simulation estimates):
# (damping N·m·s/rad, armature kg·m^2, frictionloss N·m) for J1..J6.
FR10_HARMONIC_JOINT_DYNAMICS: tuple[tuple[float, float, float], ...] = (
    (6.5, 0.090, 1.20),
    (7.5, 0.110, 1.40),
    (5.5, 0.070, 1.00),
    (2.8, 0.035, 0.45),
    (2.4, 0.028, 0.35),
    (1.8, 0.022, 0.25),
)


def _fixed_rail_drop_q(q_stow: np.ndarray) -> np.ndarray:
  """Shoulder-pitch-first clearance pose so fixed-rail FR10 clears the overhead beam."""
  q_drop = q_stow.copy()
  q_drop[0] = math.radians(-68.0)
  q_drop[1] -= math.radians(52.0)
  q_drop[2] = math.radians(144.0)
  return q_drop
VISUAL_GLB_PATH = (
    REPO_ROOT
    / "apps/portal/public/bakery-physics/visuals"
    / f"{VISUAL_GLB_SHA256}.glb"
)
# Parked below floor in nominal mode; moved into Slot #7 in blocked-rack fault.
OBSTACLE_PARKED_POS = (0.0, 0.0, -5.0)
OBSTACLE_BLOCKED_POS = (
    gs.COOLING_SLOT7_WORLD[0],
    gs.COOLING_SLOT7_WORLD[1],
    gs.COOLING_SLOT7_WORLD[2] + 0.055,
)
OVEN_RAIL_LOCAL_Z = (0.185, 0.265, 0.345, 0.425)
OVEN_RAIL_POSITIONS = tuple(
    (gs.OVEN_POS[0] - 0.09, gs.OVEN_POS[1] - 0.14, gs.OVEN_POS[2] + rz + 0.0005)
    for rz in OVEN_RAIL_LOCAL_Z
)
COOLING_SLOT_NUMBERS = (5, 6, 7, 8)
COOLING_SLOT_POSITIONS = tuple(
    (gs.COOLING_RACK_POS[0], 0.02, 0.24 + slot * 0.145 + 0.004 + 0.0005)
    for slot in COOLING_SLOT_NUMBERS
)
TRAY_PREFIXES = ("tray/", "tray2/", "tray3/", "tray4/")
TRAY_PARK_POSITIONS = (
    (-0.90, 20.0, 0.0005),
    (-0.30, 20.0, 0.0005),
    (0.30, 20.0, 0.0005),
    (0.90, 20.0, 0.0005),
)


def _sha256(path: pathlib.Path) -> str:
  return hashlib.sha256(path.read_bytes()).hexdigest()


def _write_json(path: pathlib.Path, value: object) -> None:
  path.write_text(json.dumps(value, indent=2, allow_nan=False) + "\n")


def export_native_gantry() -> None:
  OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
  if not VISUAL_GLB_PATH.exists():
    raise FileNotFoundError(
        f"Missing Portal gantry visual GLB: {VISUAL_GLB_PATH}"
    )
  if _sha256(VISUAL_GLB_PATH) != VISUAL_GLB_SHA256:
    raise RuntimeError(f"Visual GLB SHA-256 mismatch at {VISUAL_GLB_PATH}")

  cfg = gs.GantrySceneConfig(
      scene_mode="workcell",
      robot_model="fairino-fr10",
      ceiling_enclosure="direct_ceiling",
      pastry_load=True,
  )
  spec = gs.build_gantry_workcell_spec(cfg)

  # Phase 3 contact solver fidelity: elliptic friction cone + impratio=10
  # (keeps browser WASM solve-time delta well under +25%; offline gauntlet adds noslip_iterations=3)
  spec.option.cone = mujoco.mjtCone.mjCONE_ELLIPTIC
  spec.option.impratio = 10.0
  spec.option.noslip_iterations = 0

  # Verify FAIRINO FR10 inherits canonical harmonic-drive damping, rotor inertia,
  # and stiction directly from `assets/bakery-robots/fairino-fr10/robot.xml`.
  rdef_fr10 = gs.ROBOT_DEFS["fairino-fr10"]
  for jname, (damp, arm, floss) in zip(rdef_fr10.joints, FR10_HARMONIC_JOINT_DYNAMICS):
    j_el = spec.joint(f"arm/{jname}")
    got_damp = float(j_el.damping[0]) if hasattr(j_el.damping, "__len__") else float(j_el.damping)
    got_arm = float(j_el.armature)
    got_floss = float(j_el.frictionloss[0]) if hasattr(j_el.frictionloss, "__len__") else float(j_el.frictionloss)
    if (
        not math.isclose(got_damp, damp, rel_tol=1e-6, abs_tol=1e-9)
        or not math.isclose(got_arm, arm, rel_tol=1e-6, abs_tol=1e-9)
        or not math.isclose(got_floss, floss, rel_tol=1e-6, abs_tol=1e-9)
    ):
      raise RuntimeError(
          f"Canonical FR10 joint dynamics mismatch on {jname}: "
          f"got ({got_damp}, {got_arm}, {got_floss}), "
          f"expected ({damp}, {arm}, {floss})"
      )

  # 6-axis wrist force/torque sensors on the tool grasp site (flange reaction wrench)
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

  # Add a mocap obstacle body for the `blocked-rack` fault case.
  obs_body = spec.worldbody.add_body(
      name="gantry_rack_obstacle",
      pos=list(OBSTACLE_PARKED_POS),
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

  # Attach 3 additional independent freejoint trays (trays 2..4) for full
  # 4-tray Plan 24 oven shifts; parked calmly on bakery_floor at Y=+20 m when
  # inactive so they never penetrate the z=0 plane half-space.
  for extra_idx, prefix in enumerate(TRAY_PREFIXES[1:], start=1):
    extra_spec = mujoco.MjSpec.from_file(str(gs.TRAY_MODEL_XML))
    extra_root = extra_spec.worldbody.first_body()
    extra_root.add_freejoint(name="tray_free")
    extra_frame = spec.worldbody.add_frame(pos=list(TRAY_PARK_POSITIONS[extra_idx]))
    spec.attach(extra_spec, frame=extra_frame, prefix=prefix)

  # Add touch sensors for Oven Rails #1, #3, and #4 (Rail #2 already exists).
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

  # Low-profile 8 mm stainless clamp finger bars (top +33 mm vs +45 mm) give
  # Maruzen MBCO-4ME top Rail #4 (65 mm roof clearance) a robust 14 mm vertical
  # margin above the tray rim and below the chamber ceiling.
  for side in ("left", "right"):
    finger = spec.geom(f"arm/grip/clamp_finger_{side}")
    finger.pos[2] = 0.029
    finger.size[2] = 0.004

  # Material-differentiated contact pairs (uncalibrated-assumed, KIT-02):
  # - Aluminum tray deck on brushed stainless oven/rack/cradle rails: mu = 0.24
  # - High-temp ribbed silicone clamp pads on tray rims: mu = 1.05 (compliant elastomer)
  # - Stainless gripper fork tines under aluminum tray deck: mu = 0.32
  rail_geoms = [
      *(f"oven/mbco4_rail_{r}_{s}_ledge_col" for r in (1, 2, 3, 4) for s in ("left", "right")),
      *(f"rack_rail_col_{lvl}_{s}" for lvl in (5, 6, 7, 8) for s in ("l", "r")),
      "prep_cradle_rail_col_l",
      "prep_cradle_rail_col_r",
  ]
  for prefix in TRAY_PREFIXES:
    deck = f"{prefix}mbco4_tray_deck_col"
    for rgeom in rail_geoms:
      spec.add_pair(
          geomname1=deck,
          geomname2=rgeom,
          condim=4,
          friction=[0.24, 0.24, 0.008, 0.002, 0.002],
          solref=[0.003, 0.90],
          solimp=[0.95, 0.99, 0.001, 0.5, 2.0],
      )
    for side in ("left", "right"):
      spec.add_pair(
          geomname1=deck,
          geomname2=f"arm/grip/clamp_fork_{side}",
          condim=4,
          friction=[0.32, 0.32, 0.010, 0.002, 0.002],
          solref=[0.004, 1.0],
          solimp=[0.95, 0.99, 0.001, 0.5, 2.0],
      )
      for rim in ("front", "rear", "left", "right"):
        spec.add_pair(
            geomname1=f"{prefix}mbco4_tray_{rim}_rim_col",
            geomname2=f"arm/grip/clamp_pad_{side}",
            condim=4,
            friction=[1.05, 1.05, 0.025, 0.005, 0.005],
            solref=[0.007, 1.0],
            solimp=[0.95, 0.99, 0.001, 0.5, 2.0],
        )

  # Bake the stiff Plan 24 orchestrator servo gains directly into the XML.
  for idx, (kp, kv, fmax) in enumerate(bo.ORCH_ARM_SERVO_SPECS, start=1):
    act = spec.actuator(f"arm_j{idx}_act")
    act.gainprm[0] = kp
    act.biasprm[1] = -kp
    act.biasprm[2] = -kv
    act.forcerange = [-fmax, fmax]

  original = spec.compile()
  xml = ET.fromstring(spec.to_xml())

  # Bake compiled inertia onto every non-world body so stripping visual geoms
  # preserves exact body_mass and body_inertia invariance.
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

  # Strip purely visual geoms (non-colliding), unused meshes, materials,
  # textures, lights, and cameras so the WASM physics model stays minimal.
  strip_visual_meshes(xml, original)
  for parent in list(xml.iter()):
    for child in list(parent):
      if child.tag in ("light", "camera"):
        parent.remove(child)
      elif child.tag == "geom":
        gname = child.get("name")
        gid = (
            mujoco.mj_name2id(original, mujoco.mjtObj.mjOBJ_GEOM, gname)
            if gname
            else -1
        )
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

  # Resolve the 7 shared FAIRINO FR10 STL collision meshes relative to OUTPUT_DIR.
  dependencies: set[pathlib.Path] = set()
  fr10_dir = REPO_ROOT / "assets/bakery-robots/fairino-fr10"
  for mesh in xml.findall("./asset/mesh"):
    source = mesh.get("file")
    if source is None:
      continue
    resolved = pathlib.Path(os.path.normpath(fr10_dir / source))
    if not resolved.exists():
      raise FileNotFoundError(f"Missing collision mesh: {resolved}")
    dependencies.add(resolved)
    mesh.set("file", os.path.relpath(resolved, OUTPUT_DIR))
    mesh.set(
        "content_type",
        "model/stl" if resolved.suffix.lower() == ".stl" else "model/obj",
    )

  # Keep XML deterministic across exports.
  for element in xml.iter():
    attributes = sorted(element.attrib.items())
    element.attrib.clear()
    element.attrib.update(attributes)

  xml_path = OUTPUT_DIR / "native.xml"
  ET.indent(xml)
  xml_path.write_text(ET.tostring(xml, encoding="unicode") + "\n")

  # Verify compiled physics invariance against the original spec.
  model = mujoco.MjModel.from_xml_path(str(xml_path))
  for field in ("body_mass", "body_inertia", "qpos0", "dof_damping"):
    if not np.allclose(
        getattr(original, field), getattr(model, field), rtol=1e-5, atol=1e-9
    ):
      diff = np.abs(getattr(original, field) - getattr(model, field))
      worst = int(np.argmax(diff))
      raise RuntimeError(
          f"Native gantry export changed {field} (max diff={diff.flat[worst]:.3e}, idx={worst})"
      )

  # Build clean starting state at Prep stow pose (with tray staged on prep cradle).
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

  q_stow = np.radians(rdef.slot_stow_deg)
  q_drop = _fixed_rail_drop_q(q_stow)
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

  data = mujoco.MjData(model)
  mujoco.mj_resetData(model, data)
  data.qpos[rail_qadr] = orch.rx_prep
  for k, jid in enumerate(arm_jids):
    data.qpos[int(model.jnt_qposadr[jid])] = q_stow[k]
  data.qpos[int(model.jnt_qposadr[clamp_jid])] = bo.CLAMP_OPEN_M
  data.qpos[int(model.jnt_qposadr[door_jid])] = 0.0
  tray_jid = model.joint("tray/tray_free").id
  tray_qadr = int(model.jnt_qposadr[tray_jid])
  data.qpos[tray_qadr : tray_qadr + 3] = gs.PREP_TRAY_WORLD
  data.qpos[tray_qadr + 3 : tray_qadr + 7] = (1.0, 0.0, 0.0, 0.0)
  for extra_idx, prefix in enumerate(TRAY_PREFIXES[1:], start=1):
    ejid = model.joint(f"{prefix}tray_free").id
    eqadr = int(model.jnt_qposadr[ejid])
    data.qpos[eqadr : eqadr + 3] = TRAY_PARK_POSITIONS[extra_idx]
    data.qpos[eqadr + 3 : eqadr + 7] = (1.0, 0.0, 0.0, 0.0)
  mujoco.mj_forward(model, data)

  sig = mujoco.mjtState.mjSTATE_INTEGRATION
  initial_state = np.empty(mujoco.mj_stateSize(model, sig))
  mujoco.mj_getState(model, data, initial_state, sig)

  # Smoke-verify full_bake_cycle directly on the exported collision-only XML!
  oven_rec = None
  rack_rec = None
  total_steps = int(round((total_s + 1.0) / model.opt.timestep))
  oven_door_aid = model.actuator("oven_door_act").id
  oven_handle_aid = model.actuator("oven_handle_act").id
  oven_fan_aid = model.actuator("oven_fan_act").id
  oven_damper_aid = model.actuator("oven_damper_act").id
  for step in range(total_steps):
    t = step * model.opt.timestep
    rx, rv, q_t, qd_t, clamp_m, door_deg, fan_rad_s, damper_deg, label, _ = (
        bo.BakeryTaskOrchestrator.sample_plan(plan, t)
    )
    data.ctrl[oven_door_aid] = math.radians(door_deg)
    data.ctrl[oven_handle_aid] = 0.0
    data.ctrl[oven_fan_aid] = float(fan_rad_s)
    data.ctrl[oven_damper_aid] = math.radians(damper_deg)
    data.ctrl[clamp_aid] = float(clamp_m)
    rail_ff = (
        float(data.qfrc_bias[rail_dadr]) + gs.RAIL_SERVO_KV * float(rv)
    ) / gs.RAIL_SERVO_KP
    data.ctrl[rail_aid] = float(
        np.clip(rx + rail_ff, gs.RAIL_TRAVEL_RANGE[0], gs.RAIL_TRAVEL_RANGE[1])
    )
    tau_pay = bo.compute_payload_gravity_ff(
        model, data, ee_sid, arm_dofs, carrying=(clamp_m < 0.0)
    )
    for k, aid in enumerate(arm_aids):
      kp, kv, _ = bo.ORCH_ARM_SERVO_SPECS[k]
      ff = (
          float(data.qfrc_bias[arm_dofs[k]])
          + float(tau_pay[k])
          + kv * float(qd_t[k])
      ) / kp
      data.ctrl[aid] = float(q_t[k] + ff)
    mujoco.mj_step(model, data)
    if oven_rec is None and label.startswith("Oven: Baking"):
      oven_rec = bo.verify_tray_at_station(
          "load_oven",
          "oven_rail2",
          gs.OVEN_RAIL2_WORLD,
          bo.measure_tray_state(model, data),
          require_oven_touch=True,
      )
  rack_rec = bo.verify_tray_at_station(
      "unload_to_rack",
      "cooling_rack_slot7",
      gs.COOLING_SLOT7_WORLD,
      bo.measure_tray_state(model, data),
      require_rack_slot7=True,
  )
  if oven_rec is None or not oven_rec.passed:
    raise RuntimeError(f"Exported XML failed oven verification: {oven_rec}")
  if not rack_rec.passed:
    raise RuntimeError(f"Exported XML failed rack verification: {rack_rec}")
  print(
      f"Verified native.xml full_bake_cycle ({total_s:.1f}s): "
      f"oven_err={oven_rec.pos_err_mm:.1f}mm ({oven_rec.oven_rail2_touch_n:.1f}N), "
      f"rack_err={rack_rec.pos_err_mm:.1f}mm ({rack_rec.rack_slot7_contacts} contacts)"
  )

  setup_path = OUTPUT_DIR / "setup.json"
  _write_json(
      setup_path,
      {
          "initialState": initial_state.tolist(),
          "qStow": q_stow.tolist(),
          "qDrop": q_drop.tolist(),
          "qSeed": seed_q.tolist(),
          "prepTrayPos": list(gs.PREP_TRAY_WORLD),
          "ovenRail2Pos": list(gs.OVEN_RAIL2_WORLD),
          "ovenRailPositions": [list(p) for p in OVEN_RAIL_POSITIONS],
          "coolingSlot7Pos": list(gs.COOLING_SLOT7_WORLD),
          "coolingSlotPositions": [list(p) for p in COOLING_SLOT_POSITIONS],
          "trayParkPositions": [list(p) for p in TRAY_PARK_POSITIONS],
          "railTravelRange": list(gs.RAIL_TRAVEL_RANGE),
          "obstacleParkedPos": list(OBSTACLE_PARKED_POS),
          "obstacleBlockedPos": list(OBSTACLE_BLOCKED_POS),
          "visualGlbSha256": VISUAL_GLB_SHA256,
      },
  )

  dependencies.update((xml_path, setup_path))
  manifest = {
      str(path.relative_to(REPO_ROOT)): _sha256(path)
      for path in sorted(dependencies)
  }
  manifest[str(VISUAL_GLB_PATH.relative_to(REPO_ROOT))] = VISUAL_GLB_SHA256
  manifest_path = OUTPUT_DIR / "manifest.json"
  _write_json(manifest_path, manifest)
  print(f"Wrote {xml_path.relative_to(REPO_ROOT)} ({xml_path.stat().st_size} B)")
  print(f"Wrote {setup_path.relative_to(REPO_ROOT)}")
  print(f"Wrote {manifest_path.relative_to(REPO_ROOT)}")

  import export_gantry_kinematics  # noqa: E402

  export_gantry_kinematics.main()


if __name__ == "__main__":
  export_native_gantry()
