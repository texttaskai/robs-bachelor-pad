# Shady Lake — Hey Atlas 0.8.1 Diagnostics

## Incident and evidence

- Physical Lenovo Android tablet: the initial 0.8 test returned ZERO reported recognitions despite repeated spoken 'Hey Atlas'.
- User-provided screenshots show both 'Microphone OFF • listener stopped' and 'Local microphone ON • say Hey Atlas', plus Android's microphone activity indicator in the latter.
- These establish UI/service/permission transition, NOT that wake-word inference generated scores.
- The upstream openwakeword-android 0.1.0 library calls the detection callback only after score >= its configured threshold. Its asynchronous processing thread may encounter a recording/model error that is logged but not surfaced to the Activity.
- No backend telemetry or raw recording exists for the prior attempts; no factual counts or scores can be reconstructed.

## Instrumented field test

0.8.1 installs as a **separate app** (debug applicationIdSuffix `.diagnostics`), preserving the 0.8 lab APK and the 0.6 GE stereo public demo.

1. Stop the existing 0.8 app. Verify its mic indicator disappears. Close or stop any other apps using the microphone.
2. Open **Shady Lake • Wake Diagnostics** and tap **TEST MIC SIGNAL (3 SEC)**. Say 'Testing Atlas one two three' while close to the tablet.
3. The app briefly opens a NEW independent local AudioRecord, reads PCM samples, displays read count, peak dBFS and activity count. It stores no audio bytes, uploads nothing and closes the microphone after three seconds.
4. If sample capture succeeds, tap **ARM HEY ATLAS (STANDARD 0.60)**. Say the exact phrase 10 times, with 5+ seconds between trials. Record the number of successful recognition messages and their scores.
5. Press **STOP LISTENING** and verify the mic indicator goes away. Then tap **ARM DIAGNOSTIC (SENSITIVE 0.20)** and repeat ten trials. This low threshold may generate false positives and is only for watched lab sessions.
6. Press **STOP LISTENING** again. The service is also limited to 15 minutes per arm.

## Interpretation

| Result | What it demonstrates | What it does NOT prove |
| --- | --- | --- |
| Audio signal test returns positive PCM samples and active amplitude | A microphone input path works when accessed independently by the diagnostic app | The wake-word engine's own model/inference thread is healthy |
| Audio signal test errors or stays silent despite close speech | Investigate microphone permission, selected input, competing app or audio route | It does not establish a defective ONNX model |
| Standard 0.60 never fires but sensitive 0.20 fires | Threshold likely affects detection; compare false positives | Sensitive mode is not qualified for unattended operation |
| Neither detector mode fires but microphone signal test succeeds | Investigate library model pipeline, inference errors and model compatibility, then consider rebuilding instrumentation | Do not label wake word model alone defective without evidence |

### Privacy and security

No INTERNET permission, OpenAI API, wake event telemetry, raw audio files or provider accounts. The microphone signal test exposes derived sample levels locally only. The independent probe and wake service are not intended to hold the mic concurrently. No automatic arming after reboot.

### Model use

Research candidate is checksum pinned. The upstream training repository notes the ACAV100M-derived model has a CC-BY-NC-SA-4.0 noncommercial restriction. This test is strictly local research; **do not use the third-party model in the commercial TexttASKAI product** without resolving its licensing. Source: https://github.com/briankelley/atlas-voice-training

### Release boundary

0.8.1 is NOT a qualified wake-word release; only a diagnostic APK with automated build proof. A real Lenovo recognition test is required before any claims of functional wake word.
