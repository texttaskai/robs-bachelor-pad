# Rob's Bachelor Pad — Shady Lake

## GE Stereo 0.9.1 — Fixed Lenovo landscape dashboard

**Release goal:** One landscape wall-tablet screen without vertical scrolling or hidden active controls. Do not mistake CSS `overflow:hidden` by itself for qualification: the build also runs real Chromium geometry checks confirming controls and footer are onscreen.

- Applies the fixed viewport layout only in **landscape**, at CSS width >=700 px and height <=1050 px. The shell uses `100dvh` and reserves height for the head/foot.
- Shorter header and hero. The interior/exterior panels remain two-column; no one-column stacking in landscape.
- Preserves the GE walnut/ivory faceplate, speaker/mic test, Atlas launch, manual tank controls, LED dials, lounge slide visual simulation and doorbell demonstration.
- Tanks are three compact horizontal mini-gauges, each retaining its manual 0–100% slider. **NO READING** still means no sensor; no values are invented.
- For especially short landscapes (<=700px high), further tightens the dials and panels.
- `tablet-fit-check.mjs` runs real headless Chromium at 1536x788, 1280x740, 1024x700, 1280x680 and 800x600; checks scroll dimensions and bounds of critical interactive controls in both Interior and Exterior. The JS behavior tests also run.
- This is still a demo. Nothing drives a real lounge slide motor. No live tank-sensor input.
- The 0.9 live deployment is preserved in its release branch for easy rollback. OA and TexttASKAI production are untouched.

---


## GE Stereo Edition 0.9 — Atlas launch & Jayco systems

**Scope:** Public dashboard control surface only. The approved GE Stereo 0.3 archive and Lenovo-tested 0.6 baseline remain unchanged. The native Android Hey Atlas model and microphone debugging are **paused**, not deleted.

### Launch Atlas (tap-to-launch)

Interior -> **LAUNCH ATLAS** opens **https://chatgpt.com/** in a new tab or Android app handler. Tap ChatGPT's Voice control there to speak. This is a reliable external conversational workaround. It does NOT automatically open the current Atlas conversation, activate Voice, inject personality, or connect through the private OpenAI API. No API key is embedded in the public dashboard. The private 0.7 API prototype remains isolated and off.

### Tank levels

Exterior -> **JAYCO / TANK LEVELS**: Fresh, Gray, Black water. By default every tank reads **NO READING**, because there are currently no connected sensors. The user can move an accessible range slider in 25% increments to record a *manual estimate*. Only these estimates are saved in this browser's localStorage (`shady-lake-systems-v1`); they are never represented as live physical readings. **CLEAR MANUAL ESTIMATES** resets all three to unknown. Do not use the estimates for overflow or sanitation decisions.

### Lounge slide-out

Interior -> Environment -> **LOUNGE / SLIDE-OUT**. Two ivory keys **SLIDE OUT** and **SLIDE IN** toggle an animated position bar between 0% and 100% in **SIMULATION ONLY**. The display explicitly says that the actual mechanical slide position is unknown and that no motor, sensors, or switches are connected. The demo remembers the selected visual position locally. This does not operate physical equipment.

For future motor integration, identify the slide mechanism and switches on the 2000 Jayco Eagle, inspect electrical/wiring and current draw, verify clearances both inside and outside, and retain a supervised hold-to-run/dead-man control with independent limit/interlock and immediate stop mechanisms before touching hardware. Never wire this demo's toggle directly to a slide motor or relay.

### Acceptance

- Tests enforce unknown-as-default tank displays, manual values, reset, persistence, and simulation-only slide buttons.
- Tests assert a real external Atlas launch link, no exposed API key, and preserved media/CSP safety boundaries.
- Live Railway is pinned to this release branch only after tests. No OA or TexttASKAI production changes.

---

## GE Stereo Edition 0.6 — Lenovo microphone check

This is a **consent-based microphone loopback test**. It does not connect to the OpenAI API and does not talk to any AI agent. It is a rehearsal for later two- or three-tablet voice stations.

1. Open the HTTPS Shady Lake demo **on the Lenovo tablet**.
2. Go to **Interior** and tap **Record 5 sec**. The browser requests microphone permission only after your tap. Allow the microphone.
3. Say something short. Recording ends after five seconds, or immediately if you tap **Stop recording**.
4. Tap **Play recording** to hear your voice through the tablet's selected audio output, including Bluetooth if paired.
5. The audio exists in browser memory only. It is never uploaded, saved to a file, retained across refreshes, or forwarded to an API. A new recording discards the old clip.

**Privacy boundary:** The server explicitly allows microphone access for its own secure origin, and allows local `blob:` playback. Network connections remain blocked by Content Security Policy. There is no wake word or background listening. Closing the page stops recording.

**Note on location:** If the speaker is paired to the *laptop* rather than the Lenovo, the tablet's browser will not send this local recording there; use the tablet speaker or pair the Bluetooth speaker with the tablet for this test.

**Release discipline:** `release/ge-stereo-0.3` and `archive/approved-ge-stereo-0.3` remain untouched. Edition 0.6 is a separate test build until validated on the tablet.


## GE Stereo Edition 0.5 — Tablet speaker/Bluetooth test

The Interior panel now has **Test Speaker** and **Try Arrival + Voice**. These use the browser's built-in text-to-speech and play **through the device where the webpage is open**. This does *not* create a live AI chat or send audio to another machine.

**Fast path tonight:** pair your Bluetooth speaker with the Lenovo tablet itself (Android Settings → Connected devices / Bluetooth), confirm regular audio works, then open the dashboard on the tablet and tap **Test Speaker**. If you hear the Shady Lake greeting, tap **Try Arrival + Voice**.

If your speaker is paired to the Windows laptop instead, open the dashboard **on the laptop** to hear its browser's voice through that Bluetooth speaker. Opening the dashboard on the tablet does not automatically route audio to the laptop.

If no voice plays, raise media volume, verify Android Text-to-Speech output/installed voice, and try Chrome. Browser and TTS availability vary. Keep the prototype private when real devices are eventually introduced.

For an actual *conversation* with Atlas tonight, use ChatGPT Voice on the tablet separately from this scripted dashboard demonstration. That requires the tablet's microphone permissions and an audio output; the dashboard is not yet a conversational AI client.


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
