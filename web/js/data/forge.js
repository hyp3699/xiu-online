/* =====================================================================
 * 数据：炼器（装备、法宝、戒指、空间石）、专用材料名字、物品图片
 * ---------------------------------------------------------------------
 * 数值在 js/config/forge.js，这里是名字和计算。
 * 炼制的装备在背包里是 { t: "eq", e: { slot, g: 阶, name, q: 最好的颜色品质, attrs: [{ k, c, p, m }], uid, enh 强化, rj 精炼次数 } }
 *   attrs：k 属性、c 颜色(0 白 1 绿 2 紫 3 金)、p 在颜色范围里的位置 0~1、m 1 = 主属性 / 2 = 法宝专属 / 0 = 附加属性（法宝附加伤害等另有 el）
 *   数值按 config 实时计算，改了 config 已有装备也会跟着变
 * 空间石在背包里是 { t: "ss", g: 阶, n: 数量 }
 * ===================================================================== */
const _FG = CFG.forge;
// 是不是六系属性 id：DATA.elById 是普通对象，"toString" / "constructor" / "__proto__" 这类原型属性名也能取到值，不能拿它判断
DATA.isEl = el => typeof el === "string" && DATA.elements.some(x => x.id === el);
// 法宝形状序号：只认 0~N-1 的整数（数字或数字字符串），其余返回 -1（+null、+"" 都是 0，不能直接 +ft）
DATA.fbFt = ft => { const n = typeof ft === "number" ? ft : typeof ft === "string" && ft.trim() ? +ft : NaN; return Number.isInteger(n) && n >= 0 && n < DATA.fabaoTypes.length ? n : -1; };

// 每星每部位一种装备（一星 ~ 十二星）
DATA.forgeNames = {
  helmet:  ["青铜盔", "玄铁盔", "赤炎冠", "寒玉冠", "紫金冠", "星辰冠", "太虚冠", "混元冠", "鸿蒙冠", "道源冠", "造化神冠", "永恒圣冠"],
  armor:   ["青铜甲", "玄铁甲", "赤炎袍", "寒玉衣", "紫金甲", "星辰战衣", "太虚道袍", "混元宝甲", "鸿蒙仙衣", "道源圣衣", "造化神衣", "永恒圣衣"],
  weapon:  ["青铜剑", "玄铁剑", "赤炎刀", "寒玉剑", "紫金锏", "星辰剑", "太虚剑", "混元戟", "鸿蒙剑", "道源剑", "造化神剑", "永恒圣剑"],
  legs:    ["青铜护腿", "玄铁护腿", "赤炎护膝", "寒玉腿甲", "紫金腿甲", "星辰护腿", "太虚护腿", "混元腿甲", "鸿蒙护腿", "道源护腿", "造化护腿", "永恒护腿"],
  boots:   ["青铜靴", "玄铁靴", "赤炎靴", "寒玉靴", "紫金靴", "星辰靴", "太虚靴", "混元靴", "鸿蒙靴", "道源靴", "造化神靴", "永恒圣靴"],
  pendant: ["青铜坠", "玄铁坠", "赤炎佩", "寒玉佩", "紫金坠", "星辰佩", "太虚佩", "混元坠", "鸿蒙佩", "道源佩", "造化神佩", "永恒圣佩"],
};
// 名字在 config/names.js 的 forge（上面是原名，读档对照用）
DATA.NM_DEF.forge = JSON.parse(JSON.stringify(DATA.forgeNames));
for (const k in DATA.forgeNames) DATA.forgeNames[k] = DATA.nmArr((CFG.names.forge || {})[k], DATA.forgeNames[k]);
DATA.attrNames = { hp: "生命", atk: "攻击", def: "防御", mana: "法力", speed: "速度", hit: "命中", dodge: "闪避", crit: "暴击%", res_jin: "金抗", res_mu: "木抗", res_shui: "水抗", res_huo: "火抗", res_tu: "土抗", res_lei: "雷抗" };
for (const k in DATA.attrNames) DATA.attrNames[k] = DATA.nmPick(CFG.names.attr, k, DATA.attrNames[k]);
DATA.COLOR_Q = [0, 1, 3, 4];                                // 颜色 → 品质样式（白 绿 紫 金）

DATA.forgeEqName = (slot, g) => DATA.XING[g] + "·" + DATA.forgeNames[slot][g];
DATA.forgeEqMats = g => DATA.parseMats(_FG.equip.mats[g]);
// 精炼（装备 / 法宝 / 戒指通用）：e.rj 是精炼次数，每星上限 = 星 × 10 次（星 = e.g + 1）；旧存档的阶数（0~9）直接当作次数沿用
//   升星不看精炼次数、也不清除精炼次数（升星和精炼完全分开）；精炼只加主属性，附加属性和暴击不加
DATA.rjCap = e => (Math.max(0, (e && e.g) || 0) + 1) * 10;
DATA.rjCount = e => Math.max(0, Math.min(DATA.rjCap(e), (e && e.rj) || 0));
DATA.rjTop = e => DATA.rjCount(e) >= DATA.rjCap(e);
DATA.rjName = e => `已精炼${DATA.rjCount(e)}次`;
// 法宝精炼材料：同炼制对应档星级法宝的材料（三种矿石 + 同属性耀石，耀石为同档炼制的 REFINE_PCT%）
// 精炼材料按次数分档：第 1~10 次用 1 星的材料，第 11~20 次用 2 星……（不超过本身星级）
DATA.rjMatG = e => Math.min(Math.max(0, (e && e.g) || 0), Math.floor(DATA.rjCount(e) / 10));
DATA.refineSm = e => { if (!e) return []; const fb = e.slot === "fabao", n = Math.round((((_FG.YAOSHI || {})[fb ? "fabao" : e.slot === "ring" ? "ring" : "equip"] || [])[DATA.rjMatG(e)] || 0) * ((_FG.refine || {}).REFINE_PCT ?? 20) / 100); return n ? [{ k: "ys", ft: fb ? DATA.elIdx(e.el) : -1, n }] : []; };   // 精炼耀石 = 同档炼制 × REFINE_PCT%（装备 / 戒指任意一种，法宝同属性；用户定 2026-12-13）
// 精炼材料：炼制对应档星级时的三种矿石（数量相同）
DATA.eqRed = e => e && e.attrs && e.slot !== "fabao" ? +((CFG.forge.DMG_RED || [])[e.g] || 0) : 0;   // 装备 / 戒指主属性「减少伤害」（按星级，config/forge.js DMG_RED）
DATA.refineMats = e => e.slot === "ring" ? DATA.ringMats(DATA.rjMatG(e)) : DATA.forgeEqMats(DATA.rjMatG(e));
DATA.forgeEqTime = g => _FG.equip.time[g] * 60000;
// 空间石三品：g 0~9 凡品（旧存档可能有 10、11），100 + i 仙品，200 + i 神品（config/forge.js stone）
DATA.SS_Q = ["", "仙品", "神品"];
DATA.ssQ = g => Math.floor((+g || 0) / 100);
DATA.ssI = g => (+g || 0) % 100;
DATA.ssOK = g => { g = +g; if (!Number.isInteger(g) || g < 0) return false; const q = DATA.ssQ(g), i = DATA.ssI(g); return q === 0 ? i < _FG.stone.mats.length : q <= 2 && i < ((q === 1 ? _FG.stone.xianMats : _FG.stone.shenMats) || []).length; };
DATA.stoneName = g => (DATA.JIE[DATA.ssI(g)] || "未知") + (DATA.SS_Q[DATA.ssQ(g)] || "") + DATA.SS;   // 非法等级不出 undefined
DATA.stoneMats = g => { const q = DATA.ssQ(g), i = DATA.ssI(g); const m = ((q === 1 ? _FG.stone.xianMats : q === 2 ? _FG.stone.shenMats : _FG.stone.mats) || [])[i]; return m ? DATA.parseMats(m) : []; };   // 已去掉的凡品 11、12 阶：旧存档背包里的还能用，没有配方
DATA.stoneTime = g => (+_FG.stone.time[DATA.ssQ(g) * 10 + DATA.ssI(g)] || 0) * 60000;   // stone.time 30 级：凡 0~9、仙 10~19、神 20~29
DATA.stoneSm = g => (_FG.stone.special || [])[DATA.ssI(g)] || 0;
// 宗门炼器室学图纸要几星：凡品 1~10 阶每星两阶（1 星起），仙品每星两阶（XIAN_STAR 星起）；其它（凡品 11、12 阶、神品）不在宗门学 → 0
DATA.ssStar = g => { const q = DATA.ssQ(g), i = DATA.ssI(g); if (!DATA.ssOK(g) || i >= 10) return 0; return q === 0 ? Math.floor(i / 2) + 1 : q === 1 ? (_FG.stone.XIAN_STAR || 5) + Math.floor(i / 2) : 0; };

// 法宝：7 种形状（config/forge.js 的 fabao.types：剑 刀 锤 环 盾 鼎 印），属性炼制时自己选，显示如 一阶·火·剑
//   法宝在存档里：ft = 形状序号、el = 属性
DATA.fabaoTypes = _FG.fabao.types;
DATA.forgeNames.fabao = DATA.XING.map(() => DATA.slots.fabao);        // 门派炼器室图谱名：一阶·法宝
DATA.elIdx = el => Math.max(0, DATA.elements.findIndex(x => x.id === el));   // 属性序号（金木水火土雷 = 0~5）
// 法宝名字（config/names.js 的 fabaoName[形状][阶]），没写就用形状名
DATA.fabaoName = (ft, g, def) => { const L = (CFG.names.fabaoName || {})[ft]; return (L && L[g]) || def || (DATA.fabaoTypes[ft] || {}).name || "法宝"; };
// 秘境专用材料（config/mijing.js 的 items）：背包里 { t: "sm", k, ft, n }，k = kj 空间晶核 / lu 养神露 / ys 耀石（ft = 属性序号 0~5）
//   ft = -1 表示「任意一种耀石」（装备、戒指炼制和强化用；扣的时候先扣最多的那种）
//   lj 灵晶分属性（ft = 0~4 金木水火土）；灵珠 ft = 属性 × 30 + 阶，设置在 config/array.js 的 CFG.lingzhu
if (CFG.zhenqi) { const Z = CFG.zhenqi, T = Z.TIERS * Z.GRADES.length;   // 阵旗：ft = 属性 × 30 + 阶
  DATA.zqEl = ft => Math.floor((ft || 0) / T); DATA.zqT = ft => (ft || 0) % T; DATA.zqG = ft => Math.floor(DATA.zqT(ft) / Z.TIERS); DATA.zqN = ft => DATA.zqT(ft) % Z.TIERS;   // zqN：本品第几阶（0 起）
  DATA.zqTier = ft => Z.GRADES[DATA.zqG(ft)] + "一二三四五六七八九十"[DATA.zqN(ft)] + "阶";
  DATA.zqNm = ft => Z.NAMES[DATA.zqEl(ft)];
  CFG.mijing.items.zq = { name: "阵旗", names: Z.NAMES.flatMap((n, e) => Array.from({ length: T }, (_, t) => `${n}·${DATA.zqTier(e * T + t)}`)), sell: Z.SELL, desc: Z.DESC }; }
// 延寿丹 1~5 星（config/start.js CFG.origin.SY.PILLS），背包里是专用材料 ysd1~ysd5，图 sm_ysd*.png
(((CFG.origin || {}).SY || {}).PILLS || []).forEach(([st, y], i) => { CFG.mijing.items["ysd" + (i + 1)] = { name: `${st}星${CFG.origin.SY.PILL_NAME || "延寿丹"}`, sell: (CFG.origin.SY.PILL_SELL || 80000) * st, desc: `服用后寿元 +${y} 年（开启寿元才能服用，每种最多 ${CFG.origin.SY.PILL_MAX || 3} 颗）。`, ysd: i }; });
// 灵珠 / 阵旗炼制时间（分钟，用户定 2026-12-21）：t = 总阶序号（凡一阶 0 … 神十阶 29）；凡品一阶 TIME_BASE，以后每升一阶 + TIME_STEP[那一阶的品]（累加）
//   默认 60 + 60/阶（凡）、+90/阶（仙）、+120/阶（神）：凡十阶 600，仙十阶 1500，神十阶 2700
DATA.tierMin = (C, t) => { const S = C.TIME_STEP, T = C.TIERS || 10; let v = +C.TIME_BASE || 0; for (let k = 1; k <= t; k++) v += Array.isArray(S) ? +S[Math.floor(k / T)] || 0 : +S || 0; return v; };
if (CFG.lingzhu) { const L = CFG.lingzhu, T = L.TIERS * L.GRADES.length;   // 灵珠：ft = 属性 × 30 + 阶（同阵旗）
  DATA.LZ_T = T; DATA.lzEl = ft => Math.floor((ft || 0) / T); DATA.lzT = ft => (ft || 0) % T; DATA.lzG = ft => Math.floor(DATA.lzT(ft) / L.TIERS); DATA.lzN = ft => DATA.lzT(ft) % L.TIERS;
  DATA.lzTier = ft => L.GRADES[DATA.lzG(ft)] + "一二三四五六七八九十"[DATA.lzN(ft)] + "阶";
  DATA.lzNm = ft => L.NAMES[DATA.lzEl(ft)];
  // 本阶聚灵：凡品一阶 BASE，每升一阶 + STEP[那一阶的品]（累加）
  DATA.lzBase = ft => { const t = DATA.lzT(ft); let v = +L.BASE || 0; for (let k = 1; k <= t; k++) v += +(L.STEP || [])[Math.floor(k / L.TIERS)] || 0; return v; };
  DATA.lzEnhOf = ft => +(L.ENH || [])[DATA.lzG(ft)] || 0;   // 本品每强化一次
  DATA.lzVal = (ft, n) => DATA.lzBase(ft) + (Math.max(0, +n || 0)) * DATA.lzEnhOf(ft);
  CFG.mijing.items.lz = { name: "灵珠", names: L.NAMES.flatMap((n, e) => Array.from({ length: T }, (_, t) => `${n}·${DATA.lzTier(e * T + t)}`)), sell: L.SELL, desc: L.DESC }; }
if (!CFG.mijing.items.ly) CFG.mijing.items.ly = { name: "灵元", names: ["金灵元", "木灵元", "水灵元", "火灵元", "土灵元", "雷灵元"], sell: 5, desc: "升级道童、灵根的材料。" };   // 管理员改过 mijing.js 也有
// 精血（config/drops.js JX）：背包 { t: "sm", k: "jx", ft }，ft = 种类序号 × 4 + 品质（0 黄 1 玄 2 地 3 天）
//   种类 196 种（2026-11-30 用户定）：49 张地图东西南北域各一个首领；序号 0~48 = 各图北域首领（沿用旧序号），49 起按地图 东、西、南；经脉光点里炼化（modules/jingmai.js）
//   DATA.jxOrder：显示顺序（按地图，东 西 南 北）
(() => { const Q = DATA.JX_Q = ["黄品", "玄品", "地品", "天品"], sp = DATA.jxSp = [], ix = DATA.jxIdx = {}, S = ((CFG.drop || {}).JX || {}).SELL || [0, 0, 0, 0];
  DATA.maps.forEach((m, a) => sp.push(DATA.regionBoss(a, 3))); DATA.maps.forEach((m, a) => { for (let r = 0; r < 3; r++) sp.push(DATA.regionBoss(a, r)); });
  DATA.jxOrder = []; DATA.maps.forEach((m, a) => { for (let r = 0; r < 3; r++) DATA.jxOrder.push(DATA.maps.length + a * 3 + r); DATA.jxOrder.push(a); });
  sp.forEach((n, i) => { if (!(n in ix)) ix[n] = i; });
  const nm = DATA.jxNm = sp.map(n => String(n).replace(/^[东西南北]域·/, ""));   // 显示名：不带东西南北域（2026-12-01 用户定）
  CFG.mijing.items.jx = { name: "精血", names: nm.flatMap(n => Q.map(q => `${q}精血·${n}`)), sell: sp.flatMap(() => S), desc: "击败地图首领偶尔得到的本源精血，可在经脉中吸收炼化。" }; })();
DATA.jxOf = name => DATA.jxIdx[String(name || "")];   // 首领名 → 精血种类序号（不是地图首领 → undefined）
DATA.SM_GRADED = ["ys", "lj", "lz", "ly", "zq", "jx"];
// 等比数列：第 i 次（0 起，共 n 次）= first × (last / first)^(i / (n − 1))，每次涨的倍率相同（道童、灵根升级用）
// 幂曲线：first + (last − first) × (i ÷ (n−1))^pow（pow 越大前期越便宜、后期越陡）
DATA.powStep = (first, last, i, n, pow) => n <= 1 ? last : Math.round(first + (last - first) * Math.pow(Math.min(Math.max(i, 0), n - 1) / (n - 1), pow));
DATA.geoStep = (first, last, i, n) => n <= 1 || first <= 0 ? last : Math.round(first * Math.pow(last / first, Math.min(Math.max(i, 0), n - 1) / (n - 1)));
DATA.smName = (k, ft) => {
  const I = CFG.mijing.items;
  if (DATA.SM_GRADED.includes(k) && I[k]) return ft >= 0 ? ((I[k].names || [])[ft] || DATA.elements[ft].name + I[k].name) : I[k].name;
  return (I[k] || {}).name || k;
};
// 按名字找专用材料：「耀石」（每个随机一种属性）「火耀石」……
DATA.smByName = name => {
  const I = CFG.mijing.items;
  for (const k of DATA.SM_GRADED) if (I[k]) { if (name === I[k].name) return { k }; const f = (I[k].names || []).indexOf(name); if (f >= 0) return { k, ft: f }; }
  for (const k in I) if (!DATA.SM_GRADED.includes(k) && I[k].name === name) return { k };
  return null;
};
DATA.smIcon = (k, ft) => k === "jx" ? DATA.iconImg("sm_jx" + ((ft || 0) % 4)) : k === "zq" ? `img/icons/zq${DATA.zqEl(ft)}_${DATA.zqG(ft)}.webp?v=${DATA.IMG_V}` : k === "lz" ? DATA.iconImg("sm_lz" + Math.max(0, DATA.lzEl(ft))) : DATA.SM_GRADED.includes(k) ? DATA.iconImg("sm_" + k + Math.max(0, ft || 0)) : DATA.iconImg("sm_" + k);   // 阵旗图是 webp：仙品、神品是带流光、闪光的动图（项目 art/zqfx.py 生成）
// 掉落记账的键：k / k:ft
DATA.smKey = (k, ft) => k + (ft === undefined ? "" : ":" + ft);
DATA.smParse = key => { const [k, f] = key.split(":"); return { k, ft: f === undefined ? undefined : +f }; };
DATA.forgeSlots = Object.keys(DATA.forgeNames);            // 能炼的部位（含法宝）
DATA.eqSlots6 = DATA.forgeSlots.filter(x => x !== "fabao"); // 头盔 ~ 吊坠
// 戒指 6 种（主属性见 config/forge.js 的 forge.ring.main）
DATA.ringNames = ["破军戒", "磐石戒", "长生戒", "灵犀戒", "烈阳戒", "玄武戒"];
DATA.NM_DEF.ring = DATA.ringNames.slice();                  // 原名（读档对照用）；名字在 config/names.js 的 ring
DATA.ringNames = DATA.nmArr(CFG.names.ring, DATA.ringNames);
DATA.ringName = (r, g) => DATA.XING[g] + "·" + DATA.ringNames[r];
DATA.ringMats = g => DATA.parseMats(_FG.ring.mats[g]);
DATA.ringMatsFor = (r, g) => (_FG.ring.SPECIAL || {})[r] ? DATA.ringMats(g).slice(0, 1) : DATA.ringMats(g);   // 灵犀 / 烈阳 / 玄武戒只要一种矿石
DATA.ringTime = g => _FG.ring.time[g] * 60000;
// 戒指：还在的种类（删掉的不产出、不能炼制）/ 专用材料戒指设置 / 专用材料数量 / 图纸价格
DATA.ringOK = r => !!DATA.ringNames[r];
DATA.ringList = () => DATA.ringNames.map((n, r) => r).filter(DATA.ringOK);
DATA.ringSp = r => ((_FG.ring.SPECIAL || {})[r]) || null;
DATA.ringSmNeed = g => { const A = _FG.ring.SM_NEED || []; return A[g] !== undefined ? A[g] : (A[A.length - 1] || 0); };
DATA.ringBpCost = (r, g) => { const S = DATA.ringSp(r); return S ? S.BP_COST + g * (S.BP_STEP || 0) : 0; };
DATA.ringBonus = r => (((_FG.ring.BONUS || {})[r]) || 0);
DATA.ringBpName = (g, r) => DATA.XING[g] + (DATA.ringNames[r] || "戒指") + "图纸";   // 图纸分戒指种类（r）
// 法宝属性名（额外伤害 elDmg 带一个属性 el）
DATA.fbAttrNames = { uses: "祭出次数", pct: "伤害", elDmg: "额外伤害", ignRes: "无视抗性", manaCut: "法力消耗减少%",
  sAtk: "攻击", dSAtk: "攻击", sHit: "命中", sCrit: "暴击%", sCritDmg: "暴击伤害%", sMana: "本法宝法力消耗减少%", sDing: "降低属性", sYin: "眩晕几率%",
  shHpMain: "护盾值", shDef: "防御", shHp: "增加护盾值", dmgRed: "受到伤害减少%" };
for (const k in DATA.fbAttrNames) DATA.fbAttrNames[k] = DATA.nmPick(CFG.names.fbAttr, k, DATA.fbAttrNames[k]);
// 法宝一条属性的比例 %：按颜色在 [最小, 最大] 里，位置 p（0~1），保留一位小数
DATA.fbRange = k => { const F = _FG.fabao; return (F.MAIN || {})[k] || (F.AFFIX || {})[k] || (F.SPECIAL || {})[k]; };
DATA.fbPct = a => { const R = DATA.fbRange(a.k), r = R && (R[a.c] || R[R.length - 1]), q = a.k === "shHpMain" || a.k === "shDef" ? 100 : 10;   // 盾主属性比例保留两位小数
  return r ? Math.round((r[0] + (r[1] - r[0]) * (a.p || 0)) * q) / q : 0; };
DATA.fbRj = (k, e) => k === "mana" ? 0 : 0.5 * DATA.rjCount(e);   // 法宝精炼加的百分点：每次 +0.5%，直接加进主属性 % 里（不另乘）；法力不吃精炼
// 比例 × 哪个参考属性（不写 = 本身就是 %）
DATA.FB_REF_OF = { shHpMain: "hp", shHp: "hp", sAtk: "atk", dSAtk: "atk", sHit: "hit" };

// 颜色 c 在第 g 阶的数值范围 [最小, 最大]（config/forge.js 的 attr.RANGE）
DATA.colorRange = (c, g) => _FG.attr.RANGE[c][g];
// 属性在范围里的位置 0~1
DATA.attrPos = a => a.p || 0;
DATA.rangeMult = (a, g) => { const [lo, hi] = DATA.colorRange(a.c, g); return lo + (hi - lo) * DATA.attrPos(a); };
// 强化：整件 e.enh 级（config/forge.js 的 forge.enhance.equip / fabao；法宝见 DATA.fbEnh，装备 / 戒指见 DATA.eqEnh）
DATA.enhCfg = e => CFG.forge.enhance[e && e.slot === "fabao" ? "fabao" : "equip"];
// 装备 / 戒指：强化后这条主属性加多少（固定数值）；不是主属性、PER 里没写（暴击）= 0
DATA.eqEnhAdd = e => { const E = CFG.forge.enhance.equip; if (!e || e.slot === "fabao") return {};
  return (e.slot === "ring" ? (E.RING || [])[e.r] : (E.ADD || {})[e.slot]) || {}; };   // 每强化一次加的属性，不分星级
// 一条属性的数值（e = 整件装备，用来区分法宝 / 戒指），不含强化
DATA.bmPct = e => { const B = CFG.forge.benming || {}; return (B.PCT || 105) + Math.min(e.bmRf || 0, B.RF_MAX || 300) * (B.RF_PCT === undefined ? 0.5 : B.RF_PCT); };   // 本命法宝伤害%：PCT + 精炼次数 e.bmRf × RF_PCT
DATA.attrVal = (a, g, e) => e && e.bm && a.k === "pct" ? DATA.bmPct(e) : DATA.attrBase(a, g, e);   // 本命法宝：伤害% = bmPct（config/benming.js）；强化属性单独算（DATA.eqEnhStats），不并进属性条，洗练不影响
// 装备 / 戒指强化属性：{ 属性: 数值 } = 每级数值（按部位 / 戒指种类，不分星级）× 强化等级
DATA.eqEnhStats = e => { const o = {}; if (!e || !e.attrs || e.slot === "fabao" || !e.enh) return o;
  const A = DATA.eqEnhAdd(e); for (const k in A) if (A[k] > 0) o[k] = e.enh * A[k]; return o; };
// 一条属性没强化时的数值
// 装备 / 戒指：REF[阶] 境界的修为突破 + 肉身突破属性 × PCT[颜色]%（暴击除外）
DATA._eqRef = {};
DATA.eqRef = g => DATA._eqRef[g] || (DATA._eqRef[g] = (() => { const r = (_FG.attr.REF || [])[g] || [2 * g + 1, 10]; return DATA.mobStats([r[0], r[1], 0, [1, 0, 0], [2, 0, 0], [3, 0, 0], 1]); })());
DATA.eqPctOK = a => a.k !== "crit";
DATA.eqRefK = (g, k) => { const R = DATA.eqRef(g); return k.startsWith("res_") ? ((R.resEl || {})[k.slice(4)] ?? R.res ?? 0) : (R[k] || 0); };   // 突破属性（res_金木… = 该系抗性）
DATA.eqPct = (a, R) => { R = R || _FG.attr.PCT; const r = R[a.c] || R[R.length - 1]; return Math.round((r[0] + (r[1] - r[0]) * DATA.attrPos(a)) * 100) / 100; };   // R 不传 = 主属性 PCT；附加传 AFFIX_PCT
DATA.attrBase = (a, g, e) => {
  const A = _FG.attr, fb = e && e.slot === "fabao" && e.attrs;
  const rm = e && e.slot === "ring" ? (_FG.ring.MULT || 1) * (a.m ? 1 + DATA.ringBonus(e.r) / 100 : 1) : 1;   // 戒指倍率；灵犀 / 烈阳 / 玄武主属性另加 %
  if (!fb && DATA.eqPctOK(a)) { const ref = DATA.eqRefK(g, a.k), mv = ref * DATA.eqPct(a) / 100;   // 主属性值（2026-11-30 用户定）：突破属性 × 主属性%
    if (a.m === 1) return mv * (1 + (e ? (A.RJ_PCT ?? 0.5) * DATA.rjCount(e) / 100 : 0)) * rm;   // 精炼：主属性 × (1 + 次数 × RJ_PCT%)
    // 附加（2026-12-01 用户定）：有同种主属性 = 该主属性值（不含精炼，含戒指主属性加成）× 附加%；
    //   没有同种主属性 = 突破属性 × 本条颜色主属性%的中间值（金 1.91%）× 附加%
    const ap = DATA.eqPct(a, A.AFFIX_PCT || A.PCT) / 100, mm = e && e.attrs && e.attrs.find(b => b.m === 1 && b.k === a.k);
    if (mm) return ref * DATA.eqPct(mm) / 100 * (e.slot === "ring" ? (_FG.ring.MULT || 1) * (1 + DATA.ringBonus(e.r) / 100) : 1) * ap;
    const P = (A.PCT[a.c] || A.PCT[A.PCT.length - 1]);
    return ref * (P[0] + P[1]) / 2 / 100 * ap * (e && e.slot === "ring" ? (_FG.ring.MULT || 1) * (1 + DATA.ringBonus(e.r) / 100) : 1); }   // 戒指：同有同种主属性时一样带主属性加成（灵犀 / 烈阳 / 玄武）   // 附加：同颜色主属性值（不含精炼）× 附加%；同种属性整件合计 = 主属性 × (1 + 附加%) + 精炼   // 精炼只加主属性（暴击走下面，不吃精炼）
  // 附加暴击单独设置了「每阶金色最高值」（AFFIX_TOP，装备 / 戒指）
  const TOP = !a.m && !fb && A.AFFIX_TOP;
  if (TOP && TOP[a.k] && TOP[a.k][g] !== undefined) {
    const last = DATA.colorRange(A.colors.length - 1, g)[1] || 1;
    return TOP[a.k][g] * DATA.rangeMult(a, g) / last;
  }
  if (fb) {   // 法宝：比例 %（按颜色随机）；FB_REF_OF 里的 = 参考属性 × %，盾 = 人物全部生命 / 防御 × %；鼎 = 回合数
    if (a.k === "sDing") return (_FG.fabao.DING_ROUNDS || [])[a.c] || 1;
    const v = DATA.fbPct(a) + (a.m === 1 && a.k !== "crit" ? DATA.fbRj(a.k, e) : 0), ref = DATA.fbRef(g);   // 精炼只加主属性（m=1），专属属性（m=2，含锤的暴击/暴击伤害）和附加属性不加
    if (a.k === "shHpMain") return v;   // 护盾值 = 人物全部生命 × %（用户定），这里只返回 %
    if (a.k === "shDef") return v;   // 盾防御 = 人物全部防御 × %（用户定），这里只返回 %
    if (a.k === "shHp") { let m = 0; for (const b of e.attrs) if (b.k === "shHpMain") m += DATA.fbPct(b) + (b.m === 1 && b.k !== "crit" ? DATA.fbRj(b.k, e) : 0); return m * v / 100; }   // 附加护盾值 = 盾主属性护盾值 × %（不算强化）
    return DATA.FB_REF_OF[a.k] ? ref[DATA.FB_REF_OF[a.k]] * v / 100 : v;
  }
  // 主属性暴击%：base.crit × 阶数 × 颜色范围倍率（附加暴击都在上面 AFFIX_TOP）
  return (A.base[a.k] || 0) * (g + 1) * DATA.rangeMult(a, g) * rm;
};
DATA.bestQ = attrs => DATA.COLOR_Q[Math.max(...attrs.map(a => a.c))];
// 随机一条属性（颜色 + 位置）；w = 颜色权重（不填 = attr.colors 的 weight）
DATA.rollAttr = (k, m, el, w) => { const ws = w || _FG.attr.colors.map(c => c.weight), ci = U.weighted(ws);
  // 权重全 0 / 为空时 weighted 返 -1：改按均匀随机取一色（不是静默取第 0 项），只影响配错权重的情形
  const a = { k, c: ci < 0 ? Math.floor(Math.random() * (ws.length || 1)) : ci, p: Math.random(), m }; if (el) a.el = el; return a; };
// 法宝颜色权重：新得到的最高 NEW_COLOR_MAX（默认绿），洗练用 reset.WASH_WEIGHT
DATA.fabaoNewW = () => { const mx = _FG.fabao.NEW_COLOR_MAX === undefined ? 1 : _FG.fabao.NEW_COLOR_MAX; return _FG.attr.colors.map((c, i) => i <= mx ? c.weight : 0); };
DATA.fabaoWashW = () => _FG.reset.WASH_WEIGHT || _FG.attr.colors.map(c => c.weight);
// 新得到的装备 / 戒指颜色权重，最高 attr.NEW_COLOR_MAX（默认绿）；紫、金只能洗练
DATA.equipNewW = () => { const mx = _FG.attr.NEW_COLOR_MAX === undefined ? 1 : _FG.attr.NEW_COLOR_MAX; return _FG.attr.colors.map((c, i) => i <= mx ? c.weight : 0); };
// 法宝附加属性：附加伤害、无视抗性带属性（金木水火土雷随机，和法宝属性一样才生效）
DATA.fbAffix = (k, W) => DATA.rollAttr(k, 0, k === "elDmg" || k === "ignRes" ? (U.pick(DATA.elements) || {}).id : undefined, W);
// 随机生成一件装备 / 戒指（r = 戒指种类）/ 法宝
DATA.fbPool = T => T && T.shield ? _FG.fabao.SHIELD_POOL : _FG.fabao.pool;   // 法宝附加属性池（盾单独一组）
// 祭出次数（uses）一件法宝最多一条：已经有了就不再随机出来
DATA.fbPoolLeft = (pool, attrs) => attrs.some(a => a.k === "uses") ? pool.filter(k => k !== "uses") : pool;
// 祭出次数那一条的序号（没有 = -1）
DATA.fbUsesIdx = e => (e.attrs || []).findIndex(a => a.k === "uses");
// 装备 / 法宝的持久唯一标识：渡劫格子、法宝融合等按 uid 找法宝。
// 必须在炼制时（服务端也跑）生成：客户端弹窗里现生成的 uid 进不了服务端存档，
// 服务端同步后格子里的法宝就会变成「已失效」。
DATA.newUid = () => "f" + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
DATA.rollForged = (slot, g, r, el) => {
  const A = _FG.attr;
  if (slot === "fabao") {   // r = 形状序号、el = 属性（不填就随机）
    const F = _FG.fabao, ft = r === undefined ? Math.floor(Math.random() * DATA.fabaoTypes.length) : r, T = DATA.fabaoTypes[ft];
    const elv = DATA.isEl(el) ? el : (U.pick(DATA.elements) || {}).id;   // 只认六系 id
    const W = DATA.fabaoNewW(), attrs = (T.shield ? ["shHpMain", "shDef"] : ["pct"]).map(k => DATA.rollAttr(k, 1, undefined, W));
    for (const k of T.special || []) attrs.push(DATA.rollAttr(k, 2, undefined, W));
    const n = DATA.affixRollN(F.AFFIX_COUNT, g), pool = DATA.fbPool(T);
    for (let i = 0; i < n; i++) attrs.push(DATA.fbAffix(U.pick(DATA.fbPoolLeft(pool, attrs)), W));   // 祭出次数最多一条
    return { slot, g, ft, el: elv, name: DATA.fabaoName(ft, g), enh: 0, q: DATA.bestQ(attrs), attrs, uid: DATA.newUid() };
  }
  if (slot === "ring" && r === undefined) r = U.pick(DATA.ringList());
  const main = (slot === "ring" ? _FG.ring.main[r] : A.main[slot] || []).slice(0, 2), W = DATA.equipNewW(), attrs = main.map(k => DATA.rollAttr(k, 1, undefined, W));
  const n = DATA.affixRollN(A.AFFIX_COUNT, g);   // 附加可重复、可与主属性同种（2026-12-01 用户定）
  for (let i = 0; i < n; i++) attrs.push(DATA.rollAttr(U.pick(A.pool), 0, undefined, W));
  const e = { slot, g, name: slot === "ring" ? DATA.ringNames[r] : DATA.forgeNames[slot][g], q: DATA.bestQ(attrs), attrs, uid: DATA.newUid() };
  if (slot === "ring") e.r = r;
  return e;
};
// 升阶：颜色、位置都不变，只改阶和名字（数值按新阶自动变大）；升星不清除精炼次数（装备 / 法宝 / 戒指都一样）
DATA.upgradeForged = (prev, g) => {
  const e = JSON.parse(JSON.stringify(prev));
  if (!e.uid) e.uid = DATA.newUid();
  if (e.enh > 0) { const E = DATA.enhCfg(e); e.enh = Math.max(0, e.enh - Math.max(E.DOWN_MIN === undefined ? 1 : E.DOWN_MIN, Math.floor(e.enh * (E.DOWN_PCT || 0) / 100))); }   // 升阶掉强化等级：config/forge.js DOWN_PCT / DOWN_MIN（现为 0，不掉）
  e.g = g;   // 升星不清除精炼次数
  e.name = e.slot === "ring" ? DATA.ringNames[e.r] : e.slot === "fabao" ? DATA.fabaoName(e.ft, g) : DATA.forgeNames[e.slot][g];
  return e;
};
// 火髓洗练：locks = 锁定的属性序号；没锁的重新随机
DATA.resetCost = (e, nLock) => { const R = _FG.reset, b = R.FIRE[e.g] || R.FIRE[R.FIRE.length - 1] || 1;   // 每锁一条 + 基础 × LOCK_ADD
  return Math.ceil(b * (1 + nLock * (R.LOCK_ADD === undefined ? 1 : R.LOCK_ADD))); };
// 附加属性上限（按物品阶）：reset.AFFIX_MAX 可写一个数或按阶的数组
DATA.affixMax = g => { const M = _FG.reset.AFFIX_MAX; return Array.isArray(M) ? (M[g] !== undefined ? M[g] : M[M.length - 1]) : (M || 5); };
// 新物品附加属性条数：按权重随机，超过上限的不算（权重第 1 个 = 1 条）
DATA.affixRollN = (W, g) => { const mx = DATA.affixMax(g), w = W.slice(0, Math.max(1, mx)), r = U.weighted(w.some(x => x > 0) ? w : w.map(() => 1)); return (r < 0 ? 0 : r) + 1; };   // weighted 返 -1（W 为空）时按最少 1 条算
// 没锁的附加属性重新随机条数 —— 锁定的附加属性 + 新随机的 ≤ 附加属性上限（按阶，DATA.affixMax），新随机的至少 1 条（锁满了就 0 条）
//   新条数在 [1, AFFIX_MAX − 锁定的附加属性] 里按 reset.COUNT_WEIGHT 随机
DATA.washRange = (e, locks) => {
  const MX = DATA.affixMax(e.g), lockedAff = e.attrs.filter((a, i) => !a.m && locks.includes(i)).length;
  const hi = Math.max(0, MX - lockedAff); return [Math.min(1, hi), hi];
};
DATA.rerollForged = (e, locks) => {
  const A = _FG.attr, fb = e.slot === "fabao", W = fb ? DATA.fabaoWashW() : A.colors.map(c => c.weight);   // 法宝洗练颜色权重单独设置
  const [lo, hi] = DATA.washRange(e, locks), CW = _FG.reset.COUNT_WEIGHT || [1, 1, 1, 1, 1];
  let w = []; for (let c = lo; c <= hi; c++) w.push(CW[c - 1] || 0);
  if (!w.some(x => x > 0)) w = w.map(() => 1);
  const wi = U.weighted(w), n = hi <= 0 ? 0 : lo + (wi < 0 ? 0 : wi);   // weighted 返 -1（w 为空）时按最少条数 lo 算；权重全 0 时上面已把 w 换成全 1
  const have = e.attrs.filter((a, i) => locks.includes(i));   // 已有的（锁定的 + 新洗出来的），祭出次数最多一条
  const roll = () => {
    let k;
    if (fb) { k = U.pick(DATA.fbPoolLeft(DATA.fbPool(DATA.fabaoTypes[e.ft]), have)); have.push({ k }); }
    else k = U.pick(A.pool);   // 装备 / 戒指附加可重复、可与主属性同种
    return fb ? DATA.fbAffix(k, W) : DATA.rollAttr(k, 0, undefined, W);
  };
  let made = 0;
  const out = [];
  e.attrs.forEach((a, i) => {
    if (locks.includes(i)) return out.push(a);
    if (a.m) { const ci = U.weighted(W); a.c = ci < 0 ? Math.floor(Math.random() * (W.length || 1)) : ci; a.p = Math.random(); return out.push(a); }   // 权重无效时均匀随机取一色，不静默取第 0 项
    if (made < n) { const x = roll(); if (x) { out.push(x); made++; } }   // 原来的位置换成新属性，多出来的格子去掉
  });
  while (made < n) { const x = roll(); if (!x) break; out.push(x); made++; }
  e.attrs = out;
  e.q = DATA.bestQ(e.attrs);
};
// 一条属性的文字
DATA.attrText = (a, e) => {
  const v = U.num(DATA.attrVal(a, e.g, e)), col = (_FG.attr.colors[a.c] || {}).name || "";
  if (e.slot === "fabao") {
    const el = DATA.elById[a.el] ? DATA.elById[a.el].name : "", p = Math.round(DATA.attrVal(a, e.g, e) * 10) / 10, F = _FG.fabao;   // % 类保留一位小数
    const pk = a.k === "pct" && typeof G !== "undefined" && G.dmgAddK && G.s ? Math.round(p * G.dmgAddK(e.el, 1) * 10) / 10 : p;   // 主伤害 % 直接含经脉 / 主神纹 / 灵根 / 神识功法加成（2026-12-03 用户定）
    const t = { pct: `伤害 攻击×${pk}%`, elDmg: `${el}属性伤害 ${p}%`, ignRes: `攻击时无视${el}抗 ${p}%`, manaCut: `法力消耗 -${p}%`,
      sAtk: `法宝攻击时额外增加攻击 +${v}`, dSAtk: `法宝攻击时额外增加攻击 +${v}`, sHit: `法宝攻击时额外增加命中 +${v}`, sCrit: `法宝攻击时额外增加暴击 +${p}%`, sCritDmg: `暴击伤害 ${p}%`, sMana: `本法宝法力消耗 -${p}%`,
      sDing: `击中后降低对方属性 ${v} 回合`, sYin: `眩晕几率 ${p}%（${(F.YIN_ROUNDS || [])[a.c] || 1} 回合，唯一）`,
      shHpMain: `护盾值 人物生命×${p}%`, shDef: `防御 人物防御×${p}%`, shHp: `护盾值 人物生命×${p}%`, dmgRed: `受到伤害 -${p}%`, uses: `每场战斗祭出次数 +${Math.round(p)}` }[a.k] || DATA.fbAttrNames[a.k] || a.k;
    if (e.bm) return t;   // 本命法宝：不分颜色
    const txt = `${a.m === 2 ? "专属 " : a.m ? "" : a.k === "elDmg" ? "附加伤害 " : "附加 "}${t}（${col}）`;
    // 属性和法宝不同的附加伤害 / 无视抗性不生效：红字标出
    return (a.k === "elDmg" || a.k === "ignRes") && a.el !== e.el ? `<span class="fb-bad">${txt} 与法宝属性不合</span>` : txt;
  }
  const ad = +(a._enh || 0), vv = ad ? U.num(DATA.attrVal(a, e.g, e) + ad) : v;   // 装备 / 戒指：a._enh = 显示时并进来的强化数值（bag.js equipDesc，2026-12-03 用户定）
  return `${a.m ? "" : "附加 "}${DATA.attrNames[a.k]} +${ad ? `<b class="c-green">${vv}</b>` : vv}（${col}）`;
};
// 法宝第 g 阶的参考属性：config/forge.js 的 fabao.REF[阶] 那个境界的人物属性（修为突破 + 肉身突破，不算功法），含 manaBr
DATA._fbRef = {};
// 法宝强化：盾 = 增加护盾值，其他 = 附加伤害（固定数字）
DATA.fbEnhPer = e => { const E = CFG.forge.enhance.fabao, T = DATA.fabaoTypes[e.ft] || {}; return ((T.shield ? E.SHIELD : E.DMG) || [])[e.g] || 0; };
DATA.fbEnh = e => (e.enh || 0) * DATA.fbEnhPer(e);
DATA.fbRef = g => DATA._fbRef[g] || (DATA._fbRef[g] = (() => { const r = (_FG.fabao.REF || [])[g] || [2 * g + 1, 10]; return DATA.mobStats([r[0], r[1], 0, [1, 0, 0], [2, 0, 0], [3, 0, 0], 1]); })());
// 法宝攻击 = 自己修为 + 肉身攻击（不超过参考攻击）+ 功法攻击（own 不写 = 玩家自己的，见 data/gongfa.js 的 DATA.capAtk）
// 法宝战斗数值（atk 已含剑 / 刀的专属攻击；hit、critAdd = 刀 / 锤攻击时额外命中、暴击%）：{ el, atk, pct, mana, ign, cutPct, extra: [{ el, pct }], crit（锤暴击伤害%）, shield, ding, yin }
DATA.fabaoInfo = (e, own) => {
  const F = _FG.fabao, T = DATA.fabaoTypes[e.ft] || {}, ref = DATA.fbRef(e.g);
  const ownO = own || DATA.ownAtk();
  // 本命：伤害%已固定为 bmPct，攻击也不吃原法宝星级的参考上限（否则 5 星材料做的本命比 10 星的弱）；攻击 = 人物修为+肉身+其余攻击（不封顶）
  const o = { name: DATA.fabaoName(e.ft, e.g, e.name), el: e.el, ft: e.ft, atk: e.bm ? ownO.br + ownO.gf : DATA.capAtk(ref.atk, ownO), pct: 0, ign: 0, cutPct: 0, extra: [] };
  let shHp = 0, shAdd = 0, shDef = 0, red = 0, ding = 0, yin = 0, yinC = 0;
  o.uses = F.USES === undefined ? 1 : F.USES;   // 每场战斗最多祭出几次
  if (T.shield) shAdd += DATA.fbEnh(e); else o.addDmg = DATA.fbEnh(e);   // 强化：护盾值 / 附加伤害
  for (const a of e.attrs) {
    const v = DATA.attrVal(a, e.g, e);
    if (a.k === "pct") o.pct += v; else if (a.k === "ignRes") { if (a.el === e.el) o.ign += v; }   // 无视抗性、附加伤害：属性和法宝一样才生效
    else if (a.k === "elDmg") { if (a.el === e.el) o.extra.push({ el: a.el, pct: v }); }
    else if (a.k === "manaCut" || a.k === "sMana") o.cutPct += v;
    else if (a.k === "sAtk" || a.k === "dSAtk") o.atk += v;   // 专属：只在这件法宝攻击时生效
    else if (a.k === "sHit") o.hit = (o.hit || 0) + v;
    else if (a.k === "sCrit") o.critAdd = (o.critAdd || 0) + v;
    else if (a.k === "sCritDmg") o.crit = (o.crit || 0) + v;
    else if (a.k === "shHpMain" || a.k === "shHp") shHp += v; else if (a.k === "shDef") shDef += v; else if (a.k === "dmgRed") red += v;
    else if (a.k === "sDing") ding = Math.max(ding, v);
    else if (a.k === "sYin") { yin += v; yinC = Math.max(yinC, a.c); }
  }
  const ui = DATA.fbUsesIdx(e); if (ui >= 0) o.uses += Math.round(DATA.attrVal(e.attrs[ui], e.g, e));   // 祭出次数一件法宝最多一条
  const CAP = F.CAP || {}, at = (arr, d) => { const x = (arr || [])[e.g]; return x === undefined ? d : x; };
  o.pct *= (e.bm || T.mul === undefined ? 1 : T.mul) * (F.DMG_MUL === undefined ? 1 : F.DMG_MUL);   // 形状倍率、DMG_MUL（不显示）
  if (T.shield) o.shield = { defPct: shDef, hpPct: shHp, hpAdd: shAdd, red: Math.min(CAP.dmgRed === undefined ? 100 : CAP.dmgRed, red) };   // 盾
  if (T.ding && !e.bm) { const D = F.DING || {}; o.ding = { speed: at(D.SPEED, 0), hit: at(D.HIT, 0), dodge: at(D.DODGE, 0), rounds: ding || 1 }; }   // 鼎（本命没有专属属性，不带鼎减益；印形本就因专属被清掉而不触发，鼎不能例外）
  if (T.yin) o.yin = { chance: yin, rounds: (F.YIN_ROUNDS || [])[yinC] || 1 };   // 印
  o.cutPct = Math.min(CAP.manaCut === undefined ? 80 : CAP.manaCut, o.cutPct);
  o.ign = ref.res * Math.min(CAP.ignRes === undefined ? 100 : CAP.ignRes, o.ign) / 100;   // 无视抗性 = 参考抗性 × %
  // 人物大境界倍率（同法术）
  const R = typeof G !== "undefined" && G.s && !G.s.mortal ? Math.floor(G.s.L / DATA.LAYERS) : 0;
  const RL = typeof G !== "undefined" && G.s && !G.s.mortal ? G.s.L : 0;   // 法力境界倍率按人物总层序取
  const rv = a => { if (!a) return 1; const x = Array.isArray(a) ? a[R] : a[DATA.realms[R]]; return x === undefined ? 1 : x; };   // 按境界名取倍率
  o.pct *= rv(F.DMG_REALM);
  // 法力 = 该阶对应境界的修为突破法力 × MANA_PCT[主属性颜色]%；颜色只看第一条主属性
  // 本命例外：耗法力不吃原法宝星级（参考法力）和颜色，改用人物当前境界的修为突破法力 × 本命固定 MANA_PCT%
  const main = e.attrs.find(a => a.m === 1) || {};
  const bmManaBr = (typeof G !== "undefined" && G.s) ? DATA.realmStat(G.s.mortal ? -1 : G.s.L, "mana") : ref.manaBr;
  const bmManaPct = (CFG.forge.benming || {}).MANA_PCT;
  o.mana = e.bm
    ? Math.max(0, bmManaBr * (bmManaPct === undefined ? 20 : bmManaPct) / 100 * (1 - o.cutPct / 100) * DATA.manaRealmK(RL))
    : Math.max(0, ref.manaBr * (((F.MANA_PCT || [])[main.c || 0] || 0) + DATA.fbRj("mana", e)) / 100 * (1 - o.cutPct / 100) * DATA.manaRealmK(RL));   // × 法力境界倍率（config/mobs.js magic.MANA_REALM，按人物当前大境界，与怪物共用；灵根不影响法力）
  return o;
};

/* ---------- 图片 ----------
 * 浏览器缓存 30 天（nginx 设置）；换了图片把 IMG_V 加 1，玩家就会重新下载
 *   img/mats/herb0.png ……  药材、矿石（按 config/items.js 里的顺序）
 *   img/icons/eq_部位.png  装备；戒指按种类分图 eq_ring0~5（破军/磐石/长生/灵犀/烈阳/玄武，手绘，视角与原戒指一致，只改宝石和花纹），缺失时回退 eq_ring.png；戒指按星分档 eq_ring<种>s<档>（档 3/5/7/10，1-2 星用 1 星图，3-4 星用 3 星图，5-6 星用 5 星图，7-9 星用 7 星图，10 星用 10 星图，高星多彩非纯色）；gf_属性.png 功法；sp_属性.png 法术
 *   img/icons/pill_丹药id.png 修炼丹、dan_类型.png 属性丹、fu_dan / fu_qi.png 炉子、ss.png 空间石
 *   fbs形状_属性.png 法宝图谱图标（7 种形状 × 6 种属性）、fb形状s星.png 炼制法宝、bm形状.png 本命法宝、sm_ys属性.png 耀石、mifa.png 秘法、seed.png 种子、stone.png 灵石、cu_misc.png 自定义物品
 *   hx.png 火髓、bp.png 图纸 */
DATA.IMG_V = 101;
DATA.matImg = (kind, g) => `img/mats/${kind}${g}.png?v=${DATA.IMG_V}`;
DATA.SEED_IMG = [...Array(20).keys()];   // 有种子图的药材序号（img/mats/seed序号.png）
DATA.seedImg = g => DATA.isLg && DATA.isLg(g) ? `img/lg/seed${g - DATA.LG_BASE}.png?v=${DATA.IMG_V}` : DATA.SEED_IMG.includes(g) ? `img/mats/seed${g}.png?v=${DATA.IMG_V}` : DATA.matImg("herb", g);
DATA.iconImg = n => `img/icons/${n}.png?v=${DATA.IMG_V}`;
DATA.ICON_EQ = ["helmet", "armor", "weapon", "legs", "boots", "pendant", "ring"];
// 自定义物品的图片：content/items.js 里写了 img（图片路径）就用它，没写用 cu_misc.png
DATA.cuIcon = d => d && d.img || DATA.iconImg("cu_misc");
// 装备 / 法宝的图片
DATA.eqIcon = e => {
  if (!e) return "";
  if (e.slot === "ring") {   // 戒指按种类分图（0 破军红宝剑纹、1 磐石琥珀山纹、2 长生绿宝藤叶、3 灵犀紫宝眼纹、4 烈阳橙宝日焰、5 玄武蓝宝龟甲），r 缺失/越界回退原 eq_ring.png；按星分档：1-2 星用 1 星图，3-4 星用 3 星图，5-6 星用 5 星图，7-9 星用 7 星图，10 星用 10 星图（高星多彩非纯色）；无 g 时（炼制列表外）默认 1 星图，流光另走 eqCls 的 rgt
    if (!DATA.ringOK(e.r)) return DATA.iconImg("eq_ring");
    const st = (e.g === undefined || e.g === null) ? 1 : Math.max(1, Math.min(10, e.g + 1));
    const tier = st <= 2 ? 1 : st <= 4 ? 3 : st <= 6 ? 5 : st <= 9 ? 7 : 10;
    return DATA.iconImg("eq_ring" + e.r + (tier === 1 ? "" : "s" + tier));
  }
  if (e.slot === "fabao" && e.bm) return DATA.iconImg("bm" + e.ft);   // 本命法宝：每种形状一张（不分属性），本命页面上用 CSS 加流光
  if (e.slot === "fabao") return DATA.iconImg("fb" + e.ft + "s" + Math.max(1, Math.min(10, (e.g || 0) + 1)));   // 炼制法宝：每种形状每星一张手绘图（fb形状s星），属性靠流光颜色和名字颜色区分
  return DATA.ICON_EQ.includes(e.slot) ? DATA.iconImg("eq_" + e.slot) : "";
};
DATA.PILL_ICONS = ["juqi", "juling", "peiyuan", "taixu", "jiuxuan", "hongmeng"];
DATA.pillIcon = type => DATA.iconImg("pill_" + (DATA.PILL_ICONS.includes(type) ? type : DATA.PILL_ICONS[Math.max(0, Object.keys(DATA.pills).indexOf(type)) % 3]));
// 属性丹（修炼速度丹用修炼丹的图）、炉子
DATA.danIcon = type => ((CFG.alchemy.recipes[type] || {}).icon) || (DATA.recipeItem(type) ? DATA.smIcon(DATA.recipeItem(type)) : DATA.isSpeedRecipe(type) ? DATA.pillIcon(type) : DATA.iconImg("dan_" + type));
DATA.furnaceIcon = kind => DATA.iconImg("fu_" + kind);
// 列表里的小图：DATA.li(图片地址)
DATA.li = (src, cls) => src ? `<img class="li${cls ? " " + cls : ""}" src="${src}" alt="" loading="lazy">` : "";
// 功法 / 法术：按属性选图；秘法（和开局功法书等无属性的）统一一张卷轴
DATA.skillIcon = g => g.kind === "mf" || g.noEl ? DATA.iconImg("mifa") : DATA.iconImg((g.kind === "sp" ? "sp_" : "gf_") + g.el.id);
DATA.skillIco = g => `<span class="ico ${g.kind === "mf" ? "t-mifa" : "t-gf"}"><img src="${DATA.skillIcon(g)}" alt="" loading="lazy">${g.kind === "mf" ? `<b>秘</b>` : ""}</span>`;
// 炼制装备 / 法宝按阶（一星~十二星）加外观：越高阶越亮、光晕越强，高阶有流光（css/style.css 的 .eqt0 ~ .eqt11）
DATA.eqCls = e => e && e.attrs ? ` eqt eqt${Math.max(0, Math.min(11, e.g || 0))}${e.slot === "fabao" && e.el ? ` fbel fb-${e.el}${e.bm ? "" : ` fbt fbt${Math.max(1, Math.min(12, (e.g || 0) + 1))}`}` : ""}${e.slot === "ring" ? ` ring rgt${Math.max(1, Math.min(12, (e.g || 0) + 1))}` : ""}` : "";   // 法宝按金木水火土雷显示颜色；fbt1~12 按星级显示外观（style.css「法宝按星级」）；戒指 rgt1~12 按星级显示流光（style.css「戒指按星级流光」）
// 法宝图 / 戒指图：普通法宝和戒指都套一层 .fbw（流光遮罩 = 图本身，见 style.css「法宝按星级」「戒指按星级流光」）；其他物品原样 <img>
DATA.fbArt = (e, src, cls = "") => {
  if (!(e && src)) return `<img class="${cls}" src="${src}" alt="">`;
  const abs = typeof location !== "undefined" ? new URL(src, location.href).href : src;   // CSS 变量里的相对地址会按 style.css 目录解析，用绝对地址
  if (e.slot === "fabao" && e.el && !e.bm) return `<span class="fbw ${cls}" style="--m:url('${abs}')"><img src="${src}" alt=""></span>`;
  if (e.slot === "ring") return `<span class="fbw ringw ${cls}" style="--m:url('${abs}')"><img src="${src}" alt=""></span>`;
  return `<img class="${cls}" src="${src}" alt="">`;
};
DATA.fbElCls = e => e && e.slot === "fabao" && e.el ? ` fb-${e.el}` : "";
// 炼器室列表（宗门、洞府）用：按第 g 阶显示同样的外观
// ring=true 时（仅戒指）：图标内套 .fbw ringw 遮罩，6 星起一道光沿戒指形状划过，
// 与背包/装备/详情的 fbArt 一致；外层同时带 ring/rgt，CSS 会停用整格扫光避免双重扫光
DATA.eqTierIco = (src, g, ring = false) => {
  const tier = Math.max(0, Math.min(11, g));
  if (ring && src) {
    const abs = typeof location !== "undefined" ? new URL(src, location.href).href : src;
    return `<span class="ico j${g} eqt eqt${tier} ring rgt${Math.max(1, Math.min(12, g + 1))}"><span class="fbw ringw" style="--m:url('${abs}')"><img src="${src}" alt="" loading="lazy"></span><b>${g + 1}</b></span>`;
  }
  const fb = /\/(fb|bm)[^/]*\.png/.test(src || "") ? " fbel" : "";   // 法宝图：九、十星有自己的手绘图，不吃 eqt9 的赤红换色
  return `<span class="ico j${g} eqt eqt${tier}${fb}"><img src="${src}" alt="" loading="lazy"><b>${g + 1}</b></span>`;
};
