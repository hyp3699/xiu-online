import test from "node:test";
import assert from "node:assert/strict";
import { GameEngine } from "../game-engine.mjs";

// 灵识碎片（config/drops.js LSFRAG）：普通地图每次探索按界固定掉 [最少, 最多] 个，跟灵石一起分摊到本次的怪。
// 回归：自动探索每趟开始时没清掉 x._lsTot / _lsCum / _lsGot，第 2 趟起累计已满，round(_lsTot*1) − _lsGot = 0，整趟一个都不掉。

const STEP_BASE = 1_800_000_000_000;
const T = 100;        // config/explore.js TIME：一趟 100 步
const MS = 3000;      // 每步秒数
const RUN_MS = T * MS + 1000;   // 一趟 = 300 秒 + END_WAIT 1 秒

// 强到必赢凡界东域的号：木桩式自动探索，只看掉落
function strongEngine() {
  const e = new GameEngine();
  e.createState("t", STEP_BASE);
  e.bindState(e.G.s, STEP_BASE);
  const G = e.G, s = G.s;
  s.mortal = 0; s.L = 200; G.dirty();   // 仙君，凡界东域的怪 1 回合必倒，不会战败 / 休养
  const st = G.stats(); s.hp = st.hp; s.mana = st.mana;
  s.trainedR.push(G.regionKey(0, 0));   // 青云山林·东域已历练通过
  return { e, G, s };
}
const fragIn = txt => { const m = /灵识碎片×(\d+)/.exec(String(txt || "")); return m ? +m[1] : 0; };
const settleLines = logs => logs.filter(l => /^探索.*：/.test(l.m));
const lsfragRange = e => ((e.CFG.drop || {}).LSFRAG || {})[e.DATA.mobWn(0)] || [0, 0];

test("连续多趟在线自动探索：每趟都掉灵识碎片（第 2 趟起不再归零）", () => {
  const { e, G, s } = strongEngine();
  const [lo, hi] = lsfragRange(e);
  assert.ok(hi > 0, "凡界 LSFRAG 应有掉落");
  let now = STEP_BASE;
  e.act(s, "toggleExplore", [0, 0], now);
  assert.equal(s.explore && s.explore.map, 0);
  assert.equal(s.explore.rest, undefined, "生命法力全满，直接开走");

  const perRun = [];
  for (let run = 0; run < 4; run++) {
    const x = s.explore;
    const startCount = x.count;
    // 走到这一趟最后一步（还没结算）：此时 _lsTot 已按界抽好
    now = x.start + T * MS;
    e.advance(s, now);
    assert.ok(!settleLines(e.logs).length, `第 ${run + 1} 趟还没到结算时间`);
    const tot = x._lsTot;
    const got0 = x._lsGot;
    // 再等到结算
    now = x.start + T * MS + 2000;
    const r = e.advance(s, now);
    const lines = settleLines(r.logs);
    assert.equal(lines.length, 1, `第 ${run + 1} 趟应结算一次：${r.logs.map(l => l.m).join(" / ")}`);
    const txt = lines[0].m;
    assert.ok(!/战败/.test(txt), `第 ${run + 1} 趟不应战败：${txt}`);
    const dropped = fragIn(txt);
    assert.ok(dropped >= lo && dropped <= hi, `第 ${run + 1} 趟灵识碎片应在 ${lo}~${hi} 之间，实际 ${dropped}（${txt}）`);
    assert.equal(dropped, tot, `第 ${run + 1} 趟掉落个数应等于抽到的总数 ${tot}（${txt}）`);
    perRun.push({ run: run + 1, tot, dropped, got0, got1: got0 + dropped });
    assert.ok(s.explore && s.explore.count === startCount + 1, "这一趟应结算完成、接着走下一趟");
    // 下一趟要重新抽总数：修复前这里会留着上一趟的累计，整趟一个都不掉
    assert.equal(s.explore._lsTot, undefined, `第 ${run + 2} 趟开始时应重新抽灵识碎片总数`);
    assert.equal(s.explore._lsGot, undefined);
    assert.equal(s.explore._lsCum, undefined);
  }
  // 第 1、2、3（以及第 4）趟都正常掉，不是从第 2 趟起归零
  assert.ok(perRun.slice(0, 3).every(r => r.dropped > 0), `每趟都要掉：${JSON.stringify(perRun)}`);
  assert.equal(G.smCount("lsfrag"), perRun.reduce((n, r) => n + r.dropped, 0), "背包里的灵识碎片总量应等于每趟掉落之和");
});

test("一趟之内：先掉一部分，结算总数正好等于抽到的个数", () => {
  const { e, s } = strongEngine();
  const [lo, hi] = lsfragRange(e);
  let now = STEP_BASE;
  e.act(s, "toggleExplore", [0, 0], now);
  // 逐步推进，收集这一趟里每次遭遇怪掉落的灵识碎片（战斗事件文字在 x.ev 里）
  now += T * MS;   // 已走完 100 步、还没结算（结算在 301 秒）
  e.advance(s, now);
  assert.ok(!settleLines(e.logs).length, "走完最后一步还没到结算时间");
  const x = s.explore, tot = x._lsTot;
  assert.ok(tot >= lo && tot <= hi, `本次抽到 ${tot}，应在 ${lo}~${hi}`);
  const evFrag = x.ev.reduce((n, ev) => n + fragIn(ev.t), 0);
  assert.equal(x._lsGot, tot, "这一趟里分给各怪的灵识碎片合计应等于抽到的总数");
  assert.equal(evFrag, tot, "这一趟的事件文字里掉落的灵识碎片合计应等于抽到的总数");
  now += 3000;
  const r = e.advance(s, now);
  assert.equal(fragIn(settleLines(r.logs)[0].m), tot);
});

test("休养重开：恢复后接着走的那一趟照样掉灵识碎片", () => {
  const { e, G, s } = strongEngine();
  const [lo, hi] = lsfragRange(e);
  let now = STEP_BASE;
  e.act(s, "toggleExplore", [0, 0], now);
  // 第 1 趟快结算时把生命打到阈值以下 → 结算后原地休养
  now += T * MS;
  e.advance(s, now);
  const tot1 = s.explore._lsTot;
  s.hp = 1;
  now += 2000;
  let r = e.advance(s, now);
  assert.ok(/原地休养/.test(r.logs.map(l => l.m).join(" ")), `应进入休养：${r.logs.map(l => l.m).join(" / ")}`);
  assert.equal(s.explore.rest, 1);
  assert.equal(fragIn(settleLines(r.logs)[0].m), tot1, "第 1 趟照常掉");
  // 休养期间不推进
  now += 60_000;
  r = e.advance(s, now);
  assert.equal(s.explore.rest, 1, "生命不够，还在休养");
  // 恢复后自动继续：重开这一趟要清掉上一趟的灵识碎片累计
  const st = G.stats(); s.hp = st.hp; s.mana = st.mana; G.dirty();
  now += 1000;
  r = e.advance(s, now);
  assert.equal(s.explore.rest, 0, "恢复后应马上继续");
  now += T * MS + 2000;
  r = e.advance(s, now);
  const line = settleLines(r.logs)[0];
  assert.ok(line, `休养后应结算一趟：${r.logs.map(l => l.m).join(" / ")}`);
  const dropped = fragIn(line.m);
  assert.ok(dropped >= lo && dropped <= hi, `休养后那一趟灵识碎片应在 ${lo}~${hi} 之间，实际 ${dropped}（${line.m}）`);
});
