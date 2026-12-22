// 検証用の共通処理: ヘッドレス Chrome の起動、各ゲームの状態の読み取り、自動操縦。
// ゲームの内部状態は読むだけで、操作はすべて実際のマウス・キー・タッチ入力で行う。
import { spawn } from 'node:child_process';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
export const DIRS = ['opus-5-6', 'sonnet-5-6', 'opus-5-5', 'sonnet-5-5', 'gpt-6-3-astra'];
export const START = { 'opus-5-6': '#btnStart', 'sonnet-5-6': '#startBtn', 'opus-5-5': '#btnStart', 'sonnet-5-5': '#btn-start', 'gpt-6-3-astra': '#start' };
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const fileUrl = (p) => pathToFileURL(path.join(ROOT, p)).href;
export const SHOTS = path.join(ROOT, 'benchmark/screenshots');
const CHROME = process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

// GitHub Pages と同じサブパスで配信する。サブパスの外を指すリンクは 404 になり missing に残る。
export async function serve() {
  const SUB = '/model-benchmark-202612/', TYPE = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.jpg': 'image/jpeg' }, missing = [];
  const srv = http.createServer((q, r) => {
    const u = decodeURIComponent(new URL(q.url, 'http://x').pathname), f = path.join(ROOT, u.slice(SUB.length));
    const file = u.endsWith('/') ? path.join(f, 'index.html') : f;
    if (!u.startsWith(SUB) || !file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { missing.push(u); r.writeHead(404); return r.end(); }
    r.writeHead(200, { 'content-type': TYPE[path.extname(file)] || 'application/octet-stream' }); fs.createReadStream(file).pipe(r);
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  return { srv, missing, base: `http://127.0.0.1:${srv.address().port}${SUB}` };
}

export function save(name, data) {
  const dir = path.join(ROOT, 'benchmark/results');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, name + '.json'), JSON.stringify(data, null, 1) + '\n');
}

// ページの読み込み前に入れる計測: フレーム数、音の振幅と発音回数
export const PROBE = `(() => {
  const m = window.__m = { frames: 0, starts: 0, ctx: null, an: null };
  const f = () => { m.frames++; requestAnimationFrame(f); }; requestAnimationFrame(f);
  if (!window.AudioNode) return;
  const connect = AudioNode.prototype.connect;
  AudioNode.prototype.connect = function (d, ...a) {
    if (d instanceof AudioDestinationNode) {
      if (!m.an || m.ctx !== this.context) { m.ctx = this.context; m.an = this.context.createAnalyser(); m.an.fftSize = 2048; }
      connect.call(this, m.an);
    }
    return connect.call(this, d, ...a);
  };
  for (const C of [AudioScheduledSourceNode, window.AudioBufferSourceNode]) {
    const s = C.prototype.start;
    C.prototype.start = function (...a) { m.starts++; return s.apply(this, a); };
  }
  m.peak = () => { if (!m.an) return 0; const b = new Float32Array(2048); m.an.getFloatTimeDomainData(b); let p = 0; for (const v of b) p = Math.max(p, Math.abs(v)); return p; };
})();`;

// 各ゲームの状態を同じ形にそろえて返す。t は画面上で撃てる目標 [x, y, 惑星からの距離, 補給か]
const COMMON = `
  const hyp = (a) => Math.hypot(a[0], a[1], a[2]);
  const hidden = (a, b, r) => { const d = [b[0]-a[0], b[1]-a[1], b[2]-a[2]], l = d[0]*d[0]+d[1]*d[1]+d[2]*d[2]; const t = Math.max(0, Math.min(1, -(a[0]*d[0]+a[1]*d[1]+a[2]*d[2]) / l)); return Math.hypot(a[0]+d[0]*t, a[1]+d[1]*t, a[2]+d[2]*t) < r; };
  const on = (p) => p.x > 4 && p.x < innerWidth - 4 && p.y > 4 && p.y < innerHeight - 4;`;
export const READ = {
  'opus-5-6': `() => { ${COMMON} const g = AK.game, c = AK.cam, t = [];
    for (const e of g.enemies) { if (!e.alive || e.vis < .5 || (e.type === 'boss' && e.gens.length)) continue; const p = c.project(e.pos); if (p.z > 1 && on(p) && !hidden(c.eye, e.pos, 9.9)) t.push([p.x, p.y, hyp(e.pos) / 10, 0]); }
    for (const e of g.pods) { const p = c.project(e.pos); if (!e.taken && p.z > 1 && on(p) && !hidden(c.eye, e.pos, 10)) t.push([p.x, p.y, 1, 1]); }
    return { mode: !document.getElementById('pause').hidden ? 'paused' : g.state === 'dying' ? 'playing' : g.state, wave: g.wave, score: g.score, hp: g.hp, shield: g.shield, combo: g.combo, kills: g.kills, shots: g.fired, types: g.enemies.map((e) => e.type), boss: !!g.boss, power: [...Object.keys(g.buff).filter((k) => g.buff[k] > 0), ...Object.keys(g.taken).map((k) => '強化:' + k)], cam: [c.tYaw, c.tPitch, c.tDist], clock: g.time, n: g.enemies.length, t }; }`,
  'sonnet-5-6': `() => { ${COMMON} const a = OG.app, g = a.game, k = a.cam, t = [], cp = Math.cos(k.pitch), eye = [k.dist*cp*Math.sin(k.yaw), k.dist*Math.sin(k.pitch), k.dist*cp*Math.cos(k.yaw)];
    for (const e of [...g.enemies, ...g.shots, ...g.pickups]) { if (e.dead || (e.type === 'boss' && e.shielded)) continue; const p = a.project(e.pos); if (p.on && on(p) && !hidden(eye, e.pos, 10)) t.push([p.x, p.y, hyp(e.pos) / 10, e.kind === 'pickup' ? 1 : 0]); }
    return { mode: a.mode, wave: g.wave, score: g.score, hp: g.hp, shield: g.shield, combo: g.combo, kills: g.kills, shots: g.shotCount, types: g.enemies.map((e) => e.type), boss: !!g.boss, power: Object.keys(g.powers).filter((k) => g.powers[k] > 0), cam: [k.yaw, k.pitch, k.dist], clock: g.time, n: g.enemies.length, t }; }`,
  'opus-5-5': `() => { ${COMMON} const g = __aegis.G, c = __aegis.cam, t = [], dot = (a, b) => a[0]*b[0]+a[1]*b[1]+a[2]*b[2], f = innerHeight / 2 / Math.tan(55 * Math.PI / 360);
    const pr = (q) => { const d = [q[0]-c.pos[0], q[1]-c.pos[1], q[2]-c.pos[2]], z = dot(d, c.fwd); return { z, x: innerWidth / 2 + dot(d, c.right) / z * f, y: innerHeight / 2 - dot(d, c.up) / z * f }; };
    for (const e of [...g.enemies, ...g.bolts, ...g.powerups]) { if (e.dead) continue; const p = pr(e.pos); if (p.z > .1 && on(p) && !hidden(c.pos, e.pos, 3)) t.push([p.x, p.y, hyp(e.pos) / 3, g.powerups.includes(e) ? 1 : 0]); }
    return { mode: g.state === 'dying' ? 'playing' : g.state, wave: g.wave, score: g.score, hp: g.hp, shield: g.shield, combo: g.combo, kills: g.kills, shots: g.bullets.length, types: g.enemies.map((e) => e.type), boss: !!g.boss, power: ['rapidT', 'spreadT', 'droneT'].filter((k) => g[k] > 0), cam: [c.tyaw, c.tpitch, c.tdist], clock: g.time, n: g.enemies.length, t }; }`,
  'sonnet-5-5': `() => { ${COMMON} const g = __orbital.G, c = R3.cam, t = [], eye = [c.x, c.y, c.z];
    for (const e of [...g.enemies, ...g.eb, ...g.items]) { if (e.dead || !R3.project(e.x, e.y, e.z)) continue; const p = { x: R3.P.x, y: R3.P.y }, q = [e.x, e.y, e.z]; if (on(p) && !hidden(eye, q, 100)) t.push([p.x, p.y, hyp(q) / 100, g.items.includes(e) ? 1 : 0]); }
    return { mode: { play: 'playing', dying: 'playing', pause: 'paused' }[g.state] || g.state, wave: g.wave, score: g.score, hp: g.hp, shield: g.shield, combo: g.combo, kills: g.kills, shots: g.pb.length, types: g.enemies.map((e) => e.kind), boss: g.enemies.some((e) => e.kind === 'boss'), power: Object.keys(g.buffs).filter((k) => g.buffs[k] > 0), cam: [c.tyaw, c.tpitch, c.tdist], clock: g.t, n: g.enemies.length, t }; }`,
  'gpt-6-3-astra': `() => { const t = mode === 'play' ? enemies.map((e) => { const p = marker(e); return [p.x, p.y, e.r, 0]; }) : [];
    return { mode: { play: 'playing', pause: 'paused', end: 'over' }[mode] || mode, wave: wave || 0, score: score || 0, hp: hp || 0, shield: shield || 0, combo: combo || 0, kills: kills || 0, shots: shots.length, types: enemies.map((e) => types[e.type].name), boss: enemies.some((e) => e.type === 3), power: power > 0 ? ['火力強化'] : [], cam: [yaw, pitch, zoom], clock: time, n: enemies.length, t }; }`,
};

export async function launch() {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'bench-verify-'));
  const proc = spawn(CHROME, ['--headless=new', '--remote-debugging-port=0', '--user-data-dir=' + profile, '--no-first-run', '--use-mock-keychain', '--mute-audio', 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
  const url = await new Promise((res) => { let b = ''; proc.stderr.on('data', (d) => { b += d; const m = b.match(/ws:\/\/\S+/); if (m) res(m[0]); }); });
  const ws = new WebSocket(url);
  await new Promise((r) => { ws.onopen = r; });
  let n = 0; const wait = new Map(), handlers = [];
  const send = (method, params = {}, sessionId, ms = 20000) => new Promise((res, rej) => {
    const id = ++n, timer = setTimeout(() => { wait.delete(id); rej(new Error('timeout: ' + method)); }, ms);
    wait.set(id, (m) => { clearTimeout(timer); if (m.error) rej(new Error(method + ': ' + m.error.message)); else res(m.result); });
    ws.send(JSON.stringify({ id, method, params, sessionId }));
  });
  ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id) { wait.get(m.id)?.(m); wait.delete(m.id); } else for (const h of handlers) h(m); };

  async function page(url, { width = 1440, height = 900, dpr = 2, mobile = false, dir } = {}) {
    const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
    const { sessionId: s } = await send('Target.attachToTarget', { targetId, flatten: true });
    const log = { errors: [], warnings: [], external: [] };
    handlers.push((m) => {
      if (m.sessionId !== s) return;
      const p = m.params;
      if (m.method === 'Runtime.exceptionThrown') log.errors.push('例外: ' + (p.exceptionDetails.exception?.description || p.exceptionDetails.text).slice(0, 300));
      if (m.method === 'Runtime.consoleAPICalled' && (p.type === 'error' || p.type === 'warning')) log[p.type === 'error' ? 'errors' : 'warnings'].push(p.args.map((a) => a.value ?? a.description).join(' ').slice(0, 300));
      if (m.method === 'Log.entryAdded' && (p.entry.level === 'error' || p.entry.level === 'warning')) log[p.entry.level === 'error' ? 'errors' : 'warnings'].push((p.entry.text + ' ' + (p.entry.url || '')).slice(0, 300));
      if (m.method === 'Network.requestWillBeSent' && !/^(file|data|blob):/.test(p.request.url) && !p.request.url.startsWith('http://127.0.0.1')) log.external.push(p.request.url);
    });
    const S = (method, params, ms) => send(method, params, s, ms);
    for (const d of ['Page', 'Runtime', 'Log', 'Network']) await S(d + '.enable');
    await S('Emulation.setFocusEmulationEnabled', { enabled: true });
    const size = (w, h, r = dpr) => S('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: r, mobile });
    await size(width, height);
    if (mobile) {
      await S('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
      await S('Emulation.setUserAgentOverride', { userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1' });
    }
    await S('Page.addScriptToEvaluateOnNewDocument', { source: PROBE });
    await S('Page.navigate', { url });
    await sleep(1500);
    const ev = async (expression) => { const r = await S('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result.value; };
    const mouse = (type, x, y, button = 'none', buttons = 0, extra = {}) => S('Input.dispatchMouseEvent', { type, x, y, button, buttons, clickCount: type === 'mouseMoved' ? 0 : 1, ...extra });
    const rect = (sel) => ev(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (!e) return null; const r = e.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height, cx: r.x + r.width / 2, cy: r.y + r.height / 2 }; })()`);
    const key = async (code, k, hold = 60) => { const vk = { Space: 32, Escape: 27, Enter: 13, ArrowLeft: 37, ArrowRight: 39 }[code] || k.toUpperCase().charCodeAt(0); const o = { code, key: k, windowsVirtualKeyCode: vk }; await S('Input.dispatchKeyEvent', { type: 'keyDown', ...(k.length === 1 ? { text: k } : {}), ...o }); await sleep(hold); await S('Input.dispatchKeyEvent', { type: 'keyUp', ...o }); };
    return {
      log, S, ev, mouse, rect, key, size,
      read: () => ev(`(${READ[dir]})()`),
      reload: async () => { await S('Page.reload'); await sleep(1500); },
      click: async (sel) => { const r = await rect(sel); if (!r || !r.w) throw new Error('押せない: ' + sel); await mouse('mouseMoved', r.cx, r.cy); await mouse('mousePressed', r.cx, r.cy, 'left', 1); await mouse('mouseReleased', r.cx, r.cy, 'left', 0); await sleep(300); },
      touch: (type, pts) => S('Input.dispatchTouchEvent', { type, touchPoints: pts.map(([x, y], id) => ({ x, y, id })) }),
      drag: async (x0, y0, dx, dy) => { await mouse('mouseMoved', x0, y0); await mouse('mousePressed', x0, y0, 'right', 2); for (let i = 1; i <= 8; i++) { await mouse('mouseMoved', x0 + dx * i / 8, y0 + dy * i / 8, 'right', 2); await sleep(16); } await mouse('mouseReleased', x0 + dx, y0 + dy, 'right', 0); },
      shot: async (name) => {
        fs.mkdirSync(SHOTS, { recursive: true });
        for (let i = 0; i < 3; i++) {
          try { const r = await S('Page.captureScreenshot', { format: 'jpeg', quality: 82 }, 8000); fs.writeFileSync(path.join(SHOTS, name + '.jpg'), Buffer.from(r.data, 'base64')); return name + '.jpg'; } catch (e) { if (i === 2) return '撮影失敗: ' + e.message; }
        }
      },
      close: () => send('Target.closeTarget', { targetId }),
    };
  }
  return { page, close: async () => { await send('Browser.close').catch(() => {}); proc.kill(); await sleep(300); fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5 }); } };
}

// 全ゲーム共通の自動操縦。左ボタンの長押しで惑星に近い敵から撃ち、撃てる敵が見えなければ右ドラッグで視点を回す。
// 必殺技などゲーム固有の機能は使わない。強化の選択画面（opus-5-6 だけにある）では先頭を選ぶ。
export async function autoplay(p, { seconds, onTick, until }) {
  const t0 = Date.now(), trace = [], seen = new Set(), powers = new Set();
  let down = false, blind = 0, last = [720, 450], maxCombo = 0, nextTrace = 0, s, bossAt = 0, bossDone = false;
  const f0 = await p.ev('__m.frames');
  while ((Date.now() - t0) / 1000 < seconds) {
    s = await p.read();
    const t = (Date.now() - t0) / 1000;
    s.types.forEach((x) => seen.add(x)); s.power.forEach((x) => powers.add(x)); maxCombo = Math.max(maxCombo, s.combo);
    if (s.boss && !bossAt) bossAt = t;
    if (bossAt && !s.boss && s.mode === 'playing' && s.hp > 0) bossDone = bossDone || t;
    if (t >= nextTrace) { trace.push({ t: Math.round(t), wave: s.wave, hp: Math.round(s.hp), shield: Math.round(s.shield), score: s.score, combo: s.combo }); nextTrace += 5; }
    if (onTick) await onTick(t, s);
    if (s.mode === 'over' || (until && until(s, t, bossDone))) break;
    if (s.mode === 'upgrade') { if (down) { await p.mouse('mouseReleased', ...last, 'left', 0); down = false; } await sleep(700); await p.key('Digit1', '1'); await sleep(200); continue; }
    const target = s.t.sort((a, b) => b[3] - a[3] || a[2] - b[2])[0];
    if (target) {
      blind = 0; last = [target[0], target[1]];
      await p.mouse('mouseMoved', ...last, down ? 'left' : 'none', down ? 1 : 0);
      if (!down) { await p.mouse('mousePressed', ...last, 'left', 1); down = true; }
    } else {
      if (down) { await p.mouse('mouseReleased', ...last, 'left', 0); down = false; }
      if (s.n && ++blind > 12) { blind = 0; await p.drag(720, 450, 280, 0); }
    }
    await sleep(30);
  }
  if (down) await p.mouse('mouseReleased', ...last, 'left', 0);
  const secs = (Date.now() - t0) / 1000;
  return { seconds: Math.round(secs), fps: Math.round((await p.ev('__m.frames') - f0) / secs), end: { mode: s.mode, wave: s.wave, score: s.score, hp: Math.round(s.hp), kills: s.kills }, maxCombo, enemyTypes: [...seen], powers: [...powers], bossAppearedAt: Math.round(bossAt) || null, bossClearedAt: Math.round(bossDone) || null, trace };
}
