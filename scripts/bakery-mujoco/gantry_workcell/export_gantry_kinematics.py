#!/usr/bin/env python3
"""Generate Three.js kinematics JSON directly from `gantry-workcell/native.xml`.

Extracts body offsets, WXYZ parent-frame quaternions (composing MuJoCo `<frame>`
wrappers), joint types, and joint axes for every animated GLB node so
`gantry-scene.ts` contains zero hand-typed robot or oven geometry constants.

Usage:
  python3 scripts/bakery-mujoco/gantry_workcell/export_gantry_kinematics.py
  python3 scripts/bakery-mujoco/gantry_workcell/export_gantry_kinematics.py --check
"""

from __future__ import annotations

import argparse
import hashlib
import json
import math
import pathlib
import sys
import xml.etree.ElementTree as ET

REPO_ROOT = pathlib.Path(__file__).resolve().parents[3]
WORKCELL_DIR = REPO_ROOT / "assets/bakery-mujoco/gantry-workcell"
NATIVE_XML = WORKCELL_DIR / "native.xml"
SETUP_JSON = WORKCELL_DIR / "setup.json"
OUTPUT_JSON = (
    REPO_ROOT
    / "areas/kitchen/ui/features/production-run/gantry/gantry-kinematics.generated.json"
)

# Animated bodies present in the Portal visual GLB, in topological order.
# MuJoCo `/` separators map to `__` in the exported GLB node hierarchy.
JOINT_CHANNELS: dict[str, str] = {
    "gantry_rail_slide": "railX",
    "arm/fairino-fr10__j1": "j1",
    "arm/fairino-fr10__j2": "j2",
    "arm/fairino-fr10__j3": "j3",
    "arm/fairino-fr10__j4": "j4",
    "arm/fairino-fr10__j5": "j5",
    "arm/fairino-fr10__j6": "j6",
    "arm/grip/clamp_opening": "clampM",
    "oven/mbco4_door_hinge": "doorRad",
    "oven/mbco4_fan_spin": "fanRad",
    "oven/mbco4_damper_hinge": "damperRad",
    "tray/tray_free": "tray",
    "tray2/tray_free": "tray2",
    "tray3/tray_free": "tray3",
    "tray4/tray_free": "tray4",
}

ANIMATED_BODIES: set[str] = {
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
    "oven/mbco4_oven",
    "oven/mbco4_door",
    "oven/mbco4_handle",
    "oven/mbco4_fan",
    "oven/mbco4_damper",
    "tray/mbco4_tray",
    "tray2/mbco4_tray",
    "tray3/mbco4_tray",
    "tray4/mbco4_tray",
}


def _vec3(text: str | None, default: tuple[float, float, float]) -> tuple[float, float, float]:
    if not text:
        return default
    parts = [float(x) for x in text.split()]
    return (parts[0], parts[1], parts[2])


def _quat(text: str | None) -> tuple[float, float, float, float]:
    if not text:
        return (1.0, 0.0, 0.0, 0.0)
    w, x, y, z = (float(v) for v in text.split())
    norm = math.sqrt(w * w + x * x + y * y + z * z)
    if norm == 0.0:
        return (1.0, 0.0, 0.0, 0.0)
    return (w / norm, x / norm, y / norm, z / norm)


def _quat_mul(
    a: tuple[float, float, float, float], b: tuple[float, float, float, float]
) -> tuple[float, float, float, float]:
    aw, ax, ay, az = a
    bw, bx, by, bz = b
    return (
        aw * bw - ax * bx - ay * by - az * bz,
        aw * bx + ax * bw + ay * bz - az * by,
        aw * by - ax * bz + ay * bw + az * bx,
        aw * bz + ax * by - ay * bx + az * bw,
    )


def _quat_rot(
    q: tuple[float, float, float, float], v: tuple[float, float, float]
) -> tuple[float, float, float]:
    w, x, y, z = q
    vx, vy, vz = v
    tx = 2.0 * (y * vz - z * vy)
    ty = 2.0 * (z * vx - x * vz)
    tz = 2.0 * (x * vy - y * vx)
    return (
        vx + w * tx + (y * tz - z * ty),
        vy + w * ty + (z * tx - x * tz),
        vz + w * tz + (x * ty - y * tx),
    )


def _compose(
    fp: tuple[float, float, float],
    fq: tuple[float, float, float, float],
    cp: tuple[float, float, float],
    cq: tuple[float, float, float, float],
) -> tuple[tuple[float, float, float], tuple[float, float, float, float]]:
    rp = _quat_rot(fq, cp)
    return ((fp[0] + rp[0], fp[1] + rp[1], fp[2] + rp[2]), _quat_mul(fq, cq))


def _round_list(values: tuple[float, ...] | list[float], digits: int = 7) -> list[float]:
    return [0.0 if abs(round(v, digits)) == 0.0 else round(v, digits) for v in values]


def _glb_node(mj_name: str) -> str:
    return mj_name.replace("/", "__")


def extract_kinematics() -> dict[str, object]:
    xml_bytes = NATIVE_XML.read_bytes()
    root = ET.fromstring(xml_bytes)
    setup = json.loads(SETUP_JSON.read_text())

    bodies: list[dict[str, object]] = []

    def walk(
        el: ET.Element,
        parent_body: str | None,
        frame_pos: tuple[float, float, float],
        frame_quat: tuple[float, float, float, float],
    ) -> None:
        for child in el:
            if child.tag == "frame":
                fp, fq = _compose(
                    frame_pos,
                    frame_quat,
                    _vec3(child.get("pos"), (0.0, 0.0, 0.0)),
                    _quat(child.get("quat")),
                )
                walk(child, parent_body, fp, fq)
            elif child.tag == "body":
                name = child.get("name") or ""
                pos, quat = _compose(
                    frame_pos,
                    frame_quat,
                    _vec3(child.get("pos"), (0.0, 0.0, 0.0)),
                    _quat(child.get("quat")),
                )
                if name in ANIMATED_BODIES:
                    entry: dict[str, object] = {
                        "node": _glb_node(name),
                        "parent": _glb_node(parent_body) if parent_body else None,
                        "pos": _round_list(pos),
                        "quat": _round_list(quat),
                    }
                    for j in child.findall("joint"):
                        jname = j.get("name") or ""
                        channel = JOINT_CHANNELS.get(jname)
                        if channel is None:
                            continue
                        jtype = j.get("type", "hinge")
                        if jtype == "free":
                            entry["joint"] = {"kind": "free", "channel": channel}
                        else:
                            entry["joint"] = {
                                "kind": jtype,
                                "channel": channel,
                                "axis": _round_list(
                                    _vec3(j.get("axis"), (0.0, 0.0, 1.0))
                                ),
                            }
                        break
                    bodies.append(entry)
                    walk(child, name, (0.0, 0.0, 0.0), (1.0, 0.0, 0.0, 0.0))
                else:
                    # Fold non-animated fixed bodies (such as the explicit
                    # flange mount frame) into descendant transforms so animated
                    # children stay parented to the nearest animated GLB node.
                    walk(child, parent_body, pos, quat)

    worldbody = root.find("worldbody")
    if worldbody is None:
        raise RuntimeError(f"No <worldbody> in {NATIVE_XML}")
    walk(worldbody, None, (0.0, 0.0, 0.0), (1.0, 0.0, 0.0, 0.0))

    if len(bodies) != len(ANIMATED_BODIES):
        found = {b["node"] for b in bodies}
        expected = {_glb_node(n) for n in ANIMATED_BODIES}
        missing = sorted(expected - found)
        raise RuntimeError(f"Missing animated bodies in {NATIVE_XML}: {missing}")

    return {
        "schemaVersion": 1,
        "sourceNativeXmlSha256": hashlib.sha256(xml_bytes).hexdigest(),
        "initialStowJoints": _round_list(setup["qStow"]),
        "prepTrayPos": _round_list(setup["prepTrayPos"]),
        "ovenRail2Pos": _round_list(setup["ovenRail2Pos"]),
        "ovenRailPositions": [_round_list(p) for p in setup["ovenRailPositions"]],
        "coolingSlotPositions": [_round_list(p) for p in setup["coolingSlotPositions"]],
        "obstacleBlockedPos": _round_list(setup["obstacleBlockedPos"]),
        "bodies": bodies,
    }


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--check",
        action="store_true",
        help="Exit non-zero if gantry-kinematics.generated.json is out of date.",
    )
    args = parser.parse_args()

    data = extract_kinematics()
    rendered = json.dumps(data, indent=2) + "\n"
    if args.check:
        try:
            current_data = json.loads(OUTPUT_JSON.read_text()) if OUTPUT_JSON.exists() else None
        except json.JSONDecodeError:
            current_data = None
        if current_data != data:
            print(
                f"{OUTPUT_JSON.relative_to(REPO_ROOT)} is older than {NATIVE_XML.relative_to(REPO_ROOT)}. "
                "Run python3 scripts/bakery-mujoco/gantry_workcell/export_gantry_kinematics.py.",
                file=sys.stderr,
            )
            return 1
        print(
            f"gantry kinematics: {len(data['bodies'])} bodies match native.xml ({str(data['sourceNativeXmlSha256'])[:12]})."
        )
        return 0

    OUTPUT_JSON.write_text(rendered)
    print(
        f"wrote {OUTPUT_JSON.relative_to(REPO_ROOT)} ({len(data['bodies'])} bodies)."
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
