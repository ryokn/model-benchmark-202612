// ゲームの状態と進行。描画には Renderer の mesh / line / sprite だけを使う
(function () {
  'use strict';
  const AK = window.AK, { V, M, clamp, rand, pick, randDir, jitterDir, segHitsOrigin, segPoint, damp } = AK;
  const { R, SHIELD_R, GM, SPAWN_R } = AK.WORLD;
  const SHOT_V = 74, PATH_DT = 0.25;

  const grav = (p) => { const r2 = V.dot(p, p); return V.mul(p, -GM / (r2 * Math.sqrt(r2))); };
  const spinXZ = (v, a) => { const c = Math.cos(a), s = Math.sin(a); return [c * v[0] - s * v[2], v[1], s * v[0] + c * v[2]]; };

  class Game {
    // hooks: 画面側へ知らせる関数群（banner / upgrade / over / toast / hint）
    constructor(fx, snd, cam, hooks) {
      this.fx = fx; this.snd = snd; this.cam = cam; this.hooks = hooks;
      this.aim = { x: 0, y: 0, fire: false, lock: null, point: [0, 0, 20] };
      this.time = 0; this.spin = 0.6;
      this.reset('normal');
      this.state = 'title';
    }

    reset(diff) {
      this.diffKey = diff; this.diff = AK.DIFF[diff];
      this.st = { rate: 0.34, dmg: 10, heat: 1, splash: 0, missiles: 4, missileCd: 9, auto: 0, shieldMax: 60, regen: 3.5 };
      this.taken = {};
      this.hp = 100; this.shield = 60; this.regenWait = 0; this.shieldBreak = 0;
      this.score = 0; this.combo = 0; this.comboT = 0; this.maxCombo = 0; this.kills = 0; this.fired = 0; this.landed = 0; this.playT = 0;
      this.heat = 0; this.over = false; this.firedAt = -9; this.missileT = 0; this.charge = 0; this.wave = 0; this.queue = []; this.waveT = 0; this.lull = 0;
      this.enemies = []; this.shots = []; this.missiles = []; this.bolts = []; this.pods = []; this.nova = null; this.boss = null;
      this.buff = { rapid: 0, spread: 0, slow: 0 }; this.dry = 0; this.hurt = 0; this.slowmo = 0; this.dying = 0;
      this.scars = Array.from({ length: 12 }, () => ({ p: [0, 1, 0], k: 0 })); this.scarI = 0;
      this.hits = Array.from({ length: 8 }, () => ({ p: [0, 1, 0], t: -1 })); this.hitI = 0;
      this.rings = [[14.5, [0.25, 1, 0.12]], [16.8, [-0.75, 0.8, 0.35]], [19.2, [0.62, 0.62, -0.7]]].map(([r, n]) => {
        const ax = V.norm(n), u = V.ortho(ax);
        return { r, ax, u, w: V.cross(ax, u), om: Math.sqrt(GM / (r * r * r)) };
      });
      this.sats = [];
      for (let i = 0; i < 4; i++) this.addSat();
      this.fx.clear();
      this.aim.lock = null;
    }

    start(diff) {
      this.reset(diff);
      this.state = 'playing';
      this.nextWave();
    }
    toTitle() { this.reset('normal'); this.state = 'title'; }

    addSat() {
      const i = this.sats.length, ring = this.rings[i % 3];
      const s = { ring, ph: i * 2.4, pos: [0, 0, 0], fwd: [0, 0, 1], up: [0, 1, 0], hp: 100, off: 0, cd: i * 0.08, acd: 1 + i * 0.3, kick: 0, flash: 0, born: this.time };
      this.placeSat(s);
      s.fwd = V.norm(V.cross(ring.ax, s.pos));
      this.sats.push(s);
    }
    placeSat(s) {
      const a = s.ph + this.time * s.ring.om, g = s.ring;
      s.pos = V.mul(V.add(V.mul(g.u, Math.cos(a)), V.mul(g.w, Math.sin(a))), g.r);
    }

    pan(p) { const q = this.cam.vp ? this.cam.project(p) : { x: 0, z: -1 }; return q.z > 0 ? clamp((q.x / this.cam.w) * 2 - 1, -1, 1) * 0.7 : 0; }
    get mult() { return Math.min(5, 1 + Math.floor(this.combo / 5) * 0.5); }
    get active() { return this.state === 'playing' || this.state === 'upgrade' || this.state === 'dying'; }

    // ---------- ウェーブ ----------
    nextWave() {
      this.wave++;
      this.queue = AK.buildWave(this.wave);
      this.waveT = -2.2; this.lull = 0; this.dirs = {};
      this.waveHp0 = this.hp;
      this.state = 'playing';
      const boss = this.wave % 5 === 0;
      this.hooks.banner(`第${AK.kanji(this.wave)}波`, boss ? '巨大艦影 接近' : AK.WAVE_NOTE[this.wave] || '敵影 多数', boss);
      if (boss) this.snd.alarm(); else this.snd.wave();
    }
    spawnDir() {
      // 序盤ほど、いまのカメラから見える方角に出す
      const c = this.cam.dir(), bias = this.state === 'title' ? 1 : clamp(1.05 - this.wave * 0.09, 0.4, 1);
      if (Math.random() > bias) return randDir();
      const a = rand(1.7, 2.5), ph = rand(-0.7, 0.7) + (Math.random() < 0.5 ? Math.PI : 0);
      const side = V.add(V.mul(this.cam.right, Math.cos(ph)), V.mul(this.cam.up, Math.sin(ph)));
      return V.norm(V.add(V.mul(c, Math.cos(a)), V.mul(side, Math.sin(a))));
    }
    spawn(type, dir, o = {}) {
      const d = AK.ENEMY[type], n = Math.max(1, this.wave);
      const hpK = this.diff.hp * (type === 'boss' || type === 'gen' ? 1 + 0.7 * Math.max(0, n / 5 - 1) : 1 + 0.09 * (n - 1) + 0.011 * (n - 1) * (n - 1));
      const spd = this.diff.speed * (1 + Math.min(0.9, 0.035 * (n - 1)));
      const pos = o.pos || V.mul(dir, SPAWN_R + rand(5));
      const e = { type, d, pos, vel: [0, 0, 0], r: d.r, hp: d.hp * hpK, maxHp: d.hp * hpK, spd, age: 0, flash: 0, ph: rand(6.28), fwd: V.mul(V.norm(pos), -1), up: randDir(), tti: 99, alive: true, seed: (Math.random() * 3) | 0, t: 0, em: 0, vis: 1 };
      if (type === 'meteor' || type === 'boulder' || type === 'frag') {
        const target = V.mul(randDir(), R * 0.6);
        e.vel = o.vel || V.mul(V.norm(V.sub(target, pos)), (type === 'boulder' ? 3.5 : rand(4, 5.6)) * spd);
        e.ax = randDir(); e.spin = rand(0.4, 1.8);
        this.trace(e);
      } else if (type === 'gunship') { e.orbit = rand(24, 28); e.ax = V.ortho(V.norm(pos)); e.ax = V.rot(e.ax, V.norm(pos), rand(6.28)); e.t = 2; }
      else if (type === 'phantom') e.t = 2.4;
      this.enemies.push(e);
      return e;
    }
    // 重力だけで飛ぶ隕石の予測軌道。落下点と残り時間を求める
    trace(e) {
      let p = e.pos, v = e.vel;
      e.path = [p]; e.pathAge = e.age; e.impact = null; e.tti = 99;
      const h = PATH_DT / 5;
      for (let i = 1; i <= 100; i++) {
        for (let k = 0; k < 5; k++) { v = V.mad(v, grav(p), h); p = V.mad(p, v, h); }
        e.path.push(p);
        if (V.len(p) <= R) { e.impact = V.norm(p); e.hitAge = e.age + i * PATH_DT; break; }
      }
    }

    spawnBoss(dir) {
      const no = this.wave / 5, b = this.spawn('boss', dir);
      const n = V.norm(b.pos);
      Object.assign(b, { no, name: AK.BOSS_NAMES[(no - 1) % 3], ax: V.norm(V.mad(this.cam.up, n, -V.dot(this.cam.up, n))), ringA: 0, mode: 'enter', t: 0, gens: [], phase: 1, stun: 0, attacks: 0, shieldFx: 0 });
      for (let i = 0; i < 4; i++) this.addGen(b, i, 1);
      this.boss = b;
      this.cam.lookFrom(V.mul(n, 32), 19);
    }
    addGen(b, i, k) {
      const g = this.spawn('gen', [0, 0, 1], { pos: b.pos.slice() });
      g.hp *= k; g.maxHp *= k; g.parent = b; g.slot = i;
      b.gens.push(g);
    }

    // ---------- 更新 ----------
    update(real) {
      if (this.slowmo > 0) { this.slowmo -= real; real *= 0.3; }
      const steps = Math.max(1, Math.ceil(real / (1 / 60)));
      for (let i = 0; i < steps; i++) this.step(real / steps);
    }

    step(dt) {
      this.time += dt;
      this.spin += dt * 0.018;
      const playing = this.state === 'playing', b = this.buff;
      const edt = b.slow > 0 ? dt * 0.35 : dt;
      this.hurt = Math.max(0, this.hurt - dt * 1.7);
      this.shieldBreak = Math.max(0, this.shieldBreak - dt * 1.5);
      for (const h of this.hits) if (h.t >= 0 && (h.t += dt) > 1.1) h.t = -1;
      for (const s of this.scars) if (s.k > 0) s.k = Math.max(0.12, s.k - dt * (s.k > 0.4 ? 0.09 : 0.012));

      if (playing) {
        this.playT += dt;
        this.waveT += dt;
        for (const k in b) b[k] = Math.max(0, b[k] - dt);
        while (this.queue.length && this.queue[0].t <= this.waveT) {
          const q = this.queue.shift(), dir = (this.dirs[q.group] = this.dirs[q.group] || this.spawnDir());
          if (q.type === 'boss') this.spawnBoss(dir); else this.spawn(q.type, q.type === 'drone' ? jitterDir(dir, 0.13) : dir);
        }
        if (this.combo && (this.queue.length || this.enemies.length) && (this.comboT -= dt) <= 0) this.combo = 0;
        if (!this.queue.length && !this.enemies.length && this.waveT > 1) {
          if (this.lull === 0) this.waveClear();
          if ((this.lull += dt) > 2.4) this.offerUpgrade();
        }
        this.regenWait -= dt;
        if (this.regenWait <= 0) this.shield = Math.min(this.st.shieldMax, this.shield + this.st.regen * dt);
        if (this.missileT > 0 && (this.missileT -= dt) <= 0) this.snd.ready();
      } else if (this.state === 'title') this.demo(dt);
      else if (this.state === 'dying') this.dyingStep(dt);

      this.updateWeapon(dt, playing);
      for (const e of this.enemies) if (e.alive) this.updateEnemy(e, edt);
      this.updateShots(dt);
      this.updateMissiles(dt);
      this.updateBolts(edt);
      this.updateNova(dt);
      this.updatePods(dt);
      this.enemies = this.enemies.filter((e) => e.alive);
      this.fx.update(dt);
    }

    demo(dt) {
      this.demoT = (this.demoT || 0) - dt;
      if (this.demoT <= 0 && this.enemies.length < 6) { this.demoT = rand(1.4, 3); this.spawn(pick(['meteor', 'meteor', 'boulder']), this.spawnDir()); }
      for (const s of this.sats) {
        if ((s.cd -= dt) > 0) continue;
        s.cd = 0.55;
        const e = this.nearest(s, 34);
        if (e) this.fire(s, e, this.st.dmg);
      }
      this.shield = 60;
    }

    nearest(s, range) {
      let best = null, bd = range;
      for (const e of this.enemies) {
        if (!e.alive || e.vis < 0.5 || (e.type === 'boss' && e.gens.length)) continue;
        const d = V.dist(s.pos, e.pos);
        if (d < bd && !segHitsOrigin(s.pos, e.pos, R)) { bd = d; best = e; }
      }
      return best;
    }

    updateAim() {
      const a = this.aim, cam = this.cam;
      if (!cam.vp) return;
      const ray = cam.ray(a.x, a.y);
      let best = null, bs = 1e9;
      const lim = this.diff.lock * (a.touch ? 1.5 : 1);
      for (const e of this.enemies) {
        if (!e.alive || e.vis < 0.5) continue;
        const q = cam.project(e.pos);
        if (q.z < 1 || segHitsOrigin(cam.eye, e.pos, R * 0.985)) continue;
        const rad = e.r * cam.pxPerUnit(q.z), d = Math.hypot(q.x - a.x, q.y - a.y) - rad;
        if (d > lim) continue;
        let s = d + (e === a.lock ? -14 : 0);
        if (e.type === 'boss' && e.gens.length) s += 40; // 発生器を優先
        if (s < bs) { bs = s; best = e; }
      }
      a.lock = best;
      if (best) a.point = best.pos;
      else {
        const t = AK.rayOrigin(cam.eye, ray, 24);
        a.point = t > 0 ? V.mad(cam.eye, ray, t) : V.mad(cam.eye, ray, -V.dot(cam.eye, ray));
      }
      a.pod = null;
      if (this.state === 'playing') for (const p of this.pods) {
        const q = cam.project(p.pos);
        if (!p.taken && q.z > 1 && Math.hypot(q.x - a.x, q.y - a.y) < (a.touch ? 70 : 46) && !segHitsOrigin(cam.eye, p.pos, R)) a.pod = p;
      }
    }

    // 偏差射撃: 敵の未来位置と弾の落下を見込んで撃つ
    lead(from, e) {
      let t = V.dist(from, e.pos) / SHOT_V, p = e.pos;
      for (let i = 0; i < 4; i++) {
        p = V.mad(e.pos, e.vel, t);
        if (e.path) p = V.mad(p, grav(e.pos), 0.5 * t * t);
        t = V.dist(from, p) / SHOT_V;
      }
      return V.mad(p, grav(V.lerp(from, p, 0.4)), -0.5 * t * t);
    }

    fire(s, e, dmg, auto) {
      const from = V.mad(s.pos, s.fwd, 0.9);
      const target = e ? this.lead(from, e) : this.aim.point;
      if (segHitsOrigin(s.pos, target, R * 1.01)) return false;
      const dir = V.norm(V.sub(target, from)), n = !auto && this.buff.spread > 0 ? 3 : 1;
      s.want = dir; s.wantT = 0.4;
      const ax = this.cam.back || s.up;
      for (let i = 0; i < n; i++) {
        const d = n > 1 ? V.rot(dir, ax, (i - 1) * 0.045) : dir;
        this.shots.push({ p: from, v: V.mul(d, SHOT_V), t: 1.5, dmg, e, auto: !!auto, splash: auto ? 0 : this.st.splash });
      }
      s.kick = 1;
      const col = auto ? [0.5, 1, 0.8] : [1, 0.76, 0.32];
      this.fx.emit(from, V.mul(dir, 5), auto ? 0.4 : 0.8, 0.09, col, auto ? 1 : 2.6, 3);
      if (this.state !== 'title') { if (auto) this.snd.turret(this.pan(s.pos)); else { this.snd.shot(this.pan(s.pos)); this.fired += n; } }
      return true;
    }

    updateWeapon(dt, playing) {
      const a = this.aim, rapid = this.buff.rapid > 0;
      if (playing && this.time - this.firedAt > 0.22) this.heat = Math.max(0, this.heat - (this.over ? 52 : 38) * dt);
      if (this.over && this.heat <= 8) { this.over = false; }
      const want = playing && a.fire && !this.over;
      this.noLos = want;
      for (const s of this.sats) {
        this.placeSat(s);
        s.up = V.norm(s.pos);
        s.kick = Math.max(0, s.kick - dt * 9);
        s.flash = Math.max(0, s.flash - dt * 5);
        s.wantT = (s.wantT || 0) - dt;
        const rest = V.norm(V.cross(s.ring.ax, s.pos));
        let face = s.wantT > 0 ? s.want : rest;
        if (s.wantT <= 0 && playing && a.lock && !s.off && !segHitsOrigin(s.pos, a.lock.pos, R)) face = V.norm(V.sub(a.lock.pos, s.pos));
        if (s.off > 0) {
          s.off -= playing ? dt : 0;
          if (Math.random() < dt * 9) this.fx.emit(s.pos, V.mul(randDir(), 0.5), 0.5, 0.9, [0.5, 0.45, 0.42], 0.4, 2, 0.7);
          if (s.off <= 0) { s.off = 0; s.hp = 100; this.fx.ring(s.pos, 2.4, 0.5, [0.4, 1, 0.8], 1.4); this.hooks.toast('衛星 復旧'); }
          continue;
        }
        s.fwd = V.turn(s.fwd, face, dt * 9);
        if (!playing) continue;
        s.cd -= dt; s.acd -= dt;
        if (want && s.cd <= 0) {
          if (this.fire(s, a.lock, this.st.dmg)) {
            this.noLos = false;
            s.cd = this.st.rate * (rapid ? 0.55 : 1) * rand(0.94, 1.06); s.acd = 0.7;
            this.firedAt = this.time;
            if (!rapid) this.heat += (8.5 / Math.max(4, this.sats.length)) * this.st.heat;
          }
        } else if (want) this.noLos = false;
        else if (s.acd <= 0) {
          s.acd = 1.5 / (1 + 0.55 * this.st.auto);
          const e = this.nearest(s, 17 + this.st.auto * 3);
          if (e) this.fire(s, e, this.st.dmg * (0.4 + 0.12 * this.st.auto), true);
        }
      }
      if (this.heat >= 100 && !this.over) { this.heat = 100; this.over = true; this.snd.overheat(); this.hooks.hint('heat'); }
    }

    launchMissiles() {
      if (this.state !== 'playing') return;
      if (this.missileT > 0) { this.snd.empty(); return; }
      const a = this.aim, cam = this.cam;
      const list = this.enemies.filter((e) => e.alive && e.vis > 0.5 && !(e.type === 'boss' && e.gens.length)).map((e) => {
        const q = cam.project(e.pos), near = q.z > 1 ? Math.hypot(q.x - a.x, q.y - a.y) : 2000;
        return { e, s: near + (e.tti < 6 ? -260 : 0) + (e.type === 'gunship' || e.type === 'hunter' ? -120 : 0) };
      }).sort((x, y) => x.s - y.s);
      const sats = this.sats.filter((s) => !s.off);
      if (!list.length || !sats.length) { this.snd.empty(); this.hooks.toast(sats.length ? '誘導弾: 目標なし' : '稼働中の衛星なし'); return; }
      // 体力に応じて重ねて割り当てる
      const n = this.st.missiles, tg = [];
      for (const { e } of list) for (let k = 0; k < Math.max(1, Math.ceil(e.hp / 45)) && tg.length < n; k++) tg.push(e);
      for (let i = 0; i < n; i++) {
        const s = sats[i % sats.length], e = tg[i % tg.length];
        const out = V.norm(V.add(s.up, V.mul(randDir(), 0.7)));
        this.missiles.push({ p: V.mad(s.pos, out, 0.8), v: V.mul(out, 9), e, t: 7, delay: i * 0.05, trail: [], ph: rand(6) });
        this.snd.missile(this.pan(s.pos));
      }
      this.missileT = this.st.missileCd;
    }

    fireNova() {
      if (this.state !== 'playing') return;
      if (this.charge < 100) { this.snd.empty(); return; }
      this.charge = 0;
      this.nova = { r: R, hit: new Set() };
      this.snd.nova();
      this.cam.shake = Math.max(this.cam.shake, 0.8);
      this.bolts.length = 0;
    }
    updateNova(dt) {
      const n = this.nova;
      if (!n) return;
      n.r += dt * (26 + n.r * 0.6);
      for (const e of this.enemies) {
        if (!e.alive || n.hit.has(e) || V.len(e.pos) > n.r) continue;
        n.hit.add(e);
        if (e.path) { e.vel = V.mul(V.norm(e.pos), 5); this.trace(e); }
        this.damage(e, (e.type === 'boss' || e.type === 'gen' ? 110 : 130) + this.wave * 4, e.pos, true);
      }
      if (n.r > 58) this.nova = null;
    }

    updateShots(dt) {
      const out = [];
      for (const s of this.shots) {
        s.t -= dt;
        s.v = V.mad(s.v, grav(s.p), dt);
        const q = V.mad(s.p, s.v, dt);
        let hit = null, ht = 2;
        for (const e of this.enemies) {
          if (!e.alive || e.vis < 0.5) continue;
          const c = segPoint(s.p, q, e.pos);
          if (c.d < e.r + 0.35 && c.t < ht) { ht = c.t; hit = e; }
        }
        if (hit) {
          const at = V.lerp(s.p, q, ht);
          if (!s.auto) this.landed++;
          this.damage(hit, s.dmg, at);
          if (s.splash) {
            this.fx.emit(at, [0, 0, 0], s.splash * 0.9, 0.22, [1, 0.6, 0.25], 1.4, 0);
            this.fx.ring(at, s.splash, 0.25, [1, 0.6, 0.25], 0.8);
            for (const e of this.enemies) if (e.alive && e !== hit && V.dist(e.pos, at) < s.splash + e.r) this.damage(e, s.dmg * 0.5, e.pos, true);
          }
          continue;
        }
        const ground = V.len(q) < R;
        if (ground || s.t <= 0) {
          if (ground) this.fx.spark(q, 3, 3, [1, 0.6, 0.3], V.norm(q));
          // 目標が先に落ちていた弾は、外れに数えない
          if (!s.auto && s.e && !s.e.alive) this.fired--;
          continue;
        }
        s.p = q;
        out.push(s);
      }
      this.shots = out;
    }

    updateMissiles(dt) {
      this.missiles = this.missiles.filter((m) => {
        if (m.delay > 0) { m.delay -= dt; return true; }
        m.t -= dt;
        if (!m.e || !m.e.alive) m.e = this.nearestAny(m.p);
        const sp = Math.min(36, V.len(m.v) + 34 * dt);
        let dir = V.norm(m.v);
        if (m.e) {
          const d = V.dist(m.p, m.e.pos);
          let want = V.norm(V.sub(V.mad(m.e.pos, m.e.vel, d / 36), m.p));
          // 惑星が邪魔なら外側へ迂回する
          if (segHitsOrigin(m.p, m.e.pos, R + 1.5)) want = V.norm(V.add(want, V.mul(V.norm(m.p), 1.25 * clamp(20 / V.len(m.p), 0.4, 1.6))));
          dir = V.turn(dir, want, dt * (4.4 + (7 - m.t) * 1.6));
        }
        m.v = V.mul(dir, sp);
        const q = V.mad(m.p, m.v, dt);
        m.trail.push(m.p); if (m.trail.length > 22) m.trail.shift();
        if (Math.random() < dt * 40) this.fx.emit(m.p, V.mul(m.v, -0.08), 0.28, 0.5, [1, 0.72, 0.4], 0.5, 2, 1.2);
        for (const e of this.enemies) {
          if (!e.alive || e.vis < 0.5 || segPoint(m.p, q, e.pos).d > e.r + 0.45) continue;
          this.fx.boom(q, 0.7, [1, 0.7, 0.3]);
          this.snd.boom(0.7, this.pan(q));
          this.damage(e, 45 * (this.st.dmg / 10) ** 0.6, q, true);
          return false;
        }
        m.p = q;
        if (m.t < 0 || V.len(q) < R) { this.fx.boom(q, 0.4, [1, 0.7, 0.3]); return false; }
        return true;
      });
    }
    nearestAny(p) {
      let b = null, bd = 1e9;
      for (const e of this.enemies) if (e.alive && e.vis > 0.5 && !(e.type === 'boss' && e.gens.length)) { const d = V.dist(p, e.pos); if (d < bd) { bd = d; b = e; } }
      return b;
    }

    // ---------- 損害 ----------
    damage(e, amount, at, quiet) {
      if (!e.alive || this.state === 'dying') return;
      if (e.type === 'boss' && e.gens.length) {
        amount *= 0.08; e.shieldFx = 1;
        this.snd.armor(this.pan(at));
        this.fx.spark(at, 3, 6, [0.6, 0.8, 1]);
        this.hooks.hint('boss');
      } else if (!quiet) { this.fx.spark(at, 5, 8, e.d.col, V.norm(V.sub(at, e.pos))); this.snd.hit(this.pan(at)); }
      e.hp -= amount;
      e.flash = 1;
      const b = e.parent || (e.type === 'boss' ? e : null);
      if (b) {
        this.comboT = Math.max(this.comboT, 2.5);
        if (b.mode === 'charge') {
          b.break -= amount;
          if (b.break <= 0) {
            b.mode = 'stun'; b.t = 3.2;
            this.addScore(1000, b.pos);
            this.hooks.toast('主砲照射を阻止');
            this.fx.boom(V.mad(b.pos, b.fwd, 3), 1.6, [1, 0.5, 0.25]); this.snd.boom(2, this.pan(b.pos));
          }
        }
      }
      if (e.hp <= 0) this.kill(e);
    }
    addScore(base, pos) {
      const n = Math.round((base * this.mult * this.diff.score) / 10) * 10;
      this.score += n;
      if (pos) this.fx.text(pos, '+' + n.toLocaleString('ja-JP'), this.mult >= 3 ? 'hot' : '');
    }
    kill(e) {
      e.alive = false;
      const title = this.state === 'title', size = { frag: 0.55, meteor: 0.95, boulder: 1.8, drone: 0.8, gunship: 1.7, hunter: 1.3, phantom: 1.2, gen: 1.7, boss: 4.5 }[e.type];
      this.fx.boom(e.pos, size, e.d.col, e.vel);
      if (!title) this.snd.boom(size, this.pan(e.pos));
      if (e.type === 'boulder') for (let i = 0; i < 3; i++) {
        const d = randDir(), f = this.spawn('frag', d, { pos: V.mad(e.pos, d, 1.2), vel: V.add(V.mul(e.vel, 0.9), V.mul(d, rand(1, 2))) });
        if (this.nova && this.nova.hit.has(e)) this.nova.hit.add(f);
      }
      if (title) return;
      this.kills++; this.combo++; this.comboT = 4.5;
      if (this.combo > this.maxCombo) this.maxCombo = this.combo;
      if (this.combo % 10 === 0) this.hooks.toast(`${this.combo}連続撃破`);
      this.addScore(e.d.score, e.pos);
      if (this.charge < 100 && (this.charge = Math.min(100, this.charge + 2 + Math.min(3, this.combo * 0.12) + (e.type === 'gen' ? 6 : 0))) >= 100) { this.snd.ready(); this.hooks.hint('nova'); }
      this.dry++;
      if (e.type === 'gen') {
        const b = e.parent;
        b.gens = b.gens.filter((g) => g !== e);
        if (!b.gens.length) { this.hooks.toast('装甲消失 — 核を撃て'); this.cam.shake = 0.6; this.dropPod(e.pos, pick(['rapid', 'spread'])); }
      } else if (e.type === 'boss') this.bossDown(e);
      else if (Math.random() < e.d.drop || this.dry > 13) this.dropPod(e.pos);
      if (size > 1.5) this.cam.shake = Math.max(this.cam.shake, 0.3);
    }
    bossDown(b) {
      this.boss = null; this.slowmo = 1.6; this.cam.shake = 1.2;
      this.snd.boom(4, 0); this.snd.nova();
      for (let i = 0; i < 9; i++) this.fx.boom(V.mad(b.pos, randDir(), rand(1, 5)), rand(0.8, 2.2), pick([[1, 0.5, 0.2], [1, 0.75, 0.3], [1, 0.3, 0.15]]));
      this.fx.ring(b.pos, 22, 1.5, [1, 0.6, 0.3], 2);
      this.bolts.length = 0;
      for (const e of this.enemies) if (e.alive && e.type === 'drone') this.damage(e, 999, e.pos, true);
      this.dropPod(b.pos, 'repair'); this.dropPod(V.mad(b.pos, randDir(), 3), 'shield');
      this.hooks.toast(`${b.name} 撃沈`);
    }

    // 防衛圏への被害。障壁が残っていれば障壁が受ける
    hitPlanet(dmg, pos, quiet) {
      if (this.state !== 'playing') { if (this.state === 'title') this.addHit(pos); return; }
      dmg *= this.diff.dmg;
      this.regenWait = 6;
      if (this.shield > 0) {
        this.addHit(pos);
        if (!quiet) this.snd.shield(this.pan(pos));
        this.shield -= dmg;
        this.cam.shake = Math.max(this.cam.shake, quiet ? 0.25 : 0.32);
        if (this.shield > 0) return;
        dmg = -this.shield; this.shield = 0; this.shieldBreak = 1;
        this.snd.shieldDown(); this.hooks.toast('障壁 消失', 'warn');
        if (dmg < 0.5) return;
      }
      this.hp -= dmg;
      this.combo = 0;
      this.hurt = Math.min(0.7, this.hurt + 0.2 + dmg * 0.03);
      this.cam.shake = Math.max(this.cam.shake, Math.min(1, 0.4 + dmg * 0.03));
      if (!quiet || Math.random() < 0.1) { this.snd.planet(); this.scar(pos, dmg); }
      if (this.hp <= 0) this.planetLost();
      else if (this.hp < 30 && this.hp + dmg >= 30) this.hooks.toast('地表 壊滅寸前', 'warn');
    }
    addHit(pos) { const h = this.hits[this.hitI++ % 8]; h.p = V.norm(pos); h.t = 0; }
    scar(pos, dmg) { const s = this.scars[this.scarI++ % 12]; s.p = spinXZ(V.norm(pos), this.spin); s.k = clamp(0.55 + dmg * 0.03, 0.6, 1); }

    planetLost() {
      this.hp = 0; this.state = 'dying'; this.dying = 0; this.slowmo = 0.8; this.aim.fire = false; this.nova = null;
      this.hooks.hideBanner();
      this.snd.over(); this.snd.nova(); this.cam.shake = 1.3;
    }
    dyingStep(dt) {
      this.dying += dt;
      if (Math.random() < dt * 9) {
        const d = randDir(), p = V.mul(d, R);
        this.scar(p, 20); this.fx.boom(p, rand(0.7, 1.9), [1, 0.42, 0.14], V.mul(d, 8)); this.snd.boom(2, this.pan(p));
      }
      if (this.dying > 3.4) { this.state = 'over'; this.hooks.over(); }
    }

    waveClear() {
      this.bolts.length = 0;
      const bonus = 500 + this.wave * 100, clean = this.hp >= this.waveHp0;
      this.score += Math.round((bonus * (clean ? 2 : 1) * this.diff.score) / 10) * 10;
      this.snd.clear();
      this.hooks.banner('防衛成功', clean ? '地表無傷 — 報酬2倍' : `第${AK.kanji(this.wave)}波を退けた`);
      for (const p of this.pods) p.auto = true; // 残った補給は自動で回収
    }
    offerUpgrade() {
      const U = AK.UPGRADES, pool = Object.keys(U).filter((k) => (this.taken[k] || 0) < U[k].max && (!U[k].if || U[k].if(this)));
      const out = [];
      while (out.length < 3 && pool.length) {
        let t = rand(pool.reduce((a, k) => a + U[k].w, 0)), i = 0;
        while (i < pool.length - 1 && (t -= U[pool[i]].w) > 0) i++;
        out.push(pool.splice(i, 1)[0]);
      }
      this.state = 'upgrade'; this.choices = out; this.aim.fire = false; this.combo && (this.comboT = 4.5);
      this.hooks.upgrade(out);
    }
    choose(i) {
      const k = this.choices && this.choices[i];
      if (this.state !== 'upgrade' || !k) return false;
      this.taken[k] = (this.taken[k] || 0) + 1;
      AK.UPGRADES[k].f(this);
      this.choices = null;
      this.snd.confirm();
      this.nextWave();
      return true;
    }

    // ---------- 補給ポッド ----------
    dropPod(pos, kind) {
      this.dry = 0;
      kind = kind || pick(this.hp < 55 ? ['repair', 'repair', 'shield', 'rapid', 'spread', 'slow'] : ['rapid', 'spread', 'slow', 'shield', this.hp < 90 ? 'repair' : 'rapid']);
      this.pods.push({ kind, pos: pos.slice(), t: 14, taken: 0, ph: rand(6) });
      this.hooks.hint('pod');
    }
    updatePods(dt) {
      this.pods = this.pods.filter((p) => {
        const r = V.len(p.pos), n = V.mul(p.pos, 1 / r);
        if (!p.taken) {
          // 取りやすい高度まで寄せて漂わせる
          p.pos = V.mul(V.rot(n, [0, 1, 0], dt * 0.05), r + (21 - r) * damp(0.8, dt));
          if (this.state === 'playing') p.t -= dt;
          let s = null, bd = 1e9;
          for (const q of this.sats) { const d = V.dist(q.pos, p.pos); if (d < bd) { bd = d; s = q; } }
          if (this.aim.pod === p || p.auto || bd < 2.6) { p.taken = 0.0001; p.sat = s; }
          return p.t > 0;
        }
        p.taken += dt;
        p.pos = V.lerp(p.pos, p.sat.pos, damp(7, dt));
        if (p.taken < 0.45) return true;
        this.applyPod(p.kind, p.sat.pos);
        return false;
      });
    }
    applyPod(kind, pos) {
      const d = AK.PODS[kind];
      if (d.time) this.buff[kind] = d.time;
      if (kind === 'rapid') { this.heat = 0; this.over = false; }
      if (kind === 'repair') this.hp = Math.min(100, this.hp + 15);
      if (kind === 'shield') { this.shield = this.st.shieldMax; this.addHit(pos); }
      this.snd.pickup();
      this.fx.ring(pos, 3, 0.5, d.col, 1.6);
      this.hooks.toast(`${d.name}: ${d.note}`, 'good');
    }

    // ---------- 敵 ----------
    updateEnemy(e, dt) {
      e.age += dt;
      e.flash = Math.max(0, e.flash - dt * 9);
      const r = V.len(e.pos), n = V.mul(e.pos, 1 / r), sp = e.spd;
      if (e.path) this.moveRock(e, dt, r);
      else if (e.type === 'drone') {
        // 螺旋を描きながら突入
        const u = V.ortho(n), w = V.cross(n, u), a = e.age * 2.3 + e.ph, amp = clamp((r - 12) * 0.35, 0, 6.5);
        const want = V.add(V.mul(n, -7.2 * sp), V.add(V.mul(u, Math.cos(a) * amp), V.mul(w, Math.sin(a) * amp)));
        e.vel = V.lerp(e.vel, want, damp(3.2, dt));
        e.pos = V.mad(e.pos, e.vel, dt);
        e.fwd = V.norm(e.vel); e.up = n;
        e.tti = (r - R) / (7.2 * sp);
      } else if (e.type === 'gunship') this.moveGunship(e, dt, r, n);
      else if (e.type === 'hunter') this.moveHunter(e, dt, r, n);
      else if (e.type === 'phantom') this.movePhantom(e, dt, r, n);
      else if (e.type === 'boss') this.moveBoss(e, dt, r, n);
      else if (e.type === 'gen') {
        const b = e.parent, a = b.ringA + (e.slot * Math.PI) / 2 + Math.PI / 4;
        const [rt, up] = this.bossAxes(b), p = V.add(b.pos, V.add(V.mul(rt, Math.cos(a) * 5.2), V.mul(up, Math.sin(a) * 5.2)));
        if (dt > 0) e.vel = V.mul(V.sub(p, e.pos), 1 / dt);
        if (V.len(e.vel) > 20) e.vel = [0, 0, 0];
        e.pos = p; e.fwd = b.fwd; e.up = V.norm(V.sub(p, b.pos));
        return;
      }
      if (!e.d.dmg) return;
      const nr = V.len(e.pos);
      if (nr < (this.shield > 0 ? SHIELD_R + e.r * 0.4 : R + e.r * 0.2)) {
        e.alive = false;
        this.fx.boom(e.pos, e.type === 'boulder' ? 2 : 1, e.d.col, V.mul(n, 6));
        if (this.state !== 'title') this.snd.boom(e.type === 'boulder' ? 2 : 1, this.pan(e.pos));
        this.hitPlanet(e.d.dmg, e.pos);
      }
    }
    moveRock(e, dt, r) {
      e.vel = V.mad(e.vel, grav(e.pos), dt);
      e.pos = V.mad(e.pos, e.vel, dt);
      e.tti = e.impact ? e.hitAge - e.age : 99;
      if (r > 95 && V.dot(e.pos, e.vel) > 0) e.alive = false;
      // 大気圏に近いほど激しく燃える
      const heat = clamp((22 - r) / 9, 0.12, 1);
      if ((e.em += dt * (10 + heat * 45)) > 1) {
        e.em -= Math.floor(e.em);
        this.fx.emit(V.mad(e.pos, randDir(), e.r * 0.5), V.mul(e.vel, 0.15), e.r * rand(0.5, 0.95), 0.35 + heat * 0.5, [1, 0.42, 0.13], 0.25 + heat * 0.75, heat > 0.5 ? 2 : 0, -0.8);
      }
    }
    moveGunship(e, dt, r, n) {
      const tan = V.norm(V.cross(e.ax, n)), inb = r > e.orbit + 1;
      const want = inb ? V.add(V.mul(n, -9 * e.spd), V.mul(tan, 2)) : V.add(V.mul(tan, 3.2 * e.spd), V.mul(n, (e.orbit - r) * 1.2));
      e.vel = V.lerp(e.vel, want, damp(1.6, dt));
      e.pos = V.mad(e.pos, e.vel, dt);
      e.fwd = V.turn(e.fwd, V.mul(n, -1), dt * 2); e.up = tan;
      if (inb) return;
      e.t -= dt;
      if (e.t <= 0) {
        e.salvo = (e.salvo || 0) + 1;
        e.t = e.salvo % 3 ? 0.24 : 3.1 / e.spd;
        const s = e.salvo % 2 ? 1 : -1, side = V.norm(V.cross(e.up, e.fwd)), p = V.add(e.pos, V.add(V.mul(e.fwd, 1.6), V.mul(side, s * 1)));
        this.bolts.push({ p, v: V.mul(V.norm(V.sub(V.mul(randDir(), 5), p)), 15), dmg: 3.4 });
        this.fx.emit(p, V.mul(e.fwd, 3), 0.9, 0.14, [1, 0.35, 0.15], 2.4, 3);
        this.snd.enemyShot(this.pan(p));
      }
    }
    moveHunter(e, dt, r, n) {
      if (!e.tg || e.tg.off) {
        let bd = 1e9; e.tg = null;
        for (const s of this.sats) if (!s.off) { const d = V.dist(s.pos, e.pos); if (d < bd) { bd = d; e.tg = s; } }
      }
      const s = e.tg;
      e.laser = false;
      let want;
      if (s) {
        const hold = V.mad(s.pos, s.up, 5), d = V.dist(e.pos, s.pos);
        const to = V.sub(hold, e.pos);
        want = V.mul(V.norm(to), Math.min(10 * e.spd, V.len(to) * 2.2));
        if (segHitsOrigin(e.pos, hold, 12.5)) want = V.add(want, V.mul(n, 9));
        e.fwd = V.turn(e.fwd, V.norm(V.sub(s.pos, e.pos)), dt * 5);
        if (d < 8.5) {
          e.laser = true;
          s.hp -= 21 * dt * this.diff.dmg; s.flash = Math.max(s.flash, 0.35);
          if (Math.random() < dt * 25) this.fx.spark(s.pos, 1, 6, [0.75, 0.5, 1]);
          if (s.hp <= 0) {
            s.off = 13; this.fx.boom(s.pos, 1, [0.75, 0.5, 1]); this.snd.satDown(this.pan(s.pos)); this.snd.boom(1, this.pan(s.pos));
            this.hooks.toast('防衛衛星 機能停止', 'warn');
          }
        }
      } else { want = V.mul(n, -8); e.fwd = V.turn(e.fwd, V.mul(n, -1), dt * 5); }
      e.vel = V.lerp(e.vel, want, damp(2.4, dt));
      e.pos = V.mad(e.pos, e.vel, dt);
      e.up = n;
    }
    movePhantom(e, dt, r, n) {
      e.t -= dt;
      // 跳躍直前は半透明になり、狙えない
      e.vis = e.t < 0.35 ? 0.15 : Math.min(1, e.vis + dt * 5);
      const dive = r < 18;
      e.vel = V.lerp(e.vel, V.mul(n, dive ? -9 * e.spd : -1.4), damp(3, dt));
      e.pos = V.mad(e.pos, e.vel, dt);
      e.fwd = V.turn(e.fwd, V.norm(e.vel), dt * 4); e.up = V.ortho(e.fwd);
      e.tti = dive ? (r - R) / (9 * e.spd) : 20;
      if (dive) { e.vis = 1; return; }
      if (e.t > 0) return;
      e.t = 2.5 / e.spd;
      this.fx.ring(e.pos, 3, 0.4, e.d.col, 1.6); this.fx.spark(e.pos, 10, 9, e.d.col);
      const nd = V.rot(n, V.ortho(V.norm(V.add(n, V.mul(randDir(), 0.3)))), rand(0.45, 1) * (Math.random() < 0.5 ? -1 : 1));
      e.pos = V.mul(V.norm(nd), Math.max(17, r - rand(8, 12)));
      this.fx.ring(e.pos, 3, 0.4, e.d.col, 1.6); this.snd.warp(this.pan(e.pos));
    }

    bossAxes(b) { const rt = V.norm(V.cross(b.ax, b.fwd)); return [rt, V.cross(b.fwd, rt)]; }
    moveBoss(b, dt, r, n) {
      const rage = b.phase > 1, om = rage ? 0.075 : 0.045;
      b.fwd = V.mul(n, -1); b.up = b.ax;
      b.ringA += dt * (b.mode === 'stun' ? 0.08 : b.mode === 'charge' ? 1.5 : rage ? 0.75 : 0.45);
      b.shieldFx = Math.max(0, b.shieldFx - dt * 3);
      const nr = b.mode === 'enter' ? Math.max(29, r - 8 * dt) : r + (29 - r) * dt;
      const old = b.pos;
      b.pos = V.mul(V.rot(n, b.ax, (b.mode === 'fire' || b.mode === 'stun' ? 0 : om) * dt), nr);
      if (dt > 0) b.vel = V.mul(V.sub(b.pos, old), 1 / dt);
      b.t -= dt;
      const throwing = b.no % 3 === 2 || b.no >= 3, beaming = b.no % 3 !== 2;
      if (b.mode === 'enter') { if (nr <= 29.01) { b.mode = 'idle'; b.t = 3; } }
      else if (b.mode === 'idle' && b.t <= 0) {
        const k = b.attacks++ % (beaming && throwing ? 3 : 2);
        if (k === 0) this.bossLaunch(b, rage);
        else if (k === 1 && beaming) {
          b.mode = 'charge'; b.t = b.chargeT = rage ? 4 : 5; b.break = b.breakMax = 170 * (b.maxHp / 1300);
          this.snd.charge(b.t); this.hooks.toast('主砲充填 — 撃ち込んで阻止せよ', 'warn');
        } else this.bossThrow(b);
        if (b.mode === 'idle') b.t = rage ? 4.6 : 6.5;
      } else if (b.mode === 'charge') {
        const p = V.mad(b.pos, b.fwd, 3.4), k = 1 - b.t / b.chargeT;
        if (Math.random() < dt * 60) { const d = randDir(); this.fx.emit(V.mad(p, d, 4), V.mul(d, -7), 0.3, 0.5, [1, 0.45, 0.2], 1 + k * 2, 0); }
        if (b.t <= 0) { b.mode = 'fire'; b.t = 2.4; this.snd.beam(2.4); }
      } else if (b.mode === 'fire') {
        const hr = this.shield > 0 ? SHIELD_R : R, p = V.mul(n, hr);
        this.hitPlanet(13 * dt * (1 + 0.15 * (b.no - 1)), p, true);
        if (Math.random() < dt * 40) this.fx.spark(p, 2, 12, [1, 0.5, 0.25], n);
        if (b.t <= 0) { b.mode = 'idle'; b.t = rage ? 3.6 : 5; }
      } else if (b.mode === 'stun') {
        if (Math.random() < dt * 12) this.fx.spark(V.mad(b.pos, randDir(), 2.5), 3, 7, [1, 0.7, 0.4]);
        if (b.t <= 0) { b.mode = 'idle'; b.t = 2; }
      }
      if (b.phase === 1 && b.hp < b.maxHp * 0.5) {
        b.phase = 2;
        this.addGen(b, 0, 0.55); this.addGen(b, 2, 0.55);
        this.hooks.toast('発生器 再起動', 'warn'); this.snd.alarm();
        this.fx.ring(b.pos, 12, 0.8, [1, 0.6, 0.3], 1.6);
      }
    }
    bossLaunch(b, rage) {
      const n = (rage ? 5 : 3) + b.no - 1;
      for (let i = 0; i < n; i++) { const d = randDir(), e = this.spawn('drone', d, { pos: V.mad(b.pos, d, 3) }); e.vel = V.mul(d, 7); }
      if (b.no > 1) this.spawn(b.no % 2 ? 'phantom' : 'hunter', b.fwd, { pos: V.mad(b.pos, b.fwd, -4) });
      this.snd.missile(this.pan(b.pos));
    }
    bossThrow(b) {
      const [rt] = this.bossAxes(b);
      for (const s of b.phase > 1 ? [-1, 0, 1] : [-1, 1]) this.spawn('boulder', b.fwd, { pos: V.add(b.pos, V.add(V.mul(b.fwd, 4), V.mul(rt, s * 3.4))), vel: V.add(V.mul(b.fwd, 3.4), V.mul(rt, s * 1.6)) });
      this.fx.ring(V.mad(b.pos, b.fwd, 4), 6, 0.5, [1, 0.6, 0.3], 1.2);
      this.snd.boom(1.8, this.pan(b.pos));
    }

    updateBolts(dt) {
      this.bolts = this.bolts.filter((b) => {
        b.p = V.mad(b.p, b.v, dt);
        if (V.len(b.p) > (this.shield > 0 ? SHIELD_R : R)) return true;
        this.fx.boom(b.p, 0.45, [1, 0.35, 0.15], V.mul(V.norm(b.p), 6));
        this.hitPlanet(b.dmg, b.p);
        return false;
      });
    }

    // いちばん急いで対処すべき敵
    topThreat() {
      let best = null, bs = -1;
      for (const e of this.enemies) {
        if (!e.alive || e.type === 'gen') continue;
        const s = this.threat(e);
        if (s > bs) { bs = s; best = e; }
      }
      return best;
    }
    threat(e) {
      if (e.type === 'boss') return e.mode === 'charge' || e.mode === 'fire' ? 0.9 : 0.12;
      if (e.type === 'gunship') return V.len(e.pos) < 32 ? 0.22 : 0.06;
      if (e.type === 'hunter') return e.laser ? 0.3 : 0.1;
      return (e.d.dmg / 8) / Math.max(1, e.tti);
    }

    // ---------- 描画登録 ----------
    draw(r) {
      const T = this.time;
      for (const g of this.rings) {
        const N = 96;
        let a = V.mul(g.u, g.r);
        for (let i = 1; i <= N; i++) {
          const t = (i / N) * Math.PI * 2, b = V.mul(V.add(V.mul(g.u, Math.cos(t)), V.mul(g.w, Math.sin(t))), g.r);
          const c = [0.55, 0.62, 0.58, i % 8 === 0 ? 0.55 : 0.2];
          r.line(a, b, c, c, 0.035);
          a = b;
        }
      }
      for (const s of this.sats) {
        const off = s.off > 0, p = V.mad(s.pos, s.fwd, -0.22 * s.kick);
        const grow = Math.min(1, 0.2 + (T - s.born) * 1.5);
        r.mesh('sat', M.basis(p, s.fwd, s.up, 0.72 * grow), off ? [0.3, 0.28, 0.28, 0] : [1, 1, 1, 1], off ? [0.35, 0.05, 0.02] : [0.10, 0.22, 0.2], s.flash * 0.6);
        // 通った跡を軌道に沿って光らせる
        const a0 = s.ph + T * s.ring.om, g = s.ring;
        let q = s.pos;
        for (let i = 1; i < 12 && !off; i++) {
          const a = a0 - i * 0.035, b = V.mul(V.add(V.mul(g.u, Math.cos(a)), V.mul(g.w, Math.sin(a))), g.r), k = 1 - i / 12;
          r.line(q, b, [0.35, 0.95, 0.75, k * 0.8], [0.35, 0.95, 0.75, (k - 0.08) * 0.8], 0.09 * k);
          q = b;
        }
        if (!off) r.sprite(p[0] + s.up[0] * 0.5, p[1] + s.up[1] * 0.5, p[2] + s.up[2] * 0.5, 0.32, 0.4, 1, 0.8, 0.7 + 0.5 * Math.sin(T * 5 + s.ph), 0, 0);
      }
      for (const e of this.enemies) this.drawEnemy(r, e, T);
      for (const s of this.shots) {
        const c = s.auto ? [0.45, 1, 0.78] : [1, 0.7, 0.26], tail = V.mad(s.p, s.v, s.auto ? -0.025 : -0.06);
        r.line(tail, s.p, [...c, 0], [...c, s.auto ? 1.2 : 2.6], s.auto ? 0.08 : 0.12);
        if (!s.auto) r.sprite(s.p[0], s.p[1], s.p[2], 0.3, 1, 0.8, 0.45, 1, 0, 0);
      }
      for (const b of this.bolts) {
        r.line(V.mad(b.p, b.v, -0.09), b.p, [1, 0.25, 0.1, 0], [1, 0.38, 0.16, 3.4], 0.26);
        r.sprite(b.p[0], b.p[1], b.p[2], 0.85, 1, 0.3, 0.12, 1.5, 0, 0);
      }
      for (const m of this.missiles) {
        if (m.delay > 0) continue;
        const f = V.norm(m.v);
        r.mesh('missile', M.basis(m.p, f, V.ortho(f), 1), [1, 1, 1, 1], [0.4, 0.3, 0.2], 0);
        for (let i = 1; i < m.trail.length; i++) { const k = i / m.trail.length; r.line(m.trail[i - 1], m.trail[i], [1, 0.62, 0.3, k * k * 0.9], [1, 0.62, 0.3, k * k * 0.9], 0.13 * k); }
        r.sprite(m.p[0] - f[0] * 0.5, m.p[1] - f[1] * 0.5, m.p[2] - f[2] * 0.5, 0.6, 1, 0.7, 0.35, 1.8, 0, 0);
      }
      for (const p of this.pods) {
        const d = AK.PODS[p.kind], n = V.norm(p.pos), f = V.rot(V.ortho(n), n, T * 1.2 + p.ph);
        const blink = p.t < 4 && Math.sin(T * 14) > 0.3 ? 0.35 : 1;
        r.mesh('pod', M.basis(p.pos, f, n, 1), [...d.col, blink], V.mul(d.col, 0.7), 0);
        r.sprite(p.pos[0], p.pos[1], p.pos[2], 2.1 + 0.25 * Math.sin(T * 4), ...d.col, 0.75 * blink, 0, 0);
        if (p.taken) r.line(p.pos, p.sat.pos, [...d.col, 1.6], [...d.col, 0.3], 0.12);
      }
      if (this.nova) {
        const k = 1 - this.nova.r / 58, e = this.cam.eye, dd = V.dot(e, e), rr = Math.min(this.nova.r, Math.sqrt(dd) * 0.9);
        const c = V.mul(e, (rr * rr) / dd), s = Math.sqrt(Math.max(0, rr * rr - V.dot(c, c))); // 球の輪郭に合わせた輪
        r.sprite(c[0], c[1], c[2], s * 1.05, 0.45, 0.95, 0.8, 0.9 * k * k, 1, 0);
        r.sprite(c[0], c[1], c[2], s * 0.9, 1, 0.75, 0.45, 0.4 * k * k, 1, 0);
        r.sprite(0, 0, 0, 22, 0.5, 1, 0.85, 0.9 * k * k, 0, 0);
      }
      this.fx.draw(r);
    }

    drawEnemy(r, e, T) {
      const c = e.d.col, fl = e.flash * 0.75;
      if (e.path) {
        const f = V.rot(V.ortho(e.ax), e.ax, e.age * e.spin), hot = clamp((22 - V.len(e.pos)) / 10, 0, 1);
        r.mesh('rock' + e.seed, M.basis(e.pos, f, e.ax, e.r * 1.05), [1, 1, 1, 0], [0.5 + hot * 2.4, 0.16 + hot * 0.7, 0.06 + hot * 0.12], fl);
        if (hot > 0) r.sprite(e.pos[0], e.pos[1], e.pos[2], e.r * 3, 1, 0.4, 0.12, hot * 0.7, 0, 0);
        this.drawPath(r, e, T);
        return;
      }
      const rim = V.mul(c, 0.75);
      const at = (d) => V.mad(e.pos, e.fwd, d);
      const glow = (p, s, a) => r.sprite(p[0], p[1], p[2], s, c[0], c[1], c[2], a, 0, 0);
      if (e.type === 'drone') {
        r.mesh('drone', M.basis(e.pos, e.fwd, V.rot(e.up, e.fwd, e.age * 2.2), 1.15), [1, 1, 1, 1], rim, fl);
        r.line(at(-0.9), at(-3.4), [...c, 1.7], [...c, 0], 0.26); glow(at(-0.9), 0.9, 1.1);
      } else if (e.type === 'gunship') {
        r.mesh('gunship', M.basis(e.pos, e.fwd, e.up, 1.2), [1, 1, 1, 1], rim, fl);
        glow(at(-1.8), 1.3, 0.9);
      } else if (e.type === 'hunter') {
        r.mesh('hunter', M.basis(e.pos, e.fwd, V.rot(e.up, e.fwd, e.age * 0.9), 1.2), [1, 1, 1, 1], rim, fl);
        glow(at(-0.8), 1.1, 0.9);
        if (e.laser && e.tg) { const w = 0.1 + 0.05 * Math.sin(T * 60); r.line(at(0.7), e.tg.pos, [...c, 2.6], [...c, 2.6], w); glow(e.tg.pos, 1.3, 1.3); }
      } else if (e.type === 'phantom') {
        r.mesh('phantom', M.basis(e.pos, e.fwd, V.rot(e.up, e.fwd, T * 2.4), 1.25 * (0.55 + 0.45 * e.vis)), [e.vis, e.vis, e.vis, e.vis], V.mul(c, 0.5 + 0.8 * e.vis), fl);
        glow(e.pos, 1.8, 0.5 * e.vis);
      } else if (e.type === 'gen') {
        r.mesh('gen', M.basis(e.pos, e.fwd, e.up, 1.25), [1, 1, 1, 1], rim, fl);
        glow(e.pos, 1.9, 0.55 + 0.2 * Math.sin(T * 6 + e.slot));
        const k = 0.35 + 0.25 * Math.sin(T * 9 + e.slot * 2);
        r.line(e.pos, e.parent.pos, [...c, k], [...c, k * 0.2], 0.12);
      } else if (e.type === 'boss') {
        const open = !e.gens.length;
        r.mesh('boss', M.basis(e.pos, e.fwd, V.rot(e.up, e.fwd, -e.ringA * 0.4), 1.12), [1, 1, 1, open ? 1.5 : 0.7], open ? rim : [0.3, 0.4, 0.6], fl * (open ? 0.6 : 0.15));
        const [rt, up] = this.bossAxes(e);
        r.mesh('bossRing', M.basis(e.pos, e.fwd, V.add(V.mul(rt, -Math.sin(e.ringA)), V.mul(up, Math.cos(e.ringA))), 1), [1, 1, 1, 1], V.mul(rim, 0.6), 0);
        glow(at(-4), 3.4, 1);
        if (!open) r.sprite(e.pos[0], e.pos[1], e.pos[2], 4.2, 0.5, 0.75, 1, 0.12 + e.shieldFx * 0.7, 1, 0);
        const m = at(3.4);
        if (e.mode === 'charge') { const k = 1 - e.t / e.chargeT; glow(m, 1 + k * 3.2, 1 + k * 2.6); r.sprite(m[0], m[1], m[2], 6 - k * 4.5, 1, 0.5, 0.2, 0.9, 1, 0); r.line(m, V.mul(V.norm(e.pos), R), [...c, 0.5 * k], [...c, 0.5 * k], 0.07); }
        if (e.mode === 'fire') {
          const k = Math.min(1, (2.4 - e.t) * 6, e.t * 4), end = V.mul(V.norm(e.pos), this.shield > 0 ? SHIELD_R : R), w = 1 + 0.12 * Math.sin(T * 70);
          r.line(m, end, [1, 0.26, 0.1, 0.8 * k], [1, 0.26, 0.1, 0.8 * k], 1.7 * w * k);
          r.line(m, end, [1, 0.72, 0.5, 1.7 * k], [1, 0.72, 0.5, 1.7 * k], 0.5 * w * k);
          glow(end, 4 * w, 1.1 * k); glow(m, 3, 2 * k);
        }
      }
    }

    // 落下予測線と着弾点。切迫するほど濃くなる
    drawPath(r, e, T) {
      if ((this.state !== 'playing' && this.state !== 'upgrade') || !e.impact || e.tti > 9) return;
      const k = clamp(1 - e.tti / 9, 0.12, 1), i0 = Math.max(0, Math.floor((e.age - e.pathAge) / PATH_DT) + 1), c = [1, 0.33, 0.14, 0.95 * k];
      for (let i = i0; i < e.path.length - 1; i++) if ((i & 1) === 0) r.line(e.path[i], e.path[i + 1], c, c, 0.05);
      const n = e.impact, u = V.ortho(n), w = V.cross(n, u), rad = e.r * 0.9 + e.tti * 0.28, ctr = V.mul(n, this.shield > 0 ? SHIELD_R + 0.05 : R + 0.12);
      const pt = (a, q) => V.add(ctr, V.add(V.mul(u, Math.cos(a) * q), V.mul(w, Math.sin(a) * q)));
      for (let j = 0; j < 24; j++) if (j % 6 < 4) { const a = (j / 24) * 6.2832 + T, b = ((j + 1) / 24) * 6.2832 + T; r.line(pt(a, rad), pt(b, rad), c, c, 0.07); }
    }

    // 惑星シェーダーなどへ渡す環境値
    env() {
      const sc = new Float32Array(48), h = new Float32Array(32);
      this.scars.forEach((s, i) => sc.set([...s.p, s.k], i * 4));
      this.hits.forEach((s, i) => h.set([...s.p, s.t], i * 4));
      return { R, sun: AK.WORLD.SUN, time: this.time, spin: this.spin, hp: this.hp / 100, scars: sc, shieldR: SHIELD_R, shield: this.shield / this.st.shieldMax, shieldBreak: this.shieldBreak, hits: h, post: [this.hurt, this.buff.slow > 0 ? Math.min(1, this.buff.slow) : 0, 0] };
    }
  }
  AK.Game = Game;
})();
