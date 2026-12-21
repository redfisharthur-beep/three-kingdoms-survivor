# ⚔️ 三國倖存者（Three Kingdoms Survivor）

一款三國人物主題的倖存者類（Vampire Survivors-like）動作遊戲：操控水墨風武將在怪潮中走位、撿經驗寶石升級組流派，在 8 分鐘內撐過密集怪潮並擊敗最終 Boss。

同一份程式碼可跑在兩個地方：

| 版本 | 存檔位置 | 說明 |
| --- | --- | --- |
| Muse 空間版 | 空間後端 DB（`server/src/actions.ts`） | 跨裝置保留 |
| **Cloudflare Pages 靜態版** | 瀏覽器 `localStorage` | 無後端，`client/src/api.ts` 自動 fallback，語意與型別相同 |

## 🎮 遊戲內容

- **11 名武將**：趙雲、關羽、張飛（初始），諸葛亮、貂蟬、呂布、周瑜（火焰琴音）、夏侯惇（獨眼吸血）、馬超（騎槍衝刺）、黃忠（長弓狙擊）、孫尚香（日月雙環）（金幣解鎖），各有專屬起始武器與能力值
- **24 種武器**（含冰霜新星、火雨流星、萬箭齊發、旋風斬環、落雷陣等範圍/群體技能，升級三選一保底出現範圍技）可升級至 Lv.5 並搭配對應被動進化（如龍膽槍 → 七進七出），11 種被動道具組流派（最多 6 武器＋6 被動）
- **5 張關卡**（難度遞增）：黃巾之亂（張寶）、虎牢關（董卓）、赤壁之戰（曹操）、長坂坡（曹純）、五丈原（司馬懿）；每關專屬怪潮時間表（每 30 秒一段、16 段）、敵人組成與 3:30 中 Boss（華雄／蔡瑁／夏侯恩／張郃），7:00 最終 Boss，8:00 前未擊敗判定敗北；敵方出場頻率與數量提高，經驗寶石、金幣與寶箱掉落同步提高
- **12 種敵人**（追擊／射擊／衝刺／坦克／投石／蛇行／召喚／重擊，含赤壁水師、長坂虎豹騎、五丈原魏軍鐵衛等關卡限定敵人）＋精英寶箱、磁鐵、炸彈拾取
- **局外系統**：金幣、永久強化商店、成就、戰績紀錄
- **操作**：WASD／方向鍵，手機拖曳虛擬搖桿；武器自動攻擊；CC0 中國風熱血 BGM（主選單／戰鬥／Boss）與取樣音效可靜音

## 🧩 擴充架構

資料驅動（registry）設計：核心引擎與內容定義分離，新增角色／武器／敵人／Boss／關卡／成就**只需在註冊表加一筆宣告式設定**，不需改引擎。詳見 **[EXTENDING.md](./EXTENDING.md)**，遊戲內也有「擴充指南」分頁。

主要模組：

- `client/src/game/data.ts` — 武將／武器／被動／關卡／強化／成就註冊表
- `client/src/game/content.ts` — 敵人／Boss／怪潮時間表註冊表
- `client/src/game/engine.ts` — 核心引擎＋武器行為註冊表 `WEAPON_BEHAVIORS`
- `client/src/game/sprites.ts` — Canvas 水墨工筆角色繪製（資料驅動美術）
- `client/src/game/audio.ts` — CC0 音樂音效播放（BGM 輪播/淡化、取樣音效、合成備援）
- `client/src/assets/audio/` — 本地打包的 CC0 MP3；來源與授權見 `CREDITS.md`
- `client/src/api.ts` — 存檔：有後端走 `./actions`，靜態部署自動改 `localStorage`
- `server/src/actions.ts` — Muse 空間版存檔後端（Cloudflare 版不需要）

## 💻 本地開發

需要 [Bun](https://bun.sh)（建置工具鏈）。

```bash
bun install
bun run build:cf     # 打包靜態版到 dist/
bun run preview:cf   # 本地預覽 http://localhost:8788（存檔走 localStorage）
bun run typecheck    # TypeScript 型別檢查（client + server）
```

> 註：`package.json` 的 `@hatch/space-sdk` 是 Muse 空間專用的 `optionalDependencies`（本機 `file:` 路徑）。在 Cloudflare／一般電腦上不存在時，npm 與 bun 都只會警告並跳過，不影響建置與遊玩。

## ☁️ 部署到 Cloudflare Pages

### 方法一：連接 GitHub repo（推薦，push 自動部署）

1. 把程式碼推到 GitHub repo（例如 `redfisharthur-beep/three-kingdoms-survivor`）。
2. 登入 [Cloudflare Dashboard](https://dash.cloudflare.com) → **Workers & Pages** → **Create** → **Pages** → **Connect to Git**，選擇該 repo。
3. 建置設定填：
   - **Framework preset**：`None`
   - **Build command**：`bun run build:cf`
   - **Build output directory**：`dist`
4. 按 **Save and Deploy**。完成後會得到 `https://three-kingdoms-survivor.pages.dev` 之類的網址；之後每次 push 到 `main` 都會自動重新部署。

專案根目錄的 `wrangler.toml` 已宣告 `pages_build_output_dir = "dist"`，與上述設定一致。若建置環境的 Bun 版本太舊，可在 Pages 專案的 **Settings → Environment variables** 加上 `BUN_VERSION`（例如 `1.3.10`）。

### 方法二：本機用 Wrangler 直接部署

```bash
bun install
bunx wrangler login          # 第一次需登入 Cloudflare 帳號（免費）
bun run deploy:cf            # = build:cf + wrangler pages deploy dist
```

Cloudflare Pages 免費方案即可部署本遊戲，不需要付費或綁定付款方式。

### 存檔說明（靜態版）

- 存檔（金幣、解鎖武將、永久強化、成就、戰績）存在**該瀏覽器的 localStorage**，換瀏覽器／裝置或清除網站資料會重新開始。
- 若日後想做跨裝置雲端存檔，可加 Cloudflare Pages Functions 實作 `POST /actions`（`getSave`／`updateSave`，格式見 `client/src/api.ts`）並接 D1 資料庫，前端不需改程式碼——偵測到後端成功回應就會自動改走後端。
