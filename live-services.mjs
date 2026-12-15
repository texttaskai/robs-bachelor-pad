// Shady Lake live integrations — isolated, fail-closed HTTP adapter.
// No household access or OpenAI secrets are sent to unauthenticated clients.
// Live data is volatile, read-only, and never falls back to invented readings.
import { createHmac, createHash, timingSafeEqual, randomUUID } from 'node:crypto';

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
  // Command carrier is memory-only: single in-flight command, no retries or offline queue.
  let command = null;
  let lastBridgeHeartbeat = null;
  const checkRate = limiter();
  // The tablet uses a user-opted-in trusted home LAN HTTP bridge. Plain HTTP
  // cannot set a __Host-/Secure cookie outside localhost. Keep secure cookies
  // for ordinary loopback and use a separate cookie name for LAN mode.
  const lanHttp = env.WALL_LAN_HTTP === 'true';
  const wallCookieName = lanHttp ? 'slwall' : COOKIE;
  const accessEnabled = !!(env.WALL_ACCESS_PASS && env.WALL_ACCESS_PASS.length >= 16
    && env.WALL_SESSION_KEY && env.WALL_SESSION_KEY.length >= 32);
  const atlasReady = !!(accessEnabled && env.OPENAI_API_KEY
    && env.ATLAS_INSTRUCTIONS && env.ATLAS_INSTRUCTIONS.length >= 80);
  const bridgeReady = !!(accessEnabled && env.PURIFIER_BRIDGE_TOKEN
    && env.PURIFIER_BRIDGE_TOKEN.length >= 32);
  const controlReady = !!(bridgeReady && env.PURIFIER_CONTROL_ENABLED === 'true');
  const COMMAND_TTL_MS = 60000;
  const QUEUE_TTL_MS = 8000;
  const HEARTBEAT_MAX_AGE_MS = 8000;

  function bridgeAuthorized(req, res) {
    if (!bridgeReady) { json(res, 503, { error: 'Purifier bridge not configured' }); return false; }
    const bearer = (req.headers.authorization || '').replace(/^Bearer /, '');
    if (!bearer || !constantTimeEqual(bearer, env.PURIFIER_BRIDGE_TOKEN)) {
      json(res, 401, { error: 'Unauthorized' }); return false;
    }
    return true;
  }
  function commandState() {
    if (!command) return null;
    const currentTime = now();
    if ((command.status === 'queued' || command.status === 'dispatched') &&
        currentTime >= command.expiresAt) {
      command.status = 'expired';
      command.resolvedAt = currentTime;
    }
    // A completed command is a recent event, not permanent device state.
    if (command.resolvedAt !== undefined && currentTime - command.resolvedAt > 15000) {
      command = null;
      return null;
    }
    return { id: command.id, status: command.status };
  }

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
    const item = cookieLine.split(';').map(x => x.trim()).find(x => x.startsWith(wallCookieName + '='));
    if (!item || item.length > 300) return false;
    const value = item.slice((wallCookieName + '=').length).split('.');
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
        purifierControlEnabled: controlReady,
        purifierControlDryRun: controlReady && env.PURIFIER_CONTROL_DRY_RUN === 'true',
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
          'Set-Cookie': wallCookieName + '=' + signedCookie() +
             '; Max-Age=' + (lanHttp ? '86400' : '604800') +
             '; Path=/; HttpOnly;' + (lanHttp ? '' : ' Secure;') + ' SameSite=Strict'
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
      if (!bridgeAuthorized(req, res)) return true;
      try {
        const data = await getBody(req);
        if (typeof data !== 'object' || data === null || Array.isArray(data)
            || (data.power !== null && typeof data.power !== 'boolean')) {
          json(res, 400, { error: 'Invalid purifier data' }); return true;
        }
        if (data.power === null) {
          // A failed device/cloud read must invalidate the last known good state;
          // it must never be recycled as a new live observation.
          purifier = null;
          if (command && (command.status === 'queued' || command.status === 'dispatched')) {
            command.status = 'failed';
            command.resolvedAt = now();
          }
          json(res, 200, { received: true, status: 'unavailable' });
          return true;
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

    // Browser control requests are explicit, authenticated, same-origin and fresh-data only.
    if (pathname === '/api/live/purifier/command' && req.method === 'POST') {
      if (!sameOrigin(req)) { json(res, 403, { error: 'Origin denied' }); return true; }
      if (!requireSession(req, res)) return true;
      if (!controlReady) { json(res, 503, { error: 'Real purifier control not enabled' }); return true; }
      const current = commandState();
      const age = purifier ? now() - Date.parse(purifier.observedAt) : Infinity;
      if (!purifier || age < 0 || age > LIVE_MAX_AGE_MS || purifier.power === null) {
        json(res, 503, { error: 'Fresh device status required before control' }); return true;
      }
      if (lastBridgeHeartbeat === null || now() < lastBridgeHeartbeat
          || now() - lastBridgeHeartbeat > HEARTBEAT_MAX_AGE_MS) {
        json(res, 503, { error: 'Device bridge is not currently connected' }); return true;
      }
      if (current && (current.status === 'queued' || current.status === 'dispatched')) {
        json(res, 409, { error: 'A device command is already pending' }); return true;
      }
      const ip = req.socket.remoteAddress || 'unknown';
      if (!checkRate('command:' + ip, 10, 60000, now())) {
        json(res, 429, { error: 'Control rate limit reached' }); return true;
      }
      try {
        const data = await getBody(req, 512);
        // Power changes must carry the state that was displayed when the user clicked.
        // Rejecting stale intent prevents a delayed TURN ON tap from becoming TURN OFF.
        const validPower = data && !Array.isArray(data) && data.kind === 'power'
          && typeof data.power === 'boolean' && typeof data.expectedPower === 'boolean'
          && data.power !== data.expectedPower
          && Object.keys(data).sort().join(',') === 'expectedPower,kind,power';
        const validSpeed = data && !Array.isArray(data) && data.kind === 'speed'
          && Number.isInteger(data.speed) && data.speed >= 1 && data.speed <= 3
          && Object.keys(data).sort().join(',') === 'kind,speed';
        const validSleep = data && !Array.isArray(data) && data.kind === 'sleep'
          && Object.keys(data).join(',') === 'kind';
        if (!validPower && !validSpeed && !validSleep) {
          json(res, 400, { error: 'Invalid Core 200S control request' }); return true;
        }
        // A request body might be delayed. Recheck freshness and heartbeat AFTER it
        // arrives; never authorize a command from a once-fresh, now-stale snapshot.
        const updatedAge = purifier ? now() - Date.parse(purifier.observedAt) : Infinity;
        const heartbeatLost = lastBridgeHeartbeat === null || now() < lastBridgeHeartbeat
          || now() - lastBridgeHeartbeat > HEARTBEAT_MAX_AGE_MS;
        if (!purifier || updatedAge < 0 || updatedAge > LIVE_MAX_AGE_MS || heartbeatLost) {
          json(res, 503, { error: 'Live device state or connected bridge no longer available' }); return true;
        }
        if (validPower && purifier.power !== data.expectedPower) {
          json(res, 409, { error: 'Device power changed since this button was shown; refresh first' });
          return true;
        }
        if ((validSpeed || validSleep) && purifier.power !== true) {
          json(res, 409, { error: 'Turn the purifier on before choosing a speed or sleep' }); return true;
        }
        // Recheck after reading the body: concurrent POSTs must not replace one another.
        const latest = commandState();
        if (latest && (latest.status === 'queued' || latest.status === 'dispatched')) {
          json(res, 409, { error: 'A device command is already pending' }); return true;
        }
        command = { id: randomUUID(), status: 'queued', expiresAt: now() + QUEUE_TTL_MS,
          kind: data.kind,
          ...(validPower ? { power: data.power, expectedPower: data.expectedPower } : {}),
          ...(validSpeed ? { speed: data.speed } : {}) };
        json(res, 202, { id: command.id, status: 'queued' });
      } catch { json(res, 400, { error: 'Invalid control request' }); }
      return true;
    }

    // Local bridge uses its bearer token to collect at most one command.
    if (pathname === '/api/bridge/purifier/command' && req.method === 'GET') {
      if (!controlReady) { json(res, 503, { error: 'Purifier control not enabled' }); return true; }
      if (!bridgeAuthorized(req, res)) return true;
      const current = commandState();
      lastBridgeHeartbeat = now();
      if (!current || current.status !== 'queued') { json(res, 200, { status: 'idle' }); return true; }
      command.status = 'dispatched';
      command.expiresAt = now() + COMMAND_TTL_MS;
      json(res, 200, { status: 'command', id: command.id, kind: command.kind,
        ...(command.kind === 'power' ? {
          power: command.power, expectedPower: command.expectedPower
        } : {}),
        ...(command.kind === 'speed' ? { speed: command.speed } : {}) });
      return true;
    }
    if (pathname === '/api/bridge/purifier/ack' && req.method === 'POST') {
      if (!controlReady) { json(res, 503, { error: 'Purifier control not enabled' }); return true; }
      if (!bridgeAuthorized(req, res)) return true;
      try {
        const data = await getBody(req, 512);
        commandState();
        if (!data || typeof data.id !== 'string' || typeof data.ok !== 'boolean'
            || Object.keys(data).sort().join(',') !== 'id,ok'
            || !command || data.id !== command.id || command.status !== 'dispatched') {
          json(res, 409, { error: 'Unknown, expired, or already resolved command' }); return true;
        }
        command.status = data.ok ? 'confirmed' : 'failed';
        command.resolvedAt = now();
        json(res, 200, { received: true });
      } catch { json(res, 400, { error: 'Invalid acknowledgement' }); }
      return true;
    }

    if (pathname === '/api/live/purifier' && req.method === 'GET') {
      if (!requireSession(req, res)) return true;
      if (!bridgeReady) { json(res, 503, { status: 'not_configured' }); return true; }
      if (!purifier) {
        json(res, 200, {
          status: 'no_reading', ...(controlReady ? { command: commandState() } : {})
        });
        return true;
      }
      const age = now() - Date.parse(purifier.observedAt);
      const control = controlReady ? commandState() : null;
      const bridgeMissing = controlReady && (lastBridgeHeartbeat === null ||
        now() < lastBridgeHeartbeat || now() - lastBridgeHeartbeat > HEARTBEAT_MAX_AGE_MS);
      if (age < 0 || age > LIVE_MAX_AGE_MS || bridgeMissing) {
        json(res, 200, { status: 'stale', observedAt: purifier.observedAt,
          ...(controlReady ? { command: control } : {}) });
      } else {
        json(res, 200, { ...purifier, ...(controlReady ? { command: control } : {}) });
      }
      return true;
    }
    json(res, 404, { error: 'Not found' });
    return true;
  };
}
