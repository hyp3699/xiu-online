/* =====================================================================
 * 模块：洞府 · 悟道室（数值在 config/wudaoshi.js）
 * ---------------------------------------------------------------------
 * 修炼之道：每天一次，消耗悟道果，得修为（当前境界升级需要的 2%~5%），气血按同一个 %（当前肉身升级需要 × 该 %；满级也加），按阶段给悟道秘诀（进背包）。
 * 神魂之道：每天一次，消耗悟道果，按阶段给神识强度，永久减修炼灵气消耗（wd.red），每次悟道给灵识点 LS 点（wd.ls），立即减功法修炼时间 CUT_YEAR 年（gfCutTime，累计 wd.cut），按累计次数给炼神诀（LSJ）。
 * 点人物图 openWdInfo：显示神魂之道、战斗之道累计效果。
 * 战斗之道：每天一次，消耗悟道果，每次在攻击 / 防御 / 生命 / 法力 / 六系抗性共 15 种里随机加一种（防御/攻击/命中/速度/闪避/生命/法力/六系抗性/修为修炼速度/炼体速度，wd.bat，各 1/15），点数按大境界（config STEP）；页面上不显示累计，悟道后弹框里显示这次加的属性和得到的功法；
 *   加多少 = 基础（当前境界修为突破合计 + 肉身突破合计，不含功法 / 丹药 / 装备 / 炼体池）× PCT 区间随机 % × 阶段倍率（每阶段 +STAGE_ADD%，最高 +STAGE_CAP%）。
 *   每阶段给功法（wz阶段_序号:类别，来源在 DATA.wzSrc 现算，类型（13 种）、抗性属性由序号哈希定，效果 = 同星级 × BOOK_MULT，不占灵识点）：
 *   给功法间隔按 BOOK_STEPS 表（1–2 阶段每 10 次，3–4 阶段每 13 次，5–6 阶段每 16 次，7–8 阶段每 20 次，9–10 阶段每 25 次，11–20 阶段每 50 次，21 阶段以后每阶段最后一次给 1 本）；星级 = 阶段（最高 MAX_STAR 星）。
 * 悟道秘诀 id "wd阶段_序号:mijue|tijue"（序号 0~9），来源在 DATA.wdSrc 现算。
 * 存档：wd = { n: { 道id: 已悟道次数 }, day: { 道id: 上次悟道的日期 }, red: { exp, body } 减少的灵气消耗, ls 得到的灵识点, cut 累计减的功法修炼时间,
 *   bat: { atk, def, hp, res: { 系: 值 } } 战斗之道随机属性累计 }
 * ===================================================================== */
const _WR = CFG.wudaoRoom;
// 第 k 阶段（从 1 起）的次数、悟道果；dao = 道 id（默认修炼之道）
const _WC = dao => _WR[dao] || _WR.xiulian;
DATA.wdStageTimes = (k, dao) => _WC(dao).TIMES + _WC(dao).ADD * (k - 1);
DATA.wdStageFruit = (k, dao) => _WC(dao).FRUIT + _WC(dao).FRUIT_ADD * (k - 1);
DATA.wdEvery = (k, dao, per) => Math.max(1, Math.floor(DATA.wdStageTimes(k, dao) / (per || 10)));
// 已悟道 n 次 → { k 第几阶段, t 本阶段已悟道次数, N 本阶段总次数 }
DATA.wdStage = (n, dao) => { let k = 1; while (n >= DATA.wdStageTimes(k, dao)) { n -= DATA.wdStageTimes(k, dao); k++; } return { k, t: n, N: DATA.wdStageTimes(k, dao) }; };
DATA.cnNum = n => { const d = "零一二三四五六七八九"; if (n < 10) return d[n]; if (n < 20) return "十" + (n % 10 ? d[n % 10] : "");
  if (n < 100) return d[Math.floor(n / 10)] + "十" + (n % 10 ? d[n % 10] : ""); return String(n); };
// 悟道给功法间隔：第 k 阶段每几次给 1 本（BOOK_STEPS 表查；超出表则间隔 = 阶段次数，即每阶段最后一次给 1 本）
DATA.wdBookInterval = (k, dao) => {
  for (const [maxK, iv] of (_WR.BOOK_STEPS || [])) if (k <= maxK) return iv;
  return DATA.wdStageTimes(k, dao);
};
// 修炼之道第 k 阶段给几本秘诀（阶段次数 ÷ 功法间隔，多出的几次不给）；第 k 阶段开始前已用掉的卷号数（每 2 本一卷，单本也占一卷，避免跨阶段重卷）
DATA.wdBooksCount = k => Math.floor(DATA.wdStageTimes(k, "xiulian") / DATA.wdBookInterval(k, "xiulian"));
DATA.wdVolsBefore = k => { const T = _WR.xiulian.TYPES.length; let s = 0; for (let i = 1; i < k; i++) s += Math.ceil(DATA.wdBooksCount(i) / T); return s; };
// 悟道秘诀来源（现算 + 缓存）：wd阶段_序号
DATA._wdSrc = {};
DATA.wdSrc = sid => {
  if (DATA._wdSrc[sid]) return DATA._wdSrc[sid];
  const m = /^wd(\d+)_(\d+)$/.exec(sid || ""); if (!m) return null;
  const k = +m[1], j = +m[2], X = _WR.xiulian, T = X.TYPES;
  if (k < 1 || j < 0 || j >= 20) return null;   // 序号上限 20：只防乱序号，留余量让老存档里旧规则发的书（每阶段最多 13 本）不失效
  return DATA._wdSrc[sid] = { id: sid, src: "wdroom", star: Math.min(k, X.MAX_STAR), stage: k, idx: j, type: T[j % T.length],
    juan: DATA.wdVolsBefore(k) + Math.floor(j / T.length) + 1, mult: X.BOOK_MULT, el: "jin", prefix: "", name: "悟道室", reqRealm: -1 };   // 倍率固定 BOOK_MULT
};
DATA.wdBookId = (k, j) => { const o = DATA.wdSrc(`wd${k}_${j}`); return o ? `${o.id}:${o.type}` : null; };
// 第 k 阶段开始前已给过的战斗功法本数（各阶段间隔按 BOOK_STEPS 表，所以要逐阶段算）
DATA.wzBooksBefore = k => { let s = 0; for (let i = 1; i < k; i++) s += Math.floor(DATA.wdStageTimes(i, "zhandou") / DATA.wdBookInterval(i, "zhandou")); return s; };
// 战斗功法来源（现算 + 缓存）：wz阶段_序号；类型、抗性属性由序号哈希定（发功法时按同一规则显示名字，不用另存）
DATA._wzSrc = {};
DATA.wzSrc = sid => {
  if (DATA._wzSrc[sid]) return DATA._wzSrc[sid];
  const m = /^wz(\d+)_(\d+)$/.exec(sid || ""); if (!m) return null;
  const k = +m[1], j = +m[2], H = _WR.zhandou;
  if (k < 1 || j < 0) return null;
  let h = 2166136261; for (const c of sid) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0;
  // 13 本里随机 1 本：攻击 / 防御 / 生命 / 法力 / 命中 / 闪避 / 速度功法 + 六系抗性功法（哈希取余，均匀分布）
  //   抗性系别仍按旧 9 选 1 的哈希定（h % 9 ≥ 3 时同旧书），已拿到的旧真经系别不变；类型存在书 id 里，旧书也不变
  const T13 = ["gongjue", "xinfa", "zhenjing", "fajue", "shenfa", "dunshu", "sufa"], idx = h % (T13.length + 6), i9 = h % 9;
  const type = idx < T13.length ? T13[idx] : "zhenjue";
  const els = { zhenjue: DATA.elements[i9 >= 3 ? i9 - 3 : (h >>> 8) % 6].id };
  const juan = DATA.wzBooksBefore(k) + j + 1;   // 第几本（全部阶段累计，卷号全局递增）
  return DATA._wzSrc[sid] = { id: sid, src: "wdroom", dao: "zhandou", star: Math.min(k, H.MAX_STAR), stage: k, idx: j, type, juan, mult: H.BOOK_MULT, el: "jin", els, prefix: "", name: "悟道室", reqRealm: -1 };
};
DATA.gfSources.wdroom = { name: "悟道室", cfg: () => Object.assign({}, CFG.gongfa.sect, { learn: 0 }) };

// 战斗之道属性名
DATA.WD_BAT_NM = { atk: "攻击", def: "防御", hit: "命中", speed: "速度", dodge: "闪避", hp: "生命", mana: "法力", cult: "修为修炼速度", body: "炼体速度" };
G.module({
  id: "wudaoshi",
  defaults: () => ({ wd: { n: {}, day: {}, red: { exp: 0, body: 0 }, ls: 0, bat: { atk: 0, def: 0, hp: 0, res: {} } } }),

  api: {
    // 神魂之道减掉的修炼灵气消耗（点 / 10 秒；kind: exp 修为 / body 肉身）
    wdRedRaw(kind) { return ((this.s.wd || {}).red || {})[kind] || 0; },
    // 修炼灵气减少量（点 / 10 秒）= 神魂之道 + 神识功法《敛息归元诀》分到的那份 + 神纹，再按阵旗 % 减；kind exp 修为 / body 肉身
    wdRed(kind) { const r = this.wdRed0(kind), k = this.zqLingK ? this.zqLingK() : 1; if (k >= 1 || (kind !== "exp" && kind !== "body")) return r;   // 阵旗：其他减免算完后，剩下的消耗再按 % 减
      const gross = kind === "exp" ? this.speed().total : this.bodySpeed().total * Math.max(0.0001, CFG.body.LING_RATE || 1); return r + Math.max(0, gross - r) * (1 - k); },
    wdRed0(kind) { return this.wdRedRaw(kind) + (this.lxShare ? this.lxShare()[kind] || 0 : 0) + (this.sjSwBonus && (kind === "exp" || kind === "body") ? this.sjSwBonus().ling || 0 : 0); },   // 敛息：和功法修炼共用一份（lxShare）；+ 神纹「减少灵气消耗」
    // 战斗之道随机属性累计（player.js computeStats 里加进属性）
    wdBat() { const b = ((this.s.wd || {}).bat || {}); return { atk: b.atk || 0, def: b.def || 0, hp: b.hp || 0, mana: b.mana || 0, hit: b.hit || 0, speed: b.speed || 0, dodge: b.dodge || 0, cult: b.cult || 0, body: b.body || 0, res: Object.assign({}, b.res || {}) }; },
    wdLeft(dao) { const w = this.s.wd || {}; return (w.day || {})[dao] === this.today() ? 0 : 1; },   // 每条道每天 1 次
    setWdDao(id) { this.wdDao = id; this.render(); },
    // 功德司：买悟道果
    wdFruitCost(a) { const w = (DATA.maps[a] || {}).w; return w === "shen" && _WR.FRUIT_MERIT_SHEN !== undefined ? _WR.FRUIT_MERIT_SHEN : _WR.FRUIT_MERIT; },   // 神界功德司单独价格
    // 点「购买」：弹窗选数量（纯界面），确定后再买
    openWdFruit(a) {
      const c = this.wdFruitCost(a), max = Math.min(9999, Math.floor((this.s.merit || 0) / c));
      this.buyModal({ title: `购买${DATA.smName("wdg")}`, icon: DATA.li(DATA.smIcon("wdg")), name: DATA.smName("wdg"), sub: `${U.fmt(c)} 功德/个 · 已有 ${U.fmt(this.smCount("wdg"))}`, ok: "购买", cost: c, cur: "功德", have: this.s.merit || 0, max, call: n => this.buyWdFruit(n, a) });
    },
    buyWdFruit(n, a) {
      if ((DATA.maps[a] || {}).w === "shen") return this.log("愿力祠不出售悟道果。", "sys");
      const s = this.s, c = this.wdFruitCost(a); n = Math.min(9999, Math.floor(+n), Math.floor((s.merit || 0) / c));
      if (!Number.isFinite(n)) return this.log("数量无效。", "sys");
      if (n <= 0) return this.log("功德不足。", "sys");
      if (!this.addSm("wdg", n)) return;
      s.merit -= c * n; this.log(`购得${DATA.smName("wdg")} ×${n}。`, "good"); this.after();
    },
    // 点「开始悟道」：读条 TIME 秒，结束后结算并弹出结果
    wdCheck(dao) {
      const s = this.s, D0 = _WR.daos.find(d => d.id === dao); if (!D0) return null;
      if (!D0.open) return this.log(`${D0.name}暂未开放。`, "sys"), null;
      if (this.wdLeft(dao) <= 0) return this.log(`${D0.name}今天已经悟过了。`, "sys"), null;
      const need = DATA.wdStageFruit(DATA.wdStage(((s.wd || {}).n || {})[dao] || 0, dao).k, dao);
      if (this.smCount("wdg") < need) return this.log(`${DATA.smName("wdg")}不足，需要 ${need} 个。`, "sys"), null;
      return { D0, need };
    },
    // 悟道读条开始记录（存进存档，断线重连后仍有效）：按道分的 map { dao: { at 开始时间戳, auto: 1 自动任务 } }
    // 旧存档是单对象 { dao, at }，就地转成 map。
    wdStarts() {
      const s = this.s, m = s._wdStart;
      if (!m || typeof m !== "object" || Array.isArray(m)) return (s._wdStart = {});
      if (typeof m.dao === "string" && m.dao) { const at = Math.max(0, Math.floor(+m.at) || 0); s._wdStart = at ? { [m.dao]: { at } } : {}; return s._wdStart; }
      return m;
    },
    // 自动任务的悟道读条到时结算：只结算 auto=1 且读满 TIME 秒的记录，调 wudaoDone 发奖；
    // 失败（每日次数/悟道果不够等）则删记录记日志；手动记录不动，避免和客户端读条抢跑。
    wdAutoSettle() {
      const m = this.wdStarts(), ms = ((_WR.TIME || 0)) * 1000, now = this.now();
      for (const dao of Object.keys(m)) {
        const r = m[dao]; if (!r || r.auto !== 1) continue;
        if (now - (r.at || 0) < ms) continue;
        this._autoQuiet = true;
        try { this.wudaoDone(dao); } catch (e) { this.log(`【自动任务】${dao}悟道结算失败：${e && e.message || e}。`, "sys"); }
        finally { this._autoQuiet = false; }
        delete m[dao];
      }
    },
    wudao(dao) {
      if (this._wdRun || !this.wdCheck(dao)) return;
      const ms = (_WR.TIME || 0) * 1000;
      this._wdRun = { dao, end: Date.now() + ms }; this.render();
      setTimeout(() => { this._wdRun = null; this.wudaoDone(dao); }, ms);
    },
    wudaoDone(dao) {
      const s = this.s, c = this.wdCheck(dao); if (!c) return this.render();
      const D0 = c.D0, need = c.need, w = s.wd || (s.wd = { n: {}, day: {} }), n = w.n[dao] || 0, st = DATA.wdStage(n, dao);
      this.takeSm("wdg", need);
      w.n[dao] = n + 1; w.day[dao] = this.today();
      if (dao === "zhandou") return this.wdZhandou(D0, st);
      if (dao === "shenhun") return this.wdShenhun(D0, st);
      const P = _WR.xiulian.EXP_PCT, pct = P[0] + Math.random() * (P[1] - P[0]), gain = Math.max(1, Math.round(this.needExp() * pct / 100));
      s.exp += gain;
      const bn = this.bodyNeed ? this.bodyNeed() : 0, bg = bn > 0 && isFinite(bn) ? Math.max(1, Math.round(bn * pct / 100)) : 0;   // 气血按同一个 % 加（当前肉身升级所需 × pct；修为、肉身满级也照加，2026-12-05 用户定）
      if (bg) s.bodyExp = (s.bodyExp || 0) + bg;
      let msg = `${D0.name}悟道一次，修为 +${U.fmt(gain)}${bg ? `，气血 +${U.fmt(bg)}` : ""}`, book = "";
      const t = st.t + 1, interval = DATA.wdBookInterval(st.k, "xiulian");   // 功法间隔按 BOOK_STEPS 表
      const j = t / interval - 1;
      if (t % interval === 0 && j < DATA.wdBooksCount(st.k)) {
        const id = DATA.wdBookId(st.k, j), nm = `《${DATA.gongfaInfo(id, 1).name}》`;
        { const where = this.bagPutOrMail({ t: "gfb", id, n: 1 }); book = `悟得${nm}（已放入${where === "mail" ? "传音" : "背包"}）`; }
        msg += "，" + book;
      }
      this._wdFx = Date.now();
      this.log(msg + "。", "gold"); this.dirty(); this.after();
      this.wdModal(D0, `<div class="line"><div>修为</div><b class="q4">+${U.fmt(gain)}</b></div>${bg ? `<div class="line"><div>气血</div><b class="q4">+${U.fmt(bg)}</b></div>` : ""}${book ? `<div class="line"><div>${book}</div></div>` : ""}`);
    },
    // 神魂之道结算：st = 悟道前的阶段
    wdShenhun(D0, st) {
      const s = this.s, w = s.wd, H = _WR.shenhun, k = st.k, t = st.t + 1, rows = [], msg = [];
      w.red = w.red || { exp: 0, body: 0 };
      const ev = DATA.wdEvery(k, "shenhun", H.SS);
      if (t % ev === 0 && t / ev <= H.SS) { s.ssPow = (s.ssPow || 0) + H.SS_N; rows.push(["神识强度", "+" + H.SS_N]); msg.push(`神识强度 +${H.SS_N}`); }
      const kind = H.RED_TYPES[st.t % H.RED_TYPES.length], red = H.RED + H.RED_ADD * (k - 1), kn = kind === "body" ? "肉身修炼灵气消耗" : "修为修炼灵气消耗";
      w.red[kind] = (w.red[kind] || 0) + red; rows.push([kn, "−" + red]); msg.push(`${kn} −${red}`);
      { const ls = H.LS || 1; w.ls = (w.ls || 0) + ls; rows.push(["灵识点", "+" + ls]); msg.push(`灵识点 +${ls}`); }
      { const L = H.LSJ || {}, c = w.n.shenhun || 0, F = L.FIRST || 0, FN = L.FIRST_N || 0, A = L.AFTER || 0;   // 炼神诀：累计第 F、2F … FN×F 次各一卷，之后每 A 次一卷
        const kk = F > 0 && c % F === 0 && c / F <= FN ? c / F : A > 0 && c > F * FN && (c - F * FN) % A === 0 ? FN + (c - F * FN) / A : 0;
        if (kk > 0) { const id = DATA.lsjId(kk), nm = `《${DATA.gongfaInfo(id, 1).name}》`, where = this.bagPutOrMail({ t: "gfb", id, n: 1 }), bk = `悟得${nm}（已放入${where === "mail" ? "传音" : "背包"}）`;
          rows.push([bk, ""]); msg.push(bk); } }
      if (H.CUT_YEAR > 0) { const YM = +CFG.player.YEAR_MIN || 60, cm = Math.min(H.CUT_YEAR * YM + (H.CUT_ADD_MIN || 0) * (w.n.shenhun || 0), (H.CUT_MAX_YEAR || Infinity) * YM), cut = this.gfCutTime(cm * 60000);   // 3 小时 + 次数 × 1 分钟，最多 9 小时
        w.cut = (w.cut || 0) + cut;   // 立即减功法修炼时间（用户定）；累计给悟道室人物页「已减」显示（11dd3bb 起被注释吞掉，2026-12-25 修）
        rows.push(["功法修炼时间", cut > 0 ? "−" + U.dur(cut / 1000) : "没有在修炼的功法"]); if (cut > 0) msg.push(`功法修炼时间 −${U.dur(cut / 1000)}`); }
      this._wdFx = Date.now();
      this.log(`${D0.name}悟道一次，${msg.join("，")}。`, "gold"); this.dirty(); this.after();
      this.wdModal(D0, rows.map(([a, b]) => `<div class="line"><div>${a}</div><b class="q4">${b}</b></div>`).join(""));
    },
    // 战斗之道结算：st = 悟道前的阶段，t = 本阶段第几次悟道；每次随机加一项属性，每阶段按间隔给一本战斗功法
    wdZhandou(D0, st) {
      const s = this.s, w = s.wd, H = _WR.zhandou, k = st.k, t = st.t + 1, rows = [], msg = [];
      const bat = w.bat || (w.bat = { atk: 0, def: 0, hp: 0, res: {} });
      // 每次随机属性（config/wudaoshi.js STEP / HP_MULT / MANA_MULT，2026-11-30 用户定）：大境界 r → max(1, STEP×r) ~ STEP×(r+1) 点随机整数
      const r = s.mortal ? 0 : Math.floor(s.L / DATA.LAYERS), lo = Math.max(1, (H.STEP || 8) * r), hi = (H.STEP || 8) * (r + 1);
      const pool = ["atk", "def", "hit", "speed", "dodge", "hp", "mana", ...DATA.elements.map(e => "res:" + e.id), "cult", "body"], pick = pool[Math.floor(Math.random() * pool.length)];
      const el = pick.startsWith("res:") ? pick.slice(4) : "";   // 15 种里随机一种：防御 / 攻击 / 命中 / 速度 / 闪避 / 生命 / 法力 / 六系抗性 / 修为修炼速度 / 炼体速度（各 1/15，2026-11-30 用户定）
      const pts = lo + Math.floor(Math.random() * (hi - lo + 1)), mk = pick === "hp" ? (H.HP_MULT ?? 3) : pick === "mana" ? (H.MANA_MULT ?? 1.5) : 1;
      const grant = Math.round(pts * mk * 10) / 10;
      if (el) { bat.res[el] = (bat.res[el] || 0) + grant; rows.push([`${DATA.elById[el].name}抗性`, `+${U.dec(grant)}`]); msg.push(`${DATA.elById[el].name}抗性 +${U.dec(grant)}`); }
      else { bat[pick] = (bat[pick] || 0) + grant; const nm = DATA.WD_BAT_NM[pick]; rows.push([nm, `+${U.dec(grant)}`]); msg.push(`${nm} +${U.dec(grant)}`); }
      // 功法：本阶段按 BOOK_STEPS 表间隔给一本（21 阶段以后每阶段最后一次给一本）
      const interval = DATA.wdBookInterval(k, "zhandou");
      let book = "";
      if (t % interval === 0) {
        const j = t / interval - 1;
        const id = `wz${k}_${j}:${DATA.wzSrc(`wz${k}_${j}`).type}`, nm = `《${DATA.gongfaInfo(id, 1).name}》`;
        { const where = this.bagPutOrMail({ t: "gfb", id, n: 1 }); book = `悟得${nm}（已放入${where === "mail" ? "传音" : "背包"}）`; }
        msg.push(book);
      }
      this._wdFx = Date.now();
      this.log(`${D0.name}悟道一次，${msg.join("，")}。`, "gold"); this.dirty(); this.after();
      this.wdModal(D0, rows.map(([a, b]) => `<div class="line"><div>${a}</div><b class="q4">${b}</b></div>`).join("") + (book ? `<div class="line"><div>${book}</div></div>` : ""));
    },
    // 炼神诀：已学各卷层数合计 × 每层（key = "pow" 神识强度 / "ls" 灵识点）
    lsjSum(key) { const C = DATA.lsjCfg(), per = key === "ls" ? (C.LS === undefined ? 1 : C.LS) : (C.POW === undefined ? 1 : C.POW); let n = 0;
      for (const id in this.s.gongfa || {}) if (id.charCodeAt(0) === 108 && DATA.isLsj(id)) n +=   // 先看首字母 l 再跑正则（上万本功法）
        this.s.gongfa[id] || 0; return n * per; },
    // 神识强度存在 s.ssPow：按炼神诀层数补差（s.lsjPow 记已加过的），学会 / 升层 / 遗忘后调用
    lsjSync() { const s = this.s, want = this.lsjSum("pow"), had = s.lsjPow || 0; if (want !== had) { s.ssPow = Math.max(0, (s.ssPow || 0) + want - had); s.lsjPow = want; } },
    // 点悟道室人物：神魂之道、战斗之道累计效果
    wdSsPow() { const H = _WR.shenhun, n = ((this.s.wd || {}).n || {}).shenhun || 0; let p = 0;   // 神魂之道累计给的神识强度（按已悟道次数现算）
      for (let i = 0; i < n; i++) { const st = DATA.wdStage(i, "shenhun"), t = st.t + 1, ev = DATA.wdEvery(st.k, "shenhun", H.SS); if (t % ev === 0 && t / ev <= H.SS) p += H.SS_N; } return p; },
    openWdInfo() {
      const w = this.s.wd || {}, n = w.n || {}, red = w.red || {}, b = this.wdBat(), L = (a, v) => `<div><span>${a}</span>${v}</div>`;
      const sh = L("神识强度", "+" + U.fmt(this.wdSsPow())) + L("灵识点", "+" + U.fmt(w.ls || 0))
        + L("修为修炼灵气消耗", `−${U.fmt(red.exp || 0)} / 10秒`) + L("肉身修炼灵气消耗", `−${U.fmt(red.body || 0)} / 10秒`) + L("功法修炼时间", `已减 ${w.cut ? U.dur(w.cut / 1000) : "0"}`);
      const zd = ["def", "atk", "hit", "speed", "dodge", "hp", "mana"].map(k => L(DATA.WD_BAT_NM[k], "+" + U.dec(b[k]))).join("")
        + DATA.elements.map(e => L(`${e.name}抗性`, "+" + U.dec(b.res[e.id] || 0))).join("") + L(DATA.WD_BAT_NM.cult, "+" + U.dec(b.cult)) + L(DATA.WD_BAT_NM.body, "+" + U.dec(b.body));
      this.modal(`<h2>${DATA.caveName("wudao")}</h2><h3>神魂之道&nbsp;&nbsp;&nbsp;已悟道 ${n.shenhun || 0} 次</h3><div class="stats">${sh}</div><br><br><h3>战斗之道&nbsp;&nbsp;&nbsp;已悟道 ${n.zhandou || 0} 次</h3><div class="stats">${zd}</div>
        <div class="btns"><button class="primary" onclick="G.closeModal()">关闭</button></div>`);
    },
    wdModal(D0, rows) {
      if (this._autoQuiet) return;   // 自动任务悟道不弹窗
      const T = _WR.TEXTS || [];
      this.modal(`<h2>${D0.name}</h2><p class="desc wd-tip">${T.length ? T[Math.floor(Math.random() * T.length)] : ""}</p>${rows}
        <div class="btns"><button class="primary" onclick="G.closeModal()">确定</button></div>`);
    },
  },
});

/* 洞府 · 悟道室页面 */
G.caveViews.wudao = function () {
  const s = this.s, w = s.wd || { n: {}, day: {} }, cur = _WR.daos.find(d => d.id === this.wdDao) || _WR.daos[0];
  const fx = this._wdRun || (this._wdFx && Date.now() - this._wdFx < 1500) ? " fx" : "";
  const daoBtn = d => `<button class="wd-dao${cur.id === d.id ? " on" : ""}${d.open ? "" : " off"}" onclick="G.setWdDao('${d.id}')"><b>${d.name}</b>
      <small>${d.open ? `剩余 ${this.wdLeft(d.id)} 次` : "暂未开放"}</small></button>`;
  let body;
  if (!cur.open) body = `<p class="desc wd-tip">${cur.desc}</p><p class="desc wd-tip">暂未开放，敬请期待。</p><div class="btns"><button disabled>开始悟道</button></div>`;
  else {
    const st = DATA.wdStage(w.n[cur.id] || 0, cur.id), need = DATA.wdStageFruit(st.k, cur.id), have = this.smCount("wdg"), left = this.wdLeft(cur.id), run = this._wdRun;
    body = `<div class="ys-need"><img src="${DATA.smIcon("wdg")}" alt=""><b class="${have >= need ? "" : "q5"}">${U.fmt(have)}/${need}</b></div>
      <p class="desc wd-tip">${cur.desc}</p>
      ${run ? `<div class="bar wd-run"><div style="animation-duration:${_WR.TIME}s;animation-delay:-${Math.max(0, _WR.TIME - (run.end - Date.now()) / 1000).toFixed(2)}s"></div></div><div class="btns"><button class="primary" disabled>悟道中……</button></div>`
        : `<div class="btns"><button class="primary" onclick="G.wudao('${cur.id}')" ${left > 0 && have >= need ? "" : "disabled"}>开始悟道</button></div>`}`;
  }
  return `<div class="card wd-card"><h3>${DATA.caveName("wudao")}</h3><p class="desc">${_WR.DESC}</p>
    <div class="ys-stage wd-stage${fx}"><div class="ys-aura"></div><img class="ys-hero" src="${this.heroImg("wd")}?v=${DATA.IMG_V}" alt="" onclick="G.openWdInfo()"></div>
    <div class="wd-daos">${_WR.daos.map(daoBtn).join("")}</div></div>
    <div class="card"><h3>${cur.name}</h3>${body}</div>`;
};
