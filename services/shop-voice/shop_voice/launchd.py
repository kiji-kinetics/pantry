"""The launchd job. It runs in the person's session, so that the install needs no administrator."""
import os
import plistlib
import shutil
import subprocess
import sys
import sysconfig
import time
from pathlib import Path

from . import kitchen
from .state import DEFAULT_LABEL, home

BOOTSTRAP_ATTEMPTS = 10


def label() -> str:
    return os.environ.get("PANTRY_VOICE_LABEL", DEFAULT_LABEL)


def plist_path() -> Path:
    return Path.home() / "Library/LaunchAgents" / f"{label()}.plist"


def _domain() -> str:
    return f"gui/{os.getuid()}"


def _named_app() -> str:
    """Python as an app with a name. When launchd starts a program, macOS lets it ask for the microphone only
    if it is such an app. The signature is local, so a new Python asks the person again."""
    python = Path(os.path.realpath(sys.executable))
    app = home() / "KijiPantryVoice.app"
    program = app / "Contents/MacOS/kiji-pantry-voice"
    library = app / "Contents/lib"
    if program.exists() and library.resolve() == python.parents[1] / "lib":
        return str(program)
    shutil.rmtree(app, ignore_errors=True)
    program.parent.mkdir(parents=True)
    shutil.copy(python, program)
    library.symlink_to(python.parents[1] / "lib")
    (app / "Contents/Info.plist").write_bytes(plistlib.dumps({
        "CFBundleExecutable": program.name,
        "CFBundleIdentifier": DEFAULT_LABEL,
        "CFBundleName": "Kiji Pantry Voice",
        "CFBundlePackageType": "APPL",
        "LSUIElement": True,
        "NSMicrophoneUsageDescription": "The kitchen says short commands to Kiji Pantry. No sound leaves this Mac.",
    }))
    subprocess.run(["/usr/bin/codesign", "--force", "--sign", "-", str(program)], check=True, capture_output=True)
    return str(program)


def _program() -> tuple[str, dict[str, str]]:
    source = str(home() / "app")
    if kitchen.load_session() is None:
        return sys.executable, {"PYTHONPATH": source}
    packages = sysconfig.get_path("purelib")
    return _named_app(), {"PYTHONHOME": sys.base_prefix, "PYTHONPATH": f"{source}:{packages}"}


def write_and_start() -> None:
    log = home() / "service.log"
    program, python = _program()
    job = {
        "Label": label(),
        "ProgramArguments": [program, "-m", "shop_voice", "run"],
        "EnvironmentVariables": {"PANTRY_VOICE_HOME": str(home()), "PYTHONUNBUFFERED": "1", **python},
        "WorkingDirectory": str(home()),
        "RunAtLoad": True,
        # A revoked service exits with 0 and stays stopped. Any other exit restarts it.
        "KeepAlive": {"SuccessfulExit": False},
        "ThrottleInterval": 10,
        "ProcessType": "Interactive",
        "StandardOutPath": str(log),
        "StandardErrorPath": str(log),
    }
    path = plist_path()
    path.parent.mkdir(parents=True, exist_ok=True)
    stop()
    path.write_bytes(plistlib.dumps(job))
    # After a stop, launchd refuses the same job for a moment. An update always comes here.
    for _ in range(BOOTSTRAP_ATTEMPTS - 1):
        if subprocess.run(["launchctl", "bootstrap", _domain(), str(path)], capture_output=True).returncode == 0:
            return
        time.sleep(1)
    subprocess.run(["launchctl", "bootstrap", _domain(), str(path)], check=True)


def stop() -> None:
    subprocess.run(["launchctl", "bootout", f"{_domain()}/{label()}"], capture_output=True)


def remove() -> None:
    stop()
    plist_path().unlink(missing_ok=True)
