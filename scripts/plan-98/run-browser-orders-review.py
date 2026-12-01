#!/usr/bin/env python3
"""Run Orders › Needs review and an order's Payment section in a browser
(Plan 98 Slice 3).

    python3 scripts/plan-98/run-browser-orders-review.py

The review list, its resolution dialog, the list of an operator and the
KOMOJU refund record of a konbini order, at 390 px and at desktop width. The
pictures and `orders-review-results.json` go to output/plan-98/orders-review.
"""
import argparse
import importlib.util
import json
from pathlib import Path
import subprocess
import uuid

ROOT = Path(__file__).resolve().parents[2]
ARTIFACTS = ROOT / "output/plan-98/orders-review"
PORTAL = "http://127.0.0.1:3199"


def load(path: str, name: str):
    spec = importlib.util.spec_from_file_location(name, ROOT / path)
    if spec is None or spec.loader is None:
        raise RuntimeError(f"{path} is unavailable")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--cli",
        type=Path,
        default=Path.home() / ".codex/skills/playwright/scripts/playwright_cli.sh",
    )
    args = parser.parse_args()
    ARTIFACTS.mkdir(parents=True, exist_ok=True)
    server = load("scripts/plan-40b/run-browser.py", "preview_server")
    runner = load("scripts/plan-53/run-browser.py", "browser_runner")
    runner.ARTIFACTS = ARTIFACTS
    session = "plan98p2-" + uuid.uuid4().hex[:8]
    opened = False
    with (ARTIFACTS / "vite.log").open("w") as log:
        vite = subprocess.Popen(
            ["pnpm", "--filter", "@kiji-kinetics/portal", "exec", "vite",
             "--host", "127.0.0.1", "--port", "3199", "--strictPort"],
            cwd=ROOT, start_new_session=True, stdout=log, stderr=subprocess.STDOUT,
        )
    try:
        server.wait_ready(PORTAL + "/orders-review-preview.html", vite)
        runner.run_cli(args.cli, session, ["open", "about:blank"], "open")
        opened = True
        journey = (ROOT / "scripts/plan-98/browser-orders-review.js").read_text()
        journey = journey.strip().removesuffix(";")
        journey = journey.replace("JOURNEY_ARTIFACTS", json.dumps(str(ARTIFACTS)))
        output = runner.run_cli(args.cli, session, ["run-code", journey], "journey")
        evidence = runner.result_json(output)
        if evidence.get("result") != "passed":
            raise RuntimeError("The journey did not pass")
        (ARTIFACTS / "orders-review-results.json").write_text(
            json.dumps(evidence, indent=2) + "\n"
        )
        print(json.dumps(evidence, indent=2))
    finally:
        try:
            if opened:
                runner.run_cli(args.cli, session, ["close"], "close")
        finally:
            server.stop(vite)


if __name__ == "__main__":
    main()
