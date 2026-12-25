import test from "node:test";
import assert from "node:assert/strict";
import { GameEngine } from "../game-engine.mjs";

// 2026-12-25 装备 / 戒指 / 法宝 丢失、复制、错位审查的回归测试
const T0 = 1_800_005_000_000;
const setup = () => {
  const e = new GameEngine(), D = e.DATA, G = e.G;
  const s = e.createState("物品审查", T0); e.bindState(s, T0); G.s = s; G._cache = null;
  s.bag = []; G.craftFree = () => true; G.forgeRate = () => 1;
  s.furnaceUse.qi = 11; s.furnaces.qi = [11]; s.forgeKnown.push("eq:fabao:1", "eq:weapon:1");
  return { e, D, G, s };
};
const all = s => [
  ...Object.values(s.equip).filter(Boolean), ...(s.fabao || []).filter(Boolean),
  ...s.bag.filter(x => x && x.t === "eq").map(x => x.e),
  ...(s.mailbox || []).filter(x => x && x.it && x.it.t === "eq").map(x => x.it.e),
  ...[s.forgeJob, ...s.forgeQueue].filter(Boolean).flatMap(q => [q.prev, q.item].filter(Boolean)),
];
const done = G => { G.now = () => T0 + 1e13; for (let k = 0; k < 8; k++) G.craftTick(); };

for (const how of ["停止炼制", "取消队列", "炼制失败"]) {
  test(`升星${how}：退回的上一星和另一件 uid 撞号时不能被当成「已在」丢掉`, () => {
    const { D, G, s } = setup();
    const A = D.rollForged("fabao", 1, 0, "huo"), B = D.rollForged("fabao", 0, 0, "lei"); B.uid = A.uid;
    s.fabao = [A]; s.bag.push({ t: "eq", e: B });
    if (how === "取消队列") { s.bag.push({ t: "eq", e: D.rollForged("weapon", 0) }); G.craftFurnace("eq", 1, "weapon"); assert.ok(s.forgeJob); }   // 先占住炉子，让法宝排进队列
    if (how === "炼制失败") G.forgeRate = () => 0;
    G.craftFurnace("eq", 1, "fabao", 0, "lei");
    const job = how === "取消队列" ? s.forgeQueue[0] : s.forgeJob;
    assert.equal(job.prev, B);
    if (how === "停止炼制") G.stopForge(); else if (how === "取消队列") { G.cancelForgeQ(0); assert.equal(s.forgeQueue.length, 0); } else done(G);
    const items = all(s);
    assert.ok(items.includes(A) && items.includes(B), "两件都还在");
    assert.notEqual(A.uid, B.uid);
  });
}

test("载入存档：不同件同 uid 的后一件换新 uid，先出现的保留；精炼两件、JSON 往返出炉后都放回法宝栏", () => {
  const { e, D, s } = setup();
  const A = D.rollForged("fabao", 1, 0, "huo"), B = D.rollForged("fabao", 1, 0, "lei"); B.uid = A.uid; s.fabao = [A, B];
  let st = JSON.parse(JSON.stringify(s)); e.bindState(st, T0);
  const G = e.G, s2 = G.s;
  assert.equal(s2.fabao[0].uid, A.uid); assert.notEqual(s2.fabao[1].uid, A.uid);
  G.refineEq(s2.fabao[0].uid); G.refineEq(s2.fabao[1].uid);
  assert.equal(s2.fabao[0], null); assert.equal(s2.fabao[1], null);
  st = JSON.parse(JSON.stringify(s2)); e.bindState(st, T0 + 1e12); G.now = () => T0 + 1e12; for (let k = 0; k < 5; k++) G.craftTick();
  assert.deepEqual(G.s.fabao.map(x => x && [x.el, x.rj]), [["huo", 1], ["lei", 1]]);
});

test("载入存档：属性完全相同的同 uid 不换；没有 uid 的补上；传音、炉里的也查", () => {
  const { e, D, s } = setup();
  const A = D.rollForged("weapon", 1), dup = JSON.parse(JSON.stringify(A)), noUid = D.rollForged("helmet", 1), M = D.rollForged("boots", 1), P = D.rollForged("weapon", 0);
  delete noUid.uid; M.uid = A.uid; P.uid = A.uid;
  s.equip.weapon = A; s.bag.push({ t: "eq", e: dup }, { t: "eq", e: noUid });
  s.mailbox = [{ id: "m1", it: { t: "eq", e: M }, at: T0 }];
  s.forgeJob = { kind: "eq", g: 1, slot: "weapon", prev: P, end: T0 + 1e9, sm: [] };
  e.bindState(s, T0);
  assert.equal(dup.uid, A.uid);
  assert.ok(noUid.uid);
  assert.notEqual(M.uid, A.uid); assert.notEqual(P.uid, A.uid); assert.notEqual(M.uid, P.uid);
});

test("旧存档精炼身上穿着的（worn）：炉里的快照和身上那件 uid 不拆，出炉照样 +1", () => {
  const { e, D, G, s } = setup();
  const W = D.rollForged("weapon", 1); s.equip.weapon = W;
  const snap = JSON.parse(JSON.stringify(W)); snap.attrs[0].c = 9;   // 快照和身上那件属性不同（之后洗练过）
  s.forgeJob = { kind: "rf", g: 1, item: snap, worn: 1, uid: W.uid, end: T0 + 1000, sm: [] };
  e.bindState(s, T0);
  assert.equal(W.uid, snap.uid);
  G.now = () => T0 + 1e6; G.craftTick();
  assert.equal(W.rj, 1); assert.equal(s.equip.weapon, W);
});

test("addEquipOnce：同一件（同引用 / 同 uid 同属性）不再放；同 uid 不同件换 uid 后放进背包", () => {
  const { D, G, s } = setup();
  const A = D.rollForged("weapon", 1); s.equip.weapon = A;
  G.addEquipOnce(A); G.addEquipOnce(JSON.parse(JSON.stringify(A)));
  assert.equal(all(s).length, 1);
  const B = D.rollForged("weapon", 1); B.uid = A.uid;
  G.addEquipOnce(B);
  assert.equal(all(s).length, 2); assert.notEqual(B.uid, A.uid); assert.equal(s.bag[0].e, B);
});
