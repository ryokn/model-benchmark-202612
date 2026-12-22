// 自動操縦で難易度を測る: node tests/balance.mjs [試行数]
// 描画を省き、ページ内でゲームを早送りする。照準の速度・誤差・反応の遅れを変えた「並」と「上級」の2種類で遊ばせる。
import { open } from './browser.mjs';
const runs = Number(process.argv[2] || 4);
const bot = `(diff, maxWave, S) => {
  const { game: g, cam, V } = AK, dt = 1 / 60, log = [];
  const raf = window.requestAnimationFrame; window.requestAnimationFrame = () => 0;
  g.hooks = new Proxy({}, { get: () => () => {} });
  cam.tDist = cam.dist = 46; cam.shift = [0, 0]; cam.tShift = [0, 0]; cam.update(0, 1440, 900); g.start(diff);
  let think = 0, tx = 720, ty = 450, want = false, look = 0, wave = 0, hp0 = 100, t0 = 0;
  for (let i = 0; i < 60 * 60 * 25 && g.state !== 'over'; i++) {
    cam.update(dt, 1440, 900); g.updateAim();
    if (g.state === 'upgrade') { log.push([g.wave, Math.round(g.playT - t0), Math.round(g.hp), Math.round(g.shield)]); if (g.wave >= maxWave) break; t0 = g.playT; g.choose((Math.random() * g.choices.length) | 0); }
    think -= dt; look -= dt;
    if (think <= 0) {
      think = S.think; want = false;
      const vis = g.enemies.map((e) => ({ e, q: cam.project(e.pos) })).filter(({ e, q }) => e.vis > 0.5 && q.z > 1 && q.x > 10 && q.x < 1430 && q.y > 10 && q.y < 890 && !AK.segHitsOrigin(cam.eye, e.pos, 9.9) && !(e.type === 'boss' && e.gens.length));
      vis.sort((a, b) => (g.threat(b.e) + (b.e.type === 'gen' ? 0.15 : 0)) - (g.threat(a.e) + (a.e.type === 'gen' ? 0.15 : 0)));
      const top = g.topThreat();
      if (top && look <= 0 && !vis.some((v) => v.e === top) && (g.threat(top) > 0.12 || !vis.length)) { cam.lookFrom(top.pos); look = S.look; }
      const pod = g.pods.find((p) => { const q = cam.project(p.pos); return q.z > 1 && q.x > 0 && q.x < 1440 && q.y > 0 && q.y < 900; });
      if (vis[0]) { tx = vis[0].q.x + AK.rand(-S.err, S.err); ty = vis[0].q.y + AK.rand(-S.err, S.err); want = true; }
      else if (pod) { const q = cam.project(pod.pos); tx = q.x; ty = q.y; }
      if (g.missileT <= 0 && g.enemies.length > 2) g.launchMissiles();
      if (g.charge >= 100 && g.enemies.length > 4) g.fireNova();
    }
    const dx = tx - g.aim.x, dy = ty - g.aim.y, l = Math.hypot(dx, dy), m = Math.min(l, S.speed * dt);
    if (l > 1) { g.aim.x += (dx / l) * m; g.aim.y += (dy / l) * m; }
    g.aim.fire = want && !!g.aim.lock && g.heat < 88;
    g.update(dt);
  }
  window.requestAnimationFrame = raf;
  return { wave: g.wave, score: g.score, t: Math.round(g.playT), acc: Math.round((100 * g.landed) / g.fired), combo: g.maxCombo, log, bad: !Number.isFinite(g.score + g.hp + g.shield + g.heat) || g.enemies.some((e) => !e.pos.every(Number.isFinite)) };
}`;
let bad = 0;
const SKILL = { 並: { think: 0.5, err: 34, speed: 850, look: 2.4 }, 上級: { think: 0.24, err: 16, speed: 1500, look: 1.4 } };
await Promise.all(['easy', 'normal', 'hard'].flatMap((d) => Object.keys(SKILL).map((k) => [d, k])).map(async ([d, k]) => {
  const p = await open(null), out = [];
  for (let i = 0; i < runs; i++) out.push(await p.ev(`(${bot})('${d}', 30, ${JSON.stringify(SKILL[k])})`));
  await p.close();
  bad += out.filter((o) => o.bad).length + p.problems.length;
  console.log(`[${d} ${k}] 到達波 ${out.map((o) => o.wave).join(', ')} / 得点 ${out.map((o) => o.score).join(', ')} / 命中率 ${out.map((o) => o.acc + '%').join(', ')} / 最大連続 ${out.map((o) => o.combo).join(', ')}`);
  console.log('  波ごと [波, 秒, 地表, 障壁]: ' + JSON.stringify(out[0].log));
  if (p.problems.length) console.log('  ' + p.problems.join(' | '));
}));
process.exit(bad ? 1 : 0);
