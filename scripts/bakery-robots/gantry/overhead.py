"""Drive both FR10s, both loaded trays and the oven on a single MuJoCo clock."""

import json
import subprocess
from pathlib import Path

import mujoco as mj
import numpy as np
from kiji_reflex.bimanual.contracts import System0Config
from kiji_reflex.bimanual.system0 import IndependentArmController
from overhead_cell import ARMS, AXES, CENTRES, EFFORT, ROOT, SHELF, VELOCITY, build

OUTPUT = ROOT / "output/gantry/overhead.json"
STEP_HZ = 4000
FRAME_HZ = 100
KINDS = ("fresh", "baked")
SUPPORTS = (SHELF, ("rack",))
DESTINATIONS = ("Oven", "Rack")


def program():
    return json.loads(
        subprocess.check_output(["node", Path(__file__).with_name("overhead-path.mjs")])
    )


def resample(rows, source_hz, hz):
    times = np.arange(len(rows)) / source_hz
    ticks = np.arange(round(times[-1] * hz) + 1) / hz
    return np.column_stack(
        [np.interp(ticks, times, column) for column in np.array(rows).T]
    )


def grip_program(grip, hz, arm):
    # Command the jaw motors. MuJoCo integrates their force response.
    closing = np.zeros(len(grip), dtype=bool)
    holds = np.flatnonzero(np.diff((grip == 1).astype(int)))
    for first, last in holds.reshape(-1, 2):
        start = np.flatnonzero(grip[: first + 1] == 0)[-1]
        closing[start:last] = True
    # Only the loader handles the latch before and after the tray transfer.
    if arm == "loader":
        _, carry, _ = holds.reshape(-1, 2)
    else:
        (carry,) = holds.reshape(-1, 2)
    first, last = carry
    return closing, first + 1, last


def jaw_command(closed, gap, remaining, supported, contact_time):
    if not closed:
        return max(-90.0, min(0.0, 10000 * (gap - 0.076)))
    if 0 < remaining <= 0.14 and supported:
        return 12 + 83 * max(0.0, (remaining - 0.05) / 0.09)
    approach = min(88, 16 + 6000 * max(0, gap - 0.044))
    return max(approach, 95 * min(1.0, contact_time / 0.08))


def contact_rules(names):
    allowed = set()
    for arm, kind in zip(ARMS, KINDS, strict=True):
        deck = kind + "_deck"
        for i in range(len(CENTRES)):
            allowed.add(frozenset((deck, f"{kind}_pie{i}_0")))
        for seat in (*SHELF, "prep" if kind == "fresh" else "rack"):
            allowed.add(frozenset((deck, seat)))
        for name in names:
            if name.startswith(kind + "_tab_") or (
                arm == "loader" and name.startswith("latch_tab")
            ):
                for side in (-1, 1):
                    allowed.add(frozenset((name, f"{arm}_pad{side}")))
    return allowed


class ContactAudit:
    def __init__(self, model):
        self.names = [model.geom(i).name for i in range(model.ngeom)]
        allowed = contact_rules(self.names)
        self.pairs = {
            (i, j): frozenset((a, b))
            for i, a in enumerate(self.names)
            for j, b in enumerate(self.names)
            if frozenset((a, b)) in allowed
        }
        self.supports = [
            {frozenset((kind + "_deck", seat)) for seat in seats}
            for kind, seats in zip(KINDS, SUPPORTS, strict=True)
        ]
        self.arm_geoms = [
            np.array(
                [i for i, name in enumerate(self.names) if name.startswith(arm + "_")]
            )
            for arm in ARMS
        ]
        left, right = self.arm_geoms
        self.radii = model.geom_rbound[left, None] + model.geom_rbound[right]
        self.pad_ids = {
            self.names.index(f"{arm}_pad{side}"): (i, finger)
            for i, arm in enumerate(ARMS)
            for finger, side in enumerate((-1, 1))
        }
        self.pad_force = np.zeros((2, 2))
        self.support_force = np.zeros(2)
        self.lift = np.zeros(2)
        self.assist = np.zeros(2)
        self.touch = [0, 0]
        self.loaded = [0, 0]
        self.stable = [0, 0]
        self.minimum = 2.0
        self.closest = None
        self.pairs_seen = set()

    def measure(self, model, data, weights, tilt, trays, closing):
        self.pad_force.fill(0)
        self.support_force.fill(0)
        self.lift.fill(0)
        loaded_seats = [set(), set()]
        force = np.empty(6)
        for index, (a, b) in enumerate(data.contact.geom):
            pad = self.pad_ids.get(a) or self.pad_ids.get(b)
            if pad is not None:
                mj.mj_contactForce(model, data, index, force)
                # The contact frame gives the force on geom 2. Resolve it on
                # the pad axis for squeeze and on world Z for tray lift.
                world = data.contact[index].frame.reshape(3, 3).T @ force[:3]
                pad_id, other = (a, b) if a in self.pad_ids else (b, a)
                if pad_id == a:
                    world *= -1
                i, side = pad
                axis = data.geom_xmat[pad_id].reshape(3, 3)[:, 0]
                self.pad_force[pad] += (2 * side - 1) * (axis @ world)
                if not self.names[other].startswith("latch_tab"):
                    self.lift[i] -= world[2]
                continue
            pair = self.pairs[a, b]
            for i, seats in enumerate(self.supports):
                if pair not in seats:
                    continue
                mj.mj_contactForce(model, data, index, force)
                up = data.contact[index].frame[2]
                if model.geom_bodyid[a] != 0:
                    up = -up
                if up > 0 and force[0] > 0:
                    self.support_force[i] += up * force[0]
                    loaded_seats[i].add(pair)
        for i in range(2):
            weakest = min(self.pad_force[i])
            if not closing[i]:
                self.touch[i] = 0
            elif self.touch[i] or weakest >= 5:
                self.touch[i] += 1
            dt = model.opt.timestep
            weight = weights[i]
            if self.support_force[i] >= 0.75 * weight and tilt[i] < 0.1 and weakest > 5:
                # Once seated, relieve residual wrist pressure against the shelf.
                self.assist[i] += dt * 55 * (self.support_force[i] - weight)
                self.assist[i] = min(0.5 * weight, max(0, self.assist[i]))
            else:
                measured = min(max(0, self.lift[i]), 1.25 * weight)
                self.assist[i] += dt / (0.04 + dt) * (measured - self.assist[i])
            pinched = weakest >= 40
            self.loaded[i] = self.loaded[i] + 1 if pinched else 0
            seated = (
                loaded_seats[i] == self.supports[i]
                and self.support_force[i] >= 0.75 * weights[i]
                and tilt[i] < 0.1
                and abs(data.cvel[trays[i], 5]) < 0.005
            )
            self.stable[i] = self.stable[i] + 1 if seated else 0

    @staticmethod
    def check_grip(pairs, arm, tab, gap, hinge, t, supported):
        if not 0.043 < gap < 0.045:
            raise RuntimeError(
                f"{arm} missed {tab} at {t:.4f} s, door {np.degrees(hinge):.2f} degrees"
            )
        if supported:
            return
        for side in (-1, 1):
            pad = f"{arm}_pad{side}"
            if not any(
                pad in pair and any(name.startswith(tab) for name in pair)
                for pair in pairs
            ):
                raise RuntimeError(f"{arm} lost {tab} at {t:.4f} s")

    def check(self, model, data, t):
        pairs = set()
        for a, b in data.contact.geom:
            pair = self.pairs.get((a, b))
            if pair is None:
                raise RuntimeError(
                    f"Collision at {t:.4f} s: {self.names[a]} / {self.names[b]}"
                )
            pairs.add(pair)
        self.pairs_seen.update(pairs)
        # Bounding spheres discard only pairs that cannot improve the swept minimum.
        left, right = self.arm_geoms
        delta = data.geom_xpos[left, None, :] - data.geom_xpos[right, :]
        candidates = np.sum(delta * delta, axis=2) < (self.minimum + self.radii) ** 2
        for i, j in zip(*np.nonzero(candidates), strict=True):
            a, b = left[i], right[j]
            distance = mj.mj_geomDistance(model, data, a, b, self.minimum, None)
            if distance < self.minimum:
                self.minimum = distance
                self.closest = [self.names[a], self.names[b], round(t, 5)]
        return pairs


def simulate(path, hz=STEP_HZ, *, heavy_tray=False):
    model = build(path, hz)
    data = mj.MjData(model)
    if heavy_tray:
        tray = model.body("fresh_tray")
        tray.inertia[:] *= (tray.mass[0] + 0.75) / tray.mass[0]
        tray.mass[0] += 0.75
        mj.mj_setConst(model, data)
        mj.mj_resetData(model, data)
    rows = np.stack([resample(path[arm], path["hz"], hz) for arm in ARMS], axis=1)
    targets = rows[:, :, : len(AXES)]
    velocity = np.gradient(targets, 1 / hz, axis=0)
    grips = rows[:, :, -1]
    schedules = [
        grip_program(grip, hz, arm) for arm, grip in zip(ARMS, grips.T, strict=True)
    ]
    closing, pickup, release = zip(*schedules, strict=True)
    oven_joints = [model.joint(name).qposadr[0] for name in ("door", "latch", "swivel")]
    axes = [[f"{arm}_{axis}" for axis in AXES] for arm in ARMS]
    for names, initial in zip(axes, targets[0], strict=True):
        for name, value in zip(names, initial, strict=True):
            data.joint(name).qpos[0] = value
    servo = IndependentArmController(
        model,
        data,
        axes,
        ("loader_stage", "unloader_stage"),
        VELOCITY,
        System0Config(max_tray_tilt_deg=2),
    )
    jaw_joints = np.array(
        [[model.joint(f"{arm}_jaw{side}").id for side in (-1, 1)] for arm in ARMS]
    )
    jaws = model.jnt_qposadr[jaw_joints]
    inserts = np.array(
        [
            [model.joint(f"{arm}_compression{side}").qposadr[0] for side in (-1, 1)]
            for arm in ARMS
        ]
    )
    jaw_motors = np.array(
        [[model.actuator(f"{arm}_jaw{side}").id for side in (-1, 1)] for arm in ARMS]
    )
    bodies = np.array(
        [
            [
                model.body(kind + "_" + part).id
                for part in ("tray", "pie0", "pie1", "pie2")
            ]
            for kind in KINDS
        ]
    )
    masses = model.body_mass[bodies].sum(axis=1)
    mass_fractions = model.body_mass[bodies] / masses[:, None]
    weights = masses * 9.81
    confirm = round(0.04 * hz)
    audit = ContactAudit(model)
    frames = []
    peak_tilt = np.zeros(2)
    peak_shift = np.zeros(2)
    peak_support = np.zeros(2)
    peak_effort = np.zeros(2)
    peak_speed = np.zeros(2)
    stations = np.column_stack((CENTRES, np.full(len(CENTRES), 0.003)))
    peak_open = 0
    peak_latch = 0
    for tick, target in enumerate(targets):
        t = tick / hz
        # Resolve geometry at the current clock time before issuing either arm command.
        mj.mj_step1(model, data)
        pairs = audit.check(model, data, t)
        hinge, latch, _ = data.qpos[oven_joints]
        peak_open = max(peak_open, hinge)
        peak_latch = max(peak_latch, latch)
        if pickup[1] <= tick < release[0] and hinge < np.deg2rad(95):
            raise RuntimeError(
                f"Oven not open at {t:.4f} s: {np.degrees(hinge):.2f} degrees"
            )
        if not np.all(np.isfinite(data.qpos)) or abs(data.time - t) > 1e-6:
            raise RuntimeError(f"Unstable dynamics at {t:.4f} s")
        tilt = np.degrees(np.arccos(np.clip(data.xmat[bodies[:, 0], 8], -1, 1)))
        fault = servo.check_motion(float(tilt.max()), audit.minimum * 1000, "gantry", t)
        if fault:
            raise RuntimeError(f"{fault.code} at {t:.4f} s: {fault.measured_value}")
        peak_tilt = np.maximum(peak_tilt, tilt)
        peak_effort = np.maximum(
            peak_effort,
            np.max(abs(data.actuator_force[servo.actuators]) / EFFORT, axis=1),
        )
        peak_speed = np.maximum(
            peak_speed, np.max(abs(data.qvel[servo.dofs]) / VELOCITY, axis=1)
        )
        gaps = 0.076 - (data.qpos[jaws] - data.qpos[inserts]).sum(axis=1)
        for i, arm in enumerate(ARMS):
            supported = audit.supports[i].issubset(pairs)
            if grips[tick, i] == 1 and closing[i][tick]:
                carrying = pickup[i] <= tick < release[i]
                tab = KINDS[i] + "_tab" if carrying else "latch_tab"
                audit.check_grip(
                    pairs, arm, tab, gaps[i], hinge, t, carrying and supported
                )
                if grips[tick - 1, i] < 1 and audit.loaded[i] < confirm:
                    raise RuntimeError(f"{arm} grip force not established at {t:.4f} s")
            if tick == release[i] and (not supported or audit.stable[i] < confirm):
                raise RuntimeError(f"{arm} tray not supported at release at {t:.4f} s")
            if tick >= len(targets) - hz // 4 and (
                not supported
                or gaps[i] < 0.075
                or np.linalg.norm(data.body(bodies[i, 0]).cvel[3:]) > 0.02
            ):
                raise RuntimeError(
                    f"{arm} did not settle on its destination at {t:.4f} s"
                )
        if tick % (hz // FRAME_HZ) == 0:
            poses = np.concatenate((data.xpos[bodies], data.xquat[bodies]), axis=2)
            rotation = data.xmat[bodies[:, 0]].reshape(2, 3, 3)
            local = (poses[:, 1:, :3] - poses[:, :1, :3]) @ rotation
            shift = np.linalg.norm(local - stations, axis=2).max(axis=1)
            peak_shift = np.maximum(peak_shift, shift)
            if shift.max() > 0.01:
                raise RuntimeError(f"Tin displaced at {t:.4f} s")
            frame = {"oven": data.qpos[oven_joints].round(8).tolist()}
            for i, arm in enumerate(ARMS):
                rail, *angles = data.qpos[servo.qpos[i]].round(8).tolist()
                frame[arm] = {
                    "rail": rail,
                    "angles": angles,
                    "jaws": data.qpos[jaws[i]].round(8).tolist(),
                    "padForceN": audit.pad_force[i].tolist(),
                    "compression": data.qpos[inserts[i]].tolist(),
                    "liftN": audit.lift[i],
                    "assistN": audit.assist[i],
                    "supportForceN": audit.support_force[i],
                    "poses": poses[i].round(8).tolist(),
                    "tilt": round(float(tilt[i]), 3),
                }
            frames.append(frame)
        if tick < len(targets) - 1:
            centres = np.einsum("ij,ijk->ik", mass_fractions, data.xipos[bodies])
            servo.drive(target, velocity[tick], audit.assist, centres)
            for i in range(2):
                data.ctrl[jaw_motors[i]] = jaw_command(
                    closing[i][tick],
                    gaps[i],
                    (release[i] - tick) / hz,
                    audit.support_force[i] >= 0.6 * weights[i],
                    audit.touch[i] / hz,
                )
            mj.mj_step2(model, data)
            audit.measure(
                model,
                data,
                weights,
                tilt,
                bodies[:, 0],
                (closing[0][tick], closing[1][tick]),
            )
            np.maximum(peak_support, audit.support_force, out=peak_support)
    if peak_latch < np.deg2rad(18):
        raise RuntimeError("Handle did not turn")
    if abs(hinge) > np.deg2rad(1) or abs(latch) > np.deg2rad(1):
        raise RuntimeError("Oven did not close and return the handle")
    if np.any(peak_speed > 1) or np.any(peak_effort > 1.000001):
        raise RuntimeError(
            f"Drive limit exceeded: speed {peak_speed}, effort {peak_effort}"
        )
    report = {
        "physicsHz": hz,
        "steps": len(targets) - 1,
        "minArmDistanceMm": round(audit.minimum * 1000, 3),
        "peakDoorDeg": round(float(np.degrees(peak_open)), 3),
        "peakLatchDeg": round(float(np.degrees(peak_latch)), 3),
        "closedDoorDeg": round(float(np.degrees(hinge)), 3),
        "closest": audit.closest,
        "contacts": sorted(sorted(pair) for pair in audit.pairs_seen),
    }
    for i, arm in enumerate(ARMS):
        x, y, z = path["targets"][DESTINATIONS[i]]
        error = np.linalg.norm(data.xpos[bodies[i, 0]] - [x, -z, y])
        if error > 0.01:
            raise RuntimeError(f"{arm} missed destination by {error * 1000:.2f} mm")
        report[arm] = {
            "placementErrorMm": round(float(error) * 1000, 3),
            "peakTiltDeg": round(float(peak_tilt[i]), 3),
            "maxTinShiftMm": round(float(peak_shift[i]) * 1000, 3),
            "peakSupportN": round(float(peak_support[i]), 3),
            "peakEffortRatio": round(float(peak_effort[i]), 4),
            "peakSpeedRatio": round(float(peak_speed[i]), 4),
        }
    return {"hz": FRAME_HZ, "frames": frames, "report": report}


if __name__ == "__main__":
    result = simulate(program())
    OUTPUT.parent.mkdir(exist_ok=True, parents=True)
    temporary = OUTPUT.with_suffix(".tmp")
    temporary.write_text(json.dumps(result, separators=(",", ":"), allow_nan=False))
    temporary.replace(OUTPUT)
    print(json.dumps(result["report"], indent=2))
