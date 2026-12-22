// ゲームロジックの自動テスト。実行: node tests/sim.test.js
'use strict';
const assert = require('assert');
require('../js/math.js');
require('../js/game.js');
const { Game, CFG, V, POWERS } = globalThis.OG;

function seeded(seed) {
  let s = seed;
  return () => ((s = (s * 16807) % 2147483647) / 2147483647);
}

// 惑星に近い敵から順に狙う自動操縦。reaction 秒ごとに標的を選び直す
function bot(game, state, dt, reaction) {
  state.wait -= dt;
  let target = game.findTarget(state.id);
  if (!target || state.wait <= 0) {
    state.wait = reaction;
    let best = Infinity;
    target = null;
    for (const e of game.enemies) {
      if (e.type === 'boss' && e.shielded) continue;
      const score = V.len(e.pos) + (e.type === 'boss' ? 10 : 0);
      if (score < best) { best = score; target = e; }
    }
    if (!target) target = game.pickups[0] || game.shots[0] || null;
    state.id = target ? target.id : 0;
  }
  return { firing: !!target, aimPoint: target ? target.pos : [0, 14, 0], lockId: state.id, nova: game.enemies.length > 6 };
}

function play(seed, reaction, maxSeconds) {
  const game = new Game(seeded(seed));
  const state = { id: 0, wait: 0 };
  const seen = {};
  const types = new Set();
  const dt = 1 / 60;
  for (let t = 0; t < maxSeconds && game.state === 'playing'; t += dt) {
    game.update(dt, reaction === null ? {} : bot(game, state, dt, reaction));
    for (const e of game.events.splice(0)) seen[e.type] = (seen[e.type] || 0) + 1;
    for (const e of game.enemies) {
      types.add(e.type);
      assert(e.pos.every(Number.isFinite), 'enemy position is finite: ' + e.type);
    }
    assert(Number.isFinite(game.score) && Number.isFinite(game.hp) && Number.isFinite(game.shield));
    assert(game.shield >= 0 && game.shield <= CFG.maxShield && game.hp <= CFG.maxHp);
    assert(game.bolts.length < 400 && game.enemies.length < 200, 'object counts stay bounded');
  }
  return { game, seen, types };
}

let passed = 0;
function test(name, fn) {
  fn();
  passed++;
  console.log('ok - ' + name);
}

test('何もしないとシールド、HPの順に削れてゲームオーバーになる', () => {
  const { game, seen } = play(1, null, 600);
  assert.strictEqual(game.state, 'over');
  assert.strictEqual(game.hp, 0);
  assert(seen.impact > 0 && seen.gameOver === 1);
  console.log('    wave=' + game.wave + ' time=' + game.time.toFixed(0) + 's');
});

test('自動操縦でボスを倒し、全敵種が出現する', () => {
  const results = [2, 3, 4, 5].map((seed) => play(seed, 0.25, 900));
  for (const r of results) {
    console.log('    wave=' + r.game.wave + ' state=' + r.game.state + ' time=' + r.game.time.toFixed(0) + 's score=' + r.game.score + ' combo=' + r.game.maxCombo + ' bossDown=' + (r.seen.bossDown || 0));
  }
  assert(results.some((r) => r.seen.bossDown >= 1), 'boss defeated at least once');
  const types = new Set(results.flatMap((r) => [...r.types]));
  for (const t of ['meteor', 'shard', 'spiral', 'charger', 'gunship', 'boss', 'node']) assert(types.has(t), 'spawned ' + t);
  assert(results.every((r) => r.game.maxCombo >= 5));
});

test('反応の遅い自動操縦でも序盤は突破できる', () => {
  const results = [6, 7, 8, 9].map((seed) => play(seed, 0.9, 900));
  console.log('    waves=' + results.map((r) => r.game.wave).join(','));
  assert(results.every((r) => r.game.wave >= 3));
});

test('母艦は発生器がある間は傷つかず、全部壊すと傷つく', () => {
  const game = new Game(seeded(10));
  game.wave = 5;
  game.spawnBoss([0, 0, 1]);
  const boss = game.boss;
  game.damageEnemy(boss, 10);
  assert.strictEqual(boss.hp, boss.maxHp);
  for (const n of game.enemies.filter((e) => e.type === 'node')) game.damageEnemy(n, 999);
  assert.strictEqual(boss.shielded, false);
  game.damageEnemy(boss, 10);
  assert.strictEqual(boss.hp, boss.maxHp - 10);
});

test('撃ち続けるとオーバーヒートし、冷えると撃てるようになる', () => {
  const game = new Game(seeded(11));
  const fire = { firing: true, aimPoint: [0, 14, 20] };
  for (let i = 0; i < 60 * 10 && !game.overheated; i++) game.update(1 / 60, fire);
  assert(game.overheated);
  for (let i = 0; i < 60 * 3; i++) game.update(1 / 60, {});
  assert(!game.overheated);
});

test('パワーアップはすべて効果がある', () => {
  for (const power of Object.keys(POWERS)) {
    const game = new Game(seeded(12));
    game.hp = 30;
    game.shield = 5;
    game.collect({ power, pos: [0, 20, 0], dead: false });
    if (power === 'repair') assert(game.hp > 30);
    else if (power === 'shield') assert.strictEqual(game.shield, CFG.maxShield);
    else assert(game.powers[power] > 0);
  }
});

test('衝撃波は敵と敵弾を一掃し、ゲージを消費する', () => {
  const game = new Game(seeded(13));
  game.intermission = 999;
  game.spawn('spiral', [0, 0, 30], { dir: [0, 0, 1], axis: [0, 1, 0], orbitR: 30, turn: 0 });
  game.fireShot([0, 0, 30], 0);
  game.novaCharge = 1;
  game.update(1 / 60, { nova: true });
  for (let i = 0; i < 90; i++) game.update(1 / 60, {});
  assert.strictEqual(game.enemies.length, 0);
  assert.strictEqual(game.shots.length, 0);
  assert(game.novaCharge < 1);
});

test('リセットすると初期状態に戻る', () => {
  const { game } = play(14, null, 600);
  game.reset();
  assert.strictEqual(game.state, 'playing');
  assert.strictEqual(game.score, 0);
  assert.strictEqual(game.hp, CFG.maxHp);
  assert.strictEqual(game.enemies.length, 0);
});

console.log('\n' + passed + ' tests passed');
