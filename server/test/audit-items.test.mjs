// 2026-12-25 物品 / 材料 / 背包 / 传音 / 炼丹 / 炼器 / 灵珠阵旗 / 坊市 审查回归
import test from "node:test";
import assert from "node:assert/strict";
import { GameEngine } from "../game-engine.mjs";

const T0 = 1_800_002_000_000;
const setup = () => {
  const e = new GameEngine(), D = e.DATA, G = e.G;
  const s = e.createState("物品审查", T0); e.bindState(s, T0); G.s = s; G._cache = null;
  const n0 = G.now; G.now = () => T0;
  return { e, D, G, s, n0 };
};
const fillBag = (G, s) => { let k = 0; while (!G.bagFull()) G.bagPut({ t: "seed", g: 9000 + k++, n: 1 }); };
const mailN = (s, f) => s.mailbox.filter(x => x && x.it && f(x.it)).reduce((a, x) => a + (x.it.n || 1), 0);

test("背包满时炼丹一炉 100 枚：传音里并成一条、一枚不少，腾出一格就能领", () => {
  const { D, G, s } = setup();
  const type = Object.keys(D.recipes).find(t => !D.recipeItem(t) && !D.isSpeedRecipe(t) && D.danSect(t) && (D.recipes[t].herbs || [])[0]);
  s.recipes.push(type + "|0"); s.furnaces.dan = [0]; s.furnaceUse.dan = 0; s.bag = [];
  D.danRecipe(type, 0).forEach(m => G.addMat(m.kind, D.matName(m.kind, m.g), m.g, m.n * 100));
  fillBag(G, s); G.danRate = () => 1; G.mifaBonus = () => ({});
  G.startAlch(type, 0, 100); assert.equal(s.alchJob.n, 100);
  fillBag(G, s);   // 药材扣掉腾出的格子也塞满
  G.now = () => T0 + 1e11; G.craftTick();
  const ent = s.mailbox.filter(x => x.it.t === "dan");
  assert.equal(ent.length, 1); assert.equal(ent[0].it.n, 100);
  s.bag[0] = null; G.mailboxClaim(ent[0].id);
  assert.equal(G.bagNum(x => x.t === "dan" && x.type === type), 100); assert.equal(s.mailbox.length, 0);
});

test("背包满时坊市连买 500 枚丹药：500 枚都进传音，不挤掉传音里原有的东西", () => {
  const { G, s } = setup();
  s.bag = []; fillBag(G, s); s.stone = 1e12;
  G.mailboxAdd({ t: "cur", k: "merit", n: 7 }, true, "旧物");
  const L = G.shopList(), pi = L.findIndex(x => x.kind === "pill"), st = s.stone;
  G.buy(pi, 500);
  assert.equal((st - s.stone) / L[pi].price, 500);
  assert.equal(mailN(s, it => it.t === "pill"), 500);
  assert.ok(s.mailbox.length <= 2);
  assert.ok(s.mailbox.some(x => x.src === "旧物"));
});

test("背包、传音都满时坊市买装备：停止购买、不扣灵石，传音里原有的不被挤掉", () => {
  const { G, s } = setup();
  s.bag = []; fillBag(G, s); s.stone = 1e12;
  G.mailboxAdd({ t: "cur", k: "merit", n: 7 }, true, "旧物");
  const L = G.shopList(), ei = L.findIndex(x => x.kind === "eq"), st = s.stone;
  G.buy(ei, 400);
  const bought = (st - s.stone) / L[ei].price, eqs = s.mailbox.filter(x => x.it.t === "eq").length;
  assert.equal(bought, eqs); assert.equal(s.mailbox.length, G.MAILBOX_MAX);
  assert.ok(s.mailbox.some(x => x.src === "旧物"));
});

test("溢出合并只并同一种、没来源、没满一格的条目；一格一个的炉子各占一条", () => {
  const { G, s } = setup();
  s.bag = []; fillBag(G, s);
  G.mailMerge({ t: "mat", kind: "herb", name: "x", g: 0, n: 5 }, "灵药园");
  G.addPill("juqi", 0, 3); G.addPill("juqi", 0, 4); G.addPill("juqi", 1, 2);
  G.addFurnaceItem("dan", 0); G.addFurnaceItem("dan", 0);
  assert.equal(s.mailbox.filter(x => x.it.t === "pill" && x.it.g === 0).length, 1);
  assert.equal(mailN(s, it => it.t === "pill" && it.g === 0), 7);
  assert.equal(mailN(s, it => it.t === "pill" && it.g === 1), 2);
  assert.equal(s.mailbox.filter(x => x.it.t === "fu").length, 2);
  assert.equal(s.mailbox.find(x => x.src === "灵药园").it.n, 5);
  G.addPill("juqi", 0, 20000);   // 超过一格（9999）另开条
  assert.ok(s.mailbox.filter(x => x.it.t === "pill" && x.it.g === 0).every(x => x.it.n <= G.stackMax(x.it)));
  assert.equal(mailN(s, it => it.t === "pill" && it.g === 0), 20007);
});

test("灵珠 / 阵旗：排队取消、停止炼制，材料和上一阶原样退回；阵旗失败退回上一阶", () => {
  const { G, s } = setup();
  s.bag = []; s.bagCap = 200; s.furnaces.qi = [0]; s.furnaceUse.qi = 0; G.craftFree = () => false;
  const ft = 1; s.forgeKnown.push(G.forgeKey("zq", 0, ft), G.forgeKey("lz", 0, ft));
  G.giveBack(G.zqMats(ft), 3); G.addSm("zq", 2, 0); G.giveBack(G.lzMats(ft), 3); G.addSm("lz", 2, 0);
  const snap = () => JSON.stringify(s.bag.filter(Boolean).map(x => [x.t, x.k || x.name, x.ft, x.g, x.n]).sort());
  const b0 = snap();
  G.craftZq(ft); G.craftZq(ft); G.craftLz(ft);
  assert.equal(s.forgeQueue.length, 2);
  G.cancelForgeQ(1); G.cancelForgeQ(0); G.stopForge();
  assert.equal(snap(), b0);
  G.craftZq(ft); G.forgeRate = () => 0; G.now = () => T0 + 1e11; G.craftTick();
  assert.equal(G.smCount("zq", 0), 2); assert.equal(G.smCount("zq", 1), 0);
});
