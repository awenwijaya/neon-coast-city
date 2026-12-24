'use strict';
/* NEON COAST CITY - title screen: DOM menu over a live 3D "attract mode":
   a cinematic camera that cuts between dolly / drone shots of the city at
   different times of day. Global Title. Game owns the state machine.
   Menu: Continue, New Game, Split Screen (two players, one screen), Online
   (a panel for name / server / room), Controls. */
var Title = (function () {
  var api = {};
  var open = false, items = [], sel = 0, panel = false, onlineOpen = false, connecting = false;
  var onPick = null;
  var op = {};                 // online panel elements
  var shot = 0, shotT = 0, fading = false;
  var root = null, menu = null, ctrl = null, fade = null, caption = null;

  // Cinematic shots: f(t) fills eye / look-at ([x, height, y], map units) for t in 0..1.
  var TL = CFG.TILE;
  function lerp(a, b, t) { return a + (b - a) * t; }
  var SHOTS = [
    { name: 'KUTA', tod: 0.727, dur: 14, fov: 0.85, f: function (t, e, a) {          // low over the surf into the sunset
      e[0] = lerp(106.5, 104.5, t) * TL; e[1] = lerp(26, 34, t); e[2] = lerp(122, 134, t) * TL;
      a[0] = e[0] - 420; a[1] = 20; a[2] = e[2] + 420;
    } },
    { name: 'MOUNT AGUNG', tod: 0.3, dur: 15, fov: 0.8, f: function (t, e, a) {      // sunrise over the rice fields
      e[0] = lerp(160, 166, t) * TL; e[1] = lerp(150, 190, t); e[2] = lerp(86, 80, t) * TL;
      a[0] = 183 * TL; a[1] = 260; a[2] = 57 * TL;
    } },
    { name: '', tod: 0.925, dur: 14, fov: 0.95, f: function (t, e, a) {              // Denpasar at night, street level
      e[0] = 126.6 * TL; e[1] = 17; e[2] = lerp(118, 102, t) * TL;
      a[0] = 127.4 * TL; a[1] = 34; a[2] = e[2] - 520;
    } },
    { name: 'BENOA TOLL ROAD', tod: 0.776, dur: 14, fov: 0.75, f: function (t, e, a) {
      e[0] = lerp(131, 129, t) * TL; e[1] = lerp(44, 60, t); e[2] = lerp(158, 150, t) * TL;
      a[0] = 126 * TL; a[1] = 30; a[2] = 126 * TL;
    } },
    { name: 'TANAH LOT', tod: 0.735, dur: 14, fov: 0.7, f: function (t, e, a) {      // the sea temple in silhouette
      var g = lerp(0.75, 0.2, t);
      e[0] = 81.5 * TL + Math.cos(g) * 215; e[1] = lerp(34, 48, t); e[2] = 101 * TL + Math.sin(g) * 215;
      a[0] = 81.5 * TL; a[1] = 60; a[2] = 101 * TL;
    } }
  ];
  var E = [0, 0, 0], A = [0, 0, 0];

  function $(id) { return document.getElementById(id); }

  function render() {
    if (!menu) return;
    menu.innerHTML = '';
    for (var i = 0; i < items.length; i++) {
      var li = document.createElement('li');
      li.textContent = items[i].label;
      li.className = i === sel ? 'sel' : '';
      li.setAttribute('data-i', i);
      li.addEventListener('mouseenter', function (e) { sel = +e.currentTarget.getAttribute('data-i'); mark(); });
      li.addEventListener('click', function (e) { sel = +e.currentTarget.getAttribute('data-i'); activate(); });
      menu.appendChild(li);
    }
  }
  function mark() {
    var lis = menu ? menu.children : [];
    for (var i = 0; i < lis.length; i++) lis[i].className = i === sel ? 'sel' : '';
  }

  function activate() {
    var it = items[sel];
    if (!it) return;
    if (it.act === 'controls') { setPanel(true); return; }
    if (it.act === 'online') { setOnline(true); return; }
    if (onPick) onPick(it.act);
  }

  /* ---------------- online panel ---------------- */

  function defaultServer() {
    var loc = typeof location !== 'undefined' ? location : null;
    if (loc && /^https?:$/.test(loc.protocol) && loc.host) return (loc.protocol === 'https:' ? 'wss://' : 'ws://') + loc.host + '/ws';
    return 'ws://localhost:' + CFG.MP.PORT + '/ws';
  }
  // "192.168.1.5:8080", "http://host:8080" or "ws://host:8080/ws" all work.
  function normServer(s) {
    s = String(s || '').trim();
    if (!s) return defaultServer();
    if (/^https?:\/\//i.test(s)) s = s.replace(/^http/i, 'ws');
    if (!/^wss?:\/\//i.test(s)) s = 'ws://' + s;
    var m = /^(wss?:\/\/[^\/?#]+)(\/[^?#]*)?/i.exec(s);
    if (m && (!m[2] || m[2] === '/')) s = m[1] + '/ws';
    return s;
  }
  api.normServer = normServer;

  function loadPrefs() {
    var pr = {};
    try { pr = JSON.parse(localStorage.getItem(CFG.MP.PREFS_KEY) || '{}') || {}; } catch (e) { pr = {}; }
    return pr;
  }
  function savePrefs(pr) { try { localStorage.setItem(CFG.MP.PREFS_KEY, JSON.stringify(pr)); } catch (e) { /* no storage */ } }

  function opStatus(msg, kind) {
    if (!op.status) return;
    op.status.textContent = msg || '';
    op.status.className = kind || '';
  }

  function setOnline(on) {
    onlineOpen = on;
    if (!op.root) return;
    op.root.className = on ? '' : 'hidden';
    if (root) root.classList.toggle('panel-open', on || panel);
    if (on) {
      var pr = loadPrefs(), q = null;
      try { q = typeof location !== 'undefined' ? new URLSearchParams(location.search) : null; } catch (e) { q = null; }
      op.name.value = pr.name || ('Player' + (100 + Math.floor(Math.random() * 900)));
      op.server.value = (q && q.get('server')) || pr.server || defaultServer();
      op.room.value = (q && q.get('room')) || pr.room || 'main';
      opStatus(typeof location !== 'undefined' && location.protocol === 'file:'
        ? 'Start the server with  node server/server.js  (it also serves the game).' : '', 'hint');
      setTimeout(function () { op.name.focus(); op.name.select(); }, 30);
    } else {
      if (connecting && typeof Net !== 'undefined') Net.disconnect();
      connecting = false;
      if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
    }
  }

  function connect() {
    if (connecting || !onPick) return;
    var name = op.name.value.replace(/\s+/g, ' ').trim().slice(0, 16);
    if (!name) { opStatus('Pick a name first.', 'error'); op.name.focus(); return; }
    var url = normServer(op.server.value);
    var roomName = op.room.value.toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 24) || 'main';
    op.server.value = url; op.room.value = roomName;
    savePrefs({ name: name, server: url, room: roomName });
    if (typeof location !== 'undefined' && location.protocol === 'https:' && /^ws:/i.test(url)) {
      opStatus('This page is on https: the server address must start with wss://', 'error');
      return;
    }
    connecting = true;
    opStatus('Connecting to ' + url + ' ...', 'busy');
    onPick('online', { url: url, name: name, room: roomName }, function (st, msg) {
      if (!onlineOpen) return;
      connecting = false;
      if (st === 'online') opStatus('Connected. Loading the city...', 'ok');
      else opStatus(msg || 'Could not connect.', 'error');
    });
  }

  function setPanel(on) {
    panel = on;
    if (ctrl) ctrl.className = on ? '' : 'hidden';
    if (root) root.classList.toggle('panel-open', on);
  }

  api.init = function (pick) {
    onPick = pick;
    root = $('title'); menu = $('menu'); ctrl = $('controls-panel'); fade = $('fade'); caption = $('title-caption');
    var back = $('controls-back');
    if (back) back.addEventListener('click', function () { setPanel(false); });
    op.root = $('online-panel'); op.name = $('op-name'); op.server = $('op-server'); op.room = $('op-room');
    op.status = $('op-status');
    if (op.root) {
      $('op-connect').addEventListener('click', connect);
      $('op-back').addEventListener('click', function () { setOnline(false); });
      [op.name, op.server, op.room].forEach(function (inp) {
        inp.addEventListener('keydown', function (e) {
          e.stopPropagation();
          if (e.key === 'Enter') { e.preventDefault(); connect(); }
          else if (e.key === 'Escape') { e.preventDefault(); setOnline(false); }
        });
      });
    }
  };

  api.show = function (hasSave) {
    items = [];
    if (hasSave) items.push({ label: 'Continue', act: 'continue' });
    items.push({ label: 'New Game', act: 'new' });
    items.push({ label: 'Split Screen', act: 'split' });
    items.push({ label: 'Online', act: 'online' });
    items.push({ label: 'Controls', act: 'controls' });
    sel = 0; open = true;
    setPanel(false);
    setOnline(false);
    render();
    if (root) { root.classList.remove('hidden'); root.classList.add('show'); }
    startShot(Math.floor(Math.random() * SHOTS.length));
  };

  api.hide = function () {
    open = false;
    onlineOpen = false; connecting = false;
    if (op.root) op.root.className = 'hidden';
    if (root) { root.classList.add('hidden'); root.classList.remove('show'); }
  };

  api.isOpen = function () { return open; };
  api.cut = function (i) { startShot(i); };

  function startShot(i) {
    shot = i % SHOTS.length; shotT = 0; fading = false;
    if (typeof Render !== 'undefined' && Render.warmChunks) Render.warmChunks();
    if (fade) fade.style.opacity = '0';
    var s = SHOTS[shot];
    s.f(0.5, E, A);
    if (caption) {
      var name = s.name || World.getDistrictName(A[0], A[2]);
      var hrs = s.tod * 24, h = Math.floor(hrs), m = Math.floor((hrs - h) * 60);
      var ap = h >= 12 ? 'PM' : 'AM', h12 = h % 12 || 12;
      caption.textContent = name + '  \u00b7  ' + h12 + ':' + (m < 10 ? '0' : '') + m + ' ' + ap;
    }
  }

  // Advances the menu + camera; returns the time of day to render with.
  api.update = function (dt) {
    if (!open) return 0.7;
    var up = Input.wasPressed('ArrowUp') || Input.wasPressed('KeyW');
    var dn = Input.wasPressed('ArrowDown') || Input.wasPressed('KeyS');
    var go = Input.wasPressed('Enter') || Input.wasPressed('Space');
    var esc = Input.wasPressed('Escape') || Input.wasPressed('Backspace');
    if (onlineOpen) {
      if (esc) setOnline(false);
      else if (go) connect();
    } else if (panel) {
      if (go || esc) setPanel(false);
    } else {
      if (up) { sel = (sel + items.length - 1) % items.length; mark(); }
      if (dn) { sel = (sel + 1) % items.length; mark(); }
      if (go) activate();
    }

    var s = SHOTS[shot];
    shotT += dt;
    var t = Math.min(1, shotT / s.dur);
    var e = t * t * (3 - 2 * t) * 0.6 + t * 0.4;
    s.f(e, E, A);
    Camera.setShot(E[0], E[1], E[2], A[0], A[1], A[2], s.fov);
    if (!fading && shotT > s.dur - 0.9) { fading = true; if (fade) fade.style.opacity = '1'; }
    if (shotT >= s.dur) startShot(shot + 1);
    return s.tod;
  };

  return api;
})();
