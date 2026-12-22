// 実ブラウザでの自動確認: node tests/smoke.mjs [撮影先ディレクトリ]
// 互いに独立した区画を、それぞれ別の Chrome で同時に走らせる。環境変数 CHROME で実行ファイルを指定できる。
import { open, sleep } from './browser.mjs';
const shots = process.argv[2];
let fails = 0;

async function section(name, fn) {
  const log = [`[${name}]`];
  const check = (n, ok, info = '') => { if (!ok) fails++; log.push(`${ok ? 'OK  ' : 'NG  '}${n}${info === '' ? '' : ' … ' + info}`); };
  let p;
  try {
    p = await open(shots);
    await fn(p, check);
    check('WebGLエラーなし', (await p.ev('AK.renderer.gl.getError()')) === 0);
    check('コンソールのエラーと警告がゼロ', p.problems.length === 0, p.problems.slice(0, 5).join(' | '));
  } catch (e) { check('最後まで実行', false, e.message + ' ' + (p ? p.problems.join(' | ') : '')); } finally { if (p) await p.close(); }
  console.log(log.join('\n'));
}
const start = async (p) => { await p.click('#btnStart'); };

await Promise.all([
  section('起動と操作', async (p, check) => {
    const { ev, mouse, key, click, shot } = p;
    check('file:// で起動しタイトルが出る', await ev(`location.protocol==='file:' && document.body.className.includes('title') && document.getElementById('fatal').hidden`));
    await shot('01-title');
    await click('#btnHelp'); await shot('02-help');
    check('図鑑が開く', await ev(`!document.getElementById('help').hidden`));
    await key('Escape', 'Escape');
    await start(p);
    check('出撃で第一波が始まる', (await ev('AK.game.state+AK.game.wave')) === 'playing1');
    await sleep(4300); await shot('03-wave1');
    for (let i = 0; i < 70; i++) { // 実際のマウスイベントで敵を追い、左ボタンを押し続ける
      const q = await ev(`(()=>{const e=AK.game.enemies.map(e=>({q:AK.cam.project(e.pos),t:e.tti})).filter(o=>o.q.z>1&&o.q.x>20&&o.q.x<innerWidth-20&&o.q.y>20&&o.q.y<innerHeight-20).sort((a,b)=>a.t-b.t)[0];return e?[e.q.x,e.q.y]:null})()`);
      if (q) { await mouse('mouseMoved', q[0], q[1], { buttons: 1 }); if (i % 10 === 0) await mouse('mousePressed', q[0], q[1], { button: 'left', buttons: 1, clickCount: 1 }); if (i === 30) await shot('04-aim'); }
      await sleep(80);
    }
    await mouse('mouseReleased', 700, 450, { button: 'left' });
    const st = await ev('({撃破:AK.game.kills,得点:AK.game.score,発射:AK.game.fired,命中:AK.game.landed})');
    check('マウス操作で射撃し撃破と得点が入る', st.撃破 > 0 && st.得点 > 0, JSON.stringify(st));
    const cam = () => ev('[AK.cam.tYaw,AK.cam.tPitch,AK.cam.tDist]');
    const c0 = await cam(); await key('KeyD', 'd', 300); const c1 = await cam();
    await mouse('mousePressed', 700, 450, { button: 'right', buttons: 2, clickCount: 1 }); await mouse('mouseMoved', 760, 500, { buttons: 2 }); await mouse('mouseReleased', 760, 500, { button: 'right' });
    const c2 = await cam(); await mouse('mouseWheel', 700, 450, { deltaX: 0, deltaY: -240 }); await sleep(80); const c3 = await cam();
    check('カメラ: キー回転・ドラッグ回転・ズーム', c1[0] !== c0[0] && c2[1] !== c1[1] && c3[2] < c2[2]);
    await key('KeyP', 'p'); const t0 = await ev('AK.game.time'); await sleep(400);
    check('一時停止で時間が止まる', (await ev('AK.game.time')) === t0 && (await ev(`!document.getElementById('pause').hidden`)));
    await shot('05-pause');
    await key('KeyM', 'm'); check('消音を切り替えて保存する', await ev(`AK.snd.muted && JSON.parse(localStorage.getItem('opus-5-6:settings')).muted`)); await key('KeyM', 'm');
    await click('#btnResume'); check('再開できる', (await ev('document.body.className')).startsWith('playing'));
    check('音声が動いている', (await ev('AK.snd.ctx.state')) === 'running');
  }),

  section('戦闘要素', async (p, check) => {
    const { ev, key, shot } = p;
    await start(p);
    await ev(`(()=>{const g=AK.game;g.queue=[{t:1e9,type:'meteor',group:0}];for(const t of ['gunship','hunter','phantom','drone','drone','boulder']){const e=g.spawn(t,g.spawnDir());e.pos=AK.V.mul(AK.V.norm(e.pos),32);if(e.path)g.trace(e);}})()`);
    await sleep(1800); await shot('06-enemies');
    await key('Space', ' '); await sleep(500); await shot('07-missiles');
    check('誘導弾が発射され充填に入る', await ev('AK.game.missileT > 0'));
    await ev('AK.game.charge=100'); await key('KeyE', 'e'); await sleep(350); await shot('08-nova');
    check('重力波が撃てる', await ev('AK.game.charge < 60 && AK.game.enemies.every(e=>e.type!=="drone")'));
    await ev(`(()=>{const g=AK.game;for(const k in AK.PODS)g.dropPod(AK.V.mul(AK.V.norm(AK.V.add(AK.cam.dir(),AK.randDir())),21),k)})()`); await sleep(400); await shot('09-pods');
    await ev('AK.game.pods.forEach(p=>p.auto=true)'); await sleep(900);
    check('補給の効果が付く', await ev('AK.game.buff.rapid>0&&AK.game.buff.spread>0&&AK.game.buff.slow>0'));
    await ev(`(()=>{const g=AK.game;g.buff.slow=0;g.enemies=[];g.wave=5;g.spawnBoss(g.spawnDir());g.boss.pos=AK.V.mul(AK.V.norm(g.boss.pos),31)})()`); await sleep(2200); await shot('10-boss');
    check('ボス出現時にカメラが追う', await ev('(()=>{const q=AK.cam.project(AK.game.boss.pos);return q.z>0&&q.x>0&&q.x<innerWidth&&q.y>0&&q.y<innerHeight})()'));
    await ev(`(()=>{const b=AK.game.boss;b.mode='charge';b.t=b.chargeT=1.2;b.break=b.breakMax=999})()`); await sleep(2000); await shot('11-beam');
    check('ボスの主砲が防衛圏を削る', await ev('AK.game.shield < 60'));
    await ev(`(()=>{const g=AK.game,b=g.boss;b.mode='charge';b.t=b.chargeT=5;b.break=b.breakMax=30;g.damage(b.gens[0],40,b.gens[0].pos)})()`);
    check('充填中に撃ち込むと照射を阻止できる', await ev(`AK.game.boss.mode==='stun'`));
    await ev(`(()=>{const g=AK.game;g.shield=0;g.hitPlanet(20,AK.V.mul(AK.cam.dir(),10));g.hitPlanet(12,AK.V.mul(AK.V.norm(AK.V.add(AK.cam.dir(),AK.V.mul(AK.cam.right,.7))),10))})()`); await sleep(350); await shot('12-damage');
    await ev(`(()=>{const g=AK.game;for(const e of [...g.enemies])if(e.type==='gen')g.damage(e,9999,e.pos);g.boss.phase=2;g.damage(g.boss,99999,g.boss.pos)})()`); await sleep(500); await shot('13-bossdown');
    check('ボスを撃破できる', await ev('AK.game.boss===null'));
    await ev('AK.game.queue=[];AK.game.enemies=[];AK.game.waveT=5'); await sleep(3800); await shot('14-upgrade');
    check('波の後に強化を3択で出す', (await ev('AK.game.state+document.querySelectorAll(".card").length')) === 'upgrade3');
    await key('Digit1', '1'); check('強化を選ぶと次の波へ進む', (await ev('AK.game.state+AK.game.wave')) === 'playing6');
  }),

  section('終了・保存・画面サイズ', async (p, check) => {
    const { ev, key, click, shot, size, send } = p;
    await start(p); await sleep(3500);
    for (const [n, w, h, m] of [['wide', 1920, 700], ['small', 900, 560], ['phone', 390, 844, true]]) {
      await size(w, h, m); await sleep(700); await shot('15-resize-' + n);
      check(`リサイズ ${w}×${h}`, await ev(`(()=>{const r=document.getElementById('view').getBoundingClientRect(),c=AK.renderer;return r.width===innerWidth&&r.height===innerHeight&&Math.abs(c.w/c.h-innerWidth/innerHeight)<.02&&document.documentElement.scrollWidth<=innerWidth})()`));
    }
    const touch = (type, pts) => send('Input.dispatchTouchEvent', { type, touchPoints: pts.map(([x, y], id) => ({ x, y, id })) });
    await touch('touchStart', [[200, 300]]); await sleep(150);
    check('タッチで照準と射撃', await ev('AK.game.aim.fire && Math.abs(AK.game.aim.x-200)<2'));
    const y0 = await ev('AK.cam.tYaw'); await touch('touchStart', [[200, 300], [260, 420]]); await touch('touchMove', [[240, 300], [300, 420]]); await touch('touchEnd', []);
    check('2本指でカメラ回転し、離すと射撃が止まる', (await ev('AK.cam.tYaw')) !== y0 && !(await ev('AK.game.aim.fire')));
    await size(1440, 900); await sleep(200);
    await ev('AK.game.shield=0;AK.game.score=12340;AK.game.hitPlanet(500,[0,0,10])'); await sleep(1500); await shot('16-dying'); await sleep(4300); await shot('17-over');
    check('地表が尽きるとゲームオーバー', await ev(`AK.game.state==='over'&&!document.getElementById('over').hidden`));
    check('最高記録を保存する', (await ev(`JSON.parse(localStorage.getItem('opus-5-6:highscores'))[0].score`)) >= 12340);
    check('保存キーがすべて opus-5-6: で始まる', await ev(`Object.keys(localStorage).every(k=>k.startsWith('opus-5-6:'))`));
    await click('#btnAgain'); check('リトライで初期状態に戻る', await ev(`AK.game.state==='playing'&&AK.game.wave===1&&AK.game.score===0&&AK.game.hp===100`));
    await key('KeyP', 'p'); await click('#btnQuit');
    await send('Page.reload'); await sleep(2500);
    check('再読み込み後も記録が残る', (await ev(`document.querySelectorAll('#ranks li').length`)) > 0);
    await shot('18-title-ranks');
    for (const [n, w, h, m] of [['small', 900, 560], ['phone', 390, 844, true]]) { await size(w, h, m); await sleep(1500); await shot('19-title-' + n); }
    // GPU の切断と復帰
    await size(1440, 900); await start(p); await sleep(500);
    await ev(`(()=>{window.__x=AK.renderer.gl.getExtension('WEBGL_lose_context');__x.loseContext()})()`); await sleep(300);
    const held = await ev(`!document.getElementById('pause').hidden`);
    await ev('__x.restoreContext()'); await sleep(1500); await click('#btnResume'); await sleep(300);
    check('描画コンテキストが失われても復帰する', held && (await ev(`AK.game.state==='playing'&&!AK.renderer.gl.isContextLost()`)));
    p.problems.splice(0, 9, ...p.problems.filter((s) => !/CONTEXT_LOST/i.test(s)));
  }),
]);
console.log(fails ? `失敗 ${fails} 件` : 'すべて成功');
process.exit(fails ? 1 : 0);
