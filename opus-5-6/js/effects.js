// パーティクル・破片・衝撃波など、ゲームの勝敗に影響しない見た目だけの要素
(function () {
  'use strict';
  const AK = window.AK, { V, M, rand, randDir } = AK;
  const MAX = 5000;

  class Effects {
    constructor() {
      this.p = []; this.free = []; this.shards = []; this.flashes = []; this.texts = [];
    }
    clear() { this.p.length = 0; this.shards.length = 0; this.texts.length = 0; }
    // grow: 毎秒の大きさ変化率、drag: 減速
    emit(pos, vel, size, life, col, a, kind = 0, grow = 0, drag = 0) {
      if (this.p.length >= MAX) return;
      const q = this.free.pop() || {};
      q.x = pos[0]; q.y = pos[1]; q.z = pos[2]; q.vx = vel[0]; q.vy = vel[1]; q.vz = vel[2];
      q.s = size; q.t = 0; q.l = life; q.r = col[0]; q.g = col[1]; q.b = col[2]; q.a = a; q.k = kind; q.gr = grow; q.d = drag; q.rot = rand(6.28); q.w = kind === 2 ? rand(-0.6, 0.6) : 0;
      this.p.push(q);
    }
    spark(pos, n, speed, col, dir) {
      for (let i = 0; i < n; i++) {
        let d = randDir();
        if (dir) d = V.norm(V.mad(d, dir, 1.1));
        this.emit(pos, V.mul(d, rand(0.25, 1) * speed), rand(0.08, 0.2), rand(0.2, 0.65), col, rand(1.5, 3.5), 0, -0.6, 1.6);
      }
    }
    ring(pos, size, life, col, a) { this.emit(pos, [0, 0, 0], size * 0.12, life, col, a, 1, size / life, 0); }
    boom(pos, size, col, vel = [0, 0, 0]) {
      const v = V.mul(vel, 0.25);
      this.emit(pos, v, size * 2.6, 0.16, [1, 0.92, 0.8], 5, 0);
      this.emit(pos, v, size * 3.6, 0.42, col, 1.7, 0);
      this.emit(pos, v, size * 3, 0.13, [1, 0.9, 0.75], 3, 3);
      this.ring(pos, size * 3.4, 0.5, col, 1.1);
      const n = Math.round(9 + size * 7);
      for (let i = 0; i < n; i++) {
        const d = randDir();
        this.emit(V.mad(pos, d, size * 0.3), V.add(v, V.mul(d, rand(0.5, 2.4) * size)), rand(0.5, 1) * size, rand(0.45, 1.15), V.lerp(col, [1, 0.75, 0.4], Math.random() * 0.6), rand(0.5, 1), 2, rand(0.3, 1), 1.8);
      }
      this.spark(pos, Math.round(14 + size * 16), 7 + size * 5, V.lerp(col, [1, 0.8, 0.5], 0.5));
      for (let i = 0; i < Math.min(16, 3 + size * 3) && this.shards.length < 110; i++)
        this.shards.push({ p: pos.slice(), v: V.add(v, V.mul(randDir(), rand(2, 6 + size))), ax: randDir(), a: rand(6), w: rand(3, 13), s: rand(0.14, 0.34) * Math.sqrt(size + 0.3), t: 0, l: rand(0.8, 2) });
    }
    text(pos, str, kind = '') { if (this.texts.length < 40) this.texts.push({ pos: pos.slice(), str, kind, t: 0 }); }
    update(dt) {
      const p = this.p;
      for (let i = p.length - 1; i >= 0; i--) {
        const q = p[i];
        q.t += dt;
        if (q.t >= q.l) { this.free.push(q); p[i] = p[p.length - 1]; p.pop(); continue; }
        const k = 1 - Math.min(0.9, q.d * dt);
        q.vx *= k; q.vy *= k; q.vz *= k;
        q.x += q.vx * dt; q.y += q.vy * dt; q.z += q.vz * dt;
        q.rot += q.w * dt;
        q.s = Math.max(0.01, q.k === 1 ? q.s + q.gr * dt : q.s * (1 + q.gr * dt));
      }
      for (let i = this.shards.length - 1; i >= 0; i--) {
        const s = this.shards[i];
        s.t += dt; s.a += s.w * dt;
        s.p = V.mad(s.p, s.v, dt);
        if (Math.random() < dt * 14) this.emit(s.p, [0, 0, 0], 0.22, 0.4, [1, 0.45, 0.15], 0.8 * (1 - s.t / s.l), 0);
        if (s.t > s.l || V.len(s.p) < 10) this.shards.splice(i, 1);
      }
      for (let i = this.texts.length - 1; i >= 0; i--) if ((this.texts[i].t += dt) > 1.1) this.texts.splice(i, 1);
    }
    draw(r) {
      for (const q of this.p) {
        const k = 1 - q.t / q.l;
        r.sprite(q.x, q.y, q.z, q.s, q.r, q.g, q.b, q.a * (q.k === 2 ? k * Math.min(1, q.t * 14) : k), q.k, q.rot);
      }
      for (const s of this.shards) {
        const f = V.rot(V.ortho(s.ax), s.ax, s.a), k = 1 - s.t / s.l;
        r.mesh('shard', M.basis(s.p, f, s.ax, s.s * Math.min(1, k * 3)), [1, 0.9, 0.8, 0], [1.6 * k, 0.5 * k, 0.12 * k], 0);
      }
    }
  }
  AK.Effects = Effects;
})();
