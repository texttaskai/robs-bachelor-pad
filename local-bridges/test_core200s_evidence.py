"""No-network tests for strict Core 200S fresh-response evidence."""
import unittest
from unittest.mock import AsyncMock
from core200s_evidence import (
    CloudStatusUnavailable,
    parse_core200s_status,
    read_core200s_cloud,
)

def envelope(power=True, speed=1, mode="manual", filter_life=73):
    return {"code": 0, "result": {"code": 0, "result": {
        "enabled": power, "level": speed, "mode": mode, "filter_life": filter_life,
    }}}


class CloudEvidenceTests(unittest.TestCase):
    def test_normal_cloud_response_is_not_augmented_with_fake_air_quality(self):
        state = parse_core200s_status(envelope())
        self.assertEqual(state["fan"], "Low")
        self.assertTrue(state["power"])
        self.assertEqual(state["filterPercent"], 73)
        self.assertIsNone(state["pm25"])
        self.assertIsNone(state["aqi"])

    def test_high_and_sleep_modes(self):
        self.assertEqual(parse_core200s_status(envelope(speed=3))["fan"], "High")
        self.assertEqual(parse_core200s_status(envelope(speed=2, mode="sleep"))["fan"], "Sleep")
        self.assertIsNone(parse_core200s_status(envelope(power=False, speed=3))["fan"])

    def test_off_state_with_cleared_inactive_fields_stays_live_and_reversible(self):
        # OFF is independently identified by the cloud 'enabled': False bit.
        # Inactive fan/mode fields are not guaranteed after a physical shutdown.
        for response in (
            envelope(power=False, speed=0, mode=None),
            envelope(power=False, speed=None, mode="off"),
            envelope(power=False, speed=None, mode=None),
            {"code": 0, "result": {"code": 0, "result": {"enabled": False}}},
        ):
            with self.subTest(response=str(response)):
                state = parse_core200s_status(response)
                self.assertIs(state["power"], False)
                self.assertIsNone(state["fan"])
                self.assertIn(state["mode"], ("manual", "sleep", None))

    def test_running_state_still_requires_valid_mode_and_level(self):
        for response in (
            envelope(power=True, speed=None, mode=None),
            envelope(power=True, speed=0, mode="manual"),
            envelope(power=True, speed=None, mode="off"),
        ):
            with self.subTest(response=str(response)):
                with self.assertRaises(CloudStatusUnavailable):
                    parse_core200s_status(response)

    def test_missing_or_error_envelopes_do_not_fall_back_to_cached_high(self):
        bad = [
            None, {}, {"result": {}},
            {"result": {"code": 200, "result": {"enabled": True, "level": 3, "mode": "manual"}}},
            {"code": 401, "result": {"code": 0, "result": {}}},
            {"result": {"code": 0, "result": None}},
            {"result": {"code": 0, "result": {"enabled": "true", "level": 3, "mode": "manual"}}},
            {"result": {"code": 0, "result": {"enabled": True, "level": 9, "mode": "manual"}}},
            {"result": {"code": 0, "result": {"enabled": True, "level": 0, "mode": "manual"}}},
            {"result": {"code": 0, "result": {"enabled": True, "level": True, "mode": "manual"}}},
            {"result": {"code": 0, "result": {"enabled": True, "level": 3, "mode": None}}},
        ]
        for response in bad:
            with self.subTest(response=str(response)[:75]):
                with self.assertRaises(CloudStatusUnavailable):
                    parse_core200s_status(response)

    def test_unknown_filter_life_stays_unknown(self):
        state = parse_core200s_status(envelope(filter_life=1000))
        self.assertIsNone(state["filterPercent"])


class CloudReadTests(unittest.IsolatedAsyncioTestCase):
    async def test_real_cloud_api_read_is_required(self):
        fake = type("Fake", (), {})()
        fake.call_bypassv2_api = AsyncMock(return_value=envelope())
        self.assertEqual((await read_core200s_cloud(fake))["fan"], "Low")
        fake.call_bypassv2_api.assert_awaited_once_with("getPurifierStatus")

    async def test_cloud_failure_never_uses_preexisting_device_cache(self):
        fake = type("Fake", (), {"state": {"fan": "High"}})()
        fake.call_bypassv2_api = AsyncMock(return_value={"result": {"code": 123}})
        with self.assertRaises(CloudStatusUnavailable):
            await read_core200s_cloud(fake)


if __name__ == "__main__":
    unittest.main()
