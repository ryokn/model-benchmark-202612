// 数値調整用の定義表。バランスを変えるときは基本的にここだけを触る
(function () {
  'use strict';
  const AK = window.AK;

  // 惑星半径を10とする独自単位。GM は半径14.5の円軌道が約38秒で一周する値
  AK.WORLD = { R: 10, SHIELD_R: 11.4, GM: 83, SPAWN_R: 62, SUN: AK.V.norm([0.72, 0.34, 0.42]) };

  AK.DIFF = {
    easy: { name: '見習い', dmg: 0.6, hp: 0.85, speed: 0.88, lock: 66, score: 0.7 },
    normal: { name: '標準', dmg: 1, hp: 1, speed: 1, lock: 48, score: 1 },
    hard: { name: '熟練', dmg: 1.35, hp: 1.2, speed: 1.14, lock: 32, score: 1.5 },
  };

  // r: 当たり半径、dmg: 防衛圏に届いたときの被害、drop: 補給ポッドの出やすさ
  AK.ENEMY = {
    meteor: { name: '隕石', hp: 20, r: 1.15, dmg: 8, score: 100, drop: 0.06, col: [1, 0.5, 0.2] },
    boulder: { name: '巨岩', hp: 95, r: 2.2, dmg: 22, score: 250, drop: 0.15, col: [1, 0.5, 0.2] },
    frag: { name: '破砕片', hp: 10, r: 0.72, dmg: 4, score: 60, drop: 0.02, col: [1, 0.5, 0.2] },
    drone: { name: '特攻機', hp: 14, r: 1.0, dmg: 6, score: 120, drop: 0.07, col: [1, 0.32, 0.14] },
    gunship: { name: '砲艦', hp: 120, r: 1.75, dmg: 0, score: 400, drop: 0.35, col: [1, 0.36, 0.16] },
    hunter: { name: '狩人', hp: 60, r: 1.3, dmg: 10, score: 350, drop: 0.35, col: [0.68, 0.42, 1] },
    phantom: { name: '幻影機', hp: 42, r: 1.2, dmg: 12, score: 400, drop: 0.3, col: [0.4, 0.85, 1] },
    gen: { name: '発生器', hp: 170, r: 1.25, dmg: 0, score: 800, drop: 0, col: [1, 0.72, 0.25] },
    boss: { name: '母艦', hp: 1300, r: 2.9, dmg: 0, score: 5000, drop: 0, col: [1, 0.34, 0.14] },
  };
  AK.BOSS_NAMES = ['母艦 羅睺', '投石母艦 計都', '終焉母艦 天狗'];

  // 戦場で拾う一時的な補給
  AK.PODS = {
    rapid: { name: '連射', glyph: '連', time: 10, col: [1, 0.76, 0.28], css: '#ffc247', note: '発射間隔を短縮、発熱なし' },
    spread: { name: '拡散', glyph: '拡', time: 10, col: [1, 0.55, 0.3], css: '#ff9a5c', note: '一射ごとに三発' },
    slow: { name: '時滞', glyph: '滞', time: 7, col: [0.55, 0.75, 1], css: '#9cc4ff', note: '敵の時間を遅くする' },
    repair: { name: '修復', glyph: '修', time: 0, col: [0.75, 1, 0.45], css: '#c4f07a', note: '地表を15回復' },
    shield: { name: '障壁', glyph: '壁', time: 0, col: [0.35, 1, 0.75], css: '#7fe8c4', note: '障壁を全回復' },
  };

  // ウェーブの合間に選ぶ恒久強化。max は取得上限
  AK.UPGRADES = {
    sat: { glyph: '増', name: '衛星増設', text: '防衛衛星を1基追加', max: 4, w: 1.6, f: (g) => g.addSat() },
    rate: { glyph: '速', name: '高速装填', text: '主砲の発射間隔 −15%', max: 5, w: 1.2, f: (g) => (g.st.rate *= 0.85) },
    dmg: { glyph: '徹', name: '徹甲弾頭', text: '主砲の威力 +25%', max: 6, w: 1.2, f: (g) => (g.st.dmg *= 1.25) },
    cool: { glyph: '冷', name: '冷却循環', text: '主砲の発熱 −22%', max: 4, w: 1, f: (g) => (g.st.heat *= 0.78) },
    splash: { glyph: '炸', name: '炸裂信管', text: '着弾時、周囲にも半分の損害', max: 3, w: 0.9, f: (g) => (g.st.splash += 1.7) },
    msl: { glyph: '誘', name: '誘導弾増設', text: '一斉発射数 +2', max: 4, w: 1, f: (g) => { g.st.missiles += 2; } },
    mrate: { glyph: '充', name: '急速充填', text: '誘導弾の充填時間 −20%', max: 4, w: 0.8, f: (g) => (g.st.missileCd *= 0.8) },
    auto: { glyph: '律', name: '自律射撃', text: '衛星の自動迎撃を強化', max: 4, w: 1, f: (g) => (g.st.auto += 1) },
    smax: { glyph: '壁', name: '障壁増幅', text: '障壁の上限 +25、全回復', max: 5, w: 1, f: (g) => { g.st.shieldMax += 25; g.shield = g.st.shieldMax; } },
    sreg: { glyph: '再', name: '障壁再生', text: '障壁の再生速度 +45%', max: 4, w: 0.9, f: (g) => (g.st.regen *= 1.45) },
    heal: { glyph: '復', name: '地表復旧', text: '地表を35回復', max: 99, w: 1, f: (g) => (g.hp = Math.min(100, g.hp + 35)), if: (g) => g.hp < 85 },
  };

  // 5波までは敵を一種ずつ紹介し、6波以降は予算制で自動編成する
  AK.buildWave = function (n) {
    const q = [];
    const put = (type, count, t0, gap, group) => { for (let i = 0; i < count; i++) q.push({ t: t0 + i * gap, type, group: group === undefined ? q.length + 100 : group }); };
    if (n === 1) { put('meteor', 3, 0.5, 2.4); put('meteor', 6, 8.5, 1.6); }
    else if (n === 2) { put('meteor', 5, 0.5, 2.6); put('drone', 3, 3, 0.45, 1); put('drone', 4, 11, 0.4, 2); put('boulder', 1, 14, 1); }
    else if (n === 3) { put('gunship', 1, 1, 1); put('meteor', 6, 3, 2.3); put('drone', 4, 9, 0.4, 1); put('gunship', 1, 13, 1); put('boulder', 1, 16, 1); }
    else if (n === 4) { put('hunter', 1, 1, 1); put('drone', 5, 4, 0.4, 1); put('boulder', 2, 7, 4); put('hunter', 1, 12, 1); put('meteor', 6, 9, 1.4); put('drone', 5, 18, 0.35, 2); }
    else if (n % 5 === 0) { q.push({ t: 1.2, type: 'boss', group: 0 }); put('meteor', 3 + n / 5, 8, 60 / (n + 5)); if (n > 5) put('drone', 3 + n / 5, 16, 0.4, 1); }
    else {
      let budget = 8 + n * 5.2 + n * n * 0.42, g = 1;
      const span = 22 + Math.min(12, n * 0.7), first = n === 6 ? ['phantom', 'phantom'] : [];
      const cost = { meteor: 1, drone: 3.6, boulder: 3, gunship: 4.5, hunter: 4, phantom: 3.5 };
      const pool = ['meteor', 'meteor', 'meteor', 'drone', 'drone', 'boulder', 'gunship', 'hunter', 'phantom'];
      while (budget > 0 && q.length < 180) {
        const type = first.pop() || AK.pick(pool), t = AK.rand(0.5, span);
        if (type === 'drone') put('drone', 4 + ((n / 6) | 0), t, 0.35, g++);
        else put(type, 1, t, 1);
        budget -= cost[type];
      }
    }
    return q.sort((a, b) => a.t - b.t);
  };
  AK.WAVE_NOTE = { 1: '隕石群 接近', 2: '特攻機 編隊を確認', 3: '砲艦 軌道に侵入', 4: '狩人 衛星を狙う', 6: '幻影機 空間跳躍を検知' };
})();
