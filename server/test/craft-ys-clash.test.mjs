import test from "node:test";
import assert from "node:assert/strict";
import { GameEngine } from "../game-engine.mjs";

// 2026-12-15：world.js 用 G.ysQuote 存「世界地图上选中的宗门 ID」（openGrid / ysOpen 里 this.ysPick = …），
// craft.js 12-13 又加了同名方法 ysPick(ys)（解析手动选的耀石），两者都在全局 G 上：
// 只要去过「世界」点过格子或野外宗门，G.ysPick 就被覆盖成 null / 字符串，回「洞府」炼器、精炼就报
// "this.ysPick is not a function"。修法：craft.js 的方法改名 ysParse，world.js 的属性保持不动。
const T0 = 1_800_005_000_000;
const setup = () => {
  const e = new GameEngine(), D = e.DATA, G = e.G;
  const s = e.createState("耀石改名", T0); e.bindState(s, T0); G.s = s; G._cache = null;
  s.bag = []; s.forgeJob = null; s.forgeQueue = []; G.craftFree = () => true; G.forgeRate = () => 1;
  s.furnaceUse.qi = 0;
  return { D, C: e.CFG, G, s };
};

test("craft.js 的耀石解析不再占用 G.ysPick（world.js 的属性），改叫 ysParse", () => {
  const { G } = setup();
  assert.equal(typeof G.ysParse, "function");
  assert.notEqual(typeof G.ysPick, "function");   // 加载完就没有同名方法，世界的属性才能安全用这个名字
});

test("先去「世界」开格子 / 开野外宗门，回「洞府」炼器、精炼仍然正常", () => {
  const { D, C, G, s } = setup();
  const yss = C.mijing.items.ys.names || [];
  assert.ok(yss.length > 1, "秘境耀石种类应至少两种");

  // 模拟玩家在世界地图上的操作：点格子、点开野外宗门（旧版这里会把 G.ysPick 覆盖掉）
  G.openGrid(0, 0);
  const id = G.ysList()[0].id;
  G.ysOpen(id);
  assert.equal(G.ysPick, id, "world.js 仍然用 G.ysPick 记选中的宗门");
  assert.equal(typeof G.ysParse, "function", "点过世界后炼器用的解析方法不能丢");
  assert.equal(Array.from(G.ysParse([1, 0, 1])).join(), "0,1");   // 去重 + 升序
  assert.equal(G.ysParse(undefined).length, 0);
  assert.equal(G.ysParse([yss.length, -1, 1.5, "x"]).length, 0);   // 越界 / 非整数一律丢掉

  // 炼器：数量估算和排队都会走 ysParse（材料不够时只是提示，不该抛错）
  assert.ok(G.forgeMax("eq", 1, "weapon", null, null, [0]) >= 0);
  s.furnaceUse.qi = 0;
  G.craftFurnace("eq", 1, "weapon", null, null, null, [0]);   // 旧版这里抛 "this.ysPick is not a function"

  // 精炼：没选耀石要拦、选了要平分下去（refineSmSel 内部也走 ysParse）
  const w = D.rollForged("weapon", 1);
  s.equip.weapon = w;
  G.refineEq(w.uid);
  assert.ok(s.log.some(x => String(x.m).includes("先选择耀石种类")), "没选耀石应该提示选择");
  const e2 = D.rollForged("helmet", 1);
  s.bag.push({ t: "eq", e: e2 });
  const sm = G.refineSmSel(e2, [0, 1]);
  assert.equal(sm.reduce((a, x) => a + x.n, 0), G.refineSmSel(e2, [])[0].n, "平分后总数不变");
  G.refineEq(e2.uid, 1, [0, 1]);
  const job = s.forgeJob || s.forgeQueue[0];
  assert.ok(job && job.kind === "rf", "精炼应该排上队");
  assert.equal(Array.from(job.ys).join(), "0,1", "精炼记下选的耀石种类");
});
