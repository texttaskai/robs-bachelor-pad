// Dependency-free release checks. Run: node --test test.mjs
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { spawn } from 'node:child_process';
import vm from 'node:vm';

const root = dirname(fileURLToPath(import.meta.url));
const html = readFileSync(join(root, 'index.html'), 'utf8');
const scriptMatch = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)];
const script = scriptMatch[0]?.[1] || '';

function dashboard(sharedStorage = new Map()) {
  const ids = [...html.matchAll(/\bid="([^"]+)"/g)].map(m => m[1]);
  const elements = new Map();
  const timers = [];
  const spoken = [];
  const capturedMicRequests = [];
  const stoppedMicTracks = [];
  const blobUrls = [];
  const document = { activeElement: { tagName: 'BODY' }, handlers: {} };
  function make(id, dataset = {}, label = '') {
    const listeners = {};
    const attributes = {};
    const classes = new Set();
    return {
      id, dataset, label, listeners, attributes, style: { setProperty(name, value) { this[name] = value; } },
      textContent: '', value: '', hidden: id === 'exterior' || id === 'overlay',
      classList: { add: n => classes.add(n), remove: n => classes.delete(n), contains: n => classes.has(n) },
      addEventListener(event, fn) { (listeners[event] ??= []).push(fn); },
      dispatch(event, payload = {}) { for (const fn of listeners[event] || []) fn(payload); },
      setAttribute(name, value) { attributes[name] = String(value); },
      getAttribute(name) { return attributes[name]; },
      querySelector() { return { textContent: label }; },
      focus() { document.activeElement = this; },
      removeAttribute(name) { delete this[name]; },
      pause() { this.paused = true; },
      play() { this.played = true; return Promise.resolve(); },
      getBoundingClientRect() { return { left: 0, top: 0, width: 80, height: 80 }; },
      setPointerCapture(pointerId) { this.capture = pointerId; },
      hasPointerCapture(pointerId) { return this.capture === pointerId; },
      releasePointerCapture() { this.capture = undefined; }
    };
  }
  for (const id of ids) elements.set(id, make(id));
  const groups = {
    '[data-scene]': ['morning', 'lounge', 'movie', 'date'].map(x => make('scene-' + x, { scene: x }, x)),
    '[data-outscene]': ['sunset', 'porch', 'off'].map(x => make('outscene-' + x, { outscene: x }, x)),
    '[data-fan]': [1, 2, 3].map(x => make('fan-' + x, { fan: String(x) })),
    '[data-tank]': ['fresh','gray','black'].map(name => elements.get('tank-'+name)),
    '[data-rotary]': [elements.get('interior-dial'), elements.get('exterior-dial')]
  };
  for(const name of ['fresh','gray','black']) elements.get('tank-'+name).dataset.tank=name;
  groups['[data-rotary]'][0].dataset.rotary = 'inside';
  groups['[data-rotary]'][1].dataset.rotary = 'outside';
  document.getElementById = id => elements.get(id) || null;
  document.querySelectorAll = selector => groups[selector] || [];
  document.addEventListener = (event, fn) => { (document.handlers[event] ??= []).push(fn); };
  const localStorage = {
    getItem: key => sharedStorage.get(key) ?? null,
    setItem: (key, value) => sharedStorage.set(key, String(value))
  };
  const vmGlobal = {
    document, localStorage, Date,
    window: {
      addEventListener() {},
      speechSynthesis: {
        cancel() {},
        speak(utterance) { spoken.push(utterance.text); if (utterance.onstart) utterance.onstart(); }
      }
    },
    navigator: { mediaDevices: { async getUserMedia(config) {
      capturedMicRequests.push(config);
      return { getTracks() { return [{ stop() { stoppedMicTracks.push(true); } }]; } };
    } } },
    MediaRecorder: class {
      constructor(stream) { this.stream = stream; this.state = 'inactive'; this.mimeType = 'audio/webm'; }
      start() { this.state = 'recording'; }
      stop() {
        this.state = 'inactive';
        if (this.ondataavailable) this.ondataavailable({ data: new Blob(['audio'], { type: 'audio/webm' }) });
        if (this.onstop) this.onstop();
      }
    },
    Blob,
    URL: {
      createObjectURL(blob) { assert.ok(blob.size > 0); blobUrls.push('blob:test-recording'); return 'blob:test-recording'; },
      revokeObjectURL(url) { blobUrls.push('revoked:' + url); }
    },
    SpeechSynthesisUtterance: class { constructor(text) { this.text = text; } },
    setTimeout: fn => { timers.push(fn); return timers.length; },
    clearTimeout: n => { if (timers[n - 1]) timers[n - 1] = null; },
    setInterval: () => 1
  };
  vm.runInNewContext(script, vmGlobal, { timeout: 1500 });
  return { elements, groups, timers, sharedStorage, document, spoken, capturedMicRequests, stoppedMicTracks, blobUrls, vmGlobal };
}

test('approved faceplate structure and a single valid inline script', () => {
  assert.equal(scriptMatch.length, 1);
  new vm.Script(script);
  const ids = [...html.matchAll(/\bid="([^"]+)"/g)].map(m => m[1]);
  assert.equal(new Set(ids).size, ids.length, 'unique element IDs');
  for (const expected of ['interior', 'exterior', 'doorbell-indoor', 'door-glass', 'hand-hour', 'hand-minute', 'interior-dial', 'exterior-dial']) {
    assert.ok(ids.includes(expected), 'missing ' + expected);
  }
  assert.match(html, /GE STEREO EDITION 0\.9\.1/);
  assert.match(html, /SIMULATION ONLY/);
  const approvedExternalScripts = [...html.matchAll(/<script[^>]+src="([^"]+)"/g)].map(m => m[1]);
  assert.deepEqual(approvedExternalScripts, ['/wall-live.js'], 'only the approved same-origin integration script may load');
});

test('mechanically interlocked interior and exterior scene keys', () => {
  const d = dashboard();
  const press = (selector, value) => d.groups[selector].find(x => Object.values(x.dataset).includes(value)).dispatch('click');
  const selected = selector => d.groups[selector].filter(x => x.getAttribute('aria-pressed') === 'true');
  assert.equal(selected('[data-scene]').length, 1);
  press('[data-scene]', 'movie');
  assert.equal(selected('[data-scene]').length, 1);
  assert.equal(selected('[data-scene]')[0].dataset.scene, 'movie');
  assert.equal(d.elements.get('interior-value').textContent, '16%');
  press('[data-scene]', 'morning');
  assert.equal(selected('[data-scene]')[0].dataset.scene, 'morning');
  assert.equal(d.elements.get('interior-value').textContent, '90%');
  press('[data-scene]', 'date');
  assert.equal(selected('[data-scene]').length, 1, 'Date Night replaces the prior physical key');
  assert.equal(selected('[data-scene]')[0].dataset.scene, 'date');
  assert.equal(d.elements.get('interior-value').textContent, '32%');
  assert.equal(d.elements.get('scene-status').textContent, 'DATE NIGHT');
  press('[data-scene]', 'lounge');
  assert.equal(selected('[data-scene]').length, 1, 'previous Date Night key springs up');
  assert.equal(selected('[data-scene]')[0].dataset.scene, 'lounge');
  press('[data-outscene]', 'off');
  assert.equal(selected('[data-outscene]').length, 1);
  assert.equal(selected('[data-outscene]')[0].dataset.outscene, 'off');
  assert.equal(d.elements.get('exterior-value').textContent, '0%');
});

test('live purifier state cannot be overwritten or toggled by the old demo renderer', () => {
  const d = dashboard();
  d.vmGlobal.window.shadyLakePurifierLive = true;
  d.elements.get('purifier-label').textContent = 'LIVE • ON • High';
  d.elements.get('purifier').setAttribute('aria-pressed', 'true');
  d.groups['[data-scene]'].find(x => x.dataset.scene === 'movie').dispatch('click');
  assert.equal(d.elements.get('purifier-label').textContent, 'LIVE • ON • High');
  assert.equal(d.elements.get('purifier').getAttribute('aria-pressed'), 'true');
  d.elements.get('purifier').dispatch('click');
  d.groups['[data-fan]'][2].dispatch('click');
  assert.equal(d.elements.get('purifier-label').textContent, 'LIVE • ON • High');
  assert.doesNotMatch(d.elements.get('event').textContent, /Levoit simulated|Simulated fan/i);
});

test('Date Night key remains selected on browser refresh', () => {
  const store = new Map();
  const d = dashboard(store);
  d.groups['[data-scene]'].find(x => x.dataset.scene === 'date').dispatch('click');
  const reloaded = dashboard(store);
  assert.equal(reloaded.elements.get('scene-status').textContent, 'DATE NIGHT');
  assert.equal(reloaded.elements.get('interior-value').textContent, '32%');
  assert.equal(reloaded.groups['[data-scene]'].filter(x => x.getAttribute('aria-pressed') === 'true').length, 1);
  assert.equal(reloaded.groups['[data-scene]'].find(x => x.dataset.scene === 'date').getAttribute('aria-pressed'), 'true');
});

test('rotary knobs update values, preserve state and isolate arrow keys', () => {
  const store = new Map();
  const d = dashboard(store);
  const dial = d.elements.get('interior-dial');
  let prevented = false, stopped = false;
  dial.dispatch('keydown', { key: 'ArrowRight', shiftKey: false,
    preventDefault() { prevented = true; }, stopPropagation() { stopped = true; } });
  assert.equal(d.elements.get('interior-value').textContent, '70%');
  assert.equal(dial.getAttribute('aria-valuenow'), '70');
  assert.ok(prevented && stopped);
  dial.dispatch('keydown', { key: 'End', shiftKey: false, preventDefault() {}, stopPropagation() {} });
  assert.equal(d.elements.get('interior-value').textContent, '100%');
  const reload = dashboard(store);
  assert.equal(reload.elements.get('interior-value').textContent, '100%');
});

test('wall-tablet landscape has a fixed viewport and retains both panels', () => {
  assert.match(html, /GE Stereo 0\.9\.1/);
  assert.match(html, /overflow:hidden;overscroll-behavior:none/);
  assert.match(html, /height:calc\(100dvh - 10px\)/);
  assert.match(html, /\.screen\[hidden\]\{display:none\}/);
  assert.match(html, /\.tank-row\{display:grid/);
  for (const id of ['launch-atlas','tank-fresh','tank-gray','tank-black','lounge-slide-out','lounge-slide-in','doorbell-indoor','speak-test','mic-record']) {
    assert.ok(html.includes('id="'+id+'"'));
  }
});

test('Atlas launcher is a user-tapped external ChatGPT link, not a public API key', () => {
  assert.match(html, /id="launch-atlas"/);
  assert.match(html, /id="launch-atlas"[^>]+href="https:\/\/chatgpt\.com\/"/);
  assert.match(html, /target="_blank" rel="noopener noreferrer"/);
  assert.match(html, /private Atlas API is not connected yet/i);
  assert.doesNotMatch(html, /sk-[a-z0-9]{20,}/i, 'no key embedded in dashboard');
});

test('tank levels begin unknown, accept manual estimates, clear and persist separately', () => {
  const store=new Map();
  const d=dashboard(store);
  for(const t of ['fresh','gray','black']){
    assert.equal(d.elements.get('tank-'+t+'-value').textContent,'NO READING');
    assert.equal(d.elements.get('tank-'+t+'-meter').getAttribute('aria-valuenow'),undefined);
  }
  d.elements.get('tank-fresh').value='75';
  d.elements.get('tank-fresh').dispatch('input');
  d.elements.get('tank-gray').value='25';
  d.elements.get('tank-gray').dispatch('input');
  assert.equal(d.elements.get('tank-fresh-value').textContent,'MANUAL 75%');
  assert.equal(d.elements.get('tank-fresh-fill').style.width,'75%');
  assert.equal(d.elements.get('tank-gray-meter').getAttribute('aria-valuenow'),'25');
  assert.equal(d.elements.get('tank-black-value').textContent,'NO READING');
  assert.match(store.get('shady-lake-systems-v1'),/"fresh":75/);
  const reloaded=dashboard(store);
  assert.equal(reloaded.elements.get('tank-fresh-value').textContent,'MANUAL 75%');
  assert.equal(reloaded.elements.get('tank-black-value').textContent,'NO READING');
  reloaded.elements.get('tank-reset').dispatch('click');
  assert.equal(reloaded.elements.get('tank-fresh-value').textContent,'NO READING');
  assert.equal(reloaded.elements.get('tank-gray-value').textContent,'NO READING');
});

test('lounge slide buttons only toggle the local demo, never control a motor', () => {
  const store=new Map();
  const d=dashboard(store);
  assert.match(d.elements.get('lounge-slide-status').textContent,/DEMO POSITION: IN/);
  assert.match(html,/NO MOTOR CONNECTED/);
  d.elements.get('lounge-slide-out').dispatch('click');
  assert.match(d.elements.get('lounge-slide-status').textContent,/DEMO POSITION: OUT/);
  assert.match(d.elements.get('lounge-slide-status').textContent,/Actual slide position unknown/);
  assert.equal(d.elements.get('lounge-slide-fill').style.width,'100%');
  assert.equal(d.elements.get('lounge-slide-out').getAttribute('aria-pressed'),'true');
  const reloaded=dashboard(store);
  assert.match(reloaded.elements.get('lounge-slide-status').textContent,/DEMO POSITION: OUT/);
  reloaded.elements.get('lounge-slide-in').dispatch('click');
  assert.equal(reloaded.elements.get('lounge-slide-fill').style.width,'0%');
  assert.equal(reloaded.elements.get('lounge-slide-in').getAttribute('aria-pressed'),'true');
});

test('speaker test speaks on local output and arrival requests spoken greeting', () => {
  const d = dashboard();
  d.elements.get('speak-test').dispatch('click');
  assert.equal(d.spoken.length, 1);
  assert.match(d.spoken[0], /Shady Lake speaker check/);
  assert.match(d.elements.get('voice-label').textContent, /SPEAKING/);
  d.elements.get('arrival').dispatch('click');
  assert.equal(d.spoken.length, 2);
  assert.match(d.spoken[1], /Welcome home to Shady Lake/);
  assert.equal(d.elements.get('overlay').hidden, false);
});

test('microphone is opt-in, records only after tap, stops and replays locally', async () => {
  const d = dashboard();
  assert.equal(d.capturedMicRequests.length, 0, 'page load must not activate mic');
  assert.equal(d.elements.get('mic-play').disabled, undefined, 'mock starts from HTML default');
  d.elements.get('mic-record').dispatch('click');
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(d.capturedMicRequests.length, 1);
  assert.equal(d.capturedMicRequests[0].video, false);
  assert.match(d.elements.get('mic-status').textContent, /Recording for up to 5 seconds/);
  d.elements.get('mic-record').dispatch('click');
  assert.equal(d.stoppedMicTracks.length, 1, 'microphone must release input on stop');
  assert.equal(d.elements.get('mic-play').disabled, false);
  assert.equal(d.elements.get('mic-audio').src, 'blob:test-recording');
  d.elements.get('mic-play').dispatch('click');
  assert.equal(d.elements.get('mic-audio').played, true, 'local playback requested');
  assert.equal(d.blobUrls.length, 1, 'only local blob created');
});

test('interior doorbell rings and returns to offline after timer', () => {
  const d = dashboard();
  d.elements.get('doorbell-indoor').dispatch('click');
  assert.equal(d.elements.get('door-monitor-status').textContent, 'RINGING · DEMO');
  assert.equal(d.elements.get('door-monitor-title').textContent, 'VISITOR AT DOOR');
  assert.equal(d.elements.get('door-glass').classList.contains('is-ringing'), true);
  for (const timer of d.timers) if (timer) timer();
  assert.equal(d.elements.get('door-monitor-status').textContent, 'CAMERA OFFLINE');
  assert.equal(d.elements.get('door-glass').classList.contains('is-ringing'), false);
});

test('local server serves only approved page with locked-down headers', async () => {
  const child = spawn(process.execPath, ['server.mjs'], {
    cwd: root, env: { ...process.env, HOST: '127.0.0.1', PORT: '0' },
    stdio: ['ignore', 'pipe', 'pipe']
  });
  let stderr = '';
  child.stderr.on('data', chunk => { stderr += chunk; });
  try {
    const port = await new Promise((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error('server start timeout: ' + stderr)), 10000);
      let output = '';
      child.stdout.on('data', chunk => {
        output += chunk;
        const match = output.match(/http:\/\/127\.0\.0\.1:(\d+)/);
        if (match) { clearTimeout(timeout); resolve(Number(match[1])); }
      });
      child.on('error', err => { clearTimeout(timeout); reject(err); });
      child.on('exit', code => { clearTimeout(timeout); reject(new Error('server exited ' + code + ': ' + stderr)); });
    });
    const base = 'http://127.0.0.1:' + port;
    const response = await fetch(base + '/');
    assert.equal(response.status, 200);
    assert.match(await response.text(), /SHADY/);
    assert.match(response.headers.get('content-security-policy'), /script-src 'self' 'sha256-[^']+'/);
    assert.match(response.headers.get('content-security-policy'), /connect-src 'self' https:\/\/api\.openai\.com/);
    assert.match(response.headers.get('content-security-policy'), /media-src 'self' blob:/);
    assert.match(response.headers.get('permissions-policy'), /microphone=\(self\)/);
    assert.match(response.headers.get('permissions-policy'), /camera=\(\)/);
    assert.equal(response.headers.get('x-frame-options'), 'DENY');
    assert.equal(response.headers.get('cache-control'), 'no-store, max-age=0');
    assert.equal((await fetch(base + '/', { method: 'HEAD' })).status, 200);
    const health = await fetch(base + '/healthz');
    assert.equal(health.status, 200);
    assert.equal((await health.json()).status, 'ok');
    assert.equal((await fetch(base + '/?test=1')).status, 200);
    assert.equal((await fetch(base + '/secrets')).status, 404);
    const liveScript = await fetch(base + '/wall-live.js');
    assert.equal(liveScript.status, 200);
    assert.match(await liveScript.text(), /ATLAS \/ LIVE VOICE/);
    assert.match(liveScript.headers.get('content-type'), /javascript/);
    const capabilities = await (await fetch(base + '/api/live/status')).json();
    assert.equal(capabilities.atlasConfigured, false);
    assert.equal(capabilities.purifierConfigured, false);
    assert.equal((await fetch(base + '/api/live/purifier')).status, 401);
    assert.equal((await fetch(base + '/api/bridge/purifier', {method:'POST'})).status, 503);
    assert.equal((await fetch(base + '/', { method: 'POST' })).status, 405);
  } finally {
    child.kill('SIGTERM');
  }
});
