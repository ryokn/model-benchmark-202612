/* 軌道防衛アイギス — ゲーム本体
 * 状態管理・入力・ウェーブ進行・敵 AI・当たり判定・演出・HUD を担当する。 */
(() => {
  'use strict';

  /* ================= 保存（localStorage キーは担当ディレクトリ名で始める） ================= */
  const PREFIX = 'opus-5-5:';
  const store = {
    get(k, d) {
      try { const v = localStorage.getItem(PREFIX + k); return v === null ? d : JSON.parse(v); } catch (e) { return d; }
    },
    set(k, v) {
      try { localStorage.setItem(PREFIX + k, JSON.stringify(v)); } catch (e) { /* 保存不可の環境では無視 */ }
    },
  };

  const $ = (id) => document.getElementById(id);

  /* ================= 定数 ================= */
  const PLANET_R = 3, SHIELD_R = 4.1, RING_R = 6.5, SPAWN_D = 46, BULLET_SPEED = 60;
  const FOV = (55 * Math.PI) / 180;
  const SUN = V.norm([0.8, 0.35, 0.5]);
  const POWERS = {
    rapid: { name: '連射', color: [1, 0.85, 0.2], css: '#ffd84a', dur: 12, w: 25 },
    spread: { name: '拡散弾', color: [0.35, 0.78, 1], css: '#58c8ff', dur: 12, w: 25 },
    repair: { name: '修復', color: [0.36, 1, 0.52], css: '#5dff85', w: 20 },
    drone: { name: '自動迎撃', color: [1, 0.47, 0.9], css: '#ff77e6', dur: 15, w: 15 },
    nova: { name: 'ノヴァ', color: [1, 1, 1], css: '#ffffff', w: 15 },
  };
  const ETYPE = {
    meteor: { hp: 2, r: 0.75, score: 100, dmg: 12, color: [0.62, 0.52, 0.44], drop: 0.07 },
    big: { hp: 7, r: 1.45, score: 250, dmg: 24, color: [0.56, 0.46, 0.4], drop: 0.25 },
    small: { hp: 1, r: 0.45, score: 50, dmg: 6, color: [0.72, 0.6, 0.5], drop: 0.03 },
    spiral: { hp: 3, r: 0.85, score: 150, dmg: 14, color: [0.66, 0.36, 1.0], drop: 0.12 },
    dasher: { hp: 2, r: 0.8, score: 200, dmg: 18, color: [1, 0.58, 0.2], drop: 0.12 },
    gunner: { hp: 5, r: 1.0, score: 300, dmg: 10, color: [1, 0.3, 0.38], drop: 0.3 },
    boss: { hp: 70, r: 2.3, score: 5000, dmg: 0, color: [0.5, 0.22, 0.48], drop: 0 },
  };
  const toCss = (c) => `rgb(${(c[0] * 255) | 0},${(c[1] * 255) | 0},${(c[2] * 255) | 0})`;

  /* ================= 初期化 ================= */
  const glCanvas = $('gl'), hudCanvas = $('hud2d'), hctx = hudCanvas.getContext('2d');
  let R;
  try {
    R = new Renderer(glCanvas);
  } catch (err) {
    const d = document.createElement('div');
    d.id = 'err';
    d.textContent = 'WebGL を利用できないため起動できません（' + err.message + '）。WebGL 対応ブラウザで開いてください。';
    document.body.appendChild(d);
    $('title').classList.add('hidden');
    return;
  }
  const audio = new Sfx(store);

  const MESH = {
    planet: R.mesh(Geo.sphere(80, 56)),
    sphere: R.mesh(Geo.sphere(40, 24)),
    rocks: [1, 2, 3, 4, 5].map((s) => R.mesh(Geo.rock(s))),
    saucer: R.mesh(Geo.saucer()),
    dart: R.mesh(Geo.dart()),
    gunship: R.mesh(Geo.gunship()),
    bossHull: R.mesh(Geo.bossHull()),
    satBody: R.mesh(Geo.satBody()),
    satPanel: R.mesh(Geo.satPanel()),
    octa: R.mesh(Geo.octa(0.5)),
    band: R.mesh(Geo.annulus(RING_R - 0.32, RING_R + 0.32, 160)),
  };

  // 星空と星雲（静的ポイント）
  const STARS = (() => {
    const a = [];
    for (let i = 0; i < 2000; i++) {
      const d = randDir(), t = Math.random();
      const c = t < 0.2 ? [1, 0.85, 0.7] : t < 0.4 ? [0.7, 0.8, 1] : [1, 1, 1];
      a.push(d[0] * 320, d[1] * 320, d[2] * 320, c[0], c[1], c[2], rand(0.35, 1), rand(0.45, 1.1) * (Math.random() < 0.04 ? 2.2 : 1));
    }
    for (let i = 0; i < 60; i++) {
      const d = V.norm(V.add(randDir(), [0.6, 0.2, -0.4]));
      const c = Math.random() < 0.5 ? [0.45, 0.25, 0.8] : [0.15, 0.4, 0.8];
      a.push(d[0] * 330, d[1] * 330, d[2] * 330, c[0], c[1], c[2], rand(0.05, 0.12), rand(40, 110));
    }
    return R.pointBuffer(a);
  })();

  /* ================= カメラ ================= */
  const cam = { yaw: 0.7, pitch: 0.32, dist: 28, tyaw: 0.7, tpitch: 0.32, tdist: 28, pos: [0, 0, 26], fwd: [0, 0, -1], right: [1, 0, 0], up: [0, 1, 0] };
  let W = 1, H = 1, DPR = 1, VP = M4.persp(1, 1, 1, 2), pxScale = 1;

  function resize() {
    DPR = Math.min(window.devicePixelRatio || 1, 2);
    W = Math.max(1, window.innerWidth);
    H = Math.max(1, window.innerHeight);
    R.resize(Math.round(W * DPR), Math.round(H * DPR));
    hudCanvas.width = Math.round(W * DPR);
    hudCanvas.height = Math.round(H * DPR);
    hctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  }
  window.addEventListener('resize', resize);
  resize();

  function updateCamera(dt) {
    const k = 1 - Math.exp(-dt * 10);
    cam.tpitch = clamp(cam.tpitch, -1.35, 1.35);
    cam.tdist = clamp(cam.tdist, 10, 60);
    cam.yaw += (cam.tyaw - cam.yaw) * k;
    cam.pitch += (cam.tpitch - cam.pitch) * k;
    cam.dist += (cam.tdist - cam.dist) * k;
    const cp = Math.cos(cam.pitch);
    let pos = [cam.dist * cp * Math.sin(cam.yaw), cam.dist * Math.sin(cam.pitch), cam.dist * cp * Math.cos(cam.yaw)];
    let target = [0, 0, 0];
    if (G.shake > 0) {
      const s = G.shake * 0.3, j = [rand(-s, s), rand(-s, s), rand(-s, s)];
      pos = V.add(pos, j);
      target = V.add(target, V.mul(j, 0.5));
    }
    cam.pos = pos;
    cam.fwd = V.norm(V.sub(target, pos));
    cam.right = V.norm(V.cross(cam.fwd, [0, 1, 0]));
    cam.up = V.cross(cam.right, cam.fwd);
    VP = M4.mul(M4.persp(FOV, W / H, 0.1, 800), M4.lookAt(pos, target, [0, 1, 0]));
    R.VP = VP;
    R.cam = pos;
    pxScale = H / (2 * Math.tan(FOV / 2));
    R.pointScale = pxScale * DPR;
  }

  function project(p) {
    const c = M4.xform(VP, p);
    const w = c[3], iw = 1 / (Math.abs(w) < 1e-5 ? 1e-5 : w);
    return { x: (c[0] * iw * 0.5 + 0.5) * W, y: (0.5 - c[1] * iw * 0.5) * H, w, behind: w <= 0.05 };
  }

  function screenRay(mx, my) {
    const t = Math.tan(FOV / 2), nx = (mx / W) * 2 - 1, ny = 1 - (my / H) * 2;
    return V.norm(V.add(cam.fwd, V.add(V.mul(cam.right, nx * t * (W / H)), V.mul(cam.up, ny * t))));
  }

  /* ================= パーティクル（型付き配列プール） ================= */
  const PMAX = 7000;
  const P = { n: 0 };
  const PF = ['x', 'y', 'z', 'vx', 'vy', 'vz', 'life', 'max', 'size', 'r', 'g', 'b', 'drag', 'grow'];
  for (const f of PF) P[f] = new Float32Array(PMAX);
  const PA = PF.map((f) => P[f]);

  function emit(p, v, life, size, c, drag, grow) {
    if (P.n >= PMAX) return;
    const i = P.n++;
    P.x[i] = p[0]; P.y[i] = p[1]; P.z[i] = p[2];
    P.vx[i] = v[0]; P.vy[i] = v[1]; P.vz[i] = v[2];
    P.life[i] = P.max[i] = life; P.size[i] = size;
    P.r[i] = c[0]; P.g[i] = c[1]; P.b[i] = c[2];
    P.drag[i] = drag || 0; P.grow[i] = grow || 0;
  }
  function updParticles(dt) {
    for (let i = 0; i < P.n;) {
      P.life[i] -= dt;
      if (P.life[i] <= 0) {
        const l = --P.n;
        for (const a of PA) a[i] = a[l];
        continue;
      }
      const d = Math.max(0, 1 - P.drag[i] * dt);
      P.vx[i] *= d; P.vy[i] *= d; P.vz[i] *= d;
      P.x[i] += P.vx[i] * dt; P.y[i] += P.vy[i] * dt; P.z[i] += P.vz[i] * dt;
      P.size[i] = Math.max(0.01, P.size[i] + P.grow[i] * dt);
      i++;
    }
  }
  function pushPoint(x, y, z, r, g, b, a, s) {
    if (R.pCount >= R.MAXP) return;
    const d = R.pData, o = R.pCount++ * 8;
    d[o] = x; d[o + 1] = y; d[o + 2] = z; d[o + 3] = r; d[o + 4] = g; d[o + 5] = b; d[o + 6] = a; d[o + 7] = s;
  }
  function drawParticles() {
    for (let i = 0; i < P.n; i++) {
      const t = P.life[i] / P.max[i];
      const s = P.grow[i] ? P.size[i] : P.size[i] * (0.35 + 0.65 * t);
      pushPoint(P.x[i], P.y[i], P.z[i], P.r[i], P.g[i], P.b[i], Math.min(1, t * 1.6), s);
    }
  }

  function explosion(p, col, s) {
    emit(p, [0, 0, 0], 0.25, 5 * s, [1, 0.92, 0.75], 0, 0);
    const n = Math.round(16 * s + 8);
    for (let i = 0; i < n; i++) {
      const c = V.lerp(col, [1, 0.6, 0.2], rand(0.2, 0.8));
      emit(p, V.mul(randDir(), rand(0.5, 4.5) * s), rand(0.4, 1.0), rand(0.5, 1.2) * s, c, 2.2);
    }
    for (let i = 0; i < n; i++) emit(p, V.mul(randDir(), rand(6, 15) * Math.sqrt(s)), rand(0.25, 0.6), rand(0.12, 0.24), [1, 0.9, 0.6], 2.4);
    const nr = randDir(), u = perpOf(nr), w = V.cross(nr, u);
    const rc = V.lerp(col, [1, 1, 1], 0.5);
    for (let i = 0; i < 30; i++) {
      const a = (i / 30) * Math.PI * 2;
      emit(p, V.mul(V.add(V.mul(u, Math.cos(a)), V.mul(w, Math.sin(a))), 7 * s), 0.45, 0.35 * Math.sqrt(s), rc, 3);
    }
    for (let i = 0; i < n * 0.5; i++) emit(p, V.mul(randDir(), rand(1, 3) * s), rand(1, 2.2), rand(0.12, 0.28) * s, [0.7, 0.32, 0.1], 0.6);
  }
  function sparks(p, dir, col, n) {
    for (let i = 0; i < n; i++) emit(p, V.mul(V.norm(V.add(dir, V.mul(randDir(), 0.8))), rand(4, 11)), rand(0.15, 0.35), rand(0.1, 0.2), col, 3);
  }

  /* ================= ゲーム状態 ================= */
  const G = { state: 'title', time: 0, shake: 0 };
  let best = store.get('highscore', { score: 0, wave: 0 });
  if (!best || typeof best.score !== 'number') best = { score: 0, wave: 0 };

  function resetGame() {
    Object.assign(G, {
      score: 0, wave: 0, kills: 0, waveState: 'intro', waveTimer: 0, queue: [], spawnTimer: 0,
      enemies: [], bullets: [], bolts: [], powerups: [], events: [],
      shield: 100, maxShield: 100, hp: 100, maxHp: 100, shieldDelay: 0,
      combo: 0, comboTimer: 0, maxCombo: 0, fireCd: 0, rapidT: 0, spreadT: 0, droneT: 0,
      nova: 1, novaOn: false, novaR: 0, novaHit: null,
      ringAngle: 0, ringTilt: 0.22, satCount: 3, sats: [], shake: 0,
      hitDir: [0, 1, 0], hitT: 0, boss: null, lock: null, aim: [0, 0, -30], aimSat: null,
      dyingT: 0, waveDamage: false, planetFlash: 0, dmgFlash: 0,
    });
    P.n = 0;
  }
  resetGame();

  /* ================= 入力 ================= */
  const keys = {};
  const mouse = { x: 0, y: 0, down: false, drag: false, lx: 0, ly: 0 };
  mouse.x = W / 2; mouse.y = H / 2;

  window.addEventListener('keydown', (e) => {
    if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
    if (e.repeat) { keys[e.code] = true; return; }
    keys[e.code] = true;
    audio.unlock();
    switch (e.code) {
      case 'KeyP': case 'Escape':
        if (G.state === 'playing') setPause(true); else if (G.state === 'paused') setPause(false);
        break;
      case 'KeyM': toggleMute(); break;
      case 'Space': triggerNova(); break;
      case 'Enter': case 'NumpadEnter':
        if (G.state === 'title' || G.state === 'over') startGame();
        else if (G.state === 'paused') setPause(false);
        break;
      case 'KeyR': if (G.state === 'over' || G.state === 'paused') startGame(); break;
    }
  });
  window.addEventListener('keyup', (e) => { keys[e.code] = false; });

  glCanvas.addEventListener('pointerdown', (e) => {
    audio.unlock();
    mouse.x = e.clientX; mouse.y = e.clientY;
    try { glCanvas.setPointerCapture(e.pointerId); } catch (err) { /* 非対応環境 */ }
    if (e.pointerType === 'touch') { mouse.down = true; return; }
    if (e.button === 2 || e.button === 1 || (e.button === 0 && e.shiftKey)) {
      mouse.drag = true; mouse.lx = e.clientX; mouse.ly = e.clientY;
    } else if (e.button === 0) mouse.down = true;
  });
  glCanvas.addEventListener('pointermove', (e) => {
    mouse.x = e.clientX; mouse.y = e.clientY;
    if (mouse.drag) {
      cam.tyaw -= (e.clientX - mouse.lx) * 0.006;
      cam.tpitch += (e.clientY - mouse.ly) * 0.005;
      mouse.lx = e.clientX; mouse.ly = e.clientY;
    }
  });
  const pointerEnd = () => { mouse.down = false; mouse.drag = false; };
  glCanvas.addEventListener('pointerup', pointerEnd);
  glCanvas.addEventListener('pointercancel', pointerEnd);
  glCanvas.addEventListener('contextmenu', (e) => e.preventDefault());
  glCanvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    cam.tdist = clamp(cam.tdist * Math.exp(e.deltaY * 0.0012), 10, 60);
  }, { passive: false });

  window.addEventListener('blur', () => {
    for (const k in keys) keys[k] = false;
    pointerEnd();
    if (G.state === 'playing') setPause(true);
  });
  document.addEventListener('visibilitychange', () => { if (document.hidden && G.state === 'playing') setPause(true); });

  function cameraKeys(dt) {
    if (keys.ArrowLeft) cam.tyaw += 1.6 * dt;
    if (keys.ArrowRight) cam.tyaw -= 1.6 * dt;
    if (keys.ArrowUp) cam.tpitch += 1.1 * dt;
    if (keys.ArrowDown) cam.tpitch -= 1.1 * dt;
    if (keys.KeyZ) cam.tdist *= Math.exp(-1.2 * dt);
    if (keys.KeyX) cam.tdist *= Math.exp(1.2 * dt);
  }

  /* ================= UI 操作 ================= */
  $('btnStart').addEventListener('click', () => startGame());
  $('btnResume').addEventListener('click', () => setPause(false));
  $('btnRetry1').addEventListener('click', () => startGame());
  $('btnRetry2').addEventListener('click', () => startGame());
  $('btnTitle1').addEventListener('click', () => toTitle());
  $('btnTitle2').addEventListener('click', () => toTitle());
  $('btnPause').addEventListener('click', () => { if (G.state === 'playing') setPause(true); else if (G.state === 'paused') setPause(false); });
  $('btnMute').addEventListener('click', () => { audio.unlock(); toggleMute(); });

  function toggleMute() { audio.setMuted(!audio.muted); }

  function showOnly(id) {
    for (const o of ['title', 'pause', 'over']) $(o).classList.toggle('hidden', o !== id);
    $('hud').classList.toggle('hidden', id === 'title');
    document.body.classList.toggle('playing', id === null);
  }

  function startGame() {
    audio.unlock();
    audio.click();
    resetGame();
    G.state = 'playing';
    showOnly(null);
    startWave(1);
  }
  function toTitle() {
    resetGame();
    G.state = 'title';
    showOnly('title');
    refreshTitle();
  }
  function refreshTitle() {
    $('titleHi').textContent = best.score.toLocaleString('ja-JP');
    $('titleWave').textContent = best.wave;
  }
  function setPause(on) {
    if (on && G.state === 'playing') {
      G.state = 'paused';
      pointerEnd();
      showOnly('pause');
    } else if (!on && G.state === 'paused') {
      G.state = 'playing';
      showOnly(null);
    }
    $('btnPause').textContent = G.state === 'paused' ? '再開' : 'ポーズ';
  }

  function banner(main, sub, warn) {
    const b = $('banner');
    $('bannerMain').textContent = main;
    $('bannerSub').textContent = sub || '';
    b.classList.toggle('warn', !!warn);
    b.classList.remove('show');
    void b.offsetWidth; // アニメーションを再スタート
    b.classList.add('show');
  }

  const flBox = $('floaters');
  function floater(pos, text, css, big) {
    const s = project(pos);
    if (s.behind || s.x < -50 || s.x > W + 50 || s.y < -50 || s.y > H + 50) return;
    if (flBox.childElementCount > 40) flBox.firstChild.remove();
    const d = document.createElement('div');
    d.className = 'fl';
    d.textContent = text;
    d.style.left = s.x + 'px';
    d.style.top = s.y + 'px';
    d.style.color = css;
    if (big) d.style.fontSize = '24px';
    d.addEventListener('animationend', () => d.remove());
    flBox.appendChild(d);
  }

  /* ================= ウェーブ進行 ================= */
  const WAVE_HINT = {
    1: '隕石群が接近中 ── 撃ち落とせ',
    2: '新たな敵: 旋回機・大型隕石（分裂する）',
    3: '新たな敵: 突撃機（溜めている間に撃破せよ）',
    4: '新たな敵: 砲撃機（敵弾も撃ち落とせる）',
  };
  function startWave(n) {
    G.wave = n;
    G.waveState = 'intro';
    G.waveTimer = 2.6;
    G.queue = buildWave(n);
    G.waveDamage = false;
    if (n % 5 === 0) { banner(`ウェーブ ${n}`, '警告: 母艦接近中！', true); audio.bossWarn(); }
    else { banner(`ウェーブ ${n}`, WAVE_HINT[n] || '敵の数と速度が増加している'); audio.wave(); }
  }
  function pickType(n) {
    const w = [['meteor', 5], ['big', n >= 2 ? 1.4 : 0], ['spiral', n >= 2 ? 3 : 0], ['dasher', n >= 3 ? 3 : 0], ['gunner', n >= 4 ? 1.5 + n * 0.06 : 0]];
    let tot = 0;
    for (const x of w) tot += x[1];
    let r = Math.random() * tot;
    for (const x of w) { if ((r -= x[1]) <= 0) return x[0]; }
    return 'meteor';
  }
  function buildWave(n) {
    const q = [];
    if (n % 5 === 0) {
      q.push('boss');
      for (let i = 0; i < 2 + Math.floor(n / 5) * 2; i++) q.push(pickType(n));
      return q;
    }
    const count = 5 + Math.floor(n * 1.8);
    for (let i = 0; i < count; i++) q.push(pickType(n));
    if (n === 2) q[1] = 'big';
    if (n === 3) q[1] = 'dasher';
    if (n === 4) q[1] = 'gunner';
    return q;
  }
  function updWave(dt) {
    if (G.waveState === 'intro') {
      G.waveTimer -= dt;
      if (G.waveTimer <= 0) { G.waveState = 'fight'; G.spawnTimer = 0; }
    } else if (G.waveState === 'fight') {
      G.spawnTimer -= dt;
      if (G.spawnTimer <= 0 && G.queue.length) {
        spawnEnemy(G.queue.shift());
        const base = G.boss ? 4.0 : Math.max(0.45, 2.0 - G.wave * 0.12);
        G.spawnTimer = base * rand(0.6, 1.3);
      }
      if (!G.queue.length && !G.enemies.length) waveClear();
    } else if (G.waveState === 'clear') {
      G.waveTimer -= dt;
      if (G.waveTimer <= 0) startWave(G.wave + 1);
    }
  }
  function waveClear() {
    G.waveState = 'clear';
    G.waveTimer = 3.2;
    const perfect = !G.waveDamage;
    const bonus = 300 * G.wave + (perfect ? 500 * G.wave : 0);
    G.score += bonus;
    G.shield = Math.min(G.maxShield, G.shield + 25);
    for (const b of G.bolts) { b.dead = true; sparks(b.pos, [0, 0, 0], b.col, 4); }
    G.bolts = [];
    banner(`ウェーブ ${G.wave} クリア`, (perfect ? 'ノーダメージ！ ' : '') + `ボーナス +${bonus.toLocaleString('ja-JP')}`);
    audio.clear();
  }

  /* ================= 敵 ================= */
  function spawnEnemy(type, pos, opts) {
    const d = ETYPE[type], sp = 1 + (G.wave - 1) * 0.05;
    if (!pos) {
      const dir = randDir();
      dir[1] *= 0.75;
      pos = V.mul(V.norm(dir), SPAWN_D);
    }
    const e = {
      type, pos: V.copy(pos), prev: V.copy(pos), vel: [0, 0, 0], fwd: V.mul(V.norm(pos), -1),
      hp: d.hp, maxHp: d.hp, r: d.r, score: d.score, dmg: d.dmg, color: d.color, drop: d.drop,
      t: 0, flash: 0, glow: 0, dead: false, scale: 1, sp,
    };
    switch (type) {
      case 'meteor': case 'big': case 'small': {
        e.mesh = MESH.rocks[(Math.random() * 5) | 0];
        e.scale = d.r * 1.05;
        e.spinAxis = randDir(); e.spin = rand(0.6, 2.2); e.rot = 0;
        const speed = (type === 'big' ? 2.2 : type === 'small' ? 4.2 : 3.4) * rand(0.85, 1.2) * sp;
        e.v = (opts && opts.v) || V.mul(V.norm(V.sub(V.mul(randDir(), rand(0, 2.2)), pos)), speed);
        break;
      }
      case 'spiral':
        e.mesh = MESH.saucer; e.scale = 0.85;
        e.rad = V.len(pos); e.theta = Math.atan2(pos[2], pos[0]); e.elev = Math.asin(clamp(pos[1] / e.rad, -1, 1));
        e.ts = rand(5, 7) * sp * (Math.random() < 0.5 ? -1 : 1); e.vr = rand(1.6, 2.1) * sp;
        break;
      case 'dasher':
        e.mesh = MESH.dart; e.scale = 0.75; e.phase = 'approach'; e.spd = 7 * sp; e.stopD = rand(17, 22);
        break;
      case 'gunner':
        e.mesh = MESH.gunship; e.scale = 0.85; e.phase = 'approach'; e.spd = 5 * sp; e.orbitD = rand(12.5, 16);
        e.fireCd = rand(1.5, 3); e.w = rand(0.18, 0.3) * (Math.random() < 0.5 ? -1 : 1);
        break;
      case 'boss': {
        const k = Math.max(1, Math.floor(G.wave / 5));
        e.hp = e.maxHp = 70 + k * 50;
        e.score = 5000 * k;
        e.mesh = MESH.bossHull; e.phase = 'enter'; e.orbitD = 15; e.atkCd = 2.5; e.atkIdx = 0; e.spinA = 0; e.w = 0.16;
        G.boss = e;
        break;
      }
    }
    G.enemies.push(e);
    return e;
  }

  function fireBolt(from, target, speed, dmg, col) {
    const d = V.norm(V.sub(target, from));
    G.bolts.push({ pos: V.madd(from, d, 1.0), vel: V.mul(d, speed), r: 0.4, dmg, col: col || [1, 0.3, 0.4], dead: false, trail: 0 });
    audio.enemyShot();
  }

  function updEnemy(e, dt) {
    e.prev = V.copy(e.pos);
    e.t += dt;
    e.flash -= dt;
    const toC = V.mul(V.norm(e.pos), -1);
    switch (e.type) {
      case 'meteor': case 'big': case 'small':
        e.pos = V.madd(e.pos, e.v, dt);
        e.rot += e.spin * dt;
        break;
      case 'spiral':
        e.rad -= e.vr * dt;
        e.theta += (e.ts / Math.max(e.rad, 4)) * dt;
        e.elev *= Math.pow(0.9, dt);
        e.pos = [e.rad * Math.cos(e.elev) * Math.cos(e.theta), e.rad * Math.sin(e.elev), e.rad * Math.cos(e.elev) * Math.sin(e.theta)];
        break;
      case 'dasher': {
        if (e.phase === 'approach') {
          e.pos = V.madd(e.pos, toC, e.spd * dt);
          e.fwd = toC;
          if (V.len(e.pos) < e.stopD) { e.phase = 'charge'; e.pt = 1.2; audio.charge(); }
        } else if (e.phase === 'charge') {
          e.pt -= dt;
          e.glow = 1 - e.pt / 1.2;
          e.fwd = toC;
          if (Math.random() < 0.5) emit(V.madd(e.pos, randDir(), 1.2), V.mul(randDir(), -1.5), 0.25, 0.25, [1, 0.6, 0.2], 1);
          if (e.pt <= 0) {
            e.phase = 'dash';
            e.dashDir = V.norm(V.sub(V.mul(randDir(), 1.2), e.pos));
            e.fwd = e.dashDir;
          }
        } else {
          e.pos = V.madd(e.pos, e.dashDir, 24 * e.sp * dt);
        }
        break;
      }
      case 'gunner': {
        if (e.phase === 'approach') {
          e.pos = V.madd(e.pos, toC, e.spd * dt);
          if (V.len(e.pos) < e.orbitD) {
            e.phase = 'orbit';
            const n = V.norm(e.pos);
            e.axis = rotateAxis(perpOf(n), n, rand(0, Math.PI * 2));
          }
        } else {
          e.pos = rotateAxis(e.pos, e.axis, e.w * dt);
          e.fireCd -= dt;
          if (e.fireCd <= 0) {
            e.fireCd = rand(2.2, 3.4) / e.sp;
            fireBolt(e.pos, V.mul(randDir(), 1.5), 7 * e.sp, 7);
            emit(V.madd(e.pos, toC, 1), V.mul(toC, 3), 0.2, 1.2, [1, 0.4, 0.4], 4);
          }
        }
        e.fwd = toC;
        break;
      }
      case 'boss': {
        e.spinA += dt * 0.9;
        const enraged = e.hp < e.maxHp / 2;
        if (e.phase === 'enter') {
          e.pos = V.madd(e.pos, toC, 8 * dt);
          if (V.len(e.pos) <= e.orbitD) {
            e.phase = 'fight';
            const n = V.norm(e.pos);
            let ax = V.sub([0, 1, 0], V.mul(n, n[1]));
            e.axis = V.len(ax) < 0.1 ? perpOf(n) : V.norm(ax);
          }
        } else {
          e.pos = rotateAxis(e.pos, e.axis, e.w * dt * (enraged ? 1.7 : 1));
          e.atkCd -= dt;
          if (e.atkCd <= 0) {
            const pat = e.atkIdx++ % 3;
            if (pat === 0) {
              const n = enraged ? 7 : 5, u = perpOf(toC);
              for (let i = 0; i < n; i++) fireBolt(e.pos, V.mul(u, (i - (n - 1) / 2) * 1.3), 8, 6, [1, 0.3, 0.8]);
            } else if (pat === 1) {
              for (let i = 0; i < (enraged ? 3 : 2); i++) {
                spawnEnemy(Math.random() < 0.5 ? 'dasher' : 'meteor', V.add(e.pos, V.mul(randDir(), 3)));
              }
              explosion(e.pos, [1, 0.4, 0.9], 0.8);
            } else {
              const n = enraged ? 14 : 10;
              for (let i = 0; i < n; i++) fireBolt(e.pos, V.mul(randDir(), rand(0, 6)), 6.5, 5, [1, 0.5, 0.95]);
            }
            e.atkCd = enraged ? 1.7 : 2.6;
          }
        }
        break;
      }
    }
    e.vel = V.mul(V.sub(e.pos, e.prev), 1 / dt);
    if (e.type === 'spiral' && V.len(e.vel) > 0.01) e.fwd = V.norm(e.vel);
    // エンジン噴射
    if (e.type === 'spiral' || e.type === 'dasher' || e.type === 'gunner') {
      if (Math.random() < 0.5) {
        const back = V.madd(e.pos, e.fwd, -0.9 * e.scale);
        emit(back, V.add(V.mul(e.fwd, -2), V.mul(randDir(), 0.4)), 0.35, e.phase === 'dash' ? 0.6 : 0.35, V.lerp(e.color, [1, 1, 1], 0.3), 2);
      }
    } else if (e.type !== 'boss' && Math.random() < 0.25) {
      emit(e.pos, V.mul(randDir(), 0.3), 0.6, 0.3 * e.r, [0.55, 0.35, 0.2], 0.5);
    }
    // 惑星への衝突
    if (e.type !== 'boss' && e.type !== 'gunner') {
      const cr = (G.shield > 0 ? SHIELD_R : PLANET_R) + e.r * 0.3;
      if (V.len(e.pos) < cr) {
        e.dead = true;
        explosion(e.pos, e.color, clamp(e.r, 0.6, 1.5));
        audio.explode(e.r);
        planetDamage(e.dmg, V.norm(e.pos));
      }
    }
  }

  function damageEnemy(e, dmg, point, dir) {
    if (e.dead) return;
    e.hp -= dmg;
    e.flash = 0.07;
    sparks(point, V.mul(V.norm(dir), -1), [1, 0.85, 0.6], 5);
    audio.hit();
    if (e.hp <= 0) killEnemy(e);
  }

  function mult() { return 1 + Math.min(Math.floor(G.combo / 5) * 0.5, 4); }

  function addKill(pos, base, css, big) {
    G.kills++;
    G.combo++;
    G.comboTimer = 3;
    G.maxCombo = Math.max(G.maxCombo, G.combo);
    if (G.combo % 5 === 0) audio.combo(G.combo);
    const m = mult(), gain = Math.round(base * m);
    G.score += gain;
    floater(pos, '+' + gain.toLocaleString('ja-JP') + (m > 1 ? ` ×${m.toFixed(1)}` : ''), css, big);
  }

  function killEnemy(e) {
    if (e.dead) return;
    e.dead = true;
    addKill(e.pos, e.score, G.combo >= 4 ? '#ffc46b' : '#ffffff', e.type === 'boss');
    const s = e.type === 'boss' ? 3 : clamp(e.r * 1.1, 0.6, 1.8);
    explosion(e.pos, e.color, s);
    audio.explode(e.r);
    G.shake = Math.min(1.4, G.shake + 0.12 * e.r);
    if (e.type === 'big') {
      for (let i = 0; i < 3; i++) {
        const v = V.add(V.mul(V.norm(e.v), 3.2), V.mul(randDir(), 2.2));
        spawnEnemy('small', V.add(e.pos, V.mul(randDir(), 0.6)), { v });
      }
    }
    if (Math.random() < e.drop) spawnPower(e.pos);
    if (e.type === 'boss') bossDefeated(e);
  }

  function bossDefeated(e) {
    G.boss = null;
    for (let k = 0; k < 9; k++) {
      G.events.push({
        t: k * 0.17, fn: () => {
          explosion(V.add(e.pos, V.mul(randDir(), rand(0, 2.6))), [1, 0.4, 0.85], 1.7);
          audio.explode(2.5);
          G.shake = Math.min(1.8, G.shake + 0.3);
        },
      });
    }
    for (let i = 0; i < 3; i++) spawnPower(V.add(e.pos, V.mul(randDir(), 2.5)));
    if (G.satCount < 6) {
      G.satCount++;
      banner('母艦撃破！', '防衛衛星が 1 基増設された');
    } else banner('母艦撃破！', '');
  }

  /* ================= 惑星ダメージ ================= */
  function planetDamage(amount, dir) {
    if (G.state !== 'playing') return;
    if (G.combo >= 5) floater(V.mul(dir, SHIELD_R + 1), 'コンボ切れ', '#ff8fa0');
    G.combo = 0; G.comboTimer = 0;
    G.waveDamage = true;
    G.shieldDelay = 2.5;
    if (G.shield > 0) {
      const a = Math.min(G.shield, amount);
      G.shield -= a; amount -= a;
      G.hitDir = dir; G.hitT = 1;
      audio.shieldHit();
      if (G.shield <= 0.001) {
        G.shield = 0;
        G.shieldDelay = 5;
        audio.shieldBreak();
        banner('シールド崩壊', '再展開まで持ちこたえろ！', true);
        for (let i = 0; i < 80; i++) emit(V.mul(randDir(), SHIELD_R), V.mul(randDir(), 2), rand(0.5, 1.2), 0.3, [0.4, 0.8, 1], 1);
      }
    }
    if (amount > 0) {
      G.hp = Math.max(0, G.hp - amount);
      G.planetFlash = 0.5;
      G.dmgFlash = 1;
      audio.damage();
      G.shake = Math.min(1.6, G.shake + 0.6);
      if (G.hp <= 0) startDying();
    } else {
      G.shake = Math.min(1.2, G.shake + 0.2);
    }
  }

  function startDying() {
    G.state = 'dying';
    G.dyingT = 0;
    pointerEnd();
    G.shield = 0;
    for (let k = 0; k < 14; k++) {
      G.events.push({
        t: k * 0.15, fn: () => {
          explosion(V.mul(randDir(), PLANET_R * rand(0.9, 1.1)), [1, 0.45, 0.2], rand(1.5, 2.6));
          audio.explode(3);
          G.shake = 1.8;
        },
      });
    }
  }

  function gameOver() {
    G.state = 'over';
    const isNew = G.score > best.score;
    if (isNew) best.score = G.score;
    best.wave = Math.max(best.wave || 0, G.wave);
    store.set('highscore', best);
    $('overScore').textContent = G.score.toLocaleString('ja-JP');
    $('overWave').textContent = G.wave;
    $('overKills').textContent = G.kills;
    $('overCombo').textContent = G.maxCombo;
    $('overHi').textContent = best.score.toLocaleString('ja-JP');
    $('overNew').classList.toggle('hidden', !isNew || G.score === 0);
    showOnly('over');
    audio.gameOver();
  }

  /* ================= パワーアップ ================= */
  function spawnPower(pos, type) {
    if (!type) {
      let tot = 0;
      for (const k in POWERS) tot += POWERS[k].w;
      let r = Math.random() * tot;
      for (const k in POWERS) { if ((r -= POWERS[k].w) <= 0) { type = k; break; } }
      type = type || 'rapid';
    }
    let p = V.copy(pos);
    if (V.len(p) < SHIELD_R + 1.5) p = V.mul(V.norm(p), SHIELD_R + 1.5);
    G.powerups.push({ type, pos: p, vel: V.mul(randDir(), 0.4), r: 0.75, life: 11, spin: 0, dead: false });
  }
  function collectPower(p) {
    p.dead = true;
    const d = POWERS[p.type];
    switch (p.type) {
      case 'rapid': G.rapidT = d.dur; break;
      case 'spread': G.spreadT = d.dur; break;
      case 'repair': G.hp = Math.min(G.maxHp, G.hp + 30); G.shield = G.maxShield; G.shieldDelay = 0; break;
      case 'drone': G.droneT = d.dur; break;
      case 'nova': G.nova = Math.min(3, G.nova + 1); break;
    }
    for (let i = 0; i < 40; i++) emit(p.pos, V.mul(randDir(), rand(2, 6)), rand(0.3, 0.7), 0.3, d.color, 2.5);
    floater(p.pos, d.name + '！', d.css, true);
    audio.powerup();
  }

  function triggerNova() {
    if (G.state !== 'playing' || G.nova <= 0 || G.novaOn) return;
    G.nova--;
    G.novaOn = true;
    G.novaR = PLANET_R;
    G.novaHit = new Set();
    G.shake = Math.min(1.5, G.shake + 0.8);
    audio.nova();
  }
  function updNova(dt) {
    if (!G.novaOn) return;
    G.novaR += 30 * dt;
    for (const e of G.enemies) {
      if (e.dead || G.novaHit.has(e) || V.len(e.pos) > G.novaR) continue;
      G.novaHit.add(e);
      if (e.type === 'boss') damageEnemy(e, 20, e.pos, e.pos);
      else killEnemy(e);
    }
    for (const b of G.bolts) if (!b.dead && V.len(b.pos) < G.novaR) { b.dead = true; sparks(b.pos, b.pos, b.col, 4); }
    if (G.novaR > 42) G.novaOn = false;
  }

  /* ================= 衛星・射撃 ================= */
  function updSats(dt) {
    const n = G.satCount, RX = M4.rotX(G.ringTilt);
    while (G.sats.length < n) G.sats.push({ pos: [RING_R, 0, 0], dir: [1, 0, 0], out: [1, 0, 0], want: null, wantT: 0, cd: Math.random() * 0.3, flash: 0 });
    G.sats.length = n;
    G.sats.forEach((s, i) => {
      const a = G.ringAngle + (i / n) * Math.PI * 2;
      s.pos = M4.xform(RX, [Math.cos(a) * RING_R, 0, Math.sin(a) * RING_R]).slice(0, 3);
      s.out = V.norm(s.pos);
      s.wantT -= dt;
      if (s.wantT <= 0) s.want = null;
      s.dir = V.norm(V.lerp(s.dir, s.want || s.out, 1 - Math.exp(-dt * 14)));
      s.flash -= dt;
    });
  }

  function blocked(a, b) { return segPointDist(a, b, [0, 0, 0]) < PLANET_R * 1.05; }

  function pickSat(target) {
    let bestS = null, bd = Infinity;
    for (const s of G.sats) {
      const sc = V.dist(s.pos, target) + (blocked(s.pos, target) ? 1000 : 0);
      if (sc < bd) { bd = sc; bestS = s; }
    }
    return bestS;
  }

  function lead(src, o) {
    let p = o.pos;
    for (let k = 0; k < 3; k++) p = V.madd(o.pos, o.vel || [0, 0, 0], V.dist(src, p) / BULLET_SPEED);
    return p;
  }

  function computeAim() {
    let bestO = null, bd = Infinity;
    const consider = (o, bonus) => {
      if (o.dead) return;
      const s = project(o.pos);
      if (s.behind) return;
      const rpx = (o.r * pxScale) / s.w;
      const d = Math.hypot(s.x - mouse.x, s.y - mouse.y);
      if (d < 30 + rpx && d - bonus < bd) { bd = d - bonus; bestO = o; }
    };
    for (const e of G.enemies) consider(e, 0);
    for (const b of G.bolts) consider(b, -4);
    for (const p of G.powerups) consider(p, 2);
    G.lock = bestO;
    if (bestO) {
      G.aimSat = pickSat(bestO.pos);
      G.aim = lead(G.aimSat.pos, bestO);
    } else {
      const ray = screenRay(mouse.x, mouse.y), o = cam.pos;
      const b = V.dot(o, ray), c = V.dot(o, o) - 34 * 34;
      const t = -b + Math.sqrt(Math.max(b * b - c, 0));
      G.aim = V.madd(o, ray, t);
      G.aimSat = pickSat(G.aim);
    }
  }

  function spawnBullet(from, dir, col, dmg) {
    G.bullets.push({ pos: V.copy(from), prev: V.copy(from), vel: V.mul(dir, BULLET_SPEED), life: 1.1, col, dmg, dead: false });
  }

  function fire() {
    const s = G.aimSat;
    if (!s) return;
    const dir = V.norm(V.sub(G.aim, s.pos));
    s.want = dir; s.wantT = 0.35; s.flash = 0.06;
    const dirs = [dir];
    if (G.spreadT > 0) {
      const u = perpOf(dir), w = V.cross(dir, u), a = 0.075;
      dirs.push(V.norm(V.madd(dir, u, a)), V.norm(V.madd(dir, u, -a)), V.norm(V.madd(dir, w, a)), V.norm(V.madd(dir, w, -a)));
    }
    const col = G.rapidT > 0 ? [1, 0.9, 0.4] : [0.55, 0.95, 1];
    for (const d of dirs) spawnBullet(V.madd(s.pos, d, 0.9), d, col, 1);
    emit(V.madd(s.pos, dir, 1.0), V.mul(dir, 3), 0.08, 0.9, col, 5);
    G.fireCd = G.rapidT > 0 ? 0.065 : 0.16;
    audio.shoot();
  }

  function droneFire(dt) {
    if (G.droneT <= 0) return;
    for (const s of G.sats) {
      s.cd -= dt;
      if (s.cd > 0) continue;
      let tgt = null, bd = 30;
      for (const e of G.enemies) {
        if (e.dead) continue;
        const d = V.dist(s.pos, e.pos);
        if (d < bd && !blocked(s.pos, e.pos)) { bd = d; tgt = e; }
      }
      if (!tgt) { s.cd = 0.1; continue; }
      const dir = V.norm(V.sub(lead(s.pos, tgt), s.pos));
      spawnBullet(V.madd(s.pos, dir, 0.9), dir, [1, 0.5, 0.95], 1);
      s.want = dir; s.wantT = 0.3; s.flash = 0.05;
      s.cd = 0.3;
      audio.drone();
    }
  }

  function updBullets(dt) {
    for (const b of G.bullets) {
      b.prev = b.pos;
      b.pos = V.madd(b.pos, b.vel, dt);
      b.life -= dt;
      if (b.life <= 0) { b.dead = true; continue; }
      if (segPointDist(b.prev, b.pos, [0, 0, 0]) < PLANET_R) {
        b.dead = true;
        sparks(b.pos, V.norm(b.pos), [0.6, 0.8, 1], 3);
        continue;
      }
      for (const e of G.enemies) {
        if (!e.dead && segPointDist(b.prev, b.pos, e.pos) < e.r + 0.15) {
          damageEnemy(e, b.dmg, b.pos, b.vel);
          b.dead = true;
          break;
        }
      }
      if (b.dead) continue;
      for (const o of G.bolts) {
        if (!o.dead && segPointDist(b.prev, b.pos, o.pos) < o.r + 0.2) {
          o.dead = true; b.dead = true;
          sparks(o.pos, [0, 0, 0], o.col, 8);
          addKill(o.pos, 20, '#ffb0c0', false);
          audio.hit();
          break;
        }
      }
      if (b.dead) continue;
      for (const p of G.powerups) {
        if (!p.dead && segPointDist(b.prev, b.pos, p.pos) < p.r + 0.25) { collectPower(p); b.dead = true; break; }
      }
    }
    G.bullets = G.bullets.filter((b) => !b.dead);
  }

  function updBolts(dt) {
    for (const b of G.bolts) {
      if (b.dead) continue;
      b.pos = V.madd(b.pos, b.vel, dt);
      b.trail -= dt;
      if (b.trail <= 0) { b.trail = 0.03; emit(b.pos, [0, 0, 0], 0.3, 0.35, b.col, 0); }
      const cr = G.shield > 0 ? SHIELD_R : PLANET_R;
      if (V.len(b.pos) < cr) {
        b.dead = true;
        sparks(b.pos, V.norm(b.pos), b.col, 10);
        planetDamage(b.dmg, V.norm(b.pos));
      } else if (V.len(b.pos) > 70) b.dead = true;
    }
    G.bolts = G.bolts.filter((b) => !b.dead);
  }

  function updPowerups(dt) {
    for (const p of G.powerups) {
      p.pos = V.madd(p.pos, p.vel, dt);
      p.life -= dt;
      p.spin += dt * 2.5;
      if (V.len(p.pos) < SHIELD_R + 1.2) p.vel = V.mul(V.norm(p.pos), 0.6);
      if (Math.random() < 0.3) emit(p.pos, V.mul(randDir(), 0.8), 0.5, 0.2, POWERS[p.type].color, 1);
      if (p.life <= 0) p.dead = true;
    }
    G.powerups = G.powerups.filter((p) => !p.dead);
  }

  /* ================= メイン更新 ================= */
  function update(dt) {
    G.time += dt;
    if (keys.KeyA) G.ringAngle -= 1.8 * dt;
    if (keys.KeyD) G.ringAngle += 1.8 * dt;
    if (keys.KeyW) G.ringTilt = clamp(G.ringTilt + 1.2 * dt, -1.3, 1.3);
    if (keys.KeyS) G.ringTilt = clamp(G.ringTilt - 1.2 * dt, -1.3, 1.3);
    updSats(dt);

    if (G.state === 'playing') {
      updWave(dt);
      computeAim();
      G.fireCd -= dt;
      if (mouse.down && G.fireCd <= 0) fire();
      droneFire(dt);
    } else if (G.state === 'dying') {
      G.dyingT += dt;
      if (G.dyingT > 2.8) gameOver();
    }

    for (const e of G.enemies) if (!e.dead) updEnemy(e, dt);
    updBolts(dt);
    updBullets(dt);
    updNova(dt);
    G.enemies = G.enemies.filter((e) => !e.dead);
    updPowerups(dt);

    for (const ev of G.events) { ev.t -= dt; if (ev.t <= 0 && !ev.done) { ev.done = true; ev.fn(); } }
    G.events = G.events.filter((ev) => !ev.done);

    // タイマー類
    G.shieldDelay -= dt;
    if (G.state === 'playing' && G.shieldDelay <= 0 && G.shield < G.maxShield) G.shield = Math.min(G.maxShield, G.shield + 7 * dt);
    G.hitT = Math.max(0, G.hitT - dt * 1.3);
    G.comboTimer -= dt;
    if (G.comboTimer <= 0) G.combo = 0;
    G.rapidT = Math.max(0, G.rapidT - dt);
    G.spreadT = Math.max(0, G.spreadT - dt);
    G.droneT = Math.max(0, G.droneT - dt);
    G.planetFlash = Math.max(0, G.planetFlash - dt);
    updParticles(dt);
  }

  /* ================= 描画 ================= */
  const ZERO = [0, 0, 0];
  function render() {
    R.time = G.time;
    R.light = SUN;
    R.begin([0.006, 0.01, 0.026]);
    const active = G.state === 'playing' || G.state === 'paused' || G.state === 'dying';

    // 背景
    R.blend('add');
    R.drawPointBuffer(STARS.buf, STARS.count);
    R.blend('none');

    // 惑星
    const dead = G.state === 'over' || G.state === 'dying';
    const pf = G.planetFlash;
    const pEmi = dead ? [0.25 + 0.15 * Math.sin(G.time * 6), 0.04, 0.02] : [pf * 0.9, pf * 0.1, pf * 0.1];
    R.drawMesh(MESH.planet, M4.axisAngle(ZERO, [0, 1, 0], G.time * 0.05, PLANET_R), dead ? [0.55, 0.3, 0.25] : [1, 1, 1], pEmi, 1, 1);

    // 防衛衛星
    for (const s of G.sats) {
      const M = M4.orient(s.pos, s.dir, s.out, 0.85);
      const fe = s.flash > 0 ? [0.8, 0.9, 1] : [0.03, 0.05, 0.08];
      R.drawMesh(MESH.satBody, M, [0.78, 0.82, 0.9], fe, 0, 1);
      R.drawMesh(MESH.satPanel, M, [0.18, 0.32, 0.85], [0.02, 0.06, 0.2], 0, 1);
    }

    // 敵
    for (const e of G.enemies) {
      let M;
      if (e.spinAxis) M = M4.axisAngle(e.pos, e.spinAxis, e.rot, e.scale);
      else if (e.type === 'boss') {
        const y = V.norm(e.pos), x = rotateAxis(perpOf(y), y, e.spinA);
        M = M4.fromBasis(e.pos, x, y, V.cross(x, y), 0.8);
      } else M = M4.orient(e.pos, e.fwd, e.type === 'spiral' ? V.norm(e.pos) : [0, 1, 0], e.scale);
      let emi = V.mul(e.color, 0.12);
      if (e.type === 'dasher' && e.phase !== 'approach') emi = [1.1 * (e.phase === 'dash' ? 1 : e.glow), 0.45 * e.glow, 0];
      if (e.flash > 0) emi = [1, 1, 1];
      R.drawMesh(e.mesh, M, e.color, emi, 0, 1);
      if (e.type === 'boss') {
        const pulse = 0.6 + 0.4 * Math.sin(G.time * 5);
        const ce = e.flash > 0 ? [1, 1, 1] : [0.9 * pulse, 0.15, 0.6 * pulse];
        R.drawMesh(MESH.sphere, M4.axisAngle(e.pos, [0, 1, 0], 0, 0.95), [0.3, 0.1, 0.25], ce, 0, 1);
      }
    }

    // パワーアップ
    for (const p of G.powerups) {
      const blink = p.life < 3 && Math.floor(p.life * 8) % 2 === 0;
      if (blink) continue;
      const c = POWERS[p.type].color;
      R.drawMesh(MESH.octa, M4.axisAngle(p.pos, [0, 1, 0], p.spin, 1.1), c, V.mul(c, 0.55), 0, 1);
    }

    // 軌道リング（半透明の帯）
    R.blend('alpha');
    R.drawMesh(MESH.band, M4.rotX(G.ringTilt), [0.35, 0.8, 1], null, 5, 0.22);

    // 加算合成: 大気・シールド・ノヴァ
    R.blend('add');
    R.drawMesh(MESH.sphere, M4.axisAngle(ZERO, [0, 1, 0], 0, 3.32), [0.35, 0.65, 1], null, 2, 1.1);
    if (active && G.shield > 0) {
      R.drawMesh(MESH.sphere, M4.axisAngle(ZERO, [0, 1, 0], 0, SHIELD_R), [0.3, 0.75, 1], null, 3, 0.3 + 0.7 * (G.shield / G.maxShield), { dir: G.hitDir, t: G.hitT });
    }
    if (G.novaOn) {
      R.drawMesh(MESH.sphere, M4.axisAngle(ZERO, [0, 1, 0], 0, G.novaR), [0.8, 0.9, 1], null, 2, clamp(1.6 - G.novaR / 28, 0, 1.6));
    }

    // ライン: 軌道リングの縁・弾道・照準線
    const RX = M4.rotX(G.ringTilt);
    let prevP = null;
    for (let i = 0; i <= 128; i++) {
      const a = (i / 128) * Math.PI * 2;
      const p = M4.xform(RX, [Math.cos(a) * RING_R, 0, Math.sin(a) * RING_R]);
      if (prevP) R.line(prevP, p, [0.4, 0.85, 1], 0.55);
      prevP = p;
    }
    for (const b of G.bullets) R.line(b.pos, V.madd(b.pos, b.vel, -0.045), b.col, 0.9, 0);
    if (G.state === 'playing' && G.lock && !G.lock.dead && G.aimSat) R.line(G.aimSat.pos, G.lock.pos, [1, 0.8, 0.4], 0.18, 0.05);
    R.flushLines();

    // ポイント: 太陽・弾・敵弾・発光・パーティクル
    const sun = V.mul(SUN, 300);
    pushPoint(sun[0], sun[1], sun[2], 1, 0.85, 0.6, 1, 26);
    pushPoint(sun[0], sun[1], sun[2], 1, 0.6, 0.3, 0.35, 80);
    for (const b of G.bullets) pushPoint(b.pos[0], b.pos[1], b.pos[2], b.col[0], b.col[1], b.col[2], 1, 0.55);
    for (const b of G.bolts) {
      pushPoint(b.pos[0], b.pos[1], b.pos[2], b.col[0], b.col[1], b.col[2], 1, 1.3);
      pushPoint(b.pos[0], b.pos[1], b.pos[2], 1, 1, 1, 1, 0.4);
    }
    for (const p of G.powerups) {
      const c = POWERS[p.type].color;
      pushPoint(p.pos[0], p.pos[1], p.pos[2], c[0], c[1], c[2], 0.45 + 0.2 * Math.sin(G.time * 6), 3);
    }
    for (const s of G.sats) {
      const t = V.madd(s.pos, s.dir, 0.95);
      pushPoint(t[0], t[1], t[2], 0.5, 0.9, 1, s.flash > 0 ? 1 : 0.35, s.flash > 0 ? 1.4 : 0.35);
    }
    for (const e of G.enemies) {
      if (e.type === 'dasher' && e.phase === 'charge') pushPoint(e.pos[0], e.pos[1], e.pos[2], 1, 0.6, 0.2, e.glow, 3 * e.glow);
      if (e.type === 'boss') pushPoint(e.pos[0], e.pos[1], e.pos[2], 1, 0.3, 0.8, 0.5, 7);
    }
    drawParticles();
    R.flushPoints();
    R.blend('none');
  }

  /* ================= 2D オーバーレイ（照準・ロックオン・画面外の敵表示） ================= */
  function drawHud2D() {
    hctx.clearRect(0, 0, W, H);
    if (!(G.state === 'playing' || G.state === 'paused' || G.state === 'dying')) return;
    const cx = W / 2, cy = H / 2, m = 26;
    for (const e of G.enemies) {
      const s = project(e.pos);
      const on = !s.behind && s.x >= 0 && s.x <= W && s.y >= 0 && s.y <= H;
      if (on) {
        const rpx = Math.max(12, (e.r * pxScale) / s.w);
        if (e.maxHp > 2 && e.hp < e.maxHp && e.type !== 'boss') {
          const bw = rpx * 2;
          hctx.fillStyle = 'rgba(0,0,0,0.6)';
          hctx.fillRect(s.x - rpx, s.y - rpx - 9, bw, 4);
          hctx.fillStyle = toCss(e.color);
          hctx.fillRect(s.x - rpx, s.y - rpx - 9, bw * clamp(e.hp / e.maxHp, 0, 1), 4);
        }
        if (e.type === 'dasher' && e.phase === 'charge' && Math.floor(G.time * 10) % 2 === 0) {
          hctx.fillStyle = '#ffb347';
          hctx.font = 'bold 18px sans-serif';
          hctx.textAlign = 'center';
          hctx.fillText('！', s.x, s.y - rpx - 12);
        }
      } else {
        let dx = s.x - cx, dy = s.y - cy;
        if (s.behind) { dx = -dx; dy = -dy; }
        if (Math.abs(dx) < 1e-3 && Math.abs(dy) < 1e-3) dy = 1;
        const k = Math.min((cx - m) / Math.max(Math.abs(dx), 1e-3), (cy - m) / Math.max(Math.abs(dy), 1e-3));
        const x = cx + dx * k, y = cy + dy * k, ang = Math.atan2(dy, dx);
        const d = V.len(e.pos);
        hctx.save();
        hctx.translate(x, y);
        hctx.rotate(ang);
        hctx.globalAlpha = clamp(1.3 - d / 40, 0.25, 1);
        hctx.fillStyle = e.type === 'boss' ? '#ff3d9a' : toCss(e.color);
        const sz = e.type === 'boss' ? 14 : 9;
        hctx.beginPath();
        hctx.moveTo(sz, 0); hctx.lineTo(-sz * 0.7, sz * 0.7); hctx.lineTo(-sz * 0.7, -sz * 0.7);
        hctx.closePath();
        hctx.fill();
        hctx.restore();
      }
    }
    // ロックオン表示
    if (G.lock && !G.lock.dead) {
      const s = project(G.lock.pos);
      if (!s.behind) {
        const r = Math.max(16, (G.lock.r * pxScale) / s.w + 8), l = r * 0.45;
        hctx.save();
        hctx.translate(s.x, s.y);
        hctx.rotate(G.time * 1.5);
        hctx.strokeStyle = '#ffc46b';
        hctx.lineWidth = 2;
        for (let i = 0; i < 4; i++) {
          hctx.rotate(Math.PI / 2);
          hctx.beginPath();
          hctx.moveTo(r, r - l); hctx.lineTo(r, r); hctx.lineTo(r - l, r);
          hctx.stroke();
        }
        hctx.restore();
      }
    }
    // 照準
    if (G.state === 'playing') {
      const r = mouse.down ? 13 : 10;
      hctx.strokeStyle = G.lock ? '#ffc46b' : '#6fe3ff';
      hctx.lineWidth = 1.5;
      hctx.beginPath();
      hctx.arc(mouse.x, mouse.y, r, 0, Math.PI * 2);
      hctx.moveTo(mouse.x - r - 6, mouse.y); hctx.lineTo(mouse.x - r + 3, mouse.y);
      hctx.moveTo(mouse.x + r - 3, mouse.y); hctx.lineTo(mouse.x + r + 6, mouse.y);
      hctx.moveTo(mouse.x, mouse.y - r - 6); hctx.lineTo(mouse.x, mouse.y - r + 3);
      hctx.moveTo(mouse.x, mouse.y + r - 3); hctx.lineTo(mouse.x, mouse.y + r + 6);
      hctx.stroke();
      hctx.fillStyle = hctx.strokeStyle;
      hctx.fillRect(mouse.x - 1, mouse.y - 1, 2, 2);
    }
  }

  /* ================= DOM HUD ================= */
  const uiCache = {};
  function setText(id, v) { if (uiCache[id] !== v) { uiCache[id] = v; $(id).textContent = v; } }
  function setWidth(id, f) {
    const v = (clamp(f, 0, 1) * 100).toFixed(1) + '%';
    if (uiCache['w' + id] !== v) { uiCache['w' + id] = v; $(id).style.width = v; }
  }
  function setHTML(id, v) { if (uiCache['h' + id] !== v) { uiCache['h' + id] = v; $(id).innerHTML = v; } }
  function setStyle(el, k, v) { const key = el.id + k; if (uiCache[key] !== v) { uiCache[key] = v; el.style[k] = v; } }

  function updateUI(dt) {
    setText('btnMute', audio.muted ? '音: オフ' : '音: オン');
    G.dmgFlash = Math.max(0, (G.dmgFlash || 0) - dt * 2);
    setStyle($('dmg'), 'opacity', G.dmgFlash.toFixed(2));
    if (G.state === 'title') return;
    setText('score', G.score.toLocaleString('ja-JP'));
    setText('hi', Math.max(best.score, G.score).toLocaleString('ja-JP'));
    setText('wave', String(G.wave));
    setText('kills', String(G.kills));
    setText('shieldTxt', String(Math.ceil(G.shield)));
    setText('hpTxt', String(Math.ceil(G.hp)));
    setWidth('shieldFill', G.shield / G.maxShield);
    setWidth('hpFill', G.hp / G.maxHp);
    const boss = G.boss && !G.boss.dead ? G.boss : null;
    $('bossbar').classList.toggle('hidden', !boss);
    if (boss) setWidth('bossFill', boss.hp / boss.maxHp);
    const comboOn = G.combo >= 2;
    setStyle($('combo'), 'opacity', comboOn ? '1' : '0');
    if (comboOn) {
      setText('comboN', String(G.combo));
      setText('comboM', '×' + mult().toFixed(1));
      setWidth('comboFill', G.comboTimer / 3);
    }
    let html = '';
    const row = (k, t) => `<div class="pw"><b style="background:${POWERS[k].css}"></b>${POWERS[k].name}<span class="t">${t.toFixed(1)} 秒</span></div>`;
    if (G.rapidT > 0) html += row('rapid', G.rapidT);
    if (G.spreadT > 0) html += row('spread', G.spreadT);
    if (G.droneT > 0) html += row('drone', G.droneT);
    setHTML('pwList', html || '<div class="pw" style="opacity:.5">なし</div>');
    setText('novaTxt', '×' + G.nova);
    setText('satTxt', G.satCount + ' 基');
  }

  /* ================= メインループ ================= */
  let last = performance.now();
  function frame(now) {
    let dt = (now - last) / 1000;
    last = now;
    if (!(dt > 0)) dt = 1e-4;
    dt = Math.min(dt, 0.05);
    if (G.state === 'playing' || G.state === 'dying') {
      update(dt);
    } else if (G.state === 'title') {
      G.time += dt;
      cam.tyaw += dt * 0.08;
      G.ringAngle += dt * 0.3;
      updSats(dt);
      updParticles(dt);
    } else if (G.state === 'over') {
      G.time += dt;
      cam.tyaw += dt * 0.05;
      for (const ev of G.events) { ev.t -= dt; if (ev.t <= 0 && !ev.done) { ev.done = true; ev.fn(); } }
      G.events = G.events.filter((ev) => !ev.done);
      updParticles(dt);
    }
    G.shake = Math.max(0, G.shake - dt * 2.2);
    if (G.state === 'playing' || G.state === 'paused') cameraKeys(dt);
    updateCamera(dt);
    render();
    drawHud2D();
    updateUI(dt);
    requestAnimationFrame(frame);
  }

  refreshTitle();
  showOnly('title');
  requestAnimationFrame(frame);

  // 自動テスト用の最小限のフック（ゲーム進行には影響しない）
  window.__aegis = { G, startGame, spawnEnemy, startWave, spawnPower, setPause, cam };
})();
