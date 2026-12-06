/* =====================================================================
 * 核心：通用工具函数
 * ===================================================================== */
const $ = s => document.querySelector(s);

const U = {
  // a~b 之间的随机整数（含两端）
  rand: (a, b) => { if (a > b) [a, b] = [b, a]; return Math.floor(Math.random() * (b - a + 1)) + a; },   // 两端写反了也按 [小, 大] 取
  // 从数组里随机取一个；空数组 / 不是数组返回 undefined，调用方按 undefined 处理
  pick: arr => Array.isArray(arr) && arr.length ? arr[Math.floor(Math.random() * arr.length)] : undefined,
  // 按权重随机，返回下标；空数组 / 全 0（含负数）权重返回 -1，调用方必须判 -1（不要静默取第 0 项）
  weighted(ws) {
    if (!Array.isArray(ws) || !ws.length) return -1;
    const tot = ws.reduce((a, b) => a + (b > 0 ? b : 0), 0);
    if (!(tot > 0)) return -1;
    let r = Math.random() * tot;
    for (let i = 0; i < ws.length; i++) if ((r -= ws[i]) < 0) return i;
    return ws.length - 1;   // 浮点余量落到最后一项（不能静默回第 0 项）
  },
  // 大数字显示：万、亿、兆、京……
  UNITS: [[1e48, "极"], [1e44, "载"], [1e40, "正"], [1e36, "涧"], [1e32, "沟"], [1e28, "穰"],
          [1e24, "秭"], [1e20, "垓"], [1e16, "京"], [1e12, "兆"], [1e8, "亿"], [1e4, "万"]],
  fmt(n) {
    if (Number.isNaN(n)) return "0";   // NaN 显示 0，不显示“∞”（与 dur 把 NaN 按 0 算一致）
    if (!isFinite(n)) return "∞";
    n = Math.floor(n);
    if (n >= 1e52) return n.toExponential(2).replace("e+", "e");
    for (const [v, u] of U.UNITS) if (n >= v) { const x = (n / v).toFixed(n / v >= 100 ? 0 : 2); return (x.includes(".") ? x.replace(/\.?0+$/, "") : x) + u; } // 只去掉小数部分末尾的 0（400万 不能变成 4万）
    return String(n);
  },
  // 纯数字整数，不带万 / 亿单位（如 32856、123456789）；人物属性、法宝攻击用（用户定）
  int(n) { n = +n; if (Number.isNaN(n)) return "0"; if (!isFinite(n)) return "∞"; return n < 0 ? "-" + U.int(-n) : Math.floor(n).toLocaleString("en-US", { useGrouping: false, maximumFractionDigits: 0 }); },
  // 最多保留 2 位小数（0.8999999 → 0.9）
  dec(n) { if (Number.isNaN(n)) return "0"; if (!isFinite(n)) return "∞"; return String(Math.round(n * 100) / 100); },
  num(n) { return n < 100 ? String(Math.floor(n * 10) / 10) : U.fmt(n); },   // 小数字保留 1 位小数（如 1.6），大数字同 fmt
  num2(n) { return n < 100 ? String(Math.round(n * 100) / 100) : U.fmt(n); },   // 两位小数（秘法 0.25 秒这类）
  // 秒数 → “X天X小时X分”
  dur(sec) {
    sec = Math.max(0, Math.floor(sec) || 0);   // NaN / 负数按 0，不显示「NaN分钟」
    const d = Math.floor(sec / 86400), h = Math.floor(sec % 86400 / 3600), m = Math.floor(sec % 3600 / 60);
    return (d ? d + "天" : "") + (h ? h + "小时" : "") + (m || (!d && !h) ? m + "分钟" : "");
  },
  // 精确到秒：1小时2分钟3秒 / 3分钟33秒 / 45秒
  durS(sec) {
    sec = Math.max(0, Math.floor(sec) || 0);   // 与 dur 一致：NaN / 负数按 0，不显示「NaN秒」
    const h = Math.floor(sec / 3600), m = Math.floor(sec % 3600 / 60), x = sec % 60;
    return (h ? h + "小时" : "") + (m ? m + "分钟" : "") + (x || (!h && !m) ? x + "秒" : "");
  },
  // 会随时间变化的数值：放进固定宽度的框里，防止界面跟着跳动（只用于 HTML）
  // 框宽按当前文字算（每组数字按 2 位预留），文字占满框，只在单位变化时（如小时→分钟）才变宽窄
  cd(sec, bySec) { const t = bySec ? U.durS(sec) : U.dur(sec), w = t.replace(/\d+/g, m => "0".repeat(Math.max(2, m.length))).split("").reduce((n, c) => n + (/\d/.test(c) ? 0.6 : 1), 0); return `<span class="cd" style="min-width:${w.toFixed(1)}em">${t}</span>`; },
  fix(text) { return `<span class="cdn">${text}</span>`; },
  // 学习列表：list = [[已学会?, 一行 html], ...]，已学会的排到最后并变灰（.line.ld）
  doneLast(list) {
    const ld = h => h.replace(/^(\s*)<div class="line">/, '$1<div class="line ld">');
    return list.filter(x => !x[0]).map(x => x[1]).concat(list.filter(x => x[0]).map(x => ld(x[1]))).join("");
  },
  // 只要一张「已学会」卡片：list = [[已学会?, html], ...] 里已学会的那些
  doneCard(list, title = "已学会") { const d = list.filter(x => x[0]); return d.length ? `<div class="card"><h3>${title}<small>${d.length} 项</small></h3>${U.doneLast(d)}</div>` : ""; },
  // 多张卡片的学习列表：cards = [{ head: 卡片标题 html, rows: [[已学会?, html], ...] }]
  //   每张卡片只放没学会的（全学会的卡片不显示），所有已学会的统一放到最后一张「已学会」卡片里（变灰）
  // 同 doneCards，但没学会 + 已学会合计只画前 lim 行，返回 { html, left: 还剩几行没画 }（配合 G.gfMoreBtn 滑到底自动加载，2026-12-06）
  doneCardsLim(cards, lim, title = "已学会") {
    const done = []; let n = 0, left = 0;
    const h = cards.map(c => { const todo = c.rows.filter(x => !x[0]); c.rows.forEach(x => { if (x[0]) done.push(x); }); if (!todo.length) return "";
      const k = Math.max(0, Math.min(todo.length, lim - n)); n += k; left += todo.length - k; return k ? `<div class="card">${c.head}${todo.slice(0, k).map(x => x[1]).join("")}</div>` : ""; }).join("");
    const k = Math.max(0, Math.min(done.length, lim - n)); left += done.length - k;
    return { html: h + (k ? `<div class="card"><h3>${title}<small>${done.length} 项</small></h3>${U.doneLast(done.slice(0, k))}</div>` : ""), left };
  },
  doneCards(cards, title = "已学会") {
    const done = [];
    const h = cards.map(c => { const todo = c.rows.filter(x => !x[0]); c.rows.forEach(x => { if (x[0]) done.push(x); });
      return todo.length ? `<div class="card">${c.head}${todo.map(x => x[1]).join("")}</div>` : ""; }).join("");
    return h + (done.length ? `<div class="card"><h3>${title}<small>${done.length} 项</small></h3>${U.doneLast(done)}</div>` : "");
  },
};
