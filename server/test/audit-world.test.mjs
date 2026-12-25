import test from "node:test";
import assert from "node:assert/strict";
import { GameEngine } from "../game-engine.mjs";

// 2026-12-25 世界模块审查（战斗 / 探索 / 出窍 / 秘境 / 灵矿 / 渡劫）回归测试
const T0 = 1_800_000_000_000;
function mk(name = "audit-world") {
  const e = new GameEngine(); const s = e.createState(name, T0); e.bindState(s, T0); e.G.s = s;
  return { e, G: e.G, s };
}
const WIN = () => ({ win: true, rounds: 1, detail: null });

test("在线走到一半转离线补算：只补剩下的步，不再按整趟平均数重复给已走过的掉落", () => {
  const { e, G, s } = mk();
  G.battle = WIN;
  s.trainedR.push(G.regionKey(0, 0));
  let st = e.act(s, "toggleExplore", [0, 0], T0).state;
  const ms = st.explore.ms, T = e.CFG.explore.TIME;
  st = e.advance(st, T0 + ms * (T - 1)).state;   // 在线走到最后一步（首领）之前
  assert.equal(st.explore.step, T - 1);
  const k0 = st.kills;
  G._autoWin = true;
  try { st = e.advance(st, T0 + ms * T + 1000 + 5).state; } finally { G._autoWin = false; }
  assert.equal(st.explore.count, 1, "这一趟应结算");
  assert.ok(st.kills - k0 <= 1, `只剩首领一步，补算后斩妖数只应 +1，实际 +${st.kills - k0}`);
});

test("战败后等待结算的那一步点停止：本次收获已丢，不能领走", () => {
  const { e, G, s } = mk();
  let n = 0;
  G.battle = () => (++n < 5 ? WIN() : { win: false, lose: true, rounds: 3, why: "", detail: null });
  s.trainedR.push(G.regionKey(0, 0));
  let st = e.act(s, "toggleExplore", [0, 0], T0).state;
  for (let t = T0 + 3000; t < T0 + 400_000 && !st.explore.lostWait; t += 3000) st = e.advance(st, t).state;
  assert.equal(st.explore.lostWait, 1);
  assert.ok(st.explore.loot.stone > 0 || Object.keys(st.explore.loot.mats).length > 0, "战败前应有收获，否则测不到");
  const stone0 = st.stone;
  st = e.act(st, "stopNow", [], T0 + st.explore.step * st.explore.ms + 100).state;
  assert.equal(st.explore, null);
  assert.equal(st.stone, stone0, "不应拿到战败那趟的灵石");
});

test("startChuqiao 直接调用也要满足出窍条件（秘法 / 境界 / 已历练）", () => {
  const { e, s } = mk();
  s.cqLearn = 1; s.ssPow = 5;
  let r = e.act(s, "startChuqiao", [8, 3, 2], T0);
  assert.equal(r.state.cq || null, null, "凡人、未历练的区域不能出窍");
  const st = r.state; st.mortal = false; st.L = 30;   // 元婴
  r = e.act(st, "startChuqiao", [8, 3, 2], T0 + 1000);
  assert.equal(r.state.cq || null, null, "境界够了但区域未历练，仍不能出窍");
  const st2 = r.state; st2.trainedR.push(0);
  r = e.act(st2, "startChuqiao", [0, 0, 2], T0 + 2000);
  assert.ok(r.state.cq && r.state.cq.cq === 2, "条件满足时照常出窍");
});

test("toggleMj 不能绕过好感度直接进宗门秘境", () => {
  const { e, G, s } = mk();
  s.L = 80; s.mortal = false;
  const m = G.mjState("ys"); m.found.push(0); m.trained.push(0);
  const r = e.act(s, "toggleMj", [0, false, "ys"], T0);
  assert.equal(r.state.explore || null, null);
});

test("渡劫中不能挑战灵矿守卫（战死扣修为会让渡劫成功后修为变负）", () => {
  const { e, G, s } = mk();
  for (let r = 0; r < 4; r++) s.trainedR.push(G.regionKey(0, r));
  s.L = 9; s.mortal = false; s.exp = 1e12;
  let st = e.act(s, "startTrib", [], T0).state;
  assert.ok(st.trib && !st.trib.result);
  let fought = 0; G.battle = () => { fought++; return { win: false, lose: true, rounds: 1, why: "", detail: null }; };
  st = e.act(st, "lkFight", [0], T0 + 1000).state;
  assert.equal(fought, 0);
});

test("离线补算秘境：灵药 / 矿脉步按秘境自己的 extra 掉（不是 mapFixed(-1)）", () => {
  const { e, G, s } = mk();
  const d = e.CFG.mijing.list[0];
  d.extra = Object.assign({}, d.extra, { herbEvent: [{ item: "火髓", chance: 100, n: [1000, 1000] }], oreEvent: [{ item: "火髓", chance: 100, n: [1000, 1000] }] });
  e.CFG.mijing.HERB = 2; e.CFG.mijing.ORE = 2;
  G.battle = WIN;
  s.mortal = false; s.L = 5;
  const m = G.mjState(); m.found.push(0); m.trained.push(0);
  let st = e.act(s, "toggleMj", [0, false], T0).state;
  assert.equal(st.explore.mj, 0);
  const plan = st.explore.plan, nh = (plan.match(/[ho]/g) || []).length;
  assert.ok(nh > 0, "计划里要有灵药 / 矿脉步");
  G._autoWin = true;
  try { st = e.advance(st, T0 + 3600_000).state; } finally { G._autoWin = false; }
  assert.equal(st.explore, null);
  assert.ok(/火髓/.test(st.lastRun.title) && (st.fire || 0) >= 0, st.lastRun.title);
  const hx = Number((st.lastRun.title.match(/火髓×([\d,.万]+)/) || [])[1]?.replace(/,/g, "")) || 0;
  assert.ok(hx >= nh * 1000, `火髓应至少 ${nh * 1000}，实际 ${hx}`);
});
