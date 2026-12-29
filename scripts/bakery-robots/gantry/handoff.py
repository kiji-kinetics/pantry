"""Two independent three-pie trays exchange the same oven shelf in MuJoCo."""

import json
import sys
import xml.etree.ElementTree as ET
from collections import deque
from pathlib import Path

import mujoco as mj
import numpy as np
from lift import PIE, TIN, TRAY

ROOT = Path(__file__).resolve().parents[3]
CELL = ROOT / "assets/bakery-mujoco/two-arm-workcell"
OUTPUT = ROOT / "output/gantry/handoff.json"
sys.path.extend(
    str(ROOT / "scripts" / path)
    for path in ("bakery-robots", "bakery-mujoco/studio_workcell", "bakery-mujoco")
)
from two_arm_workcell import SPANNER_OPEN_M, CoupledArmRig, LegRunner, _build_legs

LOADS = {"fresh": PIE + TIN, "baked": PIE + TIN - 0.025}
CENTRES = (-0.12, 0, 0.12)


def loaded_cell(setup):
    # Preserve the pinned native fixture. Replace only its uniform batter loads.
    xml = ET.parse(CELL / "native.xml")
    for mesh in xml.iter("mesh"):
        if "file" in mesh.attrib:
            mesh.set("file", str((CELL / mesh.get("file")).resolve()))
    world = xml.find("worldbody")
    for kind, mass in LOADS.items():
        tray = world.find(f"body[@name='tray_{kind}_mbco_tray']")
        tray.remove(tray.find(f"geom[@name='tray_{kind}_cold_contents']"))
        x, y, z = setup["freshTrayPos" if kind == "fresh" else "bakedTrayRail2Pos"]
        for i, dx in enumerate(CENTRES):
            name = f"{kind}_{i}"
            body = ET.SubElement(
                world, "body", name=name, pos=f"{x + dx} {y} {z + 0.0031}"
            )
            ET.SubElement(body, "freejoint")
            for suffix, radius, half, height, fraction in (
                ("tin", 0.048, 0.0165, 0.0165, 0.7),
                ("lid", 0.058, 0.008, 0.032, 0.3),
            ):
                ET.SubElement(
                    body,
                    "geom",
                    name=f"{name}_{suffix}",
                    type="cylinder",
                    size=f"{radius} {half}",
                    pos=f"0 0 {height}",
                    mass=str(mass * fraction),
                    friction=".6 .005 .0001",
                )
    return mj.MjModel.from_xml_string(ET.tostring(xml.getroot(), encoding="unicode"))


def pose(body):
    return np.round(np.r_[body.xpos, body.xquat], 7).tolist()


def frame(data, arms, clear):
    sample = {"time": round(data.time, 4), "clear": clear, "pies": []}
    for index, arm in enumerate(arms, 1):
        prefix = f"cobot{index}"
        sample[prefix + "Joints"] = data.qpos[arm.rig.qadrs].round(7).tolist()
        sample[prefix + "Tool"] = pose(data.body(prefix + "_cell_gripper"))
        sample[prefix + "Jaw"] = pose(data.body(prefix + "_cell_upper_jaw"))
        sample[prefix + "Phase"] = arm.current_label
    for kind in LOADS:
        sample["tray" + kind.title()] = pose(data.body(f"tray_{kind}_mbco_tray"))
        for i in range(len(CENTRES)):
            sample["pies"].append(pose(data.body(f"{kind}_{i}")))
    return sample


def audit(setup, frames, contacts, final_contacts):
    """Measure tin motion in each tray frame and check the final supports."""
    allowed = {frozenset(("table_top", "tray_fresh_mbco4_tray_deck_col"))}
    result = {}
    for index, kind in enumerate(LOADS):
        deck = f"tray_{kind}_mbco4_tray_deck_col"
        supports = set()
        pads = set()
        for side in ("left", "right"):
            ledge = frozenset((deck, f"mbco4_rail_2_{side}_ledge_col"))
            allowed.add(ledge)
            if kind == "baked":
                supports.add(frozenset((deck, f"rack_rail_{side}")))
            else:
                supports.add(ledge)
        allowed.update(supports)
        for edge in ("front", "rear"):
            pad = f"cobot{index + 1}_clamp_spanner_jaw_{edge}_pad_col"
            pads.add(frozenset((pad, f"tray_{kind}_mbco4_tray_{edge}_rim_col")))
        allowed.update(pads)
        for pairs in final_contacts:
            if not supports.issubset(pairs) or pads.intersection(pairs):
                raise RuntimeError(
                    f"{kind} did not settle on both supports after release"
                )
        for i in range(len(CENTRES)):
            allowed.add(frozenset((deck, f"{kind}_{i}_tin")))
        rotation = np.empty(9)
        peak = 0
        key = "tray" + kind.title()
        for sample in frames:
            tray = np.array(sample[key])
            mj.mju_quat2Mat(rotation, tray[3:])
            start = index * len(CENTRES)
            tins = np.array(sample["pies"][start : start + len(CENTRES)])[:, :3]
            local = (tins - tray[:3]) @ rotation.reshape(3, 3)
            local[:, 0] -= CENTRES
            local[:, 2] -= 0.003
            peak = max(peak, float(np.linalg.norm(local, axis=1).max()))
        target = setup["bakedTrayRail2Pos" if kind == "fresh" else "coolingRackPos"]
        error = np.linalg.norm(np.subtract(frames[-1][key][:3], target))
        if peak > 0.01 or error > 0.01:
            raise RuntimeError(f"{kind} missed the 10 mm study tolerance")
        result[kind] = {
            "maxTinShiftMm": round(peak * 1000, 3),
            "placementErrorMm": round(float(error) * 1000, 3),
        }
    for contact in contacts:
        if frozenset(contact) not in allowed:
            raise RuntimeError(f"Unexpected contact: {contact}")
    return result


def simulate():
    setup = json.loads((CELL / "setup.json").read_text())
    model = loaded_cell(setup)
    data = mj.MjData(model)
    paths = _build_legs("overlapped")
    arms = []
    for index, kind in enumerate(LOADS, 1):
        rig = CoupledArmRig(model, f"cobot{index}_")
        q = np.array(setup[f"cobot{index}Init"])
        data.qpos[rig.qadrs] = q
        data.qpos[rig.jaw_qadr] = SPANNER_OPEN_M
        arms.append(LegRunner(rig, q, paths[index - 1], model.opt.timestep))
        target = setup["freshTrayPos" if kind == "fresh" else "bakedTrayRail2Pos"]
        data.joint(f"tray_{kind}_mbco_tray_free").qpos[:3] = target
    mj.mj_forward(model, data)
    loader, unloader = arms
    clear = False
    frames = [frame(data, arms, clear)]
    contacts = set()
    final_contacts = deque(maxlen=round(0.25 / model.opt.timestep))
    names = [model.geom(i).name for i in range(model.ngeom)]
    for tick in range(20000):
        x, y, _ = data.site_xpos[unloader.rig.grasp_site]
        if unloader.current_label == "c2_over_rack" and x < -0.82 and y < -1.05:
            clear = True
        for arm, mass in zip(arms, LOADS.values()):
            rig = arm.rig
            cmd, jaw, carrying = arm.step(mouth_free=clear)
            data.ctrl[rig.act_ids] = rig.servo_ctrl(
                data.qpos[rig.qadrs], cmd, carrying, payload_mass_kg=TRAY + 3 * mass
            )
            data.ctrl[rig.jaw_act] = jaw
        mj.mj_step(model, data)
        pairs = {(names[c.geom1], names[c.geom2]) for c in data.contact}
        contacts.update(pairs)
        final_contacts.append({frozenset(pair) for pair in pairs})
        if (tick + 1) % 10 == 0:
            frames.append(frame(data, arms, clear))
        if loader.done and unloader.done:
            break
    else:
        raise RuntimeError("Oven exchange did not finish")
    setup.pop("initialState")
    setup["geometry"] = [
        g for g in setup["geometry"] if not g["name"].endswith("cold_contents")
    ]
    setup["mode"] = "overlapped"
    report = audit(setup, frames, contacts, final_contacts)
    OUTPUT.parent.mkdir(parents=True, exist_ok=True)
    OUTPUT.write_text(
        json.dumps(
            {
                "setup": setup,
                "frames": frames,
                "contacts": sorted(contacts),
                "report": report,
            },
            separators=(",", ":"),
        )
    )
    print(report)


if __name__ == "__main__":
    simulate()
