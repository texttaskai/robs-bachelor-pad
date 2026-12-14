"""Run the Shady Lake 0.9.2 Levoit bridge entirely on Chromebook loopback.

After stopping the normal `npm start` server with Ctrl+C:
    python local-bridges/run-local-lab.py

Login details and wall passphrase are typed privately and kept in process memory.
The Node dashboard is bound to 127.0.0.1; telemetry never goes to Railway.
No power/fan control is issued to the purifier.
"""
import asyncio
import getpass
import importlib.util
import json
import os
from pathlib import Path
import secrets
import socket
import subprocess
import sys
import urllib.request

from pyvesync import VeSync

ROOT = Path(__file__).resolve().parent.parent
PORT = 8787
BASE = f"http://127.0.0.1:{PORT}"

def load_mapping():
    path = ROOT / "local-bridges" / "levoit-vesync.py"
    spec = importlib.util.spec_from_file_location("shady_lake_levoit_mapping", path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module

def port_is_free():
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
        try:
            sock.bind(("127.0.0.1", PORT))
            return True
        except OSError:
            return False

def check_server():
    with urllib.request.urlopen(BASE + "/api/live/status", timeout=2) as response:
        data = json.load(response)
    if not data.get("purifierConfigured") or data.get("atlasConfigured"):
        raise RuntimeError("Local server is not in expected purifier-only test mode.")

def send_local(token, state):
    body = json.dumps(state, separators=(",", ":")).encode("utf-8")
    req = urllib.request.Request(
        BASE + "/api/bridge/purifier",
        data=body,
        method="POST",
        headers={"Authorization": "Bearer " + token, "Content-Type": "application/json"},
    )
    with urllib.request.urlopen(req, timeout=8) as response:
        if response.status != 200:
            raise RuntimeError("Local bridge did not accept telemetry.")

async def main():
    print("SHADY LAKE 0.9.2 | LOCAL LIVE PURIFIER LAB")
    print("Private Chromebook-only test. No Railway deployment or hardware control.\\n")
    if not port_is_free():
        print("Port 8787 is already in use. Stop the existing npm server with Ctrl+C first.")
        return 1

    username = getpass.getpass("VeSync email (hidden): ").strip()
    password = getpass.getpass("VeSync password (hidden): ")
    if not username or not password:
        print("VeSync login details are required; nothing saved.")
        return 1

    wall_pass = getpass.getpass("Choose private wall passphrase (16+ chars; hidden): ")
    if len(wall_pass) < 16:
        print("Passphrase must be at least 16 characters. Nothing saved.")
        return 1
    confirmation = getpass.getpass("Confirm wall passphrase (hidden): ")
    if wall_pass != confirmation:
        print("Wall passphrases did not match. Nothing saved.")
        return 1

    mapping = load_mapping()
    token = secrets.token_hex(32)
    env = os.environ.copy()
    env.update({
        "HOST": "127.0.0.1",
        "PORT": str(PORT),
        "WALL_ACCESS_PASS": wall_pass,
        "WALL_SESSION_KEY": secrets.token_hex(32),
        "PURIFIER_BRIDGE_TOKEN": token,
        "OPENAI_API_KEY": "",
        "ATLAS_INSTRUCTIONS": "",
    })

    print("Connecting to the real purifier (read-only)...")
    async with VeSync(
        username=username, password=password,
        country_code="US", time_zone="America/Chicago", redact=True,
    ) as manager:
        await manager.login()
        if not manager.enabled:
            print("VeSync login not accepted. Nothing saved.")
            return 1
        await manager.get_devices()
        await manager.update()
        device = mapping.select_purifier(manager, "")
        state = mapping.normalize(device)
        print("Verified supported Core 200S; starting local-only wall server.")

        server = subprocess.Popen(["node", "server.mjs"], cwd=str(ROOT), env=env)
        try:
            for _ in range(40):
                if server.poll() is not None:
                    raise RuntimeError("Local Node server exited unexpectedly.")
                try:
                    await asyncio.to_thread(check_server)
                    break
                except Exception:
                    await asyncio.sleep(0.25)
            else:
                raise RuntimeError("Local Node server did not become ready.")

            print("Open http://localhost:8787 in Chromebook Chrome, then refresh the page.")
            print("Tap LIVE DATA LOCKED in the Levoit panel and enter your chosen wall passphrase.")
            print("Only real Core 200S readings will be shown; the POWER/FAN buttons remain demo.")
            print("Stop the lab with Ctrl+C. No credentials are stored on disk.\\n")

            while True:
                try:
                    state = mapping.normalize(mapping.select_purifier(manager, ""))
                    await asyncio.to_thread(send_local, token, state)
                    power = "ON" if state["power"] else "OFF" if state["power"] is False else "UNKNOWN"
                    print("Core 200S:", power, "|", state["fan"] or "Fan unknown",
                          "| filter", str(state["filterPercent"]) + "%" if state["filterPercent"] is not None else "unknown",
                          "| sent to LOCAL dashboard", flush=True)
                except Exception as exc:
                    print("Telemetry cycle failed (" + type(exc).__name__ + "); screen will go stale.", flush=True)
                await asyncio.sleep(60)
                await manager.update()
        finally:
            if server.poll() is None:
                server.terminate()
                try:
                    server.wait(timeout=5)
                except subprocess.TimeoutExpired:
                    server.kill()
                    server.wait(timeout=5)

    return 0

if __name__ == "__main__":
    try:
        sys.exit(asyncio.run(main()))
    except (KeyboardInterrupt, EOFError):
        print("\\nLocal live lab stopped. No credentials saved.")
        sys.exit(0)
    except Exception as exc:
        # Upstream exception messages may contain account or request details: never echo them.
        print("Local lab stopped (" + type(exc).__name__ + "); no credentials displayed.")
        sys.exit(1)
