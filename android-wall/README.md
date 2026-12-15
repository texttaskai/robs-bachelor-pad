# Shady Lake 0.9.2 — Lenovo wall APK + Chromebook Linux sign-on

**Latest deliverables (December 14, 2026):** `ShadyLake-Linux-SignOn.sh` (repo root) and a compiled **installable, test-signed APK** `ShadyLake-Wall-0.9.2.apk`. GitHub Actions build **49414956245** completed SUCCESS and verified package signing, Android manifest and bytecode. Artifact ID **16820365369**, name `ShadyLake-Wall-0.9.2-APK`, contains the APK and SHA256. Original APK SHA256: `6982488f665a20522180cef1823eccee69c0d361ba00a4324b527f28152b72cf`.

## How the two pieces fit

- The Chromebook Linux bridge performs VeSync login and the Core 200S API operations. Passwords and session secrets remain in the running Linux process and are never embedded in the APK. The existing GE dashboard is served by Node.
- The Android APK is a **native, installable WebView wall client** for that GE dashboard, not the old production Railway demo. The only persisted Android setting is the home-network server address. It loads the actual `index.html`/`wall-live.js` from the Linux bridge. It does **not** contain a standalone VeSync backend and cannot control hardware when Linux is stopped.
- Local Linux script `ShadyLake-Linux-SignOn.sh` pulls the current feature branch, detects the existing Python venv or requires it to be active, prompts privately for VeSync credentials and the wall passphrase, and launches `run-local-lab.py --real-control --lan`.
- `--lan` explicitly listens on `0.0.0.0:8787`. It is NOT the default. Without `--lan`, the private local lab is loopback-only. Tablet UI requires the Chromebook's Wi-Fi LAN IP and ChromeOS **Settings > Developers > Linux > Port forwarding > TCP 8787** enabled.
- In the APK, enter `http://<Chromebook-WiFi-IP>:8787`, connect, tap `LIVE DATA LOCKED`, and enter the wall passphrase. The GE POWER, FAN 1/2/3, and Sleep buttons send real commands only after fresh cloud readback and bridge-authorization checks. UI indicators reflect latest known cloud state. Browser code never blindly flips a local demo bit.
- **Security caution:** private LAN mode uses cleartext HTTP. Keep both devices on an isolated trusted private home Wi-Fi; do not expose TCP 8787 to the Internet and do not use guest/public Wi-Fi. This is an explicit owner-operated beta bridge, not a security-reviewed cloud deployment. Voice microphone capture in WebView may require a future secure origin.

## Status and limits

- No direct physical acceptance on the Lenovo tablet has been observed from this build environment. APK installability/signature was checked by Android CI; core live UI/bridge regression tests pass in GitHub. Do not present the app as tested end-to-end on the physical device.
- This beta APK has a **separate Android package ID** `com.texttaskai.shadylake.wall` from the previous 0.9.1 launcher, so it can coexist with the old app. It is signed using the CI Android debug key; for subsequent stable upgrades a persistent release signing key must be created and stored securely. No key has been committed to the repository.
- **Protected:** no changes to Railway production or paused Operational Archeology. Feature branch only. GitHub PR #2 remains draft.

## Single Linux command (after first checkout)

```bash
cd ~/shady-lake && git pull --ff-only && bash ShadyLake-Linux-SignOn.sh
```

Keep the Linux terminal open while using the Android APK. Stop with Ctrl+C when finished.
