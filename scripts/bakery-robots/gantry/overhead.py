"""Drive both FR10s, both loaded trays and the oven on a single MuJoCo clock."""

import json
import subprocess
from collections import deque
from pathlib import Path

import mujoco as mj
import numpy as np
from kiji_reflex.bimanual.contracts import System0Config
from kiji_reflex.bimanual.system0 import IndependentArmController
from overhead_cell import (
    ARMS,
    AXES,
    CENTRES,
    EFFORT,
    ROOT,
    SHELF,
    VELOCITY,
    build,
    empty_tin,
)
from tray_heat import TrayCooling, panel_angles

OUTPUT = ROOT / "output/gantry/overhead.json"
STEP_HZ = 4000
FRAME_HZ = 100
CONFIRM = 0.04
RELAX = 0.09
SEATED_TORQUE_NM = 0.12
KINDS = ("fresh", "baked")
SECTIONS = ("tray", "front", "rear")
SOURCES = (("prep",), SHELF)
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
    start = np.flatnonzero(grip[: first + 1] == 0)[-1]
    return closing, first + 1, last, start


def jaw_command(closed, gap, seated_time, contact_time, squeeze):
    if not closed:
        return max(-90.0, min(0.0, 10000 * (gap - 0.076)))
    if seated_time >= CONFIRM:
        return squeeze - (squeeze - 12) * min(1.0, (seated_time - CONFIRM) / RELAX)
    approach = min(88, 16 + 6000 * max(0, gap - 0.044))
    return max(approach, squeeze * min(1.0, contact_time / 0.08))


class GripSensor:
    """Repeatable 500 Hz load and tab displacement samples for one gripper."""

    def __init__(self, model, i):
        self.pads = [model.geom(f"{ARMS[i]}_pad{side}").id for side in (-1, 1)]
        self.tab = model.geom(f"{KINDS[i]}_tab_core").id
        self.trim_joint = model.joint(ARMS[i] + "_trim").qposadr[0]
        self.trim_motor = model.actuator(ARMS[i] + "_trim").id
        self.torque = 0.0
        self.state = 191 + i
        self.drift = 0.01 if i == 0 else -0.01
        self.delay = deque([(0.0, 0.0)] * 5)
        self.previous_drop = deque([0.0] * 5)
        self.reading = self.drop = self.peak = 0.0

    def sample(self, data, lift, carrying, tick):
        # Sum three uniform draws, scaled to unit variance. The native and
        # browser hosts consume the same draws regardless of batch size.
        noise = 0.0
        for _ in range(3):
            self.state = (1664525 * self.state + 1013904223) & 0xFFFFFFFF
            noise += self.state / 2147483648 - 1
        sensed = lift + 1.2 * noise + self.drift * tick / 500
        if not carrying:
            self.reading = self.drop = self.peak = 0.0
            return
        left, right = self.pads
        mid = (data.geom_xpos[left] + data.geom_xpos[right]) / 2
        up = data.geom_xmat[left].reshape(3, 3)[:, 2]
        offset = (mid - data.geom_xpos[self.tab]) @ up
        self.delay.append((sensed, offset))
        self.reading, self.drop = self.delay.popleft()
        # Project the last 10 ms of downward motion across 10 ms of
        # sensor latency and the 20 ms motor response.
        change = self.drop - self.previous_drop.popleft()
        self.previous_drop.append(self.drop)
        self.peak = max(self.peak, self.drop + 3 * max(0, change))

    def squeeze(self):
        return 72 + 23 * min(1, max(0, (self.peak - 0.0001) / 0.00025))

    def align(self, data, contact, support, gap):
        # Filter motor reaction at 500 Hz. The applied torque must carry
        # an eccentric payload in flight, so trim only under external support.
        period = 0.002
        self.torque += (
            period
            / (0.012 + period)
            * (data.actuator_force[self.trim_motor] - self.torque)
        )
        target = data.ctrl[self.trim_motor]
        if contact:
            rate = -0.08 * self.torque * support
            target += period * min(0.035, max(-0.035, rate))
        elif gap > 0.055:
            target -= min(0.035 * period, max(-0.035 * period, target))
        data.ctrl[self.trim_motor] = min(0.008, max(-0.008, target))


def contact_rules(names):
    allowed = set()
    for arm, kind, sources, supports in zip(
        ARMS, KINDS, SOURCES, SUPPORTS, strict=True
    ):
        for part in SECTIONS:
            deck = f"{kind}_{part}_deck"
            for i in range(len(CENTRES)):
                allowed.add(frozenset((deck, f"{kind}_pie{i}_0")))
            for seat in (*sources, *supports):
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
        self.surfaces = {
            frozenset((f"{kind}_{part}_deck", seat)): (i, destination)
            for i, kind in enumerate(KINDS)
            for part in SECTIONS
            for destination, seats in ((False, SOURCES[i]), (True, SUPPORTS[i]))
            for seat in seats
        }
        self.supports = [
            [
                {frozenset((f"{kind}_{part}_deck", seat)) for part in SECTIONS}
                for seat in seats
            ]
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
        self.source = np.zeros((2, 2))
        self.source_steps = [0, 0]
        self.support = np.zeros((2, 2))
        self.rack_impulse = np.zeros((2, 3))
        self.rack_zones = {
            model.geom(f"baked_{part}_deck").id: zone
            for zone, part in enumerate(("front", "tray", "rear"))
        }
        self.roll_torque = np.zeros(2)
        self.lift = np.zeros(2)
        self.assist = np.zeros(2)
        self.sensors = [GripSensor(model, i) for i in range(2)]
        self.touch = [0, 0]
        self.loaded = [0, 0]
        self.aligned = [0, 0]
        self.stable = [0, 0]
        self.minimum = 2.0
        self.closest = None
        self.pairs_seen = set()

    def measure(self, model, data, weights, tilt, trays, closing, carrying, tick):
        self.pad_force.fill(0)
        self.source.fill(0)
        self.support.fill(0)
        self.roll_torque.fill(0)
        self.lift.fill(0)
        moment = np.empty(3)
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
                    tray = trays[i]
                    lever = data.contact[index].pos - data.xpos[tray]
                    mj.mju_cross(moment, lever, world)
                    self.roll_torque[i] -= moment @ data.xmat[tray].reshape(3, 3)[:, 1]
                continue
            pair = self.pairs[a, b]
            surface = self.surfaces.get(pair)
            if surface is None:
                continue
            i, destination = surface
            mj.mj_contactForce(model, data, index, force)
            up = data.contact[index].frame[2]
            if model.geom_bodyid[a] != 0:
                up = -up
            if up > 0 and force[0] > 0:
                side = int(data.contact[index].pos[0] > data.xpos[trays[i], 0])
                surface_force = self.support if destination else self.source
                surface_force[i, side] += up * force[0]
                if i == 1 and destination:
                    deck = a if model.geom_bodyid[a] else b
                    self.rack_impulse[side, self.rack_zones[deck]] += (
                        up * force[0] * model.opt.timestep
                    )
        for i in range(2):
            weakest = min(self.pad_force[i])
            if not closing[i]:
                self.touch[i] = 0
            elif self.touch[i] or weakest >= 5:
                self.touch[i] += 1
            dt = model.opt.timestep
            sensor = self.sensors[i]
            stride = round(0.002 / dt)
            if tick % stride == 0:
                sensor.sample(data, self.lift[i], carrying[i], tick // stride)
            weight = weights[i]
            left, right = self.support[i]
            support = left + right
            residual = support - weight
            if (
                carrying[i]
                and support >= 0.88 * weight
                and tilt[i] < 0.04
                and weakest > 5
            ):
                # Once seated, relieve residual wrist pressure against the shelf.
                self.assist[i] += dt * 30 * residual
                self.assist[i] = min(0.5 * weight, max(0, self.assist[i]))
            else:
                measured = min(max(0, sensor.reading), 1.25 * weight)
                self.assist[i] += dt / (0.04 + dt) * (measured - self.assist[i])
            pinched = weakest >= 40
            self.loaded[i] = self.loaded[i] + 1 if pinched else 0
            aligned = abs(sensor.torque) < SEATED_TORQUE_NM
            self.aligned[i] = self.aligned[i] + 1 if pinched and aligned else 0
            still = (
                abs(self.lift[i]) < 0.1 * weight
                and tilt[i] < 0.1
                and abs(data.cvel[trays[i], 5]) < 0.005
            )
            for counts, surface, settled in (
                (self.source_steps, self.source, still),
                (self.stable, self.support, still and aligned),
            ):
                left, right = surface[i]
                seated = (
                    settled
                    and min(left, right) >= 0.1 * weight
                    and abs(left + right - weight) < 0.1 * weight
                )
                counts[i] = counts[i] + 1 if seated else 0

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


def ease(u):
    u = np.clip(u, 0, 1)
    return u**3 * (10 + u * (-15 + 6 * u))


def align_wrist(targets, hz, event, start, duration, gain, shift):
    # Hold the correction through pickup or release and blend out on withdrawal.
    times = np.arange(len(targets)) / hz
    correction = np.array(gain) * shift[1]
    correction[0] = shift[0]
    blend = ease((times - start) / duration) - ease((times - event / hz - 0.5) / 0.8)
    targets[:, 1] += blend[:, None] * correction


class TabCamera:
    """Delayed, quantized horizontal position estimates in the wrist frame."""

    def __init__(self, hz, blocked):
        self.period = hz // 50
        self.blocked = blocked
        self.observations = deque(maxlen=7)
        self.seed = 417

    def observe(self, tick, data, sensor, opening, gap):
        if tick % self.period:
            return
        if opening and (self.blocked or gap < 0.075):
            return
        mid = data.geom_xpos[sensor.pads].mean(axis=0)
        shift = data.geom_xpos[sensor.tab, :2] - mid[:2]
        for axis in range(2):
            self.seed = (1664525 * self.seed + 1013904223) & 0xFFFFFFFF
            noise = (self.seed / 2147483648 - 1) * 0.00008
            shift[axis] = round((shift[axis] + noise) / 0.00005) * 0.00005
        self.observations.append((tick, shift))

    def estimate(self, tick):
        samples = [
            offset
            for at, offset in self.observations
            if 2 * self.period <= tick - at < 7 * self.period
        ]
        if len(samples) < 3:
            raise RuntimeError("Insufficient fresh tab observations")
        spread = np.linalg.norm(np.ptp(samples, axis=0))
        if spread > 0.00025:
            raise RuntimeError("Inconsistent tab observations")
        shift = np.mean(samples, axis=0)
        if np.linalg.norm(shift) + 0.00015 > 0.003:
            raise RuntimeError("unloader missed baked_tab")
        return shift, len(samples), spread * 1000


def simulate(path, hz=STEP_HZ, *, payload="exchange"):
    profile = None
    if payload in ("hot-tray", "hot-offset"):
        profile = path["hot"]
    elif payload in ("uneven-heat", "cycle-1", "cycle-12", *path["tabRolls"]):
        profile = path["uneven"]
    model = build(path, hz, profile=profile, tab_roll=path["tabRolls"].get(payload, 0))
    data = mj.MjData(model)
    if payload == "off-centre":
        tin = model.body("fresh_pie2")
        shell = empty_tin()
        tin.mass[0] = shell["mass"]
        tin.ipos[2] = shell["height"]
        tin.inertia[:] = shell["inertia"]
        lid = model.geom("fresh_pie2_1")
        lid.contype[0] = 0
        lid.conaffinity[0] = 0
    elif payload in ("heavy-tray", "low-friction", "slipping-tray"):
        if payload != "heavy-tray":
            friction = 0.30 if payload == "low-friction" else 0.05
            for i in range(model.ngeom):
                if model.geom(i).name.startswith("fresh_tab_"):
                    model.geom_friction[i, 0] = friction
        sections = [model.body("fresh_" + part) for part in SECTIONS]
        scale = 1 + 0.75 / sum(section.mass[0] for section in sections)
        for section in sections:
            section.inertia[:] *= scale
            section.mass[:] *= scale
    elif payload not in (
        "exchange",
        "hot-tray",
        "hot-offset",
        "uneven-heat",
        "cycle-1",
        "cycle-12",
        *path["tabRolls"],
        "blocked-view",
        "retry-pickup",
        "missed-pickup",
    ):
        raise ValueError(f"Unknown tray payload: {payload}")
    if payload in ("off-centre", "heavy-tray", "low-friction", "slipping-tray"):
        mj.mj_setConst(model, data)
        mj.mj_resetData(model, data)
    offsets = {
        "retry-pickup": (0, 0.002),
        "hot-offset": (0.0008, 0.0015),
        "uneven-heat": (0.0008, 0.0015),
        "cycle-1": (0.0008, 0.0015),
        "cycle-12": (0.0008, 0.0015),
        "blocked-view": (0, 0.002),
        "missed-pickup": (0, 0.006),
    }
    if payload in offsets:
        for part in ("tray", "pie0", "pie1", "pie2"):
            joint = model.body("baked_" + part).jntadr[0]
            data.joint(joint).qpos[:2] += offsets[payload]
    rows = np.stack([resample(path[arm], path["hz"], hz) for arm in ARMS], axis=1)
    targets = rows[:, :, : len(AXES)]
    grips = rows[:, :, -1]
    schedules = [
        grip_program(grip, hz, arm) for arm, grip in zip(ARMS, grips.T, strict=True)
    ]
    closing, pickup, release, approach = map(list, zip(*schedules, strict=True))
    entry = pickup[1]
    recovery = {"kind": "none"}
    camera = TabCamera(hz, payload == "blocked-view")
    if profile is not None:
        align_wrist(
            targets,
            hz,
            entry,
            entry / hz - 1.5,
            0.8,
            path["depth_gain"],
            (0, profile["offset"]),
        )
        align_wrist(
            targets,
            hz,
            release[1],
            release[1] / hz - 1.7,
            0.8,
            path["rack_gain"],
            (0, profile["offset"]),
        )
    velocity = np.gradient(targets, 1 / hz, axis=0)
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
    inserts, shear = [
        np.array(
            [
                [model.joint(f"{arm}_{axis}{side}").qposadr[0] for side in (-1, 1)]
                for arm in ARMS
            ]
        )
        for axis in ("compression", "shear")
    ]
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
    wings = np.array(
        [
            [model.body(f"{kind}_{part}").id for part in ("front", "rear")]
            for kind in KINDS
        ]
    )
    bend, twist = [
        np.array(
            [
                [
                    model.joint(f"{kind}_{axis}_{end}").qposadr[0]
                    for end in ("front", "rear")
                ]
                for kind in KINDS
            ]
        )
        for axis in ("bend", "twist")
    ]
    payloads = np.column_stack((bodies, wings))
    masses = model.body_mass[payloads].sum(axis=1)
    mass_fractions = model.body_mass[payloads] / masses[:, None]
    weights = masses * 9.81
    cooling = None
    history = []
    if profile:
        settings = path["cooling"]
        cooling = TrayCooling(model, settings, profile["temperatures"])
        cycles = {"cycle-1": 1, "cycle-12": 12, "warped-tab": 12, "bent-tab": 12}.get(
            payload, 0
        )
        if cycles:
            bench = TrayCooling(model, settings, [settings["room"]] * 3)
            history = bench.condition(cycles)
            cooling.set_angles[:] = bench.set_angles
            model.qpos_spring[bend[1]], model.qpos_spring[twist[1]] = panel_angles(
                bench.set_angles
            )
    confirm = round(CONFIRM * hz)
    release_steps = confirm + round(RELAX * hz)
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
        if cooling and tick and tick % (hz // FRAME_HZ) == 0:
            cooling.advance(
                1 / FRAME_HZ, data.xpos[bodies[1, 0]], audit.rack_impulse, weights[1]
            )
            audit.rack_impulse.fill(0)
            model.qpos_spring[bend[1]], model.qpos_spring[twist[1]] = panel_angles(
                cooling.free_angles() + cooling.set_angles
            )
        # Resolve geometry at the current clock time before issuing either arm command.
        mj.mj_step1(model, data)
        pairs = audit.check(model, data, t)
        hinge, latch, _ = data.qpos[oven_joints]
        peak_open = max(peak_open, hinge)
        peak_latch = max(peak_latch, latch)
        if entry <= tick < release[0] and hinge < np.deg2rad(95):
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
        if entry - hz // 5 <= tick <= entry or recovery["kind"] == "opening":
            camera.observe(tick, data, audit.sensors[1], tick > entry, gaps[1])
        if (
            recovery["kind"] in ("opening", "aligning", "regripping")
            and min(audit.source[1]) <= 0
        ):
            raise RuntimeError("Lost rail support during retry")
        if tick == entry and gaps[1] >= 0.045:
            if audit.source_steps[1] < confirm:
                raise RuntimeError(f"unloader missed baked_tab at {t:.4f} s")
            camera.estimate(tick)
            delay = round(0.7 * hz) + entry - approach[1]
            rows[tick + delay :, 1] = rows[tick:-delay, 1].copy()
            targets[tick : tick + delay, 1] = targets[tick, 1]
            grips[tick : tick + delay, 1] = 0
            pickup[1] += delay
            release[1] += delay
            approach[1] = tick + round(0.7 * hz)
            closing[1][tick:] = False
            closing[1][approach[1] : release[1]] = True
            velocity[:, 1] = np.gradient(targets[:, 1], 1 / hz, axis=0)
            recovery = {"kind": "opening"}
        elif recovery["kind"] == "opening" and tick == entry + round(0.35 * hz):
            if gaps[1] < 0.075 or audit.source_steps[1] < confirm:
                raise RuntimeError("Retry needs open jaws and a supported tray")
            shift, count, spread = camera.estimate(tick)
            align_wrist(targets, hz, pickup[1], t, 0.35, path["depth_gain"], shift)
            velocity[:, 1] = np.gradient(targets[:, 1], 1 / hz, axis=0)
            recovery = {
                "kind": "aligning",
                "shiftMm": (shift * 1000).tolist(),
                "samples": count,
                "spreadMm": spread,
            }
        elif recovery["kind"] == "aligning" and tick == approach[1]:
            if audit.source_steps[1] < confirm:
                raise RuntimeError("Retry needs open jaws and a supported tray")
            recovery = dict(recovery, kind="regripping")
        elif recovery["kind"] == "regripping" and tick == pickup[1]:
            if (
                audit.source_steps[1] < confirm
                or audit.loaded[1] < confirm
                or not 0.043 < gaps[1] < 0.045
            ):
                raise RuntimeError("unloader missed baked_tab")
            recovery = dict(recovery, kind="recovered")
        for i, arm in enumerate(ARMS):
            if audit.sensors[i].drop >= 0.00065:
                raise RuntimeError(f"{arm} tray slip limit at {t:.4f} s")
            supported = all(not seat.isdisjoint(pairs) for seat in audit.supports[i])
            if grips[tick, i] == 1 and closing[i][tick]:
                carrying = pickup[i] <= tick < release[i]
                tab = KINDS[i] + "_tab" if carrying else "latch_tab"
                audit.check_grip(
                    pairs, arm, tab, gaps[i], hinge, t, carrying and supported
                )
                if grips[tick - 1, i] < 1 and audit.loaded[i] < confirm:
                    raise RuntimeError(f"{arm} grip force not established at {t:.4f} s")
                if tick == pickup[i] and audit.aligned[i] < confirm:
                    raise RuntimeError(
                        f"{arm} could not align with tray tab at {t:.4f} s"
                    )
            if tick == release[i] and (
                not supported or audit.stable[i] < release_steps
            ):
                raise RuntimeError(f"{arm} tray not supported at release at {t:.4f} s")
            if tick >= len(targets) - hz // 4 and (
                not supported
                or audit.stable[i] < confirm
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
            frame = {
                "thermal": cooling.frame() if cooling else None,
                "oven": data.qpos[oven_joints].round(8).tolist(),
                "recovery": recovery,
            }
            for i, arm in enumerate(ARMS):
                rail, *angles = data.qpos[servo.qpos[i]].round(8).tolist()
                frame[arm] = {
                    "trim": data.qpos[audit.sensors[i].trim_joint],
                    "trimTarget": data.ctrl[audit.sensors[i].trim_motor],
                    "trimTorqueNm": audit.sensors[i].torque,
                    "rail": rail,
                    "angles": angles,
                    "jaws": data.qpos[jaws[i]].round(8).tolist(),
                    "padForceN": audit.pad_force[i].tolist(),
                    "compression": data.qpos[inserts[i]].tolist(),
                    "shear": data.qpos[shear[i]].tolist(),
                    "bend": data.qpos[bend[i]].tolist(),
                    "twist": data.qpos[twist[i]].tolist(),
                    "sensedLiftN": audit.sensors[i].reading,
                    "tabDropMm": 1000 * audit.sensors[i].drop,
                    "sourceForceN": float(audit.source[i].sum()),
                    "liftN": audit.lift[i],
                    "assistN": audit.assist[i],
                    "supportN": audit.support[i].tolist(),
                    "rollTorqueNm": audit.roll_torque[i],
                    "poses": poses[i].round(8).tolist(),
                    "tilt": round(float(tilt[i]), 3),
                }
            frames.append(frame)
        if tick < len(targets) - 1:
            centres = np.einsum("ij,ijk->ik", mass_fractions, data.xipos[payloads])
            servo.drive(target, velocity[tick], audit.assist, centres)
            for i in range(2):
                if tick % (hz // 500) == 0:
                    gripping = (
                        approach[i] <= tick < release[i]
                        and min(audit.pad_force[i]) >= 5
                        and 0.043 < gaps[i] < 0.045
                    )
                    supported_load = (
                        audit.source[i].sum() + audit.support[i].sum()
                    ) / weights[i]
                    audit.sensors[i].align(
                        data, gripping, min(1.0, supported_load), gaps[i]
                    )
                data.ctrl[jaw_motors[i]] = jaw_command(
                    closing[i][tick],
                    gaps[i],
                    audit.stable[i] / hz if pickup[i] <= tick < release[i] else 0,
                    audit.touch[i] / hz,
                    audit.sensors[i].squeeze()
                    if approach[i] <= tick < release[i]
                    else 95,
                )
            mj.mj_step2(model, data)
            audit.measure(
                model,
                data,
                weights,
                tilt,
                bodies[:, 0],
                (closing[0][tick], closing[1][tick]),
                (pickup[0] <= tick < release[0], pickup[1] <= tick < release[1]),
                tick,
            )
            np.maximum(peak_support, audit.support.sum(axis=1), out=peak_support)
    if peak_latch < np.deg2rad(18):
        raise RuntimeError("Handle did not turn")
    if abs(hinge) > np.deg2rad(1) or abs(latch) > np.deg2rad(1):
        raise RuntimeError("Oven did not close and return the handle")
    if np.any(peak_speed > 1) or np.any(peak_effort > 1.000001):
        raise RuntimeError(
            f"Drive limit exceeded: speed {peak_speed}, effort {peak_effort}"
        )
    report = {
        "cycles": history,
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
