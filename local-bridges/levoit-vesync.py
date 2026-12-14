"""Shady Lake: optional read-only Levoit/VeSync -> Railway bridge.

Run locally on the trusted Windows laptop, with pyvesync >= 3.6 installed.
This never sends VeSync login credentials to Railway. No purifier control methods are invoked.
The existing 0.9.2 Railway bridge endpoint accepts status only.

Environment (set locally, not in Git or ChatGPT):
  VESYNC_USERNAME, VESYNC_PASSWORD, SL_WALL_BASE_URL, PURIFIER_BRIDGE_TOKEN
Optional: VESYNC_DEVICE_NAME, VESYNC_COUNTRY_CODE=US, VESYNC_TIME_ZONE=America/Chicago
"""
import asyncio
import json
import os
import urllib.request
from datetime import datetime, timezone
from urllib.parse import urlparse

from pyvesync import VeSync


def required(name):
    value = os.environ.get(name, "")
    if not value:
        raise RuntimeError(f"Required local environment variable missing: {name}")
    return value


def numeric_or_none(value, minimum, maximum):
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        return None
    if minimum <= value <= maximum:
        return value
    return None


def safe_string(value):
    value = str(value or "")
    return value if 1 <= len(value) <= 40 and all(
        c.isascii() and (c.isalnum() or c in " _.-%") for c in value
    ) else None


def select_purifier(manager, expected_name):
    devices = list(manager.devices.air_purifiers)
    if expected_name:
        devices = [d for d in devices if d.device_name == expected_name]
    if len(devices) != 1:
        raise RuntimeError(
            "Exactly one supported Levoit air purifier must match VESYNC_DEVICE_NAME."
        )
    return devices[0]


def normalize(device):
    """Only documented pyvesync 3.x fields; unknown sensor readings stay None."""
    state = device.state
    # The owner's Core 200S has NO built-in PM2.5/air-quality sensor.
    # Never borrow VeSync's home-screen outdoor air numbers as device readings.
    model = str(getattr(device, "device_type", "")).lower().replace(" ", "")
    is_core200s = model.startswith("core200s")
    return {
        "power": device.is_on if isinstance(device.is_on, bool) else None,
        "pm25": None if is_core200s else numeric_or_none(getattr(state, "pm25", None), 0, 1000),
        # air_quality_level is a 1..4 rating, NOT a 0..500 EPA AQI value.
        "aqi": None,
        "filterPercent": numeric_or_none(getattr(state, "filter_life", None), 0, 100),
        "fan": safe_string(getattr(state, "fan_level", None)),
        "mode": safe_string(getattr(state, "mode", None)),
    }


def send(url, token, state):
    payload = json.dumps(state, separators=(",", ":")).encode("utf-8")
    request = urllib.request.Request(
        url,
        data=payload,
        headers={
            "Authorization": "Bearer " + token,
            "Content-Type": "application/json",
        },
        method="POST",
    )
    with urllib.request.urlopen(request, timeout=12) as response:
        if response.status != 200:
            raise RuntimeError("Shady Lake bridge rejected telemetry")
    print(datetime.now(timezone.utc).isoformat(), "Read-only VeSync status delivered.")


async def main():
    username = required("VESYNC_USERNAME")
    password = required("VESYNC_PASSWORD")
    base = required("SL_WALL_BASE_URL").rstrip("/")
    token = required("PURIFIER_BRIDGE_TOKEN")
    if len(token) < 32:
        raise RuntimeError("PURIFIER_BRIDGE_TOKEN must be 32+ characters")
    target = urlparse(base)
    if target.scheme != "https" or not target.netloc or target.username or target.password:
        raise RuntimeError("Shady Lake endpoint must be an HTTPS URL")
    endpoint = base + "/api/bridge/purifier"
    expected_name = os.environ.get("VESYNC_DEVICE_NAME", "").strip()

    async with VeSync(
        username=username,
        password=password,
        country_code=os.environ.get("VESYNC_COUNTRY_CODE", "US"),
        time_zone=os.environ.get("VESYNC_TIME_ZONE", "America/Chicago"),
    ) as manager:
        await manager.login()
        print("VeSync account connected. Reading only; no device control.")
        while True:
            try:
                await manager.update()
                purifier = select_purifier(manager, expected_name)
                state = normalize(purifier)
                await asyncio.to_thread(send, endpoint, token, state)
            except Exception:
                # Exceptions from upstream libraries can contain account or device details.
                print("VeSync telemetry unavailable; Shady Lake will go stale if this continues.")
            await asyncio.sleep(60)


if __name__ == "__main__":
    asyncio.run(main())
