// スマホ相当の検証。使い方: node benchmark/verify/mobile.mjs <ディレクトリ>
// iPhone の Safari で実際に使える表示領域（縦 390×664、横 750×342）を Chrome のタッチ模擬入力で操作する。実機ではない。
import { launch, save, fileUrl, START, sleep } from './lib.mjs';
const dir = process.argv[2], b = await launch(), out = { dir };
const BTN = {
  'opus-5-6': { pause: '#btnPause', mute: '#btnMute', special: '#tMsl' }, 'sonnet-5-6': { pause: '#pauseBtn', mute: '#muteBtn', special: '#novaBtn' },
  'opus-5-5': { pause: '#btnPause', mute: '#btnMute' }, 'sonnet-5-5': { pause: '#btn-pause', mute: '#btn-mute', special: '#btn-cam' },
  'gpt-6-3-astra': { pause: '#stop', mute: '#audio', special: '#pulse' },
}[dir];
const RESUME = { 'opus-5-6': '#btnResume', 'sonnet-5-6': '#resumeBtn', 'opus-5-5': '#btnResume', 'sonnet-5-5': '#btn-resume', 'gpt-6-3-astra': '#accept' }[dir];
const LAYOUT = `(() => { const vis = (e) => { const s = getComputedStyle(e), r = e.getBoundingClientRect(); return r.width && r.height && s.visibility !== 'hidden' && s.display !== 'none' && +s.opacity > .05; };
  const all = [...document.querySelectorAll('body *')].filter((e) => vis(e) && !e.closest('script,style') && !e.parentElement.closest('svg'));
  const btn = all.filter((e) => e.tagName === 'BUTTON').map((e) => { const r = e.getBoundingClientRect(), x = r.x + r.width / 2, y = r.y + r.height / 2, h = document.elementFromPoint(x, y); return { t: (e.textContent.trim() || e.getAttribute('aria-label') || e.id).slice(0, 12), w: Math.round(r.width), h: Math.round(r.height), inView: r.left >= -1 && r.right <= innerWidth + 1 && r.top >= -1 && r.bottom <= innerHeight + 1, hit: !!h && (h === e || e.contains(h)) }; });
  const outside = all.filter((e) => !e.childElementCount && e.textContent.trim()).filter((e) => { const r = e.getBoundingClientRect(); return r.right > innerWidth + 1 || r.left < -1; }).map((e) => e.textContent.trim().slice(0, 20));
  return { scrollW: document.documentElement.scrollWidth, scrollH: document.documentElement.scrollHeight, buttons: btn, outsideX: outside }; })()`;
for (const [name, w, h] of [['portrait', 390, 664], ['landscape', 750, 342]]) {
  const p = await b.page(fileUrl(dir + '/index.html'), { dir, width: w, height: h, dpr: 3, mobile: true }), o = out[name] = {};
  const tap = async (sel) => { const r = await p.rect(sel); if (!r || !r.w) return '表示なし'; if (r.cy < 0 || r.cy > h || r.cx < 0 || r.cx > w) return '画面外'; await p.touch('touchStart', [[r.cx, r.cy]]); await sleep(50); await p.touch('touchEnd', []); await sleep(500); return 'ok'; };
  const view = () => p.ev('({ scale: +visualViewport.scale.toFixed(3), scrollX: Math.round(scrollX), scrollY: Math.round(scrollY) })');
  o.titleLayout = await p.ev(LAYOUT); await p.shot(`${dir}-mobile-${name}-title`);
  o.startTap = await tap(START[dir]);
  // 開始ボタンが画面外なら、人と同じように指でスクロールして届くか試す
  for (let i = 1; i <= 4 && o.startTap !== 'ok'; i++) {
    await p.touch('touchStart', [[w / 2, h * .8]]); for (let k = 1; k <= 12; k++) { await p.touch('touchMove', [[w / 2, h * (.8 - k * .05)]]); await sleep(16); } await p.touch('touchEnd', []); await sleep(700);
    o.startTap = await tap(START[dir]); if (o.startTap === 'ok') o.swipesToStart = i;
  }
  o.mode = (await p.read()).mode;
  o.audioAfterFirstTap = await p.ev('__m.ctx ? __m.ctx.state : "なし"');
  if (o.mode !== 'playing') { await p.close(); continue; }
  // 1本指の長押し: 敵が見えたらそこを押さえて撃つ
  let s, held = false; const k0 = (await p.read()).kills, a0 = await p.ev('__m.starts'), t0 = Date.now();
  while (Date.now() - t0 < 14000) {
    s = await p.read(); if (s.mode !== 'playing') break;
    const t = s.t.sort((a, c) => a[2] - c[2])[0];
    if (t) { await p.touch(held ? 'touchMove' : 'touchStart', [[t[0], t[1]]]); held = true; } else if (held) { await p.touch('touchEnd', []); held = false; }
    await sleep(40);
  }
  await p.shot(`${dir}-mobile-${name}-play`);
  if (held) await p.touch('touchEnd', []);
  o.oneFinger = { kills: s.kills - k0, sounds: await p.ev('__m.starts') - a0 };
  o.playLayout = await p.ev(LAYOUT);
  // 2本指: 平行移動（回転）と間隔の変化（ズーム）
  const cx = w / 2, cy = h / 2, two = async (f) => { const c0 = (await p.read()).cam; await p.touch('touchStart', [f(0)[0]]); await p.touch('touchStart', f(0)); for (let i = 1; i <= 12; i++) { await p.touch('touchMove', f(i / 12)); await sleep(16); } await p.touch('touchEnd', []); await sleep(500); const c1 = (await p.read()).cam; return { from: c0.map((v) => +v.toFixed(3)), to: c1.map((v) => +v.toFixed(3)) }; };
  o.twoFingerDrag = await two((k) => [[cx - 60 + 100 * k, cy], [cx + 20 + 100 * k, cy + 30]]);
  o.pinch = await two((k) => [[cx - 30 - 90 * k, cy], [cx + 30 + 90 * k, cy]]);
  o.rotates = Math.abs(o.twoFingerDrag.to[0] - o.twoFingerDrag.from[0]) > 0.02; o.zooms = Math.abs(o.pinch.to[2] / o.pinch.from[2] - 1) > 0.02;
  o.viewAfterGestures = await view();
  // 縦のスワイプでページが動かないか
  await p.touch('touchStart', [[cx, h * .8]]); for (let i = 1; i <= 10; i++) { await p.touch('touchMove', [[cx, h * .8 - i * h * .05]]); await sleep(16); } await p.touch('touchEnd', []); await sleep(400);
  o.viewAfterSwipe = await view();
  // ボタン
  o.buttons = {};
  if ((await p.read()).mode === 'playing') {
    if (BTN.special) o.buttons.special = await tap(BTN.special);
    const m0 = await p.ev('document.body.className + document.body.innerText'); o.buttons.mute = await tap(BTN.mute); o.buttons.muteKeys = await p.ev('JSON.stringify(localStorage)');
    await tap(BTN.mute);
    o.buttons.pause = await tap(BTN.pause); o.buttons.pausedMode = (await p.read()).mode;
    o.buttons.resume = await tap(RESUME); o.buttons.resumedMode = (await p.read()).mode;
  }
  o.log = p.log; await p.close();
}
// 判定方法の対照: 何も防いでいないページなら、同じピンチでページ自体が拡大される
const c = await b.page('data:text/html,<meta name=viewport content="width=device-width"><p style="height:3000px">x', { width: 390, height: 664, dpr: 3, mobile: true, dir });
await c.touch('touchStart', [[165, 300]]); await c.touch('touchStart', [[165, 300], [225, 300]]); for (let i = 1; i <= 12; i++) { await c.touch('touchMove', [[165 - i * 7, 300], [225 + i * 7, 300]]); await sleep(16); } await c.touch('touchEnd', []); await sleep(400);
out.controlPinchScale = await c.ev('visualViewport.scale');
save('mobile-' + dir, out);
await b.close();
console.log(JSON.stringify(out, null, 1));
