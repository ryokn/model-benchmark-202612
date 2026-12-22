// ベクトル・行列の最小実装。ブラウザと Node の両方で読み込める。
(function (OG) {
  'use strict';

  const V = {
    add: (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]],
    sub: (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]],
    scale: (a, s) => [a[0] * s, a[1] * s, a[2] * s],
    // a + b * s
    mad: (a, b, s) => [a[0] + b[0] * s, a[1] + b[1] * s, a[2] + b[2] * s],
    dot: (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
    cross: (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]],
    len: (a) => Math.hypot(a[0], a[1], a[2]),
    dist: (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]),
    norm(a) {
      const l = Math.hypot(a[0], a[1], a[2]);
      return l > 1e-9 ? [a[0] / l, a[1] / l, a[2] / l] : [0, 1, 0];
    },
    lerp: (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t],
    // 単位軸 k まわりに a を angle ラジアン回転する
    rotate(a, k, angle) {
      const c = Math.cos(angle), s = Math.sin(angle);
      const kxa = V.cross(k, a);
      const kd = V.dot(k, a) * (1 - c);
      return [
        a[0] * c + kxa[0] * s + k[0] * kd,
        a[1] * c + kxa[1] * s + k[1] * kd,
        a[2] * c + kxa[2] * s + k[2] * kd,
      ];
    },
    // a に直交する単位ベクトルを1本返す
    perp(a) {
      const ref = Math.abs(a[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
      return V.norm(V.cross(a, ref));
    },
    // 線分 p0-p1 と点 c の最短距離
    segDist(p0, p1, c) {
      const d = V.sub(p1, p0);
      const l2 = V.dot(d, d);
      let t = l2 > 0 ? V.dot(V.sub(c, p0), d) / l2 : 0;
      t = Math.max(0, Math.min(1, t));
      return V.dist(V.mad(p0, d, t), c);
    },
  };

  // 列優先の 4x4 行列
  const M = {
    perspective(fovY, aspect, near, far) {
      const f = 1 / Math.tan(fovY / 2), nf = 1 / (near - far);
      return new Float32Array([
        f / aspect, 0, 0, 0,
        0, f, 0, 0,
        0, 0, (far + near) * nf, -1,
        0, 0, 2 * far * near * nf, 0,
      ]);
    },
    lookAt(eye, target, up) {
      const z = V.norm(V.sub(eye, target));
      const x = V.norm(V.cross(up, z));
      const y = V.cross(z, x);
      return new Float32Array([
        x[0], y[0], z[0], 0,
        x[1], y[1], z[1], 0,
        x[2], y[2], z[2], 0,
        -V.dot(x, eye), -V.dot(y, eye), -V.dot(z, eye), 1,
      ]);
    },
    mul(a, b) {
      const o = new Float32Array(16);
      for (let c = 0; c < 4; c++) {
        for (let r = 0; r < 4; r++) {
          o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
        }
      }
      return o;
    },
    // 基底ベクトル (right, up, forward) と位置・拡大率からモデル行列を作る
    basis(pos, right, up, fwd, s) {
      return new Float32Array([
        right[0] * s, right[1] * s, right[2] * s, 0,
        up[0] * s, up[1] * s, up[2] * s, 0,
        fwd[0] * s, fwd[1] * s, fwd[2] * s, 0,
        pos[0], pos[1], pos[2], 1,
      ]);
    },
    // fwd を前方 (+Z) に向けるモデル行列
    orient(pos, fwd, s, roll) {
      const f = V.norm(fwd);
      let r = V.perp(f);
      if (roll) r = V.rotate(r, f, roll);
      const u = V.cross(f, r);
      return M.basis(pos, r, u, f, s);
    },
  };

  OG.V = V;
  OG.M = M;
})((globalThis.OG = globalThis.OG || {}));
