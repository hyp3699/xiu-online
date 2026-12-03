/* =====================================================================
 * 人物属性（计算在 js/modules/player.js 的 computeStats）
 *   各属性 = base + 修为突破合计（config/realm.js）+ 肉身 + 装备 + 功法 + 丹药
 *   暴击% = min(CRIT_CAP, fixed.crit + 装备 + 丹药/肉身)，不随境界成长
 *   总修炼速度 = (境界修炼速度 + 秘诀 + 宗门秘法「聚元」) × (1 + (聚灵阵% + 丹药% + 修炼室% + 聚元圆满% + 道童%) / 100)
 * ===================================================================== */
window.CFG = window.CFG || {};

CFG.player = {
  // 钱庄（坊市左下，目前只有管理员可见，2026-12-03 用户定）：存款日利率 DEP_RATE，借款日利率 LOAN_RATE（按天复利，不足一天按比例），最多借 (大境界序号 + 1) × LOAN_PER_REALM（练气 1 亿……；凡人不能借）
  BANK: { DEP_RATE: 0.0002, LOAN_RATE: 0.0005, LOAN_PER_REALM: 100000000 },
  YEAR_MIN: 60,      // 修炼年数：现实 60 分钟 = 游戏 1 年（用户定），从 s.born（首次进游戏时记下）算起；只改显示的年数，功法修炼时间不变
  // 修炼年数奖励：100 ~ 1000 年每 100 年发 A；之后 2000 ~ 12000 年每 1000 年发 B；12000 年以后不再发。发到传音
  YEAR_RW: {
    A: { from: 100, to: 1000, step: 100, rw: { stone: 100000, wuzhen: 2, merit: 100, fire: 100 } },
    B: { from: 2000, to: 12000, step: 1000, rw: { stone: 200000, wuzhen: 4, merit: 200, fire: 200, yuanli: 500 } },
  },
  base: {             // 凡人基础值；开局生命、法力也取这里
    hp: 64.2,           // 生命上限
    atk: 3.8,           // 攻击
    def: 3.6,           // 防御
    mana: 60.4,          // 法力上限
    speed: 4.2,         // 速度（决定先手）
    hit: 3.9,           // 命中（对抗对方闪避）
    dodge: 3.4,         // 闪避（对抗对方命中）
    cultivate: 1,     // 修炼速度（每 10 秒获得的修为 / 消耗的灵气，加成前）
  },
  fixed: {            // 不随境界成长
    crit: 5,          // 暴击率 %（暴击伤害倍率见 config/battle.js 的 CRIT_MULT）
  },
  CRIT_CAP: 30,       // 暴击率上限 %
  // 平时每 10 秒恢复上限的 %（战斗中不恢复；历练每步恢复见 config/explore.js 的 HEAL_STEP）
  REGEN_IDLE:   {
    hp: 1,            // 生命 %
    mana: 1,          // 法力 %
  },
};

// 六系抗性（金木水火土雷）= RES_BASE + 修为突破合计 res + 本系抗性功法 + 肉身 + 丹药
// 法术 / 法宝伤害 = 威力 × 灵根 − 防御 × RES_RATE − 该系抗性 × RES_EL_RATE；普攻 = 攻击 − 防御 × DEF_RATE（均在 config/battle.js）
CFG.player.RES_BASE = 3.4;   // 凡人每系抗性
