// ミュート中に音が進んでいないかの確認。使い方: node benchmark/verify/mute.mjs <ディレクトリ>
// AudioContext を停止する方式では波形の最後の値が残るため、振幅だけでなく状態と再生時刻も調べる。
import { launch, save, fileUrl, START, sleep } from './lib.mjs';
const dir = process.argv[2], b = await launch(), p = await b.page(fileUrl(dir + '/index.html'), { dir });
const look = async () => { const g = () => p.ev('({ state: __m.ctx.state, time: __m.ctx.currentTime, starts: __m.starts, peak: __m.peak() })'); const a = await g(); await sleep(1500); const c = await g(); return { state: c.state, advanced: +(c.time - a.time).toFixed(2), starts: c.starts - a.starts, peak: [a.peak, c.peak] }; };
await p.click(START[dir]);
await p.mouse('mouseMoved', 720, 250); await p.mouse('mousePressed', 720, 250, 'left', 1); await sleep(500);
const out = { dir, on: await look() };
await p.key('KeyM', 'm'); await sleep(500); out.muted = await look();
await p.key('KeyM', 'm'); await sleep(500); out.unmuted = await look();
await p.mouse('mouseReleased', 720, 250, 'left', 0);
out.log = p.log; save('mute-' + dir, out); await b.close(); console.log(JSON.stringify(out));
