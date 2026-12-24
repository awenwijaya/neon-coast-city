'use strict';
/* NEON COAST CITY - title screen: DOM menu over a live 3D "attract mode":
   a cinematic camera that cuts between dolly / drone shots of the city at
   different times of day. Global Title. Game owns the state machine. */
var Title = (function () {
  var api = {};
  var open = false, items = [], sel = 0, panel = false;
  var onPick = null;
  var shot = 0, shotT = 0, fading = false;
  var root = null, menu = null, ctrl = null, fade = null, caption = null;

  // Cinematic shots: f(t) fills eye / look-at ([x, height, y], map units) for t in 0..1.
  var TL = CFG.TILE;
  function lerp(a, b, t) { return a + (b - a) * t; }
  var SHOTS = [
    { name: 'OCEAN DRIVE', tod: 0.727, dur: 14, fov: 0.85, f: function (t, e, a) {   // beach dolly into the sunset
      e[0] = lerp(122, 96, t) * TL; e[1] = lerp(20, 30, t); e[2] = 145.2 * TL;
      a[0] = e[0] - 640; a[1] = 46; a[2] = 139 * TL;
    } },
    { name: '', tod: 0.69, dur: 15, fov: 0.8, f: function (t, e, a) {                // downtown drone orbit
      var cx = 86.8 * TL, cy = 61.6 * TL, ang = lerp(0.55, 1.15, t), r = lerp(2300, 2050, t);
      e[0] = cx + Math.cos(ang) * r; e[1] = lerp(1250, 1100, t); e[2] = cy + Math.sin(ang) * r;
      a[0] = cx; a[1] = 220; a[2] = cy;
    } },
    { name: '', tod: 0.925, dur: 14, fov: 0.95, f: function (t, e, a) {              // downtown at night, street level
      e[0] = 84.6 * TL; e[1] = 17; e[2] = lerp(82, 66, t) * TL;
      a[0] = 85.4 * TL; a[1] = 44; a[2] = e[2] - 520;
    } },
    { name: 'BAY BRIDGE', tod: 0.776, dur: 14, fov: 0.75, f: function (t, e, a) {    // bridge, blue hour skyline
      e[0] = (World.BRIDGE_X + 1) * TL + lerp(-10, 10, t); e[1] = lerp(34, 44, t); e[2] = lerp(158, 151, t) * TL;
      a[0] = 82 * TL; a[1] = lerp(170, 150, t); a[2] = 70 * TL;
    } },
    { name: '', tod: 0.345, dur: 13, fov: 0.85, f: function (t, e, a) {              // morning drone over the palms
      e[0] = lerp(26, 50, t) * TL; e[1] = lerp(190, 150, t); e[2] = lerp(16, 36, t) * TL;
      a[0] = e[0] + 13 * TL; a[1] = 10; a[2] = e[2] + 16 * TL;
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
    if (onPick) onPick(it.act);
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
  };

  api.show = function (hasSave) {
    items = [];
    if (hasSave) items.push({ label: 'Continue', act: 'continue' });
    items.push({ label: 'New Game', act: 'new' });
    items.push({ label: 'Controls', act: 'controls' });
    sel = 0; open = true;
    setPanel(false);
    render();
    if (root) { root.classList.remove('hidden'); root.classList.add('show'); }
    startShot(Math.floor(Math.random() * SHOTS.length));
  };

  api.hide = function () {
    open = false;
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
    if (panel) {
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
