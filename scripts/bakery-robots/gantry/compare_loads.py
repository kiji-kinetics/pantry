"""Compare one and two rows on the same 400 × 300 mm tray."""

import json

from alignment import trial
from lift import STATIONS, loaded_mass


def compare_loads():
    results = []
    centre_row = [(x, 0) for x in (-0.13, 0, 0.13)]
    for stations in (centre_row, STATIONS):
        for depth_mm in (0, -0.5, 0.5, 1):
            result = trial((0, depth_mm, 0, 0), stations=stations)
            results.append({
                "initial_pies": len(stations),
                "load_kg": round(loaded_mass(stations), 3),
                **result,
            })
    return results


if __name__ == "__main__":
    print(json.dumps(compare_loads(), indent=2))
