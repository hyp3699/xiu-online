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
  G.svStUp(0, 0, 0); assert.equal(JSON.stringify(d.st || [0, 0, 0]), JSON.stringify([0, 0, 0]));   // 没灵液升不了（灵液 = 灵石 50%，用户定 2026-12-28）
  G.addSm("lingye", 9000); G.svStUp(0, 0, 0); assert.equal(G.smCount("lingye"), 9000 - 1500); assert.equal(JSON.stringify(d.st), JSON.stringify([1, 0, 0])); assert.equal(G.smCount("ly", mu), 99); assert.equal(G.smCount("lj", mu), 99);   // 灵元 / 灵晶 = 等级 ×1（用户定 2026-12-24）
  assert.equal(s.stone, 1e9 - 3000);
  G.svStUp(0, 2, 1); assert.equal(JSON.stringify(d.st), JSON.stringify([1, 0, 1])); assert.equal(G.smCount("ly", 5), 98);   // 雷灵元 ceil(1×1.5)=2
  G.svStUp(0, 2, 0); assert.equal(JSON.stringify(d.st), JSON.stringify([1, 0, 2])); assert.equal(G.smCount("ly", mu), 97); assert.equal(s.stone, 1e9 - 3000 * 2 - 6000);
  G.svTsGo(0, fan[0], 1); assert.equal(d.job, null);   // 战力 1 去不了西域
  G.svTsGo(0, fan[0], 0); assert.equal(d.job, "ts");
  const herbs = () => s.bag.filter(x => x.t === "mat").reduce((t, x) => t + x.n, 0);
  let now = Date.now(); const t0 = now; G.now = () => now;
  for (let k = 0; k < 360 * 4; k++) { now += 10000; G.svTsTick(d); }   // 4 小时，体力 2：只探索 2 次
  assert.equal(d.ts.n, 2); assert.ok(herbs() >= 2 * 12, "两次探索拿到药材矿石")   // 初始 6~10（2026-12-28 改）;
  const g = Object.entries(d.ts.got).filter(([k]) => k !== "灵石").map(([, v]) => v).reduce((a, b) => a + b, 0); assert.equal(g, herbs());
});

/* ---------- 2026-12-24 回归 ---------- */
const DAY_MS = 86400000;
const T0 = 1_800_000_000_000;               // 2027-01-15 16:00 北京时间（离次日 0 点还有 8 小时）
const mk = (now = T0) => {
  const e = new GameEngine(), G = e.G, D = e.DATA;
  const s = e.createState("道童探索回归", now); e.bindState(s, now); s.last = now; s.stone = 1e6;
  s.servants = [{ uid: "a", q: 0, el: "mu", av: 0, name: "甲", lv: 1, job: null, paid: G.bjDay() }];
  const d = s.servants[0];
  d.st = [5, 0, 3];                         // 力量 5（可去凡界第 2 图第 1 域）、速度 0（每次 3600 秒）、体力 3
  return { e, G, D, s, d, fan: D.worldMapIdx.fan };
};
const herbCount = s => s.bag.filter(x => x.t === "mat").reduce((t, x) => t + x.n, 0);
const gotMats = ts => Object.entries(ts.got || {}).filter(([k]) => k !== "灵石").reduce((t, [, v]) => t + v, 0);

test("道童探索：切换地图保留当日探索获得，点同一地点无操作", () => {
  const { e, G, s, d, fan } = mk();
  const iv = G.svTsSec(d) * 1000;
  assert.equal(iv, 3600 * 1000);
  G.svTsGo(0, fan[0], 0);
  e.setNow(T0 + iv); G.svTsTick(d);          // 完成第 1 次探索，有当日探索获得
  assert.equal(d.ts.n, 1); assert.ok(gotMats(d.ts) > 0);
  const got0 = JSON.stringify(d.ts.got), t0 = d.ts.t, n0 = d.ts.n, log0 = s.log.length;
  G.svTsGo(0, fan[1], 0);                    // 当天换地图：保留次数、计时和探索获得
  assert.equal(d.ts.a, fan[1]); assert.equal(d.ts.r, 0);
  assert.equal(d.ts.day, G.bjDay()); assert.equal(d.ts.n, n0); assert.equal(d.ts.t, t0);
  assert.equal(JSON.stringify(d.ts.got), got0);
  assert.ok(s.log.length > log0, "换地图应记一条日志");
  const log1 = s.log.length;
  G.svTsGo(0, fan[1], 0);                    // 点「当前」同一地点：直接无操作，不清空探索获得、不刷日志
  assert.equal(d.ts.a, fan[1]); assert.equal(d.ts.r, 0);
  assert.equal(JSON.stringify(d.ts.got), got0);
  assert.equal(d.ts.n, n0); assert.equal(d.ts.t, t0);
  assert.equal(s.log.length, log1, "点同一地点不刷日志");
});

test("道童探索：跨天换地图不继承昨天的次数和探索获得", () => {
  const { e, G, s, d, fan } = mk();
  const iv = G.svTsSec(d) * 1000;
  G.svTsGo(0, fan[0], 0);
  e.setNow(T0 + iv); G.svTsTick(d);          // 昨天探索 1 次
  assert.equal(d.ts.n, 1); assert.ok(gotMats(d.ts) > 0);
  const oldDay = d.ts.day;
  e.setNow(T0 + DAY_MS);                     // 第二天 16:00
  G.svTsGo(0, fan[1], 0);
  assert.notEqual(G.bjDay(), oldDay);
  assert.equal(d.ts.day, G.bjDay());
  assert.equal(d.ts.a, fan[1]); assert.equal(d.ts.r, 0);
  assert.equal(d.ts.n, 0); assert.equal(JSON.stringify(d.ts.got), "{}");
  assert.equal(d.ts.t, T0 + DAY_MS);
});

test("道童探索：svTsAll 当天换地点保留探索获得，跨天不继承", () => {
  const { e, G, s, d, fan } = mk();
  const iv = G.svTsSec(d) * 1000;
  G.svTsGo(0, fan[0], 0);
  e.setNow(T0 + iv); G.svTsTick(d);
  const got0 = JSON.stringify(d.ts.got), n0 = d.ts.n;
  G.svTsAll(fan[1], 0);
  assert.equal(d.ts.a, fan[1]); assert.equal(d.ts.day, G.bjDay());
  assert.equal(JSON.stringify(d.ts.got), got0); assert.equal(d.ts.n, n0);
  e.setNow(T0 + DAY_MS);
  G.svTsAll(fan[0], 0);
  assert.equal(d.ts.day, G.bjDay()); assert.equal(d.ts.n, 0); assert.equal(JSON.stringify(d.ts.got), "{}");
});

test("道童探索：被调去驻守灵矿后清掉探索状态 d.ts", () => {
  const { e, G, s, d, fan } = mk();
  s.mortal = 0; s.L = 200;
  for (let r = 0; r < 4; r++) s.trainedR.push(G.regionKey(fan[0], r));
  s.lkOwn = { [fan[0]]: 1 };
  G.svTsGo(0, fan[0], 0);
  assert.equal(d.job, "ts"); assert.ok(d.ts);
  G.lkSetSv(fan[0], 0, "lk");
  assert.equal(d.job, "lk"); assert.equal(d.lkA, fan[0]);
  assert.equal(d.ts, undefined);
});

test("道童探索：fastNextEvent 停在探索完成时刻，离线补算不会吞掉奖励", () => {
  const { e, G, s, d, fan } = mk();
  d.st = [1, 0, 2];                          // 速度 0 → 3600 秒一次；体力 2
  const iv = G.svTsSec(d) * 1000;
  G.svTsGo(0, fan[0], 0);
  assert.equal(G.fastNextEvent(T0 + 10000), T0 + iv);   // 不会直接跳到 0 点
  const before = s.stone, h0 = herbCount(s);
  e.advance(s, T0 + 2 * iv + 60000);         // 离线 2 小时 1 分钟：应完成 2 次探索（体力上限）
  assert.equal(d.ts.day, G.bjDay());
  assert.equal(d.ts.n, 2);
  assert.ok(gotMats(d.ts) >= 2 * 12, `离线应拿到两次探索的药材矿石：${JSON.stringify(d.ts.got)}`);
  assert.equal(gotMats(d.ts), herbCount(s) - h0, "探索获得应与背包一致");
  assert.ok(s.stone > before, "探索获得灵石");
  e.advance(s, T0 + 2 * iv + 120000);        // 次数已到体力上限，不再多探索
  assert.equal(d.ts.n, 2);
});

test("道童探索：错过多周期时按日体力上限补跑，次数用完不再累积", () => {
  const { e, G, s, d, fan } = mk();
  const iv = G.svTsSec(d) * 1000;
  G.svTsGo(0, fan[0], 0);
  d.ts.t = T0 - 5 * iv;                      // 已错过 5 个周期
  const h0 = herbCount(s);
  for (let k = 1; k <= 20; k++) { e.setNow(T0 + k * 10000); G.svTsTick(d); }
  assert.equal(d.ts.n, 3, "补跑不超过当日体力 3 次");
  assert.ok(herbCount(s) - h0 >= 3 * 12, "3 次探索都拿到药材矿石");
  assert.equal(gotMats(d.ts), herbCount(s) - h0);
  assert.equal(d.ts.t, T0 + 40000, "次数用完时 x.t 回到当前，不再累积");

  // 离线补算（fastsim）遇到错过多周期的道童同样只补到体力上限
  const m2 = mk();
  const iv2 = m2.G.svTsSec(m2.d) * 1000;
  m2.G.svTsGo(0, m2.fan[0], 0);
  m2.d.ts.t = T0 - 5 * iv2;
  m2.e.advance(m2.s, T0 + 60000);
  assert.equal(m2.d.ts.n, 3);
});

test("道童探索：跨天后 0:05 出发的未来时间戳不会误跳或死循环", () => {
  const { e, G, s, d, fan } = mk();
  const MID = 1_800_028_800_000;             // 2027-01-16 00:00 北京时间
  const day2 = "2027-01-16", iv = G.svTsSec(d) * 1000;
  d.job = "ts"; d.ts = { a: fan[0], r: 0, t: T0, day: "2027-01-15", n: 1, got: { "灵石": 5 } };
  e.setNow(MID + 60000);                     // 0:01
  assert.equal(G.fastNextEvent(MID + 60000), -Infinity);   // 跨天先走正常 tick
  G.svTsTick(d);                             // 正常 tick：跨天重置，0:05 出发
  assert.equal(d.ts.day, day2); assert.equal(d.ts.n, 0); assert.equal(JSON.stringify(d.ts.got), "{}");
  const start = Date.parse(day2 + "T00:05:00+08:00");
  assert.equal(d.ts.t, start);
  assert.equal(G.fastNextEvent(MID + 70000), start + iv);   // 下一个事件：0:05 出发后的完成时刻
  s.last = MID + 60000;
  e.advance(s, start + iv + 30000);          // 从 0:01 离线到 1:05:30：应完成 1 次探索，不卡死
  assert.equal(d.ts.day, day2); assert.equal(d.ts.n, 1);
  assert.ok(gotMats(d.ts) > 0);
});
