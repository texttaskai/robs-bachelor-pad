# Shady Lake — Atlas Native Wake Companion 0.8

**Development candidate only. Not installed on the Lenovo. Not a working wake word yet.**

This is a separate Android app for the exact **"Hey Atlas"** local wake phrase. It complements, and does not replace, the approved GE stereo browser dashboard.

## 0.8 field-test candidate

The exact `Hey Atlas` classifier from the public `briankelley/atlas-voice-training` release `hey_atlas-v1` is now a **LAB-ONLY option**, not a qualified daily-use wake model.

- Source: https://github.com/briankelley/atlas-voice-training/releases/tag/hey_atlas-v1
- Model SHA-256: `ea196d0e182fad1b09fb6c58376c2a079675798688aac3766c312475cf4113e6`.
- Published benchmark: approximately **62% recall**, 81% accuracy, 55% precision. Published measurements are not Shady Lake field results.
- The model is intentionally **not committed** to the repo. The experimental APK workflow downloads the specified release asset, verifies the pinned SHA and embeds it in a debug-only build.
- The Android app **also re-hashes the packaged model at runtime** and will not arm the mic if the bytes differ.
- This lab listener stops itself after **15 minutes**. Re-arm only deliberately after a Stop/mic-off check.
- The app contains no network permission and cannot contact OpenAI or home devices. A wake is currently a local notification and status change, not a conversation.

### Getting the debug APK

Open the GitHub Actions workflow **Shady Lake Hey Atlas lab APK** on the native development branch. Only use an artifact from a **successful** run. Under Artifacts, download `ShadyLake-HeyAtlas-0.8-LAB-APK`, unzip and inspect `BUILD-IDENTITY.txt` before manually installing the APK on the Lenovo.

Android may ask you to approve installation from the download app. Install only from our own successful workflow; turn off permission to install unknown apps afterward. Do not download random APKs from another site.

### Physical test

1. Open the installed Shady Lake Atlas Wake app while the tablet is awake and visible. Tap **ARM HEY ATLAS** and grant microphone and notification permissions.
2. Verify the visible microphone indicator and persistent notification. Confirm status says the **local microphone is ON**.
3. Say 'Hey Atlas' ten times at various distances and note how often it responds. If it misses a lot, that is a candidate-model limitation, not an Android permission problem.
4. Play normal TV/music/talk for a few minutes without saying the phrase and count false wakes. The published model may false-trigger.
5. Tap **STOP LISTENING** in the app or notification. Confirm Android's mic indicator disappears. The app must also stop itself after 15 minutes.
6. Keep the 0.6 browser GE stereo dashboard for normal tablet display. This is a separate experimental native app.

Never confuse *detecting the phrase* with *connecting to a natural conversation*. That authenticated handoff and multi-tablet arbitration are subsequent gates.

---
## Current implementation

- Android microphone foreground service started only from a visible, user-operated Activity.
- Explicit ARM and STOP buttons, runtime mic/notification permission checks.
- Foreground notification has a STOP action.
- ONNX model inference designed to run locally using an openWakeWord-compatible Android library. No ambient audio is sent to a server.
- No auto-start at boot; stopping releases resources. No OpenAI API key, network API, smart-home control, or speech uploads.
- **Fails closed:** the ARM button is disabled until an authentic and qualified Hey Atlas model is packaged at app/src/main/assets/hey_atlas.onnx.

## Still required before a real device pass

1. Compile using the GitHub Android CI or Android Studio. The build must pass; source files alone are not a device-qualified APK.
2. Obtain/train a legitimately licensed custom wake-word ONNX classifier for **Hey Atlas**, not a renamed "Hey Jarvis" or "Alexa" model. Review its false-trigger rate and provenance.
3. Install an Android debug build on the actual Lenovo and test microphone permissions, app minimized/foreground-service behavior, device sleep, charging, battery and wake accuracy.
4. Integrate wake recognition with the secure conversational Atlas 0.7 gateway (not yet connected).
5. Add laptop-based multi-tablet coordination so several microphones do not all answer.

## Build

Open android-companion/ as an Android Studio Gradle project. Designed for Android API 26+, compile/target API 35, Java 17, Kotlin 2.1.20, Gradle 8.11.1. The native KWS dependency is com.github.msnilsen:openwakeword-android:0.1.0 (JitPack). Do not add secrets or real recorded audio to public GitHub.

Android 14+ prevents creating a microphone foreground service from a background activity in most cases. Start from the visible app and honor notification/microphone permissions.

References:
- https://developer.android.com/develop/background-work/services/fgs/restrictions-bg-start
- https://developer.android.com/about/versions/14/changes/fgs-types-required
- https://github.com/msnilsen/openwakeword-android/blob/main/README.md

The 0.6 demo and 0.7 private API prototype remain separate. No browser-based fake "always listening" claims.
