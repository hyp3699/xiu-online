/* =====================================================================
 * 模块：洞府 · 道童居（数值在 config/servant.js）
 * 存档：
 *   servants   [{ uid, q 资质（0 天 1 地 2 玄 3 黄；旧存档是 star 1~10）, el 五行, name, lv 等级, job 差事 id 或 null, lkA 驻守的灵矿, av 头像, paid 俸禄发到哪天(北京日期) }]
 *   svPick     选拔中 { end, n 次数 } | 选拔完成待处理 { list: [{ q, el, av, name }] }（旧存档是单个结果）| null
 *   svAuto     自动发放俸禄
 *   svPity     连续未出天品的选拔次数（天品几率保底）
 *   servants[].st    外出探索三项 [力量, 速度, 体力]
 *   servants[].ts    外出探索 { a 地图, r 区域, t 上次探索结算时间, day 北京日期, n 今天已探索次数, got { 名字: 累计个数 } }（job === "ts" 时）
 *   servants[].fire  准备遣散开始时间（天品道童遣散等 FIRE_DAYS 天才生效，期间可撤销）
 * ===================================================================== */
G.module({
  id: "servant",
  defaults: () => ({ servants: [], svPick: null, svAuto: false, svPity: 0 }),
  tick() {
    const s = this.s, C = CFG.servant, p = s.svPick;
    this.svDedupe();   // 重名的道童改名（道童很少，每次 tick 查一遍）
    if (p && p.end && this.now() >= p.end) {
      const list = [];   // 连续选拔 n 次（用户定）：到点一起出结果，保底几率逐个累计
      for (let i = 0; i < Math.max(1, p.n || 1); i++) {
        const av = Math.floor(Math.random() * C.AVATARS);
        const q = U.weighted(this.svPickW());   // 权重全 0 / 为空时 weighted 返 -1，按最低资质黄品（3）算，不静默取天品（0）
        s.svPity = q === 0 ? 0 : (s.svPity || 0) + 1;   // 出天品后几率降回初始
        list.push({ q: q < 0 ? 3 : q, el: U.pick(Object.keys(C.EL)), av, name: this.svRandName(av, list) });
      }
      s.svPick = { list };
      this.log(`道童选拔结束：选出${list.map(d => this.svName(d)).join("、")}。`, "good"); this.dirty();
    }
    s.servants.forEach(d => { if (d.job === "ts") this.svTsTick(d); });   // 外出探索：每 10 秒 tick 一次，一次最多结算一次探索（最快 600 秒一次）
    { const fired = s.servants.filter(d => d.fire && this.now() >= this.svFireAt(d));   // 准备遣散到期：正式遣散
      if (fired.length) { if (fired.some(d => d.job === "lk") && this.lkSettle) this.lkSettle(true); s.servants = s.servants.filter(d => !fired.includes(d)); fired.forEach(d => this.log(`${this.svName(d)}已正式遣散。`, "sys")); this.dirty(); } }
    const gone = s.servants.filter(d => this.svOwed(d) > C.SALARY.LEAVE_DAYS);
    if (gone.length) { if (gone.some(d => d.job === "lk") && this.lkSettle) this.lkSettle(true);   /* 管灵矿的道童走之前先结算，已产出的不丢 */ s.servants = s.servants.filter(d => !gone.includes(d)); gone.forEach(d => this.log(`${this.svName(d)}连续多日未领俸禄，离开了洞府。`, "bad")); this.dirty(); }
  },
  api: {
    // 选拔几率：未出天品的次数 n，天品 +n×PITY_STEP%、黄品 −同样（黄品最低 0）
    svPickW() { const C = CFG.servant, w = (C.QUAL_W || [3, 12, 25, 60]).slice(), d = Math.min(w[3], (this.s.svPity || 0) * (C.PITY_STEP ?? 1)); w[0] += d; w[3] -= d; return w; },
    svName(d) { return d.name || `${CFG.servant.EL[d.el] || d.el}·${this.svQName(d)}道童`; },
    // 资质 0 天 1 地 2 玄 3 黄（旧存档 1~10 星：9~10 天、7~8 地、4~6 玄、1~3 黄）
    svQ(d) { return d.q !== undefined ? d.q : d.star >= 9 ? 0 : d.star >= 7 ? 1 : d.star >= 4 ? 2 : 3; },
    svQName(d) { return (CFG.servant.QUAL || ["天品", "地品", "玄品", "黄品"])[this.svQ(d)]; },
    svQMul(d) { return ((CFG.servant.QUAL_COST || [100, 130, 160, 200])[this.svQ(d)] ?? 100) / 100; },
    // 道童名字不重复（2026-12-04 用户定）：避开已有道童、待选道童、本次已选出的名字；全被占了才加序号
    svUsedNames(extra) { const s = this.s, u = new Set(); for (const d of [...(s.servants || []), ...this.svPickList(s.svPick), ...(extra || [])]) if (d && d.name) u.add(d.name); return u; },
    svRandName(av, extra, used) {
      const C = CFG.servant, S = C.SURNAME || [], N = ((C.AV_FEMALE || []).includes(av) ? C.NAME_F : C.NAME_M) || [], u = used || this.svUsedNames(extra);
      for (let i = 0; i < 300; i++) { const nm = (U.pick(S) || "") + (U.pick(N) || ""); if (nm && !u.has(nm)) return nm; }   // pick 空数组返 undefined 时不拼出“undefined”
      const all = []; for (const a of S) for (const b of N) if (!u.has(a + b)) all.push(a + b);
      if (all.length) return U.pick(all);
      const b0 = (U.pick(S) || "") + (U.pick(N) || ""); for (let k = 2; ; k++) if (!u.has(b0 + k)) return b0 + k; },
    // 旧存档里重名的道童：后面的改个新名字
    svDedupe() { const u = new Set(); for (const d of this.s.servants || []) { if (d.name && u.has(d.name)) d.name = this.svRandName(d.av || 0, null, new Set([...u, ...this.svUsedNames()])); if (d.name) u.add(d.name); } },
    svImg(d) { return `img/sv${(d.av || 0) % CFG.servant.AVATARS}.png?v=2`; },
    // 1 级 a、满级 b，中间每级 × 同一个倍率
    svGeo(a, b, lv) { const M = CFG.servant.MAX_LV; return M <= 1 ? b : a * Math.pow(b / a, (Math.min(lv, M) - 1) / (M - 1)); },
    // 升级：灵石 UP_FIRST → UP_LAST、同五行灵元 LY_FIRST → LY_LAST，每次 × 同一倍率（config/servant.js）
    svUpLingye(d) { return Math.ceil(this.svUpCost(d) * (+CFG.servant.UP_LINGYE_PCT || 0) / 100); },
    svUpCost(d) { const C = CFG.servant; return Math.round(DATA.geoStep(C.UP_FIRST ?? 100, C.UP_LAST ?? 50000, d.lv - 1, C.MAX_LV - 1) * this.svQMul(d)); },
    svUpLy(d) { const C = CFG.servant; return Math.round(DATA.geoStep(C.LY_FIRST ?? 1, C.LY_LAST ?? 1000, d.lv - 1, C.MAX_LV - 1) * this.svQMul(d)); },
    svLyFt(d) { return DATA.elIdx(d.el); },
    // 阵法辅助的固定聚灵（不吃 % 加成）：所有派去的道童相加
    svFlat(d) { const J = CFG.servant.JOB.zhen || {}; return Math.round(this.svGeo(J.FLAT_LV1 ?? 30, J.FLAT_MAX ?? 240000, d.lv)); },
    servantFlat() { return (this.s.servants || []).filter(d => d.job === "zhen").reduce((t, d) => t + this.svFlat(d), 0); },
    svSalary(d) { const S = CFG.servant.SALARY; return Math.round(this.svGeo(S.LV1, S.MAX, d.lv)); },   // 只看等级，不看资质
    svOwed(d) { return 0; },   // 2026-12-29 用户定：取消道童俸禄（不再欠俸、不会因欠俸离开）
    // 某差事的效果 %（所有派去的道童相加）
    // 效果曲线：x = (等级−1)/(满级−1)，占比 = x^p；p 让第 50 级正好占 halfPct %（差事可传自己的，默认全局 HALF_PCT）
    svCurve(lv, halfPct) {
      const C = CFG.servant, M = C.MAX_LV; if (M <= 1) return 1;
      const h = Math.min(99, Math.max(1, halfPct ?? C.HALF_PCT ?? 50)) / 100, xh = (Math.min(50, M) - 1) / (M - 1);
      const p = xh > 0 && xh < 1 ? Math.log(h) / Math.log(xh) : 1;
      return Math.pow((Math.min(lv, M) - 1) / (M - 1), p);
    },
    svEff(d, job, f = "") {   // f = "YIELD_"：灵田种植的产量
      const C = CFG.servant, J = C.JOB[job]; if (!J || J[f + "MAX"] === undefined) return 0;
      const a = J[f + "LV1"] || 0;
      return Math.round((a + (J[f + "MAX"] - a) * this.svCurve(d.lv, J.HALF_PCT)) * 100) / 100;   // 每级都提升（保留 2 位小数）
    },
    svEffTxt(job, v, flat, y) { if (job === "lk") { const F = (DATA.worldMapIdx || {}).fan || []; return `管理 ${F.reduce((t, a) => t + this.lkSvIdxs(a).length, 0)} 位道童 · ${F.filter(a => this.lkOutA(a) > 0).length} / ${F.length} 座灵矿产出`; } if (job === "ling") return `种植速度 +${U.num(v)}%，产量 +${U.num(y || 0)}%`; return job === "zhen" ? `${v ? `聚灵 +${U.num(v)}%，` : ""}固定聚灵 +${U.fmt(flat || 0)}` : `${job === "cult" || job === "dan" || job === "qi" || job === "ling" ? "+" : "−"}${U.num(v)}%${(job === "dan" || job === "qi") && flat ? `，每枚 −${U.fmt(flat)} 秒` : ""}`; },
    svJobTotal(job) { if (job === "lk") return this.svEffTxt("lk"); return job === "zhen" ? `聚灵 +${U.num(this.gatherServant() + this.servantFlat())}` : this.svEffTxt(job, this.servantPct(job), job === "dan" || job === "qi" ? this.svFlatSec(job) : 0, this.servantPct(job, "YIELD_")); },   // 差事按钮：阵法辅助显示所有道童合计增加的聚灵（每 10 秒）
    svFull() { const m = +CFG.servant.MAX || 0; return m > 0 && this.s.servants.length >= m; },   // MAX 0 = 不限数量（用户定）
    // 道童固定减少炼制秒数（炼丹 dan / 炼器 qi）：按阶段累加，见 config/servant.js FLAT_SEC
    svFlatSecOf(lv, job) { const C = CFG.servant, F = ((C.JOB || {})[job] || {}).FLAT_SEC; if (!Array.isArray(F) || !F.length) return 0; const M = Math.max(1, +C.MAX_LV || 100), n = F.length; let t = 0;
      lv = Math.max(0, Math.min(M, Math.floor(+lv || 0))); for (let l = 1; l <= lv; l++) t += +F[Math.min(n - 1, Math.floor((l - 1) * n / M))] || 0; return t; },
    svFlatSec(job) { return (this.s.servants || []).filter(d => d.job === job).reduce((t, d) => t + this.svFlatSecOf(d.lv, job), 0); },
    servantPct(job, f = "") { return (this.s.servants || []).filter(d => d.job === job).reduce((t, d) => t + this.svEff(d, job, f), 0); },
    svPickList(p) { return !p || p.end ? [] : p.list || [p]; },   // 旧存档单个结果 { q, el, av, name }
    svPickMax() { const C = CFG.servant; return Math.max(1, Math.floor(C.PICK_MAX ?? 10)); },
    // 点「选拔道童」：输入次数（1 ~ PICK_MAX）
    openSvPickN() {
      const s = this.s, C = CFG.servant;
      if (s.svPick) return s.svPick.end ? undefined : this.openSvPick();
      const max = Math.min(this.svPickMax(), Math.floor(s.stone / Math.max(1, C.PICK_COST)));
      if (max < 1) return this.log("灵石不足。", "sys");
      this.qtyModal("选拔道童", `<p class="desc">每次 ${U.fmt(C.PICK_COST)} 灵石、${U.dur(C.PICK_SEC)}，连续选拔到时间一起出结果 · 当前天品 ${U.num(this.svPickW()[0])}%</p>`, max,
        n => this.svStartPick(n), { max: "最多可选拔", ok: "选拔" });
    },
    svStartPick(n) {
      const s = this.s, C = CFG.servant, p = s.svPick;
      if (p && !p.end) return this.openSvPick();
      if (p) return;
      if (this.svFull()) return this.log("道童已满。", "sys");
      n = Math.max(1, Math.min(this.svPickMax(), Math.floor(+n || 1)));
      if (s.stone < C.PICK_COST * n) return this.log("灵石不足。", "sys");
      s.stone -= C.PICK_COST * n; s.svPick = { end: this.now() + C.PICK_SEC * 1000 * n, n };
      this.log(`开始选拔道童（${n} 次）。`, "good"); this.after();
    },
    openSvPick() {
      const list = this.svPickList(this.s.svPick), full = this.svFull(); if (!list.length) return;
      this.modal(`<h2>选拔结果</h2>${list.map((p, i) => `<div class="sv-pick"><img src="${this.svImg(p)}" alt=""><div><b>${this.svName(p)}</b><br>资质 ${this.svQName(p)} · 五行 ${CFG.servant.EL[p.el]}</div></div>
        <div class="btns"><button class="primary" onclick="G.svAccept(true,${i})" ${full ? "disabled" : ""}>${full ? "道童已满" : "收下"}</button><button onclick="G.svAccept(false,${i})">遣散</button></div>`).join("")}`);
    },
    svAccept(keep, i) {
      const s = this.s, list = this.svPickList(s.svPick); i = Math.floor(+i || 0); const p = list[i]; if (!p) return;
      if (keep) {
        if (this.svFull()) return this.log("道童已满。", "sys");
        s.servants.push({ uid: "s" + Date.now().toString(36) + Math.random().toString(36).slice(2, 5), q: this.svQ(p), el: p.el, av: p.av || 0, name: p.name && !(s.servants || []).some(x => x.name === p.name) ? p.name : this.svRandName(p.av || 0), lv: 1, job: null, paid: this.bjDay() });
        this.log(`收下${this.svName(p)}。`, "good");
      }
      list.splice(i, 1);
      if (list.length) { s.svPick = { list }; this.after(); this.openSvPick(); } else { s.svPick = null; this.closeModal(); this.after(); }
    },
    svPay(i) {
      i = this.svI(i); const s = this.s, d = s.servants[i]; if (!d) return;
      const c = this.svOwed(d) * this.svSalary(d); if (!c) return;
      if (s.stone < c) return this.log("灵石不足。", "sys");
      s.stone -= c; d.paid = this.bjDay();
      this.log(`给${this.svName(d)}发放俸禄 ${U.fmt(c)} 灵石。`, "good"); this.after(); this.openSv(i);
    },
    svAutoToggle(i) { this.s.svAuto = !this.s.svAuto; /* 不调 tickAll：否则每切一次多结算一个周期（可刷修为） */ this.after(); if (i != null) this.openSv(i); },
    svUp(i) {
      i = this.svI(i); const s = this.s, d = s.servants[i]; if (!d || d.lv >= CFG.servant.MAX_LV) return;
      const c = this.svUpCost(d), ly = this.svUpLy(d), ft = this.svLyFt(d); if (s.stone < c) return this.log("灵石不足。", "sys");
      if (this.smCount("ly", ft) < ly) return this.log(`${DATA.smName("ly", ft)}不足（要 ${U.fmt(ly)} 个）。`, "sys");
      const lq = this.svUpLingye(d); if (this.smCount("lingye") < lq) return this.log(`灵液不足（要 ${U.fmt(lq)}）。`, "sys");
      if (d.job === "lk" && this.lkSettle) this.lkSettle(true);   // 管灵矿的：等级改产量，先按旧等级结到现在
      this.takeSm("ly", ly, ft); if (lq) this.takeSm("lingye", lq); s.stone -= c; d.lv++; this.after(); d.lv >= CFG.servant.MAX_LV ? this.openSv(i) : this.openSvUp(i);
    },
    // 消耗格子（带图、有 / 要，不够标红；同灵田地块升级的 cpk-mat）
    svCell(src, have, need, name) { return `<div class="cpk-mat${have >= need ? "" : " lack"}"><img src="${src}" alt=""><b>${name}</b><span>${U.fmt(have)}/${U.fmt(need)}</span></div>`; },
    // 升级弹窗：列出灵石、灵液、灵元消耗（有 / 要），哪样不够标红（用户定 2026-12-28）
    openSvUp(i) {
      i = this.svI(i); const d = this.s.servants[i]; if (!d) return; if (d.lv >= CFG.servant.MAX_LV) return this.openSv(i);
      const c = this.svUpCost(d), lq = this.svUpLingye(d), ly = this.svUpLy(d), ft = this.svLyFt(d), s = this.s;
      const L = [[DATA.iconImg("stone"), "灵石", s.stone, c], [DATA.smIcon("lingye"), DATA.smName("lingye"), this.smCount("lingye"), lq], [DATA.smIcon("ly", ft), DATA.smName("ly", ft), this.smCount("ly", ft), ly]].filter(x => x[3] > 0);
      const ok = L.every(x => x[2] >= x[3]);
      this.modal(`<h2>${this.svName(d)} · 升级</h2><p class="zf-cost-t">升到 ${d.lv + 1} 级消耗</p><div class="cpk-mats zf-cost">${L.map(([src, n, h, q]) => this.svCell(src, h, q, n)).join("")}</div>
        <div class="btns"><button class="primary" onclick="G.svUp(${i})" ${ok ? "" : "disabled"}>升级</button><button onclick="G.openSv(${i})">返回</button></div>`);
    },
    // 道童序号：只认非负整数（"length" 之类的字符串会让 splice 删掉第 0 个、或对数字原型扣费）
    svI(i) { const k = +i; return Number.isInteger(k) && k >= 0 ? k : -1; },
    svFireDelay(d) { return (CFG.servant.FIRE_DELAY_Q || [0]).includes(this.svQ(d)) && (+CFG.servant.FIRE_DAYS || 0) > 0; },
    svFireAt(d) { return (+d.fire || 0) + (+CFG.servant.FIRE_DAYS || 0) * 86400000; },
    svFire(i) {
      i = this.svI(i); const d = this.s.servants[i]; if (!d) return;
      if (this.svFireDelay(d)) {   // 天品：准备遣散，FIRE_DAYS 天后才生效，期间照常干活，可撤销
        if (d.fire) return;
        if (!confirm(`遣散这个天品道童？要 ${CFG.servant.FIRE_DAYS} 天后才正式生效，期间可以随时撤销。`)) return;   // 浏览器里的确认框在 core/api.js CONFIRMS.svFire
        d.fire = this.now(); this.log(`${this.svName(d)}准备遣散，${CFG.servant.FIRE_DAYS} 天后生效。`, "sys"); this.after(); return this.openSv(i);
      }
      if (!confirm("遣散这个道童？")) return;
      if (d.job === "lk" && this.lkSettle) this.lkSettle(true);   // 管灵矿的：先结算
      this.s.servants.splice(i, 1); this.closeModal(); this.after();
    },
    svFireCancel(i) { i = this.svI(i); const d = this.s.servants[i]; if (!d || !d.fire) return; delete d.fire; this.log(`已撤销遣散${this.svName(d)}。`, "good"); this.after(); this.openSv(i); },
    // ===== 外出探索（2026-12-22 用户定，数值 CFG.servant.TS）=====
    svSt(d, k) { return Math.max(0, Math.min(CFG.servant.TS.MAX, Math.floor(+((d.st || [])[k]) || 0))); },   // k 0 力量 1 速度 2 体力
    svTsSec(d) { const T = CFG.servant.TS; return Math.max(1, T.BASE_SEC - this.svSt(d, 1) * T.SPD_SEC); },
    // 区域需要的力量：凡界 1~36，仙冥魔同序号 37~76，神界 77~116
    svTsReq(a, r) { const m = DATA.maps[a] || {}, w = m.w || "fan", mi = Math.max(0, (DATA.worldMapIdx[w] || []).indexOf(a)), R = DATA.regionCount, nf = (DATA.worldMapIdx.fan || []).length * R, nx = ((DATA.worldMapIdx.xian || []).length || 10) * R;
      return (w === "fan" ? 0 : w === "shen" ? nf + nx : nf) + mi * R + r + 1; },
    svTsRegName(a, r) { const m = DATA.maps[a] || {}, g = ((CFG.monster.regions || [])[a] || [])[r] || {}; return `${m.name || ""}${g.name || DATA.regionDirs[r] + "域"}`; },
    svTsTick(d) {
      const x = d.ts, now = this.now(); if (!x || !DATA.maps[x.a]) return;
      const day = this.bjDay(); if (x.day !== day) { x.day = day; x.n = 0; x.got = {}; x.t = Date.parse(day + "T00:05:00+08:00"); }   // 每天北京 0 点清空次数和已得（2026-12-23）；每天 0 点 5 分自动出发探索（2026-12-24 用户定）
      if (!(x.t > 0) || x.t > now + 86400000) x.t = now;
      const iv = this.svTsSec(d) * 1000; if (now - x.t < iv) return;
      if ((x.n || 0) >= this.svSt(d, 2) || this.svSt(d, 0) < this.svTsReq(x.a, x.r)) { x.t = now; return; }   // 今天次数用完 / 力量不够：不累积，等下一天
      x.t = x.t + iv; x.n = (x.n || 0) + 1;
      const D = this.exDrop(x.a, x.r, 1),   /* 境界加的最多数、神行、太虚采灵经等都不影响道童探索（用户定 2026-12-22） */ pool = DATA.mapPool(x.a), T = CFG.dropTotal || {}, got = x.got = x.got || {};
      const kn = r => Array.isArray(r) ? U.rand(r[0], r[1]) : (r || 0), few = L => { const a = L.slice(), n = kn(T.KINDS); if (!n || n >= a.length) return a; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a.slice(0, n); };
      for (const k of ["herb", "ore"]) { const L = few(pool[k] || []), r = D[k]; if (!L.length || !r) continue; const cnt = {};
        for (let n = U.rand(r[0], r[1]); n > 0; n--) { const nm = U.pick(L); cnt[nm] = (cnt[nm] || 0) + 1; }
        for (const nm in cnt) { const m = DATA.matByName[nm]; if (!m) continue; this.addMat(m.kind, nm, m.g, cnt[nm]); got[nm] = (got[nm] || 0) + cnt[nm]; } }
      { const RD = (CFG.drop.RUN_STONE || {}).RAND || 0, G0 = (CFG.rates || {}).MAP_GAIN || {}, gk = ((DATA.maps[x.a] || {}).w || "fan") === "fan" ? "fan" : "sijie", gm = G0[gk] === undefined ? 1 : Math.max(0, +G0[gk] || 0);
        const st = Math.floor(Math.max(0, this.zoneStone(x.a, x.r) + U.rand(-RD, RD)) * gm + Math.random());   // 灵石：同人物探索这一处的灵石（只乘地图收益倍率，不吃太虚采灵经、礼包状态等加成，2026-12-23 用户定）
        if (st > 0) { this.s.stone += st; got["灵石"] = (got["灵石"] || 0) + st; } }
      this.dirty();
    },
    svStCost(d, k, lei) { const T = CFG.servant.TS, n = this.svSt(d, k) + 1, el = DATA.elIdx(d.el);
      return { n, stone: T.STONE * n, lingye: Math.ceil(T.STONE * n * (T.LINGYE_PCT || 0) / 100), lyFt: lei ? 5 : el, ly: lei ? Math.ceil(T.LY * n * T.LEI_MUL) : T.LY * n, ljFt: el, lj: T.LJ * n }; },
    svStUp(i, k, lei) {
      i = this.svI(i); const s = this.s, d = s.servants[i], T = CFG.servant.TS; k = Math.floor(+k); if (!d || !(k >= 0 && k <= 2)) return;
      if (this.svSt(d, k) >= T.MAX) return this.log("已达上限。", "sys");
      const c = this.svStCost(d, k, +lei ? 1 : 0); if (s.stone < c.stone) return this.log("灵石不足。", "sys");
      if (this.smCount("lingye") < c.lingye) return this.log(`灵液不足（要 ${U.fmt(c.lingye)}）。`, "sys");
      if (this.smCount("ly", c.lyFt) < c.ly) return this.log(`${DATA.smName("ly", c.lyFt)}不足（要 ${U.fmt(c.ly)} 个）。`, "sys");
      if (this.smCount("lj", c.ljFt) < c.lj) return this.log(`${DATA.smName("lj", c.ljFt)}不足（要 ${U.fmt(c.lj)} 个）。`, "sys");
      this.takeSm("ly", c.ly, c.lyFt); this.takeSm("lj", c.lj, c.ljFt); if (c.lingye) this.takeSm("lingye", c.lingye); s.stone -= c.stone;
      d.st = [0, 1, 2].map(j => this.svSt(d, j)); d.st[k]++; this.after(); this.openSvSt(i, this._svStK);
    },
    openSvSt(i, only) {   // only：0 力量 / 1 速度 / 2 体力 只显示这一项（管理弹窗三个「提升」按钮，2026-12-29 用户定）；不传 = 保持上次
      const d = this.s.servants[i]; if (!d) return; const T = CFG.servant.TS, NM = ["力量", "速度", "体力"], s = this.s;
      if (only !== undefined) this._svStK = only >= 0 && only <= 2 ? Math.floor(+only) : -1; const K = this._svStK >= 0 ? this._svStK : -1;
      const tip = [v => `可探索到 ${v ? this.svTsMaxName(v) : "无"}`, v => `每次探索 ${U.dur(T.BASE_SEC - v * T.SPD_SEC)}`, v => `每天最多探索 ${v} 次`];
      const rows = NM.map((nm, k) => { if (K >= 0 && k !== K) return ""; const v = this.svSt(d, k); if (v >= T.MAX) return `<div class="line"><div>${nm} ${v} / ${T.MAX}<small> ${tip[k](v)}</small></div><button class="sm" disabled>已满</button></div>`;
        const a = this.svStCost(d, k, 0), b = this.svStCost(d, k, 1), hs = s.stone >= a.stone, hy = this.smCount("lingye") >= a.lingye, hj = this.smCount("lj", a.ljFt) >= a.lj, ha = this.smCount("ly", a.lyFt) >= a.ly, hb = this.smCount("ly", b.lyFt) >= b.ly,
          okA = hs && hy && hj && ha, okB = hs && hy && hj && hb;   // 消耗用带图格子，不够标红（用户定 2026-12-28）
        const C = (src, h, q, n) => this.svCell(src, h, q, n);
        return `<div style="padding:6px 0;border-bottom:1px dashed #2f2721"><div class="line" style="border:0;padding:0"><div>${nm} ${v} / ${T.MAX}<small> ${tip[k](v)}</small></div></div>
          <div class="cpk-mats zf-cost" style="margin:6px 0">${C(DATA.iconImg("stone"), s.stone, a.stone, "灵石")}${a.lingye ? C(DATA.smIcon("lingye"), this.smCount("lingye"), a.lingye, DATA.smName("lingye")) : ""}${C(DATA.smIcon("lj", a.ljFt), this.smCount("lj", a.ljFt), a.lj, DATA.smName("lj", a.ljFt))}${C(DATA.smIcon("ly", a.lyFt), this.smCount("ly", a.lyFt), a.ly, DATA.smName("ly", a.lyFt))}${C(DATA.smIcon("ly", 5), this.smCount("ly", 5), b.ly, "或" + DATA.smName("ly", 5))}</div>
          <div class="btns" style="margin-top:0"><button class="sm primary" onclick="G.svStUp(${i},${k},0)" ${okA ? "" : "disabled"}>升级</button><button class="sm" onclick="G.svStUp(${i},${k},1)" ${okB ? "" : "disabled"}>用雷灵元</button></div></div>`; }).join("");
      const el = DATA.elIdx(d.el);
      this.modal(`<h2>${this.svName(d)} · ${K >= 0 ? "提升" + NM[K] : "探索属性"}</h2>${rows}
        <div class="btns"><button onclick="G.openSv(${i})">返回</button><button onclick="G.closeModal()">关闭</button></div>`);
    },
    svTsList() { const o = []; for (const w of ["fan", "xian", "ming", "mo", "shen"]) for (const a of DATA.worldMapIdx[w] || []) for (let r = 0; r < DATA.regionCount; r++) o.push([a, r, this.svTsReq(a, r)]); return o; },
    svTsMaxName(v) { let b = null; for (const x of this.svTsList()) if (x[2] <= v && (!b || x[2] >= b[2])) b = x; const L = this.svTsList().filter(x => b && x[2] === b[2]); return L.map(x => this.svTsRegName(x[0], x[1])).join(" / "); },
    // 选探索地点：列出力量够的地图，每图四个区域
    // 一起去的道童：已在外出探索的 + 空闲的（力量够的才去）
    svTsAllCand() { return (this.s.servants || []).map((d, i) => [d, i]).filter(([d]) => (d.job === "ts" || !d.job) && this.svSt(d, 0) > 0); },
    svTsAll(a, r) {
      a = Math.floor(+a); r = Math.floor(+r); if (!DATA.maps[a] || !(r >= 0 && r < DATA.regionCount)) return;
      const q = this.svTsReq(a, r), go = this.svTsAllCand().filter(([d]) => this.svSt(d, 0) >= q); if (!go.length) return this.log("没有力量够的道童。", "sys");
      const day = this.bjDay();
      go.forEach(([d]) => { const old = d.job === "ts" && d.ts ? d.ts : null, same = old && old.day === day;
        d.job = "ts"; d.ts = same ? { a, r, t: old.t, day, n: old.n || 0, got: old.got || {} } : { a, r, t: this.now(), day, n: 0, got: {} }; });
      this.log(`${go.length} 个道童前往${this.svTsRegName(a, r)}探索。`, "good"); this.after(); this.openSvJob("ts");
    },
    svStTxt(d) { return `力量 ${this.svSt(d, 0)} · 速度 ${this.svSt(d, 1)} · 体力 ${this.svSt(d, 2)}`; },
    // 选探索地点（2026-12-23 用户定）：列出力量够的区域，一行一处，可隐藏（存本机，同自动探索的隐藏）；mg = 1 隐藏管理页
    svTsHid() { return this.runHidden("svts"); },
    svTsHide(i, key, mg) { const h = this.svTsHid(), j = h.indexOf(key); if (j >= 0) h.splice(j, 1); else h.push(key); this.saveLsSet("xiu_runhide_svts", JSON.stringify(h)); this.openSvTsPick(i, mg); },
    openSvTsPick(i, mg) {
      i = Math.floor(+i); mg = +mg ? 1 : 0; const all = i < 0, AL = all ? this.svTsAllCand() : null;
      const d = all ? { name: "全部道童", st: [Math.max(0, ...AL.map(([x]) => this.svSt(x, 0)))] } : this.s.servants[i]; if (!d) return; const zl = this.svSt(d, 0), WN = { fan: "凡界", xian: "仙界", ming: "冥界", mo: "魔界", shen: "神界" };
      if (zl < 1) return this.modal(`<h2>外出探索</h2><p>${all ? "没有力量大于 0 的空闲或探索中道童" : this.svName(d) + "力量为 0"}，先在「探索属性」里提升力量。</p><div class="btns">${all ? "" : `<button onclick="G.openSvSt(${i})">探索属性</button>`}<button onclick="G.openSvJob('ts')">返回</button></div>`);
      const hid = this.svTsHid(), rows = [];
      for (const w of ["fan", "xian", "ming", "mo", "shen"]) for (const a of DATA.worldMapIdx[w] || []) for (let r = 0; r < DATA.regionCount; r++) { if (this.svTsReq(a, r) > zl) continue;
        rows.push({ key: a + "_" + r, a, r, name: `${WN[w]} · ${this.svTsRegName(a, r)}`, on: !all && d.ts && d.ts.a === a && d.ts.r === r }); }
      const nh = rows.filter(x => hid.includes(x.key)).length, ttl = `${all ? "全部道童" : this.svName(d)} · 选择探索地点`;
      if (mg) { const L = rows.filter(x => !hid.includes(x.key)).concat(rows.filter(x => hid.includes(x.key)));
        return this.modal(`<h2>${ttl} · 隐藏</h2><div class="row small"><span>共 ${rows.length} 处 · 已隐藏 ${nh} 处</span></div>
          <div class="runlist">${L.map(x => { const h = hid.includes(x.key); return `<div class="line${h ? " dimrow" : ""}"><div>${x.name}</div><div><button class="sm pill${h ? " on" : ""}" onclick="G.svTsHide(${i},'${x.key}',1)">${h ? "显示" : "隐藏"}</button></div></div>`; }).join("")}</div>
          <div class="btns"><button onclick="G.openSvTsPick(${i})">返回</button><button onclick="G.closeModal()">关闭</button></div>`); }
      const show = rows.filter(x => !hid.includes(x.key));
      this.modal(`<h2>${ttl}</h2>${all ? `<p class="desc">探索中和空闲的道童一起前往，力量不够的留在原地。</p>` : ""}
        <div class="row small" style="align-items:center"><span>${all ? "最高" : ""}力量 ${zl} · 可探索 ${rows.length} 处${nh ? ` · 已隐藏 ${nh} 处` : ""}</span><button class="sm pill" onclick="G.openSvTsPick(${i},1)">隐藏</button></div>
        <div class="runlist">${show.map(x => `<div class="line"><div>${x.name}</div><div><button class="sm pill${x.on ? " on" : ""}" ${x.on ? "disabled" : ""} onclick="G.${all ? "svTsAll(" : `svTsGo(${i},`}${x.a},${x.r})">${x.on ? "当前" : "探索"}</button></div></div>`).join("") || `<p class="desc" style="text-align:center">都隐藏了。</p>`}</div>
        <div class="btns"><button onclick="G.openSvJob('ts')">返回</button><button onclick="G.closeModal()">关闭</button></div>`);
    },
    svTsGo(i, a, r) {
      i = this.svI(i); const d = this.s.servants[i]; a = Math.floor(+a); r = Math.floor(+r); if (!d || !DATA.maps[a] || !(r >= 0 && r < DATA.regionCount)) return;
      if (d.job === "ts" && d.ts && d.ts.a === a && d.ts.r === r) return;   // 误点「当前」：无操作，不清空当日探索获得、不刷日志
      if (this.svSt(d, 0) < this.svTsReq(a, r)) return this.log("力量不足。", "sys");
      if (d.job === "lk" && this.lkSettle) { this.lkSettle(true); delete d.lkA; }
      const old = d.job === "ts" && d.ts ? d.ts : null, day = this.bjDay(), same = old && old.day === day;
      d.job = "ts";
      d.ts = same ? { a, r, t: old.t, day, n: old.n || 0, got: old.got || {} } : { a, r, t: this.now(), day, n: 0, got: {} };
      this.log(`${this.svName(d)}前往${this.svTsRegName(a, r)}探索。`, "good"); this.after(); this.openSvJob("ts");
    },
    svTsInfo(d) { const x = d.ts; if (!x || !DATA.maps[x.a]) return "未选地点"; return `${this.svTsRegName(x.a, x.r)} · 今日 ${x.day === this.bjDay() ? x.n || 0 : 0}/${this.svSt(d, 2)} 次 · 每次 ${U.dur(this.svTsSec(d))}`; },
    openSvTs(all) {
      if (all !== undefined) this._svAll = all ? 1 : 0;
      const C = CFG.servant, L = this.s.servants, on = L.map((d, i) => [d, i]).filter(([d]) => d.job === "ts");
      const got = (d) => { const g = (d.ts || {}).day === this.bjDay() && d.ts.got || {}, k = Object.keys(g).sort((a, b) => (b === "灵石") - (a === "灵石")); return k.length ? `探索获得：${k.map(n => n === "灵石" ? `灵石 ${U.fmt(g[n])}` : `${n}×${U.fmt(g[n])}`).join("、")}` : ""; };
      const left = d => { const x = d.ts || {}, n = x.day === this.bjDay() ? x.n || 0 : 0, m = Math.max(0, this.svSt(d, 2) - n), iv = this.svTsSec(d) * 1000, w = Math.max(0, (x.t || this.now()) + iv - this.now());
        return `剩余 ${m} 次 · ${m ? (this.svSt(d, 0) < this.svTsReq(x.a, x.r) ? "力量不足" : (x.t > this.now() ? `0点5分出发` : `${U.dur(Math.ceil(w / 1000))}后完成本次`)) : "今日已完成"}`; };
      const cur = on.map(([d, i]) => `<div class="line"><div class="sv-li">${this.svAv(d, i, "ts")}<div class="sv-tx"><div>${this.svName(d)}<span class="sv-a">${this.svStTxt(d)}</span></div><div class="sv-s">${DATA.maps[(d.ts || {}).a] ? this.svTsRegName(d.ts.a, d.ts.r) : "未选地点"} · ${left(d)}</div><div class="sv-s">${got(d) || "探索获得：无"}</div></div></div><button class="sm primary" style="flex:none;align-self:flex-start" onclick="G.openSvTsPick(${i})">探索管理</button></div>`).join("");
      const cand = L.map((d, i) => [d, i]).filter(([d]) => d.job !== "ts" && (this._svAll || !d.job));
      this.modal(`<h2 style="display:flex;justify-content:space-between;align-items:center">${C.JOB.ts.name}<small> ${on.length} 个道童</small></h2>
        ${this.svPickHead(`G.openSvJob('ts',${this._svAll ? 0 : 1})`)}
        ${cand.length ? cand.map(([d, i]) => `<div class="line"><div class="sv-li">${this.svAv(d, i, "ts")}<div class="sv-tx"><div>${this.svName(d)}<span class="sv-a">${this.svStTxt(d)}</span></div>${d.job ? `<div class="sv-s">${C.JOB[d.job].name}中</div>` : ""}</div></div><button class="sm primary" onclick="G.openSvTsPick(${i})">探索</button></div>`).join("") : `<p>没有${this._svAll ? "可派遣" : "空闲"}的道童。</p>`}
        <h3 style="margin-top:8px">正在探索</h3>${cur || "<p>还没有派道童外出探索。</p>"}
        <div class="btns"><button onclick="G.closeModal()">关闭</button></div>`);
    },
    svFilt(el) { this._svEl = CFG.servant.EL[el] ? el : ""; this.render(); },   // 道童列表按五行筛选（界面用，不走服务器）
    // 改变五行（2026-12-22 用户定）：选新五行，花新五行灵元 CHG_EL.LY + 灵石 CHG_EL.STONE；原差事不收这个五行（或该五行位置已有人）就撤回差事
    openSvEl(i) {
      const d = this.s.servants[i]; if (!d) return; const C = CFG.servant, K = C.CHG_EL, ok = this.s.stone >= K.STONE;
      const rows = Object.keys(C.EL).filter(e => e !== d.el).map(e => { const ft = DATA.elIdx(e), n = this.smCount("ly", ft);
        return `<div class="line"><div class="sv-li">${DATA.li(DATA.smIcon("ly", ft))}${C.EL[e]}<small> ${DATA.smName("ly", ft)} 有 ${U.fmt(n)}</small></div><button class="sm primary" onclick="G.svSetEl(${i},'${e}')" ${ok && n >= K.LY ? "" : "disabled"}>改为${C.EL[e]}</button></div>`; }).join("");
      this.modal(`<h2>${this.svName(d)} · 改变属性</h2><p class="desc">当前五行 ${C.EL[d.el]}。改变要 ${U.fmt(K.LY)} 个新五行的灵元、${U.fmt(K.STONE)} 灵石${ok ? "" : `（<span class="q5">灵石不足</span>）`}。原差事不收新五行时会撤回差事。</p>${rows}
        <div class="btns"><button onclick="G.openSv(${i})">返回</button><button onclick="G.closeModal()">关闭</button></div>`);
    },
    svSetEl(i, el) {
      i = this.svI(i); const s = this.s, L = s.servants, d = L[i], C = CFG.servant, K = C.CHG_EL; if (!d || !Object.prototype.hasOwnProperty.call(C.EL, el) || el === d.el) return;
      const ft = DATA.elIdx(el); if (s.stone < K.STONE) return this.log("灵石不足。", "sys");
      if (this.smCount("ly", ft) < K.LY) return this.log(`${DATA.smName("ly", ft)}不足（要 ${U.fmt(K.LY)} 个）。`, "sys");
      const J = d.job && C.JOB[d.job];
      if (J && d.job !== "lk" && (!J.els.includes(el) || (!J.N && !J.ALL && L.some(x => x !== d && x.job === d.job && x.el === el)))) { this.log(`${this.svName(d)}的差事「${J.name}」不收${C.EL[el]}属性，已撤回。`, "sys"); d.job = null; }
      if (d.job === "lk" && this.lkSettle) this.lkSettle(true);
      this.takeSm("ly", K.LY, ft); s.stone -= K.STONE; d.el = el;
      this.log(`${this.svName(d)}的五行改为${C.EL[el]}。`, "good"); this.after(); this.openSv(i);
    },
    // 点道童头像打开管理界面（差事弹窗、灵矿弹窗里用）：back = 管理界面「返回」回到哪里（差事 key / "lk:地图" 灵矿 / "lkp:地图:bk" 灵矿选人）
    svAv(d, i, back) { return `<img class="sv-av" src="${this.svImg(d)}" alt="" onclick="event.stopPropagation();G.openSv(${i},'${back}')">`; },
    svBackGo() { const b = this._svBack; this._svBack = null; if (!b) return this.closeModal(); const [k, a, bk] = b.split(":");
      if (k === "lk" && a) return this.openLk(+a); if (k === "lkp") return this.openLkSv(+a, bk); return this.openSvJob(k); },
    openSv(i, back) {
      if (back !== undefined) this._svBack = back || null;   // 不带 back 的（升级、发俸禄后重开）保持原来的返回位置
      const d = this.s.servants[i]; if (!d) return this._svBack ? this.svBackGo() : this.closeModal();
      const C = CFG.servant, max = d.lv >= C.MAX_LV, c = this.svUpCost(d), ly = this.svUpLy(d), lyf = this.svLyFt(d), lyOk = this.smCount("ly", lyf) >= ly, J = C.JOB[d.job], ow = this.svOwed(d), owc = ow * this.svSalary(d), au = this.s.svAuto;
      this.modal(`<h2 style="display:flex;justify-content:space-between;align-items:center">${this.svName(d)}<button class="sm" onclick="G.openSvEl(${i})">改变属性</button></h2><div class="sv-pick"><img src="${this.svImg(d)}" alt=""><div>
        资质 ${this.svQName(d)} · 五行 ${C.EL[d.el]}<br>等级 ${d.lv} / ${C.MAX_LV}<br>差事：${d.job === "ts" ? `${J.name} · ${this.svTsInfo(d)}` : J && d.job === "lk" ? `${J.name}${DATA.maps[d.lkA] ? " · " + DATA.maps[d.lkA].name : ""} 产量 +${U.num(DATA.lkSvPct(d.lv))}%` : J ? `${J.name} ${this.svEffTxt(d.job, this.svEff(d, d.job), d.job === "zhen" ? this.svFlat(d) : d.job === "dan" || d.job === "qi" ? this.svFlatSecOf(d.lv, d.job) : 0, this.svEff(d, d.job, "YIELD_"))}` : "空闲"}<br>力量 ${this.svSt(d, 0)} · 速度 ${this.svSt(d, 1)} · 体力 ${this.svSt(d, 2)}</div></div>
        <div class="btns g2" style="grid-auto-rows:1fr"><button onclick="G.openSvUp(${i})" ${max ? "disabled" : ""}>${max ? "已满级" : "提升等级"}</button>
        <button onclick="G.openSvSt(${i},0)">提升力量</button><button onclick="G.openSvSt(${i},1)">提升速度</button><button onclick="G.openSvSt(${i},2)">提升体力</button>
        ${d.fire ? `<button onclick="G.svFireCancel(${i})">撤销遣散</button>` : `<button onclick="G.svFire(${i})">遣散</button>`}${this._svBack ? `<button onclick="G.svBackGo()">返回</button>` : `<button onclick="G.closeModal()">关闭</button>`}</div>
        ${d.fire ? `<p class="desc c-red">准备遣散，${U.dur(Math.max(0, (this.svFireAt(d) - this.now()) / 1000))} 后正式生效。</p>` : ""}
`);
    },
    // 差事：点开后选道童，每种五行一个位置
    // 「选择道童」标题 + 右边「列出所有 / 只列空闲」切换（2026-12-07 用户定：默认只列空闲道童）
    svPickHead(js) { return `<h3 style="margin-top:8px;display:flex;justify-content:space-between;align-items:center">选择道童<button class="sm" onclick="${js}">${this._svAll ? "只列空闲" : "列出所有"}</button></h3>`; },
    openSvJob(job, all) {
      if (all !== undefined) this._svAll = all ? 1 : 0;
      const C = CFG.servant, J = C.JOB[job], L = this.s.servants;
      if (job === "ts") return this.openSvTs();
      if (job === "lk") {   // 灵矿管理：凡界每座灵矿一个位置，五行不限（选人走 world.js openLkSv）
        const N = DATA.lkSvN(), rows = ((DATA.worldMapIdx || {}).fan || []).map(a => { const n = this.lkSvIdxs(a).length;
          if (!this.lkOwned(a)) return `<div class="line"><div>${DATA.maps[a].name}灵矿：未占领</div></div>`;
          return `<div style="display:flex;align-items:center;gap:8px;padding:6px 0;border-bottom:1px dashed #2f2721"><div style="flex:1"><b>${DATA.maps[a].name}灵矿 ${this.lkLv(a)} 级</b><br><small>${n ? `每日产出 ${U.fmt(Math.round(this.lkOutA(a)))} 灵石` : "不产出"}</small></div><button onclick="G.openLk(${a},'lk')">管理</button></div>`; }).join("");   // 2026-12-28 用户定：不列道童，点管理直接打开灵矿
        return this.modal(`<h2>${J.name}</h2>${rows}
          <div class="btns"><button onclick="G.closeModal()">关闭</button></div>`);
      }
      const slotEl = J.N ? (() => { const on = L.map((d, i) => [d, i]).filter(([d]) => d.job === job); return Array.from({ length: J.N }, (_, k) => on[k] ? [on[k][0].el, on[k][1]] : [J.els[0], -1]); })()   // 有 N：同一五行可派 N 个
        : J.els.map(el => [el, L.findIndex(d => d.job === job && d.el === el)]);
      const slots = slotEl.map(([el, i]) => {
        return `<div class="line"><div class="sv-li">${C.EL[el]}：${i >= 0 ? `${this.svAv(L[i], i, job)}${this.svName(L[i])} ${L[i].lv}级` : "空"}</div>${i >= 0 ? `<button class="sm" onclick="G.svSetJob(${i},null,'${job}')">撤回</button>` : ""}</div>`; }).join("");
      const cand = L.map((d, i) => [d, i]).filter(([d]) => J.els.includes(d.el) && d.job !== job && (this._svAll || !d.job));
      this.modal(`<h2>${J.name}<small> ${this.svJobTotal(job)}</small></h2>${slots}
        ${this.svPickHead(`G.openSvJob('${job}',${this._svAll ? 0 : 1})`)}
        ${cand.length ? cand.map(([d, i]) => `<div class="line"><div class="sv-li">${this.svAv(d, i, job)}${this.svName(d)} · ${C.EL[d.el]} · ${d.lv}级${d.job ? `<small>${C.JOB[d.job].name}中</small>` : ""}</div><button class="sm primary" onclick="G.svSetJob(${i},'${job}','${job}')">派遣</button></div>`).join("") : `<p>没有${this._svAll ? "可派遣" : "空闲"}的${J.els.map(e => C.EL[e]).join("、")}属性道童。</p>`}
        <div class="btns"><button onclick="G.closeModal()">关闭</button></div>`);
    },
    svSetJob(i, job, back) {
      i = this.svI(i); const L = this.s.servants, d = L[i]; if (!d) return;
      job = job || null; const JOB = CFG.servant.JOB;   // 只收配置里有的差事、且收这个道童的五行（界面只列能派的，防伪造请求塞 "toString" / 五行不符）
      if (job && (!Object.prototype.hasOwnProperty.call(JOB, job) || !(JOB[job].els || []).includes(d.el))) return this.log("这个道童不能派这个差事。", "sys");
      if (job === "lk") return this.log("驻守灵矿请在灵矿里选择道童。", "sys");
      if (job === "ts") return this.openSvTsPick(i);   // 外出探索：先选地点（svTsGo）
      if (d.job === "lk" && this.lkSettle) { this.lkSettle(true); delete d.lkA; }   // 原来管灵矿：先结算再改差事
      const J = job && CFG.servant.JOB[job];
      if (J && J.N) { if (d.job !== job && L.filter(x => x.job === job).length >= J.N) return this.log(`${J.name}最多派 ${J.N} 个道童。`, "sys"); }   // 辅助修炼：最多 N 个
      else if (job && !(J && J.ALL)) L.forEach(x => { if (x.job === job && x.el === d.el) x.job = null; });
      if (d.job === "ts" && job !== "ts") delete d.ts;
      d.job = job; this.after(); this.openSvJob(back);
    },
  },
});

/* 洞府 · 道童居 */
G.caveViews.servant = function () {
  const s = this.s, C = CFG.servant, p = s.svPick, n = s.servants.length;
  const F = this._svEl && C.EL[this._svEl] ? this._svEl : "";   // 按五行筛选（只在界面，不存档）
  const rows = s.servants.map((d, i) => { if (F && d.el !== F) return ""; const o = 0;
    return `<div class="sv-row"><img src="${this.svImg(d)}" alt="" style="cursor:pointer" onclick="G.openSv(${i},'')"><div class="sv-nm">${this.svName(d)}<small>${d.job ? C.JOB[d.job].name : "空闲"}${o ? ` · <span class="q5">欠俸 ${o} 天</span>` : ""}</small></div><i class="sv-fire">${d.fire ? "准备遣散" : ""}</i><b class="sv-el sv-${d.el}">${C.EL[d.el]}</b><span>资质${this.svQName(d)}</span><span>等级${d.lv}级</span><button class="sm" onclick="G.openSv(${i},'')">管理</button></div>`; }).join("");
  const pickBtn = !p ? `<button onclick="G.openSvPickN()" ${s.stone < C.PICK_COST || this.svFull() ? "disabled" : ""}>选拔道童</button>`   // 不显示费用、几率（在选拔弹窗里），不高亮（用户定 2026-12-22）
    : p.end ? `<button disabled>选拔道童${p.n > 1 ? ` ×${p.n}` : ""}<small>${U.cd(Math.max(0, (p.end - this.now()) / 1000))}</small></button>`
    : `<button onclick="G.openSvPick()">选拔道童<small>已选出 ${this.svPickList(p).length} 个</small></button>`;
  const jobs = Object.keys(C.JOB).map(k => `<button onclick="G.openSvJob('${k}',0)">${C.JOB[k].name}</button>`).join("");
  const fb = [["", "全部"], ...Object.entries(C.EL)].map(([k, nm]) => `<button class="sm${F === k ? " on" : ""}" onclick="G.svFilt('${k}')">${nm}</button>`).join("");
  return `<div class="card"><div class="sv-filt">${fb}</div>
    ${rows}
    </div><div class="room-grid sv-jobs">${jobs}${pickBtn}</div>`;   // 7 个差事 + 选拔道童，每行 4 个、固定大小（用户定 2026-12-22）   // 选拔道童放在道童列表下面（用户定）
};
