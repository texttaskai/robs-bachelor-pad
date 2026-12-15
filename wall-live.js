// Shady Lake 0.9.2 — optional wall integrations; the vintage demo works without them.
// This script only activates Atlas/Levoit when the server is configured and the owner unlocks it.
(() => {
  'use strict';
  let capabilities = null;
  let peer = null, microphone = null, voiceOverlay = null, output = null, polling = null;
  const statusLabel = document.getElementById('voice-label');
  const launch = document.getElementById('launch-atlas');
  const purifierLabel = document.getElementById('purifier-label');
  const purifierButton = document.getElementById('purifier');
  const fanButtons = [...document.querySelectorAll('[data-fan]')];
  const fanCaption = fanButtons[0]?.closest('.mini')?.querySelector('p');
  const environmentLamp = document.querySelector('#interior .panel-head .lamp');
  const footerNotice = document.querySelector('.footer .demo-label');
  let lastLive = null, controlBusy = false, sleepButton = null;
  let refreshInFlight = null;
  const savedPurifierText = purifierLabel ? purifierLabel.textContent : '';

  async function jsonFetch(path, options) {
    // A hung localhost request must not permanently freeze the GE controls.
    // Node tests supply a fake fetch; real Chrome supports AbortController.
    const controller = typeof AbortController === 'function' ? new AbortController() : null;
    const timeout = controller ? setTimeout(() => controller.abort(), 8000) : null;
    try {
      const res = await fetch(path, {
        credentials: 'same-origin', cache: 'no-store', ...options,
        ...(controller ? { signal: controller.signal } : {})
      });
      let body = {};
      try { body = await res.json(); } catch (_) {}
      if (!res.ok) throw new Error(body.error || 'Service unavailable');
      return body;
    } finally {
      if (timeout !== null) clearTimeout(timeout);
    }
  }

  function makeOverlay(title, message, actionText) {
    return new Promise(resolve => {
      const cover = document.createElement('div');
      cover.setAttribute('role', 'dialog');
      cover.setAttribute('aria-modal', 'true');
      cover.setAttribute('aria-label', title);
      Object.assign(cover.style, {
        position: 'fixed', zIndex: '20000', inset: '0', display: 'flex',
        justifyContent: 'center', alignItems: 'center',
        background: 'rgba(10,18,15,.88)', padding: '16px'
      });
      const panel = document.createElement('div');
      Object.assign(panel.style, {
        width: 'min(440px,95vw)', padding: '24px', background: '#29372f',
        color: '#f1e7d0', border: '2px solid #d6b984', borderRadius: '9px',
        boxShadow: '0 12px 60px #000a', fontFamily: 'Georgia,serif'
      });
      const heading = document.createElement('h2');
      heading.textContent = title;
      heading.style.margin = '0 0 12px';
      const info = document.createElement('p');
      info.textContent = message;
      info.style.fontFamily = 'sans-serif';
      info.style.fontSize = '13px';
      info.style.lineHeight = '1.5';
      const input = document.createElement('input');
      input.type = 'password';
      input.autocomplete = 'off';
      input.placeholder = 'Private wall access phrase';
      input.setAttribute('aria-label', 'Private wall access phrase');
      Object.assign(input.style, {
        width: '100%', padding: '12px', margin: '12px 0',
        border: '1px solid #bfa67a', borderRadius: '3px',
        color: '#252b24', background: '#f1e7d0'
      });
      const error = document.createElement('p');
      error.style.color = '#ffd5aa';
      error.style.minHeight = '18px';
      error.style.fontSize = '12px';
      const buttons = document.createElement('div');
      buttons.style.display = 'flex';
      buttons.style.gap = '10px';
      const accept = document.createElement('button');
      accept.textContent = actionText;
      const cancel = document.createElement('button');
      cancel.textContent = 'Cancel';
      for (const b of [accept, cancel]) {
        Object.assign(b.style, {
          padding: '10px 14px', background: '#d6c7a7', color: '#292b26',
          border: '1px solid #c1aa82', borderRadius: '3px'
        });
      }
      buttons.append(accept, cancel);
      panel.append(heading, info, input, error, buttons);
      cover.append(panel);
      document.body.append(cover);
      cancel.addEventListener('click', () => { cover.remove(); resolve(null); });
      accept.addEventListener('click', () => {
        const value = input.value;
        input.value = '';
        cover.remove();
        resolve(value);
      });
      input.addEventListener('keydown', e => { if (e.key === 'Enter') accept.click(); });
      input.focus();
    });
  }

  async function unlock() {
    if (!capabilities) return false;
    if (capabilities.authorized) return true;
    const passphrase = await makeOverlay('SHADY LAKE / PRIVATE ACCESS',
      'Live Atlas voice and household readings are private. Enter your wall access phrase.',
      'Unlock');
    if (!passphrase) return false;
    try {
      await jsonFetch('/api/wall/login', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ passphrase })
      });
      capabilities.authorized = true;
      await refreshPurifier();
      return true;
    } catch (err) {
      if (statusLabel) statusLabel.textContent = 'Private access was not unlocked: ' + err.message;
      if (purifierLabel) purifierLabel.textContent = 'LEVOIT / ACCESS NOT UNLOCKED';
      return false;
    }
  }

  function voiceStatus(message) {
    if (statusLabel) statusLabel.textContent = message;
    if (voiceOverlay) {
      const info = voiceOverlay.querySelector('[data-voice-status]');
      if (info) info.textContent = message;
    }
  }

  function stopAtlas() {
    if (microphone) {
      microphone.getTracks().forEach(track => track.stop());
      microphone = null;
    }
    if (peer) { peer.close(); peer = null; }
    if (output) { output.pause(); output.srcObject = null; output = null; }
    if (voiceOverlay) { voiceOverlay.remove(); voiceOverlay = null; }
    if (launch) launch.textContent = 'LAUNCH ATLAS';
    voiceStatus('Atlas voice disconnected. No microphone is active.');
  }

  function voicePanel() {
    const cover = document.createElement('div');
    cover.setAttribute('role', 'dialog');
    cover.setAttribute('aria-modal', 'true');
    cover.setAttribute('aria-label', 'Atlas live voice');
    Object.assign(cover.style, {
      position: 'fixed', zIndex: '19999', inset: '0', display: 'flex',
      alignItems: 'center', justifyContent: 'center', padding: '16px',
      background: 'rgba(14,22,18,.96)'
    });
    const panel = document.createElement('div');
    Object.assign(panel.style, {
      width: 'min(520px, 96vw)', textAlign: 'center', padding: '26px',
      background: 'linear-gradient(#394a3e,#1f3028)', color: '#f1e7d0',
      border: '2px solid #c4a371', borderRadius: '6px'
    });
    const title = document.createElement('h2');
    title.textContent = 'ATLAS / LIVE VOICE';
    const info = document.createElement('p');
    info.textContent = 'Connecting securely...';
    info.setAttribute('data-voice-status', '');
    const button = document.createElement('button');
    button.textContent = 'END ATLAS SESSION';
    Object.assign(button.style, {
      padding: '12px 22px', marginTop: '14px',
      background: '#e7d8b6', color: '#283229', borderRadius: '3px'
    });
    button.addEventListener('click', stopAtlas);
    panel.append(title, info, button);
    cover.append(panel);
    document.body.append(cover);
    return cover;
  }

  async function startAtlas() {
    if (peer || voiceOverlay) { stopAtlas(); return; }
    if (!capabilities || !capabilities.atlasConfigured) return;
    if (!(await unlock())) return;
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia ||
        typeof RTCPeerConnection !== 'function') {
      voiceStatus('Live voice is unavailable in this Android WebView.');
      return;
    }
    voiceOverlay = voicePanel();
    try {
      const credentials = await jsonFetch('/api/atlas/client-secret', { method: 'POST' });
      if (!credentials.value) throw new Error('No Atlas session token received');
      if (!voiceOverlay) return;
      microphone = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
        video: false
      });
      if (!voiceOverlay) { microphone.getTracks().forEach(t => t.stop()); microphone = null; return; }
      peer = new RTCPeerConnection();
      output = document.createElement('audio');
      output.autoplay = true;
      output.playsInline = true;
      voiceOverlay.append(output);
      peer.ontrack = event => { output.srcObject = event.streams[0]; };
      microphone.getTracks().forEach(track => peer.addTrack(track, microphone));
      const events = peer.createDataChannel('oai-events');
      events.onopen = () => voiceStatus('ATLAS CONNECTED / MICROPHONE ON');
      peer.onconnectionstatechange = () => {
        if (!peer) return;
        if (peer.connectionState === 'failed' || peer.connectionState === 'disconnected') {
          stopAtlas();
        }
      };
      const offer = await peer.createOffer();
      await peer.setLocalDescription(offer);
      const answerResponse = await fetch('https://api.openai.com/v1/realtime/calls', {
        method: 'POST',
        body: offer.sdp,
        headers: {
          'Authorization': 'Bearer ' + credentials.value,
          'Content-Type': 'application/sdp'
        }
      });
      if (!answerResponse.ok) throw new Error('Atlas voice connection failed');
      await peer.setRemoteDescription({ type: 'answer', sdp: await answerResponse.text() });
      if (launch) launch.textContent = 'END ATLAS';
    } catch (err) {
      stopAtlas();
      voiceStatus('Atlas could not connect: ' + err.message);
    }
  }

  // One source of truth: controls reflect actual device telemetry, never demo state.
  function syncRealControls(data) {
    if (!capabilities?.purifierControlEnabled) return;
    const live = data?.status === 'live' && typeof data.power === 'boolean';
    const pending = data?.command?.status === 'queued' || data?.command?.status === 'dispatched';
    const preview = capabilities.purifierControlDryRun;
    const powered = live && data.power === true;
    const activeMode = powered &&
      (data.mode === 'sleep' ||
       (data.mode === 'manual' && ['Low', 'Medium', 'High'].includes(data.fan)));
    if (purifierButton) {
      purifierButton.disabled = !live || pending || controlBusy;
      // Snapshot the expected/current and requested target power when drawing the
      // button; never infer a new direction after an asynchronous cloud refresh.
      if (live) {
        purifierButton.dataset.expectedPower = String(data.power);
        purifierButton.dataset.targetPower = String(!data.power);
      } else {
        delete purifierButton.dataset.expectedPower;
        delete purifierButton.dataset.targetPower;
      }
      purifierButton.textContent = !live ? 'POWER LOCKED' : (preview ? 'PREV ' : 'TURN ') + (data.power ? 'OFF' : 'ON');
      purifierButton.setAttribute('aria-pressed', String(powered));
      purifierButton.setAttribute('aria-busy', String(pending));
      purifierButton.setAttribute('aria-label',
        !live ? 'Purifier control unavailable until unlocked and connected'
          : preview ? (data.power ? 'Preview turning Levoit OFF; no hardware command'
                                  : 'Preview turning Levoit ON; no hardware command')
          : data.power ? 'Turn real Levoit purifier OFF' : 'Turn real Levoit purifier ON');
    }
    fanButtons.forEach(button => {
      button.disabled = !activeMode || pending || controlBusy;
      button.setAttribute('aria-pressed', String(activeMode && data.mode === 'manual' &&
        data.fan === ({1:'Low',2:'Medium',3:'High'})[Number(button.dataset.fan)]));
      button.setAttribute('aria-busy', String(pending));
      button.title = !live ? 'Wait for live device status'
        : !data.power ? 'Turn the purifier ON before changing speed'
        : (preview ? 'Preview (no hardware action): fan ' : 'Set real Levoit fan speed to ') + button.dataset.fan;
    });
    if (sleepButton) {
      sleepButton.disabled = !activeMode || pending || controlBusy;
      sleepButton.setAttribute('aria-pressed', String(activeMode && data.mode === 'sleep'));
      sleepButton.setAttribute('aria-busy', String(pending));
    }
  }

  // Single-flight polling: a slow older response cannot overwrite a newer
  // command readback and revert the GE POWER/FAN/SLEEP indicators.
  async function refreshPurifier() {
    if (refreshInFlight) return refreshInFlight;
    const task = refreshPurifierOnce();
    refreshInFlight = task;
    try { return await task; } finally {
      if (refreshInFlight === task) refreshInFlight = null;
    }
  }

  async function refreshPurifierOnce() {
    if (!purifierLabel || !capabilities || !capabilities.purifierConfigured) return null;
    if (!capabilities.authorized) {
      purifierLabel.textContent = 'LIVE DATA LOCKED / TAP TO UNLOCK';
      syncRealControls(null);
      return null;
    }
    try {
      const data = await jsonFetch('/api/live/purifier');
      lastLive = data;
      syncRealControls(data);
      if (data.status !== 'live') {
        if (capabilities.purifierControlEnabled && environmentLamp) environmentLamp.textContent = 'LEVOIT / NOT LIVE';
        const unresolved = data.command?.status === 'failed' || data.command?.status === 'expired';
        purifierLabel.textContent = (data.status === 'stale'
          ? 'LEVOIT / DATA STALE — NO LIVE READING'
          : 'LEVOIT / NO LIVE READING') +
          (unresolved ? ' • LAST COMMAND NOT VERIFIED' : '');
        return data;
      }
      const parts = ['LIVE', data.power === null ? 'POWER UNKNOWN' : (data.power ? 'ON' : 'OFF')];
      if (data.pm25 !== null) parts.push('PM2.5 ' + data.pm25);
      if (data.aqi !== null) parts.push('AQI ' + data.aqi);
      if (data.filterPercent !== null) parts.push('FILTER ' + data.filterPercent + '%');
      if (data.fan) parts.push(data.fan);
      if (capabilities.purifierControlEnabled) {
        const status = data.command?.status;
        if (status === 'queued' || status === 'dispatched') parts.unshift('COMMAND PENDING');
        if (status === 'confirmed') parts.push('FRESH CLOUD MATCH • CHECK PHYSICAL DEVICE');
        if (status === 'failed' || status === 'expired') parts.unshift(capabilities.purifierControlDryRun ? 'PREVIEW ONLY — NO DEVICE ACTION' : 'COMMAND NOT CONFIRMED');
         if (fanCaption) fanCaption.textContent = capabilities.purifierControlDryRun
          ? 'PREVIEW ONLY • NO HARDWARE COMMANDS' : 'LIVE CONTROL • CLOUD READBACK';
        if (environmentLamp) environmentLamp.textContent = capabilities.purifierControlDryRun
          ? 'LEVOIT / PREVIEW' : 'LEVOIT / LIVE';
      }
      purifierLabel.textContent = parts.join(' • ');
      purifierLabel.title = 'Device data received ' + new Date(data.observedAt).toLocaleString() +
        (capabilities.purifierControlDryRun ? '. Command preview only; no physical control.' :
         capabilities.purifierControlEnabled ? '. Private two-way controls enabled.' :
         '. Power/fan controls are demo only.');
      if (purifierButton) purifierButton.title = capabilities.purifierControlDryRun
        ? 'PREVIEW ONLY — never changes the actual purifier'
        : capabilities.purifierControlEnabled
        ? 'Real purifier ON/OFF — requires private wall unlock and fresh state'
        : 'Demo control only — does not operate the physical Levoit';
      return data;
    } catch {
      lastLive = null;
      syncRealControls(null);
      if (capabilities.purifierControlEnabled && environmentLamp) environmentLamp.textContent = 'LEVOIT / UNAVAILABLE';
      purifierLabel.textContent = 'LEVOIT / LIVE DATA UNAVAILABLE';
      return null;
    }
  }

  async function commandPurifier(intent) {
    if (controlBusy) return;
    controlBusy = true;
    try {
      // An unlock action never doubles as a physical command. Require a second,
      // explicit button press even if the user just entered the wall passphrase.
      if (!capabilities?.authorized) {
        if (await unlock() && purifierLabel) {
          purifierLabel.textContent = 'LEVOIT / UNLOCKED — PRESS CONTROL AGAIN';
        }
        return;
      }
      const data = await refreshPurifier();
      if (!data || data.status !== 'live' || typeof data.power !== 'boolean') {
        purifierLabel.textContent = 'LEVOIT / NO FRESH READING — CONTROL BLOCKED';
        return;
      }
      if (data.command?.status === 'queued' || data.command?.status === 'dispatched') {
        purifierLabel.textContent = 'LEVOIT / PRIOR COMMAND STILL PENDING';
        return;
      }
      // Power intent was captured synchronously at click time from the button
      // that the user actually saw. Abort if the refreshed state now differs.
      if (intent.kind === 'power' &&
          (typeof intent.expectedPower !== 'boolean'
           || typeof intent.power !== 'boolean'
           || intent.power === intent.expectedPower
           || data.power !== intent.expectedPower)) {
        purifierLabel.textContent = 'LEVOIT / POWER STATE CHANGED — NO COMMAND SENT';
        return;
      }
      const payload = intent;
      if (payload.kind === 'power' && payload.power === false
          && !capabilities.purifierControlDryRun
          && !window.confirm('Turn the REAL Levoit Core 200S OFF?')) return;
      if (payload.kind !== 'power' &&
          (data.power !== true || !['manual', 'sleep'].includes(data.mode))) {
        purifierLabel.textContent = 'LEVOIT / FAN STATUS NOT READY — COMMAND BLOCKED';
        return;
      }
      const accepted = await jsonFetch('/api/live/purifier/command', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      lastLive = { ...data, command: { id: accepted.id, status: 'queued' } };
      purifierLabel.textContent = (capabilities.purifierControlDryRun ? 'PREVIEW / ' : 'LEVOIT / ') +
        (payload.kind === 'power' ? (payload.power ? 'TURNING ON' : 'TURNING OFF')
          : payload.kind === 'speed' ? 'SETTING FAN ' + payload.speed : 'SETTING SLEEP') +
        ' — COMMAND PENDING';
    } catch (err) {
      purifierLabel.textContent = 'LEVOIT / CONTROL NOT ACCEPTED: ' + err.message;
    } finally {
      controlBusy = false;
      syncRealControls(lastLive);
    }
  }

  function installRealControls() {
    if (!capabilities.purifierControlEnabled) return;
    window.shadyLakePurifierLive = true;
    // Target capture listeners run before the legacy demo handlers. No demo mutation.
    const intercept = (element, intent) => element?.addEventListener('click', event => {
      event.preventDefault();
      event.stopImmediatePropagation();
      commandPurifier(typeof intent === 'function' ? intent() : intent);
    }, true);
    // Capture the displayed ON/OFF action at the click event, before any await.
    // Never turn a new cloud reading into a surprise toggle.
    const powerIntent = () => {
      const expected = purifierButton?.dataset.expectedPower;
      const target = purifierButton?.dataset.targetPower;
      return {
        kind: 'power',
        expectedPower: expected === 'true' ? true : expected === 'false' ? false : null,
        power: target === 'true' ? true : target === 'false' ? false : null
      };
    };
    intercept(purifierButton, powerIntent);
    fanButtons.forEach(button => intercept(button,
      { kind: 'speed', speed: Number(button.dataset.fan) }));
    if (fanButtons.length) {
      const sleep = document.createElement('button');
      sleep.className = 'chip';
      sleepButton = sleep;
      sleep.textContent = 'S';
      sleep.title = 'Set the real purifier to Sleep mode';
      sleep.setAttribute('aria-label', 'Sleep mode');
      fanButtons[fanButtons.length - 1].parentNode.append(sleep);
      intercept(sleep, { kind: 'sleep' });
      syncRealControls(null);
    }
    if (fanCaption) fanCaption.textContent = capabilities.purifierControlDryRun
      ? 'PREVIEW ONLY • NO HARDWARE COMMANDS' : 'REAL CONTROL • PRIVATE ACCESS';
    syncRealControls(null);
    if (environmentLamp) environmentLamp.textContent = capabilities.purifierControlDryRun
      ? 'LEVOIT / PREVIEW' : 'LEVOIT / PRIVATE';
    if (footerNotice) footerNotice.textContent = capabilities.purifierControlDryRun
      ? 'PURIFIER PREVIEW ONLY • NO DEVICE COMMANDS' : 'LEVOIT REAL CONTROL • OTHER CONTROLS DEMO';
  }

  function resumePurifierPolling() {
    if (!capabilities?.purifierConfigured || document.hidden) return;
    syncRealControls(null);
    const pendingRefresh = refreshInFlight;
    // A response started before suspension may describe the old device state.
    // Refresh again once it settles, without allowing overlapping reads.
    if (pendingRefresh) {
      void pendingRefresh.finally(() => {
        if (!document.hidden) void refreshPurifier();
      });
    } else {
      void refreshPurifier();
    }
    if (polling === null) {
      polling = setInterval(() => { if (!document.hidden) void refreshPurifier(); },
        capabilities.purifierControlEnabled ? 2000 : 30000);
    }
  }

  async function init() {
    if (!launch || !purifierLabel) return;
    try { capabilities = await jsonFetch('/api/live/status'); } catch { return; }
    if (capabilities.atlasConfigured) {
      launch.addEventListener('click', event => {
        event.preventDefault();
        startAtlas();
      });
      voiceStatus('Private Atlas voice is available. Tap LAUNCH ATLAS to connect.');
    }
    if (capabilities.purifierConfigured) {
      installRealControls();
      purifierLabel.title = 'Tap to unlock live purifier readings';
      purifierLabel.style.cursor = 'pointer';
      purifierLabel.addEventListener('click', async () => {
        if (await unlock()) await refreshPurifier();
      });
      if (purifierButton) purifierButton.addEventListener('click', () => {
        setTimeout(refreshPurifier, 0);
      });
      resumePurifierPolling();
    } else {
      purifierLabel.textContent = savedPurifierText;
    }
  }

  window.addEventListener('pagehide', () => {
    if (polling !== null) clearInterval(polling);
    polling = null;
    stopAtlas();
  });
  window.addEventListener('pageshow', event => {
    if (event.persisted) resumePurifierPolling();
  });
  document.addEventListener('visibilitychange', resumePurifierPolling);
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
