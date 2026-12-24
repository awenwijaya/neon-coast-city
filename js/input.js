'use strict';
/* NEON COAST CITY - keyboard + optional gamepad input. Global Input. */
var Input = (function () {
  var down = {}, pressed = {};
  var gpAxis = { x: 0, y: 0 }, gpLook = { x: 0, y: 0 };
  var initialized = false;
  var mdx = 0, mdy = 0, wheelD = 0, mouseDown = {}, mouseClick = {};
  var locked = false, dragLook = false;

  var BLOCK = { ArrowUp: 1, ArrowDown: 1, ArrowLeft: 1, ArrowRight: 1, Space: 1 };

  function onKeyDown(e) {
    if (e.target && e.target.tagName === 'INPUT') return;   // cheat console is typing
    if (BLOCK[e.code]) e.preventDefault();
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

  function pollGamepad() {
    gpAxis.x = 0; gpAxis.y = 0; gpLook.x = 0; gpLook.y = 0;
    if (typeof navigator === 'undefined' || !navigator.getGamepads) return;
    var pads = navigator.getGamepads();
    for (var i = 0; i < pads.length; i++) {
      var gp = pads[i];
      if (!gp || !gp.connected) continue;
      var ax = gp.axes[0] || 0, ay = gp.axes[1] || 0;
      if (Math.abs(ax) > 0.2) gpAxis.x = ax;
      if (Math.abs(ay) > 0.2) gpAxis.y = ay;
      var lx = gp.axes[2] || 0, ly = gp.axes[3] || 0;   // right stick = camera
      if (Math.abs(lx) > 0.2) gpLook.x = lx;
      if (Math.abs(ly) > 0.2) gpLook.y = ly;
      // buttons: A=0 enter, B=1 handbrake, X=2 punch, Y=3 horn
      if (gp.buttons[0] && gp.buttons[0].pressed) pressed['KeyE'] = true;
      if (gp.buttons[1] && gp.buttons[1].pressed) down['Space'] = true;
      if (gp.buttons[2] && gp.buttons[2].pressed) pressed['KeyJ'] = true;
      if (gp.buttons[3] && gp.buttons[3].pressed) pressed['KeyH'] = true;
      break;
    }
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

  api.sprint = function () { return down['ShiftLeft'] || down['ShiftRight']; };
  api.handbrake = function () { return !!down['Space']; };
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

  return api;
})();