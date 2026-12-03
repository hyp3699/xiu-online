// 命中 / 闪避 / 速度累计（2026-12-02 用户定）的专门测试：其他测试为了数值稳定把累计关掉了，这里单独跑新机制
import test from "node:test";
import assert from "node:assert/strict";
import { GameEngine } from "../game-engine.mjs";

const mk = (over, mobOver) => {
  const e = new GameEngine(), G = e.G, CFG = e.context.CFG, now = Date.now(), s = e.createState("累计", now); e.bindState(s, now);
  CFG.battle.MAX_ROUNDS = 10;
  const orig = G.stats.bind(G); G.stats = (...a) => Object.assign(orig(...a), over);
  const st = G.stats(); s.hp = st.hp; s.mana = st.mana;
  const m = G.makeMob(0, 0, "boss"); Object.assign(m, { hp: 1e13, atk: 5e7, mf: [], tf: [], shield: null, magic: [], fabao: null }, mobOver(st));
  return { G, CFG, m, st };
};

test("闪避累计：同一回合多次回血只记一条", () => {
  const { G, m } = mk({ dodge: 1000, hp: 1e9 }, st => ({ dodge: 1, speed: st.speed, hit: 1e6 }));
  const r = G.battle(m, {});
  const heals = r.detail.log.filter(x => x[1] === 0 && x[2] === 7 && x[3] === 1);
  const per = {}; for (const x of heals) per[x[0]] = (per[x[0]] || 0) + 1;
  assert.ok(heals.length > 0, "dodge heal happened");
  assert.ok(Object.values(per).every(n => n === 1), JSON.stringify(per));
});

test("命中累计：命中远高于对方时攒必定暴击", () => {
  const run = on => { const { G, CFG, m } = mk({ hit: 1e6, crit: 0, hp: 1e9 }, st => ({ hit: 10, dodge: 0, speed: st.speed })); CFG.battle.HIT_EXTRA = on; CFG.battle.DODGE_EXTRA = 0;
    return G.battle(m, {}).detail.log.filter(x => x[1] === 0 && x[4] === 2).length; };
  assert.equal(run(0), 0);
  assert.ok(run(1) >= 5);
});

test("速度累计：快 3 倍时额外出手", () => {
  const { G, CFG, m, st } = mk({ speed: 300, hit: 1e6, hp: 1e9 }, () => ({ speed: 100, dodge: 0 })); CFG.battle.HIT_EXTRA = 0; CFG.battle.DODGE_EXTRA = 0;
  const r = G.battle(m, {}), acts = r.detail.log.filter(x => x[1] === 0 && x[2] <= 3).length;
  assert.ok(acts > 10, `player acts ${acts} in 10 rounds`);
});
