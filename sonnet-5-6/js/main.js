// 入力・カメラ・HUD・保存・ゲームループ。
(function (OG) {
  'use strict';
  const V = OG.V, M = OG.M, CFG = OG.CFG;
  const $ = (id) => document.getElementById(id);

  const KEYS = {
    best: 'sonnet-5-6:highscore',
    wave: 'sonnet-5-6:best-wave',
    muted: 'sonnet-5-6:muted',
  };
  // file:// や プライベートモードで localStorage が使えなくても遊べるようにする
  const store = {
    get(key) {
      try { return window.localStorage.getItem(key); } catch (e) { return null; }
    },
    set(key, value) {
      try { window.localStorage.setItem(key, String(value)); } catch (e) { /* 保存できない環境 */ }
    },
  };
  const num = (s) => { const n = Number(s); return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0; };

  const glCanvas = $('gl'), hud = $('hud'), radar = $('radar');
  const ctx = hud.getContext('2d'), rctx = radar.getContext('2d');

  let renderer;
  try {
    renderer = new OG.Renderer(glCanvas);
  } catch (err) {
    $('title').hidden = true;
    $('fatal').hidden = false;
    $('fatalText').textContent = 'このゲームには WebGL2 に対応したブラウザが必要です。（' + err.message + '）';
    return;
  }

  const sound = new OG.Sound(store.get(KEYS.muted) === '1');
  let game = new OG.Game();
  let mode = 'title';
  let best = num(store.get(KEYS.best));
  let bestWave = num(store.get(KEYS.wave));
  let recordAtStart = best;

  const view = { w: 1, h: 1, dpr: 1 };
  // 出現位置（半径42）より外に置き、敵や爆発がレンズの直前に来ないようにする
  const HOME_DIST = 55;
  const cam = { yaw: 0.5, pitch: 0.32, dist: HOME_DIST, goal: null };
  const input = {
    cursor: { x: 0, y: 0 }, mouseFire: false, touchFire: false, novaQueued: false,
    keys: new Set(), pointers: new Map(), rotating: null,
  };
  let lockId = 0;
  let shake = 0;
  let hurt = 0;
  let floats = [];
  let delayed = [];
  let lastNow = 0;

  // ---- 画面サイズ --------------------------------------------------

  function resize() {
    view.w = Math.max(1, window.innerWidth);
    view.h = Math.max(1, window.innerHeight);
    view.dpr = Math.min(2, window.devicePixelRatio || 1);
    renderer.resize(view.w, view.h, view.dpr);
    hud.width = Math.round(view.w * view.dpr);
    hud.height = Math.round(view.h * view.dpr);
    input.cursor.x = Math.min(input.cursor.x || view.w / 2, view.w);
    input.cursor.y = Math.min(input.cursor.y || view.h / 2, view.h);
  }

  // ---- カメラ ------------------------------------------------------

  function cameraState() {
    const aspect = view.w / view.h;
    const base = Math.tan((50 * Math.PI) / 360);
    // 縦長の画面では横が切れないように画角を広げる
    const tanY = aspect < 1 ? Math.min(1.0, base / Math.max(0.45, aspect)) : base;
    const tanX = tanY * aspect;
    const cp = Math.cos(cam.pitch);
    const eye = [cam.dist * cp * Math.sin(cam.yaw), cam.dist * Math.sin(cam.pitch), cam.dist * cp * Math.cos(cam.yaw)];
    const fwd = V.norm(V.scale(eye, -1));
    const right = V.norm(V.cross(fwd, [0, 1, 0]));
    const up = V.cross(right, fwd);
    const proj = M.perspective(2 * Math.atan(tanY), aspect, 0.5, 600);
    if (shake > 0.001 && mode !== 'paused') {
      proj[8] += (Math.random() - 0.5) * shake * 0.035;
      proj[9] += (Math.random() - 0.5) * shake * 0.035;
    }
    const viewProj = M.mul(proj, M.lookAt(eye, [0, 0, 0], [0, 1, 0]));
    return { eye, fwd, right, up, tanX, tanY, viewProj };
  }

  function project(c, p) {
    const m = c.viewProj;
    const w = m[3] * p[0] + m[7] * p[1] + m[11] * p[2] + m[15];
    const x = (m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12]) / w;
    const y = (m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13]) / w;
    return {
      x: (x * 0.5 + 0.5) * view.w,
      y: (0.5 - y * 0.5) * view.h,
      depth: w,
      on: w > 0 && Math.abs(x) <= 1 && Math.abs(y) <= 1,
    };
  }

  function screenRadius(c, depth, r) {
    return (r / Math.max(1, depth)) * (view.h / 2) / c.tanY;
  }

  const occluded = (c, p) => V.segDist(c.eye, p, [0, 0, 0]) < CFG.planetRadius;

  function updateCamera(dt) {
    const k = input.keys;
    const yawDir = (k.has('KeyD') || k.has('ArrowRight') ? 1 : 0) - (k.has('KeyA') || k.has('ArrowLeft') ? 1 : 0);
    const pitchDir = (k.has('KeyW') || k.has('ArrowUp') ? 1 : 0) - (k.has('KeyS') || k.has('ArrowDown') ? 1 : 0);
    const zoomDir = (k.has('KeyX') || k.has('Minus') ? 1 : 0) - (k.has('KeyZ') || k.has('Equal') ? 1 : 0);
    if (yawDir || pitchDir) cam.goal = null;
    cam.yaw += yawDir * dt * 1.8;
    cam.pitch += pitchDir * dt * 1.4;
    cam.dist += zoomDir * dt * 30;
    if (cam.goal) {
      let dy = cam.goal.yaw - cam.yaw;
      dy = Math.atan2(Math.sin(dy), Math.cos(dy));
      const dp = cam.goal.pitch - cam.pitch;
      const t = Math.min(1, dt * 7);
      cam.yaw += dy * t;
      cam.pitch += dp * t;
      if (Math.abs(dy) < 0.01 && Math.abs(dp) < 0.01) cam.goal = null;
    }
    if (mode === 'title') cam.yaw += dt * 0.08;
    cam.pitch = Math.max(-1.35, Math.min(1.35, cam.pitch));
    cam.dist = Math.max(28, Math.min(90, cam.dist));
  }

  function focusThreat() {
    let target = null, min = Infinity;
    for (const e of game.enemies) {
      // 母艦そのものより、撃てる発生器や接近中の敵を優先する
      const r = V.len(e.pos) - (e.type === 'charger' ? 8 : 0) + (e.type === 'boss' ? 6 : 0);
      if (r < min) { min = r; target = e; }
    }
    if (!target) return;
    const n = V.norm(target.pos);
    cam.goal = { yaw: Math.atan2(n[0], n[2]), pitch: Math.max(-1.35, Math.min(1.35, Math.asin(n[1]))) };
  }

  // ---- 照準 --------------------------------------------------------

  function computeAim(c) {
    const cur = input.cursor;
    const assist = input.pointers.size && input.touchFire ? 56 : 34;
    let found = null, score = assist;
    for (const list of [game.enemies, game.shots, game.pickups]) {
      for (const t of list) {
        if (t.type === 'boss' && t.shielded) continue;
        const p = project(c, t.pos);
        if (!p.on || occluded(c, t.pos)) continue;
        let s = Math.hypot(p.x - cur.x, p.y - cur.y) - screenRadius(c, p.depth, t.radius);
        if (t.id === lockId) s -= 10;
        if (s < score) { score = s; found = t; }
      }
    }
    lockId = found ? found.id : 0;
    const nx = (cur.x / view.w) * 2 - 1, ny = 1 - (cur.y / view.h) * 2;
    const dir = V.norm(V.add(c.fwd, V.add(V.scale(c.right, nx * c.tanX), V.scale(c.up, ny * c.tanY))));
    let s = -V.dot(c.eye, dir);
    const near = V.len(V.mad(c.eye, dir, s));
    const R = 14;
    if (near < R) s -= Math.sqrt(R * R - near * near);
    return { point: V.mad(c.eye, dir, s), target: found };
  }

  // ---- 通知の処理 --------------------------------------------------

  function banner(text, sub, warn) {
    const el = $('banner');
    el.textContent = text;
    if (sub) {
      const s = document.createElement('small');
      s.textContent = sub;
      el.appendChild(s);
    }
    el.className = warn ? 'warn' : '';
    void el.offsetWidth; // アニメーションを最初からやり直す
    el.classList.add('show');
  }

  function toast(text, color) {
    const el = $('toast');
    el.textContent = text;
    el.style.color = color || '';
    el.className = '';
    void el.offsetWidth;
    el.classList.add('show');
  }

  const rgb = (c) => 'rgb(' + c.map((v) => Math.round(v * 255)).join(',') + ')';

  function handleEvents() {
    const events = game.events.splice(0);
    for (const ev of events) {
      switch (ev.type) {
        case 'fire': sound.play('fire'); break;
        case 'hit':
          renderer.burst(ev.pos, [1.0, 0.75, 0.35], 9, 9, 0.28, 0.35);
          sound.play('hit');
          break;
        case 'deflect':
          renderer.burst(ev.pos, [0.3, 0.9, 1.0], 6, 8, 0.3, 0.3);
          sound.play('deflect');
          break;
        case 'kill': {
          const color = OG.ENEMY_COLORS[ev.enemy];
          renderer.explode(ev.pos, ev.radius, color);
          sound.play('explode', ev.radius * 0.6);
          floats.push({ pos: ev.pos, text: '+' + ev.points, age: 0 });
          shake = Math.min(1.5, shake + ev.radius * 0.08);
          break;
        }
        case 'crash':
          renderer.explode(ev.pos, ev.radius * 1.2, [1.0, 0.4, 0.15]);
          sound.play('explode', 1.4);
          break;
        case 'impact':
          shake = Math.min(2.2, shake + 0.5 + ev.amount * 0.04);
          if (ev.shielded) {
            renderer.shieldHit(ev.pos);
            renderer.burst(ev.pos, [0.4, 0.75, 1.0], 26, 10, 0.4, 0.5);
            sound.play(ev.broke ? 'shieldBreak' : 'shield');
            if (ev.broke) banner('シールド消失', '被弾すると惑星HPが減ります', true);
            hurt = Math.max(hurt, ev.broke ? 0.8 : 0.3);
          } else {
            renderer.explode(ev.pos, 1.6, [1.0, 0.35, 0.08]);
            sound.play('planet');
            hurt = 1;
          }
          break;
        case 'shotDown':
          renderer.burst(ev.pos, [1.0, 0.55, 0.2], 14, 8, 0.35, 0.4);
          sound.play('shotDown');
          break;
        case 'enemyFire': sound.play('enemyFire'); break;
        case 'charge': sound.play('charge'); break;
        case 'overheat':
          sound.play('overheat');
          toast('砲身オーバーヒート！ 冷却中…', '#ff8a5a');
          break;
        case 'power': {
          const p = OG.POWERS[ev.power];
          renderer.burst(ev.pos, p.color, 30, 9, 0.45, 0.7);
          sound.play('power');
          toast(p.name + ' を獲得', rgb(p.color));
          break;
        }
        case 'wave':
          if (ev.boss) {
            banner('警告：母艦接近', 'ウェーブ ' + ev.wave + '　障壁発生器を先に破壊せよ', true);
          } else {
            const hint = { 1: '隕石が接近中', 2: '渦流機：螺旋を描いて降下する', 3: '突撃機：力を溜めて突進する。溜め中の撃破は2倍', 4: '砲撃艦：軌道上から砲撃してくる' }[ev.wave];
            banner('ウェーブ ' + ev.wave, hint);
            sound.play('wave');
          }
          break;
        case 'bossArrive': sound.play('boss'); break;
        case 'bossExposed':
          banner('障壁解除', '母艦本体を攻撃せよ');
          sound.play('clear');
          break;
        case 'bossStage':
          sound.play('boss');
          if (ev.stage === 2) banner('障壁再展開', '発生器を破壊せよ', true);
          else banner('母艦が降下を開始', '惑星に到達する前に撃破せよ', true);
          break;
        case 'bossDown':
          banner('母艦撃破！', '強化結晶が放出された');
          shake = 2.2;
          for (let i = 0; i < 9; i++) {
            delayed.push({ t: i * 0.14, pos: V.add(ev.pos, [(Math.random() - 0.5) * 8, (Math.random() - 0.5) * 8, (Math.random() - 0.5) * 8]) });
          }
          break;
        case 'waveClear':
          banner('ウェーブ ' + ev.wave + ' 防衛成功', 'ボーナス +' + ev.bonus + '／惑星を修復');
          sound.play('clear');
          break;
        case 'nova':
          shake = Math.min(2.2, shake + 1.2);
          sound.play('nova');
          break;
        case 'shieldUp': sound.play('shieldUp'); break;
        case 'gameOver': gameOver(); break;
      }
    }
  }

  // ---- 状態遷移 ----------------------------------------------------

  function clearInput() {
    input.mouseFire = false;
    input.touchFire = false;
    input.novaQueued = false;
    input.rotating = null;
    input.keys.clear();
    input.pointers.clear();
  }

  function saveRecord() {
    if (game.score > best) {
      best = game.score;
      store.set(KEYS.best, best);
    }
    if (game.wave > bestWave) {
      bestWave = game.wave;
      store.set(KEYS.wave, bestWave);
    }
  }

  function showOnly(name) {
    for (const id of ['title', 'pause', 'over']) $(id).hidden = id !== name;
    $('ui').hidden = name === 'title';
    $('pauseBtn').hidden = name !== null;
  }

  function resetWorld() {
    game = new OG.Game();
    renderer.clearEffects();
    floats = [];
    delayed = [];
    shake = 0;
    hurt = 0;
    lockId = 0;
    $('banner').className = '';
    $('banner').textContent = '';
    $('toast').className = '';
    $('toast').textContent = '';
  }

  function start() {
    sound.unlock();
    sound.play('ui');
    saveRecord();
    resetWorld();
    recordAtStart = best;
    cam.pitch = 0.32;
    cam.dist = HOME_DIST;
    cam.goal = null;
    clearInput();
    mode = 'playing';
    showOnly(null);
    // 最初の隕石が正面に来るよう、出現直後に視点を向ける
    game.autoFocus = true;
  }

  function pause() {
    if (mode !== 'playing') return;
    mode = 'paused';
    clearInput();
    saveRecord();
    showOnly('pause');
  }

  function resume() {
    if (mode !== 'paused') return;
    sound.unlock();
    mode = 'playing';
    showOnly(null);
  }

  function toTitle() {
    saveRecord();
    resetWorld();
    mode = 'title';
    clearInput();
    showTitleRecord();
    showOnly('title');
  }

  function showTitleRecord() {
    $('titleBest').textContent = best.toLocaleString('ja-JP');
    $('titleWave').textContent = bestWave ? '（最高到達ウェーブ ' + bestWave + '）' : '';
  }

  function gameOver() {
    mode = 'over';
    clearInput();
    const record = game.score > recordAtStart;
    saveRecord();
    sound.play('gameOver');
    renderer.explode([0, 0, 0], 9, [1.0, 0.4, 0.1]);
    for (let i = 0; i < 14; i++) {
      delayed.push({ t: i * 0.12, pos: V.scale(V.norm([Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5]), 10.4) });
    }
    $('newRecord').hidden = !record;
    $('overScore').textContent = game.score.toLocaleString('ja-JP');
    $('overWave').textContent = game.wave;
    $('overKills').textContent = game.kills;
    $('overCombo').textContent = game.maxCombo;
    $('overBest').textContent = best.toLocaleString('ja-JP');
    showOnly('over');
  }

  function toggleMute() {
    sound.unlock();
    sound.setMuted(!sound.muted);
    store.set(KEYS.muted, sound.muted ? '1' : '0');
    showMute();
    sound.play('ui');
  }

  function showMute() {
    $('muteBtn').textContent = sound.muted ? '音: OFF' : '音: ON';
    $('muteBtn').setAttribute('aria-pressed', String(sound.muted));
  }

  // ---- 入力 --------------------------------------------------------

  function setCursor(e) {
    input.cursor.x = e.clientX;
    input.cursor.y = e.clientY;
  }

  hud.addEventListener('contextmenu', (e) => e.preventDefault());

  hud.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    sound.unlock();
    try { hud.setPointerCapture(e.pointerId); } catch (err) { /* 合成イベントなど */ }
    if (e.pointerType === 'touch') {
      input.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      input.touchFire = input.pointers.size === 1;
      if (input.touchFire) setCursor(e);
      return;
    }
    setCursor(e);
    if (e.button === 0) input.mouseFire = true;
    else input.rotating = { x: e.clientX, y: e.clientY };
  });

  hud.addEventListener('pointermove', (e) => {
    if (e.pointerType === 'touch') {
      const p = input.pointers.get(e.pointerId);
      if (!p) return;
      if (input.pointers.size === 1) {
        // 回転操作のあとに指が1本残っても射撃は再開しない
        if (input.touchFire) setCursor(e);
      } else {
        const other = [...input.pointers.entries()].find(([id]) => id !== e.pointerId)[1];
        const before = Math.hypot(p.x - other.x, p.y - other.y);
        const after = Math.hypot(e.clientX - other.x, e.clientY - other.y);
        cam.dist *= before > 0 && after > 0 ? Math.max(0.9, Math.min(1.1, before / after)) : 1;
        cam.yaw -= (e.clientX - p.x) * 0.004;
        cam.pitch += (e.clientY - p.y) * 0.004;
        cam.goal = null;
      }
      p.x = e.clientX;
      p.y = e.clientY;
      return;
    }
    setCursor(e);
    // ドラッグ中に押しているボタンの変化も追う
    input.mouseFire = input.mouseFire && (e.buttons & 1) !== 0;
    if (input.rotating) {
      if ((e.buttons & 6) === 0) { input.rotating = null; return; }
      cam.yaw -= (e.clientX - input.rotating.x) * 0.006;
      cam.pitch += (e.clientY - input.rotating.y) * 0.006;
      cam.goal = null;
      input.rotating = { x: e.clientX, y: e.clientY };
    }
  });

  function release(e) {
    if (e.pointerType === 'touch') {
      input.pointers.delete(e.pointerId);
      if (!input.pointers.size) input.touchFire = false;
      return;
    }
    if ((e.buttons & 1) === 0) input.mouseFire = false;
    if ((e.buttons & 6) === 0) input.rotating = null;
  }
  hud.addEventListener('pointerup', release);
  hud.addEventListener('pointercancel', release);

  window.addEventListener('wheel', (e) => {
    if (mode !== 'playing') return;
    e.preventDefault();
    cam.dist *= Math.exp(Math.max(-100, Math.min(100, e.deltaY)) * 0.0012);
  }, { passive: false });

  window.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const code = e.code;
    if (code === 'KeyM') { if (!e.repeat) toggleMute(); return; }
    if (mode === 'title') {
      if (code === 'Enter' || code === 'NumpadEnter') { e.preventDefault(); start(); }
      return;
    }
    if (mode === 'over') {
      // ボタンにフォーカスがあるときの Enter はそのボタンに任せる
      if (e.repeat || e.target.tagName === 'BUTTON') { if (code !== 'KeyR') return; }
      if (code === 'KeyR' || code === 'Enter' || code === 'NumpadEnter') { e.preventDefault(); start(); }
      return;
    }
    if (code === 'KeyP' || code === 'Escape') {
      if (!e.repeat) { if (mode === 'playing') pause(); else resume(); }
      return;
    }
    if (mode !== 'playing') return;
    if (code === 'Space' || code.startsWith('Arrow')) e.preventDefault();
    if (code === 'KeyE') input.novaQueued = true;
    else if (code === 'KeyF') focusThreat();
    else input.keys.add(code);
  });

  window.addEventListener('keyup', (e) => input.keys.delete(e.code));
  window.addEventListener('blur', () => { clearInput(); pause(); });
  document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });
  window.addEventListener('pagehide', saveRecord);
  window.addEventListener('resize', resize);

  glCanvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); pause(); });
  glCanvas.addEventListener('webglcontextrestored', () => { renderer.init(); });

  const click = (id, fn) => $(id).addEventListener('click', (e) => { e.currentTarget.blur(); fn(); });
  click('startBtn', start);
  click('retryBtn', start);
  click('restartBtn', start);
  click('resumeBtn', resume);
  click('pauseBtn', pause);
  click('quitBtn', toTitle);
  click('homeBtn', toTitle);
  click('muteBtn', toggleMute);
  // 射撃中の2本目の指では click が発火しないため pointerdown で受ける
  const queueNova = () => { if (mode === 'playing') input.novaQueued = true; };
  $('novaBtn').addEventListener('pointerdown', (e) => { e.preventDefault(); queueNova(); });
  click('novaBtn', queueNova);

  // ---- HUD ---------------------------------------------------------

  function drawHud(c, aim, dt) {
    ctx.setTransform(view.dpr, 0, 0, view.dpr, 0, 0);
    ctx.clearRect(0, 0, view.w, view.h);
    if (mode === 'title') return;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    for (const e of game.enemies) {
      const p = project(c, e.pos);
      const color = rgb(OG.ENEMY_COLORS[e.type]);
      const hidden = occluded(c, e.pos);
      if (!p.on) {
        drawArrow(p, color, e);
        continue;
      }
      const r = Math.max(9, screenRadius(c, p.depth, e.radius));
      if (hidden) {
        // 惑星の裏にいる敵は点線の輪で位置だけ知らせる
        ctx.strokeStyle = color;
        ctx.globalAlpha = 0.65;
        ctx.setLineDash([3, 4]);
        ctx.beginPath();
        ctx.arc(p.x, p.y, 9, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.globalAlpha = 1;
        continue;
      }
      if (e.hp < e.maxHp && e.type !== 'boss') {
        const w = Math.max(24, r * 1.6);
        ctx.fillStyle = 'rgba(0,0,0,0.6)';
        ctx.fillRect(p.x - w / 2, p.y - r - 9, w, 4);
        ctx.fillStyle = color;
        ctx.fillRect(p.x - w / 2, p.y - r - 9, (w * e.hp) / e.maxHp, 4);
      }
      if (e.type === 'charger' && e.state === 'charge') {
        ctx.fillStyle = '#ffb347';
        ctx.font = 'bold 13px sans-serif';
        ctx.fillText('突撃準備 ×2', p.x, p.y + r + 12);
      }
    }

    for (const item of game.pickups) {
      const p = project(c, item.pos);
      if (!p.on || occluded(c, item.pos)) continue;
      ctx.fillStyle = rgb(OG.POWERS[item.power].color);
      ctx.font = 'bold 12px sans-serif';
      ctx.fillText(OG.POWERS[item.power].name, p.x, p.y - screenRadius(c, p.depth, item.radius) - 10);
    }

    floats = floats.filter((f) => f.age < 0.9);
    for (const f of floats) {
      f.age += dt;
      const p = project(c, f.pos);
      if (p.depth <= 0) continue;
      ctx.globalAlpha = Math.max(0, 1 - f.age / 0.9);
      ctx.fillStyle = '#fff1b0';
      ctx.font = 'bold 15px sans-serif';
      ctx.fillText(f.text, p.x, p.y - 14 - f.age * 34);
    }
    ctx.globalAlpha = 1;

    if (mode !== 'playing' || !aim) return;
    if (aim.target) {
      const p = project(c, aim.target.pos);
      const s = Math.max(14, screenRadius(c, p.depth, aim.target.radius) + 5);
      ctx.strokeStyle = aim.target.kind === 'pickup' ? '#8dffb0' : '#ffd35a';
      ctx.lineWidth = 2;
      ctx.beginPath();
      for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
        ctx.moveTo(p.x + sx * s, p.y + sy * s * 0.45);
        ctx.lineTo(p.x + sx * s, p.y + sy * s);
        ctx.lineTo(p.x + sx * s * 0.45, p.y + sy * s);
      }
      ctx.stroke();
    }
    const { x, y } = input.cursor;
    ctx.strokeStyle = game.overheated ? '#ff5a4a' : '#8fe8ff';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(x, y, 11, 0, Math.PI * 2);
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      ctx.moveTo(x + dx * 7, y + dy * 7);
      ctx.lineTo(x + dx * 17, y + dy * 17);
    }
    ctx.stroke();
    if (game.heat > 0.02) {
      ctx.strokeStyle = game.overheated ? '#ff3a2a' : '#ffb04a';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(x, y, 22, -Math.PI / 2, -Math.PI / 2 + game.heat * Math.PI * 2);
      ctx.stroke();
    }
    ctx.lineWidth = 1;
  }

  // 画面外の敵の方向を画面端の矢印で示す
  function drawArrow(p, color, e) {
    const cx = view.w / 2, cy = view.h / 2;
    let dx = p.x - cx, dy = p.y - cy;
    if (p.depth <= 0) { dx = -dx; dy = -dy; }
    const k = Math.min((cx - 26) / (Math.abs(dx) || 1e-6), (cy - 26) / (Math.abs(dy) || 1e-6));
    const x = cx + dx * k, y = cy + dy * k;
    const size = e.type === 'boss' ? 15 : V.len(e.pos) < 24 ? 12 : 8;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(Math.atan2(dy, dx));
    ctx.fillStyle = color;
    ctx.globalAlpha = 0.85;
    ctx.beginPath();
    ctx.moveTo(size, 0);
    ctx.lineTo(-size * 0.7, size * 0.7);
    ctx.lineTo(-size * 0.3, 0);
    ctx.lineTo(-size * 0.7, -size * 0.7);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
    ctx.globalAlpha = 1;
  }

  // 視線を中心にした全天図。中心が正面、外周が惑星の真裏
  function drawRadar(c) {
    const w = radar.width, m = w / 2, R = m - 8;
    rctx.clearRect(0, 0, w, w);
    rctx.fillStyle = 'rgba(8,16,34,0.7)';
    rctx.beginPath();
    rctx.arc(m, m, R, 0, Math.PI * 2);
    rctx.fill();
    rctx.lineWidth = 2;
    rctx.strokeStyle = 'rgba(90,209,255,0.45)';
    for (const r of [R, R / 2]) {
      rctx.beginPath();
      rctx.arc(m, m, r, 0, Math.PI * 2);
      rctx.stroke();
    }
    const back = V.scale(c.fwd, -1);
    const plot = (pos) => {
      const n = V.norm(pos);
      const theta = Math.acos(Math.max(-1, Math.min(1, V.dot(n, back))));
      const phi = Math.atan2(V.dot(n, c.up), V.dot(n, c.right));
      const r = (theta / Math.PI) * R;
      return [m + Math.cos(phi) * r, m - Math.sin(phi) * r];
    };
    const dot = (pos, color, size) => {
      const [x, y] = plot(pos);
      rctx.fillStyle = color;
      rctx.beginPath();
      rctx.arc(x, y, size, 0, Math.PI * 2);
      rctx.fill();
    };
    for (const e of game.enemies) {
      const danger = V.len(e.pos) < 24;
      dot(e.pos, danger && Math.sin(game.time * 14) > 0 ? '#ffffff' : rgb(OG.ENEMY_COLORS[e.type]), e.type === 'boss' ? 13 : danger ? 9 : 6);
    }
    for (const s of game.shots) dot(s.pos, '#ff5a2a', 3);
    for (const p of game.pickups) dot(p.pos, '#8dffb0', 6);
  }

  const cache = new Map();
  function setText(id, value) {
    if (cache.get(id) !== value) {
      cache.set(id, value);
      $(id).textContent = value;
    }
  }

  function updateUi() {
    setText('score', game.score.toLocaleString('ja-JP'));
    setText('best', Math.max(best, game.score).toLocaleString('ja-JP'));
    setText('wave', String(Math.max(1, game.wave)));
    setText('remain', String(game.enemies.length + game.queue.length));
    setText('shieldText', Math.ceil(game.shield) + ' / ' + CFG.maxShield);
    setText('hpText', Math.ceil(game.hp) + ' / ' + CFG.maxHp);
    setText('heatText', game.powers.rapid > 0 ? '冷却無制限' : game.overheated ? '冷却中' : Math.round(game.heat * 100) + '%');
    $('shieldBar').style.width = (game.shield / CFG.maxShield) * 100 + '%';
    $('hpBar').style.width = (game.hp / CFG.maxHp) * 100 + '%';
    $('hpBar').parentNode.classList.toggle('low', game.hp < 35);
    $('heatBar').style.width = game.heat * 100 + '%';
    $('heatBar').parentNode.classList.toggle('over', game.overheated);

    $('combo').hidden = game.combo < 2;
    setText('combo', game.combo + ' コンボ　×' + game.multiplier.toFixed(1));

    const boss = game.boss;
    $('bossBox').hidden = !boss;
    if (boss) {
      $('bossBar').style.width = Math.max(0, boss.hp / boss.maxHp) * 100 + '%';
      $('bossBar').parentNode.classList.toggle('shielded', boss.shielded);
      const nodes = game.enemies.filter((e) => e.type === 'node').length;
      setText('bossState', boss.shielded ? '障壁展開中：発生器 残り' + nodes : '本体に攻撃が通る');
    }

    const ready = game.novaCharge >= 1;
    $('novaFill').style.width = game.novaCharge * 100 + '%';
    $('novaBtn').classList.toggle('ready', ready);
    setText('novaText', ready ? '衝撃波 発射可能（E）' : '衝撃波 ' + Math.floor(game.novaCharge * 100) + '%');

    const active = Object.keys(game.powers).filter((k) => game.powers[k] > 0);
    const sig = active.map((k) => k + Math.ceil(game.powers[k])).join();
    if (cache.get('powers') !== sig) {
      cache.set('powers', sig);
      $('powers').replaceChildren(...active.map((k) => {
        const s = document.createElement('span');
        s.textContent = OG.POWERS[k].name + ' ' + Math.ceil(game.powers[k]) + '秒';
        s.style.color = rgb(OG.POWERS[k].color);
        return s;
      }));
    }
  }

  // ---- ループ ------------------------------------------------------

  function frame(now) {
    const dt = Math.max(0, Math.min(0.05, (now - lastNow) / 1000 || 0));
    lastNow = now;
    if (mode !== 'paused') updateCamera(dt);
    const c = cameraState();
    let aim = null;
    if (mode === 'playing') {
      aim = computeAim(c);
      game.update(dt, {
        firing: input.mouseFire || input.touchFire || input.keys.has('Space'),
        aimPoint: aim.point,
        lockId,
        nova: input.novaQueued,
      });
      input.novaQueued = false;
      handleEvents();
      if (game.autoFocus && game.enemies.length) {
        game.autoFocus = false;
        focusThreat();
      }
    } else if (mode !== 'paused') {
      game.updateTurrets(dt);
    }

    if (mode !== 'paused') {
      for (const d of delayed) {
        d.t -= dt;
        if (d.t <= 0) {
          renderer.explode(d.pos, 1.8, [1.0, 0.45, 0.15]);
          sound.play('explode', 1.5);
        }
      }
      delayed = delayed.filter((d) => d.t > 0);
      renderer.updateEffects(dt);
      shake *= Math.exp(-dt * 5);
      hurt = Math.max(0, hurt - dt * 1.8);
    }

    renderer.render(game, c);
    drawHud(c, aim && aim.target && aim.target.dead ? { point: aim.point, target: null } : aim, mode === 'paused' ? 0 : dt);
    if (mode !== 'title') {
      drawRadar(c);
      updateUi();
    }
    $('vignette').style.opacity = String(mode === 'playing' && game.hp < 25 ? Math.max(hurt, 0.25 + Math.sin(now / 180) * 0.12) : hurt);
    requestAnimationFrame(frame);
  }

  resize();
  showMute();
  showTitleRecord();
  showOnly('title');
  requestAnimationFrame(frame);

  // 動作確認用の参照
  OG.app = {
    get game() { return game; },
    get mode() { return mode; },
    cam, input, renderer, sound,
    project: (p) => project(cameraState(), p),
  };
})((globalThis.OG = globalThis.OG || {}));
