# Rob's Bachelor Pad — Shady Lake

## GE Stereo Edition 0.4 — live simulation demo

The 0.4 candidate adds a **fourth mechanically interlocked interior punch key: Date Night**. Pressing it sets the simulated living-room LED level to 32%, updates the scene dial/status, and releases whichever previous key was selected. It remains selected after refresh in that browser. No real lights, music, cameras, speakers, or connected services are activated.

**Live 0.4 demo:** https://shady-lake-demo-production.up.railway.app/ — the public URL is simulation-only and provides no actual home control. Release 0.4 is pinned to Git commit `9d00a93ab50416def90d751caaae2a3f429ea5b7` on `release/ge-stereo-0.4`, with passing code tests and public root/health checks. **Approved 0.3 remains preserved** in `archive/approved-ge-stereo-0.3` and `release/ge-stereo-0.3`.

## GE Stereo Edition 0.3 (approved baseline)

**Status: approved prototype, simulation only.** The interface recreates the feel of an aged walnut GE hi-fi: yellowed ivory interlocked push keys, rotary LED dials, a vintage analog clock with digital time beneath, and a front-door display in the old radio-dial position.

No live home devices, doorbell camera, voice AI, microphone, Bluetooth speakers, or phone automations are connected. Every control currently changes **only simulated browser state**.

### Start in GitHub Codespaces

Run in the repo terminal:

```bash
git pull --ff-only
npm test
HOST=0.0.0.0 npm start
```

Open **port 8787** in Codespaces' **Ports** tab. **Keep its visibility Private.** Stop the server with `Ctrl+C`. If port 8787 is already in use, stop the previous instance rather than starting another.

No `npm install` is needed: Node 22+ and built-in modules are all that is required.

### Start on the Windows laptop

Download or clone this repository onto the laptop, and make sure Node.js 22+ is installed.

- Double-click **`launch-local.cmd`** to open the dashboard on that laptop only.
- Double-click **`launch-lan.cmd`** **only on trusted private home Wi-Fi** to make the simulation reachable by a Lenovo tablet. Use the laptop's Wi-Fi IPv4 address and port 8787 in the tablet browser; Windows Firewall should be permitted for **Private** networks only.
- To stop either launcher, press `Ctrl+C` in its terminal. A public Wi-Fi network, internet port forwarding, or a public domain must **not** be used for this unauthenticated prototype.

The laptop is the planned local server; the tablet is a touch interface. State is **per browser** (localStorage), **not synchronized** across laptop/tablet.

### Controls to check

1. Switch between Interior and Exterior. Touchscreen swipe left/right is available away from the rotary knobs and other controls.
2. Press Lake Morning, Afternoon Lounge, Movie Night, then Date Night: only one large punch key in the bank is depressed at once.
3. Turn the circular LED dial; for accessibility, focus it and use arrow keys, Home, or End.
4. Toggle simulated purifier power and fan speed; check exterior presets and pathway lights.
5. On Interior, press **TEST RING**: the embedded front-door display shows a demo ring, then resets after nine seconds. No video feed is present.
6. Test the Atlas welcome and refresh to confirm simulated state persists in the same browser.

### Security and release discipline

- The Node server binds to `127.0.0.1` by default; `HOST=0.0.0.0` explicitly enables network access.
- The server is read-only. It exposes only the demo page; it has no device control, storage API, microphone, login, or secret material.
- CSP restricts scripts by exact-byte SHA-256 hash and denies external connections; other security headers prohibit framing, camera/mic permission, and referrer leakage.
- `npm test` runs Node's built-in test suite: control interactions, state persistence, doorbell reset, structure, and HTTP/security checks. GitHub Actions runs the same checks on pushes.
- The repo is currently **public**. Never commit household access tokens, API keys, Wi-Fi passwords, personal IP addresses, device IDs, actual footage, or photos without reviewing privacy.
- Before integrating **real device control** in the future, design authentication, authorization, and secure LAN access separately. This release is not a security or door-access system.
- Development is isolated from Operational Archeology and TexttASKAI production.

### Approved design preservation

The original owner-approved interface is anchored by Git commit **`3dbf4bb46f2a95711d80e21f3bec15a5dc5df8b5`** and branch **`archive/approved-ge-stereo-0.3`**. This commit is recoverable independently of later hardening. The hardened candidate is captured on **`release/ge-stereo-0.3`** after release finalization.

**Shady Lake rule: keep the vintage controls; add capabilities without turning it into a generic dashboard.**
