## 2026-12-14 — Confirmed Android package collision, launch recovery

**Latest owner feedback:** "app did not launch" after the two-file delivery (Chromebook Linux sign-on and Lenovo APK). The Android APK is the assumed failure target; exact device-side symptom not captured.

**Confirmed packaging defect by examining both actual APK binaries:** `ShadyLake-Wall-0.9.1.apk` and `ShadyLake-Wall-0.9.2.apk` both declare **the identical package ID `com.texttaskai.shadylake.wall`**, contradicting the earlier README claim that they could coexist. Their APK Signing Block v2 certificates are different: 0.9.1 SHA-256 `90203b194e4ade2137d4b8850e7a6643562c1846bcbff5a5c5f0760a4da61822`; 0.9.2 SHA-256 `5b888906989b2a52d78e88a7df248960ca7faad0e603277d40202e3d48128962`. **Android rejects installation as an update when installed package IDs match but signer certificates differ**. This is a definite compatibility defect that could explain why 0.9.2 did not install/launch if 0.9.1 was installed. It does not prove the exact Lenovo OS error without the device's installation report.

**Fix on feature branch:** Fresh application ID `com.texttaskai.shadylake.wall.beta092`, `versionCode=93`, `versionName=0.9.2-fix1`. The Android manifest uses the fully-qualified activity `com.texttaskai.shadylake.wall.MainActivity`, avoiding relative-name resolution errors with the new package ID. A resource-backed launcher label "Shady Lake Wall FIX" and vector icon improve visibility. GitHub Android build verifies APK v2 signing and confirms the launchable-activity target. The old APK need not be uninstalled for this replacement to install. An Android emulator startup job is configured to validate runtime launch and capture screenshot/crash logs (not a claim of Lenovo acceptance).

**Scope:** Native Android client displays the existing GE dashboard from the owner-operated Chromebook Linux bridge over trusted private LAN. No Railway deployment; paused OA untouched. The Chromebook Linux bridge must run for device control, but the Android app's startup/setup screen does not require a network connection.

---

## 2026-12-14 — CURRENT ACCEPTANCE STATE / Atlas full-path closure of software gate

**Owner business requirement (do not drift):** One existing Shady Lake GE stereo control panel must turn the Core 200S ON, OFF, select speeds 1/2/3 (plus Sleep), and visibly reflect fresh real device state and command outcomes. No separate diagnostic/test UI. User reported that real device control worked until OFF, after which TURN ON vanished. There is no owner-provided later physical-acceptance observation yet.

**Current software evidence (not hardware acceptance):**
- Added `wall-e2e.test.mjs`, running the actual `wall-live.js` handler in a synthetic DOM, through a real local HTTP `createLiveRoute` server, authenticated private wall session, in-memory bridge command dispatch, simulated physical-state transitions, fresh bridge telemetry, and acknowledgement.
- The test mechanically completes **Low → High (3) → Medium (2) → Sleep → Low (1) → OFF (mode/fan cleared) → ON → High (3)**, checking precise dispatched command kind/direction, POWER ON/OFF text, enabled/disabled state, fan-selection `aria-pressed`, Sleep indication, and fresh server telemetry after every transition.
- The same test invalidates the cloud reading and verifies **POWER LOCKED / all fan indicators cleared**; a later valid reading restores the expected button highlights. A missing reading never permits blind power actuation.
- Python local executor now **validates command kind and power precondition before any VeSync cloud/API access**. Actual physical device calls are guarded by independent fresh pre-actuation reads and are never blindly retried. Pinned pyvesync 3.6.0 source confirms `turn_on()` delegates to explicit `toggle_switch(True)` and `turn_off()` to `toggle_switch(False)`, which uses `setSwitch` with `enabled` boolean for Core200S.
- At commit `3ef1b7989fbe22cdb7cf13c743fb410aeda3c3df`, GitHub CI: **37/37 Node tests pass and 47/47 Python tests pass**. This is a full software-flow simulation, **not proof that this Chromebook can operate the hardware after this code is pulled**.

**Outstanding physical gate:** An owner-operated supervised run of the existing GE panel on the Chromebook must demonstrate fan selection and OFF→ON with physical observation. We have no direct access to that Chromebook or Core200S, and cannot remotely cause, measure, or attest its behavior. A failed cloud reading must remain fail-closed; do not manufacture an ON state. Do not call the project physically accepted without evidence. The last owner reports show real OFF worked and ON recovery did not.

**Protected:** OA paused/untouched, Railway production untouched, this PR remains draft, no merge. Source of truth is THIS entry, then current feature-branch code and CI; do not regress to historical alternate trial programs or repeat old tests as the user journey.

---

## 2026-12-14 — Latest observed two-way issue and correction

**Observed by owner:** Local real-control server was online; the actual GE panel controlled the purifier successfully up to and including turning it OFF. After OFF, the **TURN ON** action did not appear or reconnect. Physical ON-from-dashboard was **not** accepted. Avoid more stand-alone test scripts.

**Source-level failure candidate:** Direct cloud parser (`local-bridges/core200s_evidence.py`) rejected all device responses with null/missing/unsupported fan-level or mode, including `enabled:false`. If the Core 200S clears inactive fan/mode fields on shutdown, the cloud read was discarded, telemetry could be invalidated, and `wall-live.js` rightly disabled POWER because it had no live power reading. The user's terminal trace after OFF was not supplied, so this precise cause is **hypothesized, not independently proven**.

**Applied fix:** When the freshly validated successful cloud envelope explicitly contains boolean `enabled:false`, accept OFF even if inactive fan level and mode are absent; publish `power:false`, `fan:null` and nullable `mode`, preserving actionability of `TURN ON`. When ON, enforce strict complete valid fan/mode fields. Server still requires a fresh live cloud reading, bridge heartbeat, authentication, explicit `expectedPower:false`, and pre-actuation second fresh cloud verification before ON. No blind 'ON' when cloud is unknown.

**Tests:** Add parser OFF variations with missing/zero/null speed and mode, real-browser OFF-to-TURN-ON rendering and click contract, server OFF state TURN ON dispatch, and Python actuator OFF-to-ON with cleared inactive fields. CI is automation evidence only; physical acceptance remains open.

**Next action (single local command):** Stop old Python lab with Ctrl+C, then `git pull --ff-only && python local-bridges/run-local-lab.py --real-control` from `~/shady-lake` with venv active. Open GE `http://localhost:8787` after it starts; observe **TURN ON** when purifier physically OFF; click once beside the unit. If POWER remains locked, do not bypass or repeatedly click; collect the latest `Direct cloud refresh` / `DIRECT CLOUD REFRESH FAILED` / command outcome lines. No Railway deploy, OA changes or public merge.

---

# Shady Lake 0.9.2 — Canonical CURRENT State (2026-12-14)

**CURRENT owner directive:** Finish the existing GE stereo control panel as a genuinely two-way interface. Stop serializing fresh diagnostic test scripts and moving acceptance criteria. This CURRENT notice supersedes historical "--real-control locked" instructions recorded below, without rewriting past evidence.

- **Local dev launch:** With the older preview stopped using Ctrl+C, run `git pull --ff-only && python local-bridges/run-local-lab.py --real-control` from `~/shady-lake` in the existing Python venv. VeSync and wall passphrase prompts are private. The explicitly requested `--real-control` flag enables authenticated **local only** live power/fan/Sleep commands; no Railway settings or deployment.
- **Same existing GE dashboard:** Open `http://localhost:8787`, unlock the Levoit panel, then a separate actual click of FAN 3 sends the command. Existing power control reads **TURN OFF** when ON and **TURN ON** when OFF and requires explicit confirmation before OFF. The on-screen state updates from fresh cloud status (not cached device.state). Commands do not get retried/replayed. Browser intent, server compare-and-swap, and bridge pre-actuation cloud checks all apply.
- **Proven:** Prior read-only sustained observation and Chrome preview rendering passed; mocked Python and JS regression passed on earlier branch heads. **Actual two-way physical actuation has NOT been witnessed/accepted in this version.** Final acceptance requires the owner to observe a real FAN 3 transition and matched fresh cloud status in the GE panel, without uncommanded power OFF. A PASS cloud acknowledgement alone does not prove physical execution.
- **Important:** The original unexpected OFF has no established historical root cause. Any unexpected physical behavior requires stopping the local lab with Ctrl+C and withholding acceptance; never auto-retry. The owner explicitly requested restoring an opt-in two-way version after deciding that additional stand-alone test programs were a loop.
- **Protected boundaries:** OA is paused, no OA repo edits; public Railway baseline remains 0.9.1, do not merge/deploy this dev branch without separate authorization. Keep credentials off chat/repository.
- **No handoff drift:** Next agent should work from this state and current GitHub code. Do not send user through read-only diagnostic, independent Fan3 script, or new tests again by default. The final user interaction is the already-approved, supervised GE-panel command and observation.

---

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

**Fail-safe operational change:** `python local-bridges/run-local-lab.py` is now **PREVIEW / NO HARDWARE COMMANDS** by default. It still authenticates and reads actual purifier status, routes authenticated GE button commands, logs the exact intended operation and rejects physical execution. This is a non-actuating UI mapping test. **Physical actuation is now suspended outright.** The launcher rejects `--real-control` while the telemetry incident remains open, even with an explicit flag. No command is permitted to reach the device until cloud evidence and browser stability are independently qualified.

### Cloud-state discrepancy: evidence and diagnostic plan

The owner physically selected **Low** while the persistent Chromebook bridge reported **High** repeatedly, and Chrome lost access to `localhost:8787`. Those observations do not prove whether the cloud state, library cache, device Wi-Fi, browser forwarding, or local Node server caused the discrepancy.

Upstream pyvesync source review revealed two relevant behaviors:

1. `manager.update()` waits for each device refresh task but logs and absorbs many per-device errors, so a caller may treat an unchanged cached state as a new observation.
2. `VeSyncAirBypass.set_fan_speed()` optimistically sets its `state.fan_level`, mode, and power after an accepted cloud command. Comparing `device.state` afterward is not independent confirmation.

Independent reports have also documented Core 200S cloud/physical state propagation delays of 60–120 seconds (Home Assistant issue #155633). This is a possible external factor, not proof it explains this particular incident.

**Implemented mitigation:** `core200s_evidence.py` performs a fresh read-only `getPurifierStatus` Bypass V2 request and accepts only a validated, successful nested result containing well-formed power/speed/mode data. The running preview bridge no longer publishes the manager cache as freshly observed data. On a failed read it posts an explicit unknown state, causing the local service to revoke the last live reading immediately. The local server health monitor also reports whether the *Linux loopback API* is responding, separate from Chrome's ability to reach forwarded `localhost`. This cloud readback is NOT proof of physical fan speed.

**Next read-only Chromebook diagnostic:** stop the lab and run `git pull --ff-only`, followed by `python local-bridges/diagnose-vesync.py --expect-fan Low` while the physical purifier remains on Low. It uses hidden VeSync login prompts, independently samples a fresh library state and direct cloud response in two separate authenticated sessions, and prints discrepancies without raw responses, credentials, device IDs, actuation, Railway calls or a local web server. Compare the cloud reports with the physical unit. If both say High while the unit is visibly/audibly Low, investigate delayed or erroneous cloud data; if the mapped library says High but direct API says Low, investigate library caching or parsing. Neither result authorizes actuation automatically.

### 2026-12-14 / control-action race hardening — no physical rearm

**Source review finding (not a proven cause of the original OFF event):**
Earlier UI command construction calculated `power: !data.power` **after** a newly awaited cloud refresh. A click that displayed TURN ON could therefore become a TURN OFF request if the cloud changed in the intervening time. The control handler also had a code path in which entering the private unlock phrase could continue into a command without a distinct second button press. These are unacceptable control safety gaps regardless of whether either occurred in the owner's historical event.

**Implemented three independent barriers on the development branch:**

1. **Browser intent snapshot:** At render time, the Power control records an explicit target and an expected current power state. The button captures both synchronously on click, before any asynchronous refresh. If the following cloud read disagrees, the command is canceled. Unlocking the wall does not constitute approval of a device action; a separate click is required.
2. **Server compare-and-swap:** Power requests must include exactly `{kind:'power', power:<boolean>, expectedPower:<boolean>}`, with target opposite the expected state. The server rejects missing/malformed/no-op requests and any mismatched state with HTTP 409, and revalidates fresh status and bridge heartbeat after reading the HTTP request body. The original expected state is carried to the local bridge.
3. **Pre-actuation check:** Before calling any dormant `turn_on`, `turn_off`, fan-speed, or Sleep actuator, the local Python executor requires a newly validated `getPurifierStatus` response. Power requires current cloud state to match the original expected power. Fan and Sleep require currently reported ON. Cloud failure or changed state causes **no actuation**.

These checks narrow asynchronous state risks, but a VeSync cloud report still cannot independently prove the purifier's immediate physical state. Nothing in this change establishes a root cause for the earlier unexpected OFF event.

**Tests:** `wall-intent.test.mjs` exercises the actual browser handler in a no-network simulated DOM, including a changing state between click and POST; `live-control.test.mjs` verifies explicit power preconditions and queue rejection; `local-bridges/test_levoit_control.py` verifies the actuator does not issue device-changing API calls if state changed. `npm test` runs Node test files serially to prevent unrelated heavy VM tests from hitting their 1.5-second per-case timeout under parallel runner load. GitHub CI and physical acceptance are separate gates.

**Status:** `--real-control` remains deliberately **LOCKED OUT**. This is development branch work only; no hardware actuation, Railway production deployment, or OA execution.

### Restricted owner-supervised FAN 3 hardware qualification — single-shot

The read-only and preview gates have passed on the Chromebook: two independent authenticated VeSync sessions reported ON/Low/filter 73%, the long-running preview produced three fresh ON/Low cloud refreshes, ten local API health checks succeeded, and Chrome rendered the live Levoit panel in PREVIEW ONLY mode. These observations are limited to that run; they do not close the historical unexpected OFF incident.

**Final human-only acceptance gate:** `python local-bridges/supervised-fan3-trial.py`, which is independent of the browser and does not remove the `--real-control` incident lockout.

- Stop the preview session with Ctrl+C first. The trial refuses to start if anything is listening on local port 8787.
- Stand at the Core 200S and set the *physical* unit ON / Low. Run the trial from the local Chromebook's existing Python environment. Credentials are prompted privately, kept in memory, and not stored.
- The trial requires two independent successful ON/Low/manual cloud snapshots before requesting a hardware action. If either fails, it exits before any write.
- The owner must see the fan physically running Low, then type **FAN 3** exactly. No confirmation means no action. The executor then makes a *third* fresh direct cloud read and rechecks ON/Low/manual immediately before a single `device.set_fan_speed(3)` call.
- **No `turn_on()` or `turn_off()` calls exist in this trial.** The fan command is never retried, even if its API result is ambiguous or a cloud readback fails. Up to six fresh cloud status reads are allowed after the write, but only one write.
- A trial is counted PASS **only** if fresh cloud reports ON/High/manual *and* the physically present owner types **OBSERVED HIGH** after seeing the unit ON and running High. The owner must report any unexpected OFF as failure; never auto-retry, auto-toggle power, or auto-revert. Use the physical buttons to restore Low if desired.
- The record printed by the trial is credential-safe and can be pasted into the PR. No silent or remote physical activation is permitted. The original OFF root cause remains open if the trial passes; this only qualifies one bounded fan-speed transition. The GE wall's real controls stay **LOCKED**, even after this test, until separately approved.

**Passing software tests are not substitute evidence for this physical gate.** The trial uses a code-visible one-action allowlist, exact local human consent, preflight double-checks, a no-power API boundary, and no retries. A cloud report is not direct physical observation.

## Two-way Core 200S control candidate (development only, 2026-12-14)

**Separate from the accepted 0.9.1 production release.** The owner explicitly requested that the GE dashboard operate actual Core 200S power and fan speeds, not merely receive readings. The development branch now includes an **opt-in command path**, disabled unless `PURIFIER_CONTROL_ENABLED=true` AND the existing private wall access, bridge token and fresh device telemetry are all configured.

- After the private wall unlock, the existing physical-looking GE **POWER** key sends an explicit `power: true|false` request, instead of toggling browser simulation. **FAN 1, 2, 3** send manual speeds Low, Medium, High; an added `S` key requests Sleep. The UI indicates pending until device readback.
- The authenticated wall posts a whitelisted command to `/api/live/purifier/command`. A fresh known device state is required; one in-flight command maximum; per-IP rate limit; same-origin enforcement; invalid requests fail closed.
- The local bridge polls the token-protected `/api/bridge/purifier/command` endpoint every two seconds and supplies a heartbeat. The server requires a bridge heartbeat from the last eight seconds, not just a previously fresh observation. **Physical execution is currently disabled by the incident lockout.** The dormant future command path permits **only one** whitelisted pyvesync action (`turn_on`, `turn_off`, `set_fan_speed(1..3)`, or `set_sleep_mode`), refreshes device state, and posts telemetry and an acknowledgement. Commands are in memory, delivered at most once, expire after eight seconds if uncollected or 30 seconds while in flight, and are **never** replayed after inactivity/restart. A cloud/API command response alone is not proof the purifier changed state.
- The dashboard shows preview status while physical control is suspended. An eventual live acknowledgement must be based on a separately validated cloud API response, never pyvesync's optimistically updated object; even then, cloud state alone is not physical observation.
- The Chromebook loopback launcher `local-bridges/run-local-lab.py` enables this feature only for its local server. The accepted Railway production environment has **not** been changed; DO NOT add real-control variables or publish this candidate without supervised physical-device acceptance and security review. Do not present browser-only UI changes as physical actuation.

### Chromebook qualification steps

1. Stop the already-running `run-local-lab.py` or `npm start` with Ctrl+C.
2. In `~/shady-lake`, run `git pull --ff-only`, `npm test`, then `python -m unittest discover -s local-bridges -p 'test_*.py' -v`. Confirm zero failures.
3. **First run only preview** using `python local-bridges/run-local-lab.py` (no flag). Enter credentials locally and refresh the Chromebook dashboard. The terminal must say `MODE: PREVIEW / NO HARDWARE COMMANDS`, and the wall must clearly say `PREVIEW`.
4. Set the purifier to ON using its own physical control or VeSync app (not Shady Lake), unlock the dashboard, then press **FAN 3**. The terminal must log `INCOMING DEVICE COMMAND: FAN 3` and `PREVIEW: FAN 3 was NOT sent to the physical purifier`. If it logs POWER OFF, stop; the UI is incorrectly routing the click. Observe that preview does not change the purifier. No real-control test until intent logging passes.
5. **Do not run real-control mode.** The command is refused by the launcher while this incident remains open. Compare read-only cloud evidence with physical observations before any future hardware test.
6. Confirm no commands execute when the bridge is stopped or the cloud becomes unavailable. End the lab with Ctrl+C; the accepted Railway production release remains unchanged.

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
