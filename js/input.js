'use strict';
/* NEON COAST CITY - keyboard, mouse + gamepad input. Global Input.
   The classic API (getMove, sprint, enter...) reads every key plus the first
   gamepad: that is what single player and online use. For split screen,
   Input.pad('p1') / Input.pad('p2') give each player their own half of the
   keyboard and their own gamepad. */
var Input = (function () {
  var down = {}, pressed = {};
  var gpAxis = { x: 0, y: 0 }, gpLook = { x: 0, y: 0 }, gpHand = false, gpTrig = 0;
  var initialized = false;
  var mdx = 0, mdy = 0, wheelD = 0, mouseDown = {}, mouseClick = {};
  var locked = false, dragLook = false;
  var split = false;           // split screen: pads own the gamepads (no legacy merge)
  var suppressed = false;      // online pause menu: players stand still
  var padStates = {}, connected = [];

  var BLOCK = { ArrowUp: 1, ArrowDown: 1, ArrowLeft: 1, ArrowRight: 1, Space: 1, Tab: 1, Slash: 1, Quote: 1 };

  function onKeyDown(e) {
    if (e.target && e.target.tagName === 'INPUT') return;   // cheat console / chat is typing
    if (BLOCK[e.code] && e.preventDefault) e.preventDefault();
    if (!down[e.code]) pressed[e.code] = true;
    down[e.code] = true;
  }
  function onKeyUp(e) { down[e.code] = false; }
  function clearAll() { down = {}; mouseDown = {}; }

  // Mouse: pointer-lock look (or drag with the right button), left click = punch.
  function onMouseMove(e) {
    if (locked || dragLook) { mdx += e.movementX || 0; mdy += e.movementY || 0; }
  }
  function onMouseDown(e) {
    if (!mouseDown[e.button]) mouseClick[e.button] = true;
    mouseDown[e.button] = true;
    if (e.button === 2) dragLook = true;
  }
  function onMouseUp(e) { mouseDown[e.button] = false; if (e.button === 2) dragLook = false; }
  function onWheel(e) { wheelD += e.deltaY > 0 ? 1 : (e.deltaY < 0 ? -1 : 0); }

  var api = {};
  api.init = function () {
    if (initialized) return;
    initialized = true;
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', clearAll);
    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mousedown', onMouseDown);
    window.addEventListener('mouseup', onMouseUp);
    window.addEventListener('wheel', onWheel, { passive: true });
    window.addEventListener('contextmenu', function (e) { if (e.preventDefault) e.preventDefault(); });
    if (typeof document !== 'undefined' && document.addEventListener) {
      document.addEventListener('pointerlockchange', function () { locked = !!document.pointerLockElement; });
    }
  };

  api.isLocked = function () { return locked; };
  api.mouseDelta = function () {
    var d = { x: mdx + gpLook.x * 14, y: mdy + gpLook.y * 10 };
    mdx = 0; mdy = 0;
    return d;
  };
  api.wheel = function () { var w = wheelD; wheelD = 0; return w; };
  api.clicked = function (b) { if (mouseClick[b]) { mouseClick[b] = false; return true; } return false; };

  api.isDown = function (code) { return !!down[code]; };
  api.wasPressed = function (code) {
    if (pressed[code]) { pressed[code] = false; return true; }
    return false;
  };
  api.endFrame = function () { pressed = {}; mouseClick = {}; };
  // A text box (chat, cheat console) takes the keyboard: let go of every held
  // key, or one held when it opened stays down (its keyup never reaches us).
  api.releaseAll = function () { clearAll(); pressed = {}; };

  /* ---------------- gamepads ---------------- */

  function dz(v) { v = v || 0; return Math.abs(v) > 0.2 ? v : 0; }
  // Edge-triggered button: true once per press, however long it is held (holding
  // A used to toggle the car every frame) and even if the frame that saw the
  // press ran no simulation step.
  function edge(st, b) {
    if (st.btn[b] && !st.used[b]) { st.used[b] = true; return true; }
    return false;
  }

  function pollGamepad() {
    gpAxis.x = 0; gpAxis.y = 0; gpLook.x = 0; gpLook.y = 0; gpHand = false; gpTrig = 0;
    connected.length = 0;
    if (typeof navigator === 'undefined' || !navigator.getGamepads) return;
    var pads = navigator.getGamepads() || [];
    for (var i = 0; i < pads.length; i++) {
      var gp = pads[i];
      if (!gp || !gp.connected) continue;
      var st = padStates[gp.index] || (padStates[gp.index] = { btn: [], used: [] });
      st.btn = [];
      for (var b = 0; b < gp.buttons.length; b++) {
        st.btn[b] = !!(gp.buttons[b] && gp.buttons[b].pressed);
        if (!st.btn[b]) st.used[b] = false;
      }
      st.ax = dz(gp.axes[0]); st.ay = dz(gp.axes[1]);
      st.lx = dz(gp.axes[2]); st.ly = dz(gp.axes[3]);
      st.rt = gp.buttons[7] ? (gp.buttons[7].value || (gp.buttons[7].pressed ? 1 : 0)) : 0;
      st.lt = gp.buttons[6] ? (gp.buttons[6].value || (gp.buttons[6].pressed ? 1 : 0)) : 0;
      connected.push(st);
    }
    if (split || !connected.length) return;
    // single player / online: the first pad drives the classic API.
    // buttons: A=0 enter, B=1 handbrake, X=2 punch, Y=3 horn, RB=5 camera, Start=9 pause
    var f = connected[0];
    gpAxis.x = f.ax; gpAxis.y = f.ay; gpLook.x = f.lx; gpLook.y = f.ly;
    gpHand = !!f.btn[1];
    gpTrig = (f.rt || 0) - (f.lt || 0);
    if (edge(f, 0)) pressed['KeyE'] = true;
    if (edge(f, 2)) pressed['KeyJ'] = true;
    if (edge(f, 3)) pressed['KeyH'] = true;
    if (edge(f, 5)) pressed['KeyV'] = true;
    if (edge(f, 9)) pressed['KeyP'] = true;
  }

  // Screen y grows downward: W / ArrowUp must yield -1, S / ArrowDown +1.
  api.getMoveX = function () {
    var v = (down['KeyD'] ? 1 : 0) - (down['KeyA'] ? 1 : 0)
          + (down['ArrowRight'] ? 1 : 0) - (down['ArrowLeft'] ? 1 : 0);
    if (v === 0) v = gpAxis.x;
    return U.clamp(v, -1, 1);
  };
  api.getMoveY = function () {
    var v = (down['KeyS'] ? 1 : 0) - (down['KeyW'] ? 1 : 0)
          + (down['ArrowDown'] ? 1 : 0) - (down['ArrowUp'] ? 1 : 0);
    if (v === 0) v = gpAxis.y;   // gamepad stick up = -1 (screen coords)
    return U.clamp(v, -1, 1);
  };
  api.getMove = function () {
    var x = api.getMoveX(), y = api.getMoveY();
    var m = Math.sqrt(x * x + y * y);
    if (m > 1) { x /= m; y /= m; }
    return { x: x, y: y };
  };
  // Car pedal: keys first, then triggers (RT gas / LT brake), then the stick.
  api.throttle = function () {
    var up = down['KeyW'] || down['ArrowUp'], dn = down['KeyS'] || down['ArrowDown'];
    if (up || dn) return up ? 1 : -1;
    if (Math.abs(gpTrig) > 0.1) return U.clamp(gpTrig, -1, 1);
    return U.clamp(-gpAxis.y, -1, 1);
  };

  api.sprint = function () { return down['ShiftLeft'] || down['ShiftRight']; };
  api.handbrake = function () { return !!down['Space'] || gpHand; };
  api.enter = function () { return api.wasPressed('KeyE'); };
  api.punch = function () { var a = api.wasPressed('KeyJ'); var b = locked && api.clicked(0); return a || b; };
  api.cameraCycle = function () { return api.wasPressed('KeyV'); };
  api.horn = function () { return api.wasPressed('KeyH'); };
  api.pause = function () { return api.wasPressed('KeyP'); };
  api.start = function () { return api.wasPressed('Enter'); };
  api.toggleMinimap = function () { return api.wasPressed('KeyM'); };
  api.toggleFps = function () { return api.wasPressed('KeyF'); };

  // Called once per rendered frame to clear edge-triggered state.
  api.update = function () { pollGamepad(); };

  api.setSplit = function (on) { split = !!on; };
  api.isSplit = function () { return split; };
  api.setSuppressed = function (on) { suppressed = !!on; };
  api.padCount = function () { return connected.length; };

  /* ---------------- per-player controllers ----------------
     A pad answers the questions player.js and camera.js ask. 'all' forwards to
     the classic API (so tests can stub Input.getMove), 'p1' / 'p2' split the
     keyboard and own a gamepad each:
       P1  W A S D, Shift sprint, Space handbrake, E car, J / Q / click punch,
           H horn, V camera, mouse look        (+ gamepad 1 when two are plugged in)
       P2  arrows, Right Shift sprint + handbrake, Enter car, / or ' punch,
           . horn, , camera                     (+ the first or second gamepad) */
  var LAYOUT = {
    p1: { up: ['KeyW'], dn: ['KeyS'], lf: ['KeyA'], rt: ['KeyD'], sprint: ['ShiftLeft'], hand: ['Space'],
          enter: ['KeyE'], punch: ['KeyJ', 'KeyQ'], horn: ['KeyH'], cam: ['KeyV'], mouse: true, pad: 0 },
    p2: { up: ['ArrowUp'], dn: ['ArrowDown'], lf: ['ArrowLeft'], rt: ['ArrowRight'], sprint: ['ShiftRight'],
          hand: ['ShiftRight'], enter: ['Enter', 'NumpadEnter'], punch: ['Slash', 'Quote', 'Numpad0'],
          horn: ['Period'], cam: ['Comma'], mouse: false, pad: 1 }
  };
  function anyDown(codes) { for (var i = 0; i < codes.length; i++) if (down[codes[i]]) return true; return false; }
  function anyPressed(codes) {
    var hit = false;
    for (var i = 0; i < codes.length; i++) if (api.wasPressed(codes[i])) hit = true;
    return hit;
  }
  // P2 always gets a gamepad (it has no mouse); P1 gets one only when two are connected.
  function padFor(slot) {
    if (connected.length >= 2) return connected[slot] || null;
    if (connected.length === 1) return slot === 1 ? connected[0] : null;
    return null;
  }

  var NEUTRAL = {
    moveX: function () { return 0; }, moveY: function () { return 0; },
    getMove: function () { return { x: 0, y: 0 }; }, throttle: function () { return 0; },
    sprint: function () { return false; }, handbrake: function () { return false; },
    enter: function () { return false; }, punch: function () { return false; }, horn: function () { return false; },
    cameraCycle: function () { return false; }, look: function () { return { x: 0, y: 0 }; }, wheel: function () { return 0; }
  };

  var pads = {};
  api.pad = function (name) {
    if (pads[name]) return pads[name];
    var P = {}, L = LAYOUT[name];
    P.name = name;
    if (!L) {
      // 'all': the classic API, resolved at call time
      P.moveX = function () { return suppressed ? 0 : api.getMoveX(); };
      P.moveY = function () { return suppressed ? 0 : api.getMoveY(); };
      P.getMove = function () { return suppressed ? { x: 0, y: 0 } : api.getMove(); };
      P.throttle = function () { return suppressed ? 0 : api.throttle(); };
      P.sprint = function () { return !suppressed && !!api.sprint(); };
      P.handbrake = function () { return !suppressed && api.handbrake(); };
      P.enter = function () { var e = api.enter(); return !suppressed && e; };
      P.punch = function () { var e = api.punch(); return !suppressed && e; };
      P.horn = function () { var e = api.horn(); return !suppressed && e; };
      P.cameraCycle = function () { return api.cameraCycle(); };
      P.look = function () { return api.mouseDelta(); };
      P.wheel = function () { return api.wheel(); };
      pads[name] = P;
      return P;
    }
    function gp() { return padFor(L.pad); }
    P.moveX = function () {
      var v = (anyDown(L.rt) ? 1 : 0) - (anyDown(L.lf) ? 1 : 0), g = gp();
      if (v === 0 && g) v = g.ax;
      return U.clamp(v, -1, 1);
    };
    P.moveY = function () {
      var v = (anyDown(L.dn) ? 1 : 0) - (anyDown(L.up) ? 1 : 0), g = gp();
      if (v === 0 && g) v = g.ay;
      return U.clamp(v, -1, 1);
    };
    P.getMove = function () {
      var x = P.moveX(), y = P.moveY(), m = Math.sqrt(x * x + y * y);
      if (m > 1) { x /= m; y /= m; }
      return { x: x, y: y };
    };
    P.throttle = function () {
      var u = anyDown(L.up), d = anyDown(L.dn), g = gp();
      if (u || d) return u ? 1 : -1;
      if (!g) return 0;
      var t = (g.rt || 0) - (g.lt || 0);
      return Math.abs(t) > 0.1 ? U.clamp(t, -1, 1) : U.clamp(-g.ay, -1, 1);
    };
    P.sprint = function () { var g = gp(); return anyDown(L.sprint) || !!(g && (g.btn[10] || g.btn[4])); };
    P.handbrake = function () { var g = gp(); return anyDown(L.hand) || !!(g && g.btn[1]); };
    P.enter = function () { var g = gp(); return anyPressed(L.enter) || !!(g && edge(g, 0)); };
    P.punch = function () {
      var g = gp(), k = anyPressed(L.punch), m = L.mouse && locked && api.clicked(0);
      return k || m || !!(g && edge(g, 2));
    };
    P.horn = function () { var g = gp(); return anyPressed(L.horn) || !!(g && edge(g, 3)); };
    P.cameraCycle = function () { var g = gp(); return anyPressed(L.cam) || !!(g && edge(g, 5)); };
    P.look = function () {
      var g = gp(), d = { x: 0, y: 0 };
      if (L.mouse) { d.x = mdx; d.y = mdy; mdx = 0; mdy = 0; }
      if (g) { d.x += g.lx * 14; d.y += g.ly * 10; }
      return d;
    };
    P.wheel = function () { return L.mouse ? api.wheel() : 0; };
    P.pausePressed = function () { var g = gp(); return !!(g && edge(g, 9)); };
    var wrapped = {};
    for (var k in P) {
      if (typeof P[k] !== 'function' || k === 'look' || k === 'cameraCycle' || k === 'wheel' || k === 'pausePressed') { wrapped[k] = P[k]; continue; }
      (function (key, fn) {
        wrapped[key] = function () { return suppressed ? NEUTRAL[key]() : fn(); };
      })(k, P[k]);
    }
    pads[name] = wrapped;
    return wrapped;
  };

  return api;
})();
