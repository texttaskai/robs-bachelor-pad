import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createLiveRoute } from './live-services.mjs';

const env = {
  WALL_ACCESS_PASS: 'a-private-passphrase-long-enough',
  WALL_SESSION_KEY: 'wall-session-secret-over-32-characters',
  PURIFIER_BRIDGE_TOKEN: 'a-separate-long-random-bridge-token-123',
  OPENAI_API_KEY: 'test-only-openai-secret',
  ATLAS_INSTRUCTIONS: 'Atlas is the private Shady Lake architect and voice companion. Maintain user authority, protect private information, and never claim actions or integrations not actually completed. This is a test configuration only.'
};
function serverFor(opts) {
  const route = createLiveRoute(opts);
  return createServer(async (req, res) => {
    const path = new URL(req.url, 'http://localhost').pathname;
    await route(req, res, path);
  });
}
async function start(server) {
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  return 'http://127.0.0.1:' + server.address().port;
}
const headers = { 'Content-Type': 'application/json' };
async function authenticate(base) {
  const response = await fetch(base + '/api/wall/login', {
    method: 'POST', headers,
    body: JSON.stringify({ passphrase: env.WALL_ACCESS_PASS })
  });
  assert.equal(response.status, 200);
  const cookie = response.headers.get('set-cookie').split(';')[0];
  assert.match(cookie, /^__Host-slwall=/);
  return cookie;
}

test('unauthorized users cannot see purifier telemetry or mint model credentials', async () => {
  const server = serverFor({ env });
  const base = await start(server);
  try {
    assert.equal((await fetch(base + '/api/live/purifier')).status, 401);
    assert.equal((await fetch(base + '/api/atlas/client-secret', {method:'POST'})).status, 401);
    const caps = await (await fetch(base + '/api/live/status')).json();
    assert.equal(caps.authorized, false);
    assert.equal(caps.atlasConfigured, true);
    const bad = await fetch(base + '/api/wall/login', {
      method: 'POST', headers,
      body: JSON.stringify({ passphrase: 'wrong' })
    });
    assert.equal(bad.status, 401);
  } finally { server.close(); }
});

test('bridge accepts only its own secret, sanitizes stats and expires stale readings', async () => {
  let time = Date.parse('2026-12-14T12:00:00Z');
  const server = serverFor({ env, now: () => time });
  const base = await start(server);
  try {
    const cookie = await authenticate(base);
    const payload = {
      power: true, pm25: 8.5, aqi: 23, filterPercent: 96, fan: '2', mode: 'Auto',
      metadata: 'this should never be returned'
    };
    const invalidAuth = await fetch(base + '/api/bridge/purifier', {
      method:'POST', headers: { ...headers, Authorization: 'Bearer wrong' },
      body: JSON.stringify(payload)
    });
    assert.equal(invalidAuth.status, 401);
    const accepted = await fetch(base + '/api/bridge/purifier', {
      method:'POST', headers: { ...headers, Authorization: 'Bearer ' + env.PURIFIER_BRIDGE_TOKEN },
      body: JSON.stringify(payload)
    });
    assert.equal(accepted.status, 200);
    const response = await fetch(base + '/api/live/purifier', {headers:{Cookie:cookie}});
    assert.equal(response.status, 200);
    const data = await response.json();
    assert.equal(data.status, 'live');
    assert.equal(data.pm25, 8.5);
    assert.equal(data.filterPercent, 96);
    assert.equal(data.mode, 'Auto');
    assert.ok(!('metadata' in data));
    time += 181000;
    const stale = await (await fetch(base + '/api/live/purifier', {headers:{Cookie:cookie}})).json();
    assert.deepEqual(Object.keys(stale).sort(), ['observedAt','status']);
    assert.equal(stale.status, 'stale');
  } finally { server.close(); }
});

test('Atlas client secrets are created server-side only for an authenticated wall', async () => {
  let calls = 0;
  const fetchImpl = async (url, opts) => {
    calls++;
    assert.equal(url, 'https://api.openai.com/v1/realtime/client_secrets');
    assert.equal(opts.headers.Authorization, 'Bearer ' + env.OPENAI_API_KEY);
    const data = JSON.parse(opts.body);
    assert.equal(data.session.type, 'realtime');
    assert.match(data.session.instructions, /Shady Lake architect/);
    return { ok: true, json: async () => ({ value: 'ephemeral-example-only' }) };
  };
  const server = serverFor({ env, fetchImpl });
  const base = await start(server);
  try {
    const cookie = await authenticate(base);
    const badOrigin = await fetch(base + '/api/atlas/client-secret', {
      method: 'POST', headers: { Cookie:cookie, Origin:'https://untrusted.example' }
    });
    assert.equal(badOrigin.status, 403);
    const session = await fetch(base + '/api/atlas/client-secret', {
      method: 'POST', headers: { Cookie:cookie }
    });
    assert.equal(session.status, 200);
    assert.deepEqual(await session.json(), { value: 'ephemeral-example-only' });
    assert.equal(calls, 1);
  } finally { server.close(); }
});

test('absent credentials fail closed: no token or live status can be activated', async () => {
  const server = serverFor({ env: {} });
  const base = await start(server);
  try {
    const caps = await (await fetch(base + '/api/live/status')).json();
    assert.equal(caps.atlasConfigured, false);
    assert.equal(caps.purifierConfigured, false);
    assert.equal((await fetch(base + '/api/wall/login', { method:'POST' })).status, 503);
    assert.equal((await fetch(base + '/api/bridge/purifier', {method:'POST'})).status, 503);
  } finally { server.close(); }
});

test('explicit tablet LAN mode uses a cookie that an HTTP private-IP WebView can store', async () => {
  const lanEnv = {...env, WALL_LAN_HTTP:'true', OPENAI_API_KEY:'', ATLAS_INSTRUCTIONS:''};
  const server = serverFor({env:lanEnv});
  const base = await start(server);
  try {
    const response = await fetch(base + '/api/wall/login', {
      method: 'POST', headers: {'Content-Type':'application/json'},
      body: JSON.stringify({passphrase:lanEnv.WALL_ACCESS_PASS})
    });
    assert.equal(response.status, 200);
    const setCookie = response.headers.get('set-cookie');
    assert.match(setCookie, /^slwall=/);
    assert.match(setCookie, /HttpOnly/);
    assert.match(setCookie, /SameSite=Strict/);
    assert.doesNotMatch(setCookie, /; Secure/);
    assert.equal((await fetch(base+'/api/live/status', {
      headers:{Cookie:setCookie.split(';')[0]}
    }).then(r=>r.json())).authorized, true);
    assert.equal((await fetch(base+'/api/live/purifier', {
      headers:{Cookie:setCookie.split(';')[0]}
    })).status, 200);
    assert.equal((await fetch(base+'/api/live/purifier')).status, 401);
  } finally { server.close(); }
});
