"""Single source of truth for the Blender executable path across bakery builders.

Reads the ``BLENDER`` environment variable and falls back to the standard macOS
Blender.app installation path.
"""

from __future__ import annotations

import os
import subprocess
from pathlib import Path
from typing import Sequence

DEFAULT_BLENDER_BIN = Path("/Applications/Blender.app/Contents/MacOS/Blender")


def blender_bin() -> Path:
    """Return the Blender executable path from ``$BLENDER`` or the default path."""
    override = os.environ.get("BLENDER", "").strip()
    return Path(override) if override else DEFAULT_BLENDER_BIN


BLENDER_BIN = blender_bin()


def blender_command_hint() -> str:
    """Return a shell command snippet that respects ``$BLENDER`` for generated docs."""
    return f'"${{BLENDER:-{DEFAULT_BLENDER_BIN}}}"'


def run_blender(
    script: Path,
    extra_args: Sequence[str] = (),
    *,
    background: bool = True,
    check: bool = True,
) -> subprocess.CompletedProcess[str]:
    """Run a Python script inside Blender using ``blender_bin()``."""
    cmd = [str(blender_bin())]
    if background:
        cmd.append("--background")
    cmd.extend(["--python", str(script)])
    if extra_args:
        cmd.append("--")
        cmd.extend(str(arg) for arg in extra_args)
    return subprocess.run(cmd, check=check, text=True)
