// Small, bounded RFC 6455 endpoint for the LAN simulator. Accepts UTF-8 JSON
// text and binary data (URLSessionWebSocketTask can send either).
import { isUtf8 } from 'node:buffer';
import { createHash } from 'node:crypto';
import { performance } from 'node:perf_hooks';

const MAX_MESSAGE = 4096;
const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';

function frame(op, bytes) {
  const header = Buffer.allocUnsafe(bytes.length < 126 ? 2 : bytes.length < 65536 ? 4 : 10);
  header[0] = 0x80 | op;
  if (header.length === 2) header[1] = bytes.length;
  if (header.length === 4) { header[1] = 126; header.writeUInt16BE(bytes.length, 2); }
  if (header.length === 10) { header[1] = 127; header.writeBigUInt64BE(BigInt(bytes.length), 2); }
  return Buffer.concat([header, bytes]);
}

export function packet(value) {
  return frame(1, Buffer.from(JSON.stringify(value)));
}

export function acceptUpgrade(req, socket, head, join) {
  const reject = status => socket.end(`HTTP/1.1 ${status}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
  socket.on('error', () => socket.destroy());
  const h = req.headers;
  if (req.url?.split('?')[0] !== '/live') return reject('404 Not Found');
  if (req.method !== 'GET' || h.upgrade?.toLowerCase() !== 'websocket'
    || h['sec-websocket-version'] !== '13'
    || !/^[a-zA-Z0-9+/]{22}==$/.test(h['sec-websocket-key'] ?? '')) {
    return reject('400 Bad Request');
  }
  // Web pages may only open sockets on their own host. Native URLSession
  // clients do not supply Origin. This is a LAN event service, not auth.
  if (h.origin) {
    try {
      const url = new URL(h.origin);
      if (!['http:', 'https:'].includes(url.protocol) || !h.host ||
        url.origin !== new URL(url.protocol + '//' + h.host).origin) {
        return reject('403 Forbidden');
      }
    } catch { return reject('403 Forbidden'); }
  }
  const digest = createHash('sha1').update(h['sec-websocket-key'] + WS_GUID).digest('base64');
  socket.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\n'
    + 'Connection: Upgrade\r\nSec-WebSocket-Accept: ' + digest + '\r\n\r\n');
  socket.setNoDelay(true);
  socket.setTimeout(0);

  let closed = false;
  let buffer = Buffer.alloc(0);
  let parts = [], partSize = 0;
  let tokens = 240, last = performance.now();

  function finish() {
    if (closed) return;
    closed = true;
    peer.onLeave?.();
  }
  function end(payload) {
    if (closed) return;
    finish();
    socket.end(frame(8, payload));
    // Do not let an unresponsive remote peer keep a half-open socket.
    const timer = setTimeout(() => socket.destroy(), 1500).unref();
    socket.once('close', () => clearTimeout(timer));
  }
  function close(code = 1000) {
    const status = Buffer.alloc(2);
    status.writeUInt16BE(code);
    end(status);
  }
  function write(data) {
    if (closed || !socket.writable) return;
    if (socket.writableLength > 256 * 1024) return close(1013);
    socket.write(data);
  }
  const peer = {
    write, close,
    ping: () => write(frame(9, Buffer.alloc(0))),
    fail(message) {
      write(packet({ type: 'error', message }));
      close(1008);
    }
  };
  socket.once('close', finish);
  socket.once('end', () => { finish(); socket.end(); });
  join(peer);

  function read(bytes) {
    buffer = buffer.length ? Buffer.concat([buffer, bytes]) : bytes;
    while (!closed && buffer.length >= 2) {
      const fin = !!(buffer[0] & 128), op = buffer[0] & 15;
      const masked = buffer[1] & 128;
      if (!masked || (buffer[0] & 112) || ![0, 1, 2, 8, 9, 10].includes(op)) return close(1002);
      let len = buffer[1] & 127, at = 2;
      if (op >= 8 && (!fin || len > 125)) return close(1002);
      if (len === 127) return close(1009);
      if (len === 126) {
        if (buffer.length < 4) return;
        len = buffer.readUInt16BE(2);
        if (len < 126) return close(1002);
        at += 2;
      }
      if (op < 8 && len + partSize > MAX_MESSAGE) return close(1009);
      if (buffer.length < at + 4 + len) return;
      const now = performance.now();
      tokens = Math.min(240, tokens + (now - last) * 0.12) - 1;
      last = now;
      if (tokens < 0) return close(1008);
      const payload = buffer.subarray(at + 4, at + 4 + len);
      for (let i = 0; i < len; i++) payload[i] ^= buffer[at + (i & 3)];
      buffer = buffer.subarray(at + 4 + len);
      peer.onActivity?.();
      if (op === 8) {
        if (len === 1) return close(1002);
        if (len >= 2) {
          const code = payload.readUInt16BE(0);
          if (code < 1000 || [1004, 1005, 1006].includes(code)
            || (code >= 1015 && code < 3000) || code >= 5000) return close(1002);
          if (!isUtf8(payload.subarray(2))) return close(1007);
        }
        return end(payload);
      }
      if (op === 9) { write(frame(10, payload)); continue; }
      if (op === 10) continue;
      if ((op === 0) !== (parts.length > 0)) return close(1002);
      if (!fin) {
        if (parts.length >= 64) return close(1009);
        parts.push(Buffer.from(payload));
        partSize += len;
        continue;
      }
      const message = parts.length ? Buffer.concat([...parts, payload]) : payload;
      parts = [];
      partSize = 0;
      if (!isUtf8(message)) return close(1007);
      let value;
      try { value = JSON.parse(message.toString()); }
      catch { return peer.fail('Expected a JSON message.'); }
      peer.onMessage?.(value);
    }
  }
  socket.on('data', read);
  if (head.length) read(head);
}
