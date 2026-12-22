/* 軌道防衛 — Web Audio API による効果音（音源ファイルなし・すべて合成） */
'use strict';

class Sfx {
  constructor(store) {
    this.store = store;
    this.muted = !!store.get('muted', false);
    this.ctx = null;
    this.last = {};
  }

  /** ユーザー操作のタイミングで呼ぶ（自動再生制限への対応） */
  unlock() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 0.55;
      const comp = this.ctx.createDynamicsCompressor();
      comp.threshold.value = -14;
      comp.ratio.value = 6;
      this.master.connect(comp);
      comp.connect(this.ctx.destination);
      const len = this.ctx.sampleRate;
      this.noiseBuf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const d = this.noiseBuf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    }
    if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
  }

  setMuted(m) {
    this.muted = m;
    this.store.set('muted', m);
    if (this.master) this.master.gain.setTargetAtTime(m ? 0 : 0.55, this.ctx.currentTime, 0.02);
  }

  ok(name, gap) {
    if (!this.ctx || this.muted || this.ctx.state !== 'running') return false;
    const t = this.ctx.currentTime;
    if (gap && this.last[name] && t - this.last[name] < gap) return false;
    this.last[name] = t;
    return true;
  }

  tone(type, f0, f1, dur, vol, delay) {
    const c = this.ctx, t = c.currentTime + (delay || 0);
    const o = c.createOscillator(), g = c.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(Math.max(1, f1), t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(this.master);
    o.start(t); o.stop(t + dur + 0.02);
  }

  noise(dur, vol, f0, f1, delay, ftype) {
    const c = this.ctx, t = c.currentTime + (delay || 0);
    const s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
    s.buffer = this.noiseBuf;
    f.type = ftype || 'lowpass';
    f.frequency.setValueAtTime(f0, t);
    f.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f); f.connect(g); g.connect(this.master);
    s.start(t, Math.random() * 0.5); s.stop(t + dur + 0.02);
  }

  shoot() { if (this.ok('shoot', 0.045)) { this.tone('square', 1100, 260, 0.07, 0.045); this.noise(0.04, 0.05, 6000, 2000, 0, 'highpass'); } }
  drone() { if (this.ok('drone', 0.08)) this.tone('triangle', 1500, 700, 0.06, 0.03); }
  hit() { if (this.ok('hit', 0.03)) this.tone('triangle', 520, 180, 0.06, 0.08); }
  explode(size) {
    if (!this.ok('explode', 0.03)) return;
    const s = clamp(size, 0.4, 3);
    this.noise(0.35 + s * 0.25, 0.25 + s * 0.1, 2400, 80, 0);
    this.tone('sine', 140, 35, 0.3 + s * 0.15, 0.25 + s * 0.08);
  }
  enemyShot() { if (this.ok('eshot', 0.06)) this.tone('sawtooth', 300, 120, 0.15, 0.04); }
  charge() { if (this.ok('charge', 0.1)) this.tone('sawtooth', 120, 900, 1.0, 0.035); }
  shieldHit() { if (this.ok('shield', 0.05)) { this.tone('sine', 900, 300, 0.25, 0.12); this.tone('square', 450, 200, 0.12, 0.03); } }
  shieldBreak() { if (this.ok('sbreak', 0.3)) { this.noise(0.8, 0.35, 5000, 100, 0, 'bandpass'); this.tone('sawtooth', 600, 60, 0.8, 0.1); } }
  damage() { if (this.ok('damage', 0.08)) { this.tone('sawtooth', 160, 45, 0.4, 0.16); this.noise(0.4, 0.25, 900, 60); } }
  powerup() { if (this.ok('power', 0.1)) [523, 659, 784, 1047].forEach((f, i) => this.tone('square', f, f, 0.1, 0.05, i * 0.06)); }
  combo(n) { if (this.ok('combo', 0.05)) this.tone('triangle', 600 + Math.min(n, 40) * 25, 1200 + Math.min(n, 40) * 30, 0.09, 0.05); }
  wave() { if (this.ok('wave', 0.3)) { this.tone('triangle', 440, 440, 0.18, 0.08); this.tone('triangle', 660, 660, 0.3, 0.08, 0.16); } }
  clear() { if (this.ok('clear', 0.3)) [392, 523, 659, 784].forEach((f, i) => this.tone('triangle', f, f, 0.22, 0.07, i * 0.09)); }
  bossWarn() {
    if (!this.ok('warn', 1)) return;
    for (let i = 0; i < 3; i++) { this.tone('sawtooth', 440, 440, 0.25, 0.07, i * 0.55); this.tone('sawtooth', 330, 330, 0.25, 0.07, i * 0.55 + 0.27); }
  }
  nova() { if (this.ok('nova', 0.2)) { this.tone('sine', 80, 1600, 0.6, 0.2); this.noise(1.2, 0.35, 8000, 100, 0.05); } }
  gameOver() { if (this.ok('over', 1)) [392, 330, 262, 196].forEach((f, i) => this.tone('triangle', f, f * 0.98, 0.4, 0.09, i * 0.28)); }
  click() { if (this.ok('click', 0.03)) this.tone('square', 700, 700, 0.04, 0.04); }
}
