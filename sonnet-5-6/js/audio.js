// Web Audio API で合成する効果音。音声ファイルは使わない。
(function (OG) {
  'use strict';

  class Sound {
    constructor(muted) {
      this.muted = !!muted;
      this.ctx = null;
      this.master = null;
      this.noise = null;
      this.last = {};
    }

    // ブラウザの自動再生制限があるため、必ずユーザー操作の中で呼ぶ
    unlock() {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      if (!this.ctx) {
        try {
          this.ctx = new AC();
        } catch (e) {
          return;
        }
        this.master = this.ctx.createGain();
        this.master.gain.value = this.muted ? 0 : 0.5;
        const comp = this.ctx.createDynamicsCompressor();
        this.master.connect(comp);
        comp.connect(this.ctx.destination);
        const len = this.ctx.sampleRate * 1.5;
        this.noise = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
        const data = this.noise.getChannelData(0);
        for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
      }
      if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
    }

    setMuted(m) {
      this.muted = m;
      if (this.master) this.master.gain.value = m ? 0 : 0.5;
    }

    // 同じ音の多重再生を間引く
    throttle(name, gap) {
      if (!this.ctx || this.muted || this.ctx.state !== 'running') return false;
      const now = this.ctx.currentTime;
      if (this.last[name] !== undefined && now - this.last[name] < gap) return false;
      this.last[name] = now;
      return true;
    }

    tone(type, from, to, dur, vol, delay) {
      const t = this.ctx.currentTime + (delay || 0);
      const o = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      o.type = type;
      o.frequency.setValueAtTime(from, t);
      o.frequency.exponentialRampToValueAtTime(Math.max(20, to), t + dur);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(vol, t + 0.008);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(g);
      g.connect(this.master);
      o.start(t);
      o.stop(t + dur + 0.02);
    }

    burst(dur, from, to, vol, type) {
      const t = this.ctx.currentTime;
      const src = this.ctx.createBufferSource();
      src.buffer = this.noise;
      const f = this.ctx.createBiquadFilter();
      f.type = type || 'lowpass';
      f.frequency.setValueAtTime(from, t);
      f.frequency.exponentialRampToValueAtTime(Math.max(20, to), t + dur);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(vol, t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      src.connect(f);
      f.connect(g);
      g.connect(this.master);
      src.start(t, Math.random() * 0.5);
      src.stop(t + dur);
    }

    play(name, arg) {
      const gap = { fire: 0.06, hit: 0.04, explode: 0.05, deflect: 0.08, enemyFire: 0.1, shotDown: 0.05 }[name] || 0;
      if (!this.throttle(name, gap)) return;
      switch (name) {
        case 'fire':
          this.tone('square', 900, 180, 0.09, 0.07);
          break;
        case 'hit':
          this.tone('triangle', 520, 200, 0.07, 0.18);
          this.burst(0.06, 4000, 1000, 0.1, 'highpass');
          break;
        case 'deflect':
          this.tone('sine', 1500, 1100, 0.12, 0.09);
          break;
        case 'explode': {
          const s = Math.min(2.5, arg || 1);
          this.burst(0.25 + s * 0.22, 1800, 60, 0.3 + s * 0.12);
          this.tone('sine', 140, 35, 0.2 + s * 0.15, 0.25 + s * 0.08);
          break;
        }
        case 'shield':
          this.tone('sawtooth', 260, 90, 0.3, 0.2);
          this.burst(0.25, 3000, 400, 0.2, 'bandpass');
          break;
        case 'shieldBreak':
          this.tone('sawtooth', 700, 40, 0.7, 0.3);
          this.burst(0.6, 6000, 200, 0.35);
          break;
        case 'shieldUp':
          this.tone('sine', 300, 900, 0.35, 0.2);
          break;
        case 'planet':
          this.burst(0.8, 700, 40, 0.8);
          this.tone('sine', 90, 28, 0.6, 0.6);
          break;
        case 'power':
          [523, 659, 784, 1047].forEach((f, i) => this.tone('triangle', f, f, 0.16, 0.22, i * 0.06));
          break;
        case 'wave':
          [330, 440, 660].forEach((f, i) => this.tone('sine', f, f, 0.3, 0.22, i * 0.12));
          break;
        case 'clear':
          [523, 659, 784, 1047, 1319].forEach((f, i) => this.tone('triangle', f, f, 0.22, 0.18, i * 0.08));
          break;
        case 'boss':
          for (let i = 0; i < 3; i++) this.tone('sawtooth', 220, 110, 0.45, 0.28, i * 0.55);
          break;
        case 'charge':
          this.tone('sawtooth', 180, 700, 0.9, 0.08);
          break;
        case 'enemyFire':
          this.tone('sawtooth', 300, 120, 0.18, 0.1);
          break;
        case 'shotDown':
          this.tone('square', 700, 300, 0.08, 0.08);
          break;
        case 'overheat':
          this.tone('square', 200, 160, 0.25, 0.18);
          this.tone('square', 200, 160, 0.25, 0.18, 0.28);
          break;
        case 'nova':
          this.tone('sine', 60, 900, 0.5, 0.45);
          this.burst(1.3, 200, 5000, 0.35, 'bandpass');
          break;
        case 'gameOver':
          [392, 330, 262, 196].forEach((f, i) => this.tone('sawtooth', f, f * 0.97, 0.5, 0.2, i * 0.28));
          break;
        case 'ui':
          this.tone('sine', 660, 880, 0.08, 0.2);
          break;
      }
    }
  }

  OG.Sound = Sound;
})((globalThis.OG = globalThis.OG || {}));
