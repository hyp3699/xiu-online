import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import fs from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { GameEngine } from "../game-engine.mjs";

// 礼包码「状态」（用户定 2026-12-17，提交 ea6d5e7）：{ c: "buff", kind, h }
//   gf     减少功法修炼时间 720%
//   cult   修炼速度 / 炼体速度 +360%（并入总百分比池）
//   affair 宗门普通任务贡献 +100%（灵石 = 贡献 ×3 跟着翻倍）
//   map    普通地图收益 +100%（秘境 / 灵地不吃）
// 存档里 s.giftBuffs[kind] = 到期时间（毫秒），重复兑换在剩余时间上叠加，到期加成自动归零。
const HERE = path.dirname(fileURLToPath(import.meta.url));
const H = 3600_000;
const T0 = 1_800_009_000_000;

// 有修炼功法 + 炼体功法、在 1 星宗门里的角色：四类加成都有基数可比
const mk = (T = T0) => {
  const e = new GameEngine(), G = e.G;
  const s = e.createState("状态", T); e.bindState(s, T); G.s = s;
  s.sect = e.DATA.sects[0].id;                         // 1 星宗门
  s.gongfa["s1_0:mijue"] = 1; s.gongfa["s1_0:tijue"] = 1;   // 修炼功法、炼体功法各一本（基础速度 > 0）
  G.dirty();
  return { e, G, s, D: e.DATA, C: e.CFG };
};
const near = (a, b, eps = 1e-6) => Math.abs(a - b) <= eps * Math.max(1, Math.abs(b));

test("礼包码状态：兑换记下到期时间，重复兑换在剩余时间上叠加", () => {
  const { e, G, s } = mk();
  assert.equal(G.giftGive({ c: "buff", kind: "cult", h: 1 }), true);
  assert.equal(s.giftBuffs.cult, T0 + H, "1 小时 = 到期时间 +1 小时");
  assert.equal(G.giftGive({ c: "buff", kind: "cult", h: 1 }), true);
  assert.equal(s.giftBuffs.cult, T0 + 2 * H, "没到期时再兑换 1 小时要叠成 2 小时");

  // 已经走了一段：剩余时间仍是原来的到期点，再 +1 小时
  const T1 = T0 + 30 * 60_000;
  e.bindState(s, T1); G.s = s;
  assert.equal(G.buffLeft("cult"), 1.5 * H, "走了半小时后还剩 1.5 小时");
  assert.equal(G.giftGive({ c: "buff", kind: "cult", h: 2 }), true);
  assert.equal(s.giftBuffs.cult, T1 + 3.5 * H, "剩余 1.5 小时 + 2 小时 = 3.5 小时");

  // 到期后（不续）从当前时间重新计时，不是从旧到期点补
  e.bindState(s, T0 + 10 * 3600_000); G.s = s;
  assert.equal(G.buffLeft("cult"), 0);
  assert.equal(G.giftGive({ c: "buff", kind: "cult", h: 1 }), true);
  assert.equal(s.giftBuffs.cult, T0 + 11 * 3600_000);
});

test("礼包码状态：到期后 4 项加成全部自动归零", () => {
  const { e, G, s, D, C } = mk();
  for (const kind of ["gf", "cult", "affair", "map"]) assert.equal(G.giftGive({ c: "buff", kind, h: 1 }), true);
  G.dirty();
  assert.equal(G.studyCutPct(), 720);
  assert.equal(G.speed().gbPct, 360);
  assert.ok(G.buffPct("affair") === 100 && G.buffPct("map") === 100);
  const aff = G.affairContrib(0), mul = G.incMul({ map: 0 });

  e.bindState(s, T0 + H - 1); G.s = s; G.dirty();
  assert.ok(G.buffLeft("cult") > 0 && G.studyCutPct() > 0, "到期前 1 毫秒仍生效");

  e.bindState(s, T0 + H); G.s = s; G.dirty();
  for (const kind of ["gf", "cult", "affair", "map"]) { assert.equal(G.buffLeft(kind), 0); assert.equal(G.buffPct(kind), 0); }
  assert.equal(G.studyCutPct(), 0);
  assert.equal(G.speed().gbPct, 0);
  assert.equal(G.affairContrib(0), Math.floor((D.affairs[0].contrib + (C.sect.AFFAIR_STAR_ADD || 0) * 0) * G.rankMul()), "贡献回到原值");
  assert.equal(G.incMul({ map: 0 }), mul / 2, "地图收益回到原值");
  assert.ok(aff > 0);
});

test("礼包码状态：功法修炼时间 -720%（studySec 按 ÷(1+总%) 缩短）", () => {
  const { G, D, C } = mk();
  const g = { lv: 1, star: 1 };
  const sec0 = G.studySec(g), cut0 = G.studyCutPct();
  assert.equal(G.giftGive({ c: "buff", kind: "gf", h: 1 }), true);
  G.dirty();
  assert.equal(G.studyCutPct() - cut0, 720);
  const base = D.studyMin[g.lv - 1] * 60 * (1 + (C.gongfa.STUDY_STAR_PCT ?? 10) * Math.max(0, g.star - 1) / 100);
  assert.equal(G.studySec(g), Math.max(Math.min(C.wudao.STUDY_MIN_SEC || 10, base), base / (1 + (cut0 + 720) / 100)));
  assert.equal(G.studySec(g), Math.max(Math.min(C.wudao.STUDY_MIN_SEC || 10, base), base / 8.2), "720% 时用时缩到原来的 1/8.2");
  assert.ok(G.studySec(g) < sec0);
});

test("礼包码状态：修炼速度 / 炼体速度 +360%，直接并进总百分比池", () => {
  const { G } = mk();
  const sp0 = G.speed(), bs0 = G.bodySpeed();
  assert.ok(sp0.base > 0, "测试角色要有基础修炼速度");
  assert.equal(G.giftGive({ c: "buff", kind: "cult", h: 1 }), true);
  G.dirty();
  const sp1 = G.speed(), bs1 = G.bodySpeed();
  assert.equal(sp1.gbPct, 360);
  assert.ok(near(sp1.total - sp0.total, sp0.base * 3.6), `修炼速度应加基础速度的 360%（+${sp1.total - sp0.total}）`);
  assert.equal(bs1.pct - bs0.pct, 360, "炼体速度同样的 +360%");
  assert.ok(near(bs1.total / bs0.total, 4.6, 1e-3), `炼体速度应乘 4.6（实测 ${bs1.total / bs0.total}）`);
});

test("礼包码状态：宗门普通任务贡献 +100%，灵石按 ×3 跟着翻倍", () => {
  const { G, D, C } = mk();
  const st = (G.sectInfo() || {}).star || 1;
  const raw = (D.affairs[0].contrib + (C.sect.AFFAIR_STAR_ADD || 0) * (st - 1)) * G.rankMul();
  const c0 = G.affairContrib(0), s0 = G.affairStone(0);
  assert.equal(c0, Math.floor(raw));
  assert.equal(s0, c0 * (C.sect.AFFAIR_STONE_K || 3));
  assert.equal(G.giftGive({ c: "buff", kind: "affair", h: 1 }), true);
  G.dirty();
  assert.equal(G.affairContrib(0), Math.floor(raw * 2));
  assert.equal(G.affairStone(0), G.affairContrib(0) * (C.sect.AFFAIR_STONE_K || 3));
  assert.equal(G.affairStone(0), s0 * 2, "贡献翻倍，灵石（贡献 ×3）同样翻倍");
});

test("礼包码状态：地图收益 +100% 只吃普通地图，秘境 / 灵地不吃", () => {
  const { G, D } = mk();
  const fan = D.maps.findIndex(m => (m.w || "fan") === "fan");
  const jie = D.maps.findIndex(m => (m.w || "fan") !== "fan");
  assert.ok(fan >= 0 && jie >= 0);
  const before = { fan: G.incMul({ map: fan }), jie: G.incMul({ map: jie }), mj: G.incMul({ map: fan, mj: 0 }), ld: G.incMul({ map: fan, mj: 0, mk: "ld" }) };
  assert.equal(G.giftGive({ c: "buff", kind: "map", h: 1 }), true);
  G.dirty();
  assert.equal(G.incMul({ map: fan }), before.fan * 2, "凡界地图 ×2");
  assert.equal(G.incMul({ map: jie }), before.jie * 2, "四界地图 ×2");
  assert.ok(before.mj > 0 && before.ld > 0);
  assert.equal(G.incMul({ map: fan, mj: 0 }), before.mj, "秘境不吃");
  assert.equal(G.incMul({ map: fan, mj: 0, mk: "ld" }), before.ld, "灵地不吃");
});

test("礼包码状态：未知 kind 发不出去，也不写存档", () => {
  const { G, s } = mk();
  assert.equal(G.giftGive({ c: "buff", kind: "nope", h: 1 }), false);
  assert.equal(s.giftBuffs, undefined);
  assert.equal(G.giftLabel({ c: "buff", kind: "nope", h: 1 }), "未知状态");
  assert.equal(G.giftLabel({ c: "buff", kind: "map", h: 2 }), "状态「增加地图收益 100%」2 小时");
});

/* ---------- 服务器白名单：创建礼包码 / 传音发送 / 兑换都要收 buff ---------- */

async function freePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const port = server.address().port;
      server.close(error => error ? reject(error) : resolve(port));
    });
  });
}
async function waitHealth(base, child) {
  const deadline = Date.now() + 12_000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) throw new Error(`server exited early (${child.exitCode})`);
    try { const r = await fetch(`${base}/health`); if (r.ok) return; } catch {}
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  throw new Error("server did not become healthy");
}
async function post(base, route, token, payload = {}) {
  const response = await fetch(`${base}${route}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(token ? { "X-Token": token } : {}) },
    body: JSON.stringify(payload),
  });
  const data = await response.json();
  if (!response.ok) throw new Error(`${route}: ${data.error || response.status}`);
  return data;
}

test("服务器：buff 可通过礼包码创建 / 传音发送 / 兑换，非法 kind、h 被拦下", { timeout: 30_000 }, async t => {
  const port = await freePort();
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), "xiu-buff-test-"));
  const base = `http://127.0.0.1:${port}`;
  const child = spawn(process.execPath, [path.join(HERE, "../server.mjs")], {
    cwd: path.join(HERE, ".."),
    env: { ...process.env, XIU_HOST: "127.0.0.1", XIU_PORT: String(port), XIU_DATA_DIR: dataDir },
    stdio: "ignore",
  });
  t.after(async () => {
    if (child.exitCode === null) { child.kill("SIGTERM"); await new Promise(resolve => child.once("exit", resolve)); }
    await fs.rm(dataDir, { recursive: true, force: true });
  });

  await waitHealth(base, child);
  const { token } = await post(base, "/api/register", null, { username: `buff_${Date.now()}`, password: "buff-password-123" });
  await post(base, "/api/character", token, { name: "状态测试" });

  // 合法：建礼包码
  const created = await post(base, "/api/admin/gift", token, { code: "BUFFOK", items: [{ c: "buff", kind: "cult", h: 2 }], uses: 2 });
  assert.equal(created.ok, true);
  assert.equal(created.code, "BUFFOK");

  // 非法 kind / h：创建与传音两条路都要 400
  for (const items of [[{ c: "buff", kind: "nope", h: 1 }], [{ c: "buff", h: 1 }]]) {
    await assert.rejects(post(base, "/api/admin/gift", token, { code: "BUFFBAD", items }), /礼包状态类型无效/);
    await assert.rejects(post(base, "/api/admin/gift/mail", token, { items }), /礼包状态类型无效/);
  }
  for (const h of [0, -1, 1.5, 87601, "2", undefined, null]) {
    await assert.rejects(post(base, "/api/admin/gift", token, { code: "BUFFBADH", items: [{ c: "buff", kind: "gf", h }] }), /礼包状态持续小时需为 1–87600 的整数/);
    await assert.rejects(post(base, "/api/admin/gift/mail", token, { items: [{ c: "buff", kind: "gf", h }] }), /礼包状态持续小时需为 1–87600 的整数/);
  }
  assert.equal((await fetch(`${base}/api/admin/gifts`, { headers: { "X-Token": token } }).then(r => r.json())).list.length, 1, "被拦下的礼包码没有落库");

  // 传音发送：合法 buff 直接生效到在线/离线存档
  const mail = await post(base, "/api/admin/gift/mail", token, { items: [{ c: "buff", kind: "map", h: 1 }] });
  assert.equal(mail.ok, true);
  assert.ok(mail.n >= 1, "至少发给了自己");
  const afterMail = await fetch(`${base}/api/session`, { headers: { "X-Token": token } }).then(r => r.json());
  const now1 = Date.now();
  assert.ok(afterMail.data.giftBuffs.map >= now1 + H - 60_000 && afterMail.data.giftBuffs.map <= now1 + H + 60_000, "传音发的地图收益状态 1 小时");

  // 兑换：buff 进存档，剩余时间 ≈ 2 小时
  const redeemed = await post(base, "/api/gift", token, { code: "BUFFOK" });
  const now2 = Date.now();
  assert.equal(redeemed.got.length, 1);
  assert.match(redeemed.got[0], /状态「增加修炼速度和炼体速度 360%」2 小时/);
  assert.ok(redeemed.state.giftBuffs.cult >= now2 + 2 * H - 60_000 && redeemed.state.giftBuffs.cult <= now2 + 2 * H + 60_000);
  assert.ok(redeemed.state.giftBuffs.map > 0, "先前传音的状态还在");
});
