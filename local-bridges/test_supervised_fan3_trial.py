"""No-device tests for the one-shot supervised Core 200S acceptance procedure."""
import importlib.util
from pathlib import Path
import unittest
from unittest.mock import AsyncMock, patch

path = Path(__file__).with_name("supervised-fan3-trial.py")
spec = importlib.util.spec_from_file_location("shady_lake_supervised_trial", path)
trial = importlib.util.module_from_spec(spec)
spec.loader.exec_module(trial)


class Device:
    def __init__(self):
        self.calls = []
        self.accept = True

    async def set_fan_speed(self, speed):
        self.calls.append(("speed", speed))
        return self.accept

    async def turn_on(self):
        raise AssertionError("Power ON API must never be invoked")

    async def turn_off(self):
        raise AssertionError("Power OFF API must never be invoked")


def state(on=True, fan="Low", mode="manual"):
    return {"power": on, "fan": fan, "mode": mode}


class TrialAuthorizationTests(unittest.TestCase):
    def test_exact_action_phrase_required(self):
        self.assertTrue(trial.human_authorized("FAN 3"))
        for value in ("", "yes", "FAN 2", "fan 3", "POWER OFF", "FAN 3 NOW"):
            self.assertFalse(trial.human_authorized(value))

    def test_manual_low_gate(self):
        self.assertTrue(trial.is_low(state()))
        self.assertFalse(trial.is_low(state(on=False)))
        self.assertFalse(trial.is_low(state(fan="High")))
        self.assertFalse(trial.is_low(state(mode="sleep")))
        self.assertTrue(trial.is_high(state(fan="High")))


class FanTrialExecutorTests(unittest.IsolatedAsyncioTestCase):
    async def test_one_speed_only_and_independent_high_readback(self):
        device = Device()
        samples = iter([state(), state(fan="High")])
        async def fresh(_device):
            return next(samples)
        result = await trial.guarded_fan3(
            device, read=fresh, pause=AsyncMock())
        self.assertEqual(result, (True, True))
        self.assertEqual(device.calls, [("speed", 3)])

    async def test_physical_off_prevents_all_device_writes(self):
        device = Device()
        for report in [state(on=False), state(fan="High"), state(mode="sleep")]:
            read = AsyncMock(return_value=report)
            self.assertEqual(await trial.guarded_fan3(
                device, read=read, pause=AsyncMock()), (False, False))
            self.assertEqual(device.calls, [])

    async def test_unavailable_cloud_prevents_any_write(self):
        device = Device()
        read = AsyncMock(side_effect=RuntimeError("cloud unavailable"))
        self.assertEqual(await trial.guarded_fan3(
            device, read=read, pause=AsyncMock()), (False, False))
        self.assertEqual(device.calls, [])

    async def test_cloud_stuck_low_never_reissues_write_or_marks_pass(self):
        device = Device()
        read = AsyncMock(return_value=state())
        result = await trial.guarded_fan3(device, read=read, pause=AsyncMock())
        self.assertEqual(result, (True, False))
        self.assertEqual(read.await_count, 7)
        self.assertEqual(device.calls, [("speed", 3)])

    async def test_rejected_command_is_unconfirmed_and_not_repeated(self):
        device = Device()
        device.accept = False
        self.assertEqual(await trial.guarded_fan3(
            device, read=AsyncMock(return_value=state()),
            pause=AsyncMock()), (True, False))
        self.assertEqual(device.calls, [("speed", 3)])

    async def test_failing_command_response_is_ambiguous_not_retried(self):
        device = Device()
        async def unknown(_speed):
            device.calls.append(("speed", 3))
            raise RuntimeError("network failure after write")
        device.set_fan_speed = unknown
        self.assertEqual(await trial.guarded_fan3(
            device, read=AsyncMock(return_value=state()),
            pause=AsyncMock()), (True, False))
        self.assertEqual(device.calls, [("speed", 3)])


if __name__ == "__main__":
    unittest.main()
