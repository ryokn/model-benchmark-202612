// 比較トップの検証。使い方: node benchmark/verify/top.mjs [公開 URL]
// file:// とサブパス配信（引数があればその URL も）で、画面幅ごとの表示、スマホのスクロールとピンチ、5つのリンクを調べる。
import { launch, serve, save, fileUrl, DIRS, sleep } from './lib.mjs';
const b = await launch(), { srv, base, missing } = await serve(), out = { pages: {} };
const urls = { file: fileUrl('index.html'), subpath: base }; if (process.argv[2]) urls.public = process.argv[2];
const VIEW = { desktop: [1440, 900, 2, false], tablet: [820, 1180, 2, true], phone: [390, 664, 3, true], 'phone-landscape': [750, 342, 3, true] };
await Promise.all(Object.entries(urls).map(async ([kind, url]) => {
  const o = out.pages[kind] = { views: {}, games: {} };
  for (const [name, [width, height, dpr, mobile]] of Object.entries(VIEW)) {
    const p = await b.page(url, { width, height, dpr, mobile }), v = o.views[name] = {};
    if (kind === 'file') await p.shot(`top-${name}`);
    if (mobile) { // 指で上へ払うとスクロールするか
      await p.touch('touchStart', [[width / 2, height * .8]]); for (let k = 1; k <= 12; k++) { await p.touch('touchMove', [[width / 2, height * (.8 - k * .05)]]); await sleep(16); } await p.touch('touchEnd', []); await sleep(600);
      v.scrolledBySwipe = await p.ev('Math.round(scrollY)') > 0;
    }
    v.images = await p.ev(`(async () => { const a = [...document.images]; for (const i of a) { i.scrollIntoView(); i.loading = 'eager'; await i.decode().catch(() => {}); } return a.filter((i) => i.naturalWidth).length; })()`);
    v.overflowX = await p.ev('document.documentElement.scrollWidth - innerWidth');
    v.minButton = await p.ev('Math.min(...[...document.querySelectorAll(".open")].map((e) => Math.round(e.getBoundingClientRect().height)))');
    if (kind === 'file' && name === 'phone') { await p.ev('document.querySelector("li").scrollIntoView()'); await p.shot('top-phone-list'); }
    o.links = await p.ev('[...document.querySelectorAll(".open")].map((a) => a.getAttribute("href"))');
    v.log = p.log; await p.close();
  }
  // 比較トップのリンク先（ブラウザが解決した URL）を開き、ゲームの画面が出るか
  const t = await b.page(url), href = await t.ev('[...document.querySelectorAll(".open")].map((a) => a.href)'); await t.close();
  for (const [i, h] of href.entries()) { const g = await b.page(h); o.games[DIRS[i]] = { title: await g.ev('document.title'), canvas: await g.ev('document.querySelectorAll("canvas").length'), log: g.log }; await g.close(); }
}));
out.missing = missing; save('top', out); await b.close(); srv.close();
console.log(JSON.stringify(out, null, 1));
