import test from "node:test";
import assert from "node:assert/strict";
import { GameEngine } from "../game-engine.mjs";

// 道童差事曲线（用户定 2026-12-16）：dan / qi / cult 低级加成提高、第 50 级走各自的 HALF_PCT 40%，
// 满级不变；灵田种植 ling 仍走全局 HALF_PCT 35%；阵法辅助 zhen 固定聚灵 1 级 60→1200，满级不变。
const mk = () => { const e = new GameEngine(); return { G: e.G, C: e.CFG.servant }; };

test("道童辅助炼丹 / 炼器：1 级 2.5%、50 级 15.9%、100 级 36%", () => {
  const { G } = mk();
  for (const job of ["dan", "qi"]) {
    const f = lv => G.svEff({ lv, job, el: "huo" }, job);
    assert.equal(f(1), 2.5);
    assert.equal(f(50), 15.9); assert.ok(f(50) < 18);   // 第 50 级仍低于满级的一半
    assert.equal(f(100), 36);
    assert.ok(f(2) > f(1));   // 每级都提升
  }
});

test("道童辅助修炼：1 级 2%、50 级 15.6%、100 级 36%", () => {
  const { G } = mk();
  const f = lv => G.svEff({ lv, job: "cult", el: "shui" }, "cult");
  assert.equal(f(1), 2);
  assert.equal(f(50), 15.6);
  assert.equal(f(100), 36);
});

test("灵田种植不变：仍走全局 35%，速度 0.5→36%、产量 0.5→13%", () => {
  const { G, C } = mk();
  assert.equal(C.JOB.ling.HALF_PCT, undefined);
  assert.equal(C.HALF_PCT, 35);
  const sp = lv => G.svEff({ lv, job: "ling", el: "mu" }, "ling");
  const yl = lv => G.svEff({ lv, job: "ling", el: "mu" }, "ling", "YIELD_");
  assert.equal(sp(1), 0.5); assert.equal(sp(50), 12.93); assert.equal(sp(100), 36);
  assert.equal(yl(1), 0.5); assert.equal(yl(100), 13);
  // 与改动前一致：50 级 = 1 级 + (满级 − 1 级) × 35%
  assert.equal(sp(50), Math.round((0.5 + (36 - 0.5) * 0.35) * 100) / 100);
});

test("阵法辅助固定聚灵：1 级 1200、15 级 2800、100 级 480000", () => {
  const { G } = mk();
  assert.equal(G.svFlat({ lv: 1 }), 1200);
  assert.equal(G.svFlat({ lv: 15 }), 2800);
  assert.equal(G.svFlat({ lv: 100 }), 480000);
  assert.equal(G.svFlat({ lv: 60 }), Math.round(G.svGeo(1200, 480000, 60)));   // 中间按同一倍率
});

// 道童俸禄（用户定 2026-12-16，原 500 ~ 12000）：1 级每天 100 灵石，满级 2000，中间每级同一倍率
test("道童俸禄：1 级 100、100 级 2000", () => {
  const { G, C } = mk();
  assert.equal(C.SALARY.LV1, 100);
  assert.equal(C.SALARY.MAX, 2000);
  assert.equal(C.SALARY.LEAVE_DAYS, 3);   // 欠发天数不变
  assert.equal(G.svSalary({ lv: 1 }), 100);
  assert.equal(G.svSalary({ lv: 100 }), 2000);
  assert.equal(G.svSalary({ lv: 50 }), Math.round(G.svGeo(100, 2000, 50)));   // 中间按同一倍率
  assert.ok(G.svSalary({ lv: 2 }) > G.svSalary({ lv: 1 }));                   // 每级都提升
  assert.equal(G.svSalary({ lv: 999 }), 2000);                                 // 超过上限按满级
});
