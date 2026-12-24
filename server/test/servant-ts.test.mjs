import test from "node:test";
import assert from "node:assert/strict";
import { GameEngine } from "../game-engine.mjs";

// 道童外出探索（用户定 2026-12-22）
test("道童探索：战力序号、升级花费、每天次数", () => {
  const e = new GameEngine(), s = e.createState("测试"), G = e.G, D = e.DATA; e.bindState(s);
  const fan = D.worldMapIdx.fan, xian = D.worldMapIdx.xian, ming = D.worldMapIdx.ming, shen = D.worldMapIdx.shen;
  assert.equal(G.svTsReq(fan[0], 0), 1); assert.equal(G.svTsReq(fan[0], 1), 2); assert.equal(G.svTsReq(fan[8], 3), 36);
  assert.equal(G.svTsReq(xian[0], 0), 37); assert.equal(G.svTsReq(ming[0], 0), 37); assert.equal(G.svTsReq(shen[0], 0), 77); assert.equal(G.svTsReq(shen[5], 3), 100);
  s.servants = [{ uid: "a", q: 0, el: "mu", av: 0, name: "甲", lv: 1, job: null, paid: G.bjDay() }];
  const d = s.servants[0], mu = D.elIdx("mu");
  s.stone = 1e9; G.addSm("ly", 100, mu); G.addSm("lj", 100, mu); G.addSm("ly", 100, 5);
  G.svStUp(0, 0, 0); assert.equal(JSON.stringify(d.st), JSON.stringify([1, 0, 0])); assert.equal(G.smCount("ly", mu), 99); assert.equal(G.smCount("lj", mu), 99);   // 灵元 / 灵晶 = 等级 ×1（用户定 2026-12-24） assert.equal(s.stone, 1e9 - 3000);
  G.svStUp(0, 2, 1); assert.equal(JSON.stringify(d.st), JSON.stringify([1, 0, 1])); assert.equal(G.smCount("ly", 5), 98);   // 雷灵元 ceil(1×1.5)=2
  G.svStUp(0, 2, 0); assert.equal(JSON.stringify(d.st), JSON.stringify([1, 0, 2])); assert.equal(G.smCount("ly", mu), 97); assert.equal(s.stone, 1e9 - 3000 * 2 - 6000);
  G.svTsGo(0, fan[0], 1); assert.equal(d.job, null);   // 战力 1 去不了西域
  G.svTsGo(0, fan[0], 0); assert.equal(d.job, "ts");
  const herbs = () => s.bag.filter(x => x.t === "mat").reduce((t, x) => t + x.n, 0);
  let now = Date.now(); const t0 = now; G.now = () => now;
  for (let k = 0; k < 360 * 4; k++) { now += 10000; G.svTsTick(d); }   // 4 小时，体力 2：只探索 2 次
  assert.equal(d.ts.n, 2); assert.ok(herbs() >= 2 * 16, "两次探索拿到药材矿石");
  const g = Object.entries(d.ts.got).filter(([k]) => k !== "灵石").map(([, v]) => v).reduce((a, b) => a + b, 0); assert.equal(g, herbs());
});
