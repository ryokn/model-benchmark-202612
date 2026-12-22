// 実時間のプレイ検証。使い方: node benchmark/verify/play.mjs <ディレクトリ> <bot|idle>
//  bot: 自動操縦で最長 6 分（ボス撃破の 5 秒後か、ゲーム終了まで）。ボスの撮影は登場 7 秒後。gpt-6-3-astra は約 6 秒で倒せたため 3 秒後
//  idle: 最初の 25 秒だけ自動操縦し、その後は無操作でゲームオーバー → 保存 → 再読み込み → リトライ
import { launch, autoplay, save, fileUrl, START, sleep } from './lib.mjs';
const [, , dir, kind] = process.argv, b = await launch(), out = { dir };
if (kind === 'bot') {
const p = await b.page(fileUrl(dir + '/index.html'), { dir });
await p.click(START[dir]);
const marks = [[20, 'play'], [60, 'play-60s']]; let bossShot = 0, bossT = 0;
out.bot = await autoplay(p, {
  seconds: 360,
  onTick: async (t, s) => {
    if (marks.length && t > marks[0][0] && s.mode === 'playing' && s.n) await p.shot(`${dir}-${marks.shift()[1]}`);
    if (s.boss && !bossT) bossT = t;
    if (s.boss && !bossShot && t > bossT + (dir === 'gpt-6-3-astra' ? 3 : 7)) { bossShot = 1; await p.shot(dir + '-boss'); }
  },
  until: (s, t, done) => done && t > done + 5,
});
out.log = p.log;
} else {
const q = await b.page(fileUrl(dir + '/index.html'), { dir });
await q.click(START[dir]);
const t0 = Date.now(), trace = []; let s, low = 0;
while (Date.now() - t0 < 360000) {
  s = await q.read();
  if (!trace.length || trace.at(-1).shield !== Math.round(s.shield) || trace.at(-1).hp !== Math.round(s.hp)) trace.push({ t: Math.round((Date.now() - t0) / 1000), shield: Math.round(s.shield), hp: Math.round(s.hp) });
  if (s.mode === 'over') break;
  // スコアを 0 以外にするため、最初の 25 秒だけ自動操縦する
  if (!low) { low = 1; await autoplay(q, { seconds: 25 }); }
  if (s.mode === 'upgrade') await q.key('Digit1', '1'); // 強化の選択待ちで止まらないようにする
  await sleep(250);
}
await sleep(1200);
const keys = '(() => { const o = {}; for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); o[k] = localStorage.getItem(k); } return o; })()';
out.idle = { overAt: s.mode === 'over' ? Math.round((Date.now() - t0) / 1000) : null, score: s.score, wave: s.wave, screen: (await q.ev('document.body.innerText')).replace(/\s+/g, ' ').slice(-260), shot: await q.shot(dir + '-over'), storage: await q.ev(keys), trace: trace.filter((x, i, a) => i < 6 || i > a.length - 6) };
if (s.mode === 'over') {
  const sel = { 'opus-5-6': '#btnAgain', 'sonnet-5-6': '#retryBtn', 'opus-5-5': '#btnRetry2', 'sonnet-5-5': '#btn-retry', 'gpt-6-3-astra': '#accept' }[dir];
  await q.click(sel); await sleep(800);
  const r = await q.read(); out.retry = { mode: r.mode, wave: r.wave, score: r.score, hp: r.hp };
}
await q.reload();
out.afterReload = { storage: await q.ev(keys), title: (await q.ev('document.body.innerText')).replace(/\s+/g, ' ').match(/.{0,12}(ハイスコア|最高記録|第.波).{0,24}/g) };
out.log = q.log;
}
save(`${kind}-${dir}`, out);
await b.close();
console.log(JSON.stringify(out, (k, v) => (k === 'trace' ? undefined : v)));
