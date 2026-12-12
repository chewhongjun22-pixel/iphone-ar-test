// node --test tests/tls.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { Server as HttpServer, request } from 'node:http';
import { Server as HttpsServer } from 'node:https';
import { duplexPair } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { createServer, readTLS } from '../server/start.mjs';

const file = name => fileURLToPath(new URL('../' + name, import.meta.url));

test('both TLS options are required and the default remains HTTP', () => {
  const tls = readTLS({});
  assert.equal(tls, null);
  const server = createServer({ tls });
  assert.ok(server instanceof HttpServer);
  server.close();
  for (const env of [
    { SKYPORT_TLS_CERT: 'cert.pem' }, { SKYPORT_TLS_KEY: 'key.pem' },
    { SKYPORT_TLS_CERT: '', SKYPORT_TLS_KEY: '   ' }
  ]) assert.throws(() => readTLS(env), /both SKYPORT_TLS_CERT and SKYPORT_TLS_KEY/);
});

test('configuration rejects public or missing files and fails closed on invalid PEM', () => {
  // Existing non-secret files exercise validation without test credentials.
  const env = { SKYPORT_TLS_CERT: file('package.json'), SKYPORT_TLS_KEY: file('README.md') };
  for (const name of Object.keys(env)) {
    for (const path of [file('public/fly.html'), file('private-missing.pem'), file('server')]) {
      assert.throws(() => readTLS({ ...env, [name]: path }), error =>
        error.message.startsWith(name) && error.message.includes('outside public') &&
        !error.message.includes(path));
    }
  }
  const tls = readTLS(env);
  assert.ok(Buffer.isBuffer(tls.key) && Buffer.isBuffer(tls.cert));
  assert.throws(() => createServer({ tls }), /TLS setup failed/);
});

test('HTTPS shares health, same-host WSS upgrades, origin checks and room cleanup', async t => {
  // Inject the decrypted stream at Node's secureConnection boundary. This
  // exercises the HTTPS parser and upgrade path without a port or a key.
  const server = createServer({ tls: {} });
  assert.ok(server instanceof HttpsServer);
  const createConnection = () => {
    const [a, b] = duplexPair();
    for (const side of [a, b]) {
      for (const name of ['setNoDelay', 'setTimeout', 'setKeepAlive']) side[name] = () => side;
    }
    a.encrypted = true;
    server.emit('secureConnection', a);
    return b;
  };
  async function send(path, origin, event = 'response') {
    const headers = origin ? {
      Upgrade: 'websocket', Connection: 'Upgrade', Origin: origin,
      'Sec-WebSocket-Version': '13', 'Sec-WebSocket-Key': 'dGhlIHNhbXBsZSBub25jZQ=='
    } : {};
    const req = request('http://bay.test:8443' + path, { createConnection, headers });
    const reply = once(req, event, { signal: AbortSignal.timeout(3000) });
    req.end();
    return reply;
  }
  const [health] = await send('/health');
  assert.equal(health.statusCode, 200);
  health.resume();
  const [blocked] = await send('/live', 'https://other.test:8443');
  assert.equal(blocked.statusCode, 403);
  blocked.resume();
  const [accepted, peer] = await send('/live', 'https://bay.test:8443', 'upgrade');
  assert.equal(accepted.statusCode, 101);
  assert.equal(server.arena.sessions.size, 1);
  const stop = t.mock.method(server, 'stopClock');
  server.close();
  assert.equal(stop.mock.callCount(), 1);
  assert.equal(server.arena.sessions.size, 0);
  peer.end();
});
