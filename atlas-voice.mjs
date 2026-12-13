// Shady Lake Atlas Voice Gateway 0.7 - opt-in, same-origin, authenticated API broker.
// Never enable this on the public demonstration without separately securing the site.
// Defaults to OFF, keeps API credentials server-side, and retains no conversations.
import { timingSafeEqual, createHash } from 'node:crypto';

const MAX_AUDIO_BYTES = 1_500_000;
const MAX_JSON_BYTES = 12_000;
const LIMIT_WINDOW_MS = 60_000;
const MAX_REQUESTS_PER_MINUTE = 12;
const MAX_REQUESTS_PER_PROCESS = 80; // conservative upper bound; use OpenAI spend limits too.
const counters = new Map();
let allRequests = 0;
let inflight = 0;

export const ATLAS_VOICE_VERSION = '0.7.0';
export function configured(env = process.env) {
  return env.ATLAS_GATEWAY_ENABLED === '1' &&
    typeof env.OPENAI_API_KEY === 'string' && env.OPENAI_API_KEY.length > 20 &&
    typeof env.ATLAS_ACCESS_TOKEN === 'string' && env.ATLAS_ACCESS_TOKEN.length >= 32;
}
function checkToken(provided, expected) {
  if (typeof provided !== 'string' || typeof expected !== 'string') return false;
  const a = createHash('sha256').update(provided).digest();
  const b = createHash('sha256').update(expected).digest();
  return timingSafeEqual(a, b) && provided.length === expected.length;
}
function validOrigin(req) {
  try {
    const origin = new URL(req.headers.origin);
    const host = String(req.headers.host || '').toLowerCase();
    return origin.host.toLowerCase() === host &&
      (origin.protocol === 'https:' || (origin.protocol === 'http:' &&
      (/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host))));
  } catch {
    return false;
  }
}
function reply(res, status, data) {
  const json = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(json),
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Cross-Origin-Resource-Policy': 'same-origin',
    'Vary': 'Origin' // no Access-Control-Allow-Origin: cross-origin requests stay blocked
  });
  res.end(json);
}
async function readLimited(req, max) {
  let length = 0;
  const chunks = [];
  for await (const chunk of req) {
    length += chunk.length;
    if (length > max) {
      const err = new Error('request_too_large');
      err.status = 413;
      throw err;
    }
    chunks.push(chunk);
  }
  if (!length) {
    const err = new Error('empty_request');
    err.status = 400;
    throw err;
  }
  return Buffer.concat(chunks, length);
}
function allowed(req) {
  const ip = String(req.socket?.remoteAddress || 'unknown');
  const now = Date.now();
  const bucket = counters.get(ip) || { start: now, count: 0 };
  if (now - bucket.start > LIMIT_WINDOW_MS) { bucket.start = now; bucket.count = 0; }
  if (bucket.count >= MAX_REQUESTS_PER_MINUTE || allRequests >= MAX_REQUESTS_PER_PROCESS || inflight >= 2) return false;
  bucket.count++; allRequests++; counters.set(ip, bucket);
  return true;
}
function extractText(data) {
  if (typeof data.output_text === 'string' && data.output_text.trim()) return data.output_text.trim();
  const found = [];
  for (const item of Array.isArray(data.output) ? data.output : []) {
    for (const chunk of Array.isArray(item.content) ? item.content : []) {
      if (chunk.type === 'output_text' && typeof chunk.text === 'string') found.push(chunk.text);
    }
  }
  return found.join(' ').trim();
}

const instruction = [
  'You are Atlas, the friendly Shady Lake Bachelor Pad voice prototype.',
  'Speak naturally, warmly, intelligently, briefly, with occasional playful humor.',
  'You are a separate API-powered assistant; do not claim to remember ChatGPT conversations.',
  'The Donald is a pet bearded dragon and jokingly the head of the household.',
  'This is a conversational demonstration only. No physical home device controls are connected.',
  'Do not claim to have switched lights, unlocked doors, activated cameras, or performed any actions.',
  'Keep most answers to two or three spoken sentences unless asked for detail.',
  'Do not reveal API keys or authentication details. Never request credentials in spoken conversation.'
].join(' ');

// Return true for recognized paths. All unrecognized paths fall through to the read-only demo server.
export async function handleVoiceRoute(req, res, pathname, {
  env = process.env, fetchFn = fetch
} = {}) {
  if (!pathname.startsWith('/api/atlas/')) return false;
  const route = pathname.slice('/api/atlas/'.length);

  // GET only reports readiness. POST proves same-origin and bearer access, since
  // browsers do not consistently include Origin on same-origin GET requests.
  if (route === 'status' && (req.method === 'GET' || req.method === 'POST')) {
    const ready = configured(env);
    const authorized = req.method === 'POST' && ready && validOrigin(req) &&
      checkToken(req.headers['x-atlas-access'], env.ATLAS_ACCESS_TOKEN);
    reply(res, 200, { version: ATLAS_VOICE_VERSION, ready, authorized, mode: 'push-to-talk' });
    return true;
  }

  if (!configured(env)) {
    reply(res, 503, { error: 'voice_gateway_disabled' });
    return true;
  }
  if (req.method !== 'POST' || !['transcribe', 'reply'].includes(route)) {
    reply(res, 404, { error: 'not_found' });
    return true;
  }
  if (!validOrigin(req) || !checkToken(req.headers['x-atlas-access'], env.ATLAS_ACCESS_TOKEN)) {
    reply(res, 401, { error: 'access_denied' });
    return true;
  }
  if (!allowed(req)) {
    reply(res, 429, { error: 'rate_limit' });
    return true;
  }
  inflight++;
  try {
    if (route === 'transcribe') {
      const contentType = String(req.headers['content-type'] || '').split(';')[0].toLowerCase();
      const fileTypes = {
        'audio/webm': 'voice.webm',
        'audio/mp4': 'voice.m4a',
        'audio/ogg': 'voice.ogg',
        'audio/wav': 'voice.wav',
        'audio/mpeg': 'voice.mp3'
      };
      if (!fileTypes[contentType]) {
        reply(res, 415, { error: 'unsupported_audio' });
        return true;
      }
      const bytes = await readLimited(req, MAX_AUDIO_BYTES);
      const form = new FormData();
      form.set('file', new Blob([bytes], { type: contentType }), fileTypes[contentType]);
      form.set('model', env.ATLAS_TRANSCRIBE_MODEL || 'gpt-transcribe');
      const upstream = await fetchFn('https://api.openai.com/v1/audio/transcriptions', {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + env.OPENAI_API_KEY },
        body: form, signal: AbortSignal.timeout(35_000)
      });
      if (!upstream.ok) {
        reply(res, 502, { error: 'transcription_unavailable' });
        return true;
      }
      const result = await upstream.json();
      const transcript = String(result.text || '').trim().slice(0, 1200);
      if (!transcript) {
        reply(res, 422, { error: 'no_speech_detected' });
        return true;
      }
      reply(res, 200, { transcript });
      return true;
    }

    if (!String(req.headers['content-type'] || '').startsWith('application/json')) {
      reply(res, 415, { error: 'json_required' });
      return true;
    }
    const data = JSON.parse((await readLimited(req, MAX_JSON_BYTES)).toString('utf8'));
    const text = typeof data.text === 'string' ? data.text.trim() : '';
    if (!text || text.length > 1200) {
      reply(res, 400, { error: 'invalid_message' });
      return true;
    }
    const history = Array.isArray(data.history) ? data.history.slice(-6) : [];
    const safeHistory = history.filter(x => x && (x.role === 'user' || x.role === 'assistant') &&
      typeof x.content === 'string' && x.content.length <= 1200)
      .map(x => ({ role: x.role, content: x.content }));
    const input = [...safeHistory, { role: 'user', content: text }];
    const upstream = await fetchFn('https://api.openai.com/v1/responses', {
      method: 'POST',
      headers: {
        Authorization: 'Bearer ' + env.OPENAI_API_KEY,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        model: env.ATLAS_TEXT_MODEL || 'gpt-5.4-mini',
        instructions: instruction,
        input,
        max_output_tokens: 450,
        store: false
      }),
      signal: AbortSignal.timeout(45_000)
    });
    if (!upstream.ok) {
      reply(res, 502, { error: 'conversation_unavailable' });
      return true;
    }
    const dataOut = await upstream.json();
    const answer = extractText(dataOut).slice(0, 1600);
    if (!answer) {
      reply(res, 502, { error: 'empty_ai_reply' });
      return true;
    }
    reply(res, 200, { answer });
    return true;
  } catch (err) {
    // Error details may contain sensitive request or upstream data. Never relay them.
    reply(res, err.status || (err instanceof SyntaxError ? 400 : 502), {
      error: err.status === 413 ? 'request_too_large' : err.status === 400 ? 'empty_request' :
        err instanceof SyntaxError ? 'invalid_json' : 'gateway_unavailable'
    });
    return true;
  } finally {
    inflight--;
  }
}
