# Shady Lake — Atlas Native Wake Companion 0.8

**Development candidate only. Not installed on the Lenovo. Not a working wake word yet.**

This is a separate Android app for the exact **"Hey Atlas"** local wake phrase. It complements, and does not replace, the approved GE stereo browser dashboard.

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
