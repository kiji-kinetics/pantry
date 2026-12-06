"""Export the Plan 24 coupled two-arm FR10 + Maruzen MBCO-4ME workcell for Rust/WASM.

Produces collision-only MuJoCo XML + verified initial state + manifest under
`assets/bakery-mujoco/two-arm-workcell/`:
  - `native.xml`: Minimal collision-only MJCF for `crates/bakery-native` (native
    and Emscripten WASM), reusing the shared FAIRINO FR10 STL collision meshes.
  - `setup.json`: Verified starting integration state, solved standby joint
    seeds for both FR10 arms, station coordinates, and geometry snapshot.
  - `manifest.json`: SHA-256 pin for `native.xml`, `setup.json`, and all
    referenced FR10 collision meshes.
"""

from __future__ import annotations

import ctypes
import hashlib
import json
import os
import sys
import xml.etree.ElementTree as ET
from pathlib import Path

import mujoco
import numpy as np

ROBOTS_DIR = Path(__file__).resolve().parent
REPO_ROOT = ROBOTS_DIR.parents[1]
STUDIO_DIR = ROBOTS_DIR.parent / "bakery-mujoco/studio_workcell"
for _p in (str(ROBOTS_DIR), str(STUDIO_DIR), str(REPO_ROOT / "scripts/bakery-mujoco")):
    if _p not in sys.path:
        sys.path.insert(0, _p)

import workcell_scene as ws  # noqa: E402
from export_native_appliances import strip_visual_meshes  # noqa: E402
from native_asset_snapshot import pose  # noqa: E402
from spanner_workcell import MBCO4_DIR, MBCO4_GLB, SPANNER_OPEN_M  # noqa: E402
from two_arm_workcell import (  # noqa: E402
    BAKED_TRAY_RAIL2_POS,
    COBOT1_BASE_POS,
    COBOT2_BASE_POS,
    COOLING_RACK_POS,
    COOLING_RACK_Z,
    FRESH_TRAY_POS,
    CoupledArmRig,
    compose_two_arm_oven_cell,
)
from verify_two_arm_cell import _build_legs, _solve_standby_q  # noqa: E402
from workcell import ASSETS  # noqa: E402

OUTPUT_DIR = REPO_ROOT / "assets/bakery-mujoco/two-arm-workcell"


def _sha256(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def _write_json(path: Path, value: object) -> None:
    path.write_text(json.dumps(value, indent=2, allow_nan=False) + "\n", encoding="utf-8")


def export_native_two_arm() -> None:
    if mujoco.__version__ != "4.0.0":
        raise RuntimeError("Asset serialization is pinned to MuJoCo 4.0.0.")
    library = next(Path(mujoco.__file__).parent.glob("libmujoco.*"))
    native = ctypes.CDLL(str(library))
    native._mjPRIVATE__set_xml_precision.argtypes = [ctypes.c_int]
    native._mjPRIVATE__set_xml_precision.restype = None
    native._mjPRIVATE__set_xml_precision(17)

    OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
    spec = compose_two_arm_oven_cell(door_angle_rad=1.90)
    original = spec.compile()
    xml = ET.fromstring(spec.to_xml())

    strip_visual_meshes(xml, original)
    for parent in list(xml.iter()):
        for child in list(parent):
            if child.tag in ("light", "camera"):
                parent.remove(child)

    used_meshes = {geom.get("mesh") for geom in xml.iter("geom")}
    asset = xml.find("asset")
    if asset is not None:
        for item in list(asset):
            if item.tag == "mesh" and item.get("name") not in used_meshes:
                asset.remove(item)
            elif item.tag in ("material", "texture"):
                asset.remove(item)
    for geom in xml.iter("geom"):
        geom.attrib.pop("material", None)

    dependencies: set[Path] = set()
    for mesh in xml.findall("./asset/mesh"):
        source = mesh.get("file")
        if source is None:
            continue
        mesh_name = mesh.get("name", "")
        is_fr10 = "fairino-fr10__" in mesh_name
        base = ASSETS / "fairino-fr10" if is_fr10 else MBCO4_DIR
        path = Path(os.path.normpath(base / source))
        if not path.exists():
            raise FileNotFoundError(f"Referenced collision mesh missing: {path}")
        dependencies.add(path)
        mesh.set("file", os.path.relpath(path, OUTPUT_DIR))
        mesh.set(
            "content_type",
            "model/stl" if path.suffix.lower() == ".stl" else "model/obj",
        )

    for element in xml.iter():
        attributes = sorted(element.attrib.items())
        element.attrib.clear()
        element.attrib.update(attributes)

    xml_path = OUTPUT_DIR / "native.xml"
    ET.indent(xml)
    xml_path.write_text(ET.tostring(xml, encoding="unicode") + "\n", encoding="utf-8")

    model = mujoco.MjModel.from_xml_path(str(xml_path))
    for field in ("body_mass", "body_inertia", "qpos0", "dof_damping"):
        if not np.allclose(
            getattr(original, field), getattr(model, field), rtol=1e-10, atol=1e-12
        ):
            raise RuntimeError(f"Two-arm export changed {field}")

    data = mujoco.MjData(model)
    rig1 = CoupledArmRig(model, "cobot1_")
    rig2 = CoupledArmRig(model, "cobot2_")
    _, _, c1_standby, c2_standby = _build_legs("overlapped")
    q1_init = _solve_standby_q(rig1, c1_standby, np.array(ws.FR10_HOME_Q, dtype=np.float64))
    q2_init = _solve_standby_q(
        rig2, c2_standby, np.array([0.85, -1.25, 1.85, -0.60, 2.42, 1.57], dtype=np.float64)
    )

    for i, a in enumerate(rig1.qadrs):
        data.qpos[a] = q1_init[i]
    for i, a in enumerate(rig2.qadrs):
        data.qpos[a] = q2_init[i]
    data.qpos[rig1.jaw_qadr] = SPANNER_OPEN_M
    data.qpos[rig2.jaw_qadr] = SPANNER_OPEN_M

    tf_adr = int(model.jnt_qposadr[model.joint("tray_fresh_mbco_tray_free").id])
    tb_adr = int(model.jnt_qposadr[model.joint("tray_baked_mbco_tray_free").id])
    data.qpos[tf_adr : tf_adr + 3] = FRESH_TRAY_POS
    data.qpos[tf_adr + 3 : tf_adr + 7] = [1.0, 0.0, 0.0, 0.0]
    data.qpos[tb_adr : tb_adr + 3] = BAKED_TRAY_RAIL2_POS
    data.qpos[tb_adr + 3 : tb_adr + 7] = [1.0, 0.0, 0.0, 0.0]
    data.qvel[:] = 0.0
    mujoco.mj_forward(model, data)

    signature = mujoco.mjtState.mjSTATE_INTEGRATION
    state = np.empty(mujoco.mj_stateSize(model, signature))
    mujoco.mj_getState(model, data, state, signature)

    c1_base = data.body("cobot1_fairino-fr10__base_link")
    c2_base = data.body("cobot2_fairino-fr10__base_link")
    oven_body = data.body("mbco4_oven")
    door_quat = model.body("mbco4_door").quat
    door_angle = 2.0 * float(np.arctan2(-door_quat[3], door_quat[0]))
    fr10_glb = ASSETS / "fairino-fr10" / "robot.glb"

    body_map = {
        model.body("cobot1_cell_gripper").id: "cobot1_tool",
        model.body("cobot1_cell_upper_jaw").id: "cobot1_jaw",
        model.body("cobot2_cell_gripper").id: "cobot2_tool",
        model.body("cobot2_cell_upper_jaw").id: "cobot2_jaw",
        model.body("tray_fresh_mbco_tray").id: "tray_fresh",
        model.body("tray_baked_mbco_tray").id: "tray_baked",
    }
    geometry = []
    for index in range(model.ngeom):
        item = model.geom(index)
        if "__" in item.name or item.name == "cell_floor":
            continue
        if item.contype[0] == 0 and item.conaffinity[0] == 0:
            continue
        shape = {
            int(mujoco.mjtGeom.mjGEOM_BOX): "box",
            int(mujoco.mjtGeom.mjGEOM_CYLINDER): "cylinder",
            int(mujoco.mjtGeom.mjGEOM_CAPSULE): "capsule",
        }.get(int(item.type[0]))
        if shape is None:
            continue
        body_key = body_map.get(int(item.bodyid[0]), "world")
        if body_key == "world" and item.name.startswith("mbco4_"):
            continue
        if body_key == "world":
            quat = np.zeros(4)
            mujoco.mju_mat2Quat(quat, data.geom_xmat[index])
            transform = pose(data.geom_xpos[index], quat)
        else:
            transform = pose(item.pos, item.quat)
        geometry.append(
            {
                "name": item.name,
                "body": body_key,
                "shape": shape,
                "size": item.size.tolist(),
                "pose": transform,
                "rgba": item.rgba.tolist(),
            }
        )

    setup_path = OUTPUT_DIR / "setup.json"
    _write_json(
        setup_path,
        {
            "initialState": state.tolist(),
            "cobot1Init": [float(v) for v in q1_init],
            "cobot2Init": [float(v) for v in q2_init],
            "cobot1Base": pose(c1_base.xpos, c1_base.xquat),
            "cobot2Base": pose(c2_base.xpos, c2_base.xquat),
            "cobot1BasePos": list(COBOT1_BASE_POS),
            "cobot2BasePos": list(COBOT2_BASE_POS),
            "ovenPose": pose(oven_body.xpos, oven_body.xquat),
            "doorAngleRad": door_angle,
            "freshTrayPos": list(FRESH_TRAY_POS),
            "bakedTrayRail2Pos": list(BAKED_TRAY_RAIL2_POS),
            "coolingRackPos": [COOLING_RACK_POS[0], COOLING_RACK_POS[1], COOLING_RACK_Z + 0.0005],
            "robotGlbSha256": _sha256(fr10_glb),
            "ovenGlbSha256": _sha256(MBCO4_GLB),
            "geometry": geometry,
        },
    )

    manifest_files: dict[str, str] = {
        str(xml_path.relative_to(REPO_ROOT)): _sha256(xml_path),
        str(setup_path.relative_to(REPO_ROOT)): _sha256(setup_path),
    }
    for dep in sorted(dependencies):
        manifest_files[str(dep.relative_to(REPO_ROOT))] = _sha256(dep)

    manifest_path = OUTPUT_DIR / "manifest.json"
    _write_json(manifest_path, dict(sorted(manifest_files.items())))
    print(f"Exported two-arm workcell to {OUTPUT_DIR} ({len(manifest_files)} pinned files)")


if __name__ == "__main__":
    export_native_two_arm()
