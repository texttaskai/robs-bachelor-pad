"""Regression: Core 200S cannot claim VeSync's outdoor AQI as an indoor sensor reading."""
import importlib.util
import pathlib
import sys
import types
import unittest

sys.modules.setdefault("pyvesync", types.SimpleNamespace(VeSync=object))
bridge_path = pathlib.Path(__file__).with_name("levoit-vesync.py")
spec = importlib.util.spec_from_file_location("levoit_bridge", bridge_path)
bridge = importlib.util.module_from_spec(spec)
spec.loader.exec_module(bridge)


class PurifierMappingTests(unittest.TestCase):
    def test_core200s_has_no_pm25_or_aqi(self):
        device = types.SimpleNamespace(
            device_type="Core200S", is_on=True,
            state=types.SimpleNamespace(
                pm25=18.0, air_quality_level=2,
                filter_life=71, fan_level=3, mode="manual"
            ),
        )
        reading = bridge.normalize(device)
        self.assertIsNone(reading["pm25"])
        self.assertIsNone(reading["aqi"])
        self.assertEqual(reading["power"], True)
        self.assertEqual(reading["filterPercent"], 71)
        self.assertEqual(reading["fan"], "3")
        self.assertEqual(reading["mode"], "manual")

    def test_missing_fields_remain_unknown(self):
        device = types.SimpleNamespace(
            device_type="Core200S", is_on=None,
            state=types.SimpleNamespace(),
        )
        self.assertEqual(
            bridge.normalize(device),
            dict(power=None, pm25=None, aqi=None, filterPercent=None, fan=None, mode=None),
        )


if __name__ == "__main__":
    unittest.main()
