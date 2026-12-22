// Chrome を DevTools Protocol で直接動かす最小限の補助。外部パッケージ不要（Node 22 以上）
import { spawn } from 'node:child_process';
import { mkdtempSync, writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const root = join(dirname(fileURLToPath(import.meta.url)), '..');

export async function open(shots, { w = 1440, h = 900, dpr = 1, wait = 2500 } = {}) {
  if (shots) mkdirSync(shots, { recursive: true });
  const profile = mkdtempSync(join(tmpdir(), 'orbit-smoke-'));
  const chrome = spawn(process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', [
    '--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--window-size=1440,1000', '--no-first-run', '--autoplay-policy=no-user-gesture-required', '--mute-audio', 'about:blank',
  ], { stdio: ['ignore', 'ignore', 'pipe'] });
  const wsUrl = await new Promise((res, rej) => {
    let s = '';
    chrome.stderr.on('data', (d) => { s += d; const m = s.match(/ws:\/\/\S+/); if (m) res(m[0]); });
    chrome.on('error', rej);
    setTimeout(() => rej(new Error('Chrome が起動しません')), 20000).unref();
  });
  const list = await (await fetch(`http://127.0.0.1:${new URL(wsUrl).port}/json`)).json();
  const ws = new WebSocket(list.find((t) => t.type === 'page').webSocketDebuggerUrl);
  await new Promise((r) => (ws.onopen = r));
  let id = 0;
  const pending = new Map(), problems = [];
  ws.onmessage = (m) => {
    const d = JSON.parse(m.data);
    if (d.id) { const f = pending.get(d.id); pending.delete(d.id); if (f) f(d); return; }
    if (d.method === 'Runtime.exceptionThrown') problems.push(d.params.exceptionDetails.exception?.description || d.params.exceptionDetails.text);
    if (d.method === 'Runtime.consoleAPICalled' && ['error', 'warning', 'assert'].includes(d.params.type)) problems.push(d.params.args.map((a) => a.value || a.description).join(' '));
    if (d.method === 'Log.entryAdded' && ['error', 'warning'].includes(d.params.entry.level)) problems.push(d.params.entry.text);
  };
  const send = (method, params = {}) => new Promise((r, no) => {
    const n = ++id, t = setTimeout(() => { pending.delete(n); no(new Error(method + ' が20秒以内に返りません')); }, 20000);
    pending.set(n, (v) => { clearTimeout(t); r(v); });
    ws.send(JSON.stringify({ id: n, method, params }));
  });
  const ev = async (expression) => {
    const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (r.error) throw new Error(r.error.message);
    if (r.result.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description);
    return r.result.result.value;
  };
  const mouse = (type, x, y, o = {}) => send('Input.dispatchMouseEvent', { type, x, y, button: 'none', ...o });
  const p = {
    send, ev, mouse, problems,
    shot: async (name) => { if (shots) writeFileSync(join(shots, name + '.png'), Buffer.from((await send('Page.captureScreenshot')).result.data, 'base64')); },
    key: async (code, k, hold = 40) => { const a = { code, key: k, windowsVirtualKeyCode: k.length === 1 ? k.toUpperCase().charCodeAt(0) : 27 }; await send('Input.dispatchKeyEvent', { type: 'keyDown', ...a }); await sleep(hold); await send('Input.dispatchKeyEvent', { type: 'keyUp', ...a }); },
    click: async (sel) => {
      const [x, y] = await ev(`(()=>{const r=document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2]})()`);
      await mouse('mouseMoved', x, y); await mouse('mousePressed', x, y, { button: 'left', buttons: 1, clickCount: 1 }); await mouse('mouseReleased', x, y, { button: 'left', clickCount: 1 }); await sleep(120);
    },
    size: async (cw, ch, mobile = false) => { await send('Emulation.setTouchEmulationEnabled', { enabled: mobile, maxTouchPoints: mobile ? 5 : 1 }); await send('Emulation.setDeviceMetricsOverride', { width: cw, height: ch, deviceScaleFactor: mobile ? 2 : 1, mobile }); },
    close: async () => { ws.close(); chrome.kill(); await sleep(400); try { rmSync(profile, { recursive: true, force: true }); } catch { /* 終了処理中のロックは無視 */ } },
  };
  for (const d of ['Runtime', 'Log', 'Page']) await send(d + '.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: dpr, mobile: false });
  await send('Page.navigate', { url: pathToFileURL(join(root, 'index.html')).href });
  await sleep(wait);
  return p;
}
