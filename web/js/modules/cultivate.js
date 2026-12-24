/* =====================================================================
 * 模块：修炼（灵气 → 修为、突破、丹药加速）
 * ---------------------------------------------------------------------
 * 修炼速度 = 基础修炼速度 × (1 + (聚灵阵% + 丹药% + 修炼室% + 聚元秘法圆满% + 道童% + 经脉光点% + 修炼真意%) / 100) + 经脉穴位数值
 *   （百分比加成全部相加，不连乘；见 computeSpeed）
 *   基础修炼速度 = 修为境界 + 肉身境界 + 秘诀 + 聚元秘法 + 灵果 + 神界感悟
 * 聚灵阵常开（没有开关）：按等级加修炼速度 %，聚灵另算（gatherAmount）。
 * 修炼前提：学会至少一部秘诀，且不在自动探索中。
 * 每 10 秒修炼一次：消耗 灵气 = 修炼速度，获得同等修为（1 灵气 = 1 修为）
 * 灵气不够时，只能把剩下的灵气全部转化；灵气为 0 时无法修炼（进度条不走）。
 * 修为满了不会自动突破，必须手动点“突破”。修为会继续累积，不会浪费。
 * 渡劫：从 config/trib.js 的 START 层开始（默认突破筑基期一层起），每层突破都要渡劫：
 *   点「突破」直接开始渡劫，撑过劫云 TIME 秒没倒 = 突破成功（详见 modules/trib.js）。
 * 不需要渡劫的突破：修为够了直接成功。
 * ===================================================================== */
G.module({
  id: "cultivate",
  tab: "cultivate",

  defaults: () => ({
    auto: false,      // 自动修炼开关
    buffs: {},        // 丹药效果 { juqi: {pct, left} }，left = 剩余修炼次数
    autoPill: { juqi: false, juling: false, peiyuan: false, taixu: false, jiuxuan: false, hongmeng: false }, // 自动服丹开关（与 CFG.pills 的 6 种丹同表；老存档缺的键按关处理，点开关即补上）
    lackWarned: false,
    trib: null,       // 正在进行（或刚结束未关闭）的渡劫（modules/trib.js）
    // 修炼设置：灵石 < low 且灵气不足 → 去 tgt（"e:地图:区域" 自动探索）；灵气 ≥ 修炼速度 × mul 倍（最多到灵气上限）→ 本次探索结束后回来修炼
    cultSet: { on: false, low: 1000, mul: 10, tgt: "", went: false },
  }),

  tick(offline) {
    const s = this.s;
    if (s.trib) this.advanceTrib(); // 渡劫（离线也会算完）
    this.cultSetCheck();
    if (!this.isCultivating()) return;
    if (!this.hasMijue() || this.exBlocksCult()) return; // 未学秘诀 / 探索中（出窍除外）：不能修炼

    // 1. 自动服丹：效果用完就吃背包里能吃的最高品质
    for (const t in DATA.pills) {
      const b = s.buffs[t];
      if (s.autoPill[t] && (!b || b.left <= 0)) {
        const i = this.bestPillIndex(t);
        if (i >= 0) this.usePill(i, true);
      }
    }

    // 2. 修炼室：免费修炼室（每天 N 次，每次若干次修炼）优先，用完再按付费修炼室扣
    // 免费最后一次不能先扣到 0 再算 speed()：freeCultOn() 要求 left > 0，
    // 那样最后一次 tick 吃不到加速。算速度时临时恢复 1 次，算完再真正关掉。
    let freeExhausted = false, freeSpent = false;
    if (this.freeCultOn()) {
      if (--s.freeCult.left <= 0) { s.freeCult.left = 0; freeExhausted = true; this.dirty(); this.log(`${CFG.sect.freeRoom.name}次数已用完。`, "sys"); }
      freeSpent = true;
    }   // 付费修炼室每 ROOM_BILL_SEC 秒扣贡献（modules/sect.js roomBill）

    // 3. 灵气不足且开了自动补充：用灵石补
    if (freeExhausted) s.freeCult.left = 1;
    const sp = this.speed().total, red = this.wdRed("exp");   // red：神魂之道减掉的灵气消耗
    if (freeExhausted) { s.freeCult.left = 0; s.freeCult.on = false; this.dirty(); }
    // 灵脉：开着的灵脉灵气够这 10 秒（不吃阵旗减消耗）就先整份扣灵脉，不扣聚灵阵灵气；不够就整份走聚灵阵
    const lmOk = sp > 0 && this.lmPay ? this.lmPay(Math.max(0, sp - this.wdRed0("exp"))) : false;
    if (!lmOk && s.ling < sp - red && s.array.autoRefill && s.stone >= 1) {
      const rate = this.lingPerStone(), cap = this.lingCap();
      // 与手动 buyLing 一致：补到灵气上限为止（cap − 当前灵气），结果再钳到 cap；同 tick 里功法先补、肉身后补，后者按剩余容量算
      const pay = Math.min(Math.ceil((sp - red - s.ling) / rate), this.refillStone(), Math.max(0, Math.ceil((cap - s.ling) / rate)));
      if (pay > 0) { s.stone -= pay; s.ling = Math.min(cap, s.ling + pay * rate); }
    }

    // 4. 灵气转修为
    // 每点修为的灵气 = (速度 − 减少量) ÷ 速度；灵气不够时按比例只修一部分（没灵气就修不了）
    const per = lmOk ? 0 : Math.max(0, sp - red) / Math.max(1e-9, sp), gain = per > 0 ? Math.min(sp, Math.floor(s.ling / per)) : sp;
    if (gain <= 0) {           // 没有灵气，本次修炼不生效：免费修炼室这次不算用过
      if (freeSpent) s.freeCult.left++;
      if (freeExhausted) { s.freeCult.left = 1; s.freeCult.on = true; this.log("本次未修炼，免费修炼室次数已返还。", "sys"); }
      if (!s.lackWarned) { this.log("灵气耗尽，无法修炼。请开启聚灵阵或用灵石补充灵气。", "bad"); s.lackWarned = true; }
      return;
    }
    s.ling = Math.max(0, s.ling - gain * per); s.exp += gain;
    if (gain < sp * 0.999) {
      if (!s.lackWarned) { this.log("灵气不足，修炼受阻。请开启聚灵阵或用灵石补充灵气。", "bad"); s.lackWarned = true; }
    } else s.lackWarned = false;

    // 5. 丹药持续次数 -1
    for (const t in s.buffs) {
      const b = s.buffs[t];
      if (b.left > 0 && --b.left === 0) { this.dirty(); this.log(`${DATA.pills[t].name}药力耗尽。`, "sys"); }
    }
  },

  api: {
    isCultivating() { return this.s.auto; },
    // 有灵气（或开了自动补充且有灵石）才能修炼
    // 探索、历练中不能修炼；元婴出窍探索时可以继续修炼
    exBlocksCult() { return !!(this.s.explore && !this.s.explore.cq); },
    canCultivate() { return this.hasMijue() && !this.exBlocksCult() && (this.s.ling >= 1 || (this.lmAvail && this.lmAvail() >= Math.max(1, this.speed().total - this.wdRed0("exp"))) || (this.s.array.autoRefill && this.refillStone() >= 1) || this.wdRed("exp") >= this.speed().total); },
    // 不能修炼的原因（能修炼返回空）
    cultivateBlock() {
      if (!this.hasMijue()) return "未学秘诀，无法修炼（门派功法殿学习）";
      if (this.exBlocksCult()) return this.s.explore.once ? "历练中，无法修炼" : "自动探索中，无法修炼";
      if (!this.canCultivate()) return "灵气耗尽，修炼停滞";
      return "";
    },

    computeSpeed() {
      const st = this.stats(), s = this.s;
      const mifa = this.mifaBonus().expSpeed || 0;          // 宗门秘法「聚元」：固定加基础修炼速度
      const lgc = this.lgBonus ? this.lgBonus().cult : 0;   // 灵果「玄元果」：固定加基础修炼速度
      const sjc = this.sjBonus ? this.sjBonus().cult || 0 : 0;   // 神界道场感悟「修炼速度」：固定加基础修炼速度
      const rs = DATA.crossSpeed((s.bodyL === undefined ? -1 : s.bodyL) + 1);   // 肉身突破加修为修炼速度（config/realm.js CROSS_SPEED）
      const gfc = this.gongfaBonus().cultivate;
      const xs = DATA.selfSpeed(s.mortal ? 0 : s.L + 1);   // 修为突破加修为修炼速度（config/realm.js SELF_SPEED，用户定）
      const wdc = this.wdBat ? this.wdBat().cult || 0 : 0;   // 悟道室战斗之道：固定加基础修炼速度
      const base = xs + gfc + mifa + lgc + sjc + rs + wdc;
      const arr = this.arrayFactor();                     // 聚灵阵常开
      let pill = 0;
      for (const t in s.buffs) { const b = s.buffs[t]; if (b && b.left > 0) pill += b.pct; }
      const room = this.freeCultOn() ? this.freeCultPct() : s.room >= 0 && s.sect ? this.roomPct(s.room) : 0;
      // 所有百分比加成相加后再乘：总速度 = 基础 × (1 + (聚灵阵% + 丹药% + 修炼室% + 经脉% …) / 100)，避免数值连乘爆炸
      const arrPct = (arr - 1) * 100, mfPct = this.mifaBonus().expSpeedPct || 0, svPct = this.servantPct("cult"), jm = this.jmFull ? this.jmFull().cult : 0, jmPct = this.jmSpdPct ? this.jmSpdPct() : 0, zyPct = this.sjPct ? this.sjPct().cult || 0 : 0;   // 聚元秘法圆满额外 %、道童辅助修炼 %、经脉光点冲满 %、神界修炼真意 %；经脉穴位冲满（jm）：最后直接加数值（jingmai.js）
      const gbPct = this.buffPct ? this.buffPct("cult") : 0;   // 礼包码状态：修炼速度 +360%（2026-12-17）
      return { base, xs, rs, gfc, lgc, sjc, ori: this.oriSum ? this.oriSum("cultPct") : 0, arrPct, arr, pill, room, mifa, mfPct, svPct, jm, jmPct, zyPct, gbPct, total: base * (1 + (arrPct + pill + room + mfPct + svPct + jmPct + zyPct + gbPct) / 100) + jm,
        gather: this.gatherAmount() };                                     // 每 10 秒聚灵（开关不影响）
    },

    /* ---------- 修炼设置：灵石不够自动去探索，够了回来修炼 ---------- */
    // 修炼页左右圆钮外圈：生命 / 法力百分比（0~100）
    orbPct(k) { const m = this.stats()[k] || 0; return m > 0 ? Math.max(0, Math.min(100, Math.round(this.s[k] / m * 1000) / 10)) : 0; },
    cultLack() { return this.s.ling < this.speed().total - this.wdRed("exp") && !(this.lmAvail && this.lmAvail() >= this.speed().total - this.wdRed0("exp")); },   // 灵气不够修炼一次
    cultTargets() {   // [[值, 名称]]：历练通过的区域
      const out = [];
      DATA.maps.forEach((m, a) => {
        if (!this.mapOpen(a)) return;
        for (let r = 0; r < DATA.regionCount; r++) if (this.isTrained(a, r)) out.push([`e:${a}:${r}`, DATA.regionName(a, r)]);
      });
      return out;
    },
    // 修炼设置用的修炼速度：per = 每次修炼的灵气速度（修为 / 肉身 / 两者相加），need = 实际每次消耗（扣掉神魂之道减免）
    csRate() {
      const s = this.s, cOn = !!s.auto, bOn = !!s.bodyAuto && this.hasTijue() && !this.bodyMax();
      const cv = cOn ? this.speed().total : 0, bv = bOn ? this.bodySpeed().total * Math.max(0.0001, CFG.body.LING_RATE || 1) : 0;
      return { act: cOn || bOn, per: cv + bv, need: (cOn ? Math.max(0, cv - this.wdRed("exp")) : 0) + (bOn ? Math.max(0, bv - this.wdRed("body")) : 0) };
    },
    cultSetCheck() {
      const s = this.s, c = s.cultSet; if (!c || !c.on || !c.tgt) return;   // 不要求自动修炼开着：灵石低于下限且灵气不够就去
      if (c.mul === undefined) { c.mul = 10; delete c.pct; }   // 旧存档：「灵气高于 %」改成「灵气高于修炼速度几倍」
      const x = s.explore, p = c.tgt.split(":").map(Number);
      const mine = x && !x.cq && !x.once && x.map === p[1] && x.reg === p[2];
      const norm = x && !x.cq && !x.once && x.mj === undefined;   // 普通自动探索（不含历练、出窍、秘境）
      // 只有修炼设置自动去的探索才在灵气够了时自动停；手动开的探索只在自动修炼开着时才停（自动修炼关着不打断手动探索）
      const ours = x && (x.cs || c.went);
      // 在修炼的是什么：只开修为看修为速度，只开肉身看肉身速度，都开看两者相加；都没开灵气够了也不回来
      const R = this.csRate(), act = R.act, per = R.per;
      const lack = act ? s.ling < Math.max(1, R.need) : this.cultLack();   // 都没开：按修为修炼一次的灵气判断「灵气不足」
      if (norm && (mine ? (ours || act) : (!ours && act))) {
        // 灵气 ≥ 修炼速度 × 倍数（最多到灵气上限）就回来修炼；修为、肉身自动修炼都没开：不回来
        // 不立即打断：标记 x.back，等本次探索结算完再回来（world.js exAdvance1）；原地休养中（两次探索之间）直接回来
        const enough = act && s.ling >= Math.min(this.lingCap(), per * Math.max(1, c.mul || 10));
        if (enough && x.rest) { c.went = false; this.stopExplore("灵气已恢复，停止探索"); this.cultBackLog(); }
        else if (enough && !x.back) { x.back = 1; this.log("本次探索结束后继续修炼", "sys"); this.dirty(); }
        else if (!enough && x.back) { delete x.back; this.dirty(); }
        return;
      }
      // 修炼设置自动去的探索，但「前往」已改成别处（例如改成青云山林东）：停下当前的，下面按新地点重新出发
      if (x && !x.cq && !x.once && (x.cs || c.went)) { c.went = false; this.stopExplore("前往地点已更改"); }
      else if (x) return;   // 别的探索 / 出窍中：不管
      // 灵石低于下限且灵气不足才去
      if (s.stone < c.low && lack && (this.hasMijue() || this.hasTijue())) {
        if (!this.cultTargets().some(t => t[0] === c.tgt)) return;
        this.toggleExplore(p[1], p[2], false);
        if (this.s.explore) { c.went = true; this.s.explore.cs = 1; this.exploreOpen = false; this.log("灵石不足且灵气不够修炼，自动前往探索。", "sys"); }
      }
    },
    cultBackLog() { this.log(this.s.auto ? "开始修炼。" : "开始修炼肉身。", "sys"); this.dirty(); },   // 不重置结算计时（会丢聚灵）
    // 修炼设置在设置页里显示时直接刷新设置页（选「前往」等弹窗返回也回到设置页）
    openCultSet() {
      if (this.cultView === "set") { if (!this.s.cultSet.tgt) { const T = this.cultTargets(); if (T.length) this.s.cultSet.tgt = T[0][0]; } return this.openSettings("cult"); }
      this.modal(this.cultSetHtml(true));
    },
    cultSetHtml(modal) {
      const s = this.s, c = s.cultSet, T = this.cultTargets(), a = s.array;
      if (!c.tgt && T.length) c.tgt = T[0][0];
      return `<h2>修炼设置</h2>
        <p class="desc">灵石低于下限且灵气不足，自动去探索；灵气恢复到修炼速度（每次修炼消耗）的设定倍数以上，等本次探索结束后回来修炼。</p>
        <div class="line"><div>自动探索</div><button data-refresh="openCultSet" class="sm ${c.on ? "on" : ""}" onclick="G.cultSetSave('on')">${c.on ? "开" : "关"}</button></div>
        <div class="line"><div>灵石低于</div><input id="cs-low" type="number" min="0" value="${c.low}" style="width:130px" onchange="G.cultSetSave()"></div>
        <div class="line"><div>灵气高于修炼速度（倍）<small>当前修炼速度 ${this.csRate().act ? U.fmt(this.csRate().per) : "未开自动修炼"}</small></div><input id="cs-high" type="number" min="1" value="${c.mul === undefined ? 10 : c.mul}" style="width:130px" onchange="G.cultSetSave()"></div>
        <div class="line"><div>前往</div><button class="sm" onclick="G.openAtPick('tgt')">${(T.find(t => t[0] === c.tgt) || T[0] || [0, "暂无可去的地方"])[1]} ▾</button></div>
        <div class="line"><div>聚灵阵灵气不足时自动用灵石补充</div><button data-refresh="openCultSet" class="sm ${a.autoRefill ? "on" : ""}" onclick="G.toggleRefill()">${a.autoRefill ? "开" : "关"}</button></div>
        <h3 style="margin-top:14px">自动执行任务</h3>
        ${this.autoTaskHtml(T)}
        ${modal ? `<div class="btns"><button class="primary" onclick="G.closeModal()">确定</button></div>` : ""}`;
    },
    // 自动执行任务（逻辑见 modules/sect.js runAutoTask）
    autoTaskHtml(T) {
      const A = this.autoTask(), sw = k => `<button class="sm ${A[k] ? "on" : ""}" onclick="G.autoTaskSet('${k}')">${A[k] ? "开" : "关"}</button>`;
      // 选择不用系统下拉框：点按钮弹出游戏风格的选择列表（atPick）
      const sel = (k, list, v) => { const c = list.find(([x]) => String(x) === String(v)) || list[0]; return `<button class="sm" style="margin-left:8px" onclick="G.openAtPick('${k}')">${c ? c[1] : "暂无"} ▾</button>`; };
      const P = this.atList("poolI"), W = ((CFG.wudaoRoom || {}).daos || []);
      const dn = id => (W.find(d => d.id === id) || {}).name || id;
      return `<div class="line"><div style="display:flex;align-items:center;gap:4px;white-space:nowrap">${CFG.sect.freeRoom.name}<span>用完接续</span>${sel("roomNext", this.atList("roomNext"), A.roomNext)}</div>${sw("free")}</div>
        <div class="line"><div style="display:flex;align-items:center;gap:4px;white-space:nowrap">${CFG.sect.freeGfRoom.name}<span>到期接续</span>${sel("gfNext", this.atList("gfNext"), A.gfNext)}</div>${sw("gf")}</div>
        <div class="line"><div>${CFG.sect.pool.name}${sel("poolI", P, A.poolI)}</div>${sw("pool")}</div>
        <div class="line"><div>自动领取宗门俸禄</div>${sw("salary")}</div>
        <div class="line"><div>${dn("xiulian")}悟道</div>${sw("xiulian")}</div>
        <div class="line"><div>${dn("shenhun")}悟道</div>${sw("shenhun")}</div>
        <div class="line"><div>${dn("zhandou")}悟道</div>${sw("zhandou")}</div>
        <div class="line"><div>自动出窍${sel("cqT", this.atList("cqT"), A.cqT)}</div>${sw("cq")}</div>`;
    },
    atList(k) { return k === "poolI" ? CFG.sect.pool.list.map((d, i) => [i, d.name]) : k === "roomNext" ? [[-1, "不接续"]].concat(DATA.rooms.map((r, i) => [i, r.name])) : k === "gfNext" ? [[-1, "不接续"]].concat(DATA.gfRooms.map((r, i) => [i, r.name])) : this.cultTargets(); },
    // 前往 / 自动出窍：「隐藏」按钮进入隐藏模式，逐个地图点隐藏 / 显示；隐藏的地图平时不列出（s.atHide[k] 存隐藏的目标）
    openAtPick(k, mode) {
      if (mode !== undefined) this._atHideMode = !!mode;
      const A = k === "tgt" ? this.s.cultSet : this.autoTask(), L = this.atList(k), cur = A[k] === "" || A[k] === undefined ? (L[0] || [])[0] : A[k];
      const canHide = k === "tgt" || k === "cqT", hm = canHide && this._atHideMode, H = canHide ? ((this.s.atHide || {})[k] || []) : [], hid = x => H.includes(String(x));
      const rows = L.map(([x, n], i) => hm
        ? `<div class="line"><div class="${hid(x) ? "muted" : ""}">${n}${hid(x) ? "（已隐藏）" : ""}</div><button class="sm ${hid(x) ? "on" : ""}" onclick="G.atHideSet('${k}',${i})">${hid(x) ? "显示" : "隐藏"}</button></div>`
        : hid(x) ? "" : `<div class="line"><div>${n}</div><button class="sm ${String(x) === String(cur) ? "on" : ""}" onclick="G.atPickSet('${k}',${i})">${String(x) === String(cur) ? "已选" : "选择"}</button></div>`).join("");
      this.modal(`<h2>${k === "poolI" ? CFG.sect.pool.name : k === "tgt" ? "前往" : k === "roomNext" ? "免费修炼室用完接续" : k === "gfNext" ? "免费练功房到期接续" : "自动出窍"}${hm ? "<small>点地图右边按钮隐藏 / 显示</small>" : ""}</h2>
        ${rows || `<p class="desc">${L.length ? "地图都已隐藏，点「隐藏」可以重新显示" : "暂无可选"}</p>`}
        <div class="btns">${canHide ? `<button class="${hm ? "on" : ""}" onclick="G.openAtPick('${k}',${hm ? 0 : 1})">${hm ? "完成" : "隐藏"}</button>` : ""}<button onclick="G._atHideMode=false;G.openCultSet()">返回</button></div>`);
    },
    atHideSet(k, i) {
      const it = this.atList(k)[i]; if (!it || k === "poolI" || k === "roomNext" || k === "gfNext") return;
      const s = this.s; s.atHide = s.atHide || {}; const H = s.atHide[k] = s.atHide[k] || [], x = String(it[0]), j = H.indexOf(x);
      if (j >= 0) H.splice(j, 1); else H.push(x);
      this.openAtPick(k); this.after();
    },
    atPickSet(k, i) { const it = this.atList(k)[i]; if (it) (k === "tgt" ? this.s.cultSet : this.autoTask())[k] = it[0]; this.openCultSet(); this.after(); },
    autoTaskSet(k) {
      const A = this.autoTask(), L = this.atList("cqT");
      if (A.cqT === "" && L.length) A.cqT = L[0][0];   // 没选过地图就用第一个
      if (k) { A[k] = !A[k]; this.openCultSet(); }
      this.after();
    },
    cultSetSave(k, low, high) {
      const c = this.s.cultSet, v = id => $(id) && $(id).value;
      c.low = Math.max(0, Math.floor(+(low === undefined ? v("#cs-low") : low) || 0)); c.mul = Math.max(1, Math.floor(+(high === undefined ? v("#cs-high") : high) || 10)); delete c.high; delete c.pct;
      if (k === "on") { c.on = !c.on; c.went = false; this.openCultSet(); }
      this.after();
    },

    toggleAuto() {
      this.s.auto = !this.s.auto;
      // 不重置 _lastTick：修炼 / 炼体 / 聚灵阵同一个 10 秒周期（服务器 s.last）结算，进度条跟着服务器走（用户定）
      this.log(this.s.auto ? "开启自动修炼。" : "停止自动修炼。", "sys");
      this.after();
    },
    // 顶部「坊市」：直接进凡界坊市（独立页面 tab fshop，不借世界页，不动世界页的地图 / 卷轴状态，用户定）
    openFanShop() { this.tab = "fshop"; this.render(); this.viewScroll && this.viewScroll(0); },
    /* ---------- 人物形象：存在角色存档（服务器 s.hero，换设备也生效），修炼页、神识、悟道室、头像、战斗页（img/bt_形象.webp）一起换 ---------- */
    HEROES: [["f1", "仙子 · 粉裳"], ["f2", "仙子 · 红裳"], ["f3", "魅影 · 黑纱"], ["f4", "狐仙 · 绯蕾"], ["f5", "冰仙 · 蓝蕾"], ["f6", "金冠 · 白衣"], ["f7", "月仙 · 银蓝"], ["f8", "桃仙 · 粉霞"], ["f9", "紫宸 · 仙后"], ["f10", "魅姬 · 黑蕾"], ["f11", "雪莲 · 金纱"], ["f12", "白莲 · 素纱"], ["f13", "魔后 · 赤纱"], ["f14", "星灵 · 幻纱"], ["f15", "金凤 · 鹅黄"]],
    heroId() { let k = this.s && typeof this.s.hero === "string" ? this.s.hero : ""; if (!(this.s && "hero" in this.s)) try { k = localStorage.getItem("xiu_hero") || ""; } catch (e) {} return this.HEROES.some(h => h[0] === k) ? k : this.HERO_DEF; },
    HERO_DEF: "f15",   // 默认形象：金凤 · 鹅黄（用户定）
    // 每位仙子另外几套服装（序号 1 起）：img/hero_形象_s序号.webp（打坐）、img/bt_形象_s序号.webp（战斗），0 = 原装
    HERO_SKINS: {
      f1: ["翠竹 · 青衣", "云鹤 · 黛蓝", "金桂 · 杏黄"], f2: ["雪梅 · 冰蓝", "金莲 · 孔雀蓝", "玄龙 · 赤焰"], f3: ["星月 · 夜蓝", "彼岸 · 绛红", "霜华 · 素白"],
      f4: ["翠羽 · 鹤影", "夜阑 · 云纹", "紫藤 · 金缕"], f5: ["莲粉 · 牡丹", "墨梅 · 映雪", "紫夜 · 星月"], f6: ["赤焰 · 祥云", "碧空 · 鹤浪", "翡翠 · 金莲"],
      f7: ["赤羽 · 凤鸣", "翠竹 · 清风", "墨韵 · 山河"], f8: ["碧空 · 鹤影", "碧水 · 金莲", "星河 · 夜阑"], f9: ["朱焰 · 流金", "霜华 · 映雪", "墨翠 · 牡丹"],
      f10: ["牡丹 · 赤纱", "云鹤 · 青霄", "紫藤 · 幽梦", "雪蕾 · 白纱"], f11: ["霜华 · 冰绡", "樱落 · 绯纱", "凤羽 · 紫霓"], f12: ["青鹤 · 云裳", "牡丹 · 华裳", "紫莲 · 梵衣"],
      f13: ["碧鳞 · 幽姬", "翡翠 · 魅影", "紫蝶 · 幻魅"], f14: ["樱华 · 月纱", "冰澜 · 雪纱", "金羽 · 曦纱"], f15: ["玄夜 · 墨金", "素雪 · 银白", "红色", "紫色", "紫凤 · 墨紫", "白凤 · 雪绡", "月白 · 银纹", "绯红 · 金凤", "青碧 · 水袖", "紫金 · 星云"],
    },
    heroSkin(k) { k = k === undefined ? this.heroId() : k; const n = ((this.s && this.s.heroSkin) || {})[k] | 0, L = this.HERO_SKINS[k] || []; return n > 0 && n <= L.length ? n : 0; },
    heroFile(k) { k = k === undefined ? this.heroId() : k; const n = this.heroSkin(k); return n ? `${k}_s${n}` : k; },
    setHeroSkin(k, n) { if (!this.s || !this.HERO_SKINS[k]) return; n = n | 0; const S = this.s.heroSkin = this.s.heroSkin || {}; if (n > 0 && n <= this.HERO_SKINS[k].length) S[k] = n; else delete S[k]; this.render(); },
    // where：ys 修炼页 / 神识，wd 悟道室，ava 头像
    heroImg(where) {
      const k = this.heroId();
      return where === "ava" ? `img/ava_${k}.webp` : `img/hero_${this.heroFile(k)}.webp`;
    },
    applyHeroAva() {
      const a = typeof document !== "undefined" && document.querySelector(".top-ava"); if (!a) return;
      const src = this.heroImg("ava"); if (a.dataset.hero === src) return;
      a.dataset.hero = src;
      a.style.backgroundImage = `url(${src}?v=${DATA.IMG_V})`; a.style.backgroundSize = "cover"; a.style.backgroundPosition = "center";
    },
    setHero(k) { k = this.HEROES.some(h => h[0] === k) ? k : this.HERO_DEF; if (this.s) this.s.hero = k; try { k ? localStorage.setItem("xiu_hero", k) : localStorage.removeItem("xiu_hero"); } catch (e) {} this.applyHeroAva(); this.render(); },
    heroCard() {
      const cur = this.heroId();
      return `<div class="card"><h3>人物形象<small>修炼、神识、悟道室一起更换 · 保存在角色存档</small></h3><div class="hero-grid">${this.HEROES.map(([k, n]) =>
        `<button class="hero-sw${k === cur ? " on" : ""}" onclick="G.setHero('${k}')"><img src="img/hero_${this.heroFile(k)}.webp?v=${DATA.IMG_V}" alt=""><span>${n}</span></button>`).join("")}</div>${this.heroSkinRow(cur)}</div>`;
    },
    heroSkinRow(k) {
      const L = this.HERO_SKINS[k]; if (!k || !L || !L.length) return "";
      const cur = this.heroSkin(k), name = (this.HEROES.find(h => h[0] === k) || [])[1] || "";
      return `<h3 style="margin-top:10px">服装<small>${name}</small></h3><div class="hero-grid">${["原装"].concat(L).map((n, i) =>
        `<button class="hero-sw${i === cur ? " on" : ""}" onclick="G.setHeroSkin('${k}',${i})"><img src="img/hero_${i ? `${k}_s${i}` : k}.webp?v=${DATA.IMG_V}" alt=""><span>${n}</span></button>`).join("")}</div>`;
    },
    // 修炼肉身界面（modules/body.js）
    openBody(on) { this.cultView = on ? "body" : ""; this.render(); },
    // 人物头像：点头像打开人物属性
    openProfile() {
      const s = this.s, st = this.stats(), sp = this.speed(), R0 = this.regen(false, 1), R1 = this.regenStep();
      this.modal(`<h2>${s.name}<small>${this.realmName()}</small></h2>
        <div class="stats">
          <div><span>生命</span><b id="pf-hp" style="font-weight:normal">${U.int(s.hp)}<i class="pf-sl">  /  </i>${U.int(st.hp)}</b></div><div><span>法力</span><b id="pf-mana" style="font-weight:normal">${U.int(s.mana)}<i class="pf-sl">  /  </i>${U.int(st.mana)}</b></div>
          <div><span>攻击</span>${U.int(st.atk)}</div><div><span>防御</span>${U.int(st.def)}</div>
          <div><span>命中</span>${st.hit < 100 ? U.num(st.hit) : U.int(st.hit)}</div><div><span>闪避</span>${st.dodge < 100 ? U.num(st.dodge) : U.int(st.dodge)}</div>
          <div><span>速度</span>${U.int(st.speed)}</div><div><span>暴击</span>${st.crit.toFixed(1)}%</div>
          ${DATA.elements.map(e => `<div><span>${e.name}抗</span>${U.int(st.res[e.id])}</div>`).join("")}
          ${this.eqRedTotal && this.eqRedTotal() ? `<div style="grid-column:1/-1"><span>减少伤害</span>${U.int(this.eqRedTotal())}</div>` : ""}
          ${this.syOn && this.syOn() ? `<div style="grid-column:1/-1"><span>寿元</span><b style="font-weight:normal">${this.syText()}</b></div>` : ""}
          <div style="grid-column:1/3"><span>修炼速度</span><b style="font-weight:normal">${U.int(sp.total)}<i class="pf-sl">  /  </i>10秒</b></div>
          <div style="grid-column:1/-1;height:3em;border:0;padding:0"></div>
          <div><span>功德</span>${U.fmt(s.merit || 0)}</div><div><span>愿力</span>${U.fmt(s.yuanli || 0)}</div>
          ${["xian", "ming", "mo", "shen"].map(w => { const W = (DATA.worlds || []).find(x => x.id === w); const g = this.xjGxMap ? this.xjGxMap()[w] || 0 : 0; return `<div><span>${W ? W.name : w}贡献</span>${U.fmt(g)}</div>`; }).join("")}
        </div>
        <p class="desc" style="margin-top:6px">平时每 10 秒恢复 生命 ${U.num(R0.hp)}% · 法力 ${U.num(R0.mana)}%${this.inFight() ? "（历练/探索中暂停）" : ""}；历练/探索每走一步恢复 生命 ${U.num(R1.hp)}%${R1.hpFlat ? ` + ${U.fmt(R1.hpFlat)}` : ""} · 法力 ${U.num(R1.mana)}%${R1.manaFlat ? ` + ${U.fmt(R1.manaFlat)}` : ""}</p>
        ${this.oriOf && this.oriOf().length ? `<div style="height:3em"></div><div class="ori-sec"><div class="ori-sec-t">出身</div><div class="ori-tags">${this.oriOf().map(o => `<button class="ori-tag" onclick="G.oriTip('${o.id}')">${o.name}</button>`).join("")}</div></div>` : ""}
        <div class="btns"><button onclick="G.closeModal()">关闭</button></div>`);
    },
    // 设置页：顶部四个选项 修炼设置 / 战斗设置 / 背景设置（人物形象 + 背景）/ 其他设置
    openSettings(tab) { this.cultView = "set"; this.setTab = tab || this.setTab || "cult"; this.closeModal(); this.render(); $("#view").scrollTop = 0; },
    closeSettings() { this.cultView = ""; this.render(); },
    setView() {
      const T = [["cult", "修炼设置"], ["battle", "战斗设置"], ["look", "背景设置"], ["other", "其他设置"]], t = T.some(x => x[0] === this.setTab) ? this.setTab : "cult";
      const body = t === "battle" ? this.bsetView() : t === "look" ? this.heroCard() + this.bgCard() : t === "other" ? this.otherSetHtml() : `<div class="card">${this.cultSetHtml()}</div>`;
      return `<div class="mpage cset"><div class="sub-tabs">${T.map(([k, n]) => `<button class="${k === t ? "active" : ""}" onclick="G.openSettings('${k}')">${n}</button>`).join("")}</div>
        ${body}<div class="fback"><button onclick="G.closeSettings()">返回</button></div></div>`;
    },
    // 修炼加成（弹窗）：修炼速度构成 + 丹药
    openBoost(tab) {
      if (tab) this.boostTab = tab; const t = this.boostTab === "b" ? "b" : "x";
      const s = this.s, sp = this.speed(), bs = this.bodySpeed(), L = (n, v, sm) => v ? `<div class="line"><div>${n}${sm ? `<small>${sm}</small>` : ""}</div><b>${v}</b></div>` : "";
      const P = v => `+${U.num(Math.round(v * 100) / 100)}%`, F = v => `+${U.fmt(v)}`;
      const ORI = ks => (this.oriOf ? this.oriOf() : []).map(o => { const v = ks.reduce((t, k) => t + (+o[k] || 0), 0); return v ? L(o.name, P(v)) : ""; }).join("");   // 出身写具体名字（用户定）
      const roomNm = this.freeCultOn() ? `${CFG.sect.freeRoom.name}（剩余 ${s.freeCult.left} 次）` : s.room >= 0 && s.sect ? DATA.rooms[s.room].name : "";
      // 顶部两个按钮：修为速度 / 炼体速度，不要标题；弹窗固定 62vh，里面数据滑动（用户定）；只列有数值的来源，出身单独一行
      const tabs = `<div class="sub-tabs"><button class="${t === "x" ? "active" : ""}" onclick="G.openBoost('x')">修为速度</button><button class="${t === "b" ? "active" : ""}" onclick="G.openBoost('b')">炼体速度</button></div>`;
      const body = t === "x" ? `<h3>${U.num(sp.total)} 修为 / 10秒</h3>
        ${L("修为境界", sp.xs && F(sp.xs))}${L("肉身境界", sp.rs && F(sp.rs))}${L("秘诀", sp.gfc && F(sp.gfc))}${L("聚元秘法", sp.mifa && F(sp.mifa))}${L("灵果", sp.lgc && F(sp.lgc))}${L("神界感悟", sp.sjc && F(sp.sjc))}
        <div class="line"><div>基础合计</div><b>${U.num(sp.base)}</b></div>
        ${L("聚灵阵", sp.arrPct && P(sp.arrPct), `${s.array.lv} 级`)}${L("聚元秘法圆满", (sp.mfPct - sp.ori) && P(sp.mfPct - sp.ori))}${ORI(["cultPct"])}${L("道童辅助修炼", sp.svPct && P(sp.svPct))}${L("经脉光点", sp.jmPct && P(sp.jmPct))}${L("修炼真意", sp.zyPct && P(sp.zyPct))}
        ${L("丹药", sp.pill && P(sp.pill))}${L("修炼室", sp.room && P(sp.room), roomNm)}${L("经脉", sp.jm && F(sp.jm), "最后直接加")}`
      : `<h3>${U.num(bs.total)} 气血 / 10秒</h3>
        ${L("肉身境界", bs.base && F(bs.base))}${L("修为境界", bs.xw && F(bs.xw))}${L("炼体秘诀", bs.gfB && F(bs.gfB))}${L("炼体秘法", bs.mf && F(bs.mf))}${L("灵果", bs.lgB && F(bs.lgB))}${L("神界感悟", bs.sjB && F(bs.sjB))}
        <div class="line"><div>基础合计</div><b>${U.num(bs.base + bs.gf + bs.mf + bs.xw)}</b></div>
        ${L("聚灵阵", bs.arr && P(bs.arr), `${s.array.lv} 级`)}${L("炼体秘法圆满", (bs.mfPct - bs.ori) && P(bs.mfPct - bs.ori))}${ORI(["bodyPct", "cultPct"])}${L("道童辅助修炼", bs.svPct && P(bs.svPct))}${L("经脉光点", bs.jmPct && P(bs.jmPct))}${L("炼体真意", bs.zyPct && P(bs.zyPct))}${bs.room ? L("修炼室", P(bs.room), roomNm) : sp.room ? L("修炼室", P(sp.room), `${roomNm} · ${this.exBlocksCult() ? "历练 / 探索中" : this.bodyMax() ? "已达极境" : "未在修炼"}，暂不生效`) : ""}${L("经脉", bs.jm && F(bs.jm), "最后直接加")}`;
      if (t === "b") return this.modal(`${tabs}<div style="height:62vh;overflow-y:auto;-webkit-overflow-scrolling:touch">${body}</div><div class="btns"><button onclick="G.closeModal()">关闭</button></div>`);
      this.modal(`${tabs}<div style="height:62vh;overflow-y:auto;-webkit-overflow-scrolling:touch">${body}
        <h3 style="margin-top:10px">丹药</h3>
        ${Object.keys(DATA.pills).map(t => {
          const b = s.buffs[t], on = b && b.left > 0, i = this.bestPillIndex(t);
          const cnt = s.bag.filter(x => x && x.t === "pill" && x.type === t && this.canUsePill(x.g)).reduce((a, x) => a + x.n, 0);
          if (!on && !cnt) return "";   // 没生效、也没有能吃的就不显示
          return `<div class="line"><div><img src="${DATA.pillIcon(t)}" alt="" style="width:30px;height:30px;float:left;margin-right:6px">${DATA.pills[t].name}<small>${on ? `+${Math.round(b.pct)}%，剩余 ${b.left} 次修炼` : "未生效"} · 可用 ${cnt} 枚</small></div>
          <div><button data-refresh="openBoost" class="sm" onclick="G.manualPill('${t}')" ${i < 0 ? "disabled" : ""}>服用</button>
          <button data-refresh="openBoost" class="sm ${s.autoPill[t] ? "on" : ""}" onclick="G.toggleAutoPill('${t}')">自动${s.autoPill[t] ? "开" : "关"}</button></div></div>`;
        }).join("")}
        </div><div class="btns"><button onclick="G.closeModal()">关闭</button></div>`);
    },

    canBreak() { return this.s.exp >= this.needExp() && (this.s.mortal || this.s.L < DATA.realms.length * DATA.LAYERS - 1); },
    isMajor() { return !this.s.mortal && this.layer() === DATA.LAYERS - 1; },
    // 这次突破是否要渡雷劫（突破后的层序 ≥ trib.START）
    needTrib() { return !this.s.mortal && !DATA.isTest() && this.s.L + 1 >= CFG.trib.START; },   // 测试模式不渡劫

    // 渡劫（准备页、劫云、结算）在 modules/trib.js

    // 手动突破
    breakthrough() {
      if (this.s.trib) return this.openTrib();
      if (!this.canBreak()) return;
      const s = this.s, major = this.isMajor();
      if (this.needTrib()) return this.startTrib();   // 没有准备页，直接渡劫
      if (s.mortal) { // 凡人 → 练气期一层
        s.exp -= this.needExp(); s.mortal = false; this.brRoll("xw", s.L); this.dirty();
        const st = this.stats(); s.hp = st.hp; s.mana = st.mana;
        this.log("引气入体，你正式踏入仙途——【练气一层】！", "gold");
        if (this.realmRwCheck) this.realmRwCheck();   // 境界奖励
        return this.after();
      }
      // 不需要渡劫的突破：修为够了直接成功
      s.exp -= this.needExp(); s.L++; this.brRoll("xw", s.L);
      this.dirty();
      const st = this.stats(); s.hp = st.hp; s.mana = st.mana;
      this.log(major ? `天地异象！你成功踏入【${this.realmName()}】！` : `突破至【${this.realmName()}】。`, major ? "gold" : "good");
      if (this.realmRwCheck) this.realmRwCheck();   // 境界奖励
      this.after();
    },

    /* ---------- 丹药（只加修炼速度） ---------- */
    canUsePill(grade) { return grade === this.r(); }, // 只能服用与当前境界对应品质的丹药
    // 找背包里能吃的最高品质丹药
    bestPillIndex(type) {
      let best = -1;
      this.s.bag.forEach((it, i) => {
        if (it && it.t === "pill" && it.type === type && this.canUsePill(it.g) && (best < 0 || it.g > this.s.bag[best].g)) best = i;
      });
      return best;
    },
    usePill(i, silent) {
      if (this.tribBusy && this.tribBusy()) return this.log("渡劫中不能服用丹药。", "sys");
      const it = this.s.bag[i];
      if (!it || it.t !== "pill") return false;
      if (!this.canUsePill(it.g)) { this.log(`${this.itemName(it)}品质过低，你已无法服用。`, "sys"); return false; }
      const p = DATA.pills[it.type], pct = DATA.pillPct(it.type, it.g), b = this.s.buffs[it.type];
      // 同类丹药效果不叠加加成，取较高值，持续次数累加
      if (b && b.left > 0) { b.pct = Math.max(b.pct, pct); b.left += p.dur; }
      else this.s.buffs[it.type] = { pct, left: p.dur };
      this.log(`服下${this.itemName(it)}，修炼速度 +${Math.round(pct)}%（剩余${this.s.buffs[it.type].left}次修炼）`, "good");
      this.removeAt(i);
      this.dirty();
      if (!silent) this.after();
      return true;
    },
    manualPill(t) {
      const i = this.bestPillIndex(t);
      if (i < 0) return this.log(`背包里没有可服用的${DATA.pills[t].name}，可去 世界→坊市 购买。`, "sys");
      this.usePill(i);
    },
    toggleAutoPill(t) { this.s.autoPill[t] = !this.s.autoPill[t]; this.after(); },
  },

  view() {
    const s = this.s, sp = this.speed(), cap = this.lingCap();
    if (this.cultView === "body") return this.bodyView();   // 修炼肉身（modules/body.js）
    if (this.cultView === "shenshi") return this.shenshiView();
    if (this.cultView === "jingmai" && this.ngHas && !this.ngHas()) this.cultView = "";   // 没学太上内观经不能进经脉
    if (this.cultView === "jingmai") return this.jingmaiView();   // 经脉（modules/jingmai.js）
    if (this.cultView === "set") return this.setView();   // 设置（修炼 / 战斗 / 其他）
    this.applyHeroAva();
    const can = this.canBreak(), need = this.needExp(), bodyMax = this.bodyMax(), bodyNeed = bodyMax ? 0 : this.bodyNeed();
    const block = this.isCultivating() ? this.cultivateBlock() : "";
    const brk = s.trib ? (s.trib.result ? "查看结果" : "渡劫中…") : can ? (this.needTrib() ? "渡 劫" : "突 破") : "修为未满";
    // 参考布局：仙山背景上人物打坐、身前金丹法轮；左右圆钮（神识 / 修炼增幅）；下方效率、总修为横幅；再下境界 / 肉身 / 灵气三行
    const pct = (a, b) => Math.max(0, Math.min(100, b > 0 ? a / b * 100 : 100)).toFixed(1);
    const row = (ico, tag, name, val, fill, cls, btn) => `
      <div class="cult-row">
        <div class="cult-ico"><i>${tag}</i></div>
        <div class="cult-name">${name}</div>
        <div class="cult-val ${cls}"><s style="width:${fill}%"></s><span>${val}</span></div>
        ${btn}
      </div>`;
    // 状态条：单行撑紧（短名 + 百分比 + 剩余时间），4 条全开也只占左上角一小块，不挡打坐人物上半身
    const buffs = this.giftBuffDefs ? Object.entries(this.giftBuffDefs()).filter(([k]) => this.buffLeft(k) > 0)
      .map(([k, d]) => { const ms = this.buffLeft(k), h = Math.floor(ms / 3600000), m = Math.floor(ms % 3600000 / 60000);
        const left = h >= 24 ? Math.floor(h / 24) + "天" + (h % 24 ? h % 24 + "小时" : "") : h >= 1 ? h + "小时" + (m ? m + "分" : "") : Math.max(1, m) + "分";
        return `<div class="cult-buff">${d.short || d.name} ${d.pct}%<small>剩 ${left}</small></div>`; }).join("") : "";
    return `
    <div class="cult-stage">
      <div class="cult-aura"></div>
      ${buffs ? `<div class="cult-buffs">${buffs}</div>` : ""}
      <img class="cult-hero" src="${this.heroImg("ys")}?v=${DATA.IMG_V}" alt="">
      <div class="cult-dan" onclick="G.openJingmai(true)" title="经脉">${this.jmMini ? this.jmMini() : ""}<i></i><b></b></div>
      <button class="cult-orb l ring hp" id="orb-hp" style="--p:${this.orbPct("hp")}" onclick="G.openShenshi(true)"><span>神识</span></button>
      <button class="cult-orb r ring mp" id="orb-mp" style="--p:${this.orbPct("mana")}" onclick="G.openBoost()"><span>修炼<br>增幅</span></button>
      <div class="cult-info">
        <div class="cult-eff">当前修炼效率：<b>${U.num(sp.total)}</b> / 10秒</div>
        <div class="cult-tick"><div id="tick-bar"></div></div>
        <div class="cult-total"><span>总修为：</span><b>${U.fmt(s.exp)}</b></div>
        ${!this.isCultivating() || block ? `<p class="cult-wish bad">${!this.isCultivating() ? "自动修炼已关闭" : block}</p>` : ""}
      </div>
    </div>
    <div class="cult-panel">
      ${row("境", "境界", this.realmName(), `${U.fmt(need)} 修为`, pct(s.exp, need), "",
        `<button class="cult-btn" onclick="G.breakthrough()" ${can || s.trib ? "" : "disabled"}>${brk}</button>`)}
      ${row("身", "肉身", this.bodyName(), `${U.fmt(s.bodyExp)}${bodyMax ? "" : ` / ${U.fmt(bodyNeed)}`} 气血`, bodyMax ? 100 : pct(s.bodyExp, bodyNeed), "hp",
        `<button class="cult-btn" onclick="G.openBody(true)">炼 体</button>`)}
      ${row("灵", "灵气", s.auto ? "修炼中" : "修炼已停", `${U.fmt(s.ling)} / ${U.fmt(cap)}`, pct(s.ling, cap), "ling",
        `<button class="cult-btn ${s.auto ? "on" : ""}" onclick="G.toggleAuto()">${s.auto ? "停 止" : "修 炼"}</button>`)}
    </div>`;
  },
});
