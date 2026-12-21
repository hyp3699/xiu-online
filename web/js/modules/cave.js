/* =====================================================================
 * 模块：洞府
 * ---------------------------------------------------------------------
 * 房间：聚灵阵、炼丹房、炼器室、灵根、灵药园、悟道室、阵法室、道童居
 * （房间列表在 data/cave.js 的 DATA.caveRooms；炼丹房、炼器室见 craft.js，灵药园见 garden.js）
 *
 * 聚灵阵：
 * - 每 10 秒聚集一次灵气（有进度条），灵气是修炼的“燃料”
 * - 同时给修炼速度加倍率（见 data/cave.js 的 factor）
 * - 聚灵速度只由聚灵阵等级决定，境界提升不会增加
 * - 初始 0 级
 * - 可以用灵石手动补充灵气，或开启“灵气不足时自动补充”
 * ===================================================================== */
G.module({
  id: "cave",
  tab: "cave",

  defaults: () => ({
    ling: CFG.start.ling,                                     // 当前灵气
    array: { lv: 0, on: true, autoRefill: false }, // 聚灵阵（初始 0 级）
    lzSlot: Array(CFG.lingzhu.SLOTS).fill(null),     // 聚灵阵灵珠格：{ ft 属性序号, v 聚灵 }，null = 空
    zqSlot: Array((CFG.zhenqi || {}).SLOTS || 5).fill(null),   // 聚灵阵阵旗格：{ ft }（ft = 属性 × 30 + 阶），null = 空；效果见 zqEff
  }),

  // 每 10 秒聚集灵气
  tick() {
    if (this.lmTick) this.lmTick();   // 隐世宗门灵脉：恢复灵气、租借按小时扣好感（world.js）
    if (this.zfTick) this.zfTick();   // 阵法室：属性阵修炼到时结算（formation.js；主动阵战斗按次收费，运转另按 10 秒扣 zfKeep）
    const cap = this.lingCap(); if (this.s.ling < cap) this.s.ling = Math.min(cap, this.s.ling + this.speed().gather);   // 上限只挡聚灵，上限变低时不删已有灵气
    if (this.zfKeepTick) this.zfKeepTick();   // 主动阵法运转消耗（每 10 秒，formation.js zfKeep）
  },

  api: {
    // 其他房间的页面（炼丹房、炼器室、灵药园在各自模块里登记：G.caveViews.房间id = function）
    caveViews: {},
    arrayFactor() { return DATA.array.factor(this.s.array.lv); },
    arrayGfCut() { return DATA.array.gfStudy ? DATA.array.gfStudy((this.s.array || {}).lv || 0) : 0; },   // 聚灵阵每 30 级减少功法修炼时间 %
    // 每 10 秒聚灵量（只由等级决定，开关不影响）
    gatherAmount() { return this.gatherRaw() * (1 + this.zqEff().gather / 100); },   // 阵旗聚灵 % 乘在合计上
    gatherRaw() { return DATA.array.gather(this.s.array.lv) + this.gatherLz() + this.gatherServant() + DATA.array.flat(this.s.array.lv) + (this.servantFlat ? this.servantFlat() : 0) + (this.xdJlGather ? this.xdJlGather() : 0); },   // 固定聚灵（聚灵阵固定、道童固定、四界坊市聚灵阵心得）最后加，不吃道童等加成
    gatherServant() { return (DATA.array.gather(this.s.array.lv) + this.gatherLz()) * (this.servantPct ? this.servantPct("zhen") : 0) / 100; },   // 道童阵法辅助：聚灵 +%
    // 聚灵加成明细弹窗（聚灵阵页「聚灵加成」按钮）
    openGatherInfo() {
      const s = this.s, lv = (s.array || {}).lv || 0, base = DATA.array.gather(lv), lz = this.gatherLz(), pct = this.servantPct ? this.servantPct("zhen") : 0,
        sv = this.gatherServant(), fl = DATA.array.flat(lv), sf = this.servantFlat ? this.servantFlat() : 0, line = (a, b, sub) => `<div class="line"><div>${a}${sub ? `<br><small class="desc">${sub}</small>` : ""}</div><b>${b}</b></div>`;
      const lzs = (s.lzSlot || []).map(z => z ? `${DATA.smName("lz", z.ft)} +${U.num(z.v)}` : "").filter(Boolean);
      this.modal(`<h2>聚灵加成<small> 每 10 秒</small></h2>
        ${line(`${DATA.caveName("array")} ${lv} 级`, "+" + U.num(base))}
        ${line("灵珠", "+" + U.num(lz), lzs.length ? lzs.join("、") : "未放灵珠")}
        ${line("道童阵法辅助", "+" + U.num(sv), `${DATA.caveName("array")}和灵珠合计 +${U.num(pct)}%`)}
        ${line(`${DATA.caveName("array")}固定聚灵`, "+" + U.num(fl))}
        ${line("道童固定聚灵", "+" + U.num(sf))}
        ${(n => n > 0 ? line("聚灵阵心得", "+" + U.num(n)) : "")(this.xdJlGather ? this.xdJlGather() : 0)}
        ${(e => e.gather > 0 ? line("阵旗", "×" + U.dec(1 + e.gather / 100, 3), `聚灵合计 +${U.dec(e.gather)}%（乘在合计上）`) : "")(this.zqEff())}
        ${line("<b>聚灵合计</b>", "+" + U.int(this.gatherAmount()))}
        <h3 style="margin-top:12px">灵气消耗</h3>
        ${(u => line("修为修炼", U.num(u.exp)) + line("肉身修炼", U.num(u.body)) + line("功法修炼", U.num(u.gf)))(this.lingUseParts())}
        ${(o => o.gf + o.exp + o.body > 0 ? line("神识功法《敛息归元诀》", "减少消耗 " + U.num(o.gf + o.exp + o.body)) : "")(this.lxShare ? this.lxShare() : { gf: 0, exp: 0, body: 0 })}
        ${line("阵法运转", U.num(this.zfKeep ? this.zfKeep() : 0))}
        ${this.lmActive && this.lmActive() ? line("开启的灵脉灵气", U.num(Math.floor(this.lmAvail())), "只抵扣修为、肉身、功法修炼：够就整份扣灵脉（不吃阵旗），不够扣聚灵阵灵气") : ""}
        ${(e => e.cut > 0 ? line("阵旗", `消耗 −${U.dec(e.cut)}%`, "其他减免算完后再减，以上各项已减") : "")(this.zqEff())}
        ${line("<b>消耗合计</b>", (u => u ? "−" + U.num(u) : "0")(this.lingUse() + (this.zfKeep ? this.zfKeep() : 0)))}
        <div class="btns"><button onclick="G.closeModal()">关闭</button></div>`);
    },
    // 阵旗效果（config/array.js CFG.zhenqi GATHER_PCT / LING_CUT）：{ gather 聚灵 %, cut 灵气消耗减少 % }
    zqOne(ft, arr) { const Z = CFG.zhenqi, g = DATA.zqG(ft), n = DATA.zqN(ft) + 1; let v = 0; for (let k = 0; k < g; k++) v += Z.CARRY ? (arr[k] || 0) * Z.TIERS : 0; return v + (arr[g] || 0) * n; },
    zqEff() { const Z = CFG.zhenqi, o = { gather: 0, cut: 0 }; if (!Z) return o;
      for (const z of this.s.zqSlot || []) if (z) { o.gather += this.zqOne(z.ft, Z.GATHER_PCT || []); o.cut += this.zqOne(z.ft, Z.LING_CUT || []); }
      o.cut = Math.min(100, o.cut); return o; },
    zqTxt(ft) { const Z = CFG.zhenqi; return `聚灵 +${U.dec(this.zqOne(ft, Z.GATHER_PCT || []))}% · 灵气消耗 −${U.dec(this.zqOne(ft, Z.LING_CUT || []))}%`; },   // 一面阵旗的效果
    zqLingK() { return 1 - this.zqEff().cut / 100; },   // 灵气消耗乘这个
    gatherLz() { return (this.s.lzSlot || []).reduce((t, z) => t + (z ? DATA.lzVal(z.ft, z.n) : 0), 0); },   // 灵珠格聚灵 = 本阶聚灵 + 强化次数 × 本品每次强化
    lingCap() { const sp = this.speed(); return Math.max(100, sp.gather * DATA.LING_CAP_GATHER + sp.total * DATA.LING_CAP_SPEED); },
    // 每 10 秒修炼消耗的灵气：修为修炼 + 肉身修炼 + 功法修炼（只算正在进行的）
    lingUse() { const p = this.lingUseParts(); return p.exp + p.body + p.gf; },
    lingUseParts() {   // 各项修炼每 10 秒实际消耗（已扣敛息等减免）
      const s = this.s, o = { exp: 0, body: 0, gf: 0 };
      if (s.auto && this.hasMijue() && !this.exBlocksCult()) o.exp = Math.max(0, this.speed().total - this.wdRed("exp"));
      if (s.bodyAuto && this.hasTijue() && !this.exBlocksCult() && !this.bodyMax()) o.body = Math.max(0, this.bodySpeed().total * Math.max(0.0001, CFG.body.LING_RATE || 1) - this.wdRed("body"));
      const st = s.gfStudy;
      if (st && st.done < st.total) { const R = this.gfRoomNow(DATA.skillInfo(st.id, s.gongfa[st.id] || 1)); o.gf = this.ssGfPer(st.per * (R ? R.mul : 1)) * DATA.STUDY_SETTLE(); }
      return o;
    },
    lingPerStone() { return DATA.array.STONE_LING; }, // 固定数值
    // 保留灵石：补充灵气（手动、自动）都不会把灵石用到这个数以下（用户定）
    stoneKeep() { return Math.max(0, Math.floor(+(this.s.array || {}).keepStone || 0)); },
    refillStone() { return Math.max(0, Math.floor(this.s.stone - this.stoneKeep())); },
    setKeepStone(n) { n = Math.floor(+n); if (!Number.isFinite(n) || n < 0) return this.log("数量无效。", "sys");
      this.s.array.keepStone = Math.min(n, 1e15); this.log(n ? `补充灵气时保留 ${U.fmt(n)} 灵石。` : "补充灵气不再保留灵石。", "sys"); this.after(); },
    openKeepStone() {
      this.modal(`<h2>保留灵石</h2><p class="desc" style="text-align:center">补充灵气（包括自动补充）时，灵石不会用到这个数以下</p>
        <div class="line"><div>保留数量</div><input id="keep-n" type="number" min="0" value="${this.stoneKeep()}" style="width:9em"></div>
        <div class="btns"><button class="primary" onclick="G.setKeepStone(document.getElementById('keep-n').value);G.openBuyLing()">确定</button><button onclick="G.openBuyLing()">返回</button></div>`);
    },

    // 用灵石补充灵气，stones 为 "fill" 时补满
    buyLing(stones) {
      const cap = this.lingCap(), rate = this.lingPerStone();
      const need = Math.ceil((cap - this.s.ling) / rate);
      if (stones === "fill") stones = need;
      else stones = Math.floor(+stones);
      if (!Number.isFinite(stones)) return this.log("数量无效。", "sys");
      stones = Math.min(stones, need, this.refillStone());
      if (stones <= 0) return this.log(this.s.ling >= cap ? "灵气已满。" : this.stoneKeep() ? `灵石不足（保留 ${U.fmt(this.stoneKeep())} 灵石）。` : "灵石不足。", "sys");
      this.s.stone -= stones;
      this.s.ling = Math.min(cap, this.s.ling + stones * rate);
      this.log(`消耗 ${U.fmt(stones)} 灵石，补充灵气 ${U.fmt(stones * rate)}。`, "good");
      this.after();
    },
    // 灵气换灵石：每 LING_STONE 灵气换 1 灵石；want = 换几个灵石（不填 = 全部兑换）
    lingToStone(want) {
      const per = DATA.array.LING_STONE, n = Math.min(want === undefined || want === null ? Infinity : Math.floor(+want), Math.floor(this.s.ling / per));
      if (!Number.isFinite(n) || n <= 0) return this.log(`灵气不足 ${U.fmt(per)}。`, "sys");
      this.s.ling -= n * per; this.s.stone += n;
      this.log(`消耗灵气 ${U.fmt(n * per)}，换得 ${U.fmt(n)} 灵石。`, "good");
      this.after();
    },
    /* ---------- 兑换灵石 / 补充灵气：弹窗操作 ---------- */
    openLingStone() {
      this.modal(`<h2>兑换灵石<small> ${U.fmt(DATA.array.LING_STONE)} 灵气 = 1 灵石</small></h2>
        <div class="line"><div>灵气</div><b>${U.fmt(this.s.ling)}</b></div><div class="line"><div>灵石</div><b>${U.fmt(this.s.stone)}</b></div>
        <div class="btns"><button data-refresh="openLingStone" onclick="G.lingToStone(1)">换1灵石</button><button data-refresh="openLingStone" onclick="G.lingToStone(100)">换100灵石</button>
        <button data-refresh="openLingStone" onclick="G.lingToStone(10000)">换1万灵石</button><button class="primary" data-refresh="openLingStone" onclick="G.lingToStone()">全部兑换</button>
        <button onclick="G.closeModal()">关闭</button></div>`);
    },
    openBuyLing() {
      const a = this.s.array;
      this.modal(`<h2>补充灵气<small> 1 灵石 = ${U.fmt(this.lingPerStone())} 灵气</small></h2>
        <div class="line"><div>灵气</div><b>${U.fmt(this.s.ling)} / ${U.fmt(this.lingCap())}</b></div><div class="line"><div>灵石</div><b>${U.fmt(this.s.stone)}</b></div>
        <div class="btns"><button data-refresh="openBuyLing" onclick="G.buyLing(1)">补充1灵石</button><button data-refresh="openBuyLing" onclick="G.buyLing(100)">补充100灵石</button>
        <button data-refresh="openBuyLing" onclick="G.buyLing(10000)">补充1万灵石</button><button class="primary" data-refresh="openBuyLing" onclick="G.buyLing('fill')">补满灵气</button>
        <button style="flex-basis:100%" onclick="G.openKeepStone()">保留灵石${this.stoneKeep() ? ` ${U.fmt(this.stoneKeep())}` : ""}</button>
        <button data-refresh="openBuyLing" class="${a.autoRefill ? "on" : ""}" style="flex-basis:100%" onclick="G.toggleRefill()">灵气不足时自动用灵石补充：${a.autoRefill ? "开" : "关"}</button>
        <button onclick="G.closeModal()">关闭</button></div>`);
    },
    /* ---------- 灵珠格：点空格放入背包里的灵珠，点灵珠强化 ---------- */
    // 联网时强化结果由服务器推回：把灵珠弹窗记成当前弹窗的打开函数，状态到了 refreshOpenModal 按新数量重画（不然要关掉再开才更新灵晶，2026-12-07）
    lzOpen(i) { this.lzOpen0(i); if (typeof document !== "undefined") this._modalOpener = { key: "lzOpen0", fn: this.lzOpen0, args: [i] }; },
    // 灵珠格强化次数：放着灵珠时记在 z.n，取下后记在 s.lzN[格]（放回别的灵珠接着用，按新灵珠的品算，用户定 2026-12-21）
    lzN(i) { const z = (this.s.lzSlot || [])[i]; return z ? Math.max(0, +z.n || 0) : Math.max(0, +((this.s.lzN || [])[i]) || 0); },
    lzOpen0(i) {
      const C = CFG.lingzhu, z = this.s.lzSlot[i];
      if (z) {
        const el = DATA.lzEl(z.ft), per = C.ENH_JING, ps = C.ENH_STONE || 0, have = this.smCount("lj", el), can = k => have >= per * k && (this.s.stone || 0) >= ps * k;
        return this.modal(`<h2>${DATA.li(DATA.smIcon("lz", z.ft), "lz-glow")}${DATA.smName("lz", z.ft)}<small> 聚灵 +${U.fmt(DATA.lzVal(z.ft, z.n))}</small></h2>
          <p>本阶聚灵 +${U.fmt(DATA.lzBase(z.ft))}，已强化 ${U.fmt(z.n || 0)} 次 × ${U.fmt(DATA.lzEnhOf(z.ft))}。取下后格子记着强化次数，放回更高阶的灵珠按新品级算。</p>
          <p>每次强化：消耗${DATA.smName("lj", el)} ×${per}${ps ? `、灵石 ${U.fmt(ps)}` : ""}，聚灵 +${U.fmt(DATA.lzEnhOf(z.ft))}（拥有${DATA.smName("lj", el)} ${U.fmt(have)}）</p>
          <div class="btns"><button class="primary" onclick="G.lzEnh(${i},1)" ${can(1) ? "" : "disabled"}>强化</button>
          <button onclick="G.lzEnh(${i},10)" ${can(10) ? "" : "disabled"}>强化10次</button>
          <button onclick="G.lzEnh(${i},0)" ${can(1) ? "" : "disabled"}>全部强化</button><button onclick="G.lzTake(${i})">取下</button><button onclick="G.closeModal()">关闭</button></div>`);
      }
      const n0 = this.lzN(i), own = [];
      for (let ft = C.NAMES.length * DATA.LZ_T - 1; ft >= 0; ft--) { const k = this.smCount("lz", ft); if (k > 0) own.push([ft, k]); }
      own.sort((a, b) => DATA.lzVal(b[0], n0) - DATA.lzVal(a[0], n0));
      this.modal(`<h2>灵珠格</h2>${n0 ? `<p>这一格已强化 ${U.fmt(n0)} 次，放入后按灵珠的品级算。</p>` : ""}${own.length ? own.map(([ft, n]) => `<div class="line"><div>${DATA.li(DATA.smIcon("lz", ft), "lz-glow")}${DATA.smName("lz", ft)}<small>拥有 ${n} · 聚灵 +${U.fmt(DATA.lzVal(ft, n0))}</small></div>
        <button class="sm primary" onclick="G.lzPut(${i},${ft})">放入</button></div>`).join("") : "<p>背包里没有灵珠。</p>"}
        <div class="btns"><button onclick="G.closeModal()">关闭</button></div>`);
    },
    lzPut(i, ft) {
      i = Math.floor(+i); ft = Math.floor(+ft); if (!(i >= 0 && i < CFG.lingzhu.SLOTS)) return;   // 只能放 SLOTS 格（不查下标就能放无限颗、或撑大数组）
      if (!(ft >= 0 && ft < CFG.lingzhu.NAMES.length * DATA.LZ_T)) return;
      const s = this.s; if (s.lzSlot[i] || !this.takeSm("lz", 1, ft)) return;
      const n = this.lzN(i); s.lzSlot[i] = { ft, n }; s.lzSlot[i].v = DATA.lzVal(ft, n); if (Array.isArray(s.lzN)) s.lzN[i] = 0;
      this.log(`${DATA.smName("lz", ft)}放入聚灵阵，聚灵 +${U.fmt(s.lzSlot[i].v)}。`, "good"); this.after(); this.lzOpen(i);
    },
    lzTake(i) {   // 取下：灵珠回背包，强化次数留在格子上
      i = Math.floor(+i); if (!(i >= 0 && i < CFG.lingzhu.SLOTS)) return;
      const s = this.s, z = s.lzSlot[i]; if (!z) return;
      if (!this.addSm("lz", 1, z.ft)) return this.log("背包已满。", "sys");
      if (!Array.isArray(s.lzN)) s.lzN = []; while (s.lzN.length < CFG.lingzhu.SLOTS) s.lzN.push(0);
      s.lzN[i] = Math.max(0, +z.n || 0); s.lzSlot[i] = null;
      this.log(`${DATA.smName("lz", z.ft)}取下，格子保留强化 ${s.lzN[i]} 次。`, "sys"); this.after(); this.lzOpen(i);
    },
    lzEnh(i, times) {
      i = Math.floor(+i); if (!(i >= 0 && i < CFG.lingzhu.SLOTS)) return;
      const C = CFG.lingzhu, z = this.s.lzSlot[i]; if (!z) return;
      const el = DATA.lzEl(z.ft), ek = DATA.lzEnhOf(z.ft);
      // 按钮传 Infinity 时 JSON 序列化成 null，Math.min(null, ...) = 0 永远失败：
      // 0 / null / undefined 都表示「全部」，其它数按次数算。
      const ps = C.ENH_STONE || 0, byJ = Math.floor(this.smCount("lj", el) / C.ENH_JING), byS = ps ? Math.floor((this.s.stone || 0) / ps) : Infinity, max = Math.min(byJ, byS);   // 每次强化另扣固定灵石 ENH_STONE
      const n = times ? Math.min(Math.floor(+times), max) : max;   // 0/null = 全部哨兵保留，负数/小数先取整，负数走下面 n<=0 退出
      if (n <= 0) return this.log(byS < 1 && byJ >= 1 ? "灵石不足。" : `${DATA.smName("lj", el)}不足。`, "sys");
      if (!this.takeSm("lj", n * C.ENH_JING, el)) return this.log(`${DATA.smName("lj", el)}不足。`, "sys");
      this.s.stone -= n * ps;
      z.n = (z.n || 0) + n; z.v = DATA.lzVal(z.ft, z.n);
      this.log(`${DATA.smName("lz", z.ft)}强化 ${n} 次，聚灵 +${U.fmt(n * ek)}。`, "good"); this.after(); this.lzOpen(i);
    },
    /* ---------- 阵旗格：点空格放入背包里的阵旗，点阵旗可取下（效果见 zqEff，config/array.js CFG.zhenqi） ---------- */
    zqSlots() { const s = this.s, N = CFG.zhenqi.SLOTS; if (!Array.isArray(s.zqSlot)) s.zqSlot = []; while (s.zqSlot.length < N) s.zqSlot.push(null); return s.zqSlot; },
    openZq(i) {
      const Z = CFG.zhenqi, z = this.zqSlots()[i];
      if (z) return this.modal(`<h2>${DATA.li(DATA.smIcon("zq", z.ft))}${DATA.zqNm(z.ft)}<small> ${DATA.zqTier(z.ft)}</small></h2><p>${Z.DESC}</p><p class="c-green">${this.zqTxt(z.ft)}</p>
        <div class="btns"><button onclick="G.zqTake(${i})">取下</button><button onclick="G.closeModal()">关闭</button></div>`);
      const T = Z.TIERS * Z.GRADES.length, own = [];
      for (let ft = Z.NAMES.length * T - 1; ft >= 0; ft--) { const n = this.smCount("zq", ft); if (n > 0) own.push([ft, n]); }
      own.sort((a, b) => DATA.zqT(b[0]) - DATA.zqT(a[0]) || DATA.zqEl(a[0]) - DATA.zqEl(b[0]));   // 高阶在前
      this.modal(`<h2>阵旗格</h2>${own.length ? own.map(([ft, n]) => `<div class="line"><div>${DATA.li(DATA.smIcon("zq", ft))}${DATA.zqNm(ft)}<small>${DATA.zqTier(ft)} · 拥有 ${n}<br>${this.zqTxt(ft)}</small></div>
        <button class="sm primary" onclick="G.zqPut(${i},${ft})">放入</button></div>`).join("") : "<p>背包里没有阵旗。</p>"}
        <div class="btns"><button onclick="G.closeModal()">关闭</button></div>`);
    },
    zqPut(i, ft) {
      const sl = this.zqSlots(); i = Math.floor(+i); ft = Math.floor(+ft);
      if (!(i >= 0 && i < CFG.zhenqi.SLOTS) || sl[i] || !(ft >= 0) || !this.takeSm("zq", 1, ft)) return;
      sl[i] = { ft };
      this.log(`${DATA.smName("zq", ft)}插入聚灵阵。`, "good"); this.closeModal(); this.after();
    },
    zqTake(i) {
      const sl = this.zqSlots(); i = Math.floor(+i); const z = sl[i]; if (!z) return;
      if (!this.addSm("zq", 1, z.ft)) return this.log("背包已满。", "sys");
      sl[i] = null; this.log(`取下${DATA.smName("zq", z.ft)}。`, "sys"); this.closeModal(); this.after();
    },
    toggleRefill() { this.s.array.autoRefill = !this.s.array.autoRefill; this.after(); },

    // 升级聚灵阵，times 为最多升几级
    upgradeArray(times) {
      times = Math.floor(+times);   // 小数向下取整，负数/0 走下面循环 0 次、只提示，不升级
      let n = 0;
      while (n < times && this.s.array.lv < DATA.array.MAX) {
        const c = DATA.array.cost(this.s.array.lv);
        if (this.s.stone < c) break;
        this.s.stone -= c; this.s.array.lv++; n++;
      }
      if (n) this.log(`聚灵阵升至 ${this.s.array.lv} 级。`, "gold");
      else this.log(this.s.array.lv >= DATA.array.MAX ? "聚灵阵已满级。" : "灵石不足。", "sys");
      this.after();
    },
    setCaveRoom(id) { this.caveRoom = id; this.render(); },
  },

  view() {
    const s = this.s, a = s.array, cur = this.caveRoom || "array";
    const rooms = `<div class="room-grid">${DATA.caveRooms.map(r =>
      `<button class="${cur === r.id ? "active" : ""}${r.open ? "" : " dim"}" onclick="G.setCaveRoom('${r.id}')">${r.name}</button>`).join("")}</div>`;

    const room = DATA.caveRooms.find(r => r.id === cur);
    if (this.caveViews[cur]) return rooms + this.caveViews[cur].call(this);
    if (!room.open) return rooms + `<div class="card"><h3>${room.name}</h3><p class="desc">${room.desc}</p><p class="desc">尚在营建，敬请期待。</p></div>`;

    // 聚灵阵
    const cap = this.lingCap(), max = a.lv >= DATA.array.MAX, f = this.arrayFactor();
    return rooms + `<div class="card"><div class="jl-top"><h3>${DATA.caveName("array")} · ${a.lv} 级</h3>
      <div class="small jl-l">聚灵中（每 10 秒 +${U.int(this.gatherAmount())} 灵气）</div>
      <div class="small jl-l">修炼消耗 <b class="${(u => u > 0 ? "c-red" : "")(this.lingUse() + (this.zfKeep ? this.zfKeep() : 0))}">${(u => u > 0 ? "-" + U.num(u) : "0")(this.lingUse() + (this.zfKeep ? this.zfKeep() : 0))}</b></div>
      <div class="jl-btns"><button class="sm jl-add jl-lm" onclick="G.openLmSw()"><span>灵</span><span>脉</span></button><button class="sm jl-add" onclick="G.openGatherInfo()">聚灵加成</button></div></div>
      <div class="bar tick"><div id="gather-bar"></div></div>
      <div class="row small"><span>灵气</span><span>${U.fmt(s.ling)} / ${U.fmt(cap)}</span></div>
      <div class="bar ling"><div style="width:${Math.min(100, s.ling / cap * 100)}%"></div></div>
      <div class="line"><div>每 10 秒聚灵</div><b>+${U.int(this.gatherAmount())}</b></div>
      <div class="line"><div>修炼速度加成</div><b>+${U.num((f - 1) * 100)}%</b></div>
      <div class="line"><div>下一级<small>加成 +${U.num((DATA.array.factor(a.lv + 1) - 1) * 100)}%，聚灵 +${U.num(DATA.array.gather(a.lv + 1) + DATA.array.flat(a.lv + 1))}</small></div><b>${max ? "满级" : U.fmt(DATA.array.cost(a.lv)) + " 灵石"}</b></div>
      <div class="btns">
        <button class="primary" onclick="G.upgradeArray(1)" ${max ? "disabled" : ""}>升级</button>
        <button onclick="G.upgradeArray(10)" ${max ? "disabled" : ""}>连升10级</button>
      </div></div>
      <div class="card"><div class="btns"><button onclick="G.openLingStone()">兑换灵石</button><button onclick="G.openBuyLing()">补充灵气</button></div></div>
      <div class="card"><h3>灵珠<small>聚灵 +${U.fmt(this.gatherLz())}</small></h3><div class="lz-grid">${s.lzSlot.map((z, i) => `<button class="lz-cell${z ? " has" : ""}" onclick="G.lzOpen(${i})">${z
        ? `<img class="lz-glow" src="${DATA.smIcon("lz", z.ft)}" alt=""><small>${DATA.lzNm(z.ft)}</small><small>${DATA.lzTier(z.ft)}</small><small>+${U.fmt(DATA.lzVal(z.ft, z.n))}</small>` : `<small>空</small>${this.lzN(i) ? `<small>强化 ${this.lzN(i)} 次</small>` : ""}`}</button>`).join("")}</div></div>
      <div class="card"><h3>阵旗${(e => e.gather > 0 || e.cut > 0 ? `<small>聚灵 +${U.dec(e.gather)}% · 灵气消耗 −${U.dec(e.cut)}%</small>` : "")(this.zqEff())}</h3><div class="lz-grid">${this.zqSlots().map((z, i) => `<button class="lz-cell${z ? " has" : ""}" onclick="G.openZq(${i})">${z
        ? `<img src="${DATA.smIcon("zq", z.ft)}" alt=""><small>${DATA.zqNm(z.ft)}</small><small>${DATA.zqTier(z.ft)}</small>` : "<small>空</small>"}</button>`).join("")}</div></div>`;
  },
});
