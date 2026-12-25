import test from "node:test";
import assert from "node:assert/strict";
import { GameEngine } from "../game-engine.mjs";

// 洞府其余部分 + 服务器审查（2026-12-25）
const T0 = 1_800_000_000_000, H = 3600000, DAY = 86400000;   // 2027-01-15 16:00 北京时间
const mk = (servants) => {
  const e = new GameEngine(), G = e.G, D = e.DATA, s = e.createState("洞府审查", T0); e.bindState(s, T0); s.last = T0; s.stone = 1e9;
  s.servants = servants.map(x => Object.assign({ uid: "u" + Math.random(), q: 0, av: 0, lv: 1, job: null, paid: G.bjDay() }, x));
  return { e, G, D, s };
};

test("离线加速：天品道童准备遣散到点就遣散，阵法辅助固定聚灵不多算", () => {
  const run = fast => {
    const { e, G, s } = mk([{ el: "jin", name: "甲", lv: 60, job: "zhen", fire: T0 - 15 * DAY + H }]);   // T0 + 1 小时正式遣散
    s.ling = 0; if (!fast) G.fastTicks = () => 0;
    const r = e.advance(s, T0 + 5 * H);
    return r.state;
  };
  const a = run(true), b = run(false);
  assert.equal(a.servants.length, 0, "5 小时后应已遣散");
  assert.equal(a.ling, b.ling, "加速和逐个结算的灵气一致");
});

test("svSetJob：只收配置里的差事、且五行相符", () => {
  const { G, s } = mk([{ el: "jin", name: "甲" }, { el: "shui", name: "乙" }]);
  G.svSetJob(0, "cult", "cult"); assert.equal(s.servants[0].job, null, "金属性不能辅助修炼（只收水）");
  G.svSetJob(0, "toString", "cult"); assert.equal(s.servants[0].job, null);
  G.svSetJob(0, "hasOwnProperty", "cult"); assert.equal(s.servants[0].job, null);
  G.svSetJob(1, "cult", "cult"); assert.equal(s.servants[1].job, "cult");
  G.svSetJob(1, null, "cult"); assert.equal(s.servants[1].job, null);
  G.svSetJob(0, "qi", "qi"); assert.equal(s.servants[0].job, "qi");
});

test("道童序号不是整数：不删人、不扣费", () => {
  const { e, s } = mk([{ el: "jin", name: "甲", lv: 1 }]);
  let st = e.act(s, "svFire", ["length"], T0).state;
  assert.equal(st.servants.length, 1, "svFire(\"length\") 不能删掉第 0 个（还会绕过天品遣散等待）");
  st.stone = 1e9; e.G.s = st;
  const D = e.DATA; e.G.addSm("ly", 100, D.elIdx("jin")); e.G.addSm("lj", 100, D.elIdx("jin"));
  st = e.act(e.G.s, "svStUp", ["length", 0, 0], T0).state;
  assert.equal(st.stone, 1e9, "不能对不存在的道童扣费");
  assert.equal(e.G.smCount("ly", D.elIdx("jin")), 100);
});

test("停机平移：灵矿不补发停机期间产出，遣散 / 探索时间锚点一起平移", () => {
  const { e, G, D, s } = mk([]);
  const a = D.worldMapIdx.fan[0];
  s.lk = { [a]: 5 }; s.lkOwn = { [a]: 1 }; s.lkAt = T0;
  s.servants = [{ uid: "a", q: 0, el: "jin", av: 0, name: "甲", lv: 1, job: "lk", lkA: a, paid: G.bjDay(), fire: T0 - DAY },
    { uid: "b", q: 0, el: "mu", av: 0, name: "乙", lv: 1, job: "ts", paid: G.bjDay(), st: [1, 0, 1], ts: { a: D.worldMapIdx.fan[0], r: 0, t: T0 - 60000, day: G.bjDay(), n: 0, got: {} } }];
  assert.ok(G.lkRate() > 0);
  const now = T0 + 2 * H;
  e.bindState(s, now); e.skipDowntime(s, T0, now);
  assert.equal(s.lkAt, now); assert.equal(s.servants[0].fire, T0 - DAY + 2 * H); assert.equal(s.servants[1].ts.t, T0 - 60000 + 2 * H);
  const r = e.advance(s, now + 60000);
  const lk = (r.state.mailbox || []).filter(x => x && x.lk).reduce((t, x) => t + x.it.n, 0);
  assert.equal(lk, 0, "停机的 2 小时不产灵矿灵石");
});
