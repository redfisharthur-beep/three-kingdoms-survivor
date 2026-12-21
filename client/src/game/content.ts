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
  { id: "spearman", name: "長槍兵", icon: "🔱", behavior: "chase", hp: 26, speed: 72, damage: 11, radius: 15, exp: 1, color: "#7A8B99", trim: "#4A5A66", unlockMin: 1, weight: 6 , visual: { motif: "spear", accent: "#C9D4DC" } },
  { id: "archer", name: "弓兵", icon: "🏹", behavior: "shooter", hp: 18, speed: 58, damage: 9, radius: 14, exp: 2, color: "#6E9A6E", trim: "#446644", unlockMin: 2, weight: 4 , visual: { motif: "bow", accent: "#D9C58C" } },
  { id: "assassin", name: "刺客", icon: "🥷", behavior: "zigzag", hp: 20, speed: 128, damage: 12, radius: 13, exp: 2, color: "#4A4453", trim: "#C65D4E", unlockMin: 3, weight: 4 , visual: { motif: "hood", accent: "#C65D4E", bulk: 0.92 } },
  { id: "shield", name: "盾兵", icon: "🛡️", behavior: "tank", hp: 95, speed: 42, damage: 13, radius: 19, exp: 3, color: "#8C7A5B", trim: "#5C4F38", unlockMin: 4, weight: 3 , visual: { motif: "shield", accent: "#D9A441", bulk: 1.12 } },
  { id: "cavalry_e", name: "西涼騎兵", icon: "🐎", behavior: "dasher", hp: 42, speed: 88, damage: 15, radius: 17, exp: 3, color: "#9A6B4F", trim: "#5C3D2A", unlockMin: 5, weight: 3 , visual: { motif: "horse", accent: "#C65D4E" } },
  { id: "lobber", name: "投石兵", icon: "🪨", behavior: "lobber", hp: 34, speed: 50, damage: 14, radius: 15, exp: 3, color: "#A67C8C", trim: "#6E4F5E", unlockMin: 6, weight: 2.5 , visual: { motif: "rock", accent: "#C9B8C4" } },
  { id: "shaman", name: "太平道巫師", icon: "🔮", behavior: "summoner", hp: 55, speed: 55, damage: 10, radius: 15, exp: 5, color: "#7E6BA8", trim: "#4E3F73", unlockMin: 8, weight: 1.6 , visual: { motif: "talisman", accent: "#B8A2E8" } },
  { id: "brute", name: "力士", icon: "🦍", behavior: "brute", hp: 240, speed: 38, damage: 22, radius: 26, exp: 8, color: "#B0654A", trim: "#733F2A", unlockMin: 9, weight: 1.2 , visual: { motif: "club", accent: "#F2B84B", bulk: 1.22 } },
  { id: "navy", name: "曹軍水師", icon: "⛵", behavior: "shooter", hp: 30, speed: 60, damage: 11, radius: 14, exp: 2, color: "#5E8A94", trim: "#33565E", unlockMin: 1, weight: 5, maps: ["chibi"], visual: { motif: "bow", accent: "#F2A65A" } },
  { id: "tiger_cavalry", name: "虎豹騎", icon: "🐆", behavior: "dasher", hp: 68, speed: 102, damage: 19, radius: 18, exp: 5, color: "#6E5A7A", trim: "#3E3247", unlockMin: 4, weight: 3.2, maps: ["changban"], visual: { motif: "horse", accent: "#F2C84B" } },
  { id: "wei_guard", name: "魏軍鐵衛", icon: "🛡️", behavior: "tank", hp: 155, speed: 44, damage: 17, radius: 20, exp: 5, color: "#5E6E8C", trim: "#33465E", unlockMin: 5, weight: 2.6, maps: ["wuzhang"], visual: { motif: "shield", accent: "#C9D4DC", bulk: 1.16 } },
];
export const enemyById = (id: string) => ENEMIES.find((e) => e.id === id) ?? ENEMIES[0]!;

export interface BossDef {
  id: string; name: string; title: string; hp: number; speed: number; damage: number;
  radius: number; color: string; trim: string; skills: ("charge" | "barrage" | "summon" | "slam")[];
  /** Boss 美術註冊資料：專屬造型母題、披風與登場光暈。 */
  visual?: { motif: "talisman" | "tyrant" | "vanguard" | "warlord" | "admiral" | "strategist" | "cavalier"; cape: string; glow: string; bulk?: number };
}
export const BOSSES: BossDef[] = [
  { id: "zhangbao", name: "張寶", title: "地公將軍", hp: 6500, speed: 58, damage: 24, radius: 42, color: "#D9B84A", trim: "#7E5E14", skills: ["barrage", "summon", "charge"] , visual: { motif: "talisman", cape: "#8A6D2F", glow: "#E8C84A", bulk: 1.05 } },
  { id: "dongzhuo", name: "董卓", title: "太師", hp: 9500, speed: 52, damage: 30, radius: 48, color: "#5C4A5E", trim: "#C65D4E", skills: ["charge", "slam", "barrage", "summon"] , visual: { motif: "tyrant", cape: "#4A2E42", glow: "#C65D4E", bulk: 1.28 } },
  { id: "huaxiong", name: "華雄", title: "董卓軍先鋒", hp: 2600, speed: 74, damage: 20, radius: 36, color: "#7A4A3A", trim: "#D9A441", skills: ["charge", "slam"] , visual: { motif: "vanguard", cape: "#7A2E35", glow: "#F28C4B", bulk: 1.14 } },
  { id: "caimao", name: "蔡瑁", title: "水師都督", hp: 3300, speed: 60, damage: 22, radius: 38, color: "#4E7A86", trim: "#F2A65A", skills: ["barrage", "summon", "charge"], visual: { motif: "admiral", cape: "#33565E", glow: "#7FD8C9", bulk: 1.08 } },
  { id: "caocao", name: "曹操", title: "丞相", hp: 11800, speed: 56, damage: 32, radius: 46, color: "#3E4A63", trim: "#D9A441", skills: ["charge", "barrage", "summon", "slam"], visual: { motif: "warlord", cape: "#2E3850", glow: "#E8C84A", bulk: 1.2 } },
  { id: "xiahouen", name: "夏侯恩", title: "護劍將軍", hp: 3700, speed: 78, damage: 23, radius: 36, color: "#5E6E8C", trim: "#C9D4DC", skills: ["charge", "barrage"], visual: { motif: "cavalier", cape: "#3E4A63", glow: "#8FC4E8", bulk: 1.1 } },
  { id: "caochun", name: "曹純", title: "虎豹騎統領", hp: 12800, speed: 72, damage: 33, radius: 44, color: "#5A4A6E", trim: "#F2C84B", skills: ["charge", "slam", "barrage", "summon"], visual: { motif: "cavalier", cape: "#3E3247", glow: "#B8A2E8", bulk: 1.16 } },
  { id: "zhanghe", name: "張郃", title: "魏軍名將", hp: 4300, speed: 68, damage: 25, radius: 38, color: "#6E5A44", trim: "#E8C84A", skills: ["charge", "slam", "barrage"], visual: { motif: "vanguard", cape: "#4E3E2E", glow: "#F2B84B", bulk: 1.12 } },
  { id: "simayi", name: "司馬懿", title: "大都督", hp: 14800, speed: 54, damage: 34, radius: 46, color: "#4A4453", trim: "#B8A2E8", skills: ["barrage", "summon", "slam", "charge"], visual: { motif: "strategist", cape: "#332E3E", glow: "#B8A2E8", bulk: 1.14 } },
];
export const bossById = (id: string) => BOSSES.find((b) => b.id === id) ?? BOSSES[0]!;

// 怪潮時間表：每分鐘的生成強度（宣告式，新增關卡可覆寫）
export interface TimelineMinute { spawnPerSec: number; hpMul: number; event?: "ring" | "elite" | "midboss" | "boss" | "swarm" }
export const TIMELINE: TimelineMinute[] = [
  { spawnPerSec: 0.9, hpMul: 1.0 },
  { spawnPerSec: 1.2, hpMul: 1.25 },
  { spawnPerSec: 1.6, hpMul: 1.6, event: "ring" },
  { spawnPerSec: 2.0, hpMul: 2.1 },
  { spawnPerSec: 2.4, hpMul: 2.7, event: "elite" },
  { spawnPerSec: 2.8, hpMul: 3.5, event: "swarm" },
  { spawnPerSec: 3.2, hpMul: 4.5 },
  { spawnPerSec: 3.4, hpMul: 5.6, event: "midboss" }, // 7 分鐘：華雄
  { spawnPerSec: 3.8, hpMul: 6.8, event: "ring" },
  { spawnPerSec: 4.2, hpMul: 8.2, event: "elite" },
  { spawnPerSec: 4.6, hpMul: 9.8, event: "swarm" },
  { spawnPerSec: 5.0, hpMul: 11.6 },
  { spawnPerSec: 5.4, hpMul: 13.6, event: "elite" },
  { spawnPerSec: 5.8, hpMul: 15.8, event: "ring" },
  { spawnPerSec: 4.2, hpMul: 18.0, event: "boss" }, // 14 分鐘：最終 Boss
  { spawnPerSec: 5.0, hpMul: 21.0 },
];
export const BOSS_AT_SEC = 14 * 60;
export const MIDBOSS_AT_SEC = 7 * 60;

// 每關專屬怪潮時間表（未登記的關卡沿用 TIMELINE）；難度另以 MapDef.spawnMul/hpMul 疊加。
export const MAP_TIMELINES: Record<string, TimelineMinute[]> = {
  chibi: [ // 赤壁：弓弩與包圍頻繁，火攻感的 ring/swarm 交錯
    { spawnPerSec: 1.0, hpMul: 1.0 },
    { spawnPerSec: 1.4, hpMul: 1.3, event: "ring" },
    { spawnPerSec: 1.8, hpMul: 1.7 },
    { spawnPerSec: 2.2, hpMul: 2.2, event: "swarm" },
    { spawnPerSec: 2.6, hpMul: 2.9, event: "elite" },
    { spawnPerSec: 3.0, hpMul: 3.7 },
    { spawnPerSec: 3.3, hpMul: 4.7, event: "ring" },
    { spawnPerSec: 3.6, hpMul: 5.8, event: "midboss" }, // 7 分鐘：蔡瑁
    { spawnPerSec: 4.0, hpMul: 7.0, event: "swarm" },
    { spawnPerSec: 4.4, hpMul: 8.4, event: "elite" },
    { spawnPerSec: 4.8, hpMul: 10.0, event: "ring" },
    { spawnPerSec: 5.2, hpMul: 11.8 },
    { spawnPerSec: 5.6, hpMul: 13.8, event: "swarm" },
    { spawnPerSec: 6.0, hpMul: 16.0, event: "elite" },
    { spawnPerSec: 4.4, hpMul: 18.2, event: "boss" }, // 14 分鐘：曹操
    { spawnPerSec: 5.2, hpMul: 21.5 },
  ],
  changban: [ // 長坂坡：追兵不斷，swarm 密集、節奏最快
    { spawnPerSec: 1.1, hpMul: 1.0, event: "swarm" },
    { spawnPerSec: 1.5, hpMul: 1.35 },
    { spawnPerSec: 1.9, hpMul: 1.75, event: "ring" },
    { spawnPerSec: 2.3, hpMul: 2.3, event: "swarm" },
    { spawnPerSec: 2.7, hpMul: 3.0 },
    { spawnPerSec: 3.1, hpMul: 3.9, event: "elite" },
    { spawnPerSec: 3.5, hpMul: 4.9, event: "swarm" },
    { spawnPerSec: 3.7, hpMul: 6.0, event: "midboss" }, // 7 分鐘：夏侯恩
    { spawnPerSec: 4.2, hpMul: 7.3, event: "ring" },
    { spawnPerSec: 4.6, hpMul: 8.8, event: "swarm" },
    { spawnPerSec: 5.0, hpMul: 10.4, event: "elite" },
    { spawnPerSec: 5.4, hpMul: 12.3, event: "swarm" },
    { spawnPerSec: 5.8, hpMul: 14.4, event: "ring" },
    { spawnPerSec: 6.2, hpMul: 16.7, event: "elite" },
    { spawnPerSec: 4.6, hpMul: 19.0, event: "boss" }, // 14 分鐘：曹純
    { spawnPerSec: 5.4, hpMul: 22.5 },
  ],
  wuzhang: [ // 五丈原：精銳壓陣，精英頻繁、血量最高
    { spawnPerSec: 1.0, hpMul: 1.05 },
    { spawnPerSec: 1.4, hpMul: 1.4, event: "elite" },
    { spawnPerSec: 1.8, hpMul: 1.85 },
    { spawnPerSec: 2.2, hpMul: 2.4, event: "ring" },
    { spawnPerSec: 2.6, hpMul: 3.1, event: "elite" },
    { spawnPerSec: 3.0, hpMul: 4.0, event: "swarm" },
    { spawnPerSec: 3.4, hpMul: 5.1 },
    { spawnPerSec: 3.6, hpMul: 6.3, event: "midboss" }, // 7 分鐘：張郃
    { spawnPerSec: 4.1, hpMul: 7.7, event: "elite" },
    { spawnPerSec: 4.5, hpMul: 9.3, event: "ring" },
    { spawnPerSec: 4.9, hpMul: 11.1, event: "elite" },
    { spawnPerSec: 5.3, hpMul: 13.1, event: "swarm" },
    { spawnPerSec: 5.7, hpMul: 15.4, event: "elite" },
    { spawnPerSec: 6.1, hpMul: 17.9, event: "ring" },
    { spawnPerSec: 4.5, hpMul: 20.2, event: "boss" }, // 14 分鐘：司馬懿
    { spawnPerSec: 5.3, hpMul: 24.0 },
  ],
};

// 每關敵人組成權重倍率（未列出的敵人倍率 1；0 = 該關不出現，限定敵人另以 EnemyDef.maps 控制）
export const MAP_ENEMY_WEIGHTS: Record<string, Record<string, number>> = {
  chibi: { yellow: 0.25, archer: 2.2, lobber: 1.8, shield: 1.4, spearman: 1.3, cavalry_e: 0.35, assassin: 0.6, shaman: 0.5, brute: 0.8 },
  changban: { yellow: 0.3, cavalry_e: 2.4, assassin: 1.9, spearman: 1.5, archer: 0.9, shield: 0.7, lobber: 0.6, shaman: 0.4, brute: 0.9 },
  wuzhang: { yellow: 0.15, shield: 2.0, brute: 1.7, shaman: 1.8, archer: 1.5, spearman: 1.3, lobber: 1.2, cavalry_e: 0.8, assassin: 1.1 },
};
