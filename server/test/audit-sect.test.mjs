import test from "node:test";
import assert from "node:assert/strict";
import { GameEngine } from "../game-engine.mjs";

// 2026-12-25 宗门 / 功法 / 悟道室审查：已去掉的悟法秘法不能学、自动队列不补；神魂之道累计减功法修炼时间 wd.cut。

function newPlayer(name = "audit-sect") {
  const engine = new GameEngine();
  const G = engine.G;
  const now = Date.UTC(2026, 11, 20, 4, 0, 0);
  const st = engine.createState(name, now);
  engine.bindState(st, now);
  G.after = () => {};
  G.silent = true;
  return { engine, G, st, DATA: engine.DATA, now };
}

test("已去掉的悟法秘法（spStudy）秘法殿不能学，不扣灵石贡献", () => {
  const { G, st, DATA } = newPlayer();
  assert.ok(DATA.mifaKindById.spStudy && DATA.mifaKindById.spStudy.off, "spStudy 应标记为已去掉");
  st.sect = DATA.sects.find(x => x.star === 3).id; st.contrib = 1e9; st.stone = 1e12;
  const c0 = st.contrib, s0 = st.stone;
  G.learnMifa("spStudy", 1);
  assert.equal(st.stone, s0); assert.equal(st.contrib, c0);
  assert.equal(st.gfLearn, null);
  assert.equal(G.lqHas("gf", DATA.mifaId(1, "spStudy")), 0);
  // 正常秘法照常能学
  G.learnMifa("gfStudy", 1);
  assert.ok(st.stone < s0, "悟道秘法应能学");
  assert.equal(G.lqHas("gf", DATA.mifaId(1, "gfStudy")), 1);
});

test("自动队列不补已去掉的秘法（老存档学过悟法秘法）", () => {
  const { G, st } = newPlayer("audit-sect-auto");
  st.gongfa = { "w1:mf:spStudy": 1, "w1:mf:gfStudy": 2 };
  st.gfQueue = []; st.gfStudy = null; st.ling = 1e12; st.stone = 1e12;
  st.gfAuto = { on: true, rules: [{ t: "mifa", lv: 0, star: 0 }] };
  G.gfAutoFill(); G.nextStudy();
  const ids = [st.gfStudy && st.gfStudy.id, ...st.gfQueue].filter(Boolean);
  assert.ok(!ids.includes("w1:mf:spStudy"), `不应自动修炼悟法秘法：${ids.join(",")}`);
  assert.ok(ids.includes("w1:mf:gfStudy"), "悟道秘法应照常自动补");
  // 只剩悟法秘法可补时：什么都不补
  st.gongfa = { "w1:mf:spStudy": 1 }; st.gfQueue = []; st.gfStudy = null; st.gfQAuto = false;
  G.gfAutoFill(); G.nextStudy();
  assert.equal(st.gfStudy, null); assert.deepEqual(st.gfQueue, []);
});

test("神魂之道减功法修炼时间累计到 wd.cut（悟道室人物页显示）", () => {
  const { engine, G, st } = newPlayer("audit-sect-wd");
  st.wd = { n: { shenhun: 0 }, day: {} };
  G.addSm("wdg", 1000);
  st.gongfa["s1_0:xinfa"] = 1; st.gfQueue = ["s1_0:xinfa"]; st.ling = 1e12;
  G.nextStudy();
  assert.ok(st.gfStudy, "应在修炼");
  G.wudao("shenhun");
  const t = engine.clock.now + 60000;
  const out = engine.act(st, "wudaoDone", ["shenhun"], t);
  const s = out.state;
  assert.ok(s.wd.cut > 0, `wd.cut 应累计实际减掉的时间，得到 ${s.wd.cut}`);
  assert.equal(s.gongfa["s1_0:xinfa"], 2, "这层应被减完、升到第 2 层");
});
