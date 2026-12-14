# Shady Lake — Wall Edition Android shell (0.9.1)

This native Android project wraps the **existing** live GE Stereo 0.9.1 dashboard, without rewriting or copying the dashboard implementation.

- Source of live dashboard: `https://shady-lake-demo-production.up.railway.app/`, Railway service `shady-lake-demo`.
- Forces landscape, hides Android system/navigation bars while the app is in focus, keeps the wall tablet screen awake.
- Dashboard JavaScript, localStorage/manual tank notes, vintage mechanical clicks, lounge simulation, and the Atlas launcher remain served by the existing website. Updates to the dashboard are delivered by Railway without another APK build.
- Only the trusted HTTPS dashboard is allowed inside the WebView. The Atlas launcher opens `chatgpt.com` externally.
- Microphone permission is requested **only when the user initiates the website's Record 5 sec test**. Audio capture is restricted to the trusted origin; no automatic listening is implemented.
- This is still a simulation-only UI. There is no real device/slide/tank control and no live Atlas API integration.

## Build

The GitHub Actions workflow `build-shady-lake-wall-apk.yml` runs dashboard tests and builds a signed-for-debug **installable** APK using the Android SDK. A fresh debug signing key on a later runner may prevent in-place upgrades; use a durable private signing configuration before a formal release.

## Manual Lenovo acceptance still required

1. Install the APK (allow installation from the chosen source when prompted).
2. Launch Shady Lake; confirm landscape, no browser address bar, no scrolling/hidden controls in Interior and Exterior.
3. Test mechanical click volume, speaker test, and mic permission/5-second loopback.
4. Launch Atlas; verify ChatGPT opens externally. Confirm manual tank estimates, NO READING, and simulated lounge.
5. Confirm app reloads current Railway UI when redeployed. No household hardware must be actuated.

No changes to OA or TexttASKAI production.
