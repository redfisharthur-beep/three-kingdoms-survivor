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
];
export const enemyById = (id: string) => ENEMIES.find((e) => e.id === id) ?? ENEMIES[0]!;

export interface BossDef {
  id: string; name: string; title: string; hp: number; speed: number; damage: number;
  radius: number; color: string; trim: string; skills: ("charge" | "barrage" | "summon" | "slam")[];
  /** Boss 美術註冊資料：專屬造型母題、披風與登場光暈。 */
  visual?: { motif: "talisman" | "tyrant" | "vanguard" | "warlord"; cape: string; glow: string; bulk?: number };
}
export const BOSSES: BossDef[] = [
  { id: "zhangbao", name: "張寶", title: "地公將軍", hp: 6500, speed: 58, damage: 24, radius: 42, color: "#D9B84A", trim: "#7E5E14", skills: ["barrage", "summon", "charge"] , visual: { motif: "talisman", cape: "#8A6D2F", glow: "#E8C84A", bulk: 1.05 } },
  { id: "dongzhuo", name: "董卓", title: "太師", hp: 9500, speed: 52, damage: 30, radius: 48, color: "#5C4A5E", trim: "#C65D4E", skills: ["charge", "slam", "barrage", "summon"] , visual: { motif: "tyrant", cape: "#4A2E42", glow: "#C65D4E", bulk: 1.28 } },
  { id: "huaxiong", name: "華雄", title: "董卓軍先鋒", hp: 2600, speed: 74, damage: 20, radius: 36, color: "#7A4A3A", trim: "#D9A441", skills: ["charge", "slam"] , visual: { motif: "vanguard", cape: "#7A2E35", glow: "#F28C4B", bulk: 1.14 } },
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
