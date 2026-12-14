# Shady Lake 0.9.2 — Atlas and Levoit live connections

Status: **integration candidate**. This branch is intentionally separate from the approved 0.9.1 Railway production branch.

## Preserved

- Vintage GE faceplate and controls, no layout redesign.
- Accepted 0.9.1 fixed Lenovo landscape layout, mechanical clicks, mic/speaker loopback, Atlas fallback, manual tanks, simulated lounge and doorbell.
- Original hardware simulation is still active without private credentials.
- Android Wall Edition uses the same Railway URL; web-only changes do not require rebuilding the installed APK.

## Atlas voice pathway

1. The owner taps **LAUNCH ATLAS**. If the private API isn't configured, it remains the existing external ChatGPT launcher.
2. When configured, the dashboard displays a private unlock dialog. The phrase is exchanged for a secure, HTTP-only, same-site cookie; it is not stored in localStorage.
3. The authenticated browser requests a short-lived Realtime client secret. **Only the server** handles the long-lived OpenAI API key.
4. The tablet explicitly requests microphone permission, opens a WebRTC voice session with OpenAI, and plays audio locally. **END ATLAS** stops microphone tracks and the peer connection.
5. Voice is not always-on and there is no wake-word detection. This isn't the ChatGPT account conversation or memory; Atlas' API identity comes from its explicit instructions/capsule.

### Required Railway environment variables (private, never commit them)

- `WALL_ACCESS_PASS`: unique strong passphrase, 16+ characters; use 24+ random characters if possible.
- `WALL_SESSION_KEY`: unique randomly generated signing secret, 32+ characters.
- `OPENAI_API_KEY`: a server-side API key for a cost-limited OpenAI project.
- `ATLAS_INSTRUCTIONS`: approved Atlas role, voice behavior, safety/authority boundaries, and versioned working capsule; minimum 80 characters.

Optional: `ATLAS_REALTIME_MODEL` (defaults to `gpt-realtime-2.1`), `ATLAS_VOICE` (defaults to `marin`).

Without all required variables, Atlas live voice does **not** activate, and the existing ChatGPT external launch works as before.

**Security**: Private live access and session issuance are rate-limited. Configure separate OpenAI spend limits, since signed-in Realtime sessions can incur API costs. Avoid provisioning this on any public or shared tablet without access control.

## Confirmed hardware: Levoit Core 200S Series (Living Room)

Owner-supplied VeSync device-list screenshot confirms **Core 200S Series**, assigned to **Living Room**. The screenshot is a selection/edit view, not a live telemetry page.

**Supported first-release read-only fields:** device ON/OFF, fan speed, mode and remaining filter life when VeSync returns them. The **Core 200S has no built-in air-quality/PM2.5 sensor**. Thus the VeSync home-banner AQI and PM2.5 values (and outdoor weather/humidity) must NOT be represented as indoor purifier telemetry. For this model, the direct bridge explicitly forces PM2.5 and AQI unavailable, rather than fabricating sensor values.

**Owner screenshot — device-control page confirmed:** The app identifies **Core 200S Series** with **Medium** fan mode selected and the blue power icon shown. It lists **Low, Med, High, Sleep** settings. The PM2.5 number `2` is explicitly labeled **Outdoor PM2.5**, and pollen is **Low**; neither is an indoor Core 200S reading. Filter life is not visible in this screenshot; live Chromebook VeSync discovery subsequently confirmed 73% remaining. In our read-only integration, the documented Core 200S `fan_level` 1/2/3 maps to Low/Medium/High, and Sleep overrides fan level; a powered-off unit never claims a running fan. No device control is activated by this release.

## Live hardware discovery checkpoint (2026-12-14)

The owner completed the Chromebook Linux setup on x86_64 with Python 3.13.5 and pyvesync 3.6.0; Git 2.47.3 retrieved the isolated feature branch. The locally run Python unit suite reported 5 tests passed. Direct authenticated, read-only discovery via `local-bridges/check-vesync.py` then reported exactly one supported purifier: `Core 200S Series`, model `Core200S`, power `True`, fan level `2` (Medium), mode `manual`, filter life `73`. No command changed hardware settings, and no device reading was sent to Railway. This is a successful local hardware-discovery qualification, **not** yet end-to-end telemetry acceptance or a production deployment.

## Chromebook loopback live-lab procedure (no Railway secrets)

After five Python and sixteen Node tests pass, start the ordinary server once with `npm start` and verify the vintage GE interface appears at `http://localhost:8787`. Stop it using Ctrl+C before launching the read-only bridge lab.

Run `git pull --ff-only`, then `python local-bridges/run-local-lab.py` from the project directory with the `shady-lake-venv` Python environment active. The helper prompts for VeSync account email/password, then a new 16+ character wall passphrase twice (hidden input). It starts the existing 0.9.2 server bound **only** to Chromebook loopback `127.0.0.1`, generates ephemeral wall-session and bearer tokens, authenticates the real Core 200S, and delivers selected telemetry to the **local** `/api/bridge/purifier` endpoint once per minute. Nothing is sent to Railway. No OpenAI/API integration is enabled. No secrets are written to disk or placed into shell history. The remote VeSync cloud connection still occurs as part of polling.

In Chromebook Chrome refresh `http://localhost:8787`, tap **LIVE DATA LOCKED** in the Levoit readout, and enter that chosen wall passphrase. The purifier's power and fan keys remain **simulation only**; live observations appear in the status text. Stop with Ctrl+C. A stopped VM or missing update must be labeled stale/unknown, not substituted with demo values. Do not run this loopback server with `HOST=0.0.0.0` or expose it to the Internet. This is development-only, not security-reviewed for public hosting.

### 2026-12-14 physical acceptance failure / recovery gate

The user reported the Core 200S switched **OFF** instead of completing the requested FAN 3 control test. The exact dashboard button pressed and bridge command are not yet established. **HARDWARE CONTROL IS NOT ACCEPTED.** The earlier green JavaScript/Python unit tests prove software routing logic, not the physical device's behavior.

The review found two concrete UX defects: a generic POWER toggle sent OFF whenever real state was ON, and the legacy demo renderer could overwrite real purifier status with simulated values. Recovery changes label power **TURN ON** or **TURN OFF**, ask for explicit confirmation before turning a real ON purifier OFF, disable fan and Sleep controls while OFF/locked/stale, and isolate the live state display from the demo renderer. Private bridge diagnostics now record the intent (POWER ON/OFF, FAN 1/2/3 or SLEEP) and resulting mapped device state without logging account credentials.

**Fail-safe operational change:** `python local-bridges/run-local-lab.py` is now **PREVIEW / NO HARDWARE COMMANDS** by default. It still authenticates and reads actual purifier status, routes authenticated GE button commands, logs the exact intended operation and rejects physical execution. This is a non-actuating UI mapping test. The physical actuator is armed **only** by explicitly starting `python local-bridges/run-local-lab.py --real-control` after separately passing supervised dry-run mapping and physical-readback checks. Never use the latter to diagnose an unexplained OFF event before reviewing the preview logs.

## Two-way Core 200S control candidate (development only, 2026-12-14)

**Separate from the accepted 0.9.1 production release.** The owner explicitly requested that the GE dashboard operate actual Core 200S power and fan speeds, not merely receive readings. The development branch now includes an **opt-in command path**, disabled unless `PURIFIER_CONTROL_ENABLED=true` AND the existing private wall access, bridge token and fresh device telemetry are all configured.

- After the private wall unlock, the existing physical-looking GE **POWER** key sends an explicit `power: true|false` request, instead of toggling browser simulation. **FAN 1, 2, 3** send manual speeds Low, Medium, High; an added `S` key requests Sleep. The UI indicates pending until device readback.
- The authenticated wall posts a whitelisted command to `/api/live/purifier/command`. A fresh known device state is required; one in-flight command maximum; per-IP rate limit; same-origin enforcement; invalid requests fail closed.
- The local bridge polls the token-protected `/api/bridge/purifier/command` endpoint every two seconds and supplies a heartbeat. The server requires a bridge heartbeat from the last eight seconds, not just a previously fresh observation. It executes **only one** allowed pyvesync action (`turn_on`, `turn_off`, `set_fan_speed(1..3)`, or `set_sleep_mode`), refreshes device state, and posts telemetry and an acknowledgement. Commands are in memory, delivered at most once, expire after eight seconds if uncollected or 30 seconds while in flight, and are **never** replayed after inactivity/restart. A cloud/API command response alone is not proof the purifier changed state.
- The dashboard labels the command **CONFIRMED** only after the bridge validates the new real state. Other outcomes are **NOT CONFIRMED**, **STALE**, or **UNAVAILABLE**; no success is inferred or simulated.
- The Chromebook loopback launcher `local-bridges/run-local-lab.py` enables this feature only for its local server. The accepted Railway production environment has **not** been changed; DO NOT add real-control variables or publish this candidate without supervised physical-device acceptance and security review. Do not present browser-only UI changes as physical actuation.

### Chromebook qualification steps

1. Stop the already-running `run-local-lab.py` or `npm start` with Ctrl+C.
2. In `~/shady-lake`, run `git pull --ff-only`, `npm test`, then `python -m unittest discover -s local-bridges -p 'test_*.py' -v`. Confirm zero failures.
3. **First run only preview** using `python local-bridges/run-local-lab.py` (no flag). Enter credentials locally and refresh the Chromebook dashboard. The terminal must say `MODE: PREVIEW / NO HARDWARE COMMANDS`, and the wall must clearly say `PREVIEW`.
4. Set the purifier to ON using its own physical control or VeSync app (not Shady Lake), unlock the dashboard, then press **FAN 3**. The terminal must log `INCOMING DEVICE COMMAND: FAN 3` and `PREVIEW: FAN 3 was NOT sent to the physical purifier`. If it logs POWER OFF, stop; the UI is incorrectly routing the click. Observe that preview does not change the purifier. No real-control test until intent logging passes.
5. Only after a separate acceptance decision, stop the preview with Ctrl+C and explicitly start `python local-bridges/run-local-lab.py --real-control` while physically supervising the unit. Press FAN 3 first and compare hardware response, terminal requested action, cloud state, and dashboard status. Do not press TURN OFF until intentionally testing the OFF path. Stop on any unexpected behavior.
5. Confirm no controls execute when the bridge is stopped or status goes stale. Roll back by Ctrl+C, then `npm start` from the unchanged baseline branch, where real control is disabled by default.

## Levoit live telemetry pathway

The existing purifier button remains **simulation only**. This work is read-only and does not connect device power or fan controls.

The recommended first source is Home Assistant's built-in VeSync integration for compatible Levoit models. VeSync must already have the purifier in its app, and Home Assistant must expose it. Model support varies; do not assume that every model reports PM2.5, AQI, filter life or speed.

**Simpler path — direct VeSync app bridge (no Home Assistant required):**

If the purifier appears in the **VeSync** app and its model is supported by pyvesync 3.6+, use `local-bridges/levoit-vesync.py` on the trusted Chromebook Linux environment. It reads supported power, PM2.5, filter percentage, fan level and mode through the VeSync cloud API, then sends selected readings to the private Railway bridge endpoint. Air-quality **level** (1–4) is *not* falsely reported as the 0–500 EPA AQI index. No purifier control methods are called.

Install locally with Python 3.11+ and `python -m pip install "pyvesync>=3.6,<4"`. Set local environment variables `VESYNC_USERNAME`, `VESYNC_PASSWORD`, `SL_WALL_BASE_URL` and `PURIFIER_BRIDGE_TOKEN`, plus optionally `VESYNC_DEVICE_NAME` (required when more than one purifier is in the account). Optional `VESYNC_COUNTRY_CODE` and `VESYNC_TIME_ZONE` select account region/time zone. Run `python local-bridges/levoit-vesync.py`. Credentials remain on the laptop only. This is a third-party, unofficial cloud integration and must be verified with the actual Levoit model/app.

**Alternative — Home Assistant VeSync bridge:**

**Local outbound bridge**:

`local-bridges/levoit-home-assistant.mjs` runs on a trusted home laptop with Node 22+, reads configured Home Assistant entities over the LAN, and **pushes only selected normalized readings** over HTTPS to the Railway service. No public inbound connection to the local Home Assistant server is required.

### Required Railway environment variable

- `PURIFIER_BRIDGE_TOKEN`: distinct random 32+ character secret, used **only** by the local bridge (never the wall browser). Railway also needs the wall passphrase/session secret above to authorize the reading endpoint.

### Local laptop environment variables

- `HA_URL`: local Home Assistant base URL, for example `http://homeassistant.local:8123`. Only use on trusted home network.
- `HA_ACCESS_TOKEN`: a Home Assistant long-lived access token stored on the laptop, not on the dashboard.
- `HA_PURIFIER_FAN_ENTITY`: actual fan entity ID discovered in Home Assistant.
- `SL_WALL_BASE_URL`: `https://shady-lake-demo-production.up.railway.app`.
- `PURIFIER_BRIDGE_TOKEN`: same bridge secret provisioned privately in Railway.

Optional actual Home Assistant entity IDs: `HA_PM25_ENTITY`, `HA_AQI_ENTITY`, `HA_FILTER_ENTITY`.

Run `node local-bridges/levoit-home-assistant.mjs` on the trusted laptop, with those variables set. It polls every 60 seconds and sends only known values. Missing device readings remain null; no synthetic air quality values.

The Railway server only stores the last update in memory, never a private telemetry history. Data older than three minutes displays **STALE**, not LIVE. A restart yields **NO LIVE READING** until the next bridge update.

## Acceptance before production

1. `npm test`: prior UI/safety regressions and new auth/telemetry tests pass.
2. Public callers cannot request tokens, view purifier readings, access wall session, or inject bridge readings.
3. Without any credentials, the baseline demo is unchanged and Atlas opens ChatGPT externally.
4. With approved private identity and an API key, Atlas launches a voice conversation from the Lenovo and stops on request.
5. With a paired compatible Levoit, actual state from the app/Home Assistant matches the timestamped dashboard; missing/stale sensor data is never guessed.
6. Geometry test must still pass on the target Lenovo resolution for both Interior and Exterior.
7. No changes to protected OA or TexttASKAI production.

No credentials or account information should be sent in ChatGPT chat. Configure secrets directly in Railway and on the trusted laptop.
