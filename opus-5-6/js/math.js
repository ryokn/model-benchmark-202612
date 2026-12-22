// ベクトル・行列・乱数・交差判定。すべて依存なしの純粋関数。
(function () {
  'use strict';
  const AK = (window.AK = window.AK || {});

  const V = {
    add: (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]],
    sub: (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]],
    mul: (a, s) => [a[0] * s, a[1] * s, a[2] * s],
    mad: (a, b, s) => [a[0] + b[0] * s, a[1] + b[1] * s, a[2] + b[2] * s],
    dot: (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
    cross: (a, b) => [
      a[1] * b[2] - a[2] * b[1],
      a[2] * b[0] - a[0] * b[2],
      a[0] * b[1] - a[1] * b[0],
    ],
    len: (a) => Math.hypot(a[0], a[1], a[2]),
    dist: (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]),
    norm(a) {
      const l = Math.hypot(a[0], a[1], a[2]);
      return l > 1e-9 ? [a[0] / l, a[1] / l, a[2] / l] : [0, 0, 1];
    },
    lerp: (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t],
    // 単位ベクトル k まわりに v を ang 回転（ロドリゲスの公式）
    rot(v, k, ang) {
      const c = Math.cos(ang), s = Math.sin(ang), d = V.dot(k, v) * (1 - c), x = V.cross(k, v);
      return [v[0] * c + x[0] * s + k[0] * d, v[1] * c + x[1] * s + k[1] * d, v[2] * c + x[2] * s + k[2] * d];
    },
    // n に直交する単位ベクトル
    ortho(n) {
      return V.norm(Math.abs(n[1]) < 0.9 ? V.cross([0, 1, 0], n) : V.cross([1, 0, 0], n));
    },
    // 現在の向き a を目標 b へ最大 ang だけ回す
    turn(a, b, ang) {
      const d = Math.max(-1, Math.min(1, V.dot(a, b)));
      const th = Math.acos(d);
      if (th <= ang || th < 1e-4) return b.slice();
      let ax = V.cross(a, b);
      ax = V.len(ax) < 1e-5 ? V.ortho(a) : V.norm(ax);
      return V.norm(V.rot(a, ax, ang));
    },
  };

  const M = {
    mul(a, b) {
      const o = new Array(16);
      for (let c = 0; c < 4; c++)
        for (let r = 0; r < 4; r++)
          o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
      return o;
    },
    // shift は画面上での中心ずらし（NDC）
    persp(fovy, aspect, n, f, shift) {
      const t = 1 / Math.tan(fovy / 2);
      return [t / aspect, 0, 0, 0, 0, t, 0, 0, -shift[0], -shift[1], (f + n) / (n - f), -1, 0, 0, (2 * f * n) / (n - f), 0];
    },
    view(eye, right, up, back) {
      return [
        right[0], up[0], back[0], 0, right[1], up[1], back[1], 0, right[2], up[2], back[2], 0,
        -V.dot(right, eye), -V.dot(up, eye), -V.dot(back, eye), 1,
      ];
    },
    // +Z を fwd、+Y をなるべく up に向けたモデル行列
    basis(pos, fwd, up, s) {
      let r = V.cross(up, fwd);
      r = V.len(r) < 1e-4 ? V.ortho(fwd) : V.norm(r);
      const u = V.cross(fwd, r);
      return [r[0] * s, r[1] * s, r[2] * s, 0, u[0] * s, u[1] * s, u[2] * s, 0, fwd[0] * s, fwd[1] * s, fwd[2] * s, 0, pos[0], pos[1], pos[2], 1];
    },
  };

  const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
  const lerp = (a, b, t) => a + (b - a) * t;
  // フレームレートに依存しない指数補間の係数
  const damp = (rate, dt) => 1 - Math.exp(-rate * dt);
  const rand = (a = 1, b) => (b === undefined ? Math.random() * a : a + Math.random() * (b - a));
  const pick = (arr) => arr[(Math.random() * arr.length) | 0];
  function randDir() {
    const z = rand(-1, 1), a = rand(Math.PI * 2), r = Math.sqrt(1 - z * z);
    return [r * Math.cos(a), z, r * Math.sin(a)];
  }
  // dir から最大 ang だけずれた向き
  function jitterDir(dir, ang) {
    const ax = V.norm(V.cross(dir, randDir()));
    return V.norm(V.rot(dir, ax, rand(ang)));
  }
  // 線分 ab が原点中心・半径 r の球と交わるか
  function segHitsOrigin(a, b, r) {
    const d = V.sub(b, a), l2 = V.dot(d, d);
    const t = l2 > 0 ? clamp(-V.dot(a, d) / l2, 0, 1) : 0;
    return V.len(V.mad(a, d, t)) < r;
  }
  // 線分 ab と点 c の最短距離と、そのときの媒介変数
  function segPoint(a, b, c) {
    const d = V.sub(b, a), l2 = V.dot(d, d);
    const t = l2 > 0 ? clamp(V.dot(V.sub(c, a), d) / l2, 0, 1) : 0;
    return { d: V.dist(V.mad(a, d, t), c), t };
  }
  // 半直線と原点中心の球の、手前側の交点までの距離（なければ -1）
  function rayOrigin(o, d, r) {
    const b = V.dot(o, d), c = V.dot(o, o) - r * r, h = b * b - c;
    return h < 0 ? -1 : -b - Math.sqrt(h);
  }
  const KAN = '〇一二三四五六七八九';
  function kanji(n) {
    if (n < 10) return KAN[n];
    if (n < 100) return (n >= 20 ? KAN[(n / 10) | 0] : '') + '十' + (n % 10 ? KAN[n % 10] : '');
    return String(n).split('').map((c) => KAN[+c]).join('');
  }

  Object.assign(AK, { V, M, clamp, lerp, damp, rand, pick, randDir, jitterDir, segHitsOrigin, segPoint, rayOrigin, kanji });
})();
