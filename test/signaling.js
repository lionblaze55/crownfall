// A tiny stand-in for the PeerJS server, so the tests can use room codes without the internet.
const http = require('http'),
  crypto = require('crypto');
const peers = new Map();
function send(sock, obj) {
  const data = Buffer.from(JSON.stringify(obj));
  let hdr;
  if (data.length < 126) hdr = Buffer.from([0x81, data.length]);
  else if (data.length < 65536) {
    hdr = Buffer.alloc(4);
    hdr[0] = 0x81;
    hdr[1] = 126;
    hdr.writeUInt16BE(data.length, 2);
  } else {
    hdr = Buffer.alloc(10);
    hdr[0] = 0x81;
    hdr[1] = 127;
    hdr.writeBigUInt64BE(BigInt(data.length), 2);
  }
  sock.write(Buffer.concat([hdr, data]));
}
const srv = http.createServer((q, r) => {
  r.writeHead(404);
  r.end();
});
srv.on('upgrade', (req, sock) => {
  const u = new URL(req.url, 'http://x');
  const id = u.searchParams.get('id');
  const key = req.headers['sec-websocket-key'];
  const acc = crypto
    .createHash('sha1')
    .update(key + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11')
    .digest('base64');
  sock.write(
    'HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ' + acc + '\r\n\r\n',
  );
  if (peers.has(id)) {
    send(sock, { type: 'ID-TAKEN' });
    sock.end();
    return;
  }
  peers.set(id, sock);
  send(sock, { type: 'OPEN' });
  console.log('open', id);
  let buf = Buffer.alloc(0);
  sock.on('data', d => {
    buf = Buffer.concat([buf, d]);
    while (buf.length >= 2) {
      let len = buf[1] & 127,
        off = 2;
      const op = buf[0] & 15;
      if (len === 126) {
        len = buf.readUInt16BE(2);
        off = 4;
      } else if (len === 127) {
        len = Number(buf.readBigUInt64BE(2));
        off = 10;
      }
      const masked = buf[1] & 128;
      if (buf.length < off + (masked ? 4 : 0) + len) break;
      const mask = masked ? buf.slice(off, off + 4) : null;
      off += masked ? 4 : 0;
      const pl = Buffer.from(buf.slice(off, off + len));
      if (mask) for (let i = 0; i < pl.length; i++) pl[i] ^= mask[i & 3];
      buf = buf.slice(off + len);
      if (op === 8) {
        sock.end();
        return;
      }
      if (op !== 1) continue;
      let m;
      try {
        m = JSON.parse(pl.toString());
      } catch (e) {
        continue;
      }
      if (m.type === 'HEARTBEAT') continue;
      const dst = peers.get(m.dst);
      console.log(id, '->', m.dst, m.type);
      if (!dst) {
        send(sock, { type: 'EXPIRE', src: m.dst });
        continue;
      }
      send(dst, { type: m.type, src: id, dst: m.dst, payload: m.payload });
    }
  });
  sock.on('close', () => {
    if (peers.get(id) === sock) peers.delete(id);
  });
  sock.on('error', () => {});
});
srv.listen(9000, '127.0.0.1', () => console.log('mock peer server on 9000'));
