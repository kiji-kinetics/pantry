"""Estimate one grip parameter set per bench CSV. Never change the running controller."""

import json
import sys
from pathlib import Path

import numpy as np


def fit_sensor(time, reference, sensor):
    # Compare every lag on the same interval. Fit the zero offset and slow
    # drift independently of latency so a biased sensor does not look late.
    interval = np.diff(time)
    dt = np.median(interval)
    if dt <= 0 or not np.allclose(interval, dt, rtol=0.01):
        raise ValueError("Use synchronized, uniformly spaced samples")
    if dt > 0.020001 or time[-1] - time[0] < 0.5:
        raise ValueError("Record at least 0.5 seconds at 50 Hz or faster")
    limit = round(0.05 / dt)
    elapsed = time[limit:] - time[0]
    fits = []
    for lag in range(limit + 1):
        signal = reference[limit - lag : len(time) - lag]
        design = np.column_stack((signal, np.ones_like(elapsed), elapsed))
        coefficients, _, rank, _ = np.linalg.lstsq(design, sensor[limit:], rcond=None)
        if rank < 3:
            raise ValueError("Include several load changes and steady holds")
        residual = sensor[limit:] - design @ coefficients
        fits.append((np.sqrt(np.mean(residual**2)), lag, coefficients))
    noise, lag, (gain, bias, drift) = min(fits)
    if lag == limit or gain <= 0:
        raise ValueError("Check sensor polarity and timing. No usable lag below 50 ms")
    return {
        "delay_ms": 1000 * lag * dt,
        "gain": gain,
        "bias_n": bias,
        "drift_n_per_s": drift,
        "residual_rms_n": noise,
    }


def fit_stiffness(load, displacement, unit):
    # Use settled samples. The intercept absorbs the unloaded fixture offset.
    if len(np.unique(load)) < 3:
        raise ValueError("Include at least three distinct loads")
    compliance, offset = np.polyfit(load, displacement, 1)
    if compliance <= 0:
        raise ValueError("Check the signs of the load and displacement")
    error = displacement - (compliance * load + offset)
    return {
        unit: 1000 / compliance,
        "offset": offset,
        "displacement_rms": np.sqrt(np.mean(error**2)),
    }


def fit(path):
    rows = np.genfromtxt(path, delimiter=",", names=True, ndmin=1)
    if len(rows) < 3 or not all(
        np.isfinite(rows[name]).all() for name in rows.dtype.names
    ):
        raise ValueError(f"{path} needs at least three complete numeric rows")
    match rows.dtype.names:
        case ("time_s", "reference_n", "sensor_n"):
            return fit_sensor(rows["time_s"], rows["reference_n"], rows["sensor_n"])
        case ("force_n", "deflection_mm"):
            return fit_stiffness(
                rows["force_n"], rows["deflection_mm"], "stiffness_n_per_m"
            )
        case ("moment_nm", "bend_mrad"):
            return fit_stiffness(
                rows["moment_nm"], rows["bend_mrad"], "stiffness_nm_per_rad"
            )
        case _:
            raise ValueError(f"Unknown bench columns in {path}. See the gantry README")


if __name__ == "__main__":
    if not sys.argv[1:]:
        raise SystemExit("Usage: python fit_grip.py MEASUREMENTS.csv [...]")
    print(
        json.dumps(
            {name: fit(Path(name)) for name in sys.argv[1:]}, indent=2, allow_nan=False
        )
    )
