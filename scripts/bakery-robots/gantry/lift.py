"""Contact-only pickup study. Coordinates in metres, +Y away from the gripper, Z up."""

import json
import math
from concurrent.futures import ProcessPoolExecutor
from itertools import product
from pathlib import Path

import mujoco as mj
import numpy as np

HERE = Path(__file__).parent
PIE = 0.455  # docs/recipes/pies.md, before baking
TIN = 0.025  # estimate
TRAY = 0.85  # gantry-workcell/native.xml
TAB = 0.040  # estimate, including bracket
STATIONS = [(x, y) for x in (-0.13, 0, 0.13) for y in (0.07, -0.07)]
DURATION = 4.5


def loaded_mass(stations):
    return TRAY + TAB + len(stations) * (PIE + TIN)


def box(center, sizes, extra=""):
    half = " ".join(str(x / 2) for x in sizes)
    pos = " ".join(map(str, center))
    return f'<geom type="box" pos="{pos}" size="{half}" {extra}/>'


def finger(side, grooved, friction):
    contact = f'priority="2" friction="{friction} 0 0"'
    parts = [
        f'<body pos="{side * 0.05} -.164 .019">',
        f'<joint type="slide" axis="{-side} 0 0" name="jaw{side}" range="0 .026" solreflimit=".0006 1" damping="4"/>',
        '<inertial mass=".16" pos="0 0 0" diaginertia=".00012 .00008 .0001"/>',
        box((0, -0.0135, 0), (0.012, 0.045, 0.036)),
        box((0, -0.059, 0), (0.015, 0.065, 0.026)),
    ]
    for h in [-0.009, 0.009] if grooved else [0]:
        parts.append(
            box(
                (-side * 0.009, 0, h),
                (0.006, 0.019, 0.011 if grooved else 0.028),
                contact,
            )
        )
    return "".join(parts) + "</body>"


def tab_contacts(side, locking):
    if not locking:
        return [box((side * 0.0235, -0.164, 0.019), (0.003, 0.018, 0.005))]
    # Each jaw enters a 19.5 by 29.5 mm pocket. The four walls carry
    # shear and pitch by contact. No joint connects the tab to the fingers.
    lips = []
    for end in (-1, 1):
        lips.append(
            box((side * 0.024, -0.164, 0.019 + end * 0.016), (0.004, 0.022, 0.0025))
        )
        # Match the straight land and flared entry of addGripTab.
        lips.append(
            box(
                (side * 0.023, -0.164 + end * 0.010375, 0.019), (0.002, 0.00125, 0.0295)
            )
        )
        lips.append(
            box(
                (side * 0.025, -0.164 + end * 0.010875, 0.019),
                (0.0024, 0.0011, 0.0295),
                f'euler="0 0 {side * end * 0.49}"',
            )
        )
    return lips


def model_xml(
    grooved, friction, step, response, inertia_setting, locking, rail_height, stations
):
    pieces = [
        f"""<mujoco>
    <compiler angle="radian"/>
    <option timestep="{step}" cone="elliptic" solver="Newton" integrator="implicitfast"
            iterations="80" tolerance="1e-10" impratio="10"/>
    <default><geom condim="3" solref="{response} 1" solimp=".95 .99 .0002"
             friction=".35 0 0"/></default><worldbody>""",
        box((0, 0, -0.11), (0.84, 0.8, 0.04)),
        box((0, -0.335, -0.51), (0.84, 0.13, 0.8)),
        box((0, -1.395, -0.51), (1.41, 0.70, 0.84)),
        '<geom type="plane" pos="0 0 -.94" size="1 1 .01"/>',
    ]
    for side in (-1, 1):
        pieces.append(box((0.19 * side, 0, rail_height - 0.045), (0.03, 0.32, 0.09)))
    # The robot base trajectory is prescribed. Only the fingers squeeze the tab.
    pieces.append(
        f'<body name="stage"><joint type="slide" axis="0 0 1" armature="{inertia_setting}"/><joint type="slide" axis="0 -1 0" armature="{inertia_setting}"/>'
    )
    pieces.append(box((0, -0.311, 0.019), (0.143, 0.068, 0.061)))
    for side in (-1, 1):
        pieces.append(finger(side, grooved, friction))
    pieces.append('</body><body name="tray"><freejoint/>')
    # Parallel-axis correction for the added pickup tab.
    mass = TRAY + TAB
    offset = 0.164 * TAB / mass
    inertia = TRAY * TAB / mass * 0.164**2
    pieces.append(
        f'<inertial mass="{mass}" pos="0 {-offset} .0066" diaginertia="{0.0065 + inertia} .0114 {0.0178 + inertia}"/>'
    )
    pieces.extend(
        [
            box((0, 0, 0.0015), (0.4, 0.3, 0.003)),
            box((0, -0.151, 0.012), (0.114, 0.006, 0.022)),
            box((0, -0.164, 0.019), (0.044, 0.022, 0.029)),
        ]
    )
    for side in (-1, 1):
        pieces.extend(
            [
                box((0, side * 0.148, 0.0115), (0.4, 0.004, 0.019)),
                box((side * 0.198, 0, 0.0115), (0.004, 0.3, 0.019)),
                *tab_contacts(side, locking),
            ]
        )
    pieces.append("</body>")
    for index, (x, y) in enumerate(stations):
        pieces.append(f"""<body name="pie{index}" pos="{x} {y} .0031"><freejoint/>
            <geom type="cylinder" size=".048 .0165" pos="0 0 .0165" mass="{(PIE + TIN) * 0.7}"/>
            <geom type="cylinder" size=".058 .008" pos="0 0 .032" mass="{(PIE + TIN) * 0.3}"/>
            </body>""")
    return (
        "".join(pieces)
        + """</worldbody>
    <equality><joint joint1="jaw-1" joint2="jaw1" polycoef="0 1 0 0 0" solref=".0006 1"/></equality></mujoco>"""
    )


def move(t, start, duration, distance):
    u = min(1, max(0, (t - start) / duration))
    return distance * u**3 * (10 - 15 * u + 6 * u * u), distance * 30 * u * u * (
        1 - u
    ) ** 2 / duration


def run(
    grooved,
    force,
    friction,
    step=0.00025,
    response=0.0015,
    inertia_setting=100,
    locking=True,
    *,
    placement=None,
    stations=STATIONS,
):
    model = mj.MjModel.from_xml_string(
        model_xml(
            grooved,
            friction,
            step,
            response,
            inertia_setting,
            locking,
            placement[2] if placement else 0,
            stations,
        )
    )
    # Implicit damping limits unloaded closure to 80 mm/s. Synchronized
    # jaws apply the requested inward force at stall.
    model.dof_damping[2:4] = force / 0.08
    data = mj.MjData(model)
    samples = []
    tray = data.body("tray")
    ids = [model.body(name).id for name in ["tray"] + [f"pie{i}" for i in range(len(stations))]]
    jaw_bodies = [model.joint(name).bodyid[0] for name in ("jaw-1", "jaw1")]
    jaw_ids = set(np.flatnonzero(np.isin(model.geom_bodyid, jaw_bodies)))
    tray_geoms = set(np.flatnonzero(model.geom_bodyid == ids[0]))
    start = 0
    if placement is not None:
        # Move the tray, its tins and (for a height error) the supporting rails.
        x, y, z, yaw = placement
        c, s = math.cos(yaw), math.sin(yaw)
        for i, (u, v) in enumerate([(0, 0), *stations]):
            j = 4 + 7 * i
            data.qpos[j] = x + c * u - s * v
            data.qpos[j + 1] = y + s * u + c * v
            data.qpos[j + 2] += z
            data.qpos[j + 3 : j + 7] = (math.cos(yaw / 2), 0, 0, math.sin(yaw / 2))
        start = -round(0.4 / step)
    for i in range(start, round(DURATION / step) + 1):
        t = i * step
        lift, vz = move(t, 0.5, 0.8, 0.05)
        travel, vy = move(t, 1.6, 2.5, 0.59)
        if t < 0:
            travel, vy = move(t, -0.4, 0.4, -0.035)
            travel += 0.035
        data.qpos[:2] = (lift, travel)
        data.qvel[:2] = (vz, vy)
        data.qfrc_applied[2:4] = force if i >= 0 else 0
        mj.mj_step(model, data)
        if i % round(0.01 / step):
            continue
        rot = tray.xmat.reshape(3, 3)
        tab = tray.xpos + rot @ [0, -0.164, 0.019]
        error = np.linalg.norm(tab - [0, -0.164 - travel, 0.019 + lift])
        tilt = math.degrees(math.acos(np.clip(rot[2, 2], -1, 1)))
        far = tray.xpos[2] + rot[2, 1] * 0.15
        touching = {
            model.geom_bodyid[a]
            for c in data.contact
            for a, b in (c.geom, c.geom[::-1])
            if a in jaw_ids and b in tray_geoms
        }
        samples.append(
            [
                t,
                lift,
                travel,
                *data.qpos[2:4],
                tilt,
                error * 1000,
                far * 1000,
                len(touching),
                *np.column_stack((data.xpos[ids], data.xquat[ids])).flatten(),
            ]
        )
    return np.round(samples, 7)


def minimum_retained(frames):
    # Tin origins are at the centre of the tin base. Test them in tray coordinates.
    retained = (frames.shape[1] - 16) // 7
    for row in frames:
        rot = np.empty(9)
        mj.mju_quat2Mat(rot, row[12:16])
        local = (row[16:].reshape(-1, 7)[:, :3] - row[9:12]) @ rot.reshape(3, 3)
        on_tray = (
            (abs(local[:, 0]) < 0.2)
            & (abs(local[:, 1]) < 0.15)
            & (abs(local[:, 2] - 0.003) < 0.025)
        )
        retained = min(retained, int(on_tray.sum()))

    return retained


def simulate(case):
    keyed, force, friction, step, response, inertia_setting, locking = case
    frames = run(*case)
    tip = "grooved" if keyed else "flat"
    tab = "locking" if locking else "ribbed"
    name = f"{tab}-{tip}-{force}-{round(10 * friction)}"
    if step == 0.00025 and response == 0.0015 and inertia_setting == 100:
        (HERE / "lift-results" / (name + ".json")).write_text(
            json.dumps(frames.tolist(), separators=(",", ":"))
        )
    lost = frames[(frames[:, 0] > 0.5) & (frames[:, 8] == 0)]
    peak = frames[:, 5].max()
    retained = minimum_retained(frames)
    return {
        "tab": tab,
        "tip": tip,
        "retained": retained,
        "peakOffsetMm": frames[50:, 6].max(),
        "endOffsetMm": frames[-1, 6],
        "farEndMm": frames[-1, 7],
        "newtons": force,
        "friction": friction,
        "step": step,
        "response": response,
        "stageArmature": inertia_setting,
        "peak": round(float(peak), 2),
        "liftTilt": frames[130, 5],
        "liftFarMm": frames[130, 7],
        "tabOffsetMm": frames[130, 6],
        "lastHeight": frames[-1, 11],
        "endContacts": int(frames[-1, 8]),
        "loadKg": loaded_mass(STATIONS),
        "firstNoContactSeconds": lost[0, 0] if len(lost) else None,
    }


if __name__ == "__main__":
    (HERE / "lift-results").mkdir(exist_ok=True)
    cases = list(
        product(
            [True, False], [50, 100, 200], [0.3, 0.6, 0.9], [0.00025], [0.0015], [100]
        )
    )
    cases.extend(
        product(
            [True, False], [100], [0.6], [0.000125], [0.00075, 0.0015, 0.003], [100]
        )
    )
    cases.extend(
        product([True, False], [100], [0.6], [0.00025], [0.0015], [0, 1, 10, 1000])
    )
    with ProcessPoolExecutor(max_workers=5) as pool:
        results = list(
            pool.map(
                simulate,
                [(*case, locking) for locking in (True, False) for case in cases],
            )
        )
    (HERE / "lift-results" / "summary.json").write_text(json.dumps(results, indent=2))
    for result in results:
        print(*result.values())
