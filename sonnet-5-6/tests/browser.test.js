// ヘッドレス Chrome で file:// の index.html を実際に操作する確認スクリプト。
// 実行: node tests/browser.test.js [スクリーンショット保存先]
// Chrome の場所は環境変数 CHROME で上書きできる。Node 22 以降が必要。
'use strict';
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const { pathToFileURL } = require('url');

const CHROME = process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const OUT = process.argv[2] || fs.mkdtempSync(path.join(os.tmpdir(), 'ward-shots-'));
const PAGE = pathToFileURL(path.join(__dirname, '..', 'index.html')).href;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'ward-profile-'));
  const chrome = spawn(CHROME, [
    '--headless=new', '--remote-debugging-port=0', '--user-data-dir=' + profile, '--no-first-run',
    '--hide-scrollbars', '--mute-audio', '--enable-gpu', '--use-angle=metal', 'about:blank',
  ], { stdio: ['ignore', 'ignore', 'pipe'] });
  try {
    const port = await new Promise((resolve, reject) => {
      let buf = '';
      chrome.stderr.on('data', (d) => {
        buf += d;
        const m = buf.match(/DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)/);
        if (m) resolve(m[1]);
      });
      chrome.on('exit', () => reject(new Error('Chrome exited: ' + buf)));
    });
    await run(port);
  } finally {
    chrome.kill();
    await sleep(500);
    fs.rmSync(profile, { recursive: true, force: true });
  }
}

async function run(port) {
  const targets = await (await fetch('http://127.0.0.1:' + port + '/json/list')).json();
  const ws = new WebSocket(targets.find((t) => t.type === 'page').webSocketDebuggerUrl);
  await new Promise((r) => ws.addEventListener('open', r, { once: true }));
  let id = 0;
  const pending = new Map();
  const problems = [];
  ws.addEventListener('message', (e) => {
    const msg = JSON.parse(e.data);
    if (msg.id) {
      const p = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) p.reject(new Error(msg.error.message));
      else p.resolve(msg.result);
    } else if (msg.method === 'Runtime.exceptionThrown') {
      problems.push('exception: ' + JSON.stringify(msg.params.exceptionDetails).slice(0, 600));
    } else if (msg.method === 'Runtime.consoleAPICalled' && ['error', 'warning', 'assert'].includes(msg.params.type)) {
      problems.push('console.' + msg.params.type + ': ' + msg.params.args.map((a) => a.value || a.description).join(' '));
    } else if (msg.method === 'Log.entryAdded' && ['error', 'warning'].includes(msg.params.entry.level)) {
      problems.push('log.' + msg.params.entry.level + ': ' + msg.params.entry.text);
    }
  });
  const send = (method, params) => new Promise((resolve, reject) => {
    pending.set(++id, { resolve, reject });
    ws.send(JSON.stringify({ id, method, params: params || {} }));
  });
  const evaluate = async (expression) => {
    const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.text + ' ' + expression);
    return r.result.value;
  };
  const size = (width, height, mobile) => send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: !!mobile });
  const shot = async (name) => {
    const r = await send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(OUT, name + '.png'), Buffer.from(r.data, 'base64'));
  };
  const key = async (code, keyName, vk, hold) => {
    const base = { code, key: keyName, windowsVirtualKeyCode: vk };
    await send('Input.dispatchKeyEvent', Object.assign({ type: 'keyDown', text: keyName === 'Enter' ? '\r' : undefined }, base));
    if (hold) await sleep(hold);
    await send('Input.dispatchKeyEvent', Object.assign({ type: 'keyUp' }, base));
  };
  const mouse = (type, x, y, button, buttons) => send('Input.dispatchMouseEvent', { type, x, y, button: button || 'none', buttons: buttons || 0, clickCount: 1 });
  const click = async (selector) => {
    const p = await evaluate(`(() => { const r = document.querySelector('${selector}').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
    await mouse('mousePressed', p.x, p.y, 'left', 1);
    await mouse('mouseReleased', p.x, p.y, 'left', 0);
  };
  const state = () => evaluate(`(() => { const a = OG.app, g = a.game; return {
    mode: a.mode, score: g.score, wave: g.wave, hp: g.hp, shield: g.shield, enemies: g.enemies.length,
    kills: g.kills, time: g.time, yaw: a.cam.yaw, dist: a.cam.dist, muted: a.sound.muted,
    audio: a.sound.ctx ? a.sound.ctx.state : null, boss: !!g.boss }; })()`);

  // 画面内で見えている敵にカーソルを合わせて撃ち続ける
  const autoplay = async (ms) => {
    const end = Date.now() + ms;
    let pressed = false, last = { x: 640, y: 360 };
    while (Date.now() < end) {
      const p = await evaluate(`(() => { const g = OG.app.game; let best = null, min = 1e9;
        for (const e of g.enemies) { if (e.type === 'boss' && e.shielded) continue;
          const s = OG.app.project(e.pos); const r = Math.hypot(...e.pos);
          if (s.on && OG.V.segDist([0,0,0], [0,0,0], [0,0,0]) === 0 && r < min) { min = r; best = s; } }
        return best && { x: best.x, y: best.y }; })()`);
      if (p) last = p;
      else await key('KeyF', 'f', 70);
      await mouse(pressed ? 'mouseMoved' : 'mousePressed', last.x, last.y, 'left', 1);
      pressed = true;
      await sleep(120);
    }
    await mouse('mouseReleased', last.x, last.y, 'left', 0);
  };

  await send('Runtime.enable');
  await send('Log.enable');
  await send('Page.enable');
  await size(1280, 720);
  await send('Page.navigate', { url: PAGE });
  await sleep(1500);
  assert.strictEqual(await evaluate('location.protocol'), 'file:');
  assert.strictEqual((await state()).mode, 'title');
  await evaluate('localStorage.clear()');
  await shot('01-title');
  console.log('ok - file:// でタイトルが開く');

  await click('#muteBtn');
  assert.deepStrictEqual([(await state()).muted, (await state()).mode], [true, 'title']);
  await click('#muteBtn');
  assert.strictEqual((await state()).muted, false);
  console.log('ok - タイトル画面でもミュートを切り替えられる');

  await click('#startBtn');
  await sleep(2500);
  let s = await state();
  assert.strictEqual(s.mode, 'playing');
  assert.strictEqual(s.audio, 'running');
  await autoplay(9000);
  await shot('02-playing');
  s = await state();
  assert(s.kills > 0 && s.score > 0, 'kills with real mouse input: ' + JSON.stringify(s));
  console.log('ok - マウス操作で撃破できる kills=' + s.kills + ' score=' + s.score);

  const yaw = s.yaw, dist = s.dist;
  await key('KeyD', 'd', 68, 400);
  await send('Input.dispatchMouseEvent', { type: 'mouseWheel', x: 640, y: 360, deltaX: 0, deltaY: 200 });
  await sleep(200);
  s = await state();
  assert(s.yaw !== yaw && s.dist > dist);
  const yaw2 = s.yaw;
  await mouse('mousePressed', 600, 300, 'right', 2);
  await mouse('mouseMoved', 700, 320, 'right', 2);
  await mouse('mouseReleased', 700, 320, 'right', 0);
  await sleep(100);
  assert((await state()).yaw !== yaw2);
  console.log('ok - キー・ホイール・右ドラッグでカメラが動く');

  await key('KeyP', 'p', 80);
  const t0 = (await state()).time;
  await sleep(500);
  s = await state();
  assert.strictEqual(s.mode, 'paused');
  assert.strictEqual(s.time, t0);
  await shot('03-pause');
  await key('Escape', 'Escape', 27);
  await sleep(200);
  assert.strictEqual((await state()).mode, 'playing');
  await click('#pauseBtn');
  assert.strictEqual((await state()).mode, 'paused');
  await click('#resumeBtn');
  assert.strictEqual((await state()).mode, 'playing');
  console.log('ok - ポーズと再開');

  await key('KeyM', 'm', 77);
  assert.strictEqual((await state()).muted, true);
  assert.strictEqual(await evaluate("localStorage.getItem('sonnet-5-6:muted')"), '1');
  await click('#muteBtn');
  assert.strictEqual((await state()).muted, false);
  console.log('ok - ミュート切替と保存');

  // ボス戦まで進める
  await evaluate('(() => { const g = OG.app.game; g.hp = 100; g.shield = 60; g.enemies.length = 0; g.queue.length = 0; g.shots.length = 0; g.wave = 4; g.intermission = 0.2; })()');
  await sleep(6500);
  await key('KeyF', 'f', 70);
  await sleep(600);
  s = await state();
  assert(s.boss && s.wave === 5);
  await shot('04-boss-approach');
  await evaluate('(() => { const g = OG.app.game, b = g.boss; b.orbitR = 28; b.pos = OG.V.scale(OG.V.norm(b.pos), 28); g.novaCharge = 1; g.powers.spread = 10; g.dropPickup([0, 20, 6]); })()');
  await sleep(400);
  await key('KeyF', 'f', 70);
  await autoplay(3000);
  await shot('05-boss-fight');
  await key('KeyE', 'e', 69);
  await sleep(350);
  await shot('06-nova');
  console.log('ok - ボス出現・衝撃波');

  for (const [w, h, mobile, name] of [[390, 844, true, '07-portrait'], [844, 390, true, '08-landscape'], [1920, 1080, false, '09-fullhd']]) {
    await size(w, h, mobile);
    await sleep(700);
    const c = await evaluate('(() => { const c = document.getElementById("gl"); return [c.width, c.height, innerWidth, innerHeight, document.documentElement.scrollWidth]; })()');
    assert.deepStrictEqual(c.slice(0, 4), [w, h, w, h]);
    assert(c[4] <= w);
    await shot(name);
  }
  console.log('ok - リサイズ（縦・横・FHD）に追従する');
  await size(1280, 720);
  await sleep(300);

  await evaluate('(() => { const g = OG.app.game; g.score += 1234; g.shield = 0; g.damagePlanet(999, [0, 10, 0]); })()');
  await sleep(1200);
  s = await state();
  assert.strictEqual(s.mode, 'over');
  const best = await evaluate("Number(localStorage.getItem('sonnet-5-6:highscore'))");
  assert.strictEqual(best, s.score);
  await shot('10-gameover');
  await key('KeyR', 'r', 82);
  await sleep(300);
  s = await state();
  assert(s.mode === 'playing' && s.score === 0 && s.hp === 100);
  console.log('ok - ゲームオーバー、ハイスコア保存、R でリトライ');

  await evaluate('OG.app.game.damagePlanet(999, [0, 10, 0])');
  await sleep(500);
  await click('#retryBtn');
  await sleep(200);
  assert.strictEqual((await state()).mode, 'playing');
  await key('KeyP', 'p', 80);
  await click('#quitBtn');
  assert.strictEqual((await state()).mode, 'title');
  await click('#startBtn');
  await sleep(200);
  assert.strictEqual((await state()).mode, 'playing');
  console.log('ok - ボタンでのリトライとタイトル復帰');

  await send('Page.reload');
  await sleep(1500);
  assert.strictEqual(await evaluate("document.getElementById('titleBest').textContent"), best.toLocaleString('ja-JP'));
  console.log('ok - 再読み込み後もハイスコアが残る');

  await size(844, 390, true);
  await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 2 });
  const touch = (type, points) => send('Input.dispatchTouchEvent', { type, touchPoints: points.map(([x, y], i) => ({ x, y, id: i })) });
  // タッチエミュレーション中はボタンもタップで押す
  const start = await evaluate("(() => { document.getElementById('startBtn').scrollIntoView({ block: 'center' }); const r = document.getElementById('startBtn').getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()");
  await touch('touchStart', [start]);
  await touch('touchEnd', []);
  await sleep(1500);
  assert.strictEqual((await state()).mode, 'playing', 'start button responds to a tap');
  await evaluate('OG.app.game.novaCharge = 1');
  await touch('touchStart', [[600, 200]]);
  await sleep(500);
  assert.strictEqual(await evaluate('OG.app.input.touchFire'), true);
  assert(await evaluate('OG.app.game.shotCount > 0'), 'one finger fires');
  const nova = await evaluate("(() => { const r = document.getElementById('novaBtn').getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()");
  await touch('touchStart', [[600, 200], nova]);
  await sleep(200);
  assert(await evaluate('OG.app.game.novaCharge < 1'), 'nova button works while the other finger is firing');
  await touch('touchEnd', []);
  await sleep(200);
  const before = (await state()).yaw;
  await touch('touchStart', [[300, 200], [500, 200]]);
  await touch('touchMove', [[340, 200], [540, 200]]);
  await touch('touchMove', [[380, 200], [580, 200]]);
  await touch('touchEnd', []);
  await sleep(200);
  assert((await state()).yaw !== before);
  assert.strictEqual(await evaluate('OG.app.input.touchFire'), false);
  console.log('ok - タッチで射撃・衝撃波・視点回転ができる');
  await send('Emulation.setTouchEmulationEnabled', { enabled: false });
  await size(1280, 720);

  const names = ['fire', 'hit', 'deflect', 'explode', 'shield', 'shieldBreak', 'shieldUp', 'planet', 'power', 'wave', 'clear', 'boss', 'charge', 'enemyFire', 'shotDown', 'overheat', 'nova', 'gameOver', 'ui'];
  await evaluate(`${JSON.stringify(names)}.forEach((n) => { OG.app.sound.last = {}; OG.app.sound.play(n, 2); })`);
  console.log('ok - 全効果音を例外なく再生できる');

  // 1フレームの所要時間を測る（ヘッドレス環境の参考値）
  await key('KeyP', 'p', 80);
  await click('#quitBtn');
  await click('#startBtn');
  await sleep(4000);
  const fps = await evaluate('new Promise((res) => { let n = 0; const t0 = performance.now(); const f = () => { n++; if (performance.now() - t0 < 3000) requestAnimationFrame(f); else res(n / 3); }; requestAnimationFrame(f); })');
  console.log('fps(参考)=' + fps.toFixed(1));

  ws.close();
  assert.deepStrictEqual(problems, [], 'console errors/warnings');
  console.log('ok - コンソールのエラーと警告は 0 件');
  console.log('screenshots: ' + OUT);
}

main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
