import test from "node:test";
import assert from "node:assert/strict";
import { GameEngine } from "../game-engine.mjs";

// 道童改变五行（用户定 2026-12-22）：新五行灵元 3000 + 灵石 500 万；差事不收新五行就撤回
test("道童改变五行", () => {
  const e = new GameEngine(), s = e.createState("测试"), G = e.G; G.s = s;
  s.servants = [{ uid: "a", q: 0, el: "huo", av: 0, name: "甲", lv: 1, job: "dan", paid: 0 }, { uid: "b", q: 0, el: "shui", av: 1, name: "乙", lv: 1, job: "zhen", paid: 0 }, { uid: "c", q: 0, el: "jin", av: 1, name: "丙", lv: 1, job: "zhen", paid: 0 }];
  s.stone = 4999999; G.addSm("ly", 3000, e.DATA.elIdx("jin"));
  const ft = e.DATA.elIdx("jin");
  G.svSetEl(0, "jin"); assert.equal(s.servants[0].el, "huo");   // 灵石不足
  s.stone = 20000000; G.svSetEl(0, "jin");
  assert.equal(s.servants[0].el, "jin"); assert.equal(s.servants[0].job, null); assert.equal(G.smCount("ly", ft), 0); assert.equal(s.stone, 15000000);
  G.svSetEl(1, "jin"); assert.equal(s.servants[1].el, "shui");   // 金灵元不足
  G.addSm("ly", 3000, ft); G.svSetEl(1, "jin");
  assert.equal(s.servants[1].el, "jin"); assert.equal(s.servants[1].job, null);   // 阵法辅助金位已被丙占
  G.svSetEl(2, "__proto__"); assert.equal(s.servants[2].el, "jin");
});
