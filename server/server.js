#!/usr/bin/env node
'use strict';
/* NEON COAST CITY - multiplayer server. Plain Node.js (16+), no dependencies.

   It does two things on one port:
     - serves the game (index.html, style.css, js/, docs/images/) over HTTP
     - runs the online rooms over a WebSocket at /ws (RFC 6455, written here)

   The server does not simulate the city. Each client runs its own traffic,
   pedestrians, police and missions; the server relays player state, hits,
   deaths and chat, keeps the score and the shared time of day.

   Usage:  node server/server.js [--port 8080] [--host 0.0.0.0]
           (PORT and HOST environment variables work too)
   Then open http://localhost:8080 and pick ONLINE in the title menu. Friends
   on the same network use the LAN address printed at start-up. */

const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const os = require('os');

const CFG = require('../js/config.js');
const MP = CFG.MP;
const ROOT = path.join(__dirname, '..');
const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const TICK_MS = Math.round(1000 / MP.SEND_HZ);
const MAX_FRAME = 64 * 1024;          // bytes per WebSocket message
const MAX_CONNECTIONS = 256;
const HELLO_TIMEOUT = 10000;
const IDLE_TIMEOUT = 35000;
const CAR_TYPES = { compact: 1, sedan: 1, sports: 1, truck: 1, police: 1 };

/* ---------------- options ---------------- */

function argValue(name) {
  const i = process.argv.indexOf('--' + name);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

/* ---------------- static files ---------------- */

const MIME = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8', '.jpg': 'image/jpeg', '.png': 'image/png',
  '.ico': 'image/x-icon'
};
// Only the game itself is served: never .git, the server source or anything else.
const ALLOW = [/^\/index\.html$/, /^\/style\.css$/, /^\/js\/[A-Za-z0-9_-]+\.js$/, /^\/docs\/images\/[A-Za-z0-9_.-]+\.(jpg|png)$/];

function serveStatic(req, res) {
  if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405, { Allow: 'GET, HEAD' }); res.end(); return; }
  let p;
  try { p = decodeURIComponent(new URL(req.url, 'http://x').pathname); } catch (e) { p = ''; }
  if (p === '/') p = '/index.html';
  if (p === '/health') { res.writeHead(200, { 'Content-Type': 'text/plain' }); res.end('ok'); return; }
  if (p === '/favicon.ico') { res.writeHead(204); res.end(); return; }      // browsers ask; keep the console clean
  if (!ALLOW.some((re) => re.test(p))) { res.writeHead(404, { 'Content-Type': 'text/plain' }); res.end('Not found'); return; }
  const file = path.join(ROOT, p);
  if (!file.startsWith(ROOT + path.sep)) { res.writeHead(404); res.end(); return; }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404, { 'Content-Type': 'text/plain' }); res.end('Not found'); return; }
    res.writeHead(200, {
      'Content-Type': MIME[path.extname(file)] || 'application/octet-stream',
      'Cache-Control': 'no-cache',
      'X-Content-Type-Options': 'nosniff'
    });
    res.end(req.method === 'HEAD' ? undefined : data);
  });
}

/* ---------------- WebSocket connection ---------------- */

class Conn {
  constructor(socket, ip, onMessage, onClose) {
    this.socket = socket;
    this.ip = ip;
    this.buf = Buffer.alloc(0);
    this.frags = null;
    this.closed = false;
    this.lastSeen = Date.now();
    this.onMessage = onMessage;
    this.onClose = onClose;
    socket.setNoDelay(true);
    socket.on('data', (d) => this.onData(d));
    socket.on('close', () => this.finish());
    socket.on('error', () => this.finish());
  }

  onData(d) {
    this.lastSeen = Date.now();
    this.buf = this.buf.length ? Buffer.concat([this.buf, d]) : d;
    while (!this.closed) {
      const b = this.buf;
      if (b.length < 2) return;
      const fin = (b[0] & 0x80) !== 0, op = b[0] & 0x0f, masked = (b[1] & 0x80) !== 0;
      let len = b[1] & 0x7f, off = 2;
      if (len === 126) { if (b.length < 4) return; len = b.readUInt16BE(2); off = 4; }
      else if (len === 127) {
        if (b.length < 10) return;
        if (b.readUInt32BE(2) !== 0) { this.close(1009); return; }
        len = b.readUInt32BE(6); off = 10;
      }
      if (len > MAX_FRAME) { this.close(1009); return; }
      if (!masked) { this.close(1002); return; }          // clients must mask (RFC 6455 5.1)
      if (b.length < off + 4 + len) return;
      const mask = b.subarray(off, off + 4);
      const payload = Buffer.from(b.subarray(off + 4, off + 4 + len));
      for (let i = 0; i < payload.length; i++) payload[i] ^= mask[i & 3];
      this.buf = b.subarray(off + 4 + len);
      this.frame(fin, op, payload);
    }
  }

  frame(fin, op, payload) {
    if (op === 0x8) { this.close(1000); return; }                       // close
    if (op === 0x9) { this.write(0xA, payload); return; }               // ping -> pong
    if (op === 0xA) return;                                             // pong
    if (op === 0x1 || op === 0x2) {
      if (this.frags) { this.close(1002); return; }
      if (fin) { this.deliver(payload); return; }
      this.frags = [payload];
      return;
    }
    if (op === 0x0) {                                                   // continuation
      if (!this.frags) { this.close(1002); return; }
      this.frags.push(payload);
      const total = this.frags.reduce((n, f) => n + f.length, 0);
      if (total > MAX_FRAME) { this.close(1009); return; }
      if (fin) { const all = Buffer.concat(this.frags); this.frags = null; this.deliver(all); }
      return;
    }
    this.close(1002);
  }

  deliver(payload) {
    let msg;
    try { msg = JSON.parse(payload.toString('utf8')); } catch (e) { return; }
    if (msg && typeof msg === 'object') this.onMessage(this, msg);
  }

  write(op, payload) {
    if (this.closed || this.socket.destroyed) return;
    if (this.socket.writableLength > 1 << 20) { this.socket.destroy(); return; }   // not reading: drop it
    const n = payload.length;
    let head;
    if (n < 126) { head = Buffer.alloc(2); head[1] = n; }
    else if (n < 65536) { head = Buffer.alloc(4); head[1] = 126; head.writeUInt16BE(n, 2); }
    else { head = Buffer.alloc(10); head[1] = 127; head.writeUInt32BE(0, 2); head.writeUInt32BE(n, 6); }
    head[0] = 0x80 | op;
    this.socket.write(Buffer.concat([head, payload]));
  }

  send(obj) { this.write(0x1, Buffer.from(typeof obj === 'string' ? obj : JSON.stringify(obj), 'utf8')); }
  ping() { this.write(0x9, Buffer.alloc(0)); }

  close(code) {
    if (this.closed) return;
    const b = Buffer.alloc(2); b.writeUInt16BE(code || 1000, 0);
    this.write(0x8, b);
    this.closed = true;
    this.socket.end();
    setTimeout(() => this.socket.destroy(), 500).unref();
    this.finish();
  }

  finish() {
    if (this.done) return;
    this.done = true;
    this.closed = true;
    this.onClose(this);
  }
}

/* ---------------- rooms ---------------- */

const rooms = new Map();         // name -> { name, players: Map<id, P>, tod0, t0 }
const conns = new Set();
let nextId = 1;

function num(v, lo, hi, def) {
  v = Number(v);
  if (!isFinite(v)) return def;
  return Math.min(hi, Math.max(lo, v));
}
function cleanText(s, max) {
  return String(s == null ? '' : s).replace(/[\u0000-\u001f\u007f\u2028\u2029]/g, '').replace(/\s+/g, ' ').trim().slice(0, max);
}
function cleanRoom(s) {
  const r = String(s || '').toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 24);
  return r || 'main';
}
function roomTod(room) { return (room.tod0 + (Date.now() - room.t0) / 1000 / CFG.DAY_LENGTH) % 1; }

function getRoom(name) {
  let r = rooms.get(name);
  if (!r) { r = { name: name, players: new Map(), tod0: 0.56, t0: Date.now() }; rooms.set(name, r); }
  return r;
}

function broadcast(room, obj, except) {
  const s = JSON.stringify(obj);
  for (const p of room.players.values()) if (p !== except) p.conn.send(s);
}

function scoreList(room) {
  return Array.from(room.players.values()).map((p) => ({ id: p.id, name: p.name, color: p.color, k: p.kills, d: p.deaths, ping: p.ping }));
}
function sendScores(room) { broadcast(room, { t: 'scores', list: scoreList(room) }); }

// Only well-formed numbers and short strings get relayed to other players.
function cleanState(s) {
  if (!s || typeof s !== 'object') return null;
  const W = CFG.WORLD_W * CFG.TILE, H = CFG.WORLD_H * CFG.TILE;
  const out = {
    x: num(s.x, -2000, W + 2000, 0), y: num(s.y, -2000, H + 2000, 0), a: num(s.a, -10, 10, 0),
    hp: num(s.hp, 0, 1000, 100) | 0, f: num(s.f, 0, 7, 1) | 0, pc: num(s.pc, 0, 2, 0)
  };
  const c = s.c;
  if (c && typeof c === 'object') {
    out.c = {
      k: cleanText(c.k, 24), ty: CAR_TYPES[c.ty] ? c.ty : 'sedan',
      co: /^#[0-9a-fA-F]{6}$/.test(c.co) ? c.co : '#9aa7b5',
      x: num(c.x, -2000, W + 2000, 0), y: num(c.y, -2000, H + 2000, 0), a: num(c.a, -10, 10, 0),
      vx: num(c.vx, -2000, 2000, 0), vy: num(c.vy, -2000, 2000, 0), sp: num(c.sp, -2000, 2000, 0),
      st: num(c.st, -1, 1, 0), th: num(c.th, -1, 1, 0), hb: c.hb ? 1 : 0,
      hp: num(c.hp, 0, 1000, 100) | 0, mh: num(c.mh, 1, 1000, 100) | 0
    };
  }
  return out;
}

function join(conn, msg) {
  if (num(msg.v, 0, 1e6, 0) !== MP.PROTO) {
    conn.send({ t: 'error', msg: 'Version mismatch: this server runs protocol ' + MP.PROTO + '. Reload the page.' });
    conn.close(1008);
    return;
  }
  const room = getRoom(cleanRoom(msg.room));
  if (room.players.size >= MP.MAX_PLAYERS) {
    conn.send({ t: 'error', msg: 'Room "' + room.name + '" is full (' + MP.MAX_PLAYERS + ' players)' });
    conn.close(1008);
    return;
  }
  const used = new Set(Array.from(room.players.values()).map((p) => p.color));
  const color = MP.COLORS.find((c) => !used.has(c)) || MP.COLORS[room.players.size % MP.COLORS.length];
  let name = cleanText(msg.name, 16) || 'Player';
  const names = new Set(Array.from(room.players.values()).map((p) => p.name.toLowerCase()));
  if (names.has(name.toLowerCase())) {
    let n = 2;
    while (names.has((name.slice(0, 13) + ' ' + n).toLowerCase())) n++;
    name = name.slice(0, 13) + ' ' + n;
  }
  const P = {
    id: nextId++, conn: conn, name: name, color: color, room: room,
    state: null, kills: 0, deaths: 0, ping: -1, chatTimes: []
  };
  conn.player = P;
  room.players.set(P.id, P);
  conn.send({
    t: 'welcome', id: P.id, name: P.name, color: P.color, room: room.name, tod: roomTod(room),
    players: Array.from(room.players.values()).filter((o) => o !== P).map((o) => ({ id: o.id, name: o.name, color: o.color }))
  });
  broadcast(room, { t: 'join', id: P.id, name: P.name, color: P.color }, P);
  sendScores(room);
  log('join  ' + P.name + ' (#' + P.id + ') room "' + room.name + '" from ' + conn.ip + ', ' + room.players.size + ' in room');
}

function leave(conn) {
  conns.delete(conn);
  const P = conn.player;
  if (!P) return;
  conn.player = null;
  const room = P.room;
  room.players.delete(P.id);
  broadcast(room, { t: 'leave', id: P.id });
  if (room.players.size === 0) rooms.delete(room.name);
  else sendScores(room);
  log('leave ' + P.name + ' (#' + P.id + ') room "' + room.name + '", ' + room.players.size + ' left');
}

function onMessage(conn, msg) {
  // simple flood guard: at most 120 messages a second per connection
  const t = Date.now();
  if (!conn.rateT || t - conn.rateT > 1000) { conn.rateT = t; conn.rateN = 0; }
  if (++conn.rateN > 120) return;

  const P = conn.player;
  if (!P) { if (msg.t === 'hello') join(conn, msg); return; }
  const room = P.room;
  switch (msg.t) {
    case 's':
      P.state = cleanState(msg.s);
      break;
    case 'hit': {
      const target = room.players.get(num(msg.to, 0, 1e9, 0));
      if (!target || target === P) break;
      target.conn.send({
        t: 'hit', from: P.id, dmg: num(msg.dmg, 0, 100, 0) | 0,
        kx: num(msg.kx, -600, 600, 0), ky: num(msg.ky, -600, 600, 0),
        k: msg.k === 'car' ? 'car' : 'punch'
      });
      break;
    }
    case 'died': {
      P.deaths++;
      const killer = room.players.get(num(msg.by, 0, 1e9, 0));
      if (killer && killer !== P) killer.kills++;
      const k = msg.k === 'car' || msg.k === 'punch' ? msg.k : '';
      broadcast(room, { t: 'kill', killer: killer && killer !== P ? killer.id : 0, victim: P.id, k: k });
      sendScores(room);
      break;
    }
    case 'chat': {
      P.chatTimes = P.chatTimes.filter((c) => t - c < 5000);
      if (P.chatTimes.length >= 5) break;                 // 5 lines per 5 seconds
      const text = cleanText(msg.text, 160);
      if (!text) break;
      P.chatTimes.push(t);
      broadcast(room, { t: 'chat', id: P.id, name: P.name, color: P.color, text: text });
      break;
    }
    case 'ping':
      P.ping = num(msg.p, -1, 99999, -1) | 0;
      conn.send({ t: 'pong', c: num(msg.c, -1e15, 1e15, 0) });
      break;
  }
}

// 20 times a second every player gets everyone else's latest state.
function tick() {
  for (const room of rooms.values()) {
    const parts = [];
    for (const p of room.players.values()) if (p.state) parts.push([p.id, JSON.stringify(p.state)]);
    const tod = roomTod(room);
    for (const p of room.players.values()) {
      let body = '';
      for (const q of parts) if (q[0] !== p.id) body += (body ? ',' : '') + '[' + q[0] + ',' + q[1] + ']';
      p.conn.send('{"t":"snap","tod":' + tod.toFixed(5) + ',"ps":[' + body + ']}');
    }
  }
}

function heartbeat() {
  const t = Date.now();
  for (const c of conns) {
    if (!c.player && t - c.opened > HELLO_TIMEOUT) { c.close(1008); continue; }
    if (t - c.lastSeen > IDLE_TIMEOUT) { c.close(1001); continue; }
    c.ping();
  }
  for (const room of rooms.values()) sendScores(room);
}

function log(s) { if (!process.env.NCC_QUIET) console.log(new Date().toISOString().slice(11, 19) + '  ' + s); }

/* ---------------- server ---------------- */

function handleUpgrade(req, socket) {
  let pathname = '';
  try { pathname = new URL(req.url, 'http://x').pathname; } catch (e) { /* bad url */ }
  const key = req.headers['sec-websocket-key'];
  if (pathname !== '/ws' || !key || String(req.headers.upgrade || '').toLowerCase() !== 'websocket' ||
      req.headers['sec-websocket-version'] !== '13' || conns.size >= MAX_CONNECTIONS) {
    socket.end('HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n');
    return;
  }
  const accept = crypto.createHash('sha1').update(key + WS_GUID).digest('base64');
  socket.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n' +
               'Sec-WebSocket-Accept: ' + accept + '\r\n\r\n');
  const conn = new Conn(socket, req.socket.remoteAddress, onMessage, leave);
  conn.opened = Date.now();
  conns.add(conn);
}

function start(opts) {
  opts = opts || {};
  const server = http.createServer(serveStatic);
  server.on('upgrade', handleUpgrade);
  const tickT = setInterval(tick, TICK_MS);
  const beatT = setInterval(heartbeat, 10000);
  server.on('close', () => { clearInterval(tickT); clearInterval(beatT); });
  server.listen(opts.port, opts.host, () => {
    if (opts.onListening) opts.onListening(server);
  });
  server.closeAll = () => { for (const c of conns) c.close(1001); server.close(); };
  return server;
}

module.exports = { start: start };

if (require.main === module) {
  const port = +(argValue('port') || process.env.PORT || MP.PORT);
  const host = argValue('host') || process.env.HOST || '0.0.0.0';
  const server = start({
    port: port, host: host,
    onListening: () => {
      const lan = [];
      const nets = os.networkInterfaces();
      for (const name in nets) for (const a of nets[name] || []) if (a.family === 'IPv4' && !a.internal) lan.push(a.address);
      console.log('NEON COAST CITY server');
      console.log('  play here:   http://localhost:' + port);
      for (const a of lan) console.log('  on the LAN:  http://' + a + ':' + port);
      console.log('  WebSocket:   ws://<address>:' + port + '/ws   (rooms of up to ' + MP.MAX_PLAYERS + ')');
      console.log('Ctrl+C to stop.');
    }
  });
  server.on('error', (e) => {
    console.error(e.code === 'EADDRINUSE' ? 'Port ' + port + ' is already in use. Try --port 8081.' : e.message);
    process.exit(1);
  });
  process.on('SIGINT', () => { console.log('\nShutting down.'); server.closeAll(); setTimeout(() => process.exit(0), 300).unref(); });
}
