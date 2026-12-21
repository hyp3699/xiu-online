/* =====================================================================
 * 模块：礼包码
 * ---------------------------------------------------------------------
 * 管理员：设置 → 生成礼包码（选物品、兑换次数；可随时删除）。礼包码存在服务器（server/server.mjs 的 gifts 表）。
 * 所有玩家：设置 → 礼包码兑换。每个账号每个礼包码只能兑换一次；兑换次数用完就失效。
 * 礼包里的物品格式 { c: 类别, ... }：
 *   ori {n}                             出身点（创建角色前兑换，多选 n 个出身）
 *   stone / contrib / merit / yl {n}    灵石 / 贡献 / 功德 / 愿力
 *   gf {src, type}                      功法（来源 = 宗门 / 坊市 / 四界坊市 / 功德司 / 试炼塔 / 天外天）
 *   sp {src}                            法术（门派本属性）
 *   mf {star, kind}                     秘法
 *   fabao {ft, el, g, n}                法宝（形状、属性、星：g 0~11 = 一~十二星）
 *   eq {slot, g, n}                     装备（slot = 部位，戒指写 "ring:种类序号"）
 *   herb / ore {g, n}                   药材 / 矿石（不含特产）；ore 的 g ≥ 1000 = 耀石（g − 1000 = 属性序号）
 *   tc {name, n}                        四界特产
 *   dan {item: "p:类型" 修炼丹 | "d:丹方", g, n} / {item: "s:cmd", n} 冲脉丹
 *   bp {item: "f:炉子" | "r:戒指序号" | "z:阵法" | "za:阵法", g, n}   图纸（za 无阶）
 *   lj / lz {ft, n}                     灵晶 / 灵珠（ft = 金木水火土 0~4）
 *   sm {k, n}                           特殊材料（神界神像物品：神源石、天道碎片、混沌灵液、周天星髓、神凰羽、龙皇鳞、九天玄露、太初神木）
 *   hx {n}                              火髓
 *   st {id}                             神通（直接学会 = 宗门大殿修满，进背包「神通秘术」）
 *   bm {}                               本命法宝炼制图纸（放进背包，学习后打开本命法宝页面）
 *   buff {kind, h}                      状态（限时加成，h = 持续小时；存档 s.giftBuffs[kind] = 到期时间，重复兑换叠加时长，用户定 2026-12-17）
 * ===================================================================== */
G.module({
  id: "gift",

  api: {
    giftCats() {
      return [["ori", "出身点"], ["stone", "灵石"], ["contrib", "贡献"], ["merit", "功德"], ["yl", "愿力"], ["gf", "功法"], ["sp", "法术"], ["mf", "秘法"], ["fabao", "法宝"], ["eq", "装备"],
        ["herb", DATA.matKinds.herb], ["ore", DATA.matKinds.ore], ["tc", "特产"], ["dan", "丹药"], ["bp", "图纸"],
        ["lj", DATA.smName("lj")], ["lz", DATA.smName("lz")], ["hx", DATA.HX], ["sm", "特殊材料"], ["st", "神通"], ["bm", "本命法宝图纸"], ["buff", "状态"]];
    },
    giftSpecial() { return CFG.matsOther.SPECIAL; },
    // 礼包码状态（用户定 2026-12-17）：gf 功法修炼时间减少%（进 studyCutPct）、cult 修炼+炼体速度%、affair 普通任务贡献%、map 地图收益%
    //   short：修炼页左上角状态条用的短名（名字太长会占满小屏手机上半屏）
    giftBuffDefs() { return { gf: { name: "减少功法修炼时间", short: "功法用时", pct: 720 }, cult: { name: "增加修炼速度和炼体速度", short: "修炼·炼体", pct: 360 },
      affair: { name: "宗门普通任务贡献增加", short: "宗门任务", pct: 100 }, map: { name: "增加地图收益", short: "地图收益", pct: 100 } }; },
    buffLeft(kind) { return Math.max(0, (((this.s || {}).giftBuffs || {})[kind] || 0) - this.now()); },   // 剩余毫秒
    buffPct(kind) { const d = this.giftBuffDefs()[kind]; return d && this.buffLeft(kind) > 0 ? d.pct : 0; },
    // 每个类别要选的项：{ k, label, opts:[[值, 显示]] } 或 { k, label, num:true }
    giftFields(c, a) {
      const N = { k: "n", label: "数量", num: true }, xing = DATA.XING.map((n, i) => [i, n]);   // 装备、法宝、戒指、炼器炉按星（一星 ~ 十二星）
      const srcName = o => `${o.star}星·${o.name}${o.book ? `·第${o.book}卷` : ""}`;
      if (c === "ori") return [{ k: "n", label: "增加几个出身", num: true }];   // 出身点：创建角色前兑换，多选几个出身
      if (c === "buff") return [{ k: "kind", label: "状态", opts: Object.entries(this.giftBuffDefs()).map(([k, d]) => [k, `${d.name} ${d.pct}%`]) }, { k: "h", label: "持续（小时）", num: true }];
      if (c === "stone" || c === "contrib" || c === "merit" || c === "yl" || c === "hx") return [N];
      if (c === "lj" || c === "lz") return [{ k: "ft", label: "名称", opts: CFG.mijing.items[c].names.map((n, i) => [i, n]) }, N];
      if (c === "sm") return [{ k: "k", label: "名称", opts: ((CFG.shenjie || {}).SX_ITEM || []).map(k => [k, DATA.smName(k)]) }, N];   // 神功修炼的 8 种神像物品
      if (c === "gf") {
        const srcs = [...DATA.sects, ...DATA.shopSources, ...DATA.jieGf.jshop.filter(x => !x.old), ...DATA.jieGf.gd.filter(x => !x.old), ...DATA.towerBooks, ...DATA.twSources].sort((x, y) => x.star - y.star);
        const o = DATA.gfSrcById[a.src] || srcs[0];
        const types = o.src === "tower" ? DATA.gongfaTypes.filter(t => DATA.TOWER_TYPES.includes(t.id)) : o.src === "shop" || o.src === "tianwai" ? DATA.gfTypesOf(o.src, o.star).filter(t => !t.sectOnly) : DATA.gfTypesOf(o.src, o.star);
        return [{ k: "src", label: "来源", opts: srcs.map(x => [x.id, srcName(x)]) }, { k: "type", label: "种类", opts: types.map(t => [t.id, t.name]) }];
      }
      if (c === "st") return [{ k: "id", label: "神通", opts: ((CFG.yinshi.SHENTONG || {}).LIST || []).map(d => [d.id, `${d.name}（${d.type === "pas" ? "被动" : "主动"}）`]) }];
      if (c === "sp") return [{ k: "src", label: "门派", opts: [...DATA.sects, ...DATA.twSources].map(x => [x.id, srcName(x)]) }];
      if (c === "mf") return [{ k: "star", label: "星级", opts: Array.from({ length: DATA.SECT_STARS }, (_, i) => [i + 1, `${i + 1}星`]) },
        { k: "kind", label: "种类", opts: DATA.mifaKinds.filter(k => !k.off).map(k => [k.id, k.name]) }];
      if (c === "fabao") return [{ k: "ft", label: "形状", opts: DATA.fabaoTypes.map((t, i) => [i, t.name]) }, { k: "el", label: "属性", opts: DATA.elements.map(e => [e.id, e.name]) },
        { k: "g", label: "星", opts: xing }, N];
      if (c === "eq") return [{ k: "slot", label: "部位", opts: [...DATA.eqSlots6.map(x => [x, DATA.slots[x]]), ...DATA.ringList().map(r => ["ring:" + r, DATA.ringNames[r]])] }, { k: "g", label: "星", opts: xing }, N];
      if (c === "herb" || c === "ore") {
        const sp = this.giftSpecial(), list = (c === "herb" ? DATA.herbs : DATA.ores).map((n, g) => [g, n]).filter(([, n]) => !sp.includes(n));
        if (c === "ore") list.push(...CFG.mijing.items.ys.names.map((n, i) => [1000 + i, n]));   // 耀石放在矿石里：g = 1000 + 属性序号
        return [{ k: "g", label: "名称", opts: list }, N];
      }
      if (c === "tc") return [{ k: "name", label: "名称", opts: [...this.giftSpecial().filter(n => DATA.matByName[n]).map(n => [n, n]), ...["wdg", "yhg", "nhz"].map(k => [DATA.smName(k), DATA.smName(k)])] }, N];   // 悟道果、神识功法药材（元魂果、凝魂芝）也放在特产里（2026-12-03 用户定）
      if (c === "dan") {
        const items = [...Object.keys(DATA.pills).map(t => ["p:" + t, DATA.pills[t].name]),
          ...Object.keys(DATA.dans).map(t => ["d:" + t, DATA.recipes[t].name]), ["u:wuzhen", DATA.wzCfg(1).name], ["s:cmd", DATA.smName("cmd")]];   // u:wuzhen 上品悟真丹（只在礼包码，2026-12-03）   // 冲脉丹（秘境专用材料，无品质/阶）
        const it = a.item || items[0][0];
        if (it[0] === "s" || it[0] === "u") return [{ k: "item", label: "丹药", opts: items }, N];
        const R = DATA.recipes[it.slice(2)] || {};
        // 阶数按配方行数算（悟真丹没有 val 数组，只有 1 行配方，不能按 val 算，否则阶下拉为空，giftNorm 会出错）
        const tiers = it[0] === "p" ? 0 : Math.max(1, (R.herbs || R.val || []).length);
        const gs = it[0] === "p" ? DATA.realms.map((n, i) => [i, DATA.realmLabel(i)]) : Array.from({ length: tiers }, (_, i) => [i, DATA.JIE[i]]);
        return [{ k: "item", label: "丹药", opts: items }, { k: "g", label: it[0] === "p" ? "品质" : "阶", opts: gs }, N];
      }
      if (c === "bp") {
        const items = [...DATA.FURNACE_KINDS.map(k => ["f:" + k, DATA.furnaceKinds[k] + "图纸"]), ...DATA.ringList().map(r => ["r:" + r, DATA.ringNames[r] + "图纸"]), ...((CFG.zhenfa || {}).ACTIVE || []).map(f => ["za:" + f.id, f.name + "图纸"]), ...((CFG.zhenfa || {}).STAT || []).map(f => ["z:" + f.id, f.name + "图纸"])];
        const it = a.item || items[0][0], fk = it.slice(2);
        if (it.startsWith("za:")) return [{ k: "item", label: "图纸", opts: items }, N];
        if (it[0] === "z") return [{ k: "item", label: "图纸", opts: items }, { k: "g", label: "阶", opts: Array.from({ length: this.zfTiers() }, (_, i) => [i, this.zfTierZh(i + 1)]) }, N];
        const gs = it[0] === "f" ? Array.from({ length: DATA.furnaceN(fk) }, (_, i) => [i, (fk === "qi" ? DATA.XING : DATA.JIE)[i]]) : xing;
        return [{ k: "item", label: "图纸", opts: items }, { k: "g", label: it[0] === "f" && fk !== "qi" ? "阶" : "星", opts: gs }, N];
      }
      return [];
    },
    // 补齐默认值（选项变了以后不合法的也重置）
    giftFix(c, a) {
      for (let pass = 0; pass < 2; pass++) for (const f of this.giftFields(c, a)) {
        if (f.num) { if (!(+a[f.k] > 0)) a[f.k] = 1; continue; }
        if (!f.opts.some(o => String(o[0]) === String(a[f.k]))) a[f.k] = f.opts.length ? f.opts[0][0] : undefined;
      }
      return a;
    },
    giftNorm(c, a) {   // 存进礼包的干净对象（数字字段转数字）
      const it = { c };
      for (const f of this.giftFields(c, a)) { const v = a[f.k]; it[f.k] = f.num || (f.opts.length && typeof f.opts[0][0] === "number") ? +v : v; }
      if (c === "lz") it.v = 2;   // 灵珠分品阶后的礼包（ft = 属性 × 30 + 阶）
      return it;
    },
    // 礼包灵珠的 ft：2026-12-21 前的礼包没有 v，ft 0~4 = 属性，按凡品一阶发
    giftLzFt(it) { const ft = Math.floor(+it.ft) || 0; return it.v === 2 || ft >= 5 ? ft : ft * DATA.LZ_T; },
    giftLabel(it) {
      const n = it.n > 1 ? ` ×${U.fmt(it.n)}` : "";
      try {
        switch (it.c) {
          case "ori": return `出身点 +${U.fmt(it.n || 1)}`;
          case "stone": return `灵石 ${U.fmt(it.n)}`;
          case "contrib": return `贡献 ${U.fmt(it.n)}`;
          case "merit": return `功德 ${U.fmt(it.n)}`;
          case "yl": return `愿力 ${U.fmt(it.n)}`;
          case "gf": { const g = DATA.gongfaInfo(DATA.gongfaId(it.src, it.type)); return `功法《${g.name}》`; }
          case "sp": { const o = DATA.gfSrcById[it.src]; if (!o) return "未知物品"; return `法术《${DATA.spellInfo(DATA.spellId(it.src, o.el)).name}》`; }
          case "mf": return `秘法《${DATA.mifaInfo(DATA.mifaId(it.star, it.kind)).name}》`;
          case "fabao": return `${DATA.XING[it.g]}·${DATA.elById[it.el].name}·${DATA.fabaoName(it.ft, it.g)}${n}`;
          case "eq": { const [sl, r] = String(it.slot).split(":"); return (sl === "ring" ? DATA.ringName(+r, it.g) : DATA.forgeEqName(sl, it.g)) + n; }
          case "herb": case "ore": return (it.c === "ore" && it.g >= 1000 ? DATA.smName("ys", it.g - 1000) : DATA.matName(it.c, it.g)) + n;
          case "tc": return it.name + n;
          case "lj": return DATA.smName(it.c, it.ft) + n;
          case "lz": return DATA.smName("lz", this.giftLzFt(it)) + n;
          case "sm": return DATA.smName(it.k) + n;
          case "hx": return DATA.HX + n;
          case "st": return `神通「${this.stName(it.id)}」`;
          case "bm": return this.bmCfg().MIFA;
          case "buff": { const d = this.giftBuffDefs()[it.kind]; return d ? `状态「${d.name} ${d.pct}%」${U.fmt(it.h || 1)} 小时` : "未知状态"; }
          case "dan": { const [k, t] = it.item.split(":"); return (k === "s" ? DATA.smName(t) : k === "u" ? DATA.danName(t, 1) : k === "p" ? `${DATA.realms[it.g]}·${DATA.pills[t].name}` : DATA.danName(t, it.g)) + n; }
          case "bp": { const [k, t] = it.item.split(":"); if (k === "z") return this.zfBpName(t, it.g + 1) + n; if (k === "za") return this.zfBpName(t, 0) + n; return (k === "f" ? DATA.furnaceName(t, it.g) + "图纸" : DATA.ringBpName(it.g, +t)) + n; }
        }
      } catch (e) {}
      return "未知物品";
    },
    // 发放一件，返回是否放进去了
    giftGive(it) {
      const s = this.s, n = Math.max(1, Math.floor(+it.n || 1)), rep = f => { let ok = 0; for (let i = 0; i < n; i++) if (f()) ok++; return ok === n; };
      if ((it.c === "eq" || it.c === "fabao") && !(Number.isInteger(+it.g) && +it.g >= 0 && +it.g < DATA.XING.length)) return false;   // 旧礼包码的星级超出现在的最高星（一~十二星），不发
      switch (it.c) {
        case "buff": { const d = this.giftBuffDefs()[it.kind]; if (!d) return false;
          s.giftBuffs = s.giftBuffs || {}; const now = this.now();
          s.giftBuffs[it.kind] = Math.max(now, s.giftBuffs[it.kind] || 0) + Math.max(1, Math.floor(+it.h || 1)) * 3600000;   // 重复兑换叠加时长
          return true; }
        case "ori": return false;   // 出身点只能在创建角色前兑换（服务器 /api/gift 无存档分支）
        case "stone": s.stone += n; return true;
        case "contrib": s.contrib = (s.contrib || 0) + n; return true;
        case "merit": s.merit = (s.merit || 0) + n; return true;
        case "yl": s.yuanli = (+s.yuanli || 0) + n; return true;
        case "gf": case "sp": case "mf": {
          const id = it.c === "gf" ? DATA.gongfaId(it.src, it.type) : it.c === "sp" ? DATA.spellId(it.src, DATA.gfSrcById[it.src].el) : DATA.mifaId(it.star, it.kind);
          if (!DATA.skillInfo(id)) return false;
          if (!s.gongfa[id]) { s.gongfa[id] = 1; if (it.c === "sp") this.autoSlotSpell(id); if (this.gfAutoKick) this.gfAutoKick(); }
          return true;
        }
        case "fabao": return rep(() => this.addEquip(DATA.rollForged("fabao", it.g, it.ft, it.el)));
        case "eq": { const [sl, r] = String(it.slot).split(":"); return rep(() => this.addEquip(DATA.rollForged(sl, it.g, sl === "ring" ? +r : undefined))); }
        case "herb": case "ore": if (it.c === "ore" && it.g >= 1000) return this.addSm("ys", n, it.g - 1000);
          return this.addMat(it.c, DATA.matName(it.c, it.g), it.g, n);
        case "lj": return this.addSm(it.c, n, it.ft);
        case "lz": return this.addSm("lz", n, this.giftLzFt(it));
        case "sm": return this.addSm(it.k, n);
        case "hx": return this.addFire(n);
        case "bm": if (this.bmBpHave()) return true; this.bagPutOrMail({ t: "bmbp" }); return true;   // 本命法宝炼制图纸：已有就不再给，背包满时进传音
        case "st": {   // 神通：直接修满（领悟），出战位有空就自动出战
          if (!this.stDef(it.id)) return false;
          const S = this.ysStFix(), had = this.ysStLv(it.id) >= this.ysStMax(); S[it.id] = this.ysStMax();
          if (!had) { if (!this.stEqWhy(it.id)) this.stEqList().push(it.id); }
          return true;
        }
        case "tc": { const sk = ["wdg", "yhg", "nhz"].find(k => it.name === DATA.smName(k)); if (sk) return this.addSm(sk, n); const m = DATA.matByName[it.name]; return !!m && this.addMat(m.kind, it.name, m.g, n); }
        case "dan": { const [k, t] = it.item.split(":"); if (k === "s") return t === "cmd" && this.addSm(t, n); if (k === "u") return t === "wuzhen" && this.addDan("wuzhen", 1, n); return k === "p" ? this.addPill(t, it.g, n) : this.addDan(t, it.g, n); }
        case "bp": { const [k, t] = it.item.split(":");
          if (k === "za") return rep(() => { if (!this.zfAct(t)) return false; this.bagPutOrMail({ t: "zfbp", kind: t, g: 0 }); return true; });
          if (k === "z") return rep(() => { if (!this.zfStat(t) || !(it.g >= 0 && it.g < this.zfTiers())) return false; this.bagPutOrMail({ t: "zfbp", kind: t, g: it.g + 1 }); return true; });
          return k === "f" ? rep(() => this.addBlueprintItem(t, it.g)) : rep(() => { this.bagPutOrMail({ t: "rbp", r: +t, g: it.g }); return true; }); }
      }
      return false;
    },

    /* ---------- 玩家兑换 ---------- */
    async redeemGift() {
      const code = (this.giftCode || "").trim();
      if (!code || this.giftBusy) return;
      this.giftBusy = true; this.render();
      try {
        const j = await API.giftRedeem(code);
        this.giftCode = "";
        const got = (j && j.got) || [], lost = (j && j.lost) || [];
        API.toastLogs([{ m: `兑换成功，获得 ${got.join("、") || "无"}${lost.length ? `（背包已满，遗失 ${lost.join("、")}）` : ""}`, c: "gold" }], true);
      } catch (e) { this.log("兑换失败：" + e.message, "bad"); }
      this.giftBusy = false; this.render();
    },

    /* ---------- 管理员：生成 / 删除 ---------- */
    openGiftAdmin(on) {
      this.giftPage = !!on;
      if (on) { if (!this.gd) this.gd = { c: "stone", a: {}, list: [], uses: 1 }; this.loadGifts(); }
      this.render();
    },
    async loadGifts() { try { this.giftList = (await API.giftList()).list || []; } catch (e) { this.giftList = []; this.log("读取礼包码失败：" + e.message, "bad"); } this.render(); },
    gdCat(c) { this.gd.c = c; this.gd.a = {}; this.render(); },
    gdSet(k, v) { this.gd.a[k] = v; this.render(); },
    gdNum(k, v) { this.gd.a[k] = Math.max(1, Math.floor(+v || 1)); },
    gdUses(v) { this.gd.uses = Math.max(1, Math.floor(+v || 1)); },
    gdAdd() { const d = this.gd; this.giftFix(d.c, d.a); d.list.push(this.giftNorm(d.c, d.a)); this.render(); },
    gdDel(i) { this.gd.list.splice(i, 1); this.render(); },
    async gdCreate() {
      const d = this.gd, code = (d.code || "").trim();
      if (!d.list.length) return this.log("礼包里还没有物品。", "sys");
      try {
        const j = await API.giftCreate({ code, items: d.list, uses: d.uses });
        this.log(`已生成礼包码 ${j.code}（可兑换 ${d.uses} 次）。`, "gold");
        d.list = []; d.code = "";
        this.loadGifts();
      } catch (e) { this.log("生成失败：" + e.message, "bad"); }
    },
    // 传音发送：把礼包物品直接发到全部玩家的传音（服务器 /api/admin/gift/mail）
    async gdMail() {
      const d = this.gd;
      if (!d.list.length) return this.log("礼包里还没有物品。", "sys");
      if (!(await this.ask(`把礼包里的 ${d.list.length} 件物品发送到全部玩家的传音？`))) return;
      try {
        const j = await API.giftMail({ items: d.list });
        this.log(`已传音发送给 ${j.n} 名玩家。`, "gold");
        d.list = []; this.render();
      } catch (e) { this.log("传音发送失败：" + e.message, "bad"); }
    },
    // 服务器调用：发放一件物品到传音。灵石、功法等不占格的直接到账；占格的物品先放进临时空背包再全部转进传音
    giftMailGive(it) {
      const s = this.s, bag = s.bag, cap = s.bagCap;
      s.bag = []; s.bagCap = 100000;
      let ok = false;
      try { ok = this.giftGive(it); for (const x of s.bag) if (x) this.mailboxAdd(x, true); }
      finally { s.bag = bag; s.bagCap = cap; }
      return ok;
    },
    async delGift(code) {
      if (!(await this.ask(`删除礼包码 ${code}？`))) return;
      try { await API.giftDelete(code); this.log(`已删除礼包码 ${code}。`, "sys"); this.loadGifts(); } catch (e) { this.log("删除失败：" + e.message, "bad"); }
    },
    giftAdminView() {
      const d = this.gd, a = this.giftFix(d.c, d.a), esc = x => String(x).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");
      const sel = (key, opts, cur, fn) => this.selBox(key, opts, cur, fn);
      const fields = this.giftFields(d.c, a).map(f => `<div class="row small"><span>${f.label}</span>${f.num
        ? `<input type="number" min="1" value="${a[f.k]}" oninput="G.gdNum('${f.k}',this.value)" style="width:8em">`
        : sel("gd:" + f.k, f.opts, a[f.k], v => this.gdSet(f.k, v))}</div>`).join("");
      const items = d.list.map((it, i) => `<div class="line"><div>${this.giftLabel(it)}</div><button class="sm" onclick="G.gdDel(${i})">移除</button></div>`).join("");
      const list = (this.giftList || []).map(g => `<div class="line"><div><b>${esc(g.code)}</b><small>已兑换 ${g.used} / ${g.uses} · ${(g.items || []).map(it => this.giftLabel(it)).join("、")}</small></div>
        <button class="sm" onclick="G.delGift('${esc(g.code).replace(/'/g, "\\'")}')">删除</button></div>`).join("");
      return `<div class="row" style="margin:6px 0"><b>生成礼包码</b><button class="sm" onclick="G.openGiftAdmin(false)">返回</button></div>
        <div class="card"><h3>添加物品</h3>
          <div class="row small"><span>类别</span>${sel("gd:cat", this.giftCats(), d.c, v => this.gdCat(v))}</div>${fields}
          <div class="btns"><button onclick="G.gdAdd()">加入礼包</button></div></div>
        <div class="card"><h3>礼包物品<small>${d.list.length} 件</small></h3>${items || ""}
          <div class="row small"><span>兑换次数</span><input type="number" min="1" value="${d.uses}" oninput="G.gdUses(this.value)" style="width:8em"></div>
          <div class="row small"><span>礼包码</span><input id="gift-new-code" placeholder="不填自动生成 16 位" maxlength="32" value="${esc(d.code || "")}" oninput="G.gd.code=this.value" style="width:12em"></div>
          <div class="btns"><button onclick="G.gdMail()" ${d.list.length ? "" : "disabled"}>传音发送</button><button class="primary" onclick="G.gdCreate()" ${d.list.length ? "" : "disabled"}>生成礼包码</button></div></div>
        <div class="card"><h3>已有礼包码</h3>${list}</div>`;
    },
    giftRedeemCard() {
      return `<div class="card"><h3>礼包码兑换</h3>
        <div class="row small"><input id="gift-code" maxlength="32" value="${String(this.giftCode || "").replace(/"/g, "&quot;")}" oninput="G.giftCode=this.value" style="flex:1"><button class="sm primary" onclick="G.redeemGift()" ${this.giftBusy ? "disabled" : ""}>兑换</button></div></div>`;
    },
  },
});
