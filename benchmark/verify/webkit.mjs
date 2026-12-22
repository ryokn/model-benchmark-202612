// WebKit（Safari と同系のエンジン）での検証。GitHub Pages と同じサブパスで配信し、比較トップのリンクから各ゲームを開く。
// 使い方: PLAYWRIGHT=<playwright の index.mjs> node benchmark/verify/webkit.mjs   （npm i playwright && npx playwright install webkit が必要）
import path from 'node:path';
import { serve, ROOT, DIRS, START, READ, PROBE, SHOTS, save, sleep } from './lib.mjs';
const { webkit } = await import(process.env.PLAYWRIGHT || 'playwright');
const { srv, base, missing } = await serve();
const out = { results: {} };
const run = async (dir) => {
  const o = out.results[dir] = {}, b = await webkit.launch(); // 前面のページしか入力を受けないので、ゲームごとに分ける
  out.version = b.version();
  for (const [name, w, h] of [['portrait', 390, 664], ['landscape', 750, 342]]) {
    const c = await b.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: 'ja-JP' });
    await c.addInitScript(PROBE);
    const top = await c.newPage(), errors = []; top.on('console', (m) => m.type() === 'error' && errors.push('トップ: ' + m.text())); top.on('pageerror', (e) => errors.push('トップ: ' + e.message));
    await top.goto(base);
    const [p] = await Promise.all([c.waitForEvent('page'), top.locator(`a[href^="${dir}/"], a[href^="./${dir}/"]`).first().tap()]);
    p.on('console', (m) => m.type() === 'error' && errors.push(m.text())); p.on('pageerror', (e) => errors.push(e.message));
    await p.waitForLoadState(); await sleep(1500);
    const r = o[name] = { url: p.url().replace(/:\d+/, '') };
    try {
      await p.locator(START[dir]).tap({ timeout: 5000 }); await sleep(3500);
      let s = await p.evaluate(`(${READ[dir]})()`); r.mode = s.mode; r.audio = await p.evaluate('__m.ctx ? __m.ctx.state : "なし"');
      const f0 = await p.evaluate('__m.frames'), k0 = s.kills, a0 = await p.evaluate('__m.starts');
      // Playwright のタッチは一瞬で離れるタップしか出せない。長押しの射撃は、ページ内で合成したタッチイベントで調べる
      await p.evaluate(`(() => { Element.prototype.setPointerCapture = () => {}; let el = null;
        window.__hold = (type, x, y) => { if (type === 'start') el = document.elementFromPoint(x, y); if (!el) return;
          const o = { bubbles: true, cancelable: true, clientX: x, clientY: y, pointerId: 77, pointerType: 'touch', isPrimary: true, button: type === 'move' ? -1 : 0, buttons: type === 'end' ? 0 : 1 };
          el.dispatchEvent(new PointerEvent({ start: 'pointerdown', move: 'pointermove', end: 'pointerup' }[type], o));
          const e = new Event('touch' + type, { bubbles: true, cancelable: true }), t = { identifier: 77, clientX: x, clientY: y, target: el }; e.touches = type === 'end' ? [] : [t]; e.changedTouches = [t]; el.dispatchEvent(e); }; })()`);
      let down = false, at = [0, 0];
      for (const t0 = Date.now(); Date.now() - t0 < 12000;) {
        s = await p.evaluate(`(${READ[dir]})()`); const t = s.mode === 'playing' && s.t.sort((x, y) => x[2] - y[2])[0];
        if (t) { at = [t[0], t[1]]; await p.evaluate(`__hold('${down ? 'move' : 'start'}', ${at})`); down = true; } else if (down) { await p.evaluate(`__hold('end', ${at})`); down = false; }
        await sleep(40);
      }
      r.fps = Math.round((await p.evaluate('__m.frames') - f0) / 12); r.kills = s.kills - k0; r.sounds = await p.evaluate('__m.starts') - a0; r.view = await p.evaluate('[visualViewport.scale, scrollX, scrollY]');
      await p.screenshot({ path: path.join(SHOTS, `${dir}-webkit-${name}.jpg`), type: 'jpeg', quality: 80 });
    } catch (e) { r.failed = e.message.split('\n')[0]; await p.screenshot({ path: path.join(SHOTS, `${dir}-webkit-${name}.jpg`), type: 'jpeg', quality: 80 }); }
    r.errors = errors; await c.close();
  }
  await b.close();
};
await Promise.all(DIRS.map(run));
out.missing = missing; save('webkit', out); srv.close();
console.log(JSON.stringify(out, null, 1));
