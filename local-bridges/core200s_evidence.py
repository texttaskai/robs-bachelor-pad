"""Strict, non-actuating Core 200S cloud-response evidence.

The Core 200S Bypass V2 getPurifierStatus API response contains
result.code and result.result. A manager/device cache is not sufficient
proof of an API refresh. Only a newly parsed, successful response may
be published as telemetry; parse errors must fail closed.

This still represents cloud-reported state, NOT an independently
measured physical state. VeSync itself may lag behind panel changes.
"""
from __future__ import annotations


class CloudStatusUnavailable(RuntimeError):
    """No independently validated, successful cloud response."""


def _int(value, lower, upper):
    return type(value) is int and lower <= value <= upper


def parse_core200s_status(response):
    """Return a minimal safe state or reject incomplete/error responses.

    Never log or retain full envelopes: they can contain account/device IDs.
    """
    if not isinstance(response, dict):
        raise CloudStatusUnavailable("Missing cloud response")
    if "code" in response and not _int(response["code"], 0, 0):
        raise CloudStatusUnavailable("Top-level API error")
    outer = response.get("result")
    if not isinstance(outer, dict) or not _int(outer.get("code"), 0, 0):
        raise CloudStatusUnavailable("API did not confirm success")
    details = outer.get("result")
    if not isinstance(details, dict):
        raise CloudStatusUnavailable("Missing purifier status")
    power = details.get("enabled")
    if type(power) is not bool:
        raise CloudStatusUnavailable("Missing valid power field")
    # The explicit boolean enabled field is the authority for POWER, independently
    # of optional fan/mode fields. When the cloud is transitioning after a power
    # change, those fields can lag or be absent. A known power state should still
    # be operable; incomplete fan/mode must never be invented or highlighted.
    level = details.get("level")
    raw_mode = details.get("mode")
    mode = raw_mode if raw_mode in ("manual", "sleep") else None
    fan = None
    if power and mode == "sleep":
        fan = "Sleep"
    elif power and mode == "manual" and _int(level, 1, 3):
        fan = {1: "Low", 2: "Medium", 3: "High"}[level]
    elif power:
        # Powered ON, but active fan/mode telemetry is incomplete. Keep
        # power=True authoritative; UI must disable fan/sleep choices until
        # a complete state arrives, and continue to allow explicit POWER OFF.
        mode = None

    filter_life = details.get("filter_life")
    filter_percent = filter_life if _int(filter_life, 0, 100) else None
    return {
        "power": power,
        "pm25": None,
        "aqi": None,
        "filterPercent": filter_percent,
        "fan": fan,
        "mode": mode,
    }


async def read_core200s_cloud(device):
    """Direct, fresh, read-only API call; never accept cached device.state."""
    response = await device.call_bypassv2_api("getPurifierStatus")
    return parse_core200s_status(response)
