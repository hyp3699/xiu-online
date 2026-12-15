// 钱庄每天北京晚上 8 点自动扣本息（2026-12-07 改：原 0 点；当天借的第二天晚上 8 点扣第 1 期）：单笔 / 多笔 / 离线跨多天，本金和利息逐日核对（2026-12-04）
import test from "node:test";
import assert from "node:assert/strict";
import { GameEngine } from "../game-engine.mjs";

const DAY = 86400000, R = 0.0012;   // 借款日利率 12‱（2026-12-15 用户定）
const T0 = Date.UTC(2027, 0, 10, 15, 0, 0);   // 北京 2027-01-10 23:00
const mid = d => Date.UTC(2027, 0, 10, 12, 0, 1) + d * DAY;   // 借款后第 d 天北京 20 点刚过
const per = (p, n, k) => Math.ceil(p / n + (p - p / n * k) * R);   // 等额本金：本金/天数 + 剩余本金×日利率

const mk = () => {
  const e = new GameEngine(), G = e.G; e.context.DATA._admin = true;
  const s = e.createState("钱庄", T0); e.bindState(s, T0); G.silent = true;
  s.mortal = false; G.r = () => 5; s.stone = 1e12;
  const at = t => e.setNow(t);
  return { e, G, s, at };
};
const borrow = (G, s, n, days) => { const before = s.stone; G.bankDo("bor", n, days); assert.equal(s.stone - before, n - Math.ceil(n * G.bankCfg().LOAN_FEE), "到手 = 借款 − 手续费"); };

test("单笔借款：每天晚上 8 点扣 本金/天数 + 剩余本金×36‱，到期结清", () => {
  const { G, s, at } = mk(); at(T0); borrow(G, s, 100_000_000, 5);
  let total = 0;
  for (let d = 1; d <= 5; d++) {
    at(mid(d) - 2000); G.bankDaily(); const s0 = s.stone;   // 20 点前不扣
    at(mid(d)); G.bankDaily(); const paid = s0 - s.stone; total += paid;
    assert.equal(paid, per(1e8, 5, d - 1), `第 ${d} 天`);
    G.bankDaily(); assert.equal(s0 - s.stone, paid, "同一天不重复扣");
  }
  assert.equal(s.bank.ln.length, 0, "还清后借款消失");
  assert.equal(total, 1e8 + [0, 1, 2, 3, 4].reduce((a, k) => a + Math.ceil(1e8 / 5 + (1e8 - 2e7 * k) * R) - 2e7, 0));
  at(mid(6)); const s0 = s.stone; G.bankDaily(); assert.equal(s.stone, s0, "结清后不再扣");
});

test("多笔借款：不同天借，各按自己的期数同时扣", () => {
  const { G, s, at } = mk();
  at(T0); borrow(G, s, 30_000_000, 3);                       // A：第 0 天借，3 天
  at(mid(1) + 3600000);                                       // 第 1 天 21 点借 B（当天 20 点 A 已扣第 1 期）
  const A1 = s.stone; G.bankDaily(); assert.equal(A1 - s.stone, per(3e7, 3, 0), "A 第 1 期");
  borrow(G, s, 50_000_000, 4);                                // B：第 1 天借，4 天
  at(Date.UTC(2027, 0, 11, 15, 59)); borrow(G, s, 10_000_000, 1);   // C：第 1 天 23:59 借，1 天
  const exp = [
    per(3e7, 3, 1) + per(5e7, 4, 0) + per(1e7, 1, 0),          // 第 2 天：A2 B1 C1
    per(3e7, 3, 2) + per(5e7, 4, 1),                           // 第 3 天：A3 B2
    per(5e7, 4, 2),                                            // 第 4 天：B3
    per(5e7, 4, 3),                                            // 第 5 天：B4
  ];
  exp.forEach((x, i) => { at(mid(i + 2)); const s0 = s.stone; G.bankDaily(); assert.equal(s0 - s.stone, x, `第 ${i + 2} 天`); });
  assert.equal(s.bank.ln.length, 0);
});

test("离线跨 3 天：上线那次把 3 期一起补扣", () => {
  const { G, s, at } = mk(); at(T0); borrow(G, s, 60_000_000, 6);
  at(mid(3) + 5 * 3600000); const s0 = s.stone; G.bankDaily();
  assert.equal(s0 - s.stone, per(6e7, 6, 0) + per(6e7, 6, 1) + per(6e7, 6, 2));
  assert.equal(s.bank.ln[0].k, 3);
});

test("灵石不够：能扣几期扣几期，剩下记欠期", () => {
  const { G, s, at } = mk(); at(T0); borrow(G, s, 40_000_000, 4);
  at(mid(2)); s.stone = per(4e7, 4, 0) + 5; G.bankDaily();
  assert.equal(s.bank.ln[0].k, 1); assert.equal(s.stone, 5); assert.equal(G.bankDue(s.bank.ln[0]), 1);
});

test("走引擎 advance（服务器离线结算）：跨晚上 8 点照样扣", () => {
  const { e, G, s, at } = mk(); at(T0); borrow(G, s, 20_000_000, 2);
  const s0 = s.stone; e.advance(s, mid(2) + 3600000);
  assert.equal(s0 - s.stone, per(2e7, 2, 0) + per(2e7, 2, 1)); assert.equal(s.bank.ln.length, 0);
});

test("钱庄还款：当天这一期收利息，之后提前还只还本金免利息", () => {
  const e = new GameEngine(), G = e.G; e.context.DATA._admin = true;
  let t = Date.UTC(2026, 11, 4, 4); const s = e.createState("x", t); e.bindState(s, t); G.r = () => 5; s.mortal = false; s.stone = 1e12;
  G.bankDo("bor", 1e8, 5); const L = s.bank.ln[0];
  let st = s.stone; G.bankDo("pay", 0, 1); assert.equal(st - s.stone, 20120000); assert.equal(L.k, 1);   // 借了马上算一天：当天还也收一天利息
  st = s.stone; G.bankDo("pay", 0, 2); assert.equal(st - s.stone, 40000000); assert.equal(L.k, 3);
  st = s.stone; G.bankDo("pay", 0, 2); assert.equal(st - s.stone, 40000000); assert.equal(s.bank.ln.length, 0);
  G.bankDo("bor", 1e8, 3); s.bank.ln[0].fo = 500; st = s.stone; G.bankDo("pay", 0, 3);
  assert.equal(st - s.stone, 33453334 + 66666667 + 500); assert.equal(s.bank.ln.length, 0);
  // 欠了 2 期（到期）再全还：前 2 期本息，第 3 期只还本金
  G.bankDo("bor", 9e7, 3); s.stone = 0; const t2 = t + 2 * 86400000 + 9 * 3600000; e.setNow(t2); G.bankDaily(); s.stone = 1e12;
  st = s.stone; G.bankDo("pay", 0, 3); assert.equal(st - s.stone, (30000000 + 108000) + (30000000 + 72000) + (30000000 + 36000) + Math.ceil(108000 * 0.0012)); assert.equal(s.bank.ln.length, 0);
});

test("钱庄欠款：到期没还的利息从第二天起按天复利（离线也算），本金不再加", () => {
  const e = new GameEngine(), G = e.G; e.context.DATA._admin = true;
  const t = Date.UTC(2026, 11, 4, 4); const s = e.createState("x", t); e.bindState(s, t); G.r = () => 5; s.mortal = false; s.stone = 1e12;
  G.bankDo("bor", 1e8, 5); s.stone = 0; const L = s.bank.ln[0];
  e.setNow(t + 86400000 + 9 * 3600000); G.bankDaily(); assert.equal(L.k, 0); assert.ok(!(L.li > 0));   // 第 1 期刚到期：当天不加
  e.setNow(t + 3 * 86400000 + 9 * 3600000); G.bankDaily();   // 离线 2 天：第 1 期利息 120000 两天复利 + 第 2 期利息 96000 一天
  const r = 0.0012, ex = Math.ceil((120000 * r) * (1 + r) + 120000 * r + 96000 * r - 1e-6); assert.equal(L.li, ex);
  s.stone = 1e12; const st = s.stone; G.bankDo("pay", 0, 3);
  assert.equal(st - s.stone, ex + 20120000 + 20096000 + 20072000); assert.ok(!(L.li > 0)); assert.equal(L.k, 3);
});

test("当天借的当晚 8 点不扣，第二天晚上 8 点扣第 1 期（2026-12-07）", () => {
  const { G, s, at } = mk(); const t = Date.UTC(2027, 0, 10, 2);   // 北京 1 月 10 日 10:00 借
  at(t); borrow(G, s, 1e8, 3); assert.equal(G.bankNext().when, "明晚 8 点");
  at(Date.UTC(2027, 0, 10, 12, 0, 1)); let s0 = s.stone; G.bankDaily(); assert.equal(s0 - s.stone, 0, "当晚 8 点不扣");
  at(Date.UTC(2027, 0, 11, 11, 59)); s0 = s.stone; G.bankDaily(); assert.equal(s0 - s.stone, 0); assert.equal(G.bankNext().when, "今晚 8 点");
  at(Date.UTC(2027, 0, 11, 12, 0, 1)); s0 = s.stone; G.bankDaily(); assert.equal(s0 - s.stone, per(1e8, 3, 0), "第二天 8 点扣第 1 期");
});
