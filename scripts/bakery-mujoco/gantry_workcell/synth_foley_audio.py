"""Telemetry-Driven Mechanical & Bakery Foley Synthesizer for Kiji Gantry Replays.

Generates a 48 kHz stereo foley audio track directly from Kiji Gantry physics
telemetry (either an offline high-fi rollout JSON from `verify_highfi_gauntlet.py`
or a `bakery-native` recording JSON), and optionally muxes it onto a Blender
Cycles MP4 render via `ffmpeg`.

Synthesized physical audio layers:
  1. Overhead HIWIN linear rail carriage glide hum (stereo-panned by rail X)
  2. FAIRINO FR10 harmonic-drive servo whine (driven by joint speeds |qd|)
  3. Fork-and-rim clamp actuation & metallic seating thock
  4. Aluminum-on-stainless rail clinks & brushed-metal sliding scrape
  5. MBCO-4ME oven door latch snap, heavy cabinet close thud, convection fan
     airflow hum, and post-bake warm steam release hiss
  6. Subtle boutique patisserie room tone + tiled-kitchen early reflections

Usage:
  /Users/pta/.venvs/mujoco-studio/bin/python \
    scripts/bakery-mujoco/gantry_workcell/synth_foley_audio.py \
    --rollout /tmp/highfi_rollout.json \
    --out-wav /tmp/foley.wav \
    --mux-video /tmp/cycles.mp4 \
    --out-mp4 /tmp/cycles_with_foley.mp4
"""

from __future__ import annotations

import argparse
import json
import math
import pathlib
import subprocess
import wave
from typing import Any

import numpy as np

SAMPLE_RATE = 48_000


def _moving_avg(x: np.ndarray, window: int) -> np.ndarray:
    if window <= 1:
        return x
    k = np.ones(window, dtype=np.float64) / float(window)
    return np.convolve(x, k, mode="same")


def _bandpass_fft(x: np.ndarray, sr: int, f_lo: float, f_hi: float) -> np.ndarray:
    n = len(x)
    spec = np.fft.rfft(x)
    freqs = np.fft.rfftfreq(n, d=1.0 / sr)
    # Smooth cosine-rolled edges to prevent ringing
    lo_edge = np.clip((freqs - f_lo * 0.7) / max(1.0, f_lo * 0.6), 0.0, 1.0)
    hi_edge = np.clip((f_hi * 1.3 - freqs) / max(1.0, f_hi * 0.6), 0.0, 1.0)
    mask = 0.5 * (1.0 - np.cos(np.pi * lo_edge)) * 0.5 * (1.0 - np.cos(np.pi * hi_edge))
    return np.fft.irfft(spec * mask, n=n)


def _add_modal_ping(
    buf_l: np.ndarray,
    buf_r: np.ndarray,
    start_idx: int,
    gain: float,
    pan: float,
    modes_hz: tuple[float, ...],
    decays_s: tuple[float, ...],
    sr: int = SAMPLE_RATE,
) -> None:
    dur_s = max(decays_s) * 4.5
    n = int(dur_s * sr)
    if start_idx >= len(buf_l) or n <= 4:
        return
    end_idx = min(len(buf_l), start_idx + n)
    m = end_idx - start_idx
    t = np.arange(m, dtype=np.float64) / sr
    sig = np.zeros(m, dtype=np.float64)
    # Tiny crisp attack (1.5 ms) avoids digital click
    attack = np.minimum(1.0, t / 0.0015)
    for idx, (f, tau) in enumerate(zip(modes_hz, decays_s)):
        amp = 1.0 / (1.0 + 0.45 * idx)
        sig += amp * np.sin(2.0 * np.pi * f * t) * np.exp(-t / tau)
    sig *= attack * gain
    gl = math.cos(0.25 * math.pi * (pan + 1.0))
    gr = math.sin(0.25 * math.pi * (pan + 1.0))
    buf_l[start_idx:end_idx] += sig * gl
    buf_r[start_idx:end_idx] += sig * gr


def _load_telemetry(path: pathlib.Path) -> dict[str, Any]:
    raw = json.loads(path.read_text(encoding="utf-8"))
    if "frames" in raw:
        frames = raw["frames"]
        t = np.array([float(f["t"]) for f in frames], dtype=np.float64)
        rail_x = np.array([float(f.get("railX", f.get("rail_x", 0.0))) for f in frames], dtype=np.float64)
        rail_v = np.array([float(f.get("railV", f.get("rail_v", 0.0))) for f in frames], dtype=np.float64)
        q = np.array([f.get("joints", f.get("q", [0.0] * 6)) for f in frames], dtype=np.float64)
        qd = np.array([f.get("qd", [0.0] * 6) for f in frames], dtype=np.float64)
        clamp_m = np.array([float(f.get("clampM", f.get("clamp_m", 0.03))) for f in frames], dtype=np.float64)
        door_rad = np.array([float(f.get("doorRad", f.get("door_rad", 0.0))) for f in frames], dtype=np.float64)
        fan_rad_s = np.array([float(f.get("fanRadS", f.get("fan_rad_s", 0.0))) for f in frames], dtype=np.float64)
        oven_touch = np.array([float(f.get("ovenRail2TouchN", f.get("oven_touch_n", 0.0))) for f in frames], dtype=np.float64)
        wf = np.array([f.get("wristForceN", f.get("wrist_force_n", [0.0, 0.0, 0.0])) for f in frames], dtype=np.float64)
        labels = [str(f.get("phase", f.get("label", ""))) for f in frames]
    elif "samples" in raw:
        samples = raw["samples"]
        dt = float(raw.get("timestep", 0.002))
        t = np.array([float(s.get("step", i)) * dt for i, s in enumerate(samples)], dtype=np.float64)
        t -= t[0] if len(t) else 0.0
        rail_x = np.array([float(s.get("railX", 0.0)) for s in samples], dtype=np.float64)
        rail_v = np.gradient(rail_x, np.maximum(t, 1e-6)) if len(t) > 1 else np.zeros_like(rail_x)
        q = np.array([s.get("joints", [0.0] * 6) for s in samples], dtype=np.float64)
        qd = np.gradient(q, axis=0) / max(1e-4, float(np.median(np.diff(t)))) if len(t) > 1 else np.zeros_like(q)
        clamp_m = np.array([float(s.get("clampM", 0.03)) for s in samples], dtype=np.float64)
        door_rad = np.array([float(s.get("doorRad", 0.0)) for s in samples], dtype=np.float64)
        fan_rad = np.array([float(s.get("fanRad", 0.0)) for s in samples], dtype=np.float64)
        fan_rad_s = (
            np.abs(np.gradient(fan_rad) / max(1e-4, float(np.median(np.diff(t)))))
            if len(t) > 1
            else np.zeros_like(fan_rad)
        )
        oven_touch = np.array([float(s.get("ovenRail2TouchN", 0.0)) for s in samples], dtype=np.float64)
        wf = np.array([s.get("wristForceN", [0.0, 0.0, 0.0]) for s in samples], dtype=np.float64)
        labels = [str(s.get("control", {}).get("phase", "")) for s in samples]
    else:
        raise ValueError(f"Unrecognized rollout/recording JSON structure in {path}")

    return {
        "t": t,
        "rail_x": rail_x,
        "rail_v": rail_v,
        "q": q,
        "qd": qd,
        "clamp_m": clamp_m,
        "door_rad": door_rad,
        "fan_rad_s": fan_rad_s,
        "oven_touch": oven_touch,
        "wrist_force_mag": np.linalg.norm(wf, axis=1),
        "labels": labels,
    }


def synthesize_foley(
    telemetry: dict[str, Any],
    start_s: float = 0.0,
    duration_s: float | None = None,
    sr: int = SAMPLE_RATE,
    seed: int = 2026,
) -> tuple[np.ndarray, np.ndarray]:
    t_src = telemetry["t"]
    t_end_src = float(t_src[-1]) if len(t_src) else 1.0
    total_dur = max(0.25, (t_end_src - start_s) if duration_s is None else min(duration_s, max(0.25, t_end_src - start_s)))
    n_samples = int(round(total_dur * sr))
    t_aud = start_s + np.arange(n_samples, dtype=np.float64) / sr

    def interp(arr: np.ndarray) -> np.ndarray:
        return np.interp(t_aud, t_src, arr)

    rail_x = interp(telemetry["rail_x"])
    rail_v = np.abs(interp(telemetry["rail_v"]))
    qd_mag = np.sqrt(np.sum(telemetry["qd"] ** 2, axis=1))
    qd_norm = interp(qd_mag)
    clamp_m = interp(telemetry["clamp_m"])
    clamp_v = np.abs(np.gradient(clamp_m) * sr)
    door_rad = interp(telemetry["door_rad"])
    door_v = np.abs(np.gradient(door_rad) * sr)
    fan_rad_s = interp(telemetry["fan_rad_s"])
    oven_touch = interp(telemetry["oven_touch"])
    wrist_f = interp(telemetry["wrist_force_mag"])

    rng = np.random.default_rng(seed)
    white = rng.standard_normal(n_samples)
    white2 = rng.standard_normal(n_samples)

    # Stereo panning from carriage X position (-0.9..+1.7 -> -0.55..+0.55)
    pan_arm = np.clip((rail_x - 0.35) / 2.2, -0.55, 0.55)
    arm_l = np.cos(0.25 * np.pi * (pan_arm + 1.0))
    arm_r = np.sin(0.25 * np.pi * (pan_arm + 1.0))

    left = np.zeros(n_samples, dtype=np.float64)
    right = np.zeros(n_samples, dtype=np.float64)

    # 1. Boutique bakery room tone (warm, subtle HVAC + daylight studio floor)
    room_noise = _bandpass_fft(white, sr, 70.0, 520.0)
    hum_60 = 0.0022 * np.sin(2.0 * np.pi * 60.0 * t_aud) + 0.0011 * np.sin(2.0 * np.pi * 120.0 * t_aud)
    left += 0.005 * room_noise + hum_60
    right += 0.005 * _bandpass_fft(white2, sr, 70.0, 520.0) + hum_60

    # 2. HIWIN overhead linear rail glide (bearing roll + belt hum)
    rail_env = _moving_avg(np.clip(rail_v / 0.55, 0.0, 1.0), int(0.03 * sr))
    rail_band = _bandpass_fft(white, sr, 180.0, 1050.0)
    rail_freq = 125.0 + 210.0 * rail_env
    rail_phase = 2.0 * np.pi * np.cumsum(rail_freq) / sr
    rail_sig = rail_env * (0.085 * rail_band + 0.022 * np.sin(rail_phase) + 0.010 * np.sin(2.0 * rail_phase))
    left += rail_sig * arm_l
    right += rail_sig * arm_r

    # 3. FR10 harmonic-drive cobot servo whine (clean strain-wave gear harmonics)
    qd_env = _moving_avg(np.clip(qd_norm / 2.2, 0.0, 1.0), int(0.025 * sr))
    f_servo = 320.0 + 460.0 * qd_env
    p_servo = 2.0 * np.pi * np.cumsum(f_servo) / sr
    servo_sig = (qd_env ** 1.15) * (
        0.028 * np.sin(p_servo)
        + 0.014 * np.sin(2.01 * p_servo)
        + 0.007 * np.sin(3.48 * p_servo)
    )
    left += servo_sig * arm_l
    right += servo_sig * arm_r

    # 4. Clamp actuator slide & metallic rim grip/release events
    clamp_env = _moving_avg(np.clip(clamp_v / 0.09, 0.0, 1.0), int(0.015 * sr))
    clamp_sig = clamp_env * 0.045 * _bandpass_fft(white2, sr, 900.0, 3200.0)
    left += clamp_sig * arm_l
    right += clamp_sig * arm_r

    # Discrete clamp close/open clicks
    clamp_closed = clamp_m < 0.002
    clamp_edges = np.flatnonzero(np.diff(clamp_closed.astype(np.int8)) != 0)
    for idx in clamp_edges:
        is_close = bool(clamp_closed[idx + 1])
        pan = float(pan_arm[idx])
        if is_close:
            _add_modal_ping(left, right, int(idx), 0.14, pan, (420.0, 1340.0, 2980.0), (0.018, 0.025, 0.015), sr)
        else:
            _add_modal_ping(left, right, int(idx), 0.09, pan, (880.0, 2150.0, 3900.0), (0.012, 0.018, 0.012), sr)

    # 5. Aluminum-on-stainless rail contact clinks & brushed-metal scrape
    oven_pan = 0.08  # Oven sits slightly right of center
    touch_on = oven_touch > 1.8
    touch_rises = np.flatnonzero(np.diff(touch_on.astype(np.int8)) > 0)
    last_ping = -sr
    for idx in touch_rises:
        if idx - last_ping < int(0.45 * sr):
            continue
        last_ping = int(idx)
        _add_modal_ping(
            left,
            right,
            int(idx),
            0.19,
            oven_pan,
            (1160.0, 2410.0, 4180.0, 5920.0),
            (0.042, 0.032, 0.022, 0.014),
            sr,
        )

    # Subtle brushed-metal sliding friction during active tray insertion/withdrawal
    wf_dyn = np.abs(np.gradient(wrist_f) * sr)
    scrape_env = _moving_avg(np.clip((wf_dyn - 18.0) / 140.0, 0.0, 1.0), int(0.04 * sr))
    scrape_sig = scrape_env * 0.055 * _bandpass_fft(white, sr, 2100.0, 6200.0)
    left += scrape_sig * arm_l
    right += scrape_sig * arm_r

    # 6. MBCO-4ME oven door hinge sweep, latch click, heavy cabinet close thud
    door_open = door_rad > 0.05
    door_edges = np.flatnonzero(np.diff(door_open.astype(np.int8)) != 0)
    bake_seen = False
    label_idx = np.clip(np.searchsorted(t_src, t_aud) - 1, 0, max(0, len(telemetry["labels"]) - 1))
    baking_mask = np.array(["Baking" in telemetry["labels"][i] for i in label_idx], dtype=bool)
    first_bake_sample = int(np.argmax(baking_mask)) if np.any(baking_mask) else n_samples + 1

    steam_env = np.zeros(n_samples, dtype=np.float64)
    for idx in door_edges:
        opening = bool(door_open[idx + 1])
        if opening:
            # Mechanical handle latch release click
            _add_modal_ping(left, right, int(idx), 0.16, oven_pan, (640.0, 1780.0, 3450.0), (0.015, 0.022, 0.012), sr)
            if idx > first_bake_sample:
                bake_seen = True
                # Warm steam escape hiss after bake dwell
                s_len = min(n_samples - int(idx), int(1.8 * sr))
                st = np.arange(s_len, dtype=np.float64) / sr
                steam_env[int(idx) : int(idx) + s_len] += (1.0 - np.exp(-st / 0.08)) * np.exp(-st / 0.55)
        else:
            # Heavy insulated stainless door close thud + latch engage
            _add_modal_ping(left, right, int(idx), 0.24, oven_pan, (95.0, 195.0, 520.0, 1480.0), (0.055, 0.038, 0.024, 0.014), sr)

    door_sweep_env = _moving_avg(np.clip(door_v / 1.4, 0.0, 1.0), int(0.03 * sr))
    door_sweep = door_sweep_env * 0.04 * _bandpass_fft(white2, sr, 280.0, 1400.0)
    ol = math.cos(0.25 * math.pi * (oven_pan + 1.0))
    or_ = math.sin(0.25 * math.pi * (oven_pan + 1.0))
    left += door_sweep * ol
    right += door_sweep * or_

    if bake_seen or np.any(steam_env > 0.0):
        steam_sig = steam_env * 0.075 * _bandpass_fft(white, sr, 2400.0, 8200.0)
        left += steam_sig * ol
        right += steam_sig * or_

    # 7. Convection fan warm airflow whoosh & subtle blade-pass hum
    fan_env = _moving_avg(np.clip(fan_rad_s / 155.0, 0.0, 1.0), int(0.08 * sr))
    fan_air = _bandpass_fft(white2, sr, 150.0, 740.0)
    fan_blade = np.sin(2.0 * np.pi * 74.0 * t_aud) + 0.45 * np.sin(2.0 * np.pi * 148.0 * t_aud)
    fan_sig = fan_env * (0.065 * fan_air + 0.014 * fan_blade)
    left += fan_sig * ol
    right += fan_sig * or_

    # 8. Short boutique tiled-kitchen early reflections (11 ms, 23 ms, 37 ms)
    rev_l = left.copy()
    rev_r = right.copy()
    for delay_ms, gain_same, gain_cross in ((11.0, 0.14, 0.08), (23.0, 0.09, 0.11), (37.0, 0.06, 0.07)):
        d = int(delay_ms * 0.001 * sr)
        if d < n_samples:
            rev_l[d:] += gain_same * left[:-d] + gain_cross * right[:-d]
            rev_r[d:] += gain_same * right[:-d] + gain_cross * left[:-d]

    # Gentle fade-in / fade-out (40 ms) + soft limiter at -1.5 dBFS
    fade = min(int(0.04 * sr), n_samples // 4)
    if fade > 1:
        ramp = np.linspace(0.0, 1.0, fade)
        rev_l[:fade] *= ramp
        rev_r[:fade] *= ramp
        rev_l[-fade:] *= ramp[::-1]
        rev_r[-fade:] *= ramp[::-1]

    peak = max(float(np.max(np.abs(rev_l))), float(np.max(np.abs(rev_r))), 1e-6)
    norm = min(1.0, 0.85 / peak)
    out_l = np.tanh(rev_l * norm * 1.15) * 0.84
    out_r = np.tanh(rev_r * norm * 1.15) * 0.84
    return out_l, out_r


def write_stereo_wav(path: pathlib.Path, left: np.ndarray, right: np.ndarray, sr: int = SAMPLE_RATE) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    interleaved = np.empty(len(left) * 2, dtype=np.int16)
    interleaved[0::2] = np.clip(left * 32767.0, -32767, 32767).astype(np.int16)
    interleaved[1::2] = np.clip(right * 32767.0, -32767, 32767).astype(np.int16)
    with wave.open(str(path), "wb") as wf:
        wf.setnchannels(2)
        wf.setsampwidth(2)
        wf.setframerate(sr)
        wf.writeframes(interleaved.tobytes())


def mux_video_audio(video_in: pathlib.Path, wav_in: pathlib.Path, mp4_out: pathlib.Path) -> None:
    mp4_out.parent.mkdir(parents=True, exist_ok=True)
    subprocess.run(
        [
            "ffmpeg",
            "-y",
            "-i",
            str(video_in),
            "-i",
            str(wav_in),
            "-c:v",
            "copy",
            "-c:a",
            "aac",
            "-b:a",
            "192k",
            "-shortest",
            str(mp4_out),
        ],
        check=True,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.PIPE,
    )


def main() -> None:
    ap = argparse.ArgumentParser(description="Synthesize mechanical & bakery foley audio from Kiji Gantry telemetry.")
    ap.add_argument("--rollout", type=pathlib.Path, required=True, help="High-fi rollout or bakery-native recording JSON")
    ap.add_argument("--out-wav", type=pathlib.Path, required=True, help="Destination 48 kHz stereo WAV path")
    ap.add_argument("--start-s", type=float, default=0.0, help="Clip start time in seconds (matches Cycles window)")
    ap.add_argument("--duration-s", type=float, default=None, help="Clip duration in seconds (default: full rollout)")
    ap.add_argument("--mux-video", type=pathlib.Path, default=None, help="Optional input MP4 to mux audio onto")
    ap.add_argument("--out-mp4", type=pathlib.Path, default=None, help="Destination muxed MP4 path")
    args = ap.parse_args()

    telemetry = _load_telemetry(args.rollout)
    left, right = synthesize_foley(telemetry, start_s=args.start_s, duration_s=args.duration_s)
    write_stereo_wav(args.out_wav, left, right)
    dur = len(left) / SAMPLE_RATE
    rms_db = 20.0 * math.log10(max(1e-6, float(np.sqrt(0.5 * (np.mean(left**2) + np.mean(right**2))))))
    print(f"Wrote foley WAV {args.out_wav} ({dur:.2f}s, 48 kHz stereo, RMS={rms_db:.1f} dBFS)")

    if args.mux_video and args.out_mp4:
        mux_video_audio(args.mux_video, args.out_wav, args.out_mp4)
        print(f"Muxed showcase MP4 -> {args.out_mp4} ({args.out_mp4.stat().st_size / 1024:.1f} KiB)")


if __name__ == "__main__":
    main()
