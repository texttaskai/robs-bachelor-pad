"""One-shot, read-only VeSync discovery for Shady Lake Chromebook setup.

Run with the Shady Lake Python virtual environment active:
    python local-bridges/check-vesync.py

Credentials are prompted locally, never placed in shell history or saved to disk.
No commands that change purifier state are used. No Railway connection occurs.
"""
import asyncio
import getpass
import sys

from pyvesync import VeSync


async def main():
    print("Shady Lake | Local VeSync device discovery (read only)")
    username = getpass.getpass("VeSync account email (input hidden): ").strip()
    password = getpass.getpass("VeSync account password (input hidden): ")
    if not username or not password:
        print("Account email and password are required. No data was saved.")
        return 1

    async with VeSync(
        username=username,
        password=password,
        country_code="US",
        time_zone="America/Chicago",
        redact=True,
    ) as manager:
        await manager.login()
        if not manager.enabled:
            print("VeSync did not authenticate. Check account details locally.")
            return 1

        await manager.get_devices()
        await manager.update()
        devices = list(manager.devices.air_purifiers)
        if not devices:
            print("VeSync authenticated, but no supported air purifiers were discovered.")
            return 1
        print(f"VeSync authenticated; {len(devices)} supported purifier(s) discovered.")
        for device in devices:
            state = getattr(device, "state", None)
            mode = getattr(state, "mode", None)
            mode = getattr(mode, "value", mode)
            name = str(getattr(device, "device_name", "Unknown"))
            model = str(getattr(device, "device_type", "Unknown"))
            power = getattr(device, "is_on", None)
            fan = getattr(state, "fan_level", None)
            filter_life = getattr(state, "filter_life", None)
            print(f"Device: {name} | Model: {model}")
            print(f"Power: {power} | Fan level: {fan} | Mode: {mode} | Filter life: {filter_life}")
        print("No device settings changed. Nothing sent to Railway.")
    return 0


if __name__ == "__main__":
    try:
        sys.exit(asyncio.run(main()))
    except (KeyboardInterrupt, EOFError):
        print("\nCancelled; no credentials saved.")
        sys.exit(1)
    except Exception as exc:
        # Upstream error strings can contain request/account details, so do not echo them.
        print(f"Device discovery failed ({type(exc).__name__}); no secrets displayed.")
        sys.exit(1)
