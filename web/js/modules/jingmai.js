/* =====================================================================
 * 模块：经脉（数值在 config/jingmai.js）
 * ---------------------------------------------------------------------
 * 修炼页人物身前光球进入：人体上 6 条主脉 × 6 个光点；点光点进入光点页，10 个穴位各 10 层，加生命 法力 攻击 防御 六系抗性
 * （craft.js danBonus 里加 jmBonus）。
 * 存档：jmv[光点序号 × 10 + 穴位序号] = 层数；灵液是背包专用材料 sm "lingye"（旧存档 s.lingye 由 core/game.js migrate 转进背包）；冲脉丹是秘境专用材料 cmd（bag.js smCount）
 * ===================================================================== */
G.module({
  id: "jingmai",
  defaults: () => ({ jmv: [], jmi: {} }),

  api: {
    // 记住经脉合计（离线补算提速）：补算时每步都要读，不缓存就要每次重算 36×10 个穴位。
    // 换存档对象（读档 / 服务器推送）或冲穴、窍穴变动（本模块各操作调 jmReset）时重算；jmv / jmi 内容另做一次轻量校验
    jmReset() { this._jmM = null; },
    jmMemo(k, fn) { const s = this.s, sig = (s.jmv || []).length + ":" + Object.keys(s.jmi || {}).length + ":" + (s.jmjxN || 0);
      if (!this._jmM || this._jmS !== s || this._jmSig !== sig) { this._jmM = {}; this._jmS = s; this._jmSig = sig; }
      const M = this._jmM; return k in M ? M[k] : (M[k] = fn()); },
    jmList() { return (CFG.jingmai || {}).LIST || []; },
    jmLy() { return Math.max(1, +(CFG.jingmai || {}).LAYERS || 1); },
    jmNodes() { const r = []; this.jmList().forEach((m, i) => (m.nodes || []).forEach((n, j) => r.push({ m, i, j, n }))); return r; },   // 36 个光点
    jmXN() { return 10; },   // 每个光点 10 个穴位（LIST 的 xue）
    jmXue(node, x) { const d = this.jmNodes()[node], X = d && (d.n.xue || [])[x]; return Array.isArray(X) ? X : [X || "", ""]; },   // [穴位名, 属性]
    jmGet(node, x) { return Math.max(0, Math.min(this.jmLy(), +((this.s.jmv || [])[node * this.jmXN() + x]) || 0)); },
    jmCur(node) { const n = this.jmXN(), ly = this.jmLy(); for (let x = 0; x < n; x++) if (this.jmGet(node, x) < ly) return x; return n; },   // 正在冲的穴位
    jmDone() { return (this.s.jmv || []).reduce((t, v) => t + (+v || 0), 0); },   // 总共已冲层数
    jmStarted(node) { for (let x = 0; x < this.jmXN(); x++) if (this.jmGet(node, x)) return true; return false; },
    jmUsed() { let c = 0; const N = this.jmNodes().length; for (let i = 0; i < N; i++) if (this.jmStarted(i)) c++; return c; },
    jmReq(node) { const d = this.jmNodes()[node], a = d && d.m.realm; return Array.isArray(a) && a[d.j] !== undefined ? +a[d.j] : -1; },   // 开启需要的境界，-1 = 不限
    jmCutOf(node) { const d = this.jmNodes()[node], a = d && d.m.gfCut; return Array.isArray(a) ? +a[d.j] || 0 : +a || 0; },   // 冲满后功法修炼时间 −%
    jmSpdPct() { const N = this.jmNodes().length, X = this.jmXN(); let n = 0; for (let i = 0; i < N; i++) if (this.jmCur(i) >= X) n++; return n * (+(CFG.jingmai || {}).NODE_SPD_PCT || 0); },   // 冲满光点：修为、炼体速度 +%
    jmGfCut() { return this.jmMemo("gfcut", () => this.jmGfCut0()); },
    jmGfCut0() { const N = this.jmNodes().length; let t = 0; for (let i = 0; i < N; i++) if (this.jmCur(i) >= this.jmXN()) t += this.jmCutOf(i); return t; },   // 已冲满光点合计
    jmElOf(node, key) { const d = this.jmNodes()[node], a = d && d.m[key], e = Array.isArray(a) ? a[d.j] : null; return Array.isArray(e) && e[0] ? [e[0], +e[1] || 0] : null; },   // [属性, %]
    jmEl(key) { return this.jmMemo("el" + key, () => this.jmEl0(key)); },
    jmEl0(key) { const r = {}, N = this.jmNodes().length; for (let i = 0; i < N; i++) { const e = this.jmElOf(i, key); if (e && this.jmCur(i) >= this.jmXN()) r[e[0]] = (r[e[0]] || 0) + e[1]; } return r; },
    jmElDmg(el) { return el ? (this.jmEl("elDmg")[el] || 0) + (this.oriEl ? this.oriEl("Dmg", el) : 0) : 0; },   // 自己该系属性伤害 +%（含出身灵体）
    jmElCut(el) { return el ? Math.min(100, (this.jmEl("elCut")[el] || 0) + (this.sjSwBonus ? this.sjSwBonus().elCut[el] || 0 : 0) + (this.oriEl ? this.oriEl("Cut", el) : 0)) : 0; },   // 受到该系属性伤害 −%（含主神纹「受到的X属性伤害」、出身灵体）
    jmCap() { const C = CFG.jingmai || {}, r = this.s.mortal ? -1 : this.r(), st = +C.UNLOCK_REALM || 0; return r < st ? 0 : (r - st + 1) * (+C.UNLOCK_PER || 0); },   // 当前境界可开几个光点
    // 每种属性 36 个光点合计：STAT_TOTAL 或 宗门功法 TOTAL × STAT_PCT%（六系抗性按 res）
    jmStatTotal(k) { const C = CFG.jingmai || {}, T = C.STAT_TOTAL || {}; if (T[k] !== undefined) return +T[k] || 0;
      const G = ((CFG.gongfa || {}).sect || {}).TOTAL || {}; const r = k.startsWith("res_"); return (+G[r ? "res" : k] || 0) / (r ? 6 : 1) * (+C.STAT_PCT || 0) / 100; },   // 功法 res 是六系合计，每系 ÷ 6
    jmW(node) { const N = this.jmNodes().length, R = Math.max(1, +(CFG.jingmai || {}).NODE_RATIO || 1); return Math.pow(R, N > 1 ? node / (N - 1) : 0); },
    jmWSum() { const N = this.jmNodes().length; let t = 0; for (let i = 0; i < N; i++) t += this.jmW(i); return t || 1; },
    jmVal(node, x) { const k = this.jmXue(node, x)[1]; if (!k) return 0; return Math.max(1, Math.round(this.jmStatTotal(k) * this.jmW(node) / this.jmWSum() / this.jmLy())); },   // 每层加多少
    jmStatName(k) { return k === "hp" ? "生命" : (DATA.MOB_RAND_ZH[k] || k).replace("抗性", "抗"); },
    jmBonus() { return this.jmMemo("bonus", () => this.jmBonus0()); },
    jmBonus0() { const b = {}, N = this.jmNodes().length;
      for (let i = 0; i < N; i++) for (let x = 0; x < this.jmXN(); x++) { const lv = this.jmGet(i, x); if (lv) { const k = this.jmXue(i, x)[1]; if (k) b[k] = (b[k] || 0) + lv * this.jmVal(i, x); } }
      const I = this.s.jmi || {}; for (const i in I) { const v = (I[i] || {}).v || {}; for (const k in v) b[k] = (b[k] || 0) + (+v[k] || 0); }   // 中间 2 个窍穴
      const J = this.jmJxAll(); for (const nd in J) for (const sp in J[nd] || {}) { const g = this.jmJxMaskGain(J[nd][sp]); for (const k in g) b[k] = (b[k] || 0) + g[k]; }   // 精血炼化
      return b; },
    // 穴位冲满额外：修炼速度、练体速度各随机 FULL_MIN~FULL_MAX，平均 FULL_AVG（三角分布）
    jmRollFull() { const C = CFG.jingmai || {}, a = +C.FULL_MIN || 0, b = Math.max(a, +C.FULL_MAX || 0), avg = +C.FULL_AVG || (a + b) / 2;
      if (b <= a) return Math.round(a); const m = Math.max(a, Math.min(b, 3 * avg - a - b)), u = Math.random(), f = (m - a) / (b - a);
      return Math.round(u < f ? a + Math.sqrt(u * (b - a) * (m - a)) : b - Math.sqrt((1 - u) * (b - a) * (b - m))); },
    jmFull() { const X = this.s.jmx || {}, r = { cult: 0, body: 0 }; for (const k in X) { const v = X[k] || []; r.cult += +v[0] || 0; r.body += +v[1] || 0; } return r; },
    // 冲穴消耗按阶段（2026-12-29 用户定）：总层数分 STAGES 段，jmStage(n) = 0 起的阶段序号
    jmStage(n) { const C = CFG.jingmai || {}, S = Math.max(1, +C.STAGES || 108), N = this.jmNodes().length * this.jmXN() * this.jmLy(); n = n === undefined ? this.jmDone() : n;
      return Math.max(0, Math.min(S - 1, Math.floor(n * S / Math.max(1, N)))); },   // 平均分段，最后一层一定是最后阶段
    jmGeo(a, z, n) { const N = this.jmNodes().length * this.jmXN() * this.jmLy(); n = n === undefined ? this.jmDone() : n; a = +a || 0; z = +z || 0; if (N <= 1 || a <= 0 || z <= 0) return Math.round(a); n = Math.max(0, Math.min(N - 1, n)); return Math.round(a + (z - a) * n / (N - 1)); },   // 灵液、气血每层等差增长：每层多 (LAST−FIRST)÷(总层数−1)（2026-12-30 用户定）
    jmDan(n) { const C = CFG.jingmai || {}, a = +C.DAN_MIN || 1, z = +C.DAN_MAX || a, S = Math.max(1, +C.STAGES || 108); return Math.round(a + (z - a) * (S <= 1 ? 0 : this.jmStage(n) / (S - 1))); },
    jmLyNeed(n) { const C = CFG.jingmai || {}; return this.jmGeo(C.LY_FIRST, C.LY_LAST, n); },
    jmQxNeed(n) { const C = CFG.jingmai || {}, N = this.jmNodes().length * this.jmXN() * this.jmLy(), a = +C.QX_FIRST || 0, z = +C.QX_LAST || 0; n = n === undefined ? this.jmDone() : n; if (N <= 1 || a <= 0 || z <= 0) return Math.round(a); n = Math.max(0, Math.min(N - 1, n)); const t = n / (N - 1); return Math.round(a + (z - a) * t * t); },   // 气血：平方曲线 FIRST→LAST（2026-12-30 用户定）
    // 冲穴：光点 node 的第 x 个穴位冲一层（只能冲当前那个）
    jmOpen(node, x) {
      const s = this.s, d = this.jmNodes()[node]; if (!d) return;
      if (this.ngHas && !this.ngHas()) return this.log(`需先在宗门宝库学会${CFG.neiguan.NAME}才能打开经脉。`, "sys");
      const ly = this.jmLy(), cur = this.jmCur(node), nm = this.jmXue(node, x)[0];
      if (cur >= this.jmXN()) return this.log(`${d.n.name}已全部冲满。`, "sys");
      if (x !== cur) return this.log(x < cur ? `「${nm}」已冲满 ${ly} 层。` : `需先冲满「${this.jmXue(node, cur)[0]}」。`, "sys");
      const rq = this.jmReq(node);
      if (!this.jmStarted(node) && rq >= 0 && (this.s.mortal ? -1 : this.r()) < rq) return this.log(`${d.n.name}需要${DATA.realmLabel(rq)}才能开启。`, "sys");
      if (!this.jmStarted(node) && this.jmUsed() >= this.jmCap()) { const C = CFG.jingmai || {};
        return this.log(this.jmCap() ? `当前境界最多开启 ${this.jmCap()} 个光点，突破后可再开 ${+C.UNLOCK_PER || 0} 个。` : `${DATA.realmLabel(+C.UNLOCK_REALM || 0)}才能开启。`, "sys"); }
      const dan = this.jmDan(), lq = this.jmLyNeed();
      if (this.smCount("cmd") < dan) return this.log(`${DATA.smName("cmd")}不足，这一层需要 ${dan} 颗。`, "sys");
      if (this.smCount("lingye") < lq) return this.log(`灵液不足，这一层需要 ${U.fmt(lq)} 灵液。`, "sys");
      const qx = this.jmQxNeed(); if ((+s.bodyExp || 0) < qx) return this.log(`气血不足，这一层需要 ${U.fmt(qx)} 气血。`, "sys");
      if (dan) this.takeSm("cmd", dan); if (lq) this.takeSm("lingye", lq); if (qx) s.bodyExp = (+s.bodyExp || 0) - qx;
      if (!Array.isArray(s.jmv)) s.jmv = []; const k = node * this.jmXN() + x; s.jmv[k] = (+s.jmv[k] || 0) + 1; this._jmFx = Date.now();
      let ex = "";
      if (s.jmv[k] >= ly) { const c = this.jmRollFull(), b = this.jmRollFull(); (s.jmx = s.jmx || {})[k] = [c, b]; ex = `，额外修炼速度 +${U.fmt(c)}、练体速度 +${U.fmt(b)}`; }
      this.log(`「${nm}」冲至第 ${s.jmv[k]} 层${ex}。`, s.jmv[k] >= ly ? "gold" : "good");
      this.jmReset(); this.dirty(); this.after();
    },
    // 灵液兑换：药材 → 灵液；n = -1 全部（只有 -1 是哨兵，-999、-0.5 不算全部）
    jmSwap(name, n) {
      const r = +((CFG.jingmai || {}).LY_RATE || {})[name] || 0, m = DATA.matByName[name], sm = !m || m.kind !== "herb" ? this.jmSwapSm(name) : null;
      if (!r || (!sm && (!m || m.kind !== "herb"))) return this.log("这种药材不能兑换灵液。", "sys");
      const have = sm ? this.smCount(sm) : this.countMat("herb", m.g); n = n === -1 ? have : Math.min(Math.floor(+n || 0), have);
      if (n <= 0) return this.log(`${name}不足。`, "sys");
      if (sm) this.takeSm(sm, n); else this.takeMat("herb", m.g, n); this.addSm("lingye", n * r);
      this.log(`${name} ×${U.fmt(n)} 兑换灵液 ${U.fmt(n * r)}。`, "good"); this.jmReset(); this.dirty(); this.after();
      if (this._jmSwapOn) this.openJmSwap();
    },
    // 能换灵液的专用材料（神识功法药材 元魂果 yhg、凝魂芝 nhz）：名字 → 键
    jmSwapSm(name) { const k = ((CFG.shenshi || {}).HERB_DROP || {}).ITEMS || []; const f = DATA.smByName(name); return f && k.includes(f.k) ? f.k : null; },
    openJmSwap(landPg) {   // landPg：从灵田升级页打开时的页码，关闭后回到灵田升级页（用户定 2026-11-28）
      if (landPg !== undefined) this._jmSwapLand = Math.max(0, Math.floor(+landPg) || 0); else if (!this._jmSwapOn) this._jmSwapLand = undefined;
      const R = (CFG.jingmai || {}).LY_RATE || {}; this._jmSwapOn = true;
      const rows = Object.keys(R).filter(n => (DATA.matByName[n] && DATA.matByName[n].kind === "herb") || this.jmSwapSm(n)).map(n => { const sm = this.jmSwapSm(n), h = sm ? this.smCount(sm) : this.countMat("herb", DATA.matByName[n].g);
        return `<div class="line${h ? "" : " dimrow"}"><div>${n}<small>拥有 ${U.fmt(h)} · 每个 ${R[n]} 灵液</small></div><div>${(CFG.jingmai.SWAP_N || [1, 100, 1000]).map(k => `<button class="sm" onclick="G.jmSwap('${n}',${k})" ${h ? "" : "disabled"}>${U.fmt(k)}</button>`).join(" ")}</div></div>`; });
      this._jmSwapMk = true;   // 别的弹窗打开 / 关闭时清掉换地块状态（core/game.js modal、closeModal）
      this.modal(`<h2>灵液兑换</h2><p class="desc" style="text-align:center">当前灵液 <b>${U.fmt(this.smCount("lingye"))}</b></p><div class="runlist">${rows.join("")}</div>
        <div class="btns"><button onclick="G._jmSwapOn=false;${this._jmSwapLand !== undefined ? `G.openLandUp(${this._jmSwapLand})` : "G.closeModal()"}">关闭</button></div>`);
    },
    /* ---------- 中间 2 个窍穴：存档 s.jmi[node * 2 + j] = { n: 冲过次数, v: { 属性: 累计 } } ---------- */
    jmIn() { return (CFG.jingmai || {}).INNER || {}; },
    jmInList() { return this.jmIn().LIST || []; },
    jmInGet(node, j) { const o = (this.s.jmi || {})[node * 2 + j]; if (!o || typeof o !== "object") return { n: 0, v: {} };
      o.n = Math.max(0, Math.floor(+o.n) || 0); if (!o.v || typeof o.v !== "object") o.v = {}; return o; },   // 坏数据也不出 NaN
    jmInCost(node, j) { const C = this.jmIn(), k = this.jmInGet(node, j).n + 1; return Math.round(k * (+C.COST_FIRST || 0) + k); },   // 冲到第 k 层：k × COST_FIRST + k
    jmInLy(node, j) { return Math.round((this.jmInGet(node, j).n + 1) * (+this.jmIn().LY_PER || 0)); },   // 冲到第 k 层另要 k × LY_PER 灵液
    jmRed() { return this.jmDone() * (+(CFG.jingmai || {}).RED_PER || 0); },   // 外圈穴位层数 × RED_PER = 减少伤害
    jmInOk(node) { const C = CFG.jingmai || {}, r = this.s.mortal ? -1 : this.r(), rq = this.jmReq(node); return r >= (+C.UNLOCK_REALM || 0) && (rq < 0 || r >= rq); },
    jmInOpen(node, j) {
      node = Math.floor(+node); j = Math.floor(+j);
      const s = this.s, d = this.jmNodes()[node], X = this.jmInList()[j], C = this.jmIn(); if (!d || !X) return;
      if (this.ngHas && !this.ngHas()) return this.log(`需先在宗门宝库学会${CFG.neiguan.NAME}才能打开经脉。`, "sys");
      if (!this.jmInOk(node)) { const rq = Math.max(this.jmReq(node), +(CFG.jingmai || {}).UNLOCK_REALM || 0); return this.log(`「${X.name}」需要${DATA.realmLabel(rq)}才能冲。`, "sys"); }
      const key = X.cost === "bodyExp" ? "bodyExp" : "exp", cn = key === "exp" ? "修为" : "气血", need = this.jmInCost(node, j);
      if ((+s[key] || 0) < need) return this.log(`${cn}不足，冲「${X.name}」需要 ${U.fmt(need)} ${cn}。`, "sys");
      const ly = this.jmInLy(node, j); if (this.smCount("lingye") < ly) return this.log(`灵液不足，冲「${X.name}」需要 ${U.fmt(ly)} 灵液。`, "sys");
      const ST = C.STATS || []; if (!ST.length) return;
      const k = ST[Math.floor(Math.random() * ST.length)], P = C.PTS || [[1, 100]], tot = P.reduce((t, p) => t + (+p[1] || 0), 0) || 1;
      let u = Math.random() * tot, pt = +P[P.length - 1][0] || 1; for (const p of P) { u -= +p[1] || 0; if (u < 0) { pt = +p[0] || 1; break; } }
      const add = pt * (+(C.MULT || {})[k] || 1);
      s[key] = (+s[key] || 0) - need; if (ly) this.takeSm("lingye", ly);
      if (!s.jmi || typeof s.jmi !== "object" || Array.isArray(s.jmi)) s.jmi = {};
      const o = s.jmi[node * 2 + j] = this.jmInGet(node, j); o.n = (+o.n || 0) + 1; o.v = o.v || {}; o.v[k] = (+o.v[k] || 0) + add; this._jmFx = Date.now();
      this.log(`「${X.name}」冲至第 ${o.n} 层，${this.jmStatName(k)}增加 ${U.num(add)}。`, "good");
      this.jmReset(); this.dirty(); this.after();
    },
    // ---------- 精血炼化（config/jingmai.js JX）：s.jmjm = { 光点: { 种类: 已吸收品质位（1 黄 2 玄 4 地 8 天） } }，四个品质各能吸收一次（2026-11-30 用户定）；s.jmjxN = 总次数（只用来让缓存失效）
    //   旧存档 s.jmjx = { 光点: { 种类: 品质 } } 读取时转成 s.jmjm
    jmJx() { return (CFG.jingmai || {}).JX || {}; },
    jmJxGain(q) { const G0 = this.jmJx().GAIN || {}, o = {}; for (const k in G0) { const v = +(G0[k] || [])[q] || 0; if (v) o[k] = v; } return o; },   // 炼化一瓶 q 品加的全部属性
    jmJxTxt(q) { const g = this.jmJxGain(q), t = [], R = Object.keys(g).filter(k => k.startsWith("res_")), same = R.length === 6 && R.every(k => g[k] === g[R[0]]);
      for (const k in g) if (!(same && k.startsWith("res_"))) t.push(`${this.jmStatName(k)}+${U.num(g[k])}`); if (same) t.push(`六系抗性+${U.num(g[R[0]])}`); return t.join(" "); },
    jmJxAll() { const s = this.s; if (!s.jmjm || typeof s.jmjm !== "object" || Array.isArray(s.jmjm)) s.jmjm = {};
      if (s.jmjx && typeof s.jmjx === "object") { for (const nd in s.jmjx) for (const sp in s.jmjx[nd] || {}) { const q = +s.jmjx[nd][sp]; if (q >= 0 && q < 4) (s.jmjm[nd] = s.jmjm[nd] || {})[sp] = (s.jmjm[nd][sp] | 0) | (1 << q); } delete s.jmjx; }
      return s.jmjm; },
    jmJxGet(node) { return this.jmJxAll()[node] || {}; },   // { 种类: 品质位 }
    jmJxHas(node, sp, q) { return !!((this.jmJxGet(node)[sp] | 0) & (1 << q)); },
    jmJxMaskGain(m) { const o = {}; for (let q = 0; q < 4; q++) if (m & (1 << q)) { const g = this.jmJxGain(q); for (const k in g) o[k] = (o[k] || 0) + g[k]; } return o; },
    jmJxCnt(node) { let n = 0; const J = this.jmJxGet(node); for (const sp in J) for (let q = 0; q < 4; q++) if (J[sp] & (1 << q)) n++; return n; },
    jmJxRefine(node, sp, q) {
      node = Math.floor(+node); sp = Math.floor(+sp); q = Math.floor(+q);
      const s = this.s, d = this.jmNodes()[node]; if (!d || !(sp >= 0 && sp < DATA.jxSp.length) || !(q >= 0 && q < 4)) return;
      if (this.ngHas && !this.ngHas()) return this.log(`需先在宗门宝库学会${CFG.neiguan.NAME}才能打开经脉。`, "sys");
      if (!this.jmInOk(node)) { const rq = Math.max(this.jmReq(node), +(CFG.jingmai || {}).UNLOCK_REALM || 0); return this.log(`「${d.n.name}」需要${DATA.realmLabel(rq)}才能炼化精血。`, "sys"); }
      if (this.jmJxHas(node, sp, q)) return this.log(`「${d.n.name}」已经吸收过${DATA.smName("jx", sp * 4 + q)}。`, "sys");
      const ft = sp * 4 + q; if (!this.takeSm("jx", 1, ft)) return this.log(`没有${DATA.smName("jx", ft)}。`, "sys");
      const A = this.jmJxAll(); (A[node] = A[node] || {})[sp] = (A[node][sp] | 0) | (1 << q); s.jmjxN = (+s.jmjxN || 0) + 1; this._jmFx = Date.now();
      this.log(`「${d.n.name}」吸收${DATA.smName("jx", ft)}，${this.jmJxTxt(q)}。`, "good");
      this.jmReset(); this.dirty(); this.after();
    },
    openJmJx(node) { this.jmJxNode = node === null || node === undefined ? null : Math.floor(+node); this.render(); },
    openJingmai(on) { if (on && this.ngHas && !this.ngHas()) return this.modal(`<h2>经脉</h2><p class="desc">需要先学会《${CFG.neiguan.NAME}》</p><div class="btns"><button onclick="G.closeModal()">关闭</button></div>`);   // 太上内观经（用户定）
      this.cultView = on ? "jingmai" : ""; this.jmNode = null; this.jmJxNode = null; this.render(); },
    openJmNode(i) { this.jmNode = i === null || i === undefined ? null : i; this.jmJxNode = null; this.render(); },
  },
});

const JM_DEFS = `<defs><filter id="jmGlow" x="-100%" y="-100%" width="300%" height="300%"><feGaussianBlur stdDeviation="2" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter></defs>`;
const JM_IMG = `<image href="img/jm_body.webp?v=4" x="0" y="-132" width="400" height="800"/>`;

/* 修炼 · 经脉页面：人体 + 6 条主脉 36 个光点；点光点进光点页 */
G.jingmaiView = function () {
  if (this.jmNode !== null && this.jmNode !== undefined && this.jmNodes()[this.jmNode]) return this.jmJxNode === this.jmNode ? this.jmJxView(this.jmNode) : this.jmNodeView(this.jmNode);
  const ly = this.jmLy(), xn = this.jmXN(), lines = [], dots = []; let k = 0;
  this.jmList().forEach(m => { const N = m.nodes || [];
    N.forEach((n, j) => { const id = k++; let sum = 0; for (let x = 0; x < xn; x++) sum += this.jmGet(id, x);
      const f = sum / (xn * ly), on = sum > 0;
      if (j > 0) { const q = N[j - 1]; lines.push(`<line x1="${q.x}" y1="${q.y}" x2="${n.x}" y2="${n.y}" stroke="${m.color}" stroke-opacity="0.5" stroke-width="1.6" filter="url(#jmGlow)"/>`); }
      dots.push(`<g class="jm-pt" onclick="G.openJmNode(${id})"><circle cx="${n.x}" cy="${n.y}" r="12" fill="transparent"/>
        <circle cx="${n.x}" cy="${n.y}" r="${4.5 + f * 1.5}" fill="${on ? m.color : "#2a2018"}" fill-opacity="${on ? 0.55 + f * 0.45 : 0.9}" stroke="${m.color}" stroke-width="1.4" filter="url(#jmGlow)"/></g>`); }); });
  return `<div class="jm-card"><div class="jm-stage"><svg viewBox="25 -50 350 700" preserveAspectRatio="xMidYMid slice" class="jm-svg">${JM_DEFS}${JM_IMG}<g>${lines.join("")}</g><g>${dots.join("")}</g></svg>
    <button class="sm jm-swap" onclick="G.openJmSwap()">灵液兑换</button>
    ${this.jmCostBar()}</div>
    ${this.jmSumTxt()}
    <div class="btns jm-btns"><button onclick="G.openJingmai(false)">返回</button></div></div>`;
};

/* 修炼页身前光球里的小经脉人体（冲过的光点亮起） */
G.jmMini = function () {
  const xn = this.jmXN(), ly = this.jmLy(), L = [], D = []; let k = 0;
  this.jmList().forEach(m => { const N = m.nodes || []; N.forEach((n, j) => { const id = k++; let sum = 0; for (let x = 0; x < xn; x++) sum += this.jmGet(id, x);
    if (j > 0) L.push(`<line x1="${N[j - 1].x}" y1="${N[j - 1].y}" x2="${n.x}" y2="${n.y}" stroke="${m.color}" stroke-width="4" stroke-opacity=".7"/>`);
    D.push(`<circle cx="${n.x}" cy="${n.y}" r="9" fill="${sum ? m.color : "#fff3c8"}" fill-opacity="${sum ? 1 : .55}"/>`); }); });
  return `<svg class="cult-jm" viewBox="20 20 360 430" preserveAspectRatio="xMidYMid meet">${JM_IMG}${L.join("")}${D.join("")}</svg>`;
};

G.jmCostBar = function () {
  const dan = this.jmDan(), lq = this.jmLyNeed(), qx = this.jmQxNeed(), hd = this.smCount("cmd"), hl = this.smCount("lingye"), hq = +this.s.bodyExp || 0;
  return `<div class="jm-cost"><span><img src="${DATA.smIcon("cmd")}" alt="">${DATA.smName("cmd")} <b class="${hd >= dan ? "" : "q5"}">${U.fmt(hd)}/${dan}</b></span><span><img src="${DATA.smIcon("lingye")}" alt="">灵液 <b class="${hl >= lq ? "" : "q5"}">${U.fmt(hl)}/${U.fmt(lq)}</b></span><span>气血 <b class="${hq >= qx ? "" : "q5"}">${U.fmt(hq)}/${U.fmt(qx)}</b></span></div>`;
};

G.jmSumTxt = function () {
  const en = id => (DATA.elById[id] || {}).name || id, t = [], c = this.jmGfCut(), d = this.jmEl("elDmg"), r = this.jmEl("elCut");
  if (c) t.push(`功法修炼时间 -${U.num(c)}%`);
  const sp = this.jmSpdPct(); if (sp) t.push(`修炼、炼体速度 +${U.num(sp)}%`);
  for (const k in d) t.push(`${en(k)}伤害 +${U.num(d[k])}%`);
  for (const k in r) t.push(`受${en(k)}伤害 -${U.num(Math.min(100, r[k]))}%`);
  return t.length ? `<p class="desc jm-info" style="text-align:center">经脉：${t.join(" · ")}</p>` : "";
};

G.jmNodeInfo = function (node) {   // 只显示开启需要的境界；冲满效果生效后在「已增加属性」里显示
  const rq = this.jmReq(node), r = this.s.mortal ? -1 : this.r();
  return rq >= 0 ? `<p class="desc jm-info" style="text-align:center">开启需要 <b class="${r >= rq || this.jmStarted(node) ? "" : "q5"}">${DATA.realmLabel(rq)}</b></p>` : "";
};

/* 光点页圈下方：这个光点 10 个穴位已经加了多少属性（每系抗性单独一项） */
G.jmNodeStats = function (node) {
  const ly = this.jmLy(), cur = {}, max = {}, ord = [];
  for (let x = 0; x < this.jmXN(); x++) { const k = this.jmXue(node, x)[1]; if (!k) continue; if (!(k in max)) { ord.push(k); cur[k] = 0; max[k] = 0; }
    const v = this.jmVal(node, x); cur[k] += this.jmGet(node, x) * v; max[k] += ly * v; }
  for (let j = 0; j < this.jmInList().length; j++) { const v = this.jmInGet(node, j).v || {}; for (const k in v) { if (!(k in cur)) { ord.push(k); cur[k] = 0; } cur[k] += +v[k] || 0; } }   // 中间 2 个窍穴
  { const J = this.jmJxGet(node); for (const sp in J) { const g = this.jmJxMaskGain(J[sp]); for (const k in g) { if (!(k in cur)) { ord.push(k); cur[k] = 0; } cur[k] += g[k]; } } }   // 精血炼化
  const t = ord.filter(k => cur[k] > 0).map(k => [this.jmStatName(k), U.num(cur[k])]);   // 加 0 的不显示
  // 穴位冲满的修炼/练体速度、光点全部冲满的效果：实际生效了才显示
  const X = this.s.jmx || {}; let sc = 0, sb = 0; for (let x = 0; x < this.jmXN(); x++) { const v = X[node * this.jmXN() + x]; if (v) { sc += +v[0] || 0; sb += +v[1] || 0; } }
  if (sc) t.push(["修炼速度", U.fmt(sc)]); if (sb) t.push(["练体速度", U.fmt(sb)]);
  if (this.jmCur(node) >= this.jmXN()) { const en = id => (DATA.elById[id] || {}).name || id, c = this.jmCutOf(node), ed = this.jmElOf(node, "elDmg"), ec = this.jmElOf(node, "elCut");
    { const p = +(CFG.jingmai || {}).NODE_SPD_PCT || 0; if (p) t.push(["修炼、炼体速度", `+${U.num(p)}%`]); }
    if (c) t.push(["功法修炼时间", `-${U.num(c)}%`]); if (ed) t.push([`${en(ed[0])}属性伤害`, `${U.num(ed[1])}%`]); if (ec) t.push([`受到${en(ec[0])}属性伤害`, `-${U.num(ec[1])}%`]); }
  if (!t.length) return "";
  return `<div class="jm-nst"><div class="jm-nst-t">已增加属性</div><div class="jm-nst-g">${t.map(([a, b]) => `<span>${a} <b>${b}</b></span>`).join("")}</div></div>`;
};

/* 光点页：10 个穴位围成一圈，点穴位冲穴（不显示每个穴位加什么属性） */
G.jmNodeView = function (node) {
  const d = this.jmNodes()[node], ly = this.jmLy(), xn = this.jmXN(), cur = this.jmCur(node), col = d.m.color;
  const pts = []; for (let x = 0; x < xn; x++) { const a = -Math.PI / 2 + x * 2 * Math.PI / xn; pts.push([200 + 165 * Math.cos(a), 200 + 165 * Math.sin(a)]); }   // 外圈半径 165
  const lines = [], dots = [], rq = this.jmReq(node), st = this.jmStarted(node), rr = this.s.mortal ? -1 : this.r(),
    can = cur < xn && (st || ((rq < 0 || rr >= rq) && this.jmUsed() < this.jmCap())) && this.smCount("cmd") >= this.jmDan() && this.smCount("lingye") >= this.jmLyNeed() && (+this.s.bodyExp || 0) >= this.jmQxNeed();   // 物品够才闪（用户定）
  for (let x = 0; x < xn; x++) { const [px, py] = pts[x], nm = this.jmXue(node, x)[0], lv = this.jmGet(node, x), on = lv >= ly, nx = x === cur;
    if (x > 0) { const [qx, qy] = pts[x - 1], lit = this.jmGet(node, x - 1) >= ly && lv > 0;
      lines.push(`<line x1="${qx}" y1="${qy}" x2="${px}" y2="${py}" stroke="${lit ? col : "#c8a878"}" stroke-opacity="${lit ? 1 : 0.25}" stroke-width="${lit ? 3 : 1.5}"${lit ? ` filter="url(#jmGlow)"` : ""}/>`); }
    dots.push(`<g class="jm-pt${nx ? " nx" : ""}${nx && can ? " fl" : ""}" onclick="G.openJmXue(${node},${x})"><circle cx="${px}" cy="${py}" r="26" fill="transparent"/>
      <circle cx="${px}" cy="${py}" r="${nx ? 13 : 11}" fill="${on || lv ? col : "#3a3028"}" fill-opacity="${on ? 1 : lv ? 0.4 + lv / ly * 0.5 : 1}" stroke="${on || nx ? "#fff" : "#a89070"}" stroke-width="${nx ? 2 : 1.2}"${on || nx || lv ? ` filter="url(#jmGlow)"` : ""}/>
      <text x="${px}" y="${py + 30}" class="jm-xn">${nm}</text><text x="${px}" y="${py + 46}" class="jm-xs">${lv}/${ly}</text></g>`); }
  const inOk = this.jmInOk(node), inn = this.jmInList().map((X, j) => { const px = j ? 288 : 112, py = 200, o = this.jmInGet(node, j), cn = X.cost === "bodyExp" ? "气血" : "修为",
      ok = inOk && (+this.s[X.cost === "bodyExp" ? "bodyExp" : "exp"] || 0) >= this.jmInCost(node, j) && this.smCount("lingye") >= this.jmInLy(node, j);   // 修为/气血够才闪（用户定）
    return `<g class="jm-pt${ok ? " nx fl" : ""}" onclick="G.jmInOpen(${node},${j})"><circle cx="${px}" cy="${py}" r="24" fill="transparent"/>
      <circle cx="${px}" cy="${py}" r="12" fill="${o.n ? col : "#3a3028"}" fill-opacity="${o.n ? 0.9 : 1}" stroke="${ok ? "#fff" : "#a89070"}" stroke-width="${ok ? 2 : 1.2}"${o.n || ok ? ` filter="url(#jmGlow)"` : ""}/>
      <text x="${px}" y="${py + 30}" class="jm-xn">${X.name}</text><text x="${px}" y="${py + 46}" class="jm-xs">${o.n} 层</text><text x="${px}" y="${py + 61}" class="jm-xs">消耗${cn} ${U.fmt(this.jmInCost(node, j))}</text>${this.jmInLy(node, j) ? `<text x="${px}" y="${py + 76}" class="jm-xs">灵液 ${U.fmt(this.jmInLy(node, j))}</text>` : ""}</g>`; }).join("");
  return `<div class="jm-card"><div class="jm-stage${this._jmFx && Date.now() - this._jmFx < 1000 ? " fx" : ""}">
    <div class="jm-ringbox"><svg viewBox="-10 20 420 420" preserveAspectRatio="xMidYMid meet" class="jm-svg jm-ring">${JM_DEFS}
      <g class="jm-pt" onclick="G.openJmJx(${node})"><circle cx="200" cy="215" r="52" fill="${col}" fill-opacity="0.12" filter="url(#jmGlow)"/><text x="200" y="204" class="jm-cn">${d.n.name}</text><text x="200" y="228" class="jm-xs">${d.m.name}</text><text x="200" y="246" class="jm-xs">精血 ${this.jmJxCnt(node)}/${DATA.jxSp.length * 4}</text></g>
      <g transform="translate(0,15)">${lines.join("")}${dots.join("")}${inn}</g></svg>${this.jmNodeStats(node)}</div>
    <div class="ys-pow"><span>${d.m.name}</span><b>${d.n.name}</b></div>
    <button class="sm jm-swap" onclick="G.openJmSwap()">灵液兑换</button></div>
    ${this.jmNodeInfo(node)}
    <div class="btns jm-btns"><button onclick="G.openJmNode(null)">返回</button></div></div>`;
};

/* 点外圈穴位：弹窗显示这个穴位已增加的属性、冲满后的额外速度、冲一层的消耗（带图），当前穴位可在弹窗里冲（2026-12-29 用户定） */
G.openJmXue = function (node, x) {   // 名字以 open 开头：服务器操作返回后 refreshOpenModal 会重画，消耗和剩余实时更新（2026-12-30）
  node = Math.floor(+node); x = Math.floor(+x); const d = this.jmNodes()[node]; if (!d || x < 0 || x >= this.jmXN()) return;
  const ly = this.jmLy(), cur = this.jmCur(node), [nm, k] = this.jmXue(node, x), lv = this.jmGet(node, x), v = this.jmVal(node, x), full = lv >= ly;
  const fx = (this.s.jmx || {})[node * this.jmXN() + x];
  const t = [[this.jmStatName(k), U.num(lv * v)]]; if (fx) { t.push(["修炼速度", U.fmt(+fx[0] || 0)]); t.push(["练体速度", U.fmt(+fx[1] || 0)]); }   // 同光点页「已增加属性」样式
  const st = `<div class="jm-nst pop"><div class="jm-nst-t">已增加属性</div><div class="jm-nst-g">${t.map(([a, b]) => `<span>${a} <b>${b}</b></span>`).join("")}</div></div>`;
  const cell = (src, have, need, name) => `<div class="cpk-mat${have >= need ? "" : " lack"}"><img src="${src}" alt=""><b>${name}</b><span>${U.fmt(have)}/${U.fmt(need)}</span></div>`;
  let body = "", btn = "";
  if (full) body = `<p class="desc">已冲满 ${ly} 层。</p>`;
  else if (x > cur) body = `<p class="desc">需先冲满「${this.jmXue(node, cur)[0]}」。</p>`;
  else { const dan = this.jmDan(), lq = this.jmLyNeed(), qx = this.jmQxNeed(), hd = this.smCount("cmd"), hl = this.smCount("lingye"), hq = +this.s.bodyExp || 0;
    body = `<p class="zf-cost-t">冲第 ${lv + 1} 层消耗</p><div class="cpk-mats zf-cost">${cell(DATA.smIcon("cmd"), hd, dan, DATA.smName("cmd"))}${cell(DATA.smIcon("lingye"), hl, lq, "灵液")}${cell(DATA.iconImg("nav_body"), hq, qx, "气血")}</div>`;
    btn = `<button class="primary" onclick="G.jmOpen(${node},${x})" ${hd >= dan && hl >= lq && hq >= qx ? "" : "disabled"}>冲穴</button>`; }
  this.modal(`<h2>${nm}<small> ${lv} / ${ly} 层</small></h2>${st}${body}<div class="btns">${btn}<button onclick="G.closeModal()">关闭</button></div>`);
};

/* 精血炼化页（光点页点中间的圆进入）：196 种精血（东西南北域首领），每种四个品质在本光点各吸收一次；名字下两排显示本光点这种精血已加的属性（没吸收显示 0）；右边「吸收」选品质 */
G.jmJxView = function (node) {
  const d = this.jmNodes()[node], J = this.jmJxGet(node), Q = DATA.JX_Q, K = Object.keys((this.jmJx().GAIN) || {});
  const r1 = K.filter(k => !k.startsWith("res_")), r2 = K.filter(k => k.startsWith("res_"));
  const rows = DATA.jxOrder.map(sp => { const nm = DATA.jxNm[sp], m = J[sp] | 0, g = this.jmJxMaskGain(m), done = Q.filter((x, q) => m & (1 << q)), top = done.length ? Q.indexOf(done[done.length - 1]) : 0;
    const L = ks => ks.map(k => `<span>${this.jmStatName(k)} <b>${U.num(g[k] || 0)}</b></span>`).join("");
    return `<div class="line jx-row"><div>${DATA.li(DATA.smIcon("jx", sp * 4 + top))}<div class="jx-nm">${nm}${done.length ? `<small class="q4">${done.map(x => x[0]).join("")}</small>` : ""}<div class="jx-st">${L(r1)}</div><div class="jx-st">${L(r2)}</div></div></div>
      <div>${m === 15 ? `<b class="q4">已吸收</b>` : `<button class="sm" onclick="G.openJmJxPick(${node},${sp})">吸收</button>`}</div></div>`; });
  return `<div class="jm-card"><div class="card jx-card"><h3>${d.n.name} · 精血炼化<small>已吸收 ${this.jmJxCnt(node)} / ${DATA.jxSp.length * 4}</small></h3>
    <div class="jx-list">${rows.join("")}</div></div>
    <div class="btns jm-btns"><button onclick="G.openJmJx(null)">返回</button></div></div>`;
};
/* 点「吸收」：只显示这种精血的四个品质，没吸收过的品质可以吸收 */
G.openJmJxPick = function (node, sp) {
  node = Math.floor(+node); sp = Math.floor(+sp); const nm = DATA.jxNm[sp]; if (nm === undefined) return;
  const ok = this.jmInOk(node), rows = DATA.JX_Q.map((qn, q) => { const ft = sp * 4 + q, c = this.smCount("jx", ft), had = this.jmJxHas(node, sp, q);
    return `<div class="line${c || had ? "" : " dimrow"}"><div>${DATA.li(DATA.smIcon("jx", ft))}${DATA.smName("jx", ft)}<small>拥有 ${U.fmt(c)} · ${this.jmJxTxt(q)}</small></div>
      <div>${had ? `<b class="q4">已吸收</b>` : `<button class="sm" onclick="G.closeModal();G.jmJxRefine(${node},${sp},${q})" ${c && ok ? "" : "disabled"}>吸收</button>`}</div></div>`; }).join("");
  this.modal(`<h2>${nm}精血</h2><div class="runlist">${rows}</div><div class="btns"><button onclick="G.closeModal()">关闭</button></div>`);
};
