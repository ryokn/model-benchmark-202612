/* 自前の 3D 射影レンダラ（Canvas 2D 上でカメラ・メッシュ・惑星・星空を描く） */
(function () {
  'use strict';

  var PI = Math.PI;
  var R3 = {};

  /* ---------- 画面サイズとカメラ ---------- */
  var W = 800, H = 600, focal = 600;
  var NEAR = 8;

  var cam = {
    yaw: 0.55, pitch: 0.38, dist: 560,
    tyaw: 0.55, tpitch: 0.38, tdist: 560,
    minDist: 230, maxDist: 980,
    x: 0, y: 0, z: 0,
    fx: 0, fy: 0, fz: -1,
    rx: 1, ry: 0, rz: 0,
    ux: 0, uy: 1, uz: 0,
    fov: 58 * PI / 180
  };
  R3.cam = cam;

  // 太陽（光源）方向
  var LX = 0.62, LY = 0.34, LZ = 0.71;
  (function () {
    var l = Math.sqrt(LX * LX + LY * LY + LZ * LZ);
    LX /= l; LY /= l; LZ /= l;
  })();
  R3.light = { x: LX, y: LY, z: LZ };

  R3.setSize = function (w, h) {
    W = w; H = h;
    focal = 0.5 * Math.min(H, W * 0.8) / Math.tan(cam.fov / 2);
  };
  R3.width = function () { return W; };
  R3.height = function () { return H; };
  R3.focal = function () { return focal; };

  function updateBasis() {
    var cp = Math.cos(cam.pitch);
    cam.x = cam.dist * cp * Math.sin(cam.yaw);
    cam.y = cam.dist * Math.sin(cam.pitch);
    cam.z = cam.dist * cp * Math.cos(cam.yaw);
    var inv = 1 / cam.dist;
    cam.fx = -cam.x * inv; cam.fy = -cam.y * inv; cam.fz = -cam.z * inv;
    // right = normalize(cross(f, up(0,1,0))) = (-fz, 0, fx)
    var rl = Math.sqrt(cam.fz * cam.fz + cam.fx * cam.fx) || 1;
    cam.rx = -cam.fz / rl; cam.ry = 0; cam.rz = cam.fx / rl;
    // up = cross(right, f)
    cam.ux = cam.ry * cam.fz - cam.rz * cam.fy;
    cam.uy = cam.rz * cam.fx - cam.rx * cam.fz;
    cam.uz = cam.rx * cam.fy - cam.ry * cam.fx;
  }

  R3.updateCamera = function (dt) {
    var k = Math.min(1, dt * 9);
    cam.yaw += (cam.tyaw - cam.yaw) * k;
    cam.pitch += (cam.tpitch - cam.pitch) * k;
    cam.dist += (cam.tdist - cam.dist) * k;
    updateBasis();
  };
  R3.rotateCamera = function (dyaw, dpitch) {
    cam.tyaw += dyaw;
    cam.tpitch = Math.max(-1.35, Math.min(1.35, cam.tpitch + dpitch));
  };
  R3.zoomCamera = function (factor) {
    cam.tdist = Math.max(cam.minDist, Math.min(cam.maxDist, cam.tdist * factor));
  };
  R3.resetCamera = function () {
    cam.tyaw = 0.55; cam.tpitch = 0.38; cam.tdist = 560;
  };
  updateBasis();

  // 投影結果（使い回し）
  var P = { x: 0, y: 0, z: 0, s: 0 };
  R3.P = P;

  // ワールド座標 → 画面。カメラの前にあれば true
  R3.project = function (x, y, z) {
    var dx = x - cam.x, dy = y - cam.y, dz = z - cam.z;
    var zc = dx * cam.fx + dy * cam.fy + dz * cam.fz;
    if (zc < NEAR) return false;
    var s = focal / zc;
    P.x = W * 0.5 + (dx * cam.rx + dy * cam.ry + dz * cam.rz) * s;
    P.y = H * 0.5 - (dx * cam.ux + dy * cam.uy + dz * cam.uz) * s;
    P.z = zc;
    P.s = s;
    return true;
  };

  // 画面座標 → ワールド空間のレイ（out に origin / dir を書く）
  R3.screenRay = function (sx, sy, out) {
    var a = (sx - W * 0.5) / focal;
    var b = -(sy - H * 0.5) / focal;
    var dx = cam.fx + cam.rx * a + cam.ux * b;
    var dy = cam.fy + cam.ry * a + cam.uy * b;
    var dz = cam.fz + cam.rz * a + cam.uz * b;
    var l = Math.sqrt(dx * dx + dy * dy + dz * dz);
    out.ox = cam.x; out.oy = cam.y; out.oz = cam.z;
    out.dx = dx / l; out.dy = dy / l; out.dz = dz / l;
    return out;
  };

  /* ---------- 回転行列 ---------- */
  // オイラー角から 3x3 行列（行優先 9 要素）
  R3.euler = function (M, ax, ay, az) {
    var sx = Math.sin(ax), cx = Math.cos(ax);
    var sy = Math.sin(ay), cy = Math.cos(ay);
    var sz = Math.sin(az), cz = Math.cos(az);
    // Ry * Rx * Rz
    M[0] = cy * cz + sy * sx * sz; M[1] = -cy * sz + sy * sx * cz; M[2] = sy * cx;
    M[3] = cx * sz; M[4] = cx * cz; M[5] = -sx;
    M[6] = -sy * cz + cy * sx * sz; M[7] = sy * sz + cy * sx * cz; M[8] = cy * cx;
    return M;
  };

  // +Z を (fx,fy,fz) に向ける行列。roll はローカル Z 軸まわりの回転
  R3.orient = function (M, fx, fy, fz, roll, upx, upy, upz) {
    var l = Math.sqrt(fx * fx + fy * fy + fz * fz) || 1;
    fx /= l; fy /= l; fz /= l;
    var ux = 0, uy = 1, uz = 0;
    if (upx !== undefined) { ux = upx; uy = upy; uz = upz; }
    // 上方向と前方向がほぼ平行なら別の軸に差し替える
    var par = Math.abs(ux * fx + uy * fy + uz * fz) / (Math.sqrt(ux * ux + uy * uy + uz * uz) || 1);
    if (par > 0.98) { ux = 1; uy = 0; uz = 0; if (Math.abs(fx) > 0.98) { ux = 0; uz = 1; } }
    // x = normalize(cross(up, f))
    var xx = uy * fz - uz * fy, xy = uz * fx - ux * fz, xz = ux * fy - uy * fx;
    var xl = Math.sqrt(xx * xx + xy * xy + xz * xz) || 1;
    xx /= xl; xy /= xl; xz /= xl;
    // y = cross(f, x)
    var yx = fy * xz - fz * xy, yy = fz * xx - fx * xz, yz = fx * xy - fy * xx;
    if (roll) {
      var c = Math.cos(roll), s = Math.sin(roll);
      var nx = xx * c + yx * s, ny = xy * c + yy * s, nz = xz * c + yz * s;
      var mx = -xx * s + yx * c, my = -xy * s + yy * c, mz = -xz * s + yz * c;
      xx = nx; xy = ny; xz = nz; yx = mx; yy = my; yz = mz;
    }
    M[0] = xx; M[1] = yx; M[2] = fx;
    M[3] = xy; M[4] = yy; M[5] = fy;
    M[6] = xz; M[7] = yz; M[8] = fz;
    return M;
  };

  /* ---------- メッシュ ---------- */
  function Mesh() { this.v = []; this.f = []; }

  // 凸パーツを追加する。面は中心から外向きに法線が向くよう自動で巻き方向を揃える
  function addPart(mesh, verts, faces, col, opt) {
    opt = opt || {};
    var base = mesh.v.length;
    var cx = 0, cy = 0, cz = 0, i, j;
    for (i = 0; i < verts.length; i++) { cx += verts[i][0]; cy += verts[i][1]; cz += verts[i][2]; }
    cx /= verts.length; cy /= verts.length; cz /= verts.length;
    if (opt.center) { cx = opt.center[0]; cy = opt.center[1]; cz = opt.center[2]; }
    for (i = 0; i < verts.length; i++) mesh.v.push(verts[i]);
    for (i = 0; i < faces.length; i++) {
      var f = faces[i].slice();
      var a = verts[f[0]], b = verts[f[1]], c = verts[f[2]];
      var ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
      var vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
      var nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      var fcx = 0, fcy = 0, fcz = 0;
      for (j = 0; j < f.length; j++) { fcx += verts[f[j]][0]; fcy += verts[f[j]][1]; fcz += verts[f[j]][2]; }
      fcx /= f.length; fcy /= f.length; fcz /= f.length;
      if (nx * (fcx - cx) + ny * (fcy - cy) + nz * (fcz - cz) < 0) f.reverse();
      for (j = 0; j < f.length; j++) f[j] += base;
      var cc = col;
      if (opt.jitter) {
        var k = 1 + (Math.random() - 0.5) * opt.jitter;
        cc = [col[0] * k, col[1] * k, col[2] * k];
      }
      mesh.f.push({ i: f, c: cc, e: opt.emissive || 0 });
    }
  }

  function boxPart(cx, cy, cz, sx, sy, sz) {
    var v = [];
    for (var i = 0; i < 8; i++) {
      v.push([cx + ((i & 1) ? sx : -sx), cy + ((i & 2) ? sy : -sy), cz + ((i & 4) ? sz : -sz)]);
    }
    return {
      v: v,
      f: [[0, 2, 6, 4], [1, 3, 7, 5], [0, 1, 5, 4], [2, 3, 7, 6], [0, 1, 3, 2], [4, 5, 7, 6]]
    };
  }

  // z 軸方向の角柱/円錐台。r1 = 0 で円錐
  function prismPart(cx, cy, cz, n, r0, r1, z0, z1) {
    var v = [], f = [], i;
    for (i = 0; i < n; i++) {
      var a = i / n * PI * 2;
      v.push([cx + Math.cos(a) * r0, cy + Math.sin(a) * r0, cz + z0]);
    }
    var capTop;
    if (r1 > 0.0001) {
      for (i = 0; i < n; i++) {
        var a2 = i / n * PI * 2;
        v.push([cx + Math.cos(a2) * r1, cy + Math.sin(a2) * r1, cz + z1]);
      }
      for (i = 0; i < n; i++) f.push([i, (i + 1) % n, n + (i + 1) % n, n + i]);
      capTop = []; for (i = 0; i < n; i++) capTop.push(n + i);
      f.push(capTop);
    } else {
      v.push([cx, cy, cz + z1]);
      for (i = 0; i < n; i++) f.push([i, (i + 1) % n, n]);
    }
    var cap = []; for (i = 0; i < n; i++) cap.push(i);
    f.push(cap);
    return { v: v, f: f };
  }

  // 辺の長さが違う八面体（機体の菱形胴体用）
  function octaPart(cx, cy, cz, a, b, c, c2) {
    var v = [[cx + a, cy, cz], [cx - a, cy, cz], [cx, cy + b, cz], [cx, cy - b, cz], [cx, cy, cz + c], [cx, cy, cz - (c2 == null ? c : c2)]];
    var f = [[0, 2, 4], [2, 1, 4], [1, 3, 4], [3, 0, 4], [2, 0, 5], [1, 2, 5], [3, 1, 5], [0, 3, 5]];
    return { v: v, f: f };
  }

  // 細分化した正二十面体（岩・球体用）
  function icoPart(radius, subdiv, noise, rnd) {
    var t = (1 + Math.sqrt(5)) / 2;
    var v = [[-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0], [0, -1, t], [0, 1, t], [0, -1, -t], [0, 1, -t], [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1]];
    var f = [[0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11], [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8],
      [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9], [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1]];
    var i;
    for (i = 0; i < v.length; i++) {
      var l = Math.hypot(v[i][0], v[i][1], v[i][2]);
      v[i] = [v[i][0] / l, v[i][1] / l, v[i][2] / l];
    }
    for (var s = 0; s < subdiv; s++) {
      var cache = {};
      var mid = function (a, b) {
        var key = a < b ? a + '_' + b : b + '_' + a;
        if (cache[key] != null) return cache[key];
        var p = [(v[a][0] + v[b][0]) / 2, (v[a][1] + v[b][1]) / 2, (v[a][2] + v[b][2]) / 2];
        var ll = Math.hypot(p[0], p[1], p[2]);
        v.push([p[0] / ll, p[1] / ll, p[2] / ll]);
        cache[key] = v.length - 1;
        return cache[key];
      };
      var nf = [];
      for (i = 0; i < f.length; i++) {
        var a = f[i][0], b = f[i][1], c = f[i][2];
        var ab = mid(a, b), bc = mid(b, c), ca = mid(c, a);
        nf.push([a, ab, ca], [b, bc, ab], [c, ca, bc], [ab, bc, ca]);
      }
      f = nf;
    }
    for (i = 0; i < v.length; i++) {
      var k = radius * (1 + (noise || 0) * ((rnd ? rnd() : Math.random()) - 0.5) * 2);
      v[i] = [v[i][0] * k, v[i][1] * k, v[i][2] * k];
    }
    return { v: v, f: f };
  }

  R3.Mesh = Mesh;
  R3.addPart = addPart;
  R3.parts = { box: boxPart, prism: prismPart, octa: octaPart, ico: icoPart };

  // 作業用バッファ
  var tx = new Float32Array(256), ty = new Float32Array(256), tz = new Float32Array(256);
  var wx = new Float32Array(256), wy = new Float32Array(256), wz = new Float32Array(256);
  var vis = [];
  var vdepth = [];

  function cmpDepth(a, b) { return vdepth[b] - vdepth[a]; }

  /* mesh を描く。M: 3x3 行列、(px,py,pz): 位置、scale: 拡大率
     opt: { flash: 0..1 白く光らせる, alpha: 0..1, tint: [r,g,b] 乗算, glow: 0..1 加算発光 } */
  R3.drawMesh = function (ctx, mesh, M, px, py, pz, scale, opt) {
    var verts = mesh.v, n = verts.length, i, j;
    var flash = (opt && opt.flash) || 0;
    var tint = opt && opt.tint;
    var m0 = M[0], m1 = M[1], m2 = M[2], m3 = M[3], m4 = M[4], m5 = M[5], m6 = M[6], m7 = M[7], m8 = M[8];
    for (i = 0; i < n; i++) {
      var v = verts[i];
      var lx = v[0] * scale, ly = v[1] * scale, lz = v[2] * scale;
      var X = m0 * lx + m1 * ly + m2 * lz + px;
      var Y = m3 * lx + m4 * ly + m5 * lz + py;
      var Z = m6 * lx + m7 * ly + m8 * lz + pz;
      wx[i] = X; wy[i] = Y; wz[i] = Z;
      var dx = X - cam.x, dy = Y - cam.y, dz = Z - cam.z;
      var zc = dx * cam.fx + dy * cam.fy + dz * cam.fz;
      if (zc < NEAR) zc = NEAR;
      var s = focal / zc;
      tx[i] = W * 0.5 + (dx * cam.rx + dy * cam.ry + dz * cam.rz) * s;
      ty[i] = H * 0.5 - (dx * cam.ux + dy * cam.uy + dz * cam.uz) * s;
      tz[i] = zc;
    }
    var faces = mesh.f, nf = faces.length;
    vis.length = 0;
    for (i = 0; i < nf; i++) {
      var f = faces[i].i;
      var a = f[0], b = f[1], c = f[2];
      var ux = wx[b] - wx[a], uy = wy[b] - wy[a], uz = wz[b] - wz[a];
      var vx = wx[c] - wx[a], vy = wy[c] - wy[a], vz = wz[c] - wz[a];
      var nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      // 面の中心からカメラへのベクトル
      var cxw = (wx[a] + wx[b] + wx[c]) / 3, cyw = (wy[a] + wy[b] + wy[c]) / 3, czw = (wz[a] + wz[b] + wz[c]) / 3;
      var tcx = cam.x - cxw, tcy = cam.y - cyw, tcz = cam.z - czw;
      if (nx * tcx + ny * tcy + nz * tcz <= 0) continue; // 裏面
      vis.push(i);
      vdepth[i] = (tz[a] + tz[b] + tz[c]) / 3;
    }
    vis.sort(cmpDepth);
    var alpha = opt && opt.alpha != null ? opt.alpha : 1;
    if (alpha < 1) ctx.globalAlpha = alpha;
    ctx.lineWidth = 0.9;
    ctx.lineJoin = 'round';
    for (var q = 0; q < vis.length; q++) {
      var fi = vis[q];
      var face = faces[fi];
      var idx = face.i;
      var A = idx[0], B = idx[1], C = idx[2];
      var ax = wx[B] - wx[A], ay = wy[B] - wy[A], az = wz[B] - wz[A];
      var bx = wx[C] - wx[A], by = wy[C] - wy[A], bz = wz[C] - wz[A];
      var fnx = ay * bz - az * by, fny = az * bx - ax * bz, fnz = ax * by - ay * bx;
      var fl = Math.sqrt(fnx * fnx + fny * fny + fnz * fnz) || 1;
      fnx /= fl; fny /= fl; fnz /= fl;
      var diff = fnx * LX + fny * LY + fnz * LZ;
      if (diff < 0) diff = 0;
      var shade = 0.3 + 0.78 * diff;
      // 擬似リムライト（カメラ側の光）
      var rim = -(fnx * cam.fx + fny * cam.fy + fnz * cam.fz);
      shade += 0.12 * rim;
      var spec = 0;
      if (diff > 0) {
        var hx = LX - cam.fx, hy = LY - cam.fy, hz = LZ - cam.fz;
        var hl = Math.sqrt(hx * hx + hy * hy + hz * hz) || 1;
        var hd = (fnx * hx + fny * hy + fnz * hz) / hl;
        if (hd > 0) spec = Math.pow(hd, 24) * 70;
      }
      var col = face.c;
      var r, g, bl;
      if (face.e) {
        var em = face.e;
        r = col[0] * (shade * (1 - em) + em); g = col[1] * (shade * (1 - em) + em); bl = col[2] * (shade * (1 - em) + em);
      } else {
        r = col[0] * shade + spec; g = col[1] * shade + spec; bl = col[2] * shade + spec;
      }
      if (tint) { r *= tint[0]; g *= tint[1]; bl *= tint[2]; }
      if (flash > 0) {
        r += (255 - r) * flash; g += (255 - g) * flash; bl += (255 - bl) * flash;
      }
      r = r > 255 ? 255 : r; g = g > 255 ? 255 : g; bl = bl > 255 ? 255 : bl;
      var style = 'rgb(' + (r | 0) + ',' + (g | 0) + ',' + (bl | 0) + ')';
      ctx.fillStyle = style;
      ctx.strokeStyle = style;
      ctx.beginPath();
      ctx.moveTo(tx[A], ty[A]);
      for (j = 1; j < idx.length; j++) ctx.lineTo(tx[idx[j]], ty[idx[j]]);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
    if (alpha < 1) ctx.globalAlpha = 1;
  };

  /* ---------- 発光スプライト ---------- */
  var glowCache = {};
  R3.glowSprite = function (r, g, b) {
    var key = r + ',' + g + ',' + b;
    if (glowCache[key]) return glowCache[key];
    var c = document.createElement('canvas');
    c.width = c.height = 64;
    var x = c.getContext('2d');
    var grd = x.createRadialGradient(32, 32, 0, 32, 32, 32);
    grd.addColorStop(0, 'rgba(255,255,255,1)');
    grd.addColorStop(0.18, 'rgba(' + r + ',' + g + ',' + b + ',0.85)');
    grd.addColorStop(0.5, 'rgba(' + r + ',' + g + ',' + b + ',0.22)');
    grd.addColorStop(1, 'rgba(' + r + ',' + g + ',' + b + ',0)');
    x.fillStyle = grd;
    x.fillRect(0, 0, 64, 64);
    glowCache[key] = c;
    return c;
  };
  R3.softSprite = function (r, g, b) { // 中心まで色付きの柔らかい円（煙用）
    var key = 'soft' + r + ',' + g + ',' + b;
    if (glowCache[key]) return glowCache[key];
    var c = document.createElement('canvas');
    c.width = c.height = 64;
    var x = c.getContext('2d');
    var grd = x.createRadialGradient(32, 32, 0, 32, 32, 32);
    grd.addColorStop(0, 'rgba(' + r + ',' + g + ',' + b + ',0.9)');
    grd.addColorStop(0.6, 'rgba(' + r + ',' + g + ',' + b + ',0.35)');
    grd.addColorStop(1, 'rgba(' + r + ',' + g + ',' + b + ',0)');
    x.fillStyle = grd;
    x.fillRect(0, 0, 64, 64);
    glowCache[key] = c;
    return c;
  };

  /* ---------- 乱数・ノイズ（惑星テクスチャ用） ---------- */
  function hash3(x, y, z) {
    var h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 1274126177);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    h = h ^ (h >>> 16);
    return (h >>> 0) / 4294967295;
  }
  function fade(t) { return t * t * (3 - 2 * t); }
  function noise3(x, y, z) {
    var xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
    var xf = fade(x - xi), yf = fade(y - yi), zf = fade(z - zi);
    var c000 = hash3(xi, yi, zi), c100 = hash3(xi + 1, yi, zi);
    var c010 = hash3(xi, yi + 1, zi), c110 = hash3(xi + 1, yi + 1, zi);
    var c001 = hash3(xi, yi, zi + 1), c101 = hash3(xi + 1, yi, zi + 1);
    var c011 = hash3(xi, yi + 1, zi + 1), c111 = hash3(xi + 1, yi + 1, zi + 1);
    var x00 = c000 + (c100 - c000) * xf, x10 = c010 + (c110 - c010) * xf;
    var x01 = c001 + (c101 - c001) * xf, x11 = c011 + (c111 - c011) * xf;
    var y0 = x00 + (x10 - x00) * yf, y1 = x01 + (x11 - x01) * yf;
    return y0 + (y1 - y0) * zf;
  }
  function fbm(x, y, z, oct) {
    var a = 0.5, f = 1, s = 0, norm = 0;
    for (var i = 0; i < oct; i++) {
      s += a * noise3(x * f, y * f, z * f);
      norm += a;
      a *= 0.5; f *= 2.03;
    }
    return s / norm;
  }
  function mix(a, b, t) { return a + (b - a) * t; }
  function smooth(e0, e1, x) { var t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0))); return t * t * (3 - 2 * t); }

  /* ---------- 惑星 ---------- */
  var TW = 640, TH = 320;
  var landTex = null;   // RGB + ocean フラグ
  var cloudTex = null;  // 雲の濃さ 0..255
  var cityTex = null;   // 夜側の街明かり
  var PS = 210;
  var planetCanvas = null, pctx = null, pimg = null;
  var pnx = null, pny = null, pnz = null, palpha = null;

  function buildPlanet() {
    landTex = new Uint8ClampedArray(TW * TH * 4);
    cloudTex = new Uint8ClampedArray(TW * TH);
    cityTex = new Uint8Array(TW * TH);
    var u, v, o;
    for (v = 0; v < TH; v++) {
      var lat = (0.5 - (v + 0.5) / TH) * PI;
      var cl = Math.cos(lat), sl = Math.sin(lat);
      for (u = 0; u < TW; u++) {
        var lon = ((u + 0.5) / TW - 0.5) * PI * 2;
        var x = cl * Math.sin(lon), y = sl, z = cl * Math.cos(lon);
        var h = fbm(x * 2.1 + 7, y * 2.1 + 3, z * 2.1 + 11, 5);
        var moist = fbm(x * 3.0 + 40, y * 3.0 + 9, z * 3.0 + 2, 3);
        var r, g, b, ocean = 0;
        var polar = Math.abs(lat) / (PI / 2) + (fbm(x * 5, y * 5, z * 5, 3) - 0.5) * 0.25;
        if (h < 0.5) {
          var t = smooth(0.32, 0.5, h);
          r = mix(8, 26, t); g = mix(28, 110, t); b = mix(78, 170, t);
          ocean = 255;
        } else if (h < 0.525) {
          r = 205; g = 190; b = 140;
        } else if (h < 0.64) {
          var t2 = smooth(0.525, 0.64, h);
          if (moist < 0.45 && Math.abs(lat) < 0.9) {
            r = mix(190, 160, t2); g = mix(160, 120, t2); b = mix(100, 80, t2);
          } else {
            r = mix(70, 40, t2); g = mix(140, 100, t2); b = mix(60, 45, t2);
          }
        } else if (h < 0.72) {
          var t3 = smooth(0.64, 0.72, h);
          r = mix(100, 150, t3); g = mix(88, 135, t3); b = mix(66, 120, t3);
        } else {
          r = 238; g = 242; b = 248;
        }
        if (polar > 0.82) {
          var ice = smooth(0.82, 0.9, polar);
          r = mix(r, 240, ice); g = mix(g, 245, ice); b = mix(b, 252, ice);
          if (ice > 0.5) ocean = 0;
        }
        o = (v * TW + u) * 4;
        landTex[o] = r; landTex[o + 1] = g; landTex[o + 2] = b; landTex[o + 3] = ocean;
        var c = fbm(x * 2.6 + 90, y * 3.4 + 15, z * 2.6 + 33, 5);
        cloudTex[v * TW + u] = smooth(0.52, 0.74, c) * 255;
        if (!ocean && h > 0.527 && h < 0.62 && polar < 0.7 && moist > 0.42 && hash3(u, v, 77) < 0.035) cityTex[v * TW + u] = 1;
      }
    }
    planetCanvas = document.createElement('canvas');
    planetCanvas.width = planetCanvas.height = PS;
    pctx = planetCanvas.getContext('2d');
    pimg = pctx.createImageData(PS, PS);
    pnx = new Float32Array(PS * PS); pny = new Float32Array(PS * PS); pnz = new Float32Array(PS * PS);
    palpha = new Uint8ClampedArray(PS * PS);
    for (var j = 0; j < PS; j++) {
      for (var i = 0; i < PS; i++) {
        var px = (i + 0.5) / PS * 2 - 1, py = 1 - (j + 0.5) / PS * 2;
        var r2 = px * px + py * py;
        var idx = j * PS + i;
        var rr = Math.sqrt(r2);
        var a = (1 - rr) * PS * 0.5;
        palpha[idx] = a <= 0 ? 0 : (a >= 1 ? 255 : a * 255);
        var rc = Math.min(rr, 0.9995);
        var k = rr > 0.9995 ? 0.9995 / rr : 1;
        pnx[idx] = px * k; pny[idx] = py * k;
        pnz[idx] = Math.sqrt(Math.max(0, 1 - rc * rc));
      }
    }
  }

  // 惑星本体のテクスチャを現在のカメラ向きで更新する
  R3.renderPlanetTexture = function (spin, cloudSpin) {
    if (!landTex) buildPlanet();
    var data = pimg.data;
    var cs = Math.cos(spin), sn = Math.sin(spin);
    var ccs = Math.cos(cloudSpin), csn = Math.sin(cloudSpin);
    var rx = cam.rx, ry = cam.ry, rz = cam.rz, ux = cam.ux, uy = cam.uy, uz = cam.uz;
    var bx = -cam.fx, by = -cam.fy, bz = -cam.fz;
    // ハーフベクトル（光源とカメラ）
    var hx = LX + bx, hy = LY + by, hz = LZ + bz;
    var hl = Math.sqrt(hx * hx + hy * hy + hz * hz) || 1;
    hx /= hl; hy /= hl; hz /= hl;
    var total = PS * PS;
    for (var p = 0; p < total; p++) {
      var al = palpha[p];
      var o = p * 4;
      if (al === 0) { data[o + 3] = 0; continue; }
      var vx = pnx[p], vy = pny[p], vz = pnz[p];
      var nx = vx * rx + vy * ux + vz * bx;
      var ny = vx * ry + vy * uy + vz * by;
      var nz = vx * rz + vy * uz + vz * bz;
      // 自転（Y 軸）の逆回転でテクスチャ座標へ
      var lx = nx * cs - nz * sn, lz = nx * sn + nz * cs;
      var lon = Math.atan2(lx, lz);
      var lat = Math.asin(ny > 1 ? 1 : (ny < -1 ? -1 : ny));
      var tu = ((lon / (PI * 2) + 0.5) * TW) | 0;
      var tv = ((0.5 - lat / PI) * TH) | 0;
      if (tu >= TW) tu = TW - 1;
      if (tv >= TH) tv = TH - 1;
      var to = (tv * TW + tu) * 4;
      var r = landTex[to], g = landTex[to + 1], b = landTex[to + 2];
      var ocean = landTex[to + 3];
      // 雲（別速度で回転）
      var clx = nx * ccs - nz * csn, clz = nx * csn + nz * ccs;
      var clon = Math.atan2(clx, clz);
      var ctu = ((clon / (PI * 2) + 0.5) * TW) | 0;
      if (ctu >= TW) ctu = TW - 1;
      var cloud = cloudTex[tv * TW + ctu] / 255 * 0.88;
      var nl = nx * LX + ny * LY + nz * LZ;
      var diff = smooth(-0.12, 0.45, nl);
      var spec = 0;
      if (ocean) {
        var hd = nx * hx + ny * hy + nz * hz;
        if (hd > 0) spec = Math.pow(hd, 60) * 160 * diff;
      }
      var light = 0.07 + 0.98 * diff;
      // 夜側の街明かり風の暖色（陸地のみ、雲なし）
      var night = 0;
      if (cityTex[tv * TW + tu] && diff < 0.15 && cloud < 0.25) night = 120 * (0.15 - diff) / 0.15;
      var rr = r * light + spec + night;
      var gg = g * light + spec + night * 0.8;
      var bb = b * light + spec + night * 0.3;
      if (cloud > 0.01) {
        var cl = 255 * (0.12 + 0.95 * diff);
        rr = mix(rr, cl, cloud); gg = mix(gg, cl, cloud); bb = mix(bb, cl, cloud);
      }
      // 大気のリム
      var rim = Math.pow(1 - vz, 2.6);
      var rimLight = 0.18 + 0.9 * diff;
      rr += 70 * rim * rimLight; gg += 140 * rim * rimLight; bb += 255 * rim * rimLight;
      data[o] = rr; data[o + 1] = gg; data[o + 2] = bb; data[o + 3] = al;
    }
    pctx.putImageData(pimg, 0, 0);
    return planetCanvas;
  };

  // 惑星・シールドなど球体の画面上の半径（透視を考慮した輪郭）
  R3.sphereScreenRadius = function (r, depth) {
    var d2 = depth * depth - r * r;
    if (d2 <= 1) return 9999;
    return focal * r / Math.sqrt(d2);
  };

  /* ---------- 背景（星空・星雲・太陽） ---------- */
  var stars = [];
  var nebulae = [];
  (function () {
    var seed = 12345;
    function rnd() { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; }
    for (var i = 0; i < 520; i++) {
      var z = rnd() * 2 - 1, a = rnd() * PI * 2, rr = Math.sqrt(1 - z * z);
      var tint = rnd();
      stars.push({
        x: rr * Math.cos(a), y: z, z: rr * Math.sin(a),
        b: 0.25 + rnd() * 0.75,
        s: rnd() < 0.08 ? 2 : 1,
        tw: 0.5 + rnd() * 2.5, ph: rnd() * 6,
        c: tint < 0.15 ? '170,200,255' : (tint > 0.88 ? '255,225,180' : '255,255,255')
      });
    }
    var cols = [[90, 60, 200], [30, 100, 190], [170, 50, 130], [40, 140, 150]];
    for (var n = 0; n < 6; n++) {
      var zz = rnd() * 1.6 - 0.8, aa = rnd() * PI * 2, r2 = Math.sqrt(1 - zz * zz);
      var cc = cols[n % cols.length];
      nebulae.push({ x: r2 * Math.cos(aa), y: zz, z: r2 * Math.sin(aa), r: 0.5 + rnd() * 0.5, c: cc, spr: R3.glowSprite(cc[0], cc[1], cc[2]) });
    }
  })();

  R3.drawBackground = function (ctx, t) {
    var grd = ctx.createLinearGradient(0, 0, 0, H);
    grd.addColorStop(0, '#04060f');
    grd.addColorStop(1, '#0a0d1e');
    ctx.fillStyle = grd;
    ctx.fillRect(0, 0, W, H);
    var i, s;
    ctx.globalCompositeOperation = 'lighter';
    for (i = 0; i < nebulae.length; i++) {
      var nb = nebulae[i];
      var zc = nb.x * cam.fx + nb.y * cam.fy + nb.z * cam.fz;
      if (zc < 0.15) continue;
      var sx = W * 0.5 + (nb.x * cam.rx + nb.y * cam.ry + nb.z * cam.rz) / zc * focal;
      var sy = H * 0.5 - (nb.x * cam.ux + nb.y * cam.uy + nb.z * cam.uz) / zc * focal;
      var rad = nb.r * focal * 0.9;
      ctx.globalAlpha = 0.16;
      ctx.drawImage(nb.spr, sx - rad, sy - rad, rad * 2, rad * 2);
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    for (i = 0; i < stars.length; i++) {
      s = stars[i];
      var z2 = s.x * cam.fx + s.y * cam.fy + s.z * cam.fz;
      if (z2 < 0.05) continue;
      var px = W * 0.5 + (s.x * cam.rx + s.y * cam.ry + s.z * cam.rz) / z2 * focal;
      var py = H * 0.5 - (s.x * cam.ux + s.y * cam.uy + s.z * cam.uz) / z2 * focal;
      if (px < -2 || px > W + 2 || py < -2 || py > H + 2) continue;
      var a = s.b * (0.72 + 0.28 * Math.sin(t * s.tw + s.ph));
      ctx.fillStyle = 'rgba(' + s.c + ',' + a.toFixed(2) + ')';
      ctx.fillRect(px, py, s.s, s.s);
    }
    // 太陽のフレア
    var sz = LX * cam.fx + LY * cam.fy + LZ * cam.fz;
    if (sz > 0.1) {
      var sx2 = W * 0.5 + (LX * cam.rx + LY * cam.ry + LZ * cam.rz) / sz * focal;
      var sy2 = H * 0.5 - (LX * cam.ux + LY * cam.uy + LZ * cam.uz) / sz * focal;
      var spr = R3.glowSprite(255, 214, 140);
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = 0.55;
      var rr = focal * 0.28;
      ctx.drawImage(spr, sx2 - rr, sy2 - rr, rr * 2, rr * 2);
      ctx.globalAlpha = 0.9;
      rr = focal * 0.06;
      ctx.drawImage(spr, sx2 - rr, sy2 - rr, rr * 2, rr * 2);
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
    }
  };

  window.R3 = R3;
})();
