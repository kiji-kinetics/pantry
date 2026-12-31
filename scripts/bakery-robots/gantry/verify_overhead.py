"""Exercise the shared gantry with two timesteps and physical faults."""

import json
from copy import deepcopy

from overhead import OUTPUT, STEP_HZ, program, simulate


def rejected(path, expected):
    try:
        simulate(path)
    except RuntimeError as error:
        if expected not in str(error):
            raise
        print(error, flush=True)
        return str(error)
    raise AssertionError(f"Expected {expected}")


def verify():
    path = program()
    conflict = deepcopy(path)
    # Start 10 mm inside the other 350 mm carriage. Keep the arm angles unchanged.
    conflict["unloader"][0][0] = conflict["loader"][0][0] - 0.34
    hit = rejected(conflict, "Collision")
    assert "loader_carriage" in hit and "unloader_carriage" in hit

    # The carriages remain apart when both wrists request the oven mouth.
    wrists = deepcopy(path)
    for arm, seconds in (("loader", 23.5), ("unloader", 12)):
        wrists[arm][0][:-1] = path[arm][int(seconds * path["hz"])][:-1]
    wrist_hit = rejected(wrists, "Collision")
    assert "loader_wrist" in wrist_hit and "unloader_wrist" in wrist_hit

    near = deepcopy(path)
    near["unloader"][0][0] = near["loader"][0][0] - 0.36
    clearance = rejected(near, "arm_clearance")

    miss = deepcopy(path)
    # Leave the wrist at its approach position while the jaws close on empty space.
    first = miss["loader"][0]
    for row in miss["loader"][: 2 * path["hz"]]:
        row[:-1] = first[:-1]
    latch = rejected(miss, "missed latch_tab")
    assert "door 0.00 degrees" in latch or "door -0.00 degrees" in latch

    offset = deepcopy(path)
    offset["targets"]["Oven"][2] -= 0.002
    tab = rejected(offset, "missed baked_tab")

    # A shelf installed above the landing surface obstructs the descending tray.
    obstruction = deepcopy(path)
    rack = obstruction["stations"]["rack"]
    shelf = next(part for part in rack["parts"] if part["name"] == "rack_shelf_1")
    shelf["center"][1] = path["targets"]["Rack"][1] + 0.06
    blocked = rejected(obstruction, "rack_shelf_1")
    assert "baked_" in blocked

    # The gap closes in time, but a late command leaves too little time for
    # the pads to build and sustain force before the requested lift.
    late = deepcopy(path)
    close = int(13.5 * path["hz"])
    for row in late["unloader"][close : close + round(0.13 * path["hz"])]:
        row[7] = 0
    weak = rejected(late, "grip force not established")

    missing = deepcopy(path)
    del missing["stations"]["rack"]
    no_rack = rejected(missing, "tray not supported at release")

    reports = []
    for hz in (STEP_HZ, 2 * STEP_HZ):
        result = simulate(path, hz)
        report = result["report"]
        assert len(result["frames"]) == 39.5 * result["hz"] + 1
        assert report["minArmDistanceMm"] >= 15
        assert 99 < report["peakDoorDeg"] < 101
        assert abs(report["closedDoorDeg"]) < 1
        reports.append(report)
        print(hz, report["loader"], report["unloader"], flush=True)
    for arm in ("loader", "unloader"):
        assert (
            abs(
                reports[0][arm]["placementErrorMm"]
                - reports[1][arm]["placementErrorMm"]
            )
            < 1
        )
    # Change only the fresh tray's density. The other arm should see the
    # same load and the extra 750 g must end on the oven rails.
    heavy = simulate(path, heavy_tray=True)
    loaded = heavy["frames"][18 * heavy["hz"]]
    for side, kg in (("loader", 3.08), ("unloader", 2.255)):
        assert abs(loaded[side]["assistN"] - kg * 9.81) < 2
    assert abs(heavy["frames"][-1]["loader"]["supportForceN"] - 3.08 * 9.81) < 0.5
    output = OUTPUT.with_name("overhead-journey.json")
    output.parent.mkdir(exist_ok=True, parents=True)
    output.write_text(
        json.dumps(
            {
                "faults": [
                    hit,
                    wrist_hit,
                    clearance,
                    latch,
                    tab,
                    blocked,
                    weak,
                    no_rack,
                ],
                "runs": reports,
                "heavyTray": heavy["report"],
            },
            indent=2,
        )
        + "\n"
    )
    print(output)


if __name__ == "__main__":
    verify()
