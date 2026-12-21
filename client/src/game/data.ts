// 三國倖存者 — 遊戲資料定義
export interface HeroDef {
  id: string; name: string; title: string; faction: string; icon: string;
  desc: string; weapon: string; unlockCost: number; unlockHint: string;
  hp: number; speed: number; damage: number; armor: number; magnet: number; crit: number;
  colors: { robe: string; trim: string; skin: string; hair: string; accent: string };
  style: "spear" | "dao" | "snake" | "fan" | "dancer" | "halberd" | "qin" | "eyepatch" | "lancer" | "archer" | "rings" | "lord";
  /** 美術註冊資料：新增武將沿用 style 時，可只改 motif / cape / glow 取得專屬辨識。 */
  visual?: { motif: "dragon" | "moon" | "tiger" | "crane" | "flower" | "demon" | "star" | "flame" | "eye" | "lion" | "target" | "sun" | "peach"; cape: string; glow: string; bulk?: number;
    /** 體型：scale 整體大小（戰場精靈與碰撞半徑同步）、height 垂直拉伸（修長/佝僂）、lean 前傾角 */
    scale?: number; height?: number; lean?: number;
    /** 選角立繪構圖：位移（比例）、遠近 scale、傾斜 tilt、朝向 flip、留白側 glowSide */
    portrait?: { dx: number; dy: number; scale: number; tilt: number; flip?: boolean; glowSide?: -1 | 1 } };
}
export const HEROES: HeroDef[] = [
  { id: "zhaoyun", name: "趙雲", title: "常山趙子龍", faction: "蜀", icon: "🐉", desc: "龍膽槍穿透一條線，速度與暴擊兼備，七進七出無人能擋。", weapon: "dragon_spear", unlockCost: 0, unlockHint: "初始武將", hp: 100, speed: 215, damage: 1.0, armor: 0, magnet: 70, crit: 0.12, colors: { robe: "#7FA8C9", trim: "#EAF2F8", skin: "#FFD9B8", hair: "#3A3A44", accent: "#C65D4E" }, style: "spear" , visual: { motif: "dragon", cape: "#EAF2F8", glow: "#8FC4E8", bulk: 1, scale: 1.0, height: 1.04, portrait: { dx: -0.06, dy: 0.02, scale: 1.02, tilt: -0.05, glowSide: 1 } } },
  { id: "guanyu", name: "關羽", title: "武聖・美髯公", faction: "蜀", icon: "🌙", desc: "青龍偃月刀大範圍橫掃，血厚攻高，移動稍慢但一刀清場。", weapon: "guan_dao", unlockCost: 0, unlockHint: "初始武將", hp: 135, speed: 185, damage: 1.15, armor: 2, magnet: 60, crit: 0.08, colors: { robe: "#5B8C6E", trim: "#D9A441", skin: "#E8A37C", hair: "#2E2A26", accent: "#3E6B4F" }, style: "dao" , visual: { motif: "moon", cape: "#3E6B4F", glow: "#9AD8AE", bulk: 1.16, scale: 1.10, height: 1.05, portrait: { dx: 0.05, dy: 0.05, scale: 0.98, tilt: 0.03, flip: true, glowSide: -1 } } },
  { id: "zhangfei", name: "張飛", title: "燕人張翼德", faction: "蜀", icon: "🐯", desc: "丈八蛇矛震退全場，護甲最高，站在怪堆裡也不怕。", weapon: "snake_spear", unlockCost: 0, unlockHint: "初始武將", hp: 150, speed: 180, damage: 1.05, armor: 4, magnet: 55, crit: 0.05, colors: { robe: "#8A6D5C", trim: "#C65D4E", skin: "#D99B72", hair: "#26221F", accent: "#5C4633" }, style: "snake" , visual: { motif: "tiger", cape: "#5C4633", glow: "#F2B84B", bulk: 1.30, scale: 1.22, height: 0.98, lean: 0.06, portrait: { dx: 0, dy: 0.08, scale: 1.02, tilt: 0.06, glowSide: 1 } } },
  { id: "liubei", name: "劉備", title: "漢昭烈帝", faction: "蜀", icon: "🍑", desc: "雌雄雙股劍環繞護體，仁德之主攻守均衡，組隊時與關張結義羈絆最強。", weapon: "twin_swords", unlockCost: 0, unlockHint: "初始武將", hp: 118, speed: 202, damage: 1.0, armor: 2, magnet: 88, crit: 0.09, colors: { robe: "#6E9A7E", trim: "#F2E6C8", skin: "#FFDDB8", hair: "#2E2A26", accent: "#C65D4E" }, style: "lord" , visual: { motif: "peach", cape: "#4E7A5E", glow: "#A8D8B0", bulk: 1.02, scale: 1.02, height: 1.05, portrait: { dx: 0, dy: 0.02, scale: 1.0, tilt: 0, glowSide: 1 } } },
  { id: "zhugeliang", name: "諸葛亮", title: "臥龍先生", faction: "蜀", icon: "🪭", desc: "羽扇揮出遲緩疾風，經驗與磁力出眾，運籌帷幄升級飛快。", weapon: "feather_fan", unlockCost: 800, unlockHint: "800 金幣解鎖", hp: 85, speed: 200, damage: 0.95, armor: 0, magnet: 110, crit: 0.1, colors: { robe: "#EDE6D6", trim: "#8FA998", skin: "#FFE0C2", hair: "#4A4038", accent: "#5B8C6E" }, style: "fan" , visual: { motif: "crane", cape: "#DDE8DC", glow: "#BFE3D8", bulk: 0.86, scale: 0.98, height: 1.14, portrait: { dx: 0.10, dy: -0.02, scale: 1.0, tilt: -0.03, flip: true, glowSide: -1 } } },
  { id: "diaochan", name: "貂蟬", title: "閉月羞花", faction: "漢", icon: "🌸", desc: "魅惑讓敵人自相殘殺，移速最快、暴擊最高，翩若驚鴻。", weapon: "charm", unlockCost: 1500, unlockHint: "1500 金幣解鎖", hp: 90, speed: 235, damage: 0.95, armor: 0, magnet: 85, crit: 0.2, colors: { robe: "#E8A2B8", trim: "#FFF0F3", skin: "#FFE3D0", hair: "#3B2A30", accent: "#C65D7E" }, style: "dancer" , visual: { motif: "flower", cape: "#F7C8D8", glow: "#F2A0C0", bulk: 0.84, scale: 0.86, height: 1.03, lean: -0.04, portrait: { dx: -0.11, dy: 0.04, scale: 1.08, tilt: -0.09, glowSide: 1 } } },
  { id: "lubu", name: "呂布", title: "人中呂布", faction: "群", icon: "👹", desc: "方天畫戟高爆發旋斬，攻擊冠絕全場，馬中赤兔人中呂布。", weapon: "halberd", unlockCost: 3000, unlockHint: "3000 金幣解鎖", hp: 120, speed: 205, damage: 1.3, armor: 1, magnet: 60, crit: 0.15, colors: { robe: "#4A4048", trim: "#C65D4E", skin: "#F2C49B", hair: "#1F1B1E", accent: "#D9A441" }, style: "halberd" , visual: { motif: "demon", cape: "#7A2E35", glow: "#E88C7A", bulk: 1.20, scale: 1.15, height: 1.08, lean: 0.04, portrait: { dx: 0.02, dy: 0.03, scale: 1.0, tilt: 0.05, glowSide: -1 } } },
  { id: "zhouyu", name: "周瑜", title: "美周郎・都督", faction: "吳", icon: "🔥", desc: "焦尾琴奏出火焰音波，範圍燃燒整片敵群，談笑間檣櫓灰飛煙滅。", weapon: "fire_qin", unlockCost: 2200, unlockHint: "2200 金幣解鎖", hp: 95, speed: 205, damage: 1.05, armor: 0, magnet: 90, crit: 0.12, colors: { robe: "#B85C4A", trim: "#F8E3C8", skin: "#FFE0C2", hair: "#2E2622", accent: "#8C3A2E" }, style: "qin" , visual: { motif: "flame", cape: "#7A3A34", glow: "#F28C4B", bulk: 0.94, scale: 0.97, height: 1.06, portrait: { dx: -0.08, dy: 0, scale: 0.98, tilt: -0.06, flip: true, glowSide: 1 } } },
  { id: "xiahoudun", name: "夏侯惇", title: "獨眼將軍", faction: "魏", icon: "👁️", desc: "拔矢啖睛的猛將，狂刀近戰吸血回命，血越少打得越兇、越打越回。", weapon: "blood_blade", unlockCost: 3400, unlockHint: "3400 金幣解鎖", hp: 155, speed: 185, damage: 1.12, armor: 3, magnet: 55, crit: 0.08, colors: { robe: "#4E5E74", trim: "#D8C49A", skin: "#E8B48C", hair: "#26221F", accent: "#33465E" }, style: "eyepatch" , visual: { motif: "eye", cape: "#33465E", glow: "#8FA8C9", bulk: 1.26, scale: 1.18, height: 1.0, lean: 0.08, portrait: { dx: 0.07, dy: 0.07, scale: 1.0, tilt: 0.08, glowSide: -1 } } },
  { id: "machao", name: "馬超", title: "錦馬超・神威天將軍", faction: "蜀", icon: "🦁", desc: "虎頭湛金槍化作衝鋒槍影貫穿一整排，移速與穿透兼備，西涼鐵騎之魂。", weapon: "machao_spear", unlockCost: 2600, unlockHint: "2600 金幣解鎖", hp: 115, speed: 228, damage: 1.08, armor: 1, magnet: 65, crit: 0.14, colors: { robe: "#EDE8DC", trim: "#C65D4E", skin: "#FFD9B8", hair: "#3A3230", accent: "#A84A3C" }, style: "lancer" , visual: { motif: "lion", cape: "#C65D4E", glow: "#F2D98C", bulk: 1.06, scale: 1.06, height: 1.05, lean: 0.05, portrait: { dx: -0.04, dy: 0.01, scale: 1.05, tilt: -0.08, glowSide: 1 } } },
  { id: "huangzhong", name: "黃忠", title: "老當益壯", faction: "蜀", icon: "🎯", desc: "寶雕弓專狙最強敵人，暴擊率全場最高，一箭定乾坤，百步穿楊。", weapon: "longbow", unlockCost: 1200, unlockHint: "1200 金幣解鎖", hp: 100, speed: 190, damage: 1.10, armor: 1, magnet: 70, crit: 0.22, colors: { robe: "#8C7A4E", trim: "#F2E6C8", skin: "#E8B48C", hair: "#E8E2D4", accent: "#6E5A34" }, style: "archer" , visual: { motif: "target", cape: "#6E5A34", glow: "#E8C84A", bulk: 1.04, scale: 0.98, height: 0.90, lean: 0.13, portrait: { dx: 0.09, dy: 0.09, scale: 0.96, tilt: 0.10, flip: true, glowSide: -1 } } },
  { id: "sunshangxiang", name: "孫尚香", title: "弓腰姬・梟姬", faction: "吳", icon: "☀️", desc: "日月雙環連環飛擲，移速全場最快，靈活走位間雙環不曾停歇。", weapon: "twin_rings", unlockCost: 1600, unlockHint: "1600 金幣解鎖", hp: 92, speed: 240, damage: 0.98, armor: 0, magnet: 80, crit: 0.16, colors: { robe: "#D97A5C", trim: "#FFF0DC", skin: "#FFE3D0", hair: "#33262A", accent: "#B85C3E" }, style: "rings" , visual: { motif: "sun", cape: "#F2C49B", glow: "#F8B86A", bulk: 0.86, scale: 0.88, height: 1.0, lean: -0.03, portrait: { dx: 0.11, dy: 0.03, scale: 1.06, tilt: 0.09, flip: true, glowSide: -1 } } },
];

export interface WeaponDef {
  id: string; name: string; icon: string; desc: string; evolveName: string;
  evolveDesc: string; pairPassive: string; rarity: number; // 權重
  /** 範圍/群體技能：升級三選一出現權重提高，卡片標「範圍」 */
  aoe?: boolean;
}
export const WEAPONS: WeaponDef[] = [
  { id: "dragon_spear", name: "龍膽槍", icon: "🔱", desc: "向最近敵人擲出穿透槍影", evolveName: "七進七出", evolveDesc: "槍影如龍，數量翻倍並自動追蹤", pairPassive: "wind_boots", rarity: 10 },
  { id: "guan_dao", name: "青龍偃月刀", icon: "🌙", desc: "大範圍橫掃身前敵人", evolveName: "青龍出海", evolveDesc: "全方位旋斬並放出刀氣波", pairPassive: "war_drum", rarity: 10, aoe: true },
  { id: "snake_spear", name: "丈八蛇矛", icon: "🐍", desc: "前後突刺，強力震退", evolveName: "萬夫莫敵", evolveDesc: "突刺附帶震盪波，範圍大增", pairPassive: "iron_armor", rarity: 10, aoe: true },
  { id: "feather_fan", name: "白羽扇", icon: "🪭", desc: "扇形疾風，遲緩敵人", evolveName: "借東風", evolveDesc: "疾風燃起烈焰，持續燃燒", pairPassive: "strategy_book", rarity: 10, aoe: true },
  { id: "charm", name: "魅惑之舞", icon: "💗", desc: "愛心魅惑敵人互相攻擊", evolveName: "閉月羞花", evolveDesc: "大範圍魅惑並造成傷害", pairPassive: "jade_seal", rarity: 10, aoe: true },
  { id: "halberd", name: "方天畫戟", icon: "⚔️", desc: "重戟旋斬，爆發極高", evolveName: "鬼神降臨", evolveDesc: "旋斬不斷並召喚鬼神之影", pairPassive: "lucky_charm", rarity: 10, aoe: true },
  { id: "bagua", name: "八卦陣", icon: "☯️", desc: "陣法環繞，持續傷害靠近的敵人", evolveName: "奇門遁甲", evolveDesc: "陣法擴大並周期爆發雷光", pairPassive: "strategy_book", rarity: 8, aoe: true },
  { id: "crossbow", name: "諸葛連弩", icon: "🏹", desc: "高速連射最近的敵人", evolveName: "暴雨梨花", evolveDesc: "箭雨傾瀉，多目標齊射", pairPassive: "strong_bow", rarity: 9 },
  { id: "thunder", name: "天雷符", icon: "⚡", desc: "天雷劈向隨機敵人並連鎖", evolveName: "五雷轟頂", evolveDesc: "雷霆萬鈞，連鎖更多目標", pairPassive: "lucky_charm", rarity: 7, aoe: true },
  { id: "twin_swords", name: "雌雄雙股劍", icon: "🗡️", desc: "雙劍環繞護體切割", evolveName: "仁義雙劍", evolveDesc: "四劍齊飛，半徑擴大", pairPassive: "wind_boots", rarity: 9, aoe: true },
  { id: "catapult", name: "霹靂車", icon: "💣", desc: "投擲爆裂石彈造成範圍傷害", evolveName: "轟天雷", evolveDesc: "石彈更大並分裂小彈", pairPassive: "war_drum", rarity: 8, aoe: true },
  { id: "poison", name: "毒霧葫蘆", icon: "🧪", desc: "在敵群留下持續毒霧", evolveName: "萬毒噬心", evolveDesc: "毒霧擴散並大幅增傷", pairPassive: "wine_gourd", rarity: 8, aoe: true },
  { id: "cavalry", name: "西涼鐵騎", icon: "🐎", desc: "騎兵定期衝鋒貫穿全場", evolveName: "虎豹騎", evolveDesc: "雙隊騎兵交叉衝鋒", pairPassive: "war_horse", rarity: 6, aoe: true },
  { id: "music", name: "廣陵散", icon: "🎵", desc: "音波圓環向外擴散傷敵", evolveName: "高山流水", evolveDesc: "音波三連環，震退更強", pairPassive: "jade_seal", rarity: 7, aoe: true },
  { id: "fire_qin", name: "焦尾琴", icon: "🎼", desc: "火焰音波圓環擴散，點燃敵群", evolveName: "火燒赤壁", evolveDesc: "三重火環並留下燃燒火海", pairPassive: "war_drum", rarity: 7, aoe: true },
  { id: "blood_blade", name: "啖睛狂刀", icon: "🗡️", desc: "近身狂斬，依傷害吸血回復", evolveName: "不死將軍", evolveDesc: "全方位血刃旋斬，吸血大增", pairPassive: "iron_armor", rarity: 7, aoe: true },
  { id: "machao_spear", name: "虎頭湛金槍", icon: "🦁", desc: "衝鋒槍影貫穿整排敵人", evolveName: "神威天將軍", evolveDesc: "三道槍影齊出，鐵騎隨行", pairPassive: "war_horse", rarity: 6, aoe: true },
  { id: "longbow", name: "寶雕弓", icon: "🎯", desc: "狙擊最強敵人，高額暴擊", evolveName: "百步穿楊", evolveDesc: "同時狙擊三名強敵", pairPassive: "strong_bow", rarity: 7 },
  { id: "twin_rings", name: "日月雙環", icon: "⭕", desc: "雙環高速連擲，輕微追蹤", evolveName: "梟姬無雙", evolveDesc: "四環齊飛，連擲不停", pairPassive: "wind_boots", rarity: 8 },
  { id: "frost_nova", name: "冰霜新星", icon: "❄️", desc: "寒氣新星向外爆發，凍傷並大幅遲緩整圈敵人", evolveName: "凜冬領域", evolveDesc: "雙重新星＋腳下凜冬領域持續凍傷", pairPassive: "strong_bow", rarity: 9, aoe: true },
  { id: "fire_rain", name: "火雨流星", icon: "☄️", desc: "天降火雨砸向敵群，落地爆裂並點燃一片", evolveName: "赤壁天火", evolveDesc: "火雨更密更大，落地留下燃燒火海", pairPassive: "war_drum", rarity: 8, aoe: true },
  { id: "arrow_rain", name: "萬箭齊發", icon: "🏹", desc: "箭雨覆蓋前方扇形區域，整排敵人一起中箭", evolveName: "箭如雨下", evolveDesc: "全方位箭雨傾瀉，箭矢穿透更強", pairPassive: "wind_boots", rarity: 9, aoe: true },
  { id: "whirlwind", name: "旋風斬環", icon: "🌀", desc: "旋風斬環繞身擴散，切割並捲飛周圍敵群", evolveName: "颶風無雙", evolveDesc: "雙層颶風環＋外圈風刃齊射", pairPassive: "war_horse", rarity: 8, aoe: true },
  { id: "lightning_field", name: "落雷陣", icon: "🌩️", desc: "在敵群腳下布下雷陣，落雷連環劈向陣中敵人", evolveName: "九天雷獄", evolveDesc: "雷陣擴大，落雷更密並連鎖周邊", pairPassive: "jade_seal", rarity: 8, aoe: true },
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
  /** 場景美術註冊資料：theme 決定裝飾物件組（清爽少物件）；flagChar 為旗幟字。 */
  theme?: "field" | "fortress" | "river" | "road" | "autumn"; accent?: string; path?: string;
  /** 3:30 中 Boss（id 對應 content.ts BOSSES）與登場台詞；最終 Boss 7:00、8:00 逾時敗北。 */
  midBoss: string; midBossName: string; midBossQuote: string;
  /** 難度：生成率 / 敵人血量倍率（疊加在該關專屬怪潮時間表上）。 */
  spawnMul: number; hpMul: number; difficulty: string; flagChar: string;
}
export const MAPS: MapDef[] = [
  { id: "yellow_turban", name: "黃巾之亂", icon: "🌾", desc: "廣宗原野，黃巾賊蜂擁而至。最終 Boss：地公將軍 張寶", boss: "zhangbao", bossName: "地公將軍・張寶", ground: "#EAF0DE", ground2: "#DFE9CF", decor: "#8FA98C", theme: "field", accent: "#D9A441", path: "#E7DCC0", midBoss: "huaxiong", midBossName: "華雄", midBossQuote: "「吾乃華雄，誰敢一戰！」", spawnMul: 1, hpMul: 1, difficulty: "★☆☆☆☆ 入門", flagChar: "黃" },
  { id: "hulao", name: "虎牢關", icon: "🏯", desc: "雄關漫道，董卓軍精銳盡出。最終 Boss：太師 董卓", boss: "dongzhuo", bossName: "太師・董卓", ground: "#EFE8D8", ground2: "#E4DAC6", decor: "#A2937A", theme: "fortress", accent: "#C65D4E", path: "#DFD0B2", midBoss: "huaxiong", midBossName: "華雄", midBossQuote: "「吾乃華雄，誰敢一戰！」", spawnMul: 1.08, hpMul: 1.3, difficulty: "★★☆☆☆ 進階", flagChar: "董" },
  { id: "chibi", name: "赤壁之戰", icon: "🔥", desc: "江岸蘆葦、火船連環，曹軍水師弓弩齊發。最終 Boss：丞相 曹操", boss: "caocao", bossName: "丞相・曹操", ground: "#E4EFEA", ground2: "#D5E6DF", decor: "#7FA8A0", theme: "river", accent: "#E86A3C", path: "#E8D9B8", midBoss: "caimao", midBossName: "蔡瑁", midBossQuote: "「水師都督在此，江面寸步難行！」", spawnMul: 1.10, hpMul: 1.45, difficulty: "★★★☆☆ 挑戰", flagChar: "曹" },
  { id: "changban", name: "長坂坡", icon: "🐎", desc: "護送突圍、塵土飛揚，虎豹騎與追兵咬住不放。最終 Boss：虎豹騎統領 曹純", boss: "caochun", bossName: "虎豹騎統領・曹純", ground: "#F0EAD8", ground2: "#E6DCC0", decor: "#A89A72", theme: "road", accent: "#5B7FA6", path: "#DCC9A0", midBoss: "xiahouen", midBossName: "夏侯恩", midBossQuote: "「青釭劍在此，休想過去！」", spawnMul: 1.16, hpMul: 1.62, difficulty: "★★★★☆ 險峻", flagChar: "曹" },
  { id: "wuzhang", name: "五丈原", icon: "🍂", desc: "秋風落葉、星落五丈，魏軍鐵衛與精銳壓陣。最終 Boss：大都督 司馬懿", boss: "simayi", bossName: "大都督・司馬懿", ground: "#F2E8D6", ground2: "#EADBC0", decor: "#C49A6A", theme: "autumn", accent: "#B85C3E", path: "#E2CFA6", midBoss: "zhanghe", midBossName: "張郃", midBossQuote: "「魏軍張郃，奉命斷後！」", spawnMul: 1.22, hpMul: 1.85, difficulty: "★★★★★ 決戰", flagChar: "魏" },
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
  { id: "survive_5", name: "站穩腳步", icon: "⏱️", desc: "單局存活 3 分鐘", reward: 100 },
  { id: "survive_10", name: "久戰不退", icon: "🔥", desc: "單局存活 7 分鐘（撐到最終 Boss）", reward: 250 },
  { id: "level_20", name: "名將之姿", icon: "⭐", desc: "單局達到 20 級", reward: 200 },
  { id: "level_30", name: "天下無雙", icon: "🌟", desc: "單局達到 30 級", reward: 500 },
  { id: "boss_slayer", name: "斬將奪旗", icon: "🏆", desc: "擊敗任意最終 Boss 通關", reward: 600 },
  { id: "win_hulao", name: "虎牢關英雄", icon: "🏯", desc: "在虎牢關通關", reward: 1000 },
  { id: "unlock_all", name: "群英薈萃", icon: "🎭", desc: "解鎖全部 12 名武將", reward: 500 },
  { id: "win_chibi", name: "火燒赤壁", icon: "🔥", desc: "在赤壁之戰通關", reward: 1200 },
  { id: "win_changban", name: "長坂英雄", icon: "🐎", desc: "在長坂坡通關", reward: 1500 },
  { id: "win_wuzhang", name: "星落五丈原", icon: "🍂", desc: "在五丈原通關", reward: 2000 },
  { id: "win_all_maps", name: "天下歸心", icon: "🗺️", desc: "五張關卡各通關至少一次（以戰績紀錄判定）", reward: 2500 },
  { id: "runs_10", name: "身經百戰", icon: "🗺️", desc: "完成 10 局遊戲", reward: 300 },
  { id: "team_debut", name: "組隊出陣", icon: "🤝", desc: "完成一局組隊闖關（AI 隊友）", reward: 150 },
  { id: "team_win", name: "同心協力", icon: "👨‍👨‍👦", desc: "組隊闖關擊敗最終 Boss 通關", reward: 800 },
  { id: "team_rescue", name: "義氣相挺", icon: "🆘", desc: "組隊單局救援隊友／被隊友救援合計 2 次", reward: 300 },
  { id: "team_combo", name: "羈絆合擊", icon: "🌟", desc: "組隊單局觸發合擊技 3 次", reward: 400 },
];

export interface Profile {
  coins: number; unlocked: string[]; upgrades: Record<string, number>;
  achievements: string[]; totalKills: number; totalRuns: number; wins: number;
  bestTime: number; bestKills: number; muted: boolean;
  /** 螢幕震動開關（舊存檔無此欄位時預設開啟） */
  shake: boolean;
}
export const defaultProfile = (): Profile => ({
  coins: 0, unlocked: ["zhaoyun", "guanyu", "zhangfei", "liubei"], upgrades: {},
  achievements: [], totalKills: 0, totalRuns: 0, wins: 0, bestTime: 0, bestKills: 0, muted: false, shake: true,
});

// ---------- 組隊闖關（AI 隊友）羈絆與推薦組合 ----------
// 羈絆判定：heroes 中集滿 need 名即觸發（依陣列順序優先）；未觸發任何羈絆時
// 使用「群英薈萃」通用增益與合擊，任何 3 人組合都能組隊闖關。
export interface TeamBond {
  id: string; name: string; icon: string; heroes: string[]; need: number;
  desc: string; buffDesc: string; comboName: string; color: string;
  /** 全隊增益（小數加成）：傷害 / 移速 / 生命上限 / 經驗 / 金幣 */
  dmg: number; speed: number; hp: number; exp: number; gold: number;
}
export const TEAM_BONDS: TeamBond[] = [
  { id: "taoyuan", name: "桃園結義", icon: "🍑", heroes: ["liubei", "guanyu", "zhangfei"], need: 3, desc: "劉關張桃園三結義，不求同年同月同日生，但求同年同月同日死。", buffDesc: "全隊傷害 +12%、生命上限 +10%", comboName: "桃園三結義・義薄雲天", color: "#E88CA0", dmg: 0.12, speed: 0, hp: 0.10, exp: 0, gold: 0 },
  { id: "wuhu", name: "五虎上將", icon: "🐯", heroes: ["zhaoyun", "guanyu", "zhangfei", "machao", "huangzhong"], need: 3, desc: "蜀漢五虎將齊聚三人，虎嘯龍吟，萬夫莫敵。", buffDesc: "全隊傷害 +10%、移速 +5%", comboName: "五虎上將・虎嘯龍吟", color: "#F2B84B", dmg: 0.10, speed: 0.05, hp: 0, exp: 0, gold: 0 },
  { id: "jiangdong", name: "江東雙璧", icon: "🔥", heroes: ["zhouyu", "sunshangxiang"], need: 2, desc: "美周郎與弓腰姬，江東雙璧火舞連環。", buffDesc: "全隊傷害 +7%、移速 +8%", comboName: "江東雙璧・火舞雙環", color: "#F28C4B", dmg: 0.07, speed: 0.08, hp: 0, exp: 0, gold: 0 },
  { id: "yushui", name: "如魚得水", icon: "🪭", heroes: ["liubei", "zhugeliang"], need: 2, desc: "劉備得孔明，如魚之有水，運籌帷幄升級飛快。", buffDesc: "全隊傷害 +6%、經驗 +14%", comboName: "臥龍出山・借東風", color: "#8FC4B8", dmg: 0.06, speed: 0, hp: 0, exp: 0.14, gold: 0 },
  { id: "qunying", name: "群英薈萃", icon: "🌟", heroes: [], need: 99, desc: "群英齊聚，各展所長，合擊同樣威力十足。", buffDesc: "全隊傷害 +5%、生命上限 +6%、金幣 +10%", comboName: "群英合擊・天下無雙", color: "#B8A2E8", dmg: 0.05, speed: 0, hp: 0.06, exp: 0, gold: 0.10 },
];
/** 依隊伍成員（主控＋2 隊友）判定羈絆；回傳命中的羈絆與已集齊人數。 */
export function matchTeamBond(teamIds: string[]): { bond: TeamBond; matched: number } {
  for (const bond of TEAM_BONDS) {
    if (bond.heroes.length === 0) continue;
    const matched = bond.heroes.filter((id) => teamIds.includes(id)).length;
    if (matched >= bond.need) return { bond, matched };
  }
  return { bond: TEAM_BONDS[TEAM_BONDS.length - 1]!, matched: 0 };
}
export interface TeamPreset { name: string; icon: string; desc: string; heroes: [string, string, string] }
export const TEAM_PRESETS: TeamPreset[] = [
  { name: "桃園三結義", icon: "🍑", desc: "劉備主控，關羽張飛護駕", heroes: ["liubei", "guanyu", "zhangfei"] },
  { name: "五虎將先鋒", icon: "🐯", desc: "趙雲主控，關羽馬超衝陣", heroes: ["zhaoyun", "guanyu", "machao"] },
  { name: "赤壁聯軍", icon: "🔥", desc: "周瑜主控，孫尚香諸葛亮助陣", heroes: ["zhouyu", "sunshangxiang", "zhugeliang"] },
  { name: "臥龍出山", icon: "🪭", desc: "諸葛亮主控，劉備趙雲隨行", heroes: ["zhugeliang", "liubei", "zhaoyun"] },
];
