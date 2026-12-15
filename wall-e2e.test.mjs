// Integration test: actual wall-live.js browser handlers -> real loopback HTTP
// router -> simulated VeSync bridge -> telemetry -> actual GE button indicators.
// NO VeSync credentials, physical hardware, Railway, or production endpoints.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';
import { setTimeout as delay } from 'node:timers/promises';
import { createLiveRoute } from './live-services.mjs';

const source = await readFile(new URL('./wall-live.js', import.meta.url), 'utf8');
const env = {
  WALL_ACCESS_PASS: 'loopback-test-passphrase-not-a-secret',
  WALL_SESSION_KEY: 'test-session-key-safe-32-characters-abcdef',
  PURIFIER_BRIDGE_TOKEN: 'test-bridge-token-safe-32-characters-abcdef',
  PURIFIER_CONTROL_ENABLED: 'true',
  PURIFIER_CONTROL_DRY_RUN: 'false'
};

class Element {
  constructor() {
    this.dataset = {};
    this.attributes = {};
    this.listeners = {};
    this.textContent = '';
    this.disabled = false;
    this.style = {};
    this.parentNode = { append() {} };
  }
  addEventListener(name, callback, capture = false) {
    (this.listeners[name] ||= []).push({ callback, capture });
  }
  setAttribute(name, value) { this.attributes[name] = value; }
  closest() { return { querySelector() { return new Element(); } }; }
  click() {
    let stopped = false;
    const event = {
      preventDefault() {},
      stopImmediatePropagation() { stopped = true; }
    };
    const listeners = [...(this.listeners.click || [])]
      .sort((a, b) => Number(b.capture) - Number(a.capture));
    for (const listener of listeners) {
      listener.callback(event);
      if (stopped) break;
    }
  }
}

const state = (power, fan = null, mode = null) => ({
  power, fan, mode, filterPercent: 73, aqi: null, pm25: null
});

async function until(predicate, description) {
  const deadline = Date.now() + 4000;
  while (Date.now() < deadline) {
    if (await predicate()) return;
    await delay(20);
  }
  throw new Error('Timed out waiting for ' + description);
}

test('real GE buttons round-trip ON, speed 1/2/3, Sleep, OFF, and ON with live readback', {timeout:30000}, async () => {
  const route = createLiveRoute({env});
  const server = createServer((req, res) => route(req, res,
    new URL(req.url, 'http://localhost').pathname));
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const base = 'http://127.0.0.1:' + server.address().port;
  const token = env.PURIFIER_BRIDGE_TOKEN;
  const bearer = { Authorization: 'Bearer ' + token };
  const read = async (path, options = {}) => {
    const res = await fetch(base + path, options);
    const payload = await res.json();
    return {res, payload};
  };
  let interval = null, wallCookie = '';
  const control = new Element();
  const label = new Element();
  const fans = [1, 2, 3].map(n => { const b = new Element(); b.dataset.fan = String(n); return b; });
  let sleep = null;
  const elements = new Map([
    ['purifier', control], ['purifier-label', label],
    ['launch-atlas', new Element()], ['voice-label', new Element()]
  ]);
  const document = {
    readyState: 'complete',
    hidden: false,
    addEventListener() {},
    getElementById(id) { return elements.get(id) || null; },
    querySelectorAll(query) { return query === '[data-fan]' ? fans : []; },
    querySelector() { return new Element(); },
    createElement(tag) {
      const el = new Element();
      if (tag === 'button') sleep = el;
      return el;
    }
  };
  const browserFetch = (path, options = {}) => {
    const headers = { ...(options.headers || {}), Cookie: wallCookie };
    return fetch(base + path, { ...options, headers });
  };
  const bridgePost = async (path, body) => {
    const {res, payload} = await read(path, {
      method:'POST', headers:{ ...bearer, 'Content-Type':'application/json' },
      body:JSON.stringify(body)
    });
    assert.equal(res.status, 200, JSON.stringify(payload));
    return payload;
  };
  const bridgeGet = async () => {
    const {res, payload} = await read('/api/bridge/purifier/command', {headers:bearer});
    assert.equal(res.status, 200);
    return payload;
  };
  const refresh = async () => {
    interval();
    await until(() => !control.disabled || control.textContent === 'POWER LOCKED',
      'wall poll completion');
    await delay(30);
  };
  const assertIndicators = (power, fan, mode) => {
    assert.equal(control.textContent, power ? 'TURN OFF' : 'TURN ON');
    assert.equal(control.disabled, false);
    assert.equal(control.attributes['aria-pressed'], String(power));
    for (const [i, button] of fans.entries()) {
      assert.equal(button.attributes['aria-pressed'], String(power && mode === 'manual' &&
        fan === ['Low','Medium','High'][i]));
      assert.equal(button.disabled, !power);
    }
    assert.equal(sleep.attributes['aria-pressed'], String(power && mode === 'sleep'));
    assert.equal(sleep.disabled, !power);
    assert.match(label.textContent, power ? /LIVE.*ON/ : /LIVE.*OFF/);
  };
  const transition = async (button, expected, newReading) => {
    assert.equal(button.disabled, false, 'button must be actionable');
    button.click();
    let command;
    await until(async () => {
      const next = await bridgeGet();
      if (next.status === 'command') {
        command = next;
        return true;
      }
      return false;
    }, 'bridge dispatch of ' + expected.kind);
    for (const [key, value] of Object.entries(expected)) {
      assert.equal(command[key], value, 'actual bridge command field ' + key);
    }
    // The test's fake physical device executes once. No real device calls.
    await bridgePost('/api/bridge/purifier', newReading);
    await bridgePost('/api/bridge/purifier/ack', {id:command.id, ok:true});
    await until(async () => {
      const {payload} = await read('/api/live/purifier', {headers:{Cookie:wallCookie}});
      return payload.status === 'live' && payload.command?.status === 'confirmed' &&
        payload.power === newReading.power && payload.fan === newReading.fan;
    }, 'confirmed fresh telemetry');
    await refresh();
  };
  try {
    const login = await read('/api/wall/login', {
      method:'POST', headers:{'Content-Type':'application/json'},
      body:JSON.stringify({passphrase:env.WALL_ACCESS_PASS})
    });
    assert.equal(login.res.status, 200);
    wallCookie = login.res.headers.get('set-cookie').split(';')[0];
    await bridgePost('/api/bridge/purifier', state(true, 'Low', 'manual'));
    assert.equal((await bridgeGet()).status, 'idle');
    runInNewContext(source, {
      document, window:{addEventListener(){}, confirm:()=>true},
      fetch:browserFetch, setInterval(callback){interval=callback;return 1;},
      clearInterval(){}, setTimeout(){}, clearTimeout(){},
      console, Date
    });
    await until(() => control.textContent === 'TURN OFF' && !!sleep && !!interval,
      'initial private GE panel render');
    assertIndicators(true, 'Low', 'manual');

    await transition(fans[2], {kind:'speed',speed:3}, state(true, 'High', 'manual'));
    assertIndicators(true, 'High', 'manual');
    await transition(fans[1], {kind:'speed',speed:2}, state(true, 'Medium', 'manual'));
    assertIndicators(true, 'Medium', 'manual');
    await transition(sleep, {kind:'sleep'}, state(true, 'Sleep', 'sleep'));
    assertIndicators(true, 'Sleep', 'sleep');
    await transition(fans[0], {kind:'speed',speed:1}, state(true, 'Low', 'manual'));
    assertIndicators(true, 'Low', 'manual');

    // Exact critical failure: OFF clears both inactive fields.
    await transition(control, {kind:'power',power:false,expectedPower:true},
      state(false, null, null));
    assertIndicators(false, null, null);
    await transition(control, {kind:'power',power:true,expectedPower:false},
      state(true, 'Low', 'manual'));
    assertIndicators(true, 'Low', 'manual');

    await transition(fans[2], {kind:'speed',speed:3}, state(true, 'High', 'manual'));
    assertIndicators(true, 'High', 'manual');

    // A cloud failure must remove all selected buttons, not show cached High.
    await bridgePost('/api/bridge/purifier', state(null, null, null));
    await refresh();
    assert.equal(control.textContent, 'POWER LOCKED');
    assert.equal(control.disabled, true);
    assert.equal(control.attributes['aria-pressed'], 'false');
    assert.ok(fans.every(button => button.disabled &&
      button.attributes['aria-pressed'] === 'false'));
    assert.equal(sleep.attributes['aria-pressed'], 'false');

    // Restored valid fresh data must unlock and select the correct fan again.
    await bridgePost('/api/bridge/purifier', state(true, 'High', 'manual'));
    await refresh();
    assertIndicators(true, 'High', 'manual');
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
});
