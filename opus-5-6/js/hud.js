// 計器（DOM）と照準・標識（2D Canvas）の表示
(function () {
  'use strict';
  const AK = window.AK, { V, clamp, segHitsOrigin } = AK;
  const { R } = AK.WORLD;
  const $ = (id) => document.getElementById(id);
  const SHU = '#ff5a33', GOLD = '#ffc247', MINT = '#7fe8c4', TEXT = '#f1ebdd';
  const FONT = '"Hiragino Sans","Yu Gothic UI",Meiryo,sans-serif', DIN = '"DIN Alternate",Bahnschrift,"Arial Narrow",sans-serif';

  class Hud {
    constructor() {
      this.cv = $('overlay');
      this.g = this.cv.getContext('2d');
      this.cache = {};
      this.shown = 0;
      this.hintQ = [];
    }
    resize(w, h, dpr) { this.w = w; this.h = h; this.dpr = Math.min(2, dpr); this.cv.width = Math.round(w * this.dpr); this.cv.height = Math.round(h * this.dpr); }

    // 値が変わったときだけDOMに書く
    set(key, val, fn) { if (this.cache[key] !== val) { this.cache[key] = val; fn(val); } }
    text(id, val) { this.set('t:' + id, val, () => ($(id).textContent = val)); }
    cls(id, name, on) { this.set('c:' + id + name, !!on, () => $(id).classList.toggle(name, !!on)); }
    gauge(id, v, num) {
      const q = Math.round(clamp(v, 0, 1) * 500) / 500;
      this.set('g:' + id, q, () => $(id).style.setProperty('--v', q));
      if (num !== undefined) this.set('n:' + id, num, () => ($(id).querySelector('.num').textContent = num));
    }

    panels(g, dt, best) {
      const target = g.score;
      this.shown = target < this.shown ? target : Math.min(target, this.shown + Math.ceil((target - this.shown) * AK.damp(10, dt)));
      this.text('score', this.shown.toLocaleString('ja-JP'));
      this.text('best', Math.max(best, g.score).toLocaleString('ja-JP'));
      this.text('wave', `第${AK.kanji(Math.max(1, g.wave))}波`);
      this.text('left', String(g.enemies.filter((e) => e.type !== 'gen').length + g.queue.length));
      this.cls('combo', 'on', g.combo > 1);
      this.text('comboN', String(g.combo));
      this.text('comboX', '×' + g.mult);
      const ct = Math.round(clamp(g.comboT / 4.5, 0, 1) * 60) / 60;
      this.set('ct', ct, () => ($('comboBar').style.transform = `scaleX(${ct})`));
      this.gauge('gShield', g.shield / g.st.shieldMax, Math.ceil(g.shield));
      this.gauge('gHp', g.hp / 100, Math.ceil(g.hp));
      this.cls('gHp', 'low', g.hp < 35);
      this.cls('gShield', 'zero', g.shield <= 0);
      this.gauge('gHeat', g.heat / 100);
      this.cls('gHeat', 'over', g.over);
      this.gauge('gMsl', 1 - g.missileT / g.st.missileCd);
      this.cls('gMsl', 'ready', g.missileT <= 0); this.cls('tMsl', 'ready', g.missileT <= 0);
      this.gauge('gNova', g.charge / 100);
      this.cls('gNova', 'ready', g.charge >= 100); this.cls('tNova', 'ready', g.charge >= 100);
      this.set('sats', g.sats.map((s) => (s.off > 0 ? 'x' : 'o')).join(''), (v) => ($('sats').innerHTML = [...v].map((c) => `<i class="${c === 'x' ? 'off' : ''}"></i>`).join('')));
      this.set('buffs', Object.keys(g.buff).filter((k) => g.buff[k] > 0).map((k) => k + ':' + Math.ceil(g.buff[k])).join(), (v) => {
        $('buffs').innerHTML = v ? v.split(',').map((x) => { const [k, t] = x.split(':'), d = AK.PODS[k]; return `<div style="--c:${d.css}">${d.glyph}<span class="num">${t}</span></div>`; }).join('') : '';
      });
      const b = g.boss;
      this.cls('boss', 'on', b);
      if (b) {
        this.text('bossName', b.name);
        this.set('bb', Math.round((b.hp / b.maxHp) * 400) / 400, (v) => $('bossBar').style.setProperty('--v', Math.max(0, v)));
        this.text('bossNote', b.mode === 'charge' ? `主砲充填中 — 阻止まで ${Math.max(0, Math.ceil(b.break))}` : b.mode === 'stun' ? '機能停止中' : b.gens.length ? `装甲展開中 — 発生器 残り${b.gens.length}` : '核 露出');
      }
    }

    banner(t, s, boss) {
      const b = $('banner');
      b.className = '';
      b.children[0].textContent = t; b.children[1].textContent = s;
      void b.offsetWidth; // アニメーションを頭から再生する
      b.className = 'show' + (boss ? ' boss' : '');
    }
    hideBanner() { $('banner').className = ''; }
    toast(t, kind) {
      const box = $('toasts'), d = document.createElement('div');
      d.textContent = t; if (kind) d.className = kind;
      box.appendChild(d);
      while (box.children.length > 3) box.firstChild.remove();
      d.addEventListener('animationend', () => d.remove());
    }

    // ---------- 照準と標識 ----------
    draw(g, cam, sees) {
      const c = this.g, W = this.w, H = this.h;
      c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      c.clearRect(0, 0, W, H);
      if (!sees) return;
      c.lineJoin = 'round';
      this.marks(c, g, cam, W, H);
      this.pods(c, g, cam);
      c.textAlign = 'center';
      for (const t of g.fx.texts) {
        const q = cam.project(t.pos);
        if (q.z < 1) continue;
        const k = t.t / 1.1;
        c.globalAlpha = 1 - k * k;
        c.font = `${t.kind === 'hot' ? 21 : 16}px ${DIN}`;
        c.fillStyle = t.kind === 'hot' ? GOLD : TEXT;
        c.fillText(t.str, q.x, q.y - 14 - 26 * k);
      }
      c.globalAlpha = 1;
      if (g.state === 'playing') this.reticle(c, g, cam);
    }

    marks(c, g, cam, W, H) {
      const mx = 46, top = 62, bottom = 134; // 下端は計器の分だけ空ける
      for (const e of g.enemies) {
        if (e.type === 'gen' || !e.alive) continue;
        const q = cam.project(e.pos), th = g.threat(e), hot = clamp(th * 3.2, 0, 1);
        const hidden = segHitsOrigin(cam.eye, e.pos, R * 0.985);
        const inside = q.z > 1 && q.x > 8 && q.x < W - 8 && q.y > 8 && q.y < H - 8;
        c.strokeStyle = c.fillStyle = e.type === 'hunter' ? '#c39bff' : e.type === 'phantom' ? '#8fdcff' : hot > 0.45 ? SHU : '#e9b9a4';
        if (inside && !hidden) {
          if (e === g.aim.lock || e.type === 'boss') continue;
          const s = Math.max(9, e.r * cam.pxPerUnit(q.z) * 1.25);
          c.globalAlpha = 0.35 + 0.65 * hot;
          c.lineWidth = 1.3;
          this.corners(c, q.x, q.y, s, 0.42);
          if (e.tti < 7) { c.font = `13px ${DIN}`; c.textAlign = 'left'; c.fillText(e.tti.toFixed(1), q.x + s + 4, q.y + 4); }
          continue;
        }
        if (inside) { // 惑星の裏側
          c.globalAlpha = 0.4 + 0.5 * hot; c.lineWidth = 1.4;
          c.setLineDash([3, 3]); c.beginPath(); c.arc(q.x, q.y, 8, 0, 6.3); c.stroke(); c.setLineDash([]);
          if (e.tti < 9) { c.font = `12px ${DIN}`; c.textAlign = 'center'; c.fillText(e.tti.toFixed(1), q.x, q.y + 22); }
          continue;
        }
        // 画面外は縁の矢印で方向を示す
        const d = V.sub(e.pos, cam.eye);
        let dx = V.dot(d, cam.right), dy = -V.dot(d, cam.up);
        const l = Math.hypot(dx, dy) || 1; dx /= l; dy /= l;
        const k = Math.min((W / 2 - mx) / Math.max(1e-3, Math.abs(dx)), (H / 2 - (dy > 0 ? bottom : top)) / Math.max(1e-3, Math.abs(dy)));
        const x = W / 2 + dx * k, y = H / 2 + dy * k, s = 7 + 7 * hot;
        c.globalAlpha = 0.4 + 0.6 * hot;
        c.beginPath(); c.moveTo(x + dx * s, y + dy * s); c.lineTo(x - dx * s * 0.6 - dy * s * 0.75, y - dy * s * 0.6 + dx * s * 0.75); c.lineTo(x - dx * s * 0.6 + dy * s * 0.75, y - dy * s * 0.6 - dx * s * 0.75); c.closePath();
        if (hot > 0.2 || e.type === 'boss') c.fill(); else { c.lineWidth = 1.3; c.stroke(); }
        if (e.tti < 9) { c.font = `13px ${DIN}`; c.textAlign = 'center'; c.fillText(e.tti.toFixed(1), x - dx * 22, y - dy * 22 + 4); }
      }
      c.globalAlpha = 1;
    }
    corners(c, x, y, s, k) {
      const l = s * k;
      c.beginPath();
      for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { c.moveTo(x + a * s, y + b * (s - l)); c.lineTo(x + a * s, y + b * s); c.lineTo(x + a * (s - l), y + b * s); }
      c.stroke();
    }

    pods(c, g, cam) {
      c.textAlign = 'center';
      for (const p of g.pods) {
        const q = cam.project(p.pos), d = AK.PODS[p.kind];
        if (q.z < 1 || segHitsOrigin(cam.eye, p.pos, R)) continue;
        c.strokeStyle = c.fillStyle = d.css; c.lineWidth = 1.6;
        c.beginPath(); c.arc(q.x, q.y, 24, -Math.PI / 2, -Math.PI / 2 + (Math.PI * 2 * p.t) / 14); c.stroke();
        c.font = `13px ${FONT}`; c.fillText(d.name, q.x, q.y + 42);
      }
    }

    reticle(c, g, cam) {
      const a = g.aim, x = a.x, y = a.y, e = a.lock;
      if (e && e.alive) {
        const q = cam.project(e.pos), s = Math.max(15, e.r * cam.pxPerUnit(q.z) * 1.35);
        c.strokeStyle = c.fillStyle = GOLD; c.lineWidth = 2;
        this.corners(c, q.x, q.y, s, 0.5);
        const w = Math.max(38, s * 2), k = clamp(e.hp / e.maxHp, 0, 1);
        c.globalAlpha = 0.35; c.fillRect(q.x - w / 2, q.y - s - 10, w, 3);
        c.globalAlpha = 1; c.fillRect(q.x - w / 2, q.y - s - 10, w * k, 3);
        c.font = `12px ${FONT}`; c.textAlign = 'center';
        c.fillText(e.type === 'boss' && e.gens.length ? '装甲 展開中' : e.d.name, q.x, q.y - s - 16);
        c.strokeStyle = 'rgba(255,194,71,.4)'; c.lineWidth = 1;
        c.beginPath(); c.moveTo(x, y); c.lineTo(q.x, q.y); c.stroke();
      }
      const col = g.over ? SHU : g.noLos ? '#8d8b86' : e ? GOLD : '#fffaf0';
      c.strokeStyle = 'rgba(7,8,15,.55)'; c.lineWidth = 5;
      c.beginPath(); c.arc(x, y, 19, 0, 6.3); c.stroke();
      c.strokeStyle = 'rgba(241,235,221,.55)'; c.lineWidth = 2.5;
      c.beginPath(); c.arc(x, y, 19, 0, 6.3); c.stroke();
      // 発熱を照準の輪でも示し、視線を動かさずに済むようにする
      c.strokeStyle = g.over ? SHU : g.heat > 70 ? '#ff9a5c' : MINT;
      if (g.heat > 1) { c.beginPath(); c.arc(x, y, 19, -Math.PI / 2, -Math.PI / 2 + (Math.PI * 2 * g.heat) / 100); c.stroke(); }
      c.strokeStyle = c.fillStyle = col; c.lineWidth = 1.6;
      c.beginPath();
      for (const [i, j] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { c.moveTo(x + i * 24, y + j * 24); c.lineTo(x + i * 31, y + j * 31); }
      c.stroke();
      c.beginPath(); c.arc(x, y, 2, 0, 6.3); c.fill();
      if (g.over || g.noLos) { c.font = `12px ${FONT}`; c.textAlign = 'center'; c.fillText(g.over ? '冷却中' : '射線なし', x, y + 50); }
    }
  }
  AK.Hud = Hud;
})();
