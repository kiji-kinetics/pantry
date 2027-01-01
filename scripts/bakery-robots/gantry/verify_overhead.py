"""Exercise the shared gantry with two timesteps and physical faults."""

import json
from copy import deepcopy

from overhead import OUTPUT, STEP_HZ, program, simulate


def rejected(path, expected, payload="exchange"):
    try:
        simulate(path, payload=payload)
    except RuntimeError as error:
        if expected not in str(error):
            raise
        print(error, flush=True)
        return str(error)
    raise AssertionError(f"Expected {expected}")


def check_edge_support(path):
    # The rack extends only 5 mm past the tray centre. The total reaction
    # can reach the full tray weight while one side is barely supported.
    narrow = deepcopy(path)
    top = next(
        part for part in narrow["stations"]["rack"]["parts"] if part["name"] == "rack"
    )
    left = -top["size"][0] / 2
    right = 0.005
    top["center"][0] = (left + right) / 2
    top["size"][0] = right - left
    return rejected(narrow, "tray not supported at release")


def cycle_control(path, contacts):
    trial = deepcopy(path)
    trial["cooling"]["fixture_link"] = contacts
    run = simulate(trial, payload="cycle-12")
    front, rear = run["frames"][18 * run["hz"]]["unloader"]["twist"]
    return {
        "cold": run["report"]["cycles"][-1],
        "carryTwistRad": front - rear,
        "placementErrorMm": run["report"]["unloader"]["placementErrorMm"],
    }


def reverse_tab(path):
    # Mirror only the bracket. Leave the panel's thermal twist unchanged.
    trial = deepcopy(path)
    trial["tabRolls"]["warped-tab"] *= -1
    run = simulate(trial, payload="warped-tab")
    pickup = run["frames"][14 * run["hz"]]["unloader"]
    release = run["frames"][round(22.16 * run["hz"])]["unloader"]
    assert abs(pickup["trim"] - trial["tabRolls"]["warped-tab"]) < 0.0004
    assert min(pickup["padForceN"]) > 40
    assert min(release["supportN"]) > 9 and abs(release["rollTorqueNm"]) < 0.12
    return {"pickup": pickup, "release": release}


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

    tab = rejected(path, "missed baked_tab", "missed-pickup")
    blind = rejected(path, "Insufficient fresh tab observations", "blocked-view")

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
    edge = check_edge_support(path)
    slip = rejected(path, "tray slip limit", "slipping-tray")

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
            abs(reports[0][arm]["peakSupportN"] - reports[1][arm]["peakSupportN"]) < 2
        )
        assert (
            abs(
                reports[0][arm]["placementErrorMm"]
                - reports[1][arm]["placementErrorMm"]
            )
            < 1
        )
    # Change only the fresh tray's density. The other arm should see the
    # same load and the extra 750 g must end on the oven rails.
    heavy = simulate(path, payload="heavy-tray")
    loaded = heavy["frames"][18 * heavy["hz"]]
    for side, kg in (("loader", 3.08), ("unloader", 2.255)):
        assert abs(loaded[side]["assistN"] - kg * 9.81) < 2
    assert abs(sum(heavy["frames"][-1]["loader"]["supportN"]) - 3.08 * 9.81) < 0.5
    reduced = simulate(path, payload="low-friction")
    slippery = reduced["frames"][18 * reduced["hz"]]["loader"]
    assert slippery["tabDropMm"] > loaded["loader"]["tabDropMm"]
    assert min(slippery["padForceN"]) > max(loaded["loader"]["padForceN"])
    uneven = simulate(path, payload="off-centre")
    left, right = uneven["frames"][-1]["loader"]["supportN"]
    assert left > right > 0 and abs(left + right - 1.875 * 9.81) < 0.5
    oven_runs = {}
    for payload in (
        "retry-pickup",
        "hot-tray",
        "hot-offset",
        "uneven-heat",
        "cycle-1",
        "cycle-12",
    ):
        run = simulate(path, payload=payload)
        unloader = run["report"]["unloader"]
        assert unloader["placementErrorMm"] < 0.5
        recovery = run["frames"][-1]["recovery"]
        if payload == "hot-tray":
            assert recovery["kind"] == "none"
        else:
            assert recovery["kind"] == "recovered"
            assert 3 <= recovery["samples"] <= 5
            assert 0 < recovery["spreadMm"] <= 0.25
            for frame in run["frames"]:
                if frame["recovery"]["kind"] in ("opening", "aligning"):
                    assert frame["unloader"]["sourceForceN"] > 18
        thermal = run["frames"][-1]["thermal"]
        if payload == "retry-pickup":
            assert thermal is None
        else:
            carrying = run["frames"][20 * run["hz"]]["thermal"]
            assert thermal["rackC"] > carrying["rackC"]
            assert max(thermal["deckC"]) < max(carrying["deckC"])
            front, rear = carrying["freeBend"]
            assert front < rear
            front, rear = thermal["freeBend"]
            assert front > rear
        oven_runs[payload] = {
            "cycles": run["report"]["cycles"],
            "report": unloader,
            "recovery": recovery,
            "thermal": thermal,
        }
    history = oven_runs["cycle-12"]["cycles"]
    assert history[:1] == oven_runs["cycle-1"]["cycles"]
    assert abs(history[-1]["twist"][0]) > abs(history[0]["twist"][0]) > 0
    mirrored = cycle_control(path, path["cooling"]["fixture_link"][::-1])
    unforced = cycle_control(path, [[0, 0, 0], [0, 0, 0]])
    for forward, reverse in zip(
        history[-1]["twist"], mirrored["cold"]["twist"], strict=True
    ):
        assert abs(forward + reverse) < 1e-9
    assert mirrored["carryTwistRad"] < -0.0001
    assert abs(unforced["carryTwistRad"]) < 0.00001
    assert unforced["cold"]["twist"] == [0, 0] and unforced["cold"]["bend"] == [0, 0]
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
                    blind,
                    blocked,
                    weak,
                    no_rack,
                    edge,
                    slip,
                ],
                "runs": reports,
                "heavyTray": heavy["report"],
                "lowFriction": reduced["report"],
                "offCentre": uneven["report"],
                "ovenPickups": oven_runs,
                "cycleControls": {
                    "mirrored": mirrored,
                    "unforced": unforced,
                    "reverseTab": reverse_tab(path),
                },
            },
            indent=2,
        )
        + "\n"
    )
    print(output)


if __name__ == "__main__":
    verify()
