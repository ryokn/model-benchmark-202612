/* オービタル・ガーディアン — ゲーム本体（ロジック・描画・入力・HUD） */
(function () {
  'use strict';

  var canvas = document.getElementById('view');
  var ctx = canvas.getContext('2d');
  var cam = R3.cam;
  var PI = Math.PI, TAU = PI * 2;

  var PLANET_R = 100;
  var SHIELD_R = 116;
  var KEY_HI = 'sonnet-5-5:highscore';
  var KEY_WAVE = 'sonnet-5-5:bestwave';
  var FONT = '"Hiragino Sans","Hiragino Kaku Gothic ProN","Yu Gothic","Meiryo","Noto Sans JP",sans-serif';

  function lsGet(k) { try { return window.localStorage.getItem(k); } catch (e) { return null; } }
  function lsSet(k, v) { try { window.localStorage.setItem(k, String(v)); } catch (e) { /* 保存できない環境では無視 */ } }

  function rand(a, b) { return a + Math.random() * (b - a); }
  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
  function len3(x, y, z) { return Math.sqrt(x * x + y * y + z * z); }

  /* ===================== 軌道リング ===================== */
  var rings = [];
  (function () {
    var defs = [
      { r: 150, e: [0, 0, 0], col: '110,205,255', name: 'ALPHA' },
      { r: 196, e: [0, 0, 0.98], col: '120,255,190', name: 'BETA' },
      { r: 242, e: [1.05, 0.7, 0], col: '255,196,110', name: 'GAMMA' }
    ];
    for (var i = 0; i < defs.length; i++) {
      var M = R3.euler([], defs[i].e[0], defs[i].e[1], defs[i].e[2]);
      rings.push({
        r: defs[i].r, col: defs[i].col, name: defs[i].name,
        ux: M[0], uy: M[3], uz: M[6],
        vx: M[2], vy: M[5], vz: M[8]
      });
    }
  })();
  function ringPos(idx, ang, out) {
    var rg = rings[idx], c = Math.cos(ang) * rg.r, s = Math.sin(ang) * rg.r;
    out.x = rg.ux * c + rg.vx * s;
    out.y = rg.uy * c + rg.vy * s;
    out.z = rg.uz * c + rg.vz * s;
    return out;
  }

  /* ===================== メッシュ ===================== */
  var meshes = {};
  function place(part, dx, dy, dz, ox, oy, oz) { // +Z を dir に向けて平行移動
    var M = R3.orient([], dx, dy, dz, 0);
    var v = [];
    for (var i = 0; i < part.v.length; i++) {
      var p = part.v[i];
      v.push([M[0] * p[0] + M[1] * p[1] + M[2] * p[2] + ox, M[3] * p[0] + M[4] * p[1] + M[5] * p[2] + oy, M[6] * p[0] + M[7] * p[1] + M[8] * p[2] + oz]);
    }
    return { v: v, f: part.f };
  }
  function add(mesh, part, col, opt) { R3.addPart(mesh, part.v, part.f, col, opt); }

  function buildMeshes() {
    var P = R3.parts, i, m, p;
    // 隕石（5 種）
    meshes.meteor = [];
    var palettes = [[128, 110, 96], [112, 106, 112], [140, 100, 80], [100, 98, 92], [150, 128, 104]];
    for (i = 0; i < 5; i++) {
      m = new R3.Mesh();
      p = P.ico(1, 1, 0.3);
      add(m, p, palettes[i], { jitter: 0.55 });
      meshes.meteor.push(m);
    }
    // 突撃機
    m = new R3.Mesh();
    add(m, P.octa(0, 0, 0, 4, 3, 13, 9), [214, 82, 70]);
    add(m, P.box(-8.5, 0, -2, 7, 0.55, 4), [180, 60, 58]);
    add(m, P.box(8.5, 0, -2, 7, 0.55, 4), [180, 60, 58]);
    add(m, P.box(0, 3.4, -5, 0.5, 3, 3), [150, 50, 50]);
    add(m, P.box(0, 0, -9.5, 2, 1.4, 0.8), [255, 170, 70], { emissive: 1 });
    meshes.diver = m;
    // 周回機（円盤型）
    m = new R3.Mesh();
    add(m, P.octa(0, 0, 0, 15, 3.2, 15, 15), [70, 175, 190]);
    add(m, P.ico(5.5, 1, 0.02), [150, 240, 255], { emissive: 0.7, center: [0, 0, 0] });
    for (i = 0; i < 4; i++) {
      var a = i * PI / 2 + PI / 4;
      add(m, P.box(Math.cos(a) * 12, 0, Math.sin(a) * 12, 1.6, 1.6, 1.6), [255, 120, 90], { emissive: 0.9 });
    }
    // ドームを上に持ち上げる
    for (i = 0; i < m.v.length; i++) { /* そのまま（中心配置のドーム） */ }
    meshes.orbiter = m;
    // 狙撃機
    m = new R3.Mesh();
    add(m, P.box(0, 0, 0, 3.4, 3.4, 11), [140, 90, 200]);
    add(m, P.prism(0, 0, 0, 8, 1.7, 1.5, 10, 26), [90, 60, 130]);
    add(m, P.box(0, 0, 26.6, 1.2, 1.2, 0.9), [255, 90, 120], { emissive: 1 });
    add(m, P.box(-7, 0, -3, 4, 0.5, 4), [110, 70, 170]);
    add(m, P.box(7, 0, -3, 4, 0.5, 4), [110, 70, 170]);
    add(m, P.box(0, 0, -11.4, 1.8, 1.8, 0.8), [255, 140, 200], { emissive: 1 });
    meshes.sniper = m;
    // ボス 1: 母艦
    meshes.boss = [makeBoss(0), makeBoss(1)];
    // プレイヤー衛星
    m = new R3.Mesh();
    add(m, P.box(0, 0, 0, 4.5, 3.2, 6.5), [206, 216, 236]);
    add(m, P.box(-13, 0, 0, 7, 0.35, 3.8), [38, 90, 200], { jitter: 0.1 });
    add(m, P.box(13, 0, 0, 7, 0.35, 3.8), [38, 90, 200], { jitter: 0.1 });
    add(m, P.box(-6.4, 0, 0, 1.6, 0.5, 0.7), [150, 160, 180]);
    add(m, P.box(6.4, 0, 0, 1.6, 0.5, 0.7), [150, 160, 180]);
    add(m, P.prism(0, 0, 0, 8, 1.5, 1.2, 6.5, 17), [96, 108, 132]);
    add(m, P.box(0, 0, 17.6, 1, 1, 0.8), [120, 235, 255], { emissive: 1 });
    add(m, P.box(0, 0, -7.1, 2.2, 1.6, 0.6), [255, 170, 70], { emissive: 1 });
    add(m, P.box(0, 4.8, -2, 0.4, 1.8, 0.4), [180, 190, 205]);
    meshes.sat = m;
    // 僚機
    m = new R3.Mesh();
    add(m, P.octa(0, 0, 0, 5, 4, 8, 6), [180, 230, 255]);
    add(m, P.box(-8, 0, 0, 4.5, 0.3, 2.6), [40, 140, 220]);
    add(m, P.box(8, 0, 0, 4.5, 0.3, 2.6), [40, 140, 220]);
    add(m, P.box(0, 0, 8.6, 1, 1, 1), [140, 255, 255], { emissive: 1 });
    meshes.helper = m;
    // 地上砲台
    m = new R3.Mesh();
    add(m, P.prism(0, 0, 0, 8, 5.5, 3.6, 0, 3.5), [150, 160, 175]);
    meshes.turretBase = m;
    m = new R3.Mesh();
    add(m, P.box(0, 0, 0, 2.6, 2.2, 2.6), [190, 200, 215]);
    add(m, P.prism(0, 0, 0, 6, 1.1, 0.9, 1, 9), [90, 100, 120]);
    meshes.turretGun = m;
    // アイテム
    m = new R3.Mesh();
    add(m, P.octa(0, 0, 0, 1, 1.25, 1, 1), [255, 255, 255], { emissive: 0.55 });
    meshes.item = m;
  }

  function makeBoss(variant) {
    var P = R3.parts, m = new R3.Mesh(), i;
    var base = variant === 0 ? [96, 108, 140] : [148, 84, 78];
    var accent = variant === 0 ? [255, 70, 70] : [255, 180, 60];
    if (variant === 0) {
      add(m, P.ico(24, 1, 0.05), base, { jitter: 0.12 });
      add(m, P.prism(0, 0, 0, 12, 34, 34, -2.5, 2.5), [70, 80, 108]); // 円盤状の装甲
      add(m, P.prism(0, 0, 0, 10, 8, 6, 20, 48), [60, 66, 90]);       // 主砲
      add(m, P.box(0, 0, 49.5, 2.4, 2.4, 1.6), accent, { emissive: 1 });
      for (i = 0; i < 6; i++) {
        var a = i * TAU / 6;
        var dx = Math.cos(a), dy = Math.sin(a);
        add(m, place(P.prism(0, 0, 0, 6, 3.4, 0, 0, 13), dx, dy, 0, dx * 34, dy * 34, 0), accent, { emissive: 0.8 });
      }
      add(m, P.box(0, 0, -22, 8, 8, 2), [255, 150, 60], { emissive: 1 });
    } else {
      add(m, P.octa(0, 0, 0, 30, 30, 30, 30), base, { jitter: 0.1 });
      add(m, P.ico(14, 1, 0.03), [250, 220, 180], { emissive: 0.5 });
      var pods = [[1, 1], [-1, 1], [1, -1], [-1, -1]];
      for (i = 0; i < 4; i++) {
        add(m, P.box(pods[i][0] * 38, pods[i][1] * 38, 0, 9, 9, 18), [120, 66, 62]);
        add(m, P.prism(pods[i][0] * 38, pods[i][1] * 38, 0, 8, 3.2, 2.6, 18, 36), [70, 50, 50]);
        add(m, P.box(pods[i][0] * 38, pods[i][1] * 38, 37, 1.8, 1.8, 1.2), accent, { emissive: 1 });
      }
      add(m, P.prism(0, 0, 0, 8, 6, 6, 25, 44), [80, 56, 56]);
      add(m, P.box(0, 0, 45.5, 2.2, 2.2, 1.5), accent, { emissive: 1 });
    }
    return m;
  }

  /* ===================== ゲーム状態 ===================== */
  var G = { state: 'title' };
  var sat = { ring: 0, ang: 0.6, x: 0, y: 0, z: 0, dx: 0, dy: 0, dz: 1, cd: 0, sign: 1 };
  var helpers = [{ x: 0, y: 0, z: 0, cd: 0, dx: 0, dy: 0, dz: 1 }, { x: 0, y: 0, z: 0, cd: 0.25, dx: 0, dy: 0, dz: 1 }];
  var turrets = [];
  (function () {
    var bases = [[0.7, 0.55, 0.45], [-0.75, 0.5, 0.43], [0.15, 0.4, -0.9], [-0.1, -0.88, 0.46], [0.8, -0.4, -0.45]];
    for (var i = 0; i < bases.length; i++) {
      var b = bases[i], l = len3(b[0], b[1], b[2]);
      turrets.push({ nx: b[0] / l, ny: b[1] / l, nz: b[2] / l, x: 0, y: 0, z: 0, cd: rand(0, 1), dx: b[0] / l, dy: b[1] / l, dz: b[2] / l, flash: 0 });
    }
  })();

  var mouse = { x: 0, y: 0, down: false, rot: false, lx: 0, ly: 0, inside: false };
  var keys = {};
  var timers = [];
  var target = null;       // 照準が捕捉している対象
  var aimPt = { x: 0, y: 0, z: 0 };
  var ray = { ox: 0, oy: 0, oz: 0, dx: 0, dy: 0, dz: 1 };
  var W = 800, H = 600, DPR = 1, UI = 1;

  var BUFF_INFO = {
    rapid: { name: '連射', dur: 10, col: '255,200,70', ch: '連' },
    spread: { name: '拡散', dur: 10, col: '120,255,160', ch: '拡' },
    pierce: { name: '貫通', dur: 10, col: '205,125,255', ch: '貫' },
    helper: { name: '僚機', dur: 16, col: '100,225,255', ch: '僚' },
    shield: { name: 'シールド回復', dur: 0, col: '90,170,255', ch: '盾' },
    repair: { name: '惑星修復', dur: 0, col: '130,255,130', ch: '修' },
    emp: { name: 'EMP 衝撃波', dur: 0, col: '255,110,110', ch: '爆' }
  };
  var DROP_TABLE = [['rapid', 18], ['spread', 16], ['pierce', 12], ['helper', 12], ['shield', 16], ['repair', 10], ['emp', 10]];

  function resetGame() {
    G.score = 0; G.wave = 0; G.hp = 100; G.shield = 100; G.shieldIdle = 0;
    G.combo = 0; G.comboTimer = 0; G.maxCombo = 0; G.kills = 0;
    G.enemies = []; G.pb = []; G.eb = []; G.items = []; G.parts = []; G.shocks = []; G.pops = []; G.hits = [];
    G.buffs = { rapid: 0, spread: 0, pierce: 0, helper: 0 };
    G.shake = 0; G.hpFlash = 0; G.shieldFlash = 0; G.white = 0;
    G.queue = []; G.spawnT = 0; G.interT = 1.6; G.waveActive = false; G.banner = null;
    G.t = G.t || 0; G.planetDead = false; G.dyingT = 0; G.noDamage = true; G.boss = null;
    G.newRecord = false; G.hintT = 0; G.prevHi = G.hi || 0;
    timers.length = 0;
    sat.ring = 0; sat.ang = 0.6; sat.cd = 0;
    ringPos(0, sat.ang, sat);
    for (var i = 0; i < helpers.length; i++) helpers[i].cd = i * 0.25;
  }

  G.spin = 0; G.cloud = 0; G.t = 0;
  G.hi = parseInt(lsGet(KEY_HI), 10) || 0;
  G.bestWave = parseInt(lsGet(KEY_WAVE), 10) || 0;
  resetGame();

  function later(delay, fn) { timers.push({ t: delay, fn: fn }); }

  /* ===================== 画面サイズ ===================== */
  function resize() {
    DPR = Math.min(2, window.devicePixelRatio || 1);
    W = Math.max(320, window.innerWidth);
    H = Math.max(240, window.innerHeight);
    canvas.width = Math.round(W * DPR);
    canvas.height = Math.round(H * DPR);
    UI = clamp(Math.min(W, H) / 720, 0.72, 1.35);
    R3.setSize(W, H);
  }
  window.addEventListener('resize', resize);

  /* ===================== サウンド/UI ヘルパ ===================== */
  var el = {
    title: document.getElementById('title'),
    pause: document.getElementById('pause'),
    over: document.getElementById('gameover'),
    btnMute: document.getElementById('btn-mute'),
    btnPause: document.getElementById('btn-pause')
  };
  function show(node, on) { node.classList.toggle('hidden', !on); }
  function refreshMuteLabel() { el.btnMute.textContent = SFX.isMuted() ? '音: OFF' : '音: ON'; }

  /* ===================== エフェクト ===================== */
  var MAX_PARTS = 1400;
  function spawnPart(x, y, z, vx, vy, vz, life, size, grow, spr, add, drag) {
    if (G.parts.length > MAX_PARTS) return;
    G.parts.push({ x: x, y: y, z: z, vx: vx, vy: vy, vz: vz, life: life, max: life, size: size, grow: grow, spr: spr, add: add, drag: drag == null ? 1.2 : drag });
  }
  var SP = {};
  function initSprites() {
    SP.fire = R3.glowSprite(255, 150, 50);
    SP.spark = R3.glowSprite(255, 235, 170);
    SP.blue = R3.glowSprite(90, 190, 255);
    SP.red = R3.glowSprite(255, 70, 60);
    SP.green = R3.glowSprite(110, 255, 150);
    SP.purple = R3.glowSprite(190, 110, 255);
    SP.white = R3.glowSprite(255, 255, 255);
    SP.smoke = R3.softSprite(70, 66, 66);
    SP.dust = R3.softSprite(150, 120, 90);
  }

  function explode(x, y, z, size, kind) {
    var sprMain = kind === 'blue' ? SP.blue : (kind === 'purple' ? SP.purple : (kind === 'green' ? SP.green : SP.fire));
    var n = Math.round(8 + size * 9), i;
    for (i = 0; i < n; i++) {
      var d = randDir(), sp = rand(30, 120) * (0.6 + size * 0.35);
      spawnPart(x, y, z, d.x * sp, d.y * sp, d.z * sp, rand(0.35, 0.9), rand(1.6, 3.2) * (0.7 + size * 0.3), -1.5, i % 3 === 0 ? SP.spark : sprMain, true, 1.8);
    }
    var nf = Math.round(3 + size * 3);
    for (i = 0; i < nf; i++) {
      var d2 = randDir(), s2 = rand(5, 40) * size;
      spawnPart(x, y, z, d2.x * s2, d2.y * s2, d2.z * s2, rand(0.5, 1.1), rand(6, 11) * size, 12 * size, sprMain, true, 2.2);
    }
    for (i = 0; i < Math.round(2 + size * 2); i++) {
      var d3 = randDir(), s3 = rand(8, 30);
      spawnPart(x, y, z, d3.x * s3, d3.y * s3, d3.z * s3, rand(0.9, 1.8), rand(5, 9) * size, 9 * size, SP.smoke, false, 1.5);
    }
    spawnPart(x, y, z, 0, 0, 0, 0.18, 12 * size, 60 * size, SP.white, true, 0);
    G.shocks.push({ x: x, y: y, z: z, r: 2, vr: 70 * size + 40, life: 0.45, max: 0.45, col: kind === 'blue' ? '120,200,255' : '255,200,120' });
    SFX.explode(size);
    // 画面揺れ（カメラに近いほど大きい）
    var dd = Math.max(80, len3(x - cam.x, y - cam.y, z - cam.z));
    G.shake = Math.min(14, G.shake + size * 2.2 * (400 / dd));
  }

  function sparksAt(x, y, z, n, spr, speed) {
    for (var i = 0; i < n; i++) {
      var d = randDir(), s = rand(0.3, 1) * speed;
      spawnPart(x, y, z, d.x * s, d.y * s, d.z * s, rand(0.2, 0.5), rand(1.2, 2.4), -1, spr, true, 2.2);
    }
  }

  function randDir() {
    var z = rand(-1, 1), a = rand(0, TAU), r = Math.sqrt(1 - z * z);
    return { x: r * Math.cos(a), y: z, z: r * Math.sin(a) };
  }

  function popup(x, y, z, text, col, size) {
    G.pops.push({ x: x, y: y, z: z, text: text, col: col || '255,255,255', size: size || 16, t: 0, life: 1.1 });
  }

  function banner(text, sub, col, dur) {
    G.banner = { text: text, sub: sub || '', col: col || '255,255,255', t: 0, dur: dur || 2.4 };
  }

  /* ===================== 惑星ダメージ ===================== */
  function applyDamage(d, nx, ny, nz) {
    var l = len3(nx, ny, nz) || 1;
    nx /= l; ny /= l; nz /= l;
    G.shieldIdle = 0;
    var hadShield = G.shield > 0;
    if (G.shield > 0) {
      var s = Math.min(G.shield, d);
      G.shield -= s; d -= s;
      G.shieldFlash = 1;
      G.hits.push({ x: nx, y: ny, z: nz, t: 0 });
      sparksAt(nx * SHIELD_R, ny * SHIELD_R, nz * SHIELD_R, 10, SP.blue, 70);
      SFX.shieldHit();
      if (G.shield <= 0) {
        G.shield = 0;
        SFX.shieldDown();
        banner('シールド消失！', '', '255,120,120', 1.6);
      }
    }
    if (d > 0) {
      G.hp = Math.max(0, G.hp - d);
      G.hpFlash = 1;
      G.noDamage = false;
      if (G.combo > 0) { G.combo = 0; G.comboTimer = 0; SFX.comboBreak(); }
      SFX.planetHit();
      G.shake = Math.min(18, G.shake + 5 + d * 0.3);
      var px = nx * PLANET_R, py = ny * PLANET_R, pz = nz * PLANET_R;
      sparksAt(px, py, pz, 16, SP.fire, 90);
      for (var i = 0; i < 4; i++) spawnPart(px, py, pz, nx * 20 + rand(-8, 8), ny * 20 + rand(-8, 8), nz * 20 + rand(-8, 8), rand(0.8, 1.6), rand(6, 12), 10, SP.fire, true, 1.5);
      if (G.hp <= 0) startDying();
    } else if (!hadShield) {
      /* 到達しない分岐 */
    }
  }

  function startDying() {
    if (G.state === 'dying') return;
    G.state = 'dying';
    G.dyingT = 0;
    G.mouseDownBackup = false;
    mouse.down = false;
    SFX.gameover();
    for (var i = 0; i < 9; i++) {
      (function (k) {
        later(k * 0.2, function () {
          var d = randDir();
          explode(d.x * PLANET_R, d.y * PLANET_R, d.z * PLANET_R, 2.2, 'fire');
        });
      })(i);
    }
    later(1.9, function () {
      SFX.bigExplode();
      G.planetDead = true;
      G.white = 1;
      G.shake = 22;
      explode(0, 0, 0, 7, 'fire');
      for (var j = 0; j < 140; j++) {
        var d = randDir(), s = rand(60, 280);
        spawnPart(d.x * 90, d.y * 90, d.z * 90, d.x * s, d.y * s, d.z * s, rand(1.2, 3), rand(3, 7), 0, j % 2 ? SP.fire : SP.spark, true, 0.6);
      }
      G.shocks.push({ x: 0, y: 0, z: 0, r: 10, vr: 380, life: 1.6, max: 1.6, col: '255,210,150' });
    });
    later(4.2, showGameOver);
  }

  function showGameOver() {
    G.state = 'over';
    // addScore() が画面表示用に G.hi を先に更新しているので、保存済みの値と比べて更新判定する
    var saved = parseInt(lsGet(KEY_HI), 10) || 0;
    var rec = G.score > saved;
    if (rec) { G.hi = G.score; lsSet(KEY_HI, G.hi); }
    if (G.wave > G.bestWave) { G.bestWave = G.wave; lsSet(KEY_WAVE, G.bestWave); }
    document.getElementById('go-score').textContent = G.score.toLocaleString('ja-JP');
    document.getElementById('go-wave').textContent = G.wave;
    document.getElementById('go-kills').textContent = G.kills;
    document.getElementById('go-combo').textContent = G.maxCombo;
    document.getElementById('go-hi').textContent = G.hi.toLocaleString('ja-JP');
    show(document.getElementById('go-newrec'), rec);
    show(el.over, true);
    show(el.pause, false);
    document.getElementById('btn-retry').focus();
  }

  /* ===================== スコア・コンボ ===================== */
  function comboMult() { return Math.min(6, 1 + Math.floor(G.combo / 5) * 0.5); }
  function addScore(base, x, y, z, big) {
    var pts = Math.round(base * comboMult());
    G.score += pts;
    if (x !== undefined) popup(x, y, z, '+' + pts, comboMult() > 1 ? '255,225,110' : '255,255,255', big ? 22 : 15);
    if (G.score > G.hi) {
      G.hi = G.score; G.newRecord = G.prevHi > 0;
    }
  }
  function registerKill() {
    G.combo++;
    G.kills++;
    G.comboTimer = 3.2;
    if (G.combo > G.maxCombo) G.maxCombo = G.combo;
    if (G.combo % 5 === 0) {
      SFX.combo(G.combo / 5);
      popup(sat.x, sat.y + 20, sat.z, 'COMBO ×' + comboMult().toFixed(1), '255,210,90', 20);
    }
  }

  /* ===================== 敵の生成 ===================== */
  function spawnDir() {
    var d = randDir();
    // カメラ手前側から湧くと見えにくいので、確率で反転して視界に入る側へ寄せる
    if (d.x * -cam.fx + d.y * -cam.fy + d.z * -cam.fz > 0.15 && Math.random() < 0.8) { d.x = -d.x; d.y = -d.y; d.z = -d.z; }
    return d;
  }
  function newEnemy(kind, x, y, z) {
    return {
      kind: kind, x: x, y: y, z: z, px: x, py: y, pz: z, vx: 0, vy: 0, vz: 0,
      r: 10, hp: 1, maxhp: 1, flash: 0, t: 0, score: 100, dmg: 10, dead: false,
      M: [1, 0, 0, 0, 1, 0, 0, 0, 1], ax: rand(0, TAU), ay: rand(0, TAU), az: rand(0, TAU),
      sx: rand(-1, 1), sy: rand(-1, 1), sz: rand(-1, 1), v: 0, state: '', fireT: 0
    };
  }
  function diffScale() { return Math.min(1.8, 1 + 0.035 * (G.wave - 1)); }
  function hpScale() { return 1 + 0.07 * (G.wave - 1); }

  function spawnMeteor(big, at) {
    var rad = 650 + Math.random() * 60;
    var d = spawnDir();
    var x = d.x * rad, y = d.y * rad, z = d.z * rad;
    if (at) { x = at.x; y = at.y; z = at.z; }
    var e = newEnemy('meteor', x, y, z);
    e.big = !!big;
    e.r = big ? 19 : 10;
    e.hp = big ? Math.ceil(4 * hpScale()) : 1;
    e.maxhp = e.hp;
    e.score = big ? 260 : 100;
    e.dmg = big ? 18 : 8;
    e.v = Math.floor(Math.random() * 5);
    var tg = randDir(), tr = rand(0, 60);
    var dx = tg.x * tr - x, dy = tg.y * tr - y, dz = tg.z * tr - z, l = len3(dx, dy, dz);
    var sp = (big ? rand(32, 46) : rand(46, 68)) * diffScale();
    e.vx = dx / l * sp; e.vy = dy / l * sp; e.vz = dz / l * sp;
    e.sx *= big ? 0.6 : 1.5; e.sy *= big ? 0.6 : 1.5; e.sz *= big ? 0.6 : 1.5;
    G.enemies.push(e);
    return e;
  }
  function spawnDiver(at) {
    var rad = 640 + Math.random() * 60, d = spawnDir();
    var e = newEnemy('diver', d.x * rad, d.y * rad, d.z * rad);
    if (at) { e.x = at.x; e.y = at.y; e.z = at.z; }
    e.r = 11; e.hp = Math.ceil(2 * hpScale()); e.maxhp = e.hp; e.score = 300; e.dmg = 14;
    e.speed = rand(88, 108) * diffScale();
    e.freq = rand(1.6, 2.6); e.amp = rand(55, 95); e.phase = rand(0, TAU);
    G.enemies.push(e);
  }
  function spawnOrbiter(at) {
    var rad = 640 + Math.random() * 60, d = spawnDir();
    var e = newEnemy('orbiter', d.x * rad, d.y * rad, d.z * rad);
    if (at) { e.x = at.x; e.y = at.y; e.z = at.z; }
    e.r = 13; e.hp = Math.ceil(3 * hpScale()); e.maxhp = e.hp; e.score = 450; e.dmg = 16;
    e.state = 'approach';
    e.orbitR = rand(300, 345);
    e.omega = rand(0.35, 0.55) * diffScale() * (Math.random() < 0.5 ? -1 : 1);
    e.orbitTime = rand(7, 10);
    e.fireT = rand(1.2, 2);
    G.enemies.push(e);
  }
  function spawnSniper() {
    var rad = 650 + Math.random() * 50, d = spawnDir();
    var e = newEnemy('sniper', d.x * rad, d.y * rad, d.z * rad);
    e.r = 13; e.hp = Math.ceil(3 * hpScale()); e.maxhp = e.hp; e.score = 550; e.dmg = 16;
    e.state = 'approach';
    e.orbitR = rand(370, 420);
    e.omega = rand(0.06, 0.1) * (Math.random() < 0.5 ? -1 : 1);
    e.fireT = rand(2.2, 3.2);
    G.enemies.push(e);
  }
  function setupOrbit(e) {
    var l = len3(e.x, e.y, e.z);
    e.ux = e.x / l; e.uy = e.y / l; e.uz = e.z / l;
    var n = randDir();
    // V = normalize(cross(n, u))
    var vx = n.y * e.uz - n.z * e.uy, vy = n.z * e.ux - n.x * e.uz, vz = n.x * e.uy - n.y * e.ux;
    var vl = len3(vx, vy, vz) || 1;
    e.vx2 = vx / vl; e.vy2 = vy / vl; e.vz2 = vz / vl;
    e.ang = 0;
    e.orbitR = l;
    e.orbitT = 0;
  }

  function spawnBoss(idx) {
    var rad = 700, d = spawnDir();
    var e = newEnemy('boss', d.x * rad, d.y * rad, d.z * rad);
    e.idx = idx;
    e.variant = (idx - 1) % 2;
    e.name = e.variant === 0 ? '母艦「ガルガンチュア」' : '要塞「アトラス」';
    e.r = e.variant === 0 ? 40 : 46;
    e.hp = Math.round(70 + 50 * (idx - 1) + 6 * idx * idx);
    e.maxhp = e.hp;
    e.score = 5000 * idx;
    e.dmg = 40;
    e.state = 'enter';
    e.orbitR = 330 + 12 * idx;
    e.omega = 0.2 + 0.02 * idx;
    e.fireT = 3; e.burstT = 6; e.summonT = 8;
    e.phase = 1;
    G.enemies.push(e);
    G.boss = e;
    SFX.warning();
    banner('WARNING', e.name + ' 接近！', '255,90,90', 3.2);
  }

  /* ===================== ウェーブ進行 ===================== */
  function startWave(n) {
    G.wave = n;
    G.noDamage = true;
    G.waveActive = true;
    var q = [], i;
    var total = Math.min(48, Math.round(7 + 2.6 * n));
    var isBoss = n % 5 === 0;
    var w = n < 2 ? [1, 0, 0, 0] : (n < 3 ? [7, 3, 0, 0] : (n < 4 ? [5, 3, 2, 0] : [35, 25, 20, 20]));
    if (isBoss) total = Math.round(total * 0.5);
    for (i = 0; i < total; i++) {
      var r = Math.random() * (w[0] + w[1] + w[2] + w[3]);
      var kind = r < w[0] ? 'meteor' : (r < w[0] + w[1] ? 'diver' : (r < w[0] + w[1] + w[2] ? 'orbiter' : 'sniper'));
      if (kind === 'meteor' && Math.random() < Math.min(0.4, 0.08 + 0.03 * n)) kind = 'bigmeteor';
      q.push(kind);
    }
    G.queue = q;
    G.spawnT = 1.5;
    G.interval = Math.max(0.5, 1.7 - 0.07 * n);
    if (isBoss) {
      spawnBoss(n / 5);
    } else {
      banner('WAVE ' + n, n === 1 ? '惑星を守れ！' : '敵の数が増えていく…', '140,200,255', 2.2);
      SFX.wave();
    }
  }

  function updateWave(dt) {
    if (!G.waveActive) {
      G.interT -= dt;
      if (G.interT <= 0) startWave(G.wave + 1);
      return;
    }
    G.spawnT -= dt;
    if (G.queue.length && G.spawnT <= 0) {
      var k = G.queue.shift();
      if (k === 'meteor') spawnMeteor(false);
      else if (k === 'bigmeteor') spawnMeteor(true);
      else if (k === 'diver') spawnDiver();
      else if (k === 'orbiter') spawnOrbiter();
      else if (k === 'sniper') spawnSniper();
      G.spawnT = G.interval * rand(0.6, 1.3) * (G.boss ? 2.2 : 1);
    }
    if (!G.queue.length && G.enemies.length === 0 && G.state === 'play') {
      G.waveActive = false;
      G.interT = 4;
      var bonus = 300 * G.wave + (G.noDamage ? 1000 : 0);
      G.score += bonus;
      if (G.score > G.hi) { G.hi = G.score; G.newRecord = G.prevHi > 0; }
      banner('WAVE ' + G.wave + ' クリア！', 'ボーナス +' + bonus + (G.noDamage ? '（ノーダメージ！）' : ''), '255,230,130', 3);
      SFX.clear();
      G.hp = Math.min(100, G.hp + 8);
      G.shield = Math.min(100, G.shield + 25);
    }
  }

  /* ===================== アイテム ===================== */
  function dropItem(x, y, z, forced) {
    var tot = 0, i;
    for (i = 0; i < DROP_TABLE.length; i++) tot += DROP_TABLE[i][1];
    var r = Math.random() * tot, type = DROP_TABLE[0][0];
    for (i = 0; i < DROP_TABLE.length; i++) { r -= DROP_TABLE[i][1]; if (r <= 0) { type = DROP_TABLE[i][0]; break; } }
    if (forced) type = forced;
    var d = randDir();
    G.items.push({ type: type, x: x, y: y, z: z, vx: d.x * 25, vy: d.y * 25, vz: d.z * 25, t: 0, life: 26, ay: rand(0, TAU), dead: false });
  }

  function collectItem(it) {
    var info = BUFF_INFO[it.type];
    it.dead = true;
    SFX.powerup();
    sparksAt(it.x, it.y, it.z, 18, R3.glowSprite.apply(null, info.col.split(',').map(Number)), 110);
    G.shocks.push({ x: it.x, y: it.y, z: it.z, r: 4, vr: 90, life: 0.4, max: 0.4, col: info.col });
    if (it.type === 'shield') {
      G.shield = Math.min(100, G.shield + 50);
      popup(it.x, it.y, it.z, info.name + ' +50', info.col, 17);
    } else if (it.type === 'repair') {
      G.hp = Math.min(100, G.hp + 25);
      popup(it.x, it.y, it.z, info.name + ' +25', info.col, 17);
    } else if (it.type === 'emp') {
      fireEMP();
      popup(it.x, it.y, it.z, info.name, info.col, 18);
    } else {
      G.buffs[it.type] = info.dur;
      popup(it.x, it.y, it.z, info.name + ' ' + info.dur + 's', info.col, 17);
    }
  }

  function fireEMP() {
    SFX.emp();
    G.white = 0.7;
    G.shake = Math.min(20, G.shake + 8);
    G.shocks.push({ x: 0, y: 0, z: 0, r: 20, vr: 520, life: 1.2, max: 1.2, col: '255,140,140' });
    var i;
    for (i = 0; i < G.enemies.length; i++) {
      var e = G.enemies[i];
      if (e.dead) continue;
      hitEnemy(e, e.kind === 'boss' ? 8 : 3, true);
    }
    for (i = 0; i < G.eb.length; i++) {
      var b = G.eb[i];
      if (!b.dead) { b.dead = true; sparksAt(b.x, b.y, b.z, 6, SP.red, 60); G.score += 20; }
    }
  }

  /* ===================== 敵への命中 ===================== */
  function hitEnemy(e, dmg, silent) {
    if (e.dead) return;
    e.hp -= dmg;
    e.flash = 1;
    if (!silent) SFX.hit();
    if (e.hp <= 0) killEnemy(e);
  }

  function killEnemy(e) {
    e.dead = true;
    registerKill();
    addScore(e.score, e.x, e.y, e.z, e.kind === 'boss');
    var size = e.kind === 'boss' ? 5 : (e.kind === 'meteor' ? (e.big ? 2.2 : 1.1) : 1.6);
    var kind = e.kind === 'orbiter' ? 'blue' : (e.kind === 'sniper' ? 'purple' : 'fire');
    explode(e.x, e.y, e.z, size, kind);
    if (e.kind === 'meteor') {
      // 岩のかけら
      for (var k = 0; k < (e.big ? 7 : 3); k++) {
        var d = randDir(), s = rand(25, 80);
        spawnPart(e.x, e.y, e.z, d.x * s + e.vx * 0.3, d.y * s + e.vy * 0.3, d.z * s + e.vz * 0.3, rand(0.8, 1.6), rand(2, 4), -1, SP.dust, false, 1);
      }
      if (e.big) {
        for (var j = 0; j < 3; j++) {
          var sh = spawnMeteor(false, { x: e.x, y: e.y, z: e.z });
          var dd = randDir();
          var base = len3(e.vx, e.vy, e.vz);
          sh.vx = e.vx * 0.9 + dd.x * 22; sh.vy = e.vy * 0.9 + dd.y * 22; sh.vz = e.vz * 0.9 + dd.z * 22;
          sh.vx += (base * 0); // 親の速度を引き継ぐ
        }
      }
    }
    if (e.kind === 'boss') {
      G.boss = null;
      SFX.bigExplode();
      G.white = 0.8;
      for (var i = 0; i < 10; i++) {
        (function (n) {
          later(n * 0.12, function () {
            var d2 = randDir();
            explode(e.x + d2.x * 36, e.y + d2.y * 36, e.z + d2.z * 36, 2.6, n % 2 ? 'fire' : 'blue');
          });
        })(i);
      }
      for (var q = 0; q < 4; q++) dropItem(e.x, e.y, e.z);
      for (var b = 0; b < G.eb.length; b++) { G.eb[b].dead = true; G.score += 20; }
      popup(e.x, e.y + 30, e.z, '撃破！', '255,230,120', 30);
    } else if (Math.random() < 0.13 + (e.kind === 'meteor' && !e.big ? -0.06 : 0.04)) {
      dropItem(e.x, e.y, e.z);
    }
  }

  /* ===================== 弾 ===================== */
  var BULLET_SPEED = 640;
  function addPlayerBullet(x, y, z, dx, dy, dz, opts) {
    opts = opts || {};
    G.pb.push({
      x: x, y: y, z: z, px: x, py: y, pz: z,
      vx: dx * BULLET_SPEED, vy: dy * BULLET_SPEED, vz: dz * BULLET_SPEED,
      life: opts.life || 1.15, dmg: opts.dmg || 1, pierce: opts.pierce || 0, hit: [], col: opts.col || 'c', dead: false
    });
  }
  function addEnemyBullet(x, y, z, dx, dy, dz, speed, dmg, big) {
    var l = len3(dx, dy, dz) || 1;
    G.eb.push({
      x: x, y: y, z: z, vx: dx / l * speed, vy: dy / l * speed, vz: dz / l * speed,
      r: big ? 6 : 4, dmg: dmg, hp: big ? 3 : 1, life: 16, big: !!big, dead: false, t: 0
    });
    SFX.enemyShoot();
  }

  function fireVolley(mx, my, mz, dx, dy, dz) {
    var rapid = G.buffs.rapid > 0, spread = G.buffs.spread > 0, pierce = G.buffs.pierce > 0;
    var opts = { pierce: pierce ? 3 : 0, col: pierce ? 'p' : 'c', dmg: 1 };
    addPlayerBullet(mx, my, mz, dx, dy, dz, opts);
    if (spread) {
      // 進行方向に直交する 2 軸で広げる
      var ux = dy * 0 - dz * 1, uy = dz * 0 - dx * 0, uz = dx * 1 - dy * 0; // cross(d, up)
      var ul = len3(ux, uy, uz);
      if (ul < 0.001) { ux = 1; uy = 0; uz = 0; ul = 1; }
      ux /= ul; uy /= ul; uz /= ul;
      var k = 0.11;
      for (var s = -1; s <= 1; s += 2) {
        var nx = dx + ux * k * s, ny = dy + uy * k * s, nz = dz + uz * k * s, nl = len3(nx, ny, nz);
        addPlayerBullet(mx, my, mz, nx / nl, ny / nl, nz / nl, opts);
      }
    }
    SFX.shoot(rapid);
  }

  /* ===================== 照準 ===================== */
  function pickTarget() {
    target = null;
    var best = 1e9, i, o;
    var list = G.enemies;
    for (i = 0; i < list.length; i++) {
      o = list[i];
      if (o.dead || !R3.project(o.x, o.y, o.z)) continue;
      var d = Math.hypot(R3.P.x - mouse.x, R3.P.y - mouse.y);
      var th = Math.max(34 * UI, o.r * R3.P.s * 1.5 + 22 * UI);
      var score = d / th;
      if (score < 1 && score < best) { best = score; target = o; }
    }
    for (i = 0; i < G.items.length; i++) {
      o = G.items[i];
      if (o.dead || !R3.project(o.x, o.y, o.z)) continue;
      var d2 = Math.hypot(R3.P.x - mouse.x, R3.P.y - mouse.y);
      var th2 = 30 * UI;
      var sc2 = d2 / th2 * 0.8;
      if (sc2 < 1 && sc2 < best) { best = sc2; target = o; }
    }
    if (!target) {
      for (i = 0; i < G.eb.length; i++) {
        o = G.eb[i];
        if (o.dead || !R3.project(o.x, o.y, o.z)) continue;
        var d3 = Math.hypot(R3.P.x - mouse.x, R3.P.y - mouse.y);
        var th3 = 26 * UI;
        var sc3 = d3 / th3 * 1.1;
        if (sc3 < 1 && sc3 < best) { best = sc3; target = o; }
      }
    }
  }

  function computeAim(mx, my, mz) {
    R3.screenRay(mouse.x, mouse.y, ray);
    if (target) {
      var ex = target.x, ey = target.y, ez = target.z;
      var vx = target.vx || 0, vy = target.vy || 0, vz = target.vz || 0;
      var dx = ex - mx, dy = ey - my, dz = ez - mz;
      var S = BULLET_SPEED;
      var a = vx * vx + vy * vy + vz * vz - S * S;
      var b = 2 * (dx * vx + dy * vy + dz * vz);
      var c = dx * dx + dy * dy + dz * dz;
      var t = Math.sqrt(c) / S;
      var disc = b * b - 4 * a * c;
      if (disc >= 0 && Math.abs(a) > 1e-6) {
        var t1 = (-b - Math.sqrt(disc)) / (2 * a), t2 = (-b + Math.sqrt(disc)) / (2 * a);
        var tt = Math.min(t1 > 0 ? t1 : 1e9, t2 > 0 ? t2 : 1e9);
        if (tt < 1e8) t = Math.min(tt, 1.5);
      }
      aimPt.x = ex + vx * t; aimPt.y = ey + vy * t; aimPt.z = ez + vz * t;
    } else {
      // 惑星中心を通りカメラに垂直な平面上の点
      var den = ray.dx * cam.fx + ray.dy * cam.fy + ray.dz * cam.fz;
      var tp = cam.dist / (den || 1);
      aimPt.x = ray.ox + ray.dx * tp; aimPt.y = ray.oy + ray.dy * tp; aimPt.z = ray.oz + ray.dz * tp;
    }
  }

  /* ===================== 更新 ===================== */
  function update(dt) {
    G.t += dt;
    G.spin += dt * 0.07;
    G.cloud += dt * 0.095;

    // タイマー
    for (var ti = timers.length - 1; ti >= 0; ti--) {
      timers[ti].t -= dt;
      if (timers[ti].t <= 0) { var fn = timers[ti].fn; timers.splice(ti, 1); fn(); }
    }

    if (G.state === 'play') updatePlay(dt);
    updateEffects(dt);
    if (G.state === 'dying') {
      G.dyingT += dt;
      updateEnemiesFrozen(dt);
    }
  }

  function updateEnemiesFrozen(dt) {
    for (var i = 0; i < G.enemies.length; i++) G.enemies[i].flash = Math.max(0, G.enemies[i].flash - dt * 4);
  }

  function updatePlay(dt) {
    var i, j;
    // --- 入力: 衛星移動 ---
    var move = (keys.d || keys.D ? 1 : 0) - (keys.a || keys.A ? 1 : 0);
    if (move !== 0) {
      var a0 = ringPos(sat.ring, sat.ang, { x: 0, y: 0, z: 0 });
      var a1 = ringPos(sat.ring, sat.ang + 0.1, { x: 0, y: 0, z: 0 });
      R3.project(a0.x, a0.y, a0.z); var sx0 = R3.P.x, sy0 = R3.P.y;
      R3.project(a1.x, a1.y, a1.z);
      var ddx = R3.P.x - sx0;
      if (Math.abs(ddx) > 0.15) sat.sign = ddx > 0 ? 1 : -1;
      sat.ang += move * sat.sign * 1.55 * dt;
    }
    var tp = ringPos(sat.ring, sat.ang, { x: 0, y: 0, z: 0 });
    var k = Math.min(1, dt * 9);
    sat.x += (tp.x - sat.x) * k; sat.y += (tp.y - sat.y) * k; sat.z += (tp.z - sat.z) * k;

    // --- 照準と射撃 ---
    pickTarget();
    var sl = len3(sat.x, sat.y, sat.z) || 1;
    computeAim(sat.x, sat.y, sat.z);
    var ax = aimPt.x - sat.x, ay = aimPt.y - sat.y, az = aimPt.z - sat.z, al = len3(ax, ay, az) || 1;
    ax /= al; ay /= al; az /= al;
    var kk = Math.min(1, dt * 14);
    sat.dx += (ax - sat.dx) * kk; sat.dy += (ay - sat.dy) * kk; sat.dz += (az - sat.dz) * kk;
    var dl = len3(sat.dx, sat.dy, sat.dz) || 1;
    sat.dx /= dl; sat.dy /= dl; sat.dz /= dl;
    sat.cd -= dt;
    var firing = mouse.down || keys[' '];
    if (firing && sat.cd <= 0) {
      var mzl = 17 * 1.15;
      fireVolley(sat.x + ax * mzl, sat.y + ay * mzl, sat.z + az * mzl, ax, ay, az);
      sat.cd = G.buffs.rapid > 0 ? 0.075 : 0.16;
    }

    // --- バフ ---
    for (var bk in G.buffs) if (G.buffs[bk] > 0) G.buffs[bk] = Math.max(0, G.buffs[bk] - dt);

    // --- 僚機 ---
    var helperOn = G.buffs.helper > 0;
    for (i = 0; i < helpers.length; i++) {
      var h = helpers[i];
      var ha = G.t * 0.8 + i * PI, tilt = i === 0 ? 0.65 : -0.65, hr = 134;
      var tx = Math.cos(ha) * hr, ty = Math.sin(ha) * Math.sin(tilt) * hr, tz = Math.sin(ha) * Math.cos(tilt) * hr;
      h.x += (tx - h.x) * Math.min(1, dt * 6); h.y += (ty - h.y) * Math.min(1, dt * 6); h.z += (tz - h.z) * Math.min(1, dt * 6);
      if (helperOn) {
        h.cd -= dt;
        var nt = nearestEnemy(h.x, h.y, h.z, 430);
        if (nt) {
          var hx = nt.x - h.x, hy = nt.y - h.y, hz = nt.z - h.z, hl = len3(hx, hy, hz) || 1;
          h.dx = hx / hl; h.dy = hy / hl; h.dz = hz / hl;
          if (h.cd <= 0) {
            addPlayerBullet(h.x + h.dx * 8, h.y + h.dy * 8, h.z + h.dz * 8, h.dx, h.dy, h.dz, { col: 'g', life: 0.9 });
            SFX.helperShoot();
            h.cd = 0.42;
          }
        }
      }
    }

    // --- 地上砲台 ---
    var cs = Math.cos(G.spin), sn = Math.sin(G.spin);
    for (i = 0; i < turrets.length; i++) {
      var tr = turrets[i];
      var wxn = tr.nx * cs + tr.nz * sn, wzn = -tr.nx * sn + tr.nz * cs;
      tr.wnx = wxn; tr.wny = tr.ny; tr.wnz = wzn;
      tr.x = wxn * (PLANET_R + 1); tr.y = tr.ny * (PLANET_R + 1); tr.z = wzn * (PLANET_R + 1);
      tr.flash = Math.max(0, tr.flash - dt * 5);
      tr.cd -= dt;
      var tt = nearestEnemy(tr.x, tr.y, tr.z, 300, true);
      if (tt) {
        var qx = tt.x - tr.x, qy = tt.y - tr.y, qz = tt.z - tr.z, ql = len3(qx, qy, qz) || 1;
        tr.dx = qx / ql; tr.dy = qy / ql; tr.dz = qz / ql;
        if (tr.cd <= 0) {
          addPlayerBullet(tr.x + tr.dx * 10, tr.y + tr.dy * 10, tr.z + tr.dz * 10, tr.dx, tr.dy, tr.dz, { col: 'o', life: 0.8 });
          tr.cd = 1.15; tr.flash = 1;
          SFX.helperShoot();
        }
      } else {
        tr.dx += (tr.wnx - tr.dx) * 0.1; tr.dy += (tr.wny - tr.dy) * 0.1; tr.dz += (tr.wnz - tr.dz) * 0.1;
      }
    }

    // --- ウェーブ ---
    updateWave(dt);

    // --- 敵 ---
    for (i = 0; i < G.enemies.length; i++) updateEnemy(G.enemies[i], dt);

    // --- 敵弾 ---
    for (i = 0; i < G.eb.length; i++) {
      var b = G.eb[i];
      b.t += dt;
      b.x += b.vx * dt; b.y += b.vy * dt; b.z += b.vz * dt;
      b.life -= dt;
      if (b.life <= 0) b.dead = true;
      if (!b.dead && b.x * b.x + b.y * b.y + b.z * b.z < SHIELD_R * SHIELD_R) {
        b.dead = true;
        applyDamage(b.dmg, b.x, b.y, b.z);
        explode(b.x, b.y, b.z, 0.8, 'fire');
      }
    }

    // --- 自機弾の移動と命中判定 ---
    for (i = 0; i < G.pb.length; i++) {
      var p = G.pb[i];
      p.px = p.x; p.py = p.y; p.pz = p.z;
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      p.life -= dt;
      if (p.life <= 0) { p.dead = true; continue; }
      // 敵
      for (j = 0; j < G.enemies.length; j++) {
        var e = G.enemies[j];
        if (e.dead || p.hit.indexOf(e) >= 0) continue;
        if (segHit(p, e.x, e.y, e.z, e.r + 3)) {
          sparksAt(p.x, p.y, p.z, 5, SP.spark, 70);
          hitEnemy(e, p.dmg);
          p.hit.push(e);
          if (p.pierce > 0) { p.pierce--; } else { p.dead = true; break; }
        }
      }
      if (p.dead) continue;
      // 敵弾
      for (j = 0; j < G.eb.length; j++) {
        var eb = G.eb[j];
        if (eb.dead) continue;
        if (segHit(p, eb.x, eb.y, eb.z, eb.r + 4)) {
          eb.hp -= p.dmg;
          sparksAt(eb.x, eb.y, eb.z, 6, SP.red, 60);
          if (eb.hp <= 0) {
            eb.dead = true;
            addScore(eb.big ? 80 : 30, eb.x, eb.y, eb.z);
            explode(eb.x, eb.y, eb.z, 0.6, 'fire');
          } else { SFX.hit(); }
          if (p.pierce > 0) p.pierce--; else { p.dead = true; break; }
        }
      }
      if (p.dead) continue;
      // アイテム
      for (j = 0; j < G.items.length; j++) {
        var it = G.items[j];
        if (it.dead) continue;
        if (segHit(p, it.x, it.y, it.z, 12)) { collectItem(it); p.dead = true; break; }
      }
    }

    // --- アイテム ---
    for (i = 0; i < G.items.length; i++) {
      var im = G.items[i];
      im.t += dt; im.life -= dt; im.ay += dt * 2.2;
      var ix = sat.x - im.x, iy = sat.y - im.y, iz = sat.z - im.z, il = len3(ix, iy, iz) || 1;
      var pull = im.t < 0.6 ? 0 : 55;
      im.vx += (ix / il * pull - im.vx) * Math.min(1, dt * 1.6);
      im.vy += (iy / il * pull - im.vy) * Math.min(1, dt * 1.6);
      im.vz += (iz / il * pull - im.vz) * Math.min(1, dt * 1.6);
      im.x += im.vx * dt; im.y += im.vy * dt; im.z += im.vz * dt;
      if (il < 20) collectItem(im);
      else if (im.life <= 0) im.dead = true;
    }

    // --- コンボ ---
    if (G.combo > 0) {
      G.comboTimer -= dt;
      if (G.comboTimer <= 0) { G.combo = 0; }
    }

    // --- シールド回復 ---
    G.shieldIdle += dt;
    if (G.shieldIdle > 4 && G.shield < 100) G.shield = Math.min(100, G.shield + 7 * dt);

    // --- 片付け ---
    G.enemies = G.enemies.filter(notDead);
    G.pb = G.pb.filter(notDead);
    G.eb = G.eb.filter(notDead);
    G.items = G.items.filter(notDead);
    if (G.hp < 35 && Math.random() < dt * 8) {
      var sd = randDir();
      spawnPart(sd.x * PLANET_R, sd.y * PLANET_R, sd.z * PLANET_R, sd.x * 12, sd.y * 12, sd.z * 12, rand(1, 2), rand(6, 10), 8, SP.smoke, false, 1);
    }
    G.hintT += dt;
  }

  function notDead(o) { return !o.dead; }

  function nearestEnemy(x, y, z, range, includeBoss) {
    var best = null, bd = range * range;
    for (var i = 0; i < G.enemies.length; i++) {
      var e = G.enemies[i];
      if (e.dead) continue;
      var d = (e.x - x) * (e.x - x) + (e.y - y) * (e.y - y) + (e.z - z) * (e.z - z);
      if (d < bd) { bd = d; best = e; }
    }
    return best;
  }

  function segHit(p, cx, cy, cz, r) {
    var sx = p.x - p.px, sy = p.y - p.py, sz = p.z - p.pz;
    var l2 = sx * sx + sy * sy + sz * sz;
    var t = l2 > 0 ? ((cx - p.px) * sx + (cy - p.py) * sy + (cz - p.pz) * sz) / l2 : 0;
    t = t < 0 ? 0 : (t > 1 ? 1 : t);
    var qx = p.px + sx * t - cx, qy = p.py + sy * t - cy, qz = p.pz + sz * t - cz;
    return qx * qx + qy * qy + qz * qz <= r * r;
  }

  /* ----- 敵の挙動 ----- */
  function updateEnemy(e, dt) {
    e.px = e.x; e.py = e.y; e.pz = e.z;
    e.t += dt;
    e.flash = Math.max(0, e.flash - dt * 5);
    var d = len3(e.x, e.y, e.z) || 1;
    var nx = -e.x / d, ny = -e.y / d, nz = -e.z / d; // 惑星方向
    var impactR = SHIELD_R + e.r * 0.25;

    switch (e.kind) {
      case 'meteor':
        e.x += e.vx * dt; e.y += e.vy * dt; e.z += e.vz * dt;
        e.ax += e.sx * dt; e.ay += e.sy * dt; e.az += e.sz * dt;
        break;
      case 'diver': {
        // 縦横にうねりながら突進
        var w = e.t * e.freq + e.phase;
        var p1x = ny * 0 - nz * 1, p1y = nz * 0 - nx * 0, p1z = nx * 1 - ny * 0; // cross(n, up)
        var p1l = len3(p1x, p1y, p1z);
        if (p1l < 0.001) { p1x = 1; p1y = 0; p1z = 0; p1l = 1; }
        p1x /= p1l; p1y /= p1l; p1z /= p1l;
        var p2x = ny * p1z - nz * p1y, p2y = nz * p1x - nx * p1z, p2z = nx * p1y - ny * p1x;
        var s1 = Math.sin(w) * e.amp, s2 = Math.cos(w * 0.77) * e.amp * 0.8;
        var sp = e.speed * (1 + Math.max(0, (500 - d) / 1000));
        e.vx = nx * sp + p1x * s1 + p2x * s2;
        e.vy = ny * sp + p1y * s1 + p2y * s2;
        e.vz = nz * sp + p1z * s1 + p2z * s2;
        e.x += e.vx * dt; e.y += e.vy * dt; e.z += e.vz * dt;
        break;
      }
      case 'orbiter':
        if (e.state === 'approach') {
          var sp2 = 90 * diffScale();
          e.x += nx * sp2 * dt; e.y += ny * sp2 * dt; e.z += nz * sp2 * dt;
          if (d <= e.orbitR) { e.state = 'orbit'; setupOrbit(e); e.orbitR = Math.max(d, 260); }
        } else if (e.state === 'orbit') {
          e.ang += e.omega * dt; e.orbitT += dt;
          var rr = e.orbitR * (1 + 0.05 * Math.sin(e.t * 1.3));
          e.x = (e.ux * Math.cos(e.ang) + e.vx2 * Math.sin(e.ang)) * rr;
          e.y = (e.uy * Math.cos(e.ang) + e.vy2 * Math.sin(e.ang)) * rr;
          e.z = (e.uz * Math.cos(e.ang) + e.vz2 * Math.sin(e.ang)) * rr;
          e.fireT -= dt;
          if (e.fireT <= 0) {
            addEnemyBullet(e.x, e.y, e.z, nx + rand(-0.03, 0.03), ny + rand(-0.03, 0.03), nz + rand(-0.03, 0.03), 140 * Math.min(1.4, diffScale()), 6, false);
            e.fireT = rand(1.5, 2.2);
          }
          if (e.orbitT > e.orbitTime) { e.state = 'dive'; banner2('周回機が急降下！'); }
        } else {
          var sp3 = 150 * diffScale();
          e.x += nx * sp3 * dt; e.y += ny * sp3 * dt; e.z += nz * sp3 * dt;
        }
        e.ay += dt * 2.5;
        break;
      case 'sniper':
        if (e.state === 'approach') {
          e.x += nx * 80 * dt; e.y += ny * 80 * dt; e.z += nz * 80 * dt;
          if (d <= e.orbitR) { e.state = 'aim'; setupOrbit(e); }
        } else {
          e.ang += e.omega * dt;
          e.x = (e.ux * Math.cos(e.ang) + e.vx2 * Math.sin(e.ang)) * e.orbitR;
          e.y = (e.uy * Math.cos(e.ang) + e.vy2 * Math.sin(e.ang)) * e.orbitR;
          e.z = (e.uz * Math.cos(e.ang) + e.vz2 * Math.sin(e.ang)) * e.orbitR;
          e.fireT -= dt;
          e.charging = e.fireT < 1.4;
          if (e.fireT <= 0) {
            addEnemyBullet(e.x, e.y, e.z, nx, ny, nz, 125 * Math.min(1.4, diffScale()), 12, true);
            e.fireT = rand(3, 4) / Math.min(1.5, diffScale());
            e.charging = false;
          }
        }
        break;
      case 'boss':
        updateBoss(e, dt, nx, ny, nz, d);
        break;
    }

    if (dt > 0) { e.vx = (e.x - e.px) / dt; e.vy = (e.y - e.py) / dt; e.vz = (e.z - e.pz) / dt; }

    if (e.kind !== 'boss' && e.x * e.x + e.y * e.y + e.z * e.z < impactR * impactR) {
      e.dead = true;
      applyDamage(e.dmg, e.x, e.y, e.z);
      explode(e.x, e.y, e.z, e.big ? 2.2 : 1.4, 'fire');
    }
    // 画面外へ大きく外れた敵（念のため）
    if (d > 1600) e.dead = true;
  }

  function banner2(text) {
    if (!G.banner || G.banner.t > G.banner.dur) banner(text, '', '255,170,110', 1.2);
  }

  function updateBoss(e, dt, nx, ny, nz, d) {
    var hpr = e.hp / e.maxhp;
    var phase = hpr > 0.65 ? 1 : (hpr > 0.3 ? 2 : 3);
    if (phase !== e.phase) {
      e.phase = phase;
      SFX.warning();
      banner(phase === 2 ? 'ボスが本気を出した！' : 'ボス 最終形態！', '', '255,100,100', 2);
      explode(e.x, e.y, e.z, 2.5, 'fire');
    }
    if (e.state === 'enter') {
      var sp = 100;
      e.x += nx * sp * dt; e.y += ny * sp * dt; e.z += nz * sp * dt;
      if (d <= e.orbitR) { e.state = 'orbit'; setupOrbit(e); e.ang = 0; }
      return;
    }
    e.ang += e.omega * dt * (phase === 3 ? 1.5 : 1);
    var wob = Math.sin(e.t * 0.5) * 70;
    // 軌道面の法線
    var cx = e.uy * e.vz2 - e.uz * e.vy2, cy = e.uz * e.vx2 - e.ux * e.vz2, cz = e.ux * e.vy2 - e.uy * e.vx2;
    e.x = (e.ux * Math.cos(e.ang) + e.vx2 * Math.sin(e.ang)) * e.orbitR + cx * wob;
    e.y = (e.uy * Math.cos(e.ang) + e.vy2 * Math.sin(e.ang)) * e.orbitR + cy * wob;
    e.z = (e.uz * Math.cos(e.ang) + e.vz2 * Math.sin(e.ang)) * e.orbitR + cz * wob;
    var rate = phase === 3 ? 0.62 : 1;
    var enrage = e.t > 70 ? 0.7 : 1;
    // 狙撃 3 連（扇形）
    e.fireT -= dt;
    if (e.fireT <= 0) {
      var m = e.idx >= 2 ? 2 : 1;
      var spread = 0.13;
      var base = len3(e.x, e.y, e.z) || 1;
      var tx = -e.x / base, ty = -e.y / base, tz = -e.z / base;
      // 弾道の横方向
      var sx = ty * 0 - tz * 1, sy = tz * 0 - tx * 0, sz = tx * 1 - ty * 0;
      var sl = len3(sx, sy, sz) || 1; sx /= sl; sy /= sl; sz /= sl;
      for (var k = -m; k <= m; k++) {
        addEnemyBullet(e.x, e.y, e.z, tx + sx * spread * k, ty + sy * spread * k, tz + sz * spread * k, 125 + 6 * e.idx, 7, false);
      }
      e.fireT = 2.6 * rate * enrage;
    }
    // 全方位バースト（フェーズ 2 以降）
    if (phase >= 2) {
      e.burstT -= dt;
      if (e.burstT <= 0) {
        var n = 12 + 2 * e.idx;
        var bl = len3(e.x, e.y, e.z) || 1;
        var tx2 = -e.x / bl, ty2 = -e.y / bl, tz2 = -e.z / bl;
        var ux = ty2 * 0 - tz2 * 1, uy = tz2 * 0 - tx2 * 0, uz = tx2 * 1 - ty2 * 0;
        var ul = len3(ux, uy, uz) || 1; ux /= ul; uy /= ul; uz /= ul;
        var vx = ty2 * uz - tz2 * uy, vy = tz2 * ux - tx2 * uz, vz = tx2 * uy - ty2 * ux;
        for (var i = 0; i < n; i++) {
          var a = i / n * TAU, cone = 0.34;
          var dx = tx2 + (ux * Math.cos(a) + vx * Math.sin(a)) * cone;
          var dy = ty2 + (uy * Math.cos(a) + vy * Math.sin(a)) * cone;
          var dz = tz2 + (uz * Math.cos(a) + vz * Math.sin(a)) * cone;
          addEnemyBullet(e.x, e.y, e.z, dx, dy, dz, 105, 6, false);
        }
        e.burstT = 5.5 * rate * enrage;
      }
    }
    // 増援
    e.summonT -= dt;
    if (e.summonT <= 0) {
      var cnt = phase === 1 ? 2 : 3;
      for (var s = 0; s < cnt; s++) {
        var at = { x: e.x + rand(-30, 30), y: e.y + rand(-30, 30), z: e.z + rand(-30, 30) };
        if (phase >= 2 && s === 0) spawnOrbiter(at); else spawnDiver(at);
      }
      e.summonT = 10 * rate;
    }
  }

  /* ----- パーティクル・演出の更新 ----- */
  function updateEffects(dt) {
    var i;
    for (i = 0; i < G.parts.length; i++) {
      var p = G.parts[i];
      p.life -= dt;
      var dr = Math.exp(-p.drag * dt);
      p.vx *= dr; p.vy *= dr; p.vz *= dr;
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      p.size += p.grow * dt;
      if (p.size < 0.3) p.size = 0.3;
    }
    G.parts = G.parts.filter(function (q) { return q.life > 0; });
    for (i = 0; i < G.shocks.length; i++) { G.shocks[i].life -= dt; G.shocks[i].r += G.shocks[i].vr * dt; }
    G.shocks = G.shocks.filter(function (q) { return q.life > 0; });
    for (i = 0; i < G.pops.length; i++) G.pops[i].t += dt;
    G.pops = G.pops.filter(function (q) { return q.t < q.life; });
    for (i = 0; i < G.hits.length; i++) G.hits[i].t += dt;
    G.hits = G.hits.filter(function (q) { return q.t < 0.7; });
    G.shake *= Math.exp(-dt * 7);
    G.hpFlash = Math.max(0, G.hpFlash - dt * 2.2);
    G.shieldFlash = Math.max(0, G.shieldFlash - dt * 2.5);
    G.white = Math.max(0, G.white - dt * 1.6);
    if (G.banner) { G.banner.t += dt; if (G.banner.t > G.banner.dur) G.banner = null; }
    for (i = 0; i < G.enemies.length && G.state !== 'play'; i++) { /* 凍結中も光だけ減衰 */ }
  }

  /* ===================== 描画 ===================== */
  var ringScr = [[], [], []];
  var RING_N = 96;
  var drawList = [];

  function prepRings() {
    for (var r = 0; r < rings.length; r++) {
      var rg = rings[r], arr = ringScr[r];
      for (var i = 0; i <= RING_N; i++) {
        var a = i / RING_N * TAU, c = Math.cos(a) * rg.r, s = Math.sin(a) * rg.r;
        var x = rg.ux * c + rg.vx * s, y = rg.uy * c + rg.vy * s, z = rg.uz * c + rg.vz * s;
        var o = arr[i] || (arr[i] = { x: 0, y: 0, z: 0, ok: false });
        o.ok = R3.project(x, y, z);
        o.x = R3.P.x; o.y = R3.P.y; o.z = R3.P.z;
      }
    }
  }
  function drawRings(back) {
    for (var r = 0; r < rings.length; r++) {
      var arr = ringScr[r], active = r === sat.ring;
      ctx.beginPath();
      for (var i = 0; i < RING_N; i++) {
        var a = arr[i], b = arr[i + 1];
        if (!a.ok || !b.ok) continue;
        var isBack = (a.z + b.z) * 0.5 >= cam.dist;
        if (isBack !== back) continue;
        ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y);
      }
      var col = rings[r].col;
      ctx.strokeStyle = 'rgba(' + col + ',' + (active ? (back ? 0.35 : 0.8) : (back ? 0.12 : 0.3)) + ')';
      ctx.lineWidth = (active ? 2.2 : 1.2) * UI;
      ctx.stroke();
      if (active && !back) {
        ctx.strokeStyle = 'rgba(' + col + ',0.18)';
        ctx.lineWidth = 6 * UI;
        ctx.stroke();
      }
    }
  }

  var tmpM = [1, 0, 0, 0, 1, 0, 0, 0, 1];

  function drawPlanet() {
    if (G.planetDead) return;
    R3.project(0, 0, 0);
    var cx = R3.P.x, cy = R3.P.y;
    var rpx = R3.sphereScreenRadius(PLANET_R, cam.dist);
    // 大気のにじみ
    var g = ctx.createRadialGradient(cx, cy, rpx * 0.92, cx, cy, rpx * 1.32);
    g.addColorStop(0, 'rgba(90,170,255,0.5)');
    g.addColorStop(0.35, 'rgba(70,140,255,0.16)');
    g.addColorStop(1, 'rgba(70,140,255,0)');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(cx, cy, rpx * 1.32, 0, TAU); ctx.fill();
    var tex = R3.renderPlanetTexture(G.spin, G.cloud);
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(tex, cx - rpx, cy - rpx, rpx * 2, rpx * 2);
    // 被弾時の赤い発光
    if (G.hpFlash > 0.01) {
      var g2 = ctx.createRadialGradient(cx, cy, rpx * 0.6, cx, cy, rpx * 1.05);
      g2.addColorStop(0, 'rgba(255,40,20,0)');
      g2.addColorStop(1, 'rgba(255,60,30,' + (G.hpFlash * 0.55) + ')');
      ctx.fillStyle = g2;
      ctx.beginPath(); ctx.arc(cx, cy, rpx * 1.05, 0, TAU); ctx.fill();
    }
  }

  function drawShield() {
    if (G.planetDead) return;
    R3.project(0, 0, 0);
    var cx = R3.P.x, cy = R3.P.y;
    var rs = R3.sphereScreenRadius(SHIELD_R, cam.dist);
    var frac = G.shield / 100;
    var i;
    if (G.shield > 0 || G.shieldFlash > 0) {
      var a = 0.1 + 0.28 * frac + G.shieldFlash * 0.5;
      var g = ctx.createRadialGradient(cx, cy, rs * 0.7, cx, cy, rs);
      g.addColorStop(0, 'rgba(70,170,255,0)');
      g.addColorStop(0.75, 'rgba(90,190,255,' + (a * 0.22) + ')');
      g.addColorStop(1, 'rgba(170,235,255,' + a + ')');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(cx, cy, rs, 0, TAU); ctx.fill();
      ctx.strokeStyle = 'rgba(150,225,255,' + (0.18 + 0.4 * frac + G.shieldFlash * 0.4) + ')';
      ctx.lineWidth = 1.2 * UI;
      ctx.beginPath(); ctx.arc(cx, cy, rs, 0, TAU); ctx.stroke();
    }
    // 着弾の波紋
    ctx.globalCompositeOperation = 'lighter';
    for (i = 0; i < G.hits.length; i++) {
      var h = G.hits[i];
      if (h.x * cam.x + h.y * cam.y + h.z * cam.z < 0) continue; // 裏側
      if (!R3.project(h.x * SHIELD_R, h.y * SHIELD_R, h.z * SHIELD_R)) continue;
      var k = h.t / 0.7;
      var rad = (22 + 70 * k) * R3.P.s * 1.6;
      ctx.globalAlpha = (1 - k) * 0.9;
      ctx.drawImage(SP.blue, R3.P.x - rad, R3.P.y - rad, rad * 2, rad * 2);
      ctx.globalAlpha = (1 - k) * 0.7;
      ctx.strokeStyle = 'rgba(190,240,255,1)';
      ctx.lineWidth = 1.6 * UI;
      ctx.beginPath(); ctx.arc(R3.P.x, R3.P.y, rad * 0.55, 0, TAU); ctx.stroke();
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
  }

  function drawTurrets() {
    if (G.planetDead) return;
    for (var i = 0; i < turrets.length; i++) {
      var t = turrets[i];
      // 裏側の砲台は描かない
      if (t.wnx * cam.x + t.wny * cam.y + t.wnz * cam.z < PLANET_R * 0.35) continue;
      R3.orient(tmpM, t.wnx, t.wny, t.wnz, 0);
      R3.drawMesh(ctx, meshes.turretBase, tmpM, t.x, t.y, t.z, 1, { flash: 0 });
      R3.orient(tmpM, t.dx, t.dy, t.dz, 0, t.wnx, t.wny, t.wnz);
      R3.drawMesh(ctx, meshes.turretGun, tmpM, t.x + t.wnx * 4, t.y + t.wny * 4, t.z + t.wnz * 4, 1, { flash: t.flash * 0.7 });
      if (t.flash > 0.05 && R3.project(t.x + t.dx * 12, t.y + t.dy * 12, t.z + t.dz * 12)) {
        ctx.globalCompositeOperation = 'lighter';
        var r = 16 * R3.P.s * t.flash;
        ctx.drawImage(SP.spark, R3.P.x - r, R3.P.y - r, r * 2, r * 2);
        ctx.globalCompositeOperation = 'source-over';
      }
    }
  }

  function enemyMesh(e) {
    switch (e.kind) {
      case 'meteor': R3.euler(tmpM, e.ax, e.ay, e.az); return [meshes.meteor[e.v], e.r * 0.95];
      case 'diver': {
        var s = len3(e.vx, e.vy, e.vz) || 1;
        R3.orient(tmpM, e.vx / s, e.vy / s, e.vz / s, Math.sin(e.t * e.freq + e.phase) * 0.7);
        return [meshes.diver, 0.85];
      }
      case 'orbiter': R3.euler(tmpM, 0.25, e.ay, 0); return [meshes.orbiter, 0.9];
      case 'sniper': {
        var d = len3(e.x, e.y, e.z) || 1;
        R3.orient(tmpM, -e.x / d, -e.y / d, -e.z / d, 0);
        return [meshes.sniper, 0.8];
      }
      default: {
        var d2 = len3(e.x, e.y, e.z) || 1;
        R3.orient(tmpM, -e.x / d2, -e.y / d2, -e.z / d2, e.t * 0.15);
        return [meshes.boss[e.variant], 1];
      }
    }
  }

  function drawEnemy(e) {
    var mm = enemyMesh(e);
    var tint = null;
    if (e.kind === 'boss' && e.phase === 3) { var pulse = 0.8 + 0.2 * Math.sin(G.t * 9); tint = [1.1, pulse, pulse]; }
    R3.drawMesh(ctx, mm[0], tmpM, e.x, e.y, e.z, mm[1], { flash: e.flash * 0.85, tint: tint });
    // 発光
    ctx.globalCompositeOperation = 'lighter';
    if (e.kind === 'diver') {
      var s = len3(e.vx, e.vy, e.vz) || 1;
      if (R3.project(e.x - e.vx / s * 10, e.y - e.vy / s * 10, e.z - e.vz / s * 10)) {
        var r = 11 * R3.P.s * (0.8 + 0.2 * Math.sin(G.t * 30 + e.phase));
        ctx.drawImage(SP.fire, R3.P.x - r, R3.P.y - r, r * 2, r * 2);
      }
    } else if (e.kind === 'orbiter') {
      if (R3.project(e.x, e.y + 4, e.z)) {
        var r2 = 14 * R3.P.s;
        ctx.globalAlpha = 0.6 + 0.3 * Math.sin(G.t * 5);
        ctx.drawImage(SP.blue, R3.P.x - r2, R3.P.y - r2, r2 * 2, r2 * 2);
        ctx.globalAlpha = 1;
      }
    } else if (e.kind === 'sniper' && e.charging) {
      var d = len3(e.x, e.y, e.z) || 1;
      if (R3.project(e.x, e.y, e.z)) {
        var sx = R3.P.x, sy = R3.P.y;
        var cr = 20 * R3.P.s * (1 - clamp(e.fireT / 1.4, 0, 1)) + 6 * R3.P.s;
        ctx.drawImage(SP.red, sx - cr, sy - cr, cr * 2, cr * 2);
        if (R3.project(e.x * 0.2, e.y * 0.2, e.z * 0.2)) {
          ctx.strokeStyle = 'rgba(255,60,90,' + (0.25 + 0.5 * (1 - e.fireT / 1.4)) + ')';
          ctx.lineWidth = 1.5 * UI;
          ctx.setLineDash([8, 6]);
          ctx.beginPath(); ctx.moveTo(sx, sy); ctx.lineTo(R3.P.x, R3.P.y); ctx.stroke();
          ctx.setLineDash([]);
        }
      }
      void d;
    } else if (e.kind === 'boss') {
      if (R3.project(e.x, e.y, e.z)) {
        var r3 = e.r * 2.6 * R3.P.s;
        ctx.globalAlpha = 0.18 + (e.phase - 1) * 0.1;
        ctx.drawImage(SP.red, R3.P.x - r3, R3.P.y - r3, r3 * 2, r3 * 2);
        ctx.globalAlpha = 1;
      }
    }
    ctx.globalCompositeOperation = 'source-over';
  }

  function drawItem(it) {
    var info = BUFF_INFO[it.type];
    var c = info.col.split(',').map(Number);
    if (!R3.project(it.x, it.y, it.z)) return;
    var s = R3.P.s, x = R3.P.x, y = R3.P.y;
    var blink = it.life < 6 && Math.floor(it.life * 6) % 2 === 0;
    if (blink) return;
    ctx.globalCompositeOperation = 'lighter';
    var r = 20 * s * (1 + 0.12 * Math.sin(G.t * 6));
    ctx.drawImage(R3.glowSprite(c[0], c[1], c[2]), x - r, y - r, r * 2, r * 2);
    ctx.globalCompositeOperation = 'source-over';
    R3.euler(tmpM, 0.4, it.ay, 0);
    R3.drawMesh(ctx, meshes.item, tmpM, it.x, it.y, it.z, 9, { tint: [c[0] / 255, c[1] / 255, c[2] / 255] });
    ctx.fillStyle = '#fff';
    ctx.font = 'bold ' + Math.max(10, 12 * s * 1.5) + 'px ' + FONT;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(info.ch, x, y + 1);
  }

  function drawSat() {
    R3.orient(tmpM, sat.dx, sat.dy, sat.dz, 0, sat.x, sat.y, sat.z);
    R3.drawMesh(ctx, meshes.sat, tmpM, sat.x, sat.y, sat.z, 1.1, null);
    var mz = 17 * 1.1;
    if (sat.cd > 0.08 && R3.project(sat.x + sat.dx * mz, sat.y + sat.dy * mz, sat.z + sat.dz * mz)) {
      ctx.globalCompositeOperation = 'lighter';
      var r = 14 * R3.P.s * clamp((sat.cd - 0.08) * 8, 0, 1);
      ctx.drawImage(SP.blue, R3.P.x - r, R3.P.y - r, r * 2, r * 2);
      ctx.globalCompositeOperation = 'source-over';
    }
  }

  function drawHelper(h) {
    R3.orient(tmpM, h.dx, h.dy, h.dz, 0, h.x, h.y, h.z);
    R3.drawMesh(ctx, meshes.helper, tmpM, h.x, h.y, h.z, 0.75, { alpha: clamp(G.buffs.helper * 2, 0.35, 1) });
  }

  function drawBullets(back) {
    var i, b;
    ctx.globalCompositeOperation = 'lighter';
    ctx.lineCap = 'round';
    for (i = 0; i < G.pb.length; i++) {
      b = G.pb[i];
      if (!R3.project(b.x, b.y, b.z)) continue;
      if ((R3.P.z >= cam.dist) !== back) continue;
      var hx = R3.P.x, hy = R3.P.y, s = R3.P.s;
      if (!R3.project(b.x - b.vx * 0.045, b.y - b.vy * 0.045, b.z - b.vz * 0.045)) continue;
      var col = b.col === 'p' ? '210,140,255' : (b.col === 'g' ? '150,255,200' : (b.col === 'o' ? '255,190,120' : '130,230,255'));
      var lw = clamp(2.2 * s * 2, 1.5, 5) * UI;
      ctx.strokeStyle = 'rgba(' + col + ',0.85)';
      ctx.lineWidth = lw;
      ctx.beginPath(); ctx.moveTo(R3.P.x, R3.P.y); ctx.lineTo(hx, hy); ctx.stroke();
      ctx.strokeStyle = 'rgba(255,255,255,0.95)';
      ctx.lineWidth = lw * 0.4;
      ctx.beginPath(); ctx.moveTo(R3.P.x + (hx - R3.P.x) * 0.3, R3.P.y + (hy - R3.P.y) * 0.3); ctx.lineTo(hx, hy); ctx.stroke();
      var gr = 5 * s * 2;
      ctx.globalAlpha = 0.7;
      ctx.drawImage(SP.white, hx - gr, hy - gr, gr * 2, gr * 2);
      ctx.globalAlpha = 1;
    }
    for (i = 0; i < G.eb.length; i++) {
      b = G.eb[i];
      if (!R3.project(b.x, b.y, b.z)) continue;
      if ((R3.P.z >= cam.dist) !== back) continue;
      var rr = (b.big ? 15 : 10) * R3.P.s * (1 + 0.2 * Math.sin(b.t * 16));
      ctx.drawImage(b.big ? SP.purple : SP.red, R3.P.x - rr, R3.P.y - rr, rr * 2, rr * 2);
      var rc = rr * 0.32;
      ctx.drawImage(SP.white, R3.P.x - rc, R3.P.y - rc, rc * 2, rc * 2);
    }
    ctx.globalCompositeOperation = 'source-over';
  }

  function drawParticles(back) {
    var i, p;
    // 通常合成（煙）
    for (i = 0; i < G.parts.length; i++) {
      p = G.parts[i];
      if (p.add) continue;
      if (!R3.project(p.x, p.y, p.z)) continue;
      if ((R3.P.z >= cam.dist) !== back) continue;
      var r = p.size * R3.P.s * 1.4;
      ctx.globalAlpha = clamp(p.life / p.max, 0, 1) * 0.55;
      ctx.drawImage(p.spr, R3.P.x - r, R3.P.y - r, r * 2, r * 2);
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'lighter';
    for (i = 0; i < G.parts.length; i++) {
      p = G.parts[i];
      if (!p.add) continue;
      if (!R3.project(p.x, p.y, p.z)) continue;
      if ((R3.P.z >= cam.dist) !== back) continue;
      var r2 = p.size * R3.P.s * 1.5;
      if (r2 < 0.5) continue;
      ctx.globalAlpha = clamp(p.life / p.max, 0, 1);
      ctx.drawImage(p.spr, R3.P.x - r2, R3.P.y - r2, r2 * 2, r2 * 2);
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
  }

  function drawShocks() {
    ctx.globalCompositeOperation = 'lighter';
    for (var i = 0; i < G.shocks.length; i++) {
      var s = G.shocks[i];
      if (!R3.project(s.x, s.y, s.z)) continue;
      var r = s.r * R3.P.s;
      ctx.strokeStyle = 'rgba(' + s.col + ',' + clamp(s.life / s.max, 0, 1) * 0.8 + ')';
      ctx.lineWidth = Math.max(1, 3 * UI * (s.life / s.max));
      ctx.beginPath(); ctx.arc(R3.P.x, R3.P.y, r, 0, TAU); ctx.stroke();
    }
    ctx.globalCompositeOperation = 'source-over';
  }

  function render() {
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    var shx = 0, shy = 0;
    if (G.shake > 0.3) { shx = (Math.random() - 0.5) * G.shake; shy = (Math.random() - 0.5) * G.shake; }
    ctx.save();
    ctx.translate(shx, shy);
    R3.drawBackground(ctx, G.t);
    prepRings();

    // 描画対象を前後に分ける
    var backList = [], frontList = [];
    var i, e;
    function push(z, kind, o) {
      (z >= cam.dist ? backList : frontList).push({ z: z, k: kind, o: o });
    }
    for (i = 0; i < G.enemies.length; i++) {
      e = G.enemies[i];
      if (R3.project(e.x, e.y, e.z)) push(R3.P.z, 0, e);
    }
    for (i = 0; i < G.items.length; i++) {
      e = G.items[i];
      if (R3.project(e.x, e.y, e.z)) push(R3.P.z, 1, e);
    }
    if (G.state !== 'title' && !G.planetDead) {
      if (R3.project(sat.x, sat.y, sat.z)) push(R3.P.z, 2, sat);
      if (G.buffs.helper > 0) {
        for (i = 0; i < helpers.length; i++) if (R3.project(helpers[i].x, helpers[i].y, helpers[i].z)) push(R3.P.z, 3, helpers[i]);
      }
    }
    var cmp = function (a, b) { return b.z - a.z; };
    backList.sort(cmp); frontList.sort(cmp);

    function drawItems(list) {
      for (var n = 0; n < list.length; n++) {
        var it = list[n];
        if (it.k === 0) drawEnemy(it.o);
        else if (it.k === 1) drawItem(it.o);
        else if (it.k === 2) drawSat();
        else drawHelper(it.o);
      }
    }

    drawRings(true);
    drawItems(backList);
    drawBullets(true);
    drawParticles(true);

    drawPlanet();
    drawTurrets();
    drawShield();

    drawRings(false);
    drawItems(frontList);
    drawBullets(false);
    drawParticles(false);
    drawShocks();

    ctx.restore();
    drawOverlayFx();
    if (G.state === 'play' || G.state === 'pause' || G.state === 'dying' || G.state === 'over') {
      drawWorldHud();
      drawHud();
    }
  }

  /* ===================== HUD ===================== */
  function text(str, x, y, size, color, align, bold, base) {
    ctx.font = (bold ? 'bold ' : '') + Math.round(size * UI) + 'px ' + FONT;
    ctx.fillStyle = color;
    ctx.textAlign = align || 'left';
    ctx.textBaseline = base || 'alphabetic';
    ctx.fillText(str, x, y);
  }
  function textShadow(str, x, y, size, color, align, bold, base) {
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.85)';
    ctx.shadowBlur = 4 * UI;
    text(str, x, y, size, color, align, bold, base);
    ctx.restore();
  }
  function bar(x, y, w, h, frac, c1, c2, label) {
    ctx.fillStyle = 'rgba(8,14,30,0.7)';
    ctx.fillRect(x - 2, y - 2, w + 4, h + 4);
    var g = ctx.createLinearGradient(x, 0, x + w, 0);
    g.addColorStop(0, c1); g.addColorStop(1, c2);
    ctx.fillStyle = g;
    ctx.fillRect(x, y, w * clamp(frac, 0, 1), h);
    ctx.strokeStyle = 'rgba(180,210,255,0.55)';
    ctx.lineWidth = 1;
    ctx.strokeRect(x - 2.5, y - 2.5, w + 5, h + 5);
    if (label) textShadow(label, x + 6 * UI, y + h * 0.5 + 0.5, 12, '#fff', 'left', true, 'middle');
  }

  function drawWorldHud() {
    var i, o;
    // ポップアップ
    for (i = 0; i < G.pops.length; i++) {
      var p = G.pops[i];
      if (!R3.project(p.x, p.y, p.z)) continue;
      var k = p.t / p.life;
      ctx.globalAlpha = 1 - k * k;
      textShadow(p.text, R3.P.x, R3.P.y - 18 - 36 * k * UI, p.size * (1 + (1 - k) * 0.2), 'rgb(' + p.col + ')', 'center', true, 'middle');
    }
    ctx.globalAlpha = 1;

    // 画面外の脅威マーカー
    var cx = W / 2, cy = H / 2;
    for (i = 0; i < G.enemies.length; i++) {
      o = G.enemies[i];
      var d = len3(o.x, o.y, o.z);
      if (d > 420 && o.kind !== 'boss') continue;
      var dx = o.x - cam.x, dy = o.y - cam.y, dz = o.z - cam.z;
      var zc = dx * cam.fx + dy * cam.fy + dz * cam.fz;
      var xc = dx * cam.rx + dy * cam.ry + dz * cam.rz;
      var yc = dx * cam.ux + dy * cam.uy + dz * cam.uz;
      var sx, sy;
      if (zc > 8) {
        sx = cx + xc / zc * R3.focal(); sy = cy - yc / zc * R3.focal();
        if (sx > 20 && sx < W - 20 && sy > 20 && sy < H - 20) continue;
      } else { sx = cx + xc * 1000; sy = cy - yc * 1000; }
      var ang = Math.atan2(sy - cy, sx - cx);
      var m = 30 * UI;
      var ex = clamp(cx + Math.cos(ang) * 2000, m, W - m), ey = clamp(cy + Math.sin(ang) * 2000, m, H - m);
      // 矩形との交点
      var tx = Math.cos(ang), ty = Math.sin(ang);
      var sc = Math.min(tx !== 0 ? ((tx > 0 ? W - m : m) - cx) / tx : 1e9, ty !== 0 ? ((ty > 0 ? H - m : m) - cy) / ty : 1e9);
      ex = cx + tx * sc; ey = cy + ty * sc;
      ctx.save();
      ctx.translate(ex, ey); ctx.rotate(ang);
      ctx.globalAlpha = 0.55 + 0.35 * Math.sin(G.t * 8);
      ctx.fillStyle = o.kind === 'boss' ? '#ff5050' : '#ffb04a';
      ctx.beginPath(); ctx.moveTo(10 * UI, 0); ctx.lineTo(-7 * UI, -7 * UI); ctx.lineTo(-7 * UI, 7 * UI); ctx.closePath(); ctx.fill();
      ctx.restore();
    }
    ctx.globalAlpha = 1;

    // 照準
    if (G.state === 'play' && mouse.inside) drawReticle();
  }

  function drawReticle() {
    var x = mouse.x, y = mouse.y, locked = !!target;
    var col = locked ? (target.type ? '120,255,160' : '255,90,90') : '140,230,255';
    var r = (locked ? 15 : 18) * UI;
    // 衛星からの照準線
    if (R3.project(sat.x, sat.y, sat.z)) {
      var sx = R3.P.x, sy = R3.P.y;
      ctx.strokeStyle = 'rgba(' + col + ',0.22)';
      ctx.setLineDash([3, 6]);
      ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(sx, sy); ctx.lineTo(x, y); ctx.stroke();
      ctx.setLineDash([]);
    }
    ctx.strokeStyle = 'rgba(' + col + ',0.95)';
    ctx.lineWidth = 1.8 * UI;
    ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.stroke();
    ctx.beginPath();
    var g = 5 * UI, l = 9 * UI;
    ctx.moveTo(x - r - l, y); ctx.lineTo(x - r + g, y);
    ctx.moveTo(x + r + l, y); ctx.lineTo(x + r - g, y);
    ctx.moveTo(x, y - r - l); ctx.lineTo(x, y - r + g);
    ctx.moveTo(x, y + r + l); ctx.lineTo(x, y + r - g);
    ctx.stroke();
    if (locked && R3.project(target.x, target.y, target.z)) {
      var tr = Math.max(18 * UI, (target.r || 10) * R3.P.s * 1.3 + 8 * UI);
      var rot = G.t * 2;
      ctx.strokeStyle = 'rgba(' + col + ',0.95)';
      ctx.lineWidth = 2 * UI;
      for (var i = 0; i < 4; i++) {
        var a0 = rot + i * PI / 2;
        ctx.beginPath(); ctx.arc(R3.P.x, R3.P.y, tr, a0 - 0.28, a0 + 0.28); ctx.stroke();
      }
      if (target.hp != null && target.maxhp > 1) {
        var bw = 46 * UI;
        ctx.fillStyle = 'rgba(0,0,0,0.6)'; ctx.fillRect(R3.P.x - bw / 2, R3.P.y + tr + 6, bw, 5 * UI);
        ctx.fillStyle = 'rgb(' + col + ')'; ctx.fillRect(R3.P.x - bw / 2, R3.P.y + tr + 6, bw * clamp(target.hp / target.maxhp, 0, 1), 5 * UI);
      }
    }
  }

  function drawHud() {
    var pad = 16 * UI;
    // スコア
    textShadow('SCORE', pad, pad + 10 * UI, 12, '#8fb4ff', 'left', true);
    textShadow(G.score.toLocaleString('ja-JP'), pad, pad + 38 * UI, 30, '#fff', 'left', true);
    textShadow('HI ' + G.hi.toLocaleString('ja-JP') + (G.newRecord && G.score >= G.hi && G.score > 0 ? '  NEW!' : ''), pad, pad + 58 * UI, 13, G.newRecord ? '#ffd76b' : '#9fb4de', 'left', false);

    // ウェーブ
    var cx = W / 2;
    var narrow = W < 760;
    var wy = narrow ? 52 * UI : 0; // 狭い画面では右上のボタンを避けて下げる
    textShadow('WAVE ' + G.wave, cx, pad + 20 * UI + wy, 22, '#cfe4ff', 'center', true);
    var left = G.enemies.length + G.queue.length;
    textShadow(G.waveActive ? '残りの敵: ' + left : '次のウェーブへ…', cx, pad + 40 * UI + wy, 12, '#9fb4de', 'center');

    // ボス HP
    if (G.boss) {
      var bw = Math.min(W * 0.5, 520 * UI), bx = cx - bw / 2, by = pad + 66 * UI + wy;
      textShadow(G.boss.name, cx, by - 2, 13, '#ff9a9a', 'center', true);
      bar(bx, by + 6 * UI, bw, 12 * UI, G.boss.hp / G.boss.maxhp, '#ff4a4a', '#ffb04a', null);
    }

    // 惑星の耐久・シールド
    var bw2 = Math.min(280 * UI, W * 0.34), bh = 14 * UI;
    var bx2 = pad, by2 = H - pad - bh * 2 - 22 * UI;
    var flashRed = G.hpFlash > 0.1 && Math.floor(G.t * 20) % 2 === 0;
    bar(bx2, by2, bw2, bh, G.shield / 100, '#2f8cff', '#7fe0ff', 'シールド ' + Math.ceil(G.shield));
    bar(bx2, by2 + bh + 12 * UI, bw2, bh, G.hp / 100, G.hp < 35 ? '#ff3030' : '#35c35a', flashRed ? '#fff' : (G.hp < 35 ? '#ff8a50' : '#9ff58a'), '惑星耐久 ' + Math.ceil(G.hp));

    // コンボ
    if (G.combo > 1) {
      var cxp = pad, cyp = by2 - 50 * UI;
      textShadow('COMBO ' + G.combo, cxp, cyp, 22 + Math.min(8, G.combo / 5), '#ffd76b', 'left', true);
      textShadow('スコア倍率 ×' + comboMult().toFixed(1), cxp, cyp + 18 * UI, 12, '#ffe9a8', 'left', false);
      ctx.fillStyle = 'rgba(255,215,107,0.8)';
      ctx.fillRect(cxp, cyp + 24 * UI, 120 * UI * clamp(G.comboTimer / 3.2, 0, 1), 3 * UI);
    }

    // 衛星の軌道表示
    var rx = W - pad, ry = H - pad;
    var ringLabel = rings[sat.ring].name;
    textShadow('軌道 ' + (sat.ring + 1) + ' / 3  (' + ringLabel + ')', rx, ry, 13, 'rgb(' + rings[sat.ring].col + ')', 'right', true);
    ry -= 20 * UI;
    // バフ
    var bk, info;
    for (bk in G.buffs) {
      if (G.buffs[bk] <= 0) continue;
      info = BUFF_INFO[bk];
      var frac = G.buffs[bk] / info.dur;
      textShadow(info.name, rx - 92 * UI, ry, 13, 'rgb(' + info.col + ')', 'right', true);
      ctx.fillStyle = 'rgba(8,14,30,0.7)'; ctx.fillRect(rx - 88 * UI, ry - 10 * UI, 88 * UI, 8 * UI);
      ctx.fillStyle = 'rgb(' + info.col + ')'; ctx.fillRect(rx - 88 * UI, ry - 10 * UI, 88 * UI * clamp(frac, 0, 1), 8 * UI);
      ry -= 20 * UI;
    }

    // 操作ヒント（最初の数秒）
    if (G.hintT < 14 && G.state === 'play' && !narrow) {
      ctx.globalAlpha = clamp((14 - G.hintT) / 3, 0, 1) * 0.9;
      textShadow('マウスで照準・クリックで射撃　A/D で衛星を移動　1〜3 で軌道切替　右ドラッグで視点回転', cx, H - pad - 4 * UI, 13, '#cfe4ff', 'center');
      ctx.globalAlpha = 1;
    }

    // バナー
    if (G.banner) {
      var b = G.banner, k = b.t / b.dur;
      var a = k < 0.12 ? k / 0.12 : (k > 0.75 ? (1 - k) / 0.25 : 1);
      ctx.globalAlpha = clamp(a, 0, 1);
      var sc = 1 + (1 - clamp(k / 0.12, 0, 1)) * 0.4;
      ctx.save();
      ctx.translate(cx, H * 0.3);
      ctx.scale(sc, sc);
      textShadow(b.text, 0, 0, 54, 'rgb(' + b.col + ')', 'center', true, 'middle');
      if (b.sub) textShadow(b.sub, 0, 40 * UI, 18, '#e8ecf3', 'center', false, 'middle');
      ctx.restore();
      ctx.globalAlpha = 1;
    }
  }

  function drawOverlayFx() {
    // 画面端の被弾ビネット
    if (G.hpFlash > 0.02) {
      var g = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.35, W / 2, H / 2, Math.max(W, H) * 0.75);
      g.addColorStop(0, 'rgba(255,30,20,0)');
      g.addColorStop(1, 'rgba(255,30,20,' + (G.hpFlash * 0.5) + ')');
      ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    }
    if (G.hp < 30 && G.state === 'play') {
      var pulse = 0.12 + 0.1 * Math.sin(G.t * 5);
      var g3 = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.4, W / 2, H / 2, Math.max(W, H) * 0.8);
      g3.addColorStop(0, 'rgba(255,0,0,0)'); g3.addColorStop(1, 'rgba(255,0,0,' + pulse + ')');
      ctx.fillStyle = g3; ctx.fillRect(0, 0, W, H);
    }
    if (G.white > 0.02) {
      ctx.fillStyle = 'rgba(255,255,255,' + clamp(G.white * 0.6, 0, 0.8) + ')';
      ctx.fillRect(0, 0, W, H);
    }
  }

  /* ===================== 入力 ===================== */
  function startGame() {
    SFX.init(); SFX.resume();
    resetGame();
    G.state = 'play';
    show(el.title, false); show(el.over, false); show(el.pause, false);
    refreshMuteLabel();
    SFX.click();
    el.btnPause.textContent = 'ポーズ';
  }
  function toTitle() {
    SFX.init(); SFX.click();
    resetGame();
    G.state = 'title';
    document.getElementById('title-hi').textContent = 'ハイスコア: ' + G.hi.toLocaleString('ja-JP') + (G.bestWave ? '　最高ウェーブ: ' + G.bestWave : '');
    show(el.title, true); show(el.over, false); show(el.pause, false);
  }
  function setPaused(p) {
    if (p && G.state === 'play') {
      G.state = 'pause';
      show(el.pause, true);
      mouse.down = false;
      SFX.pause();
      el.btnPause.textContent = '再開';
      document.getElementById('btn-resume').focus();
    } else if (!p && G.state === 'pause') {
      G.state = 'play';
      show(el.pause, false);
      SFX.pause();
      el.btnPause.textContent = 'ポーズ';
    }
  }
  function togglePause() { setPaused(G.state === 'play'); }
  function toggleMute() { SFX.init(); SFX.toggleMute(); refreshMuteLabel(); if (!SFX.isMuted()) SFX.click(); }
  function cycleRing(dir) {
    setRing((sat.ring + dir + rings.length) % rings.length);
  }
  function setRing(idx) {
    if (idx === sat.ring || G.state !== 'play') return;
    var rg = rings[idx];
    // 現在位置に最も近い角度を選ぶ
    var u = sat.x * rg.ux + sat.y * rg.uy + sat.z * rg.uz;
    var v = sat.x * rg.vx + sat.y * rg.vy + sat.z * rg.vz;
    sat.ang = Math.atan2(v, u);
    sat.ring = idx;
    SFX.click();
  }

  document.getElementById('btn-start').addEventListener('click', startGame);
  document.getElementById('btn-resume').addEventListener('click', function () { setPaused(false); });
  document.getElementById('btn-quit').addEventListener('click', toTitle);
  document.getElementById('btn-retry').addEventListener('click', startGame);
  document.getElementById('btn-title').addEventListener('click', toTitle);
  el.btnMute.addEventListener('click', function (e) { toggleMute(); e.currentTarget.blur(); });
  el.btnPause.addEventListener('click', function (e) { if (G.state === 'play' || G.state === 'pause') togglePause(); e.currentTarget.blur(); });
  document.getElementById('btn-cam').addEventListener('click', function (e) { R3.resetCamera(); e.currentTarget.blur(); });

  canvas.addEventListener('mousedown', function (e) {
    SFX.init(); SFX.resume();
    mouse.x = e.clientX; mouse.y = e.clientY;
    if (e.button === 0) mouse.down = true;
    else { mouse.rot = true; mouse.lx = e.clientX; mouse.ly = e.clientY; }
    e.preventDefault();
  });
  window.addEventListener('mouseup', function (e) {
    if (e.button === 0) mouse.down = false; else mouse.rot = false;
  });
  window.addEventListener('mousemove', function (e) {
    mouse.x = e.clientX; mouse.y = e.clientY; mouse.inside = true;
    if (mouse.rot) {
      R3.rotateCamera(-(e.clientX - mouse.lx) * 0.006, (e.clientY - mouse.ly) * 0.006);
      mouse.lx = e.clientX; mouse.ly = e.clientY;
    }
  });
  canvas.addEventListener('mouseleave', function () { mouse.inside = false; });
  canvas.addEventListener('mouseenter', function () { mouse.inside = true; });
  canvas.addEventListener('contextmenu', function (e) { e.preventDefault(); });
  canvas.addEventListener('wheel', function (e) {
    e.preventDefault();
    R3.zoomCamera(e.deltaY > 0 ? 1.08 : 1 / 1.08);
  }, { passive: false });

  // タッチ（簡易対応: 触れた位置へ照準して射撃）
  canvas.addEventListener('touchstart', function (e) {
    SFX.init(); SFX.resume();
    var t = e.touches[0];
    mouse.x = t.clientX; mouse.y = t.clientY; mouse.down = true; mouse.inside = true;
    e.preventDefault();
  }, { passive: false });
  canvas.addEventListener('touchmove', function (e) {
    var t = e.touches[0];
    mouse.x = t.clientX; mouse.y = t.clientY;
    e.preventDefault();
  }, { passive: false });
  canvas.addEventListener('touchend', function () { mouse.down = false; });
  canvas.addEventListener('touchcancel', function () { mouse.down = false; });

  window.addEventListener('keydown', function (e) {
    var k = e.key;
    keys[k] = true;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (G.state === 'title') {
      if (k === 'Enter') { startGame(); e.preventDefault(); }
      else if (k === 'm' || k === 'M') toggleMute();
      return;
    }
    if (G.state === 'over') {
      if (k === 'r' || k === 'R' || k === 'Enter') { startGame(); e.preventDefault(); }
      else if (k === 'm' || k === 'M') toggleMute();
      return;
    }
    if (k === 'p' || k === 'P' || k === 'Escape') { togglePause(); e.preventDefault(); return; }
    if (k === 'm' || k === 'M') { toggleMute(); return; }
    if (k === 'c' || k === 'C') R3.resetCamera();
    if (G.state === 'pause') { if (k === 'Enter') setPaused(false); return; }
    if (k === ' ' || k.indexOf('Arrow') === 0) e.preventDefault();
    if (k === '1') setRing(0);
    else if (k === '2') setRing(1);
    else if (k === '3') setRing(2);
    else if (k === 'q' || k === 'Q') cycleRing(-1);
    else if (k === 'e' || k === 'E') cycleRing(1);
    else if (k === '+' || k === '=') R3.zoomCamera(1 / 1.15);
    else if (k === '-' || k === '_') R3.zoomCamera(1.15);
  });
  window.addEventListener('keyup', function (e) { keys[e.key] = false; });
  window.addEventListener('blur', function () {
    keys = {}; mouse.down = false; mouse.rot = false;
    if (G.state === 'play') setPaused(true);
  });
  document.addEventListener('visibilitychange', function () { if (document.hidden && G.state === 'play') setPaused(true); });

  function updateCameraKeys(dt) {
    var yaw = 0, pitch = 0;
    if (keys.ArrowLeft) yaw -= 1;
    if (keys.ArrowRight) yaw += 1;
    if (keys.ArrowUp) pitch += 1;
    if (keys.ArrowDown) pitch -= 1;
    if (yaw || pitch) R3.rotateCamera(yaw * 1.9 * dt, pitch * 1.4 * dt);
  }

  /* ===================== メインループ ===================== */
  var last = 0;
  function frame(now) {
    var dt = Math.min(0.05, (now - last) / 1000 || 0.016);
    last = now;
    if (G.state === 'title') {
      R3.rotateCamera(dt * 0.12, 0);
      G.t += dt; G.spin += dt * 0.07; G.cloud += dt * 0.095;
    } else if (G.state !== 'pause') {
      updateCameraKeys(dt);
      update(dt);
    } else {
      updateCameraKeys(dt);
    }
    R3.updateCamera(dt);
    render();
    requestAnimationFrame(frame);
  }

  /* ===================== 起動 ===================== */
  buildMeshes();
  initSprites();
  resize();
  refreshMuteLabel();
  document.getElementById('title-hi').textContent = 'ハイスコア: ' + G.hi.toLocaleString('ja-JP') + (G.bestWave ? '　最高ウェーブ: ' + G.bestWave : '');
  requestAnimationFrame(function (t) { last = t; requestAnimationFrame(frame); });

  // 動作確認用（デバッグ）。ゲーム進行には使わない
  window.__orbital = { G: G, sat: sat, mouse: mouse, spawnMeteor: spawnMeteor, spawnDiver: spawnDiver, spawnOrbiter: spawnOrbiter, spawnSniper: spawnSniper, spawnBoss: spawnBoss, dropItem: dropItem, startGame: startGame, applyDamage: applyDamage };
})();
