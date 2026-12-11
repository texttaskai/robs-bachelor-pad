# Atlas Voice Lab 0.1 — LOCAL ONLY

This experimental feature is separate from the public Bachelor Pad 0.4 simulation. **Do not deploy voice-lab to Railway.**

## What this first step proves

A Windows laptop can run an OpenAI GPT-Live voice conversation and speak through the laptop's selected audio output, including paired Bluetooth speakers. The browser uses its microphone; the Node server holds the OpenAI API key, issues an SDP session request, and passes only the non-secret SDP response to the browser.

Atlas is a configured **OpenAI-powered voice persona**, not the same ongoing ChatGPT chat or its private memory. It has **no home-control tools or actual device access** in this prototype. The voice is AI-generated.

## Setup on Windows laptop

1. Install **Node.js 22.6 or newer**, clone/download the repo, and connect the Bluetooth speaker to Windows. Select it as the Windows default output.
2. Have an **OpenAI Platform API project key with GPT-Live access and API billing**. ChatGPT Plus alone does not supply API credits.
3. Create a file named voice-lab/.env on your laptop. Do not commit it or share its contents:

    OPENAI_API_KEY=your_project_api_key
    ATLAS_VOICE=marin

   The root .gitignore excludes .env files, including voice-lab/.env.
4. From the repository directory, use PowerShell:

    node --env-file=voice-lab/.env voice-lab/server.mjs

5. In **Chrome or Edge on that same Windows laptop**, open **http://localhost:8790/**. Select **CONNECT ATLAS**, allow microphone, then say hello once the indicator says **ATLAS ONLINE**.
6. Select **END SESSION** when finished. Sessions are billable by duration; close the browser/server when not using it.

No npm install, browser extension, wake-word listener, or cloud deployment required. The local server binds strictly to **127.0.0.1**, and rejects other Host/Origin values.

### If it fails

- **API key not configured:** check the local .env filename and restart the Node server.
- **OpenAI HTTP 401/403:** verify API key and GPT-Live project access.
- **OpenAI HTTP 429:** check project usage limits/billing; our local session-start limiter also returns 429 if starting again too rapidly.
- **No mic:** ensure localhost URL, use Chrome/Edge, and grant microphone permission. Other network URLs will not work in this first version.
- **No speaker audio:** select Bluetooth speaker in Windows output settings, then click Play in the displayed audio player.
- **Connects but doesn't talk:** say something into the microphone, check mic permissions and volume.

### Tests (no API key or billing needed)

    node --test voice-lab/test.mjs

Tests prove that the server is local-only, has no credentials in responses, rejects cross-origin use, and fails closed if OPENAI_API_KEY is absent. Actual voice quality, latency, API permissions and Bluetooth playback **cannot be verified until a real laptop audio test**.

## Architecture, deliberately minimal

- voice-lab/server.mjs: standalone local Node HTTP service and trusted OpenAI session initiator.
- voice-lab/index.html: vintage voice control panel.
- voice-lab/client.mjs: browser microphone, WebRTC audio and explicit stop.
- voice-lab/test.mjs: no-key automated smoke tests.

After that proof passes, the next phase is the **Lenovo tablet as remote** while the laptop remains the audio host. That requires authenticated private-LAN messaging and a new audio routing design; connecting to GPT-Live on the tablet by itself would play out of the tablet's speakers, not the laptop's.

Do not grant real home-device permissions until separate authorization, safety, and rollback controls exist.

OpenAI documentation: https://developers.openai.com/api/docs/guides/live and https://developers.openai.com/api/docs/guides/voice-webrtc .
