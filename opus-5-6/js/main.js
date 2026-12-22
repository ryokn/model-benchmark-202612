// 起動、入力、画面遷移、保存、メインループ
(function () {
  'use strict';
  const AK = window.AK, { clamp } = AK;
  const $ = (id) => document.getElementById(id);
  const view = $('view');

  // ---------- 保存 ----------
  const KEY = 'opus-5-6:';
  const store = {
    get(k, d) { try { const v = JSON.parse(localStorage.getItem(KEY + k)); return v === null ? d : v; } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem(KEY + k, JSON.stringify(v)); } catch (e) { /* 保存できない環境でも遊べるようにする */ } },
  };
  const calm = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  const saved = store.get('settings', {});
  const cfg = Object.assign({ muted: false, bgm: true, volume: 0.8, shake: !calm, diff: 'normal', hints: {} }, saved && typeof saved === 'object' ? saved : {});
  if (!AK.DIFF[cfg.diff]) cfg.diff = 'normal';
  if (!cfg.hints || typeof cfg.hints !== 'object') cfg.hints = {};
  cfg.volume = clamp(Number(cfg.volume) || 0, 0, 1);
  const saveCfg = () => store.set('settings', cfg);
  let scores = store.get('highscores', []);
  scores = Array.isArray(scores) ? scores.filter((s) => s && Number.isFinite(s.score) && Number.isFinite(s.wave)).slice(0, 5) : [];
  const best = () => (scores.length ? scores[0].score : 0);

  // ---------- 準備 ----------
  let renderer;
  try { renderer = new AK.Renderer(view); } catch (err) {
    $('fatalMsg').textContent = 'WebGL2 を初期化できませんでした。ブラウザを最新版にするか、設定でハードウェアアクセラレーションを有効にしてください。（' + err.message + '）';
    $('fatal').hidden = false; $('title').hidden = true;
    return;
  }
  const cam = new AK.Camera(), snd = new AK.Sound(), fx = new AK.Effects(), hud = new AK.Hud();
  Object.assign(snd, { muted: cfg.muted, bgm: cfg.bgm, volume: cfg.volume });

  // ---------- 初回だけ出す操作の案内 ----------
  const HINTS = {
    aim: '敵の近くに照準を合わせ、左ボタンを押し続けて連射', cam: 'W A S D か右ドラッグでカメラを回転。F で危険な敵を索敵', missile: 'Space で誘導弾。惑星の裏側にも届く',
    heat: '撃ち続けると過熱します。照準の輪が一周する前に指を離す', pod: '補給ポッドに照準を重ねると回収できる', nova: '重力波の充填完了。E で全方位の敵を打ち払う', boss: '装甲が弾いています。外環の発生器を先に壊す',
  };
  const TOUCH_HINTS = { aim: '敵の近くを1本指で押さえると連射', cam: '2本指でカメラを回転とズーム。索敵で危険な敵を探す', missile: '誘導弾ボタンで一斉発射。惑星の裏側にも届く', nova: '重力波の充填完了。ボタンで全方位の敵を打ち払う' };
  const coarse = window.matchMedia && matchMedia('(pointer: coarse)').matches;
  let hintQ = [], hintT = 0;
  function hint(k) {
    if (cfg.hints[k] || hintQ.includes(k)) return;
    cfg.hints[k] = 1; saveCfg();
    hintQ.push(k);
  }
  function tickHint(dt) {
    if (hintT > 0) { if ((hintT -= dt) <= 0) $('hint').classList.remove('show'); return; }
    if (hintT > -0.5) { hintT -= dt; return; }
    const k = hintQ.shift();
    if (!k) return;
    $('hint').textContent = (coarse && TOUCH_HINTS[k]) || HINTS[k];
    $('hint').classList.add('show');
    hintT = 5;
  }

  const game = new AK.Game(fx, snd, cam, {
    banner: (a, b, c) => hud.banner(a, b, c), hideBanner: () => hud.hideBanner(), toast: (t, k) => hud.toast(t, k), hint, upgrade: showUpgrade, over: showOver,
  });

  // ---------- 画面遷移 ----------
  let paused = false;
  function mode() {
    const s = paused ? 'paused' : game.state;
    document.body.className = [s === 'dying' ? 'dying' : s, cfg.muted ? 'muted' : ''].join(' ').trim();
    $('pause').hidden = !paused;
    $('upgrade').hidden = game.state !== 'upgrade' || paused;
    $('over').hidden = game.state !== 'over';
    cam.tShift = [0, 0];
    if (game.state === 'title') {
      // 惑星は、見出しの右に残った余白の中央へ置く
      const right = document.querySelector('.intro').getBoundingClientRect().right / innerWidth, tall = innerWidth < 761;
      cam.tShift = tall ? [0, 0.42] : [clamp(right, 0.3, 0.68), 0];
      cam.tDist = tall ? 50 : clamp((23 * innerHeight) / (innerWidth * (1 - Math.min(right, 0.7))), 38, 66);
    }
  }
  function begin() {
    snd.unlock(); snd.confirm();
    paused = false; keys.clear(); game.aim.fire = false;
    if (document.activeElement) document.activeElement.blur();
    cam.tDist = 46;
    game.start(cfg.diff);
    hud.shown = 0; hintQ = [];
    hint('aim'); hint('cam'); hint('missile');
    mode();
  }
  function toTitle() { paused = false; game.toTitle(); ranks(); mode(); $('btnStart').focus({ preventScroll: true }); }
  function setPause(on) {
    if (on === paused || (on && game.state !== 'playing' && game.state !== 'dying')) return;
    paused = on; game.aim.fire = false; keys.clear();
    if (on) { syncOpts(); }
    mode();
    if (on) $('btnResume').focus({ preventScroll: true }); else if (document.activeElement) document.activeElement.blur();
  }
  function setMute(m) { cfg.muted = snd.muted = m; snd.unlock(); snd.apply(); saveCfg(); syncOpts(); mode(); if (!m) snd.ui(); }
  function syncOpts() { $('optVol').value = cfg.volume; $('optMute').checked = cfg.muted; $('optBgm').checked = cfg.bgm; $('optShake').checked = cfg.shake; }

  function showUpgrade(list) {
    const box = $('cards');
    box.textContent = '';
    list.forEach((k, i) => {
      const u = AK.UPGRADES[k], n = game.taken[k] || 0, b = document.createElement('button');
      b.type = 'button'; b.className = 'card'; b.style.setProperty('--i', i);
      const add = (tag, text, cls) => { const e = document.createElement(tag); e.textContent = text; if (cls) e.className = cls; b.appendChild(e); };
      add('div', u.glyph, 'glyph'); add('strong', u.name); add('span', u.text);
      add('small', u.max > 20 ? `現在の地表 ${Math.ceil(game.hp)}` : `取得 ${n} / ${u.max}`);
      b.addEventListener('click', () => { if (game.choose(i)) { b.blur(); mode(); } });
      box.appendChild(b);
    });
    mode();
  }
  function showOver() {
    const prev = best(), rec = { score: game.score, wave: game.wave, diff: game.diffKey };
    if (rec.score > 0) { scores.push(rec); scores.sort((a, b) => b.score - a.score); scores = scores.slice(0, 5); store.set('highscores', scores); }
    $('oScore').textContent = game.score.toLocaleString('ja-JP');
    document.querySelector('.final').classList.toggle('new', game.score > prev);
    const acc = game.fired ? Math.min(100, Math.round((game.landed / game.fired) * 100)) + '%' : '—', t = Math.floor(game.playT);
    $('oStats').innerHTML = [['到達', `第${AK.kanji(game.wave)}波`], ['撃破', game.kills], ['命中率', acc], ['最大連続', game.maxCombo], ['防衛時間', `${(t / 60) | 0}:${String(t % 60).padStart(2, '0')}`]].map(([a, b]) => `<div><dt>${a}</dt><dd>${b}</dd></div>`).join('');
    mode();
    $('btnAgain').focus({ preventScroll: true });
  }
  function ranks() {
    $('ranks').innerHTML = scores.map((s, i) => `<li><span>${AK.kanji(i + 1)}</span><span>第${AK.kanji(s.wave | 0)}波</span><b>${s.score.toLocaleString('ja-JP')}</b><span>${(AK.DIFF[s.diff] || AK.DIFF.normal).name}</span></li>`).join('');
  }
  function buildDiff() {
    const box = $('diff');
    for (const k in AK.DIFF) {
      const b = document.createElement('button');
      b.type = 'button'; b.setAttribute('role', 'radio'); b.textContent = AK.DIFF[k].name; b.dataset.k = k;
      b.addEventListener('click', () => { cfg.diff = k; saveCfg(); snd.unlock(); snd.ui(); syncDiff(); });
      box.appendChild(b);
    }
    box.addEventListener('keydown', (e) => {
      const d = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
      if (!d) return;
      e.preventDefault();
      const ks = Object.keys(AK.DIFF);
      cfg.diff = ks[(ks.indexOf(cfg.diff) + d + ks.length) % ks.length]; saveCfg(); syncDiff();
      box.querySelector('[aria-checked=true]').focus();
    });
    syncDiff();
  }
  function syncDiff() { for (const b of $('diff').children) { const on = b.dataset.k === cfg.diff; b.setAttribute('aria-checked', on); b.tabIndex = on ? 0 : -1; } }

  const click = (id, fn) => $(id).addEventListener('click', fn);
  let helpFrom = null;
  const openHelp = (e) => { snd.unlock(); snd.ui(); helpFrom = e.currentTarget; $('help').hidden = false; $('help').scrollTop = 0; $('btnHelpClose').focus({ preventScroll: true }); };
  const closeHelp = () => { $('help').hidden = true; snd.ui(); if (helpFrom) helpFrom.focus({ preventScroll: true }); };
  click('btnStart', begin); click('btnAgain', begin); click('btnRetry', begin);
  click('btnHelp', openHelp); click('btnHelp2', openHelp); click('btnHelpClose', closeHelp);
  click('btnTitle', () => { snd.ui(); toTitle(); }); click('btnQuit', () => { snd.ui(); toTitle(); });
  click('btnResume', () => { snd.ui(); setPause(false); });
  click('btnPause', () => { $('btnPause').blur(); setPause(true); }); click('btnMute', () => { $('btnMute').blur(); setMute(!cfg.muted); });
  click('tMsl', () => game.launchMissiles()); click('tNova', () => game.fireNova()); click('tFocus', focusThreat);
  $('optVol').addEventListener('input', (e) => { cfg.volume = snd.volume = +e.target.value; snd.unlock(); snd.apply(); snd.ui(); saveCfg(); });
  $('optMute').addEventListener('change', (e) => setMute(e.target.checked));
  $('optBgm').addEventListener('change', (e) => { cfg.bgm = snd.bgm = e.target.checked; snd.apply(); saveCfg(); });
  $('optShake').addEventListener('change', (e) => { cfg.shake = e.target.checked; saveCfg(); });

  // ---------- 入力 ----------
  const keys = new Set(), ptr = new Map();
  let drag = null, pinch = 0;
  game.aim.x = innerWidth / 2; game.aim.y = innerHeight / 2;
  function focusThreat() {
    const e = game.topThreat();
    if (e) { cam.lookFrom(e.pos, e.type === 'boss' ? 19 : 12.5); snd.ui(); } else snd.empty();
  }
  const CAM_KEYS = ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'KeyZ', 'KeyX'];
  addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (!$('help').hidden) { if (e.code === 'Escape') closeHelp(); return; }
    if (e.code === 'KeyM' && !e.repeat) { setMute(!cfg.muted); return; }
    if ((e.code === 'KeyP' || e.code === 'Escape') && !e.repeat) { setPause(!paused); return; }
    if (paused) return;
    if (game.state === 'upgrade') {
      const i = ['1', '2', '3'].indexOf(e.key);
      if (i >= 0 && game.choose(i)) mode();
      return;
    }
    if (game.state !== 'playing') return;
    if (CAM_KEYS.includes(e.code)) { keys.add(e.code); e.preventDefault(); return; }
    if (e.repeat) { if (e.code === 'Space') e.preventDefault(); return; }
    if (e.code === 'Space') { e.preventDefault(); game.launchMissiles(); } else if (e.code === 'KeyE') game.fireNova(); else if (e.code === 'KeyF') focusThreat();
  });
  addEventListener('keyup', (e) => keys.delete(e.code));

  const setAim = (e) => { game.aim.x = e.clientX; game.aim.y = e.clientY; game.aim.touch = e.pointerType === 'touch'; };
  view.addEventListener('pointerdown', (e) => {
    snd.unlock();
    e.preventDefault();
    if (document.activeElement && document.activeElement !== document.body) document.activeElement.blur();
    try { view.setPointerCapture(e.pointerId); } catch (err) { /* 合成イベントでは失敗しうる */ }
    if (e.pointerType === 'touch') {
      ptr.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (ptr.size === 1) { setAim(e); game.aim.fire = game.state === 'playing'; } else { game.aim.fire = false; pinch = 0; }
      return;
    }
    setAim(e);
    if (e.button === 0 && !e.shiftKey) game.aim.fire = game.state === 'playing' && !paused;
    else drag = { x: e.clientX, y: e.clientY };
  });
  // キャンバス外（計器の上など）でも照準を追従させる
  addEventListener('pointermove', (e) => {
    if (e.pointerType === 'touch') {
      const p = ptr.get(e.pointerId);
      if (!p) return;
      const dx = e.clientX - p.x, dy = e.clientY - p.y;
      p.x = e.clientX; p.y = e.clientY;
      if (ptr.size === 1) setAim(e);
      else if (game.active && !paused) {
        cam.rotate(-dx * 0.004, dy * 0.004);
        const [a, b] = [...ptr.values()], d = Math.hypot(a.x - b.x, a.y - b.y);
        if (pinch) cam.zoom(pinch / Math.max(1, d));
        pinch = d;
      }
      return;
    }
    setAim(e);
    if (drag && !paused) { cam.rotate(-(e.clientX - drag.x) * 0.006, (e.clientY - drag.y) * 0.006); drag.x = e.clientX; drag.y = e.clientY; }
  });
  const up = (e) => {
    if (e.pointerType === 'touch') { ptr.delete(e.pointerId); pinch = 0; if (!ptr.size) game.aim.fire = false; return; }
    if (e.type === 'pointercancel') { drag = null; game.aim.fire = false; return; }
    if (e.button === 0) game.aim.fire = false;
    if (!(e.buttons & 6)) drag = null;
  };
  addEventListener('pointerup', up); addEventListener('pointercancel', up);
  addEventListener('contextmenu', (e) => e.preventDefault());
  view.addEventListener('wheel', (e) => { e.preventDefault(); if (game.active && !paused) cam.zoom(Math.exp(clamp(e.deltaY * (e.deltaMode ? 30 : 1), -120, 120) * (e.ctrlKey ? 0.008 : 0.0016))); }, { passive: false });
  addEventListener('blur', () => setPause(true));
  document.addEventListener('visibilitychange', () => { if (document.hidden) { setPause(true); if (snd.ctx) snd.ctx.suspend().catch(() => {}); } else if (snd.ctx) snd.ctx.resume().catch(() => {}); });

  // ---------- 描画 ----------
  let ratio = 0;
  function resize() {
    ratio = devicePixelRatio;
    const w = Math.max(1, innerWidth), h = Math.max(1, innerHeight), d = devicePixelRatio || 1;
    renderer.resize(w, h, Math.min(2, d));
    hud.resize(w, h, d);
    mode();
  }
  addEventListener('resize', resize);
  let lost = false;
  view.addEventListener('webglcontextlost', (e) => { e.preventDefault(); lost = true; setPause(true); });
  view.addEventListener('webglcontextrestored', () => { renderer.init(); lost = false; });

  let last = performance.now(), slow = 0, frames = 0;
  function adapt(ms) {
    // 重い環境では内部解像度を段階的に下げる
    frames++; slow += ms;
    if (frames < 90) return;
    const avg = slow / frames;
    frames = slow = 0;
    if (avg > 24 && renderer.scale > 0.45) { renderer.scale *= 0.82; resize(); }
  }
  function frame(now) {
    requestAnimationFrame(frame);
    const raw = now - last, dt = clamp(raw / 1000, 0, 0.05);
    last = now;
    if (devicePixelRatio !== ratio) resize(); // 別の密度の画面へ移したとき
    if (raw < 200) adapt(raw);
    if (!paused) {
      if (game.state === 'title') { cam.tYaw = -0.62 + 0.4 * Math.sin(game.time * 0.09); cam.tPitch = 0.24; }
      if (game.state === 'over' || game.state === 'dying') cam.tYaw += dt * 0.12;
      const k = dt * 2.1, on = (a, b) => (keys.has(a) || keys.has(b) ? 1 : 0);
      if (keys.size) {
        cam.rotate((on('KeyD', 'ArrowRight') - on('KeyA', 'ArrowLeft')) * k, (on('KeyW', 'ArrowUp') - on('KeyS', 'ArrowDown')) * k);
        const z = on('KeyX') - on('KeyZ');
        if (z) cam.zoom(Math.exp(z * dt * 1.2));
      }
      if (!cfg.shake) cam.shake = 0;
    }
    cam.update(paused ? 0 : dt, innerWidth, innerHeight);
    if (!paused) {
      game.updateAim();
      const before = game.state;
      game.update(dt);
      if (before !== game.state) mode();
      if (game.state === 'playing') tickHint(dt);
      snd.tick(game.boss ? 2 : game.state === 'playing' ? 1 : 0);
    }
    if (!lost) { game.draw(renderer); renderer.render(cam, game.env()); }
    hud.panels(game, dt, best());
    hud.draw(game, cam, !paused && (game.state === 'playing' || game.state === 'upgrade'));
  }

  buildDiff(); syncOpts(); ranks(); resize();
  cam.shift = cam.tShift.slice(); cam.dist = cam.tDist * 1.3;
  Object.assign(AK, { game, cam, renderer, snd, hud, cfg });
  requestAnimationFrame(frame);
})();
