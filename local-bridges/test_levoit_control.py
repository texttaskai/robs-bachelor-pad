"""No-hardware checks of the Chromebook Core 200S control executor."""
import importlib.util
from pathlib import Path
import unittest
from unittest.mock import AsyncMock, patch


def load_local_lab():
    file_path = Path(__file__).with_name("run-local-lab.py")
    spec = importlib.util.spec_from_file_location("shady_lake_local_lab", file_path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


lab = load_local_lab()


class FakeDevice:
    def __init__(self):
        self.power = True
        self.speed = 2
        self.mode = "manual"
        self.actual_power = True
        self.actual_speed = 2
        self.actual_mode = "manual"
        self.fail_requests = False
        self.calls = []

    async def update(self):
        self.calls.append(("update",))
        return True

    async def call_bypassv2_api(self, method):
        self.calls.append(("cloud", method))
        assert method == "getPurifierStatus"
        return {"code": 0, "result": {"code": 0, "result": {
            "enabled": self.actual_power, "level": self.actual_speed,
            "mode": self.actual_mode, "filter_life": 73,
        }}}

    async def turn_on(self):
        self.calls.append(("on",))
        if self.fail_requests:
            return False
        self.power = True
        self.actual_power = True
        return True

    async def turn_off(self):
        self.calls.append(("off",))
        if self.fail_requests:
            return False
        self.power = False
        self.actual_power = False
        return True

    async def set_fan_speed(self, speed):
        self.calls.append(("speed", speed))
        if self.fail_requests:
            return False
        self.power = True
        self.speed = speed
        self.mode = "manual"
        self.actual_speed = speed
        self.actual_mode = "manual"
        return True

    async def set_sleep_mode(self):
        self.calls.append(("sleep",))
        if self.fail_requests:
            return False
        self.power = True
        self.mode = "sleep"
        self.actual_mode = "sleep"
        return True


class StubMapping:
    @staticmethod
    def normalize(device):
        return {
            "power": device.power,
            "fan": "Sleep" if device.mode == "sleep" else
                   {1: "Low", 2: "Medium", 3: "High"}[device.speed],
            "mode": device.mode,
        }


class PortPreflightTests(unittest.TestCase):
    def test_probe_uses_same_reuseaddr_semantics_as_node_server(self):
        # This specifically prevents the recent false-positive 8787 busy report
        # after a clean Ctrl+C when the old TCP connection is in TIME_WAIT.
        with patch.object(lab.socket, "socket") as factory:
            sock = factory.return_value.__enter__.return_value
            self.assertTrue(lab.port_is_free())
            sock.setsockopt.assert_called_once_with(
                lab.socket.SOL_SOCKET, lab.socket.SO_REUSEADDR, 1
            )
            sock.bind.assert_called_once_with(("127.0.0.1", 8787))

    def test_probe_still_rejects_an_active_listener(self):
        with patch.object(lab.socket, "socket") as factory:
            sock = factory.return_value.__enter__.return_value
            sock.bind.side_effect = OSError("Address already in use")
            self.assertFalse(lab.port_is_free())
            sock.setsockopt.assert_called_once_with(
                lab.socket.SOL_SOCKET, lab.socket.SO_REUSEADDR, 1
            )


class PreviewModeTests(unittest.TestCase):
    def test_default_preview_never_arms_hardware(self):
        self.assertFalse(lab.real_control_requested([]))
        self.assertTrue(lab.real_control_requested(["--real-control"]))
        self.assertTrue(lab.real_control_requested(["--real-control", "--lan"]))
        with self.assertRaises(ValueError):
            lab.real_control_requested(["--lan"])
        with self.assertRaises(ValueError):
            lab.real_control_requested(["--other-flag"])
        with self.assertRaises(ValueError):
            lab.real_control_requested(["--real-control", "--other-flag"])


class DeviceCommandTests(unittest.IsolatedAsyncioTestCase):
    async def test_power_off_and_back_on_use_explicit_methods(self):
        dev = FakeDevice()
        self.assertTrue(await lab.execute_command(dev, {"kind": "power", "power": False, "expectedPower": True}, StubMapping))
        self.assertFalse(dev.power)
        self.assertTrue(await lab.execute_command(dev, {"kind": "power", "power": True, "expectedPower": False}, StubMapping))
        self.assertTrue(dev.power)
        self.assertEqual([call for call in dev.calls if call[0] in ("on", "off")], [("off",), ("on",)])

    async def test_realistic_off_without_mode_or_fan_rearms_turn_on(self):
        # A powered-down Core200S may clear fan/mode; ON must remain possible.
        dev = FakeDevice()
        async def physical_off():
            dev.calls.append(("off",))
            dev.actual_power = False
            dev.actual_speed = 0
            dev.actual_mode = None
            return True
        async def physical_on():
            dev.calls.append(("on",))
            dev.actual_power = True
            dev.actual_speed = 1
            dev.actual_mode = "manual"
            return True
        dev.turn_off = physical_off
        dev.turn_on = physical_on
        self.assertTrue(await lab.execute_command(
            dev, {"kind": "power", "power": False, "expectedPower": True}, StubMapping))
        state_off = await lab.read_core200s_cloud(dev)
        self.assertIs(state_off["power"], False)
        self.assertIsNone(state_off["fan"])
        self.assertIsNone(state_off["mode"])
        self.assertTrue(await lab.execute_command(
            dev, {"kind": "power", "power": True, "expectedPower": False}, StubMapping))
        self.assertEqual([c for c in dev.calls if c[0] in ("off", "on")], [("off",), ("on",)])

    async def test_verified_off_on_returns_exact_cloud_state_for_dashboard(self):
        dev = FakeDevice()
        off_ok, off_state = await lab.execute_command_with_readback(
            dev, {"kind": "power", "power": False, "expectedPower": True}, StubMapping
        )
        self.assertTrue(off_ok)
        self.assertIs(off_state["power"], False)
        self.assertIsNone(off_state["fan"])
        self.assertEqual([v for v in dev.calls if v[0] == "cloud"], [
            ("cloud", "getPurifierStatus"),
            ("cloud", "getPurifierStatus"),
        ])
        # A successful command consumes exactly two cloud reads: pre and proof.
        # A third read after success could fail and lose a verified transition.
        on_ok, on_state = await lab.execute_command_with_readback(
            dev, {"kind": "power", "power": True, "expectedPower": False}, StubMapping
        )
        self.assertTrue(on_ok)
        self.assertIs(on_state["power"], True)
        self.assertIn(on_state["fan"], ("Low", "Medium", "High", "Sleep"))
        self.assertEqual([v for v in dev.calls if v[0] in ("off", "on")],
                         [("off",), ("on",)])

    async def test_speed_one_two_three_reports_each_cloud_selected_state(self):
        dev = FakeDevice()
        for speed, label in [(1, "Low"), (2, "Medium"), (3, "High")]:
            with self.subTest(speed=speed):
                ok, state = await lab.execute_command_with_readback(
                    dev, {"kind": "speed", "speed": speed}, StubMapping
                )
                self.assertTrue(ok)
                self.assertIs(state["power"], True)
                self.assertEqual(state["fan"], label)
                self.assertEqual(state["mode"], "manual")
        self.assertEqual([v for v in dev.calls if v[0] == "speed"],
                         [("speed", 1), ("speed", 2), ("speed", 3)])

    async def test_unconfirmed_write_still_returns_observed_latest_state(self):
        dev = FakeDevice()
        async def changed_but_ack_failed():
            dev.calls.append(("off",))
            dev.actual_power = False
            return False
        dev.turn_off = changed_but_ack_failed
        ok, state = await lab.execute_command_with_readback(
            dev, {"kind": "power", "power": False, "expectedPower": True}, StubMapping
        )
        self.assertFalse(ok)
        self.assertIs(state["power"], False)
        self.assertEqual([v for v in dev.calls if v[0] == "off"], [("off",)])

    async def test_post_command_cloud_loss_never_reuses_previous_telemetry(self):
        dev = FakeDevice()
        original = dev.call_bypassv2_api
        reads = 0
        async def cloud_then_error(method):
            nonlocal reads
            reads += 1
            if reads >= 2:
                raise RuntimeError("unavailable")
            return await original(method)
        dev.call_bypassv2_api = cloud_then_error
        with patch.object(lab.asyncio, "sleep", new_callable=AsyncMock):
            ok, state = await lab.execute_command_with_readback(
                dev, {"kind": "power", "power": False, "expectedPower": True}, StubMapping
            )
        self.assertFalse(ok)
        self.assertIsNone(state)
        self.assertEqual([v for v in dev.calls if v[0] == "off"], [("off",)])

    async def test_fan_speed_and_sleep_use_whitelisted_device_methods(self):
        dev = FakeDevice()
        self.assertTrue(await lab.execute_command(dev, {"kind": "speed", "speed": 3}, StubMapping))
        self.assertEqual(dev.speed, 3)
        self.assertTrue(await lab.execute_command(dev, {"kind": "sleep"}, StubMapping))
        self.assertEqual(dev.mode, "sleep")

    async def test_fan_three_never_invokes_power_off(self):
        dev = FakeDevice()
        self.assertTrue(await lab.execute_command(dev, {"kind": "speed", "speed": 3}, StubMapping))
        self.assertIn(("speed", 3), dev.calls)
        self.assertNotIn(("off",), dev.calls)
        self.assertNotIn(("on",), dev.calls)
        self.assertTrue(dev.power)

    async def test_optimistic_cache_never_counts_as_cloud_readback(self):
        dev = FakeDevice()
        async def optimistic_only(speed):
            dev.speed = speed
            dev.mode = "manual"
            return True
        dev.set_fan_speed = optimistic_only
        with patch.object(lab.asyncio, "sleep", new_callable=AsyncMock):
            self.assertFalse(await lab.execute_command(
                dev, {"kind": "speed", "speed": 3}, StubMapping))
        self.assertEqual(dev.speed, 3)
        self.assertEqual(dev.actual_speed, 2)

    async def test_stale_power_command_is_rejected_before_actuation(self):
        dev = FakeDevice()
        # A button was displayed as ON -> OFF, but cloud now reports OFF.
        dev.actual_power = False
        self.assertFalse(await lab.execute_command(
            dev, {"kind": "power", "power": False, "expectedPower": True}, StubMapping))
        self.assertNotIn(("off",), dev.calls)
        self.assertNotIn(("on",), dev.calls)

    async def test_stale_power_target_cannot_reverse_an_on_transition(self):
        dev = FakeDevice()
        # User saw OFF and clicked TURN ON, but the device already switched ON.
        self.assertFalse(await lab.execute_command(
            dev, {"kind": "power", "power": True, "expectedPower": False}, StubMapping))
        self.assertNotIn(("off",), dev.calls)
        self.assertNotIn(("on",), dev.calls)

    async def test_fan_speed_never_activates_an_already_off_device(self):
        dev = FakeDevice()
        dev.actual_power = False
        self.assertFalse(await lab.execute_command(
            dev, {"kind": "speed", "speed": 3}, StubMapping))
        self.assertNotIn(("speed", 3), dev.calls)

    async def test_missing_power_precondition_never_actuates(self):
        dev = FakeDevice()
        self.assertFalse(await lab.execute_command(
            dev, {"kind": "power", "power": False}, StubMapping))
        self.assertFalse(await lab.execute_command(
            dev, {"kind": "power", "power": False, "expectedPower": False}, StubMapping))
        self.assertNotIn(("off",), dev.calls)
        self.assertNotIn(("on",), dev.calls)

    async def test_invalid_commands_are_never_executed(self):
        dev = FakeDevice()
        for bad in (
            {"kind": "speed", "speed": 4},
            {"kind": "speed", "speed": True},
            {"kind": "power", "power": "true"},
            {"kind": "toggle"},
        ):
            self.assertFalse(await lab.execute_command(dev, bad, StubMapping))
        self.assertEqual(dev.calls, [])

    async def test_api_rejection_does_not_count_as_confirmation(self):
        dev = FakeDevice()
        dev.fail_requests = True
        self.assertFalse(await lab.execute_command(dev, {"kind": "power", "power": False, "expectedPower": True}, StubMapping))
        self.assertTrue(dev.power)

    async def test_unverified_device_state_is_not_accepted_as_success(self):
        dev = FakeDevice()
        async def acknowledged_without_actuating(_speed):
            return True
        dev.set_fan_speed = acknowledged_without_actuating
        with patch.object(lab.asyncio, "sleep", new_callable=AsyncMock):
            self.assertFalse(await lab.execute_command(dev, {"kind": "speed", "speed": 1}, StubMapping))
        self.assertEqual(dev.speed, 2)


if __name__ == "__main__":
    unittest.main()
