Intentionally no wake model is bundled with the 0.8 development app.

Before ARM can be enabled, review a legitimately trained and licensed openWakeWord
model for the exact phrase "Hey Atlas", validate false-positive/false-negative rates
on the actual Lenovo, and install its ONNX bytes as:

  app/src/main/assets/hey_atlas.onnx

Do NOT substitute a "Hey Jarvis" or "Alexa" model and label it "Hey Atlas".
This app fails closed if the real model is missing.

openWakeWord-compatible custom ONNX classifier shape:
input [1,16,96], output [1,1].

Do not put OpenAI API keys, passwords, raw microphone recordings, or private
voice training samples in public GitHub. Native wake detection is OFFLINE.
