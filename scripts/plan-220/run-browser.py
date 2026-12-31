#!/usr/bin/env python3
"""Run kitchen mode in a browser (Plan 220, phases 1 to 3).

    python3 scripts/plan-220/run-browser.py

Pictures of each screen, `kitchen-mode-results.json` and
`kitchen-voice-results.json` go to output/playwright/plan-220. The voice
journey speaks into the page with the `say` command of macOS.
"""
import argparse
import base64
from concurrent.futures import ThreadPoolExecutor
import importlib.util
import json
from pathlib import Path
import subprocess
import tempfile
import uuid

ROOT = Path(__file__).resolve().parents[2]
ARTIFACTS = ROOT / "output/playwright/plan-220"
PORTAL = "http://127.0.0.1:3198"
JOURNEYS = ("kitchen-mode", "kitchen-voice")
SPOKEN = "What should I bake this afternoon?"


def load(path: str, name: str):
    spec = importlib.util.spec_from_file_location(name, ROOT / path)
    if spec is None or spec.loader is None:
        raise RuntimeError(f"{path} is unavailable")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def speech() -> str:
    with tempfile.TemporaryDirectory(prefix="pantry-speech-") as folder:
        path = Path(folder) / "spoken.wav"
        subprocess.run(
            ["say", "-v", "Samantha", "-o", str(path),
             "--data-format=LEI16@16000", SPOKEN],
            check=True, timeout=60,
        )
        return base64.b64encode(path.read_bytes()).decode()


def run(runner, cli: Path, name: str) -> None:
    session = "plan220-" + uuid.uuid4().hex[:8]
    journey = (ROOT / f"scripts/plan-220/browser-{name}.js").read_text()
    journey = journey.strip().removesuffix(";")
    journey = journey.replace("JOURNEY_ARTIFACTS", json.dumps(str(ARTIFACTS)))
    if "JOURNEY_SPEECH" in journey:
        journey = journey.replace("JOURNEY_SPEECH", json.dumps(speech()))
    runner.run_cli(cli, session, ["open", "about:blank"], "open")
    try:
        output = runner.run_cli(cli, session, ["run-code", journey], name)
    finally:
        runner.run_cli(cli, session, ["close"], "close")
    evidence = runner.result_json(output)
    if evidence.get("result") != "passed":
        raise RuntimeError(f"The journey {name} did not pass")
    results = json.dumps(evidence, indent=2)
    (ARTIFACTS / f"{name}-results.json").write_text(results + "\n")
    print(results)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--cli",
        type=Path,
        default=Path.home() / ".codex/skills/playwright/scripts/playwright_cli.sh",
    )
    parser.add_argument("--only", nargs="+", choices=JOURNEYS, default=JOURNEYS)
    args = parser.parse_args()
    ARTIFACTS.mkdir(parents=True, exist_ok=True)
    server = load("scripts/plan-40b/run-browser.py", "preview_server")
    runner = load("scripts/plan-53/run-browser.py", "browser_runner")
    runner.ARTIFACTS = ARTIFACTS
    with (ARTIFACTS / "vite.log").open("w") as log:
        vite = subprocess.Popen(
            ["pnpm", "--filter", "@kiji-kinetics/portal", "exec", "vite",
             "--host", "127.0.0.1", "--port", "3198", "--strictPort"],
            cwd=ROOT, start_new_session=True, stdout=log, stderr=subprocess.STDOUT,
        )
    try:
        server.wait_ready(PORTAL + "/home-preview.html", vite)
        with ThreadPoolExecutor() as pool:
            list(pool.map(lambda name: run(runner, args.cli, name), args.only))
    finally:
        server.stop(vite)


if __name__ == "__main__":
    main()
