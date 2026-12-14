// Shady Lake live integrations — isolated, fail-closed HTTP adapter.
// No household access or OpenAI secrets are sent to unauthenticated clients.
// Live data is volatile, read-only, and never falls back to invented readings.
import { createHmac, createHash, timingSafeEqual } from 'node:crypto';

const COOKIE = '__Host-slwall';
const DAY = 24 * 60 * 60 * 1000;
const LIVE_MAX_AGE_MS = 180000;

function constantTimeEqual(a, b) {
  const x = createHash('sha256').update(a).digest();
  const y = createHash('sha256').update(b).digest();
  return timingSafeEqual(x, y);
}
function json(res, status, data, headers = {}) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    ...headers
  });
  res.end(body);
}
async function getBody(req, max = 4096) {
  let size = 0, chunks = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > max) throw new Error('too_large');
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}
function limiter() {
  const entries = new Map();
  return (key, max, period, now) => {
    if (entries.size > 2000) entries.clear();
    const old = entries.get(key);
    const entry = old && now - old.start < period ? old : { start: now, count: 0 };
    entry.count++;
    entries.set(key, entry);
    return entry.count <= max;
  };
}
function numeric(value, min, max) {
  return typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max ? value : null;
}
function textValue(value) {
  return typeof value === 'string' && /^[a-zA-Z0-9 _.-]{1,40}$/.test(value) ? value : null;
}

export function createLiveRoute({ env = process.env, fetchImpl = fetch, now = Date.now } = {}) {
  let purifier = null;
  const checkRate = limiter();
  const accessEnabled = !!(env.WALL_ACCESS_PASS && env.WALL_ACCESS_PASS.length >= 16
    && env.WALL_SESSION_KEY && env.WALL_SESSION_KEY.length >= 32);
  const atlasReady = !!(accessEnabled && env.OPENAI_API_KEY
    && env.ATLAS_INSTRUCTIONS && env.ATLAS_INSTRUCTIONS.length >= 80);
  const bridgeReady = !!(accessEnabled && env.PURIFIER_BRIDGE_TOKEN
    && env.PURIFIER_BRIDGE_TOKEN.length >= 32);

  function cookieSignature(expiry) {
    return createHmac('sha256', env.WALL_SESSION_KEY).update('sl-wall-session:' + expiry).digest('hex');
  }
  function signedCookie() {
    const expiry = now() + 7 * DAY;
    return String(expiry) + '.' + cookieSignature(expiry);
  }
  function authorized(req) {
    if (!accessEnabled) return false;
    const cookieLine = req.headers.cookie || '';
    const item = cookieLine.split(';').map(x => x.trim()).find(x => x.startsWith(COOKIE + '='));
    if (!item || item.length > 300) return false;
    const value = item.slice((COOKIE + '=').length).split('.');
    if (value.length !== 2 || !/^[0-9]{13}$/.test(value[0]) || !/^[a-f0-9]{64}$/.test(value[1])) return false;
    const expiry = Number(value[0]);
    if (expiry <= now() || expiry > now() + 8 * DAY) return false;
    return constantTimeEqual(cookieSignature(expiry), value[1]);
  }
  function sameOrigin(req) {
    const origin = req.headers.origin;
    if (origin) {
      const expected = 'https://' + req.headers.host;
      if (origin !== expected && origin !== 'http://' + req.headers.host) return false;
    }
    return req.headers['sec-fetch-site'] !== 'cross-site';
  }
  function requireSession(req, res) {
    if (!authorized(req)) {
      json(res, 401, { error: 'Private wall session required' });
      return false;
    }
    return true;
  }

  return async function liveRoute(req, res, pathname) {
    if (!pathname.startsWith('/api/')) return false;

    if (pathname === '/api/live/status' && req.method === 'GET') {
      json(res, 200, { atlasConfigured: atlasReady, purifierConfigured: bridgeReady,
        authorized: authorized(req) });
      return true;
    }

    if (pathname === '/api/wall/login' && req.method === 'POST') {
      if (!accessEnabled) { json(res, 503, { error: 'Wall access is not configured' }); return true; }
      if (!sameOrigin(req)) { json(res, 403, { error: 'Origin denied' }); return true; }
      const ip = req.socket.remoteAddress || 'unknown';
      if (!checkRate('login:' + ip, 8, 15 * 60000, now())) {
        json(res, 429, { error: 'Too many attempts' }); return true;
      }
      try {
        const data = await getBody(req);
        if (typeof data.passphrase !== 'string' || !constantTimeEqual(env.WALL_ACCESS_PASS, data.passphrase)) {
          json(res, 401, { error: 'Access denied' }); return true;
        }
        json(res, 200, { ok: true }, {
          'Set-Cookie': COOKIE + '=' + signedCookie() + '; Max-Age=604800; Path=/; HttpOnly; Secure; SameSite=Strict'
        });
      } catch { json(res, 400, { error: 'Invalid request' }); }
      return true;
    }

    if (pathname === '/api/atlas/client-secret' && req.method === 'POST') {
      if (!sameOrigin(req)) { json(res, 403, { error: 'Origin denied' }); return true; }
      if (!requireSession(req, res)) return true;
      if (!atlasReady) { json(res, 503, { error: 'Atlas API is not configured' }); return true; }
      const ip = req.socket.remoteAddress || 'unknown';
      if (!checkRate('atlas:' + ip, 4, 60000, now())) {
        json(res, 429, { error: 'Atlas session rate limit reached' }); return true;
      }
      try {
        const response = await fetchImpl('https://api.openai.com/v1/realtime/client_secrets', {
          method: 'POST',
          headers: {
            Authorization: 'Bearer ' + env.OPENAI_API_KEY,
            'Content-Type': 'application/json',
            'OpenAI-Safety-Identifier': createHash('sha256').update('shady-lake-private-wall').digest('hex')
          },
          body: JSON.stringify({ session: {
            type: 'realtime',
            model: env.ATLAS_REALTIME_MODEL || 'gpt-realtime-2.1',
            instructions: env.ATLAS_INSTRUCTIONS,
            audio: { output: { voice: env.ATLAS_VOICE || 'marin' } }
          } }),
          signal: AbortSignal.timeout(15000)
        });
        if (!response.ok) { json(res, 502, { error: 'Atlas session unavailable' }); return true; }
        const result = await response.json();
        if (!result.value || typeof result.value !== 'string') {
          json(res, 502, { error: 'Atlas session token missing' }); return true;
        }
        json(res, 200, { value: result.value });
      } catch {
        json(res, 502, { error: 'Could not connect to Atlas API' });
      }
      return true;
    }

    if (pathname === '/api/bridge/purifier' && req.method === 'POST') {
      if (!bridgeReady) { json(res, 503, { error: 'Purifier bridge not configured' }); return true; }
      const bearer = (req.headers.authorization || '').replace(/^Bearer /, '');
      if (!bearer || !constantTimeEqual(bearer, env.PURIFIER_BRIDGE_TOKEN)) {
        json(res, 401, { error: 'Unauthorized' }); return true;
      }
      try {
        const data = await getBody(req);
        if (typeof data !== 'object' || data === null || Array.isArray(data)
            || (data.power !== null && typeof data.power !== 'boolean')) {
          json(res, 400, { error: 'Invalid purifier data' }); return true;
        }
        purifier = {
          status: 'live',
          observedAt: new Date(now()).toISOString(),
          power: data.power,
          pm25: numeric(data.pm25, 0, 1000),
          aqi: numeric(data.aqi, 0, 500),
          filterPercent: numeric(data.filterPercent, 0, 100),
          mode: textValue(data.mode),
          fan: textValue(data.fan)
        };
        json(res, 200, { received: true });
      } catch { json(res, 400, { error: 'Invalid purifier data' }); }
      return true;
    }

    if (pathname === '/api/live/purifier' && req.method === 'GET') {
      if (!requireSession(req, res)) return true;
      if (!bridgeReady) { json(res, 503, { status: 'not_configured' }); return true; }
      if (!purifier) { json(res, 200, { status: 'no_reading' }); return true; }
      const age = now() - Date.parse(purifier.observedAt);
      if (age > LIVE_MAX_AGE_MS) {
        json(res, 200, { status: 'stale', observedAt: purifier.observedAt });
      } else {
        json(res, 200, purifier);
      }
      return true;
    }
    json(res, 404, { error: 'Not found' });
    return true;
  };
}
