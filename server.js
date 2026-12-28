'use strict';

const fs = require('fs');
const path = require('path');
const http = require('http');
const net = require('net');
const dgram = require('dgram');
const { WebSocketServer } = require('ws');

const PORT = Number(process.env.PORT) || 8080;
const UUID = process.env.VLESS_UUID || '1207a9f6-53f1-4a7c-ae47-437c0881e23c';
const UUID_HEX = UUID.replace(/-/g, '').toLowerCase();

// 节点域名/端口/备注只从配置或环境变量读取，换托管平台无需改业务代码。
// 支持 NODE_US_HOST / NODE_US_PORT / NODE_US_NAME 与 NODE_SG_HOST / NODE_SG_PORT / NODE_SG_NAME 覆盖。
let nodeConfig = { us: {}, sg: {} };
try {
  nodeConfig = JSON.parse(fs.readFileSync(path.join(__dirname, 'nodes.json'), 'utf8'));
} catch (_) {
  // 允许完全通过环境变量提供节点配置
}

function nodeFrom(key) {
  const cfg = nodeConfig[key] || {};
  const prefix = 'NODE_' + key.toUpperCase() + '_';
  return {
    host: process.env[prefix + 'HOST'] || cfg.host || 'REPLACE_' + key.toUpperCase() + '_DOMAIN',
    port: Number(process.env[prefix + 'PORT'] || cfg.port || 443),
    name: process.env[prefix + 'NAME'] || cfg.name || (key === 'us' ? '美国加利福尼亚机房' : '新加坡机房'),
  };
}

const NODES = [nodeFrom('us'), nodeFrom('sg')];

function vlessLink(node) {
  const host = node.host;
  const query = 'encryption=none&security=tls&type=ws&host=' +
    encodeURIComponent(host) + '&path=%2Fws';
  return 'vless://' + UUID + '@' + host + ':' + node.port + '?' + query +
    '#' + encodeURIComponent(node.name);
}

function subscription() {
  return Buffer.from(NODES.map(vlessLink).join('\n'), 'utf8').toString('base64');
}

function parseVlessHeader(buf) {
  if (buf.length < 1 || buf[0] !== 0) return null;
  let off = 1;
  if (buf.length < off + 16) return null;
  const uuid = buf.subarray(off, off + 16).toString('hex').toLowerCase();
  off += 16;
  if (buf.length < off + 1) return null;
  const addonLen = buf[off++];
  if (buf.length < off + addonLen + 4) return null;
  off += addonLen;
  const cmd = buf[off++];
  const port = buf.readUInt16BE(off);
  off += 2;
  const atyp = buf[off++];
  let host;
  if (atyp === 1) {
    if (buf.length < off + 4) return null;
    host = Array.from(buf.subarray(off, off + 4)).join('.');
    off += 4;
  } else if (atyp === 2) {
    const len = buf[off++];
    if (buf.length < off + len) return null;
    host = buf.subarray(off, off + len).toString('utf8');
    off += len;
  } else if (atyp === 3) {
    if (buf.length < off + 16) return null;
    const parts = [];
    for (let i = 0; i < 16; i += 2) {
      parts.push(buf.readUInt16BE(off + i).toString(16));
    }
    host = parts.join(':');
    off += 16;
  } else {
    return null;
  }
  return { uuid, cmd, port, host, payload: buf.subarray(off) };
}

function parseUdpDatagram(buf) {
  if (buf.length < 3) return null;
  const port = buf.readUInt16BE(0);
  const atyp = buf[2];
  let off = 3;
  let host;
  if (atyp === 1) {
    if (buf.length < off + 4) return null;
    host = Array.from(buf.subarray(off, off + 4)).join('.');
    off += 4;
  } else if (atyp === 2) {
    const len = buf[off++];
    if (buf.length < off + len) return null;
    host = buf.subarray(off, off + len).toString('utf8');
    off += len;
  } else if (atyp === 3) {
    if (buf.length < off + 16) return null;
    const parts = [];
    for (let i = 0; i < 16; i += 2) parts.push(buf.readUInt16BE(off + i).toString(16));
    host = parts.join(':');
    off += 16;
  } else return null;
  if (buf.length < off + 2) return null;
  const len = buf.readUInt16BE(off);
  off += 2;
  if (buf.length < off + len) return null;
  return { host, port, payload: buf.subarray(off, off + len) };
}

function buildUdpAddrHeader(host, port) {
  const ipVersion = net.isIP(host);
  const portBuf = Buffer.alloc(2);
  portBuf.writeUInt16BE(port, 0);
  if (ipVersion === 4) {
    return Buffer.concat([portBuf, Buffer.from([1]), Buffer.from(host.split('.').map(Number))]);
  }
  if (ipVersion === 6) {
    const addr = Buffer.alloc(16);
    const groups = host.toLowerCase().split('::');
    const left = groups[0] ? groups[0].split(':') : [];
    const right = groups[1] ? groups[1].split(':') : [];
    const words = left.concat(new Array(8 - left.length - right.length).fill('0'), right);
    for (let i = 0; i < 8; i++) addr.writeUInt16BE(parseInt(words[i] || '0', 16), i * 2);
    return Buffer.concat([portBuf, Buffer.from([3]), addr]);
  }
  const name = Buffer.from(host, 'utf8');
  const len = Buffer.from([name.length]);
  return Buffer.concat([portBuf, Buffer.from([2]), len, name]);
}

const server = http.createServer((req, res) => {
  if (req.url === '/' || req.url === '/health') {
    res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('ok');
    return;
  }
  if (req.url === '/sub') {
    res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end(subscription());
    return;
  }
  res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end('not found');
});

const wss = new WebSocketServer({ noServer: true });

server.on('upgrade', (req, socket, head) => {
  const pathname = (req.url || '').split('?')[0];
  if (pathname !== '/ws') {
    socket.destroy();
    return;
  }
  wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws, req));
});

wss.on('connection', (ws) => {
  let headerParsed = false;
  let cmd = 0;
  let tcp = null;
  let udp = null;
  let pending = Buffer.alloc(0);

  function cleanup() {
    if (tcp) { try { tcp.destroy(); } catch (_) {} tcp = null; }
    if (udp) { try { udp.close(); } catch (_) {} udp = null; }
  }

  function handleUdp(buf) {
    if (!udp) return;
    const pkt = parseUdpDatagram(buf);
    if (!pkt) return;
    udp.send(pkt.payload, pkt.port, pkt.host);
  }

  ws.on('message', (data) => {
    const buf = Buffer.isBuffer(data) ? data : Buffer.from(data);
    if (!headerParsed) {
      pending = Buffer.concat([pending, buf]);
      const hdr = parseVlessHeader(pending);
      if (!hdr) {
        if (pending.length > 8192) ws.close();
        return;
      }
      if (hdr.uuid !== UUID_HEX) {
        ws.close(1008, 'unauthorized');
        return;
      }
      headerParsed = true;
      cmd = hdr.cmd;
      pending = Buffer.alloc(0);

      if (cmd === 1) {
        tcp = net.connect({ host: hdr.host, port: hdr.port }, () => {
          if (ws.readyState !== ws.OPEN) return cleanup();
          ws.send(Buffer.from([0x00, 0x00]));
          if (hdr.payload.length) tcp.write(hdr.payload);
        });
        tcp.on('data', (chunk) => {
          if (ws.readyState === ws.OPEN) ws.send(chunk);
        });
        tcp.on('error', () => ws.close());
        tcp.on('close', () => ws.close());
      } else if (cmd === 2) {
        udp = dgram.createSocket('udp4');
        udp.on('message', (msg, rinfo) => {
          if (ws.readyState !== ws.OPEN) return;
          const reply = Buffer.concat([
            Buffer.from([0x00, 0x00]),
            buildUdpAddrHeader(rinfo.address, rinfo.port),
            Buffer.from([(msg.length >> 8) & 0xff, msg.length & 0xff]),
            msg,
          ]);
          ws.send(reply);
        });
        udp.on('error', () => ws.close());
        ws.send(Buffer.from([0x00, 0x00]));
        if (hdr.payload.length) handleUdp(hdr.payload);
      } else {
        ws.close();
      }
      return;
    }

    if (cmd === 1 && tcp && tcp.writable) tcp.write(buf);
    else if (cmd === 2) handleUdp(buf);
  });

  ws.on('close', cleanup);
  ws.on('error', cleanup);
});

server.listen(PORT, '0.0.0.0', () => {
  console.log('VLESS WS server listening on ' + PORT);
});
