# Rob's Bachelor Pad — Shady Lake

A small, local-first control dashboard for the bachelor pad. **Version 0.1 is a simulation**: no real devices, microphone, Bluetooth audio, AI service, doorbell camera, or phone automations are connected.

## Run in the Codespace

From the repository terminal:

```bash
HOST=0.0.0.0 node server.mjs
```

Open the forwarded **port 8787** in the Codespaces **Ports** tab. Keep the port **private**. Stop the server with `Ctrl+C`.

No `npm install`, cloud deployment, or API key is required.

## What to try

- Tap **Interior** and **Exterior** (or swipe left/right on a touchscreen).
- Try Lake Morning, Afternoon Lounge, and Movie Night scene buttons.
- Move the LED brightness sliders.
- Toggle the simulated Levoit purifier, fan speed, and pathway lights.
- Tap **Try arrival** for the scripted Atlas welcome.
- Switch to Exterior and tap **Test doorbell**.

The controls are **demos only**. Settings persist in that browser's local storage. Other browsers or tablets will not share state yet.

## Roles and eventual integration

- **Windows laptop:** planned authoritative local server, automations, device adapters, and optional AI/voice service.
- **One Lenovo tablet:** landscape display and touch controls, not the system brain.
- **Bluetooth speakers:** planned speech output once paired with the laptop.
- **Phone:** event/arrival triggers only.

The dashboard currently consists of `index.html` and a Node built-in HTTP server in `server.mjs`, with **zero third-party dependencies**.

## Future capsule idea

Keep this project separate from Operational Archeology and TexttASKAI production. If we later make a portable product/capsule, package reusable instructions and configuration **without personal addresses, credentials, private device tokens, or API keys**.

> Shady Lake is a playground. KISS — reduce the work, not the proof.
