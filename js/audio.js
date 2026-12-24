'use strict';
/* NEON COAST CITY - procedural WebAudio. Global AudioSys.
   Every entry point is safe to call even when audio is unavailable:
   we fail silently (no thrown errors, no console spam). */
var AudioSys = (function () {
  var ctx = null;
  var master = null;
  var enabled = false;
  var started = false;

  // Persistent nodes
  var engineOsc = null, engineOsc2 = null, engineGain = null, engineFilter = null;
  var sirenOsc = null, sirenGain = null, sirenLfo = null, sirenLfoGain = null;
  var radioTimer = null, radioGain = null;
  var noiseBuf = null;

  function ensureCtx() {
    if (ctx) return true;
    try {
      var AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return false;
      ctx = new AC();
      master = ctx.createGain();
      master.gain.value = 0.5;
      master.connect(ctx.destination);
      // Pre-build a noise buffer for crashes / skids / punches.
      var len = Math.floor(ctx.sampleRate * 1.0);
      noiseBuf = ctx.createBuffer(1, len, ctx.sampleRate);
      var d = noiseBuf.getChannelData(0);
      for (var i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      return true;
    } catch (e) {
      ctx = null;
      return false;
    }
  }

  function resume() {
    if (!ctx) return;
    try { if (ctx.state === 'suspended') ctx.resume(); } catch (e) { /* ignore */ }
  }

  /* Call from a user gesture (first keydown/click) to unlock audio. */
  function init() {
    if (started) { resume(); return; }
    if (!ensureCtx()) { enabled = false; return; }
    started = true;
    enabled = true;
    buildEngine();
    buildSiren();
    startRadio();
    resume();
  }

  function setEnabled(on) {
    enabled = !!on;
    if (master) {
      try { master.gain.setTargetAtTime(enabled ? 0.5 : 0.0, ctx.currentTime, 0.05); }
      catch (e) { master.gain.value = enabled ? 0.5 : 0; }
    }
  }

  function isEnabled() { return enabled; }

  /* ---------------- Engine ---------------- */
  function buildEngine() {
    try {
      engineGain = ctx.createGain();
      engineGain.gain.value = 0;
      engineFilter = ctx.createBiquadFilter();
      engineFilter.type = 'lowpass';
      engineFilter.frequency.value = 420;
      engineOsc = ctx.createOscillator();
      engineOsc.type = 'sawtooth';
      engineOsc.frequency.value = 55;
      engineOsc2 = ctx.createOscillator();
      engineOsc2.type = 'square';
      engineOsc2.frequency.value = 27;
      var g2 = ctx.createGain();
      g2.gain.value = 0.5;
      engineOsc.connect(engineFilter);
      engineOsc2.connect(g2);
      g2.connect(engineFilter);
      engineFilter.connect(engineGain);
      engineGain.connect(master);
      engineOsc.start();
      engineOsc2.start();
    } catch (e) { engineOsc = null; }
  }

  /* speed01: 0..1 of top speed; active: engine on/off */
  function setEngine(speed01, active) {
    if (!enabled || !engineOsc) return;
    try {
      var t = ctx.currentTime;
      var s = Math.max(0, Math.min(1, speed01 || 0));
      var f = 48 + s * 150;
      engineOsc.frequency.setTargetAtTime(f, t, 0.06);
      engineOsc2.frequency.setTargetAtTime(f * 0.5 + 3, t, 0.06);
      engineFilter.frequency.setTargetAtTime(300 + s * 900, t, 0.08);
      engineGain.gain.setTargetAtTime(active ? 0.05 + s * 0.075 : 0, t, 0.09);
    } catch (e) { /* ignore */ }
  }

  /* ---------------- Siren ---------------- */
  function buildSiren() {
    try {
      sirenGain = ctx.createGain();
      sirenGain.gain.value = 0;
      sirenGain.connect(master);
      sirenOsc = ctx.createOscillator();
      sirenOsc.type = 'triangle';
      sirenOsc.frequency.value = 700;
      sirenLfo = ctx.createOscillator();
      sirenLfo.type = 'sine';
      sirenLfo.frequency.value = 3.2; // wail speed
      sirenLfoGain = ctx.createGain();
      sirenLfoGain.gain.value = 220; // wail depth
      sirenLfo.connect(sirenLfoGain);
      sirenLfoGain.connect(sirenOsc.frequency);
      sirenOsc.connect(sirenGain);
      sirenOsc.start();
      sirenLfo.start();
    } catch (e) { sirenOsc = null; }
  }

  /* on: siren audible; intensity 0..1 (wanted level based) */
  function setSiren(on, intensity) {
    if (!enabled || !sirenOsc) return;
    try {
      var t = ctx.currentTime;
      var v = on ? 0.028 + 0.02 * Math.max(0, Math.min(1, intensity || 0)) : 0;
      sirenGain.gain.setTargetAtTime(v, t, 0.15);
      if (sirenLfo) sirenLfo.frequency.setTargetAtTime(2.4 + (intensity || 0) * 0.5, t, 0.3);
    } catch (e) { /* ignore */ }
  }

  /* ---------------- Radio (procedural synthwave loop) ---------------- */
  var radioStep = 0;
  var BASS = [55, 55, 65.4, 65.4, 49, 49, 58.3, 58.3]; // A1 A1 C2 C2 G1 G1 Bb1 Bb1
  var ARP = [220, 261.6, 329.6, 392, 440, 523.3, 659.3, 784];

  function blip(freq, type, dur, vol, when) {
    try {
      var o = ctx.createOscillator();
      var g = ctx.createGain();
      o.type = type;
      o.frequency.value = freq;
      g.gain.setValueAtTime(0, when);
      g.gain.linearRampToValueAtTime(vol, when + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, when + dur);
      o.connect(g);
      g.connect(radioGain);
      o.start(when);
      o.stop(when + dur + 0.05);
    } catch (e) { /* ignore */ }
  }

  function startRadio() {
    if (radioTimer || !ctx) return;
    try {
      radioGain = ctx.createGain();
      radioGain.gain.value = 0.16;
      var lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 2400;
      radioGain.connect(lp);
      lp.connect(master);
      radioStep = 0;
      radioTimer = setInterval(function () {
        if (!enabled || !ctx) return;
        try {
          var t = ctx.currentTime + 0.05;
          var bar = Math.floor(radioStep / 8) % 4;
          var beat = radioStep % 8;
          // Bass on every step, octave drop on offbeats.
          blip(BASS[radioStep % 8] * (beat % 2 ? 2 : 1), 'square', 0.22, 0.5, t);
          // Arp melody every other step.
          if (beat % 2 === 0) {
            var n = ARP[(radioStep * 3 + bar * 2) % ARP.length];
            blip(n, 'sawtooth', 0.3, 0.22, t);
            blip(n * 2, 'sine', 0.18, 0.1, t + 0.02);
          }
          radioStep++;
        } catch (e) { /* ignore */ }
      }, 250); // 250ms per step => 96 BPM eighths-ish
    } catch (e) { radioTimer = null; }
  }

  function setRadio(on) {
    if (!radioGain || !ctx) return;
    try { radioGain.gain.setTargetAtTime(on ? 0.16 : 0, ctx.currentTime, 0.2); }
    catch (e) { radioGain.gain.value = on ? 0.16 : 0; }
  }

  /* ---------------- One-shots ---------------- */
  function noiseBurst(dur, vol, filterFreq, filterType) {
    if (!enabled || !ctx || !noiseBuf) return;
    try {
      var src = ctx.createBufferSource();
      src.buffer = noiseBuf;
      src.loop = true;
      var f = ctx.createBiquadFilter();
      f.type = filterType || 'lowpass';
      f.frequency.value = filterFreq || 800;
      var g = ctx.createGain();
      var t = ctx.currentTime;
      g.gain.setValueAtTime(vol, t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      src.connect(f); f.connect(g); g.connect(master);
      src.start(t);
      src.stop(t + dur + 0.05);
    } catch (e) { /* ignore */ }
  }

  function tone(freq, dur, vol, type, slideTo) {
    if (!enabled || !ctx) return;
    try {
      var o = ctx.createOscillator();
      var g = ctx.createGain();
      var t = ctx.currentTime;
      o.type = type || 'square';
      o.frequency.setValueAtTime(freq, t);
      if (slideTo) o.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), t + dur);
      g.gain.setValueAtTime(vol, t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(g); g.connect(master);
      o.start(t);
      o.stop(t + dur + 0.05);
    } catch (e) { /* ignore */ }
  }

  function punch() { noiseBurst(0.09, 0.25, 500, 'lowpass'); tone(120, 0.08, 0.12, 'square', 60); }
  function horn() { tone(416, 0.28, 0.14, 'square'); tone(523, 0.28, 0.1, 'square'); }
  function enterCar() { noiseBurst(0.12, 0.12, 1200, 'bandpass'); tone(300, 0.1, 0.06, 'sine', 500); }
  function crash(intensity) {
    var v = 0.2 + 0.3 * Math.max(0, Math.min(1, intensity || 0.5));
    noiseBurst(0.25, v, 900, 'lowpass');
    tone(90, 0.2, v * 0.5, 'sawtooth', 40);
  }
  function skid() { noiseBurst(0.3, 0.08, 2600, 'highpass'); }
  function pickup() { tone(660, 0.09, 0.12, 'square'); tone(880, 0.12, 0.12, 'square'); }
  function money() { tone(784, 0.09, 0.13, 'square'); tone(988, 0.09, 0.13, 'square'); tone(1319, 0.18, 0.13, 'square'); }
  function fail() { tone(220, 0.25, 0.14, 'sawtooth', 110); tone(110, 0.4, 0.12, 'sawtooth', 55); }
  function busted() { tone(440, 0.5, 0.15, 'triangle', 110); noiseBurst(0.4, 0.1, 600, 'lowpass'); }
  function wasted() { tone(160, 0.8, 0.16, 'sawtooth', 40); noiseBurst(0.6, 0.14, 400, 'lowpass'); }
  function star() { tone(1046, 0.12, 0.1, 'square'); }

  return {
    init: init,
    setEnabled: setEnabled,
    isEnabled: isEnabled,
    setEngine: setEngine,
    setSiren: setSiren,
    setRadio: setRadio,
    punch: punch,
    horn: horn,
    enterCar: enterCar,
    crash: crash,
    skid: skid,
    pickup: pickup,
    money: money,
    fail: fail,
    busted: busted,
    wasted: wasted,
    star: star
  };
})();