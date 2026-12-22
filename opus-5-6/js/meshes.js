// 手続き生成メッシュ。頂点は [位置3, 法線3, 色3(リニア), 発光1] の 10 要素。前方は +Z、上は +Y。
(function () {
  'use strict';
  const AK = window.AK, { V } = AK;

  const hex = (h) => [16, 8, 0].map((s) => Math.pow(((h >> s) & 255) / 255, 2.2));

  class Builder {
    constructor() { this.v = []; this.xf = (p) => p; }
    // fn の間だけ頂点に変換 xf をかける
    at(xf, fn) { const o = this.xf; this.xf = (p) => o(xf(p)); fn(); this.xf = o; return this; }
    tri(a, b, c, col, em = 0) {
      a = this.xf(a); b = this.xf(b); c = this.xf(c);
      const n = V.norm(V.cross(V.sub(b, a), V.sub(c, a)));
      for (const p of [a, b, c]) this.v.push(p[0], p[1], p[2], n[0], n[1], n[2], col[0], col[1], col[2], em);
    }
    quad(a, b, c, d, col, em) { this.tri(a, b, c, col, em); this.tri(a, c, d, col, em); }
    // tz: +Z 側の面の縮小率 [x, y]
    box(c, s, col, em = 0, tz = [1, 1]) {
      const [x, y, z] = c, [w, h, d] = [s[0] / 2, s[1] / 2, s[2] / 2], [a, b] = tz;
      const p = [
        [x - w, y - h, z - d], [x + w, y - h, z - d], [x + w, y + h, z - d], [x - w, y + h, z - d],
        [x - w * a, y - h * b, z + d], [x + w * a, y - h * b, z + d], [x + w * a, y + h * b, z + d], [x - w * a, y + h * b, z + d],
      ];
      this.quad(p[4], p[5], p[6], p[7], col, em); this.quad(p[1], p[0], p[3], p[2], col, em);
      this.quad(p[5], p[1], p[2], p[6], col, em); this.quad(p[0], p[4], p[7], p[3], col, em);
      this.quad(p[7], p[6], p[2], p[3], col, em); this.quad(p[0], p[1], p[5], p[4], col, em);
      return this;
    }
    // Z 軸まわりの回転体。prof は [z, 半径, 色?, 発光?] の列
    lathe(n, prof, col, em = 0, open = false) {
      const pt = (i, k) => {
        const t = ((i + 0.5) / n) * Math.PI * 2;
        return [Math.cos(t) * prof[k][1], Math.sin(t) * prof[k][1], prof[k][0]];
      };
      const last = prof.length - 1;
      for (let i = 0; i < n; i++) {
        for (let k = 0; k < last; k++) {
          const c = prof[k][2] || col, e = prof[k][3] === undefined ? em : prof[k][3];
          const a = pt(i, k), b = pt(i + 1, k), d = pt(i, k + 1), f = pt(i + 1, k + 1);
          if (prof[k][1] > 1e-6) this.tri(a, b, f, c, e);
          if (prof[k + 1][1] > 1e-6) this.tri(a, f, d, c, e);
        }
        if (!open) {
          if (prof[0][1] > 1e-6) this.tri([0, 0, prof[0][0]], pt(i + 1, 0), pt(i, 0), col, em);
          if (prof[last][1] > 1e-6) this.tri([0, 0, prof[last][0]], pt(i, last), pt(i + 1, last), col, em);
        }
      }
      return this;
    }
    // Z 軸を法線とする角ばった輪
    torus(n, R, w, h, col, em = 0) {
      this.lathe(n, [[-h, R - w], [-h, R + w], [h, R + w], [h, R - w], [-h, R - w]], col, em, true);
      return this;
    }
    done() { return new Float32Array(this.v); }
  }

  function ico(sub) {
    const t = (1 + Math.sqrt(5)) / 2;
    const p = [[-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0], [0, -1, t], [0, 1, t], [0, -1, -t], [0, 1, -t], [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1]].map(V.norm);
    const f = [[0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11], [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8], [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9], [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1]];
    const tris = [];
    // 各面を sub 分割した三角格子にする
    for (const [a, b, c] of f) {
      const P = (i, j) => V.norm(V.add(V.add(V.mul(p[a], sub - i - j), V.mul(p[b], i)), V.mul(p[c], j)));
      for (let i = 0; i < sub; i++)
        for (let j = 0; j < sub - i; j++) {
          tris.push([P(i, j), P(i + 1, j), P(i, j + 1)]);
          if (i + j < sub - 1) tris.push([P(i + 1, j), P(i + 1, j + 1), P(i, j + 1)]);
        }
    }
    return tris;
  }

  function hash3(x, y, z, s) {
    const h = Math.sin(x * 127.1 + y * 311.7 + z * 74.7 + s * 53.3) * 43758.5453;
    return h - Math.floor(h);
  }
  function noise3(p, s) {
    const i = p.map(Math.floor), f = p.map((v, k) => { const t = v - i[k]; return t * t * (3 - 2 * t); });
    let r = 0;
    for (let k = 0; k < 8; k++) {
      const a = k & 1, b = (k >> 1) & 1, c = k >> 2;
      r += hash3(i[0] + a, i[1] + b, i[2] + c, s) * (a ? f[0] : 1 - f[0]) * (b ? f[1] : 1 - f[1]) * (c ? f[2] : 1 - f[2]);
    }
    return r;
  }

  function rock(seed) {
    const b = new Builder(), sq = [1, 0.78 + hash3(seed, 1, 2, 3) * 0.3, 0.75 + hash3(seed, 4, 5, 6) * 0.3];
    const disp = (p) => {
      let h = 0.72 + noise3(V.mul(p, 1.7), seed) * 0.45 + noise3(V.mul(p, 4.1), seed + 9) * 0.18;
      for (let k = 0; k < 6; k++) { // クレーター
        const c = V.norm([hash3(k, 1, 0, seed) - 0.5, hash3(k, 2, 0, seed) - 0.5, hash3(k, 3, 0, seed) - 0.5]);
        const d = V.dist(p, c) / (0.22 + 0.3 * hash3(k, 4, 0, seed));
        if (d < 1) h -= 0.13 * (1 - d * d);
      }
      return [p[0] * h * sq[0], p[1] * h * sq[1], p[2] * h * sq[2]];
    };
    const c1 = hex(0x9a8470), c2 = hex(0x5b4c44), c3 = hex(0xc9a67c);
    for (const t of ico(7)) {
      const q = t.map(disp), n = noise3(V.mul(t[0], 3.1), seed + 4);
      b.tri(q[0], q[1], q[2], n > 0.66 ? c3 : V.lerp(c2, c1, Math.min(1, n * 1.5)));
    }
    return b.done();
  }

  const rotZ = (a) => (p) => [p[0] * Math.cos(a) - p[1] * Math.sin(a), p[0] * Math.sin(a) + p[1] * Math.cos(a), p[2]];
  const shift = (x, y, z) => (p) => [p[0] + x, p[1] + y, p[2] + z];

  function buildMeshes() {
    const white = hex(0xe9e4d6), gold = hex(0xd9a441), dark = hex(0x2b3038), steel = hex(0x7d8791), panel = hex(0x1d3a5c), amber = hex(0xffc247);
    const hull = hex(0x4a4550), hullD = hex(0x26222c), red = hex(0xff4a26), violet = hex(0xb07cff), bone = hex(0xb9aa9a);
    const m = {};

    let b = new Builder(); // 防衛衛星
    b.lathe(6, [[-0.75, 0.3], [-0.6, 0.42], [0.35, 0.42], [0.5, 0.26]], gold);
    b.lathe(6, [[-0.18, 0.47], [0.1, 0.47]], white);
    b.lathe(8, [[0.5, 0.13], [1.55, 0.09]], steel).lathe(8, [[1.5, 0.15], [1.72, 0.15]], dark).lathe(8, [[1.72, 0.09], [1.74, 0]], amber, 2.5);
    b.box([0, 0.5, -0.2], [0.18, 0.18, 0.5], dark).box([0, 0.62, -0.2], [0.1, 0.06, 0.3], amber, 2);
    for (const a of [0, Math.PI]) b.at(rotZ(a), () => {
      b.box([0.62, 0, -0.1], [0.5, 0.06, 0.06], steel);
      for (let i = 0; i < 3; i++) { b.box([1.15 + i * 0.62, 0, -0.1], [0.56, 0.035, 0.95], panel, 0.12); b.box([1.15 + i * 0.62, 0, -0.1], [0.58, 0.05, 0.05], white); }
    });
    m.sat = b.done();

    b = new Builder(); // 特攻機
    b.lathe(4, [[-0.7, 0.16], [-0.5, 0.34], [0.2, 0.26], [1.15, 0]], hull);
    for (let i = 0; i < 3; i++) b.at(rotZ((i * Math.PI * 2) / 3 + Math.PI / 2), () => {
      b.box([0.55, 0, -0.35], [0.75, 0.07, 0.55], hullD, 0, [0.25, 1]);
      b.box([0.92, 0, -0.35], [0.06, 0.12, 0.8], red, 2.2);
    });
    b.lathe(6, [[-0.82, 0.1], [-0.7, 0.18]], red, 3);
    m.drone = b.done();

    b = new Builder(); // 砲艦
    b.box([0, 0, 0], [0.9, 0.6, 3], hull, 0, [0.5, 0.6]).box([0, 0.38, -0.6], [0.5, 0.3, 1.1], hullD, 0, [0.6, 0.6]);
    b.box([0, 0.5, -0.35], [0.3, 0.08, 0.25], red, 2.5);
    for (const s of [-1, 1]) {
      b.box([s * 0.85, -0.05, -0.35], [0.42, 0.42, 1.9], hullD, 0, [0.7, 0.7]).box([s * 0.55, 0, -0.5], [0.4, 0.12, 0.5], bone);
      b.at(shift(s * 0.85, -0.05, 0), () => b.lathe(6, [[0.6, 0.12], [1.35, 0.1]], bone).lathe(6, [[1.35, 0.07], [1.36, 0]], red, 3).lathe(6, [[-1.36, 0.0], [-1.3, 0.15]], red, 3));
    }
    b.box([0, -0.42, 0.3], [0.16, 0.36, 1.2], bone, 0, [1, 0.4]);
    m.gunship = b.done();

    b = new Builder(); // 狩人（衛星を狙う）
    b.lathe(5, [[-0.6, 0.12], [-0.3, 0.42], [0.25, 0.36], [0.5, 0.16]], hullD).lathe(5, [[0.5, 0.15], [0.58, 0]], violet, 3);
    for (let i = 0; i < 3; i++) b.at(rotZ((i * Math.PI * 2) / 3), () => {
      b.box([0.55, 0, -0.15], [0.5, 0.16, 0.3], bone);
      b.at((p) => [p[0] - Math.max(0, p[2]) * 0.28, p[1], p[2]], () => b.box([0.82, 0, 0.45], [0.14, 0.14, 1.5], hull, 0, [0.2, 0.5]));
      b.box([0.86, 0, -0.35], [0.1, 0.1, 0.2], violet, 2.5);
    });
    m.hunter = b.done();

    b = new Builder(); // 幻影機（瞬間移動）
    b.lathe(4, [[-0.9, 0], [0, 0.34], [0.9, 0]], hullD).torus(12, 0.85, 0.05, 0.05, hex(0x7ee0ff), 1.8);
    b.lathe(4, [[-0.35, 0.36], [0.35, 0.36]], hex(0x7ee0ff), 0.9);
    m.phantom = b.done();

    b = new Builder(); // 母艦の核
    b.lathe(8, [[-3.4, 0.5], [-2.6, 1.3], [-1, 1.6], [-0.7, 2.5], [0.5, 2.5], [0.8, 1.7], [2.2, 1.1], [2.5, 0.85]], hull);
    b.lathe(8, [[-0.35, 2.56], [0.12, 2.56]], red, 1.7).lathe(8, [[2.3, 1.0], [2.45, 1.0]], red, 2).lathe(8, [[2.5, 0.7], [2.55, 0]], red, 3);
    for (let i = 0; i < 8; i++) b.at(rotZ((i * Math.PI) / 4 + Math.PI / 8), () => {
      b.box([1.75, 0, 1.25], [0.5, 0.3, 1.8], i % 2 ? hullD : bone, 0, [0.4, 0.6]);
      b.box([1.45, 0, -2], [0.6, 0.18, 1.5], hullD).box([1.77, 0, -2], [0.05, 0.1, 1.2], red, 1.6);
    });
    b.lathe(8, [[-3.45, 0], [-3.4, 0.42]], red, 3);
    m.boss = b.done();

    b = new Builder(); // 母艦の外環
    b.torus(24, 5.2, 0.16, 0.3, hull).torus(24, 5.4, 0.05, 0.1, red, 0.9);
    for (let i = 0; i < 4; i++) b.at(rotZ((i * Math.PI) / 2 + Math.PI / 4), () => b.box([3.8, 0, 0], [2.7, 0.24, 0.3], bone).box([5.2, 0, 0], [0.8, 1.2, 0.8], hullD));
    m.bossRing = b.done();

    b = new Builder(); // 発生器
    b.lathe(6, [[-0.9, 0.25], [-0.45, 0.62], [0.45, 0.62], [0.9, 0.25]], hullD).lathe(6, [[-0.28, 0.68], [0.28, 0.68]], amber, 2.2).torus(6, 0.95, 0.07, 0.12, bone);
    m.gen = b.done();

    b = new Builder(); // 補給ポッド
    b.lathe(6, [[-0.32, 0.0], [0, 0.42], [0.32, 0]], [1, 1, 1], 1.4).torus(6, 0.72, 0.05, 0.16, white);
    for (let i = 0; i < 6; i += 2) b.at(rotZ((i * Math.PI) / 3 + Math.PI / 6), () => b.box([0.72, 0, 0], [0.16, 0.24, 0.44], dark));
    m.pod = b.done();

    b = new Builder(); // 誘導弾
    b.lathe(6, [[-0.4, 0.08], [0.25, 0.09], [0.5, 0]], white).lathe(6, [[-0.45, 0.0], [-0.4, 0.07]], amber, 3);
    for (let i = 0; i < 4; i++) b.at(rotZ((i * Math.PI) / 2), () => b.box([0.14, 0, -0.28], [0.14, 0.02, 0.2], gold));
    m.missile = b.done();

    b = new Builder(); // 破片
    b.tri([0, 0.6, 0], [-0.4, -0.3, 0.3], [0.5, -0.2, 0.25], steel); b.tri([0, 0.6, 0], [0.5, -0.2, 0.25], [0, -0.3, -0.5], steel);
    b.tri([0, 0.6, 0], [0, -0.3, -0.5], [-0.4, -0.3, 0.3], steel); b.tri([-0.4, -0.3, 0.3], [0, -0.3, -0.5], [0.5, -0.2, 0.25], steel);
    m.shard = b.done();

    m.rock0 = rock(1); m.rock1 = rock(2); m.rock2 = rock(5);
    return m;
  }

  // 惑星などの滑らかな球（位置のみ）
  function buildSphere(sub) {
    const o = [];
    for (const t of ico(sub)) for (const p of t) o.push(p[0], p[1], p[2]);
    return new Float32Array(o);
  }
  // 重心座標つき球。三角格子の双対をとると六角形の障壁パネルになる
  function buildHexSphere(sub) {
    const o = [];
    for (const t of ico(sub)) t.forEach((p, i) => o.push(p[0], p[1], p[2], +(i === 0), +(i === 1), +(i === 2)));
    return new Float32Array(o);
  }

  Object.assign(AK, { buildMeshes, buildSphere, buildHexSphere });
})();
