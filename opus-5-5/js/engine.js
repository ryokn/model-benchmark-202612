/* 軌道防衛 — 描画エンジン（WebGL1 / 外部ライブラリなし）
 * ベクトル・行列演算、シェーダー、メッシュ生成、ポイント／ライン一括描画を担当する。 */
'use strict';

/* ================= ベクトル演算 ================= */
const V = {
  add: (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]],
  sub: (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]],
  mul: (a, s) => [a[0] * s, a[1] * s, a[2] * s],
  madd: (a, b, s) => [a[0] + b[0] * s, a[1] + b[1] * s, a[2] + b[2] * s],
  dot: (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
  cross: (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]],
  len: (a) => Math.hypot(a[0], a[1], a[2]),
  norm: (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; },
  dist: (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]),
  lerp: (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t],
  copy: (a) => [a[0], a[1], a[2]],
};

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const rand = (a, b) => a + Math.random() * (b - a);

function randDir() {
  const z = Math.random() * 2 - 1, t = Math.random() * Math.PI * 2, r = Math.sqrt(1 - z * z);
  return [r * Math.cos(t), z, r * Math.sin(t)];
}
function perpOf(v) {
  const a = Math.abs(v[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0];
  return V.norm(V.cross(v, a));
}
/** ロドリゲスの回転公式 */
function rotateAxis(v, axis, ang) {
  const c = Math.cos(ang), s = Math.sin(ang), d = V.dot(axis, v) * (1 - c), cr = V.cross(axis, v);
  return [v[0] * c + cr[0] * s + axis[0] * d, v[1] * c + cr[1] * s + axis[1] * d, v[2] * c + cr[2] * s + axis[2] * d];
}
/** 線分 a-b と点 p の最短距離 */
function segPointDist(a, b, p) {
  const ab = V.sub(b, a), l2 = V.dot(ab, ab);
  const t = l2 > 0 ? clamp(V.dot(V.sub(p, a), ab) / l2, 0, 1) : 0;
  return V.dist(V.madd(a, ab, t), p);
}

/* ================= 4x4 行列（列優先） ================= */
const M4 = {
  persp(fovy, aspect, n, f) {
    const t = 1 / Math.tan(fovy / 2), m = new Float32Array(16);
    m[0] = t / aspect; m[5] = t; m[10] = (f + n) / (n - f); m[11] = -1; m[14] = (2 * f * n) / (n - f);
    return m;
  },
  lookAt(e, c, up) {
    const z = V.norm(V.sub(e, c)), x = V.norm(V.cross(up, z)), y = V.cross(z, x);
    return new Float32Array([
      x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0,
      -V.dot(x, e), -V.dot(y, e), -V.dot(z, e), 1]);
  },
  mul(a, b) {
    const o = new Float32Array(16);
    for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) {
      let s = 0;
      for (let k = 0; k < 4; k++) s += a[i + k * 4] * b[k + j * 4];
      o[i + j * 4] = s;
    }
    return o;
  },
  fromBasis(p, x, y, z, s) {
    return new Float32Array([
      x[0] * s, x[1] * s, x[2] * s, 0, y[0] * s, y[1] * s, y[2] * s, 0,
      z[0] * s, z[1] * s, z[2] * s, 0, p[0], p[1], p[2], 1]);
  },
  /** +Z を fwd に向けたモデル行列 */
  orient(p, fwd, upHint, s, roll) {
    const z = V.norm(fwd);
    let x = V.cross(upHint, z);
    if (V.len(x) < 1e-4) x = perpOf(z);
    x = V.norm(x);
    let y = V.cross(z, x);
    if (roll) { x = rotateAxis(x, z, roll); y = rotateAxis(y, z, roll); }
    return M4.fromBasis(p, x, y, z, s);
  },
  axisAngle(p, axis, ang, s) {
    return M4.fromBasis(p, rotateAxis([1, 0, 0], axis, ang), rotateAxis([0, 1, 0], axis, ang), rotateAxis([0, 0, 1], axis, ang), s);
  },
  /** X 軸回転 + 平行移動 + スケール */
  rotX(t, p, s) {
    const c = Math.cos(t), sn = Math.sin(t);
    return M4.fromBasis(p || [0, 0, 0], [1, 0, 0], [0, c, sn], [0, -sn, c], s || 1);
  },
  xform(m, v) {
    return [
      m[0] * v[0] + m[4] * v[1] + m[8] * v[2] + m[12],
      m[1] * v[0] + m[5] * v[1] + m[9] * v[2] + m[13],
      m[2] * v[0] + m[6] * v[1] + m[10] * v[2] + m[14],
      m[3] * v[0] + m[7] * v[1] + m[11] * v[2] + m[15]];
  },
};

/* ================= シェーダー ================= */
const PREC = `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
`;

const VS_MESH = `
attribute vec3 aPos; attribute vec3 aNor;
uniform mat4 uVP; uniform mat4 uM;
varying vec3 vN; varying vec3 vW; varying vec3 vL;
void main(){
  vec4 w = uM * vec4(aPos, 1.0);
  vW = w.xyz; vN = mat3(uM) * aNor; vL = aPos;
  gl_Position = uVP * w;
}`;

const FS_MESH = PREC + `
uniform vec3 uColor; uniform vec3 uEmi; uniform vec3 uLight; uniform vec3 uCam;
uniform float uMode; uniform float uAlpha; uniform float uTime;
uniform vec3 uHitDir; uniform float uHitT;
varying vec3 vN; varying vec3 vW; varying vec3 vL;

float hash(vec3 p){ p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float noise(vec3 x){
  vec3 i = floor(x); vec3 f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(hash(i), hash(i + vec3(1,0,0)), f.x), mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x), mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y), f.z);
}
float fbm(vec3 p){ float v = 0.0, a = 0.5; for (int i = 0; i < 5; i++){ v += a * noise(p); p *= 2.03; a *= 0.5; } return v; }

void main(){
  vec3 N = normalize(vN); vec3 V = normalize(uCam - vW); vec3 L = normalize(uLight);
  float ndl = dot(N, L);
  if (uMode > 1.5 && uMode < 3.5) {
    // 2: 大気・ノヴァ（フレネル加算）  3: シールド
    float nv = dot(N, V);
    if (nv < 0.0) discard;
    float fr = pow(1.0 - nv, uMode < 2.5 ? 3.0 : 2.2);
    vec3 p = normalize(vL);
    float a;
    if (uMode < 2.5) {
      a = fr * uAlpha * (0.35 + 0.65 * clamp(ndl + 0.35, 0.0, 1.0));
    } else {
      float g = abs(sin(p.x * 26.0 + uTime) * sin(p.y * 26.0) * sin(p.z * 26.0 - uTime));
      float grid = smoothstep(0.82, 1.0, g);
      float d = acos(clamp(dot(p, normalize(uHitDir)), -1.0, 1.0));
      float ring = exp(-pow((d - (1.0 - uHitT) * 1.6) * 7.0, 2.0)) * uHitT;
      float spot = smoothstep(0.7, 0.0, d) * uHitT;
      a = (fr * 0.55 + grid * 0.12 + 0.03 + ring * 0.9 + spot * 0.6) * uAlpha;
    }
    gl_FragColor = vec4(uColor * a, a);
    return;
  }
  if (uMode > 3.5) {
    // 4: 単色半透明  5: 軌道リング帯
    float a = uAlpha;
    if (uMode > 4.5) {
      float ang = atan(vL.z, vL.x);
      float dash = step(0.5, fract(ang * 72.0 / 6.2831853 + uTime * 0.6));
      float r = length(vL.xz);
      float edge = smoothstep(0.0, 0.25, 1.0 - abs(r - 6.5) / 0.32);
      a *= (0.35 + 0.65 * dash) * edge;
    }
    gl_FragColor = vec4(uColor * a, a);
    return;
  }
  vec3 base = uColor;
  vec3 extra = vec3(0.0);
  if (uMode > 0.5) {
    // 1: 惑星（手続き的地表 + 雲 + 夜景）
    vec3 p = normalize(vL);
    float h = fbm(p * 2.2 + vec3(3.1, 1.7, 0.4));
    float lat = abs(p.y);
    vec3 ocean = mix(vec3(0.02, 0.10, 0.30), vec3(0.05, 0.32, 0.55), smoothstep(0.35, 0.52, h));
    vec3 land = mix(vec3(0.16, 0.42, 0.16), vec3(0.48, 0.40, 0.24), smoothstep(0.56, 0.72, h));
    float isLand = step(0.52, h);
    base = mix(ocean, land, isLand);
    base = mix(base, vec3(0.92, 0.95, 1.0), smoothstep(0.72, 0.86, lat + (h - 0.5) * 0.35));
    base *= uColor;
    float c = fbm(p * 3.4 + vec3(uTime * 0.03, 0.0, uTime * 0.01));
    base = mix(base, vec3(1.0), smoothstep(0.55, 0.78, c) * 0.65);
    float night = smoothstep(0.05, -0.25, ndl);
    float city = step(0.74, noise(p * 38.0)) * isLand * night * (1.0 - smoothstep(0.6, 0.8, lat));
    extra = vec3(1.0, 0.75, 0.35) * city * 0.9;
    float spec = pow(max(dot(reflect(-L, N), V), 0.0), 40.0) * (1.0 - isLand) * 0.6;
    extra += vec3(spec);
  } else {
    float spec = pow(max(dot(reflect(-L, N), V), 0.0), 24.0) * 0.35;
    extra = vec3(spec);
  }
  float diff = max(ndl, 0.0);
  float rim = pow(1.0 - max(dot(N, V), 0.0), 3.0) * 0.25;
  vec3 col = base * (0.13 + diff * 0.95) + extra + uEmi + vec3(0.25, 0.4, 0.7) * rim;
  gl_FragColor = vec4(col, uAlpha);
}`;

const VS_POINT = `
attribute vec3 aPos; attribute vec4 aCol; attribute float aSize;
uniform mat4 uVP; uniform float uScale;
varying vec4 vCol;
void main(){
  vec4 p = uVP * vec4(aPos, 1.0);
  gl_Position = p;
  gl_PointSize = clamp(aSize * uScale / max(p.w, 0.001), 1.0, 160.0);
  vCol = aCol;
}`;
const FS_POINT = PREC + `
varying vec4 vCol;
void main(){
  vec2 d = gl_PointCoord - 0.5;
  float r = length(d) * 2.0;
  float a = 1.0 - smoothstep(0.0, 1.0, r);
  a = a * a + smoothstep(0.35, 0.0, r) * 0.6;
  a *= vCol.a;
  gl_FragColor = vec4(vCol.rgb * a, a);
}`;

const VS_LINE = `
attribute vec3 aPos; attribute vec4 aCol;
uniform mat4 uVP;
varying vec4 vCol;
void main(){ gl_Position = uVP * vec4(aPos, 1.0); vCol = aCol; }`;
const FS_LINE = PREC + `
varying vec4 vCol;
void main(){ gl_FragColor = vec4(vCol.rgb * vCol.a, vCol.a); }`;

/* ================= レンダラー ================= */
class Renderer {
  constructor(canvas) {
    const opts = { antialias: true, alpha: false, premultipliedAlpha: false };
    const gl = canvas.getContext('webgl', opts) || canvas.getContext('experimental-webgl', opts);
    if (!gl) throw new Error('WebGL を初期化できませんでした');
    this.gl = gl;
    this.canvas = canvas;
    this.pMesh = this.program(VS_MESH, FS_MESH, ['aPos', 'aNor']);
    this.pPoint = this.program(VS_POINT, FS_POINT, ['aPos', 'aCol', 'aSize']);
    this.pLine = this.program(VS_LINE, FS_LINE, ['aPos', 'aCol']);
    this.MAXP = 12000;
    this.pData = new Float32Array(this.MAXP * 8);
    this.pCount = 0;
    this.pBuf = gl.createBuffer();
    this.MAXL = 6000;
    this.lData = new Float32Array(this.MAXL * 2 * 7);
    this.lCount = 0;
    this.lBuf = gl.createBuffer();
    this.enabledAttribs = 0;
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    this.VP = M4.persp(1, 1, 0.1, 100);
    this.cam = [0, 0, 10];
    this.light = [1, 0, 0];
    this.time = 0;
    this.pointScale = 500;
  }

  program(vsSrc, fsSrc, attribs) {
    const gl = this.gl;
    const sh = (type, src) => {
      const s = gl.createShader(type);
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) {
        throw new Error('シェーダーのコンパイルに失敗: ' + gl.getShaderInfoLog(s));
      }
      return s;
    };
    const p = gl.createProgram();
    gl.attachShader(p, sh(gl.VERTEX_SHADER, vsSrc));
    gl.attachShader(p, sh(gl.FRAGMENT_SHADER, fsSrc));
    attribs.forEach((a, i) => gl.bindAttribLocation(p, i, a));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS) && !gl.isContextLost()) {
      throw new Error('シェーダーのリンクに失敗: ' + gl.getProgramInfoLog(p));
    }
    const u = {};
    const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS) || 0;
    for (let i = 0; i < n; i++) {
      const info = gl.getActiveUniform(p, i);
      u[info.name] = gl.getUniformLocation(p, info.name);
    }
    return { p, u, nAttr: attribs.length };
  }

  useAttribs(n) {
    const gl = this.gl;
    while (this.enabledAttribs < n) gl.enableVertexAttribArray(this.enabledAttribs++);
    while (this.enabledAttribs > n) gl.disableVertexAttribArray(--this.enabledAttribs);
  }

  resize(w, h) {
    this.canvas.width = w; this.canvas.height = h;
    this.gl.viewport(0, 0, w, h);
  }

  /** 位置+法線（6 float/頂点）の三角形列からメッシュを作る */
  mesh(arr) {
    const gl = this.gl, b = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, b);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(arr), gl.STATIC_DRAW);
    return { buf: b, count: arr.length / 6 };
  }

  pointBuffer(arr) {
    const gl = this.gl, b = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, b);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(arr), gl.STATIC_DRAW);
    return { buf: b, count: arr.length / 8 };
  }

  blend(mode) {
    const gl = this.gl;
    if (mode === 'none') { gl.disable(gl.BLEND); gl.depthMask(true); return; }
    gl.enable(gl.BLEND);
    gl.depthMask(false);
    if (mode === 'add') gl.blendFunc(gl.ONE, gl.ONE);
    else gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); // 事前乗算アルファ
  }

  begin(clear) {
    const gl = this.gl;
    gl.clearColor(clear[0], clear[1], clear[2], 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    this.curProg = null;
  }

  use(prog) {
    if (this.curProg === prog) return;
    this.gl.useProgram(prog.p);
    this.useAttribs(prog.nAttr);
    this.curProg = prog;
  }

  drawMesh(m, M, color, emi, mode, alpha, hit) {
    const gl = this.gl, P = this.pMesh, u = P.u;
    this.use(P);
    gl.uniformMatrix4fv(u.uVP, false, this.VP);
    gl.uniformMatrix4fv(u.uM, false, M);
    gl.uniform3fv(u.uColor, color);
    gl.uniform3fv(u.uEmi, emi || [0, 0, 0]);
    gl.uniform3fv(u.uLight, this.light);
    gl.uniform3fv(u.uCam, this.cam);
    gl.uniform1f(u.uMode, mode || 0);
    gl.uniform1f(u.uAlpha, alpha === undefined ? 1 : alpha);
    gl.uniform1f(u.uTime, this.time);
    if (u.uHitDir) gl.uniform3fv(u.uHitDir, hit ? hit.dir : [0, 1, 0]);
    if (u.uHitT) gl.uniform1f(u.uHitT, hit ? hit.t : 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, m.buf);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 24, 0);
    gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 24, 12);
    gl.drawArrays(gl.TRIANGLES, 0, m.count);
  }

  point(p, c, a, size) {
    if (this.pCount >= this.MAXP) return;
    const d = this.pData, o = this.pCount++ * 8;
    d[o] = p[0]; d[o + 1] = p[1]; d[o + 2] = p[2];
    d[o + 3] = c[0]; d[o + 4] = c[1]; d[o + 5] = c[2]; d[o + 6] = a; d[o + 7] = size;
  }

  line(a, b, c, alphaA, alphaB) {
    if (this.lCount >= this.MAXL) return;
    const d = this.lData, o = this.lCount++ * 14;
    d[o] = a[0]; d[o + 1] = a[1]; d[o + 2] = a[2]; d[o + 3] = c[0]; d[o + 4] = c[1]; d[o + 5] = c[2]; d[o + 6] = alphaA;
    d[o + 7] = b[0]; d[o + 8] = b[1]; d[o + 9] = b[2]; d[o + 10] = c[0]; d[o + 11] = c[1]; d[o + 12] = c[2];
    d[o + 13] = alphaB === undefined ? alphaA : alphaB;
  }

  drawPointBuffer(buf, count) {
    const gl = this.gl, P = this.pPoint;
    this.use(P);
    gl.uniformMatrix4fv(P.u.uVP, false, this.VP);
    gl.uniform1f(P.u.uScale, this.pointScale);
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 32, 0);
    gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 32, 12);
    gl.vertexAttribPointer(2, 1, gl.FLOAT, false, 32, 28);
    gl.drawArrays(gl.POINTS, 0, count);
  }

  flushPoints() {
    if (!this.pCount) return;
    const gl = this.gl;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.pBuf);
    gl.bufferData(gl.ARRAY_BUFFER, this.pData.subarray(0, this.pCount * 8), gl.DYNAMIC_DRAW);
    this.drawPointBuffer(this.pBuf, this.pCount);
    this.pCount = 0;
  }

  flushLines() {
    if (!this.lCount) return;
    const gl = this.gl, P = this.pLine;
    this.use(P);
    gl.uniformMatrix4fv(P.u.uVP, false, this.VP);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.lBuf);
    gl.bufferData(gl.ARRAY_BUFFER, this.lData.subarray(0, this.lCount * 14), gl.DYNAMIC_DRAW);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 28, 0);
    gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 28, 12);
    gl.drawArrays(gl.LINES, 0, this.lCount * 2);
    this.lCount = 0;
  }
}

/* ================= メッシュ生成 ================= */
const Geo = {
  /** 三角形を追加。法線は center から外向きになるよう自動で向きをそろえる */
  tri(arr, a, b, c, center) {
    let n = V.norm(V.cross(V.sub(b, a), V.sub(c, a)));
    if (center) {
      const m = [(a[0] + b[0] + c[0]) / 3 - center[0], (a[1] + b[1] + c[1]) / 3 - center[1], (a[2] + b[2] + c[2]) / 3 - center[2]];
      if (V.dot(n, m) < 0) n = V.mul(n, -1);
    }
    arr.push(a[0], a[1], a[2], n[0], n[1], n[2], b[0], b[1], b[2], n[0], n[1], n[2], c[0], c[1], c[2], n[0], n[1], n[2]);
  },
  quad(arr, a, b, c, d, center) { Geo.tri(arr, a, b, c, center); Geo.tri(arr, a, c, d, center); },

  sphere(seg, rings) {
    const arr = [];
    const P = (i, j) => {
      const th = (i / rings) * Math.PI, ph = (j / seg) * Math.PI * 2;
      return [Math.sin(th) * Math.cos(ph), Math.cos(th), Math.sin(th) * Math.sin(ph)];
    };
    for (let i = 0; i < rings; i++) for (let j = 0; j < seg; j++) {
      const a = P(i, j), b = P(i + 1, j), c = P(i + 1, j + 1), d = P(i, j + 1);
      for (const v of [a, b, c, a, c, d]) arr.push(v[0], v[1], v[2], v[0], v[1], v[2]);
    }
    return arr;
  },

  box(arr, c, s) {
    const h = [s[0] / 2, s[1] / 2, s[2] / 2];
    const p = (x, y, z) => [c[0] + x * h[0], c[1] + y * h[1], c[2] + z * h[2]];
    const f = [
      [p(1, -1, -1), p(1, 1, -1), p(1, 1, 1), p(1, -1, 1)], [p(-1, -1, -1), p(-1, -1, 1), p(-1, 1, 1), p(-1, 1, -1)],
      [p(-1, 1, -1), p(-1, 1, 1), p(1, 1, 1), p(1, 1, -1)], [p(-1, -1, -1), p(1, -1, -1), p(1, -1, 1), p(-1, -1, 1)],
      [p(-1, -1, 1), p(1, -1, 1), p(1, 1, 1), p(-1, 1, 1)], [p(-1, -1, -1), p(-1, 1, -1), p(1, 1, -1), p(1, -1, -1)]];
    for (const q of f) Geo.quad(arr, q[0], q[1], q[2], q[3], c);
  },

  icosa(sub) {
    const t = (1 + Math.sqrt(5)) / 2;
    let v = [[-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0], [0, -1, t], [0, 1, t], [0, -1, -t], [0, 1, -t], [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1]].map(V.norm);
    let f = [[0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11], [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8],
      [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9], [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1]];
    for (let s = 0; s < sub; s++) {
      const cache = {}, nf = [];
      const mid = (a, b) => {
        const k = a < b ? a + '_' + b : b + '_' + a;
        if (cache[k] === undefined) { v.push(V.norm(V.lerp(v[a], v[b], 0.5))); cache[k] = v.length - 1; }
        return cache[k];
      };
      for (const [a, b, c] of f) {
        const ab = mid(a, b), bc = mid(b, c), ca = mid(c, a);
        nf.push([a, ab, ca], [b, bc, ab], [c, ca, bc], [ab, bc, ca]);
      }
      f = nf;
    }
    return { v, f };
  },

  /** でこぼこの岩（フラットシェーディング） */
  rock(seed) {
    const { v, f } = Geo.icosa(1);
    const h = (p) => {
      const x = Math.sin(p[0] * 12.9898 + p[1] * 78.233 + p[2] * 37.719 + seed * 9.17) * 43758.5453;
      return x - Math.floor(x);
    };
    const dv = v.map((p) => V.mul(p, 0.72 + h(p) * 0.5));
    const arr = [];
    for (const [a, b, c] of f) Geo.tri(arr, dv[a], dv[b], dv[c], [0, 0, 0]);
    return arr;
  },

  octa(r) {
    const arr = [], P = [[r, 0, 0], [-r, 0, 0], [0, r * 1.3, 0], [0, -r * 1.3, 0], [0, 0, r], [0, 0, -r]];
    const F = [[0, 2, 4], [4, 2, 1], [1, 2, 5], [5, 2, 0], [0, 4, 3], [4, 1, 3], [1, 5, 3], [5, 0, 3]];
    for (const [a, b, c] of F) Geo.tri(arr, P[a], P[b], P[c], [0, 0, 0]);
    return arr;
  },

  torus(R, r, su, sv) {
    const arr = [];
    const P = (i, j) => {
      const u = (i / su) * Math.PI * 2, w = (j / sv) * Math.PI * 2;
      const cx = Math.cos(u), cz = Math.sin(u);
      const n = [cx * Math.cos(w), Math.sin(w), cz * Math.cos(w)];
      return { p: [cx * R + n[0] * r, n[1] * r, cz * R + n[2] * r], n };
    };
    for (let i = 0; i < su; i++) for (let j = 0; j < sv; j++) {
      const a = P(i, j), b = P(i + 1, j), c = P(i + 1, j + 1), d = P(i, j + 1);
      for (const q of [a, b, c, a, c, d]) arr.push(q.p[0], q.p[1], q.p[2], q.n[0], q.n[1], q.n[2]);
    }
    return arr;
  },

  /** 円錐（とげ） */
  cone(arr, base, tip, r, n) {
    const axis = V.norm(V.sub(tip, base)), u = perpOf(axis), w = V.cross(axis, u);
    const c = V.lerp(base, tip, 0.3);
    for (let i = 0; i < n; i++) {
      const a0 = (i / n) * Math.PI * 2, a1 = ((i + 1) / n) * Math.PI * 2;
      const p0 = V.add(base, V.add(V.mul(u, Math.cos(a0) * r), V.mul(w, Math.sin(a0) * r)));
      const p1 = V.add(base, V.add(V.mul(u, Math.cos(a1) * r), V.mul(w, Math.sin(a1) * r)));
      Geo.tri(arr, p0, p1, tip, c);
      Geo.tri(arr, p0, p1, base, c);
    }
  },

  /** 旋回機: 円盤型 */
  saucer() {
    const arr = [], n = 10, top = [0, 0.38, 0], bot = [0, -0.3, 0];
    for (let i = 0; i < n; i++) {
      const a0 = (i / n) * Math.PI * 2, a1 = ((i + 1) / n) * Math.PI * 2;
      const p0 = [Math.cos(a0), 0, Math.sin(a0)], p1 = [Math.cos(a1), 0, Math.sin(a1)];
      Geo.tri(arr, p0, p1, top, [0, 0, 0]);
      Geo.tri(arr, p0, p1, bot, [0, 0, 0]);
    }
    Geo.box(arr, [0, 0.3, 0.2], [0.3, 0.25, 0.5]);
    return arr;
  },

  /** 突撃機: 細長い槍型 */
  dart() {
    const arr = [], nose = [0, 0, 1.7], tail = [0, 0, -0.8];
    const ring = [[0.45, 0, -0.4], [0, 0.4, -0.4], [-0.45, 0, -0.4], [0, -0.4, -0.4]];
    const c = [0, 0, 0];
    for (let i = 0; i < 4; i++) {
      const a = ring[i], b = ring[(i + 1) % 4];
      Geo.tri(arr, a, b, nose, c);
      Geo.tri(arr, a, b, tail, c);
    }
    // 翼
    Geo.tri(arr, [0.3, 0, 0.2], [1.3, -0.05, -0.8], [0.3, 0, -0.6], [0.6, 1, -0.4]);
    Geo.tri(arr, [0.3, 0, 0.2], [1.3, 0.05, -0.8], [0.3, 0, -0.6], [0.6, -1, -0.4]);
    Geo.tri(arr, [-0.3, 0, 0.2], [-1.3, -0.05, -0.8], [-0.3, 0, -0.6], [-0.6, 1, -0.4]);
    Geo.tri(arr, [-0.3, 0, 0.2], [-1.3, 0.05, -0.8], [-0.3, 0, -0.6], [-0.6, -1, -0.4]);
    return arr;
  },

  /** 砲撃機: 箱型ボディ + ポッド + 砲身 */
  gunship() {
    const arr = [];
    Geo.box(arr, [0, 0, 0], [1.0, 0.5, 1.3]);
    Geo.box(arr, [0.8, 0, -0.1], [0.35, 0.35, 1.0]);
    Geo.box(arr, [-0.8, 0, -0.1], [0.35, 0.35, 1.0]);
    Geo.box(arr, [0, 0.05, 1.0], [0.18, 0.18, 0.9]);
    Geo.box(arr, [0, 0.35, -0.2], [0.4, 0.25, 0.5]);
    return arr;
  },

  /** 母艦: リング + とげ */
  bossHull() {
    const arr = Geo.torus(2.1, 0.42, 36, 10);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2, d = [Math.cos(a), 0, Math.sin(a)];
      Geo.cone(arr, V.mul(d, 2.3), V.mul(d, 3.4), 0.3, 6);
    }
    Geo.cone(arr, [0, 0.9, 0], [0, 2.0, 0], 0.35, 8);
    Geo.cone(arr, [0, -0.9, 0], [0, -2.0, 0], 0.35, 8);
    return arr;
  },

  satBody() {
    const arr = [];
    Geo.box(arr, [0, 0, 0], [0.5, 0.5, 0.6]);
    Geo.box(arr, [0, 0, 0.6], [0.14, 0.14, 0.8]);
    Geo.box(arr, [0, 0.33, -0.1], [0.06, 0.25, 0.06]);
    return arr;
  },
  satPanel() {
    const arr = [];
    Geo.box(arr, [0.95, 0, 0], [1.2, 0.04, 0.5]);
    Geo.box(arr, [-0.95, 0, 0], [1.2, 0.04, 0.5]);
    return arr;
  },

  /** XZ 平面の円環帯 */
  annulus(r0, r1, n) {
    const arr = [];
    for (let i = 0; i < n; i++) {
      const a0 = (i / n) * Math.PI * 2, a1 = ((i + 1) / n) * Math.PI * 2;
      const P = (r, a) => [Math.cos(a) * r, 0, Math.sin(a) * r];
      const q = [P(r0, a0), P(r1, a0), P(r1, a1), P(r0, a1)];
      for (const v of [q[0], q[1], q[2], q[0], q[2], q[3]]) arr.push(v[0], v[1], v[2], 0, 1, 0);
    }
    return arr;
  },
};
