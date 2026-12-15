import test from "node:test";
import assert from "node:assert/strict";
import { GameEngine } from "../game-engine.mjs";

test("炼制物品出售价 = 所耗材料出售价合计 × CRAFT_SELL（0.72）", () => {
  const e = new GameEngine(), D = e.DATA, G = e.G, C = e.CFG || globalThis.CFG;
  const K = e.context.CFG.price.CRAFT_SELL;
  const s = e.createState("售价", 1_800_003_000_000); e.bindState(s, 1_800_003_000_000); G.s = s; G._cache = null;
  // 1 星装备：3 种凡界矿石 + 10 个耀石（耀石出售价 120，用户定 2026-12-15；不要硬编码单价）
  const m0 = G.matsValue(D.forgeEqMats(0)) + G.smVal("ys", C.forge.YAOSHI.equip[0]);
  const w = D.rollForged("weapon", 0);
  assert.equal(G.sellPrice({ t: "eq", e: w }), Math.floor(m0 * K));
  // 精炼 3 次（1 星材料）：每次加 1 星矿石价值 + 同档炼制耀石的 20%（10 × 20% = 2 个，用户定 2026-12-13）
  const ore0 = G.matsValue(D.forgeEqMats(0));
  w.rj = 3; assert.equal(G.sellPrice({ t: "eq", e: w }), Math.floor((m0 + 3 * (ore0 + G.smVal("ys", 2))) * K));
  // 2 星装备 = 1 星 + 2 星材料
  const w2 = D.rollForged("weapon", 1), m2 = G.matsValue(D.forgeEqMats(1)) + G.smVal("ys", C.forge.YAOSHI.equip[1]);
  assert.equal(G.sellPrice({ t: "eq", e: w2 }), Math.floor((m0 + m2) * K));
  // 空间石、丹药
  // 空间石：材料出售价 + 空间晶核出售价（mijing kj sell=10000，d3f8827 起；测试不要硬编码 10）
  const ss = G.matsValue(D.stoneMats(0)) + G.smVal("kj", C.forge.stone.special[0]);
  assert.equal(G.sellPrice({ t: "ss", g: 0, n: 1 }), Math.floor(ss * K));
  const t = Object.keys(D.recipes).find(k => !D.isSpeedRecipe(k) && !D.recipeItem(k) && k !== "wuzhen");
  assert.equal(G.sellPrice({ t: "dan", type: t, g: 0, n: 1 }), Math.floor(G.matsValue(D.danRecipe(t, 0)) * K));
  for (const sl of ["helmet", "fabao"]) for (let g = 0; g < 12; g++) { const x = D.rollForged(sl, g, 0, "fire"); x.rj = (g + 1) * 10; assert.ok(G.sellPrice({ t: "eq", e: x }) > 0); }
  for (let r = 0; r < 6; r++) for (let g = 0; g < 12; g++) { const x = D.rollForged("ring", g, r); x.rj = (g + 1) * 10; assert.ok(Number.isFinite(G.sellPrice({ t: "eq", e: x }))); }
  assert.equal(G.matUnit({ kind: "sm", g: "lj", ft: 2, n: 1 }), 120);   // 灵晶出售价 120（用户定 2026-12-15）
});
