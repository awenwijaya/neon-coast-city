'use strict';
/* NEON COAST CITY - online multiplayer client. Global Net.
   Talks to server/server.js over a WebSocket. Every client runs its own city
   (traffic, pedestrians, police, missions); only the players are shared:
     - each client sends its player (and the car it drives) 20 times a second
     - other players are drawn INTERP_MS in the past, blended between updates
     - a car another player drives is a proxy in Vehicles.list (remote: true):
       moved from here, no local physics, an immovable obstacle for local cars.
       Parked cars are the same on every client (seeded), so a parked car
       someone takes is that very car here too.
     - hits are decided by the attacker and applied by the victim; the victim
       reports its death so the server can keep score.
   Time of day comes from the server so everyone sees the same sky. */
var Net = (function () {
  var api = {};
  var MP = CFG.MP;
  var ws = null, status = 'offline', lastError = '';
  var myId = 0, myName = '', myColor = MP.COLORS[0], room = 'main';
  var onStatus = null, connTimer = null;
  var remotes = {}, list = [];
  var sendAcc = 0, pingAcc = 0, ping = -1;
  var chat = [], feed = [], scores = [];
  var srvTod = null, srvTodAt = 0;
  var hitsIn = [];
  var proxies = {};          // netKey -> local car standing in for that car
  var abandoned = [];        // proxy cars an online player got out of
  var chatOpen = false, chatBox = null, chatInput = null, chatClosedT = -1e9;
  var joinedAt = 0, simT = 0;

  api.list = list;

  function now() { return (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now(); }
  api.now = now;

  function send(m) {
    if (!ws || ws.readyState !== 1) return;
    try { ws.send(JSON.stringify(m)); } catch (e) { /* closing */ }
  }

  function r1(v) { return Math.round(v * 10) / 10; }
  function r3(v) { return Math.round(v * 1000) / 1000; }
  function nameOf(id) {
    if (id === myId) return myName;
    return remotes[id] ? remotes[id].name : 'Someone';
  }
  function colorOf(id) {
    if (id === myId) return myColor;
    return remotes[id] ? remotes[id].color : '#ffffff';
  }
  function pushFeed(text, color) {
    feed.unshift({ text: text, color: color || '#ffffff', t: now() });
    if (feed.length > 6) feed.pop();
  }

  /* ---------------- other players ---------------- */

  function addRemote(info) {
    if (!info || info.id === myId) return null;
    var R = remotes[info.id];
    if (!R) {
      R = {
        id: info.id, name: '', color: '#ffffff', look: null, remote: true,
        x: 0, y: 0, angle: 0, hp: 100, alive: true, frozen: false, downT: 0, punchCd: 0,
        inCar: null, car: null, buf: [], hitCd: 0, seen: false
      };
      remotes[info.id] = R;
      list.push(R);
    }
    R.name = String(info.name || 'Player');
    R.color = info.color || '#ffffff';
    R.look = (typeof Models !== 'undefined' && Models.playerVariant) ? Models.playerVariant(R.name, R.color) : null;
    return R;
  }

  function removeRemote(id) {
    var R = remotes[id];
    if (!R) return;
    release(R);
    delete remotes[id];
    var i = list.indexOf(R);
    if (i >= 0) list.splice(i, 1);
  }

  function inPool(car) { return typeof Vehicles !== 'undefined' && Vehicles.list.indexOf(car) >= 0; }

  // A local car to stand in for the car another player drives.
  function acquire(R, cs) {
    var car = null, key = cs.k, m;
    if ((m = /^p(\d+)$/.exec(key))) {                       // a parked car: the same one exists here
      var pc = Vehicles.findParked(+m[1]);
      if (pc && pc.driver !== 'player' && (!pc.remote || pc.remoteOwner === R.id)) car = pc;
    } else if ((m = /^(\d+):(\d+)$/.exec(key)) && +m[1] === myId) {   // a car of ours they took over
      for (var i = 0; i < Vehicles.list.length; i++) {
        var oc = Vehicles.list[i];
        if (oc.active && oc._id === +m[2] && oc.driver !== 'player' && !oc.remote) { car = oc; break; }
      }
    }
    if (!car) {
      var q = proxies[key];
      if (q && q.active && inPool(q) && q.driver !== 'player' && (!q.remote || q.remoteOwner === R.id)) car = q;
    }
    if (!car) car = Vehicles.spawnCar(CFG.VEH[cs.ty] ? cs.ty : 'sedan', cs.x, cs.y, cs.a, { color: cs.co });
    if (!car) return null;
    if (car.driver && car.driver !== 'player' && car.driver !== 'remote' && typeof NPC !== 'undefined') NPC.ejectDriver(car, null);
    car.remote = true; car.driver = 'remote'; car.remoteOwner = R.id; car.netKey = key;
    car.ai = null; car.isTraffic = false; car.isPolice = false; car.owner = null;
    for (var a = abandoned.length - 1; a >= 0; a--) if (abandoned[a].car === car) abandoned.splice(a, 1);
    proxies[key] = car;
    R.car = car;
    return car;
  }

  // They got out: the car stays where they left it, as an ordinary parked car.
  function release(R) {
    var car = R.car;
    R.car = null; R.inCar = null;
    if (!car || !car.remote || car.remoteOwner !== R.id) return;
    car.remote = false; car.driver = null; car.remoteOwner = null;
    car.throttle = 0; car.steerInput = 0; car.handbrake = false;
    if (car.parkIdx < 0) abandoned.push({ car: car, t: simT });
  }

  function lerp(a, b, k) { return a + (b - a) * k; }
  function lerpA(a, b, k) {
    var d = b - a;
    while (d > Math.PI) d -= Math.PI * 2;
    while (d < -Math.PI) d += Math.PI * 2;
    return a + d * k;
  }

  // Moves one remote player (and their car) to where they were INTERP_MS ago.
  function applyRemote(R, dt) {
    var b = R.buf;
    if (R.hitCd > 0) R.hitCd -= dt;
    if (R.punchCd > 0) R.punchCd -= dt;
    if (!b.length) return;
    var rt = now() - MP.INTERP_MS;
    while (b.length > 2 && b[1].t <= rt) b.shift();
    var A = b[0], B = b.length > 1 ? b[1] : null, k = 0, ext = 0;
    if (B) {
      if (rt >= B.t) { A = B; B = null; ext = Math.min(0.15, (rt - A.t) / 1000); }
      else if (rt > A.t) k = (rt - A.t) / Math.max(1, B.t - A.t);
    }
    var s = A.s, s2 = B ? B.s : null;
    if (s2 && Math.abs(s2.x - s.x) + Math.abs(s2.y - s.y) > 300) { s = s2; s2 = null; k = 0; }   // respawn / teleport
    R.seen = true;
    R.x = s2 ? lerp(s.x, s2.x, k) : s.x;
    R.y = s2 ? lerp(s.y, s2.y, k) : s.y;
    R.angle = s2 ? lerpA(s.a, s2.a, k) : s.a;
    var cur = s2 && k >= 0.5 ? s2 : s;
    R.hp = cur.hp; R.alive = !!(cur.f & 1); R.downT = (cur.f & 2) ? 1 : 0; R.frozen = !!(cur.f & 4);
    if (cur !== R._lastS) { R._lastS = cur; R.punchCd = cur.pc || 0; }

    var cs = cur.c;
    if (!cs) { if (R.car) release(R); return; }
    var car = R.car;
    if (!car || !car.active || !car.remote || car.remoteOwner !== R.id || car.netKey !== cs.k || !inPool(car)) {
      if (car) release(R);
      car = acquire(R, cs);
      if (!car) return;
    }
    var c1 = s.c && s.c.k === cs.k ? s.c : cs, c2 = s2 && s2.c && s2.c.k === cs.k ? s2.c : null;
    Vehicles.setType(car, CFG.VEH[cs.ty] ? cs.ty : car.type);
    car.color = cs.co || car.color;
    if (c2) {
      car.x = lerp(c1.x, c2.x, k); car.y = lerp(c1.y, c2.y, k); car.angle = lerpA(c1.a, c2.a, k);
      car.vx = lerp(c1.vx, c2.vx, k); car.vy = lerp(c1.vy, c2.vy, k); car.speed = lerp(c1.sp, c2.sp, k);
    } else {
      car.x = c1.x + c1.vx * ext; car.y = c1.y + c1.vy * ext; car.angle = c1.a;
      car.vx = c1.vx; car.vy = c1.vy; car.speed = c1.sp;
    }
    car.steerInput = cs.st || 0; car.throttle = cs.th || 0; car.handbrake = !!cs.hb;
    var was = car.hp;
    car.maxHp = cs.mh || car.maxHp; car.hp = cs.hp;
    if (was > 0 && car.hp <= 0) {
      if (typeof Render !== 'undefined' && Render.fxExplode) Render.fxExplode(car.x, car.y);
      if (typeof AudioSys !== 'undefined' && AudioSys.crash) AudioSys.crash(0.6);
    }
    car.smoke = car.hp < car.maxHp * 0.4 ? Math.min(1, (car.smoke || 0) + dt * 0.4) : Math.max(0, (car.smoke || 0) - dt * 0.15);
    R.inCar = car;
    R.x = car.x; R.y = car.y;
  }

  // Cars online players left behind fade from the city once nobody here is near them.
  function tidyAbandoned(me) {
    for (var i = abandoned.length - 1; i >= 0; i--) {
      var a = abandoned[i], c = a.car;
      if (!c.active || c.remote || c.driver === 'player' || !inPool(c)) { abandoned.splice(i, 1); continue; }
      var far = !me || U.dist2(c.x, c.y, me.x, me.y) > 1500 * 1500;
      var crowded = abandoned.length > 10;
      if ((simT - a.t > 45 || crowded) && far && !Camera.anyInView(c.x, c.y, 2600)) {
        if (proxies[c.netKey] === c) delete proxies[c.netKey];
        Vehicles.destroyCar(c);
        abandoned.splice(i, 1);
      }
    }
  }

  /* ---------------- messages ---------------- */

  function handle(m) {
    if (!m || typeof m.t !== 'string') return;
    var t = now();
    switch (m.t) {
      case 'welcome':
        myId = m.id; myName = m.name; myColor = m.color; room = m.room;
        srvTod = m.tod; srvTodAt = t;
        status = 'online'; joinedAt = t;
        if (connTimer) { clearTimeout(connTimer); connTimer = null; }
        (m.players || []).forEach(addRemote);
        if (onStatus) onStatus('online', '');
        break;
      case 'error':
        lastError = String(m.msg || 'Server refused the connection');
        break;
      case 'join':
        if (addRemote(m)) pushFeed(m.name + ' joined', m.color);
        break;
      case 'leave':
        if (remotes[m.id]) pushFeed(remotes[m.id].name + ' left', remotes[m.id].color);
        removeRemote(m.id);
        break;
      case 'snap':
        if (typeof m.tod === 'number') { srvTod = m.tod; srvTodAt = t; }
        var ps = m.ps || [];
        for (var i = 0; i < ps.length; i++) {
          var R = remotes[ps[i][0]], st = ps[i][1];
          if (!R || !st) continue;
          R.buf.push({ t: t, s: st });
          if (R.buf.length > 30) R.buf.shift();
        }
        break;
      case 'hit':
        if (remotes[m.from]) hitsIn.push(m);
        break;
      case 'kill':
        var verb = m.k === 'car' ? 'ran over' : (m.k === 'punch' ? 'knocked out' : 'wasted');
        if (m.killer && m.killer !== m.victim) pushFeed(nameOf(m.killer) + '  ' + verb + '  ' + nameOf(m.victim), colorOf(m.killer));
        else pushFeed(nameOf(m.victim) + ' died', colorOf(m.victim));
        break;
      case 'chat':
        chat.push({ id: m.id, name: String(m.name || '?'), color: m.color, text: String(m.text || ''), t: t });
        if (chat.length > 40) chat.shift();
        if (typeof AudioSys !== 'undefined' && AudioSys.pickup && m.id !== myId) AudioSys.pickup();
        break;
      case 'scores':
        scores = Array.isArray(m.list) ? m.list : [];
        break;
      case 'pong':
        if (typeof m.c === 'number') ping = Math.max(0, Math.round(t - m.c));
        break;
    }
  }
  api._recv = handle;                     // test hook: feed a server message

  /* ---------------- connection ---------------- */

  // opts: { url, name, room }; cb(status, message) with status 'online' | 'error' | 'lost'
  api.connect = function (opts, cb) {
    api.disconnect();
    onStatus = cb || null;
    myName = String(opts.name || 'Player').slice(0, 16);
    room = String(opts.room || 'main');
    lastError = '';
    if (typeof WebSocket === 'undefined') { if (onStatus) onStatus('error', 'This browser has no WebSocket support'); return; }
    var sock;
    try { sock = new WebSocket(opts.url); } catch (e) {
      if (onStatus) onStatus('error', 'Bad server address: ' + opts.url);
      return;
    }
    ws = sock;
    status = 'connecting';
    sock.onopen = function () { send({ t: 'hello', v: MP.PROTO, name: myName, room: room }); };
    sock.onmessage = function (e) {
      var m;
      try { m = JSON.parse(e.data); } catch (err) { return; }
      handle(m);
    };
    sock.onclose = function () {
      if (sock !== ws) return;
      var was = status;
      cleanup();
      if (onStatus) {
        if (was === 'online') onStatus('lost', lastError || 'Connection to the server was lost');
        else onStatus('error', lastError || 'Could not reach the server at ' + opts.url);
      }
    };
    sock.onerror = function () { /* onclose follows */ };
    connTimer = setTimeout(function () {
      connTimer = null;
      if (ws === sock && status === 'connecting') { lastError = 'The server did not answer'; try { sock.close(); } catch (e) { /* ignore */ } }
    }, 8000);
  };

  function cleanup() {
    if (connTimer) { clearTimeout(connTimer); connTimer = null; }
    ws = null;
    status = 'offline';
    for (var i = list.length - 1; i >= 0; i--) removeRemote(list[i].id);
    proxies = {}; abandoned.length = 0; hitsIn.length = 0;
    scores = []; srvTod = null; ping = -1;
    api.closeChat();
  }

  api.disconnect = function () {
    var sock = ws;
    cleanup();
    chat.length = 0; feed.length = 0;
    if (sock) { sock.onclose = null; try { sock.close(); } catch (e) { /* ignore */ } }
  };

  api.isOnline = function () { return status === 'online'; };
  api.status = function () { return status; };
  api.myId = function () { return myId; };
  api.myName = function () { return myName; };
  api.myColor = function () { return myColor; };
  api.roomName = function () { return room; };
  api.getPing = function () { return ping; };
  api.getChat = function () { return chat; };
  api.getFeed = function () { return feed; };
  api.getScores = function () { return scores; };
  api.joinedAt = function () { return joinedAt; };

  // Server time of day, advanced locally between updates (null when offline).
  api.tod = function () {
    if (srvTod === null) return null;
    return (srvTod + (now() - srvTodAt) / 1000 / CFG.DAY_LENGTH) % 1;
  };

  // Vehicles.init() wiped the pool: forget every proxy (they are rebuilt next step).
  api.resetWorld = function () {
    proxies = {}; abandoned.length = 0;
    for (var i = 0; i < list.length; i++) { list[i].car = null; list[i].inCar = null; }
  };

  /* ---------------- per simulation step ---------------- */

  // Before physics: place the other players and their cars.
  api.preStep = function (dt, me) {
    if (status !== 'online') return;
    simT += dt;
    for (var i = 0; i < list.length; i++) applyRemote(list[i], dt);
    tidyAbandoned(me);
  };

  function keyFor(c) {
    if (c.parkIdx >= 0) return 'p' + c.parkIdx;
    if (!c.netKey) c.netKey = myId + ':' + c._id;
    return c.netKey;
  }

  // After physics: send our player (and car) at SEND_HZ, ping every 2 s.
  api.postStep = function (dt, me) {
    if (status !== 'online' || !me) return;
    pingAcc += dt;
    if (pingAcc > 2) { pingAcc = 0; send({ t: 'ping', c: now(), p: ping }); }
    sendAcc += dt;
    if (sendAcc < 1 / MP.SEND_HZ - 1e-6) return;
    sendAcc = 0;
    var p = me, c = p.inCar;
    var st = {
      x: r1(p.x), y: r1(p.y), a: r3(p.angle), hp: Math.max(0, Math.round(p.hp)),
      f: (p.alive ? 1 : 0) | (p.downT > 0 ? 2 : 0) | (p.frozen ? 4 : 0),
      pc: Math.max(0, r3(p.punchCd || 0))
    };
    if (c) {
      st.c = {
        k: keyFor(c), ty: c.type, co: c.color, x: r1(c.x), y: r1(c.y), a: r3(c.angle),
        vx: r1(c.vx), vy: r1(c.vy), sp: r1(c.speed), st: r3(c.steerInput || 0), th: r3(c.throttle || 0),
        hb: c.handbrake ? 1 : 0, hp: Math.round(c.hp), mh: c.maxHp
      };
    }
    send({ t: 's', s: st });
  };

  api.sendHit = function (R, dmg, kx, ky, kind) {
    if (!R || status !== 'online') return;
    send({ t: 'hit', to: R.id, dmg: Math.round(dmg), kx: r1(kx || 0), ky: r1(ky || 0), k: kind || 'punch' });
  };
  api.sendDied = function (by, kind) { send({ t: 'died', by: by || 0, k: kind || '' }); };
  api.takeHits = function () { var h = hitsIn.slice(); hitsIn.length = 0; return h; };
  api.remoteById = function (id) { return remotes[id] || null; };

  /* ---------------- chat box ---------------- */

  function buildChat() {
    if (chatBox || typeof document === 'undefined') return;
    chatBox = document.createElement('div');
    chatBox.id = 'chat';
    chatBox.className = 'hidden';
    chatBox.innerHTML = '<span class="chat-label">SAY</span><input id="chat-input" type="text" maxlength="160" autocomplete="off" spellcheck="false" placeholder="Enter to send, Esc to cancel">';
    document.body.appendChild(chatBox);
    chatInput = chatBox.querySelector('input');
    chatInput.addEventListener('keydown', function (e) {
      e.stopPropagation();
      if (e.key === 'Enter') {
        var v = chatInput.value.replace(/\s+/g, ' ').trim();
        if (v) send({ t: 'chat', text: v });
        api.closeChat();
      } else if (e.key === 'Escape') api.closeChat();
    });
    chatInput.addEventListener('keyup', function (e) { e.stopPropagation(); });
  }
  api.openChat = function () {
    if (status !== 'online') return;
    buildChat();
    if (!chatBox) return;
    chatOpen = true;
    if (typeof Input !== 'undefined' && Input.releaseAll) Input.releaseAll();
    chatBox.className = '';
    chatInput.value = '';
    setTimeout(function () { chatInput.focus(); }, 0);
  };
  api.closeChat = function () {
    if (chatOpen) chatClosedT = now();
    chatOpen = false;
    if (chatBox) chatBox.className = 'hidden';
    if (chatInput) chatInput.blur();
  };
  api.isChatOpen = function () { return chatOpen; };
  api.chatClosedAt = function () { return chatClosedT; };

  // Test hook: pretend a server said welcome without a socket.
  api._fakeOnline = function (id, name) {
    myId = id; myName = name || 'Me'; status = 'online'; joinedAt = now(); simT = 0;
  };
  api._fakeOffline = function () { cleanup(); };

  return api;
})();

if (typeof module !== 'undefined' && module.exports) { module.exports = Net; }
