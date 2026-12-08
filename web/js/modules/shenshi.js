/* =====================================================================
 * 模块：神识（数值在 config/shenshi.js）
 * ---------------------------------------------------------------------
 * 修炼页「神识」按钮进入：上面养神（人物动画、神识强度、养神丹、养神按钮），下面灵识点。
 * 神识强度 ssPow：每养神一次 +1，每天可元婴出窍次数 = 神识强度（sect.js cqMaxRuns）。
 * 总灵识点 = lsMax（初始 + 灵石买 + 碎片换）+ 神魂之道 + 出身 + 《灵台开识篇》+ 炼神诀；剩余 = 总 − 已学功法 / 秘法占用的（实时算，遗忘后归还）。
 * 功法页「遗忘」：删除 CFG.shenshi.TYPES 类（攻击、防御、修炼速度、肉身修炼速度）的功法。
 * 识海空间（点人物图片）：神识功法（CFG.shenshi.GONGFA），s.ssGf。
 * 存档：lsMax 灵识点，ssPow 神识强度，ssGf 神识功法层数，lsStoneBought / lsFragBought 灵石买 / 碎片换的点数
 * ===================================================================== */
G.module({
  id: "shenshi",
  defaults: () => ({ lsMax: CFG.shenshi.INIT, ssPow: 0, ssGf: {}, lsFragBought: 0 }),

  api: {
    // 养神：消耗养神丹，神识强度 +1
    ysNeed() { const Y = CFG.shenshi.YANGSHEN || {}, p = Math.max(0, (this.s.ssPow || 0) - (this.ssGfSum ? this.ssGfSum("pow") : 0) - (this.s.oriSs && this.oriSum ? this.oriSum("ssPow") : 0)); if (Y.STEPS) { let n = Y.BASE || 1; Y.STEPS.forEach(([from, every], i) => { const to = (Y.STEPS[i + 1] || [Infinity])[0]; if (p > from) n += (Y.ADD || 1) * Math.floor((Math.min(p, to) - from) / every); }); return n; }   // 分段：每段从 from 次起每 every 次 +ADD
      return Math.floor((Y.BASE || 1) + (Y.ADD || 0) * Math.floor(p / (Y.EVERY || 10))); },   // 《凝神观想诀》、出身加的神识强度不让养神丹变贵（用户定）
    yangshen() {
      const s = this.s, need = this.ysNeed();
      if (this.smCount("yd") < need) return this.log(`${DATA.smName("yd")}不足，需要 ${need} 枚。`, "sys");
      this.takeSm("yd", need); s.ssPow = (s.ssPow || 0) + 1;
      this._ysFx = Date.now();
      this.log(`养神成功，神识强度提升至 ${s.ssPow}${s.cqLearn ? `，每天可元婴出窍 ${s.ssPow} 次` : ""}。`, "good"); this.dirty(); this.after();
    },
    lsCap() { const C = CFG.shenshi; return +C.BUY_MAX > 0 ? Math.max(C.INIT || 0, +C.BUY_MAX) : Infinity; },   // 灵识点上限；BUY_MAX 0 / 不写 = 不限
    // 这本功法 / 秘法占用多少神识（不占用 = 0）
    ssCost(id) {
      const C = CFG.shenshi, g = DATA.skillLite(id); if (!g || !g.star) return 0;
      if ((this.s.oriFreeGf || []).includes(id)) return 0;   // 出身送的不占灵识点（古修洞府、坠崖奇遇）
      if (g.src === "yl") return 0;   // 游历功法不占灵识点；隐世宗门功法（ys）的功诀/心法/秘诀/炼体秘诀按 TYPES 占用
      if (g.src === "cc" || (g.sect && ["wdroom", "tower", "cc"].includes(g.sect.src))) return 0;   // 试炼塔、悟道室、游历、宗门传承功法都不占（用户定 2026-12-08）
      if (g.sect && g.sect.src === "wdroom") return 0;   // 悟道室功法（战斗之道、修炼之道的秘诀/炼体秘诀）都不占灵识点
      const ok = g.kind === "mf" ? C.MIFA : g.kind === "gf" && (C.TYPES || []).includes(DATA.gfTypeKey(g.type.id));
      return ok ? ((C.STAR || [])[g.star - 1] || 0) : 0;
    },
    ssForgettable(id) { const g = DATA.skillLite(id); return !!g && !(this.s.oriFreeGf || []).includes(id) && g.kind === "gf" && g.src !== "yl" && g.src !== "ys" && g.src !== "cc" && !(g.sect && ["wdroom", "tower", "cc"].includes(g.sect.src)) && (CFG.shenshi.TYPES || []).includes(DATA.gfTypeKey(g.type.id)); },
    lsUsed() {
      const s = this.s; let n = 0;
      for (const id in s.gongfa) n += this.ssCost(id);
      if (s.gfLearn && s.gfLearn.id && !s.gongfa[s.gfLearn.id]) n += this.ssCost(s.gfLearn.id);   // 正在学习的也算
      for (const x of (s.lq && s.lq.gf) || []) if (x.id && !s.gongfa[x.id]) n += this.ssCost(x.id);   // 排队的也算
      return n;
    },
    lsTotal() { return (this.s.lsMax || 0) + ((this.s.wd || {}).ls || 0) + (this.oriSum ? this.oriSum("ls") : 0) + this.ssGfSum("ls") + (this.lsjSum ? this.lsjSum("ls") : 0); },   // 总灵识点 = lsMax + 神魂之道 + 出身「残魂附体」 + 神识功法《灵台开识篇》 + 炼神诀每层
    lsLeft() { return this.lsTotal() - this.lsUsed(); },
    lsStoneCount() { const s = this.s; return Math.max(+s.lsStoneBought || 0, (s.lsMax || 0) - (CFG.shenshi.INIT || 0) - (s.lsFragBought || 0)); },   // 用灵石买过的点数：lsMax 只有灵石买、碎片换会加，老存档没有 lsStoneBought 时按 lsMax − INIT − 碎片换的折算（所以 defaults 不能补 lsStoneBought: 0，否则阶段被重置）
    lsBoughtAll() { return this.lsStoneCount() + (+this.s.lsFragBought || 0); },   // 灵石买 + 碎片换的总点数（两种共用阶段）
    // 第 i 个用灵石买的点要多少灵石（i 从 1 开始）
    lsPrice(i) {   // BUY = [每阶段点数, 每阶段递增灵石]：第 n 阶段每点 n × 递增（兼容旧的 [[从, 到, 灵石], …] 写法）
      const C = CFG.shenshi, B = C.BUY || [], init = C.INIT || 0;
      if (Array.isArray(B[0])) { const k = init + i; for (const [a, b, p] of B) if (k >= a && k <= b) return p; return null; }
      const n = +B[0] || 0, add = +B[1] || 0; if (!n || i < 1) return null;
      return (Math.floor((i - 1) / n) + 1) * add;
    },
    lsBuyCost(n) {
      const bought = this.lsBoughtAll(); let c = 0;   // 阶段灵石买、碎片换共用（用户定）
      for (let i = 1; i <= n; i++) { const p = this.lsPrice(bought + i); if (p === null) return null; c += p; }
      return c;
    },
    buyLingshi(n) {
      // 必须取整：n=0.5 时 lsBuyCost(0.5)=0（循环一次都不跑），却会 lsMax += 0.5，白嫖灵识。
      const s = this.s; n = Math.min(9999, Math.floor(+n), this.lsCap() - s.lsMax);
      if (!Number.isFinite(n)) return this.log("数量无效。", "sys");
      if (n <= 0) return this.log("灵识点已达上限。", "sys");
      const c = this.lsBuyCost(n);
      if (c === null) return this.log("灵识点已达上限。", "sys");
      if (s.stone < c) return this.log(`灵石不足，需要 ${U.fmt(c)} 灵石。`, "sys");
      const bought = this.lsStoneCount(); s.stone -= c; s.lsMax += n; s.lsStoneBought = bought + n;   // 先取数再加 lsMax，老存档的折算（lsMax − INIT）才不会多算 1
      this.log(`消耗灵石 ${U.fmt(c)}，灵识点 +${n}（共 ${this.lsTotal()}）。`, "good"); this.dirty(); this.after();
    },
    // 第 i 个用碎片换的点（i 从 1 开始）：阶段按灵石买 + 碎片换的总点数算（两种共用）
    lsFragPrice(i) {
      const C = CFG.shenshi, B = C.BUY_FRAG || [];
      const n = +B[0] || 0, add = +B[1] || 0; if (!n || i < 1) return null;
      return (Math.floor((i - 1) / n) + 1) * add;
    },
    lsFragBuyCost(n) {
      const bought = this.lsBoughtAll(); let c = 0;   // 阶段灵石买、碎片换共用（用户定）
      for (let i = 1; i <= n; i++) { const p = this.lsFragPrice(bought + i); if (p === null) return null; c += p; }
      return c;
    },
    buyLsFrag(n) {
      const s = this.s; n = Math.min(9999, Math.floor(+n), this.lsCap() - s.lsMax);
      if (!Number.isFinite(n)) return this.log("数量无效。", "sys");
      if (n <= 0) return this.log("灵识点已达上限。", "sys");
      const c = this.lsFragBuyCost(n);
      if (c === null) return this.log("灵识点已达上限。", "sys");
      if (this.smCount("lsfrag") < c) return this.log(`灵识碎片不足，需要 ${U.fmt(c)}。`, "sys");
      this.takeSm("lsfrag", c); s.lsMax += n; s.lsFragBought = (s.lsFragBought || 0) + n;
      this.log(`消耗灵识碎片 ${U.fmt(c)}，灵识点 +${n}（共 ${this.lsTotal()}）。`, "good"); this.dirty(); this.after();
    },
    // 学习前检查：神识不够就提示，返回 false
    lsCheck(id) {
      if (DATA.isTest()) return true;   // 测试模式不占灵识
      const need = this.ssCost(id), left = this.lsLeft();
      if (need > 0 && left < need) { this.log(`灵识点不足（需要 ${need}，剩余 ${Math.max(0, left)}），可在「修炼 → 神识」用灵石购买或用灵识碎片兑换，或在功法页遗忘功法。`, "bad"); return false; }
      return true;
    },
    // 遗忘：删除功法（层数、属性一起删），从修炼队列里去掉，神识归还
    forgetGongfa(id) {
      const s = this.s, g = DATA.skillInfo(id, s.gongfa[id]);
      if (!g || !s.gongfa[id] || !this.ssForgettable(id)) return;
      if (!confirm(`遗忘《${g.name}》？\n第 ${g.lv} 层和加的${g.label}全部删除，归还灵识点 ${this.ssCost(id)}。`)) return;
      delete s.gongfa[id];
      s.gfQueue = s.gfQueue.filter(x => x !== id);
      if (s.gfStudy && s.gfStudy.id === id) { s.gfStudy = null; this.nextStudy(); }
      this.log(`遗忘了《${g.name}》，归还灵识点 ${this.ssCost(id)}。`, "sys");
      this.dirty(); this.after();
    },
    // ===== 神识功法（config/shenshi.js GONGFA）：s.ssGf = { id: 层数 } =====
    ssGfDef(id) { return (CFG.shenshi.GONGFA || []).find(g => g.id === id); },
    ssGfLv(id) { const v = ((this.s.ssGf || {})[id]) | 0, g = this.ssGfDef(id); return Math.max(0, g ? Math.min(v, g.MAX || 0) : v); },   // 配置把 MAX 改小时按新上限算
    // 修到 lv 层的合计效果：STEPS 每段 [层数, 每层值]，超出部分按最后一段
    //   写了 FIRST / TOTAL（不写 STEPS）：第 1 层 FIRST，每层平均递增，MAX 层合计 TOTAL；合计按层取整
    ssGfVal(g, lv) { if (!g.STEPS && g.FIRST !== undefined && g.TOTAL !== undefined) { const M = g.MAX || 1, a = +g.FIRST || 0, d = M > 1 ? 2 * ((+g.TOTAL || 0) - M * a) / (M * (M - 1)) : 0, k = Math.max(0, Math.min(lv, M)); return Math.round(k * a + d * k * (k - 1) / 2); }
      const S = g.STEPS || [[g.MAX || 0, g.PER || 0]]; let n = 0, left = lv;
      for (let i = 0; i < S.length && left > 0; i++) { const k = i === S.length - 1 ? left : Math.min(left, S[i][0] || 0); n += k * (S[i][1] || 0); left -= k; } return n; },
    ssGfSum(key) { let n = 0; for (const g of CFG.shenshi.GONGFA || []) { if (g.key === key) n += this.ssGfVal(g, this.ssGfLv(g.id)); if (g.key2 === key) n += (+g.PER2 || 0) * this.ssGfLv(g.id); } return n; },   // 某种效果合计
    // 《敛息归元诀》：每 10 秒合计只减一次（用户定）——功法修炼（含秘法、法术）先用，剩下的给修为修炼，再剩下给肉身修炼
    //   返回 { gf, exp, body } 各自分到的减少量（点 / 10 秒）；每项最多减到 0，不会多减
    lxShare() {
      const s = this.s, out = { gf: 0, exp: 0, body: 0 }; let left = this.ssGfSum("ling");
      if (left <= 0) return out;
      const st = s.gfStudy;
      if (st && st.done < st.total && !st.stalled) { const R = this.gfRoomNow ? this.gfRoomNow(DATA.skillInfo(st.id, s.gongfa[st.id] || 1)) : null; out.gf = Math.min(left, Math.max(0, (st.per || 0) * (R ? R.mul : 1) * DATA.STUDY_SETTLE())); left -= out.gf; }   // 停滞时功法基本不耗灵气，减免不给它、往下传给修为 / 肉身
      const blk = this.exBlocksCult ? this.exBlocksCult() : false;
      if (left > 0 && s.auto && this.hasMijue && this.hasMijue() && !blk) { out.exp = Math.min(left, Math.max(0, this.speed().total - this.wdRedRaw("exp"))); left -= out.exp; }
      if (left > 0 && s.bodyAuto && this.hasTijue && this.hasTijue() && !blk && !this.bodyMax()) out.body = Math.min(left, Math.max(0, this.bodySpeed().total * Math.max(0.0001, CFG.body.LING_RATE || 1) - this.wdRedRaw("body")));
      return out;
    },
    // 功法修炼每 5 秒单位灵气（减少量按每 10 秒的数字，单位是一半）；alone=true：列表里单独估算（整份减少量都给它）
    ssGfPer(per, alone, noZq) { return Math.max(0, per - (alone ? this.ssGfSum("ling") : this.lxShare().gf) / DATA.STUDY_SETTLE()) * (!noZq && this.zqLingK ? this.zqLingK() : 1); },   // noZq：灵脉灵气不吃阵旗；阵旗减消耗最后乘
    // 第 k 层的消耗（没写 = 不要）：stone 灵石，sm 专用材料 [[键, 数量]]（养神丹 yd、元魂果 yhg、凝魂芝 nhz）
    ssGfCost(k, g) {
      const mk = (st, yd, yhg, nhz) => ({ stone: Math.max(0, st || 0), sm: [["yd", yd], ["yhg", yhg], ["nhz", nhz]].filter(x => x[1] > 0) });
      if (g && Array.isArray(g.COSTS)) { const r = g.COSTS[k - 1]; return r ? mk(r[0], r[1], r[2], r[3]) : mk(0); }   // 按阶段的消耗表
      const T = CFG.shenshi.GF_COST || [];
      if (T.length) { for (const [a, b, st, yd, yhg, nhz] of T) if (k >= a && k <= b) return mk(st, yd, yhg, nhz); return mk(0); }
      const C = CFG.shenshi.COST || {}, f = (b, d) => (b || 0) + (d || 0) * (k - 1), h = f(C.HERB, C.HERB_ADD);
      return mk(f(C.STONE, C.STONE_ADD), f(C.YD, C.YD_ADD), h, h);
    },
    // 神识功法药材掉落（CFG.shenshi.HERB_DROP）：普通地图探索结算时几率 1 颗，秘境结算时必掉若干；直接进 loot，不乘收益倍率
    rollSsHerb(x) {
      const H = CFG.shenshi.HERB_DROP, L = x.loot; if (!H || !(H.ITEMS || []).length || x.once || x.mk) return;
      let n = 0;
      if (x.mj === undefined) { if (DATA.mapReq(x.map) >= (H.REALM ?? 3) && Math.random() * 100 < (H.MAP_PCT || 0)) n = 1; }
      else { const d = this.mjDef(x.mj); if (d && (d.realm || 0) >= (H.REALM ?? 3)) n = U.rand((H.MJ || [0, 0])[0], (H.MJ || [0, 0])[1]); }
      if (n <= 0) return;
      L.sm = L.sm || {}; for (let i = 0; i < n; i++) { const k = U.pick(H.ITEMS); L.sm[k] = (L.sm[k] || 0) + 1; }
    },
    ssGfEff(g, lv) { const v = this.ssGfVal(g, lv), r = x => +(+x).toFixed(2);
      if (g.key === "spDmg" || g.key === "fbDmg") { const w = g.key === "spDmg" ? "法术" : "法宝"; return `${w}伤害 +${r(v)}%，释放${w}法力消耗 −${r((+g.PER2 || 0) * lv)}%`; }
      return g.key === "pow" ? `神识强度 +${v}` : g.key === "cq" ? `元婴出窍收益 +${v}%` : g.key === "ls" ? `灵识点 +${v}` : g.key === "ling" ? `灵气消耗每 10 秒 −${U.fmt(v)}` : g.key === "gf" ? `修炼时间 −${v}%` : g.key === "gfEff" ? `功法效果 +${r(v)}%` : `法术修炼时间 −${v}%`; },
    ssGfUp(id) {
      const s = this.s, g = this.ssGfDef(String(id)); if (!g) return;
      const lv = this.ssGfLv(g.id); if (lv >= g.MAX) return this.log(`《${g.name}》已修炼圆满。`, "sys");
      if ((s.ssPow || 0) < (g.UNLOCK || 0) && !DATA.isTest()) return this.log(`神识强度达到 ${g.UNLOCK} 才能修炼《${g.name}》。`, "sys");
      const c = DATA.isTest() ? { stone: 0, sm: [] } : this.ssGfCost(lv + 1, g);
      if (s.stone < c.stone) return this.log(`灵石不足，需要 ${U.fmt(c.stone)}。`, "sys");
      for (const [k, n] of c.sm) if (this.smCount(k) < n) return this.log(`${DATA.smName(k)}不足，需要 ${n}。`, "sys");
      s.stone -= c.stone; for (const [k, n] of c.sm) this.takeSm(k, n);
      s.ssGf = s.ssGf || {}; s.ssGf[g.id] = lv + 1;
      const add = this.ssGfVal(g, lv + 1) - this.ssGfVal(g, lv);
      if (g.key === "pow") s.ssPow = (s.ssPow || 0) + add;   // 神识强度直接加进 ssPow（和悟道室神魂之道一样）
      this._ysFx = Date.now();
      this.log(`《${g.name}》修炼至第 ${lv + 1} ${g.UNIT || "层"}，神识功法效果累计 ${this.ssGfEff(g, lv + 1)}。`, "gold"); this.dirty(); this.after();
    },
    openSsGf(id) {
      const g = this.ssGfDef(id); if (!g) return;
      const s = this.s, lv = this.ssGfLv(g.id), full = lv >= g.MAX, c = this.ssGfCost(lv + 1, g), lock = (s.ssPow || 0) < (g.UNLOCK || 0) && !DATA.isTest();
      // 消耗：和养神丹一样的图标格（图 + 拥有/需要），灵石也一格
      const cell = (img, have, need, nm) => `<div class="ys-need" title="${nm}"><img src="${img}" alt="${nm}"><b class="${have >= need ? "" : "q5"}">${U.fmt(have)}/${U.fmt(need)}</b></div>`;
      const cost = [c.stone ? cell(DATA.iconImg("stone"), s.stone, c.stone, "灵石") : "", ...c.sm.map(([k, n]) => cell(DATA.smIcon(k), this.smCount(k), n, DATA.smName(k)))].join("");
      const ok = !full && !lock && s.stone >= c.stone && c.sm.every(([k, n]) => this.smCount(k) >= n);
      this.modal(`<h2>《${g.name}》</h2><p class="desc">${g.desc}</p>
        <div class="stats"><div><span>${g.UNIT || "层数"}</span>${lv} / ${g.MAX}</div><div><span>当前效果</span>${lv ? this.ssGfEff(g, lv) : "无"}</div></div>
        ${full ? `<p class="desc">已修炼圆满。</p>` : `<div class="row small"><span>下一${g.UNIT || "层"}</span><span>${this.ssGfEff(g, lv + 1)}</span></div>
        ${cost ? `<div class="ssgf-cost">${cost}</div>` : ""}${lock ? `<p class="desc q5">神识强度达到 ${g.UNLOCK} 才能修炼。</p>` : ""}`}
        <div class="btns">${full ? "" : `<button class="primary" onclick="G.ssGfUp('${g.id}')" ${ok ? "" : "disabled"}>修炼</button>`}<button onclick="G.ssGfClose()">关闭</button></div>`);
    },
    openShenshi(on) { this.cultView = on ? "shenshi" : ""; this.render(); },
    // 识海空间：神识页点人物图片弹出圆形星空，只显示每本神识功法的书（不显示字），点书看信息、修炼（用户定）
    openSsSea() {
      const L = CFG.shenshi.GONGFA || [], n = L.length || 1;
      const books = L.map((g, i) => { const a = -Math.PI / 2 + i * 2 * Math.PI / n, x = 50 + 34 * Math.cos(a), y = 50 + 34 * Math.sin(a);
        return `<button class="ss-book" style="left:${x.toFixed(1)}%;top:${y.toFixed(1)}%;animation-delay:${(i * 0.5).toFixed(1)}s" onclick="G._ssSeaRet=1;G.openSsGf('${g.id}')" aria-label="${g.name}">${g.ICON ? `<img src="${DATA.iconImg(g.ICON)}" alt="">` : "<i></i>"}</button>`; }).join("");
      this._ssSeaRet = 0;
      this.modal(`<div class="ss-sea" onclick="if(event.target===this)G.closeModal()"><div class="ss-sea-c">${books}</div></div>`, "ss-sea-box");
    },
    ssGfClose() { if (this._ssSeaRet) this.openSsSea(); else this.closeModal(); },
  },
});

/* 修炼 · 神识页面（cultivate.js 调用）：养神（人物动画 + 神识强度 + 养神丹 + 养神按钮）在上，点人物进识海空间；灵识点在下 */
G.shenshiView = function () {
  const s = this.s, cap = this.lsCap(), used = this.lsUsed(), left = this.lsTotal() - used, room = cap - s.lsMax;
  const need = this.ysNeed(), have = this.smCount("yd"), fx = this._ysFx && Date.now() - this._ysFx < 1500 ? " fx" : "";
  const btn = n => { n = Math.min(n, room); const c = n > 0 ? this.lsBuyCost(n) : null;
    return `<button ${c === null || s.stone < c ? "disabled" : ""} onclick="G.buyLingshi(${n})">增加 ${n > 0 ? n : ""} 点${c !== null ? `<small>消耗${U.fmt(c)}灵石</small>` : ""}</button>`; };
  const fbtn = n => { n = Math.min(n, room); const c = n > 0 ? this.lsFragBuyCost(n) : null;
    return `<button ${c === null || this.smCount("lsfrag") < c ? "disabled" : ""} onclick="G.buyLsFrag(${n})">增加 ${n > 0 ? n : ""} 点${c !== null ? `<small>消耗${U.fmt(c)}灵识碎片</small>` : ""}</button>`; };
  const wisps = [8, 22, 36, 64, 78, 90, 15, 85].map((x, i) => `<i style="left:${x}%;animation-delay:${(i * 0.9).toFixed(1)}s"></i>`).join("");
  return `<div class="card ys-card">
    <div class="ys-stage${fx}"><div class="ys-pow"><span>神识强度</span><b>${U.fmt(s.ssPow || 0)}</b></div>
      <div class="ys-wisps">${wisps}</div><div class="ys-aura"></div>
      <div class="ys-hbox" onclick="G.openSsSea()" style="cursor:pointer"><img class="ys-hero" src="${this.heroImg("ys")}?v=${DATA.IMG_V}" alt="识海空间"></div></div>
    <div class="ys-need"><img src="${DATA.smIcon("yd")}" alt=""><b class="${have >= need ? "" : "q5"}">${U.fmt(have)}/${U.fmt(need)}</b></div>
    <div class="btns"><button class="primary" onclick="G.yangshen()" ${have >= need ? "" : "disabled"}>养神</button></div></div>
  <div class="card ls-card"><h3>灵识点</h3>
    <div class="stats"><div><span>剩余灵识点</span>${left < 0 ? `<b class="q5">${left}</b>` : left}</div><div><span>总灵识点</span>${this.lsTotal()}</div></div>
    <p class="desc" style="margin-top:6px">学会攻击、防御、修炼速度、肉身修炼速度类功法和宗门秘法会占用灵识点（1 星 1 点 … 10 星 10 点），灵识点不够不能学习；功法页「遗忘」可归还。已占用 ${used}。</p>
    <div class="btns">${room > 0 ? btn(1) + fbtn(1) : `<button disabled>灵识点已达上限</button>`}</div>
    ${room > 0 ? `<div class="btns">${btn(10) + fbtn(10)}</div>` : ""}
    <div class="btns"><button onclick="G.openShenshi(false)">返回修炼</button></div></div>`;
};

/* 功法页 · 遗忘（gongfa.js 调用） */
G.forgetView = function () {
  // 先用轻量数据（类别、星级、层数）分类排序，只给画出来的那几行算完整信息（上万本功法时很慢）
  const s = this.s, list = Object.keys(s.gongfa).filter(id => this.ssForgettable(id)).map(id => { const g = DATA.skillLite(id); return g ? { id, lv: s.gongfa[id], star: g.star, type: g.type } : null; }).filter(Boolean);
  const line = g => `<div class="line"><div>${DATA.skillIco(g)}《${g.name}》${g.star ? `<span class="tag">${g.star}星</span>` : ""}<span class="tag gf-lv">第${g.lv}层</span>
      <small>${g.label} +${this.gfValue(g, g.value)} · 占用灵识点 ${this.ssCost(g.id)}</small></div><button class="sm" onclick="G.forgetGongfa('${g.id}')">遗忘</button></div>`;
  // 和功法页一样按类别分卡片显示
  const cards = DATA.gongfaTypes.filter(t => !t.base).map(t => {
    const items = list.filter(g => (g.type.base || g.type.id) === t.id).sort((a, b) => b.star - a.star || b.lv - a.lv);
    const key = "fg_" + t.id, n = this.gfLim(key);   // 很多时只画前一部分，点「再显示」往下加（同功法页）
    return items.length ? `<div class="card"><h3>${t.name}<small>${t.label}</small></h3>${items.slice(0, n).map(x => DATA.skillInfo(x.id, x.lv)).filter(Boolean).map(line).join("")}${this.gfMoreBtn(key, items.length - n)}</div>` : "";
  }).join("");
  return `<div class="card"><h3>遗忘<small>剩余灵识点 ${this.lsLeft()} / ${this.lsTotal()}</small></h3>
    <p class="desc">攻击、防御、修炼速度、肉身修炼速度类功法可以遗忘。遗忘后功法删除，层数和加的属性一起删除，占用的灵识点归还。</p>
    ${list.length ? "" : `<p class="desc">没有可以遗忘的功法。</p>`}</div>${cards}`;
};
