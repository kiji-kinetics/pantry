"""Placement tolerance of a loaded tray on its prep rails."""

import csv
import json
import math
from concurrent.futures import ProcessPoolExecutor
from itertools import product

from lift import HERE, STATIONS, minimum_retained, run

REPLAYS = {
    (0, 0.2, 0, 0): "depth02",
    (0, 0.5, 0, 0): "depth05",
    (0, 1, 0, 0): "depth10",
    (0, 2, 0, 0): "depth20",
    (4, 0, 0, 0): "lateral4",
    (0, 0, 0, 1): "yaw1",
}


def trial(case, step=0.00025, response=0.0015, *, stations=STATIONS, replay=None):
    x, y, z, yaw = case
    frames = run(
        False,
        100,
        0.6,
        step=step,
        response=response,
        stations=stations,
        placement=(x / 1000, y / 1000, z / 1000, math.radians(yaw)),
    )
    loaded = frames[frames[:, 0] >= 0.5]
    gap = (0.076 - loaded[:, 3] - loaded[:, 4]) * 1000
    retained = minimum_retained(frames)
    peak = loaded[:, 5].max()
    seated = 43 < gap[0] < 45
    locked = seated and gap.min() > 43 and gap.max() < 45 and loaded[:, 6].max() < 1
    ok = locked and retained == len(stations) and peak < 2 and loaded[-1, 7] > 40
    if replay:
        (HERE / "lift-results" / (replay + ".json")).write_text(
            json.dumps(frames[frames[:, 0] >= 0].tolist(), separators=(",", ":"))
        )
    return {
        "x_mm": x,
        "y_mm": y,
        "z_mm": z,
        "yaw_deg": yaw,
        "pass_screen": int(ok),
        "seated": int(seated),
        "gap_mm": round(gap[0], 3),
        "max_gap_mm": round(gap.max(), 3),
        "max_tilt_deg": round(peak, 3),
        "max_offset_mm": round(loaded[:, 6].max(), 3),
        "final_far_rise_mm": round(loaded[-1, 7], 3),
        "pies": retained,
    }


def placement_trial(case):
    return trial(case, replay=REPLAYS.get(case))


def sensitivity(settings):
    case, response = settings
    return {
        **trial(case, 0.000125, response),
        "step_ms": 0.125,
        "contact_ms": response * 1000,
    }


def sweep(cases, path, simulate=placement_trial):
    with ProcessPoolExecutor(max_workers=9) as pool, path.open("w") as f:
        writer = None
        for row in pool.map(simulate, cases):
            if writer is None:
                writer = csv.DictWriter(f, fieldnames=row)
                writer.writeheader()
            writer.writerow(row)
            f.flush()


def check_boundaries():
    points = [
        (0, 0.2, 0, 0),
        (0, 0.35, 0, 0),
        (0, 0.5, 0, 0),
        (0, 0, 0.25, 0),
        (5.25, 0, 0, 0),
        (0, 0, 0, 0.59),
        (2, 0.1, 0.1, 0.2),
        (-2, 0.1, -0.1, 0.2),
    ]
    sweep(
        product(points, [0.00075, 0.0015, 0.003]),
        HERE / "lift-results" / "alignment-sensitivity.csv",
        sensitivity,
    )


if __name__ == "__main__":
    cases = [(0, 0, 0, 0)]
    for axis, values in enumerate(
        [
            [
                0.25,
                0.5,
                1,
                2,
                3,
                4,
                4.25,
                4.5,
                4.75,
                5,
                5.25,
                5.5,
                5.75,
                6,
                8,
                10,
                11,
                12,
                13,
                14,
            ],
            [
                0.1,
                0.2,
                0.24,
                0.26,
                0.3,
                0.325,
                0.35,
                0.375,
                0.4,
                0.425,
                0.45,
                0.475,
                0.5,
                1,
                2,
                3,
                5,
            ],
            [
                0.1,
                0.2,
                0.24,
                0.26,
                0.3,
                0.325,
                0.35,
                0.375,
                0.4,
                0.425,
                0.45,
                0.475,
                0.5,
                0.75,
                1,
                1.25,
                1.5,
                2,
                3,
            ],
            [
                0.1,
                0.25,
                0.4,
                0.5,
                0.55,
                0.56,
                0.57,
                0.58,
                0.59,
                0.6,
                0.75,
                1,
                1.25,
                1.5,
                1.75,
                2,
                3,
            ],
        ]
    ):
        for value, sign in product(values, [-1, 1]):
            offsets = [0] * 4
            offsets[axis] = value * sign
            cases.append(tuple(offsets))
    for limits in [(2, 0.1, 0.1, 0.2), (3, 0.15, 0.15, 0.3), (4, 0.2, 0.2, 0.4)]:
        for signs in product((-1, 1), repeat=4):
            cases.append(tuple(v * s for v, s in zip(limits, signs)))
    (HERE / "lift-results").mkdir(exist_ok=True)
    sweep(cases, HERE / "lift-results" / "alignment.csv")
    check_boundaries()
