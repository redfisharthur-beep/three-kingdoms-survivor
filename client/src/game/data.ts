// 三國倖存者 — 遊戲資料定義
export interface HeroDef {
  id: string; name: string; title: string; faction: string; icon: string;
  desc: string; weapon: string; unlockCost: number; unlockHint: string;
  hp: number; speed: number; damage: number; armor: number; magnet: number; crit: number;
  colors: { robe: string; trim: string; skin: string; hair: string; accent: string };
  style: "spear" | "dao" | "snake" | "fan" | "dancer" | "halberd";
  /** 美術註冊資料：新增武將沿用 style 時，可只改 motif / cape / glow 取得專屬辨識。 */
  visual?: { motif: "dragon" | "moon" | "tiger" | "crane" | "flower" | "demon" | "star"; cape: string; glow: string; bulk?: number };
}
export const HEROES: HeroDef[] = [
  { id: "zhaoyun", name: "趙雲", title: "常山趙子龍", faction: "蜀", icon: "🐉", desc: "龍膽槍穿透一條線，速度與暴擊兼備，七進七出無人能擋。", weapon: "dragon_spear", unlockCost: 0, unlockHint: "初始武將", hp: 100, speed: 215, damage: 1.0, armor: 0, magnet: 70, crit: 0.12, colors: { robe: "#7FA8C9", trim: "#EAF2F8", skin: "#FFD9B8", hair: "#3A3A44", accent: "#C65D4E" }, style: "spear" , visual: { motif: "dragon", cape: "#EAF2F8", glow: "#8FC4E8", bulk: 1 } },
  { id: "guanyu", name: "關羽", title: "武聖・美髯公", faction: "蜀", icon: "🌙", desc: "青龍偃月刀大範圍橫掃，血厚攻高，移動稍慢但一刀清場。", weapon: "guan_dao", unlockCost: 0, unlockHint: "初始武將", hp: 135, speed: 185, damage: 1.15, armor: 2, magnet: 60, crit: 0.08, colors: { robe: "#5B8C6E", trim: "#D9A441", skin: "#E8A37C", hair: "#2E2A26", accent: "#3E6B4F" }, style: "dao" , visual: { motif: "moon", cape: "#3E6B4F", glow: "#9AD8AE", bulk: 1.08 } },
  { id: "zhangfei", name: "張飛", title: "燕人張翼德", faction: "蜀", icon: "🐯", desc: "丈八蛇矛震退全場，護甲最高，站在怪堆裡也不怕。", weapon: "snake_spear", unlockCost: 0, unlockHint: "初始武將", hp: 150, speed: 180, damage: 1.05, armor: 4, magnet: 55, crit: 0.05, colors: { robe: "#8A6D5C", trim: "#C65D4E", skin: "#D99B72", hair: "#26221F", accent: "#5C4633" }, style: "snake" , visual: { motif: "tiger", cape: "#5C4633", glow: "#F2B84B", bulk: 1.18 } },
  { id: "zhugeliang", name: "諸葛亮", title: "臥龍先生", faction: "蜀", icon: "🪭", desc: "羽扇揮出遲緩疾風，經驗與磁力出眾，運籌帷幄升級飛快。", weapon: "feather_fan", unlockCost: 800, unlockHint: "800 金幣解鎖", hp: 85, speed: 200, damage: 0.95, armor: 0, magnet: 110, crit: 0.1, colors: { robe: "#EDE6D6", trim: "#8FA998", skin: "#FFE0C2", hair: "#4A4038", accent: "#5B8C6E" }, style: "fan" , visual: { motif: "crane", cape: "#DDE8DC", glow: "#BFE3D8", bulk: 0.96 } },
  { id: "diaochan", name: "貂蟬", title: "閉月羞花", faction: "漢", icon: "🌸", desc: "魅惑讓敵人自相殘殺，移速最快、暴擊最高，翩若驚鴻。", weapon: "charm", unlockCost: 1500, unlockHint: "1500 金幣解鎖", hp: 90, speed: 235, damage: 0.95, armor: 0, magnet: 85, crit: 0.2, colors: { robe: "#E8A2B8", trim: "#FFF0F3", skin: "#FFE3D0", hair: "#3B2A30", accent: "#C65D7E" }, style: "dancer" , visual: { motif: "flower", cape: "#F7C8D8", glow: "#F2A0C0", bulk: 0.94 } },
  { id: "lubu", name: "呂布", title: "人中呂布", faction: "群", icon: "👹", desc: "方天畫戟高爆發旋斬，攻擊冠絕全場，馬中赤兔人中呂布。", weapon: "halberd", unlockCost: 3000, unlockHint: "3000 金幣解鎖", hp: 120, speed: 205, damage: 1.3, armor: 1, magnet: 60, crit: 0.15, colors: { robe: "#4A4048", trim: "#C65D4E", skin: "#F2C49B", hair: "#1F1B1E", accent: "#D9A441" }, style: "halberd" , visual: { motif: "demon", cape: "#7A2E35", glow: "#E88C7A", bulk: 1.12 } },
];

export interface WeaponDef {
  id: string; name: string; icon: string; desc: string; evolveName: string;
  evolveDesc: string; pairPassive: string; rarity: number; // 權重
}
export const WEAPONS: WeaponDef[] = [
  { id: "dragon_spear", name: "龍膽槍", icon: "🔱", desc: "向最近敵人擲出穿透槍影", evolveName: "七進七出", evolveDesc: "槍影如龍，數量翻倍並自動追蹤", pairPassive: "wind_boots", rarity: 10 },
  { id: "guan_dao", name: "青龍偃月刀", icon: "🌙", desc: "大範圍橫掃身前敵人", evolveName: "青龍出海", evolveDesc: "全方位旋斬並放出刀氣波", pairPassive: "war_drum", rarity: 10 },
  { id: "snake_spear", name: "丈八蛇矛", icon: "🐍", desc: "前後突刺，強力震退", evolveName: "萬夫莫敵", evolveDesc: "突刺附帶震盪波，範圍大增", pairPassive: "iron_armor", rarity: 10 },
  { id: "feather_fan", name: "白羽扇", icon: "🪭", desc: "扇形疾風，遲緩敵人", evolveName: "借東風", evolveDesc: "疾風燃起烈焰，持續燃燒", pairPassive: "strategy_book", rarity: 10 },
  { id: "charm", name: "魅惑之舞", icon: "💗", desc: "愛心魅惑敵人互相攻擊", evolveName: "閉月羞花", evolveDesc: "大範圍魅惑並造成傷害", pairPassive: "jade_seal", rarity: 10 },
  { id: "halberd", name: "方天畫戟", icon: "⚔️", desc: "重戟旋斬，爆發極高", evolveName: "鬼神降臨", evolveDesc: "旋斬不斷並召喚鬼神之影", pairPassive: "lucky_charm", rarity: 10 },
  { id: "bagua", name: "八卦陣", icon: "☯️", desc: "陣法環繞，持續傷害靠近的敵人", evolveName: "奇門遁甲", evolveDesc: "陣法擴大並周期爆發雷光", pairPassive: "strategy_book", rarity: 8 },
  { id: "crossbow", name: "諸葛連弩", icon: "🏹", desc: "高速連射最近的敵人", evolveName: "暴雨梨花", evolveDesc: "箭雨傾瀉，多目標齊射", pairPassive: "strong_bow", rarity: 9 },
  { id: "thunder", name: "天雷符", icon: "⚡", desc: "天雷劈向隨機敵人並連鎖", evolveName: "五雷轟頂", evolveDesc: "雷霆萬鈞，連鎖更多目標", pairPassive: "lucky_charm", rarity: 7 },
  { id: "twin_swords", name: "雌雄雙股劍", icon: "🗡️", desc: "雙劍環繞護體切割", evolveName: "仁義雙劍", evolveDesc: "四劍齊飛，半徑擴大", pairPassive: "wind_boots", rarity: 9 },
  { id: "catapult", name: "霹靂車", icon: "💣", desc: "投擲爆裂石彈造成範圍傷害", evolveName: "轟天雷", evolveDesc: "石彈更大並分裂小彈", pairPassive: "war_drum", rarity: 8 },
  { id: "poison", name: "毒霧葫蘆", icon: "🧪", desc: "在敵群留下持續毒霧", evolveName: "萬毒噬心", evolveDesc: "毒霧擴散並大幅增傷", pairPassive: "wine_gourd", rarity: 8 },
  { id: "cavalry", name: "西涼鐵騎", icon: "🐎", desc: "騎兵定期衝鋒貫穿全場", evolveName: "虎豹騎", evolveDesc: "雙隊騎兵交叉衝鋒", pairPassive: "war_horse", rarity: 6 },
  { id: "music", name: "廣陵散", icon: "🎵", desc: "音波圓環向外擴散傷敵", evolveName: "高山流水", evolveDesc: "音波三連環，震退更強", pairPassive: "jade_seal", rarity: 7 },
];
export const weaponById = (id: string) => WEAPONS.find((w) => w.id === id) ?? WEAPONS[0]!;

export interface PassiveDef { id: string; name: string; icon: string; desc: string; per: string }
export const PASSIVES: PassiveDef[] = [
  { id: "strategy_book", name: "孫子兵法", icon: "📜", desc: "經驗值獲取 +12%", per: "+12% 經驗" },
  { id: "war_horse", name: "赤兔馬", icon: "🐴", desc: "移動速度 +8%", per: "+8% 移速" },
  { id: "iron_armor", name: "明光鎧", icon: "🛡️", desc: "護甲 +2，減免傷害", per: "+2 護甲" },
  { id: "wine_gourd", name: "酒葫蘆", icon: "🍶", desc: "每秒回復 0.6 生命", per: "+0.6 回復/秒" },
  { id: "jade_seal", name: "傳國玉璽", icon: "🧲", desc: "拾取範圍 +45%", per: "+45% 磁力" },
  { id: "war_drum", name: "擂鼓甕金錘", icon: "🥁", desc: "全傷害 +10%", per: "+10% 傷害" },
  { id: "wind_boots", name: "疾風靴", icon: "👢", desc: "攻擊冷卻 -8%", per: "-8% 冷卻" },
  { id: "strong_bow", name: "強弓", icon: "🎯", desc: "攻擊範圍 +12%", per: "+12% 範圍" },
  { id: "money_bag", name: "錢袋", icon: "💰", desc: "金幣獲取 +25%", per: "+25% 金幣" },
  { id: "elixir", name: "靈丹妙藥", icon: "💊", desc: "生命上限 +25 並回復", per: "+25 生命上限" },
  { id: "lucky_charm", name: "幸運符", icon: "🍀", desc: "暴擊率 +6%", per: "+6% 暴擊" },
];
export const passiveById = (id: string) => PASSIVES.find((p) => p.id === id) ?? PASSIVES[0]!;

export interface MapDef {
  id: string; name: string; icon: string; desc: string; boss: string; bossName: string;
  ground: string; ground2: string; decor: string;
  /** 場景美術註冊資料：theme 決定裝飾物件組，新增關卡可沿用 field / fortress。 */
  theme?: "field" | "fortress"; accent?: string; fog?: string; light?: string; path?: string;
}
export const MAPS: MapDef[] = [
  { id: "yellow_turban", name: "黃巾之亂", icon: "🌾", desc: "廣宗原野，黃巾賊蜂擁而至。最終 Boss：地公將軍 張寶", boss: "zhangbao", bossName: "地公將軍・張寶", ground: "#E9DFC6", ground2: "#DFD0AC", decor: "#7E9470", theme: "field", accent: "#C9A227", fog: "#F3EAD8", light: "#FFF0BE", path: "#D8C49E" },
  { id: "hulao", name: "虎牢關", icon: "🏯", desc: "雄關漫道，董卓軍精銳盡出。最終 Boss：太師 董卓", boss: "dongzhuo", bossName: "太師・董卓", ground: "#E3D5BE", ground2: "#D2BE9C", decor: "#7A6A52", theme: "fortress", accent: "#B03A2E", fog: "#EFE3CC", light: "#FFD9A8", path: "#C4AE8A" },
];

export interface MetaUpgrade { id: string; name: string; icon: string; desc: string; max: number; baseCost: number }
export const META_UPGRADES: MetaUpgrade[] = [
  { id: "m_hp", name: "強身健體", icon: "❤️", desc: "生命上限 +10 / 級", max: 5, baseCost: 100 },
  { id: "m_dmg", name: "武藝精進", icon: "💪", desc: "全傷害 +4% / 級", max: 5, baseCost: 150 },
  { id: "m_speed", name: "輕功身法", icon: "🌪️", desc: "移動速度 +3% / 級", max: 5, baseCost: 80 },
  { id: "m_armor", name: "鐵布衫", icon: "🛡️", desc: "護甲 +1 / 級", max: 5, baseCost: 120 },
  { id: "m_magnet", name: "聚寶盆", icon: "🧲", desc: "拾取範圍 +12% / 級", max: 5, baseCost: 60 },
  { id: "m_exp", name: "博覽群書", icon: "📚", desc: "經驗獲取 +4% / 級", max: 5, baseCost: 100 },
  { id: "m_gold", name: "生財有道", icon: "🪙", desc: "金幣獲取 +10% / 級", max: 5, baseCost: 100 },
  { id: "m_revive", name: "起死回生", icon: "🕊️", desc: "每局可復活 1 次（50% 生命）", max: 1, baseCost: 2000 },
];
export const metaCost = (u: MetaUpgrade, lvl: number) => Math.round(u.baseCost * Math.pow(1.9, lvl));

export interface Achievement { id: string; name: string; icon: string; desc: string; reward: number }
export const ACHIEVEMENTS: Achievement[] = [
  { id: "first_blood", name: "初露鋒芒", icon: "🩸", desc: "累計擊殺 100 名敵人", reward: 50 },
  { id: "kills_1000", name: "萬人敵", icon: "⚔️", desc: "累計擊殺 1,000 名敵人", reward: 200 },
  { id: "kills_10000", name: "戰神無雙", icon: "👑", desc: "累計擊殺 10,000 名敵人", reward: 800 },
  { id: "survive_5", name: "站穩腳步", icon: "⏱️", desc: "單局存活 5 分鐘", reward: 100 },
  { id: "survive_10", name: "久戰不退", icon: "🔥", desc: "單局存活 10 分鐘", reward: 250 },
  { id: "level_20", name: "名將之姿", icon: "⭐", desc: "單局達到 20 級", reward: 200 },
  { id: "level_30", name: "天下無雙", icon: "🌟", desc: "單局達到 30 級", reward: 500 },
  { id: "boss_slayer", name: "斬將奪旗", icon: "🏆", desc: "擊敗任意最終 Boss 通關", reward: 600 },
  { id: "win_hulao", name: "虎牢關英雄", icon: "🏯", desc: "在虎牢關通關", reward: 1000 },
  { id: "unlock_all", name: "群英薈萃", icon: "🎭", desc: "解鎖全部 6 名武將", reward: 500 },
  { id: "runs_10", name: "身經百戰", icon: "🗺️", desc: "完成 10 局遊戲", reward: 300 },
];

export interface Profile {
  coins: number; unlocked: string[]; upgrades: Record<string, number>;
  achievements: string[]; totalKills: number; totalRuns: number; wins: number;
  bestTime: number; bestKills: number; muted: boolean;
}
export const defaultProfile = (): Profile => ({
  coins: 0, unlocked: ["zhaoyun", "guanyu", "zhangfei"], upgrades: {},
  achievements: [], totalKills: 0, totalRuns: 0, wins: 0, bestTime: 0, bestKills: 0, muted: false,
});
