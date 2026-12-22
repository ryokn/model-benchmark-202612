// ゲームのシミュレーション本体。DOM・描画・音に依存しない。
// 見た目と音は events に積んだ通知を main.js が解釈して鳴らす・描く。
(function (OG) {
  'use strict';
  const V = OG.V;

  const CFG = {
    planetRadius: 10,
    shieldRadius: 12,
    spawnRadius: 42,
    maxHp: 100,
    maxShield: 60,
    shieldDelay: 6,
    shieldRegen: 5,
    boltSpeed: 75,
    fireInterval: 0.13,
    heatPerShot: 0.022,
    coolRate: 0.55,
    comboWindow: 3.2,
    powerTime: 12,
    intermission: 4,
  };

  // 軌道リング（タレットが乗る）。axis まわりを周回する
  const RINGS = [
    { radius: 13.8, axis: V.norm([0.05, 1, 0.1]), speed: 0.16, count: 3, phase: 0 },
    { radius: 14.8, axis: V.norm([1, 0.35, 0.2]), speed: -0.12, count: 2, phase: 0.8 },
    { radius: 15.8, axis: V.norm([-0.3, 0.4, 1]), speed: 0.1, count: 2, phase: 2.1 },
  ];

  const ENEMY = {
    meteor: { name: '隕石', hp: 3, radius: 1.6, damage: 14, score: 100, charge: 0.06, speed: 2.1 },
    shard: { name: '破片', hp: 1, radius: 0.9, damage: 6, score: 50, charge: 0.025, speed: 2.7 },
    spiral: { name: '渦流機', hp: 2, radius: 1.15, damage: 9, score: 160, charge: 0.06, speed: 2.0 },
    charger: { name: '突撃機', hp: 3, radius: 1.2, damage: 18, score: 220, charge: 0.08, speed: 6 },
    gunship: { name: '砲撃艦', hp: 9, radius: 2.0, damage: 25, score: 450, charge: 0.14, speed: 4 },
    node: { name: '障壁発生器', hp: 9, radius: 1.3, damage: 0, score: 300, charge: 0.08, speed: 0 },
    boss: { name: '母艦ヴォイドキャリア', hp: 130, radius: 4.6, damage: 45, score: 5000, charge: 0.5, speed: 6 },
  };

  const POWERS = {
    spread: { name: '三連射', color: [1.0, 0.75, 0.2] },
    pierce: { name: '貫通弾', color: [0.8, 0.4, 1.0] },
    rapid: { name: '高速冷却', color: [0.3, 0.9, 1.0] },
    drones: { name: '支援ドローン', color: [0.4, 1.0, 0.5] },
    shield: { name: 'シールド回復', color: [0.35, 0.55, 1.0] },
    repair: { name: '惑星修復', color: [1.0, 0.4, 0.55] },
  };

  class Game {
    constructor(rng) {
      this.rng = rng || Math.random;
      this.reset();
    }

    reset() {
      this.state = 'playing';
      this.time = 0;
      this.score = 0;
      this.combo = 0;
      this.maxCombo = 0;
      this.comboTimer = 0;
      this.kills = 0;
      this.hp = CFG.maxHp;
      this.shield = CFG.maxShield;
      this.sinceDamage = 99;
      this.heat = 0;
      this.overheated = false;
      this.cooldown = 0;
      this.novaCharge = 0.35;
      this.nova = null;
      this.powers = { spread: 0, pierce: 0, rapid: 0, drones: 0 };
      this.droneCooldown = 0;
      this.enemies = [];
      this.bolts = [];
      this.shots = [];
      this.pickups = [];
      this.events = [];
      this.nextId = 1;
      this.shotCount = 0;
      this.sinceDrop = 0;
      this.wave = 0;
      this.queue = [];
      this.waveTime = 0;
      this.intermission = 1.2;
      this.boss = null;
      this.turrets = [];
      RINGS.forEach((ring, ri) => {
        const u = V.perp(ring.axis);
        for (let i = 0; i < ring.count; i++) {
          this.turrets.push({ ring: ri, u, angle: ring.phase + (i / ring.count) * Math.PI * 2, pos: [0, 0, 0], aim: [0, 0, 1], flash: 0 });
        }
      });
      this.updateTurrets(0);
    }

    emit(type, data) {
      this.events.push(Object.assign({ type }, data));
    }

    rand(a, b) {
      return a + (b - a) * this.rng();
    }

    get multiplier() {
      return Math.min(5, 1 + Math.floor(this.combo / 5) * 0.5);
    }

    // ---- ウェーブ ----------------------------------------------------

    randomDir() {
      const y = this.rand(-0.65, 0.65);
      const a = this.rand(0, Math.PI * 2);
      const r = Math.sqrt(1 - y * y);
      return [Math.sin(a) * r, y, Math.cos(a) * r];
    }

    composeWave(n) {
      if (n === 1) return { meteor: 8 };
      if (n === 2) return { meteor: 6, spiral: 5 };
      if (n === 3) return { meteor: 5, spiral: 4, charger: 4 };
      if (n === 4) return { meteor: 5, spiral: 4, charger: 3, gunship: 2 };
      const k = n - 4;
      if (n % 5 === 0) return { meteor: 4 + Math.min(8, k), spiral: Math.min(8, Math.floor(k / 2)) };
      return {
        meteor: 5 + Math.min(10, k),
        spiral: 4 + Math.min(9, Math.floor(k * 0.8)),
        charger: 3 + Math.min(8, Math.floor(k * 0.6)),
        gunship: 2 + Math.min(4, Math.floor(k / 3)),
      };
    }

    startWave() {
      this.wave += 1;
      this.waveTime = 0;
      const comp = this.composeWave(this.wave);
      const list = [];
      for (const type of Object.keys(comp)) for (let i = 0; i < comp[type]; i++) list.push(type);
      // シャッフル
      for (let i = list.length - 1; i > 0; i--) {
        const j = Math.floor(this.rng() * (i + 1));
        [list[i], list[j]] = [list[j], list[i]];
      }
      // 2〜4体ずつ、同じ方角からまとめて出現させる
      let t = 0.5, i = 0, dir = this.randomDir();
      const gap = Math.max(2.0, 4.2 - this.wave * 0.2);
      while (i < list.length) {
        const size = 2 + Math.floor(this.rng() * 3);
        for (let j = 0; j < size && i < list.length; j++, i++) {
          const spread = [this.rand(-0.28, 0.28), this.rand(-0.22, 0.22), this.rand(-0.28, 0.28)];
          this.queue.push({ t: t + j * 0.45, type: list[i], dir: V.norm(V.add(dir, spread)) });
        }
        t += gap + size * 0.3;
        // 次の方角は直前の方角の近くから選び、カメラ移動で追えるようにする
        dir = V.norm(V.mad(this.randomDir(), dir, 0.6));
      }
      const isBoss = this.wave % 5 === 0;
      if (isBoss) this.queue.push({ t: 1.5, type: 'boss', dir: this.randomDir() });
      this.queue.sort((a, b) => a.t - b.t);
      this.emit('wave', { wave: this.wave, boss: isBoss });
    }

    speedScale() {
      return Math.min(1.6, 1 + (this.wave - 1) * 0.04);
    }

    spawn(type, pos, extra) {
      const def = ENEMY[type];
      const e = Object.assign({
        id: this.nextId++,
        kind: 'enemy',
        type,
        pos: pos.slice(),
        vel: [0, 0, 0],
        hp: def.hp,
        maxHp: def.hp,
        radius: def.radius,
        age: 0,
        hitFlash: 0,
        phase: this.rand(0, Math.PI * 2),
        spinAxis: V.norm([this.rand(-1, 1), this.rand(-1, 1), this.rand(-1, 1)]),
        variant: Math.floor(this.rng() * 3),
        dead: false,
      }, extra);
      this.enemies.push(e);
      return e;
    }

    spawnFromQueue(item) {
      const pos = V.scale(item.dir, CFG.spawnRadius);
      const type = item.type;
      if (type === 'spiral') {
        const axis = V.rotate(V.perp(item.dir), item.dir, this.rand(0, Math.PI * 2));
        this.spawn(type, pos, { dir: item.dir, axis, orbitR: CFG.spawnRadius - 6, turn: 0 });
      } else if (type === 'charger') {
        this.spawn(type, pos, { state: 'approach', timer: 0 });
      } else if (type === 'gunship') {
        const hp = ENEMY.gunship.hp + Math.floor(Math.max(0, this.wave - 5) / 3) * 2;
        this.spawn(type, pos, { hp, maxHp: hp, fireTimer: 3, axis: V.perp(item.dir), holdR: this.rand(22, 27) });
      } else if (type === 'boss') {
        this.spawnBoss(item.dir);
      } else {
        const off = V.scale(V.perp(item.dir), this.rand(-3, 3));
        this.spawn(type, pos, { heading: V.norm(V.sub(V.scale(off, 0.4), pos)) });
      }
    }

    spawnBoss(dir) {
      const tier = Math.max(1, Math.floor(this.wave / 5));
      const hp = ENEMY.boss.hp + (tier - 1) * 80;
      const boss = this.spawn('boss', V.scale(dir, CFG.spawnRadius + 4), {
        hp, maxHp: hp, tier, axis: V.perp(dir), stage: 1, orbitR: CFG.spawnRadius + 4,
        fireTimer: 5, droneTimer: 7, shielded: true,
      });
      this.boss = boss;
      this.deployNodes(boss, 3);
      this.emit('bossArrive', { pos: boss.pos });
    }

    deployNodes(boss, count) {
      boss.shielded = true;
      for (let i = 0; i < count; i++) {
        const hp = ENEMY.node.hp + (boss.tier - 1) * 3;
        this.spawn('node', boss.pos, { hp, maxHp: hp, parent: boss, slot: (i / count) * Math.PI * 2 });
      }
    }

    // ---- 更新 --------------------------------------------------------

    updateTurrets(dt) {
      for (const t of this.turrets) {
        const ring = RINGS[t.ring];
        t.angle += ring.speed * dt;
        t.pos = V.scale(V.rotate(t.u, ring.axis, t.angle), ring.radius);
        t.flash = Math.max(0, t.flash - dt);
      }
    }

    // input: { firing, aimPoint, lockId, nova }
    update(dt, input) {
      if (this.state !== 'playing') return;
      input = input || {};
      this.time += dt;
      this.sinceDamage += dt;
      this.updateTurrets(dt);

      if (this.comboTimer > 0) {
        this.comboTimer -= dt;
        if (this.comboTimer <= 0) this.combo = 0;
      }
      for (const k of Object.keys(this.powers)) this.powers[k] = Math.max(0, this.powers[k] - dt);
      if (this.sinceDamage > CFG.shieldDelay && this.shield < CFG.maxShield) {
        const before = this.shield;
        this.shield = Math.min(CFG.maxShield, this.shield + CFG.shieldRegen * dt);
        if (before <= 0 && this.shield > 0) this.emit('shieldUp', {});
      }

      // ウェーブ進行
      if (this.intermission > 0) {
        this.intermission -= dt;
        if (this.intermission <= 0) this.startWave();
      } else {
        this.waveTime += dt;
        // 画面が空になったら次の集団を前倒しする
        if (this.enemies.length === 0 && this.queue.length && this.queue[0].t - this.waveTime > 1) {
          this.waveTime = this.queue[0].t - 1;
        }
        while (this.queue.length && this.queue[0].t <= this.waveTime) this.spawnFromQueue(this.queue.shift());
        if (!this.queue.length && !this.enemies.length && !this.shots.length) this.clearWave();
      }

      this.updateWeapon(dt, input);
      if (input.nova) this.fireNova();
      this.updateEnemies(dt);
      this.updateShots(dt);
      this.updateBolts(dt);
      this.updatePickups(dt);
      this.updateNova(dt);

      this.enemies = this.enemies.filter((e) => !e.dead);
      this.shots = this.shots.filter((s) => !s.dead);
      this.bolts = this.bolts.filter((b) => !b.dead);
      this.pickups = this.pickups.filter((p) => !p.dead);

      if (this.hp <= 0) {
        this.hp = 0;
        this.state = 'over';
        this.emit('gameOver', {});
      }
    }

    clearWave() {
      const bonus = 300 * this.wave;
      this.score += bonus;
      this.hp = Math.min(CFG.maxHp, this.hp + 8);
      this.shield = CFG.maxShield;
      this.intermission = CFG.intermission;
      this.emit('waveClear', { wave: this.wave, bonus });
    }

    findTarget(id) {
      if (!id) return null;
      return this.enemies.find((e) => e.id === id && !e.dead)
        || this.shots.find((s) => s.id === id && !s.dead)
        || this.pickups.find((p) => p.id === id && !p.dead)
        || null;
    }

    hasLineOfSight(from, to) {
      return V.segDist(from, to, [0, 0, 0]) > CFG.planetRadius + 0.3;
    }

    // 弾速 speed で発射して動く目標に当たる位置を解く
    leadPoint(origin, pos, vel, speed) {
      const r = V.sub(pos, origin);
      const a = V.dot(vel, vel) - speed * speed;
      const b = 2 * V.dot(r, vel);
      const c = V.dot(r, r);
      const disc = b * b - 4 * a * c;
      if (disc < 0 || Math.abs(a) < 1e-6) return pos;
      const t = (-b - Math.sqrt(disc)) / (2 * a);
      return t > 0 && t < 3 ? V.mad(pos, vel, t) : pos;
    }

    pickTurrets(point) {
      const list = this.turrets
        .filter((t) => this.hasLineOfSight(t.pos, point))
        .sort((a, b) => V.dist(a.pos, point) - V.dist(b.pos, point));
      return list.length ? list : this.turrets.slice().sort((a, b) => V.dist(a.pos, point) - V.dist(b.pos, point));
    }

    addBolt(origin, dir, lockId, drone) {
      this.bolts.push({
        pos: origin.slice(), prev: origin.slice(), dir, lockId, drone: !!drone,
        life: 1.3, pierce: this.powers.pierce > 0, hit: new Set(), dead: false,
      });
    }

    updateWeapon(dt, input) {
      this.cooldown -= dt;
      const rapid = this.powers.rapid > 0;
      const firing = !!input.firing && !!input.aimPoint && !this.overheated;
      if (rapid) {
        this.heat = Math.max(0, this.heat - CFG.coolRate * 2 * dt);
        this.overheated = false;
      } else if (!firing) {
        this.heat = Math.max(0, this.heat - CFG.coolRate * dt);
        if (this.overheated && this.heat <= 0.3) this.overheated = false;
      }

      if (firing && this.cooldown <= 0) {
        this.cooldown = rapid ? CFG.fireInterval * 0.6 : CFG.fireInterval;
        const target = this.findTarget(input.lockId);
        const rough = target ? target.pos : input.aimPoint;
        const list = this.pickTurrets(rough);
        const turret = list[this.shotCount % Math.min(2, list.length)];
        const aim = target ? this.leadPoint(turret.pos, target.pos, target.vel, CFG.boltSpeed) : input.aimPoint;
        const dir = V.norm(V.sub(aim, turret.pos));
        turret.aim = dir;
        turret.flash = 0.1;
        this.addBolt(turret.pos, dir, target ? target.id : 0);
        if (this.powers.spread > 0) {
          const side = V.norm(V.cross(dir, V.norm(turret.pos)));
          this.addBolt(turret.pos, V.norm(V.mad(dir, side, 0.07)), 0);
          this.addBolt(turret.pos, V.norm(V.mad(dir, side, -0.07)), 0);
        }
        this.shotCount += 1;
        if (!rapid) {
          this.heat = Math.min(1, this.heat + CFG.heatPerShot);
          if (this.heat >= 1) {
            this.overheated = true;
            this.emit('overheat', {});
          }
        }
        this.emit('fire', { pos: turret.pos });
      }

      // 支援ドローン：惑星に近い敵を自動で狙う
      if (this.powers.drones > 0) {
        this.droneCooldown -= dt;
        if (this.droneCooldown <= 0) {
          this.droneCooldown = 0.28;
          let best = null, bestR = 36;
          for (const e of this.enemies) {
            if (e.dead || (e.type === 'boss' && e.shielded)) continue;
            const r = V.len(e.pos);
            if (r < bestR) { best = e; bestR = r; }
          }
          if (best) {
            const origin = this.pickTurrets(best.pos)[0].pos;
            const aim = this.leadPoint(origin, best.pos, best.vel, CFG.boltSpeed);
            this.addBolt(origin, V.norm(V.sub(aim, origin)), best.id, true);
          }
        }
      }
    }

    updateBolts(dt) {
      for (const b of this.bolts) {
        b.life -= dt;
        if (b.life <= 0) { b.dead = true; continue; }
        // ロックした目標へ弱く誘導する
        const target = this.findTarget(b.lockId);
        if (target && !b.hit.has(target.id)) {
          const want = V.norm(V.sub(target.pos, b.pos));
          if (V.dot(want, b.dir) > 0.9) b.dir = V.norm(V.lerp(b.dir, want, Math.min(1, dt * 8)));
        }
        b.prev = b.pos;
        b.pos = V.mad(b.pos, b.dir, CFG.boltSpeed * dt);

        for (const list of [this.enemies, this.shots, this.pickups]) {
          if (b.dead) break;
          for (const t of list) {
            if (t.dead || b.hit.has(t.id)) continue;
            if (b.drone && t.kind === 'pickup') continue;
            if (V.segDist(b.prev, b.pos, t.pos) > t.radius + 0.3) continue;
            b.hit.add(t.id);
            if (t.kind === 'pickup') this.collect(t);
            else if (t.kind === 'shot') this.killShot(t, true);
            else this.damageEnemy(t, 1, b.pos);
            if (!b.pierce) { b.dead = true; break; }
          }
        }
        if (!b.dead && V.segDist(b.prev, b.pos, [0, 0, 0]) < CFG.planetRadius) b.dead = true;
      }
    }

    damageEnemy(e, amount, at) {
      if (e.type === 'boss' && e.shielded) {
        this.emit('deflect', { pos: at || e.pos });
        return;
      }
      e.hp -= amount;
      e.hitFlash = 0.12;
      if (e.hp > 0) {
        this.emit('hit', { pos: at || e.pos });
        return;
      }
      this.killEnemy(e);
    }

    killEnemy(e) {
      const def = ENEMY[e.type];
      e.dead = true;
      this.kills += 1;
      this.combo += 1;
      this.maxCombo = Math.max(this.maxCombo, this.combo);
      this.comboTimer = CFG.comboWindow;
      let points = def.score;
      // 突撃準備中の撃破はボーナス
      if (e.type === 'charger' && e.state === 'charge') points *= 2;
      points = Math.round(points * this.multiplier);
      this.score += points;
      if (!this.nova) this.novaCharge = Math.min(1, this.novaCharge + def.charge);
      this.emit('kill', { pos: e.pos, radius: e.radius, enemy: e.type, points });

      if (e.type === 'meteor') {
        const side = V.perp(e.heading);
        for (const s of [-1, 1]) {
          const h = V.norm(V.mad(e.heading, side, s * 0.12));
          this.spawn('shard', V.mad(e.pos, side, s * 1.2), { heading: h });
        }
      }
      if (e.type === 'node') {
        const boss = e.parent;
        if (boss && !boss.dead && !this.enemies.some((n) => n.type === 'node' && !n.dead && n.parent === boss)) {
          boss.shielded = false;
          this.emit('bossExposed', { pos: boss.pos });
        }
      }
      if (e.type === 'boss') {
        this.boss = null;
        for (const n of this.enemies) if (n.type === 'node' && n.parent === e) n.dead = true;
        for (const s of this.shots) this.killShot(s, false);
        for (let i = 0; i < 3; i++) this.dropPickup(V.mad(e.pos, this.randomDir(), 3));
        this.emit('bossDown', { pos: e.pos });
      } else {
        this.sinceDrop += 1;
        const chance = e.type === 'gunship' ? 0.6 : e.type === 'shard' ? 0.04 : 0.1;
        if (this.sinceDrop >= 11 || this.rng() < chance) this.dropPickup(e.pos);
      }
    }

    dropPickup(pos) {
      this.sinceDrop = 0;
      const pool = ['spread', 'pierce', 'rapid', 'drones'];
      if (this.shield < CFG.maxShield * 0.6) pool.push('shield', 'shield');
      if (this.hp < CFG.maxHp * 0.7) pool.push('repair', 'repair');
      const power = pool[Math.floor(this.rng() * pool.length)];
      // 惑星に埋まらない距離へ押し出す
      const r = Math.max(19, V.len(pos));
      this.pickups.push({
        id: this.nextId++, kind: 'pickup', power, radius: 1.3, pos: V.scale(V.norm(pos), r),
        vel: [0, 0, 0], age: 0, life: 13, axis: V.perp(V.norm(pos)), dead: false,
      });
    }

    collect(p) {
      p.dead = true;
      if (p.power === 'shield') this.shield = CFG.maxShield;
      else if (p.power === 'repair') this.hp = Math.min(CFG.maxHp, this.hp + 25);
      else this.powers[p.power] = CFG.powerTime;
      this.score += 50;
      this.emit('power', { pos: p.pos, power: p.power });
    }

    updatePickups(dt) {
      for (const p of this.pickups) {
        if (p.dead) continue;
        p.age += dt;
        const next = V.rotate(p.pos, p.axis, 0.06 * dt);
        p.vel = V.scale(V.sub(next, p.pos), 1 / Math.max(dt, 1e-6));
        p.pos = next;
        if (p.age > p.life) p.dead = true;
      }
    }

    fireNova() {
      if (this.nova || this.novaCharge < 1) return;
      this.novaCharge = 0;
      this.nova = { radius: CFG.planetRadius, hit: new Set() };
      this.emit('nova', {});
    }

    updateNova(dt) {
      const n = this.nova;
      if (!n) return;
      n.radius += dt * 38;
      for (const s of this.shots) if (!s.dead && V.len(s.pos) < n.radius) this.killShot(s, true);
      for (const e of this.enemies) {
        if (e.dead || n.hit.has(e.id) || V.len(e.pos) > n.radius) continue;
        n.hit.add(e.id);
        this.damageEnemy(e, e.type === 'boss' ? 25 : 7);
      }
      if (n.radius > 56) this.nova = null;
    }

    fireShot(from, spread) {
      const dir = V.norm(V.add(V.norm(V.scale(from, -1)), V.scale(this.randomDir(), spread || 0)));
      this.shots.push({
        id: this.nextId++, kind: 'shot', pos: from.slice(), vel: V.scale(dir, 6.5),
        radius: 0.7, damage: 5, dead: false,
      });
      this.emit('enemyFire', { pos: from });
    }

    killShot(s, byPlayer) {
      if (s.dead) return;
      s.dead = true;
      if (byPlayer) {
        this.score += 20;
        this.emit('shotDown', { pos: s.pos });
      }
    }

    updateShots(dt) {
      for (const s of this.shots) {
        if (s.dead) continue;
        s.pos = V.mad(s.pos, s.vel, dt);
        const r = V.len(s.pos);
        const limit = this.shield > 0 ? CFG.shieldRadius : CFG.planetRadius;
        if (r <= limit) {
          s.dead = true;
          this.damagePlanet(s.damage, s.pos);
        } else if (r > 80) s.dead = true;
      }
    }

    damagePlanet(amount, at) {
      this.sinceDamage = 0;
      this.combo = 0;
      this.comboTimer = 0;
      const absorbed = Math.min(this.shield, amount);
      this.shield -= absorbed;
      this.hp -= amount - absorbed;
      this.emit('impact', { pos: at, amount, shielded: absorbed > 0, broke: absorbed > 0 && this.shield <= 0 });
    }

    updateEnemies(dt) {
      const speed = this.speedScale();
      // 本体を先に動かしてから、付随する障壁発生器を追従させる
      const order = this.enemies.slice().sort((a, b) => (a.type === 'node') - (b.type === 'node'));
      for (const e of order) {
        if (e.dead) continue;
        e.age += dt;
        e.hitFlash = Math.max(0, e.hitFlash - dt);
        const prev = e.pos;
        this.moveEnemy(e, dt, speed);
        if (dt > 0) e.vel = V.scale(V.sub(e.pos, prev), 1 / dt);
        if (e.type === 'node') continue;

        const limit = (this.shield > 0 ? CFG.shieldRadius : CFG.planetRadius) + e.radius * 0.5;
        if (V.len(e.pos) <= limit) {
          if (e.type === 'boss') {
            // 母艦は衝突後に高度を取り直す
            this.damagePlanet(ENEMY.boss.damage, V.scale(V.norm(e.pos), limit));
            e.orbitR = 34;
            e.pos = V.scale(V.norm(e.pos), 34);
            e.vel = [0, 0, 0];
          } else {
            e.dead = true;
            this.damagePlanet(ENEMY[e.type].damage, V.scale(V.norm(e.pos), limit));
            this.emit('crash', { pos: e.pos, radius: e.radius });
          }
        }
      }
    }

    moveEnemy(e, dt, speed) {
      const def = ENEMY[e.type];
      switch (e.type) {
        case 'meteor':
        case 'shard':
          // 直進落下
          e.pos = V.mad(e.pos, e.heading, def.speed * speed * dt);
          break;
        case 'spiral': {
          // 螺旋を描きながら降下
          e.orbitR -= def.speed * speed * dt;
          e.turn += dt * (0.3 + 4 / Math.max(14, e.orbitR));
          const d = V.rotate(e.dir, e.axis, e.turn);
          const side = V.norm(V.cross(e.axis, d));
          const wobble = V.scale(V.add(V.scale(side, Math.cos(e.age * 2.6 + e.phase)), V.scale(e.axis, Math.sin(e.age * 2.6 + e.phase))), 1.8);
          const target = V.add(V.scale(d, e.orbitR), wobble);
          // 出現直後は生成位置から軌道へ滑らかに合流する
          e.pos = e.age < 2 ? V.lerp(e.pos, target, Math.min(1, dt * 3)) : target;
          break;
        }
        case 'charger': {
          // 接近 → 停止して力を溜める → 突進
          const r = V.len(e.pos);
          const inward = V.scale(e.pos, -1 / r);
          if (e.state === 'approach') {
            e.pos = V.mad(e.pos, inward, def.speed * speed * dt);
            if (r < 27) { e.state = 'charge'; e.timer = 2.6; this.emit('charge', { pos: e.pos }); }
          } else if (e.state === 'charge') {
            e.timer -= dt;
            e.pos = V.mad(e.pos, V.perp(inward), Math.sin(e.age * 9) * 1.2 * dt);
            if (e.timer <= 0) e.state = 'dash';
          } else {
            e.pos = V.mad(e.pos, inward, 15 * speed * dt);
          }
          break;
        }
        case 'gunship': {
          // 一定高度に留まって周回しながら砲撃
          const r = V.len(e.pos);
          if (r > e.holdR) {
            e.pos = V.mad(e.pos, e.pos, -def.speed * speed * dt / r);
          } else {
            e.pos = V.rotate(e.pos, e.axis, 0.09 * dt);
            e.fireTimer -= dt;
            if (e.fireTimer <= 0) {
              e.fireTimer = Math.max(2.2, 3.8 - this.wave * 0.1);
              this.fireShot(e.pos, 0.03);
            }
          }
          break;
        }
        case 'boss':
          this.moveBoss(e, dt);
          break;
        case 'node': {
          const b = e.parent;
          const n = V.norm(b.pos);
          const u = V.perp(n);
          const arm = V.rotate(u, n, e.slot + e.age * 0.7);
          e.pos = V.mad(b.pos, arm, b.radius + 2.6);
          break;
        }
      }
    }

    moveBoss(b, dt) {
      const ratio = b.hp / b.maxHp;
      if (b.stage === 1 && ratio <= 0.6) {
        b.stage = 2;
        this.deployNodes(b, 2);
        this.emit('bossStage', { stage: 2 });
      } else if (b.stage === 2 && ratio <= 0.25) {
        b.stage = 3;
        this.emit('bossStage', { stage: 3 });
      }
      const holdR = 28;
      if (b.stage === 3 && b.orbitR <= 34) b.orbitR -= 0.65 * dt;
      else if (b.orbitR > holdR) b.orbitR -= ENEMY.boss.speed * dt;
      const dir = V.rotate(V.norm(b.pos), b.axis, (0.04 + b.stage * 0.02) * dt);
      b.pos = V.scale(dir, b.orbitR);
      if (b.orbitR > 32) return;

      b.fireTimer -= dt;
      if (b.fireTimer <= 0) {
        b.fireTimer = b.stage === 1 ? 5.5 : 4.4;
        const count = 2 + b.stage + Math.min(2, b.tier - 1);
        for (let i = 0; i < count; i++) this.fireShot(b.pos, 0.14);
      }
      b.droneTimer -= dt;
      if (b.droneTimer <= 0) {
        b.droneTimer = b.stage === 3 ? 7 : 10;
        const d = V.norm(b.pos);
        for (let i = 0; i < 2; i++) {
          const axis = V.rotate(V.perp(d), d, this.rand(0, Math.PI * 2));
          this.spawn('spiral', b.pos, { dir: d, axis, orbitR: b.orbitR - 2, turn: 0 });
        }
      }
    }
  }

  OG.CFG = CFG;
  OG.RINGS = RINGS;
  OG.ENEMY = ENEMY;
  OG.POWERS = POWERS;
  OG.Game = Game;
})((globalThis.OG = globalThis.OG || {}));
