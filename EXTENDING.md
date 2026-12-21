# 三國倖存者 — 擴充指南

本遊戲採**資料驅動（registry）架構**：核心引擎與內容定義分離。
新增角色 / 關卡 / 武器 / 敵人 / Boss / 成就，**只需在註冊表加一筆宣告式設定**，
必要時再加一個行為函式，不需修改核心引擎。空間內的「擴充指南」分頁有相同說明。

## 模組地圖

| 檔案 | 職責 |
|---|---|
| `client/src/game/data.ts` | 武將 `HEROES`、武器 `WEAPONS`、被動 `PASSIVES`、關卡 `MAPS`、永久強化 `META_UPGRADES`、成就 `ACHIEVEMENTS` 註冊表 |
| `client/src/game/content.ts` | 敵人 `ENEMIES`、Boss `BOSSES`、怪潮時間表 `TIMELINE` 註冊表 |
| `client/src/game/engine.ts` | 核心引擎（迴圈/碰撞/生成/升級/渲染/打擊感）＋武器行為註冊表 `WEAPON_BEHAVIORS` |
| `client/src/game/obstacles.ts` | 地圖實體物件系統：樹/巨石/山丘/城堡城牆等確定性散布、橢圓足跡碰撞、敵人避障繞行、箭矢擋牆與生成保護。新增物件種類：在 `OBSTACLE_DEFS` 加一筆（高度/足跡/繪製尺寸），加入各主題 `THEME_KINDS` 權重，再於 engine `drawObstacle` 加繪製 case |
| `client/src/game/sprites.ts` | 水墨工筆角色 Canvas 繪製（依 `style` + `colors` + `visual`；一般敵人預渲染快取） |
| `client/src/game/audio.ts` | CC0 BGM（主選單/戰鬥/Boss）與取樣音效，素材在 `client/src/assets/audio/`，授權見 `CREDITS.md` |
| `client/src/App.tsx` | 選單 / HUD / 升級三選一 / 結算 UI |
| `client/src/api.ts` | 存檔讀寫（`getSave` / `updateSave`）：有後端走 `./actions`，靜態部署（Cloudflare Pages）自動改 localStorage |
| `server/src/actions.ts` | Muse 空間版存檔後端，資料落空間 DB（Cloudflare 版不需要，見 README.md 部署說明） |

## 新增角色

在 `data.ts` 的 `HEROES` 加一筆（沿用既有 `style` 造型即可上線；新造型在 `sprites.ts` 的 `drawHero` 加分支）：

```ts
{ id: "caocao", name: "曹操", title: "魏武帝", faction: "魏", icon: "🦅",
  desc: "…", weapon: "thunder", unlockCost: 2500, unlockHint: "2500 金幣解鎖",
  hp: 105, speed: 200, damage: 1.1, armor: 1, magnet: 75, crit: 0.1,
  colors: { robe: "#5B7FA6", trim: "#EAF2F8", skin: "#FFD9B8", hair: "#2E2A26", accent: "#33465E" },
  style: "fan" }
```

選單、解鎖、存檔會自動納入；`weapon` 填任意已註冊武器 id 作為起始武器。
美術同樣資料驅動：`colors` 決定袍色/飾邊/膚色/髮色，`style` 決定頭飾與武器造型，
`visual.motif`（dragon/moon/tiger/crane/flower/demon/star/flame/eye/lion/target/sun）決定胸前徽記，
`visual.cape` / `visual.glow` / `visual.bulk` 決定披風、腳下光暈與體型。
走路彈跳、攻擊揮砍弧光、受傷擠壓閃白由引擎自動套用，新角色不需寫動畫程式。

## 新增武器

1. `data.ts` 的 `WEAPONS` 加定義（`pairPassive` 決定進化配對被動；武器 Lv.5 + 持有該被動 → 升級出現進化選項；範圍/群體技能加 `aoe: true`，三選一權重提高且保底出現）。
2. `engine.ts` 的 `WEAPON_BEHAVIORS` 註冊行為函式 `(engine, weapon, dt)`：
   - `weapon.level` 1–5、`weapon.evolved` 是否進化、`weapon.timer` 冷卻（自行重置）、`weapon.angle/side` 自由狀態。
   - 引擎 API：`fire / slashArc / explodeAt / nearestEnemy / enemiesNear / damageEnemy / spawnParticle / addText`，
     以及 `rings / zones / bolts` 特效陣列、`px / py / facing / time / areaMul / cdMul`。

```ts
fire_ox(e, w) {
  if (w.timer > 0) return;
  w.timer = 2.4 * e.cdMul;
  const t = e.nearestEnemy(e.px, e.py, 600);
  const a = t ? Math.atan2(t.y - e.py, t.x - e.px) : 0;
  e.fire({ x: e.px, y: e.py, angle: a, speed: 420, dmg: 30 + w.level * 14,
           kind: "bomb", color: "#F28C4B", radius: 22, knock: 380, life: 1.1 });
}
```

升級池、稀有度、武器圖鑑、HUD 圖示都會自動包含新武器。

## 新增被動

`data.ts` 的 `PASSIVES` 加一筆，再到 `engine.ts` 的 `recompute()` 加一行屬性計算（唯一需要碰引擎的一行）。

## 新增敵人 / Boss

`content.ts` 的 `ENEMIES` 加一筆，選一種既有 AI 行為即可上線：
`chase` 追擊、`shooter` 遠程射擊、`dasher` 衝刺、`tank` 高血坦克、`lobber` 投石預警圈、
`zigzag` 蛇行刺客、`summoner` 召喚、`brute` 範圍重擊。`unlockMin` 控制登場分鐘（可填小數，如 2.5 = 2:30）、`weight` 控制生成權重。

`BOSSES` 加一筆，`skills` 從 `charge / barrage / summon / slam` 組合；關卡 `MAPS.boss` 指向它即為最終 Boss。
敵人美術以 `visual.motif` 指定配件組（turban/spear/bow/hood/shield/horse/rock/talisman/club），
未填時依 `behavior` 自動選用；`visual.accent` / `visual.bulk` 控制點綴色與體型；
`maps: ["chibi"]` 可限定敵人只在特定關卡登場。
Boss 以 `visual.motif`（talisman/tyrant/vanguard/warlord/admiral/strategist/cavalier）+ `cape` + `glow` 定義專屬造型、光環與登場特效色。

## 新增關卡

`data.ts` 的 `MAPS` 加一筆（地面配色 `ground/ground2/decor`、中 Boss `midBoss` 與台詞、
最終 Boss、難度倍率 `spawnMul`/`hpMul`、難度標籤 `difficulty`、旗幟字 `flagChar`）。
場景美術以 `theme` 指定裝飾物件組（清爽少物件）：`field`（原野）、`fortress`（要塞）、
`river`（江岸：火船帆影/蘆葦/火盆）、`road`（官道：路標/柵欄/草垛）、`autumn`（秋原：秋楓/落葉），
另可填 `accent`（旗幟與色斑）、`path`（道路色）；全新主題才需在 `engine.ts` 的
`drawGround()` / `drawTallDecor()` 加分支，並在 `App.tsx` 的 `MapPreview` 加預覽。
每關專屬怪潮在 `content.ts` 的 `MAP_TIMELINES[mapId]` 宣告（未登記沿用 `TIMELINE`）：
每 30 秒一段、共 16 段 = 8 分鐘一局，每段一筆 `{ spawnPerSec, hpMul, event }`，
`event` 可為 `ring` 包圍、`swarm` 怪潮、`elite` 精英（6 分鐘後雙精英）、
`midboss`（第 7 段 = 3:30）、`boss`（第 14 段 = 7:00）；8:00 未擊敗最終 Boss 判定敗北
（常數 `SEGMENT_SEC` / `MIDBOSS_AT_SEC` / `BOSS_AT_SEC` / `RUN_LIMIT_SEC` 在 `content.ts`）。
敵人組成以 `MAP_ENEMY_WEIGHTS[mapId]` 調整各敵人權重倍率（0 = 不出現）。

## 新增成就

`data.ts` 的 `ACHIEVEMENTS` 加一筆，並在 `App.tsx` 的 `handleRunEnd` 的 `checks` 加判定條件一行。

## 組隊闖關（AI 隊友 / 真人連線）

- **羈絆註冊表**：`data.ts` 的 `TEAM_BONDS`（heroes 集滿 need 名觸發，含全隊增益與合擊名）與 `TEAM_PRESETS`（推薦組合）。新增羈絆只需加一筆；未命中任何羈絆時用「群英薈萃」通用增益。
- **AI 隊友**：`engine.ts` 的 `Companion`（跟隨陣型、自動攻擊重用 `WEAPON_BEHAVIORS`、撿寶石、避預警/Boss 衝鋒、救援讀條、共享等級自動配裝）。武器行為以 `withCompanion` 暫時切換施放者座標/屬性執行，新增武器自動支援隊友使用。
- **真人連線**：房主權威。`worker/src/index.ts` 為 Cloudflare Worker＋Durable Objects（`Lobby` 大廳 registry、`Room` 房間：等待室/準備/快照轉發/限流/房主遷移）；`client/src/game/net.ts` 為客戶端（大廳訂閱、房間 WebSocket、自動重連）；引擎 `makeSnapshot`/`applySnapshot` 做快照同步，客人端重用同一渲染器插值顯示。部署與玩法見 README「真人連線怎麼玩」。
- 平衡：組隊時敵人血量 ×2.15（Boss ×2.3）、生成率 ×1.42；三人擊殺約為單人 3 倍，故共享經驗係數 ×0.75、金幣係數 ×0.52（另加羈絆）避免等級與收益膨脹，8 分鐘關卡與 Boss 機制不變；粒子/投射物/敵人上限與單人共用。
