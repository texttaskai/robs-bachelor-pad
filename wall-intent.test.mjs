import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';
import { setImmediate } from 'node:timers/promises';

// Exercises the actual browser handler in a minimal DOM, with fake HTTPS/API
// responses. Never contacts VeSync, Chrome, Railway, or physical hardware.
const source = await readFile(new URL('./wall-live.js', import.meta.url), 'utf8');

class Node {
  constructor() {
    this.dataset = {};
    this.listeners = {};
    this.attributes = {};
    this.textContent = '';
    this.disabled = false;
    this.style = {};
    this.parentNode = { append() {} };
  }
  addEventListener(name, callback) {
    (this.listeners[name] ||= []).push(callback);
  }
  setAttribute(name, value) { this.attributes[name] = value; }
  closest() { return { querySelector() { return new Node(); } }; }
  async dispatch(name) {
    const event = { preventDefault() {}, stopImmediatePropagation() {} };
    for (const callback of this.listeners[name] || []) callback(event);
    // The real handler intentionally starts an async function without awaiting it.
    for (let n = 0; n < 6; n++) await setImmediate();
  }
}

async function openDashboard(initial, next, preview = true) {
  const purifier = new Node();
  const label = new Node();
  const fan = Array.from({ length: 3 }, (_, i) => {
    const button = new Node();
    button.dataset.fan = String(i + 1);
    return button;
  });
  const elements = new Map([
    ['voice-label', new Node()],
    ['launch-atlas', new Node()],
    ['purifier-label', label],
    ['purifier', purifier],
  ]);
  const calls = [];
  let reads = 0;
  let pollHandler = null;
  const lifecycle = {};
  let sleepButton = null;
  const readings = [initial, ...(Array.isArray(next) ? next : [next])];
  const document = {
    readyState: 'complete',
    addEventListener(name, callback) { lifecycle[name] = callback; },
    getElementById: id => elements.get(id) || null,
    querySelectorAll: q => q === '[data-fan]' ? fan : [],
    querySelector: () => new Node(),
    createElement: type => {
      const button = new Node();
      if (type === 'button') sleepButton = button;
      return button;
    },
  };
  const response = value => ({ ok: true, status: 200, json: async () => value });
  const asLive = input => {
    const detail = typeof input === 'boolean' ? { power: input } : input;
    const power = detail.power;
    return {
      status: detail.status || 'live', power,
      pm25: null, aqi: null,
      fan: Object.hasOwn(detail, 'fan') ? detail.fan : (power ? 'Low' : null),
      mode: Object.hasOwn(detail, 'mode') ? detail.mode : (power ? 'manual' : null),
      filterPercent: 73, observedAt: '2026-12-14T21:00:00Z',
      ...(detail.command ? {command: detail.command} : {})
    };
  };
  const fetch = async (path, options = {}) => {
    if (path === '/api/live/status') return response({
      authorized: true, purifierConfigured: true, purifierControlEnabled: true,
      purifierControlDryRun: preview, atlasConfigured: false
    });
    if (path === '/api/live/purifier') {
      const item = readings[Math.min(reads++, readings.length - 1)];
      return response(asLive(item));
    }
    if (path === '/api/live/purifier/command') {
      calls.push(JSON.parse(options.body));
      return response({ id: 'queued-command', status: 'queued' });
    }
    throw new Error('Unexpected network path: ' + path);
  };
  const window = { addEventListener(name, callback) { lifecycle[name] = callback; }, confirm: () => true };
  runInNewContext(source, {
    window, document, fetch, setInterval(handler) { pollHandler = handler; return 1; },
    clearInterval() { pollHandler = null; }, setTimeout() {}, navigator: {}, Date, console,
  });
  for (let n = 0; n < 6; n++) await setImmediate();
  assert.equal(purifier.disabled, false);
  const poll = async () => {
    if (!pollHandler) throw new Error('No dashboard poll listener');
    pollHandler();
    for (let n = 0; n < 8; n++) await setImmediate();
  };
  return { purifier, label, fan, calls, poll, lifecycle, document, get sleep() { return sleepButton; } };
}

test('displayed TURN ON cannot become OFF when the cloud changes before POST', async () => {
  const { purifier, label, calls } = await openDashboard(false, true);
  assert.equal(purifier.textContent, 'PREV ON');
  await purifier.dispatch('click');
  assert.deepEqual(calls, []);
  assert.match(label.textContent, /POWER STATE CHANGED/);
});

test('explicit TURN OFF request carries the displayed expected power', async () => {
  const { purifier, calls } = await openDashboard(true, true);
  assert.equal(purifier.textContent, 'PREV OFF');
  await purifier.dispatch('click');
  assert.deepEqual(calls, [{ kind: 'power', power: false, expectedPower: true }]);
});

test('explicit TURN ON request carries the displayed expected power', async () => {
  const { purifier, calls } = await openDashboard(false, false);
  assert.equal(purifier.textContent, 'PREV ON');
  await purifier.dispatch('click');
  assert.deepEqual(calls, [{ kind: 'power', power: true, expectedPower: false }]);
});

test('real GE fan 3 sends speed 3, never an OFF command', async () => {
  const { purifier, fan, calls } = await openDashboard(true, true, false);
  assert.equal(purifier.textContent, 'TURN OFF');
  assert.equal(fan[2].disabled, false);
  await fan[2].dispatch('click');
  assert.deepEqual(calls, [{ kind: 'speed', speed: 3 }]);
});

test('real GE power control remains explicit and captures current state', async () => {
  const { purifier, calls } = await openDashboard(true, true, false);
  assert.equal(purifier.textContent, 'TURN OFF');
  await purifier.dispatch('click');
  assert.deepEqual(calls, [{ kind: 'power', power: false, expectedPower: true }]);
});

test('real GE OFF state displays TURN ON and queues one explicit ON command', async () => {
  const { purifier, fan, calls } = await openDashboard(false, false, false);
  assert.equal(purifier.textContent, 'TURN ON');
  assert.equal(purifier.disabled, false);
  assert.equal(fan[2].disabled, true);
  await purifier.dispatch('click');
  assert.deepEqual(calls, [{ kind: 'power', power: true, expectedPower: false }]);
});

test('complete GE OFF -> TURN ON -> ON round trip changes visible buttons', async () => {
  const off = { power: false, fan: null, mode: null };
  const on = { power: true, fan: 'Low', mode: 'manual' };
  const d = await openDashboard(on, [on, off, off, on], false);
  assert.equal(d.purifier.textContent, 'TURN OFF');
  assert.equal(d.purifier.attributes['aria-pressed'], 'true');
  assert.equal(d.fan[0].attributes['aria-pressed'], 'true');
  await d.purifier.dispatch('click');
  assert.deepEqual(d.calls, [{kind:'power', power:false, expectedPower:true}]);
  await d.poll();
  assert.equal(d.purifier.textContent, 'TURN ON');
  assert.equal(d.purifier.disabled, false);
  assert.equal(d.purifier.attributes['aria-pressed'], 'false');
  assert.ok(d.fan.every(b => b.disabled && b.attributes['aria-pressed'] === 'false'));
  assert.equal(d.sleep.attributes['aria-pressed'], 'false');
  await d.purifier.dispatch('click');
  assert.deepEqual(d.calls, [
    {kind:'power', power:false, expectedPower:true},
    {kind:'power', power:true, expectedPower:false}
  ]);
  await d.poll();
  assert.equal(d.purifier.textContent, 'TURN OFF');
  assert.equal(d.purifier.attributes['aria-pressed'], 'true');
  assert.equal(d.fan[0].attributes['aria-pressed'], 'true');
});

test('fan 1/2/3 and S highlights follow fresh mode/speed readback', async () => {
  const low = {power:true, fan:'Low', mode:'manual'};
  const med = {power:true, fan:'Medium', mode:'manual'};
  const high = {power:true, fan:'High', mode:'manual'};
  const sleep = {power:true, fan:'Sleep', mode:'sleep'};
  const d = await openDashboard(low, [low, med, med, high, high, sleep], false);
  assert.deepEqual(d.fan.map(b=>b.attributes['aria-pressed']), ['true','false','false']);
  await d.fan[1].dispatch('click');
  assert.deepEqual(d.calls, [{kind:'speed',speed:2}]);
  await d.poll();
  assert.deepEqual(d.fan.map(b=>b.attributes['aria-pressed']), ['false','true','false']);
  await d.fan[2].dispatch('click');
  assert.deepEqual(d.calls, [{kind:'speed',speed:2},{kind:'speed',speed:3}]);
  await d.poll();
  assert.deepEqual(d.fan.map(b=>b.attributes['aria-pressed']), ['false','false','true']);
  await d.poll();
  await d.poll();
  assert.equal(d.sleep.attributes['aria-pressed'], 'true');
  assert.deepEqual(d.fan.map(b=>b.attributes['aria-pressed']), ['false','false','false']);
  assert.equal(d.purifier.attributes['aria-pressed'], 'true');
});

test('missing fan telemetry blocks speed without disabling known power', async () => {
  const unknown = {power:true, fan:null, mode:null};
  const d = await openDashboard(unknown, unknown, false);
  assert.equal(d.purifier.disabled, false);
  assert.equal(d.purifier.textContent, 'TURN OFF');
  assert.ok(d.fan.every(b => b.disabled));
  assert.equal(d.sleep.disabled, true);
});

test('lost cloud reading clears all pressed buttons and blocks controls', async () => {
  const initial = {power:true, fan:'High', mode:'manual'};
  const none = {status:'no_reading', power:null, fan:null, mode:null,
    command:{status:'failed'}};
  const d = await openDashboard(initial, none, false);
  assert.equal(d.fan[2].attributes['aria-pressed'], 'true');
  await d.poll();
  assert.equal(d.purifier.textContent, 'POWER LOCKED');
  assert.equal(d.purifier.disabled, true);
  assert.equal(d.purifier.attributes['aria-pressed'], 'false');
  assert.ok(d.fan.every(b => b.attributes['aria-pressed'] === 'false' && b.disabled));
  assert.equal(d.sleep.attributes['aria-pressed'], 'false');
  assert.match(d.label.textContent, /LAST COMMAND NOT VERIFIED/);
});


test('restoring the actual GE page rearms polling and replaces old ON state without commanding the device', async () => {
  const { purifier, fan, calls, lifecycle, poll } = await openDashboard(true, [false, true], false);
  assert.equal(purifier.textContent, 'TURN OFF');
  lifecycle.pagehide({persisted:true});
  await assert.rejects(poll(), /No dashboard poll listener/);
  lifecycle.pageshow({persisted:true});
  for (let n = 0; n < 8; n++) await setImmediate();
  assert.equal(purifier.textContent, 'TURN ON');
  assert.equal(fan[0].disabled, true);
  await poll();
  assert.equal(purifier.textContent, 'TURN OFF');
  assert.deepEqual(calls, []);
});

test('returning from another tab refreshes OFF immediately without commanding the device', async () => {
  const { purifier, calls, lifecycle, document } = await openDashboard(true, false, false);
  assert.equal(purifier.textContent, 'TURN OFF');
  document.hidden = true;
  lifecycle.visibilitychange();
  for (let n = 0; n < 8; n++) await setImmediate();
  assert.equal(purifier.textContent, 'TURN OFF');
  document.hidden = false;
  lifecycle.visibilitychange();
  for (let n = 0; n < 8; n++) await setImmediate();
  assert.equal(purifier.textContent, 'TURN ON');
  assert.deepEqual(calls, []);
});
