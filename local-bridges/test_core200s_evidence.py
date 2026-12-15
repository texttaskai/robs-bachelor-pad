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

    def test_power_still_known_during_incomplete_on_transition(self):
        # ON and OFF are actionable as soon as the API validates the power bit.
        # Fan/mode are distinct evidence; never invent them from a partial reply.
        for response in (
            envelope(power=True, speed=None, mode=None),
            envelope(power=True, speed=0, mode="manual"),
            envelope(power=True, speed=None, mode="off"),
            {"result": {"code": 0, "result": {"enabled": True}}},
        ):
            with self.subTest(response=str(response)):
                state = parse_core200s_status(response)
                self.assertIs(state["power"], True)
                self.assertIsNone(state["fan"])
                self.assertIsNone(state["mode"])

    def test_sleep_mode_without_idle_fan_level_is_explicit(self):
        state = parse_core200s_status(envelope(power=True, speed=None, mode="sleep"))
        self.assertIs(state["power"], True)
        self.assertEqual(state["mode"], "sleep")
        self.assertEqual(state["fan"], "Sleep")

    def test_missing_or_error_envelopes_do_not_fall_back_to_cached_high(self):
        bad = [
            None, {}, {"result": {}},
            {"result": {"code": 200, "result": {"enabled": True, "level": 3, "mode": "manual"}}},
            {"code": 401, "result": {"code": 0, "result": {}}},
            {"result": {"code": 0, "result": None}},
            {"result": {"code": 0, "result": {"enabled": "true", "level": 3, "mode": "manual"}}},
        ]
        for response in bad:
            with self.subTest(response=str(response)[:75]):
                with self.assertRaises(CloudStatusUnavailable):
                    parse_core200s_status(response)

    def test_malformed_optional_running_fields_do_not_invent_fan(self):
        for speed, mode in [(9, "manual"), (True, "manual"), (3, None)]:
            with self.subTest(speed=speed, mode=mode):
                state = parse_core200s_status(envelope(power=True, speed=speed, mode=mode))
                self.assertIs(state["power"], True)
                self.assertIsNone(state["fan"])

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
