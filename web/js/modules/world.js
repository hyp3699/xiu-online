/* =====================================================================
 * 模块：世界（六界：凡界 仙界 魔界 冥界 神界 天外天；凡界一直开放，仙魔冥神按 config/worldmaps.js 的 open 开放，天外天未开放）
 * 凡界 9 张地图（练气 → 渡劫），仙魔冥神每界 10 张；每张分 东 西 南 北 四个区域。另有地图格子游历、灵矿、隐世宗门、秘境 / 灵地、元婴出窍、坊市 / 功德司、战斗
 * ---------------------------------------------------------------------
 * 每个区域的 普通怪 / 精英怪 / 首领 属性在 config/mobs.js 单独设置。
 * 历练：和自动探索一样走 TIME 步，但只走一次；走完且没战败 = 通过，解锁该区域的自动探索。
 * 自动探索：每次 TIME 步，每步 STEP_SEC 秒（config/explore.js）；普通怪 MONSTERS、精英怪 ELITES、灵药 HERB、矿脉 ORE 个数按配置随机，
 *   最后一步遇到首领，其余无事发生（顺序随机）。怪物掉 灵石、药材、矿石（不掉丹药、装备）。
 *   历练、自动探索期间都不能修炼（元婴出窍可以）。
 * 战斗：速度高者先手，判闪避、暴击；法术栏法术轮流施放（耗法力），不足时普通攻击；战败只丢本次收获。
 *   减免公式见 config/battle.js 的 FORMULA："sub" 时 法术 / 法宝伤害 = 威力 − (对方防御 × RES_RATE + 对方该系抗性 × RES_EL_RATE)，普通攻击 = 攻击 − 防御 × DEF_RATE；"ratio" 按比例减免。
 *   怪物也有法力、六系抗性、法术和法宝（见 config/mobs.js 的 mobs.magic）。
 *   一次探索中获得的东西先记下，走完后一起放进背包；
 *   生命、法力不低于战斗设置的「继续探索」就继续下一次，不够就原地休养到够了再自动继续；离线也继续。
 *   探索信息栏显示每一步发生的事，每秒刷新。
 * 秘境（config/mijing.js）：历练探索时有几率发现；每处每天进一次，先历练通过才能自动探索；探索中 x.mj = 秘境序号、x.queue = 一键探索还没走的秘境。
 * 灵地（config/lingdi.js）：和秘境共用同一套（mjXxx 函数多一个参数 k = "ld"）；探索中 x.mk = "ld"、x.mj = 灵地序号；存档 s.ld。
 * 数值在 js/config/ 下：mobs.js、explore.js、drops.js、mijing.js、lingdi.js、youli.js、yinshi.js 等。
 * ===================================================================== */
G.module({
  id: "world",
  tab: "world",

  /* explore：历练 / 自动探索中
   *   { map 地图序号, reg 区域序号(0东 1西 2南 3北), once 是否历练, start 本次开始时间, step 已走步数, count 已完成次数,
   *     loot 本次收获 { stone, mats: { "herb|名字": {kind,name,g,n} } }（秘境另有 hx、sm，自定义物品 cu）,
   *     ev 本次事件列表（最新在前）, last 上一次结算文字 } */
  // trainedR：已历练通过的区域（地图序号 × 4 + 区域序号）
  // mj：秘境 { found 已发现, trained 已历练通过, day 日期, used { 秘境序号: 今天已进次数 } }；ld：灵地，格式同 mj
  defaults: () => ({ explore: null, trainedR: [], lastRun: null, mj: { found: [], trained: [], day: "", used: {} }, ld: { found: [], trained: [], day: "", used: {} }, grids: {}, gridDay: null, ybEaten: {}, ylGot: {}, ysPos: null, ysFav: {}, ysTask: null, ysSt: {}, stEq: [], lk: {}, lkAt: 0, lkF: 0 }),

  // 每 10 秒（以及在线时每秒）推进探索
  tick() { this.bankDaily(); this.advanceExplore(); this.lkSettle(); },   // bankDaily：钱庄每天北京晚上 8 点扣本息   // 灵矿按时间进灵石（fastsim.js 把下次结算时刻算成事件）

  api: {
    openAdmin(on) {
      this.adminPage = !!on; this.giftPage = false; this.accPage = false;
      if (on) API.adminInfo().then(j => { this.adminInfo = j; this.render(); }).catch(() => {});
      this.render();
    },

    setHall(h) { this.hallSel = h; this.render(); },
    setWHall(h) { if (h) this.wsSave(); this.hallSel = h; this.render(); if (h) this.viewScroll(0); else this.wsBack(); },
    // 地图卷轴：点进一张图或左下角的 灵地 / 悟道碑 前记住滑到哪，返回时回到原位置（用户定）
    wsSave() { if (typeof document === "undefined") return; const v = document.getElementById("view"); if (v && v.querySelector(".wscroll")) (this._wsTop = this._wsTop || {})[this.worldId || "fan"] = v.scrollTop; },
    wsBack() { const y = (this._wsTop || {})[this.worldId || "fan"]; if (y == null) return this.viewScroll(this.mapRev(this.worldId || "fan") ? -1 : 0);
      this._vsT = 0; this.viewScroll(y); if (typeof document !== "undefined") { const v = document.getElementById("view"); [80, 300, 800].forEach(ms => setTimeout(() => { if (v && !this.mapPage && v.scrollTop < y - 4) v.scrollTop = y; }, ms)); } },
    // 一张地图的东西南北四域（历练 / 探索 / 出窍）
    regionsCard(sel, noTitle) {
      if (this.lkMap(sel)) {   // 凡界（用户定）：每张图一整幅地图 img/map/fm_<图>.webp（风格随图名），东西南北四域 + 正中灵矿各自是独立按钮；点域进去还是各自的格子图
        const Q = ["dong", "xi", "nan", "bei"], lv = this.lkLv(sel), fi = ((DATA.worldMapIdx || {}).fan || []).indexOf(sel);
        const rows = DATA.regionDirs.map((d, r) => this.rgTile(sel, r, "q-" + (Q[r] || "dong"), true)).join("");
        const lk = `<button class="rglk" onclick="G.openLk(${sel},'')"><img src="${DATA.iconImg("stone")}" alt=""><b>灵矿</b><small>${!this.lkEnter(sel) ? "未开启" : !this.lkOwned(sel) ? "有守卫" : lv + " 级"}</small></button>`;
        return `<div class="card rgcard rgmapc">${noTitle ? "" : `<h3>${DATA.maps[sel].name}</h3>`}<div class="rgmap" style="background-image:url(img/map/fm_${fi < 0 ? 0 : fi}.webp)">${rows}${lk}</div></div>`;
      }
      const rows = DATA.regionDirs.map((d, r) => this.rgTile(sel, r)).join("");   // 四界：四域图片格子
      return `<div class="card rgcard">${noTitle ? "" : `<h3>${DATA.maps[sel].name}</h3>`}<div class="rggrid">${rows}</div></div>`;
    },
    // 一个域的图片格子（历练 / 探索按钮）；出窍不在这里开：统一用六界图左上「元婴出窍」（openRunList）
    rgTile(sel, r, cls, spot) {   // spot：凡界整图上的一块（不放域图片，整块可点进格子图）
      const s = this.s, map = DATA.maps[sel], lock = !this.realmOK(DATA.mapLockReq(sel)), unl = this.mapUnlocked(sel), tile = true, d = DATA.regionDirs[r];
      const RG = ["dong", "xi", "nan", "bei"];   // 东西南北四域图 img/map/rg_*.webp
      {
        const ok = this.isTrained(sel, r), x = s.explore && s.explore.map === sel && (s.explore.reg || 0) === r ? s.explore : null, q = s.cq && s.cq.map === sel && (s.cq.reg || 0) === r ? s.cq : null;
        const btns = lock ? `<button class="sm" disabled>需${DATA.realmLabel(DATA.mapLockReq(sel))}</button>` : !unl || !this.regionOpen(sel, r) ? `<button class="sm" disabled>未开启</button>` : `<div><button class="sm ${x && x.once ? "on" : ""}" onclick="G.toggleExplore(${sel},${r},true)">${x && x.once ? "停止" : "历练"}</button>
              <button class="sm ${x && !x.once ? "on" : ""}" onclick="G.toggleExplore(${sel},${r})" ${ok ? "" : "disabled"}>${x && !x.once ? "停止" : "探索"}</button></div>`;
        const info = `${ok ? "已通过历练" : "未历练"}${q ? " · 出窍中" : ""}`;   // 不显示首领名
        const gk = this.gridOpen(sel, r) ? ` class="rg-go" onclick="G.openGrid(${sel},${r})"` : "";   // 点区域图进地图格子（独立玩法）
        if (spot) return `<div class="rgt rgs${cls ? " " + cls : ""}${x || q ? " cur" : ""}"><div${gk ? gk.replace('class="rg-go"', 'class="rg-go rgs-hit"') : ' class="rgs-hit"'}></div><b>${d}域</b><small>${info}</small>${btns}</div>`;
        return tile ? `<div class="rgt${cls ? " " + cls : ""}${x || q ? " cur" : ""}"><img${gk} src="img/map/rg_${map.w === "fan" ? "" : map.w + "_"}${RG[r] || "dong"}.webp" alt=""><b>${d}域</b><small>${info}</small>${btns}</div>`
          : `<div class="line"><div>${d}域<small>${info}</small></div>${btns}</div>`;
      }
    },
    /* ---------- 地图格子（config/youli.js）：每域一张 N×N 格子图，和历练 / 探索 / 出窍无关
     * 点任意格子 = 游历一次（可重复点同一格），每天共 DAILY 次（北京时间 0 点重置），每次按 W 几率得一种：灵石、本图药材、本图矿石、火髓、宝物、游历功法
     * 存档 s.grids["地图_区域"] = { p 上次游历的格子, v 已点亮 }；s.gridDay = { day 日期, n 今日已游历次数, last 上次收获文字, rec 旧版今日记录 }；s.ylGot 已获机缘（永久，只记宝物、功法）
     * 宝物服用：s.ybEaten["种类|级"] = 已服个数（data/youli.js）
     * 以后格子里放宗门遗迹、古修洞府 ---------- */
    gridCfg() { return CFG.youli || {}; },
    gridN(r) { if (r >= DATA.regionCount) return (CFG.shenjie || {}).JIE_N || 9;   // 神界界：9 × 9
      return Math.max(4, Math.min(30, this.gridCfg().N || 9)); },
    gridJie(r) { return r >= DATA.regionCount; },   // 神界界格子：用小世界令牌走，不算每日游历次数、没有快速游历和已获机缘
    gridDaily() { const d = this.gridCfg().DAILY; return d === undefined ? 30 : d; },
    gridOpen(a, r) { if (r >= DATA.regionCount) return !!DATA.maps[a] && DATA.maps[a].w === "shen" && r < DATA.regionCount + 8 && this.gridOpen(a, (r - DATA.regionCount) >> 1);   // 神界每域 2 界（shenjie.js sjGr）：本域开了就能进
      return !!DATA.maps[a] && r >= 0 && r < DATA.regionCount && this.realmOK(DATA.mapLockReq(a)) && this.mapUnlocked(a) && this.regionOpen(a, r); },
    gridName(a, r) { return r >= DATA.regionCount && this.sjGrName ? this.sjGrName(a, r) : DATA.regionName(a, r); },   // 神界界格子名
    gridToday() {
      const s = this.s, day = this.bjDay();
      if (!s.gridDay || s.gridDay.day !== day) s.gridDay = { day, n: 0, last: "", rec: [] };
      return s.gridDay;
    },
    // 游历：点格子 i（服务器动作）
    gridYouli(a, r, i) {
      a = Number(a); r = Number(r); i = Number(i);
      const N = this.gridN(r);
      if (!Number.isInteger(a) || !Number.isInteger(r) || !Number.isInteger(i) || i < 0 || i >= N * N) throw new Error("格子不存在");
      if (!this.gridOpen(a, r)) throw new Error("该区域尚未开启");
      if (this.gridJie(r)) {   // 神界界：每走一格耗小世界令牌
        if (i === this.sjSxCell(r) && this.sjSxSeen(a, r)) return this.log("中间是神像，点神像查看 / 升级。", "sys");   // 神像格：发现后不走、不耗令牌
        const c = (CFG.shenjie || {}).JIE_LP || 1, o = this.sjJieG(a, r), known = this.gridJieKnown(a, r, i);   // 已发现的怪（打输过）：直接打，不耗令牌（用户定）
        if (this.tribBusy && this.tribBusy()) return this.log("渡劫中，不能进界探索。", "sys");   // 同灵矿守卫：界里可能遇怪，渡劫中战死会扣修为 / 跌境界（不耗令牌）
        if (!known) {
          if (this.smCount("sjlp") < c) { this.log(`${DATA.smName("sjlp")}不足（每步消耗 ${c} 个），去愿力祠兑换。`, "sys"); return; }
          this.takeSm("sjlp", c);
        }
        if (o.m.includes(i) && !o.k.includes(i)) {   // 怪物格：打赢才算走到、计入征服度
          const R0 = (r - DATA.regionCount) >> 1, m = this.makeJieMob(a, R0, r, i);
          const res = this.battle(m, { foe: m.boss ? "boss" : m.elite ? "elite" : "mob", useSet: true, syDie: 1 }), nm = String(m.name).replace(/^精英·/, "");
          this.playBattle(res.detail, `${this.gridName(a, r)} · ${nm}`, res.win ? "胜利" : "失败", !!res.win, []);
          if (!res.win) {   // 打输：这格怪物标在地图上（点亮格子，不发奖励），以后点它直接打
            const g0 = this.s.grids[a + "_" + r]; if (!Array.isArray(g0.v)) g0.v = []; if (!g0.v.includes(i)) g0.v.push(i);
            this.log(`在${this.gridName(a, r)}遭遇${nm}，${res.timeout ? `${res.rounds} 回合未能击败` : "不敌退走"}。怪物已标在地图上，之后点它可直接挑战。`, "bad"); this.dirty(); this.render(); return; }
          o.k.push(i); this.s.kills = (this.s.kills || 0) + 1;
          const SC = CFG.shenjie || {}, YL = SC.JIE_YL || [300, 500], ys = (SC.JIE_YL_STEP || 0) * (this.sjWi ? this.sjWi(a) : DATA.maps[a].wi || 0);
          const yl = U.rand(YL[0] + ys, YL[1] + ys); this.s.yuanli = (this.s.yuanli || 0) + yl;   // 界里打怪给愿力
          const t0 = this.gridOnce(a, r, i), txt = `愿力 ${U.fmt(yl)}` + (t0 ? "、" + t0 : ""), done = o.k.length >= o.m.length;
          this.log(`击败${nm}（${this.sjJiePct(a, r)}），获得${txt}。${done ? `${this.gridName(a, r)}已占领，可以升级神像。` : ""}`, "gold"); this.dirty(); this.render(); return;
        }
        const txt = this.gridOnce(a, r, i);
        if (i === this.sjSxCell(r)) { this.log(`探索${this.gridName(a, r)}，发现了神像！获得${txt}。`, "gold"); this.dirty(); this.render(); return; }   // 神像要探索一次才显示（用户定）
        this.log(`探索${this.gridName(a, r)}，获得${txt}。`, "gold"); this.dirty(); this.render(); return;
      }
      const d = this.gridToday();
      if (d.n >= this.gridDaily()) { this.log(`今日游历次数已用完（${this.gridDaily()} 次）。`, "sys"); return; }
      d.n++;
      d.last = this.gridOnce(a, r, i);
      this.log(`游历${this.gridName(a, r)}，获得${d.last}。`, "gold");
      this.dirty(); this.render();
    },
    // 界里每格怪物固定一种（名字 / 图片）：本图 monsters 里按 (地图, 界, 格) 固定挑
    gridJieMobIdx(a, r, i) { const L = (DATA.maps[a] || {}).monsters || []; return L.length ? (((a * 7919 + r * 104729 + i * 1299709) >>> 0) % L.length) : -1; },
    gridJieMobName(a, r, i) { const k = this.gridJieMobIdx(a, r, i); return k >= 0 ? DATA.maps[a].monsters[k] : ""; },
    // 界里已发现（格子亮着）但还没打败的怪
    gridJieKnown(a, r, i) { const g = (this.s.grids || {})[a + "_" + r]; return !!(g && Array.isArray(g.v) && g.v.includes(i) && Array.isArray(g.m) && g.m.includes(i) && !(g.k || []).includes(i)); },
    // 界里的怪：所属域 JIE_MOB_KIND（默认首领）属性 × sjJieMobMul（JIE_MOB_PCT，90% ~ 126%），名字用本图普通怪名
    makeJieMob(a, R0, r, i) {   // 第一次进入时随机一次、以后固定（用户定）：属性按平均值 × 存档种子定死的浮动，属性 / 秘法 / 天赋 / 加的神通读存档 o.fx
      const SC = CFG.shenjie || {}, kind = SC.JIE_MOB_KIND || "boss", f = this.sjJieMobMul ? this.sjJieMobMul(a, r, i) : 1, fx = ((this.sjJieG(a, r).fx || {})[i]) || {};
      let x = (fx.sd || (a * 977 + r * 131 + i * 7 + 1)) >>> 0;
      const sr = () => { x = (x + 0x6D2B79F5) >>> 0; let t = x; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
      const wn = DATA.mobWn(a), rk = k => { const R = DATA.mobRandOf(k, wn, kind); return (R[0] + sr() * (R[1] - R[0])) * DATA.mobMapRate(k, a); };
      const R = DATA.region(a, R0), t = R && R._t && R._t[kind], b = t ? DATA.mobStats(t, DATA.mobCrit(DATA.MOB_KIND[kind])) : DATA.mobMeet(R, kind), v = (y, k) => y * rk(k) * f;
      const r0 = b.resEl || b.res, res = {};
      for (const e of DATA.elements) res[e.id] = (r0 && typeof r0 === "object" ? +r0[e.id] || 0 : +r0 || 0) * f * rk("res_" + e.id);
      const stl = (b.stl || []).map(z => z.slice()); if (Array.isArray(fx.st) && fx.st[0] && !stl.some(z => z[0] === fx.st[0])) stl.push(fx.st.slice());   // 首领原有神通 + 再加一种
      const m = this.addMagic({ name: this.gridJieMobName(a, r, i), mapA: a, Lm: R.L, kind, boss: kind === "boss", elite: kind === "elite", elKey: "",
        hp: v(b.hp, "hp"), atk: v(b.atk, "atk"), def: v(b.def, "def"), speed: v(b.speed, "speed"), hit: v(b.hit, "hit"), dodge: v(b.dodge, "dodge"), mana: v(b.mana, "mana"), res, manaBr: b.manaBr, L: b.L, crit: b.crit, stl }, kind, { el: fx.el || undefined, res });
      if (Array.isArray(fx.mf)) m.mf = fx.mf.slice();
      if (Array.isArray(fx.tf)) m.tfFix = fx.tf.slice();
      m.a = a; return m;
    },
    // 快速游历：一次用完今日剩余次数，优先点亮还黑着的格子（都亮了就随机）
    gridQuick(a, r) {
      a = Number(a); r = Number(r);
      if (!Number.isInteger(a) || !Number.isInteger(r) || !this.gridOpen(a, r)) throw new Error("该区域尚未开启");
      if (this.gridJie(r)) throw new Error("界里不能快速游历");
      const d = this.gridToday(), left = this.gridDaily() - d.n, N = this.gridN();
      if (left <= 0) { this.log(`今日游历次数已用完（${this.gridDaily()} 次）。`, "sys"); return; }
      const RS = [r], got = [];
      for (let k = 0; k < left; k++) {
        const dark = [], every = [];
        for (const rr of RS) { const g = (this.s.grids || {})[a + "_" + rr], lit = new Set(g && Array.isArray(g.v) ? g.v : []);
          for (let i = 0; i < N * N; i++) { every.push([rr, i]); if (!lit.has(i)) dark.push([rr, i]); } }
        const [r1, i1] = U.pick(dark.length ? dark : every);
        d.n++; got.push(this.gridOnce(a, r1, i1));
      }
      d.last = got.join("、");
      this.log(`快速游历${this.gridName(a, r)} ${left} 次，获得${d.last}。`, "gold");
      this.dirty(); this.render();
    },
    // 游历一格：点亮格子、发奖励、记进今日「已获机缘」，返回收获文字（不扣次数）
    gridOnce(a, r, i) {
      const loot = this.newLoot();
      const s = this.s, N = this.gridN(r), C = this.gridCfg();
      if (!s.grids || typeof s.grids !== "object") s.grids = {};
      const gk = a + "_" + r, g0 = s.grids[gk] && typeof s.grids[gk] === "object" ? s.grids[gk] : {};
      const lit = Array.isArray(g0.v) ? g0.v.filter(n => Number.isInteger(n) && n >= 0 && n < N * N) : (Number.isInteger(g0.p) ? [g0.p] : []);
      if (!lit.includes(i)) lit.push(i);
      s.grids[gk] = Object.assign({}, g0, { p: i, v: lit });   // 保留界的怪物 / 征服 / 神像（m k sx）；p = 上次游历的格子，v = 已点亮（游历过）的格子
      this.ysEnsure();
      const R = (v, lo, hi) => Array.isArray(v) ? U.rand(v[0], v[1]) : v === undefined ? U.rand(lo, hi) : v;
      const pool = DATA.mapPool(a);
      // 每次只随机得一种（按 config/youli.js 的 W 几率）：灵石 / 本图药材 / 本图矿石 / 火髓 / 宝物 / 游历功法
      const W = C.W || {}, w = (k, d) => Math.max(0, W[k] === undefined ? d : +W[k] || 0);
      const gfIds = DATA.ylGfIds(a, r >= DATA.regionCount ? (r - DATA.regionCount) >> 1 : r).filter(id => !this.ylGfOwned(id)), grades = DATA.ybGradesOf(a);
      const opts = [["stone", w("stone", 53)], ["herb", pool.herb && pool.herb.length ? w("herb", 16) : 0], ["ore", pool.ore && pool.ore.length ? w("ore", 16) : 0],
        ["hx", w("hx", 10)], ["yb", DATA.YB.length && grades.length ? w("yb", 0) : 0], ["gf", gfIds.length ? w("gf", 5) : 0]];
      let roll = Math.random() * opts.reduce((t, o) => t + o[1], 0), k = "stone";
      for (const [kk, ww] of opts) { if (ww <= 0) continue; if (roll < ww) { k = kk; break; } roll -= ww; }
      let txt, rec = null;
      if (k === "yb") { rec = { t: "yb" }; const kind = U.rand(0, DATA.YB.length - 1), g = U.pick(grades), nm = DATA.ybName(kind, g); rec.k = kind; rec.g = g;
        txt = this.bagAdd(x => x.t === "ylb" && x.k === kind && x.g === g, n => ({ t: "ylb", k: kind, g, n }), 1, `背包已满，${nm}遗失了。`) ? nm : (rec = null, `${nm}（背包已满，遗失）`); }
      else if (k === "gf") { const id = U.pick(gfIds); rec = { t: "gf", id }; const nm = `《${DATA.gongfaInfo(id, 1).name}》`;
        { const where = this.bagPutOrMail({ t: "gfb", id, n: 1 }); txt = nm + (where === "mail" ? "（传音）" : ""); } }
      else {
        if (k === "stone") loot.stone = R(C.STONE, 1000, 3000);
        else if (k === "herb") this.lootAdd(loot, U.pick(pool.herb), R(C.HERB, 50, 100));
        else if (k === "ore") this.lootAdd(loot, U.pick(pool.ore), R(C.ORE, 50, 100));
        else this.lootAdd(loot, DATA.HX, R(C.HX, 5, 20));
        txt = this.giveLoot(loot);
      }
      if (rec && !this.gridJie(r)) this.ylGotAdd(Object.assign(rec, { a, w: this.gridName(a, r) }));   // 已获机缘：只记宝物、功法（永久）
      if (!this.gridJie(r) && this.gridYbHit()) { const t2 = this.gridYbGive(a, r, grades); if (t2) txt = txt ? txt + "、" + t2 : t2; }   // 宝物单独算（用户定）
      return txt;
    },
    // 今天第几次游历出宝物：当天第一次用到时定好（YB_DAY），s.gridDay.yb = [第几次, …]
    gridYbHit() {
      const d = this.gridToday(), D = this.gridDaily();
      if (!Array.isArray(d.yb)) {
        const T = this.gridCfg().YB_DAY || [[2, 100], [3, 70], [4, 50], [5, 25]], x = Math.random() * 100;
        let k = 0; for (const [n, p] of T) if (x < p) k = Math.max(k, n);
        const slots = []; for (let n = (d.n || 1); n <= D; n++) slots.push(n);   // 本次（d.n 已加过）到最后一次
        for (let j = slots.length - 1; j > 0; j--) { const t = Math.floor(Math.random() * (j + 1)); [slots[j], slots[t]] = [slots[t], slots[j]]; }
        d.yb = slots.slice(0, k).sort((p, q) => p - q);
      }
      return d.yb.includes(d.n);
    },
    gridYbGive(a, r, grades) {
      if (!DATA.YB.length || !grades.length) return "";
      const kind = U.rand(0, DATA.YB.length - 1), g = U.pick(grades), nm = DATA.ybName(kind, g);
      if (!this.bagAdd(x => x.t === "ylb" && x.k === kind && x.g === g, n => ({ t: "ylb", k: kind, g, n }), 1, `背包已满，${nm}遗失了。`)) return `${nm}（背包已满，遗失）`;
      this.ylGotAdd({ t: "yb", k: kind, g, a, w: this.gridName(a, r) }); return nm;
    },
    // 游历功法得到过一次（已获机缘里有）/ 已学会 / 正在学 / 排队 / 背包里有：以后游历不再掉
    ylGfOwned(id) { return !!(this.ylGfGot(id) || this.s.gongfa[id] || (this.lqHas && this.lqHas("gf", id)) || this.s.bag.some(x => x && x.t === "gfb" && x.id === id)); },
    // 游历宝物：已服个数、还能服几个、属性合计（craft.js danBonus 里加）
    ybUsed(k, g) { return ((this.s.ybEaten || {})[k + "|" + g]) || 0; },
    ybLeft(k, g) { return Math.max(0, DATA.YB_MAX - this.ybUsed(k, g)); },
    ybBonus() {
      const b = {}, E = this.s.ybEaten || {};
      for (const key in E) { const [k, g] = key.split("|").map(Number), y = DATA.YB[k]; if (!y || !(E[key] > 0)) continue;
        b[y.stat] = (b[y.stat] || 0) + DATA.ybVal(k, g) * E[key]; }
      return b;
    },
    eatYb(i, n) {
      const s = this.s, it = s.bag[i]; if (!it || it.t !== "ylb" || !DATA.YB[it.k]) return;
      n = Math.min(Math.floor(+n || 1), it.n || 1, this.ybLeft(it.k, it.g));
      if (n <= 0) return this.log(`${DATA.ybName(it.k, it.g)}已达服用上限（每阶 ${DATA.YB_MAX} 个）。`, "sys");
      if (!s.ybEaten || typeof s.ybEaten !== "object") s.ybEaten = {};
      const key = it.k + "|" + it.g, nm = DATA.ybName(it.k, it.g), add = DATA.ybVal(it.k, it.g) * n;
      s.ybEaten[key] = (s.ybEaten[key] || 0) + n;
      this.log(`服下${nm} ×${n}，${DATA.ybLabel(it.k)}永久 +${U.num(add)}。`, "good");
      this.removeAt(i, n); this.closeModal(); this.after();
    },
    // 点格子：先显示「游历中」1.5 秒，再真正游历（纯界面，结算在 gridYouli）
    gridTap(a, r, i) {
      if (this._glRun) return;
      const d = this.s.gridDay;
      if (this.gridJie(r) && this.gridJieKnown(a, r, i)) return this.gridYouli(a, r, i);   // 已发现的怪：直接开打
      if (this.gridJie(r) ? this.smCount("sjlp") < ((CFG.shenjie || {}).JIE_LP || 1) : d && d.day === this.bjDay() && d.n >= this.gridDaily()) return this.gridYouli(a, r, i);
      this._glRun = { a, r, i }; this.render();
      setTimeout(() => { this._glRun = null; try { this.gridYouli(a, r, i); } finally { this.render(); } }, 1500);
    },
    // 已获机缘（永久，按地图分开）：s.ylGot["地图|yb_种类_级" / "地图|gf功法id"] = { t, k, g, id, a 地图, w 首次得自, n 本图共得几个 }；灵石材料火髓不记
    //   功法是否得到过：s.ylGot 里任意地图有这本即算（ylGfOwned）
    ylGotAdd(x) {
      const s = this.s; if (!s.ylGot || typeof s.ylGot !== "object") s.ylGot = {};
      if (!Number.isInteger(x.a)) x.a = DATA.maps.findIndex(m => m && String(x.w || "").startsWith(m.name + "·"));   // 旧记录：从「地图·X域」认出地图
      const key = x.a + "|" + (x.t === "yb" ? `yb_${x.k}_${x.g}` : "gf" + x.id), o = s.ylGot[key];
      if (o) o.n = (o.n || 0) + (x.n || 1); else s.ylGot[key] = { t: x.t, k: x.k, g: x.g, id: x.id, a: x.a, w: x.w, n: x.n || 1 };
    },
    ylGfGot(id) { const G = this.s.ylGot || {}; for (const k in G) if (G[k] && G[k].t === "gf" && G[k].id === id) return true; return false; },
    gridRecList(a) {
      const s = this.s, d = s.gridDay;
      if (d && Array.isArray(d.rec) && d.rec.length) { for (const x of d.rec) if (x && (x.t === "yb" || x.t === "gf")) this.ylGotAdd(x); d.rec = []; }   // 旧的今日记录并进来
      const G0 = s.ylGot || {}; if (Object.keys(G0).some(k => !k.includes("|"))) { s.ylGot = {}; for (const k in G0) if (G0[k]) this.ylGotAdd(G0[k]); }   // 旧版（不分地图）转成按地图
      a = Number(a);
      return Object.values(s.ylGot || {}).filter(x => x && x.a === a && (x.t === "yb" ? DATA.YB[x.k] : x.t === "gf" && DATA.gongfaInfo(x.id, 1)))
        .sort((a, b) => a.t === b.t ? (a.t === "yb" ? a.g - b.g || a.k - b.k : 0) : a.t === "yb" ? -1 : 1);
    },
    // 本图机缘收集进度（%，一位小数）：宝物按个数算，每种每阶最多算 YB_MAX 个（种类 × 本图品阶 × YB_MAX）+ 游历功法每本 1 个（本图 4 域 12 本）（用户定）
    ylGotPct(a) {
      a = Number(a); const grades = DATA.ybGradesOf(a) || [], gf = [0, 1, 2, 3].flatMap(r => DATA.ylGfIds(a, r) || []), M = DATA.YB_MAX || 100, all = DATA.YB.length * grades.length * M + gf.length; if (!all) return 0;
      const yb = this.gridRecList(a).filter(x => x.t === "yb" && grades.includes(x.g)).reduce((t, x) => t + Math.min(M, x.n || 1), 0), g = gf.filter(id => this.ylGfOwned(id)).length;
      return Math.min(100, Math.floor((yb + g) / all * 1000) / 10);
    },
    openGridRec(a, i) {
      const L = this.gridRecList(a), x = i === undefined ? null : L[i];
      if (x) {   // 单个：大图 + 效果
        const yb = x.t === "yb", g = yb ? null : DATA.gongfaInfo(x.id, 1);
        const img = yb ? DATA.ybIcon(x.k) : DATA.iconImg("mifa"), nm = yb ? DATA.ybName(x.k, x.g) : `《${g.name}》`;
        const eff = yb ? `服用后永久 ${DATA.ybLabel(x.k)} +${U.num(DATA.ybVal(x.k, x.g))}（每阶最多服用 ${DATA.YB_MAX} 个，已服 ${this.ybUsed(x.k, x.g)} 个）`
          : `${g.star}星${g.label ? ` · ${g.label}每层 +${this.gfValue(g, g.perLv)}` : ""}`;
        return this.modal(`<img class="item-img" src="${img}" alt=""><h2 class="${yb ? "q" + DATA.ybQ(x.g) : "q3"}">${nm}</h2><p>${eff}</p><div class="btns"><button onclick="G.openGridRec(${a})">返回</button><button onclick="G.closeModal()">关闭</button></div>`);
      }
      const cells = L.map((x, n) => { const yb = x.t === "yb";
        return `<div class="cell ${yb ? "q" + DATA.ybQ(x.g) : "q3"}" onclick="G.openGridRec(${a},${n})"><img class="mi" src="${yb ? DATA.ybIcon(x.k) : DATA.iconImg("mifa")}" alt="">${yb ? DATA.YB[x.k].name : DATA.gongfaInfo(x.id, 1).name}<span class="nt">${U.fmt(x.n || 1)}</span></div>`; });
      this.modal(`<h2>已获机缘 ${this.ylGotPct(a)}%</h2>${cells.length ? `<div class="grid">${cells.join("")}</div>` : ""}<div class="btns"><button onclick="G.closeModal()">关闭</button></div>`);
    },
    // 打开 / 关闭格子页（纯界面）
    openGrid(a, r) { this.ysPick = null; this.gridSel = a === undefined || a === null ? null : { a: Number(a), r: Number(r) }; this.render(); this.viewScroll(0); },
    gridView(a, r, wid) {
      const s = this.s, N = this.gridN(r), g = (s.grids || {})[a + "_" + r], d = s.gridDay && s.gridDay.day === this.bjDay() ? s.gridDay : { n: 0, last: "" }, jie = this.gridJie(r);
      const D = this.gridDaily(), full = !jie && d.n >= D, cells = [];
      const lit = new Set(DATA.isTest() && !jie ? [...Array(N * N).keys()] : g ? (Array.isArray(g.v) ? g.v : Number.isInteger(g.p) ? [g.p] : []) : []), cur =   // 测试号：地图格子全亮，不用游历（用户定，界格子仍按走过的）
        g && Number.isInteger(g.p) ? g.p : Math.floor(N * N / 2);
      const ys = this.ysAt(a, r);   // 隐世宗门：发现后格子上显示宗门模型，点进去
      for (let i = 0; i < N * N; i++) { const on = lit.has(i);
        const run = this._glRun && this._glRun.a === a && this._glRun.r === r && this._glRun.i === i;
        if (jie && i === this.sjSxCell(r) && this.sjSxSeen(a, r)) { const sl = Math.floor(+this.sjJieG(a, r).sx) || 0; cells.push(`<button class="gc on ys sx" onclick="G.openSjSx(${a},${r})"><img src="img/map/sjsx.webp?v=1" alt=""><span>神像 ${sl} 级</span></button>`); continue; }   // 界中间固定神像格（0 级起）
        if (ys && ys.i === i && (ys.fixed || on)) { cells.push(`<button class="gc on ys${g && g.p === i ? " me" : ""}" onclick="G.ysOpen('${ys.id}')"><img src="img/icons/ys_sect.png" alt=""><span>${ys.name}</span></button>`); continue; }
        const mob = jie && on && !run && g && Array.isArray(g.m) && g.m.includes(i) && !(g.k || []).includes(i);   // 走过但怪还在的格子（老存档补怪落在走过的格子上）：标出来，点它打
        cells.push(`<button class="gc${on ? " on" : ""}${mob ? " mob" : ""}${g && g.p === i ? " me" : ""}${run ? " run" : ""}" onclick="G.gridTap(${a},${r},${i})" ${full ? "disabled" : ""}>${run ? (jie ? "<span>探索中</span>" : "<span>游历中</span>") : mob ? `<img src="img/mob/${a}_${this.gridJieMobIdx(a, r, i)}.webp?v=${DATA.IMG_V}" onerror="this.src='img/mob/m${a}.webp?v=${DATA.IMG_V}'" alt="">` : ""}</button>`); }   // 打输的怪：格子里显示怪物图（用户定）
      return `<div class="gridbar gt"><span>${jie ? `${DATA.smName("sjlp")} ${U.fmt(this.smCount("sjlp"))} 个 · 每步消耗 ${(CFG.shenjie || {}).JIE_LP || 1} 个 · ${this.sjJiePct(a, r)}` : `今日游历 ${d.n} / ${D} 次`}</span></div>
        <div id="mgwrap" class="mgwrap" data-c="${cur}" data-n="${N}"><div class="mgrid${this._glRun ? " busy" : ""}" style="background-image:url(img/map/grid_${wid || "fan"}.webp);grid-template-columns:repeat(${N},var(--gcw));grid-template-rows:repeat(${N},var(--gcw))">${cells.join("")}</div></div>`;
    },

    lkMap(a) { const m = DATA.maps[a]; return !!m && m.w === "fan"; },   // 凡界九张图：四域图正中有灵矿
    /* ---------- 灵矿：s.lk[地图] = 等级；s.lkAt = 上次结算时刻，s.lkF = 不足 1 块的灵石零头；每 STEP_MIN 分钟按有道童管理的灵矿合计产量结算，灵石进传音 ---------- */
    // 道童「灵矿管理」：servants 里 job === "lk"、lkA = 地图序号，每座灵矿最多 LK.SV_N（3）个，至少 1 个才产出；每个道童按等级加产量（DATA.lkSvPct，用户定）
    lkLv(a) { return Math.max(0, Math.min(DATA.LK().MAX, Math.floor(+((this.s.lk || {})[a]) || 0))); },
    // 进灵矿：本图东西南北四域都历练通过；占领：打败灵矿守卫（s.lkOwn[地图] = 1），旧存档已升过级的算已占领（用户定）
    lkEnter(a) { return this.lkMap(a) && DATA.regionDirs.every((d, r) => this.isTrained(a, r)); },
    lkOwned(a) { return !!((this.s.lkOwn || {})[a]) || this.lkLv(a) > 0; },
    lkBossName(a) { return `${DATA.maps[a].name}灵矿守卫`; },
    // 灵矿守卫：本图北域（r = 3）首领的平均属性 × RAND × MAP_RATE（同本图首领）× BOSS_MUL；秘法 / 天赋同北域首领
    lkBoss(a) {
      const r = DATA.regionCount - 1, R = DATA.region(a, r), t = R && R._t && R._t.boss, b = t ? DATA.mobStats(t, DATA.mobCrit(DATA.MOB_KIND.boss)) : DATA.mobMeet(R, "boss");
      const wn = DATA.mobWn(a), v = (x, k) => x * DATA.mobRnd(k, wn, "boss", a);   // 和本图首领一样 × RAND（首领 + 界）× 地图倍率 MAP_RATE（用户定）
      const r0 = b.resEl || b.res, res = {}; for (const e of DATA.elements) res[e.id] = v(r0 && typeof r0 === "object" ? +r0[e.id] || 0 : +r0 || 0, "res_" + e.id);
      const m = this.addMagic({ name: this.lkBossName(a), mapA: a, Lm: R.L, kind: "boss", boss: true, elite: false, elKey: `b:${a}:${r}`,
        hp: v(b.hp, "hp"), atk: v(b.atk, "atk"), def: v(b.def, "def"), speed: v(b.speed, "speed"), hit: v(b.hit, "hit"), dodge: v(b.dodge, "dodge"), mana: v(b.mana, "mana"), res, manaBr: b.manaBr, L: b.L, crit: b.crit, stl: b.stl }, "boss", { res });
      const k = +DATA.LK().BOSS_MUL || 1;   // 加完神通等之后整体 × 倍率
      for (const x of ["hp", "atk", "def", "speed", "hit", "dodge"]) if (typeof m[x] === "number") m[x] *= k;
      m.mana = m.maxMana = (m.mana || 0) * k; for (const e in m.res) m.res[e] *= k;
      m.a = a; return m;
    },
    lkFight(a) {
      a = Number(a); const s = this.s;
      if (!Number.isInteger(a) || !this.lkMap(a)) throw new Error("没有这座灵矿");
      if (!this.lkEnter(a)) return this.log("需先通过东西南北四域历练。", "sys");
      if (this.lkOwned(a)) return this.log("这座灵矿已占领。", "sys");
      if (this.tribBusy && this.tribBusy()) return this.log("渡劫中，不能挑战灵矿守卫。", "sys");   // 战死会扣修为 / 跌境界，渡劫成功时再扣突破修为会变负、层数错乱
      const m = this.lkBoss(a), res = this.battle(m, { foe: "boss", useSet: true, syDie: 1 });
      if (res.win) { if (!s.lkOwn || typeof s.lkOwn !== "object") s.lkOwn = {}; s.lkOwn[a] = 1; s.kills = (s.kills || 0) + 1; }
      const txt = res.win ? `击败${m.name}，占领了${DATA.maps[a].name}灵矿！` : `${res.timeout ? `${res.rounds} 回合未能击败` : "不敌"}${m.name}，可以再来挑战。`;
      if (res.detail) this.playBattle(res.detail, `${DATA.maps[a].name} · 灵矿`, txt, !!res.win, [[txt, res.win ? "gold" : "bad"]]); else this.log(txt, res.win ? "gold" : "bad");
      this.dirty(); this.after();
      return !!res.win;
    },
    lkSvIdxs(a) { const r = []; (this.s.servants || []).forEach((d, i) => { if (d && d.job === "lk" && d.lkA === +a) r.push(i); }); return r.slice(0, DATA.lkSvN()); },   // 管这座灵矿的道童序号（最多 SV_N 个）
    lkSvIdx(a) { const r = this.lkSvIdxs(a); return r.length ? r[0] : -1; },
    lkSv(a) { const i = this.lkSvIdx(a); return i < 0 ? null : this.s.servants[i]; },
    lkSvs(a) { return this.lkSvIdxs(a).map(i => this.s.servants[i]); },
    lkBonus(a) { return this.lkSvs(a).reduce((t, d) => t + DATA.lkSvPct(d.lv), 0); },   // 道童合计加产量 %
    lkOutA(a) { return this.lkSvs(a).length && this.lkOwned(a) ? DATA.lkOut(this.lkLv(a), a) * (1 + this.lkBonus(a) / 100) : 0; },   // 灵矿 a 现在每天实际产出（没道童 = 0）
    lkRate() { const L = this.s.lk; if (!L || typeof L !== "object") return 0; let t = 0;   // 每天合计：只算有道童管理的
      for (const a of (DATA.worldMapIdx || {}).fan || []) t += this.lkOutA(a); return t; },
    lkStep() { return Math.max(1, +DATA.LK().STEP_MIN || 60) * 60000; },
    lkNextAt() { const s = this.s; return s.lkAt > 0 && this.lkRate() > 0 ? s.lkAt + this.lkStep() : 0; },   // fastsim.js：下次结算时刻
    // 结算：到点按整段时间算灵石（now 是 10 秒结算的时刻，逐个结算和离线加速结果一样）；force = 升级 / 换道童前把零头时间也结掉
    lkSettle(force) {
      const s = this.s, now = this.now(), R = this.lkRate();
      if (!(R > 0)) { if (s.lkAt) s.lkAt = 0; return; }
      if (!(s.lkAt > 0) || s.lkAt > now) { s.lkAt = now; return; }
      const P = this.lkStep(), dt = force ? now - s.lkAt : Math.floor((now - s.lkAt) / P) * P;
      if (dt <= 0) return;
      const v = R * dt / 86400000 + (+s.lkF || 0), n = Math.floor(v + 1e-9);   // 1e-9：浮点误差不丢 1 块
      s.lkF = Math.max(0, v - n); s.lkAt += dt; if (n > 0) this.lkMail(n);
    },
    // 灵石进传音：已有未领取的灵矿传音就加到那一封上（刷新暂存时间），不会一小时一封
    lkMail(n) {
      const list = this.mailboxList ? this.mailboxList() : null;
      if (!list) { this.s.stone = (this.s.stone || 0) + n; return; }
      const e = list.find(x => x && x.lk === 1 && x.it && x.it.t === "cur" && x.it.k === "stone" && this.now() < this.mailboxDue(x));
      if (e) { e.it.n = (Math.floor(+e.it.n) || 0) + n; e.at = this.now(); }
      else { this.mailboxAdd({ t: "cur", k: "stone", n }, true, "灵矿产出"); const x = list[list.length - 1]; if (x && x.src === "灵矿产出") x.lk = 1; }
      this.dirty();
    },
    lkUp(a) {
      a = Number(a); const s = this.s, K = DATA.LK();
      if (!Number.isInteger(a) || !this.lkMap(a) || !this.gridOpen(a, 0)) throw new Error("该地图尚未开启");
      if (!this.lkEnter(a)) return this.log("需先通过东西南北四域历练。", "sys");
      if (!this.lkOwned(a)) return this.log("先打败灵矿守卫占领灵矿。", "sys");
      const lv = this.lkLv(a); if (lv >= K.MAX) return this.log("灵矿已满级。", "sys");
      const mats = DATA.lkMats(a, lv + 1);
      if (!DATA.isTest()) { if (!this.hasMats(mats)) return this.log("矿石不足。", "sys"); mats.forEach(x => this.takeMat(x.kind, x.g, x.n)); }
      this.lkSettle(true);   // 先按旧产量结到现在
      if (!s.lk || typeof s.lk !== "object") s.lk = {};
      s.lk[a] = lv + 1; if (!(s.lkAt > 0) && this.lkRate() > 0) s.lkAt = this.now();
      this.log(`${DATA.maps[a].name}灵矿升至 ${lv + 1} 级，每日产出 ${U.fmt(Math.round(this.lkSv(a) ? this.lkOutA(a) : DATA.lkOut(lv + 1, a)))} 灵石${this.lkSv(a) ? "" : "（需派道童管理才产出）"}。`, "good"); this.dirty(); this.after();
    },
    // 派道童管理灵矿 a：i = 道童序号（占一个空位，满 SV_N 个不能再派），i < 0 = 全部撤回；back = 操作后重开哪个界面（"lk" 道童居差事 / 其他 = 灵矿弹窗）
    lkSetSv(a, i, back) {
      a = Number(a); i = Number(i); const s = this.s, L = s.servants || [], N = DATA.lkSvN();
      if (!Number.isInteger(a) || !this.lkMap(a)) throw new Error("没有这座灵矿");
      if (i >= 0 && !this.lkOwned(a)) return this.log("先打败灵矿守卫占领灵矿，才能派道童。", "sys");
      if (i >= 0) { const d = L[i]; if (!d) return this.log("没有这个道童。", "sys");
        if (d.job === "lk" && d.lkA === a) return this.log(`${this.svName(d)}已在管理这座灵矿。`, "sys");
        if (this.lkSvIdxs(a).length >= N) return this.log(`每座灵矿最多 ${N} 个道童。`, "sys");
        this.lkSettle(true);   // 先按旧的管理情况结到现在，已经产出的不丢（道童从别的灵矿调来也一样）
        if (d.job === "ts") delete d.ts;
        d.job = "lk"; d.lkA = a; this.log(`派${this.svName(d)}管理${DATA.maps[a].name}灵矿。`, "good"); }
      else { const old = this.lkSvs(a); if (old.length) { this.lkSettle(true); old.forEach(d => { d.job = null; delete d.lkA; }); this.log(`撤回${old.map(d => this.svName(d)).join("、")}。`, "sys"); } }
      if (!(s.lkAt > 0) && this.lkRate() > 0) s.lkAt = this.now();
      this.dirty(); this.after();
      if (back === "lk") this.openSvJob("lk"); else this.openLk(a);
    },
    // 从灵矿 a 撤回第 i 个道童（道童序号）
    lkDelSv(a, i, back) {
      a = Number(a); i = Number(i); const s = this.s, d = (s.servants || [])[i];
      if (!Number.isInteger(a) || !this.lkMap(a)) throw new Error("没有这座灵矿");
      if (!d || d.job !== "lk" || d.lkA !== a) return this.log("这个道童没有在管理这座灵矿。", "sys");
      this.lkSettle(true);   // 先结算
      d.job = null; delete d.lkA; this.log(`撤回${this.svName(d)}。`, "sys");
      if (!(s.lkAt > 0) && this.lkRate() > 0) s.lkAt = this.now();
      this.dirty(); this.after();
      if (back === "lk") this.openSvJob("lk"); else this.openLk(a);
    },
    // 灵矿 a 的道童位置：已派的（头像、名字、等级、+%、撤回）+ 空位（派遣）
    lkSlotsHtml(a, bk) {
      const N = DATA.lkSvN(), I = this.lkSvIdxs(a), L = this.s.servants || [], q = bk ? `,'${bk}'` : "";
      return [...Array(N).keys()].map(k => { const i = I[k], d = L[i];
        return d ? `<div class="line"><div class="sv-li">${this.svAv(d, i, bk || "lk:" + a)}${this.svName(d)} · ${d.lv}级<small>产量 +${U.num(DATA.lkSvPct(d.lv))}%</small></div><button class="sm" onclick="G.lkDelSv(${a},${i}${q})">撤回</button></div>`
          : `<div class="line"><div class="q5">空位 ${k + 1}</div><button class="sm primary" onclick="G.openLkSv(${a}${q})">派遣</button></div>`; }).join("");
    },
    // 选道童管理灵矿 a（同道童居差事的选人界面）
    openLkSv(a, back) {
      a = Number(a); if (!this.lkMap(a)) return; if (!this.lkOwned(a)) return this.openLk(a); const C = CFG.servant, L = this.s.servants || [], bk = back === "lk" ? "lk" : "", N = DATA.lkSvN(), n = this.lkSvIdxs(a).length;
      const all = this._svAll, cand = L.map((d, i) => [d, i]).filter(([d]) => !(d.job === "lk" && d.lkA === a) && (all || !d.job));   // 默认只列空闲道童，点「列出所有」列全部（2026-12-07 用户定）
      this.modal(`<h2>${DATA.maps[a].name}灵矿 · 驻守灵矿</h2>
        <div class="line"><div>已派 ${n} / ${N} 个道童${n ? `，产量 +${U.num(this.lkBonus(a))}%` : "，未派道童不产出"}</div></div>
        ${this.svPickHead(`G._svAll=${all ? 0 : 1};G.openLkSv(${a},'${bk}')`)}
        ${n >= N ? `<p>这座灵矿已满 ${N} 个道童，先撤回一个再派。</p>` : cand.length ? cand.map(([d, i]) => `<div class="line"><div class="sv-li">${this.svAv(d, i, "lkp:" + a + ":" + bk)}${this.svName(d)} · ${C.EL[d.el]} · ${d.lv}级<small>产量 +${U.num(DATA.lkSvPct(d.lv))}%</small>${d.job ? `<small>${C.JOB[d.job] ? C.JOB[d.job].name : ""}${d.job === "lk" && DATA.maps[d.lkA] ? "·" + DATA.maps[d.lkA].name : ""}中</small>` : ""}</div><button class="sm primary" onclick="G.lkSetSv(${a},${i},'${bk}')">派遣</button></div>`).join("") : `<p>${all ? "没有可派遣的道童（洞府 · 道童居选拔）。" : "没有空闲道童，可点「列出所有」。"}</p>`}
        <div class="btns"><button onclick="${bk ? "G.openSvJob('lk')" : `G.openLk(${a})`}">返回</button><button onclick="G.closeModal()">关闭</button></div>`);
    },
    openLk(a, back) {   // back：'lk' = 从道童居「驻守灵矿」打开，关闭回到那里；'' = 从世界地图打开；不传 = 保持上次（灵矿内部重开）
      a = Number(a); if (!this.lkMap(a)) return; this._svAll = 0; if (back !== undefined) this._lkBk = back === "lk" ? 1 : 0;
      if (!this.lkEnter(a)) return this.modal(`<img class="item-img" src="${DATA.iconImg("stone")}" alt=""><h2>${DATA.maps[a].name} · 灵矿</h2><p class="desc">需先通过东西南北四域历练。</p><div class="btns"><button onclick="G.closeModal()">关闭</button></div>`);
      if (!this.lkOwned(a)) { const m = this.lkBoss(a);   // 没占领：显示守卫和挑战
        return this.modal(`<img class="item-img" src="${DATA.iconImg("stone")}" alt=""><h2>${DATA.maps[a].name} · 灵矿</h2><p class="desc">灵矿有守卫把守，打败它才能占领灵矿（升级、派道童、产出灵石）。</p>
          <div class="btns"><button class="primary" onclick="G.lkFight(${a})">挑战</button><button onclick="G.closeModal()">关闭</button></div>`); }
      const K = DATA.LK(), lv = this.lkLv(a), full = lv >= K.MAX, mats = full ? [] : DATA.lkMats(a, lv + 1), n = this.lkSvIdxs(a).length, N = DATA.lkSvN(), bo = this.lkBonus(a);
      const cell = (src, have, need, name) => `<div class="cpk-mat${have >= need ? "" : " lack"}"><img src="${src}" alt=""><b>${name}</b><span>${U.fmt(have)}/${U.fmt(need)}</span></div>`;
      const ok = DATA.isTest() || this.hasMats(mats), open = this.gridOpen(a, 0);
      const cost = full ? `<p class="desc">已满级。</p>` : `<p class="zf-cost-t">升到 ${lv + 1} 级消耗</p><div class="cpk-mats zf-cost">${mats.map(m => cell(DATA.matImg(m.kind, m.g), this.countMat(m.kind, m.g, false, m.ft), m.n, DATA.matFull(m.kind, m.g))).join("")}</div>`;
      this.modal(`<img class="item-img" src="${DATA.iconImg("stone")}" alt=""><h2>${DATA.maps[a].name} · 灵矿 ${lv} 级</h2><div class="stats"><div><span>道童加成</span>${n ? `+${U.num(bo)}%` : "—"}</div><div><span>每日产出</span>${n ? `${U.fmt(Math.round(this.lkOutA(a)))} 灵石` : `<span class="q5">未派道童，不产出</span>`}</div></div>
        <h3 style="margin-top:8px">管理道童 ${n} / ${N}</h3>${this.lkSlotsHtml(a, "")}
        <p class="desc">至少派 1 个道童才产出。</p>
        ${cost}
        <div class="btns">${full ? "" : `<button class="primary" onclick="G.lkUp(${a});G.openLk(${a})" ${ok && open ? "" : "disabled"}>升级</button>`}<button onclick="${this._lkBk ? "G.openSvJob('lk')" : "G.closeModal()"}">关闭</button></div>`);
    },

    /* ---------- 隐世宗门（config/yinshi.js）：s.ysPos = { 宗门id: { r 域, i 格子 } }，第一次游历时随机定下，以后不变 ---------- */
    ysCfg() { return CFG.yinshi || {}; },
    ysList() {
      const C = this.ysCfg(); if (C.ON === 0) return [];
      return (C.list || []).map(y => { const a = ((DATA.worldMapIdx || {})[y.w] || [])[(y.m || 1) - 1]; return Number.isInteger(a) && DATA.maps[a] ? Object.assign({}, y, { a }) : null; }).filter(Boolean);
    },
    ysEnsure() {
      const s = this.s, N = this.gridN(); if (!s.ysPos || typeof s.ysPos !== "object") s.ysPos = {};
      for (const y of this.ysList()) { const p = s.ysPos[y.id];
        if (!p || !(p.r >= 0 && p.r < DATA.regionCount) || !(p.i >= 0 && p.i < N * N)) s.ysPos[y.id] = { r: U.rand(0, DATA.regionCount - 1), i: U.rand(0, N * N - 1) }; }
    },
    // 这一域里的宗门（位置 + 是否固定），没有返回 null
    ysAt(a, r) {
      const F = this.ysCfg().FIXED || {}, P = this.s.ysPos || {};
      for (const y of this.ysList()) {
        const f = F[y.id]; if (f) { if (f.a === a && f.r === r) return Object.assign({}, y, { i: f.i, fixed: true }); continue; }
        const p = P[y.id]; if (y.a === a && p && p.r === r && Number.isInteger(p.i)) return Object.assign({}, y, { i: p.i });
      }
      return null;
    },
    ysById(id) { return this.ysList().find(y => y.id === id) || null; },
    // 发现了没有：固定位置直接算；其余要游历点亮那一格
    ysFound(id) {
      const y = this.ysById(id); if (!y) return false; const f = (this.ysCfg().FIXED || {})[id]; if (f || DATA.isTest()) return true;
      const p = (this.s.ysPos || {})[id]; if (!p) return false;
      const g = (this.s.grids || {})[y.a + "_" + p.r]; return !!(g && Array.isArray(g.v) && g.v.includes(p.i));
    },
    ysFavRaw(id) { return ((this.s.ysFav || {})[id]) || 0; },   // 好感度（每个宗门单独）
    ysFav(id) { return DATA.isTest() ? 1e9 : this.ysFavRaw(id); },   // 用来判断够不够：测试模式（调试人物）当作无限，不扣
    /* ---------- 职位（config/yinshi.js RANK）：s.ysRank = { 宗门id: 已晋升到第几个职位（0 = 无职位，1 = 门下行走 ……）} ---------- */
    ysRankCfg() { return this.ysCfg().RANK || { NAMES: [] }; },
    ysRank(id) { return Math.min((this.ysRankCfg().NAMES || []).length, +((this.s.ysRank || {})[id]) || 0); },
    ysRankName(id) { const r = this.ysRank(id); return r ? this.ysRankCfg().NAMES[r - 1] : "无"; },
    ysTaskAdd(id) { const r = this.ysRank(id); return r ? +(this.ysRankCfg().TASK_ADD || [])[r - 1] || 0 : 0; },
    ysDiscPct(id) { const r = this.ysRank(id); return r ? +(this.ysRankCfg().DISC || [])[r - 1] || 100 : 100; },
    ysDisc(id, c) { const p = this.ysDiscPct(id); return p >= 100 ? c : Math.ceil(c * p / 100); },   // 打折后的好感度
    ysRankUp(id) {
      if (!this.ysFound(id)) return; const R = this.ysRankCfg(), r = this.ysRank(id), N = (R.NAMES || []).length;
      if (r >= N) return this.log("已是最高职位。", "sys");
      const fav = +(R.FAV || [])[r] || 0, st = +(R.STONE || [])[r] || 0;
      if (this.ysFav(id) < fav) return this.log(`好感度不足，需要 ${U.fmt(fav)}。`, "sys");
      if (!DATA.isTest() && (this.s.stone || 0) < st) return this.log(`灵石不足，需要 ${U.fmt(st)}。`, "sys");
      this.ysFavPay(id, fav); if (!DATA.isTest()) this.s.stone -= st;
      if (!this.s.ysRank || typeof this.s.ysRank !== "object") this.s.ysRank = {}; this.s.ysRank[id] = r + 1;
      this.log(`晋升${this.ysById(id).name}${R.NAMES[r]}。`, "gold"); this.after();
    },
    // 大殿「职位晋升」按钮弹窗（每个隐世宗门独立，初始无职位）
    openYsRank(id) {
      if (!this.ysById(id)) return;
      this.modal(`<h2>${this.ysById(id).name} · 职位晋升</h2><p><small>好感度 ${U.fmt(this.ysFavRaw(id))} · 灵石 ${U.fmt(this.s.stone || 0)}</small></p>${this.ysRankHtml(id)}<div class="btns"><button onclick="G.closeModal()">关闭</button></div>`);
    },
    ysRankHtml(id) {
      const R = this.ysRankCfg(), r = this.ysRank(id);
      const rows = (R.NAMES || []).map((nm, k) => `<div class="line"><div>${k < r ? `<span class="q5">${nm}</span>` : nm}<small>事务堂好感度 +${(R.TASK_ADD || [])[k] || 0} · 消耗好感度 ${((R.DISC || [])[k] || 100) / 10} 折</small>${k === r ? `<small class="c-green">晋升需要好感度 ${U.fmt((R.FAV || [])[k] || 0)}、灵石 ${U.fmt((R.STONE || [])[k] || 0)}</small>` : ""}</div>${k < r ? `<span class="q5">${k === r - 1 ? "当前" : "已晋升"}</span>` : k === r
        ? `<button class="sm" onclick="G.ysRankUp('${id}')" ${this.ysFav(id) >= ((R.FAV || [])[k] || 0) && (DATA.isTest() || (this.s.stone || 0) >= ((R.STONE || [])[k] || 0)) ? "" : "disabled"}>晋升</button>` : ""}</div>`).join("");
      return `<p>当前职位：<b>${this.ysRankName(id)}</b></p>${rows}`;
    },
    ysFavPay(id, c) { if (DATA.isTest()) return; if (!this.s.ysFav || typeof this.s.ysFav !== "object") this.s.ysFav = {}; this.s.ysFav[id] = this.ysFavRaw(id) - c; },
    /* ---------- 灵脉（config/yinshi.js LINGMAI）：s.lmYs = { 宗门id: 属性序号 }（进游戏随机定下），s.lm = { 宗门id: { lv 阶, ling 灵气, t 上次恢复时刻, on 租借中, rt 下次扣好感的起算时刻 } } ---------- */
    lmCfg() { return this.ysCfg().LINGMAI || {}; },
    lmMap() { return this.s.lmYs && typeof this.s.lmYs === "object" ? this.s.lmYs : {}; },
    lmEnsure() {   // 服务器 tick 里调用：按 N 每界随机挑宗门；配置改了数量就补 / 删
      const s = this.s, C = this.lmCfg(), N = C.N || {}, EL = (C.EL && C.EL.length ? C.EL : [0, 1, 2, 3, 4]), L = this.ysList();
      if (!s.lmYs || typeof s.lmYs !== "object") s.lmYs = {};
      for (const id in s.lmYs) { const y = L.find(x => x.id === id); if (!y || !(N[y.w] > 0)) delete s.lmYs[id]; }
      for (const w in N) { const pool = L.filter(y => y.w === w), have = pool.filter(y => y.id in s.lmYs), want = Math.min(pool.length, Math.max(0, Math.floor(+N[w]) || 0));
        while (have.length > want) delete s.lmYs[have.pop().id];
        const rest = pool.filter(y => !(y.id in s.lmYs));
        while (have.length < want && rest.length) { const y = rest.splice(U.rand(0, rest.length - 1), 1)[0]; s.lmYs[y.id] = -1; have.push(y); } }
      // 属性各不相同（6 条 = 金木水火土雷各一）：有重复 / 不在 EL 里就整组重新打乱分配
      const ids = Object.keys(s.lmYs), v = ids.map(id => s.lmYs[id]);
      if (ids.length <= EL.length && (v.some(x => !EL.includes(x)) || new Set(v).size !== v.length)) {
        const a = EL.slice(); for (let i = a.length - 1; i > 0; i--) { const j = U.rand(0, i); [a[i], a[j]] = [a[j], a[i]]; }
        ids.forEach((id, i) => { s.lmYs[id] = a[i]; }); }
      else ids.forEach(id => { if (!EL.includes(s.lmYs[id])) s.lmYs[id] = EL[U.rand(0, EL.length - 1)]; });
    },
    lmHas(id) { return id in this.lmMap(); },
    lmEl(id) { return +this.lmMap()[id] || 0; },
    lmW(id) { return (this.ysById(id) || {}).w || "fan"; },
    lmMax() { return Math.max(1, Math.floor(+this.lmCfg().MAX || 13)); },
    lmCap(id, lv) { return Math.max(0, lv) * (+(this.lmCfg().CAP_PER || {})[this.lmW(id)] || 0); },   // 灵气上限 = 阶 × 每阶（废品 0 阶 = 0）
    lmRegen(id, lv) { return Math.max(0, lv) * Math.max(0, +(this.lmCfg().REGEN || {})[this.lmW(id)] || 0); },   // 每游戏年（现实 1 小时）恢复固定值 = 阶 × REGEN[界]
    lmPrice(id) { return this.ysDisc(id, Math.max(0, +(this.lmCfg().BUY_FAV || {})[this.lmW(id)] || 0)); },
    lmOwn(id) { const o = (this.s.lm || {})[id]; return !!(o && o.own && this.lmHas(id)); },
    lmLv(id) { return this.lmOwn(id) ? Math.max(0, Math.min(this.lmMax(), Math.floor(+this.s.lm[id].lv) || 0)) : 0; },
    lmTick() {
      this.lmEnsure(); const s = this.s, now = this.now(), H = 3600000;
      if (!s.lm || typeof s.lm !== "object") return;
      for (const id in s.lm) { const o = s.lm[id];
        if (!o || !o.own || !this.lmHas(id)) { delete s.lm[id]; continue; }   // 旧版租借记录 / 不再分到的宗门：删掉
        if ("lmFed" in s) delete s.lmFed;   // 旧存档的每 10 秒计数字段，已不用
        const lv = this.lmLv(id), cap = this.lmCap(id, lv), dt = now - (+o.t || now);
        if (dt > 0) o.ling = Math.min(cap, Math.max(0, +o.ling || 0) + this.lmRegen(id, lv) * dt / H);
        if (o.ling > cap) o.ling = cap; o.t = now; }
      if (s.lmOn && !this.lmOnId()) s.lmOn = null;
    },
    lmOnId() { const id = this.s.lmOn; return id && this.lmLv(id) >= 1 ? id : null; },   // 开着的那条（只能开一条，1 阶起）
    lmActive() { return !!this.lmOnId(); },
    lmAvail() { const id = this.lmOnId(); return id ? Math.max(0, +this.s.lm[id].ling || 0) : 0; },
    // 扣 need 点灵气：开着的灵脉够就整份扣灵脉返回 true；不够返回 false（这次全部走聚灵阵灵气）
    lmPay(need) { need = +need || 0; const id = this.lmOnId(); if (!id || !(need > 0)) return false; const o = this.s.lm[id]; if ((+o.ling || 0) < need) return false; o.ling -= need; return true; },
    lmSw(id) {
      if (this.s.lmOn === id) { this.s.lmOn = null; this.log(`${(this.ysById(id) || {}).name || ""}灵脉已关闭。`, "sys"); return this.after(); }
      if (this.lmLv(id) < 1) return this.log("灵脉升到一阶才能开启。", "sys");
      this.s.lmOn = id; this.log(`开启${this.ysById(id).name}灵脉。`, "good"); this.after();
    },
    lmBuy(id) {
      if (!this.lmHas(id) || !this.ysFound(id) || this.lmOwn(id)) return;
      const c = this.lmPrice(id); if (this.ysFav(id) < c) return this.log(`好感度不足，需要 ${U.fmt(c)}。`, "sys");
      this.ysFavPay(id, c); if (!this.s.lm || typeof this.s.lm !== "object") this.s.lm = {};
      this.s.lm[id] = { own: 1, lv: 0, ling: 0, t: this.now() }; this.log(`买下${this.ysById(id).name}灵脉（废品）。`, "good"); this.after();
    },
    lmUpCost(id, lv) {   // lv 阶升到 lv+1 阶（0 = 废品）：凡界从 FIRST 线性到 LAST，再乘本界 MUL
      const C = this.lmCfg(), I = CFG.mijing.items, M = this.lmMax(), to = lv + 1, el = this.lmEl(id), k = +(C.MUL || {})[this.lmW(id)] || 1;
      const band = (C.ORES || []).find(b => to <= b.to) || (C.ORES || [])[(C.ORES || []).length - 1] || { names: [] };
      const lin = (f, l) => Math.round((f + (l - f) * (M > 1 ? (to - 1) / (M - 1) : 1)) * k);
      const n = lin(C.ORE_FIRST || 13000, C.ORE_LAST || 130000), ly = lin(C.LY_FIRST || 100, C.LY_LAST || 1300);
      return { mats: DATA.parseMats(band.names.map(x => [x, n])), sm: [{ k: "ly", ft: el, n: ly, name: I.ly.names[el] }, ...(I.lj.names[el] ? [{ k: "lj", ft: el, n: ly, name: I.lj.names[el] }] : [])] };
    },
    lmCanUp(c) { return DATA.isTest() || (this.hasMats(c.mats) && c.sm.every(x => this.smCount(x.k, x.ft) >= x.n)); },
    lmUp(id) {
      if (!this.lmOwn(id) || !this.ysFound(id)) return; const o = this.s.lm[id], lv = this.lmLv(id);
      if (lv >= this.lmMax()) return this.log("灵脉已满阶。", "sys");
      const c = this.lmUpCost(id, lv); if (!this.lmCanUp(c)) return this.log("材料不足。", "sys");
      if (!DATA.isTest()) { c.mats.forEach(m => this.takeMat(m.kind, m.g, m.n, false, m.ft)); c.sm.forEach(x => this.takeSm(x.k, x.n, x.ft)); }
      o.lv = lv + 1; this.log(`${this.ysById(id).name}灵脉升到 ${DATA.cnNum(o.lv)} 阶，灵气上限 ${U.fmt(this.lmCap(id, o.lv))}。`, "good"); this.after();
    },
    // 聚灵阵页「灵脉」按钮：列出买下的灵脉，开关（只能开一条）
    openLmSw() {
      const ids = Object.keys(this.s.lm || {}).filter(id => this.lmOwn(id)), I = CFG.mijing.items;
      this.modal(`<h2>灵脉</h2>${ids.length ? ids.map(id => { const lv = this.lmLv(id), on = this.s.lmOn === id, o = this.s.lm[id];
        return `<div class="line"><div>${(this.ysById(id) || {}).name || ""} · ${(I.ly.names[this.lmEl(id)] || "").slice(0, 1)}属性灵脉<small>${lv ? `${DATA.cnNum(lv)} 阶 · 灵气 ${U.fmt(Math.floor(o.ling || 0))} / ${U.fmt(this.lmCap(id, lv))}` : "废品"}${on ? ` · <span class="c-green">开启中</span>` : ""}</small></div>
          <button class="sm${on ? "" : " primary"}" onclick="G.lmSw('${id}')" ${lv >= 1 || on ? "" : "disabled"}>${on ? "关闭" : "开启"}</button></div>`; }).join("") : ""}
        <div class="btns"><button onclick="G.closeModal()">关闭</button></div>`);
    },
    lmHtml(id) {
      const I = CFG.mijing.items, el = this.lmEl(id), line = (a, b) => `<div class="line"><div>${a}</div><div>${b}</div></div>`, nm = `${(I.ly.names[el] || "").slice(0, 1)}属性灵脉`;
      if (!this.lmOwn(id)) { const c = this.lmPrice(id);
        return `${line(nm, "未购买")}<div class="btns"><button class="primary" onclick="G.lmBuy('${id}')" ${this.ysFav(id) >= c ? "" : "disabled"}>购买（${U.fmt(c)} 好感）</button></div>`; }
      const o = this.s.lm[id], lv = this.lmLv(id), M = this.lmMax(), cap = this.lmCap(id, lv);
      const on = this.s.lmOn === id, sw = `<button onclick="G.lmSw('${id}')" ${lv >= 1 || on ? "" : "disabled"}>${on ? "关闭" : "开启"}</button>`;
      let h = line(nm, (lv ? `${DATA.cnNum(lv)} 阶${lv >= M ? "（满阶）" : ""}` : "废品") + (on ? ` · <span class="c-green">开启中</span>` : ""));
      if (lv) h += line("灵气", `${U.fmt(Math.floor(o.ling || 0))} / ${U.fmt(cap)}`) + line("每年恢复", U.fmt(Math.round(this.lmRegen(id, lv))));
      if (lv < M) { const c = this.lmUpCost(id, lv), cell = (src, have, need, name) => `<div class="cpk-mat${have >= need ? "" : " lack"}"><img src="${src}" alt=""><b>${name}</b><span>${U.fmt(have)}/${U.fmt(need)}</span></div>`;
        h += `<p class="zf-cost-t">升到 ${DATA.cnNum(lv + 1)} 阶（灵气上限 ${U.fmt(this.lmCap(id, lv + 1))}）</p><div class="cpk-mats zf-cost lm-cost">${c.mats.map(m => cell(DATA.matImg(m.kind, m.g), this.countMat(m.kind, m.g, false, m.ft), m.n, DATA.matFull(m.kind, m.g))).join("")}${c.sm.map(x => cell(DATA.smIcon(x.k, x.ft), this.smCount(x.k, x.ft), x.n, x.name)).join("")}</div>`;
        h += `<div class="btns"><button class="primary" onclick="G.lmUp('${id}')" ${this.lmCanUp(c) ? "" : "disabled"}>升阶</button>${sw}</div>`; }
      else h += `<div class="btns">${sw}</div>`;
      return h;
    },
    // 事务堂任务：每天（北京时间）刷新，本宗门所在界的药材 / 矿石
    ysTasks(id) {
      const s = this.s, y = this.ysById(id); if (!y) return [];
      const day = this.bjDay(); if (!s.ysTask || typeof s.ysTask !== "object" || s.ysTask.day !== day) s.ysTask = { day };
      if (!Array.isArray(s.ysTask[id])) {
        const T = this.ysCfg().TASK || {}, SP = (CFG.matsOther || {}).SPECIAL || [], pool = { herb: [], ore: [] };
        for (const a of (DATA.worldMapIdx || {})[y.w] || []) { const P = DATA.mapPool(a);
          for (const k of ["herb", "ore"]) for (const n of P[k] || []) { const m = DATA.matByName[n]; if (m && !SP.includes(n) && !pool[k].includes(m.g)) pool[k].push(m.g); } }
        // 神界的药材矿石全在特色名单里，过滤完是空的：那就不排除特色材料
        for (const k of ["herb", "ore"]) if (!pool[k].length) for (const a of (DATA.worldMapIdx || {})[y.w] || []) for (const n of DATA.mapPool(a)[k] || []) { const m = DATA.matByName[n]; if (m && !pool[k].includes(m.g)) pool[k].push(m.g); }
        const pick = (L, k) => { const a = L.slice(), o = []; while (o.length < k && a.length) o.push(a.splice(U.rand(0, a.length - 1), 1)[0]); return o; };
        s.ysTask[id] = [...pick(pool.herb, T.HERB === undefined ? 2 : T.HERB).map(g => ({ kind: "herb", g })), ...pick(pool.ore, T.ORE === undefined ? 2 : T.ORE).map(g => ({ kind: "ore", g }))]
          .map(o => Object.assign(o, { n: T.NUM || 200, done: false }));
      }
      return s.ysTask[id];
    },
    // 提交本宗神通碎片：今天交了几次（s.ysTask.fr[宗门id]，跟着 ysTask 每天刷新）
    ysFragDone(id) { this.ysTasks(id); return +((this.s.ysTask.fr || {})[id]) || 0; },
    ysSubmitFrag(id) {
      if (!this.ysFound(id)) return; const s = this.s, T = this.ysCfg().TASK || {}, L = T.FRAG || [], k = this.ysFragDone(id);
      if (k >= L.length) return this.log("今天的神通碎片已经提交完了。", "sys");
      const need = +L[k] || 0, have = this.ysFragN(id), nm = this.ysFragName(id);
      if (have < need) return this.log(`${nm}不足，需要 ${need} 个（现有 ${have}）。`, "sys");
      this.bagTake(x => x.t === "stp" && x.id === id, need);
      (s.ysTask.fr = s.ysTask.fr || {})[id] = k + 1;
      const f = (+((T.FRAG_FAV || [])[k] ?? 10) || 0) + this.ysTaskAdd(id); if (!s.ysFav || typeof s.ysFav !== "object") s.ysFav = {}; s.ysFav[id] = this.ysFavRaw(id) + f;
      this.log(`向${this.ysById(id).name}提交 ${nm} ×${need}，好感度 +${f}。`, "good"); this.after();
    },
    ysSubmit(id, i) {
      if (!this.ysFound(id)) return; const s = this.s, t = this.ysTasks(id)[i]; if (!t || t.done) return;
      const nm = DATA.matName(t.kind, t.g), have = this.countMat(t.kind, t.g);
      if (have < t.n) return this.log(`${nm}不足，需要 ${t.n} 个（现有 ${have}）。`, "sys");
      this.takeMat(t.kind, t.g, t.n); t.done = true;
      const f = ((this.ysCfg().TASK || {}).FAV || 10) + this.ysTaskAdd(id); if (!s.ysFav || typeof s.ysFav !== "object") s.ysFav = {}; s.ysFav[id] = this.ysFavRaw(id) + f;
      this.log(`向${this.ysById(id).name}提交 ${nm} ×${t.n}，好感度 +${f}。`, "good"); this.after();
    },
    // 功法阁：每本只能兑换一次（学会过、背包里有、正在学也算换过）
    ysGfHas(gid) { return !!(this.s.gongfa[gid] || (this.lqHas && this.lqHas("gf", gid)) || this.s.bag.some(x => x && x.t === "gfb" && x.id === gid) || ((this.s.ysGfGot || {})[gid])); },
    ysGfCost(id) { const C = this.ysCfg(), y = this.ysById(id) || {}; return this.ysDisc(id, (C.GF_COST === undefined ? 500 : C.GF_COST) + Math.max(0, (y.star || 5) - 5) * (C.GF_COST_STEP === undefined ? 100 : C.GF_COST_STEP)); },
    ysBuyGf(id, gid) {
      if (!this.ysFound(id) || !DATA.ysGfIds(id).includes(gid)) return; const s = this.s, cost = this.ysGfCost(id);
      if (this.ysGfHas(gid)) return this.log("这本功法已经兑换过了。", "sys");
      if (this.ysFav(id) < cost) return this.log(`好感度不足，需要 ${cost}（现有 ${this.ysFav(id)}）。`, "sys");
      this.ysFavPay(id, cost); const where = this.bagPutOrMail({ t: "gfb", id: gid, n: 1 });
      if (!s.ysGfGot || typeof s.ysGfGot !== "object") s.ysGfGot = {}; s.ysGfGot[gid] = 1;
      this.log(`好感度 −${cost}，兑换《${DATA.gongfaInfo(gid, 1).name}》，已放入${where === "mail" ? "传音" : "背包"}。`, "good"); this.after();
    },
    // 炼丹房：好感度兑换丹药，放进背包（{ t: "ysd", ys, k, n }）；每个宗门每种丹药单独算上限：
    //   s.ysDanGot[宗门][k] 已兑换颗数（≤ MAX），s.ysDanEat[宗门][k] 已服用颗数（≤ MAX）；s.ysDan（旧版直接服用、不分宗门）照样算属性
    ysDanCfg() { return Object.assign({ FAV: 120, VAL: 100, MAX: 100, LIST: [] }, this.ysCfg().DAN || {}); },
    ysDanDef(k) { return (this.ysDanCfg().LIST || []).find(x => x.k === k); },
    ysDanMap(key, id) { const s = this.s; if (!s[key] || typeof s[key] !== "object") s[key] = {}; if (!s[key][id] || typeof s[key][id] !== "object") s[key][id] = {}; return s[key][id]; },
    ysDanGotN(id, k) { return (((this.s.ysDanGot || {})[id]) || {})[k] || 0; },
    ysDanEatN(id, k) { return (((this.s.ysDanEat || {})[id]) || {})[k] || 0; },
    ysDanName(id, k) { const y = this.ysById(id), d = this.ysDanDef(k); return `${y ? y.name + "·" : ""}${d ? d.name : "丹药"}`; },
    ysDanLab(k) { if (k.startsWith("res_")) return ((DATA.elById[k.slice(4)] || {}).name || "") + "系抗性"; return { hp: "生命", atk: "攻击", def: "防御", mana: "法力", hit: "命中", dodge: "闪避", speed: "速度" }[k] || k; },
    // 灵果种子：随机 YS_N 个宗门各固定一种（s.lgYs = { 宗门 id: 序号 }，第一次用到时定下，之后不变）
    lgYsMap() { return this.s.lgYs && typeof this.s.lgYs === "object" ? this.s.lgYs : {}; },
    lgYsInit(s) {   // 新存档 / 读档（core/game.js）时定下，界面里不随机
      if (s.lgYs && typeof s.lgYs === "object" && Object.keys(s.lgYs).length) return;
      const ids = (this.ysCfg().list || []).map(y => y.id), N = DATA.lgN ? DATA.lgN() : 0, n = Math.min(ids.length, N, DATA.LG().YS_N ?? 18); if (!n) return;
      const sh = a => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
      sh(ids); const ks = sh([...Array(N).keys()]);
      s.lgYs = {}; for (let i = 0; i < n; i++) s.lgYs[ids[i]] = ks[i];
    },
    lgYsGot(id) { const r = this.s.lgYsDay; return r && r.day === this.bjDay() ? (r.n || {})[id] || 0 : 0; },
    ysBuyLgSeed(id) {
      if (!this.ysFound(id)) return; const k = this.lgYsMap()[id]; if (k === undefined || !DATA.lgDef(k)) return;
      const L = DATA.LG(), fav = this.ysDisc(id, L.YS_FAV ?? 10), lim = L.YS_DAY ?? 1;
      if (this.lgYsGot(id) >= lim) return this.log("今天已经兑换过了。", "sys");
      if (this.ysFav(id) < fav) return this.log(`好感度不足，需要 ${fav}。`, "sys");
      if (!this.addSeed(DATA.LG_BASE + k, 1)) return;
      this.ysFavPay(id, fav); const day = this.bjDay(); if (!this.s.lgYsDay || this.s.lgYsDay.day !== day) this.s.lgYsDay = { day, n: {} };
      this.s.lgYsDay.n[id] = (this.s.lgYsDay.n[id] || 0) + 1;
      this.log(`好感度 −${fav}，兑换${DATA.seedName(DATA.LG_BASE + k)} ×1，已放入背包。`, "good"); this.after();
    },
    ysLgSeedRow(id) {
      const k = this.lgYsMap()[id]; if (k === undefined || !DATA.lgDef(k)) return "";
      const L = DATA.LG(), fav = this.ysDisc(id, L.YS_FAV ?? 10), lim = L.YS_DAY ?? 1, got = this.lgYsGot(id), g = DATA.LG_BASE + k, d = DATA.lgDef(k);
      return `<div class="line"><div>${DATA.li(DATA.seedImg(g))}${DATA.seedName(g)}<small>${DATA.lgLab(d.k)} +${U.fmt(d.v)} · 今日 ${got}/${lim} · ${U.fmt(fav)} 好感</small></div><button class="sm" onclick="G.ysBuyLgSeed('${id}')" ${got >= lim || this.ysFav(id) < fav ? "disabled" : ""}>${got >= lim ? "已兑换" : "兑换"}</button></div>`;
    },
    // 购买 / 兑换统一弹窗输入数量（同宗门宝库，用户定）
    openYsDan(id, k) {
      const D = this.ysDanCfg(), d = this.ysDanDef(k); if (!d) return;
      const left = D.MAX - this.ysDanGotN(id, k), df = this.ysDisc(id, D.FAV), max = Math.min(9999, left, Math.floor(this.ysFav(id) / Math.max(1, df)));
      this.buyModal({ title: `兑换${this.ysDanName(id, k)}`, icon: DATA.li(`img/ysdan/${k}.webp`), name: this.ysDanName(id, k), sub: `${U.fmt(df)} 好感/颗 · 已兑换 ${this.ysDanGotN(id, k)}/${D.MAX}`, ok: "兑换", cost: df, cur: "好感", have: this.ysFav(id), max, call: n => this.ysBuyDan(id, k, n) });
    },
    // 炼丹房丹方（data/craft.js 生成 ys_宗门id_k）：好感度兑换后直接进炼丹学习队列（不进背包），学习 DAN.LEARN_MIN 分钟（用户定 2026-11-28：60）
    ysDfType(id, k) { const t = `ys_${id}_${k}`; return DATA.recipes[t] ? t : ""; },
    ysBuyDf(id, k) {
      const s = this.s; if (!this.ysFound(id)) return; const t = this.ysDfType(id, k); if (!t) return; const g = DATA.recipes[t].ysG || 0, key = t + "|" + g;
      if (s.recipes.includes(key)) return this.log("已经学会了。", "sys");
      const D = this.ysDanCfg(), fav = this.ysDisc(id, D.RECIPE_FAV || 1200); if (this.ysFav(id) < fav) return this.log(`好感度不足，需要 ${fav}。`, "sys");
      if (!this.lqCan("dan", key)) return;
      this.ysFavPay(id, fav); this.lqAdd("dan", { key, k: "dan", ms: (D.LEARN_MIN ?? 60) * 60000 });
      this.log(`好感度 −${fav}，开始学习${DATA.danName(t, g)}丹方（${D.LEARN_MIN ?? 60} 分钟）。`, "good"); this.closeModal(); this.after();
    },
    ysBuyDan(id, k, n) {
      return this.log("炼丹房已改为兑换丹方。", "sys");
      if (!this.ysFound(id)) return; const D = this.ysDanCfg(), d = this.ysDanDef(k); if (!d) return;
      const left = D.MAX - this.ysDanGotN(id, k); if (left <= 0) return this.log(`${this.ysDanName(id, k)}已兑换满 ${D.MAX} 颗。`, "sys");
      n = Math.max(1, Math.min(9999, Math.floor(+n) || 1, left));
      const cost = this.ysDisc(id, D.FAV) * n; if (this.ysFav(id) < cost) return this.log(`好感度不足，需要 ${cost}（现有 ${this.ysFav(id)}）。`, "sys");
      if (!this.bagAdd(x => x.t === "ysd" && x.ys === id && x.k === k, c => ({ t: "ysd", ys: id, k, n: c }), n, "背包已满，兑换失败。")) return;
      this.ysFavPay(id, cost); const got = this.ysDanMap("ysDanGot", id); got[k] = (got[k] || 0) + n;
      this.log(`好感度 −${cost}，兑换${this.ysDanName(id, k)} ×${n}，已放入背包。`, "good"); this.after();
    },
    eatYsDan(i, n) {
      if (this.tribBusy && this.tribBusy()) return this.log("渡劫中不能服用丹药。", "sys");
      const it = this.s.bag[i]; if (!it || it.t !== "ysd") return; const D = this.ysDanCfg();
      n = Math.min(Math.floor(+n) || 1, it.n, D.MAX - this.ysDanEatN(it.ys, it.k));
      if (n <= 0) return this.log(`${this.ysDanName(it.ys, it.k)}已达服用上限。`, "sys");
      const e = this.ysDanMap("ysDanEat", it.ys); e[it.k] = (e[it.k] || 0) + n;
      this.log(`服下${this.ysDanName(it.ys, it.k)} ×${n}，${this.ysDanLab(it.k)} +${U.fmt(D.VAL * n)}。`, "good");
      this.removeAt(i, n); this.closeModal(); this.after();
    },
    ysDanBonus() {
      const D = this.ysDanCfg(), b = {}, add = (k, n) => { if (n > 0 && this.ysDanDef(k)) b[k] = (b[k] || 0) + Math.min(n, D.MAX) * D.VAL; };
      for (const k in this.s.ysDan || {}) if (typeof this.s.ysDan[k] === "number") add(k, this.s.ysDan[k]);
      for (const id in this.s.ysDanEat || {}) for (const k in this.s.ysDanEat[id] || {}) add(k, this.s.ysDanEat[id][k]);
      return b;
    },
    // 心得（config/yinshi.js 的 CFG.xinde）：背包 { t: "xd", k: "dan" | "qi", src: "ys" | "js", id: 宗门 id / 地图序号, v: 卷 }（旧版只有 ys: 宗门 id）
    //   已买 / 已学：s.ysXdGot / s.ysXdLearn / s.jsXdGot / s.jsXdLearn [id][k] = 卷号数组
    xdCfg(src) { const X = CFG.xinde || {}; return Object.assign({ VOLS: src === "js" ? 1 : 10, PCT: src === "js" ? 12 : 42, CURVE: 1 }, X[src] || {}); },
    xdOrder(src) {
      if (src === "js") { const W = DATA.worldMapIdx || {}, o = []; for (const w of ["xian", "ming", "mo", "shen"]) for (const a of W[w] || []) o.push(a); return o.sort((p, q) => p - q); }
      return this.ysList().map((y, i) => [y, i]).sort((p, q) => p[0].a - q[0].a || p[1] - q[1]).map(p => p[0].id);
    },
    xdN(src) { return this.xdOrder(src).length * this.xdCfg(src).VOLS; },
    xdRank(src, id, v) { const i = this.xdOrder(src).indexOf(src === "js" ? +id : id); return i < 0 ? -1 : i * this.xdCfg(src).VOLS + v; },
    xdItem(it) { return { k: it.k === "qi" || it.k === "jl" ? it.k : "dan", src: it.src === "js" ? "js" : "ys", id: it.id !== undefined ? it.id : it.ys, v: it.v | 0 }; },
    xdTotalExp(k) { const M = this.craftMax(k); let T = 0; for (let l = 1; l < M; l++) T += this.craftNeed(k, l); return T; },
    /* 心得经验：每组按卷序线性递增，合计 = 满阶总经验 × PCT%。
     * 隐世：最后一卷 = 第一卷 × ys.RATIO；四界：最后一本 = 隐世第一卷 × PRICE[1]/PRICE[0]（这样最贵 PRICE[1]、最便宜 PRICE[0]），第一本由合计反推。
     * 价格 = 经验 × 固定单价（同一种技艺每点经验一样贵），最贵那本 = PRICE[1] */
    xdEnds(k, src) {
      const P = (CFG.xinde || {}).PRICE || [100000, 3000000], T = this.xdTotalExp(k), ys = this.xdCfg("ys"), Ny = this.xdN("ys");
      const a = T * (ys.PCT || 0) / 100 * 2 / (Ny * (1 + (ys.RATIO || 1)));   // 隐世第一卷
      if (src === "ys") return [a, a * (ys.RATIO || 1)];
      const X = this.xdCfg("js"), N = this.xdN("js"), last = a * P[1] / P[0];
      return [Math.max(0, T * (X.PCT || 0) / 100 * 2 / N - last), last];
    },
    xdExp(k, src, id, v) {
      if (k === "jl") return 0;
      const r = this.xdRank(src, id, v), N = this.xdN(src); if (r < 0 || !N) return 0;
      const [e0, e1] = this.xdEnds(k, src); return Math.round(N > 1 ? e0 + (e1 - e0) * r / (N - 1) : e0);
    },
    xdPrice(k, src, id, v) {
      const sm = src === "js" ? (+((CFG.xinde || {}).JS_MULT || {})[(DATA.maps[+id] || {}).w] || 1) : (+(CFG.xinde || {}).YS_MULT || 1);   // 四界坊市 × 本界 JS_MULT；隐世宗门 × YS_MULT
      if (k === "jl") return this.xdJl().PRICE * sm;
      const P = (CFG.xinde || {}).PRICE || [100000, 3000000], hi = Math.max(this.xdEnds(k, "ys")[1], this.xdEnds(k, "js")[1]);
      return Math.round(P[1] * this.xdExp(k, src, id, v) / hi / 1000) * 1000 * sm;
    },
    xdName(k, src, id, v) {
      const pre = src === "js" ? ((DATA.maps[+id] || {}).name || "") : ((this.ysById(id) || {}).name || "");
      return `${pre}${this.xdLab(k)}心得${this.xdCfg(src).VOLS > 1 ? ` 第${v + 1}卷` : ""}`;
    },
    xdLab(k) { return k === "qi" ? "炼器" : k === "jl" ? "聚灵阵" : "炼丹"; },
    // 聚灵阵心得（只在四界坊市卖，CFG.xinde.jl）：每本学完永久 + GATHER 固定聚灵（每 10 秒，不吃任何 % 加成），没有技艺经验
    xdJl() { return Object.assign({ GATHER: 120000, PRICE: 12000000 }, (CFG.xinde || {}).jl || {}); },
    xdJlGather() { const L = this.s.jsXdLearn || {}; let n = 0; for (const id in L) n += ((L[id] || {}).jl || []).length; return n * this.xdJl().GATHER;
    },
    xdQ(src, id, v) { const N = this.xdN(src); return N ? Math.min(5, Math.floor(this.xdRank(src, id, v) / N * 6)) : 0; },
    xdHas(src, what, id, k, v) { return ((((this.s[src + "Xd" + what] || {})[id]) || {})[k] || []).includes(v); },
    xdMark(src, what, id, k, v) { const m = this.ysDanMap(src + "Xd" + what, id); if (!Array.isArray(m[k])) m[k] = []; if (!m[k].includes(v)) m[k].push(v); },
    // 学完的心得卷数 × SPD = 炼丹 / 炼器速度 %
    xdSpeed(k) { let n = 0; for (const sr of ["ys", "js"]) { const L = this.s[sr + "XdLearn"] || {}; for (const id in L) n += ((L[id] || {})[k] || []).length; } return n * ((CFG.xinde || {}).SPD ?? 1); },
    xdBuy(src, id, k, v) {
      const s = this.s; src = src === "js" ? "js" : "ys"; v = Math.floor(+v); if (src === "js") id = +id;
      if ((k !== "dan" && k !== "qi" && !(k === "jl" && src === "js")) || !(v >= 0 && v < this.xdCfg(src).VOLS) || this.xdRank(src, id, v) < 0) return;
      if (src === "ys" && !this.ysFound(id)) return;
      if (src === "js" && !this.realmOK((DATA.jieGfOf("jshop", id) || {}).reqRealm)) return this.log("境界不足。", "sys");
      if (this.xdHas(src, "Got", id, k, v)) return this.log("这卷心得已经买过了。", "sys");
      const p = this.xdPrice(k, src, id, v); if ((s.stone || 0) < p) return this.log(`灵石不足，需要 ${U.fmt(p)}。`, "sys");
      s.stone -= p; const where = this.bagPutOrMail({ t: "xd", k, src, id, v, n: 1 }); this.xdMark(src, "Got", id, k, v);
      this.log(`灵石 −${U.fmt(p)}，购得${this.xdName(k, src, id, v)}，已放入${where === "mail" ? "传音" : "背包"}。`, "good"); this.after();
    },
    ysBuyXd(id, k, v) { return this.xdBuy("ys", id, k, v); },
    xdKey(x) { return `xd|${x.src}|${x.id}|${x.k}|${x.v}`; },
    xdCh(k) { return k === "qi" ? "forge" : k === "jl" ? "gf" : "dan"; },   // 聚灵阵心得走功法学习队列
    learnXd(i) {
      const it = this.s.bag[i]; if (!it || it.t !== "xd" || it.lq) return; const x = this.xdItem(it), ch = this.xdCh(x.k), key = this.xdKey(x);
      if (this.xdHas(x.src, "Learn", x.id, x.k, x.v)) { this.removeAt(i, 1); this.closeModal(); this.after(); return this.log("这卷心得已经学过了。", "sys"); }
      if (!this.lqCan(ch, key)) return;
      it.lq = 1; this.lqAdd(ch, Object.assign({ key, k: "xd", ms: ((CFG.xinde || {}).MIN ?? 30) * 60000 }, { xk: x.k, src: x.src, id: x.id, v: x.v }));
      this.closeModal(); this.after();
    },
    // 学习队列里的心得学完（gongfa.js lqDone 调用）
    xdLearnDone(c) {
      const i = this.s.bag.findIndex(it => it && it.t === "xd" && it.lq && this.xdKey(this.xdItem(it)) === c.key); if (i >= 0) this.removeAt(i, 1);
      const k = c.xk, src = c.src; if (this.xdHas(src, "Learn", c.id, k, c.v)) return;
      if (k === "jl") { this.xdMark(src, "Learn", c.id, k, c.v); this.dirty(); return this.log(`研读完${this.xdName(k, src, c.id, c.v)}，每 10 秒聚灵永久 +${U.fmt(this.xdJl().GATHER)}。`, "gold"); }
      const e = this.xdExp(k, src, c.id, c.v), sp = (CFG.xinde || {}).SPD ?? 1; this.xdMark(src, "Learn", c.id, k, c.v); this.addCraftExp(k, e);
      this.log(`研读完${this.xdName(k, src, c.id, c.v)}，${CFG.craftsman[k].name}经验 +${U.fmt(e)}，${k === "qi" ? "炼器" : "炼丹"}速度 +${sp}%。`, "gold");
    },
    xdRows(src, id, k) {
      const X = this.xdCfg(src), st = this.s.stone || 0, sp = (CFG.xinde || {}).SPD ?? 1; let h = "";
      for (let v = 0; v < X.VOLS; v++) { const got = this.xdHas(src, "Got", id, k, v), p = this.xdPrice(k, src, id, v);
        h += `<div class="line"><div>${DATA.li(DATA.iconImg("xd_" + k))}<span class="q${this.xdQ(src, id, v)}">${this.xdName(k, src, id, v)}</span><small>${k === "jl" ? `每 10 秒聚灵永久 +${U.fmt(this.xdJl().GATHER)}` : `${CFG.craftsman[k].name}经验 +${U.fmt(this.xdExp(k, src, id, v))} · ${this.xdLab(k)}速度 +${sp}%`}</small></div>${got ? `<span class="q5">已购买</span>` : `<button class="sm" onclick="G.xdBuy('${src}','${id}','${k}',${v})" ${st < p ? "disabled" : ""}>${U.fmt(p)} 灵石</button>`}</div>`; }
      return `<h3>${this.xdLab(k)}心得<small>灵石 ${U.fmt(st)}</small></h3>${h}`;
    },
    ysXdRows(id, k) { return this.xdRows("ys", id, k); },
    // 打开宗门地图（纯界面）
    ysOpen(id) { this.ysHall = null; this.ysPick = id && this.ysById(id) ? id : null; this.render(); this.viewScroll(0); },
    ysHallBack() { this.ysHall = null; this.render(); this.viewScroll(0); },
    openYsPlace(id, pid) {
      const y = this.ysById(id), p = (this.ysCfg().PLACES || []).find(x => x.id === pid); if (!y || !p) return;
      const head = `<h2>${y.name} · ${p.name}</h2><p class="ysfavp">好感度 <b>${U.fmt(this.ysFavRaw(id))}</b></p>`, close = `<div class="btns"><button onclick="G.closeModal()">关闭</button></div>`;
      if (pid === "shiwu") {
        const f = ((this.ysCfg().TASK || {}).FAV || 10) + this.ysTaskAdd(id);
        const rows = this.ysTasks(id).map((t, i) => { const nm = DATA.matName(t.kind, t.g), have = this.countMat(t.kind, t.g);
          return `<div class="line"><div>提交 ${nm} ×${t.n}<small>现有 ${U.fmt(have)} · 好感度 +${f}</small></div>${t.done ? `<span class="q5">已完成</span>` : `<button class="sm" onclick="G.ysSubmit('${id}',${i})" ${have < t.n ? "disabled" : ""}>提交</button>`}</div>`; }).join("")
          + (() => { const T = this.ysCfg().TASK || {}, L = T.FRAG || [], k = this.ysFragDone(id), fh = this.ysFragN(id); if (!L.length || !this.ysSts(id).length) return "";   // 神通碎片：一行，每天 L.length 次
            const end = k >= L.length, need = end ? L[L.length - 1] : L[k], ff = (+((T.FRAG_FAV || [])[end ? L.length - 1 : k] ?? 10) || 0) + this.ysTaskAdd(id);
            return `<div class="line"><div>提交 ${this.ysFragName(id)} ×${need}<small>现有 ${U.fmt(fh)} · 好感度 +${ff} · 今日 ${k}/${L.length}</small></div>${end ? `<span class="q5">已完成</span>` : `<button class="sm" onclick="G.ysSubmitFrag('${id}')" ${fh < need ? "disabled" : ""}>提交</button>`}</div>`; })();
        return this.modal(`${head}${rows}${close}`);
      }
      if (pid === "gf") {
        const cost = this.ysGfCost(id), fav = this.ysFav(id);
        const rows = DATA.ysGfIds(id).map(gid => { const g = DATA.gongfaInfo(gid, 1), has = this.ysGfHas(gid);
          return `<div class="line"><div>${DATA.li(DATA.skillIcon(g))}《${g.name}》<small>${g.star}星${g.label ? ` · ${g.label}每层 +${this.gfValue(g, g.perLv)}` : ""}</small></div>${has ? `<span class="q5">已兑换</span>` : `<button class="sm" onclick="G.ysBuyGf('${id}','${gid}')" ${fav < cost ? "disabled" : ""}>${cost} 好感</button>`}</div>`; }).join("");
        return this.modal(`${head}${rows}${close}`);
      }
      if (pid === "dan") {
        const D = this.ysDanCfg(), fav = this.ysFav(id), cost = this.ysDisc(id, D.RECIPE_FAV || 1200), s = this.s;
        const rows = (D.LIST || []).map(d => { const t = this.ysDfType(id, d.k); if (!t) return ""; const g = DATA.recipes[t].ysG || 0;
          const has = s.recipes.includes(t + "|" + g), inBag = s.bag.some(x => x && x.t === "dfb" && x.type === t && x.g === g), lq = this.lqHas("dan", t + "|" + g);
          return `<div class="line"><div>${DATA.li(DATA.danIcon(t))}${DATA.danName(t, g)}丹方<small>${DATA.recipeEffect(t, g)} · 服用上限 ${U.fmt(DATA.danLimit(t, g))} 颗</small></div>${has ? `<span class="q5">已学会</span>` : lq ? `<span class="q5">${lq === 1 ? "学习中" : "排队中"}</span>` : inBag ? `<span class="q5">已在背包</span>`
            : `<button class="sm" onclick="G.ysBuyDf('${id}','${d.k}')" ${fav < cost ? "disabled" : ""}>${U.fmt(cost)} 好感</button>`}</div>`; }).join("");
        return this.modal(`${head}${this.ysLgSeedRow(id)}${rows}${this.ysXdRows(id, "dan")}${close}`);
      }
      if (pid === "qi") return this.modal(`${head}${this.ysBpHtml(id)}${this.ringShopHtml(id)}${this.ysXdRows(id, "qi")}${close}`);   // 神界：十一、十二星图谱图纸（YS_BP）；烈阳戒（观星阁）/ 玄武戒（万化神宫）图纸、专用材料
      if (pid === "hall") {
        const need = this.ysCfg().HALL_FAV || 1000;
        if (this.ysFav(id) < need && !this.ysHallFree(id)) return this.modal(`${head}<p>好感度达到 ${U.fmt(need)} 才能进入宗门大殿。</p>${close}`);
        this.closeModal(); this.ysHall = id; this.render(); this.viewScroll(0); return;
      }
      if (pid === "lm") return this.lmHas(id) ? this.modal(`${head}${this.lmHtml(id)}${close}`) : this.modal(`${head}<p>本宗没有灵脉。</p>${close}`);
      if (pid === "mj") {
        const M = this.ysCfg().MJ || {}, i = this.ysMjIdx(id), left = i < 0 ? 0 : this.mjLeft(i, "ys"), x = this.s.explore, on = x && x.mk === "ys" && x.mj === i;
        const req = M.FAV_REQ || 0, cost = M.FAV_COST === undefined ? 5 : M.FAV_COST, ok = this.ysFav(id) >= req && this.ysFav(id) >= cost && left > 0;
        return this.modal(`${head}<p>${req ? `好感度达到 ${U.fmt(req)} 可进入，` : ""}每次消耗好感度 ${cost}，每天 ${M.DAILY || 1} 次。</p>
          <div class="btns">${on ? `<button class="primary" onclick="G.stopNow();G.closeModal()">停止</button>` : `<button class="primary" onclick="G.ysEnterMj('${id}')" ${ok ? "" : "disabled"}>进入</button>`}<button onclick="G.closeModal()">关闭</button></div>`);
      }
      this.modal(`${head}<p>尚未开放，敬请期待。</p>${close}`);
    },
    /* ---------- 宗门秘境（和秘境共用 mjXxx，k = "ys"，存档 s.ysm）---------- */
    ysMjCfg() {
      const C = this.ysCfg(); if (this._ysMjC && this._ysMjC.src === C) return this._ysMjC.cfg;
      const M = C.MJ || {}, list = this.ysList().map(y => ({ name: y.name + "秘境", bossName: y.name + "护山神兽", ys: y.id, a: y.a, monsters: [], extra: {}, get realm() { return (CFG.monster.MAP_REALM || [])[y.a] || 0; } }));
      const cfg = Object.assign({ DAILY: 1, TIME: 100, MONSTERS: 12, ELITES: 5, BOSS: 1, HERB: 0, ORE: 0 }, M, { list });
      this._ysMjC = { src: C, cfg }; return cfg;
    },
    ysMjIdx(id) { return this.ysMjCfg().list.findIndex(d => d.ys === id); },
    ysEnterMj(id) {
      const s = this.s, M = this.ysCfg().MJ || {}, i = this.ysMjIdx(id); if (!this.ysFound(id) || i < 0) return;
      const req = M.FAV_REQ || 0, cost = M.FAV_COST === undefined ? 5 : M.FAV_COST;
      if (req && this.ysFav(id) < req) return this.log(`好感度达到 ${req} 才能进入宗门秘境。`, "sys");
      if (this.ysFav(id) < cost) return this.log(`好感度不足 ${cost}。`, "sys");
      if (this.mjLeft(i, "ys") <= 0) return this.log("宗门秘境今天已经进过了。", "sys");
      if (s.trib && !s.trib.result) return this.log("渡劫中，不能外出。", "sys");
      if (s.explore) this.stopExplore("更换");
      this.ysFavPay(id, cost); const m = this.mjState("ys"); if (!m.found.includes(i)) m.found.push(i);
      this.mjStart(i, true, null, null, "ys"); this.closeModal(); this.exploreOpen = true; this.exInfo = "ex"; this.after();
    },
    /* ---------- 神通（宗门大殿）：s.ysSt[神通id] = 已修炼总级数（0 ~ 节点数 × LV），修满 = 领悟；s.stEq = 出战的神通 id（最多 EQ_MAX 个）---------- */
    ysStCfg() { return this.ysCfg().SHENTONG || {}; },
    stDef(id) { return (this.ysStCfg().LIST || []).find(x => x.id === id) || null; },
    ysSts(sid) { const y = this.ysById(sid); return y ? [].concat(y.st || []).map(id => this.stDef(id)).filter(Boolean) : []; },   // 这个宗门能修的神通
    stSect(id) { return this.ysList().find(y => [].concat(y.st || []).includes(id)) || null; },
    ysFragName(sid) { const n = this.ysSts(sid).map(d => d.name).join("、"); return n ? `神通碎片 · ${n}` : "神通碎片"; },
    stName(id) { const d = this.stDef(id); return d ? d.name : "神通"; },
    ysStMax() { const C = this.ysStCfg(); return (C.NODES || []).length * (C.LV || 10); },
    // 旧存档按宗门 id 记的进度，改记到该宗门第一种神通
    ysStFix() { const S = this.s.ysSt; if (!S || typeof S !== "object") return (this.s.ysSt = {});
      for (const k in S) if (!this.stDef(k) && this.ysById(k)) { const d = this.ysSts(k)[0]; if (d) S[d.id] = Math.max(S[d.id] || 0, S[k] || 0); delete S[k]; } return S; },
    ysStLv(id) { return Math.min(this.ysStMax(), (this.ysStFix()[id]) || 0); },
    stLearned(id) { return !!this.stDef(id) && this.ysStLv(id) >= this.ysStMax(); },
    // 学习下一级的消耗 { frag 碎片, stone 灵石 }（神通自己写了 learn 就用它的）
    ysStCost(id) { const C = this.ysStCfg(), d = this.stDef(id) || {}, Ln = d.learn || {}, lv = this.ysStLv(id), n = Math.floor(lv / (C.LV || 10));
      if (lv >= this.ysStMax()) return { frag: 0, stone: 0 };
      const at = (A, i) => (A || [])[Math.min(i, (A || []).length - 1)];
      return { frag: at(Ln.frag || C.COST, n) || 1, stone: at(Ln.stone || C.STONE, n) || 0 }; },
    // 扣本宗门碎片 + 灵石；不够返回 false（并提示）
    stPay(sid, c) {
      const s = this.s, have = this.ysFragN(sid), nm = this.ysFragName(sid);
      if (have < c.frag) { this.log(`${nm}不足，需要 ${c.frag} 个（现有 ${have}）。`, "sys"); return false; }
      if ((s.stone || 0) < c.stone) { this.log(`灵石不足，需要 ${U.fmt(c.stone)}（现有 ${U.fmt(s.stone || 0)}）。`, "sys"); return false; }
      let n = c.frag; for (let i = s.bag.length - 1; i >= 0 && n > 0; i--) { const it = s.bag[i]; if (!it || it.t !== "stp" || it.id !== sid) continue; const k = Math.min(n, it.n || 1); this.removeAt(i, k); n -= k; }
      s.stone -= c.stone; return true;
    },
    stCanPay(sid, c) { return this.ysFragN(sid) >= c.frag && (this.s.stone || 0) >= c.stone; },
    stCostTxt(sid, c) { return `${this.ysFragName(sid)} ${c.frag} 个、灵石 ${U.fmt(c.stone)}`; },
    ysFragN(sid) { return this.s.bag.reduce((t, it) => t + (it && it.t === "stp" && it.id === sid ? it.n || 1 : 0), 0); },
    ysHallFree(id) { return DATA.isTest() || (this.ysCfg().HALL_FREE || []).includes(id); },   // 测试模式（调试人物）不限好感度
    ysHallOk(id) { return this.ysHallFree(id) || this.ysFav(id) >= (this.ysCfg().HALL_FAV || 1000); },
    // 每级属性 = MAX ÷ 总级数（神通不分星级，修满正好到上限）
    ysStPer() { const C = this.ysStCfg(), M = C.MAX || {}, mx = this.ysStMax() || 1, o = {};
      for (const key in M) o[key] = M[key] / mx; return o; },
    ysStBonus() {
      const b = {}, S = this.ysStFix(), P = this.ysStPer();
      for (const id in S) { const lv = this.ysStLv(id); if (!lv || !this.stDef(id)) continue;
        for (const k in P) { if (k === "res") DATA.elements.forEach(e => { b["res_" + e.id] = (b["res_" + e.id] || 0) + P[k] * lv; }); else b[k] = (b[k] || 0) + P[k] * lv; } }
      return b;
    },
    ysStLearn(sid, id) {
      if (!this.ysById(sid) || !this.ysHallOk(sid) || !this.ysSts(sid).some(d => d.id === id)) return;
      if (this.ysStLv(id) >= this.ysStMax()) return this.log("神通已经圆满。", "sys");
      if (!this.stPay(sid, this.ysStCost(id))) return;
      const S = this.ysStFix(); S[id] = this.ysStLv(id) + 1;
      if (S[id] >= this.ysStMax()) { this.log(`修炼圆满，领悟神通「${this.stName(id)}」！可在背包「神通秘术」里设为出战。`, "gold"); if (!this.stEqWhy(id)) this.stEqList().push(id); }
      this.after();
    },
    ysStPick(id) { this.ysStSel = id; this.render(); },
    // 神通效果说明（被动按修炼等级放大）
    stIsPas(id) { const d = this.stDef(id); return !!d && d.type === "pas"; },
    stUpMax() { return this.ysStCfg().UP_MAX || 36; },
    stUpLv(id) { return Math.min(this.stUpMax(), (this.s.stUp || {})[id] || 0); },   // 修炼等级
    stJyN(id) { return (this.s.stJy || {})[id] || 0; },   // 精研次数
    stJyDmg(id) { return this.stJyN(id) * (this.ysStCfg().JY_DMG || 0); },
    stPct(id) { const C = this.ysStCfg(); return Math.round(((C.PCT || 100) + this.stUpLv(id) * (C.LV_PCT || 0)) * 10) / 10; },   // 1.6% 每级会出小数，显示保留 1 位
    // 修炼第 n+1 级：frag + n × fragAdd、stone + n × stoneAdd（每种神通的 up）
    stUpCost(id) { const u = (this.stDef(id) || {}).up || {}, n = this.stUpLv(id); return { frag: (u.frag || 0) + n * (u.fragAdd || 0), stone: (u.stone || 0) + n * (u.stoneAdd || 0) }; },
    // 精研第 n+1 次：每 EVERY 次增加一档（JY_COST）
    stJyCost(id) { const J = this.ysStCfg().JY_COST || {}, k = J.EVERY > 0 ? Math.floor(this.stJyN(id) / J.EVERY) : 0; return { frag: (J.frag || 0) + k * (J.fragAdd || 0), stone: (J.stone || 0) + k * (J.stoneAdd || 0) }; },
    // 被动神通按修炼等级的数值：p 每回合，e 属性伤害每回合，max 最高
    stPsVal(id) { const f = (this.stDef(id) || {}).fx || {}, n = this.stUpLv(id); const p = (f.p || 0) + n * (f.lvP || 0), e = (f.eld || 0) + n * (f.lvE || 0), r = f.n || 30; return { p, e, n: r, max: p * r, maxE: e * r }; },   // 最多累加 n 回合
    stFxTxt(id) {
      const d = this.stDef(id); if (!d) return ""; const f = d.fx || {}, el = (DATA.elById[d.el] || {}).name || "", r = f.r ? `，持续 ${f.r} 回合` : "";
      const K = { atk: "攻击", def: "防御", res: `${el}系抗性`, speed: "速度", hit: "命中", dodge: "闪避" }, ks = k => [].concat(k).map(x => K[x] || x).join("、");
      const V = this.stPsVal(id), q = v => U.fmt(Math.round(v));
      return { buff: `自身${ks(f.k)} +${f.p}%${r}`, deb: `对手${ks(f.k)} −${f.p}%${r}`, shield: `获得护盾，护盾值为本次伤害的 ${f.p}%`, heal: `恢复生命，为本次伤害的 ${f.p}%`,
        stun: `${f.chance >= 100 ? "" : f.chance + "% 几率"}击晕对手 ${f.r || 1} 回合`, drain: `对手当前法力 −${f.p}%`, pshield: `对手有护盾时，本次伤害 +${f.p}%`, hp50: `对手生命高于 50% 时，本次伤害 +${f.p}%`,
        regen: `每回合恢复生命 ${q(V.p)}`, mana: `每回合恢复法力 ${q(V.p)}，属性伤害每回合 +${q(V.e)}（最多 ${V.n} 回合，共 +${q(V.maxE)}）`, grow: `每回合${ks(f.k)} +${q(V.p)}（最多 ${V.n} 回合，共 +${q(V.max)}）` }[f.t] || "";
    },
    stDescTxt(id) { const d = this.stDef(id), C = this.ysStCfg(); if (!d) return ""; const el = (DATA.elById[d.el] || {}).name || "";
      return d.type === "pas" ? `被动神通，出战即生效：${this.stFxTxt(id)}` : `${el}系主动神通，每场战斗限用 ${C.USES || 1} 次，造成全部攻击 ${U.dec(this.stPct(id) * (this.dmgAddK ? this.dmgAddK(d.el) : 1))}%${this.stJyDmg(id) ? ` + ${U.fmt(this.stJyDmg(id))} ${el}系属性` : ""} 的伤害并${this.stFxTxt(id)}`; },
    // 修炼（kind = "up"，最多 UP_MAX 级）/ 精研（kind = "jy"，只有主动，不限次数）
    stUpgrade(id, kind = "up") {
      const s = this.s; if (!this.stLearned(id)) return; const y = this.stSect(id); if (!y) return;
      const jy = kind === "jy"; if (jy && this.stIsPas(id)) return;
      if (!jy && this.stUpLv(id) >= this.stUpMax()) return this.log("修炼已满级。", "sys");
      if (!this.stPay(y.id, jy ? this.stJyCost(id) : this.stUpCost(id))) return;
      const K = jy ? "stJy" : "stUp"; if (!s[K] || typeof s[K] !== "object") s[K] = {}; s[K][id] = (jy ? this.stJyN(id) : this.stUpLv(id)) + 1;
      this.after();
    },
    ysHallView(sid) {
      const y = this.ysById(sid); if (!y) return "";
      const L0 = this.ysSts(sid); if (!L0.length) return "";
      const id = L0.some(d => d.id === this.ysStSel) ? this.ysStSel : L0[0].id, nm = this.stName(id);
      const tabs = L0.length > 1 ? `<div class="sttabs">${L0.map(d => `<button class="${d.id === id ? "on" : ""}" onclick="G.ysStPick('${d.id}')">${d.name}</button>`).join("")}</div>` : "";
      const C = this.ysStCfg(), N = (C.NODES || []).slice().reverse(), L = C.LV || 10, lv = this.ysStLv(id), max = this.ysStMax(), cur = Math.min(N.length - 1, Math.floor(lv / L));
      const POS = [[82, 94], [63, 92], [44, 90], [25, 86], [15, 76], [32, 70], [51, 67], [70, 63], [84, 53], [70, 43], [49, 40], [30, 30]];   // 修炼顺序：辰 → 天
      const pos = i => POS[i] || [50, 90 - i * 8];
      const line = `<svg class="stline" viewBox="0 0 100 100" preserveAspectRatio="none"><polyline points="${[...N.map((_, i) => pos(i).join(",")), "58,14"].join(" ")}"/></svg>`;
      const nodes = N.map((n, i) => { const v = Math.max(0, Math.min(L, lv - i * L)), [x, yy] = pos(i);
        return `<div class="stn${v >= L ? " full" : ""}${i === cur && lv < max ? " cur" : ""}" style="left:${x}%;top:${yy}%"><b>${n}</b><small>${v}/${L}</small></div>`; }).join("");
      const P = this.ysStPer(), lab = { hp: "生命", atk: "攻击", def: "防御", mana: "法力" };   // 六系抗性每系单独一行
      const sr = (n, k) => `<span>${n}：<b>${U.fmt(Math.round(P[k] * lv))}</b></span>`;
      const stats = Object.keys(P).flatMap(k => k === "res" ? DATA.elements.map(e => sr(`${e.name}系抗性`, k)) : [sr(lab[k] || k, k)]).join("");
      const c = this.ysStCost(id), ok = this.stCanPay(sid, c);
      return `${tabs}<div class="sthall" style="background-image:url(img/map/st_bg.webp)"><div class="sttip">${lv >= max ? `已领悟神通「${nm}」` : `修炼圆满后，可领悟神通「${nm}」`}</div>
        <div class="stmap">${line}<div class="stcore${lv >= max ? " full" : ""}" style="left:58%;top:14%;cursor:pointer" onclick="G.ysStInfo('${id}')"><img src="img/icons/st_frag.png" alt=""></div><div class="stcn" style="left:58%;top:14%"><b>${nm}</b><small>${lv}/${max}</small></div>${nodes}</div>
        <div class="btns stbtn"><button class="primary" onclick="G.ysStLearn('${sid}','${id}')" ${lv >= max || !ok ? "disabled" : ""}>${lv >= max ? "已圆满" : "修炼"}</button></div>
        ${lv < max ? `<p class="stcost">消耗 ${this.stCostTxt(sid, c)}（现有碎片 ${U.fmt(this.ysFragN(sid))}、灵石 ${U.fmt(this.s.stone || 0)}）</p>` : ""}</div>
        <div class="card stcard"><h3>累积提高属性</h3><div class="ststat">${stats}</div></div>
        <div class="btns stbtn"><button class="primary" onclick="G.openYsRank('${sid}')">职位晋升</button></div>`;
    },
    // 宗门大殿：点中间的神通图片看神通效果
    ysStInfo(id) { const d = this.stDef(id); if (!d) return;
      this.modal(`<div class="stpop">${this.stIcon(d, "big")}<h2 class="q1">${d.name}</h2><p class="desc">${this.stDescTxt(id)}。</p></div><div class="btns"><button onclick="G.closeModal()">关闭</button></div>`); },
    /* ---------- 背包「神通秘术」：已领悟的神通，最多 EQ_MAX 个出战 ---------- */
    // 神通位：SLOT_SS[i] = 开启第 i+1 个位需要的神识强度（s.ssPow）
    stSlotSS() { const C = this.ysStCfg(); return C.SLOT_SS || Array(C.EQ_MAX || 3).fill(0); },
    stSlotN() { const p = this.s.ssPow || 0; return this.stSlotSS().filter(v => p >= v).length; },
    stEqList() { const s = this.s; if (!Array.isArray(s.stEq)) s.stEq = []; const pm = this.ysStCfg().PAS_MAX ?? 99; let np = 0;
      const k = s.stEq.filter((x, i, a) => this.stLearned(x) && a.indexOf(x) === i && (!this.stIsPas(x) || ++np <= pm)).slice(0, this.stSlotN());
      s.stEq.splice(0, s.stEq.length, ...k); return s.stEq; },   // 原地改，别处拿着的引用不失效
    // 不能出战的原因（能出战返回 ""）
    stEqWhy(id) {
      const E = this.stEqList(), n = this.stSlotN(), pm = this.ysStCfg().PAS_MAX ?? 99;
      if (!this.stLearned(id)) return "还没领悟"; if (E.includes(id)) return "";
      if (E.length >= n) return n < this.stSlotSS().length ? "神通位已满" : "出战已满";
      if (this.stIsPas(id) && E.filter(x => this.stIsPas(x)).length >= pm) return `被动最多 ${pm} 个`;
      return "";
    },
    stEquip(id) {
      if (!this.stLearned(id)) return; const E = this.stEqList();
      if (E.includes(id)) E.splice(E.indexOf(id), 1);
      else { const w = this.stEqWhy(id); if (w) return this.log(`${w}，先取下一个神通。`, "sys"); E.push(id); }
      this.after();
    },
    // 神通图标：config/yinshi.js 里写 img: "img/st/xxx.webp" 就用图片，没写就按属性颜色画一个带名字的圆章
    stIcon(d, cls = "") {
      const EC = { jin: [240, 210, 110], mu: [110, 210, 130], shui: [100, 170, 255], huo: [255, 120, 70], tu: [200, 150, 90], lei: [180, 140, 255] };
      const c = d.animCol || EC[d.el] || [200, 200, 220], rgb = c.join(",");
      return d.img ? `<img class="sticon ${cls}" src="${d.img}" alt="${d.name}">`
        : `<span class="sticon ${cls}" style="--c:${rgb}"><b>${d.name.slice(0, 2)}</b><b>${d.name.slice(2, 4)}</b></span>`;
    },
    stPageView() {
      const C = this.ysStCfg(), SS = this.stSlotSS(), mx = SS.length, n = this.stSlotN(), E = this.stEqList(), all = C.LIST || [], got = all.filter(d => this.stLearned(d.id));
      const slots = SS.map((need, i) => { const d = E[i] && this.stDef(E[i]);
        return d ? `<div class="stslot on" onclick="G.stPop('${d.id}')">${this.stIcon(d)}<small>${d.name}</small></div>`
          : i < n ? `<div class="stslot"><span class="sticon empty">空</span><small>未出战</small></div>`
          : `<div class="stslot lock"><span class="sticon empty">锁</span><small>神识 ${need}</small></div>`; }).join("");
      const grid = got.length ? `<div class="stgrid">${got.map(d => `<div class="stcell${E.includes(d.id) ? " on" : ""}" onclick="G.stPop('${d.id}')">${this.stIcon(d)}<small>${d.name}</small><i>${d.type === "pas" ? "被动" : (DATA.elById[d.el] || {}).name + "系"} · ${this.stUpLv(d.id)}级</i></div>`).join("")}</div>`
        : "";
      return `<div class="card"><h3>出战神通 ${E.length} / ${n}</h3><div class="stslots">${slots}</div><p class="desc small">被动神通最多出战 ${C.PAS_MAX ?? mx} 个，主动不限。</p></div>
        <div class="card"><h3>已领悟神通 ${got.length}</h3>${grid}</div>`;
    },
    // 点神通图标：信息 + 出战 / 修炼 / 精研
    stPop(id) {
      const d = this.stDef(id); if (!d || !this.stLearned(id)) return this.closeModal && this.closeModal();
      const E = this.stEqList(), on = E.includes(id), why = this.stEqWhy(id), y = this.stSect(id), sid = y ? y.id : "", pas = d.type === "pas";
      const UM = this.stUpMax(), lv = this.stUpLv(id), full = lv >= UM, uc = this.stUpCost(id), jc = this.stJyCost(id), cc = c => `${U.fmt(c.frag)} 碎片、${U.fmt(c.stone)} 灵石`;
      this.modal(`<div class="stpop">${this.stIcon(d, "big")}<h2 class="q1">${d.name}</h2>
        <p>${pas ? "被动神通" : (DATA.elById[d.el] || {}).name + "系主动神通"}${y ? ` · ${y.name}` : ""}${on ? " · <b class=\"gold\">出战中</b>" : ""}</p>
        <p>修炼 ${lv} / ${UM}${pas ? "" : ` · 精研 ${U.fmt(this.stJyN(id))} 次（属性伤害 +${U.fmt(this.stJyDmg(id))}）`}</p>
        <p class="desc">${this.stDescTxt(id)}。</p>
        <p class="small">${y ? this.ysFragName(y.id) : "神通碎片"} 现有 ${U.fmt(y ? this.ysFragN(y.id) : 0)} · 灵石 ${U.fmt(this.s.stone || 0)}<br>修炼${full ? "已满级" : `消耗 ${cc(uc)}`}${pas ? "" : `<br>精研消耗 ${cc(jc)}`}</p></div>
        <div class="btns"><button class="${on ? "" : "primary"}" onclick="G.stAct('${id}','eq')" ${why ? "disabled" : ""}>${on ? "取消出战" : why || "出战"}</button>
        <button onclick="G.stAct('${id}','up')" ${full || !this.stCanPay(sid, uc) ? "disabled" : ""}>修炼</button>
        ${pas ? "" : `<button onclick="G.stAct('${id}','jy')" ${!this.stCanPay(sid, jc) ? "disabled" : ""}>精研</button>`}
        <button onclick="G.closeModal()">关闭</button></div>`);
    },
    stAct(id, k) { if (k === "eq") this.stEquip(id); else this.stUpgrade(id, k); this.stPop(id); },
    // 战斗用：出战神通 → 法术同样的结构（battle 里当法术放）
    stBattleSp(st) {
      const C = this.ysStCfg();
      return this.stEqList().filter(id => !this.stIsPas(id)).map(id => { const d = this.stDef(id), el = DATA.elById[d.el]; if (!el) return null;
        return { kind: "st", stn: d, id: "st:" + id, name: d.name, el: { id: el.id, name: el.name }, atk: st.atk, pct: this.stPct(id), mul: (+CFG.gongfa.SPELL_MUL || 1) * (+CFG.gongfa.EFFECT_PCT || 1),   /* 神通算法术类：法术总倍率也乘（用户定） */ mana: Math.round((this.s.mortal ? 0 : DATA.realmStat(this.s.L, "mana") * DATA.manaRealmK(this.s.L)) * (C.MANA_PCT || 0) / 100), uses: C.USES || 1, jyDmg: this.stJyDmg(id), fuPct: 0 }; }).filter(Boolean);
    },
    // 出战的被动神通 [{ fx, m 修炼倍率 }]
    stBattlePas() { return this.stEqList().filter(id => this.stIsPas(id)).map(id => ({ fx: this.stDef(id).fx || {}, v: this.stPsVal(id), name: this.stName(id) })); },
    ysView(id) {
      const y = this.ysById(id); if (!y) return "";
      const pl = (this.ysCfg().PLACES || []).filter(p => p.id !== "lm" || this.lmHas(y.id)).map(p => `${p.img ? `<img class="ysimg" src="img/map/${p.img}" alt="" style="left:${p.x}%;top:${p.y}%;width:${p.w || 25}%" onclick="G.openYsPlace('${y.id}','${p.id}')">` : ""}<button class="ysp" style="left:${p.x}%;top:${p.y}%" onclick="G.openYsPlace('${y.id}','${p.id}')">${p.name}</button>`).join("");
      return `<div class="ysmap"><img src="img/map/ys_sect.webp" alt=""><div class="ysfav">好感度 ${U.fmt(this.ysFavRaw(y.id))}</div>${pl}</div>`;
    },

    setWorld(id) { if (this.worldId !== id) { this.mapSel = undefined; this.hallSel = null; } this.mapPage = false; this.worldId = id; this.atlasOn = false; this.atlasSub = null; this.render(); this.viewScroll(this.mapRev(id) ? -1 : 0); },
    // 六界图 / 地图卷轴 / 探索信息浮层（纯界面状态，不进服务器白名单）
    openAtlas() { this.atlasOn = true; this.atlasSub = null; this.render(); this.viewScroll(0); },
    setAtlasSub(k) { this.atlasSub = k; this.atlasOn = !k; this.adminPage = false; this.render(); this.viewScroll(0); },
    // y < 0 = 滚到最底（仙界、魔界、神界第一张图在下面）；图片陆续加载会变高，过一会儿再滚几次
    viewScroll(y) { if (typeof document === "undefined") return; const v = document.getElementById("view"); if (!v) return;
      v.scrollTop = y < 0 ? v.scrollHeight : y;
      // 图片还在加载时高度会变：玩家没自己滑动（scrollTop 没变）就继续贴到底
      if (y < 0) { const t0 = this._vsT = Date.now(); let last = v.scrollTop; [60, 200, 400, 700, 1100, 1600, 2400, 3500].forEach(ms => setTimeout(() => { if (this._vsT === t0 && Math.abs(v.scrollTop - last) < 4) { v.scrollTop = v.scrollHeight; last = v.scrollTop; } }, ms)); } },
    // 地图卷轴图片原尺寸：先写 width/height 占好高度，图片没加载完也能直接定位到第一张图
    isWH(img) { const Z = { fan0: [560, 244], fan1: [510, 300], fan2: [560, 278], fan3: [560, 272], fan4: [501, 300], fan5: [560, 293], fan6: [560, 291], fan7: [555, 300], fan8: [560, 291],
      ming0: [560, 242], ming1: [482, 300], ming2: [474, 300], mo0: [429, 300], mo1: [513, 300], mo2: [490, 300], shen0: [518, 300], shen1: [332, 300], shen2: [491, 300], xian0: [556, 300], xian1: [545, 300], xian2: [482, 300] }[img];
      return Z ? ` width="${Z[0]}" height="${Z[1]}"` : ""; },
    // 当前在显示地图卷轴：定位到第一张图（仙界、魔界、神界在最下面，其余在最上面）
    wsFirst() { if (typeof document === "undefined" || !document.querySelector("#view .wscroll")) return; this.viewScroll(this.mapRev(this.worldId || "fan") ? -1 : 0); },
    mapRev(wid) { return wid === "xian" || wid === "mo" || wid === "shen"; },   // 仙界、魔界、神界第一张图在最下面
    // 元婴出窍 / 自动探索 列表：所有能出窍 / 探索的地图（已历练通过的区域），可隐藏（存在本机）
    runHidden(k) { try { return JSON.parse(this.saveLsGet("xiu_runhide_" + k) || "[]") || []; } catch (e) { return []; } },   // 按存档分开（用户定）
    hideRun(k, key) { const h = this.runHidden(k), i = h.indexOf(key); if (i >= 0) h.splice(i, 1); else h.push(key); this.saveLsSet("xiu_runhide_" + k, JSON.stringify(h)); this.openRunList(k, 1); },
    // mg = 1：「隐藏」管理页（2026-12-07 用户定）：未隐藏的在上面、已隐藏的在下面，每行「隐藏 / 显示」；列表页本身不再有隐藏按钮、只列未隐藏的
    openRunList(k, mg) {
      const s = this.s, cq = k === "cq", hid = this.runHidden(k), rows = [];
      DATA.worlds.forEach(w => { if (!this.worldOpen(w.id)) return;
        (DATA.worldMapIdx[w.id] || []).slice().sort((a, b) => DATA.mapReq(a) - DATA.mapReq(b) || a - b).forEach(a => {
          if (!this.realmOK(DATA.mapLockReq(a)) || !this.mapUnlocked(a)) return;
          const m = DATA.maps[a];
          DATA.regionDirs.forEach((d, r) => { if (!this.regionOpen(a, r) || !this.isTrained(a, r)) return;
            const run = cq ? s.cq && s.cq.map === a && (s.cq.reg || 0) === r : s.explore && !s.explore.once && s.explore.mj === undefined && s.explore.map === a && (s.explore.reg || 0) === r;
            rows.push({ key: a + "_" + r, name: `${w.name} · ${m.name} · ${d}域`, run, act: cq ? (run ? `G.stopChuqiao(${a},${r})` : `G.openChuqiao(${a},${r})`) : run ? `G.toggleExplore(${a},${r})` : `G.exploreFromList(${a},${r})` }); });
        }); });
      const nh = rows.filter(x => hid.includes(x.key)).length, dis = cq && !s.cqLearn;
      if (mg) { const L = rows.filter(x => !hid.includes(x.key)).concat(rows.filter(x => hid.includes(x.key)));
        return this.modal(`<h2>${cq ? "元婴出窍" : "自动探索"} · 隐藏</h2>
        <div class="row small"><span>共 ${rows.length} 处 · 已隐藏 ${nh} 处</span></div>
        <div class="runlist">${L.map(x => { const h = hid.includes(x.key); return `<div class="line${h ? " dimrow" : ""}"><div>${x.name}</div><div><button class="sm pill${h ? " on" : ""}" onclick="G.hideRun('${k}','${x.key}')">${h ? "显示" : "隐藏"}</button></div></div>`; }).join("") || `<p class="desc" style="text-align:center">还没有可以${cq ? "出窍" : "探索"}的地图。</p>`}</div>
        <div class="btns"><button onclick="G.openRunList('${k}')">返回</button><button onclick="G.closeModal()">关闭</button></div>`); }
      const show = rows.filter(x => !hid.includes(x.key));
      this.modal(`<h2>${cq ? "元婴出窍" : "自动探索"}</h2>
        ${dis ? `<p class="desc" style="text-align:center">尚未学会元婴出窍。</p>` : ""}
        <div class="row small" style="align-items:center"><span>${cq ? `今日已出窍 ${U.fmt(this.cqMaxRuns() - this.cqLeftToday())} / ${U.fmt(this.cqMaxRuns())} 次` : `可探索 ${rows.length} 处${nh ? ` · 已隐藏 ${nh} 处` : ""}`}</span>${rows.length ? `<button class="sm pill" onclick="G.openRunList('${k}',1)">隐藏</button>` : ""}</div>
        <div class="runlist">${show.map(x => `<div class="line"><div>${x.name}</div><div><button class="sm pill${x.run ? " on" : ""}" onclick="${x.act}" ${dis && !x.run ? "disabled" : ""}>${x.run ? "停止" : cq ? "出窍" : "探索"}</button></div></div>`).join("") || `<p class="desc" style="text-align:center">${rows.length ? "都隐藏了。" : "还没有可以" + (cq ? "出窍" : "探索") + "的地图（先历练通过区域）。"}</p>`}</div>
        <div class="btns"><button onclick="G.closeModal()">关闭</button></div>`);
    },
    setMapPage(v) { this.mapPage = !!v; this.hallSel = null; this.render(); if (!v) this.wsBack(); },
    setExFollow() { this.exFollow = this.exFollow === false; this.render(); },
    // 这一界开放了没有（config/worldmaps.js 的 open）
    worldOpen(id) {
      if (id === "fan") return true;
      const W = (CFG.worldMaps || {})[id]; if (!W || !(DATA.worldMapIdx[id] || []).length) return false;
      if (DATA.isTest()) return true;   // 测试模式四界全开（没地图的界仍不开）
      const o = W.open || {};
      if (o.realm !== undefined && !this.realmOK(o.realm)) return false;
      if (o.map) { const a = (DATA.worldMapIdx[o.map[0]] || [])[o.map[1] - 1]; if (a === undefined || !this.isTrained(a, 3)) return false; }
      return true;
    },
    mapOpen(a) { return this.worldOpen(DATA.maps[a].w || "fan") && this.realmOK(DATA.mapLockReq(a)) && this.mapUnlocked(a); },
    // 同一界上一张地图（按境界从低到高）北域通关后才开启下一张
    mapPrev(a) {
      const idx = (DATA.worldMapIdx[DATA.maps[a].w || "fan"] || []).slice().sort((x, y) => DATA.mapReq(x) - DATA.mapReq(y) || x - y), i = idx.indexOf(a);
      return i > 0 ? idx[i - 1] : undefined;
    },
    mapUnlocked(a) {
      if (DATA.isTest()) return true;
      const p = this.mapPrev(a);
      return p === undefined || this.isTrained(p, DATA.regionCount - 1) || DATA.regionDirs.some((d, r) => this.isTrained(a, r));
    },
    // 地图、区域编号是否存在（服务器收到的参数可能是任意值，不存在的区域会让之后每次结算都出错、存档卡死）
    regionOk(a, r) { return Number.isInteger(a) && Number.isInteger(r) && !!DATA.maps[a] && r >= 0 && r < DATA.regionDirs.length && !!((CFG.monster.regions || [])[a] || [])[r]; },
    regionOpen(a, r) { return this.regionOk(a, r) && this.mapOpen(a) && (r === 0 || DATA.isTest() || this.isTrained(a, r - 1) || this.isTrained(a, r)); },   // 东域通关后开启西域，依次类推

    regionKey(a, r) { return a * DATA.regionCount + r; },
    isTrained(a, r) { return this.s.trainedR.includes(this.regionKey(a, r)); },

    // 生成怪物：a 地图、r 区域、kind = normal 普通 / elite 精英 / boss 首领（属性见 js/config/ 数值文件 monster.regions）
    makeMob(a, r, kind) {
      const R = DATA.region(a, r), b = DATA.mobMeet(R, kind), map = DATA.maps[a], wn = DATA.mobWn(a);   // 每次遇到随机层 / 功法
      const v = (x, k) => x * DATA.mobRnd(k, wn, kind, a);   // × 固定倍率（按种类 + 界）× 地图倍率 MAP_RATE
      const name = kind === "boss" ? DATA.regionBoss(a, r) : (kind === "elite" ? "精英·" : "") + (U.pick(map.monsters) || "");   // pick 空数组返 undefined 时名字里不出现“undefined”
      return this.addMagic({ name, mapA: a, Lm: R.L, kind, boss: kind === "boss", elite: kind === "elite", elKey: kind === "boss" ? `b:${a}:${r}` : "",
        hp: v(b.hp, "hp"), atk: v(b.atk, "atk"), def: v(b.def, "def"), speed: v(b.speed, "speed"), hit: v(b.hit, "hit"), dodge: v(b.dodge, "dodge"), mana: v(b.mana, "mana"), res: b.resEl || b.res, manaBr: b.manaBr, L: b.L, crit: b.crit, stl: b.stl }, kind);
    },

    // 给怪物加 属性 / 六系抗性 / 法术 / 法宝（config/mobs.js 的 mobs.magic）
    addMagic(m, kind, b = {}) {
      // kind：normal / elite / boss / tower，或直接写中文种类（考核、天将、星君、界主）
      const MG = CFG.mobs.magic || {}, M = MG[{ normal: "普通", elite: "精英", boss: "首领", tower: "试炼塔" }[kind] || kind] || {};
      m.el = "";   // 怪物没有金木水火土雷本属性（用户定）：法术 / 法宝每次随机一系；存档里的 s.mobEl 战斗不用
      const fx = m.elKey && this.mobFixOf(m.elKey); if (fx) { m.mf = (fx.mf || []).slice(); m.tfFix = fx.tf || []; }   // 定死的秘法、天赋
      m.mana = m.maxMana = b.mana !== undefined ? b.mana : m.mana || 0;   // 法力 = 修为突破 + 肉身突破的法力 × 倍率（同其他属性）
      const r0 = m.res, rv = typeof r0 === "number" ? r0 : 0;   // 数字 = 六系一样；对象 = 每系单独（真经按系分开算）
      m.res = {};
      m.wn = m.rw || (m.mapA !== undefined ? DATA.mobWn(m.mapA) : "凡界");   // 怪物在哪一界（伤害减免等按界取）
      for (const e of DATA.elements) m.res[e.id] = b.res && b.res[e.id] !== undefined ? b.res[e.id] : (r0 && typeof r0 === "object" ? +r0[e.id] || 0 : rv) * DATA.mobRnd("res_" + e.id, m.randWn || m.wn, m.randKd || (["天将", "星君", "界主"].includes(kind) ? kind : m.kind || kind), m.mapA);   // 每系抗性 = 怪物抗性（修为 + 肉身 + 真诀）× 倍率（按种类 + 界取）
      // 进战斗：六系抗性随机一系 +UP1%，两系 +UP2%[最小, 最大]，两系不变，一系 −DOWN%[最小, 最大]（用户定，config/mobs.js ELRES）
      if (!b.res) {
        const ER = Object.assign({ UP1: 24, UP2: [6, 12], DOWN: [18, 24] }, MG.ELRES || {});
        const rr = a => Array.isArray(a) ? a[0] + Math.random() * ((a[1] ?? a[0]) - a[0]) : +a || 0;
        const ids = DATA.elements.map(e => e.id).map(id => [Math.random(), id]).sort((p, q) => p[0] - q[0]).map(x => x[1]);
        const mul = (id, pct) => { if (m.res[id] !== undefined) m.res[id] *= Math.max(0, 1 + pct / 100); };
        mul(ids[0], rr(ER.UP1)); mul(ids[1], rr(ER.UP2)); mul(ids[2], rr(ER.UP2)); mul(ids[5], -rr(ER.DOWN));
        m.weakEl = ids[5];
      }
      // 护盾值、盾防御、法术 / 法宝伤害% 按地图等级在 [最小, 最大] 之间取（config/mobs.js magic.LV_RANGE）；mapA = 所在地图，试炼塔 / 考官按境界对应地图等级，其他按境界折算
      const kn = { normal: "普通", elite: "精英", boss: "首领", tower: "试炼塔" }[kind] || kind;
      const lv = m.mapA >= 0 ? DATA.mapLv(m.mapA) : kn === "试炼塔" || kn === "考核" ? DATA.mapLvByRealm(m.L) : DATA.mapLvByL(m.L);
      const LR = (MG.LV_RANGE || {})[kn] || (MG.LV_RANGE || {}).默认 || [1, 29], tq = LR[1] > LR[0] ? Math.max(0, Math.min(1, (lv - LR[0]) / (LR[1] - LR[0]))) : 0;
      const lp = (a, b) => { a = +a || 0; b = b === undefined ? a : +b || 0; return Math.round((a + (b - a) * tq) * 100) / 100; }, lpA = v => Array.isArray(v) ? lp(v[0], v[v.length - 1]) : lp(v);
      const cv = c => c ? { chance: c.几率 || 0, pct: lp(c.最小伤害 ?? c.伤害, c.最大伤害 ?? c.伤害), mana: c.消耗 || [0, 1] } : null;
      m.spell = cv(M.法术); m.fabao = cv(M.法宝); m.mapLv = lv;
      m.manaK = DATA.manaRealmK(m.L);   // 法术、法宝法力消耗的境界倍率（config/mobs.js magic.MANA_REALM）
      const MR = +((CFG.rates || {}).MOB ?? 1);   // config/rates.js 怪物属性总倍率（暴击%不乘；雷劫不走这里）
      if (MR !== 1 && MR >= 0) { for (const k of ["hp", "atk", "def", "speed", "hit", "dodge"]) if (typeof m[k] === "number") m[k] *= MR; m.mana = m.maxMana = m.mana * MR; for (const e in m.res) m.res[e] *= MR; }
      // 怪物的神通也加上神通领悟的属性（每种 = config/yinshi.js SHENTONG.MAX，同玩家修满；用户定）
      const SM = this.ysStCfg().MAX || {};
      for (const [id] of m.stl || []) { if (!this.stDef(id)) continue;
        for (const k in SM) { if (k === "res") { for (const e in m.res) m.res[e] += SM.res; } else if (k === "mana") { m.mana += SM.mana; m.maxMana = m.mana; } else if (typeof m[k] === "number") m[k] += SM[k]; } }
      const S = M.盾; m.shield = S ? { chance: S.几率 || 0, max: S.次数 || 0, hp: lpA(S.护盾值), def: lpA(S.盾防御), mana: S.消耗 || [0, 1], red: MG.SHIELD_RED || 0 } : null;
      return m;
    },

    // 首领 / 天将 / 星君 / 界主：第一次进游戏时随机定死属性（s.mobEl { 键: 元素id }），每类里六种属性平均分；以后新加的按该类最少的属性补（战斗已不用怪物本属性）
    //   键：首领 b:地图:区域、mj:秘境、ld:灵地；天将 tj:地图；星君 xj:地图:位；界主 jz:地图
    mobElKeys() {
      const C = { 首领: [], 天将: [], 星君: [], 界主: [] };
      DATA.maps.forEach((mp, a) => { for (let r = 0; r < DATA.regionCount; r++) C.首领.push(`b:${a}:${r}`);
        if (mp.w && mp.w !== "fan") { C.天将.push(`tj:${a}`); C.界主.push(`jz:${a}`); this.xjSeats(a).forEach((n, i) => C.星君.push(`xj:${a}:${i}`)); } });
      this.mjCfg().list.forEach((d, i) => C.首领.push(`mj:${i}`));
      this.mjCfg("ld").list.forEach((d, i) => C.首领.push(`ld:${i}`));
      return C;
    },
    mobElInit(s) {
      const E = DATA.elements.map(e => e.id), M = s.mobEl || (s.mobEl = {}), C = this.mobElKeys();
      for (const c in C) {
        const todo = C[c].filter(k => !E.includes(M[k])); if (!todo.length) continue;
        for (let i = todo.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [todo[i], todo[j]] = [todo[j], todo[i]]; }
        const n = {}; E.forEach(e => n[e] = 0); C[c].forEach(k => { if (n[M[k]] !== undefined) n[M[k]]++; });
        for (const k of todo) { const lo = Math.min(...E.map(e => n[e])), pool = E.filter(e => n[e] === lo), e = U.pick(pool); M[k] = e; n[e]++; }
      }
      // 秘法、天赋也一起定死（s.mobFix { 键: { mf, tf } }）
      const F = s.mobFix || (s.mobFix = {});
      for (const c in C) for (const k of C[c]) { if (F[k]) continue;
        const R = this.mobRandCfg(c); F[k] = { mf: this.rollMf(R), tf: this.rollTf(R, this.lingCatOf(k)) }; }   // config/battle.js MOB_RAND
      for (const c in C) for (const k of C[c]) if (F[k]) F[k].tf = this.lingFix(F[k].tf, this.lingCatOf(k));   // X灵天赋个数（LING_RAND）
    },
    mobFixOf(k) { return (this.s.mobFix || {})[k] || null; },

    // 怪物天赋（config/battle.js 的 TALENT）：第一次战斗时定，m.tf = ["lianji", "xishou_huo", …]；属性类天赋这时直接加到怪物属性上
    //   首领 / 天将 / 星君 / 界主用存档定死的 m.tfFix；普通 / 精英按 MOB_RAND 每次随机（只地图上的怪）
    mobTalents(m) {
      const T = CFG.battle.TALENT || {};
      m.tf = m.tfFix ? m.tfFix.slice() : m.a >= 0 && DATA.maps[m.a] ? this.rollTf(this.mobRandCfg(m.elite ? "精英" : m.boss ? "首领" : "普通"), m.elite ? "精英" : m.boss ? "首领" : "普通") : [];
      const up = 1 + (T.STAT || 0) / 100, has = k => m.tf.includes(k);
      if (has("minjie")) { m.speed *= up; m.hit *= up; }
      if (has("qiangzhuang")) m.hp *= up;
      if (has("fangyu")) m.def *= up;
      if (has("qiangli")) m.atk *= up;
    },
    mobRandCfg(c) { return (CFG.battle.MOB_RAND || {})[c] || {}; },
    // 从 pool 里不重复抽：几率% 有，种数 [最少, 最多]
    randSome(pool, pct, N) {
      const p = pool.slice(), out = []; if (Math.random() * 100 >= (pct || 0)) return out;
      const R = Array.isArray(N) ? N : [N || 1, N || 1]; let n = R[0] + Math.floor(Math.random() * (R[1] - R[0] + 1));
      while (n-- > 0 && p.length) out.push(p.splice(Math.floor(Math.random() * p.length), 1)[0]);
      return out;
    },
    // cat：X灵天赋另外按 config/battle.js LING_RAND[cat] 给（不占普通天赋种数，用户定）
    rollTf(c, cat) { const L = this.lingKeys(); return this.randSome(Object.keys((CFG.battle.TALENT || {}).NAME || {}).filter(k => !L.includes(k)), c.天赋几率, c.天赋种数).map(k => k === "xishou" ? "xishou_" + (U.pick(DATA.elements) || {}).id : k).concat(cat ? this.rollLing(cat) : []); },
    lingKeys() { const N = (CFG.battle.TALENT || {}).NAME || {}; return DATA.elements.map(e => e.id + "ling").filter(k => N[k]); },   // 金灵 jinling … 土灵 tuling（没有雷灵，用户定）
    lingCfg(cat) { return (CFG.battle.LING_RAND || {})[cat] || null; },
    rollLing(cat) { const c = this.lingCfg(cat); return c ? this.randSome(this.lingKeys(), c.几率 ?? 100, c.个数 || [1, 1]) : []; },
    // 定死的怪：X灵个数不在 LING_RAND 范围内就补 / 删到范围内（老存档、改配置后）
    lingFix(tf, cat) {
      const L = this.lingKeys(), N0 = (CFG.battle.TALENT || {}).NAME || {};
      const c = this.lingCfg(cat), A = (Array.isArray(tf) ? tf : []).filter(k => !/^[a-z]+ling$/.test(k) || k === "lingxing" || N0[k]); if (!c) return A;   // 去掉已删的 X灵（雷灵）
      const cur = A.filter(k => L.includes(k)), rest = A.filter(k => !L.includes(k)), N = c.个数 || [1, 1];
      if (cur.length >= N[0] && cur.length <= N[1]) return A;
      const want = N[0] + Math.floor(Math.random() * (N[1] - N[0] + 1)), pool = L.filter(k => !cur.includes(k));
      while (cur.length > want) cur.pop();
      while (cur.length < want && pool.length) cur.push(pool.splice(Math.floor(Math.random() * pool.length), 1)[0]);
      return rest.concat(cur);
    },
    lingCatOf(k) { const [p, a] = String(k).split(":"), sh = !!DATA.maps[+a] && DATA.maps[+a].w === "shen"; return p === "tj" ? "天将" : p === "xj" ? (sh ? "神界星君" : "星君") : p === "jz" ? (sh ? "神界界主" : "界主") : "首领"; },
    rollMf(c) { return this.randSome((CFG.wudao.MOB_MIFA || {}).POOL || [], c.秘法几率, c.秘法种数); },
    tfName(k) { const N = (CFG.battle.TALENT || {}).NAME || {}, [a, el] = k.split("_"); return el ? `${(DATA.elById[el] || {}).name || ""}系${N[a] || a}` : N[a] || a; },

    // 通用战斗：速度高者先手，判闪避、暴击。返回 { win, lose, rounds, why, log }，并更新玩家生命、法力
    //   log：完整战斗过程（点「详情」查看），格式见 battleDetail
    // opt.test（实力测试）：双方照常扣生命、法力（只在测试画面里），一方倒下或打满 TEST_ROUNDS 回合结束；结束后人物生命 / 法力还原成测试前
    // 进入测试时生命、法力按满的算（不管测试前多少），测试不影响原本的生命、法力
    battle(m, opt = {}) {
      const st0 = this.stats(), st = Object.assign({}, st0, { res: Object.assign({}, st0.res || {}) }), s = this.s, TEST = !!opt.test;   // 复制一份：神通增益会改本场的攻击 / 防御 / 抗性
      if (!m.tf) this.mobTalents(m);
      const TL = CFG.battle.TALENT || {}, tf = k => m.tf.includes(k), tfOf = (X, k) => !!(X && X.tf && X.tf.includes(k));
      const GOD = DATA.isTest(), tHp = s.hp, tMp = s.mana; if (TEST) { s.hp = st.hp; s.mana = st.mana; }   // 实力测试：进入时生命、法力回满，结束后还原成测试前的数
      const spells = s.spellSlots.slice(0, this.slotCount()).filter(Boolean).map(id => DATA.spellInfo(id, s.gongfa[id])).filter(Boolean);
      let act = null;   // act：这一下出手的方式 { k: 0 普通攻击 / 1 法术 / 2 法宝, sp 法术名序号, f: 0 命中 / 1 被闪避 / 2 暴击 }
      const BT = CFG.battle, myL = s.mortal ? 0 : s.L, mL = m.L === undefined ? myL : m.L, MIN = A => A === st ? DATA.minDmg(myL, mL) : DATA.minDmg(A.L === undefined ? myL : A.L, myL), rnd = () => BT.RAND_MIN + Math.random() * (BT.RAND_MAX - BT.RAND_MIN);
      // 境界伤害 / 境界压制按对手种类调整（config/battle.js REALM_KIND，% ；2026-11-30 用户定）：普通 50、精英 75、首领 100、天将 100、星君 125、界主 150
      const rkN = m.rdK || (m.boss ? "首领" : m.elite ? "精英" : "普通"), RK = Math.max(0, +(((BT.REALM_KIND || {})[rkN]) ?? 100)) / 100, rkT = RK !== 1 ? `，${rkN} ×${U.num(RK * 100)}%` : "";
      // 某系抗性 = 防御 × RES_RATE + 该系抗性 × RES_EL_RATE（config/battle.js，sub 公式用）
      const RR = BT.RES_RATE === undefined ? BT.DEF_RATE : BT.RES_RATE, ER = BT.RES_EL_RATE === undefined ? 1 : BT.RES_EL_RATE, resOf = (D, el) => D.def * RR + ((D.res || {})[el] || 0) * ER;
      // 伤害减免（config/battle.js FORMULA）：ratio 按比例，sub 直接相减；L = 攻击方层序
      // 伤害构成（管理员点战斗过程里的伤害数字查看，2026-11-29 用户定）：BDON 只在管理员客户端记，act.bd = [[说明, 这一步后的伤害], …]，存进战斗记录 [14]
      const BDON = !!DATA._admin; let lastCut = null, bdPre = null;
      // jmUp 里含经脉手部和出身灵体，伤害构成里分开写
      const jmParts = el => [["经脉", 1 + ((this.jmEl ? this.jmEl("elDmg")[el] : 0) || 0) / 100], ["出身灵体", 1 + (this.oriEl ? this.oriEl("Dmg", el) : 0) / 100]];   // bdPre：出手前先算好的「威力」各组成 [[说明, 累计值], …]，roll 用掉后清空
      // 威力里相加的几项 %（经脉 / 神纹 / 灵根…）：每项一行，值 = 基础 × (1 + 前面合计%)
      const bdAdd = (rows, base, parts) => { let t = 0; for (const [n, m] of parts) { const v = (m - 1) * 100; if (Math.abs(v) < 1e-9) continue; t += v; rows.push([`${n} ${v > 0 ? "+" : "−"}${Math.round(Math.abs(v) * 10) / 10}%`, Math.round(base * Math.max(0, 1 + t / 100))]); } return base * Math.max(0, 1 + t / 100); };
      const bdC = (t, a, b) => { if (BDON && act && act.bd && Math.round(a) !== Math.round(b)) act.bd.push([t, Math.round(b)]); };   // 这一步改了伤害才记
      const RAT = DATA.ratioOn(), ATK = (p, D, L) => { const o = RAT ? DATA.cutAtk(p, D.def, L) : p - D.def * BT.DEF_RATE; lastCut = [p, o]; return o; },
        EL = (p, D, el, L, ign = 0) => { const o = RAT ? DATA.cutEl(p, D.def, (D.res || {})[el] || 0, L, ign) : p - Math.max(0, resOf(D, el) - ign); lastCut = [p, o]; return o; };   // sub：法术 / 法宝减免 = 防御 × RES_RATE + 该系抗性 × RES_EL_RATE（resOf），无视抗性 ign 从中扣
      // 护盾破碎时溢出的伤害要按本身防御算：rawFn 是「按某个防御方算的基础伤害」，altD = 不带盾的防御方，act.altR = 不带盾 / 带盾 的伤害比
      let altD = null;
      const roll = (A, D, rawFn, k, sp, stHit) => {
        act = { k, sp, f: 0 };
        lastCut = null; const pre = rawFn.length >= 2, raw = pre ? rawFn(D, 1) : rawFn(D), lc0 = lastCut; if (altD && raw > 0) act.altR = (pre ? rawFn(altD, 1) : rawFn(altD)) / raw;
        if (dodgeQ[1 - rSide] > 0) { dodgeQ[1 - rSide]--; act.f = 1; act.dq = 1; return 0; }   // 闪避累计攒下的必定闪避（2026-12-28 用户定）：下次被攻击 100% 闪避
        if (!tfOf(A, "bizhong") && Math.random() * 100 < DATA.dodgeChance(A.hit, D.dodge, k, A === st ? myL : mL, A === st ? mL : myL)) { act.f = 1; return 0; } // 闪避看命中与闪避之比 + 境界命中；法术（含主动神通，人物怪物都是，2026-12-02 用户定，原固定 99%）+SPELL_HIT_ADD，法宝（含本命法宝）+FABAO_HIT_ADD
        let c = rnd();
        if (critQ[rSide] > 0) { critQ[rSide]--; c *= A.critMul ? A.critMul / 100 : BT.CRIT_MULT; act.f = 2; act.cq = 1; }   // 命中累计攒下的必定暴击（2026-12-02 用户定）：命中了才用掉，无视幸运
        else if (!tfOf(D, "xingyun") && Math.random() * 100 < Math.min(DATA.CRIT_CAP, A.crit + (k === 0 && tfOf(A, "baoji") ? TL.BAOJI || 0 : 0))) { c *= A.critMul ? A.critMul / 100 : BT.CRIT_MULT; act.f = 2; } // 暴击（天赋：幸运不被暴击、暴击加普攻暴击率）；锤：critMul 暴击伤害 % 代替普通倍率
        if (!BDON) return pre ? rawFn(D, c) : raw * c;
        const B = act.bd = [], r0 = Math.round, cs = act.f === 2 ? `暴击 ×${(c).toFixed(3)}` : `浮动 ×${c.toFixed(3)}`, PR = bdPre; bdPre = null;
        const head = (v0) => { if (PR && PR.length) B.push(...PR); else B.push([k === 0 ? "攻击" : "威力", r0(v0)]); };
        if (pre) { lastCut = null; const v = rawFn(D, c), lc = lastCut;
          if (lc) { if (PR && PR.length) { B.push(...PR, [cs, r0(lc[0])]); } else B.push([`威力（${cs}）`, r0(lc[0])]); B.push(["减防御 / 抗性后", Math.max(0, r0(lc[1]))]); if (r0(v) !== r0(lc[1])) B.push(["保底伤害", r0(v)]); } else B.push([`伤害（${cs}）`, r0(v)]);
          return v; }
        const v = raw * c; if (lc0) { head(lc0[0]); B.push(["减防御 / 抗性后", Math.max(0, r0(lc0[1]))]); if (r0(raw) !== r0(lc0[1])) B.push(["保底伤害", r0(raw)]); } else B.push(["基础伤害", r0(raw)]);
        B.push([cs, r0(v)]); return v;   // 法术 / 神通 / 法宝：浮动、暴击先乘进自身伤害，再减对方防御抗性（用户定）
      };
      const hit = (A, D) => roll(A, D, X => Math.max(MIN(A), ATK(A.atk, X, A === st ? myL : mL)), 0);
      // 鼎 → 对方速度 / 命中 / 闪避降低（m.deb，剩 left 回合）；印 → 对方眩晕（m.stun 回合）；盾 → 护盾（shield，打光为止）
      // 神通：对手减益 mD / 自身增益 meB，各 { 键: { p 百分比, left 剩余回合 } }，键 = atk / def / speed / hit / dodge / res_X
      const mD = {}, meB = {}, B0 = { atk: st.atk, def: st.def, hit: st.hit, dodge: st.dodge, speed: st.speed, res: Object.assign({}, st.res) };
      // 怪物神通（config/mobs.js 的 神通: [[id, 等级]]，data/mobs.js → m.stl）：主动每场各 USES 次，伤害 = 怪物攻击 × (PCT + 等级 × LV_PCT)%，命中同法术（2026-12-02 起不再固定 99%）；被动每回合开始生效
      const SC = this.ysStCfg ? this.ysStCfg() : {}, mStl = (m.stl || []).map(([id, lv]) => { const d = this.stDef && this.stDef(id); return d && DATA.elById[d.el] ? { d, lv } : null; }).filter(Boolean);
      const mStA = mStl.filter(x => x.d.type !== "pas"), mStN = {}, mPas = mStl.filter(x => x.d.type === "pas").map(x => { const f = x.d.fx || {}, n = x.lv, p = (f.p || 0) + n * (f.lvP || 0), e = (f.eld || 0) + n * (f.lvE || 0), r = f.n || 30; return { fx: f, v: { p, e, n: r, max: p * r, maxE: e * r }, name: x.d.name }; });
      const mB = {}, pD = {}, mG = {}; let meStun = 0;   // mB 怪物神通自身增益 / pD 怪物神通对你的减益（同 meB / mD 的格式）/ mG 怪物被动每回合累加 / meStun 你被眩晕剩几次出手
      const PAS = this.stBattlePas ? this.stBattlePas() : [], psG = {};   // 被动神通；psG = 每回合累加的数值 { atk, def, hit, dodge, speed, eld 属性伤害 }
      const atkK = () => B0.atk > 0 ? st.atk / B0.atk : 1;   // 神通加的攻击（主动增益 / 被动累加）对法术、法宝也生效：按攻击变化比例放大
      const mE = () => {
        if (!m.deb && !Object.keys(mD).length && !Object.keys(mB).length && !Object.keys(mG).length) return m;
        const o = Object.assign({}, m), k = (x, e = 0) => Math.max(0, 1 - (mD[x] ? mD[x].p / 100 : 0) + (mB[x] ? mB[x].p / 100 : 0) - e / 100);   // 你给的减益、怪物神通增益、鼎减益 % 相加（用户定）
        for (const x of ["atk", "def", "hit", "dodge", "speed"]) if (mG[x]) o[x] += mG[x];   // 怪物被动神通累加
        const dB = m.deb || {};
        o.speed *= k("speed", dB.speed || 0); o.hit *= k("hit", dB.hit || 0); o.dodge *= k("dodge", dB.dodge || 0); o.atk *= k("atk"); o.def *= k("def");
        const rk = [...new Set([...Object.keys(mD), ...Object.keys(mB)])].filter(x => x.startsWith("res_")); if (rk.length) { o.res = Object.assign({}, m.res || {}); rk.forEach(x => { const e = x.slice(4); o.res[e] = (o.res[e] || 0) * k(x); }); }
        return o;
      };
      const applyMe = () => { const g = k => (B0[k] + (psG[k] || 0)) * Math.max(0, 1 + ((meB[k] ? meB[k].p : 0) - (pD[k] ? pD[k].p : 0)) / 100);   // 自身增益、怪物神通减益 % 相加（用户定）
        st.atk = g("atk"); st.def = g("def"); st.hit = g("hit"); st.dodge = g("dodge"); st.speed = g("speed");
        for (const e in B0.res) st.res[e] = B0.res[e] * Math.max(0, 1 + ((meB["res_" + e] ? meB["res_" + e].p : 0) - (pD["res_" + e] ? pD["res_" + e].p : 0)) / 100); };
      let shield = null;
      // 炼制法宝也能祭出（金木水火土雷属性伤害，消耗法力）
      const bmFb = this.bmInfo ? this.bmInfo() : null;   // 本命法宝（bag.js）：单独一格，排在法宝栏后面
      const mMana0 = m.mana || 0;   // 对手开场法力（没有 maxMana 的对手当法力上限用）
      const bmV = bmFb && this.bmFxVal ? this.bmFxVal() : {}, txP = bmV.txPct || 0; let txGo = false;   // 本命特效（bag.js bmFxVal）；通玄：使用本命法宝时几率不占用回合
      const fabaos = [...s.fabao.slice(0, this.slotCount()).filter(e => e && e.attrs).map(e => DATA.fabaoInfo(e)), ...(bmFb ? [bmFb] : [])];
      { const yb = fabaos.reduce((b, f) => f.yin && (!b || f.yin.chance > b.yin.chance) ? f : b, null); fabaos.forEach(f => { if (f.yin && f !== yb) delete f.yin; }); }   // 印的专属眩晕唯一：装了多个印，只有几率最高的那件眩晕生效（其余照常攻击，2026-12-06 用户定）
      const stns = this.stBattleSp ? this.stBattleSp(st) : [];   // 出战神通（当法术放，排在法宝后面）
      // 玩家出手：法术、法宝按顺序轮流（法术在前），法力不足的跳过，都放不出就普通攻击；战斗设置（battleset.js 的 s.bset）可改
      const fbSlots = [...s.fabao.slice(0, this.slotCount()).map((e, i) => e && e.attrs ? i : -1).filter(i => i >= 0), ...(bmFb ? ["bm"] : [])];
      const acts = [...spells.map((sp, i) => ({ k: 1, sp, key: "sp:" + sp.id })), ...fabaos.map((fb, i) => ({ k: 2, fb, key: "fb:" + fbSlots[i] })), ...stns.map(sp => ({ k: 1, sp, key: sp.id }))];
      const spNames = [...spells.map(sp => sp.name), ...fabaos.map(fb => fb.name), ...stns.map(sp => sp.name)];
      // 法宝伤害：攻击 × 伤害%，按「防御×RES_RATE + 该系抗性×RES_EL_RATE − 无视抗性」减免；再加附加伤害 = 主伤害 × %
      const lgBB = this.lgBonus ? this.lgBonus() : { dmg: {}, dr: {} }, lgB = lgBB.dmg || {}, lgDr = lgBB.dr || {}, lgD = el => lgB[el && el.id || el] || 0, lgR = (el, D) => { zfEl = el; return lgDr[el && el.id || el] || 0; };   // 灵果：lgD 该系属性伤害直接加；lgR 受到该系属性伤害直接减。lgR 顺便记下属性给主动阵法：不在这里减，等保底伤害、境界伤害都加完后在 him() 里减，最低 1 点（用户定）
      const eqRd = this.eqRedTotal ? this.eqRedTotal() : 0;   // 装备 / 戒指「减少伤害」合计
      let lgMe = null;   // 人物这一下法术 / 法宝的属性（灵果属性伤害最后加）
      let zfEl = null;   // 主动阵法要减的属性（lgR 记下，him() 里用）
      // K = 伤害加成（经脉 × 神纹/灵根/神识相加）；法宝伤害 = 基础% × K + 附加%（附加 = 基础% × 词条%，不乘 K），加在一起后再减对方防御、抗性（用户定）
      // 自身伤害全部算好（基础%×K + 附加% + 强化附加伤害，再 × 浮动/暴击 c）后才减防御、抗性（用户定）；灵果属性伤害减完防御后最后直接加，不吃任何加成
      const fabaoDmg = (fb, D = m, K = 1, c = 1) => {
        const raw = fb.atk * atkK() * fb.pct / 100;   // 神通加的攻击也生效
        let exP = 0; for (const x of fb.extra) exP += x.pct / 100;   // 附加伤害 %：主伤害（基础%）× 词条%
        return Math.max(MIN(st), EL((raw * K + raw * exP + (fb.addDmg || 0)) * c, D, fb.el, myL, fb.ign));   // 强化附加伤害（固定数字）不吃加成；灵果属性伤害在外面最后直接加
      };
      // 战斗设置（回合、出手方式、保命、继续探索）只对 探索 / 出窍 / 历练（含秘境）/ 实力测试 生效（opt.useSet）；
      // 法术、法宝、神通列表（顺序 order、不使用 off）对所有战斗生效
      const BG = this.bsetGet ? this.bsetGet() : { off: [], order: [] };
      const BS = opt.useSet ? BG : { r: [], mode: "rot", off: BG.off, order: BG.order, lowPct: 0, lowKey: "" }, onlyAtk = false, off = BS.off || [],
       keepMp = 0, rKeys = BS.r || [];
      let rDone = 0;
      // 出一招：a = acts[j]；res = true 可以动用保留的法力；放不出返回 null
      const usedN = {};   // 这场战斗每招已用几次
      let res2 = false;
      const ssG = k => this.ssGfSum ? this.ssGfSum(k) : 0, ssSpM = Math.max(0, 1 - ssG("spMana") / 100), ssFbM = Math.max(0, 1 - ssG("fbMana") / 100), ssFb = 1 + ssG("fbDmg") / 100;   // 神识功法《御法凝神篇》《驭宝通灵诀》（用户定）
      const ssSp = 1 + ssG("spDmg") / 100, swSp = 1 + (this.sjSwBonus ? this.sjSwBonus().spDmg || 0 : 0) / 100;   // ssSp 神识功法、swSp 主神纹的法术伤害 +%；神通算法术类，这些都加（用户定），本命法宝按法宝算
      const dmgAdd = (...ms) => 1 + ms.reduce((n, x) => n + x - 1, 0);   // 经脉、主神纹、灵根、神识功法的伤害 % 相加，不相乘（用户定）
      const lgSp = el => this.lingenSp ? this.lingenSp(el && el.id || el) : 1;   // 灵根：本系法术伤害 +%（用户定）
      const jmUp = el => 1 + (this.jmElDmg ? this.jmElDmg(el) : 0) / 100, jmDn = el => 1 - (this.jmElCut ? this.jmElCut(el) : 0) / 100;   // 经脉：手部 +% / 腿部 −%（config/jingmai.js elDmg / elCut）
      const cast = (j, res) => {
        const a = acts[j]; if (!a) return null;
        const cost = a.k === 1 ? a.sp.mana * ssSpM : a.fb.mana * ssFbM;   // 神识功法：释放法术（含神通）/ 法宝（含本命法宝）法力消耗 −%
        if (a.k === 2 && a.fb.shield && (shield || !res2)) return null;   // 护盾还在：盾不用再祭；盾只在出手前免费祭（res2），不占出手
        if (s.mana < cost || (!res && s.mana - cost < keepMp)) return null;
        if ((usedN[j] || 0) >= ((a.k === 1 ? a.sp.uses : a.fb.uses) || 1)) return null;   // 每场战斗使用次数用完
        usedN[j] = (usedN[j] || 0) + 1;
        s.mana -= cost;
        if (a.k === 1) { const sp = a.sp, F = sp.stn && sp.stn.fx || {}, up = sp.stn ? (F.t === "pshield" && mShield ? 1 + F.p / 100 : F.t === "hp50" && mhp > m.hp * 0.5 ? 1 + F.p / 100 : 1) : 1;   // 神通：破盾 / 对手生命高于一半 增伤
          if (BDON) { const R0 = [], b = sp.stn ? st.atk : sp.atk * atkK(), p = b * (sp.pct + (sp.fuPct || 0)) / 100 * sp.mul; R0.push(["攻击", Math.round(b)], [`伤害 ${Math.round((sp.pct + (sp.fuPct || 0)) * 10) / 10}%${sp.mul !== 1 ? ` × 倍率 ${Math.round(sp.mul * 1000) / 1000}` : ""}`, Math.round(p)]);
            if (sp.jyDmg) R0.push(["精研附加 +", Math.round(p + sp.jyDmg)]); bdAdd(R0, p + (sp.jyDmg || 0), [...jmParts(sp.el.id), ["主神纹", swSp], ["灵根", lgSp(sp.el)], ["神识功法", ssSp], ["神通增伤", up]]); bdPre = R0; }
          let d = roll(st, mE(), (X, c) => Math.max(MIN(st), EL((((sp.stn ? st.atk : sp.atk * atkK()) * (sp.pct + (sp.fuPct || 0)) / 100 * sp.mul + (sp.jyDmg || 0)) * dmgAdd(jmUp(sp.el.id), swSp, lgSp(sp.el), ssSp, up)) * c, X, sp.el.id, myL)), 1, j, !!sp.stn);
          if (d > 0) lgMe = sp.el.id;   // 灵果属性伤害：记下属性，me() 里境界压制之后最后加（2026-11-30 用户定）；上一行：融合 +% 加进法术%（fuPct），吃灵根、经脉该系属性伤害 +%（神通命中同法术）
          if (sp.stn) { if (act.f !== 1) stFx(sp.stn, d, up > 1); return d; }   // 神通附加效果（没闪避才触发）
          if (!opt.test && !opt.noXd) { const xd = CFG.gongfa.XD_GAIN === undefined ? 1 : CFG.gongfa.XD_GAIN; if (xd > 0) { const X = this.s.spXd = this.s.spXd || {}; X[sp.el.id] = (X[sp.el.id] || 0) + xd; act.x = (act.x || 0) | 256; } }   // 法术心得
          return d; }
        const fb = a.fb;
        const isBm = a.key === "fb:bm", pjK = isBm && mShield && bmV.pjDmg > 0 ? 1 + bmV.pjDmg / 100 : 1;   // 破禁①：对手有护盾时增伤
        if (isBm && txP > 0 && Math.random() * 100 < txP) txGo = true;
        if (fb.shield) { shield = Object.assign({ el: fb.el }, fb.shield, { def: st.def * (fb.shield.defPct || 0) / 100, hp: st.hp * (fb.shield.hpPct || 0) / 100 + (fb.shield.hpAdd || 0) });   // 盾防御 = 祭盾时全部防御 × %
          act = { k: 3, sp: j, f: 0 }; return 0; }
        if (BDON) { const R0 = [], b = fb.atk * atkK(), raw = b * fb.pct / 100; let exP = 0; for (const x of fb.extra) exP += x.pct / 100;
          R0.push(["攻击", Math.round(b)], [`伤害 ${fb.pct}%`, Math.round(raw)]); const v = bdAdd(R0, raw, [["破禁", pjK], ...jmParts(fb.el), ["神识功法", ssFb], ["主神纹", swSp], ["灵根", lgSp(fb.el)]]);
          if (exP) R0.push([`附加词条 ${Math.round(exP * 1000) / 10}% +`, Math.round(v + raw * exP)]); if (fb.addDmg) R0.push(["强化附加伤害 +", Math.round(v + raw * exP + fb.addDmg)]); bdPre = R0; }
        let d = roll(fb.hit || fb.critAdd || fb.crit ? Object.assign({}, st, { hit: st.hit + (fb.hit || 0), crit: st.crit + (fb.critAdd || 0), critMul: fb.crit || 0 }) : st, mE(), (X, c) => fabaoDmg(fb, X, dmgAdd(pjK, jmUp(fb.el), ssFb, swSp, lgSp(fb.el)), c), 2, j);   // 主神纹、灵根的伤害加成对法宝（含本命）也有效（用户定）；经脉该系属性伤害 +%；刀 / 锤专属：本次攻击额外命中、暴击
        if (d > 0) lgMe = fb.el && fb.el.id || fb.el;   // 灵果属性伤害：记下属性，me() 里境界压制之后最后加
        if (act.f !== 1) {
          if (fb.ding) { m.deb = { speed: fb.ding.speed, hit: fb.ding.hit, dodge: fb.ding.dodge, left: fb.ding.rounds }; act.x = 2; }
          if (fb.yin) { const yc = fb.yin.chance + (myL - mL) * (BT.YIN_LAYER_PCT === undefined ? 1 : BT.YIN_LAYER_PCT), yr = Math.min(BT.YIN_MAX_R || 4, fb.yin.rounds + Math.floor(myL / DATA.LAYERS) - Math.floor(mL / DATA.LAYERS));   // 印眩晕：每比对手高 / 低 1 层几率 ±1%；每高 / 低一个大境界回合 ±1，最多 4 回合，减到 0 不眩晕（2026-12-06 用户定）
            if (yr > 0 && Math.random() * 100 < yc) { m.stun = Math.max(m.stun || 0, yr); act.x = (act.x || 0) | 1; } }
          let bmSt = 0;   // 本命这一下禁锢几回合（破禁、噬元可叠加）；注意：本命特效是命中即生效，金蝉挡下/吸收化解只减免伤害，特效不免（与镇魂/饮血的排除逻辑不同，是设计意图，不要再改成排除）
          if (isBm && !mShield && bmV.pjStun > 0 && Math.random() * 100 < bmV.pjStun) bmSt += bmV.pjR || 1;   // 破禁②：对手没护盾时禁锢
          if (isBm && bmV.syOn) { const mx = m.maxMana || mMana0, need = mx * bmV.syDrain / 100;   // 噬元：减对手法力上限 DRAIN% 的法力；不足上限 LOW% 就有几率禁锢
            if ((m.mana || 0) < mx * bmV.syLow / 100 && Math.random() * 100 < bmV.syStun) bmSt += bmV.syR || 1;
            const v = Math.min(m.mana || 0, need); if (v >= 1) { m.mana -= v; act.st = `{T}法力减少 ${U.fmt(Math.round(v))}`; } }
          if (bmSt > 0) { m.stun = Math.max(m.stun || 0, bmSt); act.x = (act.x || 0) | 1; }
          if (isBm && bmV.skRes > 0 && bmV.skR > 0) { DATA.elements.forEach(x => { const k = "res_" + x.id, o = mD[k]; mD[k] = { p: Math.max(bmV.skRes, o ? o.p : 0), left: Math.max(bmV.skR, o ? o.left : 0) }; });   // 蚀抗：6 种抗性降低
            act.st = (act.st ? act.st + "，" : "") + `{T}6 种抗性降低 ${U.fmt(Math.round(bmV.skRes * 10) / 10)}%，持续 ${bmV.skR} 回合`; }
        }
        return d;
      };
      // 神通附加效果（config/yinshi.js SHENTONG.LIST 的 fx）；act.st = 效果说明（战斗过程里显示）
      const stFx = (D, d, boosted) => {
        const F = D.fx || {}, el = D.el;
        const KS = [].concat(F.k || []), KN = KS.map(x => ({ atk: "攻击", def: "防御", speed: "速度", hit: "命中", dodge: "闪避" })[x] || DATA.elById[el].name + "系抗性").join("、"), kk = x => x === "res" ? "res_" + el : x;
        if (F.t === "buff") { KS.forEach(x => { meB[kk(x)] = { p: F.p, left: F.r || 3 }; }); applyMe(); act.st = `自身${KN}提升 ${F.p}%`; }
        else if (F.t === "deb") { KS.forEach(x => { mD[kk(x)] = { p: F.p, left: F.r || 3 }; }); act.st = `{T}${KN}降低 ${F.p}%`; }
        else if (F.t === "shield") { const v = d * F.p / 100; if (v > 0) { shield = shield ? Object.assign(shield, { hp: shield.hp + v }) : { el, hp: v, def: st.def, red: 0 }; act.st = `获得护盾 ${U.fmt(v)}`; } }
        else if (F.t === "heal") { act.healP = F.p; }   // 回血不按出招伤害：先记下比例，在 me() 里按金蝉/护盾后的最终伤害算（被挡下伤害为 0 时不回血）
        else if (F.t === "stun") { if (Math.random() * 100 < (F.chance || 0)) { m.stun = Math.max(m.stun || 0, F.r || 1); act.x = (act.x || 0) | 1; } }
        else if (F.t === "drain") { const v = (m.mana || 0) * F.p / 100; if (v > 0) { m.mana -= v; act.st = `{T}法力减少 ${U.fmt(v)}`; } }
        else if (boosted) act.st = F.t === "pshield" ? `对护盾额外造成 ${F.p}% 伤害` : `对手生命高于一半，伤害提升 ${F.p}%`;
      };
      const est = a => a.k === 1 ? Math.max(MIN(st), EL(((a.sp.stn ? st.atk : a.sp.atk * atkK()) * (a.sp.pct + (a.sp.fuPct || 0)) / 100 * a.sp.mul + (a.sp.jyDmg || 0)) * dmgAdd(jmUp(a.sp.el.id), swSp, lgSp(a.sp.el), ssSp), m, a.sp.el.id, myL)) + lgD(a.sp.el.id) : a.fb.shield ? -1 : fabaoDmg(a.fb, m, dmgAdd(jmUp(a.fb.el), ssFb, swSp, lgSp(a.fb.el))) + lgD(a.fb.el);
      const costOf = a => a.k === 1 ? a.sp.mana : a.fb.mana;
      const jOf = key => acts.findIndex(a => a.key === key);
      const ordIdx = key => { const i = (BS.order || []).indexOf(key); return i < 0 ? 999 + jOf(key) : i; };
      const useJ = acts.map((a, j) => j).filter(j => !off.includes(acts[j].key)).sort((x, y) => ordIdx(acts[x].key) - ordIdx(acts[y].key));   // 按列表顺序轮流
      const ptr = {};   // 各组轮流到第几个
      const rot = (js, g) => {   // 在 js 里轮流，放出一招返回伤害，都放不出返回 null
        let d; const p = ptr[g] || 0;
        for (let k = 0; k < js.length; k++) { const i = (p + k) % js.length; if ((d = cast(js[i])) !== null) { ptr[g] = i + 1; return d; } }
        return null;
      };
      const seq = js => { let d; for (const j of js) if ((d = cast(j)) !== null) return d; return null; };
      const spJ = useJ.filter(j => acts[j].k === 1), fbJ = useJ.filter(j => acts[j].k === 2);
      const myHit = () => {
        let d;
        if (meSeal || onlyAtk) return hit(st, mE());   // 被镇魂 / 战斗设置该类对手只普通攻击：只能普通攻击
        // 生命低于设定：先用设定的防御法宝 / 法术（可动用保留法力）；已在战斗设置里
        // 勾“不使用”的招式不能经这条捷径打出
        if (BS.lowPct > 0 && BS.lowKey && !off.includes(BS.lowKey) && php < st.hp * BS.lowPct / 100 && (d = cast(jOf(BS.lowKey), true)) !== null) return d;
        // 第一 ~ 三回合：每回合第一次出手按设置（同样先查 off）
        if (rDone !== rounds) {
          rDone = rounds;
          const rk = rKeys[rounds - 1];
          if (rk === "atk") return hit(st, mE());
          if (rk && rk !== "auto" && !off.includes(rk) && (d = cast(jOf(rk), true)) !== null) return d;
        }
        const md = BS.mode || "rot";
        if (md === "sp") d = rot(spJ, "s"), d = d !== null ? d : rot(fbJ, "f");
        else if (md === "fb") d = rot(fbJ, "f"), d = d !== null ? d : rot(spJ, "s");
        else if (md === "max") d = seq(useJ.filter(j => est(acts[j]) >= 0).sort((x, y) => est(acts[y]) - est(acts[x])));
        else if (md === "cheap") d = seq(useJ.filter(j => est(acts[j]) >= 0).sort((x, y) => costOf(acts[x]) - costOf(acts[y])));
        else if (md === "atk") d = null;   // 剩余回合只普通攻击
        else if (md === "list") d = seq(useJ.slice().sort((x, y) => ordIdx(acts[x].key) - ordIdx(acts[y].key)));
        else d = rot(useJ, "a");
        return d !== null ? d : hit(st, mE());
      };
      let php = s.hp, mhp = m.hp, rounds = 0, dealt = 0, taken = 0;
      const W = CFG.wudao, MB = this.mifaBonus(), LX = W.LIANXING || {}, lxMe = MB.lianxing || 0;
      // 怪物秘法：第一次战斗时随机决定有哪几种（m.mf）
      if (!m.mf) {
        m.mf = this.rollMf(this.mobRandCfg(m.elite ? "精英" : m.boss ? "首领" : "普通"));   // 普通 / 精英每次随机（config/battle.js MOB_RAND）；首领等已在 addMagic 读存档
      }
      const hasM = k => m.mf.includes(k), lxMob = hasM("lianxing") ? LX.MOB || 0 : 0;
      // 战斗秘法（config/wudao.js）：御天 保命、破军 无视防御、血煞 低血增伤、镇魂 只能普攻、金蝉 免疫攻击
      const YT = W.YUTIAN || {}, PJ = W.POJUN || {}, XS = W.XUESHA || {}, ZH = W.ZHENHUN || {}, JC = W.JINCHAN || {};
      const P = (me) => me ? { yt: MB.yutian || 0, ytT: YT.TIMES || 0, pj: MB.pojun || 0, pjI: MB.pojunIgn || 0, xs: MB.xuesha || 0, zh: MB.zhenhun || 0, zhT: ZH.TIMES || 0, zhR: MB.zhenhunR || 3, jc: MB.jinchan || 0, jcT: JC.TIMES || 0, jcC: MB.jinchanCut || 0 }
        : { yt: hasM("yutian") ? YT.MOB || 0 : 0, ytT: YT.MOB_TIMES || 0, pj: hasM("pojun") ? PJ.MOB || 0 : 0, pjI: PJ.MOB_IGNORE || 0, xs: hasM("xuesha") ? XS.MOB || 0 : 0,
          zh: hasM("zhenhun") ? ZH.MOB || 0 : 0, zhT: ZH.TIMES || 0, zhR: ZH.MOB_ROUNDS || 3, jc: hasM("jinchan") ? JC.MOB || 0 : 0, jcT: JC.TIMES || 0, jcC: JC.MOB_CUT || 0 };
      const pMe = P(true), pMob = P(false), cnt = { me: { yt: 0, zh: 0, jc: 0 }, mob: { yt: 0, zh: 0, jc: 0 } };
      let meSeal = 0, mobSeal = 0, meJc = 0, mobJc = 0, sealR = { me: 0, mob: 0 };
      const ch = v => v > 0 && Math.random() * 100 < v;
      // 出手后的伤害修正：血煞增伤、金蝉自降、对方金蝉免疫；返回修正后的伤害
      const after = (d, p, hpNow, hpMax, myJc, tgtJc) => {
        if (!(d > 0) || act.k >= 3) return d;
        let k = 0;   // 血煞增伤、金蝉自降 % 相加（用户定）
        const AP = [];   // 伤害构成：各项 %
        if (p.xs > 0) { const r = hpNow / hpMax, v = p.xs / 100 * (r * 100 <= (XS.FULL_AT || 0) ? 1 : Math.max(0, 1 - r)); k += v; AP.push(["血煞秘法", 1 + v]); }
        if (myJc) { k -= p.jcC / 100; AP.push(["金蝉自降", 1 - p.jcC / 100]); }
        if (k) { const d0 = d; d *= Math.max(0, 1 + k); if (BDON && act.bd) { const R0 = []; bdAdd(R0, d0, AP); if (R0.length) R0[R0.length - 1][1] = Math.round(d); act.bd.push(...R0); } }
        if (tgtJc && act.f !== 1) { d = 0; act.x = (act.x || 0) | 128; }
        return d;
      };
      // 本场人物速度 × 随机 SPEED_RAND%（config/battle.js，怪物不随机），谁快谁先出手
      const SR = BT.SPEED_RAND || [100, 100], spMe = (SR[0] + Math.random() * (SR[1] - SR[0])) / 100, spMob = 1;
      const hp0 = s.hp, mana0 = s.mana; let meFirst = st.speed * spMe >= m.speed * spMob; const spAcc = [0, 0], hitAcc = [0, 0], ddAcc = [0, 0], critQ = [0, 0], dodgeQ = [0, 0], stunR = [-1, -1]; let rSide = 0;   // 命中 / 闪避累计、存着的必定暴击次数（0 你 / 1 怪物），rSide = 当前出手方   // 速度额外出手的累计值（0 你 / 1 怪物）
      // 怪物法术 / 法宝出手（mCast）：伤害按 防御×RES_RATE + 该系抗性×RES_EL_RATE 减免；选哪种出手见下面 mobHit
      let mSp = 0, mFb = 0;
      const mUpK = (el, up = 1) => Math.max(0, up + (tf("lingxing") ? (TL.LINGXING || 0) / 100 : 0) + (tf(el + "ling") ? (TL.EL_LING ?? 18) / 100 : 0) + jmDn(el) - 1);   // 灵性、X灵、经脉腿部减伤 % 相加（用户定）
      // 伤害构成用：把 mUpK 拆开写（怪物灵性 / X灵、你的经脉、主神纹、出身灵体各占多少 %）
      const upLbl = (el, up = 1) => { const P = [], f = (n, v) => { if (v) P.push([`${n} ${v > 0 ? "+" : "−"}${Math.round(Math.abs(v) * 10) / 10}%`, v]); };
        f("神通增伤", (up - 1) * 100); if (tf("lingxing")) f("怪物灵性", TL.LINGXING || 0); if (tf(el + "ling")) f(`怪物${(DATA.elById[el] || {}).name || ""}灵`, TL.EL_LING ?? 18);
        f("经脉", -((this.jmEl ? this.jmEl("elCut")[el] : 0) || 0)); f("主神纹", -((this.sjSwBonus ? this.sjSwBonus().elCut[el] : 0) || 0)); f("出身灵体", -(this.oriEl ? this.oriEl("Cut", el) : 0));
        return P; };
      // 每项单独一行（各项 % 相加，所以每行 = 这一下 × (1 + 前面各项合计%)；最后一行等于实际结果）
      const bdUp = (el, up, d, dd) => { if (!BDON || !act || !act.bd || Math.round(d) === Math.round(dd)) return; let t = 0; const P = upLbl(el, up);
        if (!P.length) return bdC("属性增减", d, dd); P.forEach(([n, v], i) => { t += v; act.bd.push([n, Math.round(i === P.length - 1 ? dd : d * Math.max(0, 1 + t / 100))]); }); };
      const mCast = (k, el, force) => {
        const c = m[k], mA = mE().atk, P = c && c.mana || [0, 1], cost = c ? (m.manaBr || 0) * P[0] * (P[1] === undefined ? 1 : P[1]) * (m.manaK ?? 1) : 0;   // 耗法力 = 修为突破法力 × 比例 × 倍率 × 境界倍率
        if (!c || m.mana < cost || (!force && Math.random() * 100 >= c.chance)) return -1;
        m.mana -= cost; k === "spell" ? mSp++ : mFb++;
        if (!el) el = (U.pick(DATA.elements) || {}).id;   // 怪物没有本属性：每次随机一系（用户定）
        if (BDON) bdPre = [["怪物攻击", Math.round(mA)], [`${k === "spell" ? "法术" : "法宝"}伤害 ${c.pct}%`, Math.round(mA * c.pct / 100)]];
        const d = roll(mE(), st, X => Math.max(MIN(m), el ? EL(mA * c.pct / 100, X, el, mL) : ATK(mA * c.pct / 100, X, mL)), k === "spell" ? 1 : 2);
        act.e = el;
        if (!el || d <= 0) return d; const uk = mUpK(el), dd = d * uk; lgR(el, dd); bdUp(el, 1, d, dd); return dd;   // 天赋灵性 / 金灵等、经脉腿部按 mUpK 相加；lgR 记下属性（zfEl），灵果减伤在 him() 境界伤害之后最后减
      };
      // 怪物主动神通：还有没用完的就先放（按配置顺序，每种每场 USES 次），sp = 第几种（战斗过程里怪物法术 sp 是 -1，靠这个区分）
      const mStCast = () => {
        const j = mStA.findIndex((x, i) => (mStN[i] || 0) < (SC.USES || 1)); if (j < 0) return -1;
        mStN[j] = (mStN[j] || 0) + 1;
        const D = mStA[j].d, F = D.fx || {}, el = D.el, A = mE(), pct = (SC.PCT || 100) + mStA[j].lv * (SC.LV_PCT || 0);
        const up = F.t === "pshield" && shield ? 1 + F.p / 100 : F.t === "hp50" && php > st.hp * 0.5 ? 1 + F.p / 100 : 1;
        if (BDON) bdPre = [["怪物攻击", Math.round(A.atk)], [`神通伤害 ${pct}%`, Math.round(A.atk * pct / 100)]];
        let d = roll(A, st, X => Math.max(MIN(m), EL(A.atk * pct / 100, X, el, mL)), 1, j, true);
        if (d > 0) { const uk = mUpK(el, up), dd = d * uk, d0 = d; d = dd; lgR(el, dd); bdUp(el, up, d0, dd); }   // 同怪物法术：天赋灵性、X灵（该系神通也算）、经脉腿部；灵果减伤在 him() 最后减
        if (act.f !== 1) mStFx(D, d, up > 1);
        return d;
      };
      // 怪物神通附加效果（和 stFx 对称：增益加在怪物身上，减益 / 眩晕加在你身上）
      const mStFx = (D, d, boosted) => {
        const F = D.fx || {}, el = D.el, KS = [].concat(F.k || []), KN = KS.map(x => ({ atk: "攻击", def: "防御", speed: "速度", hit: "命中", dodge: "闪避" })[x] || DATA.elById[el].name + "系抗性").join("、"), kk = x => x === "res" ? "res_" + el : x;
        if (F.t === "buff") { KS.forEach(x => { mB[kk(x)] = { p: F.p, left: F.r || 3 }; }); act.st = `自身${KN}提升 ${F.p}%`; }
        else if (F.t === "deb") { KS.forEach(x => { pD[kk(x)] = { p: F.p, left: F.r || 3 }; }); applyMe(); act.st = `{T}${KN}降低 ${F.p}%`; }
        else if (F.t === "heal") act.healP = F.p;   // 回血按护盾 / 金蝉之后的最终伤害算（him 里）
        else if (F.t === "stun") { if (Math.random() * 100 < (F.chance || 0)) { meStun = Math.max(meStun, F.r || 1); act.x = (act.x || 0) | 1; } }
        else if (F.t === "drain") { const v = (s.mana || 0) * F.p / 100; if (v > 0) { s.mana -= v; act.st = `{T}法力减少 ${U.fmt(v)}`; } }
        else if (boosted) act.st = F.t === "pshield" ? `对护盾额外造成 ${F.p}% 伤害` : `对手生命高于一半，伤害提升 ${F.p}%`;
      };
      const mobSt = () => { const d = mStA.length ? mStCast() : -1; return d < 0 ? mobHit() : d; };
      // 怪物出手（用户定）：普攻 MOB_HIT_PCT%，其余法术 / 法宝各一半；法术法宝的属性六系一样随机，有 X灵天赋的那系 LING_CAST%（几系都有时平分，最多 100%）
      const lingEls = this.lingKeys().map(k => k.slice(0, -4)).filter(id => tf(id + "ling")), LP = TL.LING_CAST ?? 36;
      const mobElPick = () => { const E = DATA.elements.map(e => e.id); if (!lingEls.length) return U.pick(E);
        const n = lingEls.length, pl = Math.min(LP, 100 / n), r = Math.random() * 100, oth = E.filter(e => !lingEls.includes(e));
        return r < pl * n ? lingEls[Math.min(n - 1, Math.floor(r / pl))] : oth.length ? U.pick(oth) : U.pick(lingEls); };
      //   几率：MOB_HIT_PCT = 4 时，每系法术、法宝各 8%，一系合计 16%
      const HP = CFG.battle.MOB_HIT_PCT ?? 4;
      const mobHit = () => { const ops = []; if (m.spell) ops.push(1); if (m.fabao) ops.push(2); const o = !ops.length || Math.random() * 100 < HP ? 0 : ops[Math.floor(Math.random() * ops.length)];
        const d = o ? mCast(o === 1 ? "spell" : "fabao", mobElPick(), true) : -1; return d < 0 ? hit(mE(), st) : d; };   // 法力不够 → 普攻
      // 每一下记一条：[回合, 谁(0 你 / 1 对方), 方式, 法术名序号, 结果, 伤害, 你的生命, 你的法力, 对方生命, 对方法力]
      const log = [], R = Math.round;
      // [10] 标记（1 眩晕对方 2 鼎减益 4 护盾破碎）、[11] 护盾抵挡的伤害；方式 3 = 祭起护盾（伤害格 = 护盾值）、4 = 被眩晕
      const rec = (w, d) => { const L = [rounds, w, act.k, act.sp === undefined ? -1 : act.sp, act.f, R(d), R(Math.max(0, php)), R(s.mana), R(Math.max(0, mhp)), R(m.mana || 0), act.x || 0, R(act.ab || 0)]; if (act.st) L[12] = act.st; if (act.e) L[13] = act.e; if (BDON && act.bd && act.bd.length && act.f !== 1 && act.k < 3) { const lb = act.bd[act.bd.length - 1]; if (lb[1] !== R(d)) act.bd.push(["合计（取整等）", R(d)]); L[14] = act.bd; /* 最后一行一定等于实际伤害 */ } log.push(L); };   // [12] 神通附加效果说明，[13] 怪物法术 / 法宝这一下的属性
      // 出手前：护盾不在、盾还有次数、法力够 → 先免费祭起护盾（不占这次出手，只算盾的使用次数）
      const freeShield = () => {
        if (meSeal || shield || onlyAtk) return;
        for (const j of useJ) if (acts[j].k === 2 && acts[j].fb.shield) {
          res2 = true; const d = cast(j, true); res2 = false;
          if (d !== null) { rec(0, shield.hp); return; }
        }
      };
      // 怪物护盾：几率、次数、护盾值、盾防御、消耗按种类单独设置（config/mobs.js 的 mobs.magic.种类.盾），不占出手
      let mShield = null, mShN = 0;
      const mobShield = () => {
        const c = m.shield; if (!c || mobSeal || mShield || mShN >= c.max) return;
        const P = c.mana || [0, 1], cost = (m.manaBr || 0) * P[0] * (P[1] === undefined ? 1 : P[1]);
        if (m.mana < cost || Math.random() * 100 >= c.chance) return;
        m.mana -= cost; mShN++;
        const rp = v => Array.isArray(v) ? v[0] + Math.random() * (v[1] - v[0]) : v || 0;   // 护盾值、盾防御已在 addMagic 按地图等级取成数字（老存档里的数组仍随机）
        mShield = { hp: m.hp * rp(c.hp) / 100, def: m.def * rp(c.def) / 100, red: c.red || 0 };
        act = { k: 3, f: 0 }; rec(1, mShield.hp);
      };
      const me = (lx, txF) => {
        rSide = 0; lgMe = null; freeShield();
        const pj = ch(pMe.pj), def0 = m.def; if (mShield) m.def = mShield.def;   // 有护盾：按盾防御算（代替怪物本身防御）
        if (pj) m.def = m.def * (1 - pMe.pjI / 100);   // 破军：这一下无视部分防御
        altD = mShield ? Object.assign({}, mE(), { def: def0 * (pj ? 1 - pMe.pjI / 100 : 1) }) : null;
        let d = myHit(); m.def = def0; altD = null; let b0;
        if (psG.eld && (act.k === 1 || act.k === 2) && d > 0) { b0 = d; d += psG.eld; bdC("被动神通属性伤害 +", b0, d); }   // 被动神通：属性伤害 +点
        let dK = 0; const KP = [];   // KP：伤害构成各项 %
        if ((act.k === 1 || act.k === 2) && act.f !== 1 && d > 0) {   // 天赋 X系吸收：该系法术 / 法宝伤害 −XISHOU%（用户定）
          const a = acts[act.sp], el = a ? (act.k === 1 ? a.sp.el.id : a.fb.el) : "";
          if (el && tf("xishou_" + el)) { const v = ((CFG.battle.TALENT || {}).XISHOU ?? 75) / 100; dK -= v; KP.push(["怪物吸收天赋", 1 - v]); }
          const KE = (CFG.battle.TALENT || {}).EL_KE || {};
          if (el && Object.keys(KE).some(e => KE[e] === el && tf(e + "ling"))) { const v = ((CFG.battle.TALENT || {}).EL_LING_KE ?? 12) / 100; dK += v; KP.push(["克制怪物X灵", 1 + v]); }   // X灵：受到克它那系的伤害增加（火克金…）
          if (el && tf(el + "ling")) { const v = ((CFG.battle.TALENT || {}).EL_LING_RED ?? 9) / 100; dK -= v; KP.push(["怪物同系X灵减伤", 1 - v]); }   // 天赋金灵等：受到该系伤害减少
          if (el && m.elRed && m.elRed[el]) { dK -= m.elRed[el] / 100; KP.push(["守关者该系减伤", 1 - m.elRed[el] / 100]); }   // 试炼塔守关者：某几系伤害减少（config/mobs.js tower.EL_RED）
        }
        if (act.k <= 2 && act.f !== 1 && d > 0) { const rv = act.k === 0 ? CFG.mobs.普通伤害减免 : CFG.mobs.属性伤害减免, r = +(rv && typeof rv === "object" ? rv[m.wn || "凡界"] ?? rv["凡界"] : rv) || 0; if (r) { dK -= r / 100; KP.push([act.k === 0 ? "怪物普通伤害减免" : "怪物属性伤害减免", 1 - r / 100]); } }   // 怪物普通 / 属性伤害减免（负数 = 增伤，config/mobs.js）
        if (dK) { b0 = d; d *= Math.max(0, 1 + dK); if (BDON && act.bd) { const R0 = []; bdAdd(R0, b0, KP); if (R0.length) R0[R0.length - 1][1] = Math.round(d); act.bd.push(...R0); } }   // 吸收、克制、同系减、试炼塔、怪物减免 % 相加（用户定）
        if (lx) act.x = (act.x || 0) | 8;
        if (txF) act.x = (act.x || 0) | 4096;   // 通玄：上一下本命法宝没占回合
        b0 = d; d = after(d, pMe, php, st.hp, meJc, mobJc); if ((act.x || 0) & 128) bdC("被金蝉挡下", b0, d);
        // 境界压制：人物比怪物低时，人物每次命中减（低几层 × LOW_DMG + 低几个大境界 × LOW_BIG_DMG），在怪物护盾前算，最低 0
        if (act.k < 3 && act.f !== 1 && d > 0 && mL > myL && (BT.LOW_DMG || BT.LOW_BIG_DMG || BT.LOW_PCT || BT.LOW_BIG_PCT)) { const rd = Math.floor(mL / DATA.LAYERS) - Math.floor(myL / DATA.LAYERS), lp = (mL - myL) * (BT.LOW_PCT || 0) * RK, bp = rd > 0 ? rd * (BT.LOW_BIG_PCT || 0) * RK : 0;
          b0 = d; d = d * Math.max(0, 1 - (lp + bp) / 100);   // 境界压制百分比：先乘（低几层 × LOW_PCT% + 低几个大境界 × LOW_BIG_PCT%），再减点数（2026-11-29 用户定）
          if (BDON && act.bd && (lp || bp)) { const R0 = []; bdAdd(R0, b0, [[`境界压制（低 ${mL - myL} 层${rkT}）`, 1 - lp / 100], [`境界压制（低 ${rd} 个大境界）`, 1 - bp / 100]]); if (R0.length) R0[R0.length - 1][1] = Math.round(d); act.bd.push(...R0); }
          b0 = d; d = Math.max(0, d - (mL - myL) * (BT.LOW_DMG || 0) * RK - (rd > 0 ? rd * (BT.LOW_BIG_DMG || 0) * RK : 0)); bdC(`境界压制点数（低 ${mL - myL} 层${rd > 0 ? `、${rd} 个大境界` : ""}${rkT}）−`, b0, d); }
        // 灵果属性伤害（2026-11-30 用户定）：在境界压制之后直接加该系点数，之后才是怪物护盾
        if (lgMe && act.k < 3 && act.f !== 1 && !((act.x || 0) & 640)) {   /* 命中就加，压制压到 0 也加 */ const v = lgD(lgMe); if (v) { b0 = d; d += v; bdC("灵果属性伤害 +", b0, d); } }
        if (pj && act.k < 3 && act.f !== 1 && !(act.x & 640)) act.x = (act.x || 0) | 32;   // 破军标记：金蝉挡下 / 吸收化解时不显示（和镇魂的 640 检查一致）
        if (mobSeal && d > 0 && ZH.DMG) { b0 = d; d *= 1 + ZH.DMG / 100; bdC(`对方被镇魂，受到伤害 +${ZH.DMG}%`, b0, d); }   // 被镇魂期间受到伤害提升（这一下才镇魂的不算）
        if (act.k < 3 && act.f !== 1 && !(act.x & 640) && !mobSeal && cnt.me.zh < pMe.zhT && ch(pMe.zh)) { mobSeal = pMe.zhR; sealR.mob = rounds; cnt.me.zh++; act.x = (act.x || 0) | 64; }
        if (mShield && act.k < 3 && act.f !== 1 && d > 0) {   // 怪物护盾
          const dSo = d;   // 减伤%之前（盾碎后溢出部分不再吃盾的减伤%）
          if (mShield.red) { d = Math.max(Math.min(MIN(st), d), d * (1 - mShield.red / 100)); bdC(`护盾减伤 −${mShield.red}%`, dSo, d); }   // 盾防御已在出手时代替本身防御，这里只算额外减伤%；压制已把伤害压到保底以下时不再垫回保底
          const ab = Math.min(mShield.hp, d), dS = d; mShield.hp -= ab; d -= ab; act.ab = ab; bdC("护盾抵挡 −", dS, d);
          if (mShield.hp <= 0) { mShield = null; act.x = (act.x || 0) | 4; if (d > 0 && act.altR) { b0 = d; d = d / dS * dSo * act.altR; bdC("护盾破碎，溢出按本身防御重算", b0, d); } }   // 盾碎：溢出部分按怪物本身防御算
        }
        if (act.healP && d > 0) { const v = Math.max(0, Math.min(st.hp - php, d * act.healP / 100)); if (v >= 1) { php += v; act.st = (act.st ? act.st + "，" : "") + `恢复生命 ${U.fmt(v)}`; } }   // 神通回血：按最终伤害算（金蝉挡下/护盾全挡时 d 为 0，不回血）
        if (GOD && act.k !== 4 && (d > 0 || act.f === 1)) { d = m.hp * (BT.TEST_DMG_PCT === undefined ? 30 : BT.TEST_DMG_PCT) / 100; if (act.bd) act.bd.push([`测试号固定伤害（对方生命 ${BT.TEST_DMG_PCT === undefined ? 30 : BT.TEST_DMG_PCT}%）`, Math.round(d)]); if (act.f === 1) act.f = 0; }   // 测试号：固定打对方最大生命 30%
        const mhpBefore = mhp;
        mhp -= d; dealt += d;
        if (mhp <= 0 && php > 0 && cnt.mob.yt < pMob.ytT && ch(pMob.yt)) { { const nh = Math.min(m.hp, 1 + m.hp * (YT.HEAL || 0) / 100); dealt -= nh - mhp; mhp = nh; } cnt.mob.yt++; act.x = (act.x || 0) | 16; }   // 对方御天保命
        const SY = TL.SHENYOU || {};
        if (mhp <= 0 && php > 0 && !syUsed && tf("shenyou") && ch(SY.CHANCE || 0)) {   // 天赋神佑：复活，恢复生命、法力（每场 1 次）
          // “共造成伤害”要扣掉复活回来的血（dealt 里含整击伤害）
          syUsed = 1; const rev = m.hp * (SY.PCT || 0) / 100; dealt -= rev - mhp; mhp = rev; m.mana = Math.min(m.maxMana || 0, (m.mana || 0) + (m.maxMana || 0) * (SY.PCT || 0) / 100); act.x = (act.x || 0) | 2048;
        }
        if (act.k === 2 && bmV.yxHeal > 0 && acts[act.sp] && acts[act.sp].key === "fb:bm") { const eff = Math.max(0, mhpBefore - mhp); if (eff > 0) { const v = Math.max(0, Math.min(st.hp - php, eff * bmV.yxHeal / 100)); if (v >= 1) { php += v; act.st = (act.st ? act.st + "，" : "") + `饮血恢复生命 ${U.fmt(v)}`; } } }   // 饮血：按御天/神佑后的实际掉血算，不是出招伤害（原 10 血怪被打 100 点触发御天时只掉 9 血）
        rec(0, d);
      };
      let syUsed = 0;
      const him = (lx, lj) => {
        rSide = 1;
        if (stunR[1] === rounds) { act = { k: 4, f: 0 }; return; }   // 这回合已被眩晕：额外出手 / 连击也不能动
        if (m.stun > 0) { m.stun--; stunR[1] = rounds; act = { k: 4, f: 0 }; rec(1, 0); return; }   // 被眩晕：按回合扣（2026-12-02 用户定）
        mobShield();
        const pj = ch(pMob.pj), def0 = st.def; if (shield) st.def = shield.def;   // 有护盾：按盾防御算（代替人物本身防御）
        if (pj) st.def = st.def * (1 - pMob.pjI / 100);
        altD = shield ? Object.assign({}, st, { def: def0 * (pj ? 1 - pMob.pjI / 100 : 1) }) : null;
        zfEl = null;
        let d = mobSeal || lj ? hit(mE(), st) : mobSt(); st.def = def0; altD = null; let b0;   // 被镇魂 / 连击：只能普通攻击
        if (mG.eld && (act.k === 1 || act.k === 2) && d > 0) { b0 = d; d += mG.eld; bdC("怪物被动神通属性伤害 +", b0, d); }   // 怪物被动神通：属性伤害 +点
        if (lx) act.x = (act.x || 0) | 8;
        if (lj) act.x = (act.x || 0) | 1024;
        b0 = d; d = after(d, pMob, mhp, m.hp, mobJc, meJc); if ((act.x || 0) & 128) bdC("被金蝉挡下", b0, d);
        if (pj && act.f !== 1 && !(act.x & 128)) act.x = (act.x || 0) | 32;   // 破军标记：金蝉挡下时不显示（和镇魂的 128 检查一致）
        // 境界伤害：（层数项 每比人物高 1 层 REALM_DMG + 大境界项 每比人物高 1 个大境界 REALM_BIG_DMG）× 怪物大境界序号（从 1 起，用户定）；不吃加成，无视防御、抗性；之后和正常伤害一样过护盾；人物打怪物没有
        if (act.f !== 1 && !((act.x || 0) & 128) && mL > myL && (BT.REALM_DMG || BT.REALM_BIG_DMG || BT.REALM_PCT || BT.REALM_BIG_PCT)) { const rd = Math.floor(mL / DATA.LAYERS) - Math.floor(myL / DATA.LAYERS);
          const rp = (mL - myL) * (BT.REALM_PCT || 0) * RK + (rd > 0 ? rd * (BT.REALM_BIG_PCT || 0) * RK : 0); b0 = d;
          d = Math.floor(Math.max(0, d) * (1 + rp / 100)); if (BDON && act.bd && rp) { const R0 = []; bdAdd(R0, b0, [[`境界伤害（高 ${mL - myL} 层${rkT}）`, 1 + (mL - myL) * (BT.REALM_PCT || 0) * RK / 100], [`境界伤害（高 ${rd} 个大境界）`, 1 + (rd > 0 ? rd * (BT.REALM_BIG_PCT || 0) * RK : 0) / 100]]); if (R0.length) R0[R0.length - 1][1] = d; act.bd.push(...R0); } b0 = d;   // 境界百分比伤害：本次伤害 × (1 + 高几层 × REALM_PCT% + 高几个大境界 × REALM_BIG_PCT%)，先乘再加点数（2026-11-29 用户定）
          d += ((mL - myL) * (BT.REALM_DMG || 0) * RK + (rd > 0 ? rd * (BT.REALM_BIG_DMG || 0) * RK : 0)) * (Math.floor(mL / DATA.LAYERS) + 1); bdC(`境界伤害点数（× 怪物大境界序号 ${Math.floor(mL / DATA.LAYERS) + 1}${rkT}）+`, b0, d); }
        // 灵果减伤（2026-11-30 用户定）：在保底、境界伤害之后直接减该系点数，最低 0；之后才是主动阵法、护盾
        if (zfEl && act.f !== 1 && !((act.x || 0) & 128) && d > 0) { const r = lgDr[zfEl && zfEl.id || zfEl] || 0; if (r) { b0 = d; d = Math.max(0, d - r); bdC("灵果减伤 −", b0, d); } }
        // 装备 / 戒指「减少伤害」（2026-11-30 用户定）：所有伤害（普攻也算）在保底、境界伤害之后直接减，最低 0
        if (eqRd > 0 && act.f !== 1 && !((act.x || 0) & 128) && d > 0) { b0 = d; d = Math.max(0, d - eqRd); bdC("减少伤害 −", b0, d); }
        if (zfEl && this.zfDmg && act.f !== 1 && !((act.x || 0) & 128) && d > 0) { const r = this.zfDmg(zfEl, Math.max(0, d - 1), TEST); b0 = d; d = r > 0 ? Math.max(1, d - r) : d - r; bdC("主动阵法 −", b0, d); }   // 主动阵法：无视保底伤害和境界伤害，最低减到 1 点（用户定）
        if (meSeal && d > 0 && ZH.DMG) { b0 = d; d *= 1 + ZH.DMG / 100; bdC(`被镇魂，受到伤害 +${ZH.DMG}%`, b0, d); }   // 被镇魂期间受到伤害提升
        if (act.f !== 1 && !(act.x & 128) && !meSeal && cnt.mob.zh < pMob.zhT && ch(pMob.zh)) { meSeal = pMob.zhR; sealR.me = rounds; cnt.mob.zh++; act.x = (act.x || 0) | 64; }
        if (shield && act.f !== 1 && d > 0) {   // 人物护盾：伤害按盾防御算（代替本身防御），再减「受到伤害减少%」，剩下先扣护盾值
          const dSo = d;   // 减伤%之前（盾碎后溢出部分不再吃盾的减伤%）
          if (shield.red) { d = Math.max(Math.min(MIN(m), d), d * (1 - shield.red / 100)); bdC(`护盾减伤 −${shield.red}%`, dSo, d); }   // 盾防御已在出手时代替本身防御，这里只算额外减伤%；已被压到保底以下（主动阵法、金蝉自降）时不再垫回保底
          const ab = Math.min(shield.hp, d), dS = d; shield.hp -= ab; d -= ab; act.ab = ab; bdC("护盾抵挡 −", dS, d);
          if (shield.hp <= 0) { shield = null; act.x = (act.x || 0) | 4; if (d > 0 && act.altR) { b0 = d; d = d / dS * dSo * act.altR; bdC("护盾破碎，溢出按本身防御重算", b0, d); } }   // 盾碎：溢出部分按人物本身防御算
        }
        if (act.healP && d > 0) { const v = Math.max(0, Math.min(m.hp - mhp, d * act.healP / 100)); if (v >= 1) { mhp += v; act.st = (act.st ? act.st + "，" : "") + `恢复生命 ${U.fmt(v)}`; } }   // 怪物神通回血
        if (GOD) { if (act.bd && d) act.bd.push(["测试号无敌", 0]); d = 0; }   // 测试号无敌：不掉血
        php -= d; taken += d;
        if (php <= 0 && mhp > 0 && cnt.me.yt < pMe.ytT && ch(pMe.yt)) { { const nh = Math.min(st.hp, 1 + st.hp * (YT.HEAL || 0) / 100); taken -= nh - php; php = nh; } cnt.me.yt++; act.x = (act.x || 0) | 16; }   // 御天保命
        rec(1, d);
      };
      // 金蝉：每回合开始判定（方式 5 = 发动金蝉秘法）
      const jcTry = (w) => {
        const c = w ? cnt.mob : cnt.me, p = w ? pMob : pMe;
        if ((w ? mobJc : meJc) || c.jc >= p.jcT || !ch(p.jc)) return;
        c.jc++; if (w) mobJc = JC.ROUNDS || 3; else meJc = JC.ROUNDS || 3;
        act = { k: 5, f: 0 }; rec(w, 0);
      };
      while (php > 0 && mhp > 0 && rounds < (TEST ? BT.TEST_ROUNDS || 500 : BT.MAX_ROUNDS)) {
        rounds++;
        if (PAS.length) {   // 被动神通：每回合开始
          PAS.forEach(({ fx: F, v: V }, pi) => {
            // 回血 / 回蓝写进战斗过程（k = 6 被动神通，sp = 第几个被动，d = 恢复量），界面才看得到
            if (F.t === "regen") { const v = Math.max(0, Math.min(st.hp - php, V.p)); php += v; if (v >= 1) { act = { k: 6, sp: pi, f: 0, st: `恢复生命 ${U.fmt(Math.round(v))}` }; rec(0, v); } }   // 满血不刷屏
            else if (F.t === "mana") { const v = Math.max(0, Math.min(st.mana - s.mana, V.p)), eldBefore = psG.eld || 0; s.mana += v; psG.eld = Math.min(V.maxE, eldBefore + V.e);   // 玄冥归元：属性伤害每回合 +V.e，最多累加 V.n 回合（神通配置 n），到顶后每次命中照样加顶格数值
              if (v >= 1) { act = { k: 6, sp: pi, f: 0, st: `恢复法力 ${U.fmt(Math.round(v))}，属性伤害累计 +${U.fmt(Math.round(psG.eld))}` }; rec(0, v); }
              else if (psG.eld > eldBefore) { act = { k: 6, sp: pi, f: 0, st: `属性伤害累计 +${U.fmt(Math.round(psG.eld))}` }; rec(0, 0); } }   // 满蓝时法力不涨，但 eld 仍在累加，也要写一条记录；已到顶没涨时不刷屏
            else if (F.t === "grow") { const KN = { atk: "攻击", def: "防御", hit: "命中", dodge: "闪避", speed: "速度" }, added = []; [].concat(F.k).forEach(x => { const before = psG[x] || 0; psG[x] = Math.min(V.max, before + V.p); if (psG[x] > before) added.push(`${KN[x] || x} +${U.fmt(psG[x] - before)}`); }); if (added.length) { act = { k: 6, sp: pi, f: 0, st: added.join("，") }; rec(0, 0); } }
          });
          applyMe();
        }
        if (mPas.length) {   // 怪物被动神通：每回合开始（k = 6，w = 1）
          mPas.forEach(({ fx: F, v: V }, pi) => {
            if (F.t === "regen") { const v = Math.max(0, Math.min(m.hp - mhp, V.p)); mhp += v; if (v >= 1) { act = { k: 6, sp: pi, f: 0, st: `恢复生命 ${U.fmt(Math.round(v))}` }; rec(1, v); } }
            else if (F.t === "mana") { const mx = m.maxMana || mMana0, v = Math.max(0, Math.min(mx - (m.mana || 0), V.p)), e0 = mG.eld || 0; m.mana = (m.mana || 0) + v; mG.eld = Math.min(V.maxE, e0 + V.e);
              if (v >= 1) { act = { k: 6, sp: pi, f: 0, st: `恢复法力 ${U.fmt(Math.round(v))}，属性伤害累计 +${U.fmt(Math.round(mG.eld))}` }; rec(1, v); }
              else if (mG.eld > e0) { act = { k: 6, sp: pi, f: 0, st: `属性伤害累计 +${U.fmt(Math.round(mG.eld))}` }; rec(1, 0); } }
            else if (F.t === "grow") { const KN = { atk: "攻击", def: "防御", hit: "命中", dodge: "闪避", speed: "速度" }, added = []; [].concat(F.k).forEach(x => { const b = mG[x] || 0; mG[x] = Math.min(V.max, b + V.p); if (mG[x] > b) added.push(`${KN[x] || x} +${U.fmt(mG[x] - b)}`); }); if (added.length) { act = { k: 6, sp: pi, f: 0, st: added.join("，") }; rec(1, 0); } }
          });
        }
        if (rounds === 1) meFirst = st.speed * spMe >= mE().speed * spMob;   // 总览先手与第 1 回合实际先手一致：被动在回合开始加速度，结算后按实际判定式重算一次（无被动时数值不变）
        if (opt.onRound) opt.onRound(rounds, { atk: st.atk, def: st.def, hit: st.hit, dodge: st.dodge, speed: st.speed });   // 测试用：每回合开始后的实际属性
        jcTry(0); jcTry(1);
        // 连星秘法：这回合有几率再出手一次（[10] 标记 8）
        const meX = lx => { txGo = false; me(lx); for (let n = 0; txGo && mhp > 0 && php > 0 && n < 20; n++) { txGo = false; me(lx, true); } };   // 通玄：本命法宝不占回合就再出手
        // ex = 速度额外出手：不触发连星秘法、连击（2026-11-29 用户定）
        const meT = ex => { if (stunR[0] === rounds) { act = { k: 4, f: 0 }; return; }   // 这回合已被眩晕：速度额外出手也不能动（不再扣、不重复记）
          if (meStun > 0) { meStun--; stunR[0] = rounds; act = { k: 4, f: 0 }; rec(0, 0); return; }   // 被怪物神通眩晕：按回合扣（2026-12-02 用户定，不被多次出手提前用完）
          meX(); if (!ex && mhp > 0 && php > 0 && Math.random() * 100 < lxMe) meX(true); };
        const himT = ex => {
          him(); if (ex) return; if (act.k === 0 && mhp > 0 && php > 0 && tf("lianji") && ch(TL.LIANJI || 0)) him(false, true);   // 天赋连击：普通攻击后再普通攻击一次
          if (act.k !== 4 && mhp > 0 && php > 0 && Math.random() * 100 < lxMob) him(true);
        };
        // 命中 / 闪避累计（2026-12-02 用户定，同速度额外出手的算法，原命中率 / 闪避效果不变，怪物同样）：
        //   命中高的一方每回合累计「高命中 − 低命中 − 1」，累计 > 对方命中就扣「对方命中 + 1」，存一次必定暴击（下次命中的出手必暴，可叠加）
        //   闪避高的一方每回合累计「高闪避 − 低闪避 − 1」，累计 > 对方闪避就扣「对方闪避 + 1」，立即恢复生命上限 DODGE_HEAL%、法力上限 DODGE_MANA%（人物、怪物相同，可连续多次）
        { const acc = (A, f, w, who) => { if (!(f > w)) return 0; A[who] += Math.max(0, f - w - 1); let n = 0; while (A[who] > w && n < 200) { A[who] -= w + 1; n++; } return n; };
          const hM = st.hit, hO = mE().hit, dM = st.dodge, dO = mE().dodge, a0 = act;
          if (BT.HIT_EXTRA !== 0) { const w = hM >= hO ? 0 : 1, n = w ? acc(hitAcc, hO, hM, 1) : acc(hitAcc, hM, hO, 0);
            critQ[w] += n; }   // 后台计算，不写战斗记录（用户定）
          if (BT.DODGE_EXTRA !== 0) { const w = dM >= dO ? 0 : 1, n = w ? acc(ddAcc, dO, dM, 1) : acc(ddAcc, dM, dO, 0), P = (BT.DODGE_HEAL ?? 2) / 100, Q = (BT.DODGE_MANA ?? 2) / 100;   // 人物、怪物相同：每扣一次回生命上限 P、法力上限 Q（2026-12-07 用户定）
            if (n > 0) dodgeQ[w] += n;   // 每扣一次存一次必定闪避
            if (n > 0) { let v, u; if (w) { const mx = m.maxMana || mMana0; v = Math.max(0, Math.min(m.hp - mhp, m.hp * P * n)); mhp += v; u = Math.max(0, Math.min(mx - (m.mana || 0), mx * Q * n)); m.mana = (m.mana || 0) + u; }
              else { v = Math.max(0, Math.min(st.hp - php, st.hp * P * n)); php += v; u = Math.max(0, Math.min(st.mana - s.mana, st.mana * Q * n)); s.mana += u; }
              if (v >= 1 || u >= 1) { act = { k: 7, sp: 1, f: 0 }; rec(w, v); } } }   // 同一回合多次回复合成一条记录（满血满法不记）
          act = a0; }
        // 速度额外出手（2026-12-02 用户定）：快的一方每回合累计「快 − 慢 − 1」（只用于算额外出手，不加到速度上；每场从 0 开始，怪物同样）
        //   先正常出手一次，累计 > 慢方速度就扣「慢方速度 + 1」再出手一次，一直扣到不大于慢方速度；例：300 对 100 → 第 1 回合累计 199，额外 1 次剩 98；第 2 回合 297，额外 2 次剩 95
        const vMe = st.speed * spMe, vMob = mE().speed * spMob, XO = BT.SPEED_EXTRA === undefined ? 1 : +BT.SPEED_EXTRA, XM = BT.SPEED_EXTRA_MAX || 0;
        const xN = (f, w, who) => { if (!XO || !(f > w)) return 0; spAcc[who] += Math.max(0, f - w - 1); let n = 0;
          while (spAcc[who] > w && n < 200 && !(XM > 0 && n >= XM)) { spAcc[who] -= w + 1; n++; } return n; };
        if (vMe >= vMob) { meT(); for (let n = xN(vMe, vMob, 0); n > 0 && mhp > 0 && php > 0; n--) meT(true); if (mhp > 0) himT(); }   // 每回合按当前速度定先手（鼎会降低对方速度）
        else { himT(); for (let n = xN(vMob, vMe, 1); n > 0 && mhp > 0 && php > 0; n--) himT(true); if (php > 0) meT(); }
        if (m.deb && --m.deb.left <= 0) m.deb = null;
        for (const k in mD) if (--mD[k].left <= 0) delete mD[k];   // 神通减益 / 增益到期
        let chg = 0; for (const k in meB) if (--meB[k].left <= 0) { delete meB[k]; chg = 1; } for (const k in pD) if (--pD[k].left <= 0) { delete pD[k]; chg = 1; } if (chg) applyMe();
        for (const k in mB) if (--mB[k].left <= 0) delete mB[k];
        if (meJc) meJc--; if (mobJc) mobJc--;
        if (meSeal && sealR.me !== rounds) meSeal--; else if (meSeal) sealR.me = -1;
        if (mobSeal && sealR.mob !== rounds) mobSeal--; else if (mobSeal) sealR.mob = -1;
      }
      s.hp = TEST ? tHp : Math.max(1, php);
      if (TEST) s.mana = tMp;
      // 战斗说明（显示在探索信息里）
      const why = `你出战时生命 ${U.fmt(hp0)}，共造成 ${U.fmt(dealt)} 伤害（对方剩余生命 ${U.fmt(Math.max(0, mhp))}/${U.fmt(m.hp)}），承受 ${U.fmt(taken)} 伤害；对方攻击 ${U.fmt(m.atk)} 防御 ${U.fmt(m.def)}，施法术 ${mSp} 次、法宝 ${mFb} 次`;
      const detail = { pasN: PAS.map(x => x.name), mPasN: mPas.map(x => x.name), mSt: mStA.map(x => ({ id: x.d.id, el: x.d.el, name: x.d.name })), mStl: mStl.map(x => [x.d.name, x.lv, x.d.type === "pas" ? 1 : 0]), name: m.name, el: m.el || "", a: m.a, img: m.img, glow: m.glow ? 1 : 0, zf: this.zfAOn ? (CFG.zhenfa && CFG.zhenfa.ACTIVE || []).filter(f => this.zfAOn(f.id)).map(f => f.el) : [], sp: spNames, spEl: spells.map(sp => sp.el.name), vfx: [...spells.map(sp => sp.el.id), ...fabaos.map((fb, i) => fbSlots[i] === "bm" ? [fb.el, fb.ft, 1] : [fb.el, fb.ft]), ...stns.map(sp => ["st", sp.stn.id, sp.el.id])], stI: spells.length + fabaos.length, first: meFirst ? 0 : 1, log, ps: Object.fromEntries(Object.entries(psG).map(([k, v]) => [k, R(v)])), mf: m.mf.slice(), tf: m.tf.slice(),
        me: [R(hp0), R(st.hp), R(mana0), R(st.mana)], mob: [R(m.hp), R(m.hp), R(m.maxMana || 0), R(m.maxMana || 0)],
        // 这场战斗怪物的准确属性（战斗画面点怪物查看）
        ms: { L: mL, hp: m.hp, atk: m.atk, def: m.def, speed: m.speed, hit: m.hit, dodge: m.dodge, mana: m.maxMana || 0, crit: m.crit || 0, res: Object.assign({}, m.res || {}),
          sp: m.spell ? [m.spell.chance, m.spell.pct] : null, fb: m.fabao ? [m.fabao.chance, m.fabao.pct] : null },
        // 战斗画面点人物：你进这场战斗时的属性（用户定）
        pst: { L: myL, hp: st0.hp, atk: st0.atk, def: st0.def, speed: st0.speed, hit: st0.hit, dodge: st0.dodge, mana: st0.mana, crit: st0.crit || 0, res: Object.assign({}, st0.res || {}) } };
      if (!TEST && php <= 0 && opt.syDie) { const who = String(m.name || "").replace(/^精英·/, ""); if (this.syCut) this.syCut(+(((CFG.origin || {}).SY || {}).DIE_CUT ?? 0.3), `被${who}击杀`); if (this.dieLoss) this.dieLoss(who); }   // 死亡惩罚：扣修为气血、不够跌落境界（config/battle.js DEATH，用户定）；寿元：地图 / 秘境 / 神界小世界探索、灵矿首领、宗门特殊任务战死扣（opt.syDie），晋升考核、试炼塔、天将星君等不扣（用户定）
      const win = mhp <= 0 && php > 0;   // 打满 MAX_ROUNDS 回合没击败对方也算失败（timeout）
      return { win, lose: !win, timeout: !win && php > 0, rounds, why, detail };
    },

    // 战斗过程每一下的文字（b = battle() 返回的 detail）
    battleRow(b, x) {
      const [r, w, k, sp, f, d, ph, pm, mh, mm, fx, ab, stx, xe, bd] = x, el = (xe || b.el) && DATA.elById[xe || b.el] ? DATA.elById[xe || b.el].name : "";
      const P = `<span class="bt-p">你</span>`, M = `<span class="bt-m">${b.name}</span>`, who = w ? M : P, tgt = w ? P : M;
      const S = t => `<span class="bt-s">${t}</span>`, D = n => `<span class="bt-d">${U.fmt(n)}</span>`;
      const pre = (fx & 4096 ? `${S("通玄")}发动，` : "") + (fx & 8 ? `发动${S("连星秘法")}，` : "") + (fx & 1024 ? `发动${S("连击")}，` : "") + (fx & 32 ? `发动${S("破军秘法")}，` : "");
      if (k === 7) return "";   // 闪避累计回血：战斗信息不显示（用户定），只在战斗画面飘绿色 +数值
      if (k === 6) return `<p>${who}的被动神通${S(`「${((w ? b.mPasN : b.pasN) || [])[sp] || "神通"}」`)}发动，${stx || ""}。</p>`;
      const isSt = !w && k === 1 && b.stI !== undefined && sp >= b.stI, isMSt = w && k === 1 && sp >= 0 && b.mSt && b.mSt[sp];   // 怪物神通：w = 1、sp ≥ 0（怪物法术 sp = -1）
      const how = isSt ? `施展神通${S(`「${b.sp[sp] || "神通"}」`)}` : isMSt ? `施展神通${S(`「${b.mSt[sp].name}」`)}` : k === 1 ? `施放${S(w ? `${el ? el + "系" : ""}法术` : `《${b.sp[sp] || "法术"}》`)}` : k === 2 ? `祭出${S(w ? `${el ? el + "系" : ""}法宝` : !b.sp[sp] ? "法宝" : `「${b.sp[sp]}」`)}`
        : k === 3 ? `祭起${S(`「${b.sp[sp] || "护盾"}」`)}` : k === 4 ? "被眩晕" : k === 5 ? `发动${S("金蝉秘法")}` : "发动普通攻击";
      let res = k === 3 ? `，护盾值 ${D(d)}` : k === 4 ? "，无法行动" : k === 5 ? `，${CFG.wudao.JINCHAN && CFG.wudao.JINCHAN.ROUNDS || 3} 回合内免疫攻击` : fx & 128 ? `，被${tgt}的金蝉秘法挡下` : f === 1 ? `，被${tgt}闪避` : `，${f === 2 ? `<span class="bt-c">暴击</span>` : ""}对${tgt}造成 ${DATA._admin && Array.isArray(bd) && bd.length ? `<span class="bt-d" style="cursor:pointer" onclick='G.btDmgInfo(${JSON.stringify([w, bd, d]).replace(/'/g, "&#39;")})'>${U.fmt(d)}</span>` : D(d)} 点伤害`;
      if (ab) res += `（护盾抵挡 ${U.fmt(ab)}）`;
      if (fx & 4) res += `，${tgt}的护盾破碎`;
      if (fx & 2) res += `，${tgt}速度、命中、闪避降低`;
      if (fx & 1) res += `，${tgt}被眩晕`;
      if (stx) res += `，${String(stx).replace("{T}", tgt)}`;   // 神通附加效果
      if (fx & 64) res += `，${tgt}被镇魂，只能普通攻击`;
      if (fx & 16) res += `，${tgt}发动御天秘法，保留一点生命${(CFG.wudao.YUTIAN || {}).HEAL ? `并恢复 ${CFG.wudao.YUTIAN.HEAL}% 生命` : ""}`;
      if (fx & 512) res = `，被${tgt}的${S("吸收")}天赋化解，没有造成伤害`;
      if (fx & 2048) res += `，${tgt}天赋${S("神佑")}发动，复活并恢复生命、法力`;
      if (fx & 256 && !w) res += `，获得${(b.spEl && b.spEl[sp]) || ""}系法术心得 ${CFG.gongfa.XD_GAIN === undefined ? 1 : CFG.gongfa.XD_GAIN} 点`;
      return `<p>${who}${pre}${how}${res}。</p>`;
    },
    // 战斗总览：先手、开战数值、双方各方式伤害合计
    battleHead(b) {
      const K = ["普通攻击", "法术", "法宝", "护盾", "被眩晕", "金蝉秘法"], el = b.el ? DATA.elById[b.el].name : "";
      const sum = (w, k) => b.log.filter(x => x[1] === w && x[2] === k).reduce((t, x) => t + x[5], 0);
      const cnt = (w, k) => b.log.filter(x => x[1] === w && x[2] === k).length;
      const line = w => K.map((n, k) => cnt(w, k) ? `${n} ${cnt(w, k)} 次${k < 3 ? " " + U.fmt(sum(w, k)) : ""}` : "").filter(Boolean).join("，") || "无";
      return `<p class="bt-sum">${el ? `${b.name}为${el}属性 · ` : ""}${b.first ? `${b.name}先手` : "你先手"}${b.mf && b.mf.length ? `<br>${b.name}秘法：${b.mf.map(k => (DATA.mifaKindById[k] || {}).name || k).join("、")}` : ""}${b.tf && b.tf.length ? `<br>${b.name}天赋：${b.tf.map(k => this.tfName(k)).join("、")}` : ""}<br>开战：你 生命 ${U.fmt(b.me[0])}/${U.fmt(b.me[1])} 法力 ${U.fmt(b.me[2])}/${U.fmt(b.me[3])} · ${b.name} 生命 ${U.fmt(b.mob[0])} 法力 ${U.fmt(b.mob[2])}<br>
        你造成：${line(0)}<br>${b.name}造成：${line(1)}</p>`;
    },
    // 看详情：src = "cur" 本次探索 / "last" 上一次结果，i = 事件序号；用战斗过程画面重放，随时可跳过
    async showBattle(src, i) {
      const s = this.s, hi = /^h\d+$/.test(src) ? +src.slice(1) : -1, list = hi >= 0 ? ((this._hist || [])[hi] || {}).ev : src === "cur" ? (s.explore && s.explore.ev) : src === "cqcur" ? (s.cq && s.cq.ev) : src === "cqlast" ? (s.lastCq && s.lastCq.ev) : (s.lastRun && s.lastRun.ev), e = list && list[i];   // "h序号" = 全部探索里的第几次
      if (!e || !e.b) return;
      if (typeof e.b !== "object") {   // 全部信息列表不带战斗回放，点详情时单独读这一场
        const h = (this._hist || [])[hi] || {};
        try { e.b = (await API.req(`hist-battle?id=${h.id}&i=${i}`)).b; } catch (err) { return this.log("读取战斗记录失败：" + err.message, "bad"); }
        if (!e.b || !e.b.log) return;
      }
      this._backHist = hi >= 0;   // 从全部探索点进来：关闭回放后回到全部探索窗口
      const b = e.b, last = b.log[b.log.length - 1], win = last ? last[8] <= 0 && last[6] > 0 : false;
      this.playBattle(b, "战斗过程", win ? "胜利" : "失败", win, [], true);
    },
    // 怪物图：img/mob/地图序号_怪物序号.webp（DATA.maps[a].monsters 的序号）；北域首领 / 秘境怪等用 img/mob/m地图序号.webp
    //   「精英·X」「东域·X王」按 X 找图；试炼塔、晋升考验没有地图，按名字固定挑一张地图首领图
    //   秘境 / 灵地怪：b.img = mj处_序号 / ld处_序号（makeMjMob）
    //   人物（考官 / 试炼塔守关者 / 天将：rn0~54 普通修士；星君 / 界主：rx0~44 带光华）：npcImg(种子, "rn"/"rx") 按种子固定挑一张
    npcImg(key, pool) {
      let h = 2166136261; for (const ch of String(key)) h = Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0;
      return pool + (h % (pool === "rx" ? 45 : 55));
    },
    battleMobImg(b) {
      if (b.img) return { src: `img/mob/${b.img}.webp?v=${DATA.IMG_V}`, alt: `img/mob/m0.webp?v=${DATA.IMG_V}` };
      let a = b.a, f;
      if (!(a >= 0 && a < DATA.maps.length)) { let h = 0; for (const ch of b.name || "") h = (h * 31 + ch.charCodeAt(0)) >>> 0; a = h % DATA.maps.length; }
      else { const nm = String(b.name || "").replace(/^精英·/, "").replace(/^.域·(.+)王$/, "$1"), i = (DATA.maps[a].monsters || []).indexOf(nm); if (i >= 0) f = `${a}_${i}`; }
      return { src: `img/mob/${f || "m" + a}.webp?v=${DATA.IMG_V}`, alt: `img/mob/m${a}.webp?v=${DATA.IMG_V}` };
    },
    // 战斗过程画面：每 ACT_SEC 秒播放一次出手；结果已经结算好，这里只是播放
    //   现场战斗（试炼塔等）SKIP_SEC 秒后可跳过，replay（看详情）随时可跳过
    //   结果提示（log）等战斗播放完才出：logs = [[文字, 颜色], …]，不传则用 txt（胜 gold / 败 bad）
    //   opt.test（实力测试）：不自动结束，SKIP_SEC 秒后可跳过，跳过或播完显示结果后才能关闭，显示累计伤害
    // 点怪物：显示这场战斗怪物的准确属性（再点一次关闭）
    // 管理员：点战斗过程里的伤害数字，显示这一下的伤害构成（act.bd，每步后的伤害）
    btDmgInfo(a) {
      if (!DATA._admin || !Array.isArray(a)) return;
      const [w, bd, d] = a, f = U.fmt, el = document.getElementById("bt-info");
      const rows = bd.map(([t, v], i) => `<p>${i ? "→ " : ""}${t}${/[+−-]$/.test(t) && i ? ` ${f(Math.abs(v - bd[i - 1][1]))}` : ""}：<b>${f(v)}</b></p>`).join("");
      const html = `<b>伤害构成（${w ? "对方打你" : "你打对方"}）</b>${rows}<p>最终造成：<b>${f(d)}</b></p><small>点击关闭</small>`;
      if (el) { el.dataset.who = "dmg"; el.innerHTML = html; el.style.display = ""; } else this.modal(html);
    },
    btMobInfo(who) {
      const el = document.getElementById("bt-info"), b = this._bp && this._bp.b; if (!el || !b) return;
      if (!DATA._admin) return;   // 点图片查看属性：只有管理员可以（用户定 2026-11-28）
      // 实时命中率：按双方命中 / 闪避、境界算（DATA.hitChance，k 0 普攻 / 1 法术 / 2 法宝）；有「必中」天赋时 100%
      const hitRow = (A, D, tf) => { const bz = tf && tf.includes("bizhong"), h = k => bz ? 100 : DATA.hitChance(A && A.hit, D && D.dodge, k, A && A.L, D && D.L);
        return A && D ? `<p>普攻命中几率 ${U.num(h(0))}%　法术命中几率 ${U.num(h(1))}%　法宝命中几率 ${U.num(h(2))}%</p>` : ""; };
      if (who === undefined || el.style.display !== "none" && el.dataset.who === String(who)) { el.style.display = "none"; return; }
      el.dataset.who = String(who);
      if (who === 0) {   // 点人物：你的属性
        const p = b.pst, f = U.fmt; if (!p) { el.innerHTML = "<p>没有这场战斗的人物属性</p>"; el.style.display = ""; return; }
        el.innerHTML = `<b>你</b><p>生命 ${f(p.hp)}　攻击 ${f(p.atk)}　防御 ${f(p.def)}</p><p>速度 ${f(p.speed)}　命中 ${f(p.hit)}　闪避 ${f(p.dodge)}</p>
          <p>法力 ${f(p.mana)}　暴击 ${U.num(p.crit)}%</p>${hitRow(p, b.ms, p.tf)}<p>抗性：${DATA.elements.map(e => `${e.name}${f(p.res[e.id] || 0)}`).join("　")}</p>
          ${b.sp && b.sp.length ? `<p>法术 / 法宝：${b.sp.join("、")}</p>` : ""}${b.pasN && b.pasN.length ? `<p>被动神通：${b.pasN.join("、")}</p>` : ""}<small>点击关闭</small>`;
        el.style.display = ""; return;
      }
      const m = b.ms; if (!m) { el.innerHTML = "<p>没有这场战斗的怪物属性</p>"; el.style.display = ""; return; }
      const f = U.fmt, rs = DATA.elements.map(e => `${e.name}${U.fmt(m.res[e.id] || 0)}`).join("　");
      const im = document.querySelector("#bt-u1 img"), imName = (CFG.rates || {}).MOB_IMG_NAME !== 0 && im ? `　<small style="color:#9ab">${String(im.src).split("?")[0].split("/").pop()}</small>` : "";   // config/rates.js MOB_IMG_NAME：1 显示图片文件名，0 关闭
      el.innerHTML = `<b>${b.name}${b.el && DATA.elById[b.el] ? `（${DATA.elById[b.el].name}属性）` : ""}</b>${imName}
        <p>生命 ${f(m.hp)}　攻击 ${f(m.atk)}　防御 ${f(m.def)}</p><p>速度 ${f(m.speed)}　命中 ${f(m.hit)}　闪避 ${f(m.dodge)}</p>
        <p>法力 ${f(m.mana)}　暴击 ${U.num(m.crit)}%</p>${hitRow(m, b.pst, b.tf)}<p>抗性：${rs}</p>
        ${m.sp ? `<p>法术：攻击×${m.sp[1]}%</p>` : ""}${m.fb ? `<p>法宝：攻击×${m.fb[1]}%</p>` : ""}
        ${b.mStl && b.mStl.length ? `<p>神通：${b.mStl.map(([n, lv, ps]) => `${n}（${ps ? "被动" : "主动"} ${lv} 级）`).join("、")}</p>` : ""}${b.mf && b.mf.length ? `<p>秘法：${b.mf.map(k => (DATA.mifaKindById[k] || {}).name || k).join("、")}</p>` : ""}
        <p>天赋：${b.tf && b.tf.length ? b.tf.map(k => this.tfName(k)).join("、") : "无"}</p><small>点击关闭</small>`;
      el.style.display = "";
    },
    playBattle(b, title, txt, win, logs, replay, opt = {}) {
      if (this._bp && this._bp.timer) clearInterval(this._bp.timer);
      if (this._bp) this.battleDone(this._bp);
      const bp = this._bp = { b, title, txt, win, logs: logs || [[txt, win ? "gold" : "bad"]], acts: b.log.slice(), shown: 0, t0: Date.now(), done: false, replay: !!replay, test: !!opt.test, sum: [0, 0], hp: [b.me[0], b.mob[0]], mp: [b.me[2], b.mob[2]] };
      this._lockModal = true;
      const v = DATA.IMG_V, mi = this.battleMobImg(b);
      // 名字不放在人物 / 怪物脚下，怪物名字放标题后面（opt.tname 可改标题里显示的名字）
      this.modal(`<div class="btv" style="--bs:${CFG.battle.ANIM_SLOW || 1}">
        <div class="btv-title">${title}${opt.tname === "" ? "" : ` · ${opt.tname || b.name}`}</div>
        <div class="btv-stage" style="background-image:url(img/bt_bg.webp?v=${v})">
          <div class="btv-hp l"><div class="btv-bar"><i id="bt-hp0"></i></div><span id="bt-hpt0"></span><div class="btv-mp"><i id="bt-mp0"></i></div></div>
          <div class="btv-zhan">战</div>
          <div class="btv-hp r"><div class="btv-bar"><i id="bt-hp1"></i></div><span id="bt-hpt1"></span><div class="btv-mp"><i id="bt-mp1"></i></div></div>
          <div class="btv-u l" id="bt-u0" onclick="G.btMobInfo(0)"><div class="btv-hero bth-f"><img class="btv-body" src="img/bt_${this.heroFile()}.webp?v=${v}" alt=""></div>${this.btZfRing(b)}</div>
          <div class="btv-u r${b.glow ? " glow" : ""}" id="bt-u1" onclick="G.btMobInfo(1)"><img src="${mi.src}" onerror="this.onerror=null;this.src='${mi.alt}'" alt=""></div>
          <div class="btv-fx" id="bt-fx"></div>
          <div class="btv-info" id="bt-info" style="display:none" onclick="G.btMobInfo()"></div>
        </div>
        ${opt.test ? `<div class="btv-sum" id="bt-sum"></div>` : ""}
        <div class="btv-log" id="bt-log">${opt.head || ""}<p class="bt-gray"><span class="bt-m">${b.name}</span>上阵${b.el ? `（${DATA.elById[b.el].name}属性）` : ""}，${b.first ? `<span class="bt-m">${b.name}</span>先手` : `<span class="bt-p">你</span>先手`}。</p></div>
        <div class="btns" id="bt-btn"></div></div>`);
      this.btHp();
      const isSt = x => x && !x[1] && Array.isArray((b.vfx || [])[x[3]]) && (x[2] === 1 && b.vfx[x[3]][0] === "st" || x[2] === 2 && b.vfx[x[3]][2] === 1);   // 这一下是神通 / 本命法宝（动画更长）
      const step = () => {
        if (this._bp !== bp) return clearInterval(bp.timer);
        let x = null; if (bp.shown < bp.acts.length) this.btAct(x = bp.acts[bp.shown++], true);
        if (x && x[2] === 7 && bp.shown < bp.acts.length) return step();   // 闪避回血只飘 +数值，不占一拍，直接接下一下（2026-12-03 用户反馈停顿）
        if (bp.shown >= bp.acts.length) { clearInterval(bp.timer);
          if (bp.test) setTimeout(() => { if (this._bp === bp) this.btTestEnd(bp); }, Math.max(0, (bp.hitAt || 0) - Date.now() + 300));
          else setTimeout(() => { if (this._bp === bp) this.btFinish(); }, Math.max(isSt(x) ? (CFG.battle.ST_ACT_SEC || 3) * 1000 : 600, (bp.hitAt || 0) - Date.now() + 500)); }   // 等最后一下打到身上再结算
        else { clearInterval(bp.timer); bp.timer = setTimeout(step, (isSt(x) ? CFG.battle.ST_ACT_SEC || 3 : CFG.battle.ACT_SEC || 1) * 1000); }   // 神通出手后多停一会，等专属动画放完
        this.btBtn();
      };
      this.btBtn();
      if (!bp.acts.length) return this.btFinish();
      step();
      bp.skipT = setTimeout(() => this.btBtn(), (CFG.battle.SKIP_SEC || 3) * 1000 + 50);
    },
    // 开着的主动阵法：人物周身一圈（怪物不画，用户定）对应颜色小火苗绕身转（b.zf = 战斗时开着的阵法属性）
    btZfRing(b) {
      const L = (b && b.zf || []).filter(e => DATA.elById[e]); if (!L.length) return "";
      const D = 1.6, n = L.length;
      return `<div class="zfr">${L.map((e, i) => `<i class="zff zf-${e}" style="--d:${-i * 2 * D / n}s"><b></b></i>`).join("")}</div>`;
    },
    btCanSkip() { const bp = this._bp; return bp && (bp.replay || Date.now() - bp.t0 >= (CFG.battle.SKIP_SEC || 3) * 1000); },
    btBtn() {
      const bp = this._bp, el = $("#bt-btn"); if (!bp || !el) return;
      const ok = this.btCanSkip(), left = Math.ceil((CFG.battle.SKIP_SEC || 3) - (Date.now() - bp.t0) / 1000);
      const h = bp.done ? `<button class="btv-btn" onclick="G.closeBattle()">关闭</button>`
        : `<button class="btv-btn" onclick="G.skipBattle()" ${ok ? "" : "disabled"}>${ok ? "跳过" : `${left} 秒后可跳过`}</button>`;
      if (el.innerHTML !== h) el.innerHTML = h;
    },
    btHp() {
      const bp = this._bp; if (!bp) return; const b = bp.b, mx = [b.me[1], b.mob[1]];
      for (const i of [0, 1]) { const bar = $("#bt-hp" + i), t = $("#bt-hpt" + i); if (!bar) continue;
        bar.style.width = Math.max(0, Math.min(100, bp.hp[i] / (mx[i] || 1) * 100)) + "%"; t.textContent = U.fmt(Math.max(0, bp.hp[i]));
        const mb = $("#bt-mp" + i), mm = [b.me[3], b.mob[3]][i]; if (mb) mb.style.width = (mm > 0 ? Math.max(0, Math.min(100, (bp.mp || [])[i] / mm * 100)) : 0) + "%"; }   // 法力蓝条
    },
    // 播放一次出手：文字 + 血条 + 动作（普通攻击冲撞、法术光球、法宝飞剑、护盾光罩）
    btSumShow(bp) { const se = $("#bt-sum"), r = bp.sumR || 1;
      if (se) se.innerHTML = `你共造成 <b>${U.fmt(bp.sum[0])}</b>（每回合 ${U.fmt(bp.sum[0] / Math.max(1, r))}）　对方共造成 <b>${U.fmt(bp.sum[1])}</b>（每回合 ${U.fmt(bp.sum[1] / Math.max(1, r))}）`; },
    btAct(x, anim) {
      const bp = this._bp, b0 = bp.b, [r, w, k, sp, f, d, ph, pm, mh, mm, fx] = x, b = x[13] ? Object.assign({}, b0, { el: x[13] }) : b0;   // 怪物这一下的属性（x[13]）
      // 血条 / 蓝条等这一下真正打到身上（hit）再变，不在出手瞬间提前扣；seq 防止上一下迟到的命中把血条改回去
      const seq = bp.seq = (bp.seq || 0) + 1, H = () => { if (seq >= (bp.hpSeq || 0)) { bp.hpSeq = seq; bp.hp = [ph, mh]; bp.mp = [pm, mm]; } this.btHp(); };
      if (!anim) { bp.hpSeq = seq; bp.hp = [ph, mh]; bp.mp = [pm, mm]; }
      if (bp.test) { if (k < 3 && d > 0) bp.sum[w] += d; bp.sumR = r; if (!bp._buf) this.btSumShow(bp); }
      // 跳过时（bp._buf）：记录先攒成字符串，最后一次性插入，避免每条都改 DOM、滚动导致卡顿
      if (bp._buf) { if (r !== bp.round) { bp.round = r; bp._buf.push(`<p class="bt-rd">第 ${r} 回合</p>`); } bp._buf.push(this.battleRow(b, x)); return; }
      const log = $("#bt-log");
      if (log) { if (r !== bp.round) { bp.round = r; log.insertAdjacentHTML("beforeend", `<p class="bt-rd">第 ${r} 回合</p>`); }
        log.insertAdjacentHTML("beforeend", this.battleRow(b, x)); log.scrollTop = 1e9; }
      if (!anim) return;
      const fxEl = $("#bt-fx"), me = $("#bt-u" + w), tg = $("#bt-u" + (1 - w)); if (!fxEl || !me || !tg) return H();
      // 同一个元素只留一个动作 class（否则 CSS 里后写的动作会盖掉新动作，看起来原地不动）
      const ALL = ["btv-hit", "btv-dodge", "btv-lunge-l", "btv-pounce-r", "btv-claw-r", "btv-wave-r", "btv-mpounce", "btv-mwave", "btv-cast", "btv-hact"];
      const re = (el, c) => { ALL.forEach(x => el.classList.remove(x)); void el.offsetWidth; el.classList.add(c); };
      const SL = CFG.battle.ANIM_SLOW || 1;   // 动画放慢倍数
      const add = (cls, txt, side, ms) => { ms = (ms || 1200) * SL; const n = document.createElement("div"); n.className = cls + " " + (side ? "r" : "l"); if (txt) n.textContent = txt; fxEl.appendChild(n); setTimeout(() => n.remove(), ms || 1200); return n; };
      const el = b.el && !w ? "" : b.el;   // 怪物法术 / 法宝带属性色
      const mSt = w && k === 1 && sp >= 0 && b.mSt ? b.mSt[sp] : null;   // 怪物神通
      const name = mSt ? mSt.name : k === 1 ? (w ? (b.el ? DATA.elById[b.el].name + "系法术" : "法术") : (b.sp[sp] || "法术")) : k === 2 ? (w || !b.sp[sp] ? "法宝" : b.sp[sp]) : k === 3 ? (b.sp[sp] || "护盾") : k === 5 ? "金蝉秘法" : "";
      if (k === 7) { if (sp && d >= 1) add("btv-pop heal", "+" + U.fmt(d), w); H(); return; }   // 闪避回血：绿色 +数值
      if (k === 6) { add("btv-skill", ((w ? b.mPasN : b.pasN) || [])[sp] || "神通", w); if (d >= 1) add("btv-pop heal", "+" + U.fmt(d), w); H(); return; }   // 被动神通回血 / 回蓝
      if (name) add("btv-skill", name, w);
      const hit = () => {
        H();
        if (fx & 4) this.btRing(1 - w, false);   // 护盾破碎：光圈消失
        if (k === 3 || k === 4 || k === 5) return;
        if (fx & 128) { add("btv-pop gray", "免疫", 1 - w); return; }
        if (fx & 512) { add("btv-pop gray", "吸收", 1 - w); return; }
        if (f === 1) { re(tg, "btv-dodge"); add("btv-pop gray", "闪避", 1 - w); return; }
        re(tg, "btv-hit"); add("btv-pop" + (f === 2 ? " crit" : ""), (f === 2 ? "暴击 " : "") + "-" + U.fmt(d), 1 - w);
        if (fx & 2048) setTimeout(() => add("btv-pop", "神佑复活", 1 - w), 400 * SL);
      };
      const later = ms => { bp.hitAt = Date.now() + ms; setTimeout(hit, ms); };   // 记下命中时刻：最后一下打到身上后才结算
      // 人物不挥剑：普攻 / 法术 / 法宝 = 原地抖动 + 放大，放完恢复原大小；怪物普攻 = 冲过去扑 / 挥爪（随机）；怪物法术 / 法宝 = 原地前扑 / 挥手（随机）
      // 普攻：先算出跑到对方面前要走多远（--dx，像素），再播放动作
      const mv = c => { if (k === 0) { const im = el => (el.querySelector("img") || el).getBoundingClientRect(), a = im(me), t = im(tg);
          const dx = w ? (t.right - a.left) - a.width * 0.25 : (t.left - a.right) + a.width * 0.25; me.style.setProperty("--dx", Math.round(dx) + "px"); }
        re(me, c); if (k !== 0 && (k === 1 || k === 2)) me.classList.add("btv-cast"); };
      if (k === 1 || k === 2) { if (w) mv(Math.random() < 0.5 ? "btv-mpounce" : "btv-mwave"); }
      if (k === 0) { if (w) mv(["btv-pounce-r", "btv-claw-r", "btv-wave-r"][Math.floor(Math.random() * 3)]); else re(me, "btv-hact"); later(430 * SL); }
      else if (k === 1 || k === 2) { if (!w) { re(me, "btv-hact"); me.classList.add("btv-cast"); }
        // 法术按属性、法宝按形状各有特效（见 btVfx）；怪物法宝随机一种形状
        const v = !w && b.vfx ? b.vfx[sp] : null, sEl = (k === 1 ? (w ? b.el : v) : (w ? b.el : v && v[0])) || "huo";
        const ft = k === 2 ? (w ? Math.floor(Math.random() * 7) : v ? v[1] : 0) : -1;
        if (mSt) { later(this.btStVfx(fxEl, w, mSt.id, mSt.el, SL, mSt.name) * SL); return; }   // 怪物神通：同样的专属释放动画
        if (k === 1 && Array.isArray(v) && v[0] === "st") { later(this.btStVfx(fxEl, w, v[1], v[2], SL, b.sp[sp]) * SL); return; }   // 神通：专属释放动画
        if (k === 2 && !w && Array.isArray(v) && v[2] === 1) { later(this.btBmVfx(fxEl, w, sEl, ft, SL, tg, b.sp[sp]) * SL); return; }   // 本命法宝：专属华丽特效
        later(this.btVfx(fxEl, w, k, sEl, ft, SL, tg) * SL); }
      else if (k === 3) { this.btRing(w, true); H(); }
      else if (k === 4) { add("btv-pop gray", "眩晕", w); H(); }
      else { add("btv-shield gold", "", w, 1000); H(); }
    },
    // 法术 / 法宝特效（画布粒子，发光叠加）：法术按属性（金剑光、木飞叶缠藤、水柱溅射、火球爆炸、土落石尘爆、雷电弧劈下），
    //   法宝按形状 ft（0 剑：三把飞剑，用 CSS；1 刀、2 锤、3 环、4 盾、5 鼎、6 印：写实图 img/fx_*.webp + 光尾 + 冲击），颜色跟属性；返回命中时刻（毫秒，未乘放慢倍数）
    btVfx(fxEl, w, k, el, ft, SL, tg) {
      const E = this.btFx(fxEl); if (!E) return 500;
      const C = { jin: [255, 210, 90], mu: [110, 230, 90], shui: [90, 180, 255], huo: [255, 120, 40], tu: [210, 160, 90], lei: [170, 140, 255] }[el] || [255, 200, 120];
      const W = E.W, H = E.H, S = H / 225, X0 = (w ? 0.76 : 0.24) * W, X1 = (w ? 0.24 : 0.76) * W, Y = 0.56 * H, d = w ? -1 : 1;
      const R = (a, b) => a + Math.random() * (b - a);
      const at = (ms, f) => setTimeout(f, ms * SL);
      const T = ms => ms * SL;
      const P = o => E.parts.push(Object.assign({ x: 0, y: 0, vx: 0, vy: 0, g: 0, drag: 1, age: 0, life: 600, sz: 4, grow: 1, col: C, a: 1, kind: "glow" }, o, { life: T(o.life || 600) })) && E.kick();
      const O = (dur, draw, o) => { E.objs.push(Object.assign({ t0: performance.now(), dur: T(dur), draw }, o || {})); E.kick(); };
      const FIRE = [[255, 250, 220], [255, 210, 90], [255, 120, 30], [190, 40, 10]];
      const spark = (x, y, n, col, sp, g) => { for (let i = 0; i < n; i++) { const a = R(0, 6.283), v = R(.3, 1) * sp * S; P({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - (g ? v * .4 : 0), g: g || 0, drag: .94, life: R(300, 650), sz: R(1, 2.2) * S, col: col || C, kind: "streak" }); } };
      const flash = (a, col) => O(260, (c, p) => { c.globalCompositeOperation = "lighter"; c.fillStyle = `rgba(${(col || C).join(",")},${a * (1 - p)})`; c.fillRect(0, 0, W, H); });
      const ring = (x, y, r1, col, flat) => O(520, (c, p) => { const r = r1 * S * (.2 + p); c.globalCompositeOperation = "lighter"; c.strokeStyle = `rgba(${(col || C).join(",")},${(1 - p) * .55})`; c.lineWidth = (3.5 * (1 - p) + .8) * S;
        c.shadowColor = `rgb(${(col || C).join(",")})`; c.shadowBlur = 12 * S; c.beginPath(); c.ellipse(x, y, r, r * (flat || 1), 0, 0, 6.283); c.stroke(); c.shadowBlur = 0; });
      const dust = (x, y, n, sp) => { for (let i = 0; i < n; i++) { const a = R(3.4, 6.0); P({ x: x + R(-10, 10) * S, y, vx: Math.cos(a) * R(.2, 1) * sp * S, vy: Math.sin(a) * R(.1, .5) * sp * S, drag: .93, life: R(600, 1100), sz: R(8, 16) * S, grow: 2.6, col: [150, 120, 90], a: .55, kind: "smoke" }); } };
      const debris = (x, y, n) => { for (let i = 0; i < n; i++) P({ x, y, vx: R(-3, 3) * S, vy: R(-5, -2) * S, g: .25 * S, life: R(500, 800), sz: R(2, 5) * S, col: [110, 90, 70], kind: "rock", rot: R(0, 6), vr: R(-.3, .3), a: 1 }); };
      const shake = ms => at(ms, () => { const st = fxEl.parentNode; st.classList.remove("vx-shake"); void st.offsetWidth; st.classList.add("vx-shake"); });
      // 沿路径飞的东西：每帧调 f(x, y, p)
      const fly = (dur, x0, y0, x1, y1, arc, f, ease) => O(dur, (c, p) => { const q = ease ? ease(p) : p, x = x0 + (x1 - x0) * q, y = y0 + (y1 - y0) * q - Math.sin(q * Math.PI) * arc * S; f(c, x, y, q); });
      if (k === 1) {
        if (el === "lei") {   // 雷：天色一暗，云里先闪几下，随后多道分叉电弧劈到目标身上，闪白 + 电火花
          O(900, (c, p) => { c.globalCompositeOperation = "source-over"; c.fillStyle = `rgba(8,6,25,${.45 * Math.sin(Math.min(1, p * 1.4) * Math.PI)})`; c.fillRect(0, 0, W, H); });
          for (let i = 0; i < 3; i++) at(80 + i * 70, () => { const x = X1 + R(-60, 60) * S; O(90, (c, p) => this.btBolt(c, x, 0, x + R(-40, 40) * S, R(.1, .25) * H, S, C, (1 - p) * .6, 0)); });
          const strike = (t, a, br) => at(t, () => { const sx = X1 + R(-30, 30) * S, seed = Math.random(); const ex = X1 + R(-4, 4) * S; O(300, (c, p) => this.btBolt(c, sx, -10, ex, Y - 10 * S, S * 1.4, C, (p < .3 ? 1 : p < .45 ? .35 : p < .6 ? 1 : (1 - p) * 2.5) * a, br, seed)); });
          strike(330, 1, 3); strike(400, .8, 2); strike(470, 1, 3); strike(560, .5, 1);
          at(330, () => { flash(.55, [230, 220, 255]); spark(X1, Y, 26, [220, 210, 255], 7, .1);
            O(420, (c, p) => { E.glow(c, X1, Y, 60 * S, C, .5 * (1 - p)); for (let i = 0; i < 3; i++) { const a = Math.random() * 6.283, r = R(14, 34) * S; this.btBolt(c, X1, Y, X1 + Math.cos(a) * r, Y + Math.sin(a) * r, S * .4, C, (1 - p) * .9, 0); } }); });
          shake(330); return 360;
        }
        if (el === "huo") {   // 火：大火球裹着螺旋火焰飞过去，撞上连环爆炸，火焰在目标身上继续燃烧
          fly(560, X0, Y - 8 * S, X1, Y, 34, (c, x, y, q) => { E.glow(c, x, y, 44 * S, [255, 120, 30], .75); E.glow(c, x, y, 26 * S, [255, 190, 80], .95); E.glow(c, x, y, 13 * S, [255, 250, 225], 1);
            for (let i = 0; i < 11; i++) P({ x: x + R(-8, 8) * S, y: y + R(-8, 8) * S, vx: -d * R(.6, 2.2) * S, vy: R(-1.4, .3) * S, drag: .96, life: R(280, 520), sz: R(9, 17) * S, grow: .3, pal: FIRE, blend: i % 3 ? "source-over" : "lighter", a: .85 });
            for (let i = 0; i < 2; i++) { const a = q * 30 + i * 3.14; P({ x: x + Math.cos(a) * 18 * S, y: y + Math.sin(a) * 18 * S, vx: -d * .8 * S, vy: -.3 * S, drag: .95, life: 380, sz: 6 * S, grow: .3, col: [255, 220, 120] }); }
            if (Math.random() < .5) P({ x, y, vx: -d * R(1, 3) * S, vy: R(-2, 1) * S, g: .05 * S, drag: .97, life: 500, sz: 1.6 * S, col: [255, 210, 120], kind: "streak" });
            if (Math.random() < .3) P({ x: x - d * 18 * S, y, vx: -d * .5 * S, vy: -R(.3, .8) * S, life: 650, sz: 6 * S, grow: 2.5, col: [95, 85, 80], a: .25, kind: "smoke" }); }, p => p * p * .4 + p * .6);
          const blast = (bx, by, n, sz, sp) => { for (let i = 0; i < n; i++) { const a = R(0, 6.283), v = R(.5, sp) * S; P({ x: bx, y: by, vx: Math.cos(a) * v, vy: Math.sin(a) * v - S, drag: .93, life: R(380, 760), sz: R(sz * .5, sz) * S, grow: .25, pal: FIRE, blend: i % 3 ? "source-over" : "lighter", a: .9 }); }
            E.glow && O(300, (c, p) => E.glow(c, bx, by, sz * 4 * S * (.5 + p), [255, 170, 60], .8 * (1 - p))); };
          at(560, () => { flash(.3, [255, 170, 80]); ring(X1, Y, 95, [255, 160, 60], .45); blast(X1, Y, 140, 28, 6.5); spark(X1, Y, 50, [255, 200, 90], 10, .12); });
          at(640, () => blast(X1 - d * 22 * S, Y - 18 * S, 50, 18, 4)); at(720, () => blast(X1 + d * 16 * S, Y + 10 * S, 50, 18, 4));
          O(700, (c, p) => { if (p < .8) for (let i = 0; i < 4; i++) P({ x: X1 + R(-28, 28) * S, y: Y + R(-10, 30) * S, vx: R(-.3, .3) * S, vy: -R(1, 2.4) * S, drag: .98, life: R(300, 500), sz: R(6, 12) * S, grow: .3, pal: FIRE, blend: "source-over", a: .8 }); }, { t0: performance.now() + T(600) });
          at(800, () => { for (let i = 0; i < 10; i++) P({ x: X1 + R(-25, 25) * S, y: Y - R(0, 25) * S, vx: R(-.6, .6) * S, vy: -R(.4, 1.1) * S, drag: .97, life: R(900, 1300), sz: R(9, 13) * S, grow: 3, col: [80, 70, 65], a: .3, kind: "smoke" }); });
          shake(560); shake(700); return 580;
        }
        if (el === "shui") {   // 水：两道粗水柱冲过去，撞上掀起水柱冲天、水珠四溅，水流在目标周围旋转
          const jy0 = Y - 8 * S, cy = Y - 60 * S;
          const jetOf = (ox, cyo) => t => { const u = 1 - t, x0 = X0 + d * 22 * S + ox, c2 = cy + cyo; return [u * u * x0 + 2 * u * t * ((x0 + X1) / 2) + t * t * X1, u * u * jy0 + 2 * u * t * c2 + t * t * Y]; };
          const drawJet = (jet, dl, wmul) => O(640, (c, p) => { const head = Math.min(1, p / .7), tail = Math.max(0, (p - .55) / .45), n = 30; if (head <= tail) return;
            const pts = []; for (let i = 0; i <= n; i++) pts.push(jet(tail + (head - tail) * i / n));
            const t0 = performance.now() / 50; c.globalCompositeOperation = "source-over"; c.lineCap = "round";
            for (const [lw, st] of [[22, "rgba(30,110,215,.3)"], [14, "rgba(70,155,245,.7)"], [7, "rgba(150,210,255,.85)"], [2.6, "rgba(240,250,255,.95)"]]) { c.strokeStyle = st; c.beginPath();
              pts.forEach(([x, y], i) => { const wob = Math.sin(i * 1.3 + t0) * 2 * S; i ? c.lineTo(x, y + wob) : c.moveTo(x, y + wob); }); c.lineWidth = lw * S * wmul; c.stroke(); }
            const [hx, hy] = pts[n]; for (let i = 0; i < 5; i++) P({ x: hx, y: hy, vx: R(-2, 2) * S, vy: R(-2, .5) * S, g: .12 * S, life: R(280, 460), sz: R(1, 2.2) * S, col: [190, 230, 255], kind: "streak2" }); }, { t0: performance.now() + T(dl) });
          drawJet(jetOf(0, 0), 0, 1); drawJet(jetOf(0, -34 * S), 90, .7);
          at(440, () => { flash(.2, [200, 230, 255]);
            for (let i = 0; i < 130; i++) { const a = R(3.4, 6.0), v = R(1.5, 8) * S; P({ x: X1 + R(-10, 10) * S, y: Y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, g: .22 * S, life: R(500, 900), sz: R(1, 2.6) * S, col: Math.random() < .5 ? [235, 248, 255] : [100, 175, 250], kind: i % 4 ? "streak2" : "drop" }); }
            for (let i = 0; i < 40; i++) P({ x: X1 + R(-12, 12) * S, y: Y + 20 * S, vx: R(-.8, .8) * S, vy: -R(5, 10) * S, g: .25 * S, life: R(500, 800), sz: R(2, 3.5) * S, col: Math.random() < .5 ? [240, 250, 255] : [120, 190, 255], kind: "streak2" });
            for (let i = 0; i < 18; i++) P({ x: X1 + R(-25, 25) * S, y: Y + R(-20, 20) * S, vx: R(-.8, .8) * S, vy: -R(.2, .8) * S, drag: .97, life: R(800, 1200), sz: R(14, 22) * S, grow: 2.4, col: [220, 240, 255], a: .4, kind: "smoke" }); });
          O(600, (c, p) => { for (let k2 = 0; k2 < 2; k2++) { const a = p * 14 + k2 * 3.14, r = (44 - p * 14) * S; for (let i = 0; i < 6; i++) { const b = a - i * .12; P({ x: X1 + Math.cos(b) * r, y: Y + 4 * S + Math.sin(b) * r * .35, life: 220, sz: (2.6 - i * .3) * S, col: i ? [120, 190, 255] : [240, 250, 255], kind: "drop" }); } } }, { t0: performance.now() + T(460) });
          shake(460); return 460;
        }
        if (el === "tu") {   // 土：几块巨石从天而降，砸地尘土飞扬、碎石四溅
          for (let i = 0; i < 4; i++) { const ox = R(-30, 30) * S, sz = R(14, 24) * S, t = i * 90, vr = R(-.15, .15);
            at(t, () => fly(460, X1 + ox + d * 40 * S, -30 * S, X1 + ox * .5, Y + R(-6, 10) * S, 0, (c, x, y, q) => { E.rock(c, x, y, sz, q * 6 * vr * 10, [128, 104, 80]);
              P({ x: x + R(-sz, sz) * .4, y: y - sz * .6, vx: R(-.2, .2) * S, vy: -.4 * S, life: 450, sz: sz * .45, grow: 2.2, col: [140, 120, 100], a: .28, kind: "smoke" }); }, p => p * p));
            at(t + 460, () => { dust(X1 + ox * .5, Y + 14 * S, 6, 4); debris(X1 + ox * .5, Y, 6); }); }
          at(460, () => flash(.1, [255, 220, 170]));
          shake(460); shake(730); return 480;
        }
        if (el === "mu") {   // 木：一大阵飞叶裹着绿光卷过去，目标脚下粗藤破土缠绕，最后炸成漫天碎叶
          for (let i = 0; i < 48; i++) { const t = i * 9, ph = R(0, 6.283), amp = R(10, 28), yo = R(-20, 20), sz = R(5, 9);
            at(t, () => fly(500, X0 + d * 20 * S, Y + yo * S, X1, Y + yo * .4 * S, R(0, 20), (c, x, y, q) => { const yy = y + Math.sin(q * 9 + ph) * amp * S * (1 - q * .6);
              E.leaf(c, x, yy, sz * S, q * 16 + ph, [70 + (i % 4) * 25, 185 + (i % 3) * 15, 60]); if (Math.random() < .35) P({ x, y: yy, life: 320, sz: 4 * S, col: [170, 255, 140] }); })); }
          O(500, (c, p) => E.glow(c, X0 + (X1 - X0) * p, Y, 40 * S, [110, 230, 90], .35));
          at(360, () => { for (let v = 0; v < 11; v++) { const bx = X1 + R(-44, 44) * S, h = R(60, 105) * S, sw = R(-1.2, 1.2), wd = R(4, 7.5) * S;
              O(820, (c, p) => E.vine(c, bx, Y + 32 * S, h, sw, wd, Math.min(1, p * 2.4), p > .78 ? (1 - p) * 4.5 : 1)); }
            dust(X1, Y + 30 * S, 8, 3); debris(X1, Y + 26 * S, 8); });
          O(700, (c, p) => { for (let i = 0; i < 3; i++) P({ x: X1 + R(-40, 40) * S, y: Y + 30 * S, vx: R(-.3, .3) * S, vy: -R(1, 2.2) * S, drag: .98, life: R(500, 800), sz: R(2.5, 4) * S, col: [150, 255, 120] }); }, { t0: performance.now() + T(380) });
          at(520, () => { flash(.15, [180, 255, 160]); for (let i = 0; i < 50; i++) { const a = R(0, 6.283), v = R(1, 5) * S; P({ x: X1, y: Y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, g: .04 * S, drag: .95, life: R(600, 1000), sz: R(4, 7) * S, col: [80 + (i % 3) * 30, 200, 70], kind: "leaf", rot: R(0, 6), vr: R(-.35, .35) }); }
            spark(X1, Y, 26, [190, 255, 150], 6); E.glow && O(400, (c, p) => E.glow(c, X1, Y, 70 * S * (.5 + p), [120, 240, 100], .6 * (1 - p))); });
          at(1000, () => { for (let i = 0; i < 40; i++) P({ x: X1 + R(-40, 40) * S, y: Y + R(-50, 30) * S, vx: R(-2, 2) * S, vy: R(-2.5, -.5) * S, g: .05 * S, drag: .96, life: R(600, 900), sz: R(3, 6) * S, col: [90 + (i % 3) * 30, 190, 60], kind: "leaf", rot: R(0, 6), vr: R(-.4, .4) }); });
          shake(520); return 520;
        }
        // 金：五道金色剑光接连斩过去，最后一道十字巨型剑光劈在目标身上，金属火星四射
        for (let i = 0; i < 5; i++) { const yo = (i - 2) * 13 * S, rot = (i - 2) * .2;
          at(i * 60, () => fly(360, X0 + d * 20 * S, Y + yo, X1, Y + yo * .3, 0, (c, x, y, q) => { E.crescent(c, x, y, 46 * S, d, rot, C, q < .1 ? q * 10 : 1); E.glow(c, x, y, 26 * S, [255, 210, 90], .35);
            for (let j = 0; j < 2; j++) P({ x: x - d * 6 * S, y: y + R(-20, 20) * S, vx: -d * R(1, 2.5) * S, life: 240, sz: 1.6 * S, col: [255, 240, 180], kind: "streak" }); }, p => p * p * .3 + p * .7));
          at(i * 60 + 360, () => { spark(X1, Y + yo * .3, 22, [255, 230, 150], 10, .15); O(260, (c, p) => { c.globalCompositeOperation = "lighter"; c.strokeStyle = `rgba(255,245,200,${1 - p})`; c.lineWidth = 3.5 * S * (1 - p); c.shadowColor = "#ffd36b"; c.shadowBlur = 16 * S;
            c.beginPath(); c.moveTo(X1 - 46 * S, Y + yo * .3 - (24 - i * 12) * S); c.lineTo(X1 + 46 * S, Y + yo * .3 + (24 - i * 12) * S); c.stroke(); c.shadowBlur = 0; }); }); }
        at(640, () => { flash(.35, [255, 235, 170]); spark(X1, Y, 60, [255, 235, 160], 13, .12);
          for (const r0 of [.75, -.75]) O(420, (c, p) => { c.globalCompositeOperation = "lighter"; const L2 = 95 * S * Math.min(1, p * 4), a = 1 - p * p; c.save(); c.translate(X1, Y); c.rotate(r0);
            c.shadowColor = "#ffcf5a"; c.shadowBlur = 24 * S; c.strokeStyle = `rgba(255,215,110,${a * .6})`; c.lineWidth = 12 * S * (1 - p * .6); c.beginPath(); c.moveTo(-L2, 0); c.lineTo(L2, 0); c.stroke();
            c.strokeStyle = `rgba(255,252,235,${a})`; c.lineWidth = 3.5 * S * (1 - p * .5); c.stroke(); c.restore(); });
          O(450, (c, p) => E.glow(c, X1, Y, 80 * S * (.5 + p), [255, 215, 110], .7 * (1 - p))); });
        shake(640); return 380;
      }
      // ---------- 法宝 ----------
      const img = n => E.img(n);
      const trail = (c, x, y) => { E.glow(c, x, y, 30 * S, C, .45); if (Math.random() < .9) P({ x: x + R(-6, 6) * S, y: y + R(-6, 6) * S, vx: -d * R(.3, 1) * S, vy: R(-.5, .5) * S, life: R(250, 450), sz: R(3, 6) * S, grow: .4 }); };
      const mixW = C.map(v => v + (255 - v) * .6 | 0);
      const slam = (x, y, big) => { flash(big ? .14 : .1, mixW); ring(x, y + 20 * S, big ? 95 : 70, C, .3); ring(x, y + 20 * S, big ? 60 : 45, [255, 255, 255], .3); dust(x, y + 22 * S, big ? 14 : 8, 5); debris(x, y + 10 * S, big ? 12 : 6); spark(x, y, 20, C, 7, .1); };
      if (ft === 0) { const mk = (cls, ms, css, html) => { const n = document.createElement("div"); n.className = "vx " + cls + " vx-" + el; n.style.cssText = `--x0:${w ? 76 : 24}%;--x1:${w ? 24 : 76}%;--d:${d};` + (css || ""); if (html) n.innerHTML = html; fxEl.appendChild(n); setTimeout(() => n.remove(), ms * SL); return n; };
        for (let i = 0; i < 3; i++) mk("vx-sword", 900, `animation-delay:${i * 80 * SL}ms;--y:${42 + i * 8}%`, `<img src="img/bt_sword.webp?v=${DATA.IMG_V || 1}" alt="">`);
        at(600, () => { spark(X1, Y, 22, [255, 240, 200], 8, .12); flash(.15, C); E.glow && O(300, (c, p) => E.glow(c, X1, Y, 50 * S * (.5 + p), C, 1 - p)); }); return 640; }   // 剑：三把飞剑（CSS 动画）
      if (ft === 1) {   // 刀：旋转飞斩过去，命中拉出一道大刀光
        const im = img("dao"), ln = 96 * S;
        fly(480, X0 + d * 10 * S, Y - 10 * S, X1, Y - 4 * S, 18, (c, x, y, q) => { trail(c, x, y); E.draw(c, im, x, y, ln, d * q * 4 * Math.PI * 2, 1, d < 0); });
        at(480, () => { spark(X1, Y, 24, [255, 240, 200], 9, .12); flash(.12, mixW);
          O(300, (c, p) => E.crescent(c, X1 + d * 30 * S, Y, 58 * S * (.8 + p * .3), d, -.5, C, 1 - p * p)); });
        return 500;
      }
      if (ft === 2) {   // 锤：巨锤在目标头顶现形，抡下砸地，冲击波 + 尘土碎石 + 震屏
        const im = img("chui"), ln = 100 * S, px = X1 + d * 18 * S;
        O(620, (c, p) => { const q = p < .45 ? 0 : Math.pow((p - .45) / .55, 2.2), a = d * (-1.4 + q * 1.4) * (p < .45 ? 1 : 1), y = Y - 40 * S - (1 - q) * 30 * S;
          E.glow(c, px, y, 50 * S, C, .35 * Math.min(1, p * 4)); E.draw(c, im, px, y, ln, a, Math.min(1, p * 4), false, .5, .95); });
        at(620, () => slam(X1, Y, true)); shake(620); return 630;
      }
      if (ft === 3) {   // 环：旋转着飞过去（立体翻转），套住目标收紧
        const im = img("huan"), ln = 50 * S;
        fly(560, X0 + d * 10 * S, Y - 8 * S, X1, Y - 4 * S, 30, (c, x, y, q) => { trail(c, x, y); E.draw(c, im, x, y, ln * (.7 + q * .5), q * 10, 1, false, .5, .5, Math.abs(Math.cos(q * 12)) * .7 + .3); });
        at(560, () => { spark(X1, Y, 18, C, 5); flash(.15, C);
          O(520, (c, p) => { const r = (60 - p * 30) * S; E.glow(c, X1, Y, r * 1.2, C, .4 * (1 - p)); E.draw(c, im, X1, Y + 6 * S, r * 2, 0, 1 - p * p, false, .5, .5, .28);
            c.globalCompositeOperation = "lighter"; c.strokeStyle = `rgba(${C.join(",")},${(1 - p) * .6})`; c.lineWidth = 1.6 * S; c.shadowColor = `rgb(${C.join(",")})`; c.shadowBlur = 12 * S; c.beginPath(); c.ellipse(X1, Y + 6 * S, r, r * .28, 0, 0, 6.283); c.stroke(); c.shadowBlur = 0; }); });
        return 580;
      }
      if (ft === 5 || ft === 6) {   // 鼎 / 印：从天而降压在目标身上，落地冲击；印另有方形印纹
        const im = img(ft === 5 ? "ding" : "yin"), ln = (ft === 5 ? 88 : 78) * S;
        O(640, (c, p) => { const q = p < .25 ? 0 : Math.pow((p - .25) / .75, 2.4), y = -60 * S + (Y - 6 * S + 60 * S) * q, sc = .75 + q * .35;
          E.glow(c, X1, y, ln * .8, C, .5 * Math.min(1, p * 3)); E.draw(c, im, X1, y, ln * sc, 0, Math.min(1, p * 4)); });
        at(640, () => { slam(X1, Y, true); O(500, (c, p) => { E.draw(c, im, X1, Y - 6 * S, ln * 1.1 * (1 + p * .08), 0, 1 - p); });
          if (ft === 6) O(700, (c, p) => { const r = (40 + p * 70) * S; c.save(); c.translate(X1, Y + 24 * S); c.scale(1, .32); c.rotate(.785 + p); c.globalCompositeOperation = "lighter";
            c.strokeStyle = `rgba(${C.join(",")},${1 - p})`; c.shadowColor = `rgb(${C.join(",")})`; c.shadowBlur = 16 * S; c.lineWidth = 4 * S; c.strokeRect(-r, -r, r * 2, r * 2); c.lineWidth = 2 * S; c.strokeRect(-r * .78, -r * .78, r * 1.56, r * 1.56); c.restore(); }); });
        shake(640); return 650;
      }
      // 盾（及其他）：一面光盾撞过去
      fly(480, X0 + d * 16 * S, Y, X1, Y, 0, (c, x, y) => { E.glow(c, x, y, 34 * S, C, .7); E.glow(c, x, y, 14 * S, [255, 255, 255], .7); trail(c, x, y); });
      at(480, () => slam(X1, Y, false)); return 500;
    },
    // 画布特效引擎：每个战斗画面一块 canvas，粒子 + 定时绘制对象，没东西时停帧
    // 神通释放动画（和法术分开）：先天色一暗、神通名大字浮现、脚下法阵，再按 config/yinshi.js 的 anim 播放各自的特效；返回命中时间（毫秒）
    // 本命法宝释放特效（用户定：比普通法宝更猛更华丽）：天色转暗 + 金色「本命·名字」大字和放射光芒 + 身后立起旋转法轮、脚下法阵、冲天光柱、灵光汇聚
    //   → 法宝本体连发三次（同普通法宝形状特效）→ 目标处天光贯落、三重冲击环、金光迸散、连震；返回命中时间（毫秒，未乘放慢倍数）
    btBmVfx(fxEl, w, el, ft, SL, tg, name) {
      const E = this.btFx(fxEl); if (!E) return this.btVfx(fxEl, w, 2, el, ft, SL, tg);
      const C = { jin: [255, 210, 90], mu: [110, 230, 90], shui: [90, 180, 255], huo: [255, 120, 40], tu: [210, 160, 90], lei: [170, 140, 255] }[el] || [255, 200, 120], G = [255, 215, 120], WH = [255, 250, 230];
      const W = E.W, H = E.H, S = H / 225, X0 = (w ? 0.76 : 0.24) * W, X1 = (w ? 0.24 : 0.76) * W, Y = 0.56 * H;
      const R = (a, b) => a + Math.random() * (b - a), at = (ms, f) => setTimeout(f, ms * SL), T = ms => ms * SL, rgba = (c, a) => `rgba(${c.join(",")},${Math.max(0, a)})`;
      const P = o => E.parts.push(Object.assign({ x: 0, y: 0, vx: 0, vy: 0, g: 0, drag: 1, age: 0, life: 600, sz: 4, grow: 1, col: C, a: 1, kind: "glow" }, o, { life: T(o.life || 600) })) && E.kick();
      const O = (dur, draw, o) => { E.objs.push(Object.assign({ t0: performance.now(), dur: T(dur), draw }, o || {})); E.kick(); };
      const later0 = (ms, dur, draw) => O(dur, draw, { t0: performance.now() + T(ms) });
      const spark = (x, y, n, col, sp) => { for (let i = 0; i < n; i++) { const a = R(0, 6.283), v = R(.3, 1) * sp * S; P({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, drag: .94, life: R(400, 900), sz: R(1.2, 3) * S, col: col || C, kind: "streak" }); } };
      const flash = (a, col, dur) => O(dur || 300, (c, p) => { c.globalCompositeOperation = "lighter"; c.fillStyle = rgba(col || C, a * (1 - p)); c.fillRect(0, 0, W, H); });
      const ring = (x, y, r1, col, flat, dur, lw) => O(dur || 620, (c, p) => { const r = r1 * S * (.15 + p); c.globalCompositeOperation = "lighter"; c.strokeStyle = rgba(col || C, (1 - p) * .8); c.lineWidth = ((lw || 5) * (1 - p) + 1) * S;
        c.shadowColor = rgba(col || C, 1); c.shadowBlur = 16 * S; c.beginPath(); c.ellipse(x, y, r, r * (flat || 1), 0, 0, 6.283); c.stroke(); c.shadowBlur = 0; });
      const rays = (c, x, y, n, len, col, a, rot) => { c.save(); c.globalCompositeOperation = "lighter"; c.translate(x, y); c.rotate(rot || 0);
        for (let i = 0; i < n; i++) { c.rotate(6.283 / n); const g = c.createLinearGradient(0, 0, len, 0); g.addColorStop(0, rgba(col, a)); g.addColorStop(1, rgba(col, 0)); c.fillStyle = g; c.beginPath(); c.moveTo(0, 0); c.lineTo(len, -len * .06); c.lineTo(len, len * .06); c.closePath(); c.fill(); } c.restore(); };
      const shake = ms => at(ms, () => { const st = fxEl.parentNode; st.classList.remove("vx-shake"); void st.offsetWidth; st.classList.add("vx-shake"); });
      const PRE = 1000, HMAX = 660;
      // ① 天色转暗（带一点金色）
      O(PRE + HMAX + 1300, (c, p) => { const a = Math.sin(Math.min(1, p * 1.15) * Math.PI); c.globalCompositeOperation = "source-over"; c.fillStyle = `rgba(10,6,2,${.62 * a})`; c.fillRect(0, 0, W, H);
        c.globalCompositeOperation = "lighter"; const g = c.createRadialGradient(X0, Y, 0, X0, Y, W * .6); g.addColorStop(0, rgba(G, .18 * a)); g.addColorStop(1, rgba(G, 0)); c.fillStyle = g; c.fillRect(0, 0, W, H); });
      // ② 「本命·名字」金字 + 背后放射光芒
      O(PRE + 500, (c, p) => { const a = p < .15 ? p / .15 : p > .8 ? (1 - p) / .2 : 1, sc = 1.4 - .4 * Math.min(1, p / .15), fs = Math.round(34 * S * sc), tx = name || "本命法宝";
        rays(c, W / 2, H * .28, 16, 120 * S, G, .35 * a, p * 1.5);
        c.save(); c.globalCompositeOperation = "source-over"; c.textAlign = "center"; c.textBaseline = "middle"; c.font = `bold ${fs}px "STKaiti","KaiTi","Kaiti SC",serif`;
        const g = c.createLinearGradient(0, H * .28 - fs / 2, 0, H * .28 + fs / 2); g.addColorStop(0, rgba([255, 252, 230], a)); g.addColorStop(.5, rgba([255, 214, 100], a)); g.addColorStop(1, rgba([220, 140, 30], a));
        c.shadowColor = rgba(C, 1); c.shadowBlur = 24 * S; c.fillStyle = g; c.fillText(tx, W / 2, H * .28); c.shadowBlur = 0; c.lineWidth = 1.4 * S; c.strokeStyle = rgba([120, 60, 0], a * .8); c.strokeText(tx, W / 2, H * .28); c.restore(); });
      // ③ 身后立起的旋转法轮（双环 + 十二道符纹 + 内六芒）
      O(PRE + 700, (c, p) => { const a = Math.min(1, p * 4) * (p > .8 ? (1 - p) / .2 : 1), r = 58 * S * (.6 + .4 * Math.min(1, p * 3)); c.save(); c.globalCompositeOperation = "lighter"; c.translate(X0, Y - 18 * S);
        c.shadowColor = rgba(G, 1); c.shadowBlur = 14 * S; c.strokeStyle = rgba(G, a * .9); c.lineWidth = 2.2 * S;
        c.save(); c.rotate(p * 5); c.beginPath(); c.arc(0, 0, r, 0, 6.283); c.stroke(); c.beginPath(); c.arc(0, 0, r * .86, 0, 6.283); c.stroke();
        for (let i = 0; i < 12; i++) { c.rotate(6.283 / 12); c.beginPath(); c.moveTo(r * .86, 0); c.lineTo(r, 0); c.stroke(); c.fillStyle = rgba(C, a); c.fillRect(r * .91 - 1.5 * S, -1.5 * S, 3 * S, 3 * S); } c.restore();
        c.save(); c.rotate(-p * 7); c.strokeStyle = rgba(C, a * .85); c.lineWidth = 1.6 * S;
        for (let k = 0; k < 2; k++) { c.beginPath(); for (let i = 0; i <= 3; i++) { const q = i * 2.094 + k * 1.047; i ? c.lineTo(Math.cos(q) * r * .7, Math.sin(q) * r * .7) : c.moveTo(Math.cos(q) * r * .7, Math.sin(q) * r * .7); } c.stroke(); }
        c.beginPath(); c.arc(0, 0, r * .3, 0, 6.283); c.stroke(); c.restore(); c.shadowBlur = 0; c.restore(); E.glow(c, X0, Y - 18 * S, r * 1.2, G, a * .25); });
      // ④ 脚下法阵 + 冲天光柱
      O(PRE + 500, (c, p) => { const a = Math.sin(Math.min(1, p) * Math.PI), r = 46 * S, y = Y + 26 * S; c.save(); c.globalCompositeOperation = "lighter"; c.translate(X0, y); c.scale(1, .3); c.rotate(-p * 5);
        c.strokeStyle = rgba(G, a); c.lineWidth = 2.4 * S; c.beginPath(); c.arc(0, 0, r, 0, 6.283); c.stroke(); c.beginPath(); c.arc(0, 0, r * .66, 0, 6.283); c.stroke();
        for (let i = 0; i < 8; i++) { const q = i * .785; c.beginPath(); c.moveTo(0, 0); c.lineTo(Math.cos(q) * r, Math.sin(q) * r); c.stroke(); } c.restore();
        const pw = 26 * S * (.6 + .4 * Math.sin(p * 20)), g = c.createLinearGradient(X0 - pw, 0, X0 + pw, 0); g.addColorStop(0, rgba(G, 0)); g.addColorStop(.5, rgba(WH, a * .55)); g.addColorStop(1, rgba(G, 0));
        c.globalCompositeOperation = "lighter"; c.fillStyle = g; c.fillRect(X0 - pw, 0, pw * 2, y); });
      // ⑤ 四面八方的灵光向本体汇聚
      for (let i = 0; i < 36; i++) at(R(0, PRE - 250), () => { const a = R(0, 6.283), d0 = R(80, 130) * S, x = X0 + Math.cos(a) * d0, y = Y - 18 * S + Math.sin(a) * d0 * .7, life = R(380, 520);
        P({ x, y, vx: (X0 - x) / (T(life) / 16.7), vy: (Y - 18 * S - y) / (T(life) / 16.7), life, sz: R(1.6, 3.2) * S, col: i % 3 ? G : C }); });
      at(PRE - 120, () => { flash(.35, G, 260); ring(X0, Y - 18 * S, 70, G, 1, 420, 4); spark(X0, Y - 18 * S, 30, WH, 6); });
      // ⑥ 各形状专属的中段（用户定：每种本命法宝效果不一样）；返回命中时刻（相对 PRE）
      const blade = (c, x, y, ang, len, col, a) => { c.save(); c.translate(x, y); c.rotate(ang); c.globalCompositeOperation = "lighter"; const g = c.createLinearGradient(-len, 0, len * .3, 0); g.addColorStop(0, rgba(col, 0)); g.addColorStop(1, rgba(col, a));
        c.fillStyle = g; c.beginPath(); c.moveTo(len * .3, 0); c.lineTo(-len, -2.4 * S); c.lineTo(-len, 2.4 * S); c.closePath(); c.fill(); c.fillStyle = rgba(WH, a); c.fillRect(-len * .2, -.9 * S, len * .5, 1.8 * S); c.restore(); };
      const fly = (ms, dur, x0, y0, x1, y1, f) => later0(ms, dur, (c, p) => f(c, x0 + (x1 - x0) * p, y0 + (y1 - y0) * p, p));
      const bolt = (ms, x0, y0, x1, y1, col) => later0(ms, 260, (c, p) => this.btBolt(c, x0, y0, x1, y1, S * 1.2, col || C, p < .5 ? 1 : (1 - p) * 2, 2));
      const MID = {
        0: () => {   // 剑：万剑归一 —— 本体飞出后，目标四周显出两圈共 28 把金剑，分两波收拢刺入
          at(PRE, () => this.btVfx(fxEl, w, 2, el, ft, SL, tg));
          const sw = []; for (let i = 0; i < 28; i++) { const a = i / 28 * 6.283, r = (i % 2 ? 105 : 80) * S; sw.push([X1 + Math.cos(a) * r, Y + Math.sin(a) * r * .55, a]); }
          later0(PRE + 300, 420, (c, p) => sw.forEach(([x, y, a]) => blade(c, x, y, a + Math.PI, 28 * S, G, p)));
          sw.forEach(([x, y, a], i) => fly(PRE + 720 + (i % 2) * 140 + i * 6, 180, x, y, X1, Y, (c, xx, yy) => blade(c, xx, yy, a + Math.PI, 28 * S, i % 2 ? C : G, 1)));
          for (let k = 0; k < 2; k++) at(PRE + 900 + k * 140, () => { spark(X1, Y, 24, WH, 7); ring(X1, Y, 50, G, .45, 360, 3); });
          return 1060; },
        1: () => {   // 刀：天刀三斩 —— 三道巨型弧形刀光交叉斩落，最后一道横贯全屏
          at(PRE, () => this.btVfx(fxEl, w, 2, el, ft, SL, tg));
          const arc = (ms, rot, r, wide) => later0(ms, 340, (c, p) => { c.save(); c.globalCompositeOperation = "lighter"; c.translate(X1, Y); c.rotate(rot); const a0 = -1.4, a1 = a0 + 2.8 * Math.min(1, p * 1.7);
            for (let k = 0; k < 3; k++) { c.strokeStyle = rgba(k ? (k === 1 ? G : C) : WH, (1 - p) * (k ? .6 : 1)); c.lineWidth = (k ? (wide ? 22 : 16) - k * 5 : 5) * S; c.shadowColor = rgba(G, 1); c.shadowBlur = 18 * S; c.beginPath(); c.arc(0, 0, r * S, a0, a1); c.stroke(); } c.restore(); });
          arc(PRE + 500, -.6, 85); arc(PRE + 680, .6, 85); arc(PRE + 880, Math.PI / 2, 150, true);
          [500, 680, 880].forEach((ms, i) => at(PRE + ms + 120, () => { spark(X1, Y, i === 2 ? 50 : 26, i === 2 ? WH : G, i === 2 ? 10 : 7); flash(i === 2 ? .3 : .15, G, 200); }));
          return 1000; },
        2: () => {   // 锤：天崩 —— 巨锤落地后大地龟裂，裂缝里喷出金光，碎石翻飞，连砸三下
          for (let i = 0; i < 3; i++) at(PRE + i * 260, () => this.btVfx(fxEl, w, 2, el, ft, SL, tg));
          const cracks = []; for (let i = 0; i < 9; i++) { const a = R(-.2, 3.34), pts = [[X1, Y + 26 * S]]; let x = X1, y = Y + 26 * S; for (let k = 0; k < 5; k++) { x += Math.cos(a + R(-.4, .4)) * 16 * S; y += Math.abs(Math.sin(a)) * 3 * S; pts.push([x, y]); } cracks.push(pts); }
          later0(PRE + 640, 1100, (c, p) => { const a = p < .2 ? p / .2 : 1 - (p - .2) / .8, n = Math.min(1, p * 3); c.globalCompositeOperation = "lighter"; c.lineCap = "round";
            cracks.forEach(pts => { const m = Math.max(1, Math.round(pts.length * n)); for (let k = 0; k < 2; k++) { c.strokeStyle = rgba(k ? G : WH, a * (k ? .7 : 1)); c.lineWidth = (k ? 5 : 1.6) * S; c.beginPath(); pts.slice(0, m).forEach(([x, y], i) => i ? c.lineTo(x, y) : c.moveTo(x, y)); c.stroke(); } }); });
          at(PRE + 700, () => { for (let i = 0; i < 30; i++) P({ x: X1 + R(-40, 40) * S, y: Y + 20 * S, vx: R(-3, 3) * S, vy: R(-6, -2) * S, g: .25 * S, life: R(600, 1000), sz: R(2, 5) * S, col: [120, 95, 70], kind: "rock", rot: R(0, 6), vr: R(-.3, .3), a: 1 }); });
          shake(PRE + 640); shake(PRE + 900); return 1160; },
        3: () => {   // 环：九天锁 —— 三道金环层层套住目标、旋转收紧，环间电光游走
          at(PRE, () => this.btVfx(fxEl, w, 2, el, ft, SL, tg));
          later0(PRE + 520, 760, (c, p) => { c.save(); c.globalCompositeOperation = "lighter"; c.translate(X1, Y);
            for (let k = 0; k < 3; k++) { const r = (90 - k * 18) * S * (1 - .55 * Math.min(1, p * 1.3)), tilt = [.35, .6, .9][k]; c.save(); c.rotate(p * (k % 2 ? -6 : 6)); c.scale(1, tilt);
              c.strokeStyle = rgba(k === 1 ? C : G, .95); c.lineWidth = 4 * S; c.shadowColor = rgba(G, 1); c.shadowBlur = 16 * S; c.beginPath(); c.arc(0, 0, r, 0, 6.283); c.stroke();
              for (let i = 0; i < 6; i++) { const q = i * 1.047; c.fillStyle = rgba(WH, 1); c.fillRect(Math.cos(q) * r - 2 * S, Math.sin(q) * r - 2 * S, 4 * S, 4 * S); } c.restore(); } c.restore(); });
          for (let i = 0; i < 8; i++) { const a = R(0, 6.283), b2 = a + R(1, 2.5); bolt(PRE + 560 + i * 80, X1 + Math.cos(a) * 50 * S, Y + Math.sin(a) * 30 * S, X1 + Math.cos(b2) * 40 * S, Y + Math.sin(b2) * 26 * S, i % 2 ? C : WH); }
          return 1240; },
        5: () => {   // 鼎：炼天鼎 —— 巨鼎镇下，目标脚下升起旋转火焰漩涡，火柱冲天
          at(PRE, () => this.btVfx(fxEl, w, 2, el, ft, SL, tg));
          later0(PRE + 600, 900, (c, p) => { const a = Math.sin(Math.min(1, p) * Math.PI); c.save(); c.globalCompositeOperation = "lighter";
            for (let i = 0; i < 26; i++) { const q = i / 26 * 6.283 + p * 9, h = (i / 26) * 110 * S * Math.min(1, p * 2), r = (50 - i * 1.3) * S; E.glow(c, X1 + Math.cos(q) * r, Y + 20 * S - h, 14 * S, i % 3 ? [255, 140, 40] : G, a * .8); } c.restore();
            E.glow(c, X1, Y, 70 * S, [255, 120, 30], a * .5); });
          for (let i = 0; i < 40; i++) at(PRE + 620 + R(0, 700), () => P({ x: X1 + R(-30, 30) * S, y: Y + 20 * S, vx: R(-.4, .4) * S, vy: -R(1.5, 3.5) * S, life: R(500, 800), sz: R(4, 9) * S, grow: .3, col: [[255, 250, 220], [255, 190, 70], [255, 110, 30]][i % 3] }));
          shake(PRE + 640); return 1300; },
        6: () => {   // 印：镇天印 —— 天上压下一方巨大的金色方印（印纹旋转），盖下后方形冲击波层层扩开
          at(PRE, () => this.btVfx(fxEl, w, 2, el, ft, SL, tg));
          later0(PRE + 300, 600, (c, p) => { const q = p * p, y = -40 * S + (Y - 10 * S + 40 * S) * q, sz = 70 * S * (1.6 - .6 * q); c.save(); c.globalCompositeOperation = "lighter"; c.translate(X1, y); c.rotate(.2 * (1 - q));
            c.shadowColor = rgba(G, 1); c.shadowBlur = 22 * S; c.strokeStyle = rgba(G, 1); c.lineWidth = 4 * S; c.strokeRect(-sz / 2, -sz / 2, sz, sz); c.strokeStyle = rgba(C, .9); c.lineWidth = 2 * S; c.strokeRect(-sz * .38, -sz * .38, sz * .76, sz * .76);
            c.fillStyle = rgba(G, .18); c.fillRect(-sz / 2, -sz / 2, sz, sz); c.font = `bold ${Math.round(sz * .42)}px "STKaiti","KaiTi",serif`; c.textAlign = "center"; c.textBaseline = "middle"; c.fillStyle = rgba(WH, .95); c.fillText("镇", 0, 0); c.restore(); });
          for (let k = 0; k < 3; k++) later0(PRE + 900 + k * 120, 600, (c, p) => { const r = (40 + p * 120) * S; c.save(); c.globalCompositeOperation = "lighter"; c.translate(X1, Y + 22 * S); c.scale(1, .32); c.rotate(.785);
            c.strokeStyle = rgba(k === 1 ? C : G, (1 - p) * .9); c.lineWidth = (6 * (1 - p) + 1) * S; c.strokeRect(-r, -r, r * 2, r * 2); c.restore(); });
          shake(PRE + 900); return 940; },
      };
      const mid = (MID[ft] || MID[0])();
      const t = PRE + mid;
      later0(t - 180, 520, (c, p) => { const a = p < .35 ? p / .35 : (1 - p) / .65, pw = 34 * S * (1 + p), g = c.createLinearGradient(X1 - pw, 0, X1 + pw, 0);
        g.addColorStop(0, rgba(G, 0)); g.addColorStop(.5, rgba(WH, a * .9)); g.addColorStop(1, rgba(G, 0)); c.globalCompositeOperation = "lighter"; c.fillStyle = g; c.fillRect(X1 - pw, 0, pw * 2, Y + 30 * S); });
      at(t, () => { flash(.75, WH, 220); setTimeout(() => flash(.45, C, 420), T(120));
        [[110, G, .45, 0], [80, C, .45, 90], [150, WH, .4, 180]].forEach(([r, col, fl, dl]) => setTimeout(() => ring(X1, Y, r, col, fl, 700, 6), T(dl)));
        O(700, (c, p) => { rays(c, X1, Y, 20, 150 * S * (.5 + p), G, .6 * (1 - p), p); E.glow(c, X1, Y, 110 * S * (.4 + p), C, .9 * (1 - p)); E.glow(c, X1, Y, 40 * S, WH, 1 - p); });
        spark(X1, Y, 70, WH, 11); spark(X1, Y, 50, G, 9); spark(X1, Y, 40, C, 7);
        for (let i = 0; i < 24; i++) P({ x: X1 + R(-20, 20) * S, y: Y, vx: R(-1.5, 1.5) * S, vy: -R(1, 3) * S, g: .02 * S, life: R(700, 1200), sz: R(1.5, 3) * S, col: G }); });
      shake(t); shake(t + 200); shake(t + 420);
      return t;
    },
    btStVfx(fxEl, w, id, el, SL, name) {
      const E = this.btFx(fxEl); if (!E) return 500;
      const D = this.stDef ? this.stDef(id) || {} : {}, A = D.anim || "rain";
      const C = D.animCol || { jin: [255, 210, 90], mu: [110, 230, 90], shui: [90, 180, 255], huo: [255, 120, 40], tu: [210, 160, 90], lei: [170, 140, 255] }[el] || [255, 200, 120];
      const W = E.W, H = E.H, S = H / 225, X0 = (w ? 0.76 : 0.24) * W, X1 = (w ? 0.24 : 0.76) * W, Y = 0.56 * H, d = w ? -1 : 1;
      const R = (a, b) => a + Math.random() * (b - a), at = (ms, f) => setTimeout(f, ms * SL), T = ms => ms * SL;
      const P = o => E.parts.push(Object.assign({ x: 0, y: 0, vx: 0, vy: 0, g: 0, drag: 1, age: 0, life: 600, sz: 4, grow: 1, col: C, a: 1, kind: "glow" }, o, { life: T(o.life || 600) })) && E.kick();
      const O = (dur, draw, o) => { E.objs.push(Object.assign({ t0: performance.now(), dur: T(dur), draw }, o || {})); E.kick(); };
      const rgba = (c, a) => `rgba(${c.join(",")},${a})`;
      const spark = (x, y, n, col, sp) => { for (let i = 0; i < n; i++) { const a = R(0, 6.283), v = R(.3, 1) * sp * S; P({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, drag: .94, life: R(300, 700), sz: R(1.2, 2.6) * S, col: col || C }); } };
      const flash = (a, col) => O(280, c => {}, { draw: (c, p) => { c.globalCompositeOperation = "lighter"; c.fillStyle = rgba(col || C, a * (1 - p)); c.fillRect(0, 0, W, H); } });
      const ring = (x, y, r1, col, flat, dur) => O(dur || 560, (c, p) => { const r = r1 * S * (.2 + p); c.globalCompositeOperation = "lighter"; c.strokeStyle = rgba(col || C, (1 - p) * .6); c.lineWidth = (4 * (1 - p) + 1) * S; c.beginPath(); c.ellipse(x, y, r, r * (flat || 1), 0, 0, 6.283); c.stroke(); });
      const shake = ms => at(ms, () => { const st = fxEl.parentNode; st.classList.remove("vx-shake"); void st.offsetWidth; st.classList.add("vx-shake"); });
      const boom = (x, y, big) => { flash(big ? .5 : .3); spark(x, y, big ? 40 : 24, [255, 250, 230], big ? 9 : 6); spark(x, y, big ? 30 : 16, C, big ? 7 : 5); ring(x, y, big ? 90 : 60, C, .45); O(420, (c, p) => E.glow(c, x, y, (big ? 80 : 55) * S * (.5 + p), C, .8 * (1 - p))); };
      // ① 起手：天色一暗 + 神通名大字 + 脚下法阵（所有神通共用，跟法术区分开）
      const PRE = 620;
      O(PRE + 900, (c, p) => { c.globalCompositeOperation = "source-over"; c.fillStyle = `rgba(5,4,18,${.55 * Math.sin(Math.min(1, p * 1.25) * Math.PI)})`; c.fillRect(0, 0, W, H); });
      O(PRE + 300, (c, p) => { const a = p < .2 ? p / .2 : p > .75 ? (1 - p) / .25 : 1, sc = 1.25 - .25 * Math.min(1, p / .2), fs = Math.round(30 * S * sc);
        c.globalCompositeOperation = "source-over"; c.save(); c.textAlign = "center"; c.textBaseline = "middle"; c.font = `bold ${fs}px "STKaiti","KaiTi","Kaiti SC",serif`;
        c.shadowColor = rgba(C, 1); c.shadowBlur = 18 * S; c.fillStyle = rgba([255, 248, 225], a); c.fillText(name || "神通", W / 2, H * .3);
        c.shadowBlur = 0; c.lineWidth = 1.2 * S; c.strokeStyle = rgba(C, a * .9); c.strokeText(name || "神通", W / 2, H * .3); c.restore(); });
      O(PRE + 200, (c, p) => { const a = Math.sin(Math.min(1, p) * Math.PI), r = 34 * S, y = Y + 26 * S; c.globalCompositeOperation = "lighter"; c.save(); c.translate(X0, y); c.scale(1, .32); c.rotate(p * 4);
        c.strokeStyle = rgba(C, a * .9); c.lineWidth = 2 * S; c.beginPath(); c.arc(0, 0, r, 0, 6.283); c.stroke(); c.beginPath(); c.arc(0, 0, r * .72, 0, 6.283); c.stroke();
        for (let i = 0; i < 8; i++) { const q = i * .785; c.beginPath(); c.moveTo(Math.cos(q) * r * .72, Math.sin(q) * r * .72); c.lineTo(Math.cos(q) * r, Math.sin(q) * r); c.stroke(); } c.restore(); E.glow(c, X0, Y, 46 * S, C, a * .35); });
      for (let i = 0; i < 14; i++) at(R(0, PRE - 100), () => P({ x: X0 + R(-30, 30) * S, y: Y + 26 * S, vy: -R(.6, 1.4) * S, life: R(500, 800), sz: R(1.5, 3) * S }));
      const t = PRE;   // 以下为各自特效，从 t 开始
      const bolt = (x0, y0, x1, y1, col, dur, wd) => O(dur || 280, (c, p) => this.btBolt(c, x0, y0, x1, y1, S * (wd || 1.3), col || C, p < .5 ? 1 : (1 - p) * 2, 2));
      const fly = (dur, x0, y0, x1, y1, arc, f) => O(dur, (c, p) => { const x = x0 + (x1 - x0) * p, y = y0 + (y1 - y0) * p - Math.sin(p * Math.PI) * arc * S; f(c, x, y, p); });
      const blade = (c, x, y, ang, len, col, a) => { c.save(); c.translate(x, y); c.rotate(ang); c.globalCompositeOperation = "lighter"; const g = c.createLinearGradient(-len, 0, len * .3, 0); g.addColorStop(0, rgba(col, 0)); g.addColorStop(1, rgba(col, a));
        c.fillStyle = g; c.beginPath(); c.moveTo(len * .3, 0); c.lineTo(-len, -2 * S); c.lineTo(-len, 2 * S); c.closePath(); c.fill(); c.fillStyle = rgba([255, 255, 240], a); c.fillRect(-len * .2, -.8 * S, len * .5, 1.6 * S); c.restore(); };
      const K = {
        rain: () => {   // 天降：雷 / 流星 / 剑，从天上连续砸向目标
          const st = D.animShape || "bolt", n = D.animN || 7;
          for (let i = 0; i < n; i++) at(t + i * 70, () => { const x = X1 + R(-40, 40) * S, y = Y + R(-10, 10) * S;
            if (st === "bolt") { bolt(x + R(-30, 30) * S, -10, x, y); spark(x, y, 10, C, 5); }
            else fly(260, x - d * 80 * S, -20, x, y, 0, (c, xx, yy, p) => { if (st === "star") { E.glow(c, xx, yy, 18 * S, C, .9); E.glow(c, xx, yy, 7 * S, [255, 255, 240], 1); } else blade(c, xx, yy, Math.atan2(y + 20, x - (x - d * 80 * S)), 26 * S, C, 1); if (p > .95) spark(x, y, 6, C, 4); }); });
          at(t + n * 70 + 120, () => boom(X1, Y, true)); shake(t + n * 70 + 120); return t + n * 70 + 140; },
        swords: () => {   // 万剑：一圈飞剑在目标四周显形，同时收拢刺入
          const n = D.animN || 16, sw = [];
          for (let i = 0; i < n; i++) { const a = i / n * 6.283, r = R(70, 95) * S; sw.push([X1 + Math.cos(a) * r, Y + Math.sin(a) * r * .6, a]); }
          O(360, (c, p) => sw.forEach(([x, y, a]) => blade(c, x, y, a + Math.PI, 24 * S, C, p)), { t0: performance.now() + T(t) });
          sw.forEach(([x, y, a], i) => at(t + 360 + i * 12, () => fly(200, x, y, X1, Y, 0, (c, xx, yy) => blade(c, xx, yy, a + Math.PI, 24 * S, C, 1))));
          at(t + 600, () => boom(X1, Y, true)); shake(t + 600); return t + 600; },
        slash: () => {   // 剑意：一道巨大弧形剑光横斩
          at(t + 120, () => O(320, (c, p) => { c.save(); c.globalCompositeOperation = "lighter"; c.translate(X1, Y); c.rotate(-.5 * d); const r = 80 * S, a0 = -1.3, a1 = a0 + 2.6 * Math.min(1, p * 1.6);
            for (let k = 0; k < 3; k++) { c.strokeStyle = rgba(k ? C : [255, 255, 240], (1 - p) * (k ? .5 : 1)); c.lineWidth = (k ? 14 - k * 4 : 4) * S; c.beginPath(); c.arc(0, 0, r, a0, a1); c.stroke(); } c.restore(); }));
          at(t + 260, () => { boom(X1, Y, true); for (let i = 0; i < 20; i++) P({ x: X1 + R(-60, 60) * S, y: Y + R(-30, 30) * S, vx: d * R(2, 6) * S, vy: R(-1, 1) * S, drag: .9, life: 400, sz: 2 * S, col: [255, 255, 240] }); }); shake(t + 260); return t + 280; },
        sigil: () => {   // 法印：目标头顶一个旋转的八卦 / 太极大阵压下来
          O(560, (c, p) => { const y = Y - 70 * S + 70 * S * Math.pow(p, 3), r = 46 * S * (1 + .3 * (1 - p)); c.save(); c.globalCompositeOperation = "lighter"; c.translate(X1, y); c.scale(1, .45 + .55 * (1 - p)); c.rotate(p * 6);
            c.strokeStyle = rgba(C, .95); c.lineWidth = 2.4 * S; c.beginPath(); c.arc(0, 0, r, 0, 6.283); c.stroke(); c.beginPath(); c.arc(0, 0, r * .55, 0, 6.283); c.stroke();
            for (let i = 0; i < 8; i++) { c.save(); c.rotate(i * .785); for (let k = 0; k < 3; k++) c.fillRect(-7 * S, -r * .93 + k * 4 * S, (k === 1 && i % 2 ? 6 : 14) * S, 2 * S); c.restore(); }
            c.fillStyle = rgba(C, .25); c.beginPath(); c.arc(0, 0, r * .55, 0, 6.283); c.fill(); c.restore(); E.glow(c, X1, y, 40 * S, C, .4); }, { t0: performance.now() + T(t) });
          at(t + 560, () => boom(X1, Y, true)); shake(t + 560); return t + 570; },
        chain: () => {   // 锁链：几条锁链从地下窜出缠住目标
          const n = D.animN || 5;
          for (let i = 0; i < n; i++) at(t + i * 60, () => { const sx = X1 + R(-90, 90) * S, sy = H, ex = X1 + R(-12, 12) * S, ey = Y + R(-20, 10) * S;
            O(620, (c, p) => { const q = Math.min(1, p * 2.2), x = sx + (ex - sx) * q, y = sy + (ey - sy) * q; c.save(); c.globalCompositeOperation = "lighter"; c.strokeStyle = rgba(C, (1 - Math.max(0, p - .7) / .3) * .95); c.lineWidth = 2.5 * S;
              const L = Math.hypot(x - sx, y - sy), m = Math.max(1, Math.floor(L / (8 * S))); for (let k = 0; k < m; k++) { const u = k / m, cx = sx + (x - sx) * u, cy = sy + (y - sy) * u; c.beginPath(); c.ellipse(cx, cy, 4 * S, 2.4 * S, Math.atan2(y - sy, x - sx) + (k % 2 ? 1.57 : 0), 0, 6.283); c.stroke(); } c.restore(); }); });
          at(t + n * 60 + 300, () => { boom(X1, Y, false); ring(X1, Y, 40, C, .5); }); shake(t + n * 60 + 300); return t + n * 60 + 310; },
        bird: () => {   // 神鸟：火鸟展翅从身后飞出扑向目标
          fly(520, X0 - d * 20 * S, Y - 40 * S, X1, Y, 40, (c, x, y, p) => { const fl = Math.sin(p * 30) * 10 * S; c.save(); c.globalCompositeOperation = "lighter"; c.translate(x, y); c.scale(d, 1);
            c.fillStyle = rgba(C, .85); c.beginPath(); c.moveTo(14 * S, 0); c.quadraticCurveTo(-4 * S, -26 * S - fl, -30 * S, -22 * S - fl); c.quadraticCurveTo(-10 * S, -6 * S, -24 * S, 0); c.quadraticCurveTo(-10 * S, 6 * S, -30 * S, 22 * S + fl); c.quadraticCurveTo(-4 * S, 26 * S + fl, 14 * S, 0); c.fill(); c.restore();
            E.glow(c, x, y, 30 * S, C, .7); E.glow(c, x, y, 10 * S, [255, 250, 220], 1); P({ x, y, vx: -d * R(.5, 1.5) * S, vy: R(-.5, .5) * S, life: 500, sz: R(3, 6) * S, grow: 1.8 }); }, { t0: performance.now() + T(t) });
          at(t + 520, () => boom(X1, Y, true)); shake(t + 520); return t + 530; },
        mountain: () => {   // 镇岳：一座山峰虚影从天而降砸在目标身上
          O(480, (c, p) => { const q = Math.pow(p, 2.2), y = -60 * S + (Y + 10 * S + 60 * S) * q, w2 = 60 * S; c.save(); c.globalCompositeOperation = "source-over"; const g = c.createLinearGradient(0, y - 90 * S, 0, y);
            g.addColorStop(0, rgba(C, .95)); g.addColorStop(1, rgba([90, 60, 30], .9)); c.fillStyle = g; c.beginPath(); c.moveTo(X1 - w2, y); c.lineTo(X1 - 18 * S, y - 90 * S); c.lineTo(X1 + 4 * S, y - 70 * S); c.lineTo(X1 + 22 * S, y - 96 * S); c.lineTo(X1 + w2, y); c.closePath(); c.fill(); c.restore(); }, { t0: performance.now() + T(t) });
          at(t + 480, () => { boom(X1, Y, true); for (let i = 0; i < 16; i++) P({ x: X1, y: Y + 10 * S, vx: R(-3, 3) * S, vy: R(-5, -2) * S, g: .25 * S, life: R(500, 800), sz: R(2, 5) * S, col: [110, 90, 70], kind: "rock", rot: R(0, 6), vr: R(-.3, .3) }); }); shake(t + 480); shake(t + 640); return t + 490; },
        sun: () => {   // 大日：头顶凝出一轮烈日，坠落爆开
          O(620, (c, p) => { const y = -30 * S + (Y + 30 * S) * Math.pow(Math.max(0, p - .35) / .65, 2), r = 26 * S * Math.min(1, p * 2.5); E.glow(c, X1, y, r * 3, C, .7); E.glow(c, X1, y, r * 1.6, [255, 230, 150], .95); E.glow(c, X1, y, r * .8, [255, 255, 240], 1);
            if (D.animShape === "bolt" && Math.random() < .3) this.btBolt(c, X1, y, X1 + R(-50, 50) * S, y + R(10, 50) * S, S * .6, [255, 240, 180], .9, 1); }, { t0: performance.now() + T(t) });
          at(t + 620, () => { boom(X1, Y, true); ring(X1, Y, 120, [255, 230, 150], .4, 700); }); shake(t + 620); shake(t + 760); return t + 630; },
        wave: () => {   // 潮：一道巨浪从身前卷过目标
          O(560, (c, p) => { const x = X0 + (X1 + 60 * S * d - X0) * p, h = 70 * S; c.save(); c.globalCompositeOperation = "lighter"; for (let k = 0; k < 3; k++) { c.fillStyle = rgba(C, .28 - k * .06); c.beginPath(); c.moveTo(x - d * (80 + k * 30) * S, Y + 30 * S);
            for (let i = 0; i <= 12; i++) { const u = i / 12; c.lineTo(x - d * (80 + k * 30) * S * (1 - u), Y + 30 * S - h * Math.sin(u * Math.PI * .9) * (1 - k * .2) + Math.sin(u * 9 + p * 20) * 3 * S); } c.lineTo(x, Y + 30 * S); c.fill(); } c.restore();
            P({ x: x + R(-10, 10) * S, y: Y + 30 * S - R(20, 60) * S, vx: d * R(.5, 2) * S, vy: -R(.2, 1) * S, life: 500, sz: R(2, 4) * S, col: [220, 240, 255] }); }, { t0: performance.now() + T(t) });
          at(t + 470, () => boom(X1, Y, false)); shake(t + 470); return t + 480; },
        vortex: () => {   // 漩涡：目标周围卷起漩涡，光点螺旋吸入
          O(600, (c, p) => { c.save(); c.globalCompositeOperation = "lighter"; for (let k = 0; k < 3; k++) { c.strokeStyle = rgba(C, (1 - p) * .6); c.lineWidth = 2 * S; c.beginPath();
            for (let i = 0; i < 40; i++) { const a = i * .3 + p * 12 + k * 2.1, r = (70 - i * 1.6) * S * (1 - p * .4); c.lineTo(X1 + Math.cos(a) * r, Y + Math.sin(a) * r * .5); } c.stroke(); } c.restore(); }, { t0: performance.now() + T(t) });
          for (let i = 0; i < 30; i++) at(t + R(0, 500), () => { const a = R(0, 6.283), r = R(60, 90) * S; fly(300, X1 + Math.cos(a) * r, Y + Math.sin(a) * r * .5, X1, Y, 0, (c, x, y) => E.glow(c, x, y, 5 * S, C, .9)); });
          at(t + 620, () => boom(X1, Y, true)); shake(t + 620); return t + 630; },
        lamp: () => {   // 青灯：身前浮起一盏灯，光芒扩散再化作光束射向目标
          O(700, (c, p) => { const x = X0 + d * 30 * S, y = Y - 40 * S - 6 * S * Math.sin(p * 6); E.glow(c, x, y, 40 * S * (1 + p), C, .45); E.glow(c, x, y, 10 * S, [255, 255, 230], 1);
            c.save(); c.globalCompositeOperation = "lighter"; c.strokeStyle = rgba(C, .9); c.lineWidth = 1.6 * S; c.beginPath(); c.moveTo(x - 7 * S, y + 6 * S); c.lineTo(x + 7 * S, y + 6 * S); c.lineTo(x + 4 * S, y + 12 * S); c.lineTo(x - 4 * S, y + 12 * S); c.closePath(); c.stroke(); c.restore(); }, { t0: performance.now() + T(t) });
          at(t + 300, () => ring(X0 + d * 30 * S, Y - 40 * S, 90, C, 1, 700));
          at(t + 500, () => O(260, (c, p) => { c.save(); c.globalCompositeOperation = "lighter"; c.strokeStyle = rgba(C, 1 - p); c.lineWidth = 8 * S * (1 - p) + 2 * S; c.beginPath(); c.moveTo(X0 + d * 30 * S, Y - 40 * S); c.lineTo(X1, Y); c.stroke(); c.restore(); }));
          at(t + 560, () => boom(X1, Y, false)); return t + 570; },
        ground: () => {   // 葬土：目标脚下大地裂开，黑气翻涌吞噬
          O(600, (c, p) => { c.save(); c.globalCompositeOperation = "source-over"; c.fillStyle = `rgba(20,10,5,${.85 * Math.min(1, p * 3)})`; c.beginPath(); c.ellipse(X1, Y + 30 * S, 70 * S * Math.min(1, p * 2), 12 * S * Math.min(1, p * 2), 0, 0, 6.283); c.fill(); c.restore();
            for (let i = 0; i < 2; i++) P({ x: X1 + R(-60, 60) * S, y: Y + 30 * S, vy: -R(1, 2.5) * S, life: 600, sz: R(6, 12) * S, grow: 2, col: [80, 50, 120], kind: "smoke" }); }, { t0: performance.now() + T(t) });
          at(t + 560, () => { boom(X1, Y, true); for (let i = 0; i < 10; i++) P({ x: X1, y: Y + 30 * S, vx: R(-3, 3) * S, vy: R(-5, -2) * S, g: .25 * S, life: 700, sz: R(2, 5) * S, col: [110, 90, 70], kind: "rock", rot: R(0, 6), vr: R(-.3, .3) }); }); shake(t + 560); return t + 570; },
      };
      return (K[A] || K.rain)();
    },
    btFx(fxEl) {
      let E = this._btFx;
      if (!E || !E.cv.isConnected || E.cv.parentNode !== fxEl) {
        const r = fxEl.getBoundingClientRect(); if (!r.width) return null;
        const cv = document.createElement("canvas"); cv.className = "vx-cv"; fxEl.appendChild(cv);
        const dpr = Math.min(2, window.devicePixelRatio || 1); cv.width = Math.round(r.width * dpr); cv.height = Math.round(r.height * dpr);
        const c = cv.getContext("2d"), sprites = {}, imgs = {};
        E = this._btFx = { cv, c, W: cv.width, H: cv.height, parts: [], objs: [], run: false };
        const sprite = col => { const key = col.join(","); if (sprites[key]) return sprites[key];
          const s = document.createElement("canvas"); s.width = s.height = 64; const g = s.getContext("2d"), gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
          gr.addColorStop(0, "rgba(255,255,255,1)"); gr.addColorStop(.22, `rgba(${key},.95)`); gr.addColorStop(.55, `rgba(${key},.35)`); gr.addColorStop(1, `rgba(${key},0)`);
          g.fillStyle = gr; g.fillRect(0, 0, 64, 64); return (sprites[key] = s); };
        const smoke = col => { const key = "s" + col.join(","); if (sprites[key]) return sprites[key];
          const s = document.createElement("canvas"); s.width = s.height = 64; const g = s.getContext("2d"), gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
          gr.addColorStop(0, `rgba(${col.join(",")},.8)`); gr.addColorStop(.5, `rgba(${col.join(",")},.35)`); gr.addColorStop(1, `rgba(${col.join(",")},0)`);
          g.fillStyle = gr; g.fillRect(0, 0, 64, 64); return (sprites[key] = s); };
        E.glow = (c, x, y, r, col, a, blend) => { c.globalCompositeOperation = blend || "lighter"; c.globalAlpha = Math.max(0, Math.min(1, a)); c.drawImage(sprite(col), x - r, y - r, r * 2, r * 2); c.globalAlpha = 1; };
        E.img = n => { if (!imgs[n]) { imgs[n] = new Image(); imgs[n].src = `img/fx_${n}.webp?v=${DATA.IMG_V || 1}`; } return imgs[n]; };
        // 画图：ln = 长边像素，ax/ay 旋转中心（0~1），sx 横向压缩（环翻转）
        E.draw = (c, im, x, y, ln, rot, a, flip, ax, ay, sx) => { if (!im.complete || !im.naturalWidth) return; const k = ln / Math.max(im.naturalWidth, im.naturalHeight), w = im.naturalWidth * k, h = im.naturalHeight * k;
          c.save(); c.globalCompositeOperation = "source-over"; c.globalAlpha = Math.max(0, Math.min(1, a)); c.translate(x, y); c.rotate(rot || 0); c.scale((flip ? -1 : 1) * (sx || 1), 1);
          c.drawImage(im, -w * (ax === undefined ? .5 : ax), -h * (ay === undefined ? .5 : ay), w, h); c.restore(); };
        E.rock = (c, x, y, r, rot, col) => { c.save(); c.translate(x, y); c.rotate(rot); c.globalCompositeOperation = "source-over";
          const g = c.createRadialGradient(-r * .35, -r * .35, r * .1, 0, 0, r * 1.1); g.addColorStop(0, `rgb(${col.map(v => Math.min(255, v + 40)).join(",")})`); g.addColorStop(.6, `rgb(${col.join(",")})`); g.addColorStop(1, "rgb(60,40,25)");
          c.fillStyle = g; c.beginPath(); const n = 8; for (let i = 0; i < n; i++) { const a = i / n * 6.283, rr = r * (.75 + ((i * 37) % 10) / 30); i ? c.lineTo(Math.cos(a) * rr, Math.sin(a) * rr) : c.moveTo(Math.cos(a) * rr, Math.sin(a) * rr); }
          c.closePath(); c.fill(); c.save(); c.clip(); c.strokeStyle = "rgba(30,20,12,.55)"; c.lineWidth = Math.max(.6, r * .06);
          for (let i = 0; i < 3; i++) { const a = i * 2.1 + .4; c.beginPath(); c.moveTo(Math.cos(a) * r * .1, Math.sin(a) * r * .1); c.lineTo(Math.cos(a + .3) * r * .5, Math.sin(a + .3) * r * .5); c.lineTo(Math.cos(a - .2) * r, Math.sin(a - .2) * r); c.stroke(); }
          c.fillStyle = "rgba(255,240,210,.18)"; c.beginPath(); c.arc(-r * .35, -r * .35, r * .45, 0, 6.283); c.fill();
          for (let i = 0; i < 7; i++) { c.fillStyle = i % 2 ? "rgba(30,20,10,.25)" : "rgba(255,240,220,.15)"; c.beginPath(); c.arc(Math.cos(i * 2.4) * r * .55, Math.sin(i * 3.1) * r * .5, r * .09, 0, 6.283); c.fill(); }
          c.restore(); c.strokeStyle = "rgba(35,22,12,.75)"; c.lineWidth = Math.max(1, r * .07); c.stroke(); c.restore(); };
        E.leaf = (c, x, y, r, rot, col) => { c.save(); c.translate(x, y); c.rotate(rot); c.globalCompositeOperation = "source-over";
          const g = c.createLinearGradient(-r, 0, r, 0); g.addColorStop(0, `rgb(${col.map(v => v * .55 | 0).join(",")})`); g.addColorStop(.5, `rgb(${col.join(",")})`); g.addColorStop(1, `rgb(${col.map(v => v * .7 | 0).join(",")})`);
          c.fillStyle = g; c.beginPath(); c.moveTo(-r, 0); c.quadraticCurveTo(0, -r * .55, r, 0); c.quadraticCurveTo(0, r * .55, -r, 0); c.fill();
          c.strokeStyle = "rgba(20,60,15,.6)"; c.lineWidth = Math.max(.6, r * .08); c.beginPath(); c.moveTo(-r, 0); c.lineTo(r * .9, 0); c.stroke(); c.restore(); };
        // 藤蔓：从地面长出、弯曲、渐细，带刺
        E.vine = (c, bx, by, h, sw, wd, grow, a) => { const n = 18, pts = []; for (let i = 0; i <= n * grow; i++) { const t = i / n; pts.push([bx + Math.sin(t * 5 + sw * 3) * 14 * t * (wd / 4) + sw * t * 20, by - h * t]); }
          if (pts.length < 2) return; c.save(); c.globalCompositeOperation = "source-over"; c.globalAlpha = Math.max(0, a); c.lineCap = "round";
          for (let i = 1; i < pts.length; i++) { const t = i / n; c.strokeStyle = `rgb(${40 + t * 30 | 0},${95 + t * 50 | 0},${30 + t * 10 | 0})`; c.lineWidth = wd * (1 - t * .8) + .5; c.beginPath(); c.moveTo(...pts[i - 1]); c.lineTo(...pts[i]); c.stroke();
            if (i % 3 === 0) { c.strokeStyle = "rgba(170,220,120,.8)"; c.lineWidth = 1; c.beginPath(); c.moveTo(...pts[i]); c.lineTo(pts[i][0] + (i % 6 ? 5 : -5) * wd / 4, pts[i][1] - 3); c.stroke(); } }
          c.restore(); };
        // 月牙剑光
        // 剑光：细长弧线，白芯 + 属性色外光，尾端渐隐
        E.crescent = (c, x, y, r, d, rot, col, a) => { c.save(); c.translate(x, y); c.rotate(rot); c.scale(d, 1); c.globalCompositeOperation = "lighter"; c.lineCap = "round";
          const seg = 14, a0 = -1.15, a1 = 1.15; c.shadowColor = `rgb(${col.join(",")})`; c.shadowBlur = r * .35;
          for (let i = 0; i < seg; i++) { const u0 = a0 + (a1 - a0) * i / seg, u1 = a0 + (a1 - a0) * (i + 1) / seg, mid = 1 - Math.abs((i + .5) / seg - .5) * 2;
            c.strokeStyle = `rgba(${col.join(",")},${a * .45 * mid})`; c.lineWidth = r * .16 * mid + .5; c.beginPath(); c.arc(-r * .6, 0, r, u0, u1); c.stroke();
            c.strokeStyle = `rgba(255,252,235,${a * mid})`; c.lineWidth = r * .05 * mid + .4; c.beginPath(); c.arc(-r * .6, 0, r, u0, u1); c.stroke(); }
          c.restore(); };
        const loop = () => {
          const now = performance.now(), dt = Math.min(50, now - (E.last || now)) / 16.7; E.last = now;
          c.setTransform(1, 0, 0, 1, 0, 0); c.globalAlpha = 1; c.globalCompositeOperation = "source-over"; c.clearRect(0, 0, E.W, E.H);
          E.objs = E.objs.filter(o => { const p = (now - o.t0) / o.dur; if (p < 0) return true; if (p >= 1) return false; c.save(); o.draw(c, p); c.restore(); return true; });
          E.parts = E.parts.filter(q => { q.age += dt * 16.7; if (q.age >= q.life) return false; const t = q.age / q.life;
            q.vx *= Math.pow(q.drag, dt); q.vy = q.vy * Math.pow(q.drag, dt) + q.g * dt; q.x += q.vx * dt; q.y += q.vy * dt;
            const sz = q.sz * (1 + (q.grow - 1) * t);
            let col = q.col; if (q.pal) { const f = t * (q.pal.length - 1), i = Math.min(q.pal.length - 2, f | 0), u = f - i; col = q.pal[i].map((v, j) => v + (q.pal[i + 1][j] - v) * u | 0); }
            if (q.kind === "glow") E.glow(c, q.x, q.y, sz, col, q.a * (1 - t * t), q.blend);
            else if (q.kind === "smoke") { c.globalCompositeOperation = "source-over"; c.globalAlpha = q.a * (1 - t); c.drawImage(smoke(col), q.x - sz, q.y - sz, sz * 2, sz * 2); c.globalAlpha = 1; }
            else if (q.kind === "streak") { c.globalCompositeOperation = "lighter"; c.strokeStyle = `rgba(${col.join(",")},${1 - t})`; c.lineWidth = sz; c.lineCap = "round"; c.beginPath(); c.moveTo(q.x, q.y); c.lineTo(q.x - q.vx * 2.2, q.y - q.vy * 2.2); c.stroke(); }
            else if (q.kind === "streak2") { c.globalCompositeOperation = "source-over"; c.strokeStyle = `rgba(${col.join(",")},${.9 * (1 - t)})`; c.lineWidth = sz; c.lineCap = "round"; c.beginPath(); c.moveTo(q.x, q.y); c.lineTo(q.x - q.vx * 1.8, q.y - q.vy * 1.8); c.stroke(); }
            else if (q.kind === "drop") { c.globalCompositeOperation = "source-over"; c.globalAlpha = .85 * (1 - t * t); c.fillStyle = `rgb(${col.join(",")})`; c.beginPath(); c.ellipse(q.x, q.y, sz * .6, sz, Math.atan2(q.vy, q.vx) + 1.57, 0, 6.283); c.fill();
              c.fillStyle = "rgba(255,255,255,.7)"; c.beginPath(); c.arc(q.x - sz * .2, q.y - sz * .3, sz * .25, 0, 6.283); c.fill(); c.globalAlpha = 1; }
            else if (q.kind === "rock") { q.rot += q.vr * dt; E.rock(c, q.x, q.y, sz, q.rot, col); }
            else if (q.kind === "leaf") { q.rot += q.vr * dt; c.globalAlpha = 1 - t * t; E.leaf(c, q.x, q.y, sz, q.rot, col); c.globalAlpha = 1; }
            return true; });
          if (E.objs.length || E.parts.length) requestAnimationFrame(loop); else { E.run = false; E.last = 0; c.clearRect(0, 0, E.W, E.H); }
        };
        E.kick = () => { if (!E.run) { E.run = true; requestAnimationFrame(loop); } };
        ["dao", "chui", "huan", "ding", "yin"].forEach(E.img);
      }
      return E;
    },
    // 分叉电弧：中点位移法生成折线，画三层（外光、中光、白芯）；br 分叉数；seed 让同一道闪电在几帧里形状不变
    btBolt(c, x0, y0, x1, y1, S, col, a, br, seed) {
      if (a <= 0) return;
      let s = seed === undefined ? Math.random() * 1e6 : seed * 1e6 + 1; const rnd = () => { s = (s * 9301 + 49297) % 233280; return s / 233280; };
      const path = (ax, ay, bx, by, dev, n) => { let pts = [[ax, ay], [bx, by]]; for (let k = 0; k < n; k++) { const np = [pts[0]]; for (let i = 1; i < pts.length; i++) { const [px, py] = pts[i - 1], [qx, qy] = pts[i];
        const mx = (px + qx) / 2 + (rnd() - .5) * dev, my = (py + qy) / 2 + (rnd() - .5) * dev * .3; np.push([mx, my], pts[i]); } pts = np; dev *= .55; } return pts; };
      const L = Math.hypot(x1 - x0, y1 - y0), main = path(x0, y0, x1, y1, L * .35, 6), lines = [[main, 1]];
      for (let b = 0; b < (br || 0); b++) { const i = 8 + Math.floor(rnd() * (main.length - 20)), [bx, by] = main[Math.max(0, Math.min(main.length - 1, i))];
        const ang = Math.atan2(y1 - y0, x1 - x0) + (rnd() - .5) * 1.6, ln = L * (.15 + rnd() * .25); lines.push([path(bx, by, bx + Math.cos(ang) * ln, by + Math.sin(ang) * ln, ln * .4, 4), .5]); }
      c.save(); c.globalCompositeOperation = "lighter"; c.lineJoin = "round"; c.lineCap = "round";
      for (const [pts, wv] of lines) { const stroke = (lw, st) => { c.strokeStyle = st; c.lineWidth = lw; c.beginPath(); c.moveTo(...pts[0]); for (const p of pts) c.lineTo(...p); c.stroke(); };
        c.shadowColor = `rgb(${col.join(",")})`; c.shadowBlur = 20 * S; stroke(10 * S * wv, `rgba(${col.join(",")},${.25 * a})`); c.shadowBlur = 8 * S; stroke(4 * S * wv, `rgba(${col.map(v => Math.min(255, v + 60)).join(",")},${.6 * a})`); c.shadowBlur = 0; stroke(Math.max(1, 1.6 * S * wv), `rgba(255,255,255,${a})`); }
      c.restore();
    },
    // 护盾光圈：护盾在的时候一直显示，套住人物 / 怪物（比人物大一点），破碎时消失
    btRing(w, on) {
      const u = $("#bt-u" + w); if (!u) return;
      let r = u.querySelector(".btv-ring:not(.off)");
      if (!on) { if (r) { r.classList.add("off"); setTimeout(() => r.remove(), 500); } return; }
      if (r) r.remove();
      r = document.createElement("div"); r.className = "btv-ring" + (w ? " mob" : "");
      u.appendChild(r);
      this.btRingPos(u, r, 0);
    },
    // 光圈位置：按人物 / 怪物图在格子里的布局尺寸算（不受出手动画缩放影响）；
    //   图还没加载好（宽度 0，常见于第 1 回合就放盾）时等图加载完再算，之前光圈大小为 0 看不到
    btRingPos(u, r, n) {
      if (!r.isConnected) return;
      const t = u.querySelector(".btv-hero") || u.querySelector("img") || u;
      let x = 0, y = 0, e = t;
      while (e && e !== u && u.contains(e)) { x += e.offsetLeft; y += e.offsetTop; e = e.offsetParent; }
      if (e !== u) { const a = t.getBoundingClientRect(), b = u.getBoundingClientRect(); x = a.left - b.left; y = a.top - b.top; }
      const iw = t.offsetWidth, ih = t.offsetHeight;
      if ((iw < 8 || ih < 8) && n < 40) {
        const img = t.tagName === "IMG" ? t : t.querySelector("img");
        if (img && !img.complete && n === 0) img.addEventListener("load", () => this.btRingPos(u, r, 1), { once: true });
        setTimeout(() => this.btRingPos(u, r, n + 1), 100);
        return;
      }
      const W = Math.max(iw, 40) * 1.3, H = Math.max(ih, 40) * 1.1;
      Object.assign(r.style, { width: W + "px", height: H + "px", left: (x + iw / 2 - W / 2) + "px", top: (y + ih / 2 - H / 2) + "px" });
    },
    // 实力测试结束（播完或跳过）：显示胜负回合，之后才出「关闭」
    btTestEnd(bp) {
      if (bp.done) return; bp.done = true; clearInterval(bp.timer); clearTimeout(bp.skipT);
      const lg = $("#bt-log"); if (lg) { const L = bp.acts[bp.acts.length - 1] || [], ph = L[6], mh = L[8];   // 测试也会分出胜负
        lg.insertAdjacentHTML("beforeend", `<p class="bt-res ${mh <= 0 && ph > 0 ? "win" : "lose"}">${mh <= 0 && ph > 0 ? `第 ${bp.round || 0} 回合击败对手` : ph <= 0 ? `第 ${bp.round || 0} 回合落败` : `已打满 ${bp.round || 0} 回合`}。</p>`); lg.scrollTop = 1e9; }
      this.btHp(); this.btBtn();
    },
    btFinish() {
      const bp = this._bp; if (!bp || bp.done) return;
      clearInterval(bp.timer); clearTimeout(bp.skipT);
      if (bp.shown < bp.acts.length) {   // 剩下的回合一次性写进记录
        bp._buf = []; while (bp.shown < bp.acts.length) this.btAct(bp.acts[bp.shown++], false);
        const log = $("#bt-log"), h = bp._buf.join(""); bp._buf = null;
        if (log && h) { log.insertAdjacentHTML("beforeend", h); log.scrollTop = 1e9; }
        if (bp.test) this.btSumShow(bp); this.btHp();
      }
      if (bp.test) { const last = bp.acts[bp.acts.length - 1]; if (last) bp.hp = [last[6], last[8]]; return this.btTestEnd(bp); }
      const last = bp.acts[bp.acts.length - 1]; if (last) bp.hp = [last[6], last[8]];
      bp.done = true; this.btHp(); this.battleDone(bp);
      const log = $("#bt-log"); if (log) { log.insertAdjacentHTML("beforeend", `<p class="bt-res ${bp.win ? "win" : "lose"}">${bp.txt}</p>${this.battleHead(bp.b)}`); log.scrollTop = 1e9; }
      this.btBtn();
    },
    // 播放完：这时才在信息栏提示胜负（只提示一次）
    battleDone(bp) { if (bp.logged) return; bp.logged = true; bp.logs.forEach(([m, c]) => this.log(m, c)); },
    skipBattle() { if (this.btCanSkip()) this.btFinish(); },
    closeBattle() { if (this._bp) { clearInterval(this._bp.timer); clearTimeout(this._bp.skipT); this.battleDone(this._bp); } this._bp = null; this._lockModal = false; this.closeModal(); this.render(); if (this._backHist) { this._backHist = false; this.openExHist(); } },

    /* ---------- 掉落 ---------- */
    newLoot() { return { stone: 0, mats: {} }; },
    // 必掉物品：config/drops.js 里该地图 fixed[事件]（随机药材矿石按 CFG.dropTotal 分到各步，见 matPlan / stepMats）
    rollEvent(loot, ev, a) {
      const fixed = DATA.mapFixed(a, ev), got = [];
      for (const name in fixed) { const r = fixed[name] || [1, 1], n = U.rand(r[0], r[1]);
        if (n > 0) { const t = this.lootAdd(loot, name, n); if (t) got.push(t); } }
      return got.join("、");
    },
    // 本次探索的药材 / 矿石总量（CFG.dropTotal），分配到各步：返回 { 步序号: [药材个数, 矿石个数] }
    //   药材可落在 灵药 / 怪物 步，矿石可落在 矿脉 / 怪物 步
    // 普通地图探索 / 历练 / 出窍一次的药材、矿石总数范围：第 1 级地图 dropTotal.explore，再按地图等级、人物大境界加（用户定）
    exDrop(a, reg, noRealm) {   // a 地图序号，reg 区域（0 东 1 西 2 南 3 北）；noRealm：不加境界（道童外出探索用）
      const T = CFG.dropTotal || {}, D = T.explore || {}, m = DATA.maps[a] || {}, idx = DATA.worldMapIdx[m.w || "fan"] || [], mi = Math.max(0, idx.indexOf(a));
      const zi = mi * DATA.regionCount + Math.max(0, Math.min(DATA.regionCount - 1, Math.floor(+reg || 0))), nr = noRealm ? 0 : Math.max(0, this.r() || 0), EM = Math.max(1, T.REALM_MAX_EVERY ?? 2), o = {};
      const up = zi * (T.ZONE_MAX_ADD ?? 1) + Math.floor(nr / EM) * (T.REALM_MAX_ADD ?? 1), lo = mi * (T.MAP_MIN_ADD ?? 1);   // 每界单独从第一图东域算（用户定 2026-11-28）；人物境界每 2 个大境界只加最多，不加最少（用户定 2026-12-12）
      for (const k of ["herb", "ore"]) if (D[k]) { const mx = D[k][1] + up; o[k] = [Math.min(mx, D[k][0] + lo), mx]; }
      return o;
    },
    matPlan(x) {
      const T = CFG.dropTotal || {}, plan = x.plan || "", mp = {};
      const YM = x.mk === "ys" ? this.ysCfg().MJ || {} : null;
      const tk = x.mj === undefined ? "explore" : x.mk === "ld" ? "lingdi" : "mijing", t = YM ? { herb: YM.HERB_N, ore: YM.ORE_N } : tk === "explore" ? this.exDrop(x.map, x.reg) : T[tk] || {};   // 宗门秘境：总量见 config/yinshi.js MJ
      const pick = (r, ok, j) => { if (!r) return; const n = U.rand(r[0], r[1]), idx = [];
        for (let i = 0; i < plan.length; i++) if (ok.includes(plan[i])) idx.push(i);
        if (!idx.length) idx.push(plan.length - 1);
        for (let k = 0; k < n; k++) { const i = U.pick(idx); (mp[i] = mp[i] || [0, 0])[j]++; } };
      pick(t.herb, "hmeb", 0); pick(t.ore, "omeb", 1);
      // 本次探索只出几种：药材、矿石各从池里抽 KINDS 种（config/drops.js dropTotal.KINDS）；耀石 / 灵晶 / 灵元各抽 EL_KINDS 种属性（config/mijing.js）
      const kn = r => Array.isArray(r) ? U.rand(r[0], r[1]) : (r || 0), few = (L, r) => { const a = L.slice(), n = kn(r); if (!n || n >= a.length) return a; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a.slice(0, n); };
      const pool = DATA.mapPool(this.matPoolMap(x));
      x.mpK = { herb: few(pool.herb || [], T.KINDS), ore: few(pool.ore || [], T.KINDS), el: {} };
      for (const k of DATA.SM_GRADED) { if (k === "zq" || k === "jx") continue; const nk = ((CFG.mijing.items[k] || {}).names || DATA.elements).length; x.mpK.el[k] = few([...Array(nk).keys()], CFG.mijing.EL_KINDS); }
      // 灵元：凡界秘境 / 四界灵地一次合计 LINGYUAN.N 个（灵地 2026-12-24 用户定也掉），随机分到各怪物步（普通、精英、首领）；宗门秘境不掉
      x.lyp = {};
      if (x.mj !== undefined && x.mk !== "ys") {
        const LY = (x.mk === "ld" ? CFG.lingdi : CFG.mijing).LINGYUAN || {}, N = LY.N || [LY.MIN || 0, LY.MAX || 0], n = kn(N), idx = [];
        for (let i = 0; i < plan.length; i++) if ("meb".includes(plan[i])) idx.push(i);
        if (idx.length) for (let k = 0; k < n; k++) { const i = U.pick(idx); x.lyp[i] = (x.lyp[i] || 0) + 1; }
      }
      // 宗门秘境：本宗神通碎片一次合计 MJ.FRAG_N 个，随机分到各怪物步
      x.frp = {};
      if (YM) {
        const n = kn(YM.FRAG_N), idx = [];
        for (let i = 0; i < plan.length; i++) if ("meb".includes(plan[i])) idx.push(i);
        if (!idx.length) idx.push(plan.length - 1);
        for (let k = 0; k < n; k++) { const i = U.pick(idx); x.frp[i] = (x.frp[i] || 0) + 1; }
      }
      // 宗门秘境：炼丹 / 炼器经验一次合计 MJ.CXP_N 个，随机分到各怪物步
      x.cxp = {};
      if (YM && YM.CXP_N) {
        const idx = [];
        for (let i = 0; i < plan.length; i++) if ("meb".includes(plan[i])) idx.push(i);
        if (!idx.length) idx.push(plan.length - 1);
        for (const ck in YM.CXP_N) { const n = kn(YM.CXP_N[ck]); for (let k = 0; k < n; k++) { const i = U.pick(idx); (x.cxp[i] = x.cxp[i] || {})[ck] = ((x.cxp[i] || {})[ck] || 0) + 1; } }
      }
      return mp;
    },
    // 本次探索用哪张地图的药材矿石池：地图 / 秘境 drops / 灵地发现地图
    matPoolMap(x) { if (x.mj === undefined) return x.map; const d = this.mjDef(x.mj, x.mk); return x.mk === "ld" ? d._map : x.mk === "ys" ? d.a : d.drops; },
    // 第 i 步分到的药材矿石：每个从池里等权重随机，写进 loot，返回描述
    stepMats(x, i) {
      const c = (x.mp || {})[i], ly = (x.lyp || {})[i], fr = (x.frp || {})[i], out = [];
      if (c) {
        const pool = DATA.mapPool(this.matPoolMap(x)), K = x.mpK || {}, cnt = {};
        ["herb", "ore"].forEach((k, j) => { const L = (K[k] || []).length ? K[k] : pool[k]; if (!L.length) return; for (let n = 0; n < c[j]; n++) { const name = U.pick(L); cnt[name] = (cnt[name] || 0) + 1; } });
        out.push(...Object.keys(cnt).map(n => this.lootAdd(x.loot, n, cnt[n])));
      }
      if (ly) out.push(this.lootAdd(x.loot, DATA.smName("ly"), ly, ((x.mpK || {}).el || {}).ly));   // 灵元（秘境一次合计，见 matPlan）
      if (fr && x.mk === "ys") { const id = this.mjDef(x.mj, "ys").ys, L = x.loot; L.stp = L.stp || {}; L.stp[id] = (L.stp[id] || 0) + fr; out.push(`${this.ysFragName(id)}×${fr}`); }   // 宗门秘境神通碎片
      const cx = (x.cxp || {})[i];
      if (cx && x.mk === "ys") { const L = x.loot; L.cxp = L.cxp || {}; for (const ck in cx) { L.cxp[ck] = (L.cxp[ck] || 0) + cx[ck]; out.push(`${DATA.cxpName(ck)}×${cx[ck]}`); } }   // 宗门秘境炼丹 / 炼器经验
      return out.filter(Boolean).join("、");
    },
    // 个数参数：数字或 [最少, 最多]（config/explore.js、mijing.js、lingdi.js）
    cntRoll(v) { return Array.isArray(v) ? U.rand(v[0], v[1]) : (v || 0); },
    cntAvg(v) { return Array.isArray(v) ? (v[0] + v[1]) / 2 : (v || 0); },
    // CFG.drop.RUN_STONE：这一处灵石 = 最少 + 第几处(1 起) × (最多 − 最少) ÷ 总处数
    //   凡界 / 四界：每张图东西南北各算一处（地图 × 4）；秘境：按列表顺序；灵地：同一界里按列表顺序
    zoneStone(a, r, mj, mk) {
      const RS = CFG.drop.RUN_STONE; let R, i, n;
      if (mj !== undefined && mk === "ys") { a = this.mjDef(mj, "ys").a; r = DATA.regionCount - 1; mj = undefined; }   // 宗门秘境：按所在地图北域
      if (mj !== undefined && mk === "ld") { const L = this.mjCfg("ld").list, w = L[mj].w, same = L.map((d, k) => d.w === w ? k : -1).filter(k => k >= 0).sort((a, b) => this.ldOrd(a) - this.ldOrd(b)); R = (RS.lingdi || {})[w]; i = same.indexOf(mj); n = same.length; }
      else if (mj !== undefined) { R = RS.mijing; i = mj; n = this.mjCfg().list.length; }
      else { const w = DATA.maps[a].w || "fan", idx = DATA.worldMapIdx[w]; R = RS[w]; i = idx.indexOf(a) * DATA.regionCount + Math.max(0, r || 0); n = idx.length * DATA.regionCount; }
      if (!R) return 0;
      return R[0] + (i + 1) * (R[1] - R[0]) / Math.max(1, n);   // 第 1 处（青云山林东）= 最少 + 1 级，最后一处 = 最多
    },
    // 本次探索的灵石总收益：这一处平均灵石 + 随机整数[−RAND, RAND]（每次探索算一次，记在 x.rs）
    runStone(x) {
      if (x.rs === undefined) { const RD = CFG.drop.RUN_STONE.RAND || 0, YS = x.mk === "ys" ? (this.ysCfg().MJ || {}).STONE : null;
        x.rs = (YS ? this.cntRoll(YS) : Math.max(0, this.zoneStone(x.map, x.reg || 0, x.mj, x.mk) + U.rand(-RD, RD))) * this.incMul(x); }   // 宗门秘境灵石：config/yinshi.js MJ.STONE
      return x.rs;
    },
    // config/rates.js 地图收益倍率：按分类（凡界地图 / 四界地图 / 秘境 / 灵地）
    incMul(x) {
      const G0 = (CFG.rates || {}).MAP_GAIN || {}, n = v => (v === undefined ? 1 : Math.max(0, +v || 0));
      const mp = x.mk === "ys" ? this.mjDef(x.mj, "ys").a : x.map;
      const k = x.mj !== undefined && x.mk !== "ys" ? (x.mk === "ld" ? "lingdi" : "mijing") : ((DATA.maps[mp] || {}).w || "fan") === "fan" ? "fan" : "sijie";
      return n(G0[k]) * (k === "mijing" && this.oriSum ? 1 + this.oriSum("mjDrop") / 100 : 1) * (x.cq && this.ssGfSum ? 1 + (this.ssGfSum("cq") + (this.oriSum ? this.oriSum("cqPct") : 0)) / 100 : 1)
        * (x.mj === undefined && this.buffPct ? 1 + this.buffPct("map") / 100 : 1);   // 秘境：出身「秘境遗民」；元婴出窍：神识功法《太虚采灵经》+ 出身「转世之身」；礼包码状态：普通地图收益 +100%（2026-12-17，秘境/灵地不吃）
    },
    // 击败怪物的掉落，写进 loot，返回描述文字
    //   灵石：本次总收益分摊到本次的怪：首领合计 BOSS_SHARE%，其余普通怪、精英怪平分
    //   mj = 秘境序号（掉落按 config/mijing.js）；mk = "ld"：灵地（config/lingdi.js）
    rollMonsterLoot(x, m) {
      const loot = x.loot, a = x.map, mj = x.mj, mk = x.mk;
      const E = CFG.drop, ev = m.boss ? "boss" : m.elite ? "elite" : "monster", P = x.plan || "", cnt = c => P.split(c).length - 1;
      const nb = cnt("b"), w = cnt("m") + cnt("e"), bs = nb ? Math.min(100, E.BOSS_SHARE || 0) / 100 : 0;
      const tot = this.runStone(x);
      const share = m.boss ? (w ? bs : 1) / Math.max(1, nb) : (nb ? 1 - bs : 1) / Math.max(1, w);
      const stone = Math.floor(tot * share + Math.random());   // 随机取整，平均值不被向下取整吃掉
      loot.stone += stone;
      // 灵识碎片：只在普通地图（东南西北域）掉，每次探索按界固定 [最少, 最多] 个（config/drops.js LSFRAG，用户定 2026-12-15），与灵石同分摊到怪；直接写 loot.sm，不走 lootAdd
      let fragTxt = "";
      if (mj === undefined) {
        if (x._lsTot === undefined) { const r = (E.LSFRAG || {})[DATA.mobWn(a)] || [0, 0]; x._lsTot = r[0] + Math.floor(Math.random() * (r[1] - r[0] + 1)); x._lsCum = 0; x._lsGot = 0; }
        x._lsCum += share; const frag = Math.round(x._lsTot * Math.min(1, x._lsCum)) - x._lsGot; x._lsGot += frag;   // 累计取整：打完总数正好 = 本次抽的个数
        if (frag > 0) { (loot.sm = loot.sm || {})["lsfrag"] = (loot.sm["lsfrag"] || 0) + frag; fragTxt = `、灵识碎片×${frag}`; }
      }
      if (m.boss && mj === undefined) {   // 精血：普通地图东西南北域首领，每只一次判定（config/drops.js JX）
        const ji = DATA.jxOf(m.name), jq = ji !== undefined ? this.jxRoll() : -1;
        if (jq >= 0) { const key = DATA.smKey("jx", ji * 4 + jq); (loot.sm = loot.sm || {})[key] = (loot.sm[key] || 0) + 1; fragTxt += `、${DATA.smName("jx", ji * 4 + jq)}×1`; }
      }
      const mats = mj !== undefined ? this.rollMj(loot, ev, mj, mk, x) : this.rollEvent(loot, ev, a);
      return `灵石${U.fmt(stone)}${fragTxt}${mats ? "、" + mats : ""}`; // 怪物不掉丹药、装备
    },
    // 精血品质判定：返回 0 黄 1 玄 2 地 3 天，没掉 −1（一次判定，从天品往下累加几率）
    jxPct() { const J = (CFG.drop || {}).JX || {}, s = this.s, day = this.bjDay(); if (!s.jxDrop || s.jxDrop.day !== day) s.jxDrop = { day, n: 0 };   // 今天的精血几率：初始 PCT − 今天已掉个数 × DAY_CUT（最低 0）
      return (J.PCT || []).map(p => Math.max(0, (+p || 0) - s.jxDrop.n * (+J.DAY_CUT || 0))); },
    jxRoll() { const P = this.jxPct(); let x = Math.random() * 100; for (let q = P.length - 1; q >= 0; q--) { if (x < P[q]) { this.s.jxDrop.n++; return q; } x -= P[q]; } return -1; },
    // 种子掉落：本图药材（不含特色）SEED_DROP% 掉 1 颗；本图特色药材 SEED_DROP_SPECIAL% 掉 1 颗；只掉能种的（config/garden.js herbs）
    rollSeedDrop(x) {
      const GA = CFG.garden || {}, m = DATA.mapDrops[x.map]; if (!m) return;
      // 本图能掉的种子列表：离线补算时同一张图只算一次（_awMob 跟着补算清掉）
      const C = this._autoWin ? (this._awMob || (this._awMob = {})) : null, ck = "seed_" + x.map;
      let L0 = C && C[ck];
      if (!L0) { const gOf = n => DATA.herbs.indexOf(n), ok = g => g >= 0 && !!DATA.herbGrow(g);
        L0 = [(m.herb || []).map(gOf).filter(g => ok(g) && !DATA.seedDropOnly(g)), (m.special || []).map(gOf).filter(ok)]; if (C) C[ck] = L0; }
      const norm = L0[0], sp = L0[1];
      // 每人每天每种最多 SEED_DROP_DAY_MAX 颗（s.seedDrop = { day, n: { 药材下标: 颗数 } }），掉满的不再抽
      const s = this.s, day = this.bjDay(); if (!s.seedDrop || s.seedDrop.day !== day) s.seedDrop = { day, n: {} };
      const max = GA.SEED_DROP_DAY_MAX ?? 6, left = g => (s.seedDrop.n[g] || 0) < max;
      // 另外每天所有种类合计：普通种子最多 SEED_DAY_NORM 颗、特色种子最多 SEED_DAY_SPECIAL 颗（s.seedDrop.tn / ts）
      const add = (g, t) => { s.seedDrop.n[g] = (s.seedDrop.n[g] || 0) + 1; s.seedDrop[t] = (s.seedDrop[t] || 0) + 1; const L = x.loot; L.seed = L.seed || {}; L.seed[g] = (L.seed[g] || 0) + 1; };
      const n2 = norm.filter(left); if (n2.length && (s.seedDrop.tn || 0) < (GA.SEED_DAY_NORM ?? Infinity) && Math.random() * 100 < (GA.SEED_DROP ?? 6)) add(U.pick(n2), "tn");
      const s2 = sp.filter(left); if (s2.length && (s.seedDrop.ts || 0) < (GA.SEED_DAY_SPECIAL ?? Infinity) && Math.random() * 100 < (GA.SEED_DROP_SPECIAL ?? 12)) add(U.pick(s2), "ts");
    },
    // 灵果种子：秘境进入境界 ≥ DROP_REALM，DROP_PCT% 随机掉 1 颗；每人每天每种最多 DROP_DAY_MAX 颗（s.lgDrop = { day, n: { 序号: 颗数 } }）
    rollLgSeed(x) {
      const L = DATA.lgN && DATA.LG(), d = this.mjDef(x.mj); if (!L || !d || (d.realm || 0) < (L.DROP_REALM ?? 2)) return;
      if (Math.random() * 100 >= (L.DROP_PCT ?? 40)) return;
      const s = this.s, day = this.bjDay(); if (!s.lgDrop || s.lgDrop.day !== day) s.lgDrop = { day, n: {} };
      const max = L.DROP_DAY_MAX ?? 2, ok = [...Array(DATA.lgN()).keys()].filter(i => (s.lgDrop.n[i] || 0) < max); if (!ok.length) return;
      const i = U.pick(ok); s.lgDrop.n[i] = (s.lgDrop.n[i] || 0) + 1;
      const g = DATA.LG_BASE + i, X = x.loot; X.seed = X.seed || {}; X.seed[g] = (X.seed[g] || 0) + 1;
    },
    // 把收获放进背包，返回简短描述
    giveLoot(loot, ex) {   // ex：探索 / 出窍的收益，钱庄有欠款时先抵扣（矿石、药材按出售价折成灵石，2026-12-03 用户定）
      const s = this.s, parts = [], o = this._off;
      let owe = ex ? this.bankOwed() : 0, cv = 0;
      if (owe > 0) { let need = owe - loot.stone;
        for (const k in loot.mats) { if (need <= 0) break; const x = loot.mats[k]; if (x.kind !== "herb" && x.kind !== "ore") continue;
          const p = DATA.matPrice(x.kind, x.g) || 0; if (p <= 0) continue; const u = Math.min(x.n, Math.ceil(need / p)); x.n -= u; loot.stone += u * p; cv += u * p; need -= u * p; if (x.n <= 0) delete loot.mats[k]; }
        const fn = (loot.sm || {}).lsfrag || 0, fp = fn > 0 && need > 0 ? (this.sellPrice ? this.sellPrice({ t: "sm", k: "lsfrag", n: 1 }) : 0) : 0;   // 灵识碎片也按出售价折
        if (fp > 0) { const u = Math.min(fn, Math.ceil(need / fp)); loot.sm.lsfrag -= u; if (loot.sm.lsfrag <= 0) delete loot.sm.lsfrag; loot.stone += u * fp; cv += u * fp; need -= u * fp; } }
      if (o) {   // 离线账本（core/game.js offlineReport）；出窍单独记
        const cq = s.explore && s.explore.cq, L = cq ? o.cq : o;
        if (cq) { o.cq.runs++; o.cq.stone += loot.stone; } else { o.exRuns++; o.exStone += loot.stone; }
        const add = (k, n) => { L.exItems[k] = (L.exItems[k] || 0) + n; o.allItems[k] = (o.allItems[k] || 0) + n; };
        for (const k in loot.mats) { const x = loot.mats[k]; add(DATA.matFull(x.kind, x.g), x.n); }
        for (const name in loot.cu || {}) add(name, loot.cu[name]);
        if (loot.hx) add(DATA.HX, loot.hx);
        for (const k in loot.sm || {}) { const p = DATA.smParse(k); add(DATA.smName(p.k, p.ft, p.tier), loot.sm[k]); }
        for (const id in loot.stp || {}) add(this.ysFragName(id), loot.stp[id]);
        for (const ck in loot.cxp || {}) add(DATA.cxpName(ck), loot.cxp[ck]);
        for (const g in loot.seed || {}) add(DATA.seedName(+g), loot.seed[g]);
      }
      let st = loot.stone; if (owe > 0 && st > 0) { const left = this.bankApply(st), used = st - left; st = left;
        if (o && used > 0) { if (s.explore && s.explore.cq) o.cq.stone -= used; else o.exStone -= used; }   // 离线账本只记实际到手的灵石
        if (used > 0) parts.push(`抵扣钱庄欠款 ${U.fmt(used)}${cv ? `（含矿石、药材、灵识碎片折 ${U.fmt(cv)}）` : ""}`); }
      s.stone += st; if (st) parts.push(`灵石${U.fmt(st)}`);
      let lost = 0;
      for (const k in loot.mats) { const x = loot.mats[k]; if (this.addMat(x.kind, x.name, x.g, x.n)) parts.push(`${DATA.matFull(x.kind, x.g)}×${U.fmt(x.n)}`); else lost++; }
      for (const name in loot.cu || {}) { if (this.addCustom(name, loot.cu[name])) parts.push(`${name}×${U.fmt(loot.cu[name])}`); else lost++; } // 自定义物品
      if (loot.hx) { if (this.addFire(loot.hx)) parts.push(`${DATA.HX}×${U.fmt(loot.hx)}`); else lost++; }   // 秘境：火髓、专用材料
      for (const k in loot.sm || {}) { const p = DATA.smParse(k);
        if (this.addSm(p.k, loot.sm[k], p.ft, p.tier)) parts.push(`${DATA.smName(p.k, p.ft, p.tier)}×${U.fmt(loot.sm[k])}`); else lost++; }
      for (const id in loot.stp || {}) { const n = loot.stp[id]; if (this.bagAdd(x => x.t === "stp" && x.id === id, k => ({ t: "stp", id, n: k }), n)) parts.push(`${this.ysFragName(id)}×${U.fmt(n)}`); else lost++; }   // 神通碎片
      for (const ck in loot.cxp || {}) { const n = loot.cxp[ck]; if (this.bagAdd(x => x.t === "cxp" && x.k === ck, k => ({ t: "cxp", k: ck, n: k }), n)) parts.push(`${DATA.cxpName(ck)}×${U.fmt(n)}`); else lost++; }   // 炼丹 / 炼器经验
      for (const g in loot.seed || {}) { const n = loot.seed[g]; if (this.addSeed(+g, n)) parts.push(`${DATA.seedName(+g)}×${U.fmt(n)}`); else lost++; }   // 种子
      if (o) o.exLost += lost;
      return parts.join("、") + (lost ? `（背包已满，遗失 ${lost} 件）` : "");
    },

    /* ---------- 自动探索 ---------- */
    // once = true：历练（只走一次）；否则自动探索（需先历练通过该区域）
    // 自动探索列表里点“探索”：成功开始才关框；渡劫中 / 未历练等被拒绝时框留着，用户能看到原因
    exploreFromList(a, r) { this.toggleExplore(a, r); const x = this.s.explore; if (x && !x.once && x.map === a && (x.reg || 0) === r) this.closeModal(); },
    toggleExplore(a, r, once) {
      const s = this.s;
      if (s.explore && !s.explore.cq && s.explore.map === a && s.explore.reg === r && !!s.explore.once === !!once) { this.stopExplore(once ? "放弃历练" : "停止自动探索"); return this.after(); }
      if (s.trib && !s.trib.result) return this.log("渡劫中，不能外出。", "sys");   // 渡劫中只能停止，不能新开 / 更换
      if (!this.regionOpen(a, r)) return;
      if (!once && !this.isTrained(a, r)) return this.log("需先在此区域历练通过，才能自动探索。", "sys");
      if (s.explore) this.stopExplore("更换");
      if (s.cultSet) s.cultSet.went = false;
      s.explore = { map: a, reg: r, once: !!once, start: this.now(), step: 0, count: 0, loot: this.newLoot(), ev: [], last: "", plan: this.makePlan(CFG.explore, this.mapBonus(a)), ms: this.exploreMs() };
      if (!once && !this.exReady()) { s.explore.rest = 1; this.log(`${this.exReadyTxt()}，先原地休养，恢复后自动开始。`, "sys"); }
      this.exploreOpen = true; this.exInfo = "ex";
      this.log(`开始在${DATA.regionName(a, r)}${once ? "历练" : "自动探索"}（期间无法修炼）。`, "sys");
      this.after();
    },
    /* ---------- 元婴出窍（config/sect.js 的 CFG.chuqiao）：自动探索指定次数，期间可以继续修炼 ---------- */
    stopChuqiao(a, r) {
      const x = this.s.cq;
      if (x && x.map === a && (x.reg || 0) === r) { this.stopCq("结束出窍"); return this.after(); }
    },
    openChuqiao(a, r) {
      const s = this.s, C = CFG.chuqiao;
      if (!s.cqLearn) return this.log(`需先在宗门宝库兑换${C.NAME}。`, "sys");
      if (this.cqLeftToday() <= 0) return this.log("今天的出窍次数已用完。", "sys");
      if (!this.realmOK(C.REALM)) return this.log(`出窍需要${DATA.realmLabel(C.REALM)}。`, "sys");
      if (!this.isTrained(a, r)) return this.log("需先在此区域历练通过，才能出窍探索。", "sys");
      if (!this.regionOpen(a, r)) return;
      const max = this.cqLeftToday();
      this.modal(`<h2>元婴出窍 · ${DATA.regionName(a, r)}</h2>
        <p>神识强度 ${s.ssPow || 0}，今天还能出窍探索 ${max} 次；出窍期间可以继续修炼。开始时先扣次数，中途停止只扣已完成和正在进行的，剩下的返还。</p>
        <div class="line"><div>出窍次数<small>1 ~ ${max}</small></div><input id="cq-n" type="number" min="1" max="${max}" value="${max}" style="width:110px"></div>
        <div class="btns"><button class="primary" onclick="G.startChuqiao(${a},${r})">出窍</button><button onclick="G.closeModal()">取消</button></div>`);
    },
    startChuqiao(a, r, nAuto) {
      if (this.s.trib && !this.s.trib.result) return this.log("渡劫中，不能外出。", "sys");   // nAuto：自动任务直接给次数（不弹窗）
      if (!this.regionOk(a, r)) return this.log("该区域不存在。", "sys");
      if (!this.s.cqLearn) return this.log(`需先在宗门宝库兑换${CFG.chuqiao.NAME}。`, "sys");   // 和 openChuqiao 同样的条件：startChuqiao 是可直接调用的操作，不能只靠弹窗把关
      if (!this.realmOK(CFG.chuqiao.REALM)) return this.log(`出窍需要${DATA.realmLabel(CFG.chuqiao.REALM)}。`, "sys");
      if (!this.isTrained(a, r) || !this.regionOpen(a, r)) return this.log("需先在此区域历练通过，才能出窍探索。", "sys");
      const s = this.s, max = this.cqLeftToday(), k = Math.floor(+(nAuto || ($("#cq-n") && $("#cq-n").value) || 0)), n = Math.min(max, Number.isFinite(k) ? k : 0);
      if (!(n >= 1)) return;
      if (!nAuto) this.closeModal();
      if (s.cq) this.stopCq("更换");
      this.cqUse(n);   // 开始先扣次数，停止时返还没走的（stopCq）
      s.cq = { map: a, reg: r, once: false, cq: n, start: this.now(), step: 0, count: 0, loot: this.newLoot(), ev: [], last: "", plan: this.makePlan(CFG.explore, this.mapBonus(a)), ms: this.exploreMs() };
      if (!this.exReady()) { s.cq.rest = 1; this.log(`${this.exReadyTxt()}，先原地休养，恢复后自动开始出窍。`, "sys"); }
      this.exploreOpen = true; this.exInfo = "cq";
      this.log(`元婴出窍，前往${DATA.regionName(a, r)}探索 ${n} 次。`, "sys");
      this.after();
    },
    cqRun(fn) {
      const s = this.s, e = s.explore, l = s.lastRun;
      this._cqOther = !!(e && !e.rest);   // 探索也在走：每步恢复只算一次（由探索那边算）
      s.explore = s.cq || null; s.lastRun = s.lastCq || null; this._inCq = true;
      try { return fn(); } finally { this._inCq = false; this._cqOther = false; s.cq = s.explore || null; s.lastCq = s.lastRun || null; s.explore = e; s.lastRun = l; }
    },
    stopCq(why) { if (this.s.cq) this.cqRun(() => this.stopExplore(why)); },
    // 旧存档：出窍放在 s.explore 里的挪到 s.cq
    cqMigrate() { const s = this.s; if (s.explore && s.explore.cq && !s.cq) { s.cq = s.explore; s.explore = null; } },
    stopExplore(why) {
      const x = this.s.explore; if (!x) return;
      if (x.cq) { const back = Math.max(0, x.cq - x.count - (x.rest ? 0 : 1)); this.cqRefund(back); if (back) why += `，返还 ${back} 次出窍`; }   // 正在进行的这次扣除，剩下的返还
      if (x.lostWait) x.loot = this.newLoot();   // 已战败、还在等「探索失败」结算的这一步：本次收获已丢，停止 / 更换不能把它领走
      const got = this.giveLoot(x.loot, 1);
      this.log(`${why}，${x.mj !== undefined ? `离开${this.exName(x)}` : `共完成 ${x.count} 次探索`}${got ? "，本次收获 " + got : ""}。`, "sys");
      this.s.explore = null;
    },
    // 走一步：随机事件
    exploreStep() {
      const x = this.s.explore, a = x.map, r = x.reg || 0, mj = x.mj, mk = x.mk;
      if (!x.plan) x.plan = this.exPlan(x);
      if (x.step === 0 || !x.mp) x.mp = this.matPlan(x);   // 每次开始：定好本次药材 / 矿石总量
      const si = x.step, sm = () => this.stepMats(x, si);
      if (x.loot) { const k = this.incMul(x); if (k !== 1) x.loot.k = k; else delete x.loot.k; }
      const type = { n: "nothing", m: "monster", e: "elite", b: "boss", h: "herb", o: "ore" }[x.plan[x.step]] || "nothing";
      x.step++;
      // 每走一步恢复生命、法力（HEAL_STEP + 宗门秘法「斗血 / 斗灵」）；战斗回合中不恢复
      const st = this.stats(), H = this._inCq && this._cqOther ? { hp: 0, mana: 0 } : this.regenStep();
      this.s.hp = Math.min(st.hp, this.s.hp + st.hp * H.hp / 100 + (H.hpFlat || 0)); this.s.mana = Math.min(st.mana, this.s.mana + st.mana * H.mana / 100 + (H.manaFlat || 0));
      let t = "", c = "", bd = null;
      const roll = ev => mj !== undefined ? this.rollMj(x.loot, ev, mj, mk, x) : this.rollEvent(x.loot, ev, a);
      if (type === "herb" || type === "ore") {   // 什么都没得到时不显示「发现灵药 / 矿脉，获得 无」，当作普通一步
        const g = [roll(type === "herb" ? "herbEvent" : "oreEvent"), sm()].filter(Boolean).join("、");
        if (g) { t = type === "herb" ? `发现灵药，采得 ${g}` : `发现矿脉，挖得 ${g}`; c = "good"; }
        else t = (U.pick(DATA.exploreIdle) || "");
      }
      else if (type === "monster" || type === "elite" || type === "boss") {
        const kind = type === "monster" ? "normal" : type, m = mj !== undefined ? this.makeMjMob(mj, kind, mk) : this.makeMob(a, r, kind);
        m.a = a;
        // 离线补算（服务器后台 / 上线补算 / 停机后补算）：不打战斗，直接按胜利算（用户定）
        const res = this._autoWin ? { win: true, rounds: 0, auto: 1 } : this.battle(m, { foe: m.boss ? "boss" : m.elite ? "elite" : "mob", useSet: true, syDie: 1 }), tag = `${m.boss ? "【首领】" : m.elite ? "【精英】" : ""}${String(m.name).replace(/^精英·/, "")}`;
        if (res.win) { this.s.kills++; t = `遭遇${tag}，${res.auto ? "离线自动击败" : `${res.rounds}回合击败`}，获得 ${[this.rollMonsterLoot(x, m), sm()].filter(Boolean).join("、")}`; c = m.boss ? "gold" : ""; }
        else if (res.lose) { t = `遭遇${tag}，${res.timeout ? `${res.rounds} 回合未能击败，力竭重伤` : `第 ${res.rounds} 回合不敌重伤`}，本次探索收获全部遗失。${res.why}`; c = "bad"; }
        else { const g = sm(); t = `遭遇${tag}，缠斗 ${res.rounds} 回合，各自退去${g ? `，拾得 ${g}` : ""}`; }
        bd = res.detail;
      } else t = (U.pick(DATA.exploreIdle) || "");
      x.ev.unshift(bd ? { n: x.step, t, c, b: bd } : { n: x.step, t, c });   // b：完整战斗过程（点「详情」看）
      if (x.ev.length > this.exCfg(x).TIME) x.ev.length = this.exCfg(x).TIME;
      return c === "bad"; // 战败：本次提前结束
    },
    // 离线自动胜利补算（用户定：不逐只算怪，按平均数直接给掉落）：普通自动探索（不含历练、出窍、秘境、灵地、修炼设置要回来的）
    //   出窍（x.cq）同样按平均数；秘境 / 灵地每处只走一次：整处一次给掉落（不打战斗，exploreStepFast）（用户定）
    exAutoFast(x) { return !!this._autoWin && !!x && !x.once && !x.back && !x.rest && !x.lostWait; },
    // 按平均数给 N 次探索的掉落：灵石、灵识碎片、怪物 / 灵药 / 矿脉固定掉落、本次药材矿石总量，都按平均个数 × N（小数部分按几率进 1）
    exAvgLoot(x, N) {
      const E = CFG.explore, b = this.mapBonus(x.map) || {}, a = x.map, avg = v => this.cntAvg(v);
      const B = avg(E.BOSS), cnt = { monster: avg(E.MONSTERS) + (b.m || 0), elite: avg(E.ELITES) + (b.e || 0), boss: B, herbEvent: avg(E.HERB), oreEvent: avg(E.ORE) };
      const k = this.incMul(x), acc = {}, add = (name, v) => { if (v > 0) acc[name] = (acc[name] || 0) + v; };
      const mobs = cnt.monster + cnt.elite + B;
      if (mobs > 0) {
        const tot = Math.max(0, this.zoneStone(a, x.reg || 0)) * k * N;
        x.loot.stone += Math.floor(tot + Math.random());
        const lr = (CFG.drop.LSFRAG || {})[DATA.mobWn(a)] || [0, 0], fr = Math.floor((lr[0] + lr[1]) / 2 * N + Math.random());   // 灵识碎片按每次平均个数 × N（用户定 2026-12-15）
        if (fr > 0) (x.loot.sm = x.loot.sm || {}).lsfrag = (x.loot.sm.lsfrag || 0) + fr;
        this.s.kills += Math.round(mobs * N);
        // 精血：本区域首领掉，动态几率逐只判定
        const ji = DATA.jxOf(DATA.regionBoss(a, x.reg || 0));   // 动态几率：逐只首领判定（每掉一个当天几率下降）
        if (ji !== undefined && B > 0) { let nb = Math.floor(B * N + Math.random()); while (nb-- > 0) { const q = this.jxRoll(); if (q >= 0) { const key = DATA.smKey("jx", ji * 4 + q); (x.loot.sm = x.loot.sm || {})[key] = (x.loot.sm[key] || 0) + 1; } if (this.jxPct().every(p => p <= 0)) break; } }
      }
      for (const ev in cnt) { const f = DATA.mapFixed(a, ev); for (const name in f) add(name, avg(f[name] || [1, 1]) * cnt[ev] * N * k); }
      const D = this.exDrop(x.map, x.reg), pool = DATA.mapPool(this.matPoolMap(x));
      ["herb", "ore"].forEach(kk => { const L = pool[kk] || []; if (L.length && D[kk]) for (const name of L) add(name, avg(D[kk]) / L.length * N * k); });
      delete x.loot.k;
      for (const name in acc) { const n = Math.floor(acc[name] + Math.random()); if (n > 0) this.lootAdd(x.loot, name, n); }
    },
    // 离线自动胜利补算的一步：和 exploreStep 同样的掉落，不打战斗、不写事件文字；同一张图同一类怪只生成一次（只用来算掉落）
    exploreStepFast() {
      const x = this.s.explore, a = x.map, r = x.reg || 0;
      if (!x.plan) x.plan = this.exPlan(x);
      if (x.step === 0 || !x.mp) x.mp = this.matPlan(x);
      const si = x.step;
      if (x.loot) { const k = this.incMul(x); if (k !== 1) x.loot.k = k; else delete x.loot.k; }
      const c = x.plan[x.step]; x.step++;
      if (c === "h" || c === "o") { const ev = c === "h" ? "herbEvent" : "oreEvent"; if (x.mj !== undefined) this.rollMj(x.loot, ev, x.mj, x.mk, x); else this.rollEvent(x.loot, ev, a); this.stepMats(x, si); }   // 秘境 / 灵地按秘境的 extra 掉（同 exploreStep），不是 mapFixed(-1)
      else if (c === "m" || c === "e" || c === "b") {
        const kind = c === "m" ? "normal" : c === "e" ? "elite" : "boss", mj = x.mj, key = (mj !== undefined ? "mj" + (x.mk || "") + mj : a + "_" + r) + "_" + kind, M = this._awMob || (this._awMob = {});
        const m = M[key] || (M[key] = mj !== undefined ? this.makeMjMob(mj, kind, x.mk) : this.makeMob(a, r, kind)); if (mj === undefined) m.a = a;
        this.s.kills++; this.rollMonsterLoot(x, m); this.stepMats(x, si);
      }
    },
    // 生成一次探索的事件顺序（字符串，每个字符一步）：首领固定在最后一步
    // 怪物加成（普通 / 精英）：从凡界 8 图起，每 2 图普通 +1、每 5 图精英 +1，块数累加
    //   梯子位置 pos：凡界 8 图 = 1、9 图 = 2；仙 / 魔 / 冥 k 图 = 2 + k；神界 k 图 = 12 + k；普通加成 = ceil(pos / 2)，精英加成 = ceil(pos / 5)
    mobBonus(w, k) {
      if (!k || k < 1) return { m: 0, e: 0 };
      let pos = 0;
      if (w === "fan") pos = k - 7;
      else if (w === "xian" || w === "ming" || w === "mo") pos = k + 2;
      else if (w === "shen") pos = k + 12;
      if (pos < 1) return { m: 0, e: 0 };
      return { m: Math.ceil(pos / 2), e: Math.ceil(pos / 5) };
    },
    // 地图序号 a → 该地图的怪物加成（凡界 a + 1 图；四界按 DATA.worldMapIdx 里的界内序号）
    mapBonus(a) {
      const m = DATA.maps[a]; if (!m) return { m: 0, e: 0 };
      const w = m.w || "fan", idx = (DATA.worldMapIdx || {})[w] || [];
      return this.mobBonus(w, idx.indexOf(a) + 1);
    },
    // 秘境 / 灵地 / 宗门秘境的怪物加成：秘境按凡界发现图，灵地按分组界 + 发现图，宗门秘境按宗门所在地图
    mjBonus(i, k) {
      const d = this.mjDef(i, k); if (!d) return { m: 0, e: 0 };
      if (k === "ld") return this.mobBonus(d.w, (d.find.map || 0) + 1);
      if (k === "ys") return this.mapBonus(d.a);
      return this.mobBonus("fan", (d.find.map || 0) + 1);
    },
    makePlan(E = CFG.explore, bonus) {
      const T = E.TIME, b = bonus || { m: 0, e: 0 };
      const B = this.cntRoll(E.BOSS), list = [...Array(this.cntRoll(E.MONSTERS) + (b.m || 0)).fill("m"), ...Array(this.cntRoll(E.ELITES) + (b.e || 0)).fill("e"), ...Array(this.cntRoll(E.HERB)).fill("h"), ...Array(this.cntRoll(E.ORE)).fill("o")];
      while (list.length < T - B) list.push("n");
      list.length = T - B;
      for (let i = list.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [list[i], list[j]] = [list[j], list[i]]; }
      return list.join("") + "b".repeat(B);
    },
    // 地图每走一步的毫秒数 = STEP_SEC − 宗门秘法「神行」 − 出窍真诀（历练、自动探索、出窍、秘境、灵地走路都用这个，最少 STEP_MIN 秒）
    exploreMs() { const E = CFG.explore; if (DATA.isTest()) return 1000; return Math.round(Math.max(E.STEP_MIN || 0.5, (E.STEP_SEC || 1) - this.mifaBonus().explore - this.cqzjSec()) * 1000); },
    // 自动探索 / 出窍能否继续：生命 ≥ 战斗设置 goHp%且 法力 ≥ goMp%
    exGo() { const b = this.bsetGet(), st = this.stats(); return { hp: st.hp * Math.min(100, b.goHp || 0) / 100, mp: st.mana * Math.min(100, b.goMp || 0) / 100 }; },
    exReady() { const g = this.exGo(); return this.s.hp >= g.hp - 1e-6 && this.s.mana >= g.mp - 1e-6; },
    exReadyTxt() { const g = this.exGo(), b = this.bsetGet(); return this.s.hp < g.hp - 1e-6 ? `生命低于 ${U.num(b.goHp)}%` : `法力低于 ${U.num(b.goMp)}%`; },
    // 下一件事的时间（没有 = Infinity；休养中且已恢复 = 现在）
    exDueAt(x) {
      if (!x) return Infinity;
      if (x.rest) return this.exReady() ? this.now() : Infinity;
      const T = this.exCfg(x).TIME, W = (CFG.explore.END_WAIT || 0) * 1000, ms = x.ms || this.exploreMs();
      if (this.exAutoFast(x)) return x.start + T * ms + W;   // 离线自动胜利补算：整次走完才结算（按平均数给掉落）
      return x.lostWait ? x.start + (x.step + 1) * ms : x.step >= T ? x.start + T * ms + W : x.start + (x.step + 1) * ms;
    },
    // 推进到当前时间：探索（s.explore）和出窍（s.cq）按时间先后一件一件交替结算，生命、法力顺序正确
    advanceExplore() {
      const s = this.s; this.cqMigrate();
      // 渡劫中探索、出窍暂停（只结算到点开始渡劫那一刻），渡劫结束后整体顺延，不会在劫雷前就打怪掉血
      const tb = s.trib && !s.trib.result, pz = tb ? (s.trib.t0 || s.trib.start - CFG.trib.PRE_SEC * 1000) : null;
      if (!tb) this.exResume();
      for (let n = 0; n < 200000 && (s.explore || s.cq); n++) {
        const now = pz === null ? this.now() : Math.min(this.now(), pz), dE = s.explore && s.explore._pz != null ? Infinity : this.exDueAt(s.explore), dC = s.cq && s.cq._pz != null ? Infinity : this.exDueAt(s.cq);
        if (Math.min(dE, dC) > now) break;
        if (dE <= dC) this.exAdvance1(this.exAutoFast(s.explore) ? Math.min(now, dC) : dE); else this.cqRun(() => this.exAdvance1(this.exAutoFast(s.explore) ? Math.min(now, dE) : dC));
      }
      if (tb) for (const x of [s.explore, s.cq]) if (x && x._pz == null) x._pz = Math.min(this.now(), pz);
    },
    // 渡劫结束：暂停的探索 / 出窍按暂停时长顺延
    exResume() {
      const s = this.s, now = this.now();
      for (const x of [s.explore, s.cq]) if (x && x._pz != null) { x.start += Math.max(0, now - x._pz); delete x._pz; }
    },
    // 结算 s.explore 的一件事（休养恢复 / 走一步 / 结算一次），只处理到 limit 为止
    exAdvance1(limit) {
      const s = this.s;
      if (!s.explore) return;
      let x = s.explore; const T = this.exCfg(x).TIME, x0 = x, c0 = x.count, r0 = x.rest;
      let changed = false;
      if (!x.ms) x.ms = this.exploreMs();
      if (x.rest) {   // 探索 / 出窍：生命、法力低于「继续探索」设置时原地休养，恢复到了自动继续
        if (!this.exReady()) return;
        x.rest = 0; x.start = this.now(); x.step = 0; x.loot = this.newLoot(); x.ev = []; x.plan = this.exPlan(x); delete x.rs; delete x._lsTot; delete x._lsCum; delete x._lsGot;   // 灵识碎片每趟重新抽总数（不清会从第 2 趟起一直不掉）
        this.log(`生命、法力已恢复，继续${x.cq ? "出窍探索" : "自动探索"}。`, "sys"); changed = true;
      }
      const W = (CFG.explore.END_WAIT || 0) * 1000;   // 走完最后一步：先显示出来，固定再等 END_WAIT 秒才结算（「神行」不影响）
      const due = () => this.exAutoFast(x) ? x.start + T * x.ms + W : x.lostWait ? x.start + (x.step + 1) * x.ms : x.step >= T ? x.start + T * x.ms + W : x.start + (x.step + 1) * x.ms;
      for (let once = 0; s.explore && once < 1 && Math.min(limit, this.now()) >= due(); once++) {
        changed = true;
        const at = due();   // 这次结算的时间：下一次从这里开始
        // 战败：先把战败那一步显示出来，再等一步的时间才结算「探索失败」
        let lost = false;
        if (x.lostWait) { lost = true; x.lostWait = 0; }
        else if (x.step < T) {
          // 离线自动胜利补算（用户定：不逐只算怪，直接给掉落）：这一次的掉落一次性全部给出，不逐步、不打战斗，等本次时间到了照常结算
          if (this.exAutoFast(x)) {
            const run = T * x.ms + W, end = Math.min(limit, this.now()), first = x.start + run;
            if (end < first) break;   // 这一次还没到时间：等到时再一次给
            if (x.mj !== undefined || x.step > 0) { while (x.step < T) this.exploreStepFast(); const st = this.stats(); this.s.hp = st.hp; this.s.mana = st.mana; continue; }   // 秘境 / 灵地：这一处的掉落一次给齐；地图这一趟已经走了几步（在线走到一半转离线补算）：只补走剩下的步，不再按整趟平均数重复给已走过那几步的掉落
            let N = 1 + Math.floor((end - first) / run);   // 补算时间里一共走完几次
            if (x.cq) N = Math.max(1, Math.min(N, x.cq - x.count));   // 出窍：最多走到出窍次数
            this.exAvgLoot(x, N);
            for (let k = 1; k < N; k++) { this.rollSeedDrop(x); if (this.rollSsHerb) this.rollSsHerb(x); this.mjDiscover(x.map); }   // 每次结束时的几率掉落（种子、神识药材、发现秘境）照次数掷
            x.count += N - 1; x.start += (N - 1) * run; x.step = T;
            if (this._off && N > 1) { if (x.cq) this._off.cq.runs += N - 1; else this._off.exRuns += N - 1; }
            const st = this.stats(); this.s.hp = st.hp; this.s.mana = st.mana;
            continue;
          }
          if (this.exploreStep()) x.lostWait = 1; continue; }
        if (x.step >= T || lost) {
          // 结算本次
          x.count++;
          if (lost) x.loot = this.newLoot();   // 战败：只丢本次收获（物品 + 灵石），不扣身上灵石
          else if (!x.once && x.mj === undefined) this.rollSeedDrop(x);   // 地图探索 / 出窍走完：几率掉种子（config/garden.js SEED_DROP）
          else if (x.mj !== undefined && !x.mk) this.rollLgSeed(x);   // 金丹及以上秘境：几率掉灵果种子（config/garden.js LINGGUO）
          if (!lost && this.rollSsHerb) this.rollSsHerb(x);   // 神识功法药材（元魂果、凝魂芝，config/shenshi.js HERB_DROP）
          const got = this.giveLoot(x.loot, 1);
          x.last = `${x.once ? "历练" : x.mj !== undefined ? "探索" : `${x.cq ? "出窍" : "探索"}${DATA.regionName(x.map, x.reg || 0)}`}${lost ? `（第 ${x.step} 步战败，提前结束）` : ""}：${got || "一无所获"}`;   // 出窍显示「出窍地图·域：…」，探索保持「探索地图·域：…」（用户定 2026-12-12）
          this.log(x.mj !== undefined ? this.exName(x) + x.last : x.last, lost ? "bad" : "gold");
          // 保存这一次的全部事件，结束后也能查看（含失败那一步）
          s.lastRun = { title: x.mj !== undefined || x.once ? `${this.exName(x)} · ${x.last}` : x.last, ev: x.ev.slice(), bad: lost };   // 自动探索的记录本身已带地图名·域，不用再拼
          this.exHistAdd(s.lastRun, x);   // 全部信息：服务器保存最近 20 条
          if (x.mj !== undefined) { if (!this.mjFinish(x, lost)) break; x = s.explore; continue; }   // 秘境：每处只走一次，一键探索接着走下一处
          if (!lost) this.mjDiscover(x.map);   // 地图走完一次：有几率发现秘境（凡界）/ 灵地（四界）
          if (x.once) { // 历练只走一次；走完且未战败 = 通过，解锁该区域自动探索
            const key = this.regionKey(x.map, x.reg || 0);
            if (!lost && DATA.maps[x.map].w !== "fan" && this.xjGxAdd) { const g = CFG.xingjun.CONTRIB_RUN || 0; if (g) { this.xjGxAdd(x.map, g); this.log(`${this.xjGxName(x.map)} +${g}`, "gold"); } }   // 四界地图：完成一次历练得本图贡献（config/xingjun.js）
            if (!lost && !s.trainedR.includes(key)) { s.trainedR.push(key); this.log(`${DATA.regionName(x.map, x.reg || 0)}历练通过！已可自动探索。`, "gold"); }
            else if (lost) this.log("历练失败，提升实力后再来。", "bad");
            s.explore = null; break;
          }
          if (x.cq && x.count >= x.cq) {   // 元婴出窍：探索够次数就回来
            this.log(`出窍探索 ${x.count} 次已完成。`, "gold");
            s.explore = null; break;
          }
          if (x.back) {   // 修炼设置：灵气已足，本次探索结束后回来修炼（cultivate.js cultSetCheck）
            if (s.cultSet) s.cultSet.went = false;
            s.explore = null; this.log("本次探索结束，继续修炼", "sys"); if (this.cultBackLog) this.cultBackLog(); break;
          }
          if (!this.exReady()) {   // 生命 / 法力低于战斗设置的「继续探索」：原地休养，恢复到了再继续
            this.log(`${this.exReadyTxt()}，原地休养，恢复后自动继续（已探索 ${x.count} 次）。`, "bad");
            x.rest = 1; x.step = 0; x.loot = this.newLoot(); x.ev = []; delete x._lsTot; delete x._lsCum; delete x._lsGot; break;   // 本次收获已丢，灵识碎片的累计一起清掉，恢复后重走这一趟重新抽
          }
          x.start = at; x.ms = this.exploreMs(); x.step = 0; x.loot = this.newLoot(); x.ev = []; x.plan = this.exPlan(x); delete x.rs; delete x._lsTot; delete x._lsCum; delete x._lsGot;   // 灵识碎片每趟重新抽总数
        }
      }
      // 离线自动胜利补算：中途一步只改生命法力和本次收获（不影响属性），只在一次探索结算 / 休养切换时才让属性缓存失效（提速）
      if (changed && (!this._autoWin || s.explore !== x0 || x0.count !== c0 || x0.rest !== r0)) this.dirty();
    },
    /* ---------- 秘境（config/mijing.js）、灵地（config/lingdi.js）：共用一套，k = "mj" 秘境（默认）/ "ld" 灵地 ---------- */
exCfg(x) { return x && x.mj !== undefined ? this.mjCfg(x.mk) : CFG.explore; },
    exPlan(x) { return x && x.mj !== undefined ? this.makePlan(this.exCfg(x), this.mjBonus(x.mj, x.mk)) : this.makePlan(this.exCfg(x), x ? this.mapBonus(x.map) : undefined); },
    exName(x) { return x.mj !== undefined ? this.mjLabel(x.mk) + "·" + this.mjDef(x.mj, x.mk).name : DATA.regionName(x.map, x.reg || 0); },
    mjCfg(k) { return k === "ld" ? CFG.lingdi : k === "ys" ? this.ysMjCfg() : CFG.mijing; },
    mjLabel(k) { return k === "ys" ? "宗门秘境" : k === "ld" ? DATA.nmPick(CFG.names.mjLabel, "ld", "秘境") : DATA.nmPick(CFG.names.mjLabel, "mj", "秘境"); },   // 名字在 config/names.js 的 mjLabel
    mjDef(i, k) { return this.mjCfg(k).list[i]; },
    mjToday() { return this.bjDay(); },   // 秘境 / 灵地每天次数：北京时间 0 点重置
    // 秘境 / 灵地存档（换日自动清空今天的次数）
    mjState(k) {
      const s = this.s, key = k === "ld" ? "ld" : k === "ys" ? "ysm" : "mj", m = s[key] || (s[key] = { found: [], trained: [], day: "", used: {} }), t = this.mjToday();
      if (m.day !== t) { m.day = t; m.used = {}; }
      return m;
    },
    mjLeft(i, k) { return Math.max(0, (this.mjCfg(k).DAILY || 1) - (this.mjState(k).used[i] || 0)); },
    // 地图走完一次：凡界地图 → 秘境（find.map = 凡界地图序号）；四界地图 → 灵地（仙冥魔神任一界第 find.map 张）
    //   每处在这张地图能发现、还没发现的按 find.chance% 判定，一次最多发现一处（秘境、灵地各算）
    mjDiscover(a) {
      for (const k of ["mj", "ld"]) {
        const C = this.mjCfg(k); if (!C || !C.list) continue;
        const m = this.mjState(k);
        for (let i = 0; i < C.list.length; i++) {
          const d = C.list[i], M = DATA.maps[a] || {}, at = k === "ld" ? (M.w && M.w !== "fan" && d.find && M.wi === d.find.map ? a : -1) : d.find && d.find.map;
          if (m.found.includes(i) || !d.find || at !== a || Math.random() * 100 >= (d.find.chance || 0)) continue;
          m.found.push(i);
          this.log(k === "ld" ? `探得秘境消息：发现${(DATA.worlds.find(w => w.id === d.w) || {}).name || ""}秘境「${d.name}」！可在 仙冥魔神任一地图 → 灵地 进入。`
            : `探得秘境消息：发现「${d.name}」（需${DATA.realmLabel(d.realm)}）！可在 历练 → 秘境 进入。`, "gold");
          break;
        }
      }
    },
    // 秘境 / 灵地怪物：属性在 js/data/mobs.js 按 config/mobs.js 生成
    makeMjMob(i, kind, k) {
      if (k === "ys") { const d = this.mjDef(i, k); return this.makeMob(d.a, DATA.regionCount - 1, kind); }   // 宗门秘境：所在地图北域的怪
      const d = this.mjDef(i, k), b = DATA.mobMeet(d, kind), wn = k === "ld" && d && d.w ? ((DATA.worlds.find(o => o.id === d.w) || {}).name || "凡界") : k === "ys" ? DATA.mobWn(d.a) : DATA.mobWn(d && d.find ? d.find.map : d && d.drops), v = (x, k) => x * DATA.mobRnd(k, wn, kind);   // 灵地按所在界，凡界秘境按「秘境」
      const pick = kind === "boss" ? -1 : Math.floor(Math.random() * d.monsters.length), name = kind === "boss" ? d.bossName : (kind === "elite" ? "精英·" : "") + d.monsters[pick];
      const img = `${k === "ld" ? "ld" : "mj"}${i}_${pick + 1}`;   // 秘境 / 灵地怪物图：img/mob/mj第几处_序号.webp（0 = 首领，1~4 = monsters 顺序），灵地 ld 开头
      return this.addMagic({ name, img, rw: wn, Lm: d.L, kind, boss: kind === "boss", elite: kind === "elite", elKey: kind === "boss" ? `${k === "ld" ? "ld" : "mj"}:${i}` : "",
        hp: v(b.hp, "hp"), atk: v(b.atk, "atk"), def: v(b.def, "def"), speed: v(b.speed, "speed"), hit: v(b.hit, "hit"), dodge: v(b.dodge, "dodge"), mana: v(b.mana, "mana"), res: b.resEl || b.res, manaBr: b.manaBr, L: b.L, crit: b.crit }, kind);
    },
    // 秘境 / 灵地掉落：extra 必掉 / 几率掉落（药材矿石总量见 CFG.dropTotal，按步分配，stepMats）
    //   秘境借用 drops 那张凡界地图；灵地借用发现地图（这一界的药材矿石表）
    rollMj(loot, ev, i, k, x) {
      const d = this.mjDef(i, k), EL = ((x || {}).mpK || {}).el || {};
      if (k === "ys") return "";   // 宗门秘境：神通碎片 / 药材矿石按总量分到各步（matPlan / stepMats）
      const got = [];   // 随机药材矿石按 CFG.dropTotal 总量分到各步（stepMats），灵元也在 stepMats（一次合计）；这里只掉 extra
      if (ev === "boss" && !k && d.realm === CFG.chuqiao.LU_MJ_REALM && CFG.chuqiao.LU_DROP > 0) { const t = this.lootAdd(loot, DATA.smName("lu"), CFG.chuqiao.LU_DROP); if (t) got.push(t); }   // 金丹期秘境首领必掉养神露
      if (ev === "boss" && k === "ld" && this.bmStoneDrop) { const t = this.bmStoneDrop(loot, i); if (t) got.push(t); }   // 本命熔炼石（config/benming.js）
      for (const it of (d.extra || {})[ev] || []) {
        if (Math.random() * 100 >= (it.chance || 0)) continue;
        const nn = it.n || [1, 1], n = U.rand(nn[0], nn[1]); if (n <= 0) continue;
        if (it.item === DATA.smName("kj")) {   // 空间晶核：一次秘境最多 1 个，不吃地图收益倍率
          const key = DATA.smKey("kj"); loot.sm = loot.sm || {}; if (loot.sm[key] > 0) continue; loot.sm[key] = (loot.sm[key] || 0) + 1; got.push(`${DATA.smName("kj")}×1`); continue;
        }
        const sm = DATA.smByName(it.item), t = this.lootAdd(loot, it.item, n, sm ? EL[sm.k] : undefined); if (t) got.push(t);   // 耀石 / 灵晶：只出本次抽中的几种属性
      }
      return got.filter(Boolean).join("、");
    },
    // 按名字把东西记进 loot：火髓 / 专用材料 / 药材矿石 / 自定义物品
    //   耀石 / 灵晶：名字是「耀石」「灵晶」（没写属性）每个随机一种属性
    lootAdd(loot, name, n, fts) {   // fts：耀石 / 灵晶 / 灵元 没写属性时只从这几种属性里随机（属性序号数组）
      if (loot.k !== undefined && loot.k !== 1) { n = Math.floor(n * loot.k + Math.random()); if (n <= 0) return ""; }   // 地图收益倍率（incMul，exploreStep 写进 loot.k）
      if (name === DATA.HX) { loot.hx = (loot.hx || 0) + n; return `${DATA.HX}×${n}`; }
      const sm = DATA.smByName(name);
      if (sm) {
        loot.sm = loot.sm || {};
        if (!(DATA.SM_GRADED.includes(sm.k) && sm.ft === undefined)) { const key = DATA.smKey(sm.k, sm.ft); loot.sm[key] = (loot.sm[key] || 0) + n; return `${DATA.smName(sm.k, sm.ft)}×${n}`; }
        const cnt = {};
        const nk = ((CFG.mijing.items[sm.k] || {}).names || DATA.elements).length;
        for (let j = 0; j < n; j++) { const key = DATA.smKey(sm.k, fts && fts.length ? U.pick(fts) : Math.floor(Math.random() * nk)); loot.sm[key] = (loot.sm[key] || 0) + 1; cnt[key] = (cnt[key] || 0) + 1; }
        return Object.keys(cnt).map(key => `${DATA.smName(sm.k, DATA.smParse(key).ft)}×${cnt[key]}`).join("、");
      }
      const m = DATA.matByName[name];
      if (m) { const key = m.kind + "|" + name; (loot.mats[key] = loot.mats[key] || { kind: m.kind, name, g: m.g, n: 0 }).n += n; return `${name}×${n}`; }
      if (this.cuDef(name)) { loot.cu = loot.cu || {}; loot.cu[name] = (loot.cu[name] || 0) + n; return `${name}×${n}`; }
      return "";
    },
    mjCanEnter(i, k) { const d = this.mjDef(i, k); return !!d && this.mjState(k).found.includes(i) && this.r() >= d.realm && this.mjLeft(i, k) > 0; },
    // 开始走一处秘境 / 灵地（扣今天的次数）；x = 正在走的探索（一键探索接着走）
    mjStart(i, once, queue, x, k) {
      const s = this.s;
      const st = this.mjState(k), d = this.mjDef(i, k); st.used[i] = (st.used[i] || 0) + 1;
      const n = { map: -1, reg: 0, mj: i, once: !!once, queue: queue || [], start: x ? x.start + x.step * x.ms : this.now(), step: 0, count: 0, loot: this.newLoot(), ev: [], last: "", plan: this.makePlan(this.mjCfg(k), this.mjBonus(i, k)), ms: this.exploreMs() };
      if (k === "ld" || k === "ys") n.mk = k;
      s.explore = n;   // 本次结果一直保留到下一次结算
      this.log(`进入${this.mjLabel(k)}「${d.name}」${once ? "历练" : "探索"}（期间无法修炼）。`, "sys");
      return true;
    },
    // 历练 / 探索一处秘境 / 灵地
    toggleMj(i, once, k) {
      const s = this.s, x = s.explore, L = this.mjLabel(k);
      if (x && x.mj === i && (x.mk || "mj") === (k || "mj")) { this.stopExplore(once ? "放弃历练" : "停止探索"); return this.after(); }
      if (k === "ys") return this.log("宗门秘境请从隐世宗门进入。", "sys");   // 宗门秘境每次进入要扣好感度（ysEnterMj），不能从这里绕过
      const d = this.mjDef(i, k), m = this.mjState(k);
      if (!d || !m.found.includes(i)) return;
      if (!this.realmOK(d.realm)) return;
      if (!once && !m.trained.includes(i)) return this.log(`需先历练通过这处${L}，才能自动探索。`, "sys");
      if (this.mjLeft(i, k) <= 0) return this.log(`这处${L}今天已经进过了。`, "sys");
      if (s.trib && !s.trib.result) return this.log("渡劫中，不能外出。", "sys");
      if (x) this.stopExplore("更换");
      this.mjStart(i, once, null, null, k); this.exploreOpen = true; this.exInfo = "ex"; this.after();
    },
    // 一键探索：今天还没进过、已历练通过的秘境 / 灵地依次自动探索；k = "all" 凡界秘境 + 四界秘境一起（世界页「秘境探索」）
    //   队列项：数字 = 同一种（x.mk），"mj:序号" / "ld:序号" = 指定种类
    mjQ(e, k) { if (typeof e === "string") { const [kk, i] = e.split(":"); return { k: kk === "ld" ? "ld" : undefined, i: +i }; } return { k, i: e }; },
    mjAllList(k) {
      const ks = k === "all" ? ["mj", "ld"] : [k]; const out = [];
      for (const kk of ks) { const kx = kk === "ld" ? "ld" : undefined, m = this.mjState(kx);
        m.found.filter(i => m.trained.includes(i) && this.mjCanEnter(i, kx)).sort((a, b) => a - b).forEach(i => out.push((kx || "mj") + ":" + i)); }
      return out;
    },
    mjAll(k) {
      const s = this.s, list = this.mjAllList(k);
      if (!list.length) return this.log(`没有可以探索的秘境（要已发现、已历练通过、今天还没进过）。`, "sys");
      if (s.trib && !s.trib.result) return this.log("渡劫中，不能外出。", "sys");
      if (s.explore) this.stopExplore("更换");
      const f = this.mjQ(list[0]); this.mjStart(f.i, false, list.slice(1), null, f.k); this.exploreOpen = true; this.exInfo = "ex"; this.after();
    },
    // 秘境 / 灵地走完一处：历练通过记下；一键探索接着下一处。返回 true = 还在继续
    mjFinish(x, lost) {
      const s = this.s, k = x.mk, m = this.mjState(k), name = this.mjDef(x.mj, k).name, L = this.mjLabel(k);
      if (x.once) {
        if (!lost && !m.trained.includes(x.mj)) { m.trained.push(x.mj); this.log(`${L}「${name}」历练通过！以后可以自动探索。`, "gold"); }
        else if (lost) this.log(`${L}历练失败，提升实力后再来。`, "bad");
      }
      const q = (x.queue || []).filter(e => { const o = this.mjQ(e, k); return this.mjCanEnter(o.i, o.k); });
      if (lost || !q.length) { s.explore = null; if (x.queue && x.queue.length && lost) s.lastRun.title += "；战败，一键探索停止"; return false; }
      const nx = this.mjQ(q[0], k);
      // 秘境与出窍可同时进行（用户定，和普通探索一样）
      if (!this.mjStart(nx.i, false, q.slice(1).map(e => typeof e === "string" ? e : (k || "mj") + ":" + e), x, nx.k)) { s.explore = null; if (x.queue && x.queue.length) s.lastRun.title += "；一键探索停止"; return false; }
      return true;
    },
    stopNow() { const x = this.s.explore; if (x) this.stopExplore(x.once ? "放弃历练" : "停止探索"); this.after(); },
    stopCqNow() { this.stopCq("结束出窍"); this.after(); },
    // 一处秘境 / 灵地的一行（历练 / 探索按钮）
    mjRow(i, k) {
      const s = this.s, m = this.mjState(k), d = this.mjDef(i, k), x = s.explore, ka = k === "ld" ? ",'ld'" : "";
      const lock = !this.realmOK(d.realm), ok = m.trained.includes(i), left = this.mjLeft(i, k), on = x && x.mj === i && (x.mk || "mj") === (k || "mj");
      return `<div class="line"><div>${k === "ld" ? DATA.li("img/hall_lingdi.png") : ""}${this._mjModal ? (k === "ld" ? (DATA.worlds.find(w => w.id === d.w) || {}).name || "" : (DATA.worlds.find(w => w.id === "fan") || {}).name || "凡界") + " · " : ""}${d.name}${k === "ld" ? "" : `<span class="tag">需${DATA.realmLabel(d.realm)}</span>`}<small>首领 ${d.bossName} · ${ok ? "已通过历练" : "未历练"} · ${left > 0 ? `今天还能进 ${left} 次` : "今天已进过"}</small></div>
          ${lock ? `<button class="sm" disabled>境界不足</button>` : `<div><button class="sm ${on && x.once ? "on" : ""}" ${this._mjModal ? `data-refresh="openMjList"` : ""} onclick="G.toggleMj(${i},true${ka})" ${on ? "" : left > 0 ? "" : "disabled"}>${on && x.once ? "停止" : "历练"}</button>
          <button class="sm ${on && !x.once ? "on" : ""}" ${this._mjModal ? `data-refresh="openMjList"` : ""} onclick="G.toggleMj(${i},false${ka})" ${on ? "" : ok && left > 0 ? "" : "disabled"}>${on && !x.once ? "停止" : "探索"}</button></div>`}</div>`;
    },
    mjReady(k) { const m = this.mjState(k); return m.found.filter(i => m.trained.includes(i) && this.mjCanEnter(i, k)).length; },
    mijingView() {
      const m = this.mjState(), L = CFG.mijing.list, ready = this.mjReady();
      const rows = m.found.slice().sort((a, b) => a - b).map(i => this.mjRow(i)).join("");
      return `<div class="card"><h3>凡界${this.mjLabel("mj")}<small>已发现 ${m.found.length} / ${L.length}</small></h3>
        ${rows || `<p class="desc">还没有发现秘境。在凡界地图历练、自动探索时，有几率探得秘境消息。</p>`}
        ${m.found.length ? `<div class="btns"><button class="primary" ${this._mjModal ? `data-refresh="openMjList"` : ""} onclick="G.mjAll()" ${ready ? "" : "disabled"}>一键探索（${ready} 处）</button></div>` : ""}</div>`;
    },
    // 灵地：在仙冥魔神任一地图的「灵地」里显示四界全部已发现的灵地（按界分组）
    // 灵地同一界里的顺序：按发现地图，同一张图按列表顺序
    ldOrd(i) { const d = ((CFG.lingdi || {}).list || [])[i] || {}; return ((d.find || {}).map || 0) * 1000 + i; },
    lingdiView() {
      const m = this.mjState("ld"), L = (CFG.lingdi || {}).list || [], ready = this.mjReady("ld");
      const groups = ["xian", "ming", "mo", "shen"].map(w => {
        const ids = m.found.filter(i => L[i] && L[i].w === w).sort((a, b) => this.ldOrd(a) - this.ldOrd(b)); if (!ids.length) return "";
        const all = L.filter(d => d.w === w).length, wn = (DATA.worlds.find(o => o.id === w) || {}).name || w;
        return `<p class="desc"><b>${wn}</b> · 已发现 ${ids.length} / ${all}</p>` + ids.map(i => this.mjRow(i, "ld")).join("");
      }).join("");
      return `<div class="card"><h3>四界${this.mjLabel("ld")}<small>已发现 ${m.found.filter(i => L[i]).length} / ${L.length}</small></h3>
        ${groups || `<p class="desc">还没有发现四界秘境。在仙界、冥界、魔界、神界的地图历练、自动探索时，有几率探得秘境消息。</p>`}
        ${m.found.length ? `<div class="btns"><button class="primary" ${this._mjModal ? `data-refresh="openMjList"` : ""} onclick="G.mjAll('ld')" ${ready ? "" : "disabled"}>一键探索（${ready} 处）</button></div>` : ""}</div>`;
    },
    // 世界页「秘境探索」：已发现的凡界秘境 + 四界秘境列成一行一处（同 自动探索 / 元婴出窍），底部 一键探索 / 关闭
    //   一键探索 = 全部已发现、已历练通过、今天还没进过的依次自动探索；每处每天一次（config/mijing.js、lingdi.js 的 DAILY）
    openMjList() {
      const rows = [];
      { const m = this.mjState(); m.found.slice().sort((a, b) => a - b).forEach(i => rows.push(this.mjRow(i))); }
      { const m = this.mjState("ld"), L = (CFG.lingdi || {}).list || [];
        m.found.filter(i => L[i]).sort((a, b) => ["xian", "ming", "mo", "shen"].indexOf(L[a].w) - ["xian", "ming", "mo", "shen"].indexOf(L[b].w) || this.ldOrd(a) - this.ldOrd(b)).forEach(i => rows.push(this.mjRow(i, "ld"))); }
      this._mjModal = true; let h; try { h = rows.join(""); } finally { this._mjModal = false; }
      const n = this.mjAllList("all").length;
      this.modal(`<h2>秘境探索</h2>
        <div class="row small"><span>已发现 ${rows.length} 处 · 今天可一键探索 ${n} 处</span></div>
        <div class="runlist mj-modal">${h || `<p class="desc" style="text-align:center">还没有发现秘境。</p>`}</div>
        <div class="btns"><button class="primary" data-refresh="openMjList" onclick="G.mjAll('all')" ${n ? "" : "disabled"}>一键探索</button><button onclick="G.closeModal()">关闭</button></div>`);
    },
    setExploreOpen(v) { if (!v && this._exRaf) { if (typeof cancelAnimationFrame !== "undefined") cancelAnimationFrame(this._exRaf); clearTimeout(this._exRaf); this._exRaf = 0; } this.exploreOpen = v; this.render(); },
    // 信息框显示哪个：cq 出窍 / ex 探索（没选过时：正在走的那个，都没有就探索）
    exInfoTab() { const s = this.s; return this.exInfo === "cq" || this.exInfo === "ex" ? this.exInfo : s.cq && !s.explore ? "cq" : "ex"; },
    // 六界图：整张插画 + 各界竖条名牌（位置 % 写在 ATLAS_POS；没开放的变暗）
    atlasView() {
      const P = { tianwai: [50, 12], shen: [50, 29.5], xian: [50, 47.5], fan: [50, 86], mo: [21, 62], ming: [79, 62] };
      const tags = DATA.worlds.map(w => { const p = P[w.id]; if (!p) return "";
        const open = w.open !== false && (this.worldOpen(w.id) || w.id === "fan"), cur = (this.worldId || "fan") === w.id;
        const sub = w.open === false ? "未开放" : "";   // 不显示「需某境界」「当前」
        return `<button class="atag${open ? "" : " dim"}${cur ? " cur" : ""}" style="left:${p[0]}%;top:${p[1]}%" onclick="${w.open === false ? "G.log('机缘暂未开放，敬请期待。','sys')" : `G.setWorld('${w.id}')`}"><b>${w.name}</b>${sub ? `<small>${sub}</small>` : ""}</button>`; }).join("");
      const s = this.s, ln = (x, cq) => x ? `<p onclick="G.setExInfo('${cq ? "cq" : "ex"}',1)"><i>${cq ? "出窍中" : x.once ? "历练中" : "探索中"}</i>${this.exName(x)}</p>` : "";
      const top = `<div class="atl-l"><div class="atl-btns"><button class="pill" onclick="G.openRunList('cq')">元婴出窍</button><button class="pill" onclick="G.openRunList('ex')">自动探索</button></div>${ln(s.cq, true)}${ln(s.explore, false)}</div>
        <div class="atl-r"><button class="pill" onclick="G.openMjList()">秘境探索</button><button class="pill" onclick="G.setExInfo('${s.cq && !s.explore ? "cq" : "ex"}',1)">探索信息</button></div>
`;   // 战斗设置、其他设置在修炼页顶部「设置」里
      return `<div class="atlas"><img src="img/map/atlas.webp?v=2" alt="">${tags}${top}</div>` + this.exOverlay();
    },
    // 一界的地图卷轴：按境界从低到高排（仙界、魔界、神界倒过来，第一张在最下面），图左右交替，旁边竖写图名；凡界最后加秘境
    mapScroll(wid, idx, ex) {
      const fan = wid === "fan";
      const rows = idx.map((a, i) => {
        const m = DATA.maps[a], img = fan ? "fan" + Math.min(8, i) : wid + (i % 3), flip = !fan && Math.floor(i / 3) % 2;
        const lockR = !this.realmOK(DATA.mapLockReq(a)), lockU = !lockR && !this.mapUnlocked(a), run = ex === a;
        const sub = lockR ? "需" + DATA.realmLabel(DATA.mapLockReq(a)) : lockU ? "未开启" : run ? "探索中" : "";   // 不显示「第几重」
        return `<div class="wsi ${i % 2 ? "r" : "l"}${lockR || lockU ? " lock" : ""}${run ? " cur" : ""}" onclick="G.setMapSel(${a})">
          <img src="img/map/is_${img}.webp" alt=""${this.isWH(img)}${flip ? ` style="transform:scaleX(-1)"` : ""}><div class="wsn"><b style="height:${[...m.name].length * 1.45 + 1.2}em">${m.name}</b>${sub ? `<small>${sub}</small>` : ""}</div></div>`; });
      const mj = fan ? (n => `<div class="wsi ${idx.length % 2 ? "r" : "l"}${ex === "mj" ? " cur" : ""}" onclick="G.setMapSel('mj')"><img src="img/map/is_mj.webp" alt=""><div class="wsn"><b style="height:${[...this.mjLabel("mj")].length * 1.45 + 1.2}em">${this.mjLabel("mj")}</b><small>${ex === "mj" ? "探索中" : n ? `已发现 ${n} 处` : "未发现"}</small></div></div>`)(this.mjState().found.length) : "";
      const list = this.mapRev(wid) ? rows.slice().reverse() : rows;
      return `<div class="wscroll ws-${wid}" style="background-image:url(img/map/bg_${wid}.webp)">${list.join("")}${mj}</div>`;
    },
    // 探索信息浮层：夹在顶部花纹和底部 6 个按钮之间（game.js exovFit），底部 出窍信息 / 探索信息 / 全部信息 / 关闭；「跟随最新」时停在最上面的最新一条（game.js render）
    exOverlay() {
      if (!this.exploreOpen) return "";
      const s = this.s, tab = this.exInfoTab(), x = tab === "cq" ? s.cq : s.explore, last = tab === "cq" ? s.lastCq : s.lastRun, run = x && !x.rest && x.ev;
      // 匀速播放：本地指针一步一步出，不跟服务器推送/挂钟走；服务器一批推来、手机定时器被节流也不会攒在一起忽快忽慢
      let list = run ? x.ev : last ? last.ev : [], src = run ? (tab === "cq" ? "cqcur" : "cur") : (tab === "cq" ? "cqlast" : "last"), shownStep = x ? x.step : 0, skip = 0;   // ev 最新在前：跳过前 skip 条还没到点的，详情按原下标
      if (run && x.ms > 0 && x._pz == null && !x.lostWait && this.dispNow) {
        const LAG = 600, ms = x.ms, key = tab + ":" + x.start;
        if (!this._exShown) this._exShown = {};
        let p = this._exShown[key];
        if (!p) p = this._exShown[key] = { n: 0, nextAt: x.start + LAG + ms };
        if (x.step - p.n > 20) { p.n = x.step; p.nextAt = this.dispNow() + ms; }   // 落后太多（切回来/后台回来）：直接跳到最新，不用等半天追
        if (p.n < x.step && this.dispNow() >= p.nextAt) { p.n++; p.nextAt = this.dispNow() + ms; }   // 到点出一行：一次只进一步，下一步在现在 +ms 后出（不能 +=ms，落后时 nextAt 在过去会连着几帧追出来）
        shownStep = Math.min(p.n, x.step);
        skip = list.findIndex(e => !(e.n > shownStep)); if (skip < 0) skip = list.length;
        this._exNextAt = p.n < x.step ? p.nextAt : 0;
        if (p.n < x.step && !this._exRaf) {   // 还有没出的已结算步：rAF 逐帧等到点再重绘
          const loop = () => {
            this._exRaf = 0;
            if (!this.exploreOpen || this._stopped) return;
            if (this.dispNow() >= (this._exNextAt || 0)) { this.render(); return; }
            this._exRaf = requestAnimationFrame(loop);
          };
          this._exRaf = typeof requestAnimationFrame !== "undefined" ? requestAnimationFrame(loop) : setTimeout(() => { this._exRaf = 0; if (this.exploreOpen) this.render(); }, Math.max(30, (this._exNextAt || this.dispNow()) - this.dispNow()));
        }
      }
      const title = x ? `${tab === "cq" ? "出窍中" : x.once ? "历练中" : "探索中"} · ${this.exName(x)}` : last ? last.title : tab === "cq" ? "出窍信息" : "探索信息";
      const T = x ? this.exCfg(x).TIME : 0, left = x && !x.rest ? Math.max(0, Math.ceil((x.start + T * (x.ms || 1000) - (x._pz != null ? x._pz : this.now())) / 1000 + (CFG.explore.END_WAIT || 0))) : 0;
      const sub = x ? [x.rest ? "休养中" : `第 ${U.fix(Math.min(shownStep, T))} / ${T} 步 · 剩余 ${U.cd(left, 1)}`, x.cq ? `已完成 ${x.count} / ${x.cq} 次` : x.count !== undefined && !x.once ? `已完成 ${x.count} 次` : ""].filter(Boolean).join(" · ") : "";
      const st = this.stats(), H = this.regenStep(), hpR = st.hp * H.hp / 100 + (H.hpFlat || 0), mpR = st.mana * H.mana / 100 + (H.manaFlat || 0);
      const vit = `<div class="exov-st"><span>生命 ${U.fmt(s.hp)} / ${U.fmt(st.hp)}</span><span>法力 ${U.fmt(s.mana)} / ${U.fmt(st.mana)}</span><span>每步恢复 生命 ${U.fmt(Math.floor(hpR))} · 法力 ${U.fmt(Math.floor(mpR))}</span></div>`;
      const btn = (k, n) => `<button class="${tab === k ? "on" : ""}" onclick="G.setExInfo('${k}',1)">${n}</button>`;
      return `<div class="exov"><div class="exov-head"><div><b class="${!x && last && last.bad ? "q5" : ""}">${title}</b>${sub ? `<small>${sub}</small>` : ""}${vit}</div>
        <div class="exov-r"><button class="sm${this.exFollow === false ? "" : " on"}" onclick="G.setExFollow()">${this.exFollow === false ? "☐" : "☑"} 跟随最新</button>
        ${x ? `<button class="sm" onclick="${tab === "cq" ? "G.stopCqNow()" : "G.stopNow()"}">${tab === "cq" ? "停止出窍" : x.once ? "放弃历练" : "停止探索"}</button>` : ""}</div></div>
        <div class="exov-log explore-log" id="exov-log">${list.slice(skip).map((e, i) => this.evLine(e, src, i + skip)).join("") || `<p>${x ? "出发……" : tab === "cq" ? "还没有出窍结果。" : "还没有探索结果。"}</p>`}</div>
        <div class="exov-tabs">${btn("cq", "出窍信息")}${btn("ex", "探索信息")}<button onclick="G.openExHist()">全部信息</button><button onclick="G.setExploreOpen(false)">关闭</button></div></div>`;
    },
    setExInfo(k, keep) { if (!keep && this.exploreOpen && this.exInfoTab() === k) this.exploreOpen = false; else { this.exploreOpen = true; this.exInfo = k; } this.render(); },
    // 探索信息一行：战斗事件后面带「详情」按钮
    evLine(e, src, i) { return `<p class="${e.c}">${e.n ? `<b>第${e.n}步</b> ` : ""}${e.t}${e.b ? ` <button class="sm" onclick="G.showBattle('${src}',${i})">详情</button>` : ""}</p>`; },
    // 全部信息：探索、出窍、历练、秘境每次结束记一条，战斗（实力测试除外）在服务器 playBattle 里记，天劫在 trib.js endTrib 记；
    //   放进 s.histQ，服务器取走存 hist 表（最近 20 条），客户端打开时用 /api/hist 读
    exHistAdd(r, x) {
      const s = this.s, k = !x ? "探索" : x.mj !== undefined ? this.mjLabel(x.mk) : x.once ? "历练" : x.cq ? "出窍" : "探索";
      (s.histQ || (s.histQ = [])).push({ at: this.now(), k, title: r.title, bad: !!r.bad, ev: r.ev.slice() });
    },
    async openExHist(k) {
      if (k === undefined) {   // 打开时从服务器读最近 20 条
        this.exHistSel = -1;
        this.modal(`<h2>全部信息</h2><p class="desc">读取中…</p><div class="btns"><button onclick="G.closeModal()">关闭</button></div>`);
        try { this._hist = (await API.req("hist")).list || []; } catch (e) { this._hist = []; this.log("读取全部信息失败：" + e.message, "bad"); }
      } else this.exHistSel = this.exHistSel === k ? -1 : k;
      const h = this._hist || [], sel = this.exHistSel, z = n => String(n).padStart(2, "0");
      const tm = t => { const d = new Date(t); return `${z(d.getMonth() + 1)}-${z(d.getDate())} ${z(d.getHours())}:${z(d.getMinutes())}`; };
      this.modal(`<h2>全部信息<small style="color:#8c7e66;font-size:12px;margin-left:6px">最近 ${h.length} 条</small></h2>
        ${h.length ? h.map((r, i) => `<div class="line" style="align-items:center"><div class="${r.bad ? "q5" : ""}" style="font-size:13px">${r.k ? `<span class="tag">${r.k}</span> ` : ""}${r.title}<small>${r.at ? tm(r.at) : ""}</small></div><button class="sm ${sel === i ? "on" : ""}" style="flex-shrink:0" onclick="G.openExHist(${i})">${sel === i ? "收起" : "详细"}</button></div>
          ${sel === i ? `<div class="explore-log">${(r.ev || []).map((e, j) => this.evLine(e, "h" + i, j)).join("")}</div>` : ""}`).join("") : "<p>还没有记录。</p>"}
        <div class="btns"><button onclick="G.closeModal()">关闭</button></div>`);
    },
    setMapSel(a) { this.wsSave(); this.mapSel = a; this.mapPage = true; this.hallSel = null; this.render(); this.viewScroll(0); },   // a = 地图序号，"mj" = 秘境

    /* ---------- 坊市：丹药 装备 功法 药材 矿石 ----------
     * 丹药、装备：content/items.js 的 ITEMS.shop，只卖练气品质
     * 功法：凡界坊市功法（config/gongfa.js 的 shop），灵石购买，买下即学会第 1 层
     * 药材、矿石：凡界地图会掉的（config/drops.js），售价 = 出售价 × CFG.price.SHOP_MAT */
    setShopTab(t) { this.shopTab = t; this.render(); },
    setShopStar(n) { this.shopStar = n; this.render(); },
    shopList() {
      const g = 0, list = [];   // 只卖练气品质
      for (const x of ITEMS.shop) {
        if (!x || (x.realm !== undefined && this.r() < x.realm)) continue;
        if (x.kind === "pill" && DATA.pills[x.type]) list.push({ kind: "pill", type: x.type, g, price: DATA.shopPrice(x.price || DATA.pillPrice(x.type, g)), tab: "pill" });
        else if (x.kind === "eq" && DATA.eqSlots6.includes(x.slot)) list.push({ kind: "eq", slot: x.slot, price: DATA.shopPrice(x.price), tab: "eq" });
      }
      return list;
    },
    shopItemName(it) { return it.kind === "pill" ? `${DATA.realms[it.g]}·${DATA.pills[it.type].name}` : DATA.forgeEqName(it.slot, 0); },
    openShopBuy(i) {
      const it = this.shopList()[i]; if (!it) return;
      const max = Math.min(9999, Math.floor((this.s.stone || 0) / Math.max(1, it.price)));
      this.buyModal({ title: `购买${this.shopItemName(it)}`, icon: DATA.li(it.kind === "pill" ? DATA.pillIcon(it.type) : DATA.iconImg("eq_" + it.slot)), name: this.shopItemName(it), sub: `${U.fmt(it.price)} 灵石/${it.kind === "pill" ? "枚" : "件"}`, ok: "购买", cost: it.price, cur: "灵石", have: this.s.stone, max, call: n => this.buy(i, n) });
    },
    openShopMat(kind, g) {
      const c = this.shopMatPrice(kind, g), max = Math.min(9999, Math.floor((this.s.stone || 0) / Math.max(1, c)));
      this.buyModal({ title: `购买${DATA.matName(kind, g)}`, icon: DATA.li(DATA.matImg(kind, g)), name: DATA.matFull(kind, g), sub: `${U.fmt(c)} 灵石/个 · 已有 ${U.fmt(this.countMat(kind, g))}`, ok: "购买", cost: c, cur: "灵石", have: this.s.stone, max, call: n => this.buyMat(kind, g, n) });
    },
    buy(i, n = 1) {
      const it = this.shopList()[i]; if (!it) return;
      n = Math.min(Math.floor(+n), 9999); if (!(n >= 1)) return this.after();   // 小数向下取整，负数/0 不买；一次最多 9999 件（一整组背包堆叠，防超大数逐件循环卡死服务器）
      let k = 0;
      for (; k < n; k++) {
        if (this.s.stone < it.price) { this.log("灵石不足。", "sys"); break; }
        if (it.kind === "eq" && this.bagFull() && this.mailboxList().length >= this.MAILBOX_MAX) { this.log(`背包和传音都满了（传音最多 ${this.MAILBOX_MAX} 件），先领取或整理再买。`, "sys"); break; }   // 装备每件占一条传音，再买会把传音里最早的挤掉 = 花了灵石东西却丢了（2026-12-25 审查修）
        const ok = it.kind === "pill" ? this.addPill(it.type, it.g) : this.addEquip(DATA.rollForged(it.slot, 0)); // 头盔~吊坠：一阶炼器装备（随机属性）
        if (!ok) break;
        this.s.stone -= it.price;
      }
      if (k) this.log(`购买成功 ×${k}。`, "good");
      this.after();
    },
    // 坊市药材、矿石
    shopMatPrice(kind, g) { return DATA.shopPrice(Math.max(1, Math.ceil(DATA.matPrice(kind, g) * (CFG.price.SHOP_MAT || 15)))); },
    buyMat(kind, g, n) {
      if (kind !== "herb" && kind !== "ore") return;   // 乱传 kind 会按矿石给、按 0 价算（刷灵石）
      n = Math.min(9999, Math.floor(n || +($("#shop-n") && $("#shop-n").value) || 1));
      const names = kind === "herb" ? DATA.herbs : DATA.ores;
      if (n <= 0 || !DATA.fanMats().has(names[g])) return;
      const c = this.shopMatPrice(kind, g) * n;
      if (this.s.stone < c) return this.log(`灵石不足，需要 ${U.fmt(c)}。`, "sys");
      if (!this.addMat(kind, names[g], g, n)) return;
      this.s.stone -= c; this.shopN = n;
      this.log(`购买${DATA.matFull(kind, g)} ×${U.fmt(n)}，灵石 -${U.fmt(c)}。`, "good"); this.after();
    },
    // 坊市功法：买下即学会第 1 层
    buyGongfa(id) {
      const g = DATA.skillInfo(id);
      if (!g || g.src !== "shop" || this.hasGongfa(id)) return;
      if (!this.realmOK(g.sect.reqRealm)) return this.log(`境界不足，需要${DATA.realmLabel(g.sect.reqRealm)}。`, "sys");
      if (this.s.stone < g.cost) return this.log("灵石不足。", "sys");
      if (!this.lqCan("gf", id)) return;   // 学习队列
      if (!this.lsCheck(id)) return;   // 神识（shenshi.js）
      this.s.stone -= g.cost; this.startGfLearn(id); this.after();
    },
    // 仙魔冥神坊市 / 功德司功法：坊市 = 灵石 + 本图贡献，功德司 = 功德
    jieCur(a) { return DATA.maps[a] && DATA.maps[a].w === "shen" ? "yuanli" : "merit"; },   // 神界愿力祠用愿力，其他界功德司用功德
    jieCurName(a) { return this.jieCur(a) === "yuanli" ? "愿力" : "功德"; },
    learnJieGf(id) {
      const g = DATA.skillInfo(id), s = this.s;
      if (!g || (g.src !== "jshop" && g.src !== "gd") || (g.sect && g.sect.old) || this.hasGongfa(id)) return;   // 神界旧 6~10 星（sect.old）不出售
      if (!this.realmOK(g.sect.reqRealm)) return this.log(`境界不足，需要${DATA.realmLabel(g.sect.reqRealm)}。`, "sys");
      if (!this.lqCan("gf", id)) return;   // 学习队列
      if (!this.lsCheck(id)) return;   // 神识（shenshi.js）
      if (g.src === "gd") { const ck = this.jieCur(g.sect.map); if ((s[ck] || 0) < g.cost) return this.log(`${this.jieCurName(g.sect.map)}不足。`, "sys"); s[ck] -= g.cost; }
      else {
        if (s.stone < g.cost) return this.log("灵石不足。", "sys");
        if (this.xjGxOf(g.sect.map) < g.gx) return this.log(`${this.xjGxName(g.sect.map)}不足。`, "sys");
        s.stone -= g.cost; this.xjGxAdd(g.sect.map, -g.gx);
      }
      this.startGfLearn(id); this.after();
    },
    // 功德司上古丹：本界第 i 张图卖 i 阶（config/alchemy.js 的 SHANGGU）
    sgDanList(a) {
      const S = CFG.alchemy.SHANGGU || {}, w = DATA.maps[a].w, cat = (S.WORLD_CAT || {})[w], g = (DATA.worldMapIdx[w] || []).indexOf(a);
      if (!cat || g < 0) return [];
      return Object.keys(DATA.dans).filter(t => DATA.danCat(t) === cat && !DATA.danYs(t) && ((CFG.alchemy.recipes[t] || {}).val || [])[g] !== undefined).map(type => ({ type, g, cost: ((w === "shen" && S.SHEN_MERIT ? S.SHEN_MERIT : S.MERIT) || [])[g] || 0 }));   // 含 6 种抗性丹；神界价格单独
    },
    // 四界功德司丹方：第 i 张地图（0 起）学本界 i 阶丹方，功德 = DATA.danGdCost(i)
    gdRecipeList(a) {
      const S = CFG.alchemy.SHANGGU || {}, w = (DATA.maps[a] || {}).w, cat = (S.WORLD_CAT || {})[w], g = (DATA.worldMapIdx[w] || []).indexOf(a);
      if (!cat || g < 0) return [];
      return Object.keys(DATA.recipes).filter(t => DATA.danCat(t) === cat && !DATA.danYs(t) && DATA.recipeHas(t, g) && !DATA.danSectX(t)).map(type => ({ type, g, cost: CFG.alchemy.recipes[type].gdCost !== undefined ? CFG.alchemy.recipes[type].gdCost : DATA.danGdCost(g, w === "shen") }));   // gdCost 单独定价的丹方（如悟真丹）不受 GD_RECIPE 通用计价影响
    },
    learnGdRecipe(a, type) {
      const s = this.s, o = DATA.jieGfOf("gd", a), d = this.gdRecipeList(a).find(x => x.type === type); if (!o || !d) return;
      const key = type + "|" + d.g;
      if (s.recipes.includes(key)) return this.log("已经学会了。", "sys");
      if (s.bag.some(x => x && x.t === "dfb" && x.type === type && x.g === d.g)) return this.log("背包里已经有这张丹方了。", "sys");
      if (!this.realmOK(o.reqRealm)) return this.log(`境界不足，需要${DATA.realmLabel(o.reqRealm)}。`, "sys");
      const ck = this.jieCur(a); if ((s[ck] || 0) < d.cost) return this.log(`${this.jieCurName(a)}不足。`, "sys");
      s[ck] -= d.cost; const where = this.bagPutOrMail({ t: "dfb", type, g: d.g });   // 兑换到背包（满时进传音），在背包里学习
      this.log(`兑换了${DATA.danName(type, d.g)}丹方，放入${where === "mail" ? "传音" : "背包"}，可在背包里学习。`, "good"); this.after();
    },
    openSgDan(a, type) {
      const s = this.s, d = this.sgDanList(a).find(x => x.type === type); if (!d) return;
      const ck = this.jieCur(a), max = Math.min(9999, Math.floor((s[ck] || 0) / Math.max(1, d.cost)));
      this.buyModal({ title: `购买${DATA.danName(type, d.g, 1)}`, icon: DATA.danImg(DATA.danIcon(type), DATA.danCls(type, d.g), "li"), name: DATA.danName(type, d.g, 1), sub: `${U.fmt(d.cost)} ${this.jieCurName(a)}/枚 · 已服 ${DATA.danLimit(type, d.g, 1) - this.danLeft(type, d.g, 1)} / ${DATA.danLimit(type, d.g, 1)}`, ok: "购买", cost: d.cost, cur: this.jieCurName(a), have: s[ck] || 0, max, call: n => this.buySgDan(a, type, n) });
    },
    buySgDan(a, type, n) {
      const s = this.s, o = DATA.jieGfOf("gd", a), d = this.sgDanList(a).find(x => x.type === type); if (!o || !d) return;
      if (!this.realmOK(o.reqRealm)) return this.log(`境界不足，需要${DATA.realmLabel(o.reqRealm)}。`, "sys");
      const ck = this.jieCur(a); n = Math.min(9999, Math.floor(+n), Math.floor((s[ck] || 0) / d.cost)); if (n <= 0) return this.log(`${this.jieCurName(a)}不足。`, "sys");
      if (!this.addDan(type, d.g, n, 1)) return;
      s[ck] -= d.cost * n; this.log(`购得${DATA.danName(type, d.g, 1)} ×${n}。`, "good"); this.after();
    },
    // 四界坊市（含神界神市）分类：杂物 / 药材 / 矿石 / 功法；功德司（含神界愿力祠）：杂物 / 丹方 / 丹药 / 功法；不属于这几类的都放杂物（用户定）
    jieTabs(kind) { return kind === "gd" ? [["misc", "杂物"], ["rec", "丹方"], ["dan", "丹药"], ["gf", "功法"]] : [["misc", "杂物"], ["herb", "药材"], ["ore", "矿石"], ["gf", "功法"]]; },
    jieTabOf(kind) { const T = this.jieTabs(kind), v = kind === "gd" ? this.gdTab : this.jsTab; return T.some(x => x[0] === v) ? v : T[0][0]; },
    setJieTab(kind, t) { if (kind === "gd") this.gdTab = t; else this.jsTab = t; this.render(); if (this.viewScroll) this.viewScroll(0); },
    jieShopView(kind, a) {
      if (!DATA.jieGfOf(kind, a)) return "";
      const t = this.jieTabOf(kind), tabs = `<div class="sub-tabs">${this.jieTabs(kind).map(([k, n]) => `<button class="${t === k ? "active" : ""}" onclick="G.setJieTab('${kind}','${k}')">${n}</button>`).join("")}</div>`;
      if (t === "herb" || t === "ore") return tabs + this.jsMatView(a, t);
      return tabs + this.jieGfView(kind, a, t);
    },
    jieGfView(kind, a, part = "gf") {
      const s = this.s, o = DATA.jieGfOf(kind, a); if (!o) return "";
      const lock = !this.realmOK(o.reqRealm), gd = kind === "gd", ck = this.jieCur(a), cn = this.jieCurName(a), cur = s[ck] || 0;
      const gAll = DATA.gfTypesOf(o.src, o.star).map(ty => [DATA.gongfaInfo(DATA.gongfaId(o.id, ty.id)), ty]);
      this.gfSideFix(gAll.map(x => x[0]));
      const gfl = gAll.filter(([g]) => this.gfSideOk(g)).map(([g, ty]) => { const has = this.hasGongfa(g.id);
        const poor = gd ? cur < g.cost : s.stone < g.cost || this.xjGxOf(a) < g.gx;
        return [has, `<div class="line"><div>${DATA.skillIco(g)}《${g.name}》<span class="tag">${g.star}星</span><span class="tag">${g.el.name}</span><span class="tag">${ty.name}</span><small>每层${g.label} +${U.num(g.perLv)}${g.label2 ? ` · ${g.label2} +${U.num(g.perLv2)}` : ""} · ${gd ? `${U.fmt(g.cost)} ${cn}` : `${U.fmt(g.cost)} 灵石 · ${U.fmt(g.gx)} 贡献`} · 学习 ${U.dur(DATA.gfLearnMin(g.star) * 60)}</small></div>
          ${lock && !has ? `<button class="sm" disabled>境界不足</button>` : this.gfLearnBtn(g, `G.learnJieGf('${g.id}')`, poor)}</div>`]; });
      const todo = l => l.filter(x => !x[0]).map(x => x[1]).join(""), rows = todo(gfl);
      const dans = gd ? this.sgDanList(a).map(d => { const r = DATA.dans[d.type], poor = cur < d.cost;
        return `<div class="line"><div>${DATA.danImg(DATA.danIcon(d.type), DATA.danCls(d.type, d.g), "li")}${DATA.danName(d.type, d.g, 1)}<small>${r.label} +${U.num(DATA.danVal(d.type, d.g, 1))} · 已服 ${DATA.danLimit(d.type, d.g, 1) - this.danLeft(d.type, d.g, 1)} / ${DATA.danLimit(d.type, d.g, 1)} · ${U.fmt(d.cost)} ${cn}</small></div>
          ${lock ? `<button class="sm" disabled>境界不足</button>` : `<button class="sm" onclick="G.openSgDan(${a},'${d.type}')" ${poor ? "disabled" : ""}>购买</button>`}</div>`; }).join("") : "";
      const recs = gd ? this.gdRecipeList(a).map(d => { const key = d.type + "|" + d.g, has = s.recipes.includes(key);
        return [has, `<div class="line"><div>${DATA.danImg(DATA.danIcon(d.type), DATA.danCls(d.type, d.g), "li")}《${DATA.danName(d.type, d.g)}》<span class="tag">${DATA.recipeEffect(d.type, d.g)}</span>
          <small>${this.matsText(DATA.danRecipe(d.type, d.g))}<br>${U.fmt(d.cost)} ${cn}</small></div>
          ${has ? `<button class="sm" disabled>已学会</button>` : s.bag.some(x => x && x.t === "dfb" && x.type === d.type && x.g === d.g) ? `<button class="sm" disabled>已在背包</button>` : lock ? `<button class="sm" disabled>境界不足</button>` : `<button class="sm" onclick="G.learnGdRecipe(${a},'${d.type}')" ${cur < d.cost ? "disabled" : ""}>兑换</button>`}</div>`]; }) : [];
      const shenW = (DATA.maps[a] || {}).w === "shen", fruit = gd && !shenW ? (c => `<div class="card"><h3>${DATA.smName("wdg")}</h3><div class="line"><div>${DATA.li(DATA.smIcon("wdg"))}${DATA.smName("wdg")}<small>洞府悟道室悟道用 · ${c} 功德/个 · 已有 ${U.fmt(this.smCount("wdg"))}</small></div>
        <button class="sm" onclick="G.openWdFruit(${a})" ${(s.merit || 0) < c ? "disabled" : ""}>购买</button></div></div>`)(this.wdFruitCost(a)) : "";
      if (part === "misc") {   // 杂物：坊市 = 炼丹 / 炼器 / 聚灵心得；功德司 = 悟道果、本命法宝图纸（神界愿力祠另有愿力兑换）
        const misc = gd ? (shenW ? this.sjShopCard(a) : "") + fruit + this.bmMifaCard(a) : `<div class="card">${this.xdRows("js", a, "dan")}</div><div class="card">${this.xdRows("js", a, "qi")}</div><div class="card">${this.xdRows("js", a, "jl")}</div>`;
        return (misc || `<div class="card"><p class="desc">暂无货品。</p></div>`) + (gd ? U.doneCard([this.bmMifaRow(a)]) + this.lzGdCard(a) : this.zqJsCard(a));   // 仙界坊市 / 神界神市：阵旗图纸；仙冥魔功德司 / 神界愿力祠：仙品 / 神品灵珠图纸
      }
      if (part === "rec") return this.lqBar("dan") + (todo(recs) ? `<div class="card"><h3>丹方</h3>${todo(recs)}</div>` : `<div class="card"><p class="desc">${recs.length ? "丹方都兑换了。" : "暂无丹方。"}</p></div>`) + U.doneCard(recs);
      if (part === "dan") return dans ? `<div class="card"><h3>上古丹<small>${cn} ${U.fmt(cur)}</small></h3>${dans}</div>` : `<div class="card"><p class="desc">暂无丹药。</p></div>`;
      return this.lqBar("gf") + this.gfSideWrap(gAll.map(x => x[0]), (this.gfSide === "done" ? U.doneCard(gfl) || `<div class="card"><p class="desc">还没有学会的功法。</p></div>` : `<div class="card"><h3>${o.name}<small>${gd ? `${cn} ${U.fmt(cur)}` : `灵石 ${U.fmt(s.stone)} · ${this.xjGxName(a)} ${U.fmt(this.xjGxOf(a))}`}</small></h3>${rows || `<p class="desc">这一类都学会了。</p>`}</div>`));   // 已学会的功法在左侧类型栏右边（用户定）
    },
    // 管理员：网页里更新游戏（服务器拉取 GitHub 最新代码，完成后刷新页面）
    async webUpdate() {
      if (this.updating || !(await this.ask("从 GitHub 拉取最新代码并重启存档服务？在线玩家会短暂断线并重连。"))) return;
      this.updating = true; this.render();
      try { await API.adminUpdate(); } catch (e) { this.updating = false; this.log("更新失败：" + e.message, "bad"); return this.render(); }
      const t0 = Date.now(), poll = async () => {
        try { const j = await API.adminInfo(); this.adminInfo = j;
          if (/更新完成|失败|error/i.test(j.log || "") && Date.now() - t0 > 3000) { this.updating = false; this.log(/更新完成/.test(j.log) ? "游戏已更新，点「刷新页面」载入新版本。" : "更新出错，看下面的输出。", /更新完成/.test(j.log) ? "gold" : "bad"); return this.render(); }
        } catch (e) {}   // 存档服务重启的几秒连不上，继续等
        if (Date.now() - t0 > 120000) { this.updating = false; this.log("等待超时，稍后刷新页面看看。", "bad"); return this.render(); }
        this.render(); setTimeout(poll, 3000);
      };
      setTimeout(poll, 3000);
    },
    shopView() {
      const s = this.s, t = this.shopTab || "pill";
      const tabs = `<div class="sub-tabs">${[["pill", "丹药"], ["eq", "装备"], ["gf", "功法"], ["herb", DATA.matKinds.herb], ["ore", DATA.matKinds.ore]].map(([k, n]) =>
        `<button class="${t === k ? "active" : ""}" onclick="G.setShopTab('${k}')">${n}</button>`).join("")}</div>`;
      if (t === "pill" || t === "eq") {
        const rows = this.shopList().map((it, i) => {
          if (it.tab !== t) return "";
          const name = this.shopItemName(it);
          const desc = it.kind === "pill" ? `修炼速度 +${Math.round(DATA.pillPct(it.type, it.g))}%，${DATA.pills[it.type].dur}次修炼` : `${DATA.slots[it.slot]} · 2 条主属性 + 1~5 条附加属性（颜色随机）`;
          const img = it.kind === "pill" ? DATA.pillIcon(it.type) : DATA.iconImg("eq_" + it.slot);
          return `<div class="line"><div>${DATA.li(img)}${name}<small>${desc}</small></div><div>
            <button class="sm" onclick="G.openShopBuy(${i})" ${s.stone < it.price ? "disabled" : ""}>${U.fmt(it.price)}</button></div></div>`;
        }).join("");
        return tabs + `<div class="card"><h3>${t === "pill" ? "丹药" : "装备"}<small>练气期货品 · 灵石 ${U.fmt(s.stone)}</small></h3>${rows || `<p class="desc">暂无货品。</p>`}</div>`;
      }
      if (t === "gf") {
        const star = this.shopStar || 1, N = DATA.SHOP_GF_PREFIX.length;
        const srcs = DATA.shopSources.filter(o => o.star === star), lock = !this.realmOK(srcs[0] ? srcs[0].reqRealm : 0);
        const line = g => { const has = this.hasGongfa(g.id);
          const desc = g.kind === "sp" ? `${g.el.name}系 · ${this.spellDmgTxt(g)} · 耗法力 ${U.fmt(g.mana)}` : `每层${g.label} +${U.num(g.perLv)}${g.label2 ? ` · ${g.label2} +${U.num(g.perLv2)}` : ""}`;
          return [has, `<div class="line"><div>${DATA.skillIco(g)}《${g.name}》<span class="tag">${g.star}星</span><span class="tag">${g.kind === "sp" ? "法术" : g.type.name}</span><small>${desc} · ${U.fmt(g.cost)} 灵石 · 学习 ${U.dur(DATA.gfLearnMin(g.star) * 60)}</small></div>
            ${lock && !has ? `<button class="sm" disabled>境界不足</button>` : this.gfLearnBtn(g, `G.buyGongfa('${g.id}')`, s.stone < g.cost)}</div>`]; };
        return tabs + `<div class="room-grid" style="grid-template-columns:repeat(${N + 1},1fr)">${Array.from({ length: N }, (_, i) => `<button class="${star === i + 1 ? "active" : ""}" onclick="G.setShopStar(${i + 1})">${i + 1}星</button>`).join("")}${this.lqQBtn("gf")}</div>` +   // 星级一行 + 队列按钮（用户定）
          (cards => this.gfSideFix(cards.flatMap(c => c.gs)) && this.gfSideWrap(cards.flatMap(c => c.gs), U.doneCards(cards.map(({ o, gs }) => ({ head: `<h3>${o.name}<span class="tag">${DATA.elById[o.el].name}</span></h3>`, rows: gs.filter(g => this.gfSideOk(g)).map(line) }))) || `<div class="card"><p class="desc">${this.gfSide === "done" ? "还没有学会的功法" : "这一类都学会了"}。</p></div>`))(
            srcs.map(o => ({ o, gs: DATA.gfTypesOf("shop", o.star).filter(ty => !ty.sectOnly).map(ty => DATA.gongfaInfo(DATA.gongfaId(o.id, ty.id))).concat([DATA.spellInfo(DATA.spellId(o.id, o.el))]) })));
      }
      const names = t === "herb" ? DATA.herbs : DATA.ores, fan = DATA.fanMats();
      return tabs + `<div class="card"><h3>${DATA.matKinds[t]}<small>凡界地图产出 · 灵石 ${U.fmt(s.stone)}</small></h3>
` +
        names.map((n, g) => { if (!fan.has(n)) return ""; const c = this.shopMatPrice(t, g);
          return `<div class="line"><div>${DATA.li(DATA.matImg(t, g))}${DATA.matFull(t, g)}<small>${U.fmt(c)} 灵石/个 · 已有 ${U.fmt(this.countMat(t, g))}</small></div>
            <button class="sm" onclick="G.openShopMat('${t}',${g})" ${s.stone < c ? "disabled" : ""}>购买</button></div>`; }).join("") + `</div>`;
    },

    /* ---------- 钱庄（CFG.player.BANK，只有管理员可见、可用）----------
     * s.bank = { dep 存款, at 存款上次结息时间, ln: [借款…], day 上次扣款处理的扣款日序号（bankDayN，北京 20 点换日）, blk 扣款失败的北京日期 }
     * 借款 = 分期：每期 本金 ÷ 天数 + 剩余本金 × 日利率：{ p 本金, n 天数（期数，1~MAX_DAYS）, a 每期本息, k 已还期数, d0 借款当天的北京日序号 }
     *   每天北京时间晚上 8 点自动扣到期的本息（当天借的第二天晚上 8 点扣第 1 期）；灵石不够没扣成 → 当天（b.blk = 今天）不能元婴出窍、自动探索，正在进行的也停下；手动把欠的期数还清即解除
     *   也可以手动提前还当期本息（k + 1）。最多借：剩余本金合计 ≤ (大境界序号 + 1) × LOAN_PER_REALM（凡人不能借）（2026-12-03 用户定）
     */
    bankCfg() { return Object.assign({ DEP_RATE: 0.0002, LOAN_RATE: 0.0012, LOAN_FEE: 0.01, LOAN_PER_REALM: 1e8, MAX_DAYS: 300 }, (CFG.player || {}).BANK || {}); },
    bjDayN(t) { return Math.floor(((t === undefined ? this.now() : t) + 8 * 3600000) / 86400000); },   // 北京日序号（0 点换日）
    // 钱庄扣款日序号（2026-12-07 用户定：每天北京时间晚上 8 点扣款）：= 最近一次已过的北京 20 点所在那天的北京日序号。
    //   借款 d0 仍记借款当天的北京日序号（0 点换日），到期期数 = bankDayN() - d0：当天借的当晚 8 点不扣，第二天晚上 8 点扣第 1 期
    bankDayN(t) { return Math.floor(((t === undefined ? this.now() : t) - 12 * 3600000) / 86400000); },
    bankObj() { const s = this.s, b = s.bank = s.bank || { dep: 0, at: this.now() }; if (!Array.isArray(b.ln)) b.ln = [];
      if (b.loan > 0) { b.ln.push({ p: Math.ceil(b.loan), n: 1, a: Math.ceil(b.loan), k: 0, d0: this.bjDayN() }); } delete b.loan;   // 旧版不分期的欠款：改成 1 天期
      if (b.day === undefined) b.day = this.bankDayN();
      // 手续费：每笔借款一次性 LOAN_FEE；旧借款（没有 fe）补收，灵石不够的记 fo（欠手续费），之后先扣它（2026-12-03 用户定）
      const F = +this.bankCfg().LOAN_FEE || 0;
      for (const L of b.ln) if (L.fe === undefined) { L.fe = Math.ceil(L.p * F); L.fo = L.fe; L.foD = this.bankDayN(); const x = Math.min(L.fo, Math.floor(this.s.stone || 0)); if (x > 0) { this.s.stone -= x; L.fo -= x; }
        if (!this.silent) this.log(`钱庄补收借款手续费 ${U.fmt(L.fe)} 灵石${L.fo > 0 ? `（还欠 ${U.fmt(L.fo)}）` : ""}。`, "sys"); this.dirty(); }
      return b; },
    bankFeePay(L) { let t = 0; for (const k of ["fo", "li"]) { if (!(L[k] > 0)) continue; const x = Math.min(L[k], Math.floor(this.s.stone || 0)); if (x > 0) { this.s.stone -= x; L[k] -= x; t += x; } } return t; },   // 先还欠的手续费，再还欠息产生的利息
    bankEx(L) { return (L.fo > 0 ? L.fo : 0) + (L.li > 0 ? L.li : 0); },   // 欠手续费 + 欠息的利息
    // 到期没还的利息，从第二天起每天按借款日利率复利计息（离线也算，2026-12-05 用户定；本金已按期计息，不再加）。to：算到哪天（北京日序号）
    bankLiAccrue(L, to) { const r = +this.bankCfg().LOAN_RATE || 0, from = L.liD === undefined ? L.d0 : L.liD; let li = L.li || 0;
      for (let x = from + 1; x <= to; x++) { li *= 1 + r; const dueBy = Math.min(L.n, x - 1 - L.d0);
        for (let j = L.k; j < dueBy; j++) { const it = Math.max(0, (L.p - L.p / L.n * j) * r - (j === L.k ? L.pp || 0 : 0)); li += it * r; } }
      L.li = Math.ceil(li - 1e-6); L.liD = to; if (!(L.li > 0)) delete L.li; },
    // 存款结息：按天复利（不足一天按比例）
    bankSettle() {
      const b = this.bankObj(), C = this.bankCfg(), now = this.now(), d = Math.max(0, (now - (b.at || now)) / 86400000);
      if (d > 0 && b.dep > 0) b.dep *= Math.pow(1 + (+C.DEP_RATE || 0), d);
      b.at = now; return b;
    },
    // 当期本息 = 本金 ÷ 天数 + 剩余本金 × 日利率（等额本金，越还越少；2026-12-03 用户定）
    bankPer(L) { const r = +this.bankCfg().LOAN_RATE || 0; return Math.ceil(L.p / L.n + this.bankBal(L) * r); },
    bankAmt(p, n) { return this.bankPer({ p, n, k: 0 }); },   // 第 1 期   // 每期本息 = 本金 ÷ 天数 + 本金 × 日利率（利息按借款本金算，2026-12-03 用户定：1 亿 30 天 = 3333334 + 50000）
    bankNeed(L) { return Math.max(0, this.bankPer(L) - (L.pp || 0)); },   // 当期还差多少（pp：探索收益已抵扣的部分）
    // 欠款合计：欠的手续费 + 已到期没还的本息
    bankOwed() { const b = this.s.bank; if (!b || !Array.isArray(b.ln)) return 0; let t = 0;
      for (const L of b.ln) { t += this.bankEx(L); const d = this.bankDue(L); if (d > 0) { const c = Object.assign({}, L); for (let i = 0; i < d; i++) { t += this.bankNeed(c); c.k++; c.pp = 0; } } } return t; },
    // 用 v 灵石抵扣欠款（先手续费，再到期本息，不够一期的记进 pp），返回剩下的灵石
    bankApply(v) { const b = this.s.bank; if (!b || !Array.isArray(b.ln) || !(v > 0)) return v;
      for (const L of b.ln) { for (const k of ["fo", "li"]) if (L[k] > 0) { const x = Math.min(L[k], v); L[k] -= x; v -= x; }
        while (v > 0 && this.bankDue(L) > 0) { const need = this.bankNeed(L); if (v >= need) { v -= need; L.k++; L.pp = 0; } else { L.pp = (L.pp || 0) + v; v = 0; } } }
      b.ln = b.ln.filter(L => L.k < L.n || this.bankEx(L) > 0); if (!this.bankLate()) delete b.blk; return v; },
    bankBal(L) { return Math.max(0, L.p - L.p / L.n * L.k); },   // 剩余本金
    // 下期还款（2026-12-07 用户定）：下个北京 20 点要扣的合计，多笔借款一起算 = 到那时到期没还的各期 本金 + 利息（已抵扣的 pp 先从利息里减，不够再减本金）+ 欠的手续费 / 欠息的利息
    bankNext(to) { const b = this.s.bank; if (to === undefined) { to = this.bankDayN() + 1; const r = this.bankNext(to); if (r.t > 0 || !(b && b.ln && b.ln.length)) return r; return this.bankNext(to + 1); }   // 下一个 20 点没有要扣的（都是今天借的）就看再下一个
      let pr = 0, t = 0, ex = 0;   // t 和 bankDaily 实际扣的一致（逐期 bankNeed）；本金 = 各期 本金÷天数，其余算利息
      if (b && Array.isArray(b.ln)) for (const L of b.ln) { ex += this.bankEx(L); const c = Object.assign({}, L), d = Math.max(0, Math.min(L.n, to - L.d0) - L.k);
        for (let j = 0; j < d; j++) { const need = this.bankNeed(c), a = Math.min(need, L.p / L.n); t += need; pr += a; c.k++; c.pp = 0; } }
      pr = Math.ceil(pr - 1e-6); t = Math.ceil(t); ex = Math.ceil(ex); const it = Math.max(0, t - pr); if (pr > t) pr = t; const dd = to - this.bjDayN();
      return { pr, it, ex, t: t + ex, when: dd <= 0 ? "今晚 8 点" : dd === 1 ? "明晚 8 点" : "后天晚上 8 点" }; },
    bankDue(L) { return Math.max(0, Math.min(L.n, this.bankDayN() - L.d0) - L.k); },   // 已到期没还的期数
    bankLate() { const b = this.s.bank; return !!(b && Array.isArray(b.ln) && b.ln.some(L => this.bankDue(L) > 0 || this.bankEx(L) > 0)); },
    bankLimit() { return this.s.mortal ? 0 : (this.r() + 1) * (+this.bankCfg().LOAN_PER_REALM || 0); },
    bankCanBorrow() { const b = this.bankObj(); return Math.max(0, Math.floor(this.bankLimit() - b.ln.reduce((t, L) => t + this.bankBal(L), 0))); },
    // 每天北京时间晚上 8 点：自动扣到期本息（tick 里调用，离线跨天也补扣）
    bankDaily() {
      if (this.s.bank) this.bankObj();
      const b = this.s.bank; if (!b || !Array.isArray(b.ln) || !b.ln.length) { if (b) b.day = this.bankDayN(); return; }
      const today = this.bankDayN(); if (b.day === today) return; const last = b.day === undefined ? today - 1 : b.day; b.day = today;
      let paid = 0, fail = false; const r = +this.bankCfg().LOAN_RATE || 0;
      // 离线跨了几天就逐天补：每天先计欠款的利息，再按当天到期的期数扣（灵石够的那天就按时扣，不产生欠息）
      for (let x = Math.max(last + 1, today - 400); x <= today; x++) { fail = false;
        for (const L of b.ln) { if (L.fo > 0 && x > (L.foD || x - 1)) L.fo = Math.ceil(L.fo * (1 + r) ** (x - (L.foD || x - 1))); L.foD = x;   // 欠的手续费也按借款日利率计息
          this.bankLiAccrue(L, x); paid += this.bankFeePay(L); if (this.bankEx(L) > 0) fail = true;
          let due = Math.max(0, Math.min(L.n, x - L.d0) - L.k); while (due > 0 && (this.s.stone || 0) >= this.bankNeed(L)) { const a = this.bankNeed(L); this.s.stone -= a; L.k++; L.pp = 0; due--; paid += a; } if (due > 0) fail = true; } }
      b.ln = b.ln.filter(L => L.k < L.n || this.bankEx(L) > 0);
      if (paid > 0 && !this.silent) this.log(`钱庄自动扣除本息 ${U.fmt(paid)} 灵石。`, "sys");
      if (fail) { b.blk = this.bjDay(); if (!this.silent) this.log("灵石不足，钱庄本息未扣成：之后探索、出窍的收益先抵扣欠款。", "bad"); }
      else delete b.blk;
      this.dirty();
    },
    openBank() { if (!DATA._admin) return; this.bankSettle(); this.drawBank(); },
    drawBank() {
      const s = this.s, b = this.bankSettle(), C = this.bankCfg(), lim = this.bankLimit(), canB = this.bankCanBorrow(), F = v => U.fmt(Math.floor(v)), inp = (id, ph, w, v) => `<input id="${id}" type="number" min="1" placeholder="${ph}" ${v ? `value="${v}"` : ""} style="width:${w}px;height:30px;padding:0 8px;font-size:13px;flex:none;box-sizing:border-box;margin:0">`, rt = h => `<div style="display:flex;gap:4px;align-items:center;flex:none;white-space:nowrap">${h}</div>`;
      const row = (k, t, max) => `<div class="line"><div>${t}<small>最多 ${F(max)}</small></div>${rt(`${inp("bk-" + k, "数量", 96)}<button class="sm" style="width:52px;height:30px;padding:0;margin:0;box-sizing:border-box" onclick="G.bankDo('${k}',+(document.getElementById('bk-${k}')||{}).value||0)" ${max >= 1 ? "" : "disabled"}>${t}</button><button class="sm" style="width:52px;height:30px;padding:0;margin:0;box-sizing:border-box" onclick="G.bankDo('${k}',${Math.floor(max)})" ${max >= 1 ? "" : "disabled"}>全部</button>`)}</div>`;
      this.modal(`<h2>钱庄</h2>
        <p class="desc">灵石 ${F(s.stone || 0)}<br>存款 ${F(b.dep)}（日利率 ${U.num(Math.round((+C.DEP_RATE || 0) * 1e6) / 100)}‱）</p>
        ${row("dep", "存入", s.stone || 0)}${row("wd", "取出", b.dep)}
        <div class="line"><div>借款<small>最多 ${F(canB)}，天数 1 ~ ${C.MAX_DAYS}</small></div>${rt(`${inp("bk-bor", "数量", 96)}${inp("bk-days", "天数", 52, 30)}<button class="sm" style="width:52px;height:30px;padding:0;margin:0;box-sizing:border-box" onclick="G.bankDo('bor',+(document.getElementById('bk-bor')||{}).value||0,+(document.getElementById('bk-days')||{}).value||0)" ${canB >= 1 ? "" : "disabled"}>借款</button>`)}</div>
        <div class="btns"><button onclick="G.openBankLoans()">还款${b.ln.length ? `（${b.ln.length}）` : ""}</button><button onclick="G.closeModal()">关闭</button></div>`);
    },
    // 还款页（2026-12-07 用户定）：借款合计、下期还款、欠款、每笔借款都在这里，钱庄主页只留存取、借款
    openBankLoans() { if (!DATA._admin) return;
      const s = this.s, b = this.bankSettle(), C = this.bankCfg(), F = v => U.fmt(Math.floor(v));
      const lns = b.ln.map((L, i) => { const due = this.bankDue(L);
        return `<div class="line"><div>借款 ${F(L.p)}<small>${L.n} 天 · 本期本息 ${F(this.bankNeed(L))} · 已还 ${L.k} / ${L.n} 期 · 剩余本金 ${F(this.bankBal(L))}${due ? ` · <span class="q5">欠 ${due} 期</span>` : ""}${L.fo > 0 ? ` · <span class="q5">欠手续费 ${F(L.fo)}</span>` : ""}${L.li > 0 ? ` · <span class="q5">欠息的利息 ${F(L.li)}</span>` : ""}</small></div>
          <button class="sm" onclick="G.openBankPay(${i})" ${this.bankEx(L) > 0 || L.k < L.n ? "" : "disabled"}>还款</button></div>`; }).join("");
      this.modal(`<h2>还款</h2>
        <p class="desc">灵石 ${F(s.stone || 0)}<br>借款 ${F(b.ln.reduce((t, L) => t + this.bankBal(L), 0))}（日利率 ${U.num(Math.round((+C.LOAN_RATE || 0) * 1e6) / 100)}‱）${b.ln.length ? (x => `<br>下期还款 ${F(x.t)}（本金 ${F(x.pr)} + 利息 ${F(x.it)}${x.ex > 0 ? ` + 欠费 ${F(x.ex)}` : ""}）`)(this.bankNext()) : ""}${this.bankOwed() > 0 ? `<br><span class="q5">欠款 ${F(this.bankOwed())}，探索、出窍收益先抵扣</span>` : ""}</p>
        ${lns || `<p>没有借款。</p>`}
        <div class="btns"><button onclick="G.drawBank()">返回</button><button onclick="G.closeModal()">关闭</button></div>`);
    },
    // 还 m 期要多少灵石（含欠的手续费）：已到期的和当天这一期按本息（借了马上算一天，马上还也收一天利息）；之后的提前还，只还本金、免利息（2026-12-04 用户定）
    bankPayCost(L, m) { let t = this.bankEx(L), pr = 0; const c = Object.assign({}, L), due = Math.min(L.n, Math.max(1, this.bankDayN() - L.d0 + 1)); m = Math.max(0, Math.min(m | 0, L.n - L.k));
      for (let i = 0; i < m; i++) { if (c.k < due) t += this.bankNeed(c); else pr += L.p / L.n - (c.pp || 0); c.k++; c.pp = 0; }
      return Math.ceil(t) + Math.ceil(pr - 1e-6); },
    // 还款弹窗（2026-12-04 用户定）：还一期 / 还任意期 / 还全部
    openBankPay(i) { if (!DATA._admin) return; const b = this.bankSettle(), L = b.ln[i | 0]; if (!L) return this.openBankLoans();
      const s = this.s, F = v => U.fmt(Math.floor(v)), left = L.n - L.k, st = s.stone || 0, fee = this.bankEx(L) > 0 ? `<br><span class="q5">${L.fo > 0 ? `欠手续费 ${F(L.fo)}` : ""}${L.fo > 0 && L.li > 0 ? "、" : ""}${L.li > 0 ? `欠息的利息 ${F(L.li)}` : ""}，还款时先还</span>` : "";
      const bs = "width:64px;height:30px;padding:0;margin:0;box-sizing:border-box;flex:none", c1 = this.bankPayCost(L, 1), cA = this.bankPayCost(L, left);
      this.modal(`<h2>还款</h2>
        <p class="desc">借款 ${F(L.p)} · ${L.n} 天<br>已还 ${L.k} / ${L.n} 期 · 剩余 ${left} 期 · 剩余本金 ${F(this.bankBal(L))}${fee}<br>灵石 ${F(st)}<br><small>当天这一期收利息，之后提前还的期数只还本金、免利息</small></p>
        ${left > 0 ? `<div class="line"><div>还一期<small>${F(c1)} 灵石</small></div><button class="sm" style="${bs}" onclick="G.bankDo('pay',${i},1)" ${st >= c1 ? "" : "disabled"}>还一期</button></div>
        <div class="line"><div>还任意期<small id="bk-pc">输入期数（1 ~ ${left}）</small></div><div style="display:flex;gap:4px;align-items:center;flex:none"><input id="bk-pm" type="number" min="1" max="${left}" placeholder="期数" style="width:64px;height:30px;padding:0 8px;font-size:13px;flex:none;box-sizing:border-box;margin:0" oninput="var m=Math.floor(+this.value||0);document.getElementById('bk-pc').textContent=m>=1&&m<=${left}?U.fmt(G.bankPayCost(G.s.bank.ln[${i}],m))+' 灵石':'输入期数（1 ~ ${left}）'"><button class="sm" style="${bs}" onclick="G.bankDo('pay',${i},+(document.getElementById('bk-pm')||{}).value||0)">还款</button></div></div>` : ""}
        <div class="line"><div>还全部<small>${F(cA)} 灵石${left > 0 ? `（${left} 期）` : ""}</small></div><button class="sm" style="${bs}" onclick="G.bankDo('pay',${i},${left})" ${st >= cA && cA > 0 ? "" : "disabled"}>还全部</button></div>
        <div class="btns"><button onclick="G.openBankLoans()">返回</button></div>`);
    },
    // k：dep 存入 / wd 取出（n 灵石数）；bor 借款（n 灵石数，days 天数）；pay 还第 n 笔借款 days 期（先还欠的手续费；不传 days 按 1 期）
    bankDo(k, n, days) {
      if (!DATA._admin) return this.log("钱庄暂未开放。", "sys");
      const s = this.s, b = this.bankSettle(), C = this.bankCfg();
      if (k === "pay") { const L = b.ln[n | 0]; if (!L) return;
        const left = L.n - L.k, m = days == null ? Math.min(1, left) : Math.floor(+days || 0);
        if (left > 0 && !(m >= 1 && m <= left)) return this.log(`还款期数 1 ~ ${left} 期。`, "sys");
        const cost = this.bankPayCost(L, m); if (!(cost > 0)) return; if ((s.stone || 0) < cost) return this.log(`灵石不足，需要 ${U.fmt(cost)} 灵石。`, "sys");
        const fee = this.bankEx(L); s.stone -= cost; L.fo = 0; delete L.li; L.k += m; L.pp = 0;
        this.log(`归还钱庄 ${U.fmt(cost)} 灵石${fee ? `（含欠的手续费、利息 ${U.fmt(fee)}）` : ""}${m ? `，还了 ${m} 期（${L.k} / ${L.n} 期）` : ""}。`, "good");
        if (L.k >= L.n) { b.ln.splice(n | 0, 1); this.log("这笔借款已还清。", "good"); }
        if (!this.bankLate()) delete b.blk; this.dirty(); this.after(); return this.openBankLoans(); }
      else {
        n = Math.floor(+n || 0); if (!(n > 0)) return this.log("请输入数量。", "sys");
        if (k === "dep") { n = Math.min(n, Math.floor(s.stone || 0)); if (n <= 0) return; s.stone -= n; b.dep += n; this.log(`存入钱庄 ${U.fmt(n)} 灵石。`, "good"); }
        else if (k === "wd") { n = Math.min(n, Math.floor(b.dep)); if (n <= 0) return; b.dep -= n; if (b.dep < 1) b.dep = 0; s.stone = (s.stone || 0) + n; this.log(`从钱庄取出 ${U.fmt(n)} 灵石。`, "good"); }
        else if (k === "bor") { const D = Math.floor(+days || 0); if (!(D >= 1 && D <= C.MAX_DAYS)) return this.log(`借款天数 1 ~ ${C.MAX_DAYS} 天。`, "sys");
          const cb = this.bankCanBorrow(); if (cb <= 0) return this.log("已达借款上限。", "sys"); if (n > cb) return this.log(`最多还能借 ${U.fmt(cb)} 灵石。`, "sys");
          const a = this.bankAmt(n, D), fe = Math.ceil(n * (+C.LOAN_FEE || 0)); b.ln.push({ p: n, n: D, a, k: 0, d0: this.bjDayN(), fe, fo: 0 }); b.day = this.bankDayN(); s.stone = (s.stone || 0) + n - fe;
          this.log(`向钱庄借款 ${U.fmt(n)} 灵石（扣手续费 ${U.fmt(fe)}），分 ${D} 天，首日本息 ${U.fmt(a)}，之后每天递减。`, "good"); }
        else return;
      }
      this.dirty(); this.after(); this.drawBank();
    },

    // 其他设置（修炼页 → 设置 → 其他设置）：管理员、礼包码、账号（人物形象、背景在「背景设置」）
    otherSetHtml() {
      const isAdmin = !!(this.adminInfo && this.adminInfo.admin);
      if (this.adminInfo === undefined) { this.adminInfo = null; API.adminInfo().then(j => { this.adminInfo = j; this.render(); }).catch(() => {}); }
      const upd = isAdmin ? `<div class="card"><h3>管理员<small>仅管理员可见</small></h3><div class="btns"><button class="primary" onclick="G.openAdminFromCult()">管理员</button></div></div>` : "";
      return upd + this.giftRedeemCard() + this.slotInfoCard() + `<div class="card"><h3>账号<small>${API.user}</small></h3>${this.oriNames && this.oriNames() ? `<p class="desc">出身：${this.oriNames()}</p>` : ""}
      <p class="desc">存档保存在服务器，换手机、关浏览器都不会丢。离线期间修炼、聚灵阵持续进行，不封顶。</p>
      <div class="btns"><button onclick="G.openPwForm(true)">修改密码</button><button onclick="G.logout()">退出登录</button>
      <button onclick="G.restart()">删档重来</button></div>${this.pwFormView()}</div>`;
    },
    // 管理员页在「世界」页里显示：跳过去，返回时回到修炼页设置
    openAdminFromCult() { this.tab = "aset"; this.openAdmin(true); this.viewScroll && this.viewScroll(0); },
    backToCultSet() { this.adminPage = false; this.giftPage = false; this.accPage = false; this.srvPage = false; this.tab = "cultivate"; this.cultView = "set"; this.setTab = "other"; this.render(); },
    backFromShop() { this.tab = "cultivate"; this.render(); },

    // 背包格子底部显示星级 / 精炼 / 层数（装备、法宝、法术），存档 s.ui.xiu_slotinfo，默认显示（用户定）
    slotInfoOn() { return this.saveLsGet("xiu_slotinfo") !== "0"; },
    slotInfoCard() {
      const on = this.slotInfoOn();
      return `<div class="card"><h3>背包格子信息</h3><p class="desc">装备、法宝显示星级和精炼次数，法术显示星级和层数。</p><div class="btns"><button class="${on ? "primary" : ""}" onclick="G.setSlotInfo(${on ? 0 : 1})">${on ? "已显示（点击隐藏）" : "已隐藏（点击显示）"}</button></div></div>`;
    },
    setSlotInfo(v) { this.saveLsSet("xiu_slotinfo", v ? null : "0"); this.render(); },

    /* ---------- 背景主题：存在本机（localStorage xiu_bg@存档编号），按存档分开（用户定） ---------- */
    bgCard() {
      const cur = bgCur(this.saveLsGet("xiu_bg"));
      return `<div class="card"><h3>背景</h3><div class="bg-grid">${BG_THEMES.map(([id, nm]) =>
        `<div class="bg-sw${id === cur ? " on" : ""}" data-bgsw="${id}" onclick="G.setBg('${id}')">${nm}</div>`).join("")}</div></div>`;
    },
    setBg(id) {
      this.saveLsSet("xiu_bg", id === BG_DEF ? null : id);   // 默认竹青不存
      applyBg(); this.render();
    },
  },

  view() {
    // 世界页：六界图 → 一界的地图卷轴 → 地图 / 地点页面；战斗设置、其他设置在修炼页「设置」（tab "aset"），凡界坊市是 tab "fshop"
    const s = this.s, wid = this.worldId || "fan", wt = this.atlasSub === "battle" ? this.atlasSub : "explore";
    const fback = fn => `<div class="fback"><button onclick="${fn}">返回</button></div>`;   // 固定在右下角的返回（不跟着地图滑动）
    // 六界图（img/map/atlas.webp，竖条名牌按 ATLAS_POS 摆）；进了某一界顶部只留一条：六界图按钮 + 界名
    if (wt === "explore" && (this.atlasOn || this.worldId === undefined)) return this.atlasView();
    const worlds = "";
    const W = DATA.worlds.find(w => w.id === wid);
    if (wt === "battle") return `<div class="mpage"><div class="pghead">战斗</div>` + this.bsetView() + fback("G.setAtlasSub(null)") + "</div>";   // 包 mpage：返回固定右下
    if (!this.worldOpen(wid) && wt === "explore") return worlds + `<div class="mpage"><div class="card"><h3>${W.name}</h3><p class="desc">${W.desc}</p>${(CFG.worldMaps || {})[wid] ? "" : `<p class="desc">界壁未开，以你如今的修为尚无法踏足。</p>`}</div>` + fback("G.openAtlas()") + "</div>";

    if (wt === "explore") {
      const st = this.stats();
      const bars = `<div class="row small"><span>生命 ${U.fmt(s.hp)} / ${U.fmt(st.hp)}</span><span>斩妖 ${s.kills}</span></div>
        <div class="bar hp"><div style="width:${s.hp / st.hp * 100}%"></div></div>
        <div class="row small"><span>法力 ${U.fmt(s.mana)} / ${U.fmt(st.mana)}</span><span>灵石 ${U.fmt(s.stone)}</span></div>`;
      // 进行中的卡片：探索（s.explore）、出窍（s.cq）各一张；下面一个信息框：出窍信息 / 探索信息 / 全部信息
      const runCard = (x, cq) => { const T = this.exCfg(x).TIME;
          const sub = x.mj !== undefined ? (x.once ? "" : x.queue && x.queue.length ? `一键探索 · 后面还有 ${x.queue.length} 处` : this.mjLabel(x.mk) + "探索") : x.once ? "" : x.cq ? `已完成 ${x.count} / ${x.cq} 次` : `已完成 ${x.count} 次`, hpP = Math.min(100, s.hp / this.stats().hp * 100), mpP = Math.min(100, s.mana / Math.max(1, this.stats().mana) * 100), bg = this.bsetGet(), gH = Math.min(100, bg.goHp || 0), gM = Math.min(100, bg.goMp || 0), restP = Math.min(gH > 0 ? hpP / gH : 1, gM > 0 ? mpP / gM : 1) * 100;   // 休养进度 = 生命、法力离「继续探索」设置还差多少
          return `<div class="card"><h3>${x.once ? "历练中" : cq ? "出窍中" : "探索中"} · ${this.exName(x)}<small>${sub}</small></h3>
          <div class="bar tick"><div style="width:${x.rest ? Math.min(100, restP) : x.step / T * 100}%"></div></div>
          <div class="row small" style="align-items:center"><span>${x.rest ? `<b class="c-red">休养中</b> · 生命 ${U.fix(Math.floor(hpP) + "%")} / <b class="c-green">${gH}%</b><br><b class="c-red">休养中</b> · 法力 ${U.fix(Math.floor(mpP) + "%")} / <b class="c-green">${gM}%</b>` : x.step >= T ? `第 ${U.fix(T)} / ${T} 步 · 结算中` : `第 ${U.fix(x.step)} / ${T} 步 · 剩余 ${U.cd(Math.max(0, Math.ceil((x.start + T * (x.ms || 1000) - (x._pz != null ? x._pz : this.now())) / 1000 + (CFG.explore.END_WAIT || 0))), 1)}`}</span><span style="white-space:nowrap;flex-shrink:0">
            <button class="sm" onclick="G.setExInfo('${cq ? "cq" : "ex"}',1)">${cq ? "出窍信息" : "探索信息"}</button>
            <button class="sm" onclick="G.${cq ? "stopCqNow" : "stopNow"}()">停止</button></span></div></div>`; };
      // 没在探索 / 出窍时：一行三个按钮打开信息浮层（进行中用卡片上的按钮）
      const infoBox = s.explore || s.cq ? "" : `<div class="card"><div class="btns" style="margin-top:0;display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:6px"><button class="sm" onclick="G.setExInfo('cq',1)">出窍信息</button><button class="sm" onclick="G.setExInfo('ex',1)">探索信息</button><button class="sm" onclick="G.openExHist()">全部信息</button></div></div>`;
      const status = (s.explore ? runCard(s.explore, false) : "") + (s.cq ? runCard(s.cq, true) : "") + infoBox + this.exOverlay();
      // 地图选择 + 选中地图的 东西南北 四个区域
      // 只列当前这一界的地图（凡界 9 张、四界 10 张）；秘境只在凡界
      const idx = (DATA.worldMapIdx[wid] || []).slice().sort((a, b) => DATA.mapReq(a) - DATA.mapReq(b) || a - b), fan = wid === "fan";   // 从低到高
      const ex = s.explore ? (s.explore.mj !== undefined ? (fan && !s.explore.mk ? "mj" : undefined) : idx.includes(s.explore.map) ? s.explore.map : undefined) : undefined;
      const sel = this.mapSel !== undefined && (this.mapSel === "mj" ? fan : idx.includes(this.mapSel)) ? this.mapSel : ex !== undefined ? ex : idx[0];
      const halls = ((CFG.worldMaps || {})[wid] || {}).halls;
      if (!this.mapPage) {   // 地图卷轴：不显示生命法力，点一张图进去；四界左下角固定 灵地 / 悟道碑（不跟着地图滑动）
        const wh = halls && (this.hallSel === "lingdi" || this.hallSel === "wudao") && halls[this.hallSel] !== undefined ? this.hallSel : null;
        if (wh) return `<div class="mpage" style="background-image:url(img/map/bg_${wid}.webp)"><div class="pghead">${halls[wh]}</div>${wh === "lingdi" ? this.lingdiView() : `<div class="card"><h3>${halls[wh]}</h3></div>`}${fback("G.setWHall(null)")}</div>` + this.exOverlay();
        const fl = halls ? ["lingdi", "wudao"].filter(id => halls[id] !== undefined).map(id => `<button class="fic" onclick="G.setWHall('${id}')"><img src="img/hall_${id}.png" alt=""><span>${halls[id]}</span></button>`).join("") : "";
        return this.mapScroll(wid, idx, ex) + this.exOverlay() + `<div class="fback"><div class="fl">${fl}</div><button onclick="G.openAtlas()">返回</button></div>`;
      }
      const mb = fback("G.setMapPage(false)"), pg = h => `<div class="mpage" style="background-image:url(img/map/bg_${wid}.webp)">${h}${mb}</div>`;   // 点进去的页面也铺满（本界背景图）
      const gs = this.gridSel;   // 地图格子页
      if (gs && gs.a === sel && this.ysPick && this.ysHall === this.ysPick && this.ysById(this.ysPick)) return `<div class="mpage gpage" style="background-image:url(img/map/bg_${wid}.webp)"><div class="pghead">${this.ysById(this.ysPick).name} · 宗门大殿</div>${this.ysHallView(this.ysPick)}<div class="fback"><div class="fl"></div><button onclick="G.ysHallBack()">返回</button></div></div>`;
      if (gs && gs.a === sel && this.ysPick && this.ysById(this.ysPick)) return `<div class="mpage gpage" style="background-image:url(img/map/bg_${wid}.webp)"><div class="pghead">${this.ysById(this.ysPick).name}</div>${this.ysView(this.ysPick)}<div class="fback"><div class="fl"></div><button onclick="G.ysOpen()">返回</button></div></div>`;
      if (gs && gs.a === sel && this.gridOpen(gs.a, gs.r)) return `<div class="mpage gpage" style="background-image:url(img/map/bg_${wid}.webp)"><div class="pghead">${this.gridName(gs.a, gs.r)}</div>${this.gridView(gs.a, gs.r, wid)}<div class="fback"><div class="fl">${this.gridJie(gs.r) ? "" : `<button class="gq" onclick="G.gridQuick(${gs.a},${gs.r})">快速<br>游历</button><button class="gq" onclick="G.openGridRec(${gs.a})">已获<br>机缘</button>`}</div><button onclick="${wid === "shen" ? `G.openGrid();G.openSjRg(${gs.a},${gs.r >= DATA.regionCount ? (gs.r - DATA.regionCount) >> 1 : gs.r})` : "G.openGrid()"}">返回</button></div></div>`;
      const mback = `<div class="pghead">${sel === "mj" ? this.mjLabel("mj") : DATA.maps[sel].name}</div>`;
      if (halls && sel !== "mj") {
        // 仙冥魔神每张地图 7 处地点（config/worldmaps.js 的 halls，图片 img/hall_<id>.png），点进去是各自的页面
        const shen = wid === "shen" && this.sjMapView;   // 神界：每重天一张图，四域 + 大殿 / 天尊殿 / 愿力祠 / 神市 / 道场（shenjie.js）
        const hn = id => shen && id === "dc" ? "道场" : this.xjHallName(sel, id);
        const hs = shen ? (["tg", "xj", "gd", "shop", "dc"].includes(this.hallSel) ? this.hallSel : null) : halls[this.hallSel] ? this.hallSel : null;   // 神界没有神纹、神将殿、九重天
        if (hs) {
          const back = `<div class="pghead">${DATA.maps[sel].name} · ${hn(hs)}</div>`;
          const page = shen && hs === "dc" ? this.sjDcView(sel) : shen && hs === "gd" ? this.jieShopView("gd", sel) : hs === "tg" ? this.tgView(sel) + (shen && this.sjSgCard ? this.sjSgCard(sel) : "") : hs === "xj" ? this.xjView(sel)
            : hs === "lilian" ? bars + status + this.regionsCard(sel) : hs === "lingdi" ? bars + status + this.lingdiView()
            : hs === "shop" || hs === "gd" ? this.jieShopView(hs === "gd" ? "gd" : "jshop", sel) : `<div class="card"><h3>${hn(hs)}</h3></div>`;
          return `<div class="mpage" style="background-image:url(img/map/bg_${wid}.webp)">${back + page + fback("G.setHall(null)")}</div>`;
        }
        if (shen) return `<div class="mpage mfit sjfit" style="background-image:url(img/map/bg_${wid}.webp)"><div class="pghead">${DATA.maps[sel].name}</div>${this.sjMapView(sel)}${this.exOverlay()}${mb}</div>`;
        const ico = (id, cls) => halls[id] === undefined ? "" : `<button class="${cls || ""}" onclick="G.setHall('${id}')"><img src="img/hall_${id}.png" alt=""><span>${hn(id)}</span></button>`;
        const gxTag = this.xjGxOf ? `<div class="xs-gx">贡献<b>${U.fmt(this.xjGxOf(sel))}</b></div>` : "";   // 本图贡献：显示在天宫图片左边
        return `<div class="mpage${shen ? "" : " mfit"}" style="background-image:url(img/map/bg_${wid}.webp)"><div class="xscene xs-${wid}"><div class="xs-name">${DATA.maps[sel].name}</div><div class="tgrow">${gxTag}${ico("tg", "tg")}</div><div class="xsrow">${ico("xj")}${ico("shop", "mid")}${ico("gd")}</div></div>` + (this.regionsCard(sel, true)) + this.exOverlay() + mb + "</div>";   // 四界：不显示生命法力 / 探索中；东西南北四域直接显示在下面（灵地、悟道碑在地图卷轴左下角）
      }
      if (sel !== "mj" && this.lkMap(sel)) return `<div class="mpage mfit fmfull">${this.regionsCard(sel, true)}<div class="fm-name">${DATA.maps[sel].name}</div>${this.exOverlay()}${mb}</div>`;   // 凡界整幅地图铺满屏幕，不显示生命法力 / 探索中、不留边框（用户定）
      return pg(mback + bars + status + (sel === "mj" ? this.mijingView() : this.regionsCard(sel)));
    }
  },

});

// 背景主题列表：[id, 名字]；没设置过 = BG_DEF 竹青（用户定）；"yuan" = 原来的深色底（不加 data-bg）；样式在 style.css 的 html[data-bg="id"]
const BG_DEF = "zhuqing";
const BG_THEMES = [["yuan", "原色"], ["xuanzhi", "宣纸"], ["xinghuang", "杏黄"], ["zhuqing", "竹青"], ["qingci", "青瓷"], ["yunbai", "云白"], ["yuebai", "月白"], ["yanmo", "烟墨"]];
const BG_DARK = ["yanmo"];   // 深色背景主题（文字保持浅色）；其他非默认主题都按浅色处理
function bgCur(v) { return BG_THEMES.some(t => t[0] === v) ? v : BG_DEF; }   // 没设置过或旧值（含原来的「默认」空值）→ 竹青
function applyBg() {
  if (typeof document === "undefined" || !document.documentElement) return;   // 服务器端引擎里没有页面
  let id = ""; try { id = (typeof G !== "undefined" && G.s && G.saveLsGet ? G.saveLsGet("xiu_bg") : localStorage.getItem("xiu_bg")) || ""; } catch (e) {}   // 没进存档前（登录页）用旧的本机设置
  id = bgCur(id); if (id === "yuan") id = "";
  if (id) document.documentElement.dataset.bg = id; else delete document.documentElement.dataset.bg;
  document.documentElement.classList.toggle("bg-light", !!id && !BG_DARK.includes(id));   // 浅色背景：style.css 里 html.bg-light 把写死的浅色字改深
}
applyBg();
G.applyBg = applyBg;   // 进存档后按本存档的设置重新上色（core/game.js start）
// 设置 / 管理员：独立页面（tab "aset"，修炼页设置进），和世界页完全分开（用户定）
G.views.aset = function () {
  const fback = fn => `<div class="fback"><button onclick="${fn}">返回</button></div>`;
  const isAdmin = !!(this.adminInfo && this.adminInfo.admin);
  if (this.giftPage && isAdmin) return this.giftAdminView();
  if (this.accPage && isAdmin) return this.accAdminView();
  if (this.srvPage && isAdmin) return this.srvInfoView();
  if (this.adminInfo === undefined) { this.adminInfo = null; API.adminInfo().then(j => { this.adminInfo = j; this.render(); }).catch(() => {}); }
  const A = this.adminInfo;
  // 管理员页：游戏更新（从 GitHub 更新 / 刷新页面）、礼包码、账号管理
  if (this.adminPage && isAdmin) return `<div class="row" style="margin:6px 0"><b>管理员</b><button class="sm" onclick="G.openAdmin(false)">返回</button></div>
    <div class="card"><h3>游戏更新<small>管理员</small></h3>
    <p class="desc">当前版本：${String(A.version || "未知").replace(/</g, "&lt;")}</p>
    <div class="btns"><button class="primary" onclick="G.webUpdate()" ${this.updating ? "disabled" : ""}>${this.updating ? "更新中…" : "从 GitHub 更新"}</button>
    <button onclick="location.reload()">刷新页面</button></div>
    ${A.log ? `<div class="explore-log" style="white-space:pre-wrap;font-size:11px">${A.log.replace(/</g, "&lt;")}</div>` : ""}</div>
    <div class="card"><h3>服务器信息<small>管理员</small></h3><p class="desc">游戏程序运行情况、自动备份；设置上传 GitHub 的令牌和间隔。</p><div class="btns"><button class="primary" onclick="G.openSrvInfo(true)">服务器信息</button></div></div>
    <div class="card"><h3>礼包码<small>管理员</small></h3><div class="btns"><button class="primary" onclick="G.openGiftAdmin(true)">生成礼包码</button></div></div>
    <div class="card"><h3>账号管理<small>管理员</small></h3><p class="desc">创建、切换、删除自己的多个人物；开关注册、管理所有账号。</p><div class="btns"><button class="primary" onclick="G.openAccAdmin(true)">账号管理</button></div></div>
    <div class="card"><h3>数据修改<small>管理员</small></h3><p class="desc">直接修改 js/config 里的游戏参数，保存后服务器立即使用新参数。</p><div class="btns"><button class="primary" onclick="G.openCfgEdit()">数据修改</button></div></div>`;
  // 管理员页返回到这里：从修炼页设置进来的，再返回回到修炼页设置
  return `<div class="mpage"><div class="pghead">设置</div>` + this.otherSetHtml() + fback("G.backToCultSet()") + "</div>";
};
// 凡界坊市：独立页面（tab "fshop"，修炼页进），和世界页完全分开（用户定）
G.views.fshop = function () { return `<div class="mpage" style="background-image:url(img/map/bg_fan.webp)"><div class="pghead">${DATA.nmPick(CFG.names.worldTab, "shop", "坊市")}</div>${this.shopView()}<div class="fback"><div class="fl">${DATA._admin ? `<button onclick="G.openBank()">钱庄</button>` : ""}</div><button onclick="G.backFromShop()">返回</button></div></div>`; };
