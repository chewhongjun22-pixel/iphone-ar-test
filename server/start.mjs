import { randomBytes } from 'node:crypto';
import { createReadStream, readFileSync, realpathSync, statSync } from 'node:fs';
import { realpath, stat } from 'node:fs/promises';
import { Server } from 'node:http';
import { Server as SecureServer } from 'node:https';
import { networkInterfaces } from 'node:os';
import { extname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Arena } from './arena.mjs';
import { startClock } from './clock.mjs';
import { acceptUpgrade } from './wire.mjs';

const root = realpathSync(new URL('../public/', import.meta.url));
const aliases = new Map([
  ['/', '/index.html'], ['/c3', '/index.html'], ['/fly', '/fly.html']
]);
const types = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp',
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.json': 'application/json',
  '.woff2': 'font/woff2', '.woff': 'font/woff', '.ttf': 'font/ttf',
  '.webmanifest': 'application/manifest+json', '.ico': 'image/x-icon',
  '.glb': 'model/gltf-binary', '.gltf': 'model/gltf+json', '.txt': 'text/plain; charset=utf-8'
};

async function respond(req, res, arena) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'no-cache');
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    return res.writeHead(405, { Allow: 'GET, HEAD' }).end();
  }
  const path = req.url.split('?')[0];
  if (path === '/health') {
    return res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
      .end(JSON.stringify(arena.health()));
  }
  if (path === '/live') {
    return res.writeHead(426, { Upgrade: 'websocket' }).end('Connect with WebSocket at /live.');
  }
  try {
    const parts = decodeURIComponent(aliases.get(path) ?? path).slice(1).split('/');
    if (!path.startsWith('/') || !parts.every(p => /^[a-zA-Z0-9_@-][a-zA-Z0-9_+@. -]*$/.test(p))) {
      return res.writeHead(404).end('Page not found.');
    }
    const file = await realpath(join(root, ...parts));
    if (!file.startsWith(root + sep)) return res.writeHead(404).end('Page not found.');
    const info = await stat(file);
    if (!info.isFile()) return res.writeHead(404).end('Page not found.');
    const etag = '"' + info.size + '-' + info.mtimeMs + '"';
    res.setHeader('ETag', etag);
    if (req.headers['if-none-match'] === etag) return res.writeHead(304).end();
    res.writeHead(200, {
      'Content-Type': types[extname(file).toLowerCase()] ?? 'application/octet-stream',
      'Content-Length': info.size
    });
    if (req.method === 'HEAD') return res.end();
    const stream = createReadStream(file);
    stream.on('error', () => res.destroy());
    res.once('close', () => stream.destroy());
    stream.pipe(res);
  } catch { res.writeHead(404).end('Page not found.'); }
}

// Keep the endpoint handlers, multiplayer clock and teardown identical on
// both transports. HTTPS uses the same /live upgrade over its TLS socket.
const withArena = Base => class extends Base {
  constructor(key, options = {}) {
    const arena = new Arena({ key });
    super(options, (req, res) => respond(req, res, arena));
    this.on('upgrade', (req, socket, head) => {
      acceptUpgrade(req, socket, head, peer => arena.connect(peer));
    });
    this.arena = arena;
    this.stopClock = startClock(() => arena.tick(), { unref: true });
  }

  close(callback) {
    this.stopClock();
    this.arena.close();
    return super.close(callback);
  }
};
const EventServer = withArena(Server);
const SecureEventServer = withArena(SecureServer);

function outsidePublic(path) {
  const part = relative(root, path);
  return isAbsolute(part) || part === '..' || part.startsWith('..' + sep);
}

// Reject incomplete TLS setup rather than accidentally serving HTTP. Check
// the resolved target too, in case a link points back into the static tree.
export function readTLS(env = process.env) {
  const { SKYPORT_TLS_CERT: cert, SKYPORT_TLS_KEY: key } = env;
  if (cert === undefined && key === undefined) return null;
  if (!cert?.trim() || !key?.trim())
    throw new Error('Set both SKYPORT_TLS_CERT and SKYPORT_TLS_KEY, or unset both for HTTP.');
  function load(name, file) {
    try {
      const path = realpathSync(file);
      if (outsidePublic(resolve(file)) && outsidePublic(path) && statSync(path).isFile()) {
        const bytes = readFileSync(path);
        if (bytes.length) return bytes;
      }
    } catch {
      // Filesystem errors can contain private host paths.
    }
    throw new Error(name + ' must point to a readable, nonempty PEM file outside public/.');
  }
  return { cert: load('SKYPORT_TLS_CERT', cert), key: load('SKYPORT_TLS_KEY', key) };
}

function operatorKey() {
  return process.env.SKYPORT_KEY?.trim() || randomBytes(4).toString('hex').toUpperCase();
}

export function createServer({ key = operatorKey(), tls = readTLS() } = {}) {
  if (!tls) return new EventServer(key);
  try {
    return new SecureEventServer(key, tls);
  } catch {
    throw new Error('TLS setup failed. Check the PEM certificate chain and matching unencrypted PEM key.');
  }
}

function start() {
  const port = Number(process.env.PORT || 8080);
  const host = process.env.HOST || '0.0.0.0';
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    console.error('Choose a numeric PORT between 0 and 65535.');
    process.exitCode = 1;
  } else {
    const key = operatorKey();
    let server;
    try {
      server = createServer({ key });
    } catch (error) {
      console.error(error.message);
      process.exitCode = 1;
      return;
    }
    const secure = server instanceof SecureServer;
    server.once('error', error => {
      console.error(error.code === 'EADDRINUSE'
        ? `Port ${port} is busy. Set PORT to a free port and start again.`
        : `Could not start the event relay on ${host}:${port}. ${error.message}`);
      process.exitCode = 1;
    });
    server.listen(port, host, () => {
      const addresses = host === '0.0.0.0'
        ? ['localhost', ...Object.values(networkInterfaces()).flat()
          .filter(n => n.family === 'IPv4' && !n.internal).map(n => n.address)]
        : [host.includes(':') ? '[' + host + ']' : host];
      console.log('Skyport | Marina Bay simulator');
      console.log(secure
        ? 'HTTPS + WSS. Open a host name or IP covered by the certificate and trusted by each phone.'
        : 'HTTP + WS. For browser camera access on phones, set SKYPORT_TLS_CERT and SKYPORT_TLS_KEY.');
      for (const address of new Set(addresses)) {
        const origin = `${secure ? 'https' : 'http'}://${address}:${server.address().port}`;
        console.log(`C3  ${origin}/     Pilot  ${origin}/fly`);
      }
      if (process.env.SKYPORT_KEY?.trim()) console.log('Command access uses the configured SKYPORT_KEY.');
      else if (process.stdout.isTTY) console.log(`Operator key  ${key}   Keep this key off the student display.`);
      else console.log('For command access, set SKYPORT_KEY or run in a private interactive terminal.');
      console.log('Use a trusted event network. Press Ctrl+C to stop.');
    });
    for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => server.close());
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) start();
