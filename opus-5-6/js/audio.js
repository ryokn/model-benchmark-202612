// Web Audio による合成音。効果音はすべてその場で生成し、BGM は都節（陰旋法）の簡易自動演奏。
(function () {
  'use strict';
  const AK = window.AK, { clamp, rand } = AK;

  class Sound {
    constructor() {
      this.ctx = null; this.muted = false; this.bgm = true; this.volume = 0.8; this.last = {}; this.level = 0; this.step = 0; this.next = 0;
    }
    // 自動再生制限があるので、最初の操作で呼ぶ
    unlock() {
      if (!this.ctx) {
        const C = window.AudioContext || window.webkitAudioContext;
        if (!C) return;
        try { this.ctx = new C(); } catch (e) { return; }
        const c = this.ctx;
        this.master = c.createGain();
        const comp = c.createDynamicsCompressor();
        comp.threshold.value = -16; comp.ratio.value = 5; comp.release.value = 0.2;
        this.master.connect(comp).connect(c.destination);
        this.sfx = c.createGain(); this.music = c.createGain();
        this.sfx.connect(this.master); this.music.connect(this.master);
        this.verb = c.createConvolver();
        const n = c.sampleRate * 2.2, ir = c.createBuffer(2, n, c.sampleRate);
        for (let ch = 0; ch < 2; ch++) { const d = ir.getChannelData(ch); for (let i = 0; i < n; i++) d[i] = rand(-1, 1) * Math.pow(1 - i / n, 3.2); }
        this.verb.buffer = ir;
        const vg = c.createGain(); vg.gain.value = 0.32;
        this.verb.connect(vg).connect(this.master);
        this.noiseBuf = c.createBuffer(1, c.sampleRate * 2, c.sampleRate);
        const d = this.noiseBuf.getChannelData(0);
        for (let i = 0; i < d.length; i++) d[i] = rand(-1, 1);
        this.apply(true);
      }
      if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
    }
    apply(now) {
      if (!this.ctx) return;
      const t = this.ctx.currentTime, k = now ? 0.001 : 0.04;
      this.master.gain.setTargetAtTime(this.muted ? 0 : this.volume, t, k);
      this.music.gain.setTargetAtTime(this.bgm ? 0.5 : 0, t, k);
    }
    // 同じ音の連打を間引く
    ok(name, gap) {
      if (!this.ctx || this.muted || this.ctx.state !== 'running') return false;
      const t = this.ctx.currentTime;
      if (t - (this.last[name] || -9) < gap) return false;
      this.last[name] = t;
      return true;
    }
    out(pan, wet, dest) {
      const c = this.ctx, g = c.createGain();
      let n = g;
      if (c.createStereoPanner && pan) { n = c.createStereoPanner(); n.pan.value = clamp(pan, -0.9, 0.9); g.connect(n); }
      n.connect(dest || this.sfx);
      if (wet) { const w = c.createGain(); w.gain.value = wet; n.connect(w).connect(this.verb); }
      return g;
    }
    tone(type, f0, f1, dur, vol, o = {}) {
      const c = this.ctx, t = (o.at || c.currentTime) + (o.delay || 0), os = c.createOscillator(), g = this.out(o.pan, o.wet, o.dest);
      os.type = type;
      os.frequency.setValueAtTime(f0, t);
      if (f1 !== f0) os.frequency.exponentialRampToValueAtTime(Math.max(12, f1), t + dur * (o.bend || 1));
      const a = o.attack || 0.003;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(vol, t + a);
      g.gain.exponentialRampToValueAtTime(0.0001, t + Math.max(dur, a + 0.01));
      if (o.lp) { const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.setValueAtTime(o.lp, t); f.Q.value = o.q || 0.7; os.connect(f).connect(g); } else os.connect(g);
      os.start(t);
      os.stop(t + dur + 0.05);
    }
    noise(type, f0, f1, dur, vol, o = {}) {
      const c = this.ctx, t = (o.at || c.currentTime) + (o.delay || 0), s = c.createBufferSource(), f = c.createBiquadFilter(), g = this.out(o.pan, o.wet, o.dest);
      s.buffer = this.noiseBuf; s.loop = true;
      f.type = type; f.Q.value = o.q || 0.8;
      f.frequency.setValueAtTime(f0, t);
      f.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
      const a = o.attack || 0.002;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(vol, t + a);
      g.gain.exponentialRampToValueAtTime(0.0001, t + Math.max(dur, a + 0.01));
      s.connect(f).connect(g);
      s.start(t, rand(1.5));
      s.stop(t + dur + 0.05);
    }

    shot(pan) { if (!this.ok('shot', 0.045)) return; const k = rand(0.94, 1.06); this.tone('sawtooth', 1150 * k, 170, 0.11, 0.075, { pan, lp: 3400 }); this.noise('bandpass', 4200, 900, 0.06, 0.07, { pan }); }
    turret(pan) { if (!this.ok('turret', 0.09)) return; this.tone('triangle', 1500, 700, 0.06, 0.035, { pan }); }
    hit(pan) { if (!this.ok('hit', 0.04)) return; this.noise('highpass', 2600, 5200, 0.05, 0.075, { pan }); this.tone('square', rand(420, 520), 240, 0.05, 0.03, { pan }); }
    armor(pan) { if (!this.ok('armor', 0.07)) return; this.tone('triangle', 2300, 2100, 0.16, 0.05, { pan, wet: 0.2 }); }
    boom(size, pan) {
      if (!this.ok('boom' + (size > 1.6 ? 'L' : 'S'), 0.05)) return;
      const s = clamp(size, 0.5, 4), d = 0.28 + s * 0.26;
      this.noise('lowpass', 1500 + 900 / s, 70, d, 0.26 + s * 0.05, { pan, wet: 0.25 });
      this.tone('sine', 150 / Math.sqrt(s), 28, d, 0.34, { pan });
      if (s < 1.6) this.noise('bandpass', 3000, 700, 0.1, 0.1, { pan });
    }
    shield(pan) { if (!this.ok('shield', 0.07)) return; for (const [f, v] of [[523, 0.09], [787, 0.06], [1244, 0.04]]) this.tone('sine', f * 1.05, f, 0.5, v, { pan, wet: 0.5 }); this.noise('bandpass', 1800, 500, 0.18, 0.1, { pan }); }
    shieldDown() { if (!this.ok('sdown', 0.5)) return; this.tone('sawtooth', 700, 60, 0.9, 0.16, { lp: 1800, wet: 0.5 }); this.noise('highpass', 3500, 900, 0.7, 0.12, { wet: 0.5 }); }
    planet() { if (!this.ok('planet', 0.09)) return; this.tone('sine', 88, 24, 1.0, 0.6); this.noise('lowpass', 420, 50, 0.9, 0.45, { wet: 0.35 }); }
    missile(pan) { if (!this.ok('missile', 0.05)) return; this.noise('bandpass', 500, 2600, 0.4, 0.14, { pan, attack: 0.05, q: 1.6 }); }
    nova() { if (!this.ok('nova', 0.5)) return; this.tone('sine', 40, 190, 0.35, 0.4); this.tone('sine', 190, 26, 1.8, 0.5, { delay: 0.32 }); this.noise('lowpass', 5200, 90, 1.7, 0.4, { delay: 0.3, wet: 0.6 }); }
    pickup() { if (!this.ok('pickup', 0.1)) return; [587, 622, 880, 1175].forEach((f, i) => this.tone('triangle', f, f, 0.3, 0.12, { delay: i * 0.055, wet: 0.4 })); }
    overheat() { if (!this.ok('heat', 0.6)) return; this.tone('square', 310, 150, 0.3, 0.07, { lp: 1200 }); this.noise('highpass', 5200, 2600, 0.8, 0.09, { attack: 0.08 }); }
    empty() { if (!this.ok('empty', 0.18)) return; this.tone('square', 170, 150, 0.06, 0.05, { lp: 900 }); }
    ready() { if (!this.ok('ready', 0.3)) return; this.tone('sine', 880, 880, 0.12, 0.08); this.tone('sine', 1320, 1320, 0.25, 0.08, { delay: 0.09, wet: 0.3 }); }
    ui() { if (!this.ok('ui', 0.04)) return; this.tone('triangle', 740, 740, 0.07, 0.09); }
    confirm() { if (!this.ok('confirm', 0.1)) return; this.tone('triangle', 587, 587, 0.12, 0.13); this.tone('triangle', 880, 880, 0.35, 0.13, { delay: 0.08, wet: 0.4 }); }
    satDown(pan) { if (!this.ok('satdown', 0.2)) return; this.tone('square', 900, 90, 0.5, 0.08, { pan, lp: 2200 }); }
    warp(pan) { if (!this.ok('warp', 0.08)) return; this.tone('sine', 300, 1900, 0.16, 0.08, { pan, wet: 0.5 }); }
    enemyShot(pan) { if (!this.ok('eshot', 0.09)) return; this.tone('sawtooth', 340, 90, 0.2, 0.06, { pan, lp: 1300 }); }
    charge(d) { if (!this.ok('charge', 1)) return; this.tone('sawtooth', 55, 330, d, 0.11, { lp: 1000, attack: d * 0.6 }); this.tone('sine', 110, 660, d, 0.08, { attack: d * 0.7, wet: 0.4 }); }
    beam(d) { if (!this.ok('beam', 1)) return; this.noise('bandpass', 700, 260, d, 0.4, { q: 1.2, wet: 0.3, attack: 0.06 }); this.tone('sawtooth', 76, 58, d, 0.2, { lp: 600, attack: 0.05 }); }
    wave() { if (!this.ok('wave', 0.5)) return; this.taiko(this.ctx.currentTime, 0.55, 95, this.sfx); this.taiko(this.ctx.currentTime + 0.22, 0.4, 95, this.sfx); this.taiko(this.ctx.currentTime + 0.44, 0.65, 80, this.sfx); }
    alarm() { if (!this.ok('alarm', 1)) return; for (let i = 0; i < 3; i++) { this.tone('sawtooth', 392, 392, 0.34, 0.09, { delay: i * 0.7, lp: 1500, wet: 0.4 }); this.tone('sawtooth', 311, 311, 0.34, 0.09, { delay: i * 0.7 + 0.35, lp: 1500, wet: 0.4 }); } }
    over() { if (!this.ok('over', 1)) return; [294, 233, 220, 147].forEach((f, i) => this.tone('triangle', f, f, 1.6, 0.16, { delay: i * 0.38, wet: 0.7 })); }
    clear() { if (!this.ok('clear', 0.5)) return; [440, 587, 622, 880].forEach((f, i) => this.tone('triangle', f, f, 0.8, 0.12, { delay: i * 0.1, wet: 0.6 })); }

    taiko(at, vol, f, dest) { this.tone('sine', f * 1.5, f * 0.55, 0.42, vol, { at, dest, bend: 0.5 }); this.noise('lowpass', 900, 160, 0.09, vol * 0.5, { at, dest }); }
    koto(at, f, vol) { this.tone('triangle', f * 1.012, f, 1.3, vol, { at, dest: this.music, lp: 2600, wet: 0.5, bend: 0.05 }); this.tone('sine', f * 2, f * 2, 0.5, vol * 0.35, { at, dest: this.music }); }

    // level: 0 静か / 1 戦闘 / 2 ボス。毎フレーム呼んで少し先まで予約する
    tick(level) {
      if (!this.ctx || this.ctx.state !== 'running' || this.muted || !this.bgm) { this.next = 0; return; }
      const t = this.ctx.currentTime;
      if (this.next < t) this.next = t + 0.06;
      const beat = [0.36, 0.27, 0.235][level];
      while (this.next < t + 0.22) {
        const s = this.step++, at = this.next, bar = (s >> 4) % 4, i = s % 16;
        const scale = [146.8, 155.6, 196, 220, 233.1, 293.7, 311.1, 392, 440, 466.2]; // D 都節
        const root = [73.4, 73.4, 58.3, 55][bar];
        if (i === 0) for (const [k, v] of [[1, 0.13], [1.498, 0.07], [2, 0.05]]) this.tone('sawtooth', root * k, root * k, beat * 16.5, v, { at, dest: this.music, lp: 320 + level * 160, attack: beat * 3, wet: 0.4 });
        const dens = [0.24, 0.42, 0.5][level];
        if (i % 2 === 0 ? Math.random() < dens + 0.15 : Math.random() < dens * 0.4) this.koto(at, scale[(Math.random() * scale.length) | 0] * (Math.random() < 0.2 ? 2 : 1), 0.09);
        if (level > 0 && [0, 6, 10].includes(i)) this.taiko(at, i ? 0.24 : 0.36, 78, this.music);
        if (level > 1 && [3, 8, 13, 14].includes(i)) this.taiko(at, 0.2, 120, this.music);
        if (level > 0 && i % 4 === 2) this.noise('highpass', 7000, 7000, 0.04, 0.035, { at, dest: this.music });
        this.next += beat;
      }
    }
  }
  AK.Sound = Sound;
})();
