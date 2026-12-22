/* Web Audio API による効果音（外部アセットなし・すべて合成） */
(function () {
  'use strict';

  var ctx = null;
  var master = null;
  var noiseBuf = null;
  var muted = false;
  var lastPlay = {};

  try {
    muted = window.localStorage.getItem('sonnet-5-5:muted') === '1';
  } catch (e) { /* localStorage が使えない環境では無視 */ }

  function init() {
    if (ctx) return;
    var AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    try {
      ctx = new AC();
      master = ctx.createGain();
      master.gain.value = muted ? 0 : 0.55;
      var comp = ctx.createDynamicsCompressor();
      master.connect(comp);
      comp.connect(ctx.destination);
      var len = ctx.sampleRate; // 1 秒分のノイズ
      noiseBuf = ctx.createBuffer(1, len, ctx.sampleRate);
      var d = noiseBuf.getChannelData(0);
      for (var i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    } catch (e) {
      ctx = null;
    }
  }

  function resume() {
    if (ctx && ctx.state === 'suspended') {
      try { ctx.resume(); } catch (e) { /* ignore */ }
    }
  }

  // 同じ効果音の連打を間引く
  function throttle(name, ms) {
    var now = performance.now();
    if (lastPlay[name] && now - lastPlay[name] < ms) return false;
    lastPlay[name] = now;
    return true;
  }

  function tone(o) {
    if (!ctx || muted) return;
    var t0 = ctx.currentTime + (o.delay || 0);
    var osc = ctx.createOscillator();
    var g = ctx.createGain();
    osc.type = o.type || 'square';
    osc.frequency.setValueAtTime(o.f0, t0);
    if (o.f1) osc.frequency.exponentialRampToValueAtTime(Math.max(1, o.f1), t0 + o.dur);
    var vol = o.vol == null ? 0.2 : o.vol;
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(vol, t0 + Math.min(0.01, o.dur * 0.3));
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + o.dur);
    osc.connect(g);
    g.connect(master);
    osc.start(t0);
    osc.stop(t0 + o.dur + 0.02);
  }

  function noise(o) {
    if (!ctx || muted) return;
    var t0 = ctx.currentTime + (o.delay || 0);
    var src = ctx.createBufferSource();
    src.buffer = noiseBuf;
    var filt = ctx.createBiquadFilter();
    filt.type = o.filter || 'lowpass';
    filt.frequency.setValueAtTime(o.fc0 || 2000, t0);
    if (o.fc1) filt.frequency.exponentialRampToValueAtTime(Math.max(20, o.fc1), t0 + o.dur);
    var g = ctx.createGain();
    var vol = o.vol == null ? 0.3 : o.vol;
    g.gain.setValueAtTime(vol, t0);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + o.dur);
    src.connect(filt);
    filt.connect(g);
    g.connect(master);
    src.start(t0, Math.random() * 0.5);
    src.stop(t0 + o.dur + 0.02);
  }

  var SFX = {
    init: init,
    resume: resume,
    isMuted: function () { return muted; },
    setMuted: function (m) {
      muted = !!m;
      if (master) master.gain.value = muted ? 0 : 0.55;
      try { window.localStorage.setItem('sonnet-5-5:muted', muted ? '1' : '0'); } catch (e) { /* ignore */ }
    },
    toggleMute: function () { SFX.setMuted(!muted); return muted; },

    shoot: function (rapid) {
      if (!throttle('shoot', 45)) return;
      tone({ type: 'square', f0: rapid ? 1100 : 880, f1: 220, dur: 0.09, vol: 0.07 });
    },
    helperShoot: function () {
      if (!throttle('hshoot', 90)) return;
      tone({ type: 'triangle', f0: 1400, f1: 500, dur: 0.06, vol: 0.05 });
    },
    hit: function () {
      if (!throttle('hit', 35)) return;
      tone({ type: 'triangle', f0: 520, f1: 260, dur: 0.06, vol: 0.12 });
      noise({ dur: 0.05, vol: 0.08, fc0: 4000, fc1: 1500, filter: 'highpass' });
    },
    explode: function (size) {
      if (!throttle('explode', 30)) return;
      size = size || 1;
      noise({ dur: 0.25 + 0.22 * size, vol: Math.min(0.5, 0.2 + 0.1 * size), fc0: 1800 + 500 * size, fc1: 120 });
      tone({ type: 'sawtooth', f0: 140 / Math.sqrt(size), f1: 30, dur: 0.22 + 0.2 * size, vol: 0.13 });
    },
    bigExplode: function () {
      noise({ dur: 1.4, vol: 0.55, fc0: 2600, fc1: 60 });
      tone({ type: 'sawtooth', f0: 110, f1: 24, dur: 1.2, vol: 0.25 });
      noise({ dur: 0.8, vol: 0.3, fc0: 900, fc1: 80, delay: 0.25 });
    },
    planetHit: function () {
      if (!throttle('phit', 80)) return;
      tone({ type: 'sawtooth', f0: 170, f1: 40, dur: 0.35, vol: 0.28 });
      noise({ dur: 0.3, vol: 0.28, fc0: 700, fc1: 90 });
    },
    shieldHit: function () {
      if (!throttle('shit', 80)) return;
      tone({ type: 'sine', f0: 900, f1: 300, dur: 0.28, vol: 0.18 });
      tone({ type: 'triangle', f0: 1300, f1: 500, dur: 0.2, vol: 0.08 });
    },
    shieldDown: function () {
      tone({ type: 'sawtooth', f0: 600, f1: 70, dur: 0.6, vol: 0.2 });
    },
    powerup: function () {
      var n = [660, 880, 1100, 1320];
      for (var i = 0; i < n.length; i++) tone({ type: 'square', f0: n[i], f1: n[i], dur: 0.09, vol: 0.09, delay: i * 0.055 });
    },
    combo: function (level) {
      var f = 500 + Math.min(level, 8) * 70;
      tone({ type: 'triangle', f0: f, f1: f * 1.5, dur: 0.12, vol: 0.1 });
    },
    comboBreak: function () {
      tone({ type: 'triangle', f0: 400, f1: 150, dur: 0.25, vol: 0.1 });
    },
    wave: function () {
      var n = [523, 659, 784];
      for (var i = 0; i < n.length; i++) tone({ type: 'triangle', f0: n[i], f1: n[i], dur: 0.2, vol: 0.14, delay: i * 0.1 });
    },
    clear: function () {
      var n = [659, 784, 988, 1318];
      for (var i = 0; i < n.length; i++) tone({ type: 'triangle', f0: n[i], f1: n[i], dur: 0.22, vol: 0.14, delay: i * 0.09 });
    },
    warning: function () {
      for (var i = 0; i < 4; i++) {
        tone({ type: 'sawtooth', f0: 420, f1: 640, dur: 0.3, vol: 0.12, delay: i * 0.4 });
      }
    },
    laser: function () {
      if (!throttle('laser', 200)) return;
      tone({ type: 'sawtooth', f0: 1600, f1: 400, dur: 0.18, vol: 0.06 });
    },
    enemyShoot: function () {
      if (!throttle('eshoot', 80)) return;
      tone({ type: 'square', f0: 300, f1: 140, dur: 0.14, vol: 0.06 });
    },
    emp: function () {
      tone({ type: 'sine', f0: 200, f1: 1600, dur: 0.5, vol: 0.2 });
      noise({ dur: 0.6, vol: 0.25, fc0: 400, fc1: 6000, filter: 'bandpass' });
    },
    pause: function () {
      tone({ type: 'triangle', f0: 600, f1: 400, dur: 0.1, vol: 0.1 });
    },
    click: function () {
      tone({ type: 'triangle', f0: 700, f1: 900, dur: 0.07, vol: 0.1 });
    },
    gameover: function () {
      var n = [440, 392, 330, 262, 196];
      for (var i = 0; i < n.length; i++) tone({ type: 'sawtooth', f0: n[i], f1: n[i] * 0.97, dur: 0.35, vol: 0.12, delay: 0.3 + i * 0.28 });
    }
  };

  window.SFX = SFX;
})();
