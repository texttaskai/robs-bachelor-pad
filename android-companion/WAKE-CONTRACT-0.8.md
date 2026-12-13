# Shady Lake — "Hey Atlas" Wake Contract 0.8

## The owner's experience
Say **"Hey Atlas"** with hands full. Atlas wakes and supports natural conversational follow-ups without another button each turn. Eventually 2–3 Lenovo tablets act as coordinated ears; one Windows laptop hosts the secure conversational brain. The GE stereo controls are always available.

## IF / THEN

- IF the browser is unreliable in the background, THEN use the native Android companion.
- IF the user has not armed the microphone, THEN it is OFF.
- IF a qualified model, runtime mic permission, or visible notification permission is missing, THEN fail closed.
- IF no wake phrase is detected, THEN standby audio never goes to the OpenAI API.
- IF "Hey Atlas" is detected locally, THEN raise a wake event; conversation handoff requires a later secured integration.
- IF STOP is pressed or mic access is revoked, THEN release the microphone and do not automatically restart.
- IF two or three tablets hear the same phrase, THEN one coordinated session wins; all others stay silent. Laptop arbitration is not implemented yet.
- IF the network fails, THEN do not turn to remote/cloud standby recognition without user approval.
- IF Atlas is speaking, THEN prevent self-waking and feedback loops.
- IF a future conversation hears "Goodnight Atlas", THEN return to wake standby, not permanent active recording.

## Gate table

0.6 — Lenovo microphone and speaker playback: user-confirmed PASS.

0.7 — Authenticated API conversation code: automated tests PASS; gateway NOT activated in production.

0.8 — Native wake companion: code candidate. Model, build, and physical Lenovo wake recognition must all pass separately.

The 0.8 app currently handles the ARM / microphone service / local detector / wake-event framework only. It cannot claim true hands-free conversations, guaranteed Android standby behavior, or multi-tablet coordination.

## Acceptance

- Tested actual custom phrase with 20+ utterances at varied distances.
- False-activation tests with TV/music/noise and different speakers.
- Mic off when stopped, denied, or background startup prohibited.
- Measure battery and temperature while docked and charging.
- Full API handoff after wake and audible Atlas replies, with no repeat tapping.
- Multiple tablets resolve to one audible reply via authenticated ownership lease.
- No credentials, audio, or training samples committed publicly.

Never change the 0.3 approved archive, 0.6 public release, or protected OA work to implement this.
