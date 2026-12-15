"""Run the Shady Lake 0.9.2 Levoit bridge entirely on Chromebook loopback.

After stopping the normal `npm start` server with Ctrl+C:
    python local-bridges/run-local-lab.py

Login details and wall passphrase are typed privately and kept in process memory.
The Node dashboard is bound to 127.0.0.1; telemetry never goes to Railway.
Default is PREVIEW ONLY: inspect button-to-command routing without changing hardware.
An explicit --real-control switch activates physical actions only in this local lab.
Commands are not repeated or queued while offline.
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
from vesync_auth_failure import login_failure_message
from core200s_evidence import read_core200s_cloud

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
    """Match the Node TCP listener's SO_REUSEADDR behavior.

    A just-stopped server may leave TCP sockets in TIME_WAIT. A probe without
    SO_REUSEADDR can wrongly report 'port busy' even though a new Node listener
    can bind. A genuinely active listener still causes bind() to fail.
    This never connects to, terminates, or replaces another process.
    """
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
        sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        try:
            sock.bind(("127.0.0.1", PORT))
            return True
        except OSError:
            return False

def check_server():
    with urllib.request.urlopen(BASE + "/api/live/status", timeout=2) as response:
        data = json.load(response)
    if not data.get("purifierConfigured") or not data.get("purifierControlEnabled") or data.get("atlasConfigured"):
        raise RuntimeError("Local server is not in expected purifier-only test mode.")

def unavailable_state():
    """Explicit unknown payload: never relabel a previous reading as live."""
    return {
        "power": None, "fan": None, "mode": None,
        "pm25": None, "aqi": None, "filterPercent": None,
    }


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

def request_local(token, path, data=None):
    payload = json.dumps(data, separators=(",", ":")).encode("utf-8") if data is not None else None
    req = urllib.request.Request(
        BASE + path, data=payload, method="POST" if data is not None else "GET",
        headers={"Authorization": "Bearer " + token,
                 "Content-Type": "application/json"},
    )
    with urllib.request.urlopen(req, timeout=8) as response:
        return json.load(response)


async def execute_command_with_readback(device, message, mapping):
    """One action maximum; return (cloud-confirmed, LAST FRESH CLOUD STATE).

    A successful acknowledgement without a matching independent status is not
    success. An unsuccessful/ambiguous actuation still needs fresh readback,
    otherwise the dashboard can remain stuck displaying the PRE-command state.
    No extra read after a verified readback; the proven state goes straight
    to the local dashboard. This never retries a physical command.
    """
    # Reject malformed commands before cloud access or any device method.
    # The local executor is an independent boundary; do not trust the
    # web server's validation alone.
    if not isinstance(message, dict):
        return False, None
    kind = message.get("kind")
    desired = message.get("power")
    speed = message.get("speed")
    if kind == "power":
        if (type(desired) is not bool
                or type(message.get("expectedPower")) is not bool
                or desired is message["expectedPower"]):
            return False, None
    elif kind == "speed":
        if type(speed) is not int or speed not in (1, 2, 3):
            return False, None
    elif kind != "sleep":
        return False, None

    # One fresh, independently validated pre-actuation cloud observation.
    try:
        before = await read_core200s_cloud(device)
    except Exception:
        return False, None

    if kind == "power" and type(desired) is bool:
        previous = message.get("expectedPower")
        if type(previous) is not bool or desired is previous:
            return False, before
        if before["power"] is not previous:
            return False, before
        action = lambda: device.turn_on() if desired else device.turn_off()
        matches = lambda state: state["power"] is desired
    elif kind == "speed" and type(speed) is int and speed in (1, 2, 3):
        if before["power"] is not True:
            return False, before
        action = lambda: device.set_fan_speed(speed)
        target = {1: "Low", 2: "Medium", 3: "High"}[speed]
        matches = lambda state: (state["power"] is True and
                                 state["fan"] == target and state["mode"] == "manual")
    elif kind == "sleep":
        if before["power"] is not True:
            return False, before
        action = device.set_sleep_mode
        matches = lambda state: (state["power"] is True and
                                 state["mode"] == "sleep")
    else:
        return False, before

    try:
        accepted = await action()
    except Exception:
        # The cloud may have acted despite a lost acknowledgement. Do not
        # repeat the command. Reconcile the state from a *new* cloud read.
        accepted = False

    latest = None
    for attempt in range(4 if accepted is not False else 1):
        try:
            latest = await read_core200s_cloud(device)
            if accepted is not False and matches(latest):
                return True, latest
        except Exception:
            pass
        if accepted is not False and attempt < 3:
            await asyncio.sleep(1.5)
    return False, latest


async def execute_command(device, message, mapping):
    """Compatibility wrapper for existing no-hardware executor contracts."""
    confirmed, _ = await execute_command_with_readback(device, message, mapping)
    return confirmed

def real_control_requested(args):
    """Default to preview; explicit command-line owner opt-in required."""
    if not args:
        return False
    if args in (["--real-control"], ["--real-control", "--lan"]):
        return True
    raise ValueError("Unknown or disallowed option")


async def main():
    print("SHADY LAKE 0.9.2 | LOCAL LIVE PURIFIER LAB")
    try:
        real_control = real_control_requested(sys.argv[1:])
    except ValueError:
        print("Invalid option. Use --real-control for Chromebook or --real-control --lan for tablet.")
        return 2
    print("MODE:", "REAL HARDWARE CONTROL" if real_control else "PREVIEW / NO HARDWARE COMMANDS")
    lan = "--lan" in sys.argv[1:]
    print("Chromebook LOCAL + TRUSTED HOME LAN" if lan else "Private Chromebook-only test.",
          "No Railway deployment.\n")
    if not port_is_free():
        print("Port 8787 has an active or otherwise conflicting listener.")
        print("No process was stopped or replaced. Identify it with:")
        print("  ss -ltnp 'sport = :8787'")
        print("Then stop only a confirmed old Shady Lake server before retrying.")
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
        "HOST": "0.0.0.0" if lan else "127.0.0.1",
        "WALL_LAN_HTTP": "true" if lan else "false",
        "PORT": str(PORT),
        "WALL_ACCESS_PASS": wall_pass,
        "WALL_SESSION_KEY": secrets.token_hex(32),
        "PURIFIER_BRIDGE_TOKEN": token,
        "PURIFIER_CONTROL_ENABLED": "true",
        "PURIFIER_CONTROL_DRY_RUN": "false" if real_control else "true",
        "OPENAI_API_KEY": "",
        "ATLAS_INSTRUCTIONS": "",
    })

    print("Connecting to Core 200S (initial read-only verification)...")
    async with VeSync(
        username=username, password=password,
        country_code="US", time_zone="America/Chicago", redact=True,
    ) as manager:
        try:
            await manager.login()
        except Exception as exc:
            print("STARTUP AUTHENTICATION FAILED:", login_failure_message(exc), flush=True)
            print("No Node server started; no purifier command issued. "
                  "No credentials saved.", flush=True)
            return 2
        if not manager.enabled:
            print("VeSync did not enable this session. "
                  "No Node server started; no device command issued.")
            return 2
        await manager.get_devices()
        device = mapping.select_purifier(manager, "")
        try:
            state = await read_core200s_cloud(device)
        except Exception as exc:
            print("Initial cloud response unavailable (" + type(exc).__name__ + ").")
            print("No cached state will be published. Hardware control disabled.")
            return 2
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
            if lan:
                print("ANDROID TABLET: use http://<CHROMEBOOK-WIFI-IP>:8787 in Shady Lake APK.")
                print("ChromeOS Settings > Developers > Linux > Port forwarding: enable TCP 8787.")
                print("Only use a trusted private Wi-Fi network: HTTP LAN traffic is unencrypted.")
                print("Turn off port forwarding and stop the bridge when not in use.")
            print("Tap LIVE DATA LOCKED in the Levoit panel and enter your chosen wall passphrase.")
            print("REAL CONTROLS ARMED: GE power/fan/Sleep keys can change the purifier."
                  if real_control else
                  "PREVIEW MODE: GE power/fan/Sleep keys NEVER change the purifier.")
            print("Live control uses independent cloud readback; physically observe the unit."
                  if real_control else "Use --real-control only when physically supervising the purifier.")
            print("Cloud readings do not independently prove physical device state.")
            print("Stop the lab with Ctrl+C. No credentials are stored on disk.\n")

            # Initial reading precedes all control. Loopback is the only command carrier.
            await asyncio.to_thread(send_local, token, state)
            print("Core 200S:", "ON" if state["power"] else "OFF",
                  "|", state["fan"], "| filter", state["filterPercent"],
                  "% | FRESH CLOUD REPORT sent to LOCAL dashboard", flush=True)

            loop = asyncio.get_running_loop()
            next_refresh = loop.time() + (12 if real_control else 60)
            next_health = loop.time() + 10
            while True:
                if loop.time() >= next_health:
                    if server.poll() is not None:
                        print("LOCAL SERVER EXITED: Node process no longer running.", flush=True)
                        return 3
                    try:
                        await asyncio.to_thread(check_server)
                        print("LOCAL SERVER HEALTH: 127.0.0.1:8787 API responding.", flush=True)
                    except Exception as exc:
                        print("LOCAL SERVER HEALTH FAILED (" + type(exc).__name__ +
                              "). Stopping preview and bridge.", flush=True)
                        return 3
                    next_health = loop.time() + 20
                try:
                    message = await asyncio.to_thread(
                        request_local, token, "/api/bridge/purifier/command"
                    )
                    if message.get("status") == "command":
                        intent = ("POWER " + ("ON" if message.get("power") else "OFF")
                                  if message.get("kind") == "power" else
                                  "FAN " + str(message.get("speed"))
                                  if message.get("kind") == "speed" else
                                  "SLEEP" if message.get("kind") == "sleep" else "UNKNOWN")
                        print("INCOMING DEVICE COMMAND:", intent, flush=True)
                        device = mapping.select_purifier(manager, "")
                        verified = False
                        if not real_control:
                            print("PREVIEW: " + intent +
                                  " was NOT sent to the physical purifier.", flush=True)
                        else:
                            try:
                                verified, latest = await execute_command_with_readback(
                                    device, message, mapping
                                )
                                if latest is not None:
                                    state = latest
                                    await asyncio.to_thread(send_local, token, latest)
                                    print("POST-COMMAND FRESH CLOUD:", latest["power"],
                                          latest["fan"], "| mode:", latest["mode"],
                                          flush=True)
                                else:
                                    # The last known reading is no longer authoritative.
                                    await asyncio.to_thread(send_local, token, unavailable_state())
                                    print("POST-COMMAND CLOUD UNAVAILABLE: power and "
                                          "speed controls locked until a fresh read.",
                                          flush=True)
                            except Exception as exc:
                                print("Command reconciliation failed (" +
                                      type(exc).__name__ + "); invalidating status.",
                                      flush=True)
                                try:
                                    await asyncio.to_thread(
                                        send_local, token, unavailable_state()
                                    )
                                except Exception:
                                    pass
                        await asyncio.to_thread(
                            request_local, token, "/api/bridge/purifier/ack",
                            {"id": message["id"], "ok": verified}
                        )
                        print("COMMAND RESULT:", intent,
                              ("FRESH CLOUD MATCH (VERIFY PHYSICALLY)" if verified
                               else "CLOUD NOT CONFIRMED")
                              if real_control else "PREVIEW ONLY",
                              "| last state:", state["power"], state["fan"],
                              "| physical observation required for real acceptance", flush=True)
                        next_refresh = loop.time() + (12 if real_control else 60)
                except Exception as exc:
                    print("Local command channel unavailable (" + type(exc).__name__ + ").",
                          flush=True)

                if loop.time() >= next_refresh:
                    try:
                        device = mapping.select_purifier(manager, "")
                        state = await read_core200s_cloud(device)
                        await asyncio.to_thread(send_local, token, state)
                        print("Direct cloud refresh:", state["power"], state["fan"],
                              "filter", state["filterPercent"], flush=True)
                    except Exception as exc:
                        print("DIRECT CLOUD REFRESH FAILED (" + type(exc).__name__ +
                              "). Invalidating old device status.", flush=True)
                        try:
                            await asyncio.to_thread(send_local, token, unavailable_state())
                        except Exception as notice_error:
                            print("Cloud-unavailable notification failed (" +
                                  type(notice_error).__name__ + ").", flush=True)
                    next_refresh = loop.time() + (12 if real_control else 60)
                await asyncio.sleep(2)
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
        print("\nLocal live lab stopped. No credentials saved.")
        sys.exit(0)
    except Exception as exc:
        # Upstream exception messages may contain account or request details: never echo them.
        print("Local lab stopped (" + type(exc).__name__ + "); no credentials displayed.")
        sys.exit(1)
