"""Shady Lake supervised FAN 3 acceptance trial (Chromebook only).

This is a deliberately separate, single-shot, explicitly human-authorized
hardware test. It does not run or unlock Shady Lake's wall control API.
Only one FAN 3 command may be sent; ON/OFF APIs are never invoked.

Usage after stopping the preview server:
  python local-bridges/supervised-fan3-trial.py

The owner must be physically beside the Levoit, confirm it is ON and Low,
then type the exact confirmation phrase. No command without that action.
Passwords stay in process memory; no file or production/Railway traffic.
"""
from __future__ import annotations

import asyncio
import getpass
import importlib.util
from pathlib import Path
import socket
import sys

from pyvesync import VeSync

from core200s_evidence import read_core200s_cloud
from vesync_auth_failure import login_failure_message

ROOT = Path(__file__).resolve().parent
PORT = 8787
CONFIRMATION = "FAN 3"


def load_mapping():
    spec = importlib.util.spec_from_file_location(
        "shady_lake_fan_trial_mapping", ROOT / "levoit-vesync.py"
    )
    mapping = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mapping)
    return mapping


def local_lab_stopped():
    """Refuse to coexist with a potentially active wall-command server."""
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
        try:
            sock.bind(("127.0.0.1", PORT))
            return True
        except OSError:
            return False


def is_low(state):
    """Only act on a freshly reported, running manual Low state."""
    return (state.get("power") is True and state.get("fan") == "Low"
            and state.get("mode") == "manual")


def is_high(state):
    return (state.get("power") is True and state.get("fan") == "High"
            and state.get("mode") == "manual")


def human_authorized(answer):
    return answer == CONFIRMATION


async def guarded_fan3(device, *, read=read_core200s_cloud, pause=asyncio.sleep):
    """Exactly one non-power write, with independent pre/post cloud reads.

    The owner must have already confirmed physical ON + Low before calling.
    Returns (attempted, cloud_verified). Any preflight failure prevents writes.
    """
    try:
        before = await read(device)
    except Exception:
        return False, False
    if not is_low(before):
        return False, False

    # The only hardware-mutating operation in this file. Never retry it.
    try:
        accepted = await device.set_fan_speed(3)
    except Exception:
        # The API may have acted even if the client did not get a response.
        return True, False
    if accepted is not True:
        return True, False

    for _ in range(6):
        await pause(2)
        try:
            if is_high(await read(device)):
                return True, True
        except Exception:
            pass
    return True, False


async def main():
    print("SHADY LAKE | SUPERVISED FAN 3 TRIAL")
    print("LOCAL ONLY | ONE SPEED COMMAND MAXIMUM | NO POWER OFF API")
    print("The existing dashboard real-control lockout is unchanged.\n")
    if not local_lab_stopped():
        print("STOP: local port 8787 is in use. End the preview lab with Ctrl+C first.")
        print("No purifier command issued.")
        return 2

    username = getpass.getpass("VeSync email (hidden): ").strip()
    password = getpass.getpass("VeSync password (hidden): ")
    if not username or not password:
        print("Missing credentials. No purifier command issued.")
        return 2

    mapping = load_mapping()
    async with VeSync(
        username=username, password=password,
        country_code="US", time_zone="America/Chicago", redact=True,
    ) as manager:
        try:
            await manager.login()
        except Exception as exc:
            print("Authentication stopped:", login_failure_message(exc))
            print("No purifier command issued. No credentials saved.")
            return 2
        if not manager.enabled:
            print("VeSync session not enabled; no command issued.")
            return 2

        try:
            await manager.get_devices()
            device = mapping.select_purifier(manager, "")
            first = await read_core200s_cloud(device)
            await asyncio.sleep(2)
            second = await read_core200s_cloud(device)
        except Exception as exc:
            print("Cloud preflight unavailable:", type(exc).__name__)
            print("No purifier command issued.")
            return 2

        if not is_low(first) or not is_low(second):
            print("STOP: two cloud preflight samples did not both report ON / Low / manual.")
            print("No purifier command issued.")
            return 2

        print("CLOUD PREFLIGHT: two fresh reads report ON / Low / manual.")
        print("Check the purifier physically. It must be ON and running Low.")
        print("One FAN 3 command may change the fan to High, but must not turn it OFF.")
        approval = input("When physically beside it, type FAN 3 to authorize one command: ").strip()
        if not human_authorized(approval):
            print("Not authorized. No purifier command issued.")
            return 2

        attempted, verified = await guarded_fan3(device)
        if not attempted:
            print("PRE-ACTUATION CLOUD STATE CHANGED OR UNAVAILABLE. No command issued.")
            return 2
        print("ONE FAN 3 COMMAND ATTEMPTED. No automatic retry; no power API called.")
        print("POST-COMMAND CLOUD STATUS:", "ON / High CONFIRMED BY CLOUD"
              if verified else "NOT CONFIRMED BY CLOUD")
        print("Inspect the physical unit. Never infer physical success from cloud alone.")
        observation = input("If the purifier is physically ON and High, type OBSERVED HIGH: ").strip()
        if verified and observation == "OBSERVED HIGH":
            print("SUPERVISED FAN 3 TRIAL PASS: one command, fresh cloud High, physical High reported.")
            print("POWER OFF pathway still unqualified; wall real control remains LOCKED.")
            return 0
        print("SUPERVISED FAN 3 TRIAL NOT ACCEPTED: cloud and physical proof incomplete.")
        print("Use the physical purifier buttons if needed; do not retry this command.")
        return 2


if __name__ == "__main__":
    try:
        sys.exit(asyncio.run(main()))
    except (KeyboardInterrupt, EOFError):
        print("\nTRIAL INTERRUPTED. If authorization had been given, inspect the physical "
              "purifier; command outcome might be unknown. Do not retry automatically.")
        sys.exit(130)
    except Exception as exc:
        print("TRIAL ABORTED (" + type(exc).__name__ +
              "). Check the physical unit; no command should be assumed successful.")
        sys.exit(2)
