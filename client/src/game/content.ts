// ============================================================
// 內容註冊表（Content Registry）— 資料驅動設計
// 新增敵人 / Boss / 關卡怪潮：只需在此加一筆設定，引擎自動套用。
// 新增角色 / 武器 / 被動 / 成就：見 data.ts 的 HEROES / WEAPONS / PASSIVES / ACHIEVEMENTS。
// 新增武器行為：在 behaviors.ts 的 WEAPON_BEHAVIORS 註冊一個函式即可。
// 詳見空間內「擴充指南」或專案根目錄 EXTENDING.md。
// ============================================================

export type EnemyBehavior = "chase" | "shooter" | "dasher" | "tank" | "lobber" | "zigzag" | "summoner" | "brute";
export interface EnemyDef {
  id: string; name: string; icon: string; behavior: EnemyBehavior;
  hp: number; speed: number; damage: number; radius: number; exp: number;
  color: string; trim: string; unlockMin: number; weight: number;
  /** 美術註冊資料：motif 決定配件組；未填時依 behavior 自動選用。 */
  visual?: { motif: string; accent: string; bulk?: number };
  /** 限定登場關卡（MapDef id）；未填為全關卡通用。 */
  maps?: string[];
}
export const ENEMIES: EnemyDef[] = [
  { id: "yellow", name: "黃巾賊", icon: "🧕", behavior: "chase", hp: 15, speed: 71, damage: 8, radius: 15, exp: 1, color: "#D9B84A", trim: "#8A6D2F", unlockMin: 0, weight: 10 , visual: { motif: "turban", accent: "#E8C84A" } },
  { id: "spearman", name: "長槍兵", icon: "🔱", behavior: "chase", hp: 26, speed: 72, damage: 11, radius: 15, exp: 1, color: "#7A8B99", trim: "#4A5A66", unlockMin: 0.5, weight: 6 , visual: { motif: "spear", accent: "#C9D4DC" } },
  { id: "archer", name: "弓兵", icon: "🏹", behavior: "shooter", hp: 18, speed: 58, damage: 9, radius: 14, exp: 2, color: "#6E9A6E", trim: "#446644", unlockMin: 1, weight: 4 , visual: { motif: "bow", accent: "#D9C58C" } },
  { id: "assassin", name: "刺客", icon: "🥷", behavior: "zigzag", hp: 20, speed: 128, damage: 12, radius: 13, exp: 2, color: "#4A4453", trim: "#C65D4E", unlockMin: 1.5, weight: 4 , visual: { motif: "hood", accent: "#C65D4E", bulk: 0.92 } },
  { id: "shield", name: "盾兵", icon: "🛡️", behavior: "tank", hp: 95, speed: 42, damage: 13, radius: 19, exp: 3, color: "#8C7A5B", trim: "#5C4F38", unlockMin: 2, weight: 3 , visual: { motif: "shield", accent: "#D9A441", bulk: 1.12 } },
  { id: "cavalry_e", name: "西涼騎兵", icon: "🐎", behavior: "dasher", hp: 42, speed: 88, damage: 15, radius: 17, exp: 3, color: "#9A6B4F", trim: "#5C3D2A", unlockMin: 2.5, weight: 3 , visual: { motif: "horse", accent: "#C65D4E" } },
  { id: "lobber", name: "投石兵", icon: "🪨", behavior: "lobber", hp: 34, speed: 50, damage: 14, radius: 15, exp: 3, color: "#A67C8C", trim: "#6E4F5E", unlockMin: 3, weight: 2.5 , visual: { motif: "rock", accent: "#C9B8C4" } },
  { id: "shaman", name: "太平道巫師", icon: "🔮", behavior: "summoner", hp: 55, speed: 55, damage: 10, radius: 15, exp: 5, color: "#7E6BA8", trim: "#4E3F73", unlockMin: 4, weight: 1.6 , visual: { motif: "talisman", accent: "#B8A2E8" } },
  { id: "brute", name: "力士", icon: "🦍", behavior: "brute", hp: 240, speed: 38, damage: 22, radius: 26, exp: 8, color: "#B0654A", trim: "#733F2A", unlockMin: 4.5, weight: 1.2 , visual: { motif: "club", accent: "#F2B84B", bulk: 1.22 } },
  { id: "navy", name: "曹軍水師", icon: "⛵", behavior: "shooter", hp: 30, speed: 60, damage: 11, radius: 14, exp: 2, color: "#5E8A94", trim: "#33565E", unlockMin: 0.5, weight: 5, maps: ["chibi"], visual: { motif: "bow", accent: "#F2A65A" } },
  { id: "tiger_cavalry", name: "虎豹騎", icon: "🐆", behavior: "dasher", hp: 68, speed: 102, damage: 19, radius: 18, exp: 5, color: "#6E5A7A", trim: "#3E3247", unlockMin: 2, weight: 3.2, maps: ["changban"], visual: { motif: "horse", accent: "#F2C84B" } },
  { id: "wei_guard", name: "魏軍鐵衛", icon: "🛡️", behavior: "tank", hp: 155, speed: 44, damage: 17, radius: 20, exp: 5, color: "#5E6E8C", trim: "#33465E", unlockMin: 2.5, weight: 2.6, maps: ["wuzhang"], visual: { motif: "shield", accent: "#C9D4DC", bulk: 1.16 } },
];
export const enemyById = (id: string) => ENEMIES.find((e) => e.id === id) ?? ENEMIES[0]!;

export interface BossDef {
  id: string; name: string; title: string; hp: number; speed: number; damage: number;
  radius: number; color: string; trim: string; skills: ("charge" | "barrage" | "summon" | "slam")[];
  /** Boss 美術註冊資料：專屬造型母題、披風與登場光暈。 */
  visual?: { motif: "talisman" | "tyrant" | "vanguard" | "warlord" | "admiral" | "strategist" | "cavalier"; cape: string; glow: string; bulk?: number };
}
export const BOSSES: BossDef[] = [
  { id: "zhangbao", name: "張寶", title: "地公將軍", hp: 5600, speed: 58, damage: 24, radius: 42, color: "#D9B84A", trim: "#7E5E14", skills: ["barrage", "summon", "charge"] , visual: { motif: "talisman", cape: "#8A6D2F", glow: "#E8C84A", bulk: 1.05 } },
  { id: "dongzhuo", name: "董卓", title: "太師", hp: 8200, speed: 52, damage: 30, radius: 48, color: "#5C4A5E", trim: "#C65D4E", skills: ["charge", "slam", "barrage", "summon"] , visual: { motif: "tyrant", cape: "#4A2E42", glow: "#C65D4E", bulk: 1.28 } },
  { id: "huaxiong", name: "華雄", title: "董卓軍先鋒", hp: 2350, speed: 74, damage: 20, radius: 36, color: "#7A4A3A", trim: "#D9A441", skills: ["charge", "slam"] , visual: { motif: "vanguard", cape: "#7A2E35", glow: "#F28C4B", bulk: 1.14 } },
  { id: "caimao", name: "蔡瑁", title: "水師都督", hp: 3000, speed: 60, damage: 22, radius: 38, color: "#4E7A86", trim: "#F2A65A", skills: ["barrage", "summon", "charge"], visual: { motif: "admiral", cape: "#33565E", glow: "#7FD8C9", bulk: 1.08 } },
  { id: "caocao", name: "曹操", title: "丞相", hp: 10100, speed: 56, damage: 32, radius: 46, color: "#3E4A63", trim: "#D9A441", skills: ["charge", "barrage", "summon", "slam"], visual: { motif: "warlord", cape: "#2E3850", glow: "#E8C84A", bulk: 1.2 } },
  { id: "xiahouen", name: "夏侯恩", title: "護劍將軍", hp: 3350, speed: 78, damage: 23, radius: 36, color: "#5E6E8C", trim: "#C9D4DC", skills: ["charge", "barrage"], visual: { motif: "cavalier", cape: "#3E4A63", glow: "#8FC4E8", bulk: 1.1 } },
  { id: "caochun", name: "曹純", title: "虎豹騎統領", hp: 11000, speed: 72, damage: 33, radius: 44, color: "#5A4A6E", trim: "#F2C84B", skills: ["charge", "slam", "barrage", "summon"], visual: { motif: "cavalier", cape: "#3E3247", glow: "#B8A2E8", bulk: 1.16 } },
  { id: "zhanghe", name: "張郃", title: "魏軍名將", hp: 3900, speed: 68, damage: 25, radius: 38, color: "#6E5A44", trim: "#E8C84A", skills: ["charge", "slam", "barrage"], visual: { motif: "vanguard", cape: "#4E3E2E", glow: "#F2B84B", bulk: 1.12 } },
  { id: "simayi", name: "司馬懿", title: "大都督", hp: 12600, speed: 54, damage: 34, radius: 46, color: "#4A4453", trim: "#B8A2E8", skills: ["barrage", "summon", "slam", "charge"], visual: { motif: "strategist", cape: "#332E3E", glow: "#B8A2E8", bulk: 1.14 } },
];
export const bossById = (id: string) => BOSSES.find((b) => b.id === id) ?? BOSSES[0]!;

// 怪潮時間表：每 30 秒一段、共 16 段 = 8 分鐘一局（宣告式，新增關卡可覆寫）
// 節奏：3:30 中 Boss、7:00 最終 Boss、8:00 未擊敗最終 Boss 判定敗北。
// 生成率約為舊 15 分鐘版同進度階段的 1.5 倍（每分鐘敵量明顯提高），
// 敵人血量曲線略為放緩，配合提高的經驗/金幣/寶箱掉落維持升級與收益節奏。
export interface TimelineSegment { spawnPerSec: number; hpMul: number; event?: "ring" | "elite" | "midboss" | "boss" | "swarm" }
/** 舊名相容（擴充指南舊範例）：現在每筆代表 30 秒一段。 */
export type TimelineMinute = TimelineSegment;
export const SEGMENT_SEC = 30;
export const RUN_LIMIT_SEC = 8 * 60;
export const MIDBOSS_AT_SEC = 210; // 3:30
export const BOSS_AT_SEC = 7 * 60; // 7:00
export const BOSS_WARN_AT_SEC = 390; // 6:30
export const FINAL_WARN_AT_SEC = 450; // 7:30
export const TIMELINE: TimelineSegment[] = [
  { spawnPerSec: 1.35, hpMul: 1 }, // 0:00
  { spawnPerSec: 1.89, hpMul: 1.12 }, // 0:30 長槍兵登場
  { spawnPerSec: 2.61, hpMul: 1.38, event: "ring" }, // 1:00 包圍，弓兵登場
  { spawnPerSec: 3.24, hpMul: 1.67 }, // 1:30 刺客登場
  { spawnPerSec: 3.61, hpMul: 2.16, event: "elite" }, // 2:00 精英，盾兵登場
  { spawnPerSec: 4.18, hpMul: 2.73, event: "swarm" }, // 2:30 怪潮，騎兵登場
  { spawnPerSec: 4.76, hpMul: 3.43 }, // 3:00 投石兵登場
  { spawnPerSec: 5.08, hpMul: 4.22, event: "midboss" }, // 3:30 中 Boss
  { spawnPerSec: 5, hpMul: 4.77, event: "ring" }, // 4:00 包圍，巫師登場
  { spawnPerSec: 5.54, hpMul: 5.75, event: "elite" }, // 4:30 精英，力士登場
  { spawnPerSec: 6.08, hpMul: 6.88, event: "swarm" }, // 5:00 怪潮
  { spawnPerSec: 6.62, hpMul: 8.1 }, // 5:30
  { spawnPerSec: 7.16, hpMul: 9.48, event: "elite" }, // 6:00 雙精英
  { spawnPerSec: 7.7, hpMul: 11.01, event: "ring" }, // 6:30 包圍（最終 Boss 預警）
  { spawnPerSec: 5.54, hpMul: 12.55, event: "boss" }, // 7:00 最終 Boss
  { spawnPerSec: 6.62, hpMul: 14.57 }, // 7:30 最後決戰，8:00 逾時敗北
];

// 每關專屬怪潮時間表（未登記的關卡沿用 TIMELINE）；難度另以 MapDef.spawnMul/hpMul 疊加。
export const MAP_TIMELINES: Record<string, TimelineSegment[]> = {
  chibi: [ // 赤壁：弓弩與包圍頻繁，火攻感的 ring/swarm 交錯
    { spawnPerSec: 1.71, hpMul: 1 },
    { spawnPerSec: 2.34, hpMul: 1.14, event: "ring" },
    { spawnPerSec: 2.97, hpMul: 1.42 },
    { spawnPerSec: 3.69, hpMul: 1.76, event: "swarm" },
    { spawnPerSec: 3.94, hpMul: 2.29, event: "elite" },
    { spawnPerSec: 4.59, hpMul: 2.9 },
    { spawnPerSec: 5, hpMul: 3.7, event: "ring" },
    { spawnPerSec: 5.49, hpMul: 4.58, event: "midboss" }, // 3:30 蔡瑁
    { spawnPerSec: 5, hpMul: 5.1, event: "swarm" },
    { spawnPerSec: 5.46, hpMul: 6.15, event: "elite" },
    { spawnPerSec: 6.01, hpMul: 7.29, event: "ring" },
    { spawnPerSec: 6.48, hpMul: 8.58 },
    { spawnPerSec: 7.02, hpMul: 10.04, event: "swarm" },
    { spawnPerSec: 7.49, hpMul: 11.66, event: "elite" }, // 6:30 雙精英
    { spawnPerSec: 5.46, hpMul: 13.28, event: "boss" }, // 7:00 曹操
    { spawnPerSec: 6.48, hpMul: 15.7 },
  ],
  changban: [ // 長坂坡：追兵不斷，swarm 密集、節奏最快
    { spawnPerSec: 1.8, hpMul: 1, event: "swarm" },
    { spawnPerSec: 2.52, hpMul: 1.14 },
    { spawnPerSec: 3.15, hpMul: 1.52, event: "ring" },
    { spawnPerSec: 3.87, hpMul: 1.85, event: "swarm" },
    { spawnPerSec: 4.1, hpMul: 2.38 },
    { spawnPerSec: 4.67, hpMul: 3.08, event: "elite" },
    { spawnPerSec: 5.33, hpMul: 3.87, event: "swarm" },
    { spawnPerSec: 5.58, hpMul: 4.75, event: "midboss" }, // 3:30 夏侯恩
    { spawnPerSec: 5.26, hpMul: 5.35, event: "ring" },
    { spawnPerSec: 5.74, hpMul: 6.39, event: "swarm" },
    { spawnPerSec: 6.28, hpMul: 7.61, event: "elite" },
    { spawnPerSec: 6.75, hpMul: 8.99, event: "swarm" },
    { spawnPerSec: 7.22, hpMul: 10.52, event: "ring" },
    { spawnPerSec: 7.76, hpMul: 12.14, event: "elite" }, // 6:30 雙精英
    { spawnPerSec: 5.74, hpMul: 13.85, event: "boss" }, // 7:00 曹純
    { spawnPerSec: 6.75, hpMul: 16.43 },
  ],
  wuzhang: [ // 五丈原：精銳壓陣，精英頻繁、血量最高
    { spawnPerSec: 1.71, hpMul: 1 },
    { spawnPerSec: 2.34, hpMul: 1.23, event: "elite" },
    { spawnPerSec: 2.97, hpMul: 1.61 },
    { spawnPerSec: 3.69, hpMul: 1.94, event: "ring" },
    { spawnPerSec: 3.94, hpMul: 2.46, event: "elite" },
    { spawnPerSec: 4.59, hpMul: 3.17, event: "swarm" },
    { spawnPerSec: 5.17, hpMul: 4.05 },
    { spawnPerSec: 5.49, hpMul: 5.02, event: "midboss" }, // 3:30 張郃
    { spawnPerSec: 5.13, hpMul: 5.58, event: "elite" },
    { spawnPerSec: 5.61, hpMul: 6.8, event: "ring" },
    { spawnPerSec: 6.14, hpMul: 8.1, event: "elite" },
    { spawnPerSec: 6.62, hpMul: 9.55, event: "swarm" },
    { spawnPerSec: 7.09, hpMul: 11.25, event: "elite" }, // 6:00 雙精英
    { spawnPerSec: 7.63, hpMul: 13.04, event: "ring" },
    { spawnPerSec: 5.61, hpMul: 14.74, event: "boss" }, // 7:00 司馬懿
    { spawnPerSec: 6.62, hpMul: 17.49 },
  ],
};

// 每關敵人組成權重倍率（未列出的敵人倍率 1；0 = 該關不出現，限定敵人另以 EnemyDef.maps 控制）
export const MAP_ENEMY_WEIGHTS: Record<string, Record<string, number>> = {
  chibi: { yellow: 0.25, archer: 2.2, lobber: 1.8, shield: 1.4, spearman: 1.3, cavalry_e: 0.35, assassin: 0.6, shaman: 0.5, brute: 0.8 },
  changban: { yellow: 0.3, cavalry_e: 2.4, assassin: 1.9, spearman: 1.5, archer: 0.9, shield: 0.7, lobber: 0.6, shaman: 0.4, brute: 0.9 },
  wuzhang: { yellow: 0.15, shield: 2.0, brute: 1.7, shaman: 1.8, archer: 1.5, spearman: 1.3, lobber: 1.2, cavalry_e: 0.8, assassin: 1.1 },
};
