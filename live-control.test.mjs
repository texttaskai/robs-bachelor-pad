import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createLiveRoute } from './live-services.mjs';

// Tests never send traffic to hardware, VeSync, Railway, or OpenAI.
const access = {
  WALL_ACCESS_PASS: 'shady-lake-private-test-passphrase',
  WALL_SESSION_KEY: 'shady-lake-private-session-key-32chars',
  PURIFIER_BRIDGE_TOKEN: 'shady-lake-private-bridge-token-32chars'
};
const control = { ...access, PURIFIER_CONTROL_ENABLED: 'true' };
const bodyHeaders = { 'Content-Type': 'application/json' };

async function start(env, clock = Date.now) {
  const route = createLiveRoute({ env, now: clock });
  const server = createServer((req, res) =>
    route(req, res, new URL(req.url, 'http://localhost').pathname));
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  return { server, base: 'http://127.0.0.1:' + server.address().port };
}
async function unlock(base) {
  const response = await fetch(base + '/api/wall/login', {
    method: 'POST', headers: bodyHeaders, body: JSON.stringify({ passphrase: access.WALL_ACCESS_PASS })
  });
  assert.equal(response.status, 200);
  return response.headers.get('set-cookie').split(';')[0];
}
async function request(base, path, data, auth = {}, method = 'POST') {
  return fetch(base + path, {
    method, headers: { ...bodyHeaders, ...auth },
    ...(data === undefined ? {} : { body: JSON.stringify(data) })
  });
}
const bearer = { Authorization: 'Bearer ' + access.PURIFIER_BRIDGE_TOKEN };
const livePayload = { power: true, pm25: null, aqi: null, fan: 'Medium', mode: 'manual', filterPercent: 73 };

test('real device control is explicitly opt-in; read-only installations remain demo', async () => {
  const { server, base } = await start(access);
  try {
    const cookie = await unlock(base);
    const state = await (await fetch(base + '/api/live/status')).json();
    assert.equal(state.purifierConfigured, true);
    assert.equal(state.purifierControlEnabled, false);
    assert.equal((await request(base, '/api/live/purifier/command',
      { kind: 'power', power: false, expectedPower: true }, { Cookie: cookie })).status, 503);
    assert.equal((await fetch(base + '/api/bridge/purifier/command', { headers: bearer })).status, 503);
  } finally { server.close(); }
});

test('only unlocked wall can submit one strictly validated real command; bridge confirms', async () => {
  const { server, base } = await start(control);
  try {
    const cookie = await unlock(base);
    const path = '/api/live/purifier/command';
    const power = { kind: 'power', power: false, expectedPower: true };
    assert.equal((await request(base, path, power)).status, 401);
    assert.equal((await request(base, path, power,
      { Cookie: cookie, Origin: 'https://bad.example' })).status, 403);
    assert.equal((await request(base, path, power, { Cookie: cookie })).status, 503);
    assert.equal((await request(base, '/api/bridge/purifier', livePayload, bearer)).status, 200);
    assert.equal((await fetch(base + '/api/bridge/purifier/command', { headers: bearer })).status, 200);
    for (const invalid of [
      { kind: 'toggle' }, { kind: 'speed', speed: 4 },
      { kind: 'speed', speed: '1' }, { kind: 'power', power: 'true' },
      { kind: 'power', power: true, metadata: 'unexpected' }
    ]) {
      assert.equal((await request(base, path, invalid, { Cookie: cookie })).status, 400);
    }
    const queued = await request(base, path, power, { Cookie: cookie });
    assert.equal(queued.status, 202);
    const { id, status } = await queued.json();
    assert.equal(status, 'queued');
    assert.match(id, /^[a-f0-9-]{36}$/);
    assert.equal((await request(base, path, power, { Cookie: cookie })).status, 409);
    assert.equal((await fetch(base + '/api/bridge/purifier/command')).status, 401);
    const issued = await (await fetch(base + '/api/bridge/purifier/command', { headers: bearer })).json();
    assert.deepEqual(issued, { status: 'command', id, kind: 'power', power: false, expectedPower: true });
    assert.deepEqual(await (await fetch(base + '/api/bridge/purifier/command', { headers: bearer })).json(),
      { status: 'idle' });
    assert.equal((await request(base, '/api/bridge/purifier/ack', { id, ok: true },
      { Authorization: 'Bearer wrong' })).status, 401);
    assert.equal((await request(base, '/api/bridge/purifier/ack', { id: 'different', ok: true }, bearer)).status, 409);
    assert.equal((await request(base, '/api/bridge/purifier', { ...livePayload, power: false, fan: null }, bearer)).status, 200);
    assert.equal((await request(base, '/api/bridge/purifier/ack', { id, ok: true }, bearer)).status, 200);
    assert.equal((await request(base, '/api/bridge/purifier/ack', { id, ok: true }, bearer)).status, 409);
    const readback = await (await fetch(base + '/api/live/purifier', { headers: { Cookie: cookie } })).json();
    assert.equal(readback.power, false);
    assert.deepEqual(readback.command, { id, status: 'confirmed' });
    assert.equal((await request(base, path, { kind:'speed', speed:2 }, { Cookie:cookie })).status, 409);
  } finally { server.close(); }
});

test('fresh OFF telemetry stays live and queues explicit TURN ON', async () => {
  const { server, base } = await start(control);
  try {
    const cookie = await unlock(base);
    const wall = { Cookie: cookie };
    const off = { power: false, fan: null, mode: null, filterPercent: 73, pm25: null, aqi: null };
    assert.equal((await request(base, '/api/bridge/purifier', off, bearer)).status, 200);
    // Local bridge heartbeat is required before a real device command.
    assert.equal((await fetch(base + '/api/bridge/purifier/command', {headers:bearer})).status, 200);
    const reported = await (await fetch(base + '/api/live/purifier', {headers:wall})).json();
    assert.equal(reported.status, 'live');
    assert.equal(reported.power, false);
    assert.equal(reported.fan, null);
    const response = await request(base, '/api/live/purifier/command',
      {kind:'power',power:true,expectedPower:false}, wall);
    assert.equal(response.status, 202);
    const { id } = await response.json();
    const dispatched = await (await fetch(base + '/api/bridge/purifier/command', {headers:bearer})).json();
    assert.deepEqual(dispatched,
      {status:'command',id,kind:'power',power:true,expectedPower:false});
  } finally {server.close();}
});

test('fan speed and sleep are whitelisted and never sent without fresh on-state', async () => {
  const { server, base } = await start(control);
  try {
    const cookie = await unlock(base);
    const wall = { Cookie: cookie };
    assert.equal((await request(base, '/api/bridge/purifier', livePayload, bearer)).status, 200);
    await fetch(base + '/api/bridge/purifier/command', { headers: bearer });
    const speed = await request(base, '/api/live/purifier/command', { kind:'speed', speed:3 }, wall);
    assert.equal(speed.status, 202);
    const cmd = await (await fetch(base + '/api/bridge/purifier/command', { headers:bearer })).json();
    assert.equal(cmd.speed, 3);
    assert.equal((await request(base, '/api/bridge/purifier/ack', {id:cmd.id,ok:false}, bearer)).status, 200);
    const failed = await (await fetch(base + '/api/live/purifier', {headers:wall})).json();
    assert.equal(failed.command.status, 'failed');
    const sleep = await request(base, '/api/live/purifier/command', {kind:'sleep'}, wall);
    assert.equal(sleep.status, 202);
    const sleepCmd = await (await fetch(base + '/api/bridge/purifier/command', {headers:bearer})).json();
    assert.equal(sleepCmd.kind, 'sleep');
  } finally { server.close(); }
});

test('lost cloud read invalidates previously live data immediately', async () => {
  const { server, base } = await start(control);
  try {
    const cookie = await unlock(base);
    const wall = { Cookie: cookie };
    assert.equal((await request(base, '/api/bridge/purifier', livePayload, bearer)).status, 200);
    await fetch(base + '/api/bridge/purifier/command', { headers: bearer });
    const before = await (await fetch(base + '/api/live/purifier', {headers:wall})).json();
    assert.equal(before.status, 'live');
    assert.equal(before.fan, 'Medium');
    const unknown = {power:null, fan:null, mode:null, pm25:null, aqi:null, filterPercent:null};
    const invalidated = await request(base, '/api/bridge/purifier', unknown, bearer);
    assert.equal(invalidated.status, 200);
    const after = await (await fetch(base + '/api/live/purifier', {headers:wall})).json();
    assert.equal(after.status, 'no_reading');
    assert.equal((await request(base, '/api/live/purifier/command',
      {kind:'power',power:true,expectedPower:false}, wall)).status, 503);
  } finally { server.close(); }
});

test('power compare-and-swap blocks stale button intentions and same-state actions', async () => {
  const { server, base } = await start(control);
  try {
    const cookie = await unlock(base);
    const wall = { Cookie: cookie };
    const path = '/api/live/purifier/command';
    assert.equal((await request(base, '/api/bridge/purifier', livePayload, bearer)).status, 200);
    await fetch(base + '/api/bridge/purifier/command', { headers: bearer });

    // Power button captured ON -> OFF, but the device turned OFF before POST.
    assert.equal((await request(base, '/api/bridge/purifier',
      { ...livePayload, power:false, fan:null }, bearer)).status, 200);
    assert.equal((await request(base, path,
      {kind:'power', power:false, expectedPower:true}, wall)).status, 409);

    // A stale TURN ON cannot become an unintended TURN OFF.
    assert.equal((await request(base, '/api/bridge/purifier', livePayload, bearer)).status, 200);
    assert.equal((await request(base, path,
      {kind:'power', power:true, expectedPower:false}, wall)).status, 409);

    // Any power request without a previous-state precondition must be rejected.
    assert.equal((await request(base, path, {kind:'power',power:false}, wall)).status, 400);
    assert.equal((await request(base, path,
      {kind:'power',power:true,expectedPower:true}, wall)).status, 400);
    assert.equal((await request(base, path,
      {kind:'power',power:false,expectedPower:'true'}, wall)).status, 400);

    // When old and current states match, a deliberate ON -> OFF request queues.
    assert.equal((await request(base, path,
      {kind:'power',power:false,expectedPower:true}, wall)).status, 202);
  } finally {server.close();}
});

test('full private API round-trip OFF ON speeds 1/2/3 and sleep reflects fresh telemetry', async () => {
  const { server, base } = await start(control);
  try {
    const cookie = await unlock(base);
    const wall = { Cookie: cookie };
    const commandPath = '/api/live/purifier/command';
    const bridgePath = '/api/bridge/purifier';
    const reported = async () => (await fetch(base + '/api/live/purifier', {headers:wall})).json();
    const apply = async (requestBody, expectedCommand, state) => {
      const response = await request(base, commandPath, requestBody, wall);
      assert.equal(response.status, 202);
      const queued = await response.json();
      const dispatched = await (await fetch(base + '/api/bridge/purifier/command', {
        headers: bearer
      })).json();
      assert.deepEqual(dispatched, {status:'command', id:queued.id, ...expectedCommand});
      assert.equal((await requestFn(bridgePath, state)).status, 200);
      assert.equal((await requestFn('/api/bridge/purifier/ack',
        {id:queued.id, ok:true})).status, 200);
      const latest = await reported();
      assert.equal(latest.status, 'live');
      assert.deepEqual(latest.command, {id:queued.id, status:'confirmed'});
      assert.equal(latest.power, state.power);
      assert.equal(latest.fan, state.fan);
      assert.equal(latest.mode, state.mode);
    };
    const requestFn = (path, payload) => request(base, path, payload, bearer);
    const low = {power:true, fan:'Low', mode:'manual', filterPercent:73};
    const off = {power:false, fan:null, mode:null, filterPercent:73};
    assert.equal((await requestFn(bridgePath, low)).status,200);
    await fetch(base + '/api/bridge/purifier/command', {headers:bearer});
    await apply(
      {kind:'power',power:false,expectedPower:true},
      {kind:'power',power:false,expectedPower:true}, off
    );
    await apply(
      {kind:'power',power:true,expectedPower:false},
      {kind:'power',power:true,expectedPower:false}, low
    );
    for (const [speed, fan] of [[1,'Low'],[2,'Medium'],[3,'High']]) {
      await apply(
        {kind:'speed',speed}, {kind:'speed',speed},
        {power:true, fan, mode:'manual', filterPercent:73}
      );
    }
    await apply(
      {kind:'sleep'}, {kind:'sleep'},
      {power:true, fan:'Sleep', mode:'sleep', filterPercent:73}
    );
  } finally {server.close();}
});

test('completed command is not falsely displayed as permanent success', async () => {
  let clock = Date.parse('2026-12-14T21:00:00Z');
  const { server, base } = await start(control, () => clock);
  try {
    const cookie = await unlock(base);
    const wall = {Cookie:cookie};
    assert.equal((await request(base,'/api/bridge/purifier',livePayload,bearer)).status,200);
    await fetch(base + '/api/bridge/purifier/command',{headers:bearer});
    const resp = await request(base,'/api/live/purifier/command',
      {kind:'power',power:false,expectedPower:true},wall);
    assert.equal(resp.status,202);
    const queued = await resp.json();
    await fetch(base + '/api/bridge/purifier/command',{headers:bearer});
    assert.equal((await request(base,'/api/bridge/purifier/ack',
      {id:queued.id,ok:true},bearer)).status,200);
    assert.equal((await (await fetch(base + '/api/live/purifier',{headers:wall})).json()).command.status,'confirmed');
    clock += 16000;
    assert.equal((await (await fetch(base + '/api/live/purifier',{headers:wall})).json()).command, null);
  } finally {server.close();}
});

test('undelivered commands expire instead of running late or replaying', async () => {
  let clock = Date.parse('2026-12-14T19:00:00Z');
  const { server, base } = await start(control, () => clock);
  try {
    const cookie = await unlock(base);
    const wall = { Cookie: cookie };
    assert.equal((await request(base, '/api/bridge/purifier', livePayload, bearer)).status, 200);
    await fetch(base + '/api/bridge/purifier/command', { headers: bearer });
    const queued = await (await request(base, '/api/live/purifier/command', {kind:'power', power:false, expectedPower:true}, wall)).json();
    clock += 31_000;
    assert.deepEqual(await (await fetch(base + '/api/bridge/purifier/command', {headers:bearer})).json(),
      {status:'idle'});
    const readback = await (await fetch(base + '/api/live/purifier', { headers:wall })).json();
    assert.deepEqual(readback.command, { id:queued.id, status:'expired' });
    assert.equal((await request(base, '/api/bridge/purifier/ack', {id:queued.id,ok:true},bearer)).status,409);
    clock += 181_000;
    assert.equal((await request(base, '/api/live/purifier/command', {kind:'power',power:true,expectedPower:false},wall)).status,503);
  } finally {server.close();}
});
