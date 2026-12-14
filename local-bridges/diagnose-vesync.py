"""Read-only, credential-safe investigation of Core 200S state discrepancies.

Run with existing shady-lake Python virtualenv:
  python local-bridges/diagnose-vesync.py --expect-fan Low

Uses hidden getpass prompts. Prints only normalized state, no tokens, device
identifiers, server responses or credentials. Does not run the web server or
issue any device-changing command.
"""
import argparse
import asyncio
import getpass
import importlib.util
import sys
import urllib.request

from pyvesync import VeSync
from vesync_auth_failure import login_failure_message
from core200s_evidence import read_core200s_cloud, CloudStatusUnavailable


def load_mapping():
    spec = importlib.util.spec_from_file_location(
        "shady_lake_mapping", __file__.replace("diagnose-vesync.py", "levoit-vesync.py")
    )
    mapping = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mapping)
    return mapping


def shorthand(state):
    if not state:
        return "UNAVAILABLE"
    power = "ON" if state.get("power") is True else (
        "OFF" if state.get("power") is False else "UNKNOWN"
    )
    return f"{power} | {state.get('fan') or 'UNKNOWN'} | mode={state.get('mode') or 'unknown'} | filter={state.get('filterPercent')}"


def web_health():
    """Read-only local server check, purely diagnostic."""
    try:
        with urllib.request.urlopen("http://127.0.0.1:8787/healthz", timeout=2) as response:
            return "HTTP 200" if response.status == 200 else "HTTP OTHER"
    except Exception:
        return "NOT REACHABLE"


async def sample(device, mapping, label, expected):
    print(f"--- {label} ---", flush=True)
    cache = None
    try:
        await device.update()  # documented pyvesync library mapping
        cache = mapping.normalize(device)
    except Exception as exc:
        print("LIBRARY UPDATE FAILED:", type(exc).__name__, flush=True)
    print("LIBRARY STATE:", shorthand(cache), flush=True)

    observed = None
    try:
        # Distinct raw status API roundtrip: no fallback to device.state.
        observed = await read_core200s_cloud(device)
    except Exception as exc:
        print("DIRECT CLOUD STATUS FAILED:", type(exc).__name__, flush=True)
    print("DIRECT CLOUD STATUS:", shorthand(observed), flush=True)

    if cache is not None and observed is not None and cache != observed:
        print("MAPPING DISAGREEMENT: library and direct cloud differ.", flush=True)
    if expected:
        actual = "Off" if observed and observed.get("power") is False else observed.get("fan") if observed else None
        print("EXPECTED PHYSICAL SETTING:", expected, flush=True)
        print("CLOUD/PHYSICAL AGREEMENT:",
              "MATCH" if actual == expected else
              "MISMATCH" if actual is not None else "UNKNOWN", flush=True)
    print("These are cloud reports, not proof of the physical fan state.", flush=True)
    return observed


async def session_probe(username, password, mapping, label, expected):
    async with VeSync(
        username=username, password=password,
        country_code="US", time_zone="America/Chicago", redact=True,
    ) as manager:
        try:
            await manager.login()
        except Exception as exc:
            print("READ-ONLY LOGIN FAILED:", login_failure_message(exc), flush=True)
            return None
        if not manager.enabled:
            print("VeSync session was not enabled. No device commands issued.", flush=True)
            return None
        await manager.get_devices()
        device = mapping.select_purifier(manager, "")
        return await sample(device, mapping, label, expected)


async def main():
    parser = argparse.ArgumentParser(description="Read-only Core 200S independent cloud and cache comparison")
    parser.add_argument("--expect-fan", choices=("Low", "Medium", "High", "Sleep", "Off"))
    args = parser.parse_args()
    print("SHADY LAKE | CORE 200S READ-ONLY DIAGNOSTIC")
    print("NO HARDWARE COMMANDS, NO RAILWAY, NO WEB SERVER START")
    print("Existing localhost:8787 health:", web_health(), flush=True)
    username = getpass.getpass("VeSync email (hidden): ").strip()
    password = getpass.getpass("VeSync password (hidden): ")
    if not username or not password:
        print("Credentials missing; no information stored.")
        return 2
    mapping = load_mapping()
    try:
        first = await session_probe(username, password, mapping,
                                    "FRESH SESSION A", args.expect_fan)
        if first is None:
            return 2
        await asyncio.sleep(12)
        second = await session_probe(username, password, mapping,
                                     "INDEPENDENT SESSION B", args.expect_fan)
        print("CLOUD RESPONSE COMPARISON:",
              "IDENTICAL" if first == second else "CHANGED" if second else "UNAVAILABLE",
              flush=True)
        print("No device settings changed. Credentials not saved.", flush=True)
        return 0 if second else 2
    except Exception as exc:
        print("Diagnostic stopped:", type(exc).__name__,
              "(details withheld to protect account and device information).",
              flush=True)
        return 2


if __name__ == "__main__":
    try:
        sys.exit(asyncio.run(main()))
    except (KeyboardInterrupt, EOFError):
        print("\nDiagnostic stopped without changing the device.")
        sys.exit(130)
