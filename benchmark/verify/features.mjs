// 機能ごとの検証。使い方: node benchmark/verify/features.mjs <ディレクトリ>
// 起動、カメラ、射撃、ポーズ、ミュート、固有技、リサイズ、フレームレート、外部通信、保存キーを調べる。
import { launch, autoplay, save, fileUrl, START, sleep } from './lib.mjs';
const dir = process.argv[2], b = await launch(), out = { dir };
const p = await b.page(fileUrl(dir + '/index.html'), { dir });
const near = (a, c) => a.every((v, i) => Math.abs(v - c[i]) < 1e-3);
out.title = { shot: await p.shot(dir + '-title'), text: (await p.ev('document.body.innerText')).slice(0, 80), lang: await p.ev('document.documentElement.lang') };
await p.click(START[dir]);
out.started = (await p.read()).mode;
await autoplay(p, { seconds: 4 });

// カメラ
const c0 = (await p.read()).cam; await p.drag(720, 640, 160, 60); await sleep(400);
const c1 = (await p.read()).cam; await p.mouse('mouseWheel', 720, 450, 'none', 0, { deltaX: 0, deltaY: -300 }); await sleep(400);
const c2 = (await p.read()).cam;
out.camera = { before: c0, afterRightDrag: c1, afterWheel: c2, rotates: !near(c0.slice(0, 2), c1.slice(0, 2)), zooms: Math.abs(c2[2] - c1[2]) > 1e-3 };

// 音: 撃ちながら振幅の最大値を測り、ミュート後と比べる
const peak = async (ms) => { let m = 0; const t = Date.now(); while (Date.now() - t < ms) { m = Math.max(m, await p.ev('__m.peak()')); await sleep(25); } return +m.toFixed(4); };
await p.mouse('mouseMoved', 720, 250); await p.mouse('mousePressed', 720, 250, 'left', 1);
const s0 = await p.ev('__m.starts'), on = await peak(1500), s1 = await p.ev('__m.starts');
await p.key('KeyM', 'm'); await sleep(500);
const off = await peak(1500); await p.key('KeyM', 'm'); await sleep(300);
const back = await peak(1000);
await p.mouse('mouseReleased', 720, 250, 'left', 0);
out.audio = { state: await p.ev('__m.ctx && __m.ctx.state'), startsIn1500ms: s1 - s0, peakOn: on, peakMuted: off, peakUnmuted: back };

// ポーズ
await p.key('KeyP', 'p'); await sleep(300);
const p0 = await p.read(); await sleep(1200); const p1 = await p.read();
out.pause = { mode: p0.mode, frozen: p0.clock === p1.clock && p0.score === p1.score, shot: await p.shot(dir + '-pause') };
await p.key('KeyP', 'p'); await sleep(400);
const p2 = await p.read(); out.pause.resumed = p2.mode;

// 固有技のキー（Space / E）で例外が出ないか
await p.key('Space', ' '); await sleep(600); await p.key('KeyE', 'e'); await sleep(600);

// 15 秒のフレームレート（他の検証を止めた状態で、自動操縦しながら測る）
if (process.argv[3] !== 'nofps') { const r = await autoplay(p, { seconds: 15 }); out.fps = r.fps; }

// リサイズ
out.resize = [];
for (const [w, h] of [[800, 900], [1920, 1080], [480, 800], [1440, 900]]) {
  await p.size(w, h); await sleep(700);
  out.resize.push(await p.ev(`(() => { const c = [...document.querySelectorAll('canvas')].map((c) => { const r = c.getBoundingClientRect(); return [c.id, Math.round(r.width), Math.round(r.height), c.width, c.height]; }).filter((c) => c[1] > innerWidth * .6);
    const out = [...document.querySelectorAll('body *')].filter((e) => { const s = getComputedStyle(e), r = e.getBoundingClientRect(); return e.childElementCount === 0 && e.textContent.trim() && r.width && s.visibility !== 'hidden' && s.opacity !== '0' && !e.closest('svg,script,style') && (r.right > innerWidth + 1 || r.left < -1 || r.bottom > innerHeight + 1 || r.top < -1); }).map((e) => e.textContent.trim().slice(0, 20));
    return { size: [innerWidth, innerHeight], canvasFits: c.every((c) => c[1] === innerWidth && c[2] === innerHeight), canvas: c, outside: out }; })()`));
  if (w === 800) await p.shot(dir + '-800x900');
}
out.mode = (await p.read()).mode;
out.storageKeys = await p.ev('Object.keys(localStorage)');
out.log = p.log;
save('features-' + dir, out);
await b.close();
console.log(JSON.stringify(out, null, 1));
