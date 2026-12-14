// Bachelor Pad 0.9.1 — dependency-free demo server.
// Bound to loopback by default. No real device endpoints, AI, audio, or credentials.
import http from 'node:http';
import { createHash } from 'node:crypto';
import { createLiveRoute } from './live-services.mjs';
import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(fileURLToPath(import.meta.url));
const host = process.env.HOST || '127.0.0.1';
const port = Number(process.env.PORT ?? '8787');
const liveRoute = createLiveRoute();

if (!Number.isInteger(port) || port < 0 || port > 65535) {
  console.error('Invalid PORT; expected a whole number between 0 and 65535.');
  process.exit(1);
}

const server = http.createServer(async (req, res) => {
  // Railway and other reverse proxies may send query strings or absolute-form URLs.
  // Resolve the pathname explicitly while still serving only approved routes.
  let pathname;
  try {
    pathname = new URL(req.url || '/', 'http://localhost').pathname;
  } catch {
    pathname = '';
  }
  if (await liveRoute(req, res, pathname)) return;
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, { 'Content-Type': 'text/plain; charset=utf-8', 'Allow': 'GET, HEAD', 'Cache-Control': 'no-store' });
    res.end('Method not allowed');
    return;
  }
  if (pathname === '/healthz') {
    res.writeHead(200, {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff'
    });
    res.end(req.method === 'HEAD' ? undefined : '{"status":"ok","app":"bachelor-pad","version":"0.9.1"}');
    return;
  }
  if (pathname === '/manifest.webmanifest' || pathname === '/icon.svg' || pathname === '/wall-live.js') {
    try {
      const asset = await readFile(join(root, pathname.slice(1)));
      res.writeHead(200, {
        'Content-Type': pathname.endsWith('.svg') ? 'image/svg+xml' : pathname.endsWith('.js') ? 'text/javascript; charset=utf-8' : 'application/manifest+json',
        'Content-Length': asset.byteLength,
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff'
      });
      res.end(req.method === 'HEAD' ? undefined : asset);
    } catch { res.writeHead(500); res.end(); }
    return;
  }
  if (pathname !== '/' && pathname !== '/index.html') {
    console.warn('Unmatched request route', JSON.stringify({ method: req.method, url: req.url, pathname }));
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end('Not found');
    return;
  }

  try {
    const page = await readFile(join(root, 'index.html'));
    const html = page.toString('utf8');
    // Pin the only inline script to its exact bytes. A modified HTML page gets a new
    // hash automatically; arbitrary injected scripts remain blocked by CSP.
    const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)];
    if (scripts.length !== 1) throw new Error('Expected exactly one inline dashboard script');
    const scriptHash = createHash('sha256').update(scripts[0][1], 'utf8').digest('base64');

    const csp = [
      "default-src 'none'",
      "script-src 'self' 'sha256-" + scriptHash + "'",
      "style-src 'unsafe-inline'",
      "img-src 'self' data:",
      "manifest-src 'self'",
      "media-src 'self' blob:",
      "connect-src 'self' https://api.openai.com",
      "object-src 'none'",
      "base-uri 'none'",
      "form-action 'none'",
      "frame-ancestors 'none'"
    ].join('; ');

    res.writeHead(200, {
      'Content-Type': 'text/html; charset=utf-8',
      'Content-Length': page.byteLength,
      'Cache-Control': 'no-store, max-age=0',
      'Content-Security-Policy': csp,
      'X-Content-Type-Options': 'nosniff',
      'X-Frame-Options': 'DENY',
      'Referrer-Policy': 'no-referrer',
      'Permissions-Policy': 'camera=(), microphone=(self), geolocation=(), payment=()',
      'X-DNS-Prefetch-Control': 'off'
    });
    res.end(req.method === 'HEAD' ? undefined : page);
  } catch (err) {
    console.error('Dashboard load failed:', err.message);
    res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end('Could not load dashboard');
  }
});

server.listen(port, host, () => {
  const actualPort = server.address().port;
  console.log("Bachelor Pad 0.9.1 — http://" + host + ':' + actualPort);
  console.log('Shady Lake core demo: simulations preserved; private integrations require explicit server configuration.');
  if (host === '0.0.0.0' || host === '::') {
    console.log('NETWORK LISTEN ENABLED: allow access only from a trusted, private network.');
  }
});
