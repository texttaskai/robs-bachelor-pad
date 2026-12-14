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
  const document = {
    readyState: 'complete',
    getElementById: id => elements.get(id) || null,
    querySelectorAll: q => q === '[data-fan]' ? fan : [],
    querySelector: () => new Node(),
    createElement: () => new Node(),
  };
  const response = value => ({ ok: true, status: 200, json: async () => value });
  const asLive = power => ({
    status: 'live', power,
    pm25: null, aqi: null, fan: power ? 'Low' : null,
    filterPercent: 73, observedAt: '2026-12-14T21:00:00Z'
  });
  const fetch = async (path, options = {}) => {
    if (path === '/api/live/status') return response({
      authorized: true, purifierConfigured: true, purifierControlEnabled: true,
      purifierControlDryRun: preview, atlasConfigured: false
    });
    if (path === '/api/live/purifier') return response(asLive(reads++ === 0 ? initial : next));
    if (path === '/api/live/purifier/command') {
      calls.push(JSON.parse(options.body));
      return response({ id: 'queued-command', status: 'queued' });
    }
    throw new Error('Unexpected network path: ' + path);
  };
  const window = { addEventListener() {}, confirm: () => true };
  runInNewContext(source, {
    window, document, fetch, setInterval() { return 1; }, clearInterval() {},
    setTimeout() {}, navigator: {}, Date, console,
  });
  for (let n = 0; n < 6; n++) await setImmediate();
  assert.equal(purifier.disabled, false);
  return { purifier, label, fan, calls };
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
