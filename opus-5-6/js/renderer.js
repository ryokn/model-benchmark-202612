// WebGL2 レンダラー。HDR描画 → MSAA解決 → ブルーム → トーンマップ。
(function () {
  'use strict';
  const AK = window.AK, { V, M } = AK;

  const MESH_F = 24, LINE_F = 15, PART_F = 10;
  // キューブマップ各面の (s, t, 前) 基底。列優先
  const FACES = [
    [0, 0, -1, 0, -1, 0, 1, 0, 0], [0, 0, 1, 0, -1, 0, -1, 0, 0], [1, 0, 0, 0, 0, 1, 0, 1, 0],
    [1, 0, 0, 0, 0, -1, 0, -1, 0], [1, 0, 0, 0, -1, 0, 0, 0, 1], [-1, 0, 0, 0, -1, 0, 0, 0, -1],
  ];

  class Renderer {
    constructor(canvas) {
      this.canvas = canvas;
      const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, depth: false, powerPreference: 'high-performance' });
      if (!gl) throw new Error('WebGL2 を利用できません');
      this.gl = gl;
      this.scale = 1;
      this.meshData = AK.buildMeshes();
      this.lines = new Float32Array(9000 * LINE_F);
      this.parts = new Float32Array(9000 * PART_F);
      this.lineN = this.partN = 0;
      this.init();
    }

    // GL資源をすべて作る。コンテキスト復帰時にも呼ぶ
    init() {
      const gl = this.gl;
      this.hdr = !!gl.getExtension('EXT_color_buffer_float') || !!gl.getExtension('EXT_color_buffer_half_float');
      this.fmt = this.hdr ? gl.RGBA16F : gl.RGBA8;
      this.type = this.hdr ? gl.HALF_FLOAT : gl.UNSIGNED_BYTE;
      const s = gl.getInternalformatParameter(gl.RENDERBUFFER, this.fmt, gl.SAMPLES);
      this.samples = Math.min(4, s && s.length ? s[0] : 0);
      const info = gl.getExtension('WEBGL_debug_renderer_info');
      const name = info ? String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL)) : '';
      this.soft = /swiftshader|llvmpipe|software/i.test(name);
      this.prog = {};
      for (const k in AK.SHADERS) this.prog[k] = this.program(AK.SHADERS[k][0], AK.SHADERS[k][1], k);
      this.empty = gl.createVertexArray();

      this.meshes = {};
      this.instBuf = {};
      for (const k in this.meshData) {
        const vao = gl.createVertexArray(), vb = gl.createBuffer(), ib = gl.createBuffer(), d = this.meshData[k];
        gl.bindVertexArray(vao);
        gl.bindBuffer(gl.ARRAY_BUFFER, vb);
        gl.bufferData(gl.ARRAY_BUFFER, d, gl.STATIC_DRAW);
        this.attrs([[0, 3], [1, 3], [2, 4]], 40, 0);
        gl.bindBuffer(gl.ARRAY_BUFFER, ib);
        this.attrs([[3, 4], [4, 4], [5, 4], [6, 4], [7, 4], [8, 4]], MESH_F * 4, 1);
        this.meshes[k] = { vao, ib, n: d.length / 10, list: [], count: 0 };
      }
      const stat = (data, spec, stride) => {
        const vao = gl.createVertexArray();
        gl.bindVertexArray(vao);
        gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
        gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
        this.attrs(spec, stride * 4, 0);
        return { vao, n: data.length / stride };
      };
      const dyn = (spec, stride) => {
        const vao = gl.createVertexArray(), buf = gl.createBuffer();
        gl.bindVertexArray(vao);
        gl.bindBuffer(gl.ARRAY_BUFFER, buf);
        this.attrs(spec, stride * 4, 1);
        return { vao, buf };
      };
      this.ball = stat(AK.buildSphere(40), [[0, 3]], 3);
      this.hex = stat(AK.buildHexSphere(12), [[0, 3], [1, 3]], 6);
      this.lineG = dyn([[0, 3], [1, 3], [2, 4], [3, 4], [4, 1]], LINE_F);
      this.partG = dyn([[0, 4], [1, 4], [2, 2]], PART_F);
      const st = [];
      const ax = V.norm([0.35, 0.85, -0.4]);
      for (let i = 0; i < 6500; i++) {
        let d = AK.randDir();
        if (i % 3 === 0) d = V.norm(V.mad(d, ax, -V.dot(d, ax) * 0.82)); // 銀河帯に寄せる
        const m = Math.pow(Math.random(), 9), t = Math.random(), b = 0.16 + m * 3.2;
        st.push(d[0], d[1], d[2], 1.1 + m * 2.6, b * (0.75 + t * 0.4), b * 0.86, b * (1.15 - t * 0.45));
      }
      this.stars = stat(new Float32Array(st), [[0, 4], [1, 3]], 7);
      gl.bindVertexArray(null);

      this.sky = this.bake('bakeSky', this.soft ? 128 : 512, 0, false);
      this.texA = this.bake('bakePlanet', this.soft ? 256 : 1024, 0, true);
      this.texB = this.bake('bakePlanet', this.soft ? 256 : 1024, 1, true);
      this.fb = null;
      if (this.w) this.targets();
    }

    program(vs, fs, name) {
      const gl = this.gl, p = gl.createProgram();
      for (const [t, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
        const s = gl.createShader(t);
        gl.shaderSource(s, src);
        gl.compileShader(s);
        gl.attachShader(p, s);
        if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(name + ': ' + gl.getShaderInfoLog(s));
      }
      gl.linkProgram(p);
      if (!gl.getProgramParameter(p, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error(name + ': ' + gl.getProgramInfoLog(p));
      const u = {};
      const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS) || 0;
      for (let i = 0; i < n; i++) {
        const a = gl.getActiveUniform(p, i).name;
        u[a.replace('[0]', '')] = gl.getUniformLocation(p, a);
      }
      return { p, u };
    }

    attrs(spec, stride, div) {
      const gl = this.gl;
      let o = 0;
      for (const [loc, n] of spec) {
        gl.enableVertexAttribArray(loc);
        gl.vertexAttribPointer(loc, n, gl.FLOAT, false, stride, o);
        gl.vertexAttribDivisor(loc, div);
        o += n * 4;
      }
    }

    bake(prog, size, mode, mips) {
      const gl = this.gl, tex = gl.createTexture(), fb = gl.createFramebuffer(), p = this.prog[prog];
      // 高さは8bitだと法線に段差が出るため、可能なら浮動小数で持つ
      const fmt = this.hdr && mode === 1 ? gl.RGBA16F : gl.RGBA8;
      const useHdr = this.hdr && prog === 'bakeSky' ? gl.RGBA16F : fmt;
      gl.bindTexture(gl.TEXTURE_CUBE_MAP, tex);
      gl.texStorage2D(gl.TEXTURE_CUBE_MAP, mips ? Math.log2(size) + 1 : 1, useHdr, size, size);
      gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_MIN_FILTER, mips ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
      gl.viewport(0, 0, size, size);
      gl.disable(gl.DEPTH_TEST);
      gl.disable(gl.BLEND);
      gl.useProgram(p.p);
      gl.bindVertexArray(this.empty);
      if (p.u.uMode) gl.uniform1i(p.u.uMode, mode);
      for (let i = 0; i < 6; i++) {
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_CUBE_MAP_POSITIVE_X + i, tex, 0);
        gl.uniformMatrix3fv(p.u.uFace, false, FACES[i]);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      }
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.deleteFramebuffer(fb);
      if (mips) gl.generateMipmap(gl.TEXTURE_CUBE_MAP);
      return tex;
    }

    resize(cssW, cssH, dpr) {
      // 高解像度画面でも総画素数を抑える
      const cap = this.soft ? 5e5 : 4.2e6;
      const k = Math.min(1, Math.sqrt(cap / (cssW * cssH * dpr * dpr))) * this.scale;
      this.px = dpr * k;
      this.w = Math.max(2, Math.round(cssW * this.px));
      this.h = Math.max(2, Math.round(cssH * this.px));
      if (this.canvas.width !== this.w) this.canvas.width = this.w;
      if (this.canvas.height !== this.h) this.canvas.height = this.h;
      this.targets();
    }

    targets() {
      const gl = this.gl;
      if (this.fb) {
        gl.deleteFramebuffer(this.fb.ms);
        gl.deleteRenderbuffer(this.fb.rc);
        gl.deleteRenderbuffer(this.fb.rd);
        for (const t of [this.fb.scene, ...this.fb.chain]) { gl.deleteTexture(t.tex); gl.deleteFramebuffer(t.fb); }
      }
      const tgt = (w, h) => {
        const tex = gl.createTexture(), fb = gl.createFramebuffer();
        gl.bindTexture(gl.TEXTURE_2D, tex);
        gl.texImage2D(gl.TEXTURE_2D, 0, this.fmt, w, h, 0, gl.RGBA, this.type, null);
        for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
        gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
        return { tex, fb, w, h };
      };
      const f = (this.fb = { chain: [] });
      f.scene = tgt(this.w, this.h);
      let w = this.w, h = this.h;
      for (let i = 0; i < 6 && w > 16 && h > 16; i++) { w = Math.max(1, w >> 1); h = Math.max(1, h >> 1); f.chain.push(tgt(w, h)); }
      f.ms = gl.createFramebuffer();
      f.rc = gl.createRenderbuffer();
      f.rd = gl.createRenderbuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, f.ms);
      gl.bindRenderbuffer(gl.RENDERBUFFER, f.rc);
      gl.renderbufferStorageMultisample(gl.RENDERBUFFER, this.samples, this.fmt, this.w, this.h);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, f.rc);
      gl.bindRenderbuffer(gl.RENDERBUFFER, f.rd);
      gl.renderbufferStorageMultisample(gl.RENDERBUFFER, this.samples, gl.DEPTH_COMPONENT24, this.w, this.h);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, f.rd);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    }

    // --- 1フレーム分の登録 ---
    // tint: [r,g,b,発光倍率] / rim: 縁の光 / flash: 被弾の白飛び
    mesh(name, mat, tint, rim, flash) {
      const m = this.meshes[name];
      const l = m.list;
      let i = m.count++ * MESH_F;
      for (let k = 0; k < 16; k++) l[i++] = mat[k];
      l[i++] = tint[0]; l[i++] = tint[1]; l[i++] = tint[2]; l[i++] = tint[3];
      l[i++] = rim[0]; l[i++] = rim[1]; l[i++] = rim[2]; l[i] = flash;
    }
    line(a, b, ca, cb, w) {
      if (this.lineN >= 9000) return;
      const d = this.lines;
      let i = this.lineN++ * LINE_F;
      d[i++] = a[0]; d[i++] = a[1]; d[i++] = a[2]; d[i++] = b[0]; d[i++] = b[1]; d[i++] = b[2];
      d[i++] = ca[0]; d[i++] = ca[1]; d[i++] = ca[2]; d[i++] = ca[3]; d[i++] = cb[0]; d[i++] = cb[1]; d[i++] = cb[2]; d[i++] = cb[3];
      d[i] = w;
    }
    // kind: 0 光点 / 1 輪 / 2 煙 / 3 星形
    sprite(x, y, z, size, r, g, b, a, kind, rot) {
      if (this.partN >= 9000) return;
      const d = this.parts;
      let i = this.partN++ * PART_F;
      d[i++] = x; d[i++] = y; d[i++] = z; d[i++] = size; d[i++] = r; d[i++] = g; d[i++] = b; d[i++] = a; d[i++] = kind; d[i] = rot;
    }

    use(name, cam) {
      const gl = this.gl, p = this.prog[name], u = p.u;
      gl.useProgram(p.p);
      if (u.uVP) gl.uniformMatrix4fv(u.uVP, false, cam.vp);
      if (u.uEye) gl.uniform3fv(u.uEye, cam.eye);
      return u;
    }

    render(cam, e) {
      const gl = this.gl, f = this.fb;
      if (gl.isContextLost()) { this.flush(); return; }
      gl.bindFramebuffer(gl.FRAMEBUFFER, f.ms);
      gl.viewport(0, 0, this.w, this.h);
      gl.depthMask(true);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.enable(gl.DEPTH_TEST);
      gl.depthFunc(gl.LEQUAL);
      gl.disable(gl.BLEND);
      gl.enable(gl.CULL_FACE);

      let u = this.use('planet', cam);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_CUBE_MAP, this.texA);
      gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_CUBE_MAP, this.texB);
      gl.uniform1i(u.uA, 0); gl.uniform1i(u.uB, 1);
      gl.uniform3fv(u.uSun, e.sun); gl.uniform1f(u.uR, e.R); gl.uniform1f(u.uT, e.time); gl.uniform1f(u.uSpin, e.spin); gl.uniform1f(u.uHp, e.hp);
      gl.uniform4fv(u.uScar, e.scars);
      gl.bindVertexArray(this.ball.vao);
      gl.drawArrays(gl.TRIANGLES, 0, this.ball.n);

      gl.disable(gl.CULL_FACE);
      u = this.use('mesh', cam);
      gl.uniform3fv(u.uSun, e.sun); gl.uniform1f(u.uR, e.R);
      for (const k in this.meshes) {
        const m = this.meshes[k];
        if (!m.count) continue;
        gl.bindVertexArray(m.vao);
        gl.bindBuffer(gl.ARRAY_BUFFER, m.ib);
        m.list.length = m.count * MESH_F;
        gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(m.list), gl.DYNAMIC_DRAW);
        gl.drawArraysInstanced(gl.TRIANGLES, 0, m.n, m.count);
      }

      // 背景は空いている画素だけに描く
      gl.depthMask(false);
      gl.bindVertexArray(this.empty);
      u = this.use('sky', cam);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_CUBE_MAP, this.sky);
      gl.uniform1i(u.uSky, 0); gl.uniformMatrix4fv(u.uInv, false, cam.inv); gl.uniform3fv(u.uSun, e.sun);
      gl.drawArrays(gl.TRIANGLES, 0, 3);

      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      u = this.use('stars', cam);
      gl.uniform1f(u.uPx, this.px); gl.uniform1f(u.uT, e.time);
      gl.bindVertexArray(this.stars.vao);
      gl.drawArrays(gl.POINTS, 0, this.stars.n);

      gl.enable(gl.CULL_FACE);
      u = this.use('atmo', cam);
      gl.uniform3fv(u.uSun, e.sun); gl.uniform1f(u.uR, e.R);
      gl.bindVertexArray(this.ball.vao);
      gl.drawArrays(gl.TRIANGLES, 0, this.ball.n);

      if (e.shield > 0 || e.shieldBreak > 0) {
        u = this.use('shield', cam);
        gl.uniform1f(u.uR, e.shieldR); gl.uniform1f(u.uT, e.time); gl.uniform1f(u.uS, e.shield); gl.uniform1f(u.uBreak, e.shieldBreak);
        gl.uniform4fv(u.uHit, e.hits);
        gl.bindVertexArray(this.hex.vao);
        gl.drawArrays(gl.TRIANGLES, 0, this.hex.n);
      }
      gl.disable(gl.CULL_FACE);

      if (this.lineN) {
        u = this.use('line', cam);
        gl.uniform2f(u.uRes, this.w, this.h); gl.uniform1f(u.uPx, this.px); gl.uniform1f(u.uFocal, (cam.focal * this.h) / 2);
        gl.bindVertexArray(this.lineG.vao);
        gl.bindBuffer(gl.ARRAY_BUFFER, this.lineG.buf);
        gl.bufferData(gl.ARRAY_BUFFER, this.lines.subarray(0, this.lineN * LINE_F), gl.DYNAMIC_DRAW);
        gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, this.lineN);
      }
      if (this.partN) {
        u = this.use('part', cam);
        gl.uniform3fv(u.uRt, cam.right); gl.uniform3fv(u.uUp, cam.up);
        gl.bindVertexArray(this.partG.vao);
        gl.bindBuffer(gl.ARRAY_BUFFER, this.partG.buf);
        gl.bufferData(gl.ARRAY_BUFFER, this.parts.subarray(0, this.partN * PART_F), gl.DYNAMIC_DRAW);
        gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, this.partN);
      }

      // MSAA 解決
      gl.disable(gl.BLEND);
      gl.disable(gl.DEPTH_TEST);
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, f.ms);
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, f.scene.fb);
      gl.blitFramebuffer(0, 0, this.w, this.h, 0, 0, this.w, this.h, gl.COLOR_BUFFER_BIT, gl.NEAREST);
      this.post(e);
      this.flush();
    }

    post(e) {
      const gl = this.gl, f = this.fb;
      const pass = (u, src, dst) => {
        gl.bindFramebuffer(gl.FRAMEBUFFER, dst ? dst.fb : null);
        gl.viewport(0, 0, dst ? dst.w : this.w, dst ? dst.h : this.h);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, src.tex);
        gl.uniform1i(u.uTex, 0);
        if (u.uTx) gl.uniform2f(u.uTx, 1 / src.w, 1 / src.h);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      };
      gl.bindVertexArray(this.empty);
      let u = this.use('down');
      let src = f.scene;
      f.chain.forEach((d, i) => { gl.uniform1f(u.uTh, i ? 0 : this.hdr ? 0.85 : 0.6); pass(u, src, d); src = d; });
      u = this.use('up');
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE);
      gl.uniform1f(u.uK, 0.85);
      for (let i = f.chain.length - 1; i > 0; i--) pass(u, f.chain[i], f.chain[i - 1]);
      gl.disable(gl.BLEND);
      u = this.use('post');
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, f.chain[0].tex);
      gl.uniform1i(u.uBloom, 1);
      gl.uniform3fv(u.uFx, e.post);
      gl.uniform1f(u.uT, e.time);
      gl.uniform1f(u.uAsp, this.w / this.h);
      pass(u, f.scene, null);
    }

    flush() {
      this.lineN = this.partN = 0;
      for (const k in this.meshes) this.meshes[k].count = 0;
    }
  }

  // 惑星を中心に回る軌道カメラ
  class Camera {
    constructor() {
      this.yaw = this.tYaw = -0.6; this.pitch = this.tPitch = 0.28; this.dist = this.tDist = 46;
      this.shift = [0, 0]; this.tShift = [0, 0]; this.shake = 0; this.vp = null; this.eye = [0, 0, 46];
      this.right = [1, 0, 0]; this.up = [0, 1, 0];
    }
    rotate(dy, dp) { this.tYaw += dy; this.tPitch = AK.clamp(this.tPitch + dp, -1.45, 1.45); }
    zoom(k) { this.tDist = AK.clamp(this.tDist * k, 24, 80); }
    dir(yaw = this.yaw, pitch = this.pitch) { return [Math.cos(pitch) * Math.sin(yaw), Math.sin(pitch), Math.cos(pitch) * Math.cos(yaw)]; }
    // 位置 p の敵が惑星に隠れず画面に収まる向きのうち、いまの向きに最も近いものへ動かす
    lookFrom(p, clear = 12.5) {
      const [tx, ty] = this.tan || [0.8, 0.5];
      let best = null, bs = 1e9;
      for (let i = 0; i < 60; i++) for (let j = -4; j <= 4; j++) {
        const dy = ((i + 1) >> 1) * (i & 1 ? 1 : -1) * 0.105, yaw = this.tYaw + dy, pitch = j * 0.22, b = this.dir(yaw, pitch);
        const eye = V.mul(b, this.tDist), r = V.norm([b[2], 0, -b[0]]), u = V.cross(b, r), d = V.sub(p, eye), z = -V.dot(d, b);
        if (z < 4 || AK.segHitsOrigin(eye, p, clear)) continue;
        const over = Math.max(Math.abs(V.dot(d, r)) / z / tx / 0.72, Math.abs(V.dot(d, u)) / z / ty / 0.6);
        const s = Math.max(0, over - 1) * 20 + Math.abs(dy) + Math.abs(pitch - this.tPitch) + Math.abs(pitch) * 0.15;
        if (s < bs) { bs = s; best = [yaw, pitch]; }
      }
      if (best) [this.tYaw, this.tPitch] = best;
    }
    update(dt, w, h) {
      const k = AK.damp(9, dt), aspect = w / h;
      this.yaw += (this.tYaw - this.yaw) * k;
      this.pitch += (this.tPitch - this.pitch) * k;
      this.dist += (this.tDist - this.dist) * k;
      const ks = AK.damp(3, dt);
      for (const i of [0, 1]) this.shift[i] += (this.tShift[i] - this.shift[i]) * ks;
      this.shake = Math.max(0, this.shake - dt * 1.6);
      // 縦長画面では横の見える幅を確保する
      let t = Math.tan((52 * Math.PI) / 360);
      if (aspect < 1.15) t *= 1.15 / aspect;
      const back = this.dir(), s = this.shake * this.shake * 0.9, T = performance.now() / 1000;
      this.right = V.norm([back[2], 0, -back[0]]);
      this.up = V.cross(back, this.right);
      this.eye = V.mul(back, this.dist);
      this.eye = V.mad(this.eye, this.right, s * Math.sin(T * 61));
      this.eye = V.mad(this.eye, this.up, s * Math.sin(T * 47 + 1));
      this.back = back;
      this.focal = 1 / t;
      this.tan = [t * aspect, t];
      const n = 0.5, f = 400;
      const P = M.persp(2 * Math.atan(t), aspect, n, f, this.shift);
      this.vp = M.mul(P, M.view(this.eye, this.right, this.up, back));
      this.w = w; this.h = h;
      this.inv = this.inverse();
    }
    // 視線復元用の逆行列（射影の逆 → ビューの逆を直接組む）
    inverse() {
      const n = 0.5, f = 400, [tx, ty] = this.tan, [sx, sy] = this.shift, c = 1 / ((2 * f * n) / (n - f)), d = (f + n) / (n - f);
      const Pi = [tx, 0, 0, 0, 0, ty, 0, 0, 0, 0, 0, c, -sx * tx, -sy * ty, -1, d * c];
      const r = this.right, u = this.up, b = this.back, e = this.eye;
      return M.mul([r[0], r[1], r[2], 0, u[0], u[1], u[2], 0, b[0], b[1], b[2], 0, e[0], e[1], e[2], 1], Pi);
    }
    // CSS px 座標へ。z は奥行き（負ならカメラの後ろ）
    project(p) {
      const m = this.vp;
      const x = m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12], y = m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13], w = m[3] * p[0] + m[7] * p[1] + m[11] * p[2] + m[15];
      const k = Math.abs(w) < 1e-4 ? 1e-4 : w;
      return { x: ((x / k + 1) * this.w) / 2, y: ((1 - y / k) * this.h) / 2, z: w };
    }
    pxPerUnit(z) { return (this.focal * this.h) / 2 / Math.max(z, 0.5); }
    ray(sx, sy) {
      const x = ((sx / this.w) * 2 - 1 - this.shift[0]) * this.tan[0], y = (1 - (sy / this.h) * 2 - this.shift[1]) * this.tan[1];
      return V.norm(V.sub(V.add(V.mul(this.right, x), V.mul(this.up, y)), this.back));
    }
  }

  Object.assign(AK, { Renderer, Camera });
})();
