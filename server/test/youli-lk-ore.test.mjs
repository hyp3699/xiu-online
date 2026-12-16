import test from "node:test";
import assert from "node:assert/strict";
import { GameEngine } from "../game-engine.mjs";

// 灵矿升级矿石（config/youli.js LK.ORE_PER，用户定 2026-12-16）：升到第 L 级，ORE_N(3) 种矿石各 51 × L 个，
// 3 种合计 153 × L。原本每种 81 × L（115 → 81 是 2026-12-06 定的）。
const ORE_PER = 51, ORE_N = 3;

const mk = (T = 1_800_006_000_000) => {
  const e = new GameEngine(), G = e.G;
  const s = e.createState("灵矿", T); e.bindState(s, T); G.s = s;
  s.mortal = 0; s.L = 200;                                   // 境界够高，凡界九张图都算开过
  for (let r = 0; r < 4; r++) s.trainedR.push(G.regionKey(0, r));   // 四域历练通过，灵矿可进
  s.lkOwn = { 0: 1 };                                        // 已占领第 1 张图的灵矿
  return { e, G, s, D: e.DATA, C: e.CFG.youli };
};

test("config/youli.js：LK.ORE_PER 已改为 51", () => {
  const { D, C } = mk();
  assert.equal(C.LK.ORE_PER, ORE_PER);
  assert.equal(D.LK().ORE_PER, ORE_PER);                    // 生效值（config 覆盖 data 里的兜底默认）
  assert.equal(C.LK.ORE_N, ORE_N);
});

test("DATA.lkMats：每级 3 种矿石各 51 × L 个，合计 153 × L", () => {
  const { D } = mk();
  for (const a of [0, 3, 8]) {                              // 凡界不同图：矿石从第 (图序 + L) 种起轮换，个数不变
    assert.equal(D.maps[a].w, "fan");
    for (const L of [1, 2, 3, 17, 36, 37, 54, 72, 73, 108]) {
      const mats = D.lkMats(a, L);
      assert.equal(mats.length, ORE_N, `第 ${L} 级应有 ${ORE_N} 种矿石`);
      for (const m of mats) {
        assert.equal(m.kind, "ore");
        assert.equal(m.n, ORE_PER * L, `第 ${L} 级每种矿石应为 ${ORE_PER} × ${L}`);
      }
      const total = mats.reduce((t, m) => t + m.n, 0);
      assert.equal(total, ORE_PER * ORE_N * L, `第 ${L} 级合计应为 ${ORE_PER * ORE_N} × ${L}`);
      assert.equal(new Set(mats.map(m => `${m.g}`)).size, ORE_N, "3 种矿石不重复");
    }
  }
});

test("DATA.lkMats：升级矿石按 BAND 换界（1~36 凡界、37~72 仙界、73~108 神界）", () => {
  const { D } = mk();
  const bandOf = L => D.lkBand(L);
  assert.deepEqual([bandOf(1), bandOf(36), bandOf(37), bandOf(72), bandOf(73), bandOf(108)], [0, 0, 1, 1, 2, 2]);
  const bandMats = L => new Set(D.lkMats(0, L).map(m => m.g));
  assert.notDeepEqual([...bandMats(36)], [...bandMats(37)]);
  assert.notDeepEqual([...bandMats(72)], [...bandMats(73)]);
});

test("DATA.lkMats：0 级 / 越界不再给矿石", () => {
  const { D } = mk();
  assert.equal(D.lkMats(0, 0).length, 0);
});

test("G.lkUp：升级实际扣 51 × L 个（0→1 级各 51，1→2 级各 102）", () => {
  const { e, G, D } = mk();
  const add = n => { for (let g = 0; g < 12; g++) { const nm = D.matName("ore", g); if (nm) G.addMat("ore", nm, g, n); } };
  add(20000);
  const have = g => G.countMat("ore", g, false);
  for (const lv of [0, 1]) {
    const mats = D.lkMats(0, lv + 1);
    const before = mats.map(m => have(m.g));
    G.lkUp(0);
    assert.equal(G.lkLv(0), lv + 1, `应升到 ${lv + 1} 级`);
    mats.forEach((m, i) => assert.equal(have(m.g) - before[i], -(ORE_PER * (lv + 1)), `第 ${lv + 1} 级每种扣 ${ORE_PER * (lv + 1)} 个`));
    assert.equal(mats.reduce((t, m) => t + m.n, 0), ORE_PER * ORE_N * (lv + 1));
  }
});

test("G.lkUp：矿石不够升不了级，也一件都不扣", () => {
  const { e, G, D } = mk();
  const mats = D.lkMats(0, 1);
  mats.forEach(m => G.addMat("ore", D.matName("ore", m.g), m.g, m.n - 1));   // 每种差 1 个
  const before = mats.map(m => G.countMat("ore", m.g, false));
  G.lkUp(0);
  assert.equal(G.lkLv(0), 0);
  mats.forEach((m, i) => assert.equal(G.countMat("ore", m.g, false), before[i]));
});
